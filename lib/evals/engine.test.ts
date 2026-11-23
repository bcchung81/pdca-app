// 평가구분 지표 엔진 값(lib/evals/engine.ts) 시험 — 상한(P3)·1쪽 최소 짜임(§4.8)·평가내용별 분량 대조(B19①)·한 쪽 높이 환산, -ev 묶음으로 채운 분량 글.
// 더미 지표·더미 글만 씁니다(기관 자료 없음).

import assert from "node:assert/strict";
import { test } from "node:test";
import { reportDraftPromptsEv, reportOutlinePromptsEv } from "../prompts/sets.ts";
import type { Block } from "../reports/blocks.ts";
import { mgSpecHeight } from "../reports/business-layout.ts";
import type { Composition } from "../reports/composition.ts";
import { PAGE_MM } from "../reports/fit.ts";
import { type MgDraftContext, headOnly, mgPlanPrompt, mgVolumePrompt } from "../reports/mg-draft.ts";
import { MG_LIMITS } from "../reports/mg-outline.ts";
import type { MgPart } from "../reports/mg-types.ts";
import type { ReportSectionSpec } from "../reports/section.ts";
import { warningLevel } from "../reports/warning-levels.ts";
import { EV_MIN_PAGES, evItemVolumeWarnings, evLimits, evMinShape, evPageMm } from "./engine.ts";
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
  assert.deepEqual([...v.matchAll(/절 (\d+)개 → /g)].map((m) => Number(m[1])), [16], "쪽당 2~3절을 넓힌 상한(16)에서 자름");
  assert.deepEqual([...mgVolumePrompt(op, 8, { pageMm: 117 }).matchAll(/절 (\d+)개 → /g)].map((m) => Number(m[1])), [8], "상한을 안 주면 8");
  const min = mgVolumePrompt(op, 1, { pageMm: 117, min: evMinShape(1, 4)!, extra: dp });
  assert.doesNotMatch(min, /\{\{\w+\}\}/);
  assert.deepEqual([...min.matchAll(/절 (\d+)개 → /g)].map((m) => Number(m[1])), [4], "대주제 본문 4개");
  assert.match(min, /블록은 모두 4개 안팎/);
  assert.match(min, /최소 짜임\(배정 1쪽 이하\): 평가내용을 대주제 본문 4개로만/);
  const parts = [part(1, 1), part(2, 1)];
  const plan = { version: 1, message: "", points: [], story: "", storyWhy: "", alternative: "", results: "", resultShape: "bullets", materials: [], memo: "", blocks: parts.map((p) => ({ kind: "bullets", variant: "", label: "추진내용", purpose: "p", cells: 1, materials: [], figures: [], at: p.key })), mg: { indicator: "더미 지표", parts } } as Composition;
  const ctx: MgDraftContext = { unit: "SG-9", indicator: "더미 지표", taskNo: "", markers: [], prior: [], evals: [1, 2], pages: 4, pageMm: 117 };
  const text = mgPlanPrompt(dp, plan, ctx, null, items.slice(0, 2));
  assert.doesNotMatch(text, /\{\{\w+\}\}/);
  assert.match(text, /이 지표에 배정된 4쪽\(규정 — 앱이 화면 양식 높이로 환산한 약 468mm\)/);
  assert.match(text, /평가내용 2\. 더미 사업 2: 2쪽\(약 234mm\)/);
  assert.doesNotMatch(mgPlanPrompt(dp, plan, ctx), /평가내용별 쪽 목표\(규정/, "목록을 안 주면 평가내용별 줄 없음");
});
