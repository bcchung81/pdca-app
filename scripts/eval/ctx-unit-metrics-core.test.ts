import assert from "node:assert/strict";
import { test } from "node:test";
import { offBand, unitMetrics, warningHits } from "./ctx-unit-metrics-core.ts";

test("warningHits: 앞머리 경고의 보기 수(외 N 포함), 다른 경고는 무시", () => {
  const w = ["다른 사업의 숫자: 12건 / 3억원 — 확인해 주세요", "계획 수치 완료형: 95% 외 2 — 계획으로", "판면: 넘침"];
  assert.equal(warningHits(w, "다른 사업의 숫자"), 2);
  assert.equal(warningHits(w, "계획 수치 완료형"), 3);
  assert.equal(warningHits(w, "없는 앞머리"), 0);
});

test("offBand: 배정 ±25% 밖만", () => {
  assert.deepEqual(offBand([{ no: 1, pages: 1, est: 1.3 }, { no: 2, pages: 2, est: 2.4 }, { no: 3, pages: 1, est: null }]), [1]);
});

test("unitMetrics: 행·설정·CLI 기록으로 지표", () => {
  const row = {
    spec: { blocks: [{ t: "【확인: 올해 실적】" }, { t: "【확인: x】" }], mg: { parts: [{ evalNo: 1 }, { evalNo: 1 }] } },
    warnings: ["다른 사업의 숫자: 7건 — x"],
    unknown_numbers: ["12", "3.4%"],
    outline: { materials: [{ found: true }, { found: false }, { found: true }, { found: true }] },
  };
  const m = unitMetrics(row, { evals: [{ no: 1 }, { no: 2 }], assigned: 4, est: 3.5, items: [{ no: 1, pages: 2, est: 3.5 }], cli: [{ chars: 1000 }, { chars: 500, error: "x" }] });
  assert.equal(m.unknown, 2);
  assert.equal(m.otherItem, 1);
  assert.equal(m.planDone, 0);
  assert.deepEqual(m.quotes, { found: 3, total: 4, rate: 0.75 });
  assert.deepEqual(m.needItems, [2]);
  assert.deepEqual(m.volume, { assigned: 4, est: 3.5, ratio: 0.88, offBand: [1] });
  assert.equal(m.confirmMarks, 2);
  assert.deepEqual(m.input, { calls: 2, chars: 1500, first: 1000, errors: 1 });
  assert.equal(unitMetrics(null, { evals: [{ no: 1 }], assigned: null, est: null, items: [], cli: [] }).needItems.length, 1);
});
