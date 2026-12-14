// 경평 초안 서버 액션의 주체 이음매 연기 시험(동반성장 비계량 회차 4 — 계획 §7.2 「Prepared 동일」).
// 카드 열쇠(cards.uid — uuid)로 부른 prepareDraft가 이음매를 넣기 전과 같은 값을 내는지(주요사업·경영관리 더미 카드 한 장씩 — 이음매 전에 뜬 subject-seam.snap.json과 견줌),
// 지표 열쇠(unit:<지표 id>)는 카드 표를 읽지 않고 지표 갈래로 가는지, 지표 갈래의 거절(다른 지표 파일·확정 중·성과관리팀)과 확정 매칭만 재료에 드는지.
// 서버 모듈(server-only·로그인·Supabase 클라이언트·부서 화면 보기 판정)은 resolve 훅으로 가짜 모듈로 바꿔 불러옴(draft-recount-queries.test.ts와 같은 방식).
// 스냅숏을 다시 뜨려면(카드 경로를 일부러 바꾼 경우만): SEAM_WRITE=1 node --test <이 파일>
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as nodeModule from "node:module";
import { mock, test } from "node:test";
import { describedText } from "../../../../lib/ai/describe.ts";

type Resolve = (specifier: string, context: unknown) => { url: string };
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
const ROOT = new URL("../../../../", import.meta.url);
const abs = (p: string) => new URL(p, ROOT).href;
const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const STUBS: Record<string, string> = {
  "lib/auth/dal.ts": `export { ROLE_LABEL } from "${abs("lib/auth/access.ts")}";
const me = async () => globalThis.__seam.me;
export const getCurrentUser = me; export const requireUser = me; export const requireRole = me; export const requireAtLeast = me;`,
  "lib/supabase/server.ts": "export async function createClient() { globalThis.__seam.clients += 1; return globalThis.__seam.db; }",
  // AI 작업 시작은 인자만 기록하고 시작하지 않음(작업 클라이언트·after는 요청 밖에서 못 씀) — startJob을 주면 그 답으로 시작하고 작업(work)은 시험이 직접 돌림
  "lib/ai/background.ts":
    "export async function startAiJob(o) { (globalThis.__seam.jobs ??= []).push(o); return globalThis.__seam.startJob ? globalThis.__seam.startJob(o) : { ok: false, message: '시험: 작업을 시작하지 않음' }; } export function launchAiJob(s, work) { globalThis.__seam.work = work; }",
  // 주요사업 집필 AI(callReportSectionFitted)만 시험이 주면 갈아 끼움(나머지는 진짜 — ?real로 진짜 모듈을 불러옴)
  "lib/ai/run.ts": `export * from "${abs("lib/ai/run.ts")}?real"; import { callReportSectionFitted as real } from "${abs("lib/ai/run.ts")}?real";
export function callReportSectionFitted(...a) { return globalThis.__seam.fitted ? globalThis.__seam.fitted(...a) : real(...a); }`,
  "lib/auth/preview.ts": `export { PREVIEW_WRITE_MSG } from "${abs("lib/auth/preview-url.ts")}";
export async function previewWriteBlocked() { return globalThis.__seam.preview === true; }`,
};
/** Next 런타임 모듈(요청 밖에서는 못 씀) — 이 시험이 지나는 길에서 쓰는 이름만 */
const NEXT_STUBS: Record<string, string> = {
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {};",
  "next/server": "export const after = (f) => { globalThis.__seam.after = (globalThis.__seam.after ?? 0) + 1; };",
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

// 날짜·환경에 따라 달라지는 값(올해 실적 작성일·공통 지식 선별 설정)을 고정
mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-23T03:00:00Z") });
for (const k of Object.keys(process.env)) if (k.startsWith("KNOWLEDGE_")) delete process.env[k];

const { PARSER_VERSION } = await import("../../../../lib/ai/material-text.ts");
const prep = await import("./draft-prepare.ts");
const unitPrep = await import("../../evals/prepare-unit.ts");
const actions = await import("./actions.ts");
const confirm = await import("../../evals/confirm-actions.ts");
const cardLoad = await import("./[uid]/load.ts");
const outlineActions = await import("./outline-actions.ts");
const editActions = await import("./edit-actions.ts");
const { BIZ_ROW, MG_ROW, UNIT_C } = await import("../../../../lib/evals/fixtures/ev-dummy.ts");
const { loadDraftKnown, loadUnitRecountInputs } = await import("../../../../lib/reports/draft-recount-queries.ts");
const { evBuild } = await import("../../../../lib/evals/known.ts");

type Row = Record<string, unknown>;
type Seam = { me: unknown; db: unknown; preview?: boolean; clients: number; jobs?: Array<Record<string, unknown>>; startJob?: (o: Record<string, unknown>) => unknown; work?: () => Promise<{ ok: boolean; message: string }>; fitted?: (...a: never[]) => unknown };
const g = globalThis as unknown as { __seam: Seam };

/** 표마다 행을 두고 eq·in·is·neq로 거르는 가짜 클라이언트 — 다른 고르기(select·order·not·gte·like…)는 부른 기록만 남기고 그대로 이음 */
function fakeDb(tables: Record<string, Row[]>, rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  const log: string[] = [];
  const from = (table: string) => {
    log.push(`from ${table}`);
    const conds: Array<(r: Row) => boolean> = [];
    const rows = () => (tables[table] ?? []).filter((r) => conds.every((c) => c(r)));
    const b: Record<string | symbol, unknown> = new Proxy(
      {},
      {
        get(_, prop) {
          if (prop === "then") return (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok, no);
          if (prop === "maybeSingle" || prop === "single") return async () => ({ data: rows()[0] ?? null, error: null });
          if (prop === "eq") return (k: string, v: unknown) => (conds.push((r) => r[k] === v), b);
          if (prop === "neq") return (k: string, v: unknown) => (conds.push((r) => r[k] !== v), b);
          if (prop === "is") return (k: string, v: unknown) => (conds.push((r) => (r[k] ?? null) === v), b);
          if (prop === "in") return (k: string, vs: unknown[]) => (conds.push((r) => vs.includes(r[k])), b);
          return () => (log.push(`${table}.${String(prop)}`), b);
        },
      },
    );
    return b;
  };
  const db = {
    from,
    async rpc(fn: string, args: Record<string, unknown>) {
      log.push(`rpc ${fn}`);
      return { data: rpcs[fn]?.(args) ?? [], error: null };
    },
  };
  return { db, log };
}

/** 키를 정렬한 JSON(jsonb·객체 키 순서와 무관하게 같은 값이면 같은 글) */
function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, stable((v as Row)[k])]));
  return v;
}
/** 스냅숏에 남기는 값 — 사용자·클라이언트(가짜 객체)는 뺌 */
const snap = (p: Row) => stable(Object.fromEntries(Object.entries(p).filter(([k]) => k !== "supabase" && k !== "me")));

const ME = { id: "u-admin", email: "admin@example.invalid", displayName: "더미 관리자", role: "admin", team: { id: 7, name: "가나기획팀" }, active: true };
const mat = (id: string, name: string, text: string): Row => ({ id, file_name: name, storage_path: `x/${id}.pdf`, bytes: 100, parsed_text: text, parse_status: "parsed", parser_version: PARSER_VERSION, parse_error: null });

