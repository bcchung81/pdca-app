// lib/evals/request-reads.ts(2026-12-07 속도 P2·P3): 평가구분 작업대 한 렌더 안에서 확정 원장 rpc·평가구분 설정·지표 설정을 한 번만 읽는지,
// 그리고 렌더 밖(서버 액션·스크립트 — React cache 저장소 없음)에서는 예전처럼 부를 때마다 읽는지(저장 직후 낡은 값 없음). 결과는 저장소가 있든 없든 같아야 함.
// React cache는 요청 범위라 node 시험에서는 늘 그냥 부름 — request-reads.ts가 부르는 "react"만 resolve 훅으로 바꿔 「한 렌더」를 흉내 냄(globalThis.__rr.store가 있으면 그 렌더의 저장소).
// 작업대(app/(app)/evals/[unit]/page.tsx)의 데이터 흐름을 같은 순서로 부름: 설정 둘 → 원장 → (다시 세기 재료·관점·바뀜 알림·재료 크기) 병렬. 데이터는 모두 더미.
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { mock, test } from "node:test";

type Resolve = (specifier: string, context: { parentURL?: string }) => { url: string };
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: { parentURL?: string }, next: Resolve) => unknown }) => void };
const ROOT = new URL("../../", import.meta.url);
const abs = (p: string) => new URL(p, ROOT).href;
const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const REACT = "export const cache = (fn) => (...a) => { const s = globalThis.__rr?.store; if (!s || a.length) return fn(...a); if (!s.has(fn)) s.set(fn, fn()); return s.get(fn); };";
const STUBS: Record<string, string> = {
  "lib/supabase/server.ts": "export async function createClient() { return globalThis.__rr.db; }",
  "lib/auth/dal.ts": "export const getCurrentUser = async () => null; export const requireUser = async () => null; export const requireRole = async () => null; export const requireAtLeast = async () => null;",
  "lib/ai/background.ts": "export async function startAiJob() { return { ok: false, message: '시험' }; } export function launchAiJob() {}",
};
const NEXT_STUBS: Record<string, string> = {
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {};",
  "next/server": "export const after = () => {};",
  "next/headers": "export const cookies = async () => ({ get: () => undefined }); export const headers = async () => new Headers();",
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return stub("");
    if (specifier in NEXT_STUBS) return stub(NEXT_STUBS[specifier]);
    if (specifier === "react" && context.parentURL === abs("lib/evals/request-reads.ts")) return stub(REACT);
    const r = nextResolve(specifier, context);
    for (const [path, code] of Object.entries(STUBS)) if (r.url === abs(path)) return stub(code);
    return r;
  },
});
mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-07T03:00:00Z") });

const reads = await import("./request-reads.ts");
const settings = await import("./settings.ts");
const load = await import("../../app/(app)/evals/[unit]/load.ts");
const prep = await import("../../app/(app)/evals/prepare-unit.ts");
const est = await import("../../app/(app)/evals/estimate-load.ts");
const rq = await import("../reports/draft-recount-queries.ts");
const { PARSER_VERSION } = await import("../ai/material-text.ts");
const { headOnly } = await import("../reports/mg-draft.ts");

type Row = Record<string, unknown>;
const g = globalThis as unknown as { __rr: { store: Map<unknown, unknown> | null; db: unknown } };

/** 표마다 행을 두고 eq(점 경로 — unit.track)·in으로 거르는 가짜 클라이언트 — 표·rpc마다 부른 횟수를 셈 */
function fakeDb(tables: Record<string, Row[]>, ledgers: Row[]) {
  const calls: string[] = [];
  const at = (r: Row, k: string): unknown => k.split(".").reduce<unknown>((o, p) => (o && typeof o === "object" ? (o as Row)[p] : undefined), r);
  const from = (table: string) => {
    const conds: Array<(r: Row) => boolean> = [];
    const rows = () => (tables[table] ?? []).filter((r) => conds.every((c) => c(r)));
    const b: Record<string | symbol, unknown> = new Proxy(
      {},
      {
        get(_, prop) {
          if (prop === "select") return () => (calls.push(table), b);
          if (prop === "then") return (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok, no);
          if (prop === "maybeSingle") return async () => ({ data: rows()[0] ?? null, error: null });
          if (prop === "eq") return (k: string, v: unknown) => (conds.push((r) => at(r, k) === v), b);
          if (prop === "in") return (k: string, vs: unknown[]) => (conds.push((r) => vs.includes(at(r, k))), b);
          return () => b;
        },
      },
    );
    return b;
  };
  const rpc = async (fn: string, a: { p_ids: string[] }) => {
    calls.push(`rpc ${fn}`);
    return { data: ledgers.filter((r) => a.p_ids.includes(String(r.id))), error: null };
  };
  return { db: { from, rpc } as never, calls, count: (name: string) => calls.filter((c) => c === name).length };
}

