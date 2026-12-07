// 「분량 보강 다시」 순수 판정(lib/reports/mg-fill-again.ts — 2026-12-07): 막는 까닭·메뉴 보일 조건·저장본에서 갈음하는 closed·지난 보강 경고 빼기·첫 블록 시간 어림
import assert from "node:assert/strict";
import { test } from "node:test";
import { FILL_AGAIN_FIRST_MS, FILL_AGAIN_MENU, FILL_AGAIN_MSG, closedPartsOf, fillAgainBlock, fillAgainVisible, readFillAgainDraft, withoutFillWarnings } from "./mg-fill-again.ts";
import { FIX_DEADLINE_MS } from "../ai/fix-policy.ts";
import type { Composition } from "./composition.ts";
import type { ReportSectionSpec } from "./section.ts";

const block = (label: string) => ({ kind: "bullets", label, title: "", variant: "", text: "", items: ["∙ 더미 줄"], cells: [], rows: [], series: [], badge: "" });
const part = (key: string) => ({ key, evalNo: 1, evalTitle: "더미 평가내용", themeNo: 1, themeTitle: "더미 대주제", mark: "", title: "", story: "", why: "" });
const mgSpec = (labels: string[], at: string[]): ReportSectionSpec =>
  ({ version: 3, card: { id: "c", taskNo: "1-1", title: "더미" }, business: { name: "더미" }, task: { no: "1-1", title: "더미" }, sub: { mark: "", title: "", markers: [] }, rows: [], blocks: labels.map(block), results: [], caption: "", module: 1, mg: { indicator: "더미 지표", parts: [...new Set(at)].map(part), at } }) as unknown as ReportSectionSpec;
const plan = { version: 1, blocks: [], materials: [], mg: { axis: "", parts: [part("1.1")] } } as unknown as Composition;

test("fillAgainBlock: 블록 목록 초안·경영관리 엔진(spec.mg)·승인한 구성안(mg)일 때만 null — 초안 없음·주요사업·구성안 미승인은 그 까닭", () => {
  const spec = mgSpec(["추진내용"], ["1.1"]);
  assert.equal(fillAgainBlock({ spec, outline: plan, outlineStatus: "approved" }), null);
  assert.equal(fillAgainBlock({ spec: null, outline: plan, outlineStatus: "approved" }), FILL_AGAIN_MSG.noDraft);
  assert.equal(fillAgainBlock({ spec: { ...spec, blocks: [] }, outline: plan, outlineStatus: "approved" }), FILL_AGAIN_MSG.noDraft, "블록 없는 초안");
  assert.equal(fillAgainBlock({ spec: { ...spec, version: 2 } as ReportSectionSpec, outline: plan, outlineStatus: "approved" }), FILL_AGAIN_MSG.noDraft, "옛 판 초안");
  assert.equal(fillAgainBlock({ spec: { ...spec, mg: undefined }, outline: plan, outlineStatus: "approved" }), FILL_AGAIN_MSG.biz, "주요사업 초안(spec.mg 없음)");
  assert.equal(fillAgainBlock({ spec, outline: plan, outlineStatus: "draft" }), FILL_AGAIN_MSG.noOutline, "구성안을 고쳐 다시 확인 전");
  assert.equal(fillAgainBlock({ spec, outline: null, outlineStatus: "approved" }), FILL_AGAIN_MSG.noOutline);
  assert.equal(fillAgainBlock({ spec, outline: { ...plan, mg: undefined }, outlineStatus: "approved" }), FILL_AGAIN_MSG.noOutline, "주요사업 구성안");
});

test("readFillAgainDraft: 초안 행 → 보강 대상·저장 경고(글로)·승인한 구성안·버전, 행이 없거나 막히면 까닭", () => {
  const spec = mgSpec(["추진내용"], ["1.1"]);
  const r = readFillAgainDraft({ spec, warnings: ["분량: 더미", 3], updated_at: "2026-12-07T00:00:00Z", outline: plan, outline_status: "approved" });
  assert.ok(r.ok);
  assert.deepEqual(r.draft.warnings, ["분량: 더미", "3"]);
  assert.equal(r.draft.version, "2026-12-07T00:00:00Z");
  assert.deepEqual(r.draft.plan.mg, plan.mg);
  assert.deepEqual(readFillAgainDraft(null), { ok: false, message: FILL_AGAIN_MSG.noDraft });
  assert.deepEqual(readFillAgainDraft({ spec, warnings: null, updated_at: "x", outline: plan, outline_status: null }), { ok: false, message: FILL_AGAIN_MSG.noOutline });
  const noWarn = readFillAgainDraft({ spec, warnings: null, updated_at: "x", outline: plan, outline_status: "approved" });
  assert.ok(noWarn.ok && noWarn.draft.warnings.length === 0, "경고 칸이 비어도 됨");
});

test("fillAgainVisible(더보기 메뉴): 경영관리 엔진 · 초안 · 구성안 승인 · 쓰기 가능 · 잠김 아님 모두일 때만", () => {
  const on = { mg: true, hasSpec: true, outlineApproved: true, canWrite: true, locked: false };
  assert.equal(fillAgainVisible(on), true);
  for (const [k, v] of [["mg", false], ["hasSpec", false], ["outlineApproved", false], ["canWrite", false], ["locked", true]] as const) assert.equal(fillAgainVisible({ ...on, [k]: v }), false, k);
  assert.equal(FILL_AGAIN_MENU.label, "분량 보강 다시");
});

test("closedPartsOf: 「추진성과」 블록이 있는 절만(같은 절 한 번), 라벨 앞뒤 빈칸은 무시 — 추진성과 없는 절은 빠짐(구성안 추진성과를 되살릴 수 있게)", () => {
  assert.deepEqual(closedPartsOf(mgSpec(["추진내용", "추진성과", " 추진성과 ", "추진내용", "추진성과"], ["1.1", "1.1", "1.1", "1.2", "2.1"])), ["1.1", "2.1"]);
  assert.deepEqual(closedPartsOf(mgSpec(["추진내용"], ["1.1"])), []);
  assert.deepEqual(closedPartsOf({ ...mgSpec(["추진성과"], ["1.1"]), mg: undefined }), [], "절 열쇠가 없으면 없음");
});

test("withoutFillWarnings: 지난 보강 경고(「분량 보강:」·「분량 보강 실패:」)만 빼고 나머지(「분량:」 등)는 순서 그대로", () => {
  assert.deepEqual(withoutFillWarnings(["분량: 배정 대비 −40%", "분량 보강: 블록 2개…", "구성안: 승인한 짜임 …", "분량 보강 실패: 블록 1개…", "분량 맞추기: …"]), ["분량: 배정 대비 −40%", "구성안: 승인한 짜임 …", "분량 맞추기: …"]);
});

test("FILL_AGAIN_FIRST_MS: 블록 하나 실측 위쪽(44초) — 배포 기한(690초) 안에서 첫 블록을 시작함", () => {
  assert.equal(FILL_AGAIN_FIRST_MS, 44_000);
  assert.ok(FILL_AGAIN_FIRST_MS * 1.1 < FIX_DEADLINE_MS);
});
