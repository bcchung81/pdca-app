import assert from "node:assert/strict";
import { test } from "node:test";
import { type JudgeAnswer, aggregate, blindId, checkJudge, planPairs, sideScores, swapped } from "./ctx-judge-core.ts";

const ans = (x: number, y: number, xs = { 기준: 20, 지적: 10, 근거: 15, 짜임: 10, 분량: 5, 문장: 10 }): JudgeAnswer => {
  const sc = (t: number) => ({ ...xs, 문장: xs.문장 + (t - 70) });
  return { drafts: [{ id: "X", scores: sc(x), total: x, decisive: "" }, { id: "Y", scores: sc(y), total: y, decisive: "" }], winner: x > y ? "X" : y > x ? "Y" : "tie", confidence: "보통" };
};

test("planPairs: 회차 쌍 + 대조군", () => {
  const p = planPairs(["SG-4"], "base", "after", 2);
  assert.deepEqual(p.map((x) => x.id), ["base1-after1", "base2-after2", "base1-base2", "after1-after2"]);
  assert.deepEqual(p.map((x) => x.control), [false, false, true, true]);
  assert.equal(planPairs(["SG-4"], "a", "b", 1).length, 1);
});

test("checkJudge: 합계·승자·범위", () => {
  assert.equal(checkJudge(ans(75, 70)).ok, true);
  const bad = ans(75, 70);
  bad.winner = "Y";
  assert.equal(checkJudge(bad).ok, false);
  const bad2 = ans(75, 70);
  bad2.drafts[0].total = 99;
  assert.equal(checkJudge(bad2).ok, false);
  assert.equal(checkJudge({ drafts: [] }).ok, false);
});

test("sideScores·swapped: 짝수 번째는 X·Y를 바꿔 되돌림", () => {
  assert.equal(swapped(1), false);
  assert.equal(swapped(2), true);
  const plan = planPairs(["U"], "a", "b", 1)[0];
  assert.deepEqual(sideScores({ plan, rep: 1, answer: ans(80, 70) }), { left: 80, right: 70, xWon: true });
  assert.deepEqual(sideScores({ plan, rep: 2, answer: ans(80, 70) }), { left: 70, right: 80, xWon: true });
});

test("aggregate: 승패·평균 차·대조군 뒤집힘·순서 효과", () => {
  const [p1, , c1] = planPairs(["U"], "a", "b", 2);
  const r = aggregate([
    { plan: p1, rep: 1, answer: ans(80, 70) },
    { plan: p1, rep: 2, answer: ans(70, 80) },
    { plan: c1, rep: 1, answer: ans(75, 70) },
    { plan: c1, rep: 2, answer: ans(75, 70) },
  ]);
  assert.equal(r.rows[0].leftWins, 2);
  assert.equal(r.rows[0].meanDiff, 10);
  assert.equal(r.rows[0].control.flips, 1);
  assert.equal(r.rows[0].control.meanAbsDiff, 5);
  assert.equal(r.xWinRate, 0.75);
  assert.equal(blindId("x").length, 8);
});
