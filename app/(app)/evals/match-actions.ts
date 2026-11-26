"use server";

import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../lib/auth/preview.ts";
import { requireEvalManager } from "../../../lib/evals/access.ts";
import { EVAL_YEAR, evalKindOfUnit } from "../../../lib/evals/kinds.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { revalidateEvalScreens } from "./revalidate.ts";

// 과제 매칭 확정·제외·되돌리기(eval_unit_cards). 평가담당·관리자만(성과관리팀은 보기만).
// 확정한 과제의 원장 JSON만 재료가 됩니다(rpc eval_card_ledgers — 카드 전용 자료·경평 초안은 안 씀, 금기 4). 최종 판정은 RLS(can_write_eval_unit).
// AI가 사업을 고르지 않음 — 슬롯(평가내용 번호)의 사업명은 지표 설정 창(작업대 ?unit=1)에서 사람이 적음. 추천은 화면에 보일 뿐 사람이 눌러야 저장됨.

type Result = { ok: true } | { ok: false; message: string };
const NO_RIGHT = "평가담당·관리자만 과제 매칭을 고칩니다.";

/** confirm = 확정 · reject = 제외 · undo = 되돌리기(회신·규칙에서 온 행은 후보로, 사람이 만든 행은 지움) */
export type MatchDecision = "confirm" | "reject" | "undo";
const DECISIONS: readonly MatchDecision[] = ["confirm", "reject", "undo"];

/** 화면이 보여 준 추천 근거·순위(표시용 메타 — 글자 상한만 지킴) */
export interface MatchNote {
  basis?: string | null;
  rank?: number | null;
}

export async function setEvalMatch(unitId: string, cardId: string, evalNo: number, decision: MatchDecision, note: MatchNote = {}): Promise<Result> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const kind = evalKindOfUnit(typeof unitId === "string" ? unitId : "");
  if (!kind) return { ok: false, message: "지표를 찾을 수 없습니다." };
  const me = await requireEvalManager(kind);
  if (!me) return { ok: false, message: NO_RIGHT };
  if (!DECISIONS.includes(decision)) return { ok: false, message: "처리 종류가 올바르지 않습니다." };
  if (typeof cardId !== "string" || !cardId || cardId.length > 100) return { ok: false, message: "과제를 찾을 수 없습니다." };
  if (!Number.isInteger(evalNo) || evalNo < 0) return { ok: false, message: "평가내용 번호가 올바르지 않습니다." };

  const supabase = await createClient();
  // 슬롯 검사: 평가 기준 방식 지표는 지표 전체(0)만, 사업 방식 지표는 0과 평가내용 번호
  const { data: setting } = await supabase.from("eval_unit_settings").select("evals, meta").eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle();
  if (!setting) return { ok: false, message: "지표 설정을 찾을 수 없습니다." };
  if (evalNo > 0) {
    const nos = (Array.isArray(setting.evals) ? setting.evals : []).map((e) => (e as { no?: unknown })?.no);
    const project = (setting.meta as { itemMode?: unknown } | null)?.itemMode === "project";
    if (!project) return { ok: false, message: "이 지표는 평가내용별로 과제를 나누지 않습니다." };
    if (!nos.includes(evalNo)) return { ok: false, message: `평가내용 ${evalNo}이 이 지표에 없습니다.` };
  }

  const key = { eval_unit_id: unitId, year: EVAL_YEAR, card_id: cardId, eval_no: evalNo };
  const { data: existing, error: readErr } = await supabase.from("eval_unit_cards").select("method").match(key).maybeSingle();
  if (readErr) {
    console.error("setEvalMatch 읽기", readErr.code ?? "", readErr.message);
    return { ok: false, message: "매칭을 읽지 못했습니다." };
  }

  const done = (res: { error: { code?: string; message: string } | null; data?: unknown[] | null }, what: string): Result => {
    if (res.error || (res.data && res.data.length === 0)) {
      console.error("setEvalMatch", what, res.error?.code ?? "", res.error?.message ?? "0 rows");
      return { ok: false, message: "저장하지 못했습니다." };
    }
    revalidateEvalScreens(unitId);
    return { ok: true };
  };

  if (decision === "undo") {
    if (!existing) return { ok: true };
    if (existing.method === "human") return done(await supabase.from("eval_unit_cards").delete().match(key).select("card_id"), "지우기");
    return done(await supabase.from("eval_unit_cards").update({ status: "auto", confirmed_by: null, confirmed_at: null }).match(key).select("card_id"), "되돌리기");
  }

  // 새 행이거나 기존 행을 확정·제외로 바꿈 — 과제는 원장 rpc가 돌려주는 활성 카드여야 함(보관·없는 과제 거절)
  const { data: ledger, error: rpcErr } = await supabase.rpc("eval_card_ledgers", { p_ids: [cardId] });
  if (rpcErr || !Array.isArray(ledger) || ledger.length === 0) return { ok: false, message: "활성 과제를 찾을 수 없습니다." };

  const status = decision === "confirm" ? "confirmed" : "rejected";
  const decided = { status, confirmed_by: me.id, confirmed_at: new Date().toISOString() };
  if (existing) return done(await supabase.from("eval_unit_cards").update(decided).match(key).select("card_id"), "갱신");
  const basis = typeof note.basis === "string" ? note.basis.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
  const rank = typeof note.rank === "number" && Number.isInteger(note.rank) && note.rank >= 1 && note.rank <= 1000 ? note.rank : null;
  return done(await supabase.from("eval_unit_cards").insert({ ...key, ...decided, method: "human", basis, rank }).select("card_id"), "넣기");
}
