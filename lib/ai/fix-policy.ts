// 경평 집필 자동 고치기 판단(순수, 2026-10-10 개선 계획 B2b·B2d — 병목 실측: 평가 라운드 28건 모두 고치기를 한 번 더 돌아 집필 중앙 490초·최대 744초).
// ① 판면·올해 실적·짜임·제목 폭 문제만 고치기를 부름(문장 문제만이면 경고로 남김 — 제목 폭은 2026-10-28) ② 남은 시간이 1차 호출 시간 × 1.1보다 짧으면 건너뜀 —
// 함수 시간 제한(maxDuration 800초)에서 끊기면 1차·2차 결과를 모두 잃으므로(1차 초안은 lib/ai/run.ts onFirst로 먼저 저장).

import { fitReport, fitScore } from "../reports/fit.ts";
import type { SectionCheck } from "../reports/section.ts";

/** 고치기를 시작해도 되는 마지막 시각(ms) — 서버 액션 진입(Prepared.entryAt — 준비 포함, 2026-12-10 X-01)부터, 진입 시각이 없으면 집필 호출 시작부터. 800초 함수 제한에서 저장 여유를 뺌 */
export const FIX_DEADLINE_MS = 690_000;

/**
 * 이 환경의 고치기 기한 — 함수 시간 제한이 있는 Vercel에서만 FIX_DEADLINE_MS, 그 밖(로컬 개발·연기 시험)은 제한 없음(Infinity).
 * 2026-10-10 실검증: 로컬 CLI 바로 만들기 1차가 507초라 Vercel용 기한에 걸려 고치기를 건너뛰고 판면 83%·짜임 경고인 초안이 저장됐음(계획서 §10 E1)
 */
export function fixDeadlineMs(env: Record<string, string | undefined> = process.env): number {
  return env.VERCEL ? FIX_DEADLINE_MS : Infinity;
}

/** 1차 호출 시간으로 고치기 호출 시간을 어림하는 배수 */
const FIX_COST = 1.1;

export interface FirstIssues {
  need: string | null;
  year: number;
  compose: number;
  prose: number;
  /** 소항목 제목 한 줄 폭 문제 수(lib/reports/title-checks.ts subTitleIssues — 2026-10-28, 고치기 요청은 제목만 줄이라고 함). 없으면 0 */
  title?: number;
}

export type FixDecision = { fix: true } | { fix: false; reason: "none" | "prose-only" | "time" };

/** elapsedMs = 서버 액션 진입(Prepared.entryAt)부터 지금까지 — 진입 시각이 없으면 집필 호출 시작부터, firstMs = 1차 호출에 걸린 시간 */
export function shouldFix(issues: FirstIssues, elapsedMs: number, firstMs: number, deadlineMs = FIX_DEADLINE_MS): FixDecision {
  const structural = Boolean(issues.need) || issues.year > 0 || issues.compose > 0 || (issues.title ?? 0) > 0;
  if (!structural) return { fix: false, reason: issues.prose > 0 ? "prose-only" : "none" };
  if (!canFixAgain(elapsedMs, firstMs, deadlineMs)) return { fix: false, reason: "time" };
  return { fix: true };
}

/**
 * 한 번 더 부를 시간이 있나 — 지금까지 걸린 시간 + 직전 호출 시간 × 1.1 ≤ 기한. 첫 고치기(shouldFix)와 「판면만 한 번 더」(lib/ai/run.ts)가 같이 씀.
 * 예전 「판면만 한 번 더」는 170초(함수 제한 300초 시절 값) 안일 때만이라 평가 75건 중 2번만 돌았음 — 돌았어야 할 18건(고른 판이 ±4~8% 밖)을 막았음(계획서 §10 E7)
 */
export function canFixAgain(elapsedMs: number, lastCallMs: number, deadlineMs = FIX_DEADLINE_MS): boolean {
  return elapsedMs + lastCallMs * FIX_COST <= deadlineMs;
}

/**
 * 1차 초안을 먼저 저장하고 고치기를 이어 갈지(lib/ai/run.ts callReportSectionFitted — 2026-10-10 B2a 「고치기 도중 끊겨도 1차 초안이 남게」).
 * 고칠 것이 없으면(decision.fix false) false — onFirst를 부르지 않음(1차는 부르는 쪽의 최종 저장이 씀). onFirst가 없으면 true,
 * 있으면 그 답(false = 저장 충돌 등 — 고치지 않고 멈춤). onFirst가 던지면 기록만 하고 true(1차 저장 실패가 고치기를 막지 않음 — 최종 저장이 다시 씀)
 */
export async function continueAfterFirst<T>(decision: FixDecision, onFirst: ((first: T) => Promise<boolean>) | undefined, first: T): Promise<boolean> {
  if (!decision.fix) return false;
  if (!onFirst) return true;
  try {
    return await onFirst(first);
  } catch (e) {
    console.error("callReportSectionFitted onFirst", e);
    return true;
  }
}

/**
 * 고친 판 고르기 점수(낮을수록 좋음) = 판면 점수 + 문제 하나마다 무게. 기준 사다리(근거 > 판면 > 올해 실적 > 짜임 > 문장)를 따라
 * 없는 숫자 하나 = 50(≈ 넘침 25mm — 2026-10-10 계획서 §10 E3: 예전에는 없는 숫자를 안 셈 — 고치기가 근거 없는 숫자를 새로 만들어도 그 판을 고를 수 있었음),
 * 올해 실적 문제 40(판면이 조금 나빠져도 올해 실적을 고친 쪽), 짜임 문제(이 과제만의 요소 없음) 20, 제목 폭(한 줄 넘침 — 2026-10-28) 20, 문장 문제 10
 */
export const SCORE_WEIGHT = { unknown: 50, year: 40, compose: 20, title: 20, prose: 10 } as const;
export function draftScore(c: Pick<SectionCheck, "spec" | "unknownNumbers" | "yearIssues" | "composeIssues" | "proseIssues"> & Partial<Pick<SectionCheck, "titleIssues">>): number {
  return (
    fitScore(fitReport(c.spec)) +
    c.unknownNumbers.length * SCORE_WEIGHT.unknown +
    c.yearIssues.length * SCORE_WEIGHT.year +
    c.composeIssues.length * SCORE_WEIGHT.compose +
    (c.titleIssues?.length ?? 0) * SCORE_WEIGHT.title +
    c.proseIssues.length * SCORE_WEIGHT.prose
  );
}

/**
 * 집필 AI 기록(ai_requests.timings)에 남길 값 — 전체·1차·고치기·「판면만 한 번 더」 ms와 고친 횟수, 고치기를 건너뛴 이유(계획서 §10 E5).
 * 없는 값은 키째 뺌(시간이 없는 단계와 0초를 구분).
 * issues = shouldFix가 본 1차 초안의 문제(2026-12-08 측정 — 어떤 사유가 고치기를 부르는지): why_need는 판면 판정 값, 나머지는 문제 수(0이면 뺌)
 */
export function draftTimings(callMs: number, passes: number, trace: { firstMs?: number; fixMs?: number; againMs?: number; skipped?: string; issues?: FirstIssues }): Record<string, number | string> {
  return {
    ...Object.fromEntries(Object.entries(trace.issues ?? {}).flatMap(([k, v]) => (v ? [[`why_${k}`, v]] : []))),
    call: callMs,
    passes,
    ...(trace.firstMs ? { first: trace.firstMs } : {}),
    ...(trace.fixMs ? { fix: trace.fixMs } : {}),
    ...(trace.againMs ? { again: trace.againMs } : {}),
    ...(trace.skipped ? { skip: trace.skipped } : {}),
  };
}