const BIZ_UID = "00000000-0000-4000-8000-0000000000b1";
const MG_UID = "00000000-0000-4000-8000-0000000000m1".replace("m", "a");
const BIZ_CARD: Row = {
  id: "card-b1",
  uid: BIZ_UID,
  task_no: "1-가",
  title: "더미 주요사업 과제",
  eval_unit_id: "BZ-1",
  status: "active",
  data_rev: 3,
  team_id: 7,
  edition: null,
  updated_at: "2026-10-01T09:00:00Z",
  data: {
    group: "주요사업1",
    taskNo: "1-가",
    title: "더미 주요사업 과제",
    targetBusiness: "더미 대상사업",
    executionTaskNo: "1",
    executionTask: "더미 실행과제",
    overview: { cells: ["더미 과제 목적"] },
    act: { findings: ["∙ 더미 지적 하나"], selfAssessment: ["∙ 자체평가 줄"] },
    plan: { lines: ["∙ 개선 계획 줄"] },
    do: { lines: ["∙ 상담회 운영 37회"], monthly: [{ period: "’26.3", items: ["∙ 참여 기업 412개사"] }] },
    check: { items: ["∙ 분기 점검 실시"] },
    kpi: { rows: [{ name: "더미 지표 건수", nameRaw: "더미 지표 건수", unit: "건", prev: "120", target: "150", expected: "" }] },
    outcome: { quantitative: ["∙ ’26년 성과 공동구매 58억원 달성"], qualitative: ["∙ 정성 성과 줄"] },
  },
};
const MG_CARD: Row = {
  id: "card-m1",
  uid: MG_UID,
  task_no: "3-1",
  title: "더미 경영관리 과제",
  eval_unit_id: "MG-3",
  status: "active",
  data_rev: 2,
  team_id: 8,
  edition: null,
  updated_at: "2026-10-02T09:00:00Z",
  data: {
    group: "경영관리3",
    taskNo: "3-1",
    title: "더미 경영관리 과제",
    overview: { cells: ["더미 개요"] },
    feedback: { rows: [{ self: ["∙ 자체평가 둘"], plan: ["∙ 개선방안 둘"] }] },
    findings: { rows: [{ finding: ["∙ 더미 지적 둘"], plan: ["∙ 더미 개선 둘"] }] },
    do: { lines: ["□ 협력사 간담회 운영"], monthly: [{ period: "’26.5", items: ["∙ 간담회 참석 86명"] }] },
    kpi: { rows: [{ name: "더미 만족도", unit: "점", prev: "80", target: "85", expected: "" }] },
    outcome: { quantitative: ["∙ 결제 기간 4.2일 단축"], qualitative: [] },
  },
};
const CARD_TABLES = (): Record<string, Row[]> => ({
  cards: [BIZ_CARD, MG_CARD],
  card_materials: [{ ...mat("m-b1", "더미 실적.pdf", "더미 첨부 참여 기업 412개사"), card_id: "card-b1" }, { ...mat("m-m1", "더미 간담회.pdf", "더미 첨부 간담회 참석 86명"), card_id: "card-m1" }],
  reports: [{ id: 11, eval_unit_id: "BZ-1", team_id: 7, year: 2026 }],
  report_materials: [{ ...mat("r-b1", "더미 추가자료.hwpx", "더미 추가자료 공동구매 58억원"), report_id: 11 }],
  report_material_cards: [{ material_id: "r-b1", card_id: "card-b1", status: "confirmed" }],
  card_report_drafts: [{ card_id: "card-b1", year: 2026, updated_at: "2026-11-01T00:00:00Z" }],
});

const SNAP = new URL("./subject-seam.snap.json", import.meta.url);
const CASES: Array<{ name: string; uid: string; sources: { card: string[]; report: string[] } }> = [
  { name: "주요사업", uid: BIZ_UID, sources: { card: ["m-b1"], report: ["r-b1"] } },
  { name: "경영관리", uid: MG_UID, sources: { card: ["m-m1"], report: [] } },
];

test("카드 열쇠(uuid): prepareDraft 결과가 이음매 전과 같음(주요사업·경영관리 더미 카드 — 스냅숏 대조)", async () => {
  const got: Record<string, unknown> = {};
  for (const c of CASES) {
    const { db, log } = fakeDb(CARD_TABLES());
    g.__seam = { me: ME, db, clients: 0 };
    const p = await prep.prepareDraft(c.uid, c.sources);
    assert.equal(p.ok, true, `${c.name}: ${p.ok ? "" : p.message}`);
    // 최종본 잠금 판정 읽기(2026-12-14 D2 — 스냅숏 뒤에 더함)는 빼고 견줌: 최종본이 없으면 Prepared·나머지 읽기는 그대로
    got[c.name] = { prepared: snap(p as unknown as Row), reads: log.filter((l) => (l.startsWith("from ") || l.startsWith("rpc ")) && l !== "from card_report_finals") };
  }
  if (process.env.SEAM_WRITE === "1") writeFileSync(SNAP, `${JSON.stringify(got, null, 1)}\n`);
  const want = JSON.parse(readFileSync(SNAP, "utf8"));
  assert.deepEqual(JSON.parse(JSON.stringify(got)), want);
});

test("카드 열쇠: 그림 설명 첨부(카드 전용·연결한 추가자료)의 숫자는 만들 때도 다시 셀 때도 근거가 아니고 관계는 그대로 — 글은 인용 대조에(2026-11-25)", async () => {
  const tables = CARD_TABLES();
  tables.card_materials.push({ ...mat("m-b2", "더미 현황판.png", describedText("더미 현황판 방문 4,321명", "image")), card_id: "card-b1" }, { ...mat("m-m2", "더미 스캔.pdf", describedText("더미 스캔 5,432건", "pdf")), card_id: "card-m1" });
  tables.report_materials.push({ ...mat("r-b2", "더미 사진.png", describedText("더미 사진 6,543건", "image")), report_id: 11 });
  tables.report_material_cards.push({ material_id: "r-b2", card_id: "card-b1", status: "confirmed" });
  for (const c of [
    { uid: BIZ_UID, card: BIZ_CARD, sources: { card: ["m-b1", "m-b2"], report: ["r-b1", "r-b2"] }, want: { "m-b1": ["card", true], "m-b2": ["card", false], "r-b1": ["matched", true], "r-b2": ["matched", false] }, nums: ["4,321", "6,543"] },
    { uid: MG_UID, card: MG_CARD, sources: { card: ["m-m1", "m-m2"], report: [] }, want: { "m-m1": ["card", true], "m-m2": ["card", false] }, nums: ["5,432"] },
  ]) {
    const { db } = fakeDb(tables);
    g.__seam = { me: ME, db, clients: 0 };
    const p = await prep.prepareDraft(c.uid, c.sources);
    assert.ok(p.ok, p.ok ? "" : p.message);
    const rel = (files: ReadonlyArray<{ id?: string; relation?: string; numberEvidence?: boolean }>) => Object.fromEntries(files.map((f) => [f.id, [f.relation, f.numberEvidence]]));
    assert.deepEqual(rel(p.files), c.want);
    const spec = { version: 3, sources: p.files.map((f) => ({ kind: f.kind, id: f.id, name: f.name })), priorKeys: [] };
    const again = await loadDraftKnown(db as never, c.card as never, spec as never, 2026);
    assert.deepEqual(rel(again.files as never), c.want, "다시 셀 때 같은 판정");
    for (const n of c.nums) {
      assert.ok(!p.known.includes(n) && !again.known.includes(n), n);
      assert.ok(p.quoteOnly.includes(n), n);
    }
  }
});

