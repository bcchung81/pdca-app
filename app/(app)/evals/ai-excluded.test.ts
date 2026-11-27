// 평가구분 자료 「AI에 보내지 않음」(2026-11-25 결정 13)의 서버 경로 시험: 올리기·고치기 액션(그림 설명 호출 없음·외부 AI 확인·근거 거절),
// 지표 근거 모으기(prepareUnitDraft — 요청·숫자 근거·인용 대조·목표 근거에서 빠지고 경고)와 다시 세기(loadUnitBuild), 바뀜 알림(loadUnitChanges).
// 자료 범위(unit_ids — 2026-11-27 XFILE §3.3·§14 Q1~Q3): 올리기·고치기의 범위 검사·저장 전 크기 검사(넘으면 행·파일 지움·고치지 않음, 80% 알림)·미리보기 액션.
// 크기 어림 읽기(estimate-load.ts loadKindEstimates)는 가짜로 끼워 값을 정해 주고(부른 인자를 기록), 표·막는 지표 판정(lib/evals/estimate.ts sizeRows·blockedRows)은 실제 함수.
// 서버 모듈은 resolve 훅으로 가짜 모듈로 바꿔 불러옴(app/(app)/reports/cards/subject-seam.test.ts와 같은 방식). 데이터는 모두 더미.
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { beforeEach, mock, test } from "node:test";

type Resolve = (specifier: string, context: unknown) => { url: string };
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
const ROOT = new URL("../../../", import.meta.url);
const abs = (p: string) => new URL(p, ROOT).href;
const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const STUBS: Record<string, string> = {
  "lib/auth/dal.ts": `export { ROLE_LABEL } from "${abs("lib/auth/access.ts")}";
const me = async () => globalThis.__ax.me;
export const getCurrentUser = me; export const requireUser = me; export const requireRole = me; export const requireAtLeast = me;`,
  "lib/supabase/server.ts": "export async function createClient() { return globalThis.__ax.db; }",
  "lib/auth/preview.ts": `export { PREVIEW_WRITE_MSG } from "${abs("lib/auth/preview-url.ts")}"; export async function previewWriteBlocked() { return globalThis.__ax.preview === true; }`,
  "app/(app)/evals/estimate-load.ts": "export async function loadKindEstimates(...a) { globalThis.__ax.estCalls.push(a.slice(1)); return globalThis.__ax.estimate(...a); }",
  "lib/ai/background.ts": "export async function startAiJob() { return { ok: false, message: '시험' }; } export function launchAiJob() {}",
  // 그림 설명(외부 AI)·호출 기록은 부른 횟수만 셈
  "lib/ai/run.ts": `export * from "${abs("lib/ai/run.ts")}?real"; export const aiProvider = () => "api";
export async function callDescribe() { globalThis.__ax.describe += 1; return { description: "더미 사진 설명: 참가자 12명이 앉아 있음", model: "m", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 } }; }`,
  "lib/ai/request-log.ts": `export * from "${abs("lib/ai/request-log.ts")}?real";
export async function startAiRequest() { globalThis.__ax.started += 1; return { ok: true, id: 1, finish: async () => {} }; }`,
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
    const r = nextResolve(specifier, context);
    for (const [path, code] of Object.entries(STUBS)) if (r.url === abs(path)) return stub(code);
    return r;
  },
});
mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-25T03:00:00Z") });

const actions = await import("./file-actions.ts");
const prep = await import("./prepare-unit.ts");
const load = await import("./[unit]/load.ts");
const { PARSER_VERSION } = await import("../../../lib/ai/material-text.ts");
const { NO_DESCRIBE_MSG } = await import("../../../lib/ai/read-attachment.ts");
const { EVAL_AI_ACK_MSG } = await import("../../../lib/evals/files.ts");
const { UNIT_C, BIZ_ROW } = await import("../../../lib/evals/fixtures/ev-dummy.ts");
const { loadUnitRecountInputs, recountUnitStored } = await import("../../../lib/reports/draft-recount-queries.ts");
const { evDraftFiles } = await import("../../../lib/evals/materials.ts");
const { headOnly } = await import("../../../lib/reports/mg-draft.ts");

