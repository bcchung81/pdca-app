// 평가구분 지표 엔진 값(lib/evals/engine.ts) 시험 — 상한(P3)·1쪽 최소 짜임(§4.8)·평가내용별 분량 대조(B19①)·한 쪽 높이 환산, -ev 묶음으로 채운 분량 글.
// 더미 지표·더미 글만 씁니다(기관 자료 없음).

import assert from "node:assert/strict";
import { test } from "node:test";
import { reportDraftPromptsEv, reportOutlinePromptsEv, reportOutlinePromptsMg } from "../prompts/sets.ts";
import type { Block } from "../reports/blocks.ts";
import { mgSpecHeight } from "../reports/business-layout.ts";
import { type Composition, planBlockCap } from "../reports/composition.ts";
import { PAGE_MM } from "../reports/fit.ts";
import { type MgDraftContext, headOnly, mgPlanPrompt, mgVolumePrompt, recheckMgSection } from "../reports/mg-draft.ts";
import { MG_LIMITS } from "../reports/mg-outline.ts";
import type { MgPart } from "../reports/mg-types.ts";
import type { ReportSectionSpec } from "../reports/section.ts";
import { warningLevel } from "../reports/warning-levels.ts";
import type { BlockOutput } from "../reports/blocks.ts";
import { type MgFillInput, acceptFill, mgFillReasons, pickFillTargets } from "../reports/mg-fill.ts";
import { EV_MIN_PAGES, evEqPages, evFillVolume, evItemVolumeWarnings, evLimits, evMinShape, evMinTableWarnings, evPageMm, evTitleTimingWarnings } from "./engine.ts";
import { evYearSources } from "./known.ts";
import { volumeScale } from "./page-format.ts";

const part = (evalNo: number, themeNo: number): MgPart => ({ key: `${evalNo}.${themeNo}.0`, evalNo, evalTitle: `평가내용 ${evalNo}`, themeNo, themeTitle: `대주제 ${themeNo}`, mark: "", title: "", story: "", why: "" });
const bullets = (n: number): Block => ({ kind: "bullets", label: "추진내용", title: "", variant: "", text: "", items: Array.from({ length: n }, (_, i) => `더미 실적 줄 ${i + 1} — 현장 의견을 모아 운영 방식을 바꾸고 참여 범위를 넓힘`), cells: [], rows: [], series: [], badge: "" });

/** 평가내용 1(대주제 2개·블록 줄 많음)·2(대주제 1개·블록 짧음) 초안 */
function draft(): ReportSectionSpec {
  const parts = [part(1, 1), part(1, 2), part(2, 1)];
  const blocks = [bullets(8), bullets(8), bullets(1)];
  return { ...headOnly(parts), blocks, mg: { indicator: "더미 지표", parts, at: parts.map((p) => p.key) } };
}
const only = (s: ReportSectionSpec, no: number): ReportSectionSpec => {
  const keep = s.mg!.at.map((k, i) => [k, i] as const).filter(([k]) => k.startsWith(`${no}.`));
  return { ...s, blocks: keep.map(([, i]) => s.blocks![i]), mg: { ...s.mg!, parts: s.mg!.parts.filter((p) => p.evalNo === no), at: keep.map(([k]) => k) } };
};

test("상한(P3): 절 = max(8, 평가내용 × 대주제), 블록 = max(32, 절 × 3) — 작은 지표는 경영관리 상한 그대로", () => {
  assert.deepEqual(evLimits(4, 4), { parts: 16, blocks: 48 }, "평가내용 4 × 대주제 4");
  assert.deepEqual(evLimits(3, 4), { parts: 12, blocks: 36 });
  assert.deepEqual(evLimits(1, 4), { parts: MG_LIMITS.parts, blocks: MG_LIMITS.blocks });
  assert.deepEqual(evLimits(0, 0), { parts: MG_LIMITS.parts, blocks: MG_LIMITS.blocks });
  // 환산 쪽을 주면 분량 안내(planBlockCap)보다 작지 않음, 안 주면 예전 값
  assert.ok(evLimits(3, 4, 12).blocks >= planBlockCap(12), "CE-1 12쪽");
  assert.deepEqual(evLimits(3, 4, 0), evLimits(3, 4));
  assert.equal(evEqPages(12), 12);
  assert.equal(evEqPages(6, PAGE_MM.height / 2), 3);
});

test("1쪽 최소 짜임(§4.8): 할당 1쪽 이하 + 대주제 수를 알 때만 — 대주제 본문 수 = 절 수, 블록 대주제마다 1개, 시각 블록 1개 이하, 보강 1라운드. 그 밖은 null(지금 식)", () => {
  assert.equal(EV_MIN_PAGES, 1);
  assert.deepEqual(evMinShape(1, 4), { themes: 4, blocks: 4, visualMax: 1, fillRounds: 1 });
  assert.deepEqual(evMinShape(0.5, 3), { themes: 3, blocks: 3, visualMax: 1, fillRounds: 1 });
  for (const [pages, themes] of [[1.5, 4], [2, 4], [0, 4], [1, 0], [Number.NaN, 4]]) assert.equal(evMinShape(pages, themes), null, `${pages}쪽·대주제 ${themes}`);
});

test("한 쪽 높이 환산: 판형이 없거나 환산 1이면 undefined(열쇠 없음), 있으면 255mm × volumeScale 반올림", () => {
  assert.equal(evPageMm({}), undefined);
  assert.equal(evPageMm({ volumeScale: 1 }), undefined);
  assert.equal(evPageMm({ volumeScale: 0.5 }), Math.round(PAGE_MM.height * 0.5));
  const a4 = { paper: { name: "A4", widthMm: 210, heightMm: 297 }, body: { pt: 15, lineSpacingPct: 160 } };
  assert.equal(evPageMm(a4), Math.round(PAGE_MM.height * volumeScale(a4)));
  assert.ok(evPageMm(a4)! < PAGE_MM.height, "A4·15pt 한 쪽은 화면 판면보다 글이 적게 듦");
});