const UNIT = "SG-91";
const unitRow = (id: string, name: string): Row => ({ eval_unit_id: id, year: 2026, active: true, pages: 4, guide: "지표 지침", evals: [{ no: 1, title: "더미 평가내용", pages: 4, themes: ["대주제"], points: [] }], item_notes: {}, findings: [{ text: "더미 지적" }], meta: {}, sort: id === UNIT ? 1 : 2, updated_by: null, updated_at: null, unit: { name, track: "동반성장" } });
const mat = (id: string, unit: string | null, text: string): Row => ({ id, kind: "동반성장", year: 2026, file_name: `${id}.hwpx`, parsed_text: text, parse_status: "parsed", parser_version: PARSER_VERSION, parsed_chars: text.length, eval_unit_id: unit, unit_ids: null, eval_no: 0, doc_type: 1, is_evidence: true, scanned: false, ai_excluded: false, created_at: "2026-12-01" });
const LEDGERS: Row[] = [{ id: "card-b1", uid: "00000000-0000-4000-8000-000000000001", task_no: "1-가", title: "더미 주요사업 과제", team_name: "가나기획팀", eval_unit_id: "BZ-1", data: { 과제명: "더미 과제", 실적: "참여 기관 345곳" }, data_rev: 3, updated_at: "2026-12-01" }];
const tables = (): Record<string, Row[]> => ({
  eval_unit_settings: [unitRow(UNIT, "더미 지표"), unitRow("SG-92", "더미 지표 둘"), { ...unitRow("CE-91", "남의 평가구분"), unit: { name: "남의 평가구분", track: "기관장평가" } }],
  eval_kind_settings: [{ kind: "동반성장", year: 2026, guide: "공통 지침", page_format: {}, meta: { findings: [] }, updated_by: null, updated_at: null }],
  eval_materials: [mat("f1", UNIT, "지표 실적 글 참여 기관 345곳"), mat("f2", null, "공통 글")],
  eval_unit_cards: [{ eval_unit_id: UNIT, year: 2026, card_id: "card-b1", eval_no: 1, status: "confirmed" }],
  eval_unit_drafts: [],
});
// 집필 때 원장 판(rev 1)이 지금(3)과 달라 「집필 뒤 재료가 바뀜」 한 줄이 나옴(바뀜 알림도 읽은 값으로 만들어졌는지)
const spec = { ...headOnly([]), sources: [{ kind: "eval", id: "f1", name: "f1.hwpx" }], ev: { cards: [{ id: "card-b1", rev: 1, evalNo: 1 }], pages: 4 } };

/** 작업대 한 렌더의 데이터 흐름(page.tsx와 같은 순서·같은 인자) */
async function render(db: unknown) {
  g.__rr.db = db;
  const supabase = db as never;
  const [units, kindView] = await Promise.all([settings.loadUnitSettings("동반성장"), settings.loadKindSettings("동반성장")]);
  const unit = units.find((u) => u.id === UNIT)!;
  const ledgerRows = await load.loadMatchedLedgers(supabase, [{ cardId: "card-b1", evalNo: 1, status: "confirmed" }] as never);
  const [inputs, lens, changed, estimates] = await Promise.all([
    rq.loadUnitRecountInputs(supabase, UNIT, spec as never, 2026),
    load.loadUnitLens(supabase, unit, "동반성장", 2026),
    prep.loadUnitChanges(supabase, UNIT, spec as never, 2026),
    est.loadKindEstimates(supabase, "동반성장", 2026, undefined, [UNIT]),
  ]);
  return { units, kindView, ledgerRows, inputs, lens, changed, estimates };
}

test("작업대 한 렌더: 확정 원장 rpc·평가구분 설정·지표 설정을 한 번씩만(지표 설정은 목록·지표 한 줄 둘) — 결과는 렌더 밖(매번 읽음)과 같음", async () => {
  g.__rr = { store: null, db: null };
  const before = fakeDb(tables(), LEDGERS);
  const plain = await render(before.db);
  assert.deepEqual([before.count("rpc eval_card_ledgers"), before.count("eval_kind_settings"), before.count("eval_unit_settings")], [4, 5, 5], "렌더 밖(저장소 없음)은 예전처럼 부를 때마다 읽음");

  g.__rr = { store: new Map(), db: null };
  const after = fakeDb(tables(), LEDGERS);
  const once = await render(after.db);
  assert.deepEqual([after.count("rpc eval_card_ledgers"), after.count("eval_kind_settings"), after.count("eval_unit_settings")], [1, 1, 2]);

  assert.deepEqual(once, plain, "같은 화면 값(설정·원장·다시 세기 재료·관점·바뀜 알림·재료 크기)");
  assert.deepEqual(once.units.map((u) => u.id), [UNIT, "SG-92"], "지표 목록은 그 평가구분 것만");
  assert.equal(once.ledgerRows.length, 1);
  assert.equal(once.inputs.ledgers.length, 1);
  assert.ok(once.changed.length > 0, "바뀜 알림이 읽은 값으로 만들어짐");
  assert.equal(once.estimates.ok, true);
  assert.ok(once.lens.length > 0, "관점에 지표 지적(findings)이 들어감");
});

test("원장 묶음: id 순서·중복이 달라도 같은 묶음이면 한 번(넘기는 id는 처음 부른 순서·중복 없음), 다른 묶음은 따로 — 렌더 밖에서는 부를 때마다", async () => {
  g.__rr = { store: new Map(), db: null };
  const seen: string[][] = [];
  const db = { rpc: async (_: string, a: { p_ids: string[] }) => (seen.push(a.p_ids), { data: a.p_ids.map((id) => ({ id })), error: null }) } as never;
  const [x, y, z] = await Promise.all([reads.readCardLedgers(db, ["b", "a", "a"]), reads.readCardLedgers(db, ["a", "b"]), reads.readCardLedgers(db, ["a"])]);
  assert.deepEqual(seen, [["b", "a"], ["a"]]);
  assert.equal(x, y, "같은 결과 객체를 나눠 씀(부르는 쪽은 고치지 않음)");
  assert.deepEqual(z.data, [{ id: "a" }]);

  g.__rr = { store: null, db: null };
  seen.length = 0;
  await reads.readCardLedgers(db, ["a"]);
  await reads.readCardLedgers(db, ["a"]);
  assert.equal(seen.length, 2, "서버 액션·스크립트(요청 저장소 없음)는 저장 뒤 다시 읽으면 새 값");
});
