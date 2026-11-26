// 지표 초안 블라인드 쌍 심사(ctx-judge-unit.ts)의 순수 부분 — 2026-11-26 XMEAS. 루브릭은 C2(.team/brief-C2.md — 기준25·지적15·근거20·짜임15·분량10·문장15, 100점).
// 쌍: 회차마다 팔 A rN 대 팔 B rN, 대조군(같은 팔 두 회차) A r1 대 A r2·B r1 대 B r2. 쌍마다 reps번 심사하고 홀수 번째는 그대로, 짝수 번째는 X·Y를 바꿔 제시(순서 효과 상쇄).
import { createHash } from "node:crypto";

export const C2_AXES = { 기준: 25, 지적: 15, 근거: 20, 짜임: 15, 분량: 10, 문장: 15 } as const;
export type Axis = keyof typeof C2_AXES;

export interface Side {
  arm: string;
  run: number;
}
export interface PairPlan {
  unit: string;
  id: string;
  left: Side;
  right: Side;
  control: boolean;
}
export interface JudgeAnswer {
  drafts: Array<{ id: "X" | "Y"; scores: Record<Axis, number>; total: number; decisive: string }>;
  winner: "X" | "Y" | "tie";
  confidence: "높음" | "보통" | "낮음";
}

/** 지표마다 쌍 목록(대조군은 회차가 둘 이상일 때) */
export function planPairs(units: readonly string[], a: string, b: string, runs: number): PairPlan[] {
  const out: PairPlan[] = [];
  for (const unit of units) {
    for (let r = 1; r <= runs; r++) out.push({ unit, id: `${a}${r}-${b}${r}`, left: { arm: a, run: r }, right: { arm: b, run: r }, control: false });
    if (runs >= 2) for (const arm of [a, b]) out.push({ unit, id: `${arm}1-${arm}2`, left: { arm, run: 1 }, right: { arm, run: 2 }, control: true });
  }
  return out;
}

/** 몇 번째 심사(1부터)에서 X·Y를 바꾸나 — 짝수 번째 */
export const swapped = (rep: number) => rep % 2 === 0;

/** 답 JSON 스키마(CLI 구조화 출력) */
export function judgeJsonSchema(): object {
  const axis = (max: number) => ({ type: "integer", minimum: 0, maximum: max });
  const draft = {
    type: "object",
    additionalProperties: false,
    required: ["id", "scores", "total", "decisive"],
    properties: {
      id: { type: "string", enum: ["X", "Y"] },
      scores: { type: "object", additionalProperties: false, required: Object.keys(C2_AXES), properties: Object.fromEntries(Object.entries(C2_AXES).map(([k, m]) => [k, axis(m)])) },
      total: { type: "integer", minimum: 0, maximum: 100 },
      decisive: { type: "string" },
    },
  };
  return { type: "object", additionalProperties: false, required: ["drafts", "winner", "confidence"], properties: { drafts: { type: "array", minItems: 2, maxItems: 2, items: draft }, winner: { type: "string", enum: ["X", "Y", "tie"] }, confidence: { type: "string", enum: ["높음", "보통", "낮음"] } } };
}

/** 답 검사: X·Y 하나씩, 항목 범위, 합계 = 항목 합, 승자 = 합계가 큰 쪽(같으면 tie) */
export function checkJudge(raw: unknown): { ok: true; value: JudgeAnswer } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const a = raw as JudgeAnswer;
  if (!a || !Array.isArray(a.drafts) || a.drafts.length !== 2) return { ok: false, errors: ["drafts는 2개"] };
  const ids = a.drafts.map((d) => d.id).sort().join("");
  if (ids !== "XY") errors.push(`id는 X·Y 하나씩(${ids})`);
  for (const d of a.drafts) {
    let sum = 0;
    for (const [k, max] of Object.entries(C2_AXES)) {
      const v = d.scores?.[k as Axis];
      if (!Number.isInteger(v) || v < 0 || v > max) errors.push(`${d.id}.${k} 범위 밖(${v})`);
      else sum += v;
    }
    if (sum !== d.total) errors.push(`${d.id} 합계 ${d.total} ≠ 항목 합 ${sum}`);
  }
  const [x, y] = ["X", "Y"].map((id) => a.drafts.find((d) => d.id === id)?.total ?? 0);
  const expect = x > y ? "X" : y > x ? "Y" : "tie";
  if (a.winner !== expect) errors.push(`승자 ${a.winner} ≠ 합계로 본 승자 ${expect}`);
  return errors.length ? { ok: false, errors } : { ok: true, value: a };
}

export interface Judged {
  plan: PairPlan;
  rep: number;
  answer: JudgeAnswer;
}

/** X·Y → 왼쪽·오른쪽 점수(바꿔 제시한 회차를 되돌림) */
export function sideScores(j: Judged): { left: number; right: number; xWon: boolean | null } {
  const tot = (id: "X" | "Y") => j.answer.drafts.find((d) => d.id === id)!.total;
  const sw = swapped(j.rep);
  return { left: sw ? tot("Y") : tot("X"), right: sw ? tot("X") : tot("Y"), xWon: j.answer.winner === "tie" ? null : j.answer.winner === "X" };
}

/** 지표별 모음: 팔 쌍(A 대 B) 승·패·무와 평균 차(왼쪽 − 오른쪽), 대조군 평균 절대차·승자 뒤집힘, 제시 순서 효과(X가 이긴 비율) */
export function aggregate(js: readonly Judged[]) {
  const units = [...new Set(js.map((j) => j.plan.unit))];
  const rows = units.map((unit) => {
    const mine = js.filter((j) => j.plan.unit === unit);
    const arm = mine.filter((j) => !j.plan.control).map(sideScores);
    const ctl = mine.filter((j) => j.plan.control);
    const flips = [...new Set(ctl.map((j) => j.plan.id))].filter((id) => {
      const w = ctl.filter((j) => j.plan.id === id).map((j) => Math.sign(sideScores(j).left - sideScores(j).right));
      return new Set(w).size > 1;
    }).length;
    const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
    return {
      unit,
      n: arm.length,
      leftWins: arm.filter((s) => s.left > s.right).length,
      rightWins: arm.filter((s) => s.right > s.left).length,
      ties: arm.filter((s) => s.left === s.right).length,
      meanDiff: mean(arm.map((s) => s.left - s.right)),
      control: { n: ctl.length, meanAbsDiff: mean(ctl.map((j) => Math.abs(sideScores(j).left - sideScores(j).right))), flips },
    };
  });
  const decided = js.map(sideScores).filter((s) => s.xWon !== null);
  return { rows, xWinRate: decided.length ? Math.round((decided.filter((s) => s.xWon).length / decided.length) * 1000) / 1000 : null };
}

/** 열쇠 파일 대신 쓸 짧은 해시(묶음 폴더 이름에 팔 이름이 드러나지 않게) */
export const blindId = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);