test("카드 열쇠: 활성 최종본이 있으면 쓰기 경로(구성안 만들기·BP·prepareDraft)는 AI·근거 읽기 전에 최종본 문구로 거절, 읽기 전용(질문)·내린 판은 그대로(2026-12-14 D2)", async () => {
  const { FINAL_DRAFT_LOCKED_MSG } = await import("../../../../lib/reports/final-rules.ts");
  const final = (withdrawn: string | null): Row => ({ id: 1, card_id: "card-b1", year: 2026, withdrawn_at: withdrawn, storage_path: `${BIZ_UID}/x.hwpx`, file_name: "최종.hwpx", format: "hwpx", text: "" });
  const active = { ...CARD_TABLES(), card_report_finals: [final(null)] };
  const { db, log } = fakeDb(active);
  g.__seam = { me: ME, db, clients: 0 };
  const w = await prep.prepareDraft(BIZ_UID, { card: [], report: [] });
  assert.deepEqual(w, { ok: false, message: FINAL_DRAFT_LOCKED_MSG });
  assert.ok(!log.includes("from card_materials"), "근거를 읽기 전에 거절");
  const o = await outlineActions.runReportOutline(BIZ_UID, { card: [], report: [] });
  assert.deepEqual(o, { ok: false, message: FINAL_DRAFT_LOCKED_MSG });
  assert.equal(g.__seam.jobs, undefined, "AI 작업을 시작하지 않음");
  assert.deepEqual(await actions.setReportSectionBp(BIZ_UID, true), { ok: false, message: FINAL_DRAFT_LOCKED_MSG });
  // 질문(readOnly)은 막지 않음
  assert.equal((await prep.prepareDraft(BIZ_UID, { card: [], report: [] }, { readOnly: true })).ok, true);
  // 다른 과제(경영관리 카드)·내린 판만 있으면 예전처럼 씀
  assert.equal((await prep.prepareDraft(MG_UID, { card: [], report: [] })).ok, true);
  g.__seam = { me: ME, db: fakeDb({ ...CARD_TABLES(), card_report_finals: [final("2026-12-14T00:00:00Z")] }).db, clients: 0 };
  assert.equal((await prep.prepareDraft(BIZ_UID, { card: [], report: [] })).ok, true);
});

// ── 지표 열쇠(unit:<지표 id>) ─────────────────────────────────────────────────────────────

const UNIT_KEY = "unit:SG-91";
const efile = (id: string, unit: string | null, over: Row = {}): Row => ({ ...mat(id, `${id}.hwpx`, `${id} 글 협력사 지원 345곳`), kind: "동반성장", year: 2026, eval_unit_id: unit, eval_no: 0, doc_type: 4, is_evidence: true, scanned: false, ...over });
const UNIT_TABLES = (over: Record<string, Row[]> = {}): Record<string, Row[]> => ({
  eval_unit_settings: [
    {
      eval_unit_id: "SG-91",
      year: 2026,
      pages: UNIT_C.pages,
      guide: "더미 지표 지침",
      evals: UNIT_C.evals,
      item_notes: {},
      findings: [{ no: 1, type: "평가위원 의견", text: "더미 의견 하나" }],
      meta: { pagesBasis: "전년 기준" },
      sort: 1,
      active: true,
      updated_by: null,
      updated_at: null,
      unit: { name: UNIT_C.name, track: "동반성장" },
    },
  ],
  eval_kind_settings: [{ kind: "동반성장", year: 2026, guide: "더미 공통 지침", page_format: {}, meta: {}, updated_by: null, updated_at: null }],
  eval_unit_cards: [
    { eval_unit_id: "SG-91", year: 2026, card_id: BIZ_ROW.id, eval_no: 0, status: "confirmed" },
    { eval_unit_id: "SG-91", year: 2026, card_id: MG_ROW.id, eval_no: 0, status: "auto" },
  ],
  eval_materials: [efile("f-own", "SG-91"), efile("f-common", null, { doc_type: 2, is_evidence: false }), efile("f-other", "SG-92")],
  eval_unit_drafts: [],
  eval_managers: [{ kind: "동반성장", user_id: "u-sg" }],
  ...over,
});
const LEDGER_RPC = { eval_card_ledgers: (a: Record<string, unknown>) => [BIZ_ROW, MG_ROW].filter((r) => (a.p_ids as string[]).includes(r.id)) };
const PMO = { ...ME, id: "u-pmo", role: "pmo", team: null };
const SG_MANAGER = { ...ME, id: "u-sg", role: "dept_user" };
const seamWith = (tables: Record<string, Row[]>, me: unknown = ME) => {
  const f = fakeDb(tables, LEDGER_RPC);
  g.__seam = { me, db: f.db, clients: 0 };
  return f;
};
type UnitOk = Extract<Awaited<ReturnType<typeof unitPrep.prepareUnitDraft>>, { ok: true }>;

test("지표 열쇠: prepareDraft가 지표 갈래로 감 — 카드 표(cards·card_*·reports·공통 지식)를 읽지 않고 같은 모양(Prepared + unit)", async () => {
  const { log } = seamWith(UNIT_TABLES());
  const p = await prep.prepareDraft(UNIT_KEY, { card: ["f-own"], report: ["f-common"] });
  assert.equal(p.ok, true, p.ok ? "" : p.message);
  const u = p as unknown as UnitOk;
  assert.equal(u.unit.id, "SG-91");
  assert.equal(u.card.eval_unit_id, "SG-91");
  assert.ok(u.mg, "경영관리 엔진 맥락");
  assert.deepEqual(u.mg.evals, [1, 2]);
  assert.ok(u.mode.startsWith("ev+2f+1led"), u.mode);
  const touched = log.filter((l) => /^from (cards|card_|reports|report_|knowledge|task_map)/.test(l));
  assert.deepEqual(touched, [], "지표 갈래는 카드·보고서·공통 지식 표를 읽지 않음(D8·금기 4)");
  // 요청 순서 = 공통 → 지표(evOrderFiles), 엔진 첨부 이름도 같은 순
  assert.deepEqual(u.unit.files.map((f) => f.id), ["f-common", "f-own"]);
  assert.deepEqual(u.files.map((f) => f.name), ["f-common.hwpx", "f-own.hwpx"]);
  // -ev 묶음·상한·평가내용별 쪽·spec.ev(매칭 카드 data_rev·쪽·지침 해시)·근거 목록(읽은 판)
  assert.match(u.unit.engine.sets.draft.prompts.version, /^report-draft-ev@/);
  assert.match(u.unit.engine.sets.outline.prompts.version, /^report-outline-ev@/);
  assert.match(u.unit.engine.sets.block.prompts.version, /^report-block-ev@/);
  assert.deepEqual(u.unit.engine.volume?.items?.map((x) => x.no), [1, 2]);
  assert.deepEqual(u.unit.meta.cards, [{ id: BIZ_ROW.id, rev: 3 }]);
  assert.equal(u.unit.meta.pages, 4);
  assert.match(u.unit.meta.guides?.kind ?? "", /^[0-9a-f]{8}$/);
  assert.match(u.unit.meta.guides?.unit ?? "", /^[0-9a-f]{8}$/);
  assert.deepEqual(u.unit.sources.map((s) => [s.kind, s.id, s.stamp]), [["eval", "f-common", `${PARSER_VERSION}#${"f-common 글 협력사 지원 345곳".length}`], ["eval", "f-own", `${PARSER_VERSION}#${"f-own 글 협력사 지원 345곳".length}`]]);
  assert.equal(u.kb.layers.length, 0, "공통 지식 묶음은 빈 것");
  // 구성안 근거: 부품 자리(지표 파일 card · 공통 파일 report)와 잠금 자리(eval)
  assert.deepEqual(unitPrep.unitCompositionSources(u), { card: ["f-own"], report: ["f-common"], prior: [], eval: ["f-own", "f-common"] });
});

