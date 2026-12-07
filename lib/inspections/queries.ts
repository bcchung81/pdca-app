import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { InspectionStatus } from "./model.ts";
import { JUDGMENT_COLS, judgmentResult } from "./slim.ts";

/** 붙임2(유관기관 평가보고서 정리) 사례 조각이 적재돼 있는가 — ★사례제안을 AI가 고를 수 있는지 */
export async function peerCasesReady(supabase: SupabaseClient): Promise<boolean> {
  const { count } = await supabase.from("knowledge_chunks").select("chunk_key", { count: "exact", head: true }).eq("unit_type", "peer_case");
  return (count ?? 0) > 0;
}

export interface InspectionRow {
  id: number;
  cardId: string;
  period: string;
  status: InspectionStatus;
  /** 저장된 점검표 jsonb 그대로 — 읽는 쪽이 `readResult`로 정리 */
  result: unknown;
  updatedAt: string;
}

/** 그 달 점검(card_id → 행) */
export async function inspectionsForPeriod(supabase: SupabaseClient, period: string): Promise<Map<string, InspectionRow>> {
  const { data } = await supabase.from("inspections").select("id, card_id, period, status, result, updated_at").eq("period", period);
  return new Map((data ?? []).map((r) => [r.card_id, { id: r.id, cardId: r.card_id, period: r.period, status: r.status, result: r.result, updatedAt: r.updated_at }]));
}

/** 그 달 점검 상태만(card_id → 상태) — 현황 */
export async function inspectionStatusesForPeriod(supabase: SupabaseClient, period: string): Promise<Map<string, { status: InspectionStatus }>> {
  const { data } = await supabase.from("inspections").select("card_id, status").eq("period", period);
  return new Map((data ?? []).map((r) => [r.card_id, { status: r.status }]));
}

/** 점검 목록의 그 달 점검 — result에는 판단만(slim.ts). 옆 창의 점검표는 inspectionDetail로 */
export async function inspectionListForPeriod(supabase: SupabaseClient, period: string): Promise<Map<string, InspectionRow>> {
  const { data } = await supabase.from("inspections").select(`id, card_id, period, status, updated_at, ${JUDGMENT_COLS}`).eq("period", period);
  const rows = (data ?? []) as unknown as Array<Omit<ReceivedDbRow, "card">>;
  return new Map(rows.map((r) => [r.card_id, { id: r.id, cardId: r.card_id, period: r.period, status: r.status, result: judgmentResult(r), updatedAt: r.updated_at }]));
}

/** 점검표 한 건 전체 + 그 판의 저장 시각(옆 창). 읽기 실패는 빈 점검표로 보이지 않게 던짐 */
export async function inspectionDetail(supabase: SupabaseClient, id: number): Promise<{ result: unknown; updatedAt: string } | null> {
  const { data, error } = await supabase.from("inspections").select("result, updated_at").eq("id", id).maybeSingle();
  if (error) throw new Error(`점검표: ${error.message}`);
  return data ? { result: data.result, updatedAt: data.updated_at } : null;
}

/** receivedInspections select 한 행(card 조인은 객체로도 배열로도 옴) */
interface ReceivedDbRow {
  id: number;
  card_id: string;
  period: string;
  status: InspectionStatus;
  updated_at: string;
  card: ReceivedCardJoin | ReceivedCardJoin[];
}
interface ReceivedCardJoin {
  uid: string;
  title: string;
  task_no: string;
  eval_unit_id: string;
  grp: string | null;
}

export interface ReceivedInspection extends InspectionRow {
  card: { uid: string; title: string; taskNo: string; evalUnitId: string; group: string };
}

/** 부서가 받은 점검(보낸 것·확인한 것) 목록 — result에는 판단만(slim.ts, 점검표 전체는 inspectionDetail). 담당자는 RLS로 보낸 것만 보이고, 부서 화면 보기에서도 같게 거릅니다 */
export async function receivedInspections(supabase: SupabaseClient, teamId: number): Promise<ReceivedInspection[]> {
  const { data } = await supabase
    .from("inspections")
    .select(`id, card_id, period, status, updated_at, ${JUDGMENT_COLS}, card:cards!inner(uid, title, task_no, team_id, eval_unit_id, grp:data->>group)`)
    .eq("card.team_id", teamId)
    .neq("status", "draft")
    .order("period", { ascending: false })
    .order("updated_at", { ascending: false });
  return ((data ?? []) as unknown as ReceivedDbRow[]).map((r) => {
    const c = Array.isArray(r.card) ? r.card[0] : r.card;
    return {
      id: r.id,
      cardId: r.card_id,
      period: r.period,
      status: r.status,
      result: judgmentResult(r),
      updatedAt: r.updated_at,
      card: { uid: c.uid, title: c.title, taskNo: c.task_no, evalUnitId: c.eval_unit_id, group: c.grp ?? "" },
    };
  });
}
