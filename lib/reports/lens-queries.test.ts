// 경평 평가 관점 읽기(lens-queries.ts) — 선별 방식이 고른 지적·실사 자리에서도 AI 가점 실사는 관련 카드에만(bonus-scope.ts bonusDrop, 공통 지식 묶음과 같은 판정).
// 속도 2단계(2026-12-08): 평가단위 공통 근거·대응표 키를 한 번 읽어 넘겨도(사업 조판·과제별 초안) 평가 관점·다시 세기 숫자 근거가 예전 읽기와 같은지도 봄.
// 실제 DB 대신 질의를 흉내 내는 가짜 클라이언트(eq·in·like·range만 거름)와 합성 조각, 꽂은 선별 출처(setSelectionSource)를 씀.
// context.ts·lens-queries.ts는 import "server-only"라 그 모듈만 빈 모듈로 돌려 불러옵니다(context-select.test.ts와 같은 방법).
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { afterEach, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BundleChunk } from "../knowledge/bundle.ts";
import type { ReportSectionSpec } from "./section.ts";
import { clearChunkCache } from "../knowledge/chunk-cache.ts";
import { SYN_CHUNKS } from "../knowledge/fixtures/bundle-synthetic.ts";

type Resolve = (specifier: string, context: unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { setSelectionSource } = await import("../ai/context.ts");
const { loadCardBundle } = await import("../ai/context.ts");
const { loadLens, loadLensScopes, loadLensShared, trackChunks } = await import("./lens-queries.ts");
const { loadDraftKnown, recountLayoutItems, recountStored } = await import("./draft-recount-queries.ts");
const { loadScopeKeys } = await import("../prep/scope-queries.ts");

type Row = Record<string, unknown>;
type Op = [string, unknown[]];
// "meta->>grade"(jsonb 글 꺼내기)는 meta.grade로 읽음
const get = (r: Row, path: string): unknown => path.replace("->>", ".").split(".").reduce<unknown>((v, k) => (v as Row | undefined)?.[k], r);
const likeRe = (pat: string) => new RegExp(`^${pat.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/%/g, ".*")}$`);

/** 표마다 행을 주면 eq·neq·in·like·contains(meta.card_ids)로 거르고 range로 자르는 가짜 클라이언트(maybeSingle은 첫 행). rpc(검색)는 빈 결과. log = 부른 표 순서 */
function fakeDb(tables: Record<string, Row[]>, log: string[] = []): SupabaseClient {
  const run = (table: string, ops: Op[]) => {
    let rows = tables[table] ?? [];
    for (const [op, args] of ops) {
      if (op === "eq") rows = rows.filter((r) => get(r, String(args[0])) === args[1]);
      if (op === "neq") rows = rows.filter((r) => get(r, String(args[0])) !== args[1]);
      if (op === "contains") rows = rows.filter((r) => ((args[1] as { card_ids: string[] }).card_ids ?? []).every((id) => ((get(r, "meta.card_ids") as string[] | undefined) ?? []).includes(id)));
      if (op === "in") rows = rows.filter((r) => (args[1] as unknown[]).includes(get(r, String(args[0]))));
      if (op === "like") rows = rows.filter((r) => likeRe(String(args[1])).test(String(get(r, String(args[0])))));
      if (op === "range") rows = rows.slice(Number(args[0]), Number(args[1]) + 1);
    }
    return rows;
  };
  const builder = (table: string, ops: Op[]): unknown =>
    new Proxy(
      {},
      {
        get(_, prop: string) {
          if (prop === "then") return (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) => Promise.resolve({ data: run(table, ops), error: null }).then(ok, fail);
          if (prop === "maybeSingle") return () => Promise.resolve({ data: run(table, ops)[0] ?? null, error: null });
          return (...args: unknown[]) => builder(table, [...ops, [prop, args]]);
        },
      },
    );
  return { from: (t: string) => (log.push(t), builder(t, [])), rpc: () => Promise.resolve({ data: [] }) } as unknown as SupabaseClient;
}

/** 가점 실사 요청자료(평가 관점 유형 밖 — 연결 판정이 유형으로 거르지 않은 대응표 키 전부를 보는지 확인용) */
const BONUS_REQ: BundleChunk = { ...SYN_CHUNKS.find((c) => c.chunk_key === "att3-2604/qa/bonus/1")!, chunk_key: "att3-2604/req/bonus/1", unit_type: "request_evidence", text: "가점 요청자료" };
const CHUNKS = [...SYN_CHUNKS, BONUS_REQ];
const unitOf = new Map(CHUNKS.map((c) => [c.chunk_key, c.unit_type]));
const scope = (keys: string[]) => keys.map((chunk_key, i) => ({ card_id: "card-1", chunk_key, status: "auto", method: "ai", score: 1, rank: i + 1, basis: null, chunk: { unit_type: unitOf.get(chunk_key) } }));
const db = (linked: string[] = []) => fakeDb({ knowledge_chunks: CHUNKS as unknown as Row[], card_knowledge_scope: scope(linked) });
const AI_NONE = { ai: { text: "해당사항 없음", checked: false } };
const AI_ON = { ai: { text: "AI 안테나 자동판독", checked: true } };
const card = (evalUnitId: string, strategy?: unknown) => ({ id: "card-1", evalUnitId, data: { title: "안테나 판독", executionTask: "", ...(strategy ? { strategy } : {}) } });
/** 경평 선별 결과(꽂은 출처) — 가점 실사·이 사업 지적·실사 */
const PICK = ["att3-2604/qa/bonus/1", "plan-2607/eval25/BZ-1/e1/p01", "att3-2604/qa/BZ-1/2"];
const keys = async (c: ReturnType<typeof card>, linked: string[] = []) => (await loadLens(db(linked), c)).map((r) => `${r.group}:${r.key}`);

const saved = { select: process.env.KNOWLEDGE_SELECT, tracks: process.env.KNOWLEDGE_SELECT_TRACKS };
const restore = (key: string, v: string | undefined) => (v === undefined ? delete process.env[key] : (process.env[key] = v));
afterEach(() => {
  restore("KNOWLEDGE_SELECT", saved.select);
  restore("KNOWLEDGE_SELECT_TRACKS", saved.tracks);
  setSelectionSource(null);
  clearChunkCache();
});
const selectOn = () => {
  process.env.KNOWLEDGE_SELECT = "report";
  delete process.env.KNOWLEDGE_SELECT_TRACKS;
  setSelectionSource(async () => ({ keys: PICK, digest: { track: "t", unit: "u" } }));
};

test("평가 관점(선별): 무관 카드는 고른 조각 중 AI 가점 실사를 빼고, 관련 카드(AI활용 칸)는 그대로 넣음", async () => {
  selectOn();
  const plain = await keys(card("BZ-1", AI_NONE));
  assert.ok(plain.includes("survey:att3-2604/qa/BZ-1/2") && plain.includes("critiques:plan-2607/eval25/BZ-1/e1/p01"), "이 사업 지적·실사는 그대로");
  assert.ok(!plain.some((k) => k.endsWith("/bonus/1")), "무관 카드: 가점 실사 없음");
  const related = await keys(card("BZ-1", AI_ON));
  assert.ok(related.includes("survey:att3-2604/qa/bonus/1"), "관련 카드: 고른 순서대로 가점 실사");
  assert.deepEqual(related.filter((k) => !k.endsWith("/bonus/1")), plain, "가점 실사 말고는 같음");
});

test("평가 관점(선별): 관련 판정의 대응표 연결은 유형으로 거르지 않은 키 전부 — 평가 관점 유형 밖 요청자료만 연결돼도 관련", async () => {
  selectOn();
  assert.ok((await keys(card("BZ-1", AI_NONE), [BONUS_REQ.chunk_key])).includes("survey:att3-2604/qa/bonus/1"));
  assert.ok(!(await keys(card("BZ-1", AI_NONE), ["att3-2604/qa/BZ-1/1"])).some((k) => k.endsWith("/bonus/1")), "가점 실사가 아닌 연결은 관련 판정에 안 셈");
});

test("평가 관점(선별, 경영관리): 지표 13 카드는 가점 실사를 넣고 다른 지표 카드는 뺌", async () => {
  selectOn();
  assert.ok((await keys(card("MG-13"))).includes("survey:att3-2604/qa/bonus/1"));
  assert.ok(!(await keys(card("MG-3"))).some((k) => k.endsWith("/bonus/1")));
});

test("평가 관점: 선별이 꺼져 있으면 가점 거르기와 상관없이 예전 그대로(검색 순 자리 — 사업 없는 가점 실사는 검색에 안 걸림)", async () => {
  delete process.env.KNOWLEDGE_SELECT;
  assert.deepEqual(await keys(card("BZ-1", AI_NONE)), await keys(card("BZ-1", AI_ON)));
});

// ── 속도 2단계(2026-12-08): 한 번 읽어 넘기기 — 결과는 예전 읽기와 같아야 함 ──────────────────────────────

/** 경영관리 지표3 카드용 공통 근거 조각(평가 관점 경영관리 질의가 찾는 키 꼴) + 외부 컨설팅 의견(card-1 — 층에 안 듦) */
const MG_EXTRA: BundleChunk[] = [
  { ...SYN_CHUNKS[0], chunk_key: "plan-2607/handbook26/MG-3/k1", unit_type: "handbook_indicator", track: "경영관리", business: "MG-3", text: "지표3 편람 조각" },
  { ...SYN_CHUNKS[0], chunk_key: "plan-2607/eval25/MG-3/p1", unit_type: "evaluator_comment", track: "경영관리", business: "MG-3", text: "지표3 의견 하나" },
  { ...SYN_CHUNKS[0], chunk_key: "mid25-mg/MG-3/r1", unit_type: "finding_row", track: "경영관리", business: "MG-3", text: "지표3 중간 지적" },
  { ...SYN_CHUNKS[0], chunk_key: "consult/MG-3/1", unit_type: "consult_comment", track: "경영관리", business: "MG-3", meta: { card_ids: ["card-1"] }, text: "컨설팅 의견 77건" },
];
/** 대응표 행: 과제별 키(순위 섞음) + 다른 상태(candidate·rejected — 표시 안 함) */
const scopeRows = (byCard: Record<string, string[]>) =>
  Object.entries(byCard).flatMap(([card_id, ks]) => [
    ...ks.map((chunk_key, i) => ({ card_id, chunk_key, status: i % 2 ? "confirmed" : "auto", method: "ai", score: 1, rank: ks.length - i, basis: null, chunk: { unit_type: unitOf.get(chunk_key) ?? "qa_pair" } })),
    { card_id, chunk_key: "att3-2604/qa/BZ-2/1", status: "rejected", method: "human", score: null, rank: 0, basis: null, chunk: { unit_type: "qa_pair" } },
    { card_id, chunk_key: "plan-2607/narr/I/1", status: "candidate", method: "ai", score: null, rank: 0, basis: null, chunk: { unit_type: "plan_section" } },
  ]);
const LINKS: Record<string, string[]> = {
  "card-1": ["att3-2604/qa/BZ-1/1", "rpt25-biz/BZ-1/a", "plan-2607/eval25/BZ-1/e1/p02", "up-m/1", "att3-2604/qa/bonus/1"],
  "card-2": ["rpt25-biz/BZ-1/b", "mid25-biz/BZ-1/r1"],
  "card-3": [],
};
const richDb = (log: string[] = []) =>
  fakeDb({ knowledge_chunks: [...CHUNKS, ...MG_EXTRA] as unknown as Row[], card_knowledge_scope: scopeRows(LINKS), task_map: [{ card_id: "card-1", plan_task_key: "plan/task/1-1" }] }, log);
const cardOf = (id: string, evalUnitId = "BZ-1") => ({ id, evalUnitId, data: { title: "안테나 판독", executionTask: "", ...AI_NONE } });
const modes = [() => delete process.env.KNOWLEDGE_SELECT, selectOn];

test("loadLensScopes: 여러 과제 한 번 = 과제마다 loadScopeKeys(유형 무관·지적·실사만) — auto·confirmed만, 순위 순", async () => {
  const log: string[] = [];
  const db = richDb(log);
  const got = await loadLensScopes(db, ["card-1", "card-2", "card-3", "card-x"]);
  assert.deepEqual(log, ["card_knowledge_scope"], "대응표 한 번");
  for (const id of ["card-1", "card-2", "card-3", "card-x"]) {
    assert.deepEqual(got.get(id), { all: await loadScopeKeys(db, id), lens: await loadScopeKeys(db, id, ["evaluator_comment", "finding_row", "qa_pair", "qa_part"]) }, id);
  }
  assert.deepEqual(got.get("card-2")?.all, ["mid25-biz/BZ-1/r1", "rpt25-biz/BZ-1/b"], "순위 순(rank 1 먼저)");
});

test("평가 관점: 평가단위 공통 근거(loadLensShared)·대응표 키(값·약속)를 넘겨도 넘기지 않을 때와 같음 — 두 트랙, 선별 켬·끔", async () => {
  for (const mode of modes) {
    mode();
    for (const [id, unit] of [["card-1", "BZ-1"], ["card-2", "BZ-1"], ["card-3", "BZ-1"], ["card-1", "MG-3"]] as const) {
      clearChunkCache();
      const db = richDb();
      const c = cardOf(id, unit);
      const want = await loadLens(db, c);
      const scope = (await loadLensScopes(db, [id])).get(id)!;
      const shared = await loadLensShared(db, unit);
      assert.deepEqual(await loadLens(db, c, { shared, scope }), want, `${id} ${unit}`);
      assert.deepEqual(await loadLens(db, c, { scope: Promise.resolve(scope) }), want, `${id} ${unit} 약속`);
    }
  }
  // 다른 트랙의 공통 근거를 잘못 넘기면 쓰지 않고 읽음
  const db = richDb();
  assert.deepEqual(await loadLens(db, cardOf("card-1", "MG-3"), { shared: await loadLensShared(db, "BZ-1") }), await loadLens(db, cardOf("card-1", "MG-3")));
});

test("평가 관점 유관기관 사례: B+·B0만 읽어도(DB 거름) 모든 사례로 고른 것과 같음", async () => {
  const lens = await loadLens(richDb(), cardOf("card-1"));
  const { pickLens } = await import("./lens.ts");
  const all = pickLens({ criteria: [], linked: [], execution: [], searched: [], peers: CHUNKS.filter((c) => c.unit_type === "peer_case") as never });
  assert.deepEqual(lens.filter((r) => r.group === "peers"), all);
  assert.deepEqual(all.map((r) => r.key), ["peer25-biz/bplus-ship", "peer25-biz/b0-radio"]);
  const shared = await loadLensShared(richDb(), "BZ-1");
  assert.equal(shared.kind === "biz" && shared.peers.some((r) => r.chunk_key === "peer25-biz/c"), false, "C 등급은 읽지 않음");
});

test("다시 세기 숫자 근거(연결 조각) = 만들 때 relevantRefs(loadCardBundle(…, report)) — 선별·과제 목록 행·컨설팅 의견을 안 읽어도 같은 글, 연결이 없으면 조각을 안 읽음", async () => {
  const { draftEvidence } = await import("./section.ts");
  const { relevantRefs } = await import("../knowledge/bundle.ts");
  const { yearActuals } = await import("./actuals.ts");
  const { isoDay } = await import("../format.ts");
  const spec = { version: 3, sources: [], priorKeys: [] } as never;
  for (const mode of modes) {
    mode();
    for (const [id, unit] of [["card-1", "BZ-1"], ["card-2", "BZ-1"], ["card-3", "BZ-1"], ["card-1", "MG-3"]] as const) {
      clearChunkCache();
      const db = richDb();
      const c = cardOf(id, unit);
      const kb = await loadCardBundle(db, c as never, "report");
      const want = draftEvidence([], [], [], yearActuals(c.data, isoDay(), unit.startsWith("MG-") ? { wide: true } : {}), relevantRefs(kb)).known;
      const card = { id, eval_unit_id: unit, task_no: null, team_id: 7, data: c.data };
      const got = await loadDraftKnown(db, card, spec, 2026, { lens: [], priorSections: [], mgNumbers: "" });
      assert.equal(got.known, want, `${id} ${unit}`);
      const pre = (await loadLensScopes(db, [id])).get(id)!;
      assert.equal((await loadDraftKnown(db, card, spec, 2026, { lens: [], priorSections: [], mgNumbers: "", linked: Promise.resolve(pre.all) })).known, want, `${id} ${unit} 약속`);
    }
  }
  const card1 = await loadDraftKnown(richDb(), { id: "card-1", eval_unit_id: "BZ-1", task_no: null, team_id: 7, data: cardOf("card-1").data }, spec, 2026, { lens: [], priorSections: [] });
  assert.match(card1.known, /120건/, "연결한 2025 절의 숫자는 근거");
  clearChunkCache();
  const log: string[] = [];
  await loadDraftKnown(richDb(log), { id: "card-3", eval_unit_id: "BZ-1", task_no: null, team_id: 7, data: {} }, spec, 2026, { lens: [], priorSections: [], linked: [] });
  assert.deepEqual(log, [], "연결 없음 + 다 넘김 → 아무것도 안 읽음");
});

test("사업 조판 다시 세기(recountLayoutItems): 과제마다 따로 센 것과 같은 보기, 대응표는 한 번", async () => {
  const blockSpec = (items: string[]): ReportSectionSpec =>
    ({ version: 3, card: { id: "x", taskNo: "1-가", title: "가짜" }, business: { no: 1, name: "가짜" }, task: { no: "1-1", title: "가짜" }, sub: { mark: "가", title: "가짜", markers: [] }, rows: [], blocks: [{ kind: "bullets", label: "추진성과", title: "", variant: "", text: "", items, cells: [], rows: [], series: [], badge: "" }], results: [], caption: "", module: 1, sources: [], priorKeys: [] }) as unknown as ReportSectionSpec;
  const items: Array<{ cardId: string; spec: ReportSectionSpec | null; unknownNumbers?: string[] }> = [
    { cardId: "card-1", spec: blockSpec(["전국 확산 120건", "측정 35곳 확대", "만족도 91.2점"]), unknownNumbers: [] },
    { cardId: "card-2", spec: blockSpec(["측정 35곳 확대", "참여 4,567명"]), unknownNumbers: ["4,567"] },
    { cardId: "card-3", spec: blockSpec(["전국 확산 120건"]) },
    { cardId: "card-4", spec: null },
  ];
  for (const mode of modes) {
    mode();
    clearChunkCache();
    const log: string[] = [];
    const tables = {
      knowledge_chunks: [...CHUNKS, ...MG_EXTRA] as unknown as Row[],
      card_knowledge_scope: scopeRows(LINKS),
      cards: ["card-1", "card-2", "card-3"].map((id) => ({ id, team_id: 7, eval_unit_id: "BZ-1", data: cardOf(id).data })),
      reports: [{ id: 11, team_id: 7, eval_unit_id: "BZ-1", year: 2026 }],
    };
    const got = await recountLayoutItems(fakeDb(tables, log), "BZ-1", 2026, items);
    assert.deepEqual([...got.keys()], ["card-1", "card-2", "card-3"]);
    for (const it of items) {
      if (!it.spec) continue;
      const card = { id: it.cardId, eval_unit_id: "BZ-1", task_no: null, team_id: 7, data: cardOf(it.cardId).data };
      const one = await recountStored(fakeDb(tables), card, it.spec, 2026, { unknown: it.unknownNumbers, warnings: [] }, { reportId: 11 });
      assert.deepEqual(got.get(it.cardId), one, it.cardId);
    }
    assert.deepEqual(got.get("card-1")?.unknown, ["35", "91.2"], "연결한 2025 절(BZ-1/a 120건)은 근거, 연결 안 한 절(BZ-1/b 35곳)·어디에도 없는 숫자는 없는 숫자");
    // 선별 켬(report): 선별 결과 키·뺌 행을 과제 전체 한 번씩 미리 읽음(속도 3단계 T3 — 꽂은 선별 출처라 쓰이지는 않음), 대응표 = 평가 관점 키 + 뺌 행
    const on = process.env.KNOWLEDGE_SELECT === "report";
    assert.equal(log.filter((t) => t === "card_knowledge_scope").length, on ? 2 : 1, "대응표는 한 번(선별 켬이면 뺌 행 한 번 더)");
    assert.equal(log.filter((t) => t === "card_knowledge_select").length, on ? 1 : 0, "선별 결과 표는 선별 켬일 때만 한 번");
  }
});

test("trackChunks: 캐시가 빌 때 같은 트랙을 동시에 읽으면 한 번만(다른 트랙은 따로), 끝나면 다음 읽기는 캐시", async () => {
  clearChunkCache();
  const log: string[] = [];
  const db = fakeDb({ knowledge_chunks: CHUNKS as unknown as Row[] }, log);
  const [a, b, c] = await Promise.all([trackChunks(db, "BZ-1"), trackChunks(db, "BZ-2"), trackChunks(db, "MG-3")]);
  assert.equal(a, b, "같은 트랙(주요사업)은 같은 배열");
  assert.notEqual(a, c);
  // 공통 지식 판(knowledge_rev — 가짜 DB에는 없어 못 읽음 → 5분 만료)은 같은 클라이언트가 한 번만 읽음(2026-12-08 속도 3단계 T1)
  assert.deepEqual(log, ["knowledge_rev", "knowledge_chunks", "knowledge_chunks"], "판 한 번 + 주요사업 한 번 + 경영관리 한 번");
  await trackChunks(db, "BZ-3");
  assert.equal(log.length, 3, "캐시");
});