test("지표 갈래: 못 읽은 자료는 빼고 쓰되 경고·구성안 근거에는 남김(카드 갈래와 같음)", async () => {
  seamWith(UNIT_TABLES({ eval_materials: [efile("f-own", "SG-91"), efile("f-bad", "SG-91", { parse_status: "failed", parse_error: "더미 실패" })] }));
  const p = (await unitPrep.prepareUnitDraft("SG-91", { card: ["f-own", "f-bad"], report: [] })) as UnitOk;
  assert.equal(p.ok, true);
  assert.deepEqual(p.unit.files.map((f) => f.id), ["f-own"]);
  assert.deepEqual(p.skipped, ["「f-bad.hwpx」(더미 실패)"]);
  assert.deepEqual(unitPrep.unitCompositionSources(p).eval, ["f-own", "f-bad"]);
  assert.deepEqual(p.unit.sources.map((s) => s.id), ["f-own"], "초안 근거 목록은 읽은 파일만(카드 spec.sources와 같음)");
});

test("지표 갈래: 확정 아닌 매칭(auto)은 재료·숫자 근거에 없음 — 원장 rpc에는 확정 과제 id만", async () => {
  const { log } = seamWith(UNIT_TABLES());
  const p = (await unitPrep.prepareUnitDraft("SG-91", { card: ["f-own"], report: [] })) as UnitOk;
  assert.equal(p.ok, true);
  assert.deepEqual(log.filter((l) => l.startsWith("rpc ")), ["rpc eval_card_ledgers"]);
  assert.deepEqual(p.unit.ledgers.map((l) => l.id), [BIZ_ROW.id]);
  assert.ok(p.known.includes("412개사"), "확정 과제 원장 실적 칸은 숫자 근거(추진성과 정량 칸은 기대성과라 근거 아님 — 2026-11-24 결정)");
  assert.ok(!p.known.includes("86명"), "auto 매칭 과제 원장은 근거 아님");
  assert.ok(!JSON.stringify(p.card.data).includes("더미 경영관리 과제"), "auto 매칭 과제는 지표 재료 카드에도 없음");
});

test("지표 갈래: 만들 때 숫자 근거 = 다시 셀 때(loadUnitRecountInputs → evBuild)", async () => {
  seamWith(UNIT_TABLES());
  const p = (await unitPrep.prepareUnitDraft("SG-91", { card: ["f-own"], report: ["f-common"] })) as UnitOk;
  const spec = { version: 3, sources: unitPrep.unitSpecSources(p), ev: p.unit.meta, mg: { indicator: "더미", parts: [], at: [] } };
  const inputs = await loadUnitRecountInputs(g.__seam.db as never, "SG-91", spec as never, 2026);
  const again = evBuild({ unit: inputs.unit, files: inputs.files, ledgers: inputs.ledgers });
  assert.equal(again.known, p.known);
  assert.deepEqual(again.card, p.card.data);
});

test("지표 갈래 거절: 다른 지표의 자료 파일 id · 확정 중 쓰기 · 성과관리팀 쓰기 · 쓰지 않는 지표", async () => {
  const MISSING = "고른 자료 중 찾을 수 없는 것이 있습니다. 화면을 새로 고친 뒤 다시 골라 주세요.";
  seamWith(UNIT_TABLES());
  assert.deepEqual(await unitPrep.prepareUnitDraft("SG-91", { card: ["f-other"], report: [] }), { ok: false, message: MISSING });
  // 저장된 근거(loose)에 있던 남의 파일도 읽지 않음(빠짐) — 거절하지 않고 빼고 씀
  const loose = (await unitPrep.prepareUnitDraft("SG-91", { card: ["f-own", "f-other"], report: [] }, { loose: { card: ["f-other"], report: [] } })) as UnitOk;
  assert.deepEqual(loose.unit.files.map((f) => f.id), ["f-own"]);
  // 확정 중: 쓰기는 거절, 읽기 전용(블록 질문)은 됨
  seamWith(UNIT_TABLES({ eval_unit_drafts: [{ eval_unit_id: "SG-91", year: 2026, updated_at: "2026-11-20T00:00:00Z", confirmed_at: "2026-11-21T00:00:00Z" }] }));
  assert.deepEqual(await unitPrep.prepareUnitDraft("SG-91", { card: [], report: [] }), { ok: false, message: unitPrep.UNIT_CONFIRMED_MSG });
  const ask = await unitPrep.prepareUnitDraft("SG-91", { card: [], report: [] }, { readOnly: true });
  assert.equal(ask.ok, true, ask.ok ? "" : ask.message);
  // 성과관리팀(평가담당 아님)은 쓰기 거절·읽기는 됨, 동반성장 평가담당 부서 담당자는 씀
  seamWith(UNIT_TABLES(), PMO);
  assert.deepEqual(await unitPrep.prepareUnitDraft("SG-91", { card: [], report: [] }), { ok: false, message: unitPrep.UNIT_NO_RIGHT_MSG });
  assert.equal((await unitPrep.prepareUnitDraft("SG-91", undefined, { readOnly: true })).ok, true);
  seamWith(UNIT_TABLES(), SG_MANAGER);
  assert.equal((await unitPrep.prepareUnitDraft("SG-91", { card: ["f-own"], report: [] })).ok, true);
  // 다른 평가구분(기관장평가) 지표는 동반성장 평가담당이 못 씀
  seamWith(UNIT_TABLES(), SG_MANAGER);
  assert.deepEqual(await unitPrep.prepareUnitDraft("CE-1", undefined), { ok: false, message: unitPrep.UNIT_NO_RIGHT_MSG });
  // 그 해 쓰지 않는 지표(active false)
  seamWith(UNIT_TABLES({ eval_unit_settings: [{ ...UNIT_TABLES().eval_unit_settings[0], active: false }] }));
  const off = await unitPrep.prepareUnitDraft("SG-91", undefined);
  assert.equal(off.ok, false);
});

test("지표 갈래: 여러 지표 범위(unit_ids) 파일은 범위 안 지표에서 「이 지표 파일」(card 자리), {}는 공통(report 자리), 범위 밖 지표에서는 「찾을 수 없음」·저장된 근거(loose)면 빠짐 — 다시 셀 때도 같은 판정", async () => {
  const MISSING = "고른 자료 중 찾을 수 없는 것이 있습니다. 화면을 새로 고친 뒤 다시 골라 주세요.";
  seamWith(
    UNIT_TABLES({
      eval_materials: [
        efile("f-multi", "SG-92", { unit_ids: ["SG-92", "SG-91"] }),
        efile("f-wide", "SG-91", { unit_ids: [], doc_type: 2, is_evidence: false }),
        efile("f-out", "SG-91", { unit_ids: ["SG-92"] }),
      ],
    }),
  );
  const p = (await unitPrep.prepareUnitDraft("SG-91", { card: ["f-multi"], report: ["f-wide"] })) as UnitOk;
  assert.equal(p.ok, true, p.ok ? "" : (p as unknown as { message: string }).message);
  assert.deepEqual(p.unit.files.map((f) => [f.id, f.unitId]), [["f-wide", null], ["f-multi", "SG-91"]], "요청 순서 = 공통 → 이 지표(여러 지표 파일은 이 지표 파일로)");
  assert.deepEqual(unitPrep.unitCompositionSources(p), { card: ["f-multi"], report: ["f-wide"], prior: [], eval: ["f-multi", "f-wide"] });
  assert.ok(p.known.includes("f-multi 글 협력사 지원 345곳"), "여러 지표 파일도 이 지표의 숫자 근거");
  // 범위 밖: 고른 것은 거절, 저장된 근거(loose)에 있던 것은 빼고 씀
  assert.deepEqual(await unitPrep.prepareUnitDraft("SG-91", { card: ["f-out"], report: [] }), { ok: false, message: MISSING });
  const loose = (await unitPrep.prepareUnitDraft("SG-91", { card: ["f-multi", "f-out"], report: [] }, { loose: { card: ["f-out"], report: [] } })) as UnitOk;
  assert.deepEqual(loose.unit.files.map((f) => f.id), ["f-multi"]);
  // 다시 셀 때(loadUnitRecountInputs)도 같은 판정 — 범위 밖 근거 파일은 빠지고 숫자 근거가 만들 때와 같음
  const spec = { version: 3, sources: [...unitPrep.unitSpecSources(p), { kind: "eval", id: "f-out", name: "f-out.hwpx" }], ev: p.unit.meta, mg: { indicator: "더미", parts: [], at: [] } };
  const inputs = await loadUnitRecountInputs(g.__seam.db as never, "SG-91", spec as never, 2026);
  assert.deepEqual(inputs.files.map((f) => [f.id, f.unitId]), [["f-wide", null], ["f-multi", "SG-91"]]);
  assert.equal(evBuild({ unit: inputs.unit, files: inputs.files, ledgers: inputs.ledgers }).known, p.known);
});

