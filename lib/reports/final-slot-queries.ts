import "server-only";

// 최종본 조판 자리 모양 읽기(로그인 사용자 권한). 과제가 든 목차 행의 평가단위(지표 옮김 MG_REPORT_MOVES가 있어 cards.eval_unit_id와 다를 수 있음)로
// rpc report_slot_context 한 번 — 목차 줄 전부 + 초안 첫·끝 절 번호(부서 담당자도 다른 팀·미지정 과제 줄을 받음, 접근은 report_outline_context와 같음) → final-slot.ts slotFromContext.
// 머리 판정은 카드 밖 부분(경영관리 R5)·머리 지도와 상관없음(business-layout.ts layoutBusiness — heads는 목차·초안 절만 봄)
import type { SupabaseClient } from "@supabase/supabase-js";
import { type FinalSlot, type SlotContextRow, slotFromContext } from "./final-slot.ts";

const first = <X,>(v: X | X[] | null): X | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/** 그 과제의 조판 자리 모양 — 목차에 없거나 뺐으면 null. 재료 rpc를 못 읽으면 던짐 */
export async function loadCardSlot(supabase: SupabaseClient, card: { id: string }, year: number): Promise<FinalSlot | null> {
  const { data: row } = await supabase.from("report_outline").select("eval_unit_id, included, card:cards!inner(task_no)").eq("card_id", card.id).eq("year", year).maybeSingle();
  const taskNo = first(row?.card as { task_no: string } | { task_no: string }[] | null)?.task_no;
  if (!row?.included || !taskNo) return null;
  const unit = String(row.eval_unit_id);
  const { data: ctx, error } = await supabase.rpc("report_slot_context", { p_eval_unit: unit, p_year: year });
  if (error) throw new Error(`자리 모양 재료를 읽지 못함: ${error.message}`);
  return slotFromContext((ctx ?? []) as SlotContextRow[], taskNo, unit.startsWith("MG-"));
}
