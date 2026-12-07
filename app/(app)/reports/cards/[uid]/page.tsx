import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DraftWorkspace } from "../../../../../components/reports/draft-workspace";
import { cardOutline } from "../../../../../lib/ai/writer.ts";
import { mgLinkIndex } from "../../../../../lib/ai/run.ts";
import { requireUser } from "../../../../../lib/auth/dal.ts";
import { deptScope } from "../../../../../lib/auth/scope.ts";
import { currentPeriod } from "../../../../../lib/cards/view.ts";
import { isMgmtCard } from "../../../../../lib/cards/mgmt-card.ts";
import { returnTarget, safeReturn, withReturn } from "../../../../../lib/nav/return-to.ts";
import { isPreviewUrl } from "../../../../../lib/auth/preview-url.ts";
import { pageTimer } from "../../../../../lib/ops/page-timing.ts";
import { blockShapeCode, shapeMenu, shapeRules } from "../../../../../lib/reports/block-shape.ts";
import { planMatch, readComposition } from "../../../../../lib/reports/composition.ts";
import { draftFileChangeLabel, draftFileChanges } from "../../../../../lib/reports/draft-changed.ts";
import { LENS_LABEL } from "../../../../../lib/reports/lens.ts";
import { loadBizRefs } from "../../../../../lib/reports/mg-biz-queries.ts";
import { readDraftSpec, recountFailed } from "../../../../../lib/reports/draft-recount.ts";
import { recountStored } from "../../../../../lib/reports/draft-recount-queries.ts";
import { createClient } from "../../../../../lib/supabase/server.ts";
import { bizChoicesOf, bizStaleLabel, bizStaleOf, cardCommentsOf, cardRefs, checkNeedsOf, menuOf, neighborsOf, outlineDataOf, priorChoices, sourceFilesOf, threadOf, usedOf } from "./derive.ts";
import { loadCard, loadReportCardData } from "./load.ts";
import { fillAgainVisible } from "../../../../../lib/reports/mg-fill-again.ts";
import { ReportCardPreview } from "./report-card-preview";
import { ReportFontNotice } from "../../../../../components/reports/report-font-status";
import { ReportToolbar, ReportToolbarEnd } from "./report-card-toolbar";
import { imageCheckTodos, loadImagePending } from "../../../materials/image-pending-load.ts";

export const metadata: Metadata = { title: "과제별 초안 · 경평 초안 · 경평AI비서" };
// Vercel Pro 최대 800초 — 과제별 초안은 판면 맞추기 두 번까지 돌면 300초에 가까움, Hobby 플랜(최대 300초)에서는 배포가 거절되므로 운영은 Pro
export const maxDuration = 800;

/**
 * 경평 초안 · 과제별 초안(카드 1장 → 평가내용2 소항목). 한 해 동안 고친 과제관리카드(원장)와 고른 첨부 자료(카드 전용 자료·그 보고서
 * 추가자료)로 2025년도 경영실적보고서 최종본 양식의 소항목 초안을 만들고 봅니다. 원장 편집·AI 작성지원 같은 원장 기능은 두지 않습니다.
 * 그 카드를 볼 수 있는 사람은 보고(RLS), 고칠 수 있는 사람(부서는 자기 부서 카드)은 만듭니다.
 * 화면은 과제원장 전체 페이지와 같은 짜임(늘 전체 보기 — 좌측 메뉴 없음): 머리 한 줄 → 왼쪽 도구줄 + 보고서 미리보기, 오른쪽 「AI 초안」 대화(요청 → 짧은 답,
 * 2026-11-04)와 머리 폴더 단추로 바꿔 여는 「근거 자료」·답의 「구성안 고치기」로 여는 구성안 편집(components/reports/draft-workspace.tsx).
 * ?from은 연 목록으로 돌아갈 주소(머리 오른쪽 위 목록 아이콘) — 앞뒤 과제(‹ ›)는 같은 from을 이어받고, 다른 화면으로 가는 더보기 메뉴는 이 화면 주소로 되돌아옵니다.
 * 성과관리팀·관리자가 ?team=으로 오면 부서 화면 보기(읽기 전용 — 부서 경평 초안 /my/report?team=에서 들어옴): 팀을 못 찾아도 읽기 전용으로 둡니다.
 * 조회는 load.ts, 파생 값은 derive.ts(대화 차례·할 일은 lib/reports/draft-thread.ts), 도구줄·미리보기는 report-card-*.tsx에 있고 이 파일은 권한·부서 화면 보기 판단과 조립만 합니다.
 */