test("지표 구성안 승인: 구성안 뒤 근거 자료가 지워졌으면(자료를 새로 고르지 않음) 구성안 다시 만들기 문구로 막고, 지운 것이 없으면 자료 확인을 통과", async () => {
  const GONE = "구성안을 만든 뒤 근거 자료가 지워졌거나 바뀌었습니다 — 구성안을 다시 만들어 주세요.";
  const row = (sources: unknown) => ({ eval_unit_id: "SG-91", year: 2026, spec: UNIT_SPEC, outline: { version: 1, blocks: [], materials: [], sources }, updated_at: "2026-11-22T00:00:00Z", confirmed_at: null });
  seamWith(UNIT_TABLES({ eval_unit_drafts: [row({ card: ["f-own", "f-gone"], report: [], eval: ["f-own", "f-gone"] })] }), SG_MANAGER);
  assert.deepEqual(await outlineActions.approveReportOutline(UNIT_KEY), { ok: false, message: GONE });
  seamWith(UNIT_TABLES({ eval_unit_drafts: [row({ card: ["f-own"], report: [], eval: ["f-own"] })] }), SG_MANAGER);
  const ok = await outlineActions.approveReportOutline(UNIT_KEY);
  assert.ok(ok.ok || ok.message !== GONE, "지운 것이 없으면 새 문구로 막지 않음");
});

test("지표 열쇠: 카드 전용 액션·조회는 카드 표를 읽지 않음(BP·바로 만들기 거절, 선별 미리보기 null, 카드 행 없음)", async () => {
  const { log } = seamWith(UNIT_TABLES());
  assert.deepEqual(await actions.setReportSectionBp(UNIT_KEY, true), { ok: false, message: "지표 초안에는 BP(우수사례) 표시가 없습니다." });
  const direct = await actions.runReportSectionDraft(UNIT_KEY);
  assert.equal(direct.ok, false);
  assert.deepEqual(await actions.getReportSelectPreview(UNIT_KEY), { selected: null });
  assert.equal(await cardLoad.loadCard(g.__seam.db as never, UNIT_KEY), null);
  assert.deepEqual(log, [], "DB를 부르지 않음");
});

test("지표 확정·풀기(confirmEvalUnit): 부서 화면 보기 → 평가담당 판정 → rpc eval_unit_confirm, 오류 코드는 사용자 글로", async () => {
  // 성과관리팀(평가담당 아님): rpc 전에 거절
  let f = seamWith(UNIT_TABLES(), PMO);
  const no = await confirm.confirmEvalUnit("SG-91", true);
  assert.equal(no.ok, false);
  assert.ok(!f.log.some((l) => l.startsWith("rpc ")), "권한이 없으면 rpc를 부르지 않음");
  // 부서 화면 보기(읽기 전용)면 아무것도 안 함
  f = seamWith(UNIT_TABLES());
  g.__seam.preview = true;
  assert.equal((await confirm.confirmEvalUnit(UNIT_KEY, true)).ok, false);
  assert.deepEqual(f.log, []);
  // 관리자: 주체 열쇠·지표 id 둘 다 받음, rpc 인자
  const calls: Array<Record<string, unknown>> = [];
  const ok = fakeDb(UNIT_TABLES(), { eval_unit_confirm: (a) => (calls.push(a), { confirmed: a.p_on, changed: true, updated_at: "2026-11-23T03:00:00Z" }) });
  g.__seam = { me: ME, db: ok.db, clients: 0 };
  const r = await confirm.confirmEvalUnit(UNIT_KEY, true);
  assert.deepEqual(r, { ok: true, confirmed: true, changed: true, version: "2026-11-23T03:00:00Z", message: "확정했습니다 — 풀기 전에는 누구도 초안·구성안을 고칠 수 없고, 근거로 쓴 자료 파일은 지울 수 없습니다." });
  assert.equal((await confirm.confirmEvalUnit("SG-91", false)).ok, true);
  assert.deepEqual(calls, [{ p_unit: "SG-91", p_year: 2026, p_on: true }, { p_unit: "SG-91", p_year: 2026, p_on: false }]);
  // 집필본 없음(22023)·지표 아님
  const bad = fakeDb(UNIT_TABLES(), {});
  bad.db.rpc = async () => ({ data: null, error: { code: "22023", message: "x" } }) as never;
  g.__seam = { me: ME, db: bad.db, clients: 0 };
  assert.deepEqual(await confirm.confirmEvalUnit("SG-91", true), { ok: false, message: "집필한 초안이 있어야 확정할 수 있습니다(구성안만으로는 확정하지 않음)." });
  assert.deepEqual(await confirm.confirmEvalUnit("MG-3", true), { ok: false, message: "지표를 찾을 수 없습니다." });
});

test("지표 근거 합치기(mergeUnitPick): 지표 파일(card)·공통 파일(report) 자리 모두 받고, 뺀 것은 두 자리 모두에서 뺌", () => {
  assert.deepEqual(unitPrep.mergeUnitPick(["a", "b"]), { ids: ["a", "b"], added: [] });
  assert.deepEqual(unitPrep.mergeUnitPick(["a", "b"], { card: ["c"], report: ["d"], off: { card: [], report: ["a"] } }), { ids: ["b", "c", "d"], added: ["c", "d"] });
  assert.deepEqual(unitPrep.unitFileIds({ card: ["x"], report: ["y"], eval: ["x", "z"] }), ["x", "z", "y"]);
});