type Row = Record<string, unknown>;
type Est = { ok: boolean; before: unknown[]; after: unknown[] };
const g = globalThis as unknown as { __ax: { me: unknown; db: unknown; describe: number; started: number; preview?: boolean; estCalls: unknown[][]; estimate: (...a: unknown[]) => Promise<Est> } };
const NO_EST = async (): Promise<Est> => ({ ok: true, before: [], after: [] });
const ME = { id: "u-sg", email: "sg@example.invalid", displayName: "더미 평가담당", role: "dept_user", team: { id: 7, name: "가나기획팀" }, active: true };

/** 표마다 행을 두고 eq·in·neq·is로 거르고 insert·update를 실제 행에 쓰는 가짜 클라이언트. failWhere = 그 조건 열을 쓰면 오류 */
function fakeDb(tables: Record<string, Row[]>, failWhere?: string) {
  const writes: Array<{ table: string; op: string; values: Row }> = [];
  const removed: string[] = [];
  const from = (table: string) => {
    tables[table] ??= [];
    const conds: Array<(r: Row) => boolean> = [];
    let failed = false;
    let op: "select" | "insert" | "update" | "delete" = "select";
    let values: Row = {};
    const run = () => {
      if (failed) return { data: null, error: { message: "시험 오류" } };
      if (op === "insert") {
        const row = { id: `new-${tables[table].length + 1}`, ...values };
        tables[table].push(row);
        return { data: [row], error: null };
      }
      const hit = tables[table].filter((r) => conds.every((c) => c(r)));
      if (op === "update") for (const r of hit) Object.assign(r, values);
      if (op === "delete") tables[table] = tables[table].filter((r) => !hit.includes(r));
      return { data: hit, error: null };
    };
    const cond = (k: string, c: (r: Row) => boolean) => {
      if (failWhere === `${table}.${k}`) failed = true;
      conds.push(c);
      return b;
    };
    const b: Record<string | symbol, unknown> = new Proxy(
      {},
      {
        get(_, prop) {
          if (prop === "then") return (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no);
          if (prop === "maybeSingle" || prop === "single")
            return async () => {
              const r = run();
              return { data: r.data?.[0] ?? null, error: r.error };
            };
          if (prop === "insert" || prop === "update") return (v: Row) => ((op = prop), (values = v), writes.push({ table, op: prop, values: v }), b);
          if (prop === "delete") return () => ((op = "delete"), writes.push({ table, op: "delete", values: {} }), b);
          if (prop === "eq") return (k: string, v: unknown) => cond(k, (r) => r[k] === v);
          if (prop === "neq") return (k: string, v: unknown) => cond(k, (r) => r[k] !== v);
          if (prop === "is") return (k: string, v: unknown) => cond(k, (r) => (r[k] ?? null) === v);
          if (prop === "in") return (k: string, vs: unknown[]) => cond(k, (r) => vs.includes(r[k]));
          return () => b;
        },
      },
    );
    return b;
  };
  return {
    writes,
    removed,
    tables,
    db: {
      from,
      rpc: async (fn: string, a: Row) => ({ data: fn === "eval_card_ledgers" ? [BIZ_ROW].filter((r) => (a.p_ids as string[]).includes(r.id)) : [], error: null }),
      storage: {
        from: () => ({
          download: async () => ({ data: { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }, error: null }),
          remove: async (paths: string[]) => (removed.push(...paths), { data: paths.map((name) => ({ name })), error: null }),
        }),
      },
    },
  };
}

