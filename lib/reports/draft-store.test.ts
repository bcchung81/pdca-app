// 과제별 초안 행 저장(lib/reports/draft-store.ts) 시험 — AI 집필·구성안 저장에 버전 확인(2026-10-10 개선 계획 P0-2):
// 집필은 5~12분 걸려 그 사이 사람이 「직접 고치기」로 고친 글을 AI 결과가 덮었음(upsert). 시작할 때 읽은 updated_at이 그대로일 때만 저장.

import assert from "node:assert/strict";
import { test } from "node:test";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { DRAFT_CONFLICT_MSG, UNIT_DRAFT_CONFLICT_MSG, UNIT_PART_CONFLICT_MSG, outlineSideKey, saveDraftRow, saveOutlineSide, saveUnitDraftRow, saveUnitPartRow } from "./draft-store.ts";

/** 한 표(기본 card_report_drafts)만 흉내 내는 가짜 클라이언트(update·insert + eq 조건 + select) — 저장 때마다 updated_at이 바뀜 */
function fakeDb(initial: Record<string, any> | null, expectTable = "card_report_drafts") {
  let row = initial ? { ...initial } : null;
  let tick = 0;
  const calls: string[] = [];
  const db: any = {
    from(table: string) {
      assert.equal(table, expectTable);
      return {
        update(patch: Record<string, unknown>) {
          const conds: Record<string, unknown> = {};
          const q: any = {
            eq(k: string, v: unknown) {
              conds[k] = v;
              return q;
            },
            async select() {
              calls.push(`update ${Object.keys(conds).sort().join(",")}`);
              const hit = row && Object.entries(conds).every(([k, v]) => row![k] === v);
              if (!hit) return { data: [], error: null };
              row = { ...row, ...patch, updated_at: `t${++tick}` };
              return { data: [{ updated_at: row.updated_at }], error: null };
            },
          };
          return q;
        },
        // 행 읽기(구성안 쪽 지문 다시 세기 — saveOutlineSide)
        select() {
          const conds: Record<string, unknown> = {};
          const q: any = {
            eq(k: string, v: unknown) {
              conds[k] = v;
              return q;
            },
            async maybeSingle() {
              calls.push("read");
              return { data: row && Object.entries(conds).every(([k, v]) => row![k] === v) ? { ...row } : null, error: null };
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
  };
  /** 그사이 다른 저장(사람·다른 작업)이 행을 바꿈 — updated_at도 바뀜 */
  const touch = (patch: Record<string, unknown>) => {
    row = { ...(row ?? {}), ...patch, updated_at: `t${++tick}` };
  };
  return { db, get row() { return row; }, calls, touch };
}

const key = { cardId: "주요사업1/1-가", year: 2026 };

test("saveDraftRow: 시작할 때 읽은 버전이 그대로면 저장하고 새 버전을 돌려줌(update에 updated_at 조건)", async () => {
  const f = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: 1 }, updated_at: "t0" });
  const r = await saveDraftRow(f.db, key, { spec: { a: 2 } }, "t0");
  assert.deepEqual(r, { ok: true, version: "t1" });
  assert.deepEqual(f.row?.spec, { a: 2 });
  assert.deepEqual(f.calls, ["update card_id,updated_at,year"]);
});

test("saveDraftRow: 그 사이 다른 사람이 고쳐 버전이 바뀌었으면 덮지 않고 conflict", async () => {
  const f = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: "사람이 고친 글" }, updated_at: "t5" });
  const r = await saveDraftRow(f.db, key, { spec: { a: "AI 결과" } }, "t0");
  assert.deepEqual(r, { ok: false, conflict: true, message: DRAFT_CONFLICT_MSG });
  assert.deepEqual(f.row?.spec, { a: "사람이 고친 글" }, "사람이 고친 글이 남음");
});

test("saveDraftRow: 시작할 때 행이 없었으면 새로 넣고, 그 사이 누가 먼저 넣었으면(유일 위반) conflict", async () => {
  const empty = fakeDb(null);
  const r1 = await saveDraftRow(empty.db, key, { spec: { a: 1 } }, null);
  assert.equal(r1.ok, true);
  assert.equal(empty.row?.card_id, key.cardId, "열쇠가 같이 들어감");
  assert.equal(empty.row?.year, 2026);
  const raced = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: "먼저 넣은 것" }, updated_at: "t9" });
  const r2 = await saveDraftRow(raced.db, key, { spec: { a: 2 } }, null);
  assert.deepEqual(r2, { ok: false, conflict: true, message: DRAFT_CONFLICT_MSG });
  assert.deepEqual(raced.row?.spec, { a: "먼저 넣은 것" });
});