test("정적: 주체 열쇠(uid)를 받는 경평 초안 서버 액션·prepareDraft·loadCard는 맨 앞 문장에서 지표 열쇠를 가름(카드 경로로 새지 않게)", () => {
  const FILES = ["actions.ts", "outline-actions.ts", "edit-actions.ts", "version-actions.ts", "draft-prepare.ts", "[uid]/load.ts"];
  let n = 0;
  for (const f of FILES) {
    const src = readFileSync(fileURLToPath(new URL(`./${f}`, import.meta.url)), "utf8");
    for (const m of src.matchAll(/^export async function (\w+)\((?:supabase: SupabaseClient, )?uid: string[^\n]*\{\n((?:[^\n]*\n){1,4})/gm)) {
      n++;
      const head = m[2].split("\n").filter((l) => l.trim() && !l.trim().startsWith("//"));
      assert.match(head[0] ?? "", /unitOf\(uid\)|subjectOf\(uid\)/, `${f} ${m[1]}: 맨 앞 문장이 지표 열쇠 분기가 아님`);
    }
  }
  assert.ok(n >= 20, `분기를 본 함수 수 ${n}`);
});

/** 블록 하나·절 하나짜리 지표 초안(경영관리 엔진 모양 — 더미) */
const UNIT_PART = { key: "1.1", evalNo: 1, evalTitle: "더미 평가내용 가", themeNo: 1, themeTitle: "대주제 하나", mark: "", title: "", story: "", why: "" };
const UNIT_SPEC = {
  version: 3,
  card: { id: "SG-91", taskNo: "SG-91", title: "더미 지표" },
  business: { name: "더미 지표" },
  task: { no: "SG-91", title: "더미 지표" },
  sub: { mark: "", title: "대주제 하나", markers: [] },
  rows: [],
  blocks: [{ kind: "bullets", label: "추진성과", title: "", variant: "", text: "", items: ["∙ 공동구매 58억원 달성"], cells: [], rows: [], series: [], badge: "" }],
  results: [],
  caption: "",
  module: 1,
  sources: [{ kind: "eval", id: "f-own", name: "f-own.hwpx" }],
  ev: { cards: [{ id: BIZ_ROW.id, rev: 3 }], pages: 4 },
  mg: { indicator: "더미 지표", parts: [UNIT_PART], at: [UNIT_PART.key] },
};

test("지표 열쇠 → AI 작업 주체: 구성안 만들기는 startAiJob({ unitId })(card_id 없음), 블록 질문 호출 기록은 card_id null + mode 앞머리 unit:<id>|", async () => {
  const f = seamWith(UNIT_TABLES());
  const r = await outlineActions.runReportOutline(UNIT_KEY, { card: ["f-own"], report: ["f-common"] });
  assert.deepEqual(r, { ok: false, message: "시험: 작업을 시작하지 않음" });
  assert.equal(g.__seam.jobs?.length, 1);
  const job = g.__seam.jobs![0];
  assert.equal(job.unitId, "SG-91");
  assert.equal(job.kind, "outline");
  assert.ok(!("cardId" in job), "지표 작업에 카드 id 없음");
  assert.ok(String(job.mode).startsWith("ev+2f+1led"), String(job.mode));
  assert.ok(!f.log.some((l) => /^from (cards|card_)/.test(l)));
  // 블록 질문(읽기 판정) — 호출 기록 rpc에서 멈춤(시험 rpc는 실패로 답함)
  const calls: Array<Record<string, unknown>> = [];
  const draftRow = { eval_unit_id: "SG-91", year: 2026, spec: UNIT_SPEC, outline: null, updated_at: "2026-11-22T00:00:00Z", confirmed_at: null };
  const b = fakeDb(UNIT_TABLES({ eval_unit_drafts: [draftRow] }), { ...LEDGER_RPC, start_ai_request: (a) => (calls.push(a), null) });
  g.__seam = { me: PMO, db: b.db, clients: 0 };
  const ask = await editActions.runDraftBlockEdit(UNIT_KEY, { blockIndex: 0, kind: "ask", request: "이 숫자의 근거는?", quote: "", version: "2026-11-22T00:00:00Z" });
  assert.equal(ask.ok, false, "호출 기록이 실패하면 AI를 부르지 않음");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].p_card_id, null);
  assert.equal(calls[0].p_feature, "report_block");
  assert.equal(calls[0].p_mode, "unit:SG-91|ask+b1+1f");
  // 고치기는 성과관리팀이면 AI 호출 기록 전에 거절
  calls.length = 0;
  const edit = await editActions.runDraftBlockEdit(UNIT_KEY, { blockIndex: 0, kind: "edit", request: "줄여 주세요", quote: "", version: "2026-11-22T00:00:00Z" });
  assert.deepEqual(edit, { ok: false, message: unitPrep.UNIT_NO_RIGHT_MSG });
  assert.equal(calls.length, 0);
});

test("분량 보강 다시(fillReportDraftAgain, 2026-12-07): 지표 — 부서 화면 보기·성과관리팀·초안 없음·구성안 미승인·확정이면 작업 전에 거절, 되면 startAiJob({ unitId, kind fill }) · 카드 — 주요사업 초안 거절·제출한 보고서는 관리자도 거절, 경영관리 초안은 카드 작업으로 시작", async () => {
  const { PREVIEW_WRITE_MSG } = await import("../../../../lib/auth/preview-url.ts");
  const { FILL_AGAIN_MSG } = await import("../../../../lib/reports/mg-fill-again.ts");
  const { DRAFT_LOCKED_MSG } = prep;
  const outline = { version: 1, blocks: [], materials: [], mg: { axis: "", parts: [UNIT_PART] } };
  const unitRow = (o: Row = {}): Row => ({ eval_unit_id: "SG-91", year: 2026, spec: UNIT_SPEC, warnings: [], outline, outline_status: "approved", updated_at: "2026-11-22T00:00:00Z", confirmed_at: null, ...o });
  const run = async (tables: Record<string, Row[]>, me: unknown = ME, preview = false) => {
    const f = seamWith(tables, me);
    g.__seam.preview = preview;
    const r = await actions.fillReportDraftAgain(UNIT_KEY);
    return { r, f };
  };
  // 거절은 모두 작업 시작 전(startAiJob을 부르지 않음)
  const refused = async (tables: Record<string, Row[]>, message: string, me: unknown = ME, preview = false) => {
    assert.deepEqual((await run(tables, me, preview)).r, { ok: false, message });
    assert.equal(g.__seam.jobs, undefined, message);
  };
  await refused(UNIT_TABLES({ eval_unit_drafts: [unitRow()] }), PREVIEW_WRITE_MSG, ME, true);
  await refused(UNIT_TABLES({ eval_unit_drafts: [unitRow()] }), unitPrep.UNIT_NO_RIGHT_MSG, PMO);
  await refused(UNIT_TABLES(), FILL_AGAIN_MSG.noDraft);
  await refused(UNIT_TABLES({ eval_unit_drafts: [unitRow({ outline_status: "draft" })] }), FILL_AGAIN_MSG.noOutline);
  await refused(UNIT_TABLES({ eval_unit_drafts: [unitRow({ confirmed_at: "2026-11-23T00:00:00Z" })] }), unitPrep.UNIT_CONFIRMED_MSG);
  const ok = await run(UNIT_TABLES({ eval_unit_drafts: [unitRow()] }));
  assert.deepEqual(ok.r, { ok: false, message: "시험: 작업을 시작하지 않음" });
  assert.equal(g.__seam.jobs?.length, 1);
  const job = g.__seam.jobs![0];
  assert.deepEqual({ unitId: job.unitId, kind: job.kind, mode: job.mode, card: "cardId" in job }, { unitId: "SG-91", kind: "fill", mode: "fill+again+1f", card: false }, "근거 = 저장된 자료 파일(f-own)");
  assert.ok(!ok.f.log.some((l) => /^from (cards|card_)/.test(l)), "지표 갈래는 카드 표를 읽지 않음");

  // 카드 갈래
  const MG_SPEC = { ...UNIT_SPEC, card: { id: "card-m1", taskNo: "3-1", title: "더미 경영관리 과제" }, sources: [{ kind: "card", id: "m-m1", name: "더미 간담회.pdf" }], ev: undefined };
  const BIZ_SPEC = { ...MG_SPEC, mg: undefined };
  const cardRun = async (draft: Row, reports: Row[] = []) => {
    const f = fakeDb({ ...CARD_TABLES(), card_report_drafts: [draft], reports: [...CARD_TABLES().reports, ...reports] }, LEDGER_RPC);
    g.__seam = { me: ME, db: f.db, clients: 0 };
    return actions.fillReportDraftAgain(draft.card_id === "card-b1" ? BIZ_UID : MG_UID);
  };
  const draftOf = (cardId: string, spec: unknown): Row => ({ card_id: cardId, year: 2026, spec, warnings: [], outline, outline_status: "approved", updated_at: "2026-11-22T00:00:00Z" });
  assert.deepEqual(await cardRun(draftOf("card-b1", BIZ_SPEC)), { ok: false, message: FILL_AGAIN_MSG.biz });
  assert.equal(g.__seam.jobs, undefined);
  assert.deepEqual(await cardRun(draftOf("card-m1", MG_SPEC), [{ id: 12, eval_unit_id: "MG-3", team_id: 8, year: 2026, status: "submitted" }]), { ok: false, message: DRAFT_LOCKED_MSG }, "제출한 보고서는 관리자도(판 되돌리기와 같음)");
  assert.equal(g.__seam.jobs, undefined);
  assert.deepEqual(await cardRun(draftOf("card-m1", MG_SPEC)), { ok: false, message: "시험: 작업을 시작하지 않음" });
  // 앞의 assert.equal(…, undefined)가 좁힌 형을 풀어 다시 읽음
  const cardJob = (g.__seam as Seam).jobs?.[0] as Row | undefined;
  assert.deepEqual({ cardId: cardJob?.cardId, kind: cardJob?.kind, mode: cardJob?.mode }, { cardId: "card-m1", kind: "fill", mode: "fill+again+1f" });
});