const file = (id: string, unit: string | null, text: string, over: Row = {}): Row => ({
  id,
  file_name: `${id}.hwpx`,
  storage_path: `sg/${unit ?? "common"}/${id}`,
  bytes: 100,
  parsed_text: text,
  parse_status: "parsed",
  parser_version: PARSER_VERSION,
  parsed_chars: text.length,
  parse_error: null,
  kind: "동반성장",
  year: 2026,
  eval_unit_id: unit,
  eval_no: 0,
  doc_type: 1,
  is_evidence: true,
  scanned: false,
  edition: null,
  as_of: null,
  ai_excluded: false,
  ...over,
});
const TABLES = (files: Row[], meta: Row = {}): Record<string, Row[]> => ({
  eval_unit_settings: [
    { eval_unit_id: "SG-91", year: 2026, pages: UNIT_C.pages, guide: null, evals: UNIT_C.evals, item_notes: {}, findings: [], meta: { pagesBasis: "전년 기준", ...meta }, sort: 1, active: true, updated_by: null, updated_at: null, unit: { name: UNIT_C.name, track: "동반성장" } },
  ],
  eval_kind_settings: [],
  eval_unit_cards: [{ eval_unit_id: "SG-91", year: 2026, card_id: BIZ_ROW.id, eval_no: 0, status: "confirmed" }],
  eval_materials: files,
  eval_unit_drafts: [],
  eval_managers: [{ kind: "동반성장", user_id: "u-sg" }],
});
const seam = (files: Row[], failWhere?: string, meta?: Row) => {
  const f = fakeDb(TABLES(files, meta), failWhere);
  g.__ax = { me: ME, db: f.db, describe: 0, started: 0, estCalls: [], estimate: NO_EST };
  return f;
};
beforeEach(() => void seam([]));

const U1 = "0f8fad5b-d9cb-469f-a165-70867728950e";
const upload = (over: Partial<Parameters<typeof actions.finishEvalMaterialUpload>[0]> = {}) =>
  actions.finishEvalMaterialUpload({ kind: "동반성장", unitId: "SG-91", path: `sg/SG-91/${U1}.png`, fileName: "더미 사진.png", bytes: 3, scanned: false, sensitive: false, aiExcluded: false, aiAck: true, docType: 1, isEvidence: false, evalNo: 0, edition: "", asOf: null, ...over });

test("올리기: 「AI에 보내지 않음」은 외부 AI 확인 없이 등록되고 그림 설명을 부르지도 기록하지도 않음(보류 — 사유 저장, 오류로 알리지 않음), 안 켜면 확인을 받고 예전처럼 그림 설명", async () => {
  let f = seam([]);
  const off = await upload({ aiExcluded: true, aiAck: false });
  assert.deepEqual(off, { ok: true, id: "new-1" });
  assert.deepEqual([g.__ax.describe, g.__ax.started], [0, 0]);
  const row = f.writes[0].values;
  assert.deepEqual([row.ai_excluded, row.is_evidence, row.scanned], [true, false, true]);
  const parsed = f.writes[1].values;
  assert.deepEqual([parsed.parse_status, parsed.parsed_text, parsed.parse_error], ["pending", null, NO_DESCRIBE_MSG]);

  f = seam([]);
  assert.deepEqual(await upload({ aiAck: false }), { ok: false, message: EVAL_AI_ACK_MSG });
  assert.equal(f.writes.length, 0);
  const on = await upload();
  assert.equal(on.ok, true);
  assert.deepEqual([g.__ax.describe, g.__ax.started], [1, 1]);
  assert.equal(f.writes[0].values.ai_excluded, false);
  assert.equal(f.writes[1].values.parse_status, "parsed");
  // 옛 화면(칸 없음)은 「AI에 보냄」
  f = seam([]);
  assert.equal((await upload({ aiExcluded: undefined as never })).ok, true);
  assert.equal(f.writes[0].values.ai_excluded, false);
});

test("올리기·고치기: 「AI에 보내지 않음」과 숫자 근거를 함께 켜면 거절(아무것도 쓰지 않음)", async () => {
  const f = seam([file("f", "SG-91", "글")]);
  const up = await upload({ path: `sg/SG-91/${U1}.hwpx`, fileName: "더미.hwpx", aiExcluded: true, isEvidence: true });
  assert.ok(!up.ok && /숫자 근거로 쓰지 않습니다/.test(up.message ?? ""));
  const ed = await actions.updateEvalMaterial("동반성장", "f", { aiExcluded: true, isEvidence: true });
  assert.ok(!ed.ok && /숫자 근거로 쓰지 않습니다/.test(ed.message));
  assert.equal(f.writes.length, 0);
});