export default async function ReportCardPage({ params, searchParams }: PageProps<"/reports/cards/[uid]">) {
  const { uid } = await params;
  const sp = await searchParams;
  const from = safeReturn(sp.from);
  // 단계 시간 한 줄 로그(lib/ops/page-timing.ts — 2026-12-07 속도 P0): gate·card·data·recount·biz·image
  const timer = pageTimer("/reports/cards/[uid]");
  const me = await requireUser(`/reports/cards/${uid}`);
  const staff = me.role !== "dept_user";
  // 부서 화면 보기(deptView — 아래 preview는 초안 미리보기 노드라 이름을 달리 둠): ?team=이 있으면 팀을 못 찾아도 읽기 전용(fail-closed)
  // ?team=이 없어도 돌아갈 주소(from)가 부서 화면 보기 주소면 그 team으로 부서 화면 보기(2026-12-07 UXR #1 방어 — team을 떨어뜨린 링크로 와도 쓰기 화면이 열리지 않게)
  const fromTeam = from && isPreviewUrl(from) ? (new URL(from, "http://local").searchParams.get("team") ?? "") : "";
  const teamParam = (Array.isArray(sp.team) ? sp.team[0] : sp.team) || fromTeam;
  const scope = staff && teamParam ? await deptScope(me, { ...sp, team: teamParam }) : null;
  const deptView = Boolean(scope);
  const viewTeam = scope?.team ?? null;
  // 부서 화면 보기에서 이어지는 링크에 붙일 쿼리(카드·과제별 초안·보고서 검토도 읽기 전용으로 열림)
  const teamQ = deptView ? `team=${encodeURIComponent(teamParam)}` : "";
  const teamQs = teamQ ? `?${teamQ}` : "";
  // 성과관리팀 화면 그대로(부서 화면 보기면 부서 담당자처럼 — 앞뒤 과제는 그 부서 안에서 과제번호 순)
  const staffView = staff && !deptView;
  timer.mark("gate");
  const supabase = await createClient();
  const card = await loadCard(supabase, uid);
  if (!card) notFound();
  timer.mark("card");
  // 경영관리 카드(2026-10-09 R3): 평가내용 → 대주제 → 절 — 구성안부터(바로 만들기 없음), 판면 어림·사업 조판 없음, 전년 절은 구성안이 평가내용으로 고름
  const mg = isMgmtCard(card.data);
  const year = Number(currentPeriod().slice(0, 4));
  const { draft, report, matRows, sibs, outlineSort, locked, priorSections, lens, inspectionLabel, signed, reportMats, comments, edits, described } = await loadReportCardData(supabase, card, { year, staff, staffView });
  timer.mark("data");
  const prior = priorChoices(card.data, priorSections);
  const { cardFiles, reportFiles } = sourceFilesOf({ matRows, signed, report, reportMats, described }, card.id);

  // 초안 모양 검사(2026-11-17 3차): 앱 밖에서 깨뜨린 초안(빈 행 객체·null·글이 아닌 칸·한도를 크게 넘는 글)은 그리지 않고 「없는 숫자 확인 불가」 — 화면은 초안 없이 뜸
  const { spec, issue: brokenSpec } = readDraftSpec(draft?.spec);
  // 칠할 없는 숫자 = 저장값 ∪ 다시 센 값, 저장값에 없던 숫자가 있으면 경고의 없는 숫자 줄을 바꿔 알림(정상 초안은 저장값 그대로)
  const stored = { unknown: draft?.unknown_numbers, warnings: Array.isArray(draft?.warnings) ? draft.warnings.map(String) : [] };
  // 경영관리 카드만: 참고할 주요사업 경평 초안 후보(그 카드를 읽을 수 있는 사람에게만 DB 함수가 돌려줌 — 없거나 오류면 빈 목록이라 주요사업 화면·권한 없는 사람은 그대로)
  // 없는 숫자 다시 세기(2026-11-16): 저장된 unknown_numbers·warnings는 앱 밖에서 비울 수 있어 저장 경로와 같은 근거로 다시 셈(lib/reports/draft-recount*.ts) — 근거 읽기·다시 세기가 실패하면 막힘(던지지 않음)
  // 그림 수치 확인(2026-12-07 그림 판독): 이 초안 근거 자료(카드 전용 자료·추가자료) 중 판독 확인 전이 있는 파일 — spec만 있으면 되므로 같은 묶음에서 병렬(속도 P1)
  const srcIds = (k: "card" | "report") => (spec?.sources ?? []).filter((s) => s.kind === k).map((s) => s.id);
  const [bizRows, recount, imageFiles] = await Promise.all([
    timer.wrap("biz", mg ? loadBizRefs(supabase, card.id, year) : Promise.resolve([])),
    timer.wrap("recount", spec ? recountStored(supabase, card, spec, year, stored, { lens, priorSections, reportId: report?.id ?? null }) : Promise.resolve(brokenSpec ? recountFailed(stored, brokenSpec) : null)),
    timer.wrap("image", spec ? loadImagePending(supabase, [{ table: "card_materials", ids: srcIds("card") }, { table: "report_materials", ids: srcIds("report") }]) : Promise.resolve([])),
  ]);
  const biz = bizChoicesOf(bizRows, { spec, cardText: mg ? cardOutline(card.data as Record<string, unknown>) : "", unitId: card.eval_unit_id, linkIndex: mg ? mgLinkIndex() : [] });
  const bizStale = bizStaleLabel(bizStaleOf(spec, bizRows));
  // 집필 뒤 첨부가 바뀜(지워진 근거 파일·초안 뒤 올린 파일 — 참고 등급 칩, 두 트랙 같은 부품)
  const asNow = (f: (typeof cardFiles)[number]) => ({ id: f.id, name: f.fileName, createdAt: f.createdAt, attachable: f.attachable });
  const changed = draftFileChangeLabel(draftFileChanges({ sources: spec?.sources, at: draft?.updated_at ? String(draft.updated_at) : null, card: cardFiles.map(asNow), report: reportFiles?.map(asNow) ?? null }));
  // 구성안(재료표·짜임 — 담당자가 보고 고친 뒤 승인하면 그 짜임대로 집필)
  const composition = readComposition(draft?.outline);
  const outlineModule = composition?.module ?? spec?.module ?? 1;
  const own = !staff && card.team_id === me.team?.id;
  const canWrite = card.status === "active" && (staff || own) && !locked && !deptView;
  const stale = Boolean(draft && draft.source_rev !== null && draft.source_rev !== card.data_rev);
  const warnings: string[] = recount?.warnings ?? stored.warnings;
  const unknown: string[] = recount?.unknown ?? [];
  // 다시 세지 못한 까닭(초안 모양이 깨졌거나 근거·다시 세기 실패) — 도구줄 막힘 표지·미리보기 안내
  const recountFail = recount?.failed ?? null;
  const { unit, team } = cardRefs(card);
  const back = returnTarget(sp.from, staffView ? "/reports/cards" : viewTeam ? `/my/report?team=${viewTeam.id}` : "/my/report");
  const { prev, next } = neighborsOf(sibs, outlineSort, staffView, uid);

  // 앞뒤 과제(‹ ›)는 지금 받은 from을 그대로 이어받아(같은 목록으로 돌아감), 다른 화면으로 가는 메뉴는 이 초안 화면 주소로 돌아옴
  const self = (u: string) => withReturn(`/reports/cards/${u}${teamQs}`, from);
  // 머리 글: 주요사업은 묶음 이름(주요사업N), 경영관리는 지표명(묶음 id 경영관리N은 식별자라 화면 글자로 쓰지 않음)
  const group = mg ? (unit?.name ?? card.eval_unit_id) : (unit?.card_group ?? card.eval_unit_id);
  // 분량 보강 다시: 잠김은 부서만이 아니라 누구에게나(제출·승인한 보고서 — 서버 fillReportDraftAgain도 같은 판정)
  const fill = fillAgainVisible({ mg, hasSpec: Boolean(spec?.blocks?.length), outlineApproved: draft?.outline_status === "approved" && Boolean(composition?.mg), canWrite, locked: report?.status === "submitted" || report?.status === "approved" });
  const menu = menuOf({ uid, teamQs, selfHref: `/reports/cards/${uid}${teamQs}`, reportId: report?.id ?? null, staffView, mg, evalUnitId: card.eval_unit_id, hasSpec: Boolean(spec), version: draft?.updated_at ? String(draft.updated_at) : null, module: spec?.module ?? 1, fill });

  // 오른쪽 「AI 초안」 대화: 저장된 구성안·초안·블록 고치기 이력으로 차례, 예전 점검 결과(채울 자료·확인할 것)는 마지막 답의 할 일 하나로(2026-11-04)
  const needs = checkNeedsOf(spec, card.data);
  const outline = outlineDataOf(composition, draft, spec, outlineModule, card.data);
  const imageChecks = imageCheckTodos(imageFiles, `/reports/cards/${uid}${teamQs}`);
  const thread = threadOf({ uid, composition, outline, draft, spec, stale, edits, needs, warnings, comments: cardCommentsOf(comments, uid), year, locked, staff, deptView, teamQs, report, imageChecks });
  // 올해 계량 실적은 카드 원장에서 읽음 — 결손 지표는 카드 화면(AI 작성지원 「실적 반영」)으로 보냄(2026-11-02)
  const cardHref = withReturn(`/cards/${uid}${teamQs}`, `/reports/cards/${uid}${teamQs}`);
  timer.done();

  // 과제원장 전체 페이지처럼 늘 전체 보기(좌측 메뉴·화면 탭 없음 — lib/full-view.ts). 화면 상태(탭·근거 선택·요청)는 작업 공간 부품이 들고 있음
  return (
    <DraftWorkspace
      key={uid}
      uid={uid}
      userId={me.id}
      title={card.title}
      taskNo={card.task_no}
      group={group}
      place={mg ? `${year}년도 경영실적보고서(경영관리) · ${group} · ${team?.name ?? ""}` : `${year}년도 경영실적보고서 · ${group} ${unit?.name ?? ""} · ${team?.name ?? ""}`}
      back={back}
      prev={prev ? { href: self(prev.uid), taskNo: prev.task_no, title: prev.title } : null}
      next={next ? { href: self(next.uid), taskNo: next.task_no, title: next.title } : null}
      menu={menu}
      canWrite={canWrite}
      locked={locked}
      hasSpec={Boolean(spec)}
      thread={thread}
      cardHref={cardHref}
      admin={me.role === "admin"}
      toolbar={
        <>
          <ReportFontNotice />
          <ReportToolbar spec={spec} draft={draft} composition={composition} stale={stale} unknown={unknown} bizStale={bizStale} changed={changed} recountFail={recountFail} broken={Boolean(brokenSpec)} imagePending={{ count: recount?.imagePending?.length ?? 0, href: imageChecks[0]?.href ?? null }} />
        </>
      }
      toolbarEnd={<ReportToolbarEnd uid={uid} spec={spec} canWrite={canWrite} />}
      preview={<ReportCardPreview spec={spec} unknown={unknown} imagePending={recount?.imagePending ?? []} weak={needs.weakSentences} canWrite={canWrite} hasOutline={Boolean(composition)} broken={brokenSpec} />}
      outline={outline}
      match={composition ? planMatch(composition, spec?.blocks ?? []) : []}
      // 처음 볼 판(2026-09-28 사용자 요구): 초안이 있으면 늘 초안, 초안 없이 구성안만 있으면 구성안 판면
      defaultView={spec ? "draft" : composition ? "outline" : "draft"}
      version={spec && spec.version === 3 && spec.blocks?.length && draft?.updated_at ? String(draft.updated_at) : null}
      humanEdits={spec?.humanEdits ?? []}
      mg={mg}
      // 「다른 모양으로」(2026-10-12): 고칠 수 있는 블록 목록 초안만. 근거 조건은 구성안이 있으면 그 재료로 미리 표시(없으면 요청 때 서버가 봄)
      shapeMenu={canWrite && spec?.version === 3 && spec.blocks?.length ? shapeMenu(mg, composition ? shapeRules(mg, composition) : null) : undefined}
      blockCodes={spec?.blocks?.map(blockShapeCode)}
      cardFiles={cardFiles}
      reportFiles={reportFiles}
      used={usedOf(spec, draft)}
      biz={biz}
      outlineBiz={composition?.sources?.biz}
      bizStale={bizStale}
      reportHref={own ? "/my/report" : deptView ? `/my/report${teamQs}` : null}
      deptView={deptView}
      prior={{ options: prior.options, initial: Array.isArray(spec?.priorKeys) ? spec.priorKeys : prior.auto, auto: prior.auto }}
      lens={lens.map((x) => ({ group: LENS_LABEL[x.group], title: x.title }))}
      inspection={inspectionLabel}
    />
  );
}
