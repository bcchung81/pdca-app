import assert from "node:assert/strict";
import test from "node:test";
import { cardReportHref } from "./report-href.ts";

test("부서 화면 보기(team 있음)면 과제별 초안 링크에도 team을 이음 — 목록 행 링크와 같은 꼴", () => {
  assert.equal(cardReportHref("abc", "/my?team=5&peek=abc", "5"), `/reports/cards/abc?team=5&from=${encodeURIComponent("/my?team=5&peek=abc")}`);
});

test("team이 없으면 예전 주소 그대로", () => {
  assert.equal(cardReportHref("abc", "/cards?peek=abc", null), `/reports/cards/abc?from=${encodeURIComponent("/cards?peek=abc")}`);
  assert.equal(cardReportHref("abc", "/cards/abc", ""), `/reports/cards/abc?from=${encodeURIComponent("/cards/abc")}`);
});
