import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ImageCheckRow } from "../../../../components/materials/image-check-row";
import { Empty, PageHeader, Panel, Screen, Tag } from "../../../../components/ui/kit";
import { ListIconButton } from "../../../../components/workspace/list-icon-button";
import { type ImageReadSegment, imageReadSegments, readImageChecks } from "../../../../lib/ai/image-reads.ts";
import { type MaterialRow, type MaterialTable, materialState } from "../../../../lib/ai/material-text.ts";
import { requireUser } from "../../../../lib/auth/dal.ts";
import { isPreviewUrl } from "../../../../lib/auth/preview-url.ts";
import { canManageEval, myEvalKinds } from "../../../../lib/evals/access.ts";
import { isEvalKind } from "../../../../lib/evals/kinds.ts";
import { returnTarget } from "../../../../lib/nav/return-to.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { emptyImageNote, imageViewHref, isImageTable, isMaterialId } from "../image-model.ts";
import { imageStatus, segmentState } from "../image-status.ts";

export const metadata: Metadata = { title: "그림 판독 확인 · 경평AI비서" };

const COLS: Record<MaterialTable, string> = {
  card_materials: "id, file_name, parsed_text, parse_status, parser_version, parse_error, image_segments, image_reads, card_id",
  report_materials: "id, file_name, parsed_text, parse_status, parser_version, parse_error, image_segments, image_reads, report_id",
  eval_materials: "id, file_name, parsed_text, parse_status, parser_version, parse_error, image_segments, image_reads, kind, eval_unit_id",
};

type Row = { id: string; file_name: string; parsed_text: string | null; parse_status: MaterialRow["parse_status"]; parser_version: string | null; parse_error: string | null; image_segments: unknown; image_reads: unknown; card_id?: string; report_id?: number; kind?: string; eval_unit_id?: string | null };
type Supabase = Awaited<ReturnType<typeof createClient>>;
type Me = Awaited<ReturnType<typeof requireUser>>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * 자료의 소속 → 돌아갈 기본 주소·쓸 수 있는지(화면용 — 최종 판정은 rpc material_image_check: 그 자료의 읽은 글을 고칠 수 있는 사람,
 * 확정한 초안의 근거 자료는 거절 — 그 경우 단추를 눌렀을 때 까닭을 보임)
 */
async function ownerOf(supabase: Supabase, me: Me, table: MaterialTable, row: Row): Promise<{ fallback: string; canWrite: boolean }> {
  if (table === "card_materials") {
    const { data: card } = await supabase.from("cards").select("uid, status").eq("id", row.card_id ?? "").maybeSingle();
    // 부서 담당자에게 보이는 카드 자료는 지정된 과제 것뿐(can_read_card) — 활성 카드면 씀(can_write_card)
    return { fallback: card?.uid ? `/cards/${card.uid}` : "/cards", canWrite: card?.status === "active" };
  }
  if (table === "report_materials") {
    const { data: report } = await supabase.from("reports").select("id, team_id, status").eq("id", row.report_id ?? -1).maybeSingle();
    const fallback = report ? (me.role === "dept_user" ? "/my/report" : `/reports/${report.id}`) : "/reports";
    // can_edit_report_content: 성과관리팀·관리자는 늘, 부서는 자기 팀 보고서의 작성 전·작성 중만
    const canWrite = Boolean(report) && (me.role !== "dept_user" || (report!.team_id === me.team?.id && ["preparing", "drafting"].includes(report!.status)));
    return { fallback, canWrite };
  }
  const kind = row.kind ?? "";
  const assigned = isEvalKind(kind) && (await myEvalKinds(me.id)).has(kind);
  return { fallback: row.eval_unit_id ? `/evals/${row.eval_unit_id}` : "/evals", canWrite: isEvalKind(kind) && canManageEval({ role: me.role, hasTeam: me.team !== null }, assigned) };
}

/**
 * 그림 판독 확인(2026-12-07 사용자 결정 1): 첨부 한 건(카드 전용 자료·보고서 추가자료·평가구분 자료 파일)의 판독 구간마다 원본 그림과 AI가 적은 글을 나란히 보이고
 * 그림 한 장 단위로 「맞음」·「고치기」·「확인 취소」. 확인한 그림의 수치만 숫자 근거(lib/ai/image-reads.ts splitImageReads).
 * 읽기는 사용자 권한(RLS — 읽을 수 없는 자료는 404). ?from은 연 곳으로 돌아갈 주소(머리 목록 아이콘), 부서 화면 보기(?team=)에서 열면 읽기만
 */
export default async function ImageCheckPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const table = first(sp.table);
  const id = first(sp.id);
  const me = await requireUser("/materials/check");
  if (!isImageTable(table) || !isMaterialId(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from(table).select(COLS[table]).eq("id", id).maybeSingle();
  const row = data as Row | null;
  if (!row) notFound();

  const owner = await ownerOf(supabase, me, table, row);
  const back = returnTarget(sp.from, owner.fallback);
  const preview = isPreviewUrl(back.href) && me.role !== "dept_user";
  const canWrite = owner.canWrite && !preview;
  const checks = readImageChecks(row.image_reads);
  // 같은 그림이 두 번 나오면(같은 열쇠) 한 줄로 — 확인은 열쇠 단위
  const segs = new Map<string, { seg: ImageReadSegment; repeats: number }>();
  for (const s of imageReadSegments(row.parsed_text ?? "")) {
    const had = segs.get(s.key);
    if (had) had.repeats++;
    else segs.set(s.key, { seg: s, repeats: 1 });
  }
  const status = imageStatus(row.image_segments, row.image_reads);
  // 구간이 없을 때 빈 상태: 아직 안 읽음(판이 낮음·보류)·읽지 못함·그림 없음을 가름(materialState는 판·상태·글만 봄)
  const empty = segs.size === 0 ? emptyImageNote(materialState(row as Pick<MaterialRow, "parse_status" | "parser_version" | "parsed_text"> as MaterialRow), row.parse_error) : null;

  return (
    <Screen
      header={
        <PageHeader title={`그림 판독 확인 — ${row.file_name}`}>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {status.total > 0 && (
              <Tag tone={status.pending > 0 ? "warn" : "link"} title="확인 전 그림의 수치는 초안에서 「그림 판독·확인 전」으로 보입니다(숫자 근거 아님)">
                {status.pending > 0 ? `확인 전 ${status.pending} / ${status.total}` : `모두 확인 ${status.total}`}
              </Tag>
            )}
            {!canWrite && <Tag title={preview ? "부서 화면 보기에서는 읽기만 합니다" : "이 자료를 고칠 수 있는 사람만 확인합니다"}>읽기 전용</Tag>}
          </div>
          <ListIconButton href={back.href} label={back.label} />
        </PageHeader>
      }
    >
      <Panel>
        {empty ? (
          <Empty title={empty.title}>{empty.body}</Empty>
        ) : (
          <ul className="flex min-w-0 flex-col">
            {[...segs.values()].map(({ seg, repeats }) => {
              const st = segmentState(seg, checks);
              return (
                <ImageCheckRow
                  key={seg.key}
                  table={table}
                  id={id}
                  seg={{ key: seg.key, label: seg.label, text: seg.text }}
                  state={st.state}
                  stale={st.stale}
                  editedText={st.text}
                  repeats={repeats}
                  imgSrc={imageViewHref(table, id, seg.key)}
                  canWrite={canWrite}
                />
              );
            })}
          </ul>
        )}
      </Panel>
    </Screen>
  );
}
