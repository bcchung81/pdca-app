// AI 작업 단계 표시(lib/ai/request-phase.ts — 2026-11-25 ⑤ 경평 집필 「1차 초안 저장됨」): rpc 래퍼, DB 허용값 대조, 1차 저장 성공 때만 표시를 부르는 저장 흐름(lib/reports/mg-fill.ts saveFirstThenFill).
// 실제 DB 함수의 행 판정(본인·표지·허용값·20분·상태)은 lib/db/migrations.test.ts가 PGlite로 확인함.
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { AI_PHASES, isAiPhase, markAiPhase } from "./request-phase.ts";
import { saveFirstThenFill } from "../reports/mg-fill.ts";

// 허용값은 마지막으로 바꾼 마이그레이션(20261208110000 — writing 추가)과 대조
const MIGRATION = join(dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations/20261208110000_ai_request_phase_writing.sql");

/** 초안 행 하나 + rpc 기록(saveDraftRow의 updated_at 조건 update·insert만 흉내) */
function fakeDb(initial: Record<string, any> | null, rpc: (fn: string, a: any) => Promise<{ data: unknown; error: { message: string } | null }> = async () => ({ data: true, error: null })) {
  let row = initial ? { ...initial } : null;
  let tick = 0;
  const calls: string[] = [];
  const db: any = {
    from() {
      return {
        update(patch: Record<string, unknown>) {
          const conds: Record<string, unknown> = {};
          const q: any = {
            eq(k: string, v: unknown) {
              conds[k] = v;
              return q;
            },
            async select() {
              calls.push(`update@${conds.updated_at}`);
              const hit = row && Object.entries(conds).every(([k, v]) => row![k] === v);
              if (!hit) return { data: [], error: null };
              row = { ...row, ...patch, updated_at: `t${++tick}` };
              return { data: [{ updated_at: row.updated_at }], error: null };
            },
          };
          return q;
        },
        insert(values: Record<string, unknown>) {
          return {
            async select() {
              calls.push("insert");
              if (row) return { data: null, error: { code: "23505", message: "duplicate key" } };
              row = { ...values, updated_at: `t${++tick}` };
              return { data: [{ updated_at: row.updated_at }], error: null };
            },
          };
        },
      };
    },
    async rpc(fn: string, a: any) {
      calls.push(`rpc:${fn}(${a.p_id},${a.p_phase})`);
      return rpc(fn, a);
    },
  };
  return { db, calls, get row() { return row; } };
}
const key = { cardId: "c-1", year: 2026 };

test("단계 허용값: AI_PHASES = DB check(ai_requests_phase_check)·rpc 허용값, 모르는 값은 isAiPhase가 거름", () => {
  const sql = readFileSync(MIGRATION, "utf8");
  // 되돌리기 주석에도 옛 check가 적혀 있어 마지막(실제 적용) 것을 봄
  const check = [...sql.matchAll(/ai_requests_phase_check check \(([^;]*)\);/g)].at(-1)?.[1] ?? "";
  assert.deepEqual([...check.matchAll(/'([^']+)'/g)].map((m) => m[1]), [...AI_PHASES], "표 check");
  const allowed = /p_phase not in \(([^)]*)\)/.exec(sql)?.[1] ?? "";
  assert.deepEqual([...allowed.matchAll(/'([^']+)'/g)].map((m) => m[1]), [...AI_PHASES], "rpc 허용값");
  assert.match(sql, /and \(p_phase = 'first_saved' or phase is null\)/, "writing은 first_saved를 덮지 않음");
  assert.equal(isAiPhase("first_saved"), true);
  assert.equal(isAiPhase("writing"), true);
  for (const v of ["fixing", "", null, undefined, 1]) assert.equal(isAiPhase(v), false, String(v));
});

test("markAiPhase: rpc mark_ai_request_phase(p_id, p_phase)를 부르고 고쳤으면 true — 해당 행 없음(false)·오류·예외는 false(던지지 않음)", async () => {
  const seen: any[] = [];
  const ok = { rpc: async (fn: string, a: any) => (seen.push([fn, a]), { data: true, error: null }) } as any;
  assert.equal(await markAiPhase(ok, 7, "first_saved"), true);
  assert.deepEqual(seen, [["mark_ai_request_phase", { p_id: 7, p_phase: "first_saved" }]]);
  assert.equal(await markAiPhase({ rpc: async () => ({ data: false, error: null }) } as any, 7, "first_saved"), false, "남의 행·오래된 행 등");
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(await markAiPhase({ rpc: async () => ({ data: null, error: { message: "앱 서버를 거친 요청만 받습니다" } }) } as any, 7, "first_saved"), false);
    assert.equal(
      await markAiPhase({ rpc: async () => { throw new Error("연결 끊김"); } } as any, 7, "first_saved"),
      false,
    );
  } finally {
    console.error = err;
  }
});

test("1차 저장 흐름의 단계 표시(saveFirstThenFill onFirst — 경영관리·평가구분 집필): 1차 저장이 성공한 직후·보강 전에 한 번, 1차 저장이 충돌·실패면 부르지 않음, 표시가 실패해도 보강은 이어감", async () => {
  // 성공: 1차 저장 → 표시 → 보강 → 2차 저장
  const f = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: 0 }, updated_at: "t0" });
  let markedAfterFirst = false;
  const r = await saveFirstThenFill(
    f.db,
    key,
    { spec: { a: 1 } },
    "t0",
    async () => ({ patch: { spec: { a: 2 } }, value: "run" }),
    async () => {
      markedAfterFirst = f.row!.spec.a === 1;
      return markAiPhase(f.db, 11, "first_saved");
    },
  );
  assert.equal(r.ok && r.second, "saved");
  assert.equal(markedAfterFirst, true, "표시할 때 1차 초안이 이미 저장됨");
  assert.deepEqual(f.calls, ["update@t0", "rpc:mark_ai_request_phase(11,first_saved)", "update@t1"], "1차 저장 → 표시 → 2차 저장 차례");

  // 1차 저장 충돌(그 사이 바뀜): 표시도 보강도 없음
  const g = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: "다른 곳" }, updated_at: "t9" });
  let marked = false;
  const c = await saveFirstThenFill(g.db, key, { spec: { a: 1 } }, "t0", async () => null, async () => (marked = true));
  assert.equal(c.ok, false);
  assert.equal(marked, false, "충돌이면 단계 표시를 부르지 않음");

  // 1차 저장 실패(처음 넣기인데 이미 행이 있음 — 23505): 표시 없음
  const h = fakeDb({ card_id: key.cardId, year: 2026, spec: {}, updated_at: "t0" });
  marked = false;
  const d = await saveFirstThenFill(h.db, key, { spec: { a: 1 } }, null, async () => null, async () => (marked = true));
  assert.equal(d.ok, false);
  assert.equal(marked, false, "저장 실패면 단계 표시를 부르지 않음");

  // 표시가 던져도 보강·2차 저장은 그대로
  const k = fakeDb({ card_id: key.cardId, year: 2026, spec: {}, updated_at: "t0" });
  const err = console.error;
  console.error = () => {};
  try {
    const e = await saveFirstThenFill(k.db, key, { spec: { a: 1 } }, "t0", async () => ({ patch: { spec: { a: 2 } }, value: 1 }), async () => {
      throw new Error("표시 실패");
    });
    assert.equal(e.ok && e.second, "saved");
    assert.deepEqual(k.row!.spec, { a: 2 });
  } finally {
    console.error = err;
  }

  // onFirst 없이 부르면 예전과 같음(rpc 없음)
  const m = fakeDb({ card_id: key.cardId, year: 2026, spec: {}, updated_at: "t0" });
  await saveFirstThenFill(m.db, key, { spec: { a: 1 } }, "t0", async () => null);
  assert.deepEqual(m.calls, ["update@t0"]);
});
