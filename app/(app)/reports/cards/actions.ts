"use server";

import { reportSelectPreview } from "../../../../lib/ai/context.ts";
import type { ReportSelectPreview } from "../../../../lib/ai/progress.ts";
import { requireUser } from "../../../../lib/auth/dal.ts";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../../lib/auth/preview.ts";
import { currentPeriod } from "../../../../lib/cards/view.ts";
import { reportLockedFor } from "../../../../lib/reports/queries.ts";
import { saveDraftRow } from "../../../../lib/reports/draft-store.ts";
import { readSection } from "../../../../lib/reports/section.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { DRAFT_LOCKED_MSG, type DraftSources, type ReportDraftState, prepareDraft, refresh } from "./draft-prepare.ts";
import { fillMgDraftAgain, fillUnitDraftAgain, writeDraft } from "./draft-write.ts";
import { UNIT_CONFIRMED_MSG, prepareUnitDraft, unitGate, unitOf } from "../../evals/prepare-unit.ts";
import { readFillAgainDraft } from "../../../../lib/reports/mg-fill-again.ts";
import { specSources } from "../../../../lib/reports/draft-sources.ts";
import { evSourceIds } from "../../../../lib/reports/draft-recount.ts";
import { EVAL_YEAR } from "../../../../lib/evals/kinds.ts";

export type { DraftSources, ReportDraftState } from "./draft-prepare.ts";

