import assert from "node:assert/strict";
import { test } from "node:test";
import { evalPagesNotice } from "./eval-pages.ts";

test("평가내용별 쪽 합 알림: 합이 지표 쪽수와 같으면 없음, 다르면 합·쪽수, 빈 칸·할당 쪽수 사정을 덧붙임", () => {
  assert.equal(evalPagesNotice([2, 1.5, 2.5], 6), null);
  assert.equal(evalPagesNotice([0.1, 0.2], 0.3), null, "소수 합 반올림");
  assert.equal(evalPagesNotice([2, 2], 6), "평가내용별 쪽 합 4쪽이 지표 쪽수 6쪽과 다릅니다.");
  assert.equal(evalPagesNotice([2, null, 2], 6), "평가내용별 쪽 합 4쪽이 지표 쪽수 6쪽과 다릅니다(쪽이 빈 평가내용 1개).");
  assert.equal(evalPagesNotice([3, 4], 6, 7), "평가내용별 쪽 합 7쪽이 지표 쪽수 6쪽과 다릅니다(할당 7쪽과는 같음 — 본문 밖 장 몫).");
  assert.equal(evalPagesNotice([3, 3], 6, 7), null, "지표 쪽수와 같으면 할당과 달라도 없음");
  // 견줄 수 없으면 없음
  assert.equal(evalPagesNotice([2, 2], null), null);
  assert.equal(evalPagesNotice([null, null], 6), null);
  assert.equal(evalPagesNotice([], 6), null);
});