test("saveDraftRow: 1차 저장이 돌려준 버전으로 2차 저장(집필 1차 초안 → 자동 고치기 결과)", async () => {
  const f = fakeDb(null);
  const first = await saveDraftRow(f.db, key, { spec: { pass: 1 } }, null);
  assert.ok(first.ok);
  const second = await saveDraftRow(f.db, key, { spec: { pass: 2 } }, first.ok ? first.version : null);
  assert.ok(second.ok);
  assert.deepEqual(f.row?.spec, { pass: 2 });
});

test("saveDraftRow: DB 오류(권한 등)는 conflict가 아니라 오류로", async () => {
  const db: any = { from: () => ({ update: () => ({ eq() { return this; }, select: async () => ({ data: null, error: { code: "42501", message: "permission denied" } }) }) }) };
  const r = await saveDraftRow(db, key, { spec: {} }, "t0");
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.conflict, false);
});

test("saveUnitPartRow(지표 단위 부분, R5b): 같은 버전 조건 — 키는 평가단위·연도·부분, 처음이면 키를 넣어 insert, 바뀌었으면 덮지 않음", async () => {
  const k = { evalUnitId: "MG-8", year: 2026, part: "findings" };
  const empty = fakeDb(null, "eval_unit_report_parts");
  const first = await saveUnitPartRow(empty.db, k, { spec: { a: 1 } }, null);
  assert.deepEqual(first, { ok: true, version: "t1" });
  assert.deepEqual([empty.row?.eval_unit_id, empty.row?.year, empty.row?.part], ["MG-8", 2026, "findings"]);
  const next = await saveUnitPartRow(empty.db, k, { spec: { a: 2 } }, "t1");
  assert.deepEqual(next, { ok: true, version: "t2" });
  assert.deepEqual(empty.calls, ["insert", "update eval_unit_id,part,updated_at,year"]);
  const stale = await saveUnitPartRow(empty.db, k, { spec: { a: "옛 버전" } }, "t1");
  assert.deepEqual(stale, { ok: false, conflict: true, message: UNIT_PART_CONFLICT_MSG });
  assert.deepEqual(empty.row?.spec, { a: 2 });
  const raced = await saveUnitPartRow(empty.db, k, { spec: {} }, null);
  assert.deepEqual(raced, { ok: false, conflict: true, message: UNIT_PART_CONFLICT_MSG }, "그 사이 누가 먼저 넣음");
});

test("saveDraftRow: 저장 종류(kind)를 주면 그 저장에만 판 기록 머리글 x-draft-save를 싣고, 안 주면 싣지 않음", async () => {
  const seen: Array<Record<string, string>> = [];
  const db: any = {
    from: () => ({
      update: () => {
        const headers: Record<string, string> = {};
        const q: any = {
          eq: () => q,
          setHeader(name: string, value: string) {
            headers[name] = value;
            return q;
          },
          select: async () => {
            seen.push(headers);
            return { data: [{ updated_at: "t1" }], error: null };
          },
        };
        return q;
      },
    }),
  };
  assert.equal((await saveDraftRow(db, key, { spec: {} }, "t0", "restore")).ok, true);
  assert.equal((await saveDraftRow(db, key, { spec: {} }, "t0")).ok, true);
  assert.deepEqual(seen, [{ "x-draft-save": "restore" }, {}]);
});

