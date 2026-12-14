import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { DESCRIBE_MARK } from "../../../../../lib/ai/describe.ts";
import { followupBasis } from "../../../../../lib/ai/followup.ts";
import { latestInspection } from "../../../../../lib/ai/writer-knowledge.ts";
import { inspectionSourceLabel } from "../../../../../lib/reports/inspection-input.ts";
import { loadLens, loadLensScopes } from "../../../../../lib/reports/lens-queries.ts";
import { readDraftSpec, recountFailed, storedView } from "../../../../../lib/reports/draft-recount.ts";
import { recountStored } from "../../../../../lib/reports/draft-recount-queries.ts";
import { loadImagePending } from "../../../materials/image-pending-load.ts";
import { loadPriorSections } from "../../../../../lib/reports/prior-queries.ts";
import { listComments, listMaterials, reportLockedFor } from "../../../../../lib/reports/queries.ts";
import { reportCardsOf, reportUnitOf, reportUnitSources } from "../../../../../lib/reports/mg-items.ts";
import { subjectOf } from "../../../../../lib/evals/subject.ts";
import { finalImageUrls, listFinals, loadActiveFinal } from "../../../../../lib/reports/final-queries.ts";

/** 과제별 초안 화면이 읽는 카드 한 줄(cards + 평가단위·팀 이름) */
export interface CardRow {
  id: string;
  uid: string;
  task_no: string;
  title: string;
  data: unknown;
  data_rev: number;
  team_id: number;
  status: string;
  eval_unit_id: string;
  updated_at: string;
  unit: { name: string; card_group: string | null } | { name: string; card_group: string | null }[] | null;
  team: { name: string } | { name: string }[] | null;
}

/** 이 카드의 올해 초안 행(card_report_drafts) */
export interface DraftRow {
  spec: unknown;
  warnings: unknown;
  unknown_numbers: string[] | null;
  model: string | null;
  source_rev: number | null;
  updated_at: string | null;
  outline: unknown;
  outline_status: string | null;
  outline_warnings: unknown;
  outline_model: string | null;
  outline_at: string | null;
  /** 구성안대로 쓴 초안을 저장한 때(승인하고 집필·자료 반영 고치기 — 대화의 초안 차례 시각) */
  outline_approved_at: string | null;
}

/** 카드가 속한 사업·부서의 올해 보고서 행 */
export interface ReportRef {
  id: number;
  status: string;
  inputs: { kpi?: Record<string, string> } | null;
}

export interface MaterialRowDb {
  id: number | string;
  file_name: string;
  bytes: number | null;
  storage_path: string;
  created_at: string;
  parse_status: string | null;
  parse_error: string | null;
  parsed_chars: number | null;
}

/** 블록 고치기 이력 한 줄(report_draft_edits — 오른쪽 「AI 초안」 대화의 블록 고치기 차례) */
export interface EditRow {
  id: number;
  block_index: number;
  kind: "edit" | "undo";
  request: string;
  created_at: string;
  ref_id: number | null;
}

export interface SiblingRow {
  id: string;
  uid: string;
  task_no: string;
  title: string;
}

export async function loadCard(supabase: SupabaseClient, uid: string): Promise<CardRow | null> {
  // 지표 열쇠(unit:<지표 id>)는 카드가 아님 — 지표 초안 화면은 app/(app)/evals/[unit]
  if (subjectOf(uid)?.kind === "unit") return null;
  const { data } = await supabase
    .from("cards")
    .select("id, uid, task_no, title, data, data_rev, team_id, status, eval_unit_id, updated_at, unit:eval_units(name, card_group), team:teams(name)")
    .eq("uid", uid)
    .maybeSingle();
  return data as CardRow | null;
}

/** 읽은 글이 그림 설명인 자료 id — 앞머리를 DB에서 견줘 id만 읽음(글 전문을 화면 서버로 옮기지 않음, 판정 글은 lib/ai/describe.ts isDescribedText와 같은 표지) */
async function loadDescribed(supabase: SupabaseClient, table: "card_materials" | "report_materials", col: "card_id" | "report_id", id: string | number): Promise<Set<string>> {
  const { data } = await supabase.from(table).select("id").eq(col, id).like("parsed_text", `${DESCRIBE_MARK}%`);
  return new Set((data ?? []).map((r: { id: unknown }) => String(r.id)));
}

