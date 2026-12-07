// 공통 지식 선별 방식(실험, 기본 꺼짐)의 연결: loadCardBundle·loadLens가 KNOWLEDGE_SELECT와 출처(꽂힌 것 / DB 선별 결과 표·규칙 문서)에 따라 고르는지.
// 실제 DB 대신 질의를 흉내 내는 가짜 클라이언트(eq·in·like만 거름)와 합성 조각(lib/knowledge/fixtures/bundle-synthetic.ts)을 씀.
// context.ts·lens-queries.ts는 import "server-only"라 그 모듈만 빈 모듈로 돌려 불러옵니다(run.test.ts와 같은 방법).
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { afterEach, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type BundleChunk, RULES_DIGEST_UNIT, buildBundle, relevantRefs } from "../knowledge/bundle.ts";
import { cachedChunks, clearChunkCache } from "../knowledge/chunk-cache.ts";
import { chunkHash, digestChunks, digestTarget } from "../knowledge/rules-digest.ts";
import { writerBundleOpts, writerScope } from "../knowledge/mode-profile.ts";
import { SELECT_MIN_KEYS } from "../knowledge/select.ts";
import { BIZ_TRACK, MGMT_TRACK } from "../tracks/index.ts";
import { SYN_BIZ_CARD, SYN_CHUNKS, SYN_MG_CARD } from "../knowledge/fixtures/bundle-synthetic.ts";