/** BP(우수사례) 표시 켜고 끄기 — 분석 문서 C-5: BP는 사람이 고름. 그 카드를 고칠 수 있는 사람(RLS) */
export async function setReportSectionBp(uid: string, bp: boolean): Promise<ReportDraftState> {
  // 지표 초안(unit:<지표 id>)에는 BP(우수사례 — 주요사업 소항목 표시)가 없음
  if (unitOf(uid)) return { ok: false, message: "지표 초안에는 BP(우수사례) 표시가 없습니다." };
  await requireUser("/reports/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, task_no, team_id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const year = Number(currentPeriod().slice(0, 4));
  // 제출·승인한 보고서의 과제는 누구도(X-12 — prepareDraft와 같음)
  if (await reportLockedFor(supabase, card, year)) return { ok: false, message: DRAFT_LOCKED_MSG };
  const { data: draft } = await supabase.from("card_report_drafts").select("spec, updated_at").eq("card_id", card.id).eq("year", year).maybeSingle();
  const spec = readSection(draft?.spec);
  if (!spec || !draft) return { ok: false, message: "초안이 없습니다." };
  const next = { ...spec, task: { ...spec.task, bp: Boolean(bp) } };
  // 읽은 뒤 그 사이 바뀌었으면 덮지 않음(버전 확인 — lib/reports/draft-store.ts)
  const saved = await saveDraftRow(supabase, { cardId: card.id, year }, { spec: next }, draft.updated_at);
  if (!saved.ok) return { ok: false, message: saved.conflict ? saved.message : "바꾸지 못했습니다(권한을 확인해 주세요)." };
  refresh(uid);
  return { ok: true, message: bp ? "BP 표시를 켰습니다." : "BP 표시를 껐습니다." };
}

/**
 * 경평 초안 과제별 초안(카드 1장 → 평가내용2 소항목 spec) — 「AI로 바로 만들기」. 근거 = 원장 카드(한 해 동안 고친 결과) + 고른 첨부 자료
 * (그 카드의 전용 자료 · 그 카드가 속한 보고서의 추가자료). 번호·마커·숫자 대조는 코드가 정합니다.
 * 그 카드를 고칠 수 있는 사람만(부서는 자기 부서 카드) — 최종 판정은 RLS. 자료도 사용자 권한으로 저장소에서 읽음.
 * 호출 기록 ai_requests.feature = report_section. 2026-11-06부터 백그라운드 작업(시작만 하고 requestId — lib/ai/background.ts, 작업 종류 draft).
 */
export async function runReportSectionDraft(uid: string, sources?: DraftSources): Promise<ReportDraftState> {
  // 지표 초안은 경영관리 엔진이라 바로 만들기가 없음(구성안부터 — 경영관리 카드와 같음)
  if (unitOf(uid)) return { ok: false, message: "지표 초안은 「구성안 만들기」로 시작합니다(평가내용·대주제·절을 먼저 정하고 승인한 뒤 집필)." };
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const p = await prepareDraft(uid, sources);
  if (!p.ok) return p;
  if (p.mg) return { ok: false, message: "경영관리는 「구성안 만들기」로 시작합니다(이 카드가 맡을 평가내용·대주제·절을 먼저 정하고 승인한 뒤 집필)." };
  // 시작만 하고 돌려줌(AI·저장은 after — 화면이 작업 끝을 보고 새로 그림)
  return writeDraft(p);
}

/** 다시 돌릴 초안 행의 열(카드·지표 같은 열 — lib/reports/mg-fill-again.ts readFillAgainDraft) */
const FILL_AGAIN_COLS = "spec, warnings, updated_at, outline, outline_status";

/**
 * 「분량 보강 다시」(2026-12-07 — lib/reports/mg-fill-again.ts): 저장된 경영관리 카드·평가구분 지표 초안에 집필 뒤와 같은 분량 채움 보강만 한 번 더 돌림(집필 없음).
 * 주체 열쇠로 갈래 — unit:<지표 id>면 지표(쓰기 판정 unitGate·확정 중 거절 — prepareUnitDraft), 아니면 카드(prepareDraft의 권한·부서 잠금 + 제출·승인한 보고서는 누구도 — 판 되돌리기와 같음).
 * 주요사업 카드는 대상 아님(보강 경로가 없음). 저장된 초안(블록 목록)과 승인한 구성안이 있어야 하고, 근거는 초안을 만들 때의 것(저장된 근거 목록 — 그 뒤 지운 자료는 뺌, 블록 고치기와 같은 loose).
 * 같은 묶음(경평 초안) 작업이 돌면 시작 때 막음(startAiJob). 시작만 하고 requestId(작업 종류 fill — 보강·저장은 after, draft-write.ts fillMgDraftAgain·fillUnitDraftAgain)
 */
export async function fillReportDraftAgain(uid: string): Promise<ReportDraftState> {
  const unitId = unitOf(uid);
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (unitId) return fillUnitAgain(unitId);
  await requireUser("/reports/cards");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, task_no, team_id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const year = Number(currentPeriod().slice(0, 4));
  if (await reportLockedFor(supabase, card, year)) return { ok: false, message: DRAFT_LOCKED_MSG };
  const { data: row } = await supabase.from("card_report_drafts").select(FILL_AGAIN_COLS).eq("card_id", card.id).eq("year", year).maybeSingle();
  const d = readFillAgainDraft(row);
  if (!d.ok) return d;
  const saved = specSources(d.draft.spec.sources, d.draft.spec.priorKeys);
  const p = await prepareDraft(uid, saved, { loose: saved });
  if (!p.ok) return p;
  return fillMgDraftAgain(p, d.draft);
}

/** 지표 갈래: 쓰기 판정(평가담당·관리자) → 초안·확정 → 근거(저장된 자료 파일, 지운 것은 뺌) → 시작 */
async function fillUnitAgain(unitId: string): Promise<ReportDraftState> {
  const gate = await unitGate(unitId, true);
  if (!gate.ok) return gate;
  const supabase = await createClient();
  const { data: row } = await supabase.from("eval_unit_drafts").select(`${FILL_AGAIN_COLS}, confirmed_at`).eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle();
  if (row?.confirmed_at) return { ok: false, message: UNIT_CONFIRMED_MSG };
  const d = readFillAgainDraft(row);
  if (!d.ok) return d;
  const saved = { card: evSourceIds(d.draft.spec).files, report: [] };
  const p = await prepareUnitDraft(unitId, saved, { loose: saved });
  if (!p.ok) return p;
  return fillUnitDraftAgain(p, d.draft);
}

/**
 * 경평 초안 진행 줄의 「공통 지식」을 실제와 같게(lib/ai/progress.ts draftProgress·blockShapesProgress): 이 카드에 선별 방식이 적용되면 고른 원문 수, 아니면 null(통째로 넣기)
 * + 닮은 순으로 채운 수·통째로 넣은 사유(note).
 * 읽기만 하는 조회라 부서 화면 보기에서도 막지 않음(카드는 RLS로 읽음)
 */
export async function getReportSelectPreview(uid: string): Promise<ReportSelectPreview> {
  // 지표 초안은 공통 지식을 쓰지 않음(D8) — 진행 줄의 「공통 지식」 자리 없음
  if (unitOf(uid)) return { selected: null };
  await requireUser("/reports/cards");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, data").eq("uid", uid).maybeSingle();
  return card ? reportSelectPreview(supabase, { id: card.id, evalUnitId: card.eval_unit_id, data: card.data }) : { selected: null };
}