// ── 제출·승인 보고서의 과제별 초안: 역할과 상관없이 쓰기 거절(2026-12-10 X-12) ─────────────────────────────

const V = "2026-11-22T00:00:00Z";
const BIZ_V3 = { ...UNIT_SPEC, card: { id: "card-b1", taskNo: "1-가", title: "더미 주요사업 과제" }, sources: [{ kind: "card", id: "m-b1", name: "더미 실적.pdf" }], ev: undefined, mg: undefined };
const MG_V3 = { ...UNIT_SPEC, card: { id: "card-m1", taskNo: "3-1", title: "더미 경영관리 과제" }, sources: [{ kind: "card", id: "m-m1", name: "더미 간담회.pdf" }], ev: undefined };
const lockTables = (status: string): Record<string, Row[]> => ({
  ...CARD_TABLES(),
  reports: [
    { id: 11, eval_unit_id: "BZ-1", team_id: 7, year: 2026, status },
    { id: 12, eval_unit_id: "MG-3", team_id: 8, year: 2026, status },
  ],
  card_report_drafts: [
    { card_id: "card-b1", year: 2026, spec: BIZ_V3, warnings: [], outline: { version: 1, blocks: [], materials: [] }, outline_status: "draft", updated_at: V },
    { card_id: "card-m1", year: 2026, spec: MG_V3, warnings: [], outline: { version: 1, blocks: [], materials: [], mg: { axis: "", parts: [UNIT_PART] } }, outline_status: "approved", updated_at: V },
  ],
});
/** 과제별 초안 쓰기 액션 전부(작업 시작·AI·저장 — 판 되돌리기는 version-actions.ts가 이미 누구나 잠금) */
const WRITES: Array<[string, () => Promise<{ ok: boolean; message?: string }>]> = [
  ["바로 만들기", () => actions.runReportSectionDraft(BIZ_UID, { card: ["m-b1"], report: [] })],
  ["구성안 만들기(주요사업)", () => outlineActions.runReportOutline(BIZ_UID, { card: ["m-b1"], report: [] })],
  ["구성안 만들기(경영관리)", () => outlineActions.runReportOutline(MG_UID, { card: ["m-m1"], report: [] })],
  ["절 다시 짜기", () => outlineActions.regenerateMgPart(MG_UID, UNIT_PART.key, { story: "" } as never, "더 짧게")],
  ["여러 안(주요사업)", () => outlineActions.runOutlineAlternatives(BIZ_UID, { alts: [{ story: "단계 전개형" }, { story: "로드맵형" }] as never, sources: { card: ["m-b1"], report: [] } })],
  ["여러 안(경영관리 절)", () => outlineActions.runOutlineAlternatives(MG_UID, { alts: [{ story: "전략수립형" }, { story: "문제·해결형" }] as never, part: UNIT_PART.key })],
  ["여러 안 고르기(경영관리 절)", () => outlineActions.adoptOutlineAlternative(MG_UID, { out: {}, frame: { story: "" } as never, part: UNIT_PART.key, version: V })],
  ["구성안 고치기", () => outlineActions.saveReportOutline(BIZ_UID, { fit: true })],
  ["승인하고 집필", () => outlineActions.approveReportOutline(BIZ_UID)],
  ["블록 고치기", () => editActions.runDraftBlockEdit(BIZ_UID, { blockIndex: 0, kind: "edit", request: "줄여 주세요", quote: "", version: V })],
  ["모양 바꾸기 안", () => editActions.previewBlockShapes(BIZ_UID, { blockIndex: 0, version: V })],
  ["모양 적용", () => editActions.applyBlockShape(BIZ_UID, { blockIndex: 0, out: { kind: "bullets" } as never, version: V })],
  ["직접 고침", () => editActions.saveDraftTexts(BIZ_UID, { edits: [{ path: "blocks.0.items.0", text: "고친 글" }], version: V })],
  ["블록 고치기 되돌리기", () => editActions.undoDraftBlockEdit(BIZ_UID, 1, V)],
  ["BP 표시", () => actions.setReportSectionBp(BIZ_UID, true)],
  ["분량 보강 다시", () => actions.fillReportDraftAgain(MG_UID)],
];

test("X-12: 제출·승인한 보고서의 과제는 성과관리팀·관리자도 쓰기 전부 거절(AI 작업·호출 기록 전) — 작성 중이면 잠금에 안 걸림, 블록 질문(읽기)은 잠금에 안 걸림", async () => {
  for (const me of [PMO, ME]) {
    for (const status of ["submitted", "approved"]) {
      for (const [name, run] of WRITES) {
        const f = fakeDb(lockTables(status), { start_ai_request: () => null });
        g.__seam = { me, db: f.db, clients: 0 };
        const r = await run();
        assert.deepEqual({ ok: r.ok, message: r.message }, { ok: false, message: prep.DRAFT_LOCKED_MSG }, `${me.role} · ${status} · ${name}`);
        assert.equal(g.__seam.jobs, undefined, `${name}: 작업을 시작하지 않음`);
        assert.ok(!f.log.includes("rpc start_ai_request"), `${name}: 호출 기록을 열지 않음`);
      }
      // 블록 질문(readOnly — 초안을 바꾸지 않음)은 잠금에 안 걸리고 호출 기록까지 감
      const f = fakeDb(lockTables(status), { start_ai_request: () => null });
      g.__seam = { me, db: f.db, clients: 0 };
      const ask = await editActions.runDraftBlockEdit(BIZ_UID, { blockIndex: 0, kind: "ask", request: "근거는?", quote: "", version: V });
      assert.notEqual(ask.ok === false && ask.message, prep.DRAFT_LOCKED_MSG, `${me.role} · ${status} · 블록 질문`);
      assert.ok(f.log.includes("rpc start_ai_request"), "블록 질문은 AI 호출 기록까지 감");
    }
  }
  // 대조군: 작성 중(drafting)·보고서 없음이면 같은 액션이 잠금 문구로 거절되지 않음
  for (const status of ["drafting", "preparing"]) {
    for (const [name, run] of WRITES) {
      const f = fakeDb(lockTables(status), { start_ai_request: () => null });
      g.__seam = { me: PMO, db: f.db, clients: 0 };
      const r = await run();
      assert.notEqual(r.message, prep.DRAFT_LOCKED_MSG, `${status} · ${name}`);
    }
  }
});