type Resolve = (specifier: string, context: unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { cardSelectInfo, cardSelectPreview, loadBundleChunks, loadCardBundle, loadCardSelection, loadMethodChunks, loadSelectKeysFor, reportSelectPreview, setSelectionSource } = await import("./context.ts");
const { loadLens } = await import("../reports/lens-queries.ts");

type Op = [string, unknown[]];
type Row = Record<string, unknown>;
/** 칸 경로 — "a.b"와 jsonb 글 꺼내기 "meta->>usage" 둘 다 */
const get = (r: Row, path: string): unknown => path.split(/\.|->>/).reduce<unknown>((v, k) => (v as Row | undefined)?.[k], r);
const likeRe = (pat: string) => new RegExp(`^${pat.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/%/g, ".*")}$`);

/** 표마다 행을 주면 eq·in·like로 거르고 range로 자르는 가짜 클라이언트. rpc는 found를 돌려줌 */
function fakeDb(tables: Record<string, Row[]>, found: string[] = []): SupabaseClient {
  const run = (table: string, ops: Op[]) => {
    let rows = tables[table] ?? [];
    for (const [op, args] of ops) {
      if (op === "eq") rows = rows.filter((r) => get(r, String(args[0])) === args[1]);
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
  return { from: (t: string) => builder(t, []), rpc: () => Promise.resolve({ data: found.map((chunk_key) => ({ chunk_key })) }) } as unknown as SupabaseClient;
}

const synOf = (key: string) => SYN_CHUNKS.find((c) => c.chunk_key === key)!;
/** 규칙 문서 조각의 meta.sources = 원문 조각 key·해시(rules-digest.ts chunkHash) — 지금 원문과 같으면 낡지 않음 */
const sourcesOf = (...keys: string[]) => keys.map((key) => ({ key, hash: chunkHash(synOf(key)) }));
/** 실제 입력 범위(digestChunks — 트랙 공통 ①②·평가단위 ③ 기준류)와 같은 sources — 범위와 어긋나면 낡음(digestScopeFresh) */
const rangeSources = (id: string) => sourcesOf(...digestChunks(SYN_CHUNKS, digestTarget(id)).map((c) => c.chunk_key));
const digest = (key: string, business: string | null, text: string, sources: unknown = rangeSources("track-biz")): BundleChunk => ({
  chunk_key: key,
  doc_id: "rules-biz",
  seq: 0,
  unit_type: RULES_DIGEST_UNIT,
  track: "주요사업",
  business,
  title: key,
  text,
  context_prefix: null,
  meta: { usage: "rules_digest", sources },
});
const DIGESTS = [digest("digest/biz", null, "트랙 공통 규칙 문서"), digest("digest/BZ-1", "BZ-1", "BZ-1 규칙 문서", rangeSources("BZ-1"))];
const unitOf = new Map(SYN_CHUNKS.map((c) => [c.chunk_key, c.unit_type]));
const scope = (keys: string[], status = "auto") => keys.map((chunk_key, i) => ({ card_id: "card-1", chunk_key, status, method: "ai", score: 1, rank: i + 1, basis: null, chunk: { unit_type: unitOf.get(chunk_key) } }));
const CARD = { id: "card-1", ...SYN_BIZ_CARD };
const LINKED = ["att3-2604/qa/BZ-1/1"];
/** 선별 결과 표(card_knowledge_select)에 넣는 사례류 키 — 순위 순(SELECT_MIN_KEYS개 이상) */
const SEL = ["rpt25-biz/BZ-1/b", "plan-2607/eval25/BZ-1/e1/p02", "att3-2604/qa/BZ-1/2", "plan-2607/eval25/BZ-1/e2/p01", "rpt25-biz/BZ-1/a"];
/** 표 행 — 일부러 순위를 거꾸로 넣음(읽을 때 순위 순으로 정렬해야 함) */
const selectRows = (keys: string[]) => keys.map((chunk_key, i) => ({ card_id: "card-1", chunk_key, rank: i + 1, score: 0.9, judge: "test" })).reverse();

const db = (chunks: BundleChunk[], found: string[] = [], o: { select?: string[]; rejected?: string[] } = {}) =>
  fakeDb({ knowledge_chunks: chunks as unknown as Row[], card_knowledge_scope: [...scope(LINKED), ...scope(o.rejected ?? [], "rejected")], card_knowledge_select: selectRows(o.select ?? SEL), task_map: [] }, found);

function withEnv(v: string | undefined, key = "KNOWLEDGE_SELECT") {
  if (v === undefined) delete process.env[key];
  else process.env[key] = v;
}
const saved = process.env.KNOWLEDGE_SELECT;
const savedTracks = process.env.KNOWLEDGE_SELECT_TRACKS;
afterEach(() => {
  withEnv(saved);
  withEnv(savedTracks, "KNOWLEDGE_SELECT_TRACKS");
  setSelectionSource(null);
  clearChunkCache();
});

test("설정이 꺼져 있으면(비었거나 다른 용도만) 통째로 넣기 묶음 그대로 — 규칙 문서가 적재돼 있어도", async () => {
  const expected = buildBundle(SYN_CHUNKS, CARD, LINKED, null, "card");
  for (const env of [undefined, "", "report"]) {
    withEnv(env);
    clearChunkCache();
    const b = await loadCardBundle(db([...SYN_CHUNKS, ...DIGESTS]), CARD, "card");
    assert.equal(b.select, undefined, String(env));
    assert.deepEqual(b, expected);
  }
});

test("DB 출처: 같은 트랙 rules_digest(사업 없음 = 트랙 공통, 사업 = 평가단위)로 선별, 고른 키 = 선별 결과 표(순위 순) + 대응표(자동·확정)는 늘", async () => {
  withEnv("card,report");
  const b = await loadCardBundle(db([...SYN_CHUNKS, ...DIGESTS]), CARD, "card");
  assert.deepEqual(b.select?.digest, { track: "트랙 공통 규칙 문서", unit: "BZ-1 규칙 문서" });
  assert.deepEqual(b.select?.picked.map((r) => r.key), [...SEL, ...LINKED], "표의 순위 순 → 과제 연결");
  assert.ok(!b.select?.all.some((r) => r.unitType === RULES_DIGEST_UNIT), "규칙 문서 조각은 원문 대조 목록에도 안 섞임");
});

test("기능 단위 설정: report,chat이면 질문만 선별, 작성지원·코멘트는 통째로 넣기 / card는 셋 다 선별 / 기능을 안 넘기면 용도로만", async () => {
  const chunks = [...SYN_CHUNKS, ...DIGESTS];
  const expected = buildBundle(SYN_CHUNKS, CARD, LINKED, null, "card");
  withEnv("report,chat");
  assert.deepEqual(await loadCardBundle(db(chunks), CARD, "card", "writer"), expected, "작성지원은 통째로 넣기 그대로");
  assert.deepEqual(await loadCardBundle(db(chunks), CARD, "card", "comment"), expected, "코멘트는 통째로 넣기 그대로");
  assert.deepEqual(await loadCardBundle(db(chunks), CARD, "card"), expected, "기능을 안 넘기면 용도(card)로만 — 꺼짐");
  assert.deepEqual((await loadCardBundle(db(chunks), CARD, "card", "chat")).select?.picked.map((r) => r.key), [...SEL, ...LINKED], "질문은 선별");
  withEnv("card");
  for (const f of ["writer", "chat", "comment"] as const) assert.ok((await loadCardBundle(db(chunks), CARD, "card", f)).select, `card면 ${f}도 선별`);
  assert.ok((await loadCardBundle(db(chunks), CARD, "card")).select, "기능 없이도 그대로");
});

test("진행 줄 미리 보기(cardSelectPreview): 선별이 실제로 적용되는 기능만 고른 수, 꺼졌거나 통째로 넣기로 돌아가면 빈 값", async () => {
  const card = { id: CARD.id, evalUnitId: CARD.evalUnitId, data: CARD.data };
  withEnv("report,chat");
  const n = SEL.length + LINKED.length;
  assert.deepEqual(await cardSelectPreview(db([...SYN_CHUNKS, ...DIGESTS]), card), { chat: n });
  clearChunkCache();
  assert.deepEqual(await cardSelectPreview(db(SYN_CHUNKS), card), {}, "규칙 문서 없음 → 통째로 넣기");
  withEnv("card");
  clearChunkCache();
  assert.deepEqual(await cardSelectPreview(db([...SYN_CHUNKS, ...DIGESTS]), card), { writer: n, chat: n, comment: n });
  for (const env of [undefined, "", "report"]) {
    withEnv(env);
    assert.deepEqual(await cardSelectPreview(db([...SYN_CHUNKS, ...DIGESTS]), card), {}, String(env));
  }
});

test("규칙 문서가 없거나 기준류 자리를 다 못 대신하면 통째로 넣기(반쪽 선별 안 함)", async () => {
  withEnv("card");
  assert.equal((await loadCardBundle(db(SYN_CHUNKS), CARD, "card")).select, undefined, "규칙 문서 없음");
  clearChunkCache();
  assert.equal((await loadCardBundle(db([...SYN_CHUNKS, DIGESTS[0]]), CARD, "card")).select, undefined, "평가단위 규칙 문서 없음(③에 편람·Pool이 있음)");
});

test("경평 진행 줄 미리 보기(reportSelectPreview): report가 켜지고 선별이 실제로 적용되면 고른 수(+ 채운 수), 통째로 넣으면 null + 사유, 꺼졌으면 null만", async () => {
  const card = { id: CARD.id, evalUnitId: CARD.evalUnitId, data: CARD.data };
  withEnv("report,chat");
  assert.deepEqual(await reportSelectPreview(db([...SYN_CHUNKS, ...DIGESTS]), card), { selected: SEL.length + LINKED.length });
  assert.deepEqual(await reportSelectPreview(db([...SYN_CHUNKS, ...DIGESTS], [], { select: [] }), card), { selected: SELECT_MIN_KEYS, note: { filled: SELECT_MIN_KEYS - LINKED.length } }, "선별 행 없음 → 과제 연결 + 닮은 순으로 채움");
  clearChunkCache();
  assert.deepEqual(await reportSelectPreview(db(SYN_CHUNKS), card), { selected: null, note: { miss: "digest-missing" } }, "규칙 문서 없음");
  for (const env of [undefined, "", "chat", "card"]) {
    withEnv(env);
    assert.deepEqual(await reportSelectPreview(db([...SYN_CHUNKS, ...DIGESTS]), card), { selected: null }, String(env));
  }
});

test("DB 출처 선별 결과 표: 대응표 rejected 조각은 표에 있어도 빼고, 남은 수가 SELECT_MIN_KEYS 미만이면 과제 연결 → 닮은 순으로 채우고, 채워도 모자라면 통째로 넣기(사유 few-keys)", async () => {
  withEnv("report");
  const chunks = [...SYN_CHUNKS, ...DIGESTS];
  const bundle = async (o: { select?: string[]; rejected?: string[] }) => loadCardBundle(db(chunks, [], o), CARD, "report");
  const picked = async (o: { select?: string[]; rejected?: string[] }) => (await bundle(o)).select?.picked.map((r) => r.key);
  assert.equal(SELECT_MIN_KEYS, 5);
  const extra = [...SEL, "plan-2607/eval25/BZ-1/e1/p01"];
  assert.deepEqual(await picked({ select: extra, rejected: ["att3-2604/qa/BZ-1/2"] }), [...extra.filter((k) => k !== "att3-2604/qa/BZ-1/2"), ...LINKED], "rejected는 빼고 순위 순");
  const four = await bundle({ select: SEL.slice(0, 4) });
  assert.deepEqual(four.select?.picked.map((r) => r.key), [...SEL.slice(0, 4), ...LINKED], "4개 + 과제 연결 1개 = 5개 → 채울 것 없이 선별");
  assert.deepEqual(four.select?.filled, [], "채우기 길은 탔지만 닮은 순으로 더한 것 없음 — 빈 목록(표시는 「과제 연결로 채움」)");
  assert.equal((await bundle({ select: SEL })).select?.filled, undefined, "5건 이상이면 칸 없음");
  const none = await bundle({ select: [] });
  const sim = buildBundle(SYN_CHUNKS, CARD, LINKED, null, "report").list.similar;
  assert.deepEqual(none.select?.picked.map((r) => r.key).slice(0, LINKED.length), LINKED, "선별 행 0개 → 과제 연결 먼저");
  assert.equal(none.select?.picked.length, SELECT_MIN_KEYS, "닮은 순으로 꼭 SELECT_MIN_KEYS개까지만 채움");
  assert.deepEqual(none.select?.filled, none.select?.picked.slice(LINKED.length).map((r) => r.key));
  assert.ok(none.select?.filled?.every((k, i, xs) => i === 0 || sim.indexOf(xs[i - 1]) < sim.indexOf(k)), "채운 키는 닮은 순(list.similar) 순서");
  assert.equal(none.selectMiss, undefined);
  // 사례류를 거의 다 rejected로 막으면(채울 후보 없음) 통째로 넣기 + 사유
  const selectable = none.select!.all.filter((r) => none.select!.picked.some((p) => p.key === r.key) || none.select!.unpicked.some((u) => u.key === r.key)).map((r) => r.key);
  const blocked = await bundle({ select: [], rejected: selectable.filter((k) => !LINKED.includes(k)) });
  assert.equal(blocked.select, undefined, "채워도 모자람 → 통째로 넣기");
  assert.equal(blocked.selectMiss, "few-keys", "rejected 조각은 채우기에도 안 씀");
});

test("여러 과제 선별 결과 키(loadSelectKeysFor, 속도 3단계 T3): 과제마다 따로 읽은 선별과 같은 결과, 1000행 넘어도 이어 읽고, 읽기 오류면 모든 과제가 행 없음", async () => {
  withEnv("report");
  const chunks = [...SYN_CHUNKS, ...DIGESTS];
  const CARD2 = { ...CARD, id: "card-2" };
  // card-2는 순위를 섞어 1,200행(같은 키를 되풀이 — 정렬·이어 읽기만 봄)과 rejected 하나
  const many = Array.from({ length: 1200 }, (_, i) => ({ card_id: "card-2", chunk_key: SEL[i % SEL.length], rank: 1200 - i, score: 0.5, judge: "test" }));
  const tables = {
    knowledge_chunks: chunks as unknown as Row[],
    card_knowledge_scope: [...scope(LINKED), ...scope(["att3-2604/qa/BZ-1/2"], "rejected").map((r) => ({ ...r, card_id: "card-2" }))],
    card_knowledge_select: [...selectRows(SEL), ...many],
    task_map: [],
  };
  const pre = await loadSelectKeysFor(fakeDb(tables), ["card-1", "card-2", "card-x"]);
  assert.equal(pre.get("card-2")?.keys.length, 1200 - 240, "1000행 넘어도 이어 읽음(rejected 키 240행은 뺌)");
  for (const c of [CARD, CARD2, { ...CARD, id: "card-x" }]) {
    const one = await loadCardSelection(fakeDb(tables), c, "report", { chunks });
    const batched = await loadCardSelection(fakeDb(tables), c, "report", { chunks, selectKeys: pre.get(c.id)! });
    assert.deepEqual(batched, one, c.id);
  }
  // 모든 질의가 오류로 끝나는 가짜(어느 메서드든 이어 부르고 range에서 오류)
  const failing: unknown = new Proxy({}, { get: (_, p) => (p === "range" ? async () => ({ data: null, error: { message: "x" } }) : () => failing) });
  const broken = { from: () => failing } as unknown as SupabaseClient;
  assert.deepEqual([...(await loadSelectKeysFor(broken, ["card-1"])).entries()], [["card-1", { keys: [], rejected: new Set() }]]);
});

test("통째로 넣은 사유(selectMiss): 규칙 문서 없음·낡음·기준류 자리 못 대신함 — 설정이 꺼졌거나 트랙이 꺼진 것은 사유가 아님(칸 없음), 평가 관점용 loadCardSelection은 채우지 않음", async () => {
  withEnv("report");
  const miss = async (chunks: BundleChunk[], o: { select?: string[] } = {}) => {
    clearChunkCache();
    return (await loadCardBundle(db(chunks, [], o), CARD, "report")).selectMiss;
  };
  assert.equal(await miss(SYN_CHUNKS), "digest-missing");
  const changed = SYN_CHUNKS.map((c) => (c.chunk_key === "plan-2607/handbook26/BZ-1/k1" ? { ...c, text: `${c.text} 고침` } : c));
  assert.equal(await miss([...changed, ...DIGESTS]), "digest-stale");
  assert.equal(await miss([...SYN_CHUNKS, DIGESTS[0]]), "digest-gap", "평가단위 규칙 문서 없음(③에 편람·Pool이 있음)");
  assert.equal(await miss([...SYN_CHUNKS, ...DIGESTS]), undefined, "선별됨");
  withEnv("주요사업", "KNOWLEDGE_SELECT_TRACKS");
  withEnv("경영관리", "KNOWLEDGE_SELECT_TRACKS");
  assert.equal(await miss(SYN_CHUNKS), undefined, "트랙이 꺼짐 — 사유 아님");
  withEnv(undefined, "KNOWLEDGE_SELECT_TRACKS");
  withEnv("chat");
  assert.equal(await miss(SYN_CHUNKS), undefined, "용도가 꺼짐 — 사유 아님");
  withEnv("report");
  clearChunkCache();
  const { loadCardSelection } = await import("./context.ts");
  assert.equal(await loadCardSelection(db([...SYN_CHUNKS, ...DIGESTS], [], { select: [] }), CARD, "report"), null, "묶음 없이 부르면 채우지 않음(평가 관점은 검색 순 그대로)");
});

test("DB 출처 규칙 문서가 낡으면 통째로 넣기: 원문 해시가 다름 · 원문 조각이 사라짐 · sources 기록 없음", async () => {
  withEnv("report");
  const sel = async (digests: BundleChunk[], chunks = SYN_CHUNKS) => {
    clearChunkCache();
    return (await loadCardBundle(db([...chunks, ...digests]), CARD, "report")).select;
  };
  assert.ok(await sel(DIGESTS), "지금 원문과 같으면 선별");
  const changed = SYN_CHUNKS.map((c) => (c.chunk_key === "plan-2607/handbook26/BZ-1/k1" ? { ...c, text: `${c.text} 고침` } : c));
  assert.equal(await sel(DIGESTS, changed), undefined, "평가단위 규칙 문서의 원문 글이 바뀜");
  assert.equal(await sel([DIGESTS[0], digest("digest/BZ-1", "BZ-1", "BZ-1 규칙 문서", [{ key: "plan-2607/handbook26/BZ-1/gone", hash: "0000000000000000" }])]), undefined, "원문 조각이 사라짐");
  assert.equal(await sel([digest("digest/biz", null, "트랙 공통 규칙 문서", null), DIGESTS[1]]), undefined, "sources 기록 없음");
  const added: BundleChunk = { ...synOf("plan-2607/handbook26/BZ-1/k1"), chunk_key: "plan-2607/handbook26/BZ-1/new" };
  assert.equal(await sel(DIGESTS, [...SYN_CHUNKS, added]), undefined, "범위에 새 기준류 조각이 들어옴(sources에 없음)");
});

test("DB 출처 트랙(KNOWLEDGE_SELECT_TRACKS): 목록에 없는 트랙은 규칙 문서·선별 행이 있어도 통째로 넣기, 비면 모든 트랙 — 꽂은 출처에는 안 씀", async () => {
  withEnv("report");
  const sel = async () => {
    clearChunkCache();
    return (await loadCardBundle(db([...SYN_CHUNKS, ...DIGESTS]), CARD, "report")).select;
  };
  for (const tracks of [undefined, "", "주요사업", "경영관리, 주요사업"]) {
    withEnv(tracks, "KNOWLEDGE_SELECT_TRACKS");
    assert.ok(await sel(), `켜짐: ${String(tracks)}`);
  }
  withEnv("경영관리", "KNOWLEDGE_SELECT_TRACKS");
  assert.equal(await sel(), undefined, "주요사업 카드는 꺼짐");
  setSelectionSource(async () => ({ keys: ["rpt25-biz/BZ-1/b"], digest: { track: "파일 트랙", unit: "파일 BZ-1" } }));
  assert.ok(await sel(), "꽂은 출처(실험)는 트랙 설정·최소 개수와 상관없이");
});

// ---- 경영관리(기준류 원문 그대로 — TrackSpec.selectRules = raw)·트랙별 기능 설정(2026-11-21)

const mgQa = (n: number): BundleChunk => ({ chunk_key: `mg/qa/MG-3/${n}`, doc_id: "qa25-mg-03", seq: n, unit_type: "qa_pair", track: "경영관리", business: "MG-3", title: `지표3 실사 ${n}`, text: `지표3 실사 질의와 답 ${n}`, context_prefix: null, meta: null });
/** 경영관리 합성 조각 + 지표3 실사 3건(사례류가 SELECT_MIN_KEYS개 이상이 되게) */
const MG_CHUNKS = [...SYN_CHUNKS, mgQa(1), mgQa(2), mgQa(3)];
const MG_CARD = { id: "card-mg", evalUnitId: "MG-3", data: SYN_MG_CARD.data };
const MG_LINKED = ["mg/eval/MG-3/1"];
const MG_SEL = ["mg/qa/MG-3/2", "rpt25-mg-03/1", "mg/eval/MG-3/1", "mg/qa/MG-3/1", "mg/qa/MG-3/3"];
/** 두 카드(주요사업 card-1·경영관리 card-mg)의 대응표·선별 행 — 규칙 문서는 주요사업 것만 */
const bothDb = (o: { mgSelect?: string[] } = {}) =>
  fakeDb({
    knowledge_chunks: [...MG_CHUNKS, ...DIGESTS] as unknown as Row[],
    card_knowledge_scope: [...scope(LINKED), ...MG_LINKED.map((chunk_key, i) => ({ card_id: "card-mg", chunk_key, status: "auto", method: "ai", score: 1, rank: i + 1, basis: null }))],
    card_knowledge_select: [...selectRows(SEL), ...(o.mgSelect ?? MG_SEL).map((chunk_key, i) => ({ card_id: "card-mg", chunk_key, rank: i + 1, score: 0.5, judge: "test" }))],
    task_map: [],
  });

test("경영관리 DB 출처(raw): 규칙 문서 없이 고른 키만 — 기준류(서술·편람) 원문은 층에 남고 규칙 문서 글은 빔, 5건 미만이면 닮은 순으로 채움", async () => {
  withEnv("card");
  withEnv("경영관리", "KNOWLEDGE_SELECT_TRACKS");
  const b = await loadCardBundle(bothDb(), MG_CARD, "card", "writer");
  assert.ok(b.select, "규칙 문서(rules_digest)가 없어도 선별");
  assert.deepEqual(b.select.digest, { track: "", unit: "" });
  assert.deepEqual(b.select.picked.map((r) => r.key), MG_SEL, "고른 키 순위 순(과제 연결 mg/eval/MG-3/1은 이미 들어 있음)");
  assert.deepEqual(b.layers.map((l) => [l.id, l.refs.map((r) => r.key)]), [["institution", ["mg/plan/inst"]], ["common", []], ["business", ["mg/handbook/MG-3", "mg/core/MG-3"]]]);
  assert.deepEqual(b.select.unpicked, [], "사례류는 모두 고름");
  clearChunkCache();
  const four = await loadCardBundle(bothDb({ mgSelect: MG_SEL.slice(0, 4) }), MG_CARD, "card", "writer");
  assert.deepEqual(four.select?.picked.map((r) => r.key).slice(0, 4), MG_SEL.slice(0, 4), "4건 → 고른 키를 앞에 두고 닮은 순으로 채움");
  assert.equal(four.select?.picked.length, SELECT_MIN_KEYS);
});

test("경영관리 작성지원 실적 반영 선별(raw): 자가진단 체크리스트는 점검표가 없을 때만 원문으로 남고, 점검표가 있으면 빠짐", async () => {
  withEnv("card");
  withEnv("경영관리", "KNOWLEDGE_SELECT_TRACKS");
  const checklist: BundleChunk = { chunk_key: "mg/checklist/MG-3", doc_id: "plan-2607", seq: 40, unit_type: "checklist_group", track: "경영관리", business: "MG-3", title: "자가진단 지표3", text: "자가진단 체크리스트 지표3", context_prefix: null, meta: null };
  const mgDb = () =>
    fakeDb({
      knowledge_chunks: [...MG_CHUNKS, checklist, ...DIGESTS] as unknown as Row[],
      card_knowledge_scope: MG_LINKED.map((chunk_key, i) => ({ card_id: "card-mg", chunk_key, status: "auto", method: "ai", score: 1, rank: i + 1, basis: null })),
      card_knowledge_select: MG_SEL.map((chunk_key, i) => ({ card_id: "card-mg", chunk_key, rank: i + 1, score: 0.5, judge: "test" })),
      task_map: [],
    });
  const keys = async (hasInspection: boolean) => {
    clearChunkCache();
    const b = await loadCardBundle(mgDb(), MG_CARD, "card", "writer", writerBundleOpts(writerScope("reflect", hasInspection, MGMT_TRACK)));
    assert.ok(b.select, "경영관리 실적 반영은 선별을 따름");
    return b.layers.flatMap((l) => l.refs.map((r) => r.key));
  };
  assert.ok((await keys(false)).includes("mg/checklist/MG-3"), "점검표 없음: 체크리스트 원문이 남음");
  assert.ok(!(await keys(true)).includes("mg/checklist/MG-3"), "점검표 있음: 체크리스트 뺌");
});

test("운영 설정(report,chat + 주요사업): 경영관리 카드에 선별 행이 있어도 전부 통째로 넣기, 주요사업은 경평·질문만 — 지금 운영과 같음", async () => {
  withEnv("report,chat");
  withEnv("주요사업", "KNOWLEDGE_SELECT_TRACKS");
  const picked = async (card: typeof CARD | typeof MG_CARD, purpose: "card" | "report", feature?: "writer" | "chat" | "comment") => {
    clearChunkCache();
    return (await loadCardBundle(bothDb(), card, purpose, feature)).select !== undefined;
  };
  const REQ = [["report", undefined], ["card", "writer"], ["card", "chat"], ["card", "comment"]] as const;
  const biz = [];
  const mg = [];
  for (const [p, f] of REQ) {
    biz.push(await picked(CARD, p, f));
    mg.push(await picked(MG_CARD, p, f));
  }
  assert.deepEqual(biz, [true, false, true, false]);
  assert.deepEqual(mg, [false, false, false, false]);
  clearChunkCache();
  assert.deepEqual(await cardSelectPreview(bothDb(), MG_CARD), {});
  assert.deepEqual(await reportSelectPreview(bothDb(), MG_CARD), { selected: null });
});

test("목표 설정(report,card + 주요사업,경영관리:card): 주요사업은 넷 다, 경영관리는 과제원장 AI만 선별하고 경평은 통째로 넣기 — 진행 줄 미리 보기도 같은 판정", async () => {
  withEnv("report,card");
  withEnv("주요사업,경영관리:card", "KNOWLEDGE_SELECT_TRACKS");
  const REQ = [["report", undefined], ["card", "writer"], ["card", "chat"], ["card", "comment"]] as const;
  for (const [card, expected] of [[CARD, [true, true, true, true]], [MG_CARD, [false, true, true, true]]] as const) {
    const got = [];
    for (const [p, f] of REQ) {
      clearChunkCache();
      got.push((await loadCardBundle(bothDb(), card, p, f)).select !== undefined);
    }
    assert.deepEqual(got, expected, card.id);
  }
  clearChunkCache();
  const n = MG_SEL.length;
  assert.deepEqual(await cardSelectPreview(bothDb(), MG_CARD), { writer: n, chat: n, comment: n });
  assert.deepEqual(await reportSelectPreview(bothDb(), MG_CARD), { selected: null }, "경영관리 경평은 통째로 넣기(트랙 설정 — 사유 아님)");
  assert.deepEqual(await reportSelectPreview(bothDb(), CARD), { selected: SEL.length + LINKED.length });
});

test("진행 줄 미리 보기(cardSelectPreview): 트랙 설정이 기능마다 다르면(경영관리:chat) 켜진 기능만 고른 수", async () => {
  withEnv("card");
  withEnv("경영관리:chat", "KNOWLEDGE_SELECT_TRACKS");
  assert.deepEqual(await cardSelectPreview(bothDb(), MG_CARD), { chat: MG_SEL.length });
  clearChunkCache();
  assert.deepEqual(await cardSelectPreview(bothDb(), CARD), {}, "목록에 없는 트랙(주요사업)");
});

test("꽂은 출처가 undefined(그 출처가 모르는 카드)를 주면 기본 DB 출처 — 트랙 설정·최소 개수·규칙 문서 검사 그대로, null이면 통째로 넣기", async () => {
  withEnv("card,report");
  withEnv("주요사업,경영관리:card", "KNOWLEDGE_SELECT_TRACKS");
  // 경영관리만 아는 실험 출처(로컬 파일 흉내) — 주요사업 카드는 모름
  setSelectionSource(async (card) => (card.evalUnitId.startsWith("MG-") ? { keys: ["mg/qa/MG-3/3"], digest: { track: "", unit: "" } } : undefined));
  const biz = await loadCardBundle(bothDb(), CARD, "report");
  assert.deepEqual(biz.select?.digest, { track: "트랙 공통 규칙 문서", unit: "BZ-1 규칙 문서" }, "주요사업은 DB 규칙 문서");
  assert.deepEqual(biz.select?.picked.map((r) => r.key), [...SEL, ...LINKED], "주요사업은 DB 선별 행");
  clearChunkCache();
  assert.deepEqual((await loadCardBundle(bothDb(), MG_CARD, "report")).select?.picked.map((r) => r.key), ["mg/qa/MG-3/3", ...MG_LINKED], "꽂은 출처가 아는 카드는 꽂은 출처(트랙 설정을 안 씀)");
  withEnv("경영관리", "KNOWLEDGE_SELECT_TRACKS");
  clearChunkCache();
  assert.equal((await loadCardBundle(bothDb(), CARD, "report")).select, undefined, "넘어간 DB 출처는 트랙 설정을 따름");
  withEnv("", "KNOWLEDGE_SELECT_TRACKS");
  clearChunkCache();
  assert.deepEqual((await loadCardBundle(db([...SYN_CHUNKS, ...DIGESTS], [], { select: SEL.slice(0, 4) }), CARD, "report")).select?.filled, [], "넘어간 DB 출처는 최소 개수를 따름(4개 + 과제 연결 = 5개)");
  assert.equal((await loadCardBundle(db([...SYN_CHUNKS, ...DIGESTS], [], { select: [] }), CARD, "report")).select?.picked.length, SELECT_MIN_KEYS, "모자라면 DB 출처처럼 채움");
  setSelectionSource(async () => null);
  clearChunkCache();
  assert.equal((await loadCardBundle(bothDb(), CARD, "report")).select, undefined, "null이면 DB를 보지 않고 통째로 넣기");
});

test("꽂은 출처가 DB보다 앞서고, 출처가 null이면 통째로 넣기", async () => {
  withEnv("card");
  const calls: unknown[] = [];
  setSelectionSource(async (card) => {
    calls.push(card);
    return { keys: ["rpt25-biz/BZ-1/b"], digest: { track: "파일 트랙", unit: "파일 BZ-1" } };
  });
  const b = await loadCardBundle(db([...SYN_CHUNKS, ...DIGESTS]), CARD, "card");
  assert.deepEqual(calls, [{ id: "card-1", evalUnitId: "BZ-1", unit: "BZ-1" }]);
  assert.deepEqual(b.select?.digest, { track: "파일 트랙", unit: "파일 BZ-1" });
  assert.deepEqual(b.select?.picked.map((r) => r.key), ["rpt25-biz/BZ-1/b", ...LINKED]);
  setSelectionSource(async () => null);
  clearChunkCache();
  assert.equal((await loadCardBundle(db([...SYN_CHUNKS, ...DIGESTS]), CARD, "card")).select, undefined);
});

test("평가 관점: 경평에 선별이 있으면 검색 순 대신 고른 지적·실사 조각 순서, 없으면 검색 순 그대로", async () => {
  const found = ["att3-2604/qa/BZ-1/2"];
  const keys = async () => (await loadLens(db([...SYN_CHUNKS, ...DIGESTS], found), CARD)).map((r) => `${r.group}:${r.key}`);
  withEnv(undefined);
  const off = await keys();
  assert.ok(off.includes("survey:att3-2604/qa/BZ-1/2"), "꺼짐: 검색 결과");
  withEnv("report");
  setSelectionSource(async () => ({ keys: ["rpt25-biz/BZ-1/a", "att3-2604/BZ-4/Q1", "plan-2607/eval25/BZ-1/e1/p01", "att3-2604/qa/BZ-2/1"], digest: { track: "t", unit: "u" } }));
  clearChunkCache();
  const on = await keys();
  assert.ok(!on.includes("survey:att3-2604/qa/BZ-1/2"), "검색 결과 대신");
  assert.ok(on.includes("survey:att3-2604/BZ-4/Q1") && on.includes("critiques:plan-2607/eval25/BZ-1/e1/p01"), "고른 지적·실사");
  assert.ok(!on.some((k) => k.endsWith("rpt25-biz/BZ-1/a") || k.endsWith("qa/BZ-2/1")), "지적·실사가 아닌 것·범위 밖은 안 넣음");
  assert.deepEqual(on.filter((k) => !k.startsWith("survey:") && !k.startsWith("critiques:")), off.filter((k) => !k.startsWith("survey:") && !k.startsWith("critiques:")), "기준·사례 묶음은 그대로");
  withEnv("card");
  clearChunkCache();
  assert.deepEqual(await keys(), off, "경평이 선별 대상이 아니면 그대로");
});

test("작성지원 선별(주요사업, writerBundleOpts): 지표 기준류(중장기·Pool·③ 편람)는 원래 층에 원문, 질문은 예전처럼 규칙 문서로 — 점검표가 있으면 편람은 범위에서 먼저 빠짐", async () => {
  withEnv("card");
  const chunks = [...SYN_CHUNKS, ...DIGESTS];
  const keysOf = (b: { layers: Array<{ id: string; refs: Array<{ key: string }> }> }) => Object.fromEntries(b.layers.map((l) => [l.id, l.refs.map((r) => r.key)]));
  const chat = await loadCardBundle(db(chunks), CARD, "card", "chat");
  assert.deepEqual(keysOf(chat), { institution: ["up-x/1"], common: [], business: [] }, "질문: 기준류는 규칙 문서로");
  for (const mode of ["improve", "discover", "followup"] as const) {
    const w = await loadCardBundle(db(chunks), CARD, "card", "writer", writerBundleOpts(writerScope(mode, false, BIZ_TRACK)));
    const k = keysOf(w);
    assert.ok(k.institution.includes("goal30-2605/1") && k.business.includes("pool25-biz/BZ-1/1"), `${mode}: 중장기·Pool 원문`);
    assert.ok(!k.common.includes("plan-2607/handbook26/BZ-4") && !k.institution.includes("plan-2607/narr/I/1"), `${mode}: 공통지표 편람·서술은 규칙 문서로`);
    assert.equal(k.business.includes("plan-2607/handbook26/BZ-1/k1"), mode !== "followup", `${mode}: ③ 편람(보완 점검은 점검표가 대신해 범위 밖)`);
    assert.deepEqual(w.select?.digest, chat.select?.digest, `${mode}: 규칙 문서 글은 그대로`);
  }
  const ins = keysOf(await loadCardBundle(db(chunks), CARD, "card", "writer", writerBundleOpts(writerScope("improve", true, BIZ_TRACK))));
  assert.ok(!ins.business.includes("plan-2607/handbook26/BZ-1/k1") && ins.business.includes("pool25-biz/BZ-1/1"), "점검표가 있으면 편람은 없음(shape가 먼저), Pool은 원문");
});

test("과제원장 AI 진행 줄 미리 보기(cardSelectInfo): 고른 수는 cardSelectPreview와 같고, 채움·통째로 넣은 사유가 있는 기능만 notes — 없으면 빈 값", async () => {
  const card = { id: CARD.id, evalUnitId: CARD.evalUnitId, data: CARD.data };
  withEnv("card");
  const full = await cardSelectInfo(db([...SYN_CHUNKS, ...DIGESTS]), card);
  assert.deepEqual(full, { selected: await cardSelectPreview(db([...SYN_CHUNKS, ...DIGESTS]), card), notes: {} }, "5건 이상 고른 카드는 표시 없음");
  clearChunkCache();
  const filled = await cardSelectInfo(db([...SYN_CHUNKS, ...DIGESTS], [], { select: [] }), card);
  const note = { filled: SELECT_MIN_KEYS - LINKED.length };
  assert.deepEqual(filled, { selected: { writer: SELECT_MIN_KEYS, chat: SELECT_MIN_KEYS, comment: SELECT_MIN_KEYS }, notes: { writer: note, chat: note, comment: note } });
  clearChunkCache();
  const miss = { miss: "digest-missing" } as const;
  assert.deepEqual(await cardSelectInfo(db(SYN_CHUNKS), card), { selected: {}, notes: { writer: miss, chat: miss, comment: miss } }, "통째로 넣으면 고른 수 없이 사유만");
  withEnv(undefined);
  assert.deepEqual(await cardSelectInfo(db(SYN_CHUNKS), card), { selected: {}, notes: {} }, "꺼져 있으면 아무것도 없음");
});

// ---- 경평 초안 작성 방법론(2026-11-26): 올릴 때 트랙이 주요사업이라 트랙으로 읽는 조각(loadBundleChunks)으로는 경영관리 요청에 안 옴 → report 묶음만 따로 읽어 더함

test("작성 방법론 로더(loadMethodChunks): 트랙과 상관없이 meta.usage = report_method 행만 읽어 따로 캐시하고, 트랙 조각 로더는 그대로(경영관리 트랙에 방법론 없음)", async () => {
  const rows = await loadMethodChunks(bothDb());
  assert.deepEqual(rows.map((c) => [c.chunk_key, c.track]), [["up-m/1", "주요사업"]], "주요사업으로 올린 방법론");
  assert.deepEqual(cachedChunks<BundleChunk>("report_method")?.map((c) => c.chunk_key), ["up-m/1"], "열쇠 report_method");
  assert.ok(!(await loadBundleChunks(bothDb(), MGMT_TRACK)).some((c) => c.chunk_key === "up-m/1"), "경영관리 트랙 조각에는 없음(card 용도·매칭·평가 관점은 그대로)");
});

test("작성 방법론: 경영관리 카드 경평 초안(report) 묶음 ①에 표지와 함께 들어가고(숫자 근거 아님), 과제원장(card) 묶음에는 안 들어감 — 주요사업 경평 초안 묶음은 예전과 같음", async () => {
  withEnv(undefined);
  const mgTrack = [...MG_CHUNKS, ...DIGESTS].filter((c) => (MGMT_TRACK.knowledgeTracks as readonly string[]).includes(c.track));
  const method = SYN_CHUNKS.find((c) => c.chunk_key === "up-m/1")!;
  const report = await loadCardBundle(bothDb(), MG_CARD, "report");
  assert.deepEqual(report, buildBundle([...mgTrack, method], MG_CARD, MG_LINKED, null, "report"), "트랙 조각 + 방법론으로 만든 묶음과 같음");
  const before = buildBundle(mgTrack, MG_CARD, MG_LINKED, null, "report");
  assert.deepEqual(
    report.layers.map((l) => [l.id, l.refs.map((r) => r.key)]),
    before.layers.map((l) => [l.id, l.id === "institution" ? [...l.refs.map((r) => r.key), "up-m/1"] : l.refs.map((r) => r.key)]),
    "바뀐 것은 ①의 방법론 하나뿐",
  );
  assert.match(report.layers[0].refs.find((r) => r.key === "up-m/1")?.where ?? "", /^※ 작성 방법론 자료 — .*사실·숫자·사례의 근거가 아님$/, "조각마다 방법론 표지");
  assert.deepEqual(relevantRefs(report), relevantRefs(before), "숫자 근거(과제 연결 조각)는 같음");
  clearChunkCache();
  assert.deepEqual(await loadCardBundle(bothDb(), MG_CARD, "card"), buildBundle(mgTrack, MG_CARD, MG_LINKED, null, "card"), "과제원장 묶음은 트랙 조각 그대로");
  clearChunkCache();
  assert.deepEqual(await loadCardBundle(db(SYN_CHUNKS), CARD, "report"), buildBundle(SYN_CHUNKS, CARD, LINKED, null, "report"), "주요사업은 이미 트랙 조각에 있어 그대로(한 번만)");
});
