// 평가구분 성과 대주제 닫기(2026-11-25 M-IMPL 2차): 성과를 맡는 대주제가 따로 있는 평가내용은 그 대주제만 닫기 관례·닫기 경고 대상 — 더미 대주제 이름만(실제 지표 글 아님)
import assert from "node:assert/strict";
import { test } from "node:test";
import { reportDraftPromptsEv, reportDraftPromptsMg, reportOutlinePromptsEv, reportOutlinePromptsMg } from "../prompts/sets.ts";
import type { Block } from "../reports/blocks.ts";
import type { Composition, PlanBlock } from "../reports/composition.ts";
import { recheckMgSection } from "../reports/mg-draft.ts";
import { isOutcomeTheme } from "../reports/mg-outcomes.ts";
import { isCloseTarget, mgClosePrompt, mgCompositionIssues, unclosedPartKeys } from "../reports/mg-outline.ts";
import type { MgCloseTheme, MgPart } from "../reports/mg-types.ts";
import type { ReportSectionSpec } from "../reports/section.ts";
import { UNIT_C } from "./fixtures/ev-dummy.ts";
import { evCloseThemes, evContext, evPrior } from "./unit-card.ts";

/** 동반성장형 대주제(사업 방식 — 사업개요 / 추진내용 및 실적 / 추진성과 / 향후계획) */
const SG_THEMES = ["사업개요", "추진내용 및 실적", "추진성과", "향후계획"];
/** 기관장평가형(문장형 대주제 — 「성과」 낱말이 들어도 성과 대주제가 아님) */
const CE_THEMES = ["이사회 중심의 비상경영체제 가동을 통한 흑자전환 성과", "국민참여와 협력을 통한 실행 중심 소통 성과", "경영목표 달성을 위한 소통체계 구축"];

const part = (evalNo: number, themeNo: number, themeTitle: string, mark: string): MgPart => ({ key: `${evalNo}.${themeNo}.${mark || "본문"}`, evalNo, evalTitle: `평가내용 ${evalNo}`, themeNo, themeTitle, mark, title: `${themeTitle} ${mark}`, story: "", why: "" });
const sgParts = (evalNo = 1) => SG_THEMES.map((t, i) => part(evalNo, i + 1, t, "가"));
/** 블록 하나씩, 라벨은 내용(닫지 않음) */
const openBlocks = (parts: MgPart[]) => parts.map((p) => ({ at: p.key, label: "추진내용", kind: "bullets", variant: "" }));

test("성과 대주제 판정(isOutcomeTheme): 「추진성과」·「주요성과」로 끝나거나 「성과」 하나 — 문장형 「…성과」·「추진내용 및 성과」·「성과지표 …」는 아님", () => {
  for (const t of ["추진성과", "동반성장 추진성과", "주요성과", " 성과 ", "추진 성과"]) assert.ok(isOutcomeTheme(t), t);
  for (const t of [...CE_THEMES, "추진내용 및 성과", "성과지표 및 성과목표 설정", "사업개요", "향후계획", "평가지표 개요"]) assert.ok(!isOutcomeTheme(t), t);
});

test("evCloseThemes·evContext: 성과 대주제가 있는 평가내용만 목록(설정 이름 그대로), 없으면 맥락에 열쇠 없음", () => {
  const sg = { ...UNIT_C, evals: [{ ...UNIT_C.evals[0], themes: SG_THEMES }, { ...UNIT_C.evals[1], themes: CE_THEMES }] };
  assert.deepEqual(evCloseThemes(sg), [{ evalNo: 1, title: "추진성과" }]);
  assert.deepEqual(evContext({ unit: sg, ledgers: [], format: {} }).closeThemes, [{ evalNo: 1, title: "추진성과" }]);
  const ce = { ...UNIT_C, evals: [{ ...UNIT_C.evals[0], themes: CE_THEMES }] };
  assert.deepEqual(evCloseThemes(ce), []);
  assert.ok(!("closeThemes" in evContext({ unit: ce, ledgers: [], format: {} })), "성과 대주제가 없으면 열쇠 없음(지금 맥락 그대로)");
});

