import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUsageView, usageHref, type UsageQuery } from "./usage-href.ts";

const cur: UsageQuery = { period: "2026-11", view: "feature", user: "", feature: "", status: "", n: 0 };

test("parseUsageView: 모르는 값·빈 값은 기능별", () => {
  assert.equal(parseUsageView(""), "feature");
  assert.equal(parseUsageView("x"), "feature");
  assert.equal(parseUsageView("recent"), "recent");
  assert.equal(parseUsageView("user"), "user");
});

test("usageHref: 기본 탭은 주소에 안 넣음", () => {
  assert.equal(usageHref(cur), "/admin/usage?period=2026-11");
});

test("usageHref: 탭을 바꿔도 월·거르기·더 보기 값을 이어받음", () => {
  const c = { ...cur, view: "recent" as const, user: "u1", status: "error", n: 200 };
  assert.equal(usageHref(c, { view: "user" }), "/admin/usage?period=2026-11&view=user&user=u1&status=error&n=200");
  assert.equal(usageHref(c, { period: "2026-10" }), "/admin/usage?period=2026-10&view=recent&user=u1&status=error&n=200");
});

test("usageHref: 행 링크는 최근 AI 호출 탭으로 가며 거르기를 걸고 더 보기는 초기화", () => {
  const c = { ...cur, n: 300 };
  assert.equal(usageHref(c, { view: "recent", feature: "card_chat", n: 0 }), "/admin/usage?period=2026-11&view=recent&feature=card_chat");
});
