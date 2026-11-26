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
import { writeDraft } from "./draft-write.ts";
import { unitOf } from "../../evals/prepare-unit.ts";

export type { DraftSources, ReportDraftState } from "./draft-prepare.ts";

/** BP(우수사례) 표시 켜고 끄기 — 분석 문서 C-5: BP는 사람이 고름. 그 카드를 고칠 수 있는 사람(RLS) */
export async function setReportSectionBp(uid: string, bp: boolean): Promise<ReportDraftState> {
  // 지표 초안(unit:<지표 id>)에는 BP(우수사례 — 주요사업 소항목 표시)가 없음
  if (unitOf(uid)) return { ok: false, message: "지표 초안에는 BP(우수사례) 표시가 없습니다." };
  const me = await requireUser("/reports/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, team_id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const year = Number(currentPeriod().slice(0, 4));
  if (me.role === "dept_user" && (await reportLockedFor(supabase, card, year))) return { ok: false, message: DRAFT_LOCKED_MSG };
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