test("닫기 점검(unclosedPartKeys): 동반성장형은 추진성과 대주제 절만 — 사업개요·추진내용·향후계획은 빼고, 성과 대주제가 없는 평가내용은 지금 규칙", () => {
  const themes: MgCloseTheme[] = [{ evalNo: 1, title: "추진성과" }];
  const parts = [...sgParts(1), ...sgParts(2)];
  const blocks = openBlocks(parts);
  assert.deepEqual(unclosedPartKeys(parts, blocks), parts.map((p) => p.key), "목록이 없으면 모든 절(예전 그대로)");
  assert.deepEqual(unclosedPartKeys(parts, blocks, false, themes), ["1.3.가", ...sgParts(2).map((p) => p.key)], "평가내용 1은 추진성과 대주제만, 평가내용 2(목록 밖)는 모두");
  assert.deepEqual(unclosedPartKeys(parts, blocks, true, themes), ["1.3.가", ...sgParts(2).map((p) => p.key)], "엄격 판정도 같은 대상");
  // 추진성과 대주제를 닫으면 평가내용 1은 경고 없음
  const closed = blocks.map((b) => (b.at === "1.3.가" ? { ...b, label: "추진성과" } : b));
  assert.deepEqual(unclosedPartKeys(parts, closed, false, themes), sgParts(2).map((p) => p.key));
  // 대주제 이름이 설정과 조금 달라도(띄어쓰기) 같은 대주제, AI가 붙인 번호와 상관없음
  assert.ok(isCloseTarget(part(1, 9, "추진 성과", "가"), themes));
  assert.ok(!isCloseTarget(part(1, 3, "향후계획", "가"), themes));
});

test("기관장평가형(성과 대주제 없음): 목록이 비어 닫기 점검이 예전과 같음", () => {
  const ce = { ...UNIT_C, evals: [{ ...UNIT_C.evals[0], themes: CE_THEMES }] };
  const parts = CE_THEMES.map((t, i) => part(1, i + 1, t, "가"));
  const blocks = openBlocks(parts);
  assert.deepEqual(unclosedPartKeys(parts, blocks, false, evCloseThemes(ce)), unclosedPartKeys(parts, blocks));
});

test("닫기 관례 글(mgClosePrompt): 성과 대주제 줄(close.themes — 집필 묶음 글), 목록 밖 평가내용이 있으면 그 뒤에 지금 줄, 목록이 없으면 경영관리·평가구분 모두 예전 글 그대로", () => {
  const draft = reportDraftPromptsEv().prompts;
  const outline = reportOutlinePromptsEv().prompts;
  const prior = evPrior({ id: "SG-91", evals: [{ ...UNIT_C.evals[0], themes: SG_THEMES }, { ...UNIT_C.evals[1], themes: ["대주제 하나"] }] });
  const base = mgClosePrompt(draft, prior, "더미 지표");
  assert.ok(base.startsWith("- 닫기 관례:") && base.includes("기본 규칙대로"));
  for (const p of [reportDraftPromptsMg().prompts, reportOutlinePromptsMg().prompts, draft, outline]) assert.equal(mgClosePrompt(p, prior, "더미 지표", { themes: [] }), mgClosePrompt(p, prior, "더미 지표"), "빈 목록은 예전 글");
  const all = mgClosePrompt(draft, prior.filter((s) => s.evalNo === 1), "더미 지표", { themes: [{ evalNo: 1, title: "추진성과" }] });
  assert.match(all, /^- 닫기 관례: 이 지표\(「더미 지표」\)는 평가내용마다 성과를 맡는 대주제가 따로 있습니다 — 평가내용 1 「추진성과」\. 성과로 닫는 것은 그 대주제뿐입니다/);
  assert.match(all, /사업개요·추진내용·향후계획 등\)는 추진성과 행 없이/);
  assert.ok(!all.includes("\n") && !all.includes("다음 줄"), "모든 평가내용에 성과 대주제가 있으면 한 줄");
  const part2 = mgClosePrompt(outline, prior, "더미 지표", { themes: [{ evalNo: 1, title: "추진성과" }], extra: draft });
  const [line, rest] = part2.split("\n");
  assert.match(line, /성과 대주제가 없는 평가내용\(2\)은 다음 줄의 닫기 관례를 따릅니다\.$/);
  assert.equal(rest, mgClosePrompt(outline, prior, "더미 지표"), "다음 줄은 구성안 묶음의 지금 글");
});

const pb = (at: string, label: string): PlanBlock => ({ at, label, kind: "bullets", variant: "", cells: 2, purpose: "목적", materials: ["m1"], figures: [] }) as unknown as PlanBlock;
const composition = (parts: MgPart[], blocks: PlanBlock[], closeThemes?: MgCloseTheme[]): Composition =>
  ({ story: "", message: "", points: [], materials: [{ id: "m1", kind: "fact", text: "재료", quote: "", when: "", source: "", found: true }], blocks, mg: { indicator: "더미 지표", parts, ...(closeThemes ? { closeThemes } : {}) } }) as unknown as Composition;