test("X-12 화면: 과제별 초안 화면 재료(loadReportCardData)는 성과관리팀 보기에서도 잠금을 계산(쓰기 도구를 막는 canWrite의 재료)", async () => {
  const f = fakeDb(lockTables("approved"));
  // 자료 서명 주소(저장소)는 이 시험과 무관 — 빈 답
  const db = { ...f.db, storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) } };
  g.__seam = { me: PMO, db, clients: 0 };
  // staff: 고치기 전 서명(staff면 잠금을 안 셈)으로 불러도 성과관리팀 잠금이 나와야 함 — 지금 서명에는 없는 칸이라 형을 풀어 넘김
  const d = await cardLoad.loadReportCardData(db as never, BIZ_CARD as never, { year: 2026, staffView: true, staff: true } as never);
  assert.equal(d.locked, true);
});

// ── 주요사업 집필 저장 순서(OP1-01)·시간 기준점(X-01) — writeDraftWork를 가짜 집필 AI·작업 클라이언트로 끝까지 돌림 ──────────────

/** 작업 클라이언트(after 안 저장 — 사용자 권한): update·insert·eq·select를 기록하고 policy(몇 번째 쓰기, 쓰기)로 답함 */
function jobDbOf(policy: (n: number, w: { table: string; op: string; row: Row; conds: Row }) => { data: unknown; error: unknown }) {
  const writes: Array<{ table: string; op: string; row: Row; conds: Row }> = [];
  const rpcs: Array<[string, Row]> = [];
  const db = {
    from(table: string) {
      const w = { table, op: "", row: {} as Row, conds: {} as Row };
      const b = {
        update: (row: Row) => ((w.op = "update"), (w.row = row), b),
        insert: (row: Row) => ((w.op = "insert"), (w.row = row), b),
        eq: (k: string, v: unknown) => ((w.conds[k] = v), b),
        setHeader: () => b,
        select: async () => (writes.push(w), policy(writes.length, w)),
      };
      return b;
    },
    async rpc(fn: string, args: Row) {
      rpcs.push([fn, args]);
      return { data: true, error: null };
    },
  };
  return { db, writes, rpcs };
}
const START_V = "2026-11-01T00:00:00Z";
const CHECK = { spec: { ...BIZ_V3, blocks: [] }, warnings: [], unknownNumbers: [], yearIssues: [], composeIssues: [], proseIssues: [], titleIssues: [], droppedShapes: [] };
const CALL = { output: {}, model: "fake", provider: "api", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 }, promptVersion: "report-draft@00000000" };

/** 바로 만들기 시작 → (준비 150초 지남) → 작업 본문을 돌림. fitted = 가짜 집필(1차 저장 onFirst를 부르고 고치기 한 번 한 셈) */
async function runBizDraft(policy: Parameters<typeof jobDbOf>[0]) {
  const job = jobDbOf(policy);
  const finishes: Array<Record<string, unknown>> = [];
  const inputs: Array<Record<string, unknown>> = [];
  const { db } = fakeDb(CARD_TABLES());
  const entryAt = Date.now();
  g.__seam = {
    me: ME,
    db,
    clients: 0,
    startJob: (o) => {
      mock.timers.tick(150_000);
      return { ok: true, db: job.db, reqs: [{ ok: true, id: 41, finish: async (x: Record<string, unknown>) => void finishes.push(x) }], requestId: 41, kind: o.kind, userId: o.userId, cardId: o.cardId };
    },
    fitted: (async (input: Record<string, unknown>, _verify: unknown, opts: { onFirst: (f: unknown) => Promise<boolean> }) => {
      inputs.push(input);
      const go = await opts.onFirst({ call: CALL, check: CHECK });
      return { call: CALL, check: CHECK, passes: go ? 1 : 0, usage: CALL.usage, trace: { drafts: [], chose: 0, firstMs: 10, ...(go ? { fixMs: 5 } : { skipped: "stopped" }) } };
    }) as never,
  };
  const started = await actions.runReportSectionDraft(BIZ_UID, { card: ["m-b1"], report: [] });
  assert.deepEqual(started, { ok: true, message: "초안을 쓰기 시작했습니다 — 다른 화면으로 가도 서버에서 끝까지 씁니다.", requestId: 41 });
  const out = await g.__seam.work!();
  g.__seam.fitted = undefined;
  g.__seam.startJob = undefined;
  return { out, ...job, finishes, inputs, entryAt };
}

test("OP1-01: 1차 저장이 성공하면 최종 저장은 그 버전(1차 저장이 돌려준 updated_at)을 조건으로 — 1차 저장 뒤에만 first_saved", async () => {
  const r = await runBizDraft((n, w) => (n === 1 ? { data: [{ updated_at: "v1" }], error: null } : w.conds.updated_at === "v1" ? { data: [{ updated_at: "v2" }], error: null } : { data: [], error: null }));
  assert.equal(r.out.ok, true, r.out.message);
  assert.deepEqual(r.writes.map((w) => [w.op, w.conds.updated_at]), [["update", START_V], ["update", "v1"]], "최종 저장 base = 1차 저장 버전");
  assert.deepEqual(r.rpcs.map(([fn, a]) => [fn, a.p_phase]), [["mark_ai_request_phase", "first_saved"]]);
});

test("OP1-01: 1차 저장이 충돌이면 고치기를 멈추고 최종 저장 없이 충돌 글, first_saved 없음 · 충돌 아닌 1차 오류면 고치기를 이어 가고 시작 버전으로 최종 저장", async () => {
  const { DRAFT_CONFLICT_MSG } = await import("../../../../lib/reports/draft-store.ts");
  const c = await runBizDraft(() => ({ data: [], error: null }));
  assert.deepEqual(c.out, { ok: false, message: DRAFT_CONFLICT_MSG });
  assert.equal(c.writes.length, 1);
  assert.deepEqual(c.rpcs, []);
  const e = await runBizDraft((n) => (n === 1 ? { data: null, error: { code: "42501", message: "시험: 권한" } } : { data: [{ updated_at: "v9" }], error: null }));
  assert.equal(e.out.ok, true, e.out.message);
  assert.deepEqual(e.writes.map((w) => w.conds.updated_at), [START_V, START_V]);
  assert.deepEqual(e.rpcs, []);
});

test("X-01: 작업 행 끝맺기 timings에 준비 ms(prep — 진입 → 작업 행 시작)가 있고 call은 그대로(집필 시간), 집필 AI 입력의 entryAt = 진입 시각", async () => {
  const r = await runBizDraft((n) => ({ data: [{ updated_at: `v${n}` }], error: null }));
  assert.equal(r.finishes.length, 1);
  const timings = r.finishes[0].timings as Record<string, number>;
  assert.equal(timings.prep, 150_000, "준비 150초");
  assert.equal(typeof timings.call, "number");
  assert.ok(timings.call < 150_000, "call은 집필 호출 시간 — 준비 시간을 안 더함");
  assert.equal(r.inputs[0].entryAt, r.entryAt);
});