test("평가내용별 분량 대조(B19①): 「규정」은 넘는 즉시 「규정 분량 초과(어림)」(막힘), 그 밖은 ±25% 밖일 때 「분량」 — 쪽 없음·절 없는 평가내용은 대조 안 함", () => {
  const s = draft();
  const mm1 = mgSpecHeight(only(s, 1));
  const mm2 = mgSpecHeight(only(s, 2));
  const page = PAGE_MM.height;
  const tight = [{ no: 1, title: "더미 평가내용 가", pages: (mm1 / page) * 0.9 }, { no: 2, title: "더미 평가내용 나", pages: (mm2 / page) * 1.01 }];
  const reg = evItemVolumeWarnings(s, tight, "규정");
  assert.equal(reg.length, 1, JSON.stringify(reg));
  assert.match(reg[0], /^규정 분량 초과\(어림\): 평가내용 1\(더미 평가내용 가\) 어림 \d+mm\(약 [\d.]+쪽\) — 규정 [\d.]+쪽 대비 \+11% — /);
  assert.equal(warningLevel(reg[0]), "block");
  assert.deepEqual(evItemVolumeWarnings(s, tight, "전년 기준"), [], "규정이 아니면 ±25% 안은 경고 없음");
  const far = [{ no: 1, title: "가", pages: (mm1 / page) * 0.7 }, { no: 2, title: "나", pages: (mm2 / page) * 1.5 }];
  const prior = evItemVolumeWarnings(s, far, "내부 배정");
  assert.equal(prior.length, 2);
  assert.match(prior[0], /^분량: 평가내용 1\(가\) .*대비 \+43% — /);
  assert.equal(warningLevel(prior[0]), "block", "많음은 막힘");
  assert.match(prior[1], /^분량: 평가내용 2\(나\) .*대비 -33% — /);
  assert.equal(warningLevel(prior[1]), "info", "적음은 참고");
  assert.deepEqual(evItemVolumeWarnings(s, [{ no: 1, title: "가", pages: null }, { no: 3, title: "없는 평가내용", pages: 0.1 }], "규정"), [], "쪽 없음·초안에 없는 평가내용");
  const fits = [{ no: 1, title: "가", pages: (mm1 / page) * 1.1 }];
  assert.deepEqual(evItemVolumeWarnings(s, fits, "규정"), []);
  assert.equal(evItemVolumeWarnings(s, fits, "규정", page / 2).length, 1, "한 쪽 높이가 반이면 같은 쪽 수로 넘침");
  assert.equal(evItemVolumeWarnings({ ...s, mg: { ...s.mg!, pageMm: page / 2 } }, fits, "규정").length, 1, "spec.mg.pageMm도 같음");
});

