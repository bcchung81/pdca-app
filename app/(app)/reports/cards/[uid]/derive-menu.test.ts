// menuOf(머리 더보기 메뉴) — HWPX 항목은 두 트랙 모두 「HWPX 내려받기」 하나, 기존 양식(?form=a)은 메뉴에 없고 주요사업 대체 안내로만(경영관리는 대체 없음).
import assert from "node:assert/strict";
import { test } from "node:test";
import { menuOf } from "./derive.ts";

const base = { uid: "u1", teamQs: "", selfHref: "/reports/cards/u1", reportId: null, staffView: false, evalUnitId: "1", hasSpec: true, version: "v1", module: 0 };

for (const mg of [false, true]) {
  test(`menuOf: ${mg ? "경영관리" : "주요사업"} HWPX 항목은 내려받기 하나`, () => {
    const items = menuOf({ ...base, mg });
    const hwpx = items.filter((i) => i.label.startsWith("HWPX"));
    assert.deepEqual(hwpx.map((i) => i.label), ["HWPX 내려받기"]);
    assert.ok(!items.some((i) => i.href.includes("form=a")));
    assert.ok(!items.some((i) => i.href.includes("gaejo")));
    const fb = hwpx[0].dom?.fallback;
    assert.equal(fb?.href.includes("form=a") ?? false, !mg, "주요사업 대체는 기존 양식, 경영관리는 없음(null)");
  });
}

test("menuOf: 「분량 보강 다시」(화면 동작 act fill)는 fill일 때만 — 링크 항목 뒤·HWPX 앞, 두 트랙 같은 글", () => {
  for (const mg of [false, true]) assert.ok(!menuOf({ ...base, mg }).some((i) => i.act), "fill이 없으면 항목 없음(예전 메뉴 그대로)");
  const items = menuOf({ ...base, mg: true, fill: true });
  const at = items.findIndex((i) => i.act === "fill");
  assert.ok(at > 0);
  assert.equal(items[at].label, "분량 보강 다시");
  assert.equal(items[at].href, "", "링크가 아님");
  assert.equal(items[at + 1].label, "HWPX 내려받기");
  assert.equal(items[0].label, "카드 보기");
});