test("고치기: 켜면 근거가 함께 꺼지고, 끌 때는 외부 AI 확인을 받음 — 다른 칸만 고치면 그대로", async () => {
  const f = seam([file("f", "SG-91", "글")]);
  const row = () => f.writes.at(-1)!.values;
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { aiExcluded: true }), { ok: true });
  assert.deepEqual([row().ai_excluded, row().is_evidence], [true, false]);
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { edition: "2차" }), { ok: true });
  assert.deepEqual([row().ai_excluded, row().edition], [true, "2차"]);
  const n = f.writes.length;
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { aiExcluded: false }), { ok: false, message: EVAL_AI_ACK_MSG });
  assert.equal(f.writes.length, n);
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { aiExcluded: false, aiAck: true }), { ok: true });
  assert.deepEqual([row().ai_excluded, row().is_evidence], [false, false], "근거는 다시 켜지 않음(사람이 켬)");
});

type UnitOk = Extract<Awaited<ReturnType<typeof prep.prepareUnitDraft>>, { ok: true }>;
const FILES = (over: Row = {}) => [
  file("keep", "SG-91", "남는 실적 1,234건"),
  file("off", "SG-91", "뺀 실적 5,678건", over),
  file("offplan", null, "뺀 계획 9,876억원", { doc_type: 3, is_evidence: false, ...over }),
];
const EX = { ai_excluded: true, is_evidence: false };
const PICK = { card: ["keep", "off"], report: ["offplan"] };
/** 요청·근거에 드는 글 전부 */
const requestText = (p: UnitOk) => [JSON.stringify(p.files), p.unit.engine.materials!(p.files as never, p.mg.evals), p.known, p.quoteOnly, JSON.stringify(p.unit.k), JSON.stringify(p.card.data)].join("\n");

test("근거 모으기: 켠 파일은 막지 않고 빼며 요청 글·첨부·known·planKnown·quoteOnly·구성안 근거·초안 근거 목록 어디에도 없고 초안 경고로 알림", async () => {
  seam(FILES(EX));
  const p = (await prep.prepareUnitDraft("SG-91", PICK)) as UnitOk;
  assert.equal(p.ok, true);
  const all = requestText(p);
  assert.ok(all.includes("1,234"));
  for (const s of ["5,678", "9,876", "off.hwpx", "offplan.hwpx"]) assert.ok(!all.includes(s), s);
  assert.deepEqual(p.unit.files.map((f) => f.id), ["keep"]);
  assert.deepEqual(prep.unitCompositionSources(p), { card: ["keep"], report: [], prior: [], eval: ["keep"] });
  assert.deepEqual(prep.unitSpecSources(p).filter((s) => s.kind === "eval").map((s) => s.id), ["keep"]);
  const spec = headOnly([]);
  const warn = prep.unitWarnings(spec, p).filter((w) => w.includes("AI에 보내지 않는 파일"));
  assert.deepEqual(warn.length, 1);
  assert.match(warn[0], /2건을 빼고 썼습니다 — 「off\.hwpx」 · 「offplan\.hwpx」/);
  // 직접 고침·되돌리기(lenient)·블록 고치기(loose)·질문(readOnly)도 같은 판정
  for (const opts of [{ lenient: true }, { loose: PICK }, { readOnly: true }]) {
    const q = (await prep.prepareUnitDraft("SG-91", PICK, opts)) as UnitOk;
    assert.deepEqual([q.unit.files.map((f) => f.id), q.unit.excluded], [["keep"], ["off.hwpx", "offplan.hwpx"]], JSON.stringify(opts));
    assert.equal(q.known, p.known);
  }
});

test("근거 모으기: 켠 이미지(아직 안 읽음)는 요청 때도 읽지 않음(그림 설명 0) — 끄면 그때 읽음", async () => {
  const img = (over: Row) => [file("img", "SG-91", "", { file_name: "사진.png", parsed_text: null, parse_status: "pending", parser_version: PARSER_VERSION, is_evidence: false, scanned: true, ...over })];
  seam(img({ ai_excluded: true }));
  await prep.prepareUnitDraft("SG-91", { card: ["img"], report: [] });
  assert.deepEqual([g.__ax.describe, g.__ax.started], [0, 0]);
  seam(img({}));
  const p = (await prep.prepareUnitDraft("SG-91", { card: ["img"], report: [] })) as UnitOk;
  assert.deepEqual([g.__ax.describe, p.unit.files.map((f) => f.id)], [1, ["img"]]);
});