test("-ev 묶음 분량 글: 구성안은 평가내용별 쪽 줄·넓힌 절 상한, 1쪽 이하는 최소 짜임(절 = 대주제 수·블록 수 감·volume.min 줄), 집필은 평가내용별 쪽 줄 — 자리표시가 남지 않음", () => {
  const op = reportOutlinePromptsEv().prompts;
  const dp = reportDraftPromptsEv().prompts;
  const items = [1, 2, 3, 4].map((no) => ({ no, title: `더미 사업 ${no}`, pages: 2 }));
  const v = mgVolumePrompt(op, 8, { pageMm: 117, limits: evLimits(4, 4), items, extra: dp });
  assert.doesNotMatch(v, /\{\{\w+\}\}/);
  assert.match(v, /이 지표에 배정된 8쪽/);
  assert.match(v, /약 936mm/, "8쪽 × 117mm");
  assert.match(v, /평가내용 3\. 더미 사업 3: 2쪽\(약 234mm\)/);
  // 블록·절 수 감은 환산 쪽(8쪽 × 117mm ÷ 255mm ≈ 3.7쪽 — 2026-11-24 G1): 절 7~12개·블록 22개
  assert.deepEqual([...v.matchAll(/절 (\d+)개 → /g)].map((m) => Number(m[1])), [7, 8, 9, 10, 11, 12], "환산 쪽의 쪽당 2~3절");
  assert.match(v, /블록은 모두 22개 안팎/, "planBlockCap(환산 쪽) — 배정 8쪽의 48개가 아님");
  assert.deepEqual([...mgVolumePrompt(op, 20, { pageMm: 117, limits: evLimits(4, 4) }).matchAll(/절 (\d+)개 → /g)].map((m) => Number(m[1])), [16], "쪽당 2~3절을 넓힌 상한(16)에서 자름");
  assert.deepEqual([...mgVolumePrompt(op, 20, { pageMm: 117 }).matchAll(/절 (\d+)개 → /g)].map((m) => Number(m[1])), [8], "상한을 안 주면 8");
  const min = mgVolumePrompt(op, 1, { pageMm: 117, min: evMinShape(1, 4)!, extra: dp });
  assert.doesNotMatch(min, /\{\{\w+\}\}/);
  assert.deepEqual([...min.matchAll(/절 (\d+)개 → /g)].map((m) => Number(m[1])), [4], "대주제 본문 4개");
  assert.match(min, /블록은 모두 4개 안팎/);
  assert.match(min, /최소 짜임\(배정 1쪽 이하\): 평가내용을 대주제 본문 4개로만/);
  // 최소 짜임 높이(2026-11-24 G1 — SG-9 1쪽 112mm 중 머리 약 39mm): 절당 분량은 머리를 뺀 값이고, 그것이 대주제 블록 하나의 높이 상한이라고 알림(「불릿 2~3줄」 고정 글보다 앞섬)
  const m112 = mgVolumePrompt(op, 1, { pageMm: 112, min: evMinShape(1, 4)!, extra: dp });
  const per = Number(/절 4개 → 블록 영역 약 (\d+)mm, 절당 약 (\d+)mm/.exec(m112)?.[2]);
  assert.equal(per, Math.round(Math.round(112 - mgSpecHeight(headOnly([1, 2, 3, 4].map((t) => part(1, t))))) / 4), "절당 = (112mm − 평가내용 상자·대주제 띠 4개) ÷ 4");
  assert.ok(per < 20, "3줄 불릿(약 20mm) 넷은 들지 않음");
  assert.match(m112, /최소 짜임이면 위 절당 분량\(머리를 이미 뺀 높이\)이 대주제 블록 하나의 높이 상한/);
  assert.ok(m112.indexOf("최소 짜임(배정") < m112.indexOf("최소 짜임이면 위 절당"), "volume.min 줄 뒤에");
  const parts = [part(1, 1), part(2, 1)];
  const plan = { version: 1, message: "", points: [], story: "", storyWhy: "", alternative: "", results: "", resultShape: "bullets", materials: [], memo: "", blocks: parts.map((p) => ({ kind: "bullets", variant: "", label: "추진내용", purpose: "p", cells: 1, materials: [], figures: [], at: p.key })), mg: { indicator: "더미 지표", parts } } as Composition;
  const ctx: MgDraftContext = { unit: "SG-9", indicator: "더미 지표", taskNo: "", markers: [], prior: [], evals: [1, 2], pages: 4, pageMm: 117 };
  const text = mgPlanPrompt(dp, plan, ctx, null, items.slice(0, 2));
  assert.doesNotMatch(text, /\{\{\w+\}\}/);
  assert.match(text, /이 지표에 배정된 4쪽\(앱이 화면 양식 높이로 환산한 약 468mm — 쪽 근거는 아래 줄\)/);
  assert.match(text, /쪽 근거: 4쪽은 평가구분 작성 기준의 규정 쪽수라/);
  assert.match(text, /평가내용 2\. 더미 사업 2: 2쪽\(약 234mm\)/);
  assert.doesNotMatch(mgPlanPrompt(dp, plan, ctx), /평가내용별 쪽 목표\(규정/, "목록을 안 주면 평가내용별 줄 없음");
});

test("보강 목표(evFillVolume — 2026-11-24 SG-3 결함): 절이 선 평가내용 쪽만 셈 · 규정을 넘은 평가내용은 hold(고르기·받기에서 안 보탬) · 쪽이 없으면 null(지금 셈)", () => {
  // 블록마다 글이 다름(같은 글이면 반복 문장 사유·받기의 새 반복 판정이 끼어듦)
  const lines = (n: number, f: (c: string) => string) => Array.from({ length: n }, (_, i) => f("가나다라마바사아"[i]));
  const s0 = draft();
  const blocks = [
    { ...bullets(0), items: lines(8, (c) => `${c} 과제 — 협력기업 간담회를 열어 애로를 듣고 제도 개선안을 만듦`) },
    { ...bullets(0), items: lines(8, (c) => `${c} 지원 — 판로 상담회를 운영해 납품 기회를 넓히고 후속 계약을 이어감`) },
    { ...bullets(0), items: ["기금 출연으로 창업기업 실증을 돕고 시제품 검증 기간을 줄임"] },
  ];
  const s: ReportSectionSpec = { ...s0, blocks, mg: { ...s0.mg!, pages: 8 } };
  const page = PAGE_MM.height;
  const h = mgSpecHeight(s);
  const mm1 = mgSpecHeight(only(s, 1));
  const mm2 = mgSpecHeight(only(s, 2));
  // 평가내용 1은 규정을 넘고(0.8배), 2는 모자라고(2배), 3·4는 「자료 필요」로 절이 없음(배정 8쪽 중 4쪽)
  const items = [
    { no: 1, title: "가", pages: (mm1 / page) * 0.8 },
    { no: 2, title: "나", pages: (mm2 / page) * 2 },
    { no: 3, title: "다", pages: 2 },
    { no: 4, title: "라", pages: 2 },
  ];
  const v = evFillVolume(items, "규정")(s)!;
  assert.deepEqual(v.hold, ["1.1.0", "1.2.0"], "규정을 넘은 평가내용 1의 절");
  assert.equal(v.target, Math.round(h + mm2), "목표 = 지금 어림 + 평가내용 2의 모자람(배정 − 어림) — 절 없는 3·4의 몫은 안 셈");
  assert.ok(v.target! < 8 * page);
  const card = { outcome: { quantitative: [], qualitative: [] }, do: { lines: [], monthly: [] }, kpi: { rows: [] } };
  assert.equal(mgFillReasons(s, card).target, Math.round(8 * page), "분량 함수가 없으면 배정 쪽 전체(카드 경로 그대로)");
  assert.ok(!("hold" in mgFillReasons(s, card)), "카드 경로 사유에는 hold 열쇠가 없음");
  const vol = evFillVolume(items, "규정");
  const r = mgFillReasons(s, card, undefined, [], vol);
  assert.equal(r.target, v.target);
  assert.deepEqual(r.hold, v.hold);
  const ts = pickFillTargets(s, r);
  assert.ok((ts.find((t) => t.index === 2)?.share ?? 0) > 0, "평가내용 2 블록이 늘릴 몫을 받음");
  assert.ok(ts.every((t) => t.index === 2), "평가내용 1 블록은 고르지 않음(늘릴 몫 없음)");
  // 받기: hold 절 블록이 늘면 거절, 다른 평가내용은 받음
  const grow = (i: number): BlockOutput => ({ ...s.blocks![i], items: s.blocks![i].items.map((t, k) => (k === 0 ? `${t}, 이어서 지역 거점별 설명회로 참여 문턱을 낮춤` : t)), evidence: "", figures: [] }) as BlockOutput;
  const input: MgFillInput = { card, known: "", quoteOnly: "", year: 2026, today: "2026-11-24", volume: vol };
  const held = acceptFill(s, 0, grow(0), input, () => true, r.target);
  assert.deepEqual(held, { ok: false, reason: "배정 분량을 이미 채운 평가내용이라 늘리지 않음" });
  assert.equal(acceptFill(s, 2, grow(2), input, () => true, r.target).ok, true);
  assert.equal(acceptFill(s, 0, grow(0), { ...input, volume: undefined }, () => true, Math.round(8 * page)).ok, true, "분량 함수가 없으면 지금 받기 그대로");
  // 규정이 아니면 넘은 만큼이 목표를 줄이고(목표 셈 예전 그대로), 이미 배정을 채운 평가내용 1의 절은 hold(2026-11-25 C2 r2 — 넘친 평가내용을 더 늘리지 않음)
  const soft = evFillVolume(items, "내부 배정")(s)!;
  assert.deepEqual(soft.hold, ["1.1.0", "1.2.0"]);
  assert.equal(soft.target, Math.round(h + (items[0].pages * page - mm1) + mm2));
  const rs = mgFillReasons(s, card, undefined, [], evFillVolume(items, "내부 배정"));
  assert.ok(pickFillTargets(s, rs).every((t) => t.index === 2), "넘친 평가내용 1 블록은 고르지 않음 — 모자란 평가내용 2 블록만");
  // 배정 안인 평가내용은 hold 아님
  assert.deepEqual(evFillVolume(items.map((it) => ({ ...it, pages: (it.pages ?? 0) * 3 })), "내부 배정")(s)!.hold, []);
  // 절이 선 평가내용이 모두 규정을 넘으면 목표 = 지금 어림(분량 부족 아님)
  const allOver = [{ ...items[0] }, { ...items[1], pages: (mm2 / page) * 0.5 }];
  const ro = mgFillReasons(s, card, undefined, [], evFillVolume(allOver, "규정"));
  assert.equal(ro.target, Math.round(h));
  assert.equal(ro.short, false);
  assert.ok(pickFillTargets(s, ro).every((t) => t.why !== "short" && t.share === 0));
  // 쪽 있는 평가내용이 없거나 그 평가내용에 절이 없으면 null(지금 셈)
  assert.equal(evFillVolume([], "규정")(s), null);
  assert.equal(evFillVolume([items[2], items[3]], "규정")(s), null);
  assert.equal(mgFillReasons(s, card, undefined, [], evFillVolume([], "규정")).target, Math.round(8 * page));
});

test("보강 평가내용별 부족(evFillVolume lack — 2026-11-25 CE-5 a8): 전체는 찼는데 −25% 밖으로 모자란 평가내용만 절 열쇠마다 (배정 − 어림) ÷ 절 수 — 규정 근거·hold·쪽 없음·절 없음·쪽 있는 평가내용 하나·−25% 안이면 열쇠 없음", () => {
  const s0 = draft();
  const page = PAGE_MM.height;
  const mm1 = mgSpecHeight(only(s0, 1));
  const mm2 = mgSpecHeight(only(s0, 2));
  const items = (a: number, b: number) => [{ no: 1, title: "가", pages: (mm1 / page) * a }, { no: 2, title: "나", pages: (mm2 / page) * b }];
  // 평가내용 1(절 2개)이 −29%, 2가 넘쳐 전체는 참
  const under = items(1 / 0.71, 0.5);
  const v = evFillVolume(under, "전년 기준")(s0)!;
  const per = Math.round((mm1 / 0.71 - mm1) / 2);
  assert.deepEqual(v.lack, { "1.1.0": per, "1.2.0": per }, "모자란 평가내용 1의 두 절에 고르게 — 2의 절은 없음");
  assert.deepEqual(v.hold, ["2.1.0"]);
  assert.deepEqual(v.over, ["2.1.0"], "배정의 125%를 넘은 평가내용");
  const card = { outcome: { quantitative: [], qualitative: [] }, do: { lines: [], monthly: [] }, kpi: { rows: [] } };
  assert.deepEqual(mgFillReasons(s0, card, undefined, [], evFillVolume(under, "전년 기준")).lack, v.lack);
  // 절 하나인 평가내용 2가 모자라면 그 절 하나에 전부
  assert.deepEqual(evFillVolume(items(0.95, 2), "내부 배정")(s0)!.lack, { "2.1.0": Math.round(mm2) });
  // 열쇠 없음: −25% 안 · 규정 근거 · 쪽 없음 · 쪽 있는 평가내용이 하나(절이 선 것이 하나인 것도) · 배정을 채움(hold)
  assert.ok(!("lack" in evFillVolume(items(1 / 0.91, 0.9), "전년 기준")(s0)!), "−9%(배정 × MG_FILL.low 0.9 이상)");
  const ruled = Math.round(((mm1 / 0.71) * 0.95 - mm1) / 2);
  assert.deepEqual(evFillVolume(under, "규정")(s0)!.lack, { "1.1.0": ruled, "1.2.0": ruled }, "규정도 모자람을 봄(2026-12-11 EC#2) — 몫은 배정의 95%까지(FX P1)");
  assert.ok(!("lack" in evFillVolume([{ ...under[0], pages: null }, under[1]], "전년 기준")(s0)!), "모자란 평가내용에 쪽이 없음");
  assert.ok(!("lack" in evFillVolume([under[0]], "전년 기준")(s0)!), "쪽 있는 평가내용이 하나 — 전체 판정과 같은 셈");
  assert.ok(!("lack" in evFillVolume([under[0], { no: 3, title: "절 없음", pages: 3 }], "전년 기준")(s0)!), "절이 선 평가내용이 하나 — 절 없는 3도 열쇠에 없음");
  assert.deepEqual(Object.keys(evFillVolume([...under, { no: 3, title: "절 없음", pages: 3 }], "전년 기준")(s0)!.lack!), ["1.1.0", "1.2.0"]);
  const ok = evFillVolume(items(1, 1), "전년 기준")(s0)!;
  assert.ok(!("lack" in ok) && !("over" in ok), "배정과 맞으면 열쇠 없음");
  // 한 쪽 높이(pageMm) 환산도 같은 셈
  assert.deepEqual(evFillVolume(under.map((x) => ({ ...x, pages: x.pages * 2 })), "전년 기준", page / 2)(s0)!.lack, v.lack);
});

test("전체 분량 경고(2026-11-24 SG-3 결함): 평가구분 지표는 보강 목표와 같은 셈(evFillVolume — 절이 선 평가내용만)과 견줌 — 절 없는 평가내용 몫으로 「보태 주세요」를 내지 않음, 분량 함수가 없으면 배정 쪽 전체(카드 경로 그대로)", () => {
  const s0 = draft();
  const s: ReportSectionSpec = { ...s0, mg: { ...s0.mg!, pages: 8 } };
  const page = PAGE_MM.height;
  const mm1 = mgSpecHeight(only(s, 1));
  const mm2 = mgSpecHeight(only(s, 2));
  // 평가내용 1·2는 배정과 맞고, 3·4(4쪽)는 「자료 필요」로 절이 없음
  const items = [
    { no: 1, title: "가", pages: mm1 / page },
    { no: 2, title: "나", pages: mm2 / page },
    { no: 3, title: "다", pages: 2 },
    { no: 4, title: "라", pages: 2 },
  ];
  const card = { outcome: { quantitative: [], qualitative: [] }, do: { lines: [], monthly: [] }, kpi: { rows: [] } };
  const vol = (w: string[]) => w.filter((x) => x.startsWith("분량:"));
  const whole = vol(recheckMgSection(s, card).warnings);
  assert.equal(whole.length, 1);
  assert.match(whole[0], /배정 8쪽\(작성분량 기준\) 대비 -\d+% — 근거가 있으면 블록·칸을 보태 주세요/, "분량 함수가 없으면 지금 글");
  assert.deepEqual(vol(recheckMgSection(s, card, "", undefined, undefined, { volume: evFillVolume(items, "규정") }).warnings), [], "절이 선 평가내용 몫과 맞으면 경고 없음");
  assert.deepEqual(evItemVolumeWarnings(s, items, "규정"), [], "평가내용별 경고와도 부딪히지 않음");
  // 절이 선 평가내용 몫을 넘으면(규정 아님) 그 몫 대비로 알림
  const half = items.map((x) => (x.no <= 2 ? { ...x, pages: x.pages / 2 } : x));
  const over = vol(recheckMgSection(s, card, "", undefined, undefined, { volume: evFillVolume(half, "내부 배정") }).warnings);
  assert.equal(over.length, 1);
  assert.match(over[0], /^분량: 어림 \d+mm\(약 [\d.]+쪽\) — 자료가 있는 평가내용 몫 약 [\d.]+쪽 대비 \+\d+% — 블록·칸 글을 줄이거나/);
  assert.equal(warningLevel(over[0]), "block", "많음은 지금과 같은 등급");
  // 쪽 있는 평가내용이 없으면(분량 함수가 null) 지금 글 그대로
  assert.deepEqual(vol(recheckMgSection(s, card, "", undefined, undefined, { volume: evFillVolume([], "규정") }).warnings), whole);
});

test("-ev 구성안 글(2026-11-24 G1): 평가내용마다 설정의 대주제를 빠짐없이 세우고 더하지 않으며, 재료가 없으면 그 대주제를 「자료 필요」로 둠 — 경영관리 구성안 글에는 없음", () => {
  const ev = reportOutlinePromptsEv().prompts;
  const sys = ev.system.system;
  assert.match(sys, /설정\(전년 대주제·착안사항\)의 대주제를 빠짐없이 모두 세우고 설정에 없는 대주제를 더하지 않습니다/);
  assert.match(sys, /재료가 없는 대주제도 빼지 않고 대주제 본문\(mark 빈 글\) 하나로 두어 재료를 need\(「자료 필요」\)로/);
  assert.match(ev.request["items.tail"], /설정\(전년 대주제·착안사항\)의 대주제를 빠짐없이 세우고, 더하지 않습니다/);
  const mg = reportOutlinePromptsMg().prompts;
  assert.doesNotMatch(mg.system.system + mg.request["items.tail"], /대주제를 빠짐없이/);
});

test("-ev 구성안 글(2026-11-25 사용자 결정): 재료 있는 평가내용은 올해 실적이 없어도 「자료 필요」로 비우지 않고 최근 근거·올해 계획으로 절을 세움 — 예전 「억지로 절을 세우지 않습니다」는 평가구분에 없고 경영관리에는 그대로", () => {
  const ev = reportOutlinePromptsEv().prompts;
  assert.match(ev.request["items.tail"], /재료가 있는 항목은 「자료 필요」로 비우지 않습니다 — 올해 실적이 아직 없어도 절을 세웁니다/);
  assert.match(ev.request["items.tail"], /가장 최근 근거\(전년 실적·진단 — 시점을 붙임\)와 올해 계획\(「계획」·「예정」으로 밝힘\)/);
  assert.match(ev.request["items.tail"], /그 한 칸만 【확인: …】로 둡니다/);
  assert.match(ev.system.system, /재료가 있는 평가내용은 올해 실적이 아직 없어도 「자료 필요」로 비우지 않고/);
  for (const t of [ev.request["items.tail"], ev.system.system]) assert.doesNotMatch(t, /억지로 절을|올해 실적이 없는 평가내용에 계획·필요한 자료만으로 절을 세우기/);
  const mg = reportOutlinePromptsMg().prompts;
  assert.match(mg.request["items.tail"], /실적이 없는 항목에 억지로 절을 세우지 않습니다/);
  assert.doesNotMatch(mg.system.system + mg.request["items.tail"], /「자료 필요」로 비우지 않/);
});

test("구성안 분량 안내(2026-11-24 표본 SG-3): 재료 없는 평가내용(need)의 쪽은 쪽·높이·블록 수·절 수에서 빠지고 그 줄도 없음 — 재료 있는 평가내용만 준 글과 같음", () => {
  const op = reportOutlinePromptsEv().prompts;
  const dp = reportDraftPromptsEv().prompts;
  const all = [1, 2, 3, 4].map((no) => ({ no, title: `더미 사업 ${no}`, pages: 2 }));
  const items = all.map((x) => (x.no > 2 ? { ...x, need: true } : x));
  const opts = { pageMm: 112, limits: evLimits(4, 4), extra: dp };
  const v = mgVolumePrompt(op, 8, { ...opts, items });
  assert.equal(v, mgVolumePrompt(op, 4, { ...opts, items: all.slice(0, 2) }), "8쪽 중 재료 있는 4쪽 기준");
  assert.match(v, /이 지표에 배정된 4쪽/);
  assert.match(v, /약 448mm/, "4쪽 × 112mm");
  assert.doesNotMatch(v, /평가내용 [34]\. 더미 사업/);
  const blocks = (s: string) => Number(/블록은 모두 (\d+)개 안팎/.exec(s)?.[1]);
  assert.equal(blocks(v), planBlockCap((4 * 112) / PAGE_MM.height), "블록 수 감 = 환산 쪽(4쪽 × 112mm ÷ 255mm)");
  assert.ok(blocks(v) < blocks(mgVolumePrompt(op, 8, { ...opts, items: all })), "8쪽 기준보다 적음");
  // 빼는 쪽이 배정을 다 덮으면(남는 쪽 0 이하) 배정 쪽 그대로
  assert.match(mgVolumePrompt(op, 4, { ...opts, items: all.map((x) => ({ ...x, need: true })) }), /이 지표에 배정된 4쪽/);
});

test("집필 분량 글(SG-3 같은 결함): 구성안에 절이 없는 평가내용의 쪽은 분량 목표·블록 영역·평가내용별 줄에서 빠짐 — 모든 평가내용에 절이 있거나 목록이 없으면 지금 글", () => {
  const dp = reportDraftPromptsEv().prompts;
  const items = [1, 2, 3, 4].map((no) => ({ no, title: `더미 사업 ${no}`, pages: 2 }));
  const parts = [part(1, 1), part(2, 1)];
  const plan = { version: 1, message: "", points: [], story: "", storyWhy: "", alternative: "", results: "", resultShape: "bullets", materials: [], memo: "", blocks: parts.map((p) => ({ kind: "bullets", variant: "", label: "추진내용", purpose: "p", cells: 1, materials: [], figures: [], at: p.key })), mg: { indicator: "더미 지표", parts } } as Composition;
  const ctx: MgDraftContext = { unit: "SG-3", indicator: "더미 지표", taskNo: "", markers: [], prior: [], evals: [1, 2, 3, 4], pages: 8, pageMm: 112 };
  const text = mgPlanPrompt(dp, plan, ctx, null, items);
  assert.equal(text, mgPlanPrompt(dp, plan, { ...ctx, pages: 4 }, null, items.slice(0, 2)));
  assert.match(text, /이 지표에 배정된 4쪽\(앱이 화면 양식 높이로 환산한 약 448mm — 쪽 근거는 아래 줄\)/);
  assert.doesNotMatch(text, /평가내용 3\. 더미 사업 3/);
  assert.match(mgPlanPrompt(dp, plan, ctx), /이 지표에 배정된 8쪽/, "목록을 안 주면(경영관리 카드) 배정 쪽 그대로");
});

/** 추진실적 열 표(table:result) 블록 — heads가 있으면 「구분 | 추진내용 | 추진실적」 3열 */
const resultTable = (rows: Array<{ head: string; body: string; note: string }>): Block => ({ ...bullets(0), kind: "table", variant: "result", label: "추진내용", items: [], cells: rows.map((r) => ({ head: r.head, tag: "", bullets: [r.body], note: r.note })) });
const minSpec = (b: Block): ReportSectionSpec => {
  const parts = [part(1, 1)];
  return { ...headOnly(parts), blocks: [b], mg: { indicator: "더미 지표", parts, at: [parts[0].key], pages: 1 } };
};

test("최소 짜임 표(2026-11-24 표본 SG-9): 표가 2열을 넘거나 칸 글이 한 줄 폭을 넘으면 경고(참고) — 2열·한 줄 칸이면 없음, 표가 아닌 블록은 안 봄", () => {
  const long = "더미 협력사 간담회를 열어 현장 애로를 듣고 전산실 케이블 정리 등 개선조치를 이어가며 참여 범위를 넓힘";
  const w = evMinTableWarnings(minSpec(resultTable([{ head: "간담회", body: long, note: "더미 기사로 대여 서비스와 이용 정보를 소개" }, { head: "안전", body: "체험훈련 시행", note: "3회" }])));
  assert.equal(w.length, 1);
  assert.match(w[0], /^최소 짜임 표: \[추진내용\] 표가 3열이고 칸 글 2칸이 한 줄 폭을 넘습니다\(가장 긴 칸 \d+줄\) — 1쪽 이하 지표는 표를 2열까지/);
  assert.equal(warningLevel(w[0]), "info");
  // 행 머리 없는 추진실적 열 표(「추진내용 | 추진실적」 2열)·짧은 칸 → 없음
  assert.deepEqual(evMinTableWarnings(minSpec(resultTable([{ head: "", body: "간담회 2회 운영", note: "3개사" }]))), []);
  // 2열이지만 칸 글이 길면 칸 글만
  const two = evMinTableWarnings(minSpec(resultTable([{ head: "", body: long, note: "3개사" }])));
  assert.equal(two.length, 1);
  assert.doesNotMatch(two[0], /열 ·|표가 \d열/);
  // 수치 표(행 머리 + 값 열 2개 = 3열)
  const grid: Block = { ...bullets(0), kind: "table", variant: "", label: "성과", items: ["구분", "’25년", "’26년"], cells: [{ head: "참여 기업", tag: "", bullets: ["15개사", "18개사"], note: "" }] };
  assert.match(evMinTableWarnings(minSpec(grid))[0], /표가 3열/);
  assert.deepEqual(evMinTableWarnings(minSpec(bullets(3))), [], "불릿 블록은 안 봄");
});

test("전체 분량 경고 중복(2026-11-24 표본 SG-9): 쪽 있는 평가내용이 하나뿐이고 그 평가내용별 경고가 나면 전체 경고를 빼고 평가내용별만 — 보강 목표는 그대로, 평가내용별 경고가 없으면 전체 경고 남음", () => {
  const s0 = only(draft(), 1);
  const s: ReportSectionSpec = { ...s0, mg: { ...s0.mg!, pages: 1 } };
  const page = PAGE_MM.height;
  const mm = mgSpecHeight(s);
  const card = { outcome: { quantitative: [], qualitative: [] }, do: { lines: [], monthly: [] }, kpi: { rows: [] } };
  const vol = (w: string[]) => w.filter((x) => x.startsWith("분량:"));
  const one = [{ no: 1, title: "가", pages: (mm / page) * 0.6 }];
  const f = evFillVolume(one, "내부 배정");
  const w = vol(recheckMgSection(s, card, "", undefined, undefined, { volume: f }).warnings);
  const item = evItemVolumeWarnings(s, one, "내부 배정");
  assert.equal(item.length, 1);
  assert.deepEqual(w, [], "엔진 전체 경고 없음 — 평가내용별 경고(지표 경고)만 남음");
  assert.equal(f(s)?.itemOnly, true);
  assert.equal(f(s)?.target, Math.round(one[0].pages * page), "보강 목표는 평가내용 몫 그대로");
  // 쪽 있는 평가내용이 둘이면 전체 경고 그대로
  const two = [...one, { no: 2, title: "나", pages: 1 }];
  assert.ok(!("itemOnly" in (evFillVolume(two, "내부 배정")(s) ?? {})), "둘이면 표지 열쇠 없음");
  // 규정인데 모자람: 평가내용별 경고가 없으니 전체 「보태 주세요」는 남음
  const under = [{ no: 1, title: "가", pages: (mm / page) * 2 }];
  assert.deepEqual(evItemVolumeWarnings(s, under, "규정"), []);
  const left = vol(recheckMgSection(s, card, "", undefined, undefined, { volume: evFillVolume(under, "규정") }).warnings);
  assert.equal(left.length, 1);
  assert.match(left[0], /근거가 있으면 블록·칸을 보태 주세요/);
});

/** 대주제 1개 + 절 「가.」 하나(절 제목·블록 제목을 받음) */
function titled(themeTitle: string, title: string, blockTitle = ""): ReportSectionSpec {
  const p: MgPart = { ...part(1, 1), key: "1.1.가", themeTitle, mark: "가", title };
  return { ...headOnly([p]), blocks: [{ ...bullets(1), title: blockTitle }], mg: { indicator: "더미 지표", parts: [p], at: [p.key] } };
}
const file = (docType: number, text: string) => ({ id: `f${docType}`, name: "더미.hwpx", text, docType, isEvidence: true, scanned: false, unitId: "SG-1" });

test("제목 수치 시점(2026-11-24 기관장평가 표본 CE-2): 전년 자료에만 있는 숫자가 시점 없는 제목에 들면 참고 경고 — 시점·목표 표시가 있거나 출처를 가를 수 없으면 없음", () => {
  const src = evYearSources({ files: [file(4, "더미 영업이익 △30.3억원 적자에서 5.3억원 흑자 전환"), file(6, "더미 답변: 제언 33건 중 35건 · 참여 128명 · 실적 41건"), file(1, "’26년 더미 실적 41건")], ledgers: [{ data: { title: "더미 과제 참여 128명" } }] });
  // 전년 보고서 값 → 경고(절 제목)
  const w = evTitleTimingWarnings(titled("더미 대주제", "비상경영으로 영업이익 △30.3억원 적자에서 5.3억원 흑자 전환"), src, {});
  assert.equal(w.length, 1, JSON.stringify(w));
  assert.match(w[0], /^제목 수치 시점: \[절\] 「가\. 비상경영으로 .*」의 30\.3·5\.3 — /);
  assert.equal(warningLevel(w[0]), "info");
  // 대주제·블록 제목도 봄, 실사 답변(⑥)도 전년 자료
  const w2 = evTitleTimingWarnings(titled("더미 제언 35건 반영", "더미 운영", "제언 33건 처리"), src, {});
  assert.match(w2[0], /\[대주제\] 「더미 제언 35건 반영」의 35 \/ \[블록\] 「제언 33건 처리」의 33/);
  // 시점 표기(’25년·2025년·전년)나 목표 표시가 있으면 없음
  for (const t of ["’25년 영업이익 5.3억원 흑자 전환", "2025년 영업이익 5.3억원 흑자 전환", "전년 영업이익 5.3억원 흑자 전환", "영업이익 5.3억원 흑자 목표"]) assert.deepEqual(evTitleTimingWarnings(titled("더미 대주제", t), src, {}), [], t);
  // 출처를 가를 수 없으면 없음: 올해 실적 파일·원장에도 있음 / 어느 자료에도 없음 / 지표 재료 카드에 있음 / 전년 자료가 없음
  const both = evYearSources({ files: [file(4, "더미 5.3억원"), file(1, "’26.8 더미 5.3억원")], ledgers: [] });
  assert.deepEqual(evTitleTimingWarnings(titled("더미 대주제", "더미 5.3억원 흑자"), both, {}), []);
  assert.deepEqual(evTitleTimingWarnings(titled("더미 대주제", "참여 128명·실적 41건·더미 77건"), src, {}), [], "원장·올해 파일에 있거나 어디에도 없는 숫자");
  assert.deepEqual(evTitleTimingWarnings(titled("더미 대주제", "더미 5.3억원 흑자"), src, { title: "더미 재료 5.3억원" }), [], "재료 카드에 있음");
  assert.deepEqual(evTitleTimingWarnings(titled("더미 대주제", "더미 5.3억원 흑자"), evYearSources({ files: [file(1, "더미 5.3억원")], ledgers: [] }), {}), []);
  // 【확인】 자리표시 속 숫자는 안 봄
  assert.deepEqual(evTitleTimingWarnings(titled("더미 대주제", "더미 흑자 【확인: 5.3억원】"), src, {}), []);
});


test("보강 평가내용별 몫(2026-12-11 EC#2 — SG-3 규정 평가내용 1 −16%의 모자람이 평가내용 3 블록으로 가 3이 규정 +10%): 모자람은 배정 × 0.9 미만부터(규정 포함) · 규정 상한은 100% · 전체 몫은 그 평가내용 남은 몫(itemRoom) 안에서만", () => {
  const s0 = draft();
  const page = PAGE_MM.height;
  const mm1 = mgSpecHeight(only(s0, 1));
  const mm2 = mgSpecHeight(only(s0, 2));
  const items = [{ no: 1, title: "가", pages: mm1 / 0.84 / page }, { no: 2, title: "나", pages: mm2 / 0.98 / page }];
  const v = evFillVolume(items, "규정")(s0)!;
  assert.deepEqual(Object.keys(v.lack ?? {}), ["1.1.0", "1.2.0"], "규정이어도 −16%면 모자람");
  // 규정 몫은 배정의 95%까지(상한 100%에 딱 맞추면 조금만 넘겨도 거절 — FX P1), 규정이 아니면 배정까지
  assert.equal(v.lack!["1.1.0"], Math.round((items[0].pages * page * 0.95 - mm1) / 2));
  assert.equal(evFillVolume(items, "전년 기준")(s0)!.lack!["1.1.0"], Math.round((items[0].pages * page - mm1) / 2));
  assert.ok(!("over" in v));
  const room1 = Math.round(mm1 / 0.84 - mm1);
  const room2 = Math.round(mm2 / 0.98 - mm2);
  assert.deepEqual(v.itemRoom, { "1.1.0": room1, "1.2.0": room1, "2.1.0": room2 }, "평가내용마다 남은 몫(절 열쇠마다 같은 값)");
  // 규정 상한 100%: 평가내용 2가 배정의 105%면 over(전년 기준은 125%까지 아님)
  const o = [items[0], { ...items[1], pages: mm2 / 1.05 / page }];
  assert.deepEqual(evFillVolume(o, "규정")(s0)!.over, ["2.1.0"]);
  assert.ok(!("over" in evFillVolume(o, "전년 기준")(s0)!));
  assert.ok(!("itemRoom" in evFillVolume([items[0], { ...items[1], pages: mm2 / page }], "규정")(s0)!.lack!), "모자람 표와 남은 몫 표는 따로");
  // 고르기: 줄 수 가장 적은 평가내용 2 블록(1줄)이 예전처럼 전체 남은 분량(평가내용 1의 모자람 포함)을 받지 않고 제 남은 몫까지만, 평가내용 1의 모자람은 1 블록에
  const card = { outcome: { quantitative: [], qualitative: [] }, do: { lines: [], monthly: [] }, kpi: { rows: [] } };
  const r = mgFillReasons(s0, card, undefined, [], evFillVolume(items, "규정"));
  assert.deepEqual(r.itemRoom, v.itemRoom);
  const ts = pickFillTargets(s0, r, [], { over: true });
  const sum = (no: number) => ts.filter((t) => s0.mg!.at[t.index].startsWith(`${no}.`)).reduce((n, t) => n + (t.share ?? 0), 0);
  assert.ok(room2 < 30 && sum(2) === 0, `남은 몫 ${room2}mm(shareMin 미만)인 평가내용 2는 부르지 않음 — ${JSON.stringify(ts.map((t) => [t.index, t.share]))}`);
  assert.ok(sum(1) > 0 && sum(1) <= room1 * 2);
  // 받기: 규정 평가내용 2를 배정 넘게 늘린 판은 안 받음
  const grow: BlockOutput = { ...s0.blocks![2], items: [...s0.blocks![2].items, ...Array.from({ length: 6 }, (_, i) => `보탠 줄 ${i + 1} — 지역 거점별 설명회로 참여 문턱을 낮추고 후속 상담을 이어감`)], evidence: "", figures: [] } as BlockOutput;
  const input: MgFillInput = { card, known: "", quoteOnly: "", year: 2026, today: "2026-12-11", volume: evFillVolume(items, "규정") };
  assert.deepEqual(acceptFill(s0, 2, grow, input, () => true, r.target), { ok: false, reason: "평가내용 분량이 상한(배정의 125%, 규정이면 100%)을 넘음" });
  // 분량 함수가 없으면(경영관리) itemRoom 열쇠 없음
  assert.ok(!("itemRoom" in mgFillReasons(s0, card)));
});

test("보강 몫 shareMin 거름(FX P4): 전체 남은 몫(rest)이 한 평가내용의 남은 몫보다 커도 남은 몫이 shareMin 미만인 평가내용 블록은 부르지 않음", () => {
  const tagged = (n: number, tag: string): Block => ({ ...bullets(n), items: bullets(n).items.map((x) => tag + x) });
  const parts = [part(1, 1), part(2, 1), part(2, 2), part(3, 1)];
  const s0: ReportSectionSpec = { ...headOnly(parts), blocks: [tagged(8, "가"), tagged(30, "나"), tagged(30, "다"), tagged(1, "라")], mg: { indicator: "더미 지표", parts, at: parts.map((p) => p.key) } };
  const page = PAGE_MM.height;
  const mm = [1, 2, 3].map((no) => mgSpecHeight(only(s0, no)));
  // 평가내용 1은 모자람(50%), 2는 배정 언저리지만 남은 몫 ≥ shareMin(91%·두 절), 3은 남은 몫 몇 mm(95%)
  const items = [{ no: 1, title: "가", pages: mm[0] / 0.5 / page }, { no: 2, title: "나", pages: mm[1] / 0.91 / page }, { no: 3, title: "다", pages: mm[2] / 0.95 / page }];
  const card = { outcome: { quantitative: [], qualitative: [] }, do: { lines: [], monthly: [] }, kpi: { rows: [] } };
  const r = mgFillReasons(s0, card, undefined, [], evFillVolume(items, "전년 기준"));
  const room3 = r.itemRoom!["3.1.0"];
  assert.ok(room3 > 0 && room3 < 30, `평가내용 3 남은 몫 ${room3}mm`);
  const ts = pickFillTargets(s0, r, [], { over: true });
  const share = (i: number) => ts.filter((t) => t.index === i).reduce((n, t) => n + (t.share ?? 0), 0);
  assert.equal(share(3), 0, JSON.stringify(ts.map((t) => [t.index, t.why, t.share])));
  assert.ok(share(1) + share(2) >= 30, "평가내용 2는 받음");
});