/** 먼저 끝난 약속을 기다리지 않는 쪽에서 거절돼도 「처리 안 된 거절」로 프로세스가 죽지 않게 표시만(나중에 await하면 그대로 던짐) */
const held = <T,>(p: Promise<T>): Promise<T> => (p.catch(() => {}), p);

/**
 * 과제별 초안 화면 재료 조회: 초안·보고서·카드 전용 자료·앞뒤 과제·목차 순서·부서 잠금·전년 절·평가 근거·최종 점검표·블록 고치기 이력을 한꺼번에,
 * 자료 서명 주소는 자료 목록만, 보고서 추가자료·코멘트는 보고서 행만 기다려 이어서(2026-12-08 속도 2단계 — 예전에는 묶음 전체 뒤).
 * 없는 숫자 다시 세기·그림 판독 확인 전은 초안 행만 오면 시작해 평가 관점·전년 절 읽기와 겹침(recount·imageFiles — 약속, 화면이 기다림).
 * 평가 관점과 다시 세기는 대응표 키를 한 번만 읽어 같이 씀. 모두 로그인 사용자 권한(RLS)으로 읽음.
 */
export async function loadReportCardData(supabase: SupabaseClient, card: CardRow, opts: { year: number; staffView: boolean; storedOnly?: boolean }) {
  const { year, staffView } = opts;
  // 경평 보고서 지표(옮긴 카드는 옮긴 지표 — reportUnitOf, 2026-12-08): 보고서·평가 관점·앞뒤 과제·목차 순서. 카드 전용 자료·점검표는 카드 그대로
  const ru = reportUnitOf(card);
  const draftP = Promise.resolve(
    supabase.from("card_report_drafts").select("spec, warnings, unknown_numbers, model, source_rev, updated_at, outline, outline_status, outline_warnings, outline_model, outline_at, outline_approved_at").eq("card_id", card.id).eq("year", year).maybeSingle(),
  ).then((r) => r.data as DraftRow | null);
  const reportP = Promise.resolve(supabase.from("reports").select("id, status, inputs").eq("eval_unit_id", ru).eq("team_id", card.team_id).eq("year", year).maybeSingle()).then((r) => r.data as ReportRef | null);
  const matsP = Promise.resolve(
    supabase.from("card_materials").select("id, file_name, bytes, storage_path, created_at, parse_status, parse_error, parsed_chars").eq("card_id", card.id).order("created_at", { ascending: false }),
  ).then((r) => (r.data ?? []) as MaterialRowDb[]);
  const scopeP = loadLensScopes(supabase, [card.id]).then((m) => m.get(card.id) ?? { all: [], lens: [] });
  const priorP = loadPriorSections(supabase, ru);
  const lensP = loadLens(supabase, { id: card.id, evalUnitId: ru, data: card.data }, { scope: scopeP });
  // 초안 모양 검사(2026-11-17 3차): 앱 밖에서 깨뜨린 초안은 그리지 않고 「없는 숫자 확인 불가」. 저장된 unknown_numbers·warnings는 앱 밖에서 비울 수 있어 저장 경로와 같은 근거로 다시 셈(던지지 않음)
  const checkP = draftP.then((draft) => ({ ...readDraftSpec(draft?.spec), stored: { unknown: draft?.unknown_numbers, warnings: Array.isArray(draft?.warnings) ? draft.warnings.map(String) : [] } }));
  const recount = held(
    checkP.then(({ spec, issue, stored }) =>
      spec && opts.storedOnly ? storedView(stored) : spec ? recountStored(supabase, card, spec, year, stored, { lens: lensP, linked: scopeP.then((s) => s.all), priorSections: priorP, reportId: reportP.then((r) => r?.id ?? null) }) : issue ? recountFailed(stored, issue) : null,
    ),
  );
  // 그림 수치 확인(2026-12-07 그림 판독): 이 초안 근거 자료(카드 전용 자료·추가자료) 중 판독 확인 전이 있는 파일 — spec만 있으면 됨
  const imageFiles = held(
    checkP.then(({ spec }) => {
      const srcIds = (k: "card" | "report") => (spec?.sources ?? []).filter((s) => s.kind === k).map((s) => s.id);
      return spec ? loadImagePending(supabase, [{ table: "card_materials", ids: srcIds("card") }, { table: "report_materials", ids: srcIds("report") }]) : [];
    }),
  );
  const [draft, report, matRows, { data: sibs }, { data: outlineSort }, locked, priorSections, lens, finalIns, { data: edits }, describedCard, check, [{ data: signed }, reportMats, comments, describedReport], final, finalVersions] = await Promise.all([
    draftP,
    reportP,
    matsP,
    // 앞뒤 과제(‹ ›): 성과관리팀·관리자는 같은 사업 전체(목차 순서), 부서는 자기 부서 안에서(과제번호 순 — compareTaskNo)
    staffView
      ? supabase.from("cards").select("id, uid, task_no, title, eval_unit_id").in("eval_unit_id", reportUnitSources(ru)).eq("status", "active").then((r) => ({ data: r.data && reportCardsOf(ru, r.data) }))
      : supabase.from("cards").select("id, uid, task_no, title, eval_unit_id").in("eval_unit_id", reportUnitSources(ru)).eq("team_id", card.team_id).eq("status", "active").then((r) => ({ data: r.data && reportCardsOf(ru, r.data) })),
    staffView ? supabase.from("report_outline").select("card_id, sort").eq("year", year).eq("eval_unit_id", ru) : Promise.resolve({ data: [] as Array<{ card_id: string; sort: number }> }),
    // 잠금 — 제출·승인 중인 보고서의 과제는 누구도 못 고침(2026-12-10 X-12 — 서버 액션이 같은 판정, DB 트리거 guard_card_report_draft는 부서만)
    reportLockedFor(supabase, card, year),
    priorP,
    lensP,
    // 최종 점검표(보완 점검과 같은 규칙 — 보낸·확인한 것 중 점검월이 가장 늦은 1건) — 구성안 요청의 「월간 점검 보완 요청」과 진행 줄
    latestInspection(supabase, card.id),
    // 블록 고치기 이력(대화 차례 — 직접 고침은 lib/reports/draft-thread.ts가 뺌, 자동 저장마다 한 줄이라 넉넉히 읽음)
    supabase.from("report_draft_edits").select("id, block_index, kind, request, created_at, ref_id").eq("card_id", card.id).eq("year", year).order("created_at", { ascending: false }).limit(80),
    loadDescribed(supabase, "card_materials", "card_id", card.id),
    checkP,
    Promise.all([
      matsP.then(async (rows) => (rows.length ? await supabase.storage.from("card-materials").createSignedUrls(rows.map((m) => m.storage_path), 600) : { data: [] as { signedUrl: string }[] })),
      reportP.then((r) => (r ? listMaterials(supabase, [r.id]) : [])),
      reportP.then((r) => (r ? listComments(supabase, r.id) : [])),
      reportP.then((r) => (r ? loadDescribed(supabase, "report_materials", "report_id", r.id) : new Set<string>())),
    ]),
    // 최종본(2026-12-14 — docs/plan/경평초안-최종본-설계.md §3.5): 활성 판(쪽 보기 배치 포함)과 그림 서명 주소, 올린 판 수(내린 판 포함 — 더보기 「최종본 이력」). 표가 없거나 못 읽으면 없음
    loadActiveFinal(supabase, card.id, year, { layout: true }).then(async (row) => (row ? { row, imageUrl: row.layout ? await finalImageUrls(supabase, { storage_path: row.storage_path, layout: row.layout }) : () => null } : null)),
    listFinals(supabase, card.id, year).then((v) => v.length),
  ]);
  const inspectionLabel = inspectionSourceLabel(followupBasis(finalIns));
  return {
    draft,
    report,
    spec: check.spec,
    brokenSpec: check.issue,
    stored: check.stored,
    recount,
    imageFiles,
    matRows,
    sibs: (sibs ?? []) as SiblingRow[],
    outlineSort: (outlineSort ?? []) as Array<{ card_id: string; sort: number }>,
    locked,
    priorSections,
    lens,
    inspectionLabel,
    signed,
    reportMats,
    comments,
    edits: (edits ?? []) as EditRow[],
    /** 읽은 글이 그림 설명인 자료(카드 전용·보고서 추가자료 id) */
    described: { card: describedCard, report: describedReport },
    /** 활성 최종본(없으면 null)과 그림 주소 */
    final,
    finalVersions,
  };
}

export type ReportCardData = Awaited<ReturnType<typeof loadReportCardData>>;