test("근거 모으기: 켠 파일이 하나도 없으면 칸이 있든 없든(옛 행) 요청 글·근거·경고가 같음", async () => {
  seam(FILES());
  const a = (await prep.prepareUnitDraft("SG-91", PICK)) as UnitOk;
  seam(FILES().map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "ai_excluded"))));
  const b = (await prep.prepareUnitDraft("SG-91", PICK)) as UnitOk;
  assert.equal(requestText(a), requestText(b));
  assert.deepEqual([a.unit.excluded, b.unit.excluded], [[], []]);
  assert.deepEqual(a.unit.files.map((f) => f.id), ["offplan", "keep", "off"]);
  assert.deepEqual(a.files, evDraftFiles(a.unit.files, false).map((f) => ({ ...f, kind: "card" })));
  assert.deepEqual(prep.unitWarnings(headOnly([]), a), prep.unitWarnings(headOnly([]), b));
  assert.ok(prep.unitWarnings(headOnly([]), a).every((w) => !w.includes("AI에 보내지 않는")));
});

test("다시 세기·바뀜 알림: 초안이 쓴 파일을 나중에 켜면 만들 때처럼 빠지고(없는 숫자가 됨) 한 줄로 알림, 칸을 못 읽으면 막힘", async () => {
  seam(FILES());
  const p = (await prep.prepareUnitDraft("SG-91", PICK)) as UnitOk;
  const spec = { ...headOnly([{ key: "1.1.가", evalNo: 1, evalTitle: "", themeNo: 1, themeTitle: "대주제", mark: "가", title: "더미 절", story: "", why: "" }]), sources: prep.unitSpecSources(p), ev: p.unit.meta };
  spec.blocks = [{ kind: "bullets", label: "", title: "", variant: "", text: "", items: ["남는 1,234건과 뺀 5,678건"], cells: [], rows: [], series: [], badge: "" }];
  spec.mg!.at = ["1.1.가"];
  const stored = { unknown: [], warnings: [] };
  const recount = async (db: unknown) => recountUnitStored(db as never, "SG-91", spec as never, 2026, stored, await load.loadUnitBuild(db as never, spec as never));
  const before = seam(FILES());
  assert.deepEqual((await recount(before.db)).unknown, []);
  assert.deepEqual(await prep.loadUnitChanges(before.db as never, "SG-91", spec as never), []);
  const after = seam(FILES(EX));
  assert.deepEqual((await recount(after.db)).unknown, ["5,678"]);
  const inputs = await loadUnitRecountInputs(after.db as never, "SG-91", spec as never, 2026);
  const again = (await load.loadUnitBuild(after.db as never, spec as never))(inputs);
  const made = (await prep.prepareUnitDraft("SG-91", PICK)) as UnitOk;
  assert.equal(again.known, made.known, "만들 때 = 다시 셀 때");
  const lines = await prep.loadUnitChanges(after.db as never, "SG-91", spec as never);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /근거 파일 2건이 AI 제외로 바뀌었습니다/);
  // 계획 평가 지표의 목표 근거(계획 파일 — 근거 칸과 관계없이 들어감)도 다시 셀 때 빠짐
  spec.blocks[0].items = ["목표 9,876억원"];
  const plan = async (over: Row) => (await recount(seam(FILES(over), undefined, { planSubject: true }).db)).unknown;
  assert.deepEqual([await plan({}), await plan(EX)], [[], ["9,876"]]);
  // 표시를 못 읽으면 저장값을 믿지 않고 막힘
  const err = mock.method(console, "error", () => {});
  const bad = seam(FILES(EX), "eval_materials.ai_excluded");
  const v = await recount(bad.db);
  err.mock.restore();
  assert.ok(v.failed, "없는 숫자 확인 불가");
});

// ── 자료 범위(unit_ids)·저장 전 크기 검사·미리보기(2026-11-27 XFILE §3.3·§14 Q1~Q3) ─────────────────────────────────

