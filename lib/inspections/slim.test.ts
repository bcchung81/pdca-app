import { test } from "node:test";
import assert from "node:assert/strict";
import { FORM_ID, MGMT_FORM_ID, TABLE_KEYS, emptyResult, formTablesOf, needsCount, readResult, tally } from "./model.ts";
import { JUDGMENT_COLS, judgmentResult } from "./slim.ts";

/** JUDGMENT_COLS를 PostgREST처럼 풀기: 「이름:result->a->0->>b」 */
const pick = (result: unknown) =>
  Object.fromEntries(
    JUDGMENT_COLS.split(", ").map((c) => {
      const [name, path] = c.split(":");
      const v = path.split(/->>?/).slice(1).reduce<unknown>((o, k) => (o as Record<string, unknown> | null | undefined)?.[k] ?? null, result);
      return [name, v];
    }),
  );

test("판단 칸만 읽어도 목록의 셈(tally·needsCount)이 점검표 전체와 같음", () => {
  for (const form of [FORM_ID, MGMT_FORM_ID] as const) {
    const full = emptyResult(form);
    const js = ["충족", "미흡", "기준 미확인", "해당 없음", null, "엉뚱한 값"];
    let n = 0;
    for (const k of TABLE_KEYS) {
      assert.equal(formTablesOf(form)[k].rows.length, formTablesOf()[k].rows.length);
      for (const r of full[k]) Object.assign(r, { judgment: js[n++ % js.length], fix: "보완", note: "메모" });
    }
    for (const stored of [full, { ...full, axes: undefined }, {}, null]) {
      const slim = readResult(judgmentResult(pick(stored)));
      assert.deepEqual(tally(slim), tally(readResult(stored)));
      assert.equal(needsCount(slim), needsCount(readResult(stored)));
    }
  }
});