test("saveUnitDraftRow(평가구분 지표 초안, 20261123120000): 키 = 지표·연도, 처음이면 insert·조건 update·바뀌었으면(확정 포함 — 정책이 0행) 덮지 않고 지표 문구로 conflict", async () => {
  const k = { evalUnitId: "SG-3", year: 2026 };
  const f = fakeDb(null, "eval_unit_drafts");
  const first = await saveUnitDraftRow(f.db, k, { spec: { a: 1 } }, null);
  assert.deepEqual(first, { ok: true, version: "t1" });
  assert.deepEqual([f.row?.eval_unit_id, f.row?.year, "card_id" in (f.row ?? {})], ["SG-3", 2026, false], "카드 열쇠 없이 지표 열쇠만");
  assert.equal("confirmed_at" in (f.row ?? {}), false, "확정 칸은 보내지 않음");
  const next = await saveUnitDraftRow(f.db, k, { spec: { a: 2 } }, "t1");
  assert.deepEqual(next, { ok: true, version: "t2" });
  assert.deepEqual(f.calls, ["insert", "update eval_unit_id,updated_at,year"]);
  const stale = await saveUnitDraftRow(f.db, k, { spec: { a: "옛 버전" } }, "t1");
  assert.deepEqual(stale, { ok: false, conflict: true, message: UNIT_DRAFT_CONFLICT_MSG });
  assert.match(UNIT_DRAFT_CONFLICT_MSG, /이 지표의 초안.*확정/);
  assert.deepEqual(f.row?.spec, { a: 2 });
  const raced = await saveUnitDraftRow(f.db, k, { spec: {} }, null);
  assert.deepEqual(raced, { ok: false, conflict: true, message: UNIT_DRAFT_CONFLICT_MSG }, "그 사이 누가 먼저 넣음(23505)");
});

test("saveUnitDraftRow: 확정된 행(정책 USING confirmed_at is null — 0행)은 같은 버전이어도 conflict, 판 기록 머리글은 카드와 같게", async () => {
  const seen: Array<Record<string, string>> = [];
  const db: any = {
    from(table: string) {
      assert.equal(table, "eval_unit_drafts");
      return {
        update: () => {
          const headers: Record<string, string> = {};
          const q: any = {
            eq: () => q,
            setHeader(name: string, value: string) {
              headers[name] = value;
              return q;
            },
            select: async () => {
              seen.push(headers);
              return { data: [], error: null };
            },
          };
          return q;
        },
      };
    },
  };
  const r = await saveUnitDraftRow(db, { evalUnitId: "SG-1", year: 2026 }, { spec: {} }, "t0", "restore");
  assert.deepEqual(r, { ok: false, conflict: true, message: UNIT_DRAFT_CONFLICT_MSG });
  assert.deepEqual(seen, [{ "x-draft-save": "restore" }]);
});

// ── 구성안만 쓰는 저장(saveOutlineSide — 2026-12-10 X-03): 시작 뒤 본문만 바뀌었으면 쓰고, 구성안 쪽(내용·상태·AI가 만든 때·승인)이 바뀌었으면 충돌 ──

const O1 = { version: 1, blocks: [{ kind: "bullets", label: "가" }], materials: [] };
const O2 = { version: 1, blocks: [{ kind: "table", label: "나" }], materials: [] };
/** AI 구성안 저장이 쓰는 칸(outline-actions.ts outlineRow와 같은 칸) */
const aiOutline = (o: unknown) => ({ outline: o, outline_status: "draft", outline_warnings: [], outline_model: "m", outline_at: "2026-12-10T01:00:00Z", outline_approved_by: null, outline_approved_at: null });
const START = { card_id: key.cardId, year: 2026, spec: { a: "1차 초안" }, outline: O1, outline_status: "draft", outline_at: "2026-12-08T03:43:00+00:00", outline_approved_by: null, outline_approved_at: null, updated_at: "t0" };

test("saveOutlineSide(X-03 a): 시작 뒤 본문(spec)만 바뀌었으면 구성안을 저장하고 본문은 그대로 — 행 전체 조건(saveDraftRow)이면 충돌이던 경우", async () => {
  const f = fakeDb(START);
  const side = outlineSideKey(f.row);
  f.touch({ spec: { a: "사람이 직접 고친 본문" } });
  // 예전 저장(행 전체 updated_at 조건)은 이 경우 결과를 버렸음(운영 12-09 실제 1건)
  assert.equal((await saveDraftRow(f.db, key, aiOutline(O2), "t0")).ok, false);
  const r = await saveOutlineSide(f.db, key, aiOutline(O2), "t0", side);
  assert.deepEqual(r, { ok: true, version: "t2" });
  assert.deepEqual(f.row?.outline, O2);
  assert.deepEqual(f.row?.spec, { a: "사람이 직접 고친 본문" }, "본문은 덮지 않음");
});