const { PREVIEW_WRITE_MSG } = await import("../../../lib/auth/preview-url.ts");
const { INPUT_BUDGET } = await import("../../../lib/ai/budget.ts");
/** 활성 지표 SG-91·SG-92(둘째 지표를 더한 표) */
const seam2 = (files: Row[], me: unknown = ME) => {
  const t = TABLES(files);
  t.eval_unit_settings.push({ ...t.eval_unit_settings[0], eval_unit_id: "SG-92", unit: { name: "더미 지표 둘", track: "동반성장" } });
  const f = fakeDb(t);
  g.__ax = { me, db: f.db, describe: 0, started: 0, estCalls: [], estimate: NO_EST };
  return f;
};
/** 어림 한 줄(가짜 — 표·막기 판정에 쓰는 칸만 의미 있음) */
const E = (unitId: string, total: number) => ({ unitId, outline: total, draft: total, total, parts: { fixed: 0, common: 0, own: total, ledgers: 0 }, files: {}, ratio: total / INPUT_BUDGET, level: total > INPUT_BUDGET ? "over" : total > INPUT_BUDGET * 0.8 ? "near" : "ok", unread: 0 });
const est = (before: unknown[], after: unknown[], ok = true) => async (): Promise<Est> => ({ ok, before, after });
const PNG = (unit: string | null) => ({ path: `sg/${unit ?? "common"}/${U1}.png`, unitId: unit });

test("올리기 범위: 안 주면 unit_ids를 쓰지 않음(옛 뜻), 지표들이면 정렬해 쓰고 올린 자리 = 첫 지표, 빈 배열 = 공통 — 활성 아닌 지표·다른 평가구분·자리 불일치·여러 지표 + 평가내용 번호는 거절(아무것도 안 씀)", async () => {
  let f = seam2([]);
  assert.equal((await upload()).ok, true);
  assert.equal("unit_ids" in f.writes[0].values, false, "옛 인자 — 칸을 쓰지 않음(null = 예전 뜻)");
  assert.deepEqual(g.__ax.estCalls[0], ["동반성장", 2026, { set: { id: "new-1", aiExcluded: true } }, ["SG-91"]], "올린 자리 지표만 다시 셈");
  f = seam2([]);
  assert.equal((await upload({ ...PNG("SG-91"), unitIds: ["SG-92", "SG-91"] })).ok, true);
  assert.deepEqual(f.writes[0].values.unit_ids, ["SG-91", "SG-92"]);
  assert.deepEqual(g.__ax.estCalls[0][3], ["SG-91", "SG-92"]);
  f = seam2([]);
  assert.equal((await upload({ ...PNG(null), unitIds: [] })).ok, true);
  assert.deepEqual([f.writes[0].values.unit_ids, f.writes[0].values.eval_unit_id], [[], null], "빈 배열 = 공통");
  assert.equal(g.__ax.estCalls[0][3], undefined, "공통은 전 지표");
  const cases: Array<[Parameters<typeof upload>[0], RegExp]> = [
    [{ ...PNG("SG-91"), unitIds: ["SG-92"] }, /범위와 올린 자리가 맞지 않습니다/],
    [{ ...PNG("SG-91"), unitIds: ["SG-91", "SG-93"] }, /지금 쓰지 않는 지표입니다: SG-93/],
    [{ ...PNG("SG-91"), unitIds: ["SG-91", "CE-1"] }, /이 평가구분\(동반성장\)의 지표가 아닙니다: CE-1/],
    [{ ...PNG("SG-91"), unitIds: ["SG-91", "SG-92"], evalNo: 1 }, /여러 지표에 쓰는 파일은 평가내용을 고르지 않습니다/],
  ];
  for (const [over, re] of cases) {
    f = seam2([]);
    const r = await upload(over);
    assert.ok(!r.ok && re.test(r.message ?? ""), `${JSON.stringify(over)} → ${r.message}`);
    assert.equal(f.writes.length, 0);
  }
});

