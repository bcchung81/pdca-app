// AI 작업 단계 표시(2026-11-25 AI 속도 개선 ⑤ — 마이그레이션 20261125120000_ai_request_phase.sql, docs/design/report-draft.md 「1차 초안 먼저 보기」).
// 경평 집필이 1차 초안을 저장하는 데 성공한 직후 서버가 그 작업의 호출 기록 행(r.ai.id)에 'first_saved'를 남기면, 화면(GET /api/ai/requests → lib/ai/jobs.ts)이
// 자동 고치기·분량 보강이 끝나기 전에 1차 초안을 먼저 그림. 쓰기는 rpc mark_ai_request_phase로만(앱 서버 표지·본인 행). 표시가 실패해도 집필은 그대로 이어감(기록만).
// 이 모듈은 화면 묶음에도 들어감(lib/ai/jobs.ts가 허용값을 씀) — supabase 타입만 씀.

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 단계 허용값(DB check ai_requests_phase_check와 같은 목록 — 20261208110000). writing = API 스트림에서 첫 글 블록이 시작됨(생각을 마치고 답을 쓰는 중 — lib/ai/phase-scope.ts,
 * 2026-12-08 속도 2단계 A3, 작업마다 한 번·first_saved를 덮지 않음), first_saved = 경평 집필 1차 초안 저장됨
 */
export const AI_PHASES = ["first_saved", "writing"] as const;
export type AiPhase = (typeof AI_PHASES)[number];
export const isAiPhase = (v: unknown): v is AiPhase => typeof v === "string" && (AI_PHASES as readonly string[]).includes(v);

/** 단계 표시(고쳤으면 true). 오류·해당 행 없음은 false + 서버 로그 — 부르는 쪽은 결과와 무관하게 집필을 이어감 */
export async function markAiPhase(db: Pick<SupabaseClient, "rpc">, id: number, phase: AiPhase): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("mark_ai_request_phase", { p_id: id, p_phase: phase });
    if (error) {
      console.error("markAiPhase", error.message);
      return false;
    }
    return data === true;
  } catch (e) {
    console.error("markAiPhase", e);
    return false;
  }
}