test("saveOutlineSide(X-03 b): 시작 뒤 구성안 내용만 바뀜(사람 고침 — outline_at은 그대로)이면 충돌 — 사람 구성안을 덮지 않음", async () => {
  const f = fakeDb(START);
  const side = outlineSideKey(f.row);
  f.touch({ outline: { ...O1, blocks: [{ kind: "bullets", label: "사람이 고친 라벨" }] } });
  assert.equal(f.row?.outline_at, START.outline_at, "사람 고침은 outline_at을 안 바꿈(draft-thread.ts)");
  const r = await saveOutlineSide(f.db, key, aiOutline(O2), "t0", side);
  assert.deepEqual(r, { ok: false, conflict: true, message: DRAFT_CONFLICT_MSG });
  assert.equal((f.row?.outline as { blocks: Array<{ label: string }> }).blocks[0].label, "사람이 고친 라벨");
});

test("saveOutlineSide(X-03 c): 시작 뒤 승인(outline_status·outline_approved_at·by)만 바뀌었으면 충돌 — 승인한 구성안을 AI가 draft로 되돌리지 않음", async () => {
  for (const patch of [{ outline_status: "approved" }, { outline_approved_at: "2026-12-10T02:00:00+00:00" }, { outline_approved_by: "u-1" }, { outline_at: "2026-12-09T00:00:00+00:00" }]) {
    const f = fakeDb(START);
    const side = outlineSideKey(f.row);
    f.touch(patch);
    const r = await saveOutlineSide(f.db, key, aiOutline(O2), "t0", side);
    assert.deepEqual(r, { ok: false, conflict: true, message: DRAFT_CONFLICT_MSG }, JSON.stringify(patch));
    assert.deepEqual(f.row?.outline, O1);
  }
});

test("saveOutlineSide(X-03 d): 시작 때 행이 없었는데 그사이 구성안 있는 행이 생겼으면 충돌, 구성안 없는 행(본문만)이면 그 행에 씀", async () => {
  const side = outlineSideKey(null);
  const withOutline = fakeDb({ ...START });
  assert.deepEqual(await saveOutlineSide(withOutline.db, key, aiOutline(O2), null, side), { ok: false, conflict: true, message: DRAFT_CONFLICT_MSG });
  assert.deepEqual(withOutline.row?.outline, O1);
  const bodyOnly = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: "바로 만들기 초안" }, updated_at: "t3" });
  const r = await saveOutlineSide(bodyOnly.db, key, aiOutline(O2), null, side);
  assert.equal(r.ok, true);
  assert.deepEqual(bodyOnly.row?.outline, O2);
  assert.deepEqual(bodyOnly.row?.spec, { a: "바로 만들기 초안" });
});

test("saveOutlineSide: 아무것도 안 바뀌었으면 한 번에 저장(다시 읽지 않음), jsonb 키 순서가 달라도 같은 지문, 지표 표(eval_unit_drafts)도 같은 규칙·지표 충돌 글", async () => {
  const f = fakeDb(START);
  const r = await saveOutlineSide(f.db, key, aiOutline(O2), "t0", outlineSideKey(START));
  assert.deepEqual(r, { ok: true, version: "t1" });
  assert.deepEqual(f.calls, ["update card_id,updated_at,year"]);
  assert.equal(outlineSideKey({ outline: { materials: [], blocks: [{ label: "가", kind: "bullets" }], version: 1 } }), outlineSideKey({ outline: O1 }));
  assert.notEqual(outlineSideKey({ outline: O1 }), outlineSideKey({ outline: O2 }));
  const uk = { evalUnitId: "SG-91", year: 2026 };
  const u = fakeDb({ ...START, card_id: undefined, eval_unit_id: "SG-91" }, "eval_unit_drafts");
  const uside = outlineSideKey(u.row);
  u.touch({ spec: { a: "본문만" } });
  assert.equal((await saveOutlineSide(u.db, uk, aiOutline(O2), "t0", uside)).ok, true);
  u.touch({ outline: O1 });
  assert.deepEqual(await saveOutlineSide(u.db, uk, aiOutline(O2), "t2", uside), { ok: false, conflict: true, message: UNIT_DRAFT_CONFLICT_MSG });
});