test("올리기 크기 검사(§14 Q1·Q2): 넘고 커지는 지표가 있으면 행·파일을 지우고 over와 거절(그 파일을 뺀 값을 가정해 거꾸로 셈), 80%를 넘으면 저장하고 near — AI에 보내지 않음은 세지 않고, 못 세면 막지 않음", async () => {
  // 지금(파일 뺀 값) 48만 → 올린 뒤 52만: 막음
  let f = seam2([]);
  g.__ax.estimate = est([E("SG-91", 520_000), E("SG-92", 100_000)], [E("SG-91", 480_000), E("SG-92", 100_000)]);
  const r = await upload({ ...PNG("SG-91"), unitIds: ["SG-91", "SG-92"] });
  assert.equal(r.ok, false);
  assert.match(r.message ?? "", /이 범위로는 저장할 수 없습니다 — 지표 1개\(SG-91 더미 지표\)가 요청 입력 상한\(50\.0만\)을 넘습니다\. 쓸 지표만 고르거나\(지표 지정\), 「AI에 보내지 않음」으로 올려 주세요\./);
  assert.deepEqual(r.over?.map((x) => [x.unitId, x.before, x.after, x.level]), [["SG-91", 480_000, 520_000, "over"]]);
  assert.equal(f.tables.eval_materials.length, 0, "행 지움");
  assert.deepEqual(f.removed, [`sg/SG-91/${U1}.png`], "파일 지움");
  // 80% 넘음: 저장하고 near(커진 지표만)
  f = seam2([]);
  g.__ax.estimate = est([E("SG-91", 420_000), E("SG-92", 450_000)], [E("SG-91", 400_000), E("SG-92", 450_000)]);
  const n = await upload({ ...PNG("SG-91"), unitIds: ["SG-91", "SG-92"] });
  assert.equal(n.ok, true);
  assert.deepEqual(n.near?.map((x) => [x.unitId, x.label, x.after]), [["SG-91", `SG-91 ${UNIT_C.name}`, 420_000]]);
  assert.equal(f.tables.eval_materials.length, 1);
  // 「AI에 보내지 않음」: 세지 않음 · 못 세면 막지 않음
  seam2([]);
  g.__ax.estimate = est([E("SG-91", 900_000)], [E("SG-91", 1)]);
  assert.deepEqual(await upload({ aiExcluded: true, aiAck: false }), { ok: true, id: "new-1" });
  assert.equal(g.__ax.estCalls.length, 0);
  seam2([]);
  g.__ax.estimate = est([], [], false);
  const err = mock.method(console, "error", () => {});
  const failed = await upload();
  err.mock.restore();
  assert.deepEqual([failed.ok, failed.over, failed.near], [true, undefined, undefined]);
});

test("고치기 범위·크기(§14 Q2·Q3): 범위를 정렬해 쓰고(null·빈 배열 = 공통 []), 안 주면 칸을 안 씀·칸만 고치면 세지 않음 — 활성 아닌 지표·여러 지표 + 평가내용 번호는 거절, 넘고 커지면 고치지 않고 over, 이미 넘던 지표를 줄이는 변경은 통과", async () => {
  const f = seam2([file("f", "SG-91", "글")]);
  const last = () => f.writes.at(-1)!.values;
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { unitIds: ["SG-92", "SG-91"] }), { ok: true });
  assert.deepEqual(last().unit_ids, ["SG-91", "SG-92"]);
  assert.deepEqual(g.__ax.estCalls.at(-1), ["동반성장", 2026, { set: { id: "f", scope: ["SG-91", "SG-92"] } }, ["SG-91", "SG-92"]], "옛 범위 ∪ 새 범위");
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { unitIds: null }), { ok: true });
  assert.deepEqual(last().unit_ids, []);
  assert.equal(g.__ax.estCalls.at(-1)![3], undefined, "공통이 끼면 전 지표");
  const calls = g.__ax.estCalls.length;
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { edition: "2차" }), { ok: true });
  assert.equal("unit_ids" in last(), false);
  assert.equal(g.__ax.estCalls.length, calls, "판만 고치면 크기를 세지 않음");
  // 거절(아무것도 안 씀)
  const n = f.writes.length;
  const bad = await actions.updateEvalMaterial("동반성장", "f", { unitIds: ["SG-91", "SG-93"] });
  assert.ok(!bad.ok && /지금 쓰지 않는 지표입니다: SG-93/.test(bad.message));
  f.tables.eval_materials[0].eval_no = 2;
  const multiNo = await actions.updateEvalMaterial("동반성장", "f", { unitIds: ["SG-91", "SG-92"] });
  assert.ok(!multiNo.ok && /여러 지표에 쓰는 파일은 평가내용을 고르지 않습니다/.test(multiNo.message));
  f.tables.eval_materials[0].eval_no = 0;
  g.__ax.estimate = est([E("SG-92", 300_000)], [E("SG-92", 520_000)]);
  const over = await actions.updateEvalMaterial("동반성장", "f", { unitIds: ["SG-92"] });
  assert.ok(!over.ok && /지표 1개\(SG-92 더미 지표 둘\)가 요청 입력 상한/.test(over.message) && /「AI에 보내지 않음」을 켜 주세요/.test(over.message));
  assert.deepEqual(over.over?.map((x) => [x.unitId, x.before, x.after]), [["SG-92", 300_000, 520_000]]);
  assert.equal(f.writes.length, n, "고치지 않음");
  // 이미 넘던 지표를 줄이는 변경은 통과
  g.__ax.estimate = est([E("SG-91", 600_000)], [E("SG-91", 550_000)]);
  assert.deepEqual(await actions.updateEvalMaterial("동반성장", "f", { unitIds: ["SG-91"] }), { ok: true });
  assert.deepEqual(last().unit_ids, ["SG-91"]);
});

