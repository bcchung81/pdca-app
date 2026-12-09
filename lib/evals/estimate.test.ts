// 평가구분 지표 요청 크기 어림(lib/evals/estimate.ts · app/(app)/evals/estimate-load.ts estimateKind — XFILE 계획 §4.3) — 더미 지표·더미 파일(공개 저장소: 실제 지표·문서 글 아님).
// estimate.ts가 lib/ai/run.ts(server-only)를, estimate-load.ts가 server-only를 불러와 "server-only"만 빈 모듈로 돌려 주고 불러옵니다(run.test.ts와 같음). DB 없음 — 읽은 값(KindInputs)을 손으로 만듦
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";
import type { EstMat, KindInputs } from "../../app/(app)/evals/estimate-load.ts";
import type { Composition } from "../reports/composition.ts";
import type { MgPart } from "../reports/mg-types.ts";
import type { SizeRow, UnitEstimate } from "./estimate.ts";

// @types/node에 아직 없는 동기 모듈 훅(Node 24)
type Resolve = (specifier: string, context: unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const est = await import("./estimate.ts");
const load = await import("../../app/(app)/evals/estimate-load.ts");
const { toUnitView } = await import("./settings.ts");
const { INPUT_BUDGET } = await import("../ai/budget.ts");
const { BIZ_ROW } = await import("./fixtures/ev-dummy.ts");
const { mgPlanPrompt } = await import("../reports/mg-draft.ts");

const EVALS = [
  { no: 1, title: "더미 평가내용 가", pages: 2, pagesRaw: "2쪽", themes: ["대주제 하나"], note: "", points: [] },
  { no: 2, title: "더미 평가내용 나", pages: 2, pagesRaw: "2쪽", themes: [], note: "", points: [] },
];
const unit = (id: string, name: string) => ({ view: toUnitView({ eval_unit_id: id, pages: 4, guide: "지표 지침 글", evals: EVALS, item_notes: {}, meta: {}, sort: null, updated_by: null, updated_at: null, unit: { name } }), findings: null });
const mat = (o: Partial<EstMat> & Pick<EstMat, "id">): EstMat => ({ name: `${o.id}.pdf`, text: `${o.id} 글`, scope: ["SG-91"], docType: 1, isEvidence: true, scanned: false, evalNo: 0, aiExcluded: false, ...o });
function inputs(mats: EstMat[], o: Partial<KindInputs> = {}): KindInputs {
  return { kind: "동반성장", year: 2026, today: "2026-11-27", units: [unit("SG-91", "가나다 협력 체계 구축"), unit("SG-93", "사아자 공정 문화 확산")], kindView: null, kindFindings: null, mats, matches: new Map(), ledgerRows: [], plans: new Map(), ...o };
}
const BASE = [mat({ id: "c", scope: null, docType: 2, isEvidence: false, text: "공통 지침 파일 글" }), mat({ id: "u", text: "지표 실적 글 ".repeat(2000) })];
const byId = (es: readonly UnitEstimate[]) => new Map(es.map((e) => [e.unitId, e]));
const sumParts = (e: { parts: Record<string, number> }) => Object.values(e.parts).reduce((n, x) => n + x, 0);

test("① 범위: 지표 파일 범위에 지표를 더하면 그 지표만 커지고 나머지는 같음 — 변경이 닿는 지표만 담음(add·scopeOnly = 그 범위, set = 옛 범위 ∪ 새 범위), 변경이 없으면 활성 지표 전부", () => {
  const inp = inputs(BASE);
  const all = load.estimateKind(inp);
  assert.deepEqual(all.before.map((e) => e.unitId), ["SG-91", "SG-93"]);
  assert.equal(all.after, all.before, "변경이 없으면 after = before");
  const widen = load.estimateKind(inp, { set: { id: "u", scope: ["SG-91", "SG-93"] } });
  assert.deepEqual(widen.before.map((e) => e.unitId), ["SG-91", "SG-93"]);
  const [b, a] = [byId(widen.before), byId(widen.after)];
  assert.equal(a.get("SG-91")!.total, b.get("SG-91")!.total, "범위에 이미 있던 지표는 그대로");
  assert.ok(a.get("SG-93")!.total - b.get("SG-93")!.total >= "지표 실적 글 ".repeat(2000).length, "새로 든 지표는 그 파일만큼 커짐");
  assert.equal(b.get("SG-93")!.files.u, undefined);
  assert.equal(a.get("SG-93")!.files.u, a.get("SG-91")!.files.u);
  // 새 파일(add)은 그 범위 지표만 · 파일 고르기 전(scopeOnly)은 그 범위 지표의 지금 값(after = before)
  const add = load.estimateKind(inp, { add: { name: "새.pdf", text: "새 글 ".repeat(1000), scope: ["SG-93"], docType: 1, isEvidence: true, scanned: false, evalNo: 0 } });
  assert.deepEqual(add.before.map((e) => e.unitId), ["SG-93"]);
  assert.ok(add.after[0].total > add.before[0].total);
  const pre = load.estimateKind(inp, { scopeOnly: ["SG-93"] });
  assert.deepEqual(pre.before.map((e) => e.unitId), ["SG-93"]);
  assert.equal(pre.after, pre.before);
  assert.deepEqual(load.estimateKind(inp, { scopeOnly: null }).before.map((e) => e.unitId), ["SG-91", "SG-93"], "공통 = 모든 지표");
  // 공통으로 바꾸면 모든 지표 · only면 그 지표만
  assert.deepEqual(load.estimateKind(inp, { set: { id: "u", scope: null } }).after.map((e) => e.unitId), ["SG-91", "SG-93"]);
  assert.deepEqual(load.estimateKind(inp, undefined, ["SG-93"]).before.map((e) => e.unitId), ["SG-93"]);
});

test("② 「AI에 보내지 않음」은 0 — 켠 파일은 파일 글자 수에도 합에도 없고, 끄는 가정이면 다시 들어감", () => {
  const inp = inputs(BASE);
  const r = load.estimateKind(inp, { set: { id: "u", aiExcluded: true } });
  assert.deepEqual(r.before.map((e) => e.unitId), ["SG-91"], "범위 그대로 — 그 파일의 지표만");
  assert.ok(r.before[0].files.u > 0);
  assert.equal(r.after[0].files.u, undefined);
  assert.ok(r.before[0].total - r.after[0].total >= r.before[0].files.u);
  const off = inputs([BASE[0], { ...BASE[1], aiExcluded: true }]);
  assert.equal(load.estimateKind(off).before[0].files.u, undefined);
  assert.equal(load.estimateKind(off, { set: { id: "u", aiExcluded: false } }).after[0].total, r.before[0].total);
});

test("③ ⑦ 타 기관 사례는 구성안에만: 구성안은 본문만큼 커지고 집필은 첨부 줄만 늘어 draft < outline, 풀이는 total 쪽 요청 기준", () => {
  const peer = "타 기관 사례 글 ".repeat(6000);
  const e0 = load.estimateKind(inputs([BASE[1]]), undefined, ["SG-91"]).before[0];
  const e = load.estimateKind(inputs([BASE[1], mat({ id: "p", docType: 7, isEvidence: false, text: peer })]), undefined, ["SG-91"]).before[0];
  assert.ok(e.outline - e0.outline >= peer.length, "구성안 요청에 본문");
  assert.ok(e.draft - e0.draft > 0 && e.draft - e0.draft < 300, "집필 요청엔 첨부 줄만");
  assert.ok(e.draft < e.outline);
  assert.equal(e.total, e.outline);
  assert.equal(e.files.p, peer.length, "파일 글자 수는 구성안 요청에 보내는 글");
  assert.equal(e.parts.own, e.files.u + e.files.p);
  assert.equal(sumParts(e), e.total);
});

test("④ 안 읽힌 파일(읽은 글 없음)은 0자로 세고 unread에 수만 — 「AI에 보내지 않음」이면 안 셈", () => {
  const e = load.estimateKind(inputs([...BASE, mat({ id: "x", text: null }), mat({ id: "y", text: null, aiExcluded: true }), mat({ id: "z", text: null, scope: ["SG-93"] })])).before;
  const [s91, s93] = [byId(e).get("SG-91")!, byId(e).get("SG-93")!];
  assert.equal(s91.unread, 1);
  assert.equal(s93.unread, 1);
  assert.equal(s91.files.x, undefined);
  assert.equal(s91.total, load.estimateKind(inputs(BASE)).before[0].total);
});

test("⑤ 막는 지표(blockedRows)는 바꾼 뒤 넘고 커진 것만 — 이미 넘던 지표를 줄이는 변경·같은 값·알림 등급은 안 막음", () => {
  const row = (unitId: string, before: number, after: number): SizeRow => ({ unitId, label: unitId, before, after, ratio: after / INPUT_BUDGET, level: est.sizeLevel(after) });
  const rows = [row("A", 400_000, INPUT_BUDGET + 1), row("B", INPUT_BUDGET + 9, INPUT_BUDGET + 5), row("C", INPUT_BUDGET + 5, INPUT_BUDGET + 5), row("D", 100, 450_000)];
  assert.deepEqual(est.blockedRows(rows).map((r) => r.unitId), ["A"]);
  assert.deepEqual([INPUT_BUDGET * 0.8 - 1, INPUT_BUDGET * 0.8, INPUT_BUDGET, INPUT_BUDGET + 1].map(est.sizeLevel), ["ok", "near", "near", "over"], "80%부터 알림, 상한을 넘으면(checkBudget과 같음) 막음");
});

test("⑥ 확정 원장: 확정 매칭이면 원장 몫(parts.ledgers)이 생기고 빼면 0 — 확정 아닌 매칭(auto)은 원장이 없는 것과 같음", () => {
  const none = load.estimateKind(inputs(BASE), undefined, ["SG-91"]).before[0];
  const conf = load.estimateKind(inputs(BASE, { matches: new Map([["SG-91", [{ card_id: "card-b1", eval_no: 0, status: "confirmed" }]]]), ledgerRows: [BIZ_ROW] }), undefined, ["SG-91"]).before[0];
  const auto = load.estimateKind(inputs(BASE, { matches: new Map([["SG-91", [{ card_id: "card-b1", eval_no: 0, status: "auto" }]]]), ledgerRows: [BIZ_ROW] }), undefined, ["SG-91"]).before[0];
  assert.equal(none.parts.ledgers, 0);
  assert.ok(conf.parts.ledgers > 0);
  assert.equal(conf.parts.ledgers, conf.total - none.total, "원장 몫 = 원장 0건으로 조립한 요청 글과의 차");
  assert.equal(sumParts(conf), conf.total);
  assert.equal(auto.total, none.total);
  assert.equal(auto.parts.ledgers, 0);
});

test("⑦ 절 나누기가 맞는 공통 파일은 지표마다 보내는 글자(files[id])가 다름 — 다른 지표 절을 뺀 글", () => {
  const common = ["# 동반성장 추진 총괄", "총괄 글", "# 가나다 협력 체계 구축", "가 지표 글 ".repeat(50), "# 사아자 공정 문화 확산", "사 지표 글 ".repeat(300)].join("\n");
  const e = byId(load.estimateKind(inputs([mat({ id: "c", scope: null, docType: 2, isEvidence: false, text: common })])).before);
  const [a, b] = [e.get("SG-91")!.files.c, e.get("SG-93")!.files.c];
  assert.ok(a < common.length && b < common.length, "두 지표 모두 다른 지표 절을 뺌");
  assert.ok(b - a > 1000, "SG-93은 긴 자기 절이 남음");
  assert.equal(e.get("SG-91")!.parts.common, a);
});

test("블록 어림: 원장이 큰 지표는 블록 요청(근거에 원장 글이 세 번)이 구성안보다 커 total = block — 원장이 없으면 total = max(구성안, 집필)으로 예전 등급 그대로", () => {
  const none = load.estimateKind(inputs(BASE), undefined, ["SG-91"]).before[0];
  assert.ok(none.block < none.outline, "원장 없음: 블록 요청은 구성안보다 작음");
  assert.equal(none.total, Math.max(none.outline, none.draft));
  assert.equal(none.level, est.sizeLevel(Math.max(none.outline, none.draft)));
  const lines = Array.from({ length: 400 }, (_, i) => `∙ 상담회 운영 실적 정리 ${i}회 — 참여 기업 지원 내용 ${"가나다 ".repeat(20)}`);
  const big = { ...BIZ_ROW, data: { ...(BIZ_ROW.data as object), do: { lines, monthly: [] } } };
  const conf = load.estimateKind(inputs(BASE, { matches: new Map([["SG-91", [{ card_id: "card-b1", eval_no: 0, status: "confirmed" }]]]), ledgerRows: [big] }), undefined, ["SG-91"]).before[0];
  assert.ok(conf.block > conf.outline && conf.block > conf.draft);
  assert.equal(conf.total, conf.block);
  assert.equal(conf.ratio, conf.block / INPUT_BUDGET);
  assert.ok(conf.block - none.block >= 3 * lines.join("\n").length * 0.9, "원장 글이 근거에 세 번");
  assert.ok(conf.parts.ledgers > 0);
  assert.equal(sumParts(conf), conf.total);
});

test("집필 어림: 저장된 구성안이 있으면 그 「승인된 구성안」 글(mgPlanPrompt), 없으면 PLAN_ALLOWANCE — 구성안 근거에 없던 파일은 「구성안 뒤 추가된 자료」 줄까지", () => {
  const inp = inputs(BASE);
  const part = (no: number): MgPart => ({ key: `${no}.1.0`, evalNo: no, evalTitle: `평가내용 ${no}`, themeNo: 1, themeTitle: "대주제", mark: "", title: "", story: "", why: "" });
  const parts = [part(1), part(2)];
  const pb = (label: string, at: string) => ({ kind: "bullets" as const, variant: "", label, purpose: "목적", cells: 1, materials: [], figures: [], at });
  const plan: Composition = { version: 1, message: "핵심", points: ["논점"], story: "", storyWhy: "", alternative: "", results: "", materials: [], memo: "", blocks: parts.flatMap((p) => [pb("추진내용", p.key), pb("추진성과", p.key)]), mg: { indicator: "가나다 협력 체계 구축", parts }, sources: { card: ["u"], report: ["c"], prior: [], eval: ["c", "u"] } };
  const no = load.estimateKind(inp, undefined, ["SG-91"]).before[0];
  const withPlan = load.estimateKind({ ...inp, plans: new Map([["SG-91", plan]]) }, undefined, ["SG-91"]).before[0];
  const a = load.assembleUnit(inp, inp.mats, "SG-91")!.a;
  const planText = mgPlanPrompt(a.engine.sets.draft.prompts, plan, a.mg, null, a.engine.volume?.items);
  assert.equal(withPlan.draft - no.draft, planText.length - est.PLAN_ALLOWANCE);
  assert.equal(withPlan.outline, no.outline, "구성안 요청은 저장된 구성안과 무관");
  // 구성안 뒤 새 파일(근거 자료 창에서 다 고른 셈): 첨부 + 「구성안 뒤 추가된 자료」 줄
  const added = load.estimateKind({ ...inp, plans: new Map([["SG-91", { ...plan, sources: { card: ["u"], report: [], prior: [], eval: ["u"] } }]]) }, undefined, ["SG-91"]).before[0];
  const revised = mgPlanPrompt(a.engine.sets.draft.prompts, plan, a.mg, { added: ["c.pdf"], request: "" }, a.engine.volume?.items);
  assert.equal(added.draft - withPlan.draft, revised.length - planText.length);
});

test("sizeRows: after에 든 지표마다 한 줄(바뀌지 않은 지표도), before에 없으면 0, 여유 적은 순(after 큰 순 → 지표 순), 등급·비율은 after", () => {
  const e = (unitId: string, total: number) => ({ unitId, outline: total, draft: 0, block: 0, total, parts: { fixed: total, common: 0, own: 0, ledgers: 0 }, files: {}, ratio: total / INPUT_BUDGET, level: est.sizeLevel(total), unread: 0 });
  const rows = est.sizeRows([e("SG-1", 100), e("SG-2", 200)], [e("SG-2", 200), e("SG-10", 300), e("SG-1", 300)], (id) => `이름 ${id}`);
  assert.deepEqual(rows.map((r) => [r.unitId, r.before, r.after, r.label]), [["SG-1", 100, 300, "이름 SG-1"], ["SG-10", 0, 300, "이름 SG-10"], ["SG-2", 200, 200, "이름 SG-2"]]);
  assert.equal(rows[0].ratio, 300 / INPUT_BUDGET);
});

test("읽기(readKindInputs): 행 정보는 전부, 파일 글은 셀 지표의 범위에 든 읽은 파일만(작업대 only = 그 지표 + 공통) — 가정 변경 set의 파일은 범위 밖이어도 읽음, 셈은 전부 읽은 것과 같음", async () => {
  const rows = [
    { id: "c", file_name: "c.pdf", parse_status: "parsed", parsed_chars: 9, eval_unit_id: null, unit_ids: null, eval_no: 0, doc_type: 2, is_evidence: false, scanned: false, ai_excluded: false },
    { id: "u1", file_name: "u1.pdf", parse_status: "parsed", parsed_chars: 9, eval_unit_id: "SG-91", unit_ids: null, eval_no: 0, doc_type: 1, is_evidence: true, scanned: false, ai_excluded: false },
    { id: "u3", file_name: "u3.pdf", parse_status: "parsed", parsed_chars: 9, eval_unit_id: "SG-93", unit_ids: null, eval_no: 0, doc_type: 1, is_evidence: true, scanned: false, ai_excluded: false },
    { id: "w", file_name: "w.pdf", parse_status: "pending", parsed_chars: null, eval_unit_id: "SG-91", unit_ids: null, eval_no: 0, doc_type: 1, is_evidence: true, scanned: false, ai_excluded: false },
    { id: "u5", file_name: "u5.pdf", parse_status: "parsed", parsed_chars: 9, eval_unit_id: "SG-93", unit_ids: null, eval_no: 0, doc_type: 1, is_evidence: true, scanned: false, ai_excluded: false },
  ];
  const text: Record<string, string> = { c: "공통 지침 글", u1: "지표 하나 실적 글", u3: "지표 셋 실적 글", u5: "지표 셋 다른 글" };
  const unitRows = [unit("SG-91", "가나다 협력 체계 구축"), unit("SG-93", "사아자 공정 문화 확산")].map((u) => ({ eval_unit_id: u.view.id, pages: 4, guide: "지표 지침 글", evals: EVALS, item_notes: {}, meta: {}, findings: null, sort: null, active: true, updated_by: null, updated_at: null, unit: { name: u.view.name, track: "동반성장" } }));
  const asked: Array<string[] | "all"> = [];
  const db = {
    from(table: string) {
      const q: { cols?: string; ids?: string[] } = {};
      const chain = {
        select(cols: string) {
          q.cols = cols;
          return chain;
        },
        eq: () => chain,
        order: () => chain,
        in(col: string, v: string[]) {
          if (col === "id") q.ids = v;
          return chain;
        },
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        then(res: (v: unknown) => unknown) {
          if (table === "eval_unit_settings") return Promise.resolve({ data: unitRows, error: null }).then(res);
          if (table === "eval_materials" && q.cols === "id, parsed_text") {
            asked.push(q.ids ?? "all");
            return Promise.resolve({ data: rows.filter((r) => !q.ids || q.ids.includes(r.id)).filter((r) => text[r.id]).map((r) => ({ id: r.id, parsed_text: text[r.id] })), error: null }).then(res);
          }
          if (table === "eval_materials") return Promise.resolve({ data: rows, error: null }).then(res);
          return Promise.resolve({ data: [], error: null }).then(res);
        },
      };
      return chain;
    },
    rpc: () => Promise.reject(new Error("확정 매칭이 없으면 원장 rpc를 부르지 않음")),
  } as unknown as Parameters<typeof load.loadKindEstimates>[0];
  const one = await load.loadKindEstimates(db, "동반성장", 2026, undefined, ["SG-91"]);
  assert.deepEqual(asked, [["c", "u1"]], "작업대: 공통 + 그 지표 파일 글만(안 읽힌 파일은 묻지 않음)");
  assert.equal(one.ok, true);
  assert.deepEqual(one.before.map((e) => [e.unitId, e.unread, Object.keys(e.files).sort().join(",")]), [["SG-91", 1, "c,u1"]]);
  const full = await load.loadKindEstimates(db, "동반성장", 2026);
  assert.equal(asked[1], "all", "목록(전 지표): 평가구분·연도로 한 번");
  assert.equal(full.before.find((e) => e.unitId === "SG-91")!.total, one.before[0].total, "그 지표만 읽어도 셈은 같음");
  await load.loadKindEstimates(db, "동반성장", 2026, { set: { id: "u3", scope: ["SG-91", "SG-93"] } }, ["SG-91"]);
  assert.deepEqual(asked[2], ["c", "u1", "u3"], "범위를 옮겨 들어올 파일은 범위 밖이어도 글을 읽음");
});
