// 평가구분 요청 크기 표 줄·등급·막는 지표 판정(순수 — server-only import 없음, 서버 액션·화면 부품·시험이 같이 씀).
// lib/evals/estimate.ts는 서버 조립 코드(lib/ai/run.ts)를 불러오므로 클라이언트가 가져올 수 있게 이 모듈로 나눔(estimate.ts가 다시 내보냄).

import { INPUT_BUDGET } from "../ai/budget.ts";

/** 요청 크기 등급(over = 상한을 넘어 checkBudget이 멈춤) */
export type SizeLevel = "ok" | "near" | "over";

export interface SizeRow {
  unitId: string;
  label: string;
  before: number;
  after: number;
  ratio: number;
  level: SizeLevel;
}

/** 알림 기준(상한의 80% — 2026-11-27 사용자 결정 Q2: 100%를 넘으면 막고 80%부터 알림) */
export const NEAR_RATIO = 0.8;

/** 글자 수 → 등급(over = 상한을 넘어 checkBudget이 멈춤) */
export const sizeLevel = (total: number): SizeLevel => (total > INPUT_BUDGET ? "over" : total >= INPUT_BUDGET * NEAR_RATIO ? "near" : "ok");

/** 막는 지표: 바꾼 뒤 over이고 바꾸기 전보다 커진 것(이미 넘던 지표를 줄이는 변경은 안 막음) */
export const blockedRows = (rows: readonly SizeRow[]): SizeRow[] => rows.filter((r) => r.level === "over" && r.after > r.before);
