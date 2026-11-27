// draft-recount-queries.ts의 평가구분 지표 초안 다시 세기(회차 3): 근거 목록이 가리키는 재료만 읽고(이 지표 + 평가구분 공통 파일·근거 목록 순서),
// 만들 때와 같은 순수 조립(build)으로 숫자 근거를 다시 만들며, 실패하면 막힘. 권한(RLS·rpc)은 lib/db/migrations.test.ts.
// draft-recount-queries.ts는 import "server-only"라 "server-only"만 빈 모듈로 돌려 주고 불러옵니다(mg-biz-queries.test.ts와 같음).
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Block } from "./blocks.ts";
import type { ReportSectionSpec } from "./section.ts";

type Resolve = (specifier: string, context: unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const q = await import("./draft-recount-queries.ts");

type Row = Record<string, unknown>;
/** 표마다 행을 두고 eq·in 조건으로 거르는 가짜 클라이언트(select·maybeSingle·then·rpc) — 부른 순서를 기록 */
function fakeDb(tables: Record<string, Row[]>, ledgers: Row[], fail: string | null = null) {
  const calls: string[] = [];
  const db = {
    from(table: string) {
      const conds: Array<[string, unknown]> = [];
      let within: [string, unknown[]] | null = null;
      const rows = () => (tables[table] ?? []).filter((r) => conds.every(([k, v]) => r[k] === v) && (!within || within[1].includes(r[within[0]])));
      const answer = (data: unknown) => (fail === table ? { data: null, error: { message: "permission denied" } } : { data, error: null });
      const b = {
        select() {
          calls.push(`select ${table}`);
          return b;
        },
        eq(k: string, v: unknown) {
          conds.push([k, v]);
          return b;
        },
        in(k: string, vs: unknown[]) {
          within = [k, vs];
          return b;
        },
        maybeSingle: async () => answer(rows()[0] ?? null),
        then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(answer(rows())).then(ok, no),
      };
      return b;
    },
    async rpc(fn: string, args: { p_ids: string[] }) {
      calls.push(`rpc ${fn} ${args.p_ids.join(",")}`);
      return { data: ledgers.filter((l) => args.p_ids.includes(String(l.id))), error: null };
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

const PART = { key: "1.1.가", evalNo: 1, evalTitle: "가짜 평가내용", themeNo: 1, themeTitle: "가짜 대주제", mark: "가", title: "가짜 절", story: "", why: "" };
const block = (items: string[]): Block => ({ kind: "bullets", label: "추진성과", title: "", variant: "", text: "", items, cells: [], rows: [], series: [], badge: "" });
const unitSpec = (items: string[], extra: Record<string, unknown> = {}): ReportSectionSpec =>
  ({
    version: 3,
    card: { id: "SG-3", taskNo: "", title: "더미 지표" },
    business: { name: "더미 지표" },
    task: { no: "", title: "더미 지표" },
    sub: { mark: "", title: "더미 대주제", markers: [] },
    rows: [],
    blocks: [block(items)],
    results: [],
    caption: "",
    module: 1,
    sources: [
      { kind: "eval", id: "f1", name: "가짜 결과.hwpx" },
      { kind: "eval", id: "f3", name: "남의 지표 파일" },
      { kind: "eval", id: "f2", name: "가짜 공통.pdf" },
      { kind: "eval", id: "f4", name: "못 읽은 파일" },
      { kind: "eval", id: "f9", name: "지운 파일" },
    ],
    ev: { cards: [{ id: "c2", rev: 4, evalNo: 2 }, { id: "c1", rev: 1 }, { id: "c9", rev: 1 }], pages: 8 },
    mg: { indicator: "더미 지표", parts: [PART], at: [PART.key] },
    ...extra,
  }) as unknown as ReportSectionSpec;

const file = (id: string, unit: string | null, over: Row = {}): Row => ({ id, kind: "동반성장", year: 2026, file_name: `${id}.hwpx`, parsed_text: `${id} 글 참여 기관 345곳`, parse_status: "done", doc_type: 4, is_evidence: true, scanned: false, eval_unit_id: unit, ...over });
const TABLES: Record<string, Row[]> = {
  eval_unit_settings: [{ eval_unit_id: "SG-3", year: 2026, pages: 8, guide: "지표 지침", evals: [{ no: 1, title: "가짜 평가내용" }], item_notes: {}, meta: {}, sort: 1, updated_by: null, updated_at: null, unit: { name: "더미 지표", track: "동반성장" } }],
  eval_kind_settings: [{ kind: "동반성장", year: 2026, guide: "공통 지침", page_format: {}, meta: {}, updated_by: null, updated_at: null }],
  eval_materials: [file("f1", "SG-3"), file("f2", null), file("f3", "SG-4"), file("f4", "SG-3", { parse_status: "failed" }), file("fx", "SG-3"), file("f1-old", "SG-3", { year: 2025 })],
};
const LEDGERS: Row[] = [
  { id: "c1", uid: "u-1", task_no: "1-가", title: "가짜 과제 하나", team_name: "가나기획팀", eval_unit_id: "BZ-1", data: { a: 1 }, data_rev: 1 },
  { id: "c2", uid: "u-2", task_no: "13-1", title: "가짜 과제 둘", team_name: "다라운영팀", eval_unit_id: "MG-13", data: { b: 2 }, data_rev: 5 },
];
const stored = { unknown: [], warnings: [] };

test("loadUnitRecountInputs: 범위(unit_ids)가 있으면 그것으로 — 범위에 이 지표가 든 다른 자리 파일은 이 지표 파일, {}는 공통, 범위에서 빠진 이 자리 파일은 근거에서 빠짐(만들 때와 같은 판정)", async () => {
  const tables = { ...TABLES, eval_materials: [file("f1", "SG-3", { unit_ids: ["SG-4"] }), file("f2", "SG-4", { unit_ids: [] }), file("f3", "SG-4", { unit_ids: ["SG-3", "SG-4"] })] };
  const x = await q.loadUnitRecountInputs(fakeDb(tables, LEDGERS).db, "SG-3", unitSpec([]), 2026);
  assert.deepEqual(x.files.map((r) => [r.id, r.unitId]), [["f3", "SG-3"], ["f2", null]], "f1(범위에서 빠짐) 빠짐 · f3(여러 지표) = 이 지표 · f2({}) = 공통");
});

test("loadUnitRecountInputs: 근거 목록의 파일 중 이 지표·평가구분 공통·그 연도·읽은 글 있는 것만(근거 목록 순서), 매칭 원장은 근거 목록 순서 + 쓸 때·지금 data_rev", async () => {
  const f = fakeDb(TABLES, LEDGERS);
  const x = await q.loadUnitRecountInputs(f.db, "SG-3", unitSpec([]), 2026);
  assert.deepEqual([x.unitId, x.evalKind, x.year], ["SG-3", "동반성장", 2026]);
  assert.deepEqual(x.files.map((r) => [r.id, r.unitId]), [["f1", "SG-3"], ["f2", null]], "남의 지표(f3)·읽기 실패(f4)·없는 파일(f9)·목록 밖(fx) 빠짐");
  assert.deepEqual(x.files[0], { id: "f1", name: "f1.hwpx", text: "f1 글 참여 기관 345곳", docType: 4, isEvidence: true, scanned: false, unitId: "SG-3" });
  assert.deepEqual(x.ledgers.map((l) => [l.id, l.taskNo, l.savedRev, l.dataRev, l.evalNo]), [["c2", "13-1", 4, 5, 2], ["c1", "1-가", 1, 1, undefined]], "rpc가 안 준 카드(c9)는 빠짐");
  assert.equal("evalNo" in x.ledgers[1], false);
  assert.equal(x.unit?.name, "더미 지표");
  assert.equal(x.unit?.guide, "지표 지침");
  assert.equal(x.kind?.guide, "공통 지침");
  assert.ok(f.calls.includes("rpc eval_card_ledgers c2,c1,c9"), "원장은 rpc eval_card_ledgers로만(카드 표·카드 전용 자료를 읽지 않음)");
  assert.deepEqual(f.calls.filter((c) => c.startsWith("select")).sort(), ["select eval_kind_settings", "select eval_materials", "select eval_unit_settings"]);
});

test("loadUnitRecountInputs: 근거 목록이 비면 파일·원장을 읽지 않음, 설정이 없으면 null, 평가구분 지표가 아니면 던짐", async () => {
  const f = fakeDb({}, LEDGERS);
  const x = await q.loadUnitRecountInputs(f.db, "SG-3", unitSpec([], { sources: [], ev: undefined }), 2026);
  assert.deepEqual([x.files, x.ledgers, x.unit, x.kind], [[], [], null, null]);
  assert.deepEqual(f.calls.sort(), ["select eval_kind_settings", "select eval_unit_settings"]);
  await assert.rejects(q.loadUnitRecountInputs(f.db, "MG-3", unitSpec([]), 2026));
});

test("recountUnitStored: 만들 때와 같은 조립(build)으로 센 없는 숫자 — 근거 파일·원장의 숫자는 근거, 없는 숫자는 저장값이 비어도 칠함", async () => {
  const f = fakeDb(TABLES, LEDGERS);
  let seen: string[] = [];
  const build: Parameters<typeof q.recountUnitStored>[5] = (x) => {
    seen = x.files.map((r) => r.id);
    return { known: x.files.map((r) => r.text).join("\n"), card: { title: "더미 지표" } };
  };
  const v = await q.recountUnitStored(f.db, "SG-3", unitSpec(["참여 기관 345곳 달성", "만족도 87.5% 달성"]), 2026, stored, build);
  assert.deepEqual(seen, ["f1", "f2"]);
  assert.equal(v.failed, undefined);
  assert.deepEqual(v.unknown, ["87.5%"], "근거 파일 숫자(345곳)는 없는 숫자가 아님 — 지표 초안은 경영관리 다시 점검(spec.mg)으로 셈");
  assert.match(v.warnings[0] ?? "", /에 없는 숫자 1개/);
});

test("recountUnitStored: 모양 검사에 걸리면 읽지 않고, 읽기 오류·조립이 던지면 「없는 숫자 확인 불가」(막힘) — 던지지 않음", async () => {
  const FAIL = /^없는 숫자 확인 불가: /;
  const ok = () => ({ known: "", card: {} });
  const bad = fakeDb(TABLES, LEDGERS);
  const broken = await q.recountUnitStored(bad.db, "SG-3", unitSpec([], { ev: { cards: "x" } }), 2026, stored, ok);
  assert.match(broken.warnings[0], FAIL);
  assert.deepEqual(bad.calls, [], "걸린 초안은 재료를 읽지 않음");
  const denied = await q.recountUnitStored(fakeDb(TABLES, LEDGERS, "eval_materials").db, "SG-3", unitSpec([]), 2026, stored, ok);
  assert.equal(denied.failed, "근거 자료를 읽지 못함");
  const thrown = await q.recountUnitStored(fakeDb(TABLES, LEDGERS).db, "SG-3", unitSpec([]), 2026, stored, () => {
    throw new Error("조립 실패");
  });
  assert.equal(thrown.failed, "근거 자료를 읽지 못함");
  assert.match(thrown.warnings[0], FAIL);
  const notUnit = await q.recountUnitStored(fakeDb(TABLES, LEDGERS).db, "XX-1", unitSpec([]), 2026, stored, ok);
  assert.equal(notUnit.failed, "근거 자료를 읽지 못함");
});