test("미리보기(previewEvalMaterialSize): 평가담당·관리자만·부서 화면 보기 거절, 범위는 저장 때와 같은 검사, 고치기는 이 평가구분 자료만 — 지금 → 바꾼 뒤 표(바뀌는 지표만)", async () => {
  seam2([file("f", "SG-91", "글"), file("ce", "CE-1", "남의 평가구분 글", { kind: "기관장평가" })]);
  g.__ax.estimate = est([E("SG-91", 267_000)], [E("SG-91", 267_000)]);
  const r = await actions.previewEvalMaterialSize("동반성장", { scopeOnly: ["SG-91"] });
  assert.deepEqual(r, { ok: true, rows: [{ unitId: "SG-91", label: `SG-91 ${UNIT_C.name}`, before: 267_000, after: 267_000, ratio: 267_000 / INPUT_BUDGET, level: "ok" }] });
  assert.deepEqual(g.__ax.estCalls.at(-1), ["동반성장", 2026, { scopeOnly: ["SG-91"] }, ["SG-91"]]);
  await actions.previewEvalMaterialSize("동반성장", { set: { id: "f", scope: ["SG-92"] } });
  assert.deepEqual(g.__ax.estCalls.at(-1), ["동반성장", 2026, { set: { id: "f", scope: ["SG-92"] } }, ["SG-91", "SG-92"]]);
  await actions.previewEvalMaterialSize("동반성장", { add: { name: "더미.pdf", text: "글", scope: null, docType: 7, isEvidence: false, scanned: false, evalNo: 0 } });
  assert.deepEqual(g.__ax.estCalls.at(-1)!.slice(2), [{ add: { name: "더미.pdf", text: "글", scope: null, docType: 7, isEvidence: false, scanned: false, evalNo: 0 } }, undefined]);
  assert.deepEqual(await actions.previewEvalMaterialSize("동반성장", { set: { id: "ce", scope: null } }), { ok: false, message: "자료를 찾을 수 없습니다." });
  const wrong = await actions.previewEvalMaterialSize("동반성장", { scopeOnly: ["CE-1"] });
  assert.ok(!wrong.ok && /이 평가구분\(동반성장\)의 지표가 아닙니다/.test(wrong.message));
  assert.deepEqual(await actions.previewEvalMaterialSize("동반성장", {} as never), { ok: false, message: "미리 볼 변경이 올바르지 않습니다." });
  g.__ax.estimate = est([], [], false);
  assert.deepEqual(await actions.previewEvalMaterialSize("동반성장", { scopeOnly: null }), { ok: false, message: "요청 크기를 세지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
  // 판정: 부서 화면 보기 · 성과관리팀(평가담당 아님)
  g.__ax.preview = true;
  assert.deepEqual(await actions.previewEvalMaterialSize("동반성장", { scopeOnly: null }), { ok: false, message: PREVIEW_WRITE_MSG });
  seam2([], { ...ME, id: "u-pmo", role: "pmo", team: null });
  const pmo = await actions.previewEvalMaterialSize("동반성장", { scopeOnly: null });
  assert.ok(!pmo.ok && /평가담당·관리자만/.test(pmo.message));
  assert.equal(g.__ax.estCalls.length, 0);
});