test("구성안 점검(mgCompositionIssues): 구성안 mg.closeThemes가 있으면 사업개요·향후계획 절에 「성과로 닫히지 않습니다」를 내지 않음, 없으면 예전 그대로", () => {
  const parts = sgParts(1);
  const blocks = parts.map((p) => pb(p.key, "추진내용"));
  const close = (ws: string[]) => ws.filter((w) => w.includes("성과로 닫히지"));
  assert.equal(close(mgCompositionIssues(composition(parts, blocks))).length, 4, "목록 없음 — 네 절 모두(예전)");
  const ws = close(mgCompositionIssues(composition(parts, blocks, [{ evalNo: 1, title: "추진성과" }])));
  assert.equal(ws.length, 1);
  assert.match(ws[0], /대주제 3/);
});

const blk = (label: string): Block => ({ kind: "bullets", label, title: "", variant: "", text: "", items: ["재료 사실 한 줄"], cells: [], rows: [], series: [], badge: "" });
const spec = (parts: MgPart[], closeThemes?: MgCloseTheme[]): ReportSectionSpec => ({
  version: 3,
  card: { id: "SG-91", taskNo: "SG-91", title: "더미 지표" },
  business: { no: 0, name: "더미 지표" },
  task: { no: "SG-91", title: "더미 지표", bp: false },
  sub: { mark: "", title: "더미 지표", markers: [] },
  rows: [],
  blocks: parts.map(() => blk("추진내용")),
  story: "",
  results: [],
  caption: "",
  module: 1,
  mg: { indicator: "더미 지표", parts, at: parts.map((p) => p.key), ...(closeThemes ? { closeThemes } : {}) },
});

test("다시 점검(recheckMgSection — 집필 점검·보강 뒤 점검과 같은 닫기 판정): spec.mg.closeThemes가 있으면 성과 대주제 절만 경고, 없으면 예전 그대로", () => {
  const parts = sgParts(1);
  const close = (s: ReportSectionSpec) => recheckMgSection(s, {}, "").warnings.filter((w) => w.includes("성과(「추진성과」 행·「추진실적」 열)로 닫히지"));
  const before = close(spec(parts));
  assert.equal(before.length, 1);
  for (const p of parts) assert.ok(before[0].includes(`대주제 ${p.themeNo}`), "예전은 네 절 모두");
  const after = close(spec(parts, [{ evalNo: 1, title: "추진성과" }]));
  assert.equal(after.length, 1);
  assert.match(after[0], /대주제 3/);
  assert.doesNotMatch(after[0], /대주제 1|대주제 2|대주제 4/);
});

test("CE-11형(4차 — 평가내용 1은 문장형 대주제 넷, 2~5는 「주요성과」): 평가구분은 엄격 닫기가 나오지 않고, 평가내용 1은 라벨 「…추진실적」 구분표로 대주제마다 닫으면 경고 없음, 닫기 줄은 close.themes + rest + 기본 규칙", () => {
  const e1 = ["2025년도 계량 성과지표별 목표치 달성도 개요", "계량 성과지표별 목표치 달성의 난이도 및 초과 달성 수준", "계량 성과지표별로 창출된 경영성과에 대한 외부기관의 평가", "기타 계량 성과지표별로 창출된 경영성과의 질적 우수성에 대한 자체평가"];
  const e2 = ["평가개요", "2025년도 경영실적 개요", "2025년도 경영실적 내용 및 비계량적 성과의 우수성", "주요성과"];
  const unit = { ...UNIT_C, evals: [{ ...UNIT_C.evals[0], no: 1, themes: e1 }, { ...UNIT_C.evals[0], no: 2, themes: e2 }] };
  const themes = evCloseThemes(unit);
  assert.deepEqual(themes, [{ evalNo: 2, title: "주요성과" }]);
  const prior = evPrior(unit);
  assert.ok(prior.every((s) => s.mark === ""), "골격에 절 표지가 없어 엄격 닫기(mgCloseRule strict)가 나올 수 없음");
  const parts = e1.map((t, i) => part(1, i + 1, t, "가"));
  const tables = parts.map((p) => ({ at: p.key, label: "달성도 추진실적", kind: "table", variant: "" }));
  assert.deepEqual(unclosedPartKeys(parts, tables, false, themes), [], "라벨 「…추진실적」 구분표로 닫음");
  assert.deepEqual(unclosedPartKeys(parts, openBlocks(parts), false, themes), parts.map((p) => p.key), "닫지 않으면 대주제 넷 모두(성과 대주제 없는 평가내용 — 지금 규칙)");
  const draft = reportDraftPromptsEv().prompts;
  const [line1, line2] = mgClosePrompt(draft, prior, "더미 지표", { themes }).split("\n");
  assert.match(line1, /평가내용 2 「주요성과」[\s\S]*성과 대주제가 없는 평가내용\(1\)은 다음 줄의 닫기 관례를 따릅니다/);
  assert.match(line2, /라벨에 「추진실적」이 든 구분표로 닫/);
});
