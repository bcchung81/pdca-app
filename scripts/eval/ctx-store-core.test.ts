import assert from "node:assert/strict";
import { test } from "node:test";
import { type Op, type StoreTable, project, routeToStore, runOps, splitCols, stampClock } from "./ctx-store-core.ts";

const op = (m: string, ...a: unknown[]): Op => ({ m, a });
const table = (): StoreTable => ({ keys: ["unit_id", "year"], rows: [] });

test("splitCols: 괄호 안 쉼표는 나누지 않음", () => {
  assert.deepEqual(splitCols("a, b:c, cards!inner(x, y), d->>e"), ["a", "b:c", "cards!inner(x, y)", "d->>e"]);
});

test("project: 별칭·JSON 경로·묶어 읽기 뺌·없는 칸은 null", () => {
  const row = { a: 1, spec: { version: 3, mg: { n: "x" } } };
  assert.deepEqual(project(row, "a, ver:spec->>version, n:spec->mg->>n, cards!inner(id), z"), { a: 1, ver: "3", n: "x", z: null });
  assert.deepEqual(project(row, "*"), row);
});

test("routeToStore: 쓰기는 늘, 읽기는 맡은 열쇠 eq일 때만", () => {
  const owned = new Set(["U-1"]);
  assert.equal(routeToStore([op("update", {}), op("eq", "unit_id", "U-9")], "unit_id", owned), true);
  assert.equal(routeToStore([op("select", "*"), op("eq", "unit_id", "U-1")], "unit_id", owned), true);
  assert.equal(routeToStore([op("select", "*"), op("eq", "unit_id", "U-9")], "unit_id", owned), false);
  assert.equal(routeToStore([op("select", "*"), op("neq", "unit_id", "U-1")], "unit_id", owned), false);
});

test("runOps: 버전 조건 저장 흐름 — insert → 같은 열쇠 insert는 23505 → updated_at 조건 update는 맞을 때만", () => {
  const t = table();
  const now = stampClock(0);
  const ins = runOps(t, [op("insert", { unit_id: "U-1", year: 2026, spec: null }), op("select", "updated_at")], now);
  assert.equal(ins.error, null);
  const v1 = (ins.data as Array<{ updated_at: string }>)[0].updated_at;
  assert.equal(runOps(t, [op("insert", { unit_id: "U-1", year: 2026 }), op("select", "updated_at")], now).error?.code, "23505");
  const stale = runOps(t, [op("update", { spec: 1 }), op("eq", "unit_id", "U-1"), op("eq", "year", 2026), op("eq", "updated_at", "옛 버전"), op("select", "updated_at")], now);
  assert.deepEqual(stale.data, []);
  const good = runOps(t, [op("update", { spec: 2 }), op("eq", "unit_id", "U-1"), op("eq", "year", 2026), op("setHeader", "x", "y"), op("eq", "updated_at", v1), op("select", "updated_at")], now);
  const v2 = (good.data as Array<{ updated_at: string }>)[0].updated_at;
  assert.ok(v2 > v1);
  assert.deepEqual(runOps(t, [op("select", "spec, updated_at"), op("eq", "unit_id", "U-1"), op("eq", "year", 2026), op("maybeSingle")], now).data, { spec: 2, updated_at: v2 });
});

test("runOps: maybeSingle 0행은 null, single 0행은 오류, 쓰기 뒤 select 없으면 data 없음", () => {
  const t = table();
  const now = stampClock(0);
  assert.equal(runOps(t, [op("select", "*"), op("eq", "unit_id", "U-1"), op("maybeSingle")], now).data, null);
  assert.equal(runOps(t, [op("select", "*"), op("eq", "unit_id", "U-1"), op("single")], now).error?.code, "PGRST116");
  assert.equal(runOps(t, [op("insert", { unit_id: "U-1", year: 2026 })], now).data, null);
  assert.equal(t.rows.length, 1);
});

test("runOps: upsert는 있으면 고치고 없으면 넣음, 거르기 is·in·not", () => {
  const t = table();
  const now = stampClock(0);
  runOps(t, [op("upsert", { unit_id: "U-1", year: 2026, confirmed_at: null })], now);
  runOps(t, [op("upsert", { unit_id: "U-1", year: 2026, spec: "s" })], now);
  runOps(t, [op("insert", { unit_id: "U-2", year: 2026, confirmed_at: "x" })], now);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows[0].spec, "s");
  const ids = (ops: Op[]) => (runOps(t, [op("select", "unit_id"), ...ops], now).data as Array<{ unit_id: string }>).map((r) => r.unit_id);
  assert.deepEqual(ids([op("is", "confirmed_at", null)]), ["U-1"]);
  assert.deepEqual(ids([op("not", "confirmed_at", "is", null)]), ["U-2"]);
  assert.deepEqual(ids([op("in", "unit_id", ["U-2", "U-3"])]), ["U-2"]);
});
