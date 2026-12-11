// 경영관리 경평 초안 「분량 채움 보강」(lib/reports/mg-fill.ts) 시험 — 가짜 카드·가짜 글·가짜 AI·가짜 DB만 씀(실제 AI·DB 호출 없음).

import assert from "node:assert/strict";
import { test } from "node:test";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { evFillVolume } from "../evals/engine.ts";
import { type BlockPrompt, blockEditPrompt, blockRoom, promptText } from "./block-edit.ts";
import type { Block, BlockOutput } from "./blocks.ts";
import { mgSpecHeight } from "./business-layout.ts";
import { DRAFT_CONFLICT_MSG } from "./draft-store.ts";
import { PAGE_MM, hollowBoxes } from "./fit.ts";
import { type FillCall, type FillPlan, type FillRef, type FillTarget, type MgFillInput, type MgFillRun, MG_FILL, acceptFill, figuresBlurred, holdsFigures, missingParts, withPart, avoidList, emptyBlock, fillMessage, fillRequestText, fillWarnings, hollowByBlock, mgAdherenceWarning, mgFillPatch, mgFillReasons, linkedFacts, missingBlocks, missingSlot, pickFillTargets, repeatsOf, runMgFill, saveFirstThenFill, sentencesOf, unusedLedgerFacts } from "./mg-fill.ts";
import { type PlanBlock, planAdherence } from "./composition.ts";
import { blockShapeCode } from "./block-shape.ts";
import { AI_LIMITS } from "../ai/request-log.ts";
import { reportBlockPromptsMg } from "../prompts/sets.ts";
import type { MgPart } from "./mg-types.ts";
import type { ReportSectionSpec } from "./section.ts";
import { warningLevel } from "./warning-levels.ts";

const P = reportBlockPromptsMg().prompts;

const card = {
  id: "경영관리9/9-3",
  group: "경영관리9",
  taskNo: "9-3",
  title: "가짜 과제",
  overview: { checks: {} },
  feedback: { rows: [] },
  findings: { rows: [] },
  do: { lines: ["∙ 교육 체계 개편"], monthly: [] },
  kpi: { rows: [] },
  outcome: { quantitative: ["∙ 직무교육 120명 수료", "∙ 참여 기관 23곳으로 확대", "∙ 3명 배치"], qualitative: ["∙ 현장 호응 확대"] },
};

const block = (b: Partial<Block> & Pick<Block, "kind">): Block => ({ label: "", title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", ...b });
const out = (b: Block): BlockOutput => ({ ...b, evidence: "", figures: b.figures ?? [] }) as BlockOutput;
const cell = (head: string, bullets: string[]) => ({ head, tag: "", bullets, note: "" });
const part = (key: string, evalNo: number, mark: string): MgPart => ({ key, evalNo, evalTitle: `평가내용 ${evalNo}`, themeNo: 1, themeTitle: "대주제", mark, title: `${mark} 절`, story: "", why: "" });
const A = part("3.1.가", 3, "가");
const B = part("4.1.가", 4, "가");

function mgSpec(rows: Array<[MgPart, Block]>, pages?: number): ReportSectionSpec {
  const parts = [...new Map(rows.map(([p]) => [p.key, p])).values()];
  return {
    version: 3,
    card: { id: card.id, taskNo: card.taskNo, title: card.title },
    business: { no: 0, name: "지표" },
    task: { no: "9-3", title: card.title, bp: false },
    sub: { mark: "", title: card.title, markers: [] },
    rows: [],
    blocks: rows.map(([, b]) => b),
    story: "",
    results: [],
    caption: "",
    module: 1,
    mg: { indicator: "지표", parts, at: rows.map(([p]) => p.key), ...(pages ? { pages } : {}) },
  };
}

const LONG = "교육 과정을 현장 요구에 맞춰 다시 짜고 부서별 의견을 모아 운영 방식을 바꿈";
/** 나란한 두 칸 중 한 칸만 긴 카드(빈 칸) */
const hollowCards = block({ kind: "cards", variant: "plain", label: "추진내용", cells: [cell("개편", [LONG, LONG]), cell("운영", ["짧음"])] });
/** 두 칸 길이가 같은 카드(빈 칸 없음) */
const evenCards = block({ kind: "cards", variant: "plain", label: "추진내용", cells: [cell("개편", [LONG]), cell("운영", [LONG])] });
const bullets = (label: string, items: string[]) => block({ kind: "bullets", label, items });

const input: MgFillInput = { card, known: "", quoteOnly: "", year: 2026, today: "2026-10-29" };

// ---------------------------------------------------------------------------
// 1. 판정

test("판정 ① 분량: 어림이 배정 × 90%보다 작으면 켜짐, 이상이거나 배정이 없으면 꺼짐", () => {
  const rows: Array<[MgPart, Block]> = [[A, bullets("추진배경", ["체계 개편 추진"])], [B, bullets("추진내용", ["운영 개선"])]];
  const h = mgSpecHeight(mgSpec(rows));
  const on = mgFillReasons(mgSpec(rows, 2), card);
  assert.equal(on.target, Math.round(2 * PAGE_MM.height));
  assert.equal(on.short, true, `어림 ${Math.round(h)}mm < 510 × 0.9`);
  // 배정을 어림 높이 / 0.9 위로 잡으면 꺼짐(0.5쪽 단위가 아니어도 됨 — 판정만 봄)
  assert.equal(mgFillReasons(mgSpec(rows, (h / PAGE_MM.height) * 1.05), card).short, false, "배정의 95%쯤이면 꺼짐");
  const none = mgFillReasons(mgSpec(rows), card);
  assert.equal(none.target, null);
  assert.equal(none.short, false, "배정이 없으면 분량 사유 없음");
  assert.equal(MG_FILL.low, 0.9, "메타프롬프트 F4 「배정의 90~125%」의 아래 끝");
});

test("판정 ② 빈 칸: 나란한 칸 중 짧은 칸이 있으면 그 블록 번호와 칸, 칸 길이가 같으면 없음 — 블록별 합 = 초안 전체 hollowBoxes", () => {
  const spec = mgSpec([[A, bullets("추진배경", ["배경"])], [A, hollowCards], [B, evenCards]]);
  const by = hollowByBlock(spec);
  assert.deepEqual(by.map((x) => x.index), [1]);
  assert.ok(by[0].boxes.every((x) => x.where.startsWith("추진내용 ")));
  assert.equal(by.flatMap((x) => x.boxes).length, hollowBoxes(spec.blocks!, spec.mg!.at).length, "블록별로 가른 빈 칸 합이 전체와 같음");
  assert.deepEqual(mgFillReasons(mgSpec([[A, evenCards]]), card).hollow, []);
});

test("판정 ③ 안 쓴 원장 사실: 수치가 초안에 없는 원장 성과 줄만(수치 없는 줄·흔한 값만 있는 줄은 셈하지 않음), 초안에 그 수치가 있으면 빠짐", () => {
  const empty = mgSpec([[A, bullets("추진내용", ["체계 개편"])]]);
  assert.deepEqual(unusedLedgerFacts(empty, card), ["직무교육 120명 수료", "참여 기관 23곳으로 확대"], "「3명」(한 자리 개수)·「현장 호응 확대」(수치 없음)는 셀 수 없어 뺌");
  const used = mgSpec([[A, bullets("추진내용", ["교육 120명이 마침", "기관 23곳 참여"])]]);
  assert.deepEqual(unusedLedgerFacts(used, card), [], "같은 값 + 단위가 초안에 있으면 쓴 것");
  const r = mgFillReasons(used, card);
  assert.equal(r.facts.length, 0);
  assert.equal(pickFillTargets(used, r).length, 0, "사유가 하나도 없으면 고르지 않음(보강 안 함)");
});

// ---------------------------------------------------------------------------
// 2. 고르기

test("고르기: 빈 칸 블록 먼저 → 분량이 모자란 절의 칸 글 블록, 막대·띠·소제목·인용·코드가 채운 추진성과는 뺌", () => {
  const rows: Array<[MgPart, Block]> = [
    [A, bullets("추진배경", ["배경"])],
    [A, block({ kind: "chart", label: "추진성과", series: [{ label: "’25", value: "10" }, { label: "’26", value: "20" }] as any })],
    [A, block({ kind: "stats", label: "추진성과", cells: [cell("120명", ["수료"]), cell("23곳", ["참여"])] })],
    [A, block({ kind: "subhead", label: "", text: "소제목" })],
    [A, block({ kind: "quotes", label: "목소리", cells: [cell("담당", ["좋아졌다"])] })],
    [B, bullets("추진내용", ["운영 개선"])],
    [B, hollowCards],
    [B, bullets("추진성과", ["원장 줄"])],
    [B, bullets("향후계획", ["다음 계획"])],
  ];
  const spec = mgSpec(rows, 3);
  const r = mgFillReasons(spec, card);
  const ts = pickFillTargets(spec, r, [B.key]);
  assert.equal(ts[0].index, 6, "빈 칸 블록이 맨 앞");
  assert.equal(ts[0].why, "hollow");
  for (const skip of [1, 2, 3, 4]) assert.ok(!ts.some((t) => t.index === skip), `${spec.blocks![skip].kind}는 보강하지 않음`);
  assert.ok(!ts.some((t) => t.index === 7), "코드가 채운 절(closed)의 「추진성과」 블록은 보강하지 않음");
  assert.ok(ts.slice(1).every((t) => t.why === "short" && t.part && t.part.short > 0));
  // 몫 모으기(2026-10-29 저녁): 빈 칸 블록은 몫 0(따로 — 짧은 칸만 채움), 늘릴 블록은 남은 분량 ÷ shareMin개까지 — 여기는 남은 분량이 커서 늘릴 블록 셋 모두 같은 몫
  const room = r.target! - r.height;
  assert.equal(ts[0].share, 0, "빈 칸 블록은 몫 없이");
  assert.ok(room / MG_FILL.shareMin >= ts.length - 1);
  for (const t of ts.slice(1)) assert.equal(t.share, Math.floor(room / (ts.length - 1)));
  // 코드가 채운 절이 아니면 「추진성과」 불릿도 후보(라벨로 가르지 않고 closed로만 가름)
  const one = mgSpec([[B, hollowCards], [B, bullets("추진성과", ["원장 줄"])]], 2);
  const oneR = mgFillReasons(one, card);
  assert.deepEqual(pickFillTargets(one, oneR).map((t) => t.index), [0, 1]);
  assert.deepEqual(pickFillTargets(one, oneR, [B.key]).map((t) => t.index), [0]);
});

test("고르기 hold(평가구분 — 규정을 이미 넘은 평가내용의 절, 2026-11-24 G1): 그 절 블록은 빈 칸·분량·반복으로 고르지 않아 AI를 부르지 않음, 값 충돌 블록만 사실·몫 없이 · hold가 없으면 지금 고르기 그대로", () => {
  const rows: Array<[MgPart, Block]> = [
    [A, hollowCards],
    [A, bullets("추진내용", ["체계 개편 추진"])],
    [B, hollowCards],
    [B, bullets("추진내용", ["운영 개선"])],
  ];
  const spec = mgSpec(rows, 3);
  const base = mgFillReasons(spec, card);
  assert.equal(base.short, true);
  const conflict = { item: "수료 인원", drop: "110명", keep: "120명", why: "" };
  const r = { ...base, conflicts: [{ index: 1, conflict }] } as typeof base;
  const free = pickFillTargets(spec, r);
  assert.ok(free.some((t) => t.index === 0) && free.some((t) => t.index === 1), "hold가 없으면 A절 블록도 고름");
  assert.deepEqual(pickFillTargets(spec, { ...r, hold: [] }), free, "빈 hold = 지금 고르기(카드 경로 사유에는 hold 열쇠 자체가 없음)");
  const held = pickFillTargets(spec, { ...r, hold: [A.key] });
  const inA = held.filter((t) => spec.mg!.at[t.index] === A.key);
  assert.deepEqual(inA.map((t) => [t.index, t.why]), [[1, "conflict"]], "A절은 값 충돌 블록만(빈 칸 블록 0은 고르지 않음)");
  assert.deepEqual([inA[0].boxes, inA[0].facts, inA[0].refFacts, inA[0].share], [[], [], [], 0], "값만 바꿈 — 빈 칸·사실·몫 없음");
  assert.ok(held.some((t) => t.index === 2) && held.some((t) => (t.share ?? 0) > 0 && spec.mg!.at[t.index] === B.key), "B절은 그대로 고르고 몫을 받음");
  assert.ok(held.flatMap((t) => t.facts).length >= free.filter((t) => spec.mg!.at[t.index] === B.key).flatMap((t) => t.facts).length, "안 쓴 원장 사실은 B절 블록으로");
});

test("고르기 상한 해제(2026-10-29): 후보가 1분 한도(AI_LIMITS.perMinute)보다 많아도 보강할 수 있는 블록 전부, 분량이 모자란 절 먼저 · 몫 = 남은 분량 ÷ 전부", () => {
  const rows: Array<[MgPart, Block]> = [
    [A, bullets("추진배경", ["배경 하나"])],
    ...Array.from({ length: 6 }, (_, i): [MgPart, Block] => [B, bullets(`내용${i}`, ["짧은 줄"])]),
  ];
  const spec = mgSpec(rows, 4);
  const ts = pickFillTargets(spec, mgFillReasons(spec, card));
  assert.equal(ts.length, 7, "7블록 모두(예전 상한 4)");
  assert.ok(ts.length > AI_LIMITS.perMinute - 1);
  const r = mgFillReasons(spec, card);
  assert.ok((r.target! - r.height) / MG_FILL.shareMin >= 7, "남은 분량이 7 × shareMin보다 커서 몫을 모아도 7블록 모두");
  assert.ok(ts.every((t) => t.share === Math.floor((r.target! - r.height) / 7)));
  // 절 몫은 같고 B절이 블록이 많아 덜 모자람 — A절(더 모자람)의 블록이 먼저
  assert.equal(ts[0].index, 0);
});

test("몫 모으기(2026-10-29 저녁): 남은 분량을 줄 수 적은 블록부터 shareMin 이상이 되는 최소 개수에만 — 몫 없는 늘릴 블록은 빼고, 빈 칸·반복 블록은 몫 0으로 남김", () => {
  // 줄 많은 블록 둘(서로·빈 칸 블록과 닮지 않은 글 — 반복 문장 사유가 생기지 않게)
  const many = (t: string) => Array.from({ length: 5 }, (_, i) => `${t} ${i + 1}차`);
  const rows: Array<[MgPart, Block]> = [
    [A, bullets("추진배경", many("신규 입사자 안내 자료를 만들어 첫 주 적응을 돕고 부서장 면담 일정을 잡음"))],
    [A, bullets("추진내용", ["체계 개편"])],
    [A, hollowCards],
    [B, bullets("추진내용", ["운영 개선"])],
    [B, bullets("향후계획", many("외부 강사 풀을 넓혀 전문 과목 강의를 늘리고 수강 기록을 분기마다 모아 알림"))],
  ];
  // 남은 분량 = shareMin × 2.5 → 몫을 받는 블록 2개(줄 수 적은 1·3번), 각 floor(남은 분량 ÷ 2)
  const spec = roomSpec(rows, MG_FILL.shareMin * 2.5);
  const r = mgFillReasons(spec, card);
  const room = r.target! - r.height;
  assert.equal(Math.floor(room / MG_FILL.shareMin), 2, `남은 분량 ${room}mm`);
  const ts = pickFillTargets(spec, r);
  assert.deepEqual(ts.map((t) => [t.index, t.why, t.share]), [[2, "hollow", 0], [3, "short", Math.floor(room / 2)], [1, "short", Math.floor(room / 2)]], "줄 많은 0·4번은 몫이 없어 이번 라운드에서 빠짐(순서는 고른 순 — 더 모자란 B절 먼저)");
  // 남은 분량이 shareMin보다 작아도 한 블록에는 모아 줌
  const small = roomSpec(rows, MG_FILL.shareMin * 0.6);
  const rs = mgFillReasons(small, card);
  const one = pickFillTargets(small, rs).filter((t) => t.why === "short");
  assert.deepEqual(one.map((t) => [t.index, t.share]), [[3, rs.target! - rs.height]], "줄 수가 같으면 고른 순(더 모자란 B절)");
  // 반복을 고칠 블록은 몫이 없어도 남음(몫 0 — 지금 높이 안에서 바꿈), 요청 글은 「지금 높이 안에서」·글 한도는 넘침이 아닌 「한 줄도 더 못 늘림」
  const rep = roomSpec(repRows, MG_FILL.shareMin * 0.6);
  const rt = pickFillTargets(rep, mgFillReasons(rep, card), [B.key]);
  const zero = rt.filter((t) => t.why === "repeat" && t.share === 0);
  assert.ok(zero.length > 0, JSON.stringify(rt.map((t) => [t.index, t.why, t.share])));
  const text = fillRequestText(P, zero[0], blockRoom(rep, zero[0].index, 0));
  assert.match(text, /지금 높이 안에서/);
  const prompt = promptText(blockEditPrompt(P, rep, { blockIndex: zero[0].index, kind: "edit", request: text, quote: "" }, { card: "", extra: "" }, undefined, 0));
  assert.match(prompt, /판면 여유 0mm로는 한 줄도 더 못 늘림/);
  assert.doesNotMatch(prompt, /넘침/);
});

test("고르기: 늘릴 높이가 없고(배정 이상) 빈 칸도 없으면 안 쓴 원장 사실만으로는 고르지 않음, 배정이 없으면 여유 null", () => {
  const rows: Array<[MgPart, Block]> = [[A, bullets("추진내용", ["체계 개편"])]];
  const h = mgSpecHeight(mgSpec(rows));
  const over = mgSpec(rows, (h / PAGE_MM.height) * 0.98);
  const r = mgFillReasons(over, card);
  assert.ok(r.facts.length > 0 && !r.short);
  assert.deepEqual(pickFillTargets(over, r), []);
  const free = mgSpec([[A, hollowCards]]);
  const t = pickFillTargets(free, mgFillReasons(free, card));
  assert.equal(t.length, 1);
  assert.equal(t[0].share, null, "배정이 없으면 여유를 셈하지 않음");
});

test("고르기: 안 쓴 원장 사실은 블록 하나에만 — 그 블록이 든 절 글과 많이 겹치는 블록으로", () => {
  const rows: Array<[MgPart, Block]> = [
    [A, bullets("추진내용", ["직무교육 과정 개편과 수료 관리"])],
    [B, bullets("추진내용", ["참여 기관 협의체 운영과 확대"])],
  ];
  const spec = mgSpec(rows, 3);
  const ts = pickFillTargets(spec, mgFillReasons(spec, card));
  const at = (i: number) => ts.find((t) => t.index === i)!;
  assert.deepEqual(at(0).facts, ["직무교육 120명 수료"]);
  assert.deepEqual(at(1).facts, ["참여 기관 23곳으로 확대"]);
  assert.equal(ts.flatMap((t) => t.facts).length, 2, "한 사실이 두 블록에 가지 않음");
});

// ---------------------------------------------------------------------------
// 3. 요청 글 · 여유 mm

test("요청 글: 코드가 fill.* 조각으로 만듦(칸 x/y줄·안 쓴 원장 사실·늘려도 되는 mm·짜임 그대로) — 자리표시 없음", () => {
  const t: FillTarget = { index: 1, why: "hollow", boxes: [{ where: "추진내용 2번째 칸", used: 1, most: 4, perLine: 14, add: 30 }], share: 37, facts: ["직무교육 120명 수료"], refFacts: [], repeats: [], sentences: [], conflicts: [] };
  const text = fillRequestText(P, t, { unit: "cell", perLine: 14, now: 4, max: 9, slack: 37, bullet: 2 });
  assert.match(text, /^분량 채움 보강 — /);
  assert.match(text, /\[추진내용 2번째 칸\] 지금 1\/4줄/);
  assert.match(text, /아직 안 쓴 원장 사실[^\n]*「직무교육 120명 수료」/);
  assert.match(text, /약 37mm — 칸마다 약 5줄\(불릿 3개\) 더 늘려 채움/, "늘릴 줄 = max − now, 불릿 = 줄 ÷ 불릿 하나 줄 수(올림)");
  assert.match(fillRequestText(P, t, { unit: "cell", perLine: 14, now: 4, max: 6, slack: 37 }), /약 37mm — 칸마다 약 2줄 더/, "불릿 줄 수가 없는 칸");
  assert.match(fillRequestText(P, t, { unit: "line", perLine: 40, now: 3, max: 10, slack: 37 }), /약 37mm — 불릿 줄 합 약 7줄 더/);
  assert.match(fillRequestText(P, t, { unit: "line", perLine: 40, now: 3, max: 3, slack: 37 }), /지금 높이 안에서/, "한 줄도 못 늘리면 늘리지 않음");
  assert.match(text, /짜임·라벨·칸 수·모양·그림 자리는 그대로/);
  assert.doesNotMatch(text, /\{\{/);
  const keep = fillRequestText(P, { ...t, boxes: [], why: "short", part: { share: 120, short: 45 }, share: 0, facts: [] });
  assert.match(keep, /절 몫\(약 120mm\)보다 약 45mm 모자랍니다/);
  assert.match(keep, /지금 높이 안에서/);
  assert.match(keep, /없음 — 근거에 있는 이 블록 주제의 사실로만/);
});

test("여유 mm: 보강은 blockRoom에 블록 몫을 줘 그만큼 줄을 늘림 — 사람 요청(값 없음)은 예전 셈 그대로", () => {
  const spec = mgSpec([[A, bullets("추진내용", ["체계 개편"])], [B, bullets("추진내용", ["운영"])]], 2);
  const human = blockRoom(spec, 0)!;
  assert.equal(human.slack, Math.round(2 * PAGE_MM.height - mgSpecHeight(spec)), "사람 요청은 초안 전체 여유");
  const share = blockRoom(spec, 0, 12)!;
  assert.equal(share.slack, 12);
  assert.ok(share.max > share.now && share.max <= human.max, "몫만큼만 늘림");
  assert.equal(blockRoom(spec, 0, 0.5)!.max, share.now, "몫이 한 줄보다 작으면 늘리지 않음");
  const req = { blockIndex: 0, kind: "edit" as const, request: "요청", quote: "" };
  assert.deepEqual(blockEditPrompt(P, spec, req, { card: "", extra: "" }), blockEditPrompt(P, spec, req, { card: "", extra: "" }, undefined, undefined), "몫을 안 주면 같은 글");
  assert.match(blockEditPrompt(P, spec, req, { card: "", extra: "" }, undefined, 12).tail, /판면 여유 12mm/);
});

// ---------------------------------------------------------------------------
// 3. 다시 쓰기(가짜 AI)

const usage = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
/** 모든 라운드의 블록 결과(라운드 순) */
const res = (run: MgFillRun) => run.rounds.flatMap((r) => r.results);
const okCall = (block: (b: Block) => Block, seen: string[] = [], raw: BlockPrompt[] = []) => async (prompt: BlockPrompt, t: FillTarget): Promise<FillCall> => {
  seen.push(promptText(prompt));
  raw.push(prompt);
  return { ok: true, output: { block: out(block(baseSpec.blocks![t.index])), reply: "보탰습니다" }, usage, model: "fake" };
};
const baseRows: Array<[MgPart, Block]> = [[A, bullets("추진내용", ["교육 체계 개편 추진"])], [B, bullets("추진성과", ["운영 개선"])]];
const baseSpec = mgSpec(baseRows, 2);
const deps = (call: (p: BlockPrompt, t: FillTarget) => Promise<FillCall>, o: Partial<{ t0: number; firstMs: number; deadlineMs: number; now: () => number; sleep: (ms: number) => Promise<void> }> = {}) => ({ prompts: P, call, t0: 0, firstMs: 0, deadlineMs: Infinity, now: () => 0, sleep: async () => {}, ...o });

test("다시 쓰기: 받은 블록은 그 블록만 바뀌고(사람이 고친 블록 표시 없음) 높이가 늘며, 요청 글은 블록 고치기 edit 절 + fill 조각", async () => {
  const seen: string[] = [];
  // 블록마다 다른 사실을 보탬(같은 줄을 두 블록에 보태면 새 반복이라 받지 않음 — 아래 「새 반복」 시험)
  const run = await runMgFill(baseSpec, input, deps(okCall((b) => ({ ...b, items: [...b.items, b.label === "추진내용" ? "직무교육 120명 수료로 현장 역량을 높임" : "참여 기관 23곳으로 늘려 협업 범위를 넓힘"] }), seen)));
  assert.ok(run);
  assert.ok(run.rounds[0].results.length > 0 && run.rounds[0].results.every((r) => r.ok), JSON.stringify(res(run)));
  assert.ok(run.after > run.before, `${run.before} → ${run.after}`);
  assert.equal(run.spec.humanEdits, undefined, "AI 보강은 사람이 고친 블록이 아님");
  assert.match(seen[0], /「이번 요청 — 블록 고치기」/);
  assert.match(seen[0], /- 요청: 분량 채움 보강 — /);
  assert.match(seen[0], /모양 바꾸기[^\n]*없음 — 이 요청은 모양을 바꾸지 않음/);
  assert.equal(baseSpec.blocks![0].items.length, 1, "원래 초안은 그대로");
  assert.deepEqual(run.usage.input, usage.input * res(run).length);
});

test("다시 쓰기 앞 절(lead — 평가구분 지표 작성 지침, 2026-11-25): 있으면 블록 요청마다 「이번 요청」 바로 앞(tail 맨 앞)에 그 절 + 빈 줄, 없으면(경영관리) 예전 요청 글과 바이트까지 같음", async () => {
  const grow = (b: Block) => ({ ...b, items: [...b.items, b.label === "추진내용" ? "직무교육 120명 수료로 현장 역량을 높임" : "참여 기관 23곳으로 늘려 협업 범위를 넓힘"] });
  const plain: string[] = [];
  const led: string[] = [];
  const lead = "「지표 작성 지침」 — 더미 지침\n성과는 수혜 기관 수로 보인다.";
  await runMgFill(baseSpec, input, deps(okCall(grow, plain)));
  await runMgFill(baseSpec, input, { ...deps(okCall(grow, led)), lead });
  assert.ok(plain.length > 0 && plain.length === led.length);
  led.forEach((s, i) => assert.equal(s, plain[i].replace("\n\n「이번 요청 — 블록 고치기」", `\n\n${lead}\n\n「이번 요청 — 블록 고치기」`), `${i}번 요청`));
  // 블록 요청 글은 근거 절이 앞(「근거 — 카드」), lead는 근거 뒤·「이번 요청」 바로 앞
  assert.ok(plain.every((s) => s.startsWith("「근거 — 카드」") && s.includes("\n\n「이번 요청 — 블록 고치기」") && !s.includes("지표 작성 지침")), "lead 없으면 블록 고치기 요청 글 그대로");
  // 빈 글 lead도 붙이지 않음
  const empty: string[] = [];
  await runMgFill(baseSpec, input, { ...deps(okCall(grow, empty)), lead: "" });
  assert.deepEqual(empty, plain);
});

// 2026-11-26 블록 요청 캐시 재배치(근거를 캐시 구간으로)
const growDistinct = (b: Block) => ({ ...b, items: [...b.items, b.label === "추진내용" ? "직무교육 120명 수료로 현장 역량을 높임" : "참여 기관 23곳으로 늘려 협업 범위를 넓힘"] });

test("캐시 구간(2026-11-26): 보강 한 번의 블록 요청은 cached(근거 절)가 lead 없이 바이트까지 같고 블록마다 tail(지표 작성 지침 → 이번 요청 머리 → 지금 블록)만 다름", async () => {
  const raw: BlockPrompt[] = [];
  const lead = "「지표 작성 지침」 — 더미";
  await runMgFill(baseSpec, { ...input, known: "근거 글 — 참여 기관 23곳" }, { ...deps(okCall(growDistinct, [], raw)), lead });
  assert.ok(raw.length >= 2, `블록 요청 ${raw.length}번`);
  assert.ok(raw.every((p) => p.cached === raw[0].cached), "연속 호출의 캐시 접두가 같음");
  assert.ok(new Set(raw.map((p) => p.tail)).size > 1, "블록마다 끝부분이 다름");
  assert.ok(raw[0].cached.startsWith("「근거 — 카드」") && !raw[0].cached.includes(lead), "근거만 cached");
  assert.match(raw[0].cached, /근거 글 — 참여 기관 23곳/);
  assert.ok(raw.every((p) => p.tail.startsWith(`${lead}\n\n「이번 요청 — 블록 고치기」`) && p.tail.includes("「지금 블록(JSON)」") && !p.tail.includes("「근거 — ")));
});

test("다시 쓰기: 근거 밖 숫자·종류 바꾸기·칸 수 바꾸기·바꾸지 않음·호출 실패는 받지 않고 1차 글 유지(다음 블록은 계속)", async () => {
  const cases: Array<[string, (b: Block) => Block, RegExp]> = [
    ["없는 숫자", (b) => ({ ...b, items: [...b.items, "만족도 999건 기록"] }), /근거 밖 숫자 1개\(999\)/],
    ["종류", (b) => ({ ...b, kind: "cards", variant: "plain", items: [], cells: [cell("a", ["x"]), cell("b", ["y"])] }), /블록 종류를 바꿨습니다/],
    ["그대로", (b) => b, /바꾸지 않음/],
  ];
  for (const [name, f, why] of cases) {
    const run = await runMgFill(baseSpec, input, deps(okCall(f)));
    assert.ok(run, name);
    assert.ok(res(run).every((r) => !r.ok), name);
    assert.match(res(run)[0].reason ?? "", why, name);
    assert.deepEqual(run.spec.blocks, baseSpec.blocks, `${name}: 1차 글 그대로`);
  }
  const cards = mgSpec([[A, hollowCards]], 2);
  const more = await runMgFill(cards, input, deps(async (_p, t) => ({ ok: true, output: { block: out({ ...cards.blocks![t.index], cells: [cell("a", ["x"]), cell("b", ["y"]), cell("c", ["z"])] }), reply: "" }, usage, model: "fake" })));
  assert.equal(res(more!)[0].reason, "모양이나 칸 수가 바뀜", "칸 수가 바뀌면(2칸 → 3칸) 받지 않음");
  const fewer = await runMgFill(cards, input, deps(async (_p, t) => ({ ok: true, output: { block: out({ ...cards.blocks![t.index], cells: [cell("개편", [LONG])] }), reply: "" }, usage, model: "fake" })));
  assert.match(res(fewer!)[0].reason ?? "", /칸이 모자라거나/, "칸이 모자라면 블록 고치기 검증이 거절");
  let n = 0;
  const thrown = await runMgFill(mgSpec(baseRows, 3), input, deps(async (_p, t) => {
    n += 1;
    if (n === 1) throw new Error("CLI 실패");
    return { ok: true, output: { block: out({ ...baseSpec.blocks![t.index], items: [...baseSpec.blocks![t.index].items, "직무교육 120명 수료"] }), reply: "" }, usage, model: "fake" };
  }));
  assert.equal(res(thrown!)[0].ok, false);
  assert.match(res(thrown!)[0].reason ?? "", /CLI 실패/);
  assert.ok(res(thrown!).length >= 2, "던진 블록 뒤 블록도 시도");
});

test("다시 쓰기: 호출 한도에 걸리면(stop) 기다렸다 같은 블록을 다시 부르고(보강 한 번에 limitWaits번까지), 그래도 한도면 남은 블록은 시작하지 않음, 기한(canFixAgain) 안에 한 번 더 부를 시간이 없으면 시작하지 않음", async () => {
  let calls = 0;
  const slept: number[] = [];
  const limited = await runMgFill(mgSpec(baseRows, 3), input, deps(
    async () => {
      calls += 1;
      return { ok: false, stop: true, message: "요청이 너무 잦습니다." };
    },
    { sleep: async (ms) => void slept.push(ms) },
  ));
  // 기다림을 다 쓴 뒤의 한도는 그 라운드만 끝냄 — 아직 배정 × 0.9 미만이라 다음 라운드가 한 번씩 더 시도하고 또 걸리면 끝(라운드마다 한 번)
  assert.deepEqual(slept, Array.from({ length: MG_FILL.limitWaits }, () => MG_FILL.limitWaitSec * 1000));
  assert.equal(calls, MG_FILL.rounds + MG_FILL.limitWaits);
  assert.deepEqual(limited!.rounds.map((r) => r.skipped?.why), Array.from({ length: MG_FILL.rounds }, () => "limit"));
  assert.equal(limited!.rounds[0].skipped?.blocks.length, limited!.rounds[0].targets.length);
  let timedCalls = 0;
  // 지금까지 640초 + 첫 블록 어림(1차 집필 100초를 MG_FILL.blockSec 60초로 묶음) × 1.1 > 기한 690초 → 시작하지 않음
  const timed = await runMgFill(mgSpec(baseRows, 3), input, deps(async () => ((timedCalls += 1), { ok: false, stop: false, message: "x" }), { t0: 0, now: () => 640_000, firstMs: 100_000, deadlineMs: 690_000 }));
  assert.equal(timedCalls, 0);
  assert.equal(timed!.rounds[0].skipped?.why, "time");
  assert.equal(timed!.rounds.length, 1, "시간이 없으면 2회차도 없음");
  assert.equal(await runMgFill(mgSpec([[A, bullets("추진내용", ["교육 120명이 마침", "기관 23곳 참여"])]]), input, deps(async () => assert.fail("부르면 안 됨"))), null, "사유가 없으면 AI를 부르지 않음");
});

test("다시 쓰기: 호출 한도(일괄 초안에서 같은 사용자의 1분 5회)에 걸린 블록은 기다린 뒤 다시 불러 받음 — 기다린 시간은 다음 블록 어림(직전 호출 ms)에 넣지 않음, 기한 안에 기다릴 시간이 없으면 예전처럼 라운드를 끝냄", async () => {
  const clock = { t: 0 };
  let n = 0;
  const run = (await runMgFill(baseSpec, input, deps(
    async (_p, t) => {
      n += 1;
      if (n === 1) return { ok: false, stop: true, message: "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요." };
      clock.t += 1000;
      const b = baseSpec.blocks![t.index];
      return { ok: true, output: { block: out({ ...b, items: [...b.items, b.label === "추진내용" ? "직무교육 120명 수료로 현장 역량을 높임" : "참여 기관 23곳으로 늘려 협업 범위를 넓힘"] }), reply: "" }, usage, model: "fake" };
    },
    { now: () => clock.t, sleep: async (ms) => void (clock.t += ms) },
  )))!;
  const r1 = run.rounds[0];
  assert.equal(r1.skipped, null, "한도에 걸려도 라운드를 끝내지 않음");
  assert.ok(r1.results.length >= 2 && r1.results.every((r) => r.ok), JSON.stringify(r1.results));
  assert.equal(r1.results[0].ms, 1000, "기다린 65초는 호출 시간이 아님");
  // 기한(Vercel 690초)이 기다림 + 한 번 더 부를 시간보다 짧으면 기다리지 않음
  // 지금 600초 · 호출마다 30초 — 부를 시간은 있지만(600 + 30 × 1.1 ≤ 690) 기다림 65초를 더하면 넘음
  const tc = { t: 600_000 };
  let m = 0;
  const tight = (await runMgFill(baseSpec, input, deps(
    async () => ((m += 1), (tc.t += 30_000), { ok: false, stop: true, message: "요청이 너무 잦습니다." }),
    { now: () => tc.t, firstMs: 30_000, deadlineMs: 690_000, sleep: async () => assert.fail("기다리면 안 됨") },
  )))!;
  assert.equal(tight.rounds[0].skipped?.why, "limit");
  assert.ok(m >= 1);
});

test("경고·저장 값: 보강한 블록·채운 mm(참고 「분량 보강」), 1차 유지 블록(참고 「분량 보강 실패」), 집필 때만 셈하는 1차 경고는 남기고 다시 점검 경고는 새로", async () => {
  let n = 0;
  const run = (await runMgFill(baseSpec, input, deps(async (_p, t) => {
    n += 1;
    const b = baseSpec.blocks![t.index];
    return { ok: true, output: { block: out({ ...b, items: [...b.items, n === 1 ? "직무교육 120명 수료로 현장 역량을 높임" : "만족도 999건"] }), reply: "" }, usage, model: "fake" };
  })))!;
  const ws = fillWarnings(run);
  assert.match(ws[0], /^분량 보강: 블록 1개\(\d번 「[^」]+」 \+\d+mm\)에 원장·근거 사실을 보탰습니다 — 분량 어림 \d+ → \d+\/510mm/);
  assert.match(ws[1], /^분량 보강 실패: 블록 1개는 1차 글을 유지했습니다\(\d번 「[^」]+」 — 근거 밖 숫자 1개\(999\)\)/);
  for (const w of ws) assert.equal(warningLevel(w), "info", w);
  const first = { spec: baseSpec, warnings: ["구성안: 승인한 짜임 3블록 중 2블록만 같은 순서로 썼습니다 — 다시 만들거나 구성안을 고쳐 주세요."] };
  const patch = mgFillPatch(first, run, input);
  assert.equal(patch.warnings[0], first.warnings[0], "집필 때만 셈하는 경고는 그대로");
  assert.ok(patch.warnings.some((w) => w.startsWith("분량 보강: ")));
  assert.equal(patch.warnings.filter((w) => w.startsWith("분량:")).length, new Set(patch.warnings.filter((w) => w.startsWith("분량:"))).size, "다시 점검 경고가 겹치지 않음");
  assert.ok(patch.spec.blocks!.some((b) => b.items.some((x) => x.includes("120명"))));
  assert.deepEqual(patch.unknownNumbers, []);
  assert.match(fillMessage(run, "saved"), new RegExp(`^ 분량 보강 블록 1\\/2개·${MG_FILL.rounds}회\\(분량 어림 \\d+ → \\d+\\/510mm\\)\\.$`));
  assert.match(fillMessage(run, "conflict"), /그사이 초안이 바뀌어 분량 보강 결과는 저장하지 않았습니다/);
  assert.equal(fillMessage(null, "none"), "");
});

// ---------------------------------------------------------------------------
// 3-2. 라운드·블록 몫·반복 수치(2026-10-29 오후 — 보강 키우기)

/** 부를 때마다 그 블록에 숫자 없는 긴 줄을 하나씩 더 붙여 돌려주는 가짜 AI(앞 라운드에 받은 줄 위에 이어 붙음) — grow에 없는 블록은 그대로(받지 않음) */
const EXTRA = ["현장 의견을 모아 교육 과정의 순서와 실습 비중을 다시 짜서 운영함", "부서별 담당자 협의로 운영 방식을 바꾸고 결과를 공유함", "참여 부서의 요청을 반영해 다음 과정 구성을 고침", "운영 결과를 점검해 미흡한 과정을 보완함"];
/** 홀수 번째 블록에 붙일 다른 줄 — 두 블록에 같은 줄을 붙이면 반복 문장(⑤ 사유)이 생겨 라운드 시험의 후보가 바뀜 */
const EXTRA_ODD = ["신규 입사자 안내 자료를 만들어 첫 주 적응을 도움", "외부 강사 풀을 넓혀 전문 과목 강의를 늘림", "온라인 강좌 신청 절차를 줄여 접수를 쉽게 함", "분기마다 수강 기록을 모아 부서장에게 알림"];
function growCall(spec: ReportSectionSpec, grow: (i: number) => boolean, clock?: { t: number; step: number }) {
  const n = new Map<number, number>();
  return async (_p: BlockPrompt, t: FillTarget): Promise<FillCall> => {
    if (clock) clock.t += clock.step;
    const b = spec.blocks![t.index];
    if (!grow(t.index)) return { ok: true, output: { block: out(b), reply: "" }, usage, model: "fake" };
    const k = (n.get(t.index) ?? 0) + 1;
    n.set(t.index, k);
    return { ok: true, output: { block: out({ ...b, items: [...b.items, ...(t.index % 2 ? EXTRA_ODD : EXTRA).slice(0, k)] }), reply: "" }, usage, model: "fake" };
  };
}
const twoRows: Array<[MgPart, Block]> = [[A, bullets("추진내용", ["교육 체계 개편 추진"])], [B, bullets("추진내용", ["운영 방식 개선"])]];
/** 배정을 지금 어림 + room mm로(0.5쪽 단위가 아니어도 됨 — 판정만 봄) */
const roomSpec = (rows: Array<[MgPart, Block]>, room: number) => mgSpec(rows, (mgSpecHeight(mgSpec(rows)) + room) / PAGE_MM.height);

test("라운드: 1회차 뒤 아직 배정 × 0.9 미만이면 2회차(받은 블록도 다시 후보 — 늘린 줄 위에 이어 씀), 1회차로 0.9에 닿으면 2회차 없음", async () => {
  const far = mgSpec(twoRows, 2);
  const run = (await runMgFill(far, input, deps(growCall(far, () => true))))!;
  assert.ok(MG_FILL.rounds >= 2);
  assert.equal(run.rounds.length, MG_FILL.rounds, "510mm에 한참 모자라 상한 라운드까지");
  assert.deepEqual(run.rounds.map((r) => r.round), Array.from({ length: MG_FILL.rounds }, (_, i) => i + 1));
  assert.deepEqual(run.rounds[1].targets.map((t) => t.index), [0, 1], "몫의 절반에 못 미친 블록은 2회차에 다시 후보");
  assert.ok(run.rounds[1].results.every((r) => r.ok && r.round === 2));
  assert.equal(run.rounds[1].before, run.rounds[0].after);
  assert.ok(run.after > run.rounds[0].after, "2회차도 늘림");
  assert.ok(run.spec.blocks![0].items.length === 1 + MG_FILL.rounds, "라운드마다 한 줄씩 더");
  // 지금 어림이 배정 × 0.9보다 조금 작게(한 줄이면 넘음) — 1회차로 닿아 2회차 없음
  const h = mgSpecHeight(mgSpec(twoRows));
  const near = mgSpec(twoRows, (h / 0.9 + 2) / PAGE_MM.height);
  assert.ok(mgFillReasons(near, card).short);
  const once = (await runMgFill(near, input, deps(growCall(near, () => true))))!;
  assert.equal(once.rounds.length, 1, "목표에 닿으면 멈춤");
  assert.ok(!mgFillReasons(once.spec, card).short);
});

test("라운드 2회차(몫 모으기 — 2026-10-29 저녁): 아직 배정 × 0.9 미만이면 다시 고르고 몫은 남은 분량을 다시 잼 — 1회차에 늘어난 블록보다 줄 수 적은 블록이 먼저 받음", async () => {
  // 남은 분량 40mm(< shareMin × 2) → 1회차는 한 블록에만 몫 40mm
  const spec = roomSpec(twoRows, 40);
  const run = (await runMgFill(spec, input, deps(growCall(spec, () => true))))!;
  const [r1, r2] = run.rounds;
  assert.equal(r1.targets.length, 1, JSON.stringify(r1.targets.map((t) => [t.index, t.share])));
  assert.equal(r1.targets[0].share, r1.reasons.target! - r1.reasons.height, "한 블록에 남은 분량 전부");
  assert.ok(r1.results[0].ok);
  assert.ok(r2 && !r2.cleanup, JSON.stringify(run.rounds.map((r) => [r.before, r.after, r.reasons.target])));
  assert.equal(r2.targets.length, 1);
  assert.notEqual(r2.targets[0].index, r1.targets[0].index, "1회차에 줄이 늘어난 블록보다 줄 수 적은 블록 먼저(1회차에 몫이 없던 블록)");
  assert.equal(r2.targets[0].share, r2.reasons.target! - r2.reasons.height, "남은 분량을 다시 잰 새 몫");
  assert.deepEqual([r1, r2].flatMap((r) => r.targets.map((t) => t.index)).sort(), [0, 1], "1·2회차에 두 블록이 한 번씩 늘어남");
});

test("고르기 all(2회차): 절 몫을 채운 절의 블록도 모자란 절 블록 뒤에 블록 순으로 후보 — 1회차(all 없음)는 모자란 절 블록만, 몫은 그 후보에서 모음", () => {
  // A절 블록 6개(절 몫보다 김 — 서로 닮지 않은 글) · B절 블록 1개(절 몫보다 짧음), 카드 전체는 배정의 약 70%
  const SIX = ["신규 입사자 안내 자료를 만들어 첫 주 적응을 돕고 부서장 면담 일정을 잡음", "외부 강사 풀을 넓혀 전문 과목 강의를 늘리고 강의 평가를 받음", "온라인 강좌 신청 절차를 줄여 접수 화면을 고치고 안내문을 새로 씀", "분기마다 수강 기록을 모아 부서장에게 알리고 미이수자에게 다시 안내함", "현장 실습 장비를 새로 들여 실습 시간을 늘리고 안전 수칙을 고침", "협약 대학과 공동 과정을 열어 학점 인정 범위를 넓히고 교재를 함께 만듦"];
  const rows: Array<[MgPart, Block]> = [...SIX.map((t, i): [MgPart, Block] => [A, bullets(`내용${i}`, [t, `${t}(2차)`, `${t}(3차)`])]), [B, bullets("추진내용", ["운영 개선"])]];
  const h = mgSpecHeight(mgSpec(rows));
  const spec = mgSpec(rows, h / 0.7 / PAGE_MM.height);
  const r = mgFillReasons(spec, card);
  const room = r.target! - r.height;
  assert.ok(r.short && Math.floor(room / MG_FILL.shareMin) === 2, `남은 분량 ${room}mm`);
  assert.deepEqual(pickFillTargets(spec, r).map((t) => [t.index, t.share]), [[6, room]], "1회차: 절 몫보다 모자란 B절 블록만 — 후보가 하나라 남은 분량 전부");
  const all = pickFillTargets(spec, r, [], { all: true });
  assert.deepEqual(all.map((t) => [t.index, t.share]), [[6, Math.floor(room / 2)], [0, Math.floor(room / 2)]], "all: A절 블록도 후보 — 줄 수 적은 6번 → 줄 수 같은 A절은 블록 순, shareMin 이상이 되는 2개에 모음");
  assert.ok(all[1].why === "short" && !all[1].part, "절 몫을 채운 절 블록은 절 모자람 없이(요청 글에 fill.short 없음)");
  assert.doesNotMatch(fillRequestText(P, all[1], blockRoom(spec, all[1].index, all[1].share!)), /절 몫/);
  // 분량 사유가 없으면(빈 칸·반복만) all이어도 더하지 않음
  const even = mgSpec([[A, hollowCards], [A, bullets("추진내용", ["운영 개선"])]]);
  assert.deepEqual(pickFillTargets(even, mgFillReasons(even, card), [], { all: true }).map((t) => t.index), [0]);
});

test("멈춤: Vercel 기한·로컬 전체 상한(MG_FILL.maxSec)이면 그 자리에서 끝(2회차 없음), 시간 어림은 직전 블록 호출 ms", async () => {
  const spec = mgSpec(twoRows, 2);
  // 블록 호출마다 250초: 1회차 0+110 ≤ 690 → 250+275 ≤ 690 → 2회차 첫 블록 500+275 > 690
  const clock = { t: 0, step: 250_000 };
  const vercel = (await runMgFill(spec, input, deps(growCall(spec, () => true, clock), { firstMs: 100_000, deadlineMs: 690_000, now: () => clock.t })))!;
  assert.equal(vercel.rounds.length, 2);
  assert.equal(vercel.rounds[0].results.length, 2);
  assert.deepEqual(vercel.rounds[1].skipped, { why: "time", blocks: [0, 1] });
  // 로컬(기한 Infinity): 보강 시작 + MG_FILL.maxSec초가 기한 — 호출 한 번을 상한의 1/2.4로 두면 2회차 첫 블록(2 step + 1.1 step)이 상한을 넘음
  const c2 = { t: 0, step: Math.round((MG_FILL.maxSec * 1000) / 2.4) };
  const local = (await runMgFill(spec, input, deps(growCall(spec, () => true, c2), { firstMs: 100_000, deadlineMs: Infinity, now: () => c2.t })))!;
  assert.equal(local.rounds[1].skipped?.why, "time");
  assert.equal(res(local).length, 2);
  assert.match(fillWarnings(local).at(-1) ?? "", /^분량 보강: /, "받은 블록은 다른 라운드에서 시간이 모자라도 실패로 적지 않음");
});

test("블록 몫(blockRoom share): 보강은 「지금 줄 + 4줄」 상한 없이 몫 mm까지(불릿 8개 넘어도 한 줄 높이로 이어 셈), 사람 블록 고치기(몫 없음)는 그대로 + 4줄", () => {
  const many = mgSpec([[A, bullets("추진내용", Array.from({ length: 9 }, () => "교육 체계 개편 추진"))]], 6);
  const human = blockRoom(many, 0)!;
  assert.equal(human.max, human.now + 4, "사람 요청은 판면 여유가 커도 4줄까지");
  const big = blockRoom(many, 0, 120)!;
  assert.ok(big.max > big.now + 4, `몫 120mm면 4줄보다 많이: ${big.now} → ${big.max}`);
  const small = blockRoom(many, 0, 30)!;
  assert.ok(small.max > small.now && small.max < big.max, "몫에 비례");
  const cards = mgSpec([[A, evenCards]], 6);
  assert.ok(blockRoom(cards, 0, 150)!.max > blockRoom(cards, 0)!.max, "칸 블록도 몫만큼");
  // 요청 글: 늘릴 줄·불릿 수를 코드가 셈 — 사람 요청 글(몫 없음)은 예전과 같은 글
  const t: FillTarget = { index: 0, why: "short", boxes: [], part: { share: 200, short: 120 }, share: 120, facts: [], refFacts: [], repeats: [], sentences: [], conflicts: [] };
  assert.match(fillRequestText(P, t, big), new RegExp(`약 120mm — 불릿 줄 합 약 ${big.max - big.now}줄 더`));
  const req = { blockIndex: 0, kind: "edit" as const, request: "요청", quote: "" };
  assert.match(blockEditPrompt(P, many, req, { card: "", extra: "" }).tail, new RegExp(`최대 ${human.now + 4}줄까지`));
});

/** 반복 수치 시험 초안: 120명이 0·1·2번(절 둘)에, 1·3번이 「추진성과」 */
const repRows: Array<[MgPart, Block]> = [
  [A, bullets("추진내용", ["직무교육 120명 수료로 현장 역량을 높임"])],
  [A, bullets("추진성과", ["직무교육 120명 수료"])],
  [B, bullets("추진내용", ["교육 120명 운영 경과를 점검함"])],
  [B, bullets("추진성과", ["교육 120명 마침"])],
  [B, block({ kind: "stats", label: "추진성과", cells: [cell("120명", ["수료"]), cell("23곳", ["참여"])] })],
  [B, block({ kind: "quotes", label: "목소리", cells: [cell("담당", ["120명이 함께해 좋았다"])] })],
];

test("반복 수치 남길 자리: 그 수치가 든 「추진성과」 블록(구성안 성과 배정이 맞는 절 먼저 → 블록 순), 없으면 처음 나온 블록 — 기준은 「반복 수치」 경고와 같음", () => {
  const spec = mgSpec(repRows, 3);
  const r = repeatsOf(spec).find((x) => x.key === "120명")!;
  assert.ok(r, JSON.stringify(repeatsOf(spec)));
  assert.equal(r.keep, 1, "배정이 없으면 블록 순 첫 「추진성과」");
  assert.deepEqual(r.others, [0, 2, 3, 4, 5]);
  const plan: FillPlan = {
    materials: [{ id: "m1", kind: "fact", text: "직무교육 120명 수료", quote: "", when: "", from: "" } as any],
    blocks: [{ at: B.key, label: "추진성과", materials: ["m1"] } as any],
    mg: { indicator: "지표", parts: [A, B], outcomes: [{ text: "직무교육 120명 수료", from: "quantitative", figure: true }] },
  };
  assert.equal(repeatsOf(spec, plan).find((x) => x.key === "120명")!.keep, 3, "구성안이 그 성과 재료를 B절 추진성과에 배정 → B절 「추진성과」");
  const noClose = mgSpec([[A, bullets("추진내용", ["교육 120명 운영"])], [B, bullets("추진배경", ["교육 120명 대상"])]], 3);
  assert.deepEqual(repeatsOf(noClose).map((x) => [x.figure, x.keep, x.others]), [["120명", 0, [1]]], "닫는 블록이 없으면 처음 나온 블록, 절 둘이면 블록 둘도 반복");
  assert.deepEqual(repeatsOf(mgSpec([[A, bullets("추진내용", ["교육 120명 운영", "교육 120명 대상"])], [A, bullets("추진배경", ["교육 120명"])]], 3)).length, 0, "한 절 블록 둘은 반복 아님(블록 3개 미만)");
  assert.ok(mgFillReasons(spec, card).repeats.length > 0);
});

test("반복 대상 블록 고르기: 남길 자리 밖의 블록 — 수치 띠·인용·코드가 채운 추진성과는 뺌, 반복 블록에 안 쓴 원장 사실 먼저(같은 사실 두 블록 안 줌), 요청 글에 수치·남길 자리", () => {
  const spec = mgSpec(repRows, 3);
  // 120명·23곳은 초안에 있어 안 쓴 원장 사실이 아님 — 안 쓴 사실 둘을 더한 카드
  const card2 = { ...card, outcome: { ...card.outcome, quantitative: [...card.outcome.quantitative, "∙ 만족도 4.5점 달성", "∙ 협약 15건 체결"] } };
  const ts = pickFillTargets(spec, mgFillReasons(spec, card2), [B.key]);
  const rep = ts.filter((t) => t.repeats.length);
  assert.deepEqual(rep.map((t) => t.index), [0, 2], "수치 띠(4)·인용(5)·코드가 채운 B절 추진성과(3)는 뺌");
  assert.ok(rep.every((t) => t.repeats.some((x) => x.figure === "120명" && x.at === "2번 「추진성과」")));
  const facts = ts.flatMap((t) => t.facts);
  assert.equal(facts.length, new Set(facts).size, "같은 사실을 두 블록에 주지 않음");
  assert.deepEqual(rep.map((t) => t.facts.length), [1, 1], "반복 블록마다 사실 하나씩 먼저(뺀 자리를 채울 사실)");
  const text = fillRequestText(P, rep[0], blockRoom(spec, rep[0].index, rep[0].share ?? undefined));
  assert.match(text, /같은 수치 되풀이 — 이 블록의 120명\(이미 \[2번 「추진성과」\]에 있음\)\. 이 블록에서는 그 수치를 빼고 뒤의 「아직 안 쓴 원장 사실」로 바꿉니다\. 바꿀 사실이 없으면 그 수치만 빼고 문장은 살려 줄 수를 유지합니다\./);
  assert.doesNotMatch(text, /\{\{/);
  // 분량이 넉넉해도(배정 없음) 반복만으로 고름
  const free = mgSpec(repRows);
  assert.deepEqual(pickFillTargets(free, mgFillReasons(free, card)).filter((t) => t.why === "repeat").map((t) => t.index), [0, 2, 3]);
});

test("넘친 평가구분 지표(over — 2026-11-24 SG-1): 어림이 목표의 125%를 넘으면 반복 수치·문장 블록을 고르지 않고 반복 정리 라운드도 부르지 않음, 값 충돌은 그대로 — over가 없거나 125% 이하면 지금 고르기", async () => {
  const spec = mgSpec(repRows);
  const h = mgSpecHeight(spec);
  const vol = (target: number) => () => ({ target, hold: [] as string[] });
  const over = mgFillReasons(spec, card, undefined, [], vol(Math.round(h / 1.3)));
  assert.ok(over.repeats.length > 0, "반복 수치 사유가 있음");
  const tidyOnly = (ts: FillTarget[]) => ts.filter((t) => t.why === "repeat" || t.why === "sentence" || t.repeats.length || t.sentences.length);
  assert.deepEqual(tidyOnly(pickFillTargets(spec, over, [], { over: true })), []);
  assert.deepEqual(pickFillTargets(spec, over, [], { over: true, repeat: true }), [], "반복 정리 라운드 고르기도 빔");
  assert.ok(pickFillTargets(spec, over).some((t) => t.why === "repeat"), "over가 없으면(카드 경로) 그대로 고름");
  assert.ok(pickFillTargets(spec, mgFillReasons(spec, card, undefined, [], vol(Math.round(h))), [], { over: true }).some((t) => t.why === "repeat"), "125% 이하면 고름");
  // 값 충돌(사실 어긋남)은 넘쳐도 고름
  const conflict = { item: "교육 인원", drop: "120명", keep: "130명", why: "더미" };
  const withConflict = { ...over, conflicts: [{ index: 0, conflict }] };
  assert.deepEqual(pickFillTargets(spec, withConflict, [], { over: true, repeat: true }).map((t) => [t.index, t.why, t.repeats.length]), [[0, "conflict", 0]]);
  // runMgFill(분량 함수가 있으면 over): 반복만 남은 넘친 초안은 AI를 부르지 않음
  let calls = 0;
  const run = await runMgFill(spec, { ...input, volume: vol(Math.round(h / 1.3)) }, deps(async (_p, t) => {
    calls += 1;
    return { ok: true, output: { block: out(spec.blocks![t.index]), reply: "" }, usage, model: "fake" };
  }));
  assert.equal(calls, 0, JSON.stringify(run?.rounds.map((r) => r.targets.map((t) => [t.index, t.why]))));
});

test("넘친 평가구분 지표(over — 2026-11-24 SG-9): 어림이 목표의 125%를 넘으면 빈 칸 채우기 블록도 고르지 않음 — 안 넘쳤거나 over가 없으면 고르고, 값 충돌은 넘쳐도 고름", () => {
  const spec = mgSpec(repRows);
  const h = mgSpecHeight(spec);
  const vol = (target: number) => () => ({ target, hold: [] as string[] });
  const base = mgFillReasons(spec, card, undefined, [], vol(Math.round(h / 1.3)));
  const hollow = { ...base, repeats: [], sentences: [], hollow: [{ index: 1, boxes: [{ most: 5, used: 1 } as never] }] };
  assert.deepEqual(pickFillTargets(spec, hollow, [], { over: true }), [], "넘치면 빈 칸 보강 안 함");
  assert.deepEqual(pickFillTargets(spec, hollow).map((t) => [t.index, t.why]), [[1, "hollow"]], "over가 없으면(카드 경로) 고름");
  const fit = { ...hollow, target: Math.round(h) };
  assert.deepEqual(pickFillTargets(spec, fit, [], { over: true }).map((t) => [t.index, t.why]), [[1, "hollow"]], "125% 이하면 고름");
  const conflict = { item: "교육 인원", drop: "120명", keep: "130명", why: "더미" };
  const withConflict = { ...hollow, conflicts: [{ index: 0, conflict }] };
  assert.deepEqual(pickFillTargets(spec, withConflict, [], { over: true }).map((t) => [t.index, t.why]), [[0, "conflict"]], "값 충돌은 넘쳐도 고름");
});

test("받기: 높이가 줄면 안 받음, 배정 × 1.25를 넘게 늘면 안 받음, 반복 수치를 뺐으면 받음(removed), 남겼어도 분량이 늘면 받고 「반복 그대로」, 남기고 그대로면 안 받음", async () => {
  const found = () => true;
  const two = mgSpec([[A, bullets("추진내용", ["교육 체계 개편 추진", "운영 방식을 바꿔 부서 협업을 넓힘"])]], 2);
  const shrink = acceptFill(two, 0, out({ ...two.blocks![0], items: ["교육 체계 개편 추진"] }), input, found, 510);
  assert.equal(shrink.ok, false);
  assert.match(!shrink.ok ? shrink.reason : "", /^높이가 줄어듦/);
  const h = mgSpecHeight(two);
  const over = acceptFill(two, 0, out({ ...two.blocks![0], items: [...two.blocks![0].items, ...EXTRA] }), input, found, Math.round(h));
  assert.match(!over.ok ? over.reason : "", /배정의 125%를 넘음/);
  const spec = mgSpec(repRows, 3);
  const reps = pickFillTargets(spec, mgFillReasons(spec, card)).find((t) => t.index === 0)!.repeats;
  const b0 = spec.blocks![0];
  // 보탠 줄에 다른 절에 있는 수치(23곳 — 수치 띠)를 넣으면 새 반복이라 받지 않으므로 숫자 없는 줄로(새 반복은 아래 「새 반복」 시험)
  const removed = acceptFill(spec, 0, out({ ...b0, items: ["직무교육 과정을 현장 요구에 맞춰 개편함", EXTRA[1]] }), input, found, 765, reps);
  assert.ok(removed.ok && removed.repeats?.removed.includes("120명") && !removed.repeats.kept.length, JSON.stringify(removed));
  const kept = acceptFill(spec, 0, out({ ...b0, items: [...b0.items, EXTRA[1]] }), input, found, 765, reps);
  assert.ok(kept.ok && kept.mm > 0 && kept.repeats?.kept.includes("120명"), JSON.stringify(kept));
  const same = acceptFill(spec, 0, out({ ...b0, items: ["직무교육 120명 수료로 현장 역량을 키움"] }), input, found, 765, reps);
  assert.match(!same.ok ? same.reason : "", /반복 수치\(120명\)를 빼지 않았고 분량도 늘지 않음/);
  // 경고: 「분량 보강」 줄 안에 반복 결과(블록마다 다른 줄을 보탬 — 같은 줄을 여러 블록에 보태면 새 반복이라 받지 않음)
  const run = (await runMgFill(spec, input, deps(async (_p, t) => {
    const b = spec.blocks![t.index];
    return { ok: true, output: { block: out({ ...b, items: [...b.items, [...EXTRA, ...EXTRA_ODD][t.index]] }), reply: "" }, usage, model: "fake" };
  })))!;
  const w = fillWarnings(run)[0];
  assert.match(w, /^분량 보강: [^\n]*1번 「추진내용」 \+\d+mm·반복 그대로 120명/);
  assert.equal(warningLevel(w), "info");
});

// ---------------------------------------------------------------------------
// 3-3. 반복 문장(⑤ — 2026-10-29 S7, 지어낸 글)

const S1 = "교육 과정을 현장 요구에 맞춰 다시 짜고 부서별 운영 방식을 바꿈";
const S2 = "협약 기관과 공동 점검반을 꾸려 분기마다 현장 안전 상태를 살핌";
const S3 = "담당자 의견을 받아 신청 화면의 입력 칸을 절반으로 줄임";
const sentRows: Array<[MgPart, Block]> = [
  [A, bullets("추진내용", [S1, "교육 체계 개편 추진"])],
  [A, bullets("추진성과", [S1])],
  [B, bullets("추진배경", [S2])],
  [B, bullets("추진내용", [S2, "점검 결과를 모아 공유함"])],
  [B, bullets("개선", [S3, "접수 안내문을 고침"])],
  [B, block({ kind: "quotes", label: "목소리", cells: [cell("담당", [S3])] })],
];

test("반복 문장 남길 자리(⑤): 「반복 문장」 경고와 같은 쌍 — 추진성과·띠 쪽 → 다시 쓸 수 없는 쪽(인용) → 처음 나온 블록을 남기고 다른 쪽을 바꿀 블록으로", () => {
  const spec = mgSpec(sentRows);
  const ss = sentencesOf(spec);
  assert.deepEqual(ss.map((x) => [x.index, x.keep, x.at]).sort((a, b) => Number(a[0]) - Number(b[0])), [
    [0, 1, "2번 「추진성과」"],
    [3, 2, "3번 「추진배경」"],
    [4, 5, "6번 「목소리」"],
  ]);
  assert.ok(ss.every((x) => x.text === x.other), "같은 글 쌍");
  assert.equal(mgFillReasons(spec, card).sentences.length, 3);
  assert.deepEqual(sentencesOf(mgSpec([[A, bullets("추진내용", [S1])], [B, bullets("추진내용", [S2])]])), [], "닮지 않은 글은 쌍이 아님");
});

test("반복 문장 고르기·요청 글: 배정이 없어도 반복 문장만으로 고르고(why sentence, 블록 순), 안 쓴 원장 사실을 먼저 주며, 요청 글에 그 문장·남길 자리·바꾸는 법", () => {
  const spec = mgSpec(sentRows);
  const ts = pickFillTargets(spec, mgFillReasons(spec, card));
  assert.deepEqual(ts.map((t) => [t.index, t.why]), [[0, "sentence"], [3, "sentence"], [4, "sentence"]]);
  assert.deepEqual(ts[0].sentences, [{ text: S1, keep: 1, other: S1, at: "2번 「추진성과」" }]);
  assert.deepEqual(ts.map((t) => t.facts.length), [1, 1, 0], "안 쓴 원장 사실 둘을 반복 블록에 하나씩 먼저");
  const text = fillRequestText(P, ts[0], blockRoom(spec, 0));
  assert.ok(text.includes(`비슷한 문장 되풀이 — 이 블록의 「${S1}」(이미 [2번 「추진성과」]에 비슷한 문장이 있음). 같은 주장을 되풀이하지 말고 뒤의 「아직 안 쓴 원장 사실」이나 근거 사실로 바꿉니다. 바꿀 사실이 없으면 이 블록 고유의 구체(대상·수단·시점)로 다시 씁니다. 줄 수는 줄이지 않습니다.`), text);
  assert.match(text, /「같은 수치 되풀이」·「비슷한 문장 되풀이」를 고치는 것 말고는/);
  assert.doesNotMatch(text, /\{\{/);
});

test("반복 문장 받기: 바꿨으면 받음(fixed), 그대로인데 분량도 그대로면 안 받음, 그대로여도 분량이 늘면 받고 경고에 「반복 그대로 「…」」", async () => {
  const found = () => true;
  const spec = mgSpec(sentRows);
  const t0 = pickFillTargets(spec, mgFillReasons(spec, card)).find((t) => t.index === 0)!;
  const b0 = spec.blocks![0];
  const fixed = acceptFill(spec, 0, out({ ...b0, items: ["참여 기관 23곳으로 늘려 협업 범위를 넓히고 공동 과정을 운영함", b0.items[1]] }), input, found, null, [], t0.sentences);
  assert.ok(fixed.ok && fixed.sentences?.fixed[0] === S1 && !fixed.sentences.kept.length, JSON.stringify(fixed));
  const same = acceptFill(spec, 0, out({ ...b0, items: [S1, "교육 체계를 개편"] }), input, found, null, [], t0.sentences);
  assert.match(!same.ok ? same.reason : "", /^반복 문장 1개를 바꾸지 않았고 분량도 늘지 않음$/);
  const grown = acceptFill(spec, 0, out({ ...b0, items: [...b0.items, EXTRA[0]] }), input, found, null, [], t0.sentences);
  assert.ok(grown.ok && grown.mm > 0 && grown.sentences?.kept[0] === S1, JSON.stringify(grown));
  const run = (await runMgFill(spec, input, deps(async (_p, t) => {
    const b = spec.blocks![t.index];
    return { ok: true, output: { block: out({ ...b, items: [...b.items, [...EXTRA, ...EXTRA_ODD][t.index]] }), reply: "" }, usage, model: "fake" };
  })))!;
  const w = fillWarnings(run)[0];
  assert.match(w, /^분량 보강: [^\n]*1번 「추진내용」 \+\d+mm·반복 그대로 「교육 과정을 현장 요구에 맞춰 다시 짜고 부…」/, "블록마다 다른 줄을 보태 분량은 늘었지만 반복 문장은 그대로");
  assert.equal(warningLevel(w), "info");
});

// ---------------------------------------------------------------------------
// 3-4. 연결 근거 사실·되풀이 금지·새 반복·반복 정리(2026-10-29 저녁 — 지어낸 조각·글)

/** 지어낸 연결 조각: 실사 답변(문장 + 표), 2025 보고서 절, 숫자 근거가 아닌 유형 */
const REFS: FillRef[] = [
  { key: "qa-x/3", title: "실사 답변 · 문항 3 · 교육 운영", unitType: "qa_pair", text: "교육 참여 기관은 18곳으로 늘었다. 수료생 교육 만족도는 4.6점이었다.\n내년 교육 인원 200명 확대 계획이다.\n교육 체계 개편 추진 경과를 정리함.\n\n| 구분 | ’24년(개) | ’25년(개) |\n|---|---|---|\n| 교육 과정 수 | 12 | 15 |\n" },
  { key: "rpt-x/2", title: "2025 보고서 · 지표 · 절", unitType: "report_section", text: "직무교육 120명이 수료했다. 외부 강사 31명을 위촉해 운영 협의회를 꾸렸다." },
  { key: "rule-x", title: "편람 · 기준", unitType: "rule_text", text: "평가 기준 점수는 70점이다." },
];

test("연결 근거 사실(linkedFacts): 숫자 근거 유형 조각의 문장·표 행 중 수치가 초안·안 쓴 원장 사실에 없는 것만 — 계획 줄·수치 없는 문장·다른 유형은 뺌, 길면 자름", () => {
  const spec = mgSpec([[A, bullets("추진내용", ["교육 체계 개편 추진"])], [B, bullets("추진내용", ["운영 개선"])]], 3);
  const ledger = unusedLedgerFacts(spec, card);
  const got = linkedFacts(spec, REFS, ledger);
  assert.deepEqual(got.map((x) => x.text), ["교육 참여 기관은 18곳으로 늘었다.", "수료생 교육 만족도는 4.6점이었다.", "교육 과정 수 | 12개 | 15개", "외부 강사 31명을 위촉해 운영 협의회를 꾸렸다."], "200명(계획)·수료 120명(안 쓴 원장 사실과 같은 수치)·수치 없는 문장·편람(숫자 근거 아님)은 뺌");
  assert.equal(got[0].from, "실사 답변 · 문항 3");
  assert.match(got[2].from, /^실사 답변 · 문항 3 표 「구분 \| ’24년\(개\) \| ’25년\(개\)」$/, "표 행은 열 머리 단위를 붙이고 출처에 표 머리");
  assert.deepEqual(mgFillReasons(spec, card, undefined, REFS).refFacts, got, "사유 판정이 같은 목록을 재료로");
  // 초안에 이미 있는 수치는 뺌
  const used = mgSpec([[A, bullets("추진내용", ["참여 기관 18곳"])]], 3);
  assert.ok(!linkedFacts(used, REFS).some((x) => x.text.includes("18곳")));
  // 재료일 뿐 사유가 아님 — 다른 사유가 없으면 보강 안 함
  const none = mgSpec([[A, bullets("추진내용", ["교육 120명이 마침", "기관 23곳 참여"])]]);
  const r = mgFillReasons(none, card, undefined, REFS);
  assert.ok(r.refFacts.length > 0);
  assert.deepEqual(pickFillTargets(none, r), []);
  // 긴 문장은 refFactChars에서 자르고, 자른 글에 수치가 없으면 뺌
  const long = "가".repeat(MG_FILL.refFactChars);
  const cut = linkedFacts(spec, [{ key: "k", title: "실사 답변 · 문항 9", unitType: "qa_part", text: `협약 기관 27곳과 ${long}. ${long} 끝에만 수치 44건이다.` }]);
  assert.equal(cut.length, 1);
  assert.ok(cut[0].text.length === MG_FILL.refFactChars && cut[0].text.endsWith("…") && cut[0].text.startsWith("협약 기관 27곳"));
});

test("연결 근거 사실 나누기: 블록마다 그 절 글과 겹치는 사실 먼저(겹침 0은 안 줌), 블록당 MG_FILL.refFacts개, 한 사실·한 수치는 한 블록에만 · 요청 글에 시점 표지·계획 금지", () => {
  const refs: FillRef[] = [
    { key: "q1", title: "실사 답변 · 문항 1", unitType: "qa_pair", text: ["교육 만족도 조사 응답 410명", "교육 만족도 개선 과제 16건 도출", "교육 만족도 결과 공유 회의 22회", "교육 만족도 조사 문항 35개 운영", "교육 만족도 우수 과정 13개 선정", "교육 만족도 응답 410명 분석"].join("\n") },
    { key: "q2", title: "실사 답변 · 문항 2", unitType: "qa_pair", text: "외부 강사 위촉 31명\n전혀 무관한 시설 공사 계약 57건" },
  ];
  const spec = mgSpec([[A, bullets("추진내용", ["교육 만족도 조사 체계 개편"])], [B, bullets("추진내용", ["외부 강사 위촉 운영"])]], 3);
  const ts = pickFillTargets(spec, mgFillReasons(spec, card, undefined, refs));
  const at = (i: number) => ts.find((t) => t.index === i)!;
  assert.equal(at(0).refFacts.length, MG_FILL.refFacts, "블록당 상한");
  assert.ok(at(0).refFacts.every((x) => x.text.startsWith("교육 만족도")));
  assert.deepEqual(at(1).refFacts.map((x) => x.text), ["외부 강사 위촉 31명"], "겹침 0인 사실(시설 공사)은 어느 블록에도 안 줌");
  const all = ts.flatMap((t) => t.refFacts.map((x) => x.text));
  assert.equal(all.filter((x) => x.includes("410명")).length, 1, "같은 수치(410명)를 가진 사실은 한 블록에만");
  const text = fillRequestText(P, at(0), blockRoom(spec, 0, at(0).share ?? undefined), spec);
  assert.match(text, /이 카드에 연결된 근거 조각의 아직 안 쓴 사실[^\n]*「교육 만족도[^」]*」\(실사 답변 · 문항 1\)/);
  assert.match(text, /시점을 밝혀\(’25년 등\)/);
  assert.match(text, /계획·목표를 한 일처럼 쓰지 않습니다/);
  assert.doesNotMatch(text, /\{\{/);
  assert.doesNotMatch(fillRequestText(P, { ...at(0), refFacts: [] }, null), /연결된 근거 조각/, "사실이 없으면 그 절 없음");
});

test("되풀이 금지 목록(avoidList): 다른 블록의 수치(이 블록에도 있는 수치는 뺌)와 이 블록·준 사실과 겹치는 다른 블록 문장 — 요청 글 fill.avoid", () => {
  const spec = mgSpec([
    [A, bullets("추진내용", ["직무교육 120명 수료로 현장 역량을 높임"])],
    [A, bullets("추진성과", ["참여 기관 23곳으로 협업 범위를 넓힘", "교육 운영 결과를 모아 부서장에게 알림"])],
    [B, bullets("추진내용", ["직무교육 과정 개편을 마치고 120명이 수료함", "외부 강사 31명 위촉"])],
  ], 3);
  const t = pickFillTargets(spec, mgFillReasons(spec, card)).find((x) => x.index === 0) ?? { index: 0, why: "short" as const, boxes: [], share: 30, facts: [], refFacts: [], repeats: [], sentences: [], conflicts: [] };
  const a = avoidList(spec, t);
  assert.deepEqual(a.figures, ["31명", "23곳"], "120명은 이 블록에도 있어 뺌(반복 수치 요청이 다룸) — 다른 절(B)의 31명은 이 블록에 쓰면 바로 반복이라 먼저");
  assert.ok(a.sentences[0].startsWith("「직무교육 과정 개편"), JSON.stringify(a.sentences));
  assert.ok(a.sentences.length <= MG_FILL.avoidSentences);
  const text = fillRequestText(P, t, blockRoom(spec, 0, 30), spec);
  assert.match(text, /다른 블록에 이미 있는 것 — 수치: 31명, 23곳 \/ 문장: 「직무교육 과정 개편/);
  assert.match(text, /같은 수치나 비슷한 문장을 새로 만들면 앱이 이 판을 받지 않습니다/);
  assert.doesNotMatch(fillRequestText(P, t, blockRoom(spec, 0, 30)), /다른 블록에 이미 있는 것/, "초안을 안 주면(시험·예전 호출) 목록 없음");
});

test("새 반복 거절(2026-10-29 저녁): 받은 판이 보강 전에 없던 반복 수치·반복 문장 쌍을 만들면 안 받음 — 반복을 고칠 블록은 반복 수가 줄면 받음", () => {
  const found = () => true;
  const S = "협약 기관과 공동 점검반을 꾸려 분기마다 현장 안전 상태를 살핌";
  const spec = mgSpec([[A, bullets("추진내용", ["교육 120명 운영", S])], [B, bullets("추진내용", ["운영 점검 결과 공유"])]], 3);
  const b1 = spec.blocks![1];
  const fig = acceptFill(spec, 1, out({ ...b1, items: [...b1.items, "직무교육 120명 수료로 현장 역량을 높임"] }), input, found, 765);
  assert.deepEqual(fig, { ok: false, reason: "새 반복(수치 120명)", avoid: { figures: ["120명"], sentences: [] } }, "120명이 절 둘에 — 「반복 수치」 기준, 다음 라운드 목록에 넣을 까닭");
  const sent = acceptFill(spec, 1, out({ ...b1, items: [...b1.items, S] }), input, found, 765);
  assert.deepEqual(sent, { ok: false, reason: "새 반복(문장 1쌍)", avoid: { figures: [], sentences: [S] } }, "상대 쪽(0번 블록) 문장");
  assert.ok(acceptFill(spec, 1, out({ ...b1, items: [...b1.items, EXTRA[0]] }), input, found, 765).ok, "새 반복이 없으면 받음");
  // 반복 둘(120명·15건)을 빼고 새 반복 하나(23곳)를 만든 판: 반복을 고칠 블록이면 반복 수가 2 → 1로 줄어 받음, 아니면 안 받음
  const rows: Array<[MgPart, Block]> = [
    [A, bullets("추진내용", ["교육 120명 마침"])],
    [A, bullets("추진배경", ["협약 15건 마침 · 참여 기관 23곳"])],
    [B, bullets("추진내용", ["운영 점검 결과 공유"])],
    [B, bullets("개선", ["교육 120명 운영 · 협약 15건 체결"])],
  ];
  const rep = mgSpec(rows, 3);
  const reps = pickFillTargets(rep, mgFillReasons(rep, card)).find((t) => t.index === 3)!.repeats;
  assert.deepEqual(reps.map((x) => x.figure).sort(), ["120명", "15건"]);
  const fix = out({ ...rep.blocks![3], items: ["참여 기관 23곳과 교육 과정을 함께 운영함"] });
  const fixed = acceptFill(rep, 3, fix, input, found, 765, reps);
  assert.ok(fixed.ok && fixed.repeats?.removed.length === 2, JSON.stringify(fixed));
  assert.deepEqual(acceptFill(rep, 3, fix, input, found, 765), { ok: false, reason: "새 반복(수치 23곳)", avoid: { figures: ["23곳"], sentences: [] } });
});

test("반복 정리 라운드: 보강 라운드 뒤 반복이 남고 시간이 있으면 반복 블록만 몫 0으로 한 번 더 — 고치면 받고 경고에 「반복 정리」, 반복이 없거나 시간이 없으면 안 돎", async () => {
  const rows: Array<[MgPart, Block]> = [
    [A, bullets("추진내용", ["교육 120명 운영 경과를 점검함"])],
    [A, bullets("추진성과", ["직무교육 120명 수료"])],
    [B, bullets("추진내용", ["교육 120명 마침 보고를 받음"])],
  ];
  // 분량은 넉넉(배정의 95%) — 1회차는 반복 블록만, 2회차 없음
  const h = mgSpecHeight(mgSpec(rows));
  const spec = mgSpec(rows, h / 0.95 / PAGE_MM.height);
  const calls = new Map<number, number>();
  const call = async (_p: BlockPrompt, t: FillTarget): Promise<FillCall> => {
    const n = (calls.get(t.index) ?? 0) + 1;
    calls.set(t.index, n);
    const b = spec.blocks![t.index];
    // 1회차는 그대로(못 받음), 반복 정리에서 수치를 뺌
    const items = n === 1 ? b.items : b.items.map((x) => x.replace("120명 ", ""));
    return { ok: true, output: { block: out({ ...b, items }), reply: "" }, usage, model: "fake" };
  };
  const run = (await runMgFill(spec, input, deps(call)))!;
  assert.deepEqual(run.rounds.map((r) => [r.round, r.cleanup ?? false]), [[1, false], [2, true]]);
  const clean = run.rounds[1];
  assert.deepEqual(clean.targets.map((t) => [t.index, t.why, t.share]), [[0, "repeat", 0], [2, "repeat", 0]], "남길 자리(추진성과) 밖 반복 블록만, 몫 0");
  assert.ok(clean.results.every((r) => r.ok && r.cleanup && r.repeats?.removed.includes("120명")), JSON.stringify(clean.results));
  assert.match(fillWarnings(run)[0], /^분량 보강: [^\n]*1번 「추진내용」 \+0mm·반복 정리·반복 뺌 120명/);
  assert.equal(repeatsOf(run.spec).length, 0);
  // 반복이 없으면 정리 라운드 없음
  const plain = (await runMgFill(mgSpec(twoRows, 2), input, deps(growCall(mgSpec(twoRows, 2), () => true))))!;
  assert.ok(!plain.rounds.some((r) => r.cleanup));
  // 시간이 모자라 보강 라운드가 멈췄으면 정리 라운드 없음
  const timed = (await runMgFill(spec, input, deps(call, { t0: 0, now: () => 640_000, firstMs: 100_000, deadlineMs: 690_000 })))!;
  assert.deepEqual(timed.rounds.map((r) => [r.cleanup ?? false, r.skipped?.why]), [[false, "time"]]);
});

// ---------------------------------------------------------------------------
// 4. 저장 흐름(가짜 DB — draft-store.test.ts와 같은 모양)

function fakeDb(initial: Record<string, any> | null) {
  let row = initial ? { ...initial } : null;
  let tick = 0;
  const calls: string[] = [];
  const db: any = {
    from() {
      return {
        update(patch: Record<string, unknown>) {
          const conds: Record<string, unknown> = {};
          const q: any = {
            eq(k: string, v: unknown) {
              conds[k] = v;
              return q;
            },
            async select() {
              calls.push(`update@${conds.updated_at}`);
              const hit = row && Object.entries(conds).every(([k, v]) => row![k] === v);
              if (!hit) return { data: [], error: null };
              row = { ...row, ...patch, updated_at: `t${++tick}` };
              return { data: [{ updated_at: row.updated_at }], error: null };
            },
          };
          return q;
        },
        insert(values: Record<string, unknown>) {
          return {
            async select() {
              calls.push("insert");
              if (row) return { data: null, error: { code: "23505", message: "duplicate key" } };
              row = { ...values, updated_at: `t${++tick}` };
              return { data: [{ updated_at: row.updated_at }], error: null };
            },
          };
        },
      };
    },
    /** 그 사이 사람이 고침(버전이 바뀜) */
    humanEdit(spec: unknown) {
      row = { ...row, spec, updated_at: `h${++tick}` };
    },
  };
  return { db, get row() { return row; }, calls };
}
const key = { cardId: card.id, year: 2026 };

test("저장 흐름: 1차 저장 → 보강 → 1차 저장 버전 조건으로 갱신", async () => {
  const f = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: 0 }, updated_at: "t0" });
  let seenVersion = "";
  const r = await saveFirstThenFill(f.db, key, { spec: { a: 1 } }, "t0", async () => {
    seenVersion = f.row!.updated_at;
    assert.deepEqual(f.row!.spec, { a: 1 }, "보강 전에 1차 초안이 이미 저장됨");
    return { patch: { spec: { a: 2 } }, value: "run" };
  });
  assert.deepEqual(r, { ok: true, version: "t2", second: "saved", value: "run", message: null });
  assert.equal(seenVersion, "t1");
  assert.deepEqual(f.calls, ["update@t0", "update@t1"], "2차는 1차가 돌려준 버전 조건");
  assert.deepEqual(f.row!.spec, { a: 2 });
});

test("저장 흐름: 보강하는 사이 사람이 고쳤으면 덮지 않고 건너뜀 · 1차 저장이 충돌이면 보강하지 않음 · 보강 결과가 없거나 던지면 1차만", async () => {
  const f = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: 0 }, updated_at: "t0" });
  const r = await saveFirstThenFill(f.db, key, { spec: { a: 1 } }, "t0", async () => {
    f.db.humanEdit({ a: "사람" });
    return { patch: { spec: { a: "보강" } }, value: 1 };
  });
  assert.equal(r.ok && r.second, "conflict");
  assert.equal(r.ok && r.version, "t1", "1차 저장 버전");
  assert.deepEqual(f.row!.spec, { a: "사람" }, "사람이 고친 글이 남음");
  assert.equal(r.ok && r.message, DRAFT_CONFLICT_MSG);

  const g = fakeDb({ card_id: key.cardId, year: 2026, spec: { a: "다른 곳" }, updated_at: "t9" });
  let called = false;
  const c = await saveFirstThenFill(g.db, key, { spec: { a: 1 } }, "t0", async () => ((called = true), null));
  assert.deepEqual(c, { ok: false, conflict: true, message: DRAFT_CONFLICT_MSG });
  assert.equal(called, false, "1차를 못 쓰면 보강(AI)을 부르지 않음");

  const h = fakeDb(null);
  const none = await saveFirstThenFill(h.db, key, { spec: { a: 1 } }, null, async () => null);
  assert.deepEqual(none, { ok: true, version: "t1", second: "none", value: null, message: null });
  assert.deepEqual(h.calls, ["insert"], "보강 결과가 없으면 2차 저장 없음");

  const k = fakeDb({ card_id: key.cardId, year: 2026, spec: {}, updated_at: "t0" });
  const err = await saveFirstThenFill(k.db, key, { spec: { a: 1 } }, "t0", async () => {
    throw new Error("보강 오류");
  });
  assert.equal(err.ok && err.second, "error");
  assert.deepEqual(k.row!.spec, { a: 1 }, "1차는 남음");
});

// ---------------------------------------------------------------------------
// 0. 빠진 구성안 블록 되살리기(2026-10-29 — 집필이 구성안 블록을 통째로 빠뜨림)

const plan = (b: Partial<PlanBlock> & Pick<PlanBlock, "kind" | "at">): PlanBlock => ({ variant: "", label: "", purpose: "", cells: 2, materials: [], figures: [], ...b });
/** 구성안: A절 [추진배경 불릿 · 추진내용 막대 든 수치 표(데이터 블록, m1) · 추진성과], B절 [추진내용 카드 2칸(m2) · 추진성과] */
const missPlan: FillPlan = {
  materials: [
    { id: "m1", kind: "figure", text: "교육 만족도 81점·86점·91점", when: "", source: "첨부", quote: "만족도 81점, 86점, 91점", found: true },
    { id: "m2", kind: "fact", text: "교육 과정 개편과 운영 방식 개선", when: "", source: "카드", quote: "", found: true },
    { id: "m3", kind: "need", text: "참여 인원 자료", when: "", source: "", quote: "", found: false },
  ],
  blocks: [
    plan({ kind: "bullets", label: "추진배경", at: A.key, cells: 1 }),
    plan({ kind: "table", variant: "bars", label: "추진내용", at: A.key, cells: 1, purpose: "만족도 세 해 값을 보임", materials: ["m1", "m3"] }),
    plan({ kind: "bullets", label: "추진성과", at: A.key, cells: 1 }),
    plan({ kind: "cards", variant: "plain", label: "추진내용", at: B.key, purpose: "개편과 운영 개선", materials: ["m2"] }),
    plan({ kind: "bullets", label: "추진성과", at: B.key, cells: 1 }),
  ],
  mg: { indicator: "지표", parts: [A, B] } as any,
};
/** 집필 초안: 두 블록(표·카드)을 빠뜨림 */
const missRows: Array<[MgPart, Block]> = [[A, bullets("추진배경", ["교육 체계 개편 추진"])], [A, bullets("추진성과", ["운영 개선"])], [B, bullets("추진성과", ["현장 호응 확대"])]];
const missSpec = (pages?: number) => mgSpec(missRows, pages);
const missInput: MgFillInput = { ...input, known: "만족도 81점 86점 91점 · 참여율 61% 66% 71%", plan: missPlan };
const SAT_ROWS = [cell("만족도", ["81점", "86점", "91점"]), cell("참여율", ["61%", "66%", "71%"])];
const SAT = block({ kind: "table", variant: "bars", label: "추진내용", items: ["구분", "’24년", "’25년", "’26년"], cells: SAT_ROWS });
const CARDS = block({ kind: "cards", variant: "plain", label: "추진내용", cells: [cell("개편", ["교육 과정을 현장 요구에 맞춰 다시 짬"]), cell("운영", ["운영 방식을 부서 의견으로 다시 정함"])] });
/** 빠진 블록 요청(why missing)에는 모양대로 채운 블록, 그 밖은 그대로(받지 않음) */
const reviveCall = (fill: (shape: string) => Block | null, seen: Array<{ prompt: string; t: FillTarget }> = []) => async (prompt: BlockPrompt, t: FillTarget): Promise<FillCall> => {
  seen.push({ prompt: promptText(prompt), t });
  const b = t.missing ? fill(t.missing.shape) : null;
  return b ? { ok: true, output: { block: out(b), reply: "" }, usage, model: "fake" } : { ok: false, stop: false, message: "부르지 않을 블록" };
};
const byShape = (shape: string) => (shape.includes("막대") ? SAT : CARDS);

test("빠진 블록 찾기: 구성안 짝이 없는 블록만, 데이터 블록 먼저 → 구성안 순 · 자리는 같은 절 앞뒤 짝 사이", () => {
  const spec = missSpec();
  const found = missingBlocks(spec, missPlan);
  assert.deepEqual(found.map((m) => [m.plan, m.shape, m.at, m.data]), [[1, "table:bars", A.key, true], [3, "cards:plain", B.key, false]]);
  assert.equal(missingSlot(spec, missPlan, 1), 1, "A절 추진배경(0)과 추진성과(1) 사이");
  assert.equal(missingSlot(spec, missPlan, 3), 2, "B절 첫 블록(추진성과) 앞");
  assert.equal(missingSlot(spec, missPlan, 0), null, "짝이 있는 블록은 빠진 것이 아님");
});

test("빠진 블록 찾기: 앱이 정리하며 뺀 블록(droppedShapes)·원장 보강한 절의 추진성과·다른 모양으로 쓴 자리·절째 빠진 블록은 빼고 이유가 같음", () => {
  const spec = missSpec();
  // 데이터 블록(table:bars)은 앱이 모양 조건으로 뺐어도 되살림(S2 — 2026-10-29 11회차), 글 블록(cards)은 앱이 뺐으면 되살리지 않음
  assert.deepEqual(missingBlocks(spec, missPlan, [{ kind: "table", variant: "bars" }]).map((m) => m.plan), [1, 3], "앱이 뺀 데이터 블록도 되살림");
  assert.deepEqual(missingBlocks(spec, missPlan, [{ kind: "cards", variant: "plain" }]).map((m) => m.plan), [1], "앱이 뺀 글 블록 하나는 되살리지 않음");
  // 추진성과가 빠진 초안 — 원장 보강(closed)이 채운 절의 추진성과는 빼고, 아닌 절은 되살림 대상
  const noClose = mgSpec([[A, bullets("추진배경", ["교육 체계 개편 추진"])], [A, SAT], [B, CARDS], [B, bullets("추진성과", ["현장 호응 확대"])]]);
  assert.deepEqual(missingBlocks(noClose, missPlan).map((m) => m.plan), [2]);
  assert.deepEqual(missingBlocks(noClose, missPlan, [], [A.key]), [], "원장 보강한 절의 추진성과는 이미 되살린 것");
  // 그 절에 짝 없는 초안 블록(다른 모양)이 있으면 — 글 블록(B절 카드)은 대응 블록이 있다고 봄(되살리면 같은 내용이 둘), 데이터 블록(A절 막대 표)은 그 블록 글에
  // 재료의 묶음 값이 BUNDLE_MIN개 이상 있으면 다른 모양으로 이미 쓴 것(2026-10-29 저녁)
  const shown = mgSpec([[A, bullets("추진배경", ["교육 체계 개편 추진"])], [A, bullets("추진내용", ["교육 만족도가 81점·86점·91점으로 해마다 오름"])], [A, bullets("추진성과", ["운영 개선"])], [B, bullets("추진내용", ["개편 내용 정리"])], [B, bullets("추진성과", ["현장 호응 확대"])]]);
  assert.deepEqual(missingBlocks(shown, missPlan).map((m) => m.plan), [], "A절: 묶음 값이 불릿에 이미 있음 · B절: 글 블록은 보수적으로");
  // 짝 없는 블록에 재료 값이 없거나(「만족도 조사」) 하나뿐이면(묶음을 옮긴 것이 아님) 빠진 데이터 블록을 되살림 — 자리는 앞쪽 짝(추진배경) 바로 뒤
  for (const text of ["만족도 조사", "교육 만족도 91점 달성"]) {
    const other = mgSpec([[A, bullets("추진배경", ["교육 체계 개편 추진"])], [A, bullets("추진내용", [text])], [A, bullets("추진성과", ["운영 개선"])], [B, bullets("추진성과", ["현장 호응 확대"])]]);
    assert.deepEqual(missingBlocks(other, missPlan).map((m) => [m.plan, m.data]), [[1, true], [3, false]], text);
    assert.equal(missingSlot(other, missPlan, 1), 1, text);
  }
  // 재료에 수치가 없는 데이터 블록은 가늠할 수 없어 예전처럼 되살리지 않음
  const noFigure: FillPlan = { ...missPlan, materials: missPlan.materials.map((m) => (m.id === "m1" ? { ...m, text: "교육 만족도 추이", quote: "만족도 추이" } : m)) };
  assert.deepEqual(missingBlocks(mgSpec([[A, bullets("추진배경", ["교육 체계 개편 추진"])], [A, bullets("추진내용", ["만족도 조사"])], [A, bullets("추진성과", ["운영 개선"])], [B, bullets("추진성과", ["현장 호응 확대"])]]), noFigure).map((m) => m.plan), [3]);
  // B절이 통째로 없으면 그 절 블록은 되살리지 않음(절 제목을 못 세움 — 「구성안: 승인한 절」 경고가 알림)
  assert.deepEqual(missingBlocks(mgSpec(missRows.slice(0, 2)), missPlan).map((m) => m.plan), [1]);
});

test("빠진 블록 찾기: 데이터 블록 다음은 PDCA 단계 P·C·A 블록 먼저, 그다음 구성안 순(stage 없는 옛 구성안은 예전 순서)", () => {
  // A절 구성안: 추진배경 · 막대 표(데이터, D) · 카드(D) · 단계 도식(C) · 추진성과 — 초안에는 추진배경·추진성과만
  const st = (on: boolean, stage: string) => (on ? { stage } : {});
  const pdcaPlan = (on: boolean): FillPlan => ({
    ...missPlan,
    blocks: [
      plan({ kind: "bullets", label: "추진배경", at: A.key, cells: 1, ...st(on, "P") }),
      plan({ kind: "table", variant: "bars", label: "추진내용", at: A.key, cells: 1, materials: ["m1"], ...st(on, "D") }),
      plan({ kind: "cards", variant: "plain", label: "추진내용", at: A.key, materials: ["m2"], ...st(on, "D") }),
      plan({ kind: "steps", variant: "row", label: "점검", at: A.key, cells: 3, materials: ["m2"], ...st(on, "C") }),
      plan({ kind: "bullets", label: "추진성과", at: A.key, cells: 1, ...st(on, "C") }),
    ],
    mg: { indicator: "지표", parts: [A] } as any,
  });
  const spec = mgSpec([[A, bullets("추진배경", ["교육 체계 개편 추진"])], [A, bullets("추진성과", ["운영 개선"])]]);
  assert.deepEqual(missingBlocks(spec, pdcaPlan(false)).map((m) => m.plan), [1, 2, 3], "옛 구성안: 데이터 블록 → 구성안 순");
  assert.deepEqual(missingBlocks(spec, pdcaPlan(true)).map((m) => m.plan), [1, 3, 2], "데이터 블록 → 점검(C) → 실행(D)");
});

test("빈 모양: 구성안 종류·모양·칸 수·라벨·배치 그대로, 글·견본 값은 모두 비움", () => {
  const e = emptyBlock(plan({ kind: "table", variant: "bars", label: "추진내용", at: A.key, cells: 2, layout: "full" }));
  assert.equal(blockShapeCode(e), "table:bars");
  assert.equal(e.label, "추진내용");
  assert.equal(e.layout, "full");
  assert.equal(e.cells.length, 2);
  assert.ok([e.title, e.text, ...e.items, ...e.cells.flatMap((c) => [c.head, ...c.bullets]), ...e.series.map((x) => x.value)].every((t) => t === ""), JSON.stringify(e));
  assert.equal(emptyBlock(plan({ kind: "cards", variant: "plain", at: A.key, cells: 3 })).cells.length, 3);
});

test("되살리기: 데이터 블록 먼저 구성안 자리에 끼워 채우고(요청 글 = fill.missing — 라벨·모양·목적·재료·원문, 자료 필요 재료 뺌), 받으면 절 열쇠도 맞고 경고에 「빠진 블록 되살림」", async () => {
  const seen: Array<{ prompt: string; t: FillTarget }> = [];
  const spec = missSpec();
  const run = (await runMgFill(spec, missInput, deps(reviveCall(byShape, seen))))!;
  assert.ok(run);
  assert.ok(run.revived.every((r) => r.ok), JSON.stringify(run.revived));
  assert.deepEqual(seen.map((x) => x.t.why), ["missing", "missing"]);
  assert.ok(seen[0].t.missing!.shape.includes("막대") && !seen[1].t.missing!.shape.includes("막대"), `데이터 블록 먼저 — ${seen.map((x) => x.t.missing!.shape)}`);
  assert.match(seen[0].prompt, /- 요청: 분량 채움 보강 — [^\n]*구성안이 정한 블록인데 집필이 빠뜨려/);
  assert.match(seen[0].prompt, /라벨 「추진내용」 · 모양 [^·]*막대[^·]* · 목적: 만족도 세 해 값을 보임/);
  assert.match(seen[0].prompt, /m1 교육 만족도 81점·86점·91점\(원문 「만족도 81점, 86점, 91점」\)/);
  assert.doesNotMatch(seen[0].prompt, /참여 인원 자료/, "자료 필요 재료는 근거가 아니라 넣지 않음");
  assert.doesNotMatch(seen[0].prompt, /12,345건|’24년", "’25년/, "견본 값은 빈 모양에 없음");
  assert.ok(run.revived.every((r) => r.ok), JSON.stringify(run.revived));
  const kinds = run.spec.blocks!.map((b) => blockShapeCode(b));
  assert.deepEqual(kinds, ["bullets", "table:bars", "bullets", "cards:plain", "bullets"]);
  assert.deepEqual(run.spec.mg!.at, [A.key, A.key, A.key, B.key, B.key]);
  assert.deepEqual(run.revived.map((r) => [r.plan, r.index]), [[1, 1], [3, 3]], "결과 번호는 보강을 마친 초안 번호(뒤에 끼운 블록이 앞 번호를 밀지 않음)");
  assert.equal(run.spec.humanEdits, undefined, "AI 글이라 사람이 고친 블록 표시 없음");
  assert.equal(planAdherence(missPlan, run.spec.blocks!).same, true);
  const ws = fillWarnings(run);
  assert.match(ws[0], /^분량 보강: 빠진 블록 되살림: 2번 「추진내용」 \+\d+mm · 4번 「추진내용」 \+\d+mm\(구성안이 정한 블록을 집필이 빠뜨려 구성안 재료로 채움\) — 분량 어림 \d+ → \d+mm/);
  assert.equal(warningLevel(ws[0]), "info");
  assert.match(fillMessage(run, "saved"), /빠진 블록 2\/2개 되살림/);
  // 구성안 지킴을 다시 셈 — 1차 경고(5블록 중 3블록)는 다 맞아 빠지고 짜임 칩도 5/5
  const first = { spec: { ...spec, plan: { story: "", matched: 3, total: 5 } }, warnings: [mgAdherenceWarning(planAdherence(missPlan, spec.blocks!))!] };
  assert.match(first.warnings[0], /^구성안: 승인한 짜임 5블록 중 3블록만/);
  const patch = mgFillPatch(first, { ...run, spec: { ...run.spec, plan: first.spec.plan } }, missInput);
  assert.ok(!patch.warnings.some((w) => w.startsWith("구성안: 승인한 짜임")), patch.warnings.join("\n"));
  assert.deepEqual(patch.spec.plan, { story: "", matched: 5, total: 5 });
});

test("되살리기: 앱이 모양 조건으로 뺀 데이터 블록을 되살렸으면 「앱이 뺀 블록」에서 덜고 다시 셈 — 다 맞으면 「5블록 중 …만」 경고가 남지 않음(2026-11-25 CE-5 a9 「21블록 중 21블록만」)", async () => {
  const dropped = [{ kind: "table", variant: "bars" }];
  const spec = missSpec();
  const run = (await runMgFill(spec, { ...missInput, dropped }, deps(reviveCall(byShape))))!;
  assert.ok(run.revived.length === 2 && run.revived.every((r) => r.ok), JSON.stringify(run.revived));
  const a = planAdherence(missPlan, spec.blocks!, dropped);
  const first = { spec: { ...spec, plan: { story: "", matched: a.matched, total: a.total } }, warnings: [mgAdherenceWarning(a)!] };
  const patch = mgFillPatch(first, { ...run, spec: { ...run.spec, plan: first.spec.plan } }, { ...missInput, dropped });
  assert.ok(!patch.warnings.some((w) => w.startsWith("구성안: 승인한 짜임")), patch.warnings.join("\n"));
  assert.deepEqual(patch.spec.plan, { story: "", matched: 5, total: 5 });
});

test("되살리기 받기: 하나만 받으면 경고는 새 셈(5블록 중 4블록), 빈 칸이 남거나·근거 밖 숫자·모양이 바뀌거나·배정 125%를 넘으면 빈 모양을 빼고 원래 초안 그대로", async () => {
  const spec = missSpec();
  const one = (await runMgFill(spec, missInput, deps(reviveCall((sh) => (sh.includes("막대") ? SAT : null)))))!;
  assert.deepEqual(one.revived.map((r) => r.ok), [true, false]);
  assert.equal(one.spec.blocks!.length, 4, "못 받은 카드는 빈 모양 없이");
  const patch = mgFillPatch({ spec, warnings: [mgAdherenceWarning(planAdherence(missPlan, spec.blocks!))!] }, one, missInput);
  assert.ok(patch.warnings.includes(mgAdherenceWarning(planAdherence(missPlan, one.spec.blocks!))!), "구성안 지킴 경고를 새로 셈");
  assert.match(patch.warnings.join("\n"), /구성안: 승인한 짜임 5블록 중 4블록만/);
  assert.match(fillWarnings(one).find((w) => w.startsWith("분량 보강 실패"))!, /^분량 보강 실패: 빠진 블록 1개는 되살리지 못했습니다\(「추진내용」\(cards:plain\) — 부르지 않을 블록\)\.$/);
  const cases: Array<[string, Block, RegExp, ReportSectionSpec?]> = [
    ["빈 칸", { ...SAT, cells: [SAT_ROWS[0], cell("참여율", ["61%", "", "71%"])] }, /빈 칸이 남음\(1곳\)/],
    ["근거 밖 숫자", { ...SAT, cells: [SAT_ROWS[0], cell("참여율", ["61%", "66%", "77%"])] }, /근거 밖 숫자 1개\(77%\)/],
    ["모양", { ...SAT, variant: "" }, /모양이 바뀜/],
    // 배정을 지금 어림 바로 위로 — 블록 하나가 통째로 더해지면 125%를 넘음
    ["분량", SAT, /분량이 배정의 125%를 넘음/, mgSpec(missRows, (mgSpecHeight(missSpec()) * 1.01) / PAGE_MM.height)],
  ];
  for (const [name, b, why, sp] of cases) {
    const base = sp ?? spec;
    const run = (await runMgFill(base, missInput, deps(reviveCall((sh) => (sh.includes("막대") ? b : null)))))!;
    assert.equal(run.revived[0].ok, false, name);
    assert.match(run.revived[0].reason ?? "", why, name);
    assert.deepEqual(run.spec.blocks!.map(blockShapeCode), base.blocks!.map(blockShapeCode), `${name}: 원래 초안 그대로(빈 모양 없음)`);
    assert.deepEqual(run.spec.mg!.at, base.mg!.at, name);
  }
});

test("되살리기 멈춤·조건: 기한이면 빠진 블록을 시작하지 않고 라운드도 없음, 호출 한도면 남은 빠진 블록만 멈춤, 구성안이 없으면 되살리지 않음", async () => {
  let calls = 0;
  const timed = (await runMgFill(missSpec(2), missInput, deps(async () => ((calls += 1), { ok: false, stop: false, message: "x" }), { t0: 0, now: () => 640_000, firstMs: 100_000, deadlineMs: 690_000 })))!;
  assert.equal(calls, 0);
  assert.deepEqual(timed.revived.map((r) => [r.ok, r.reason]), [[false, "시간이 모자라 시작하지 않음"], [false, "시간이 모자라 시작하지 않음"]]);
  assert.equal(timed.rounds.length, 0, "시간이 없으면 라운드도 없음");
  const limited = (await runMgFill(missSpec(), missInput, deps(async () => ({ ok: false, stop: true, message: "요청이 너무 잦습니다." }))))!;
  assert.deepEqual(limited.revived.map((r) => r.reason), ["호출 한도(요청이 너무 잦습니다.)", "호출 한도(요청이 너무 잦습니다.)"]);
  assert.equal(await runMgFill(missSpec(), { ...missInput, plan: undefined }, deps(async () => assert.fail("부르면 안 됨"))), null, "구성안이 없으면 빠진 블록을 모름 — 다른 사유도 없으면 보강 없음");
});


test("되살린 뒤 라운드: 1~3 사유는 되살린 초안에서 다시 잼(블록 번호 = 보강을 마친 초안), 되살린 블록은 라운드 결과와 따로", async () => {
  const spec = missSpec(3);
  const calls: FillTarget[] = [];
  const run = (await runMgFill(spec, missInput, deps(async (_p, t) => {
    calls.push(t);
    return reviveCall(byShape)(_p, t);
  })))!;
  assert.ok(run.revived.every((r) => r.ok));
  assert.ok(run.rounds.length > 0, "배정 3쪽이면 분량 부족으로 라운드가 돎");
  assert.equal(run.rounds[0].before, Math.round(run.rounds[0].reasons.height), "1회차 사유는 되살린 초안의 어림");
  assert.ok(run.rounds[0].reasons.height > run.reasons.height, "되살린 블록만큼 1회차 어림이 큼(run.reasons는 보강 전)");
  for (const t of calls.filter((x) => x.why !== "missing")) assert.ok(t.index < run.spec.blocks!.length && run.spec.mg!.at[t.index], `라운드 블록 ${t.index}`);
});

test("평가구분 인자(2026-11-23): 한 쪽 높이 spec.mg.pageMm이 있으면 분량 목표 = 배정 쪽 × 그 값(반이면 목표도 반), 없으면 판면 높이 · 보강 라운드 상한 input.rounds(최소 짜임 1)", async () => {
  const far = mgSpec(twoRows, 2);
  assert.equal(mgFillReasons(far, card).target, Math.round(2 * PAGE_MM.height), "pageMm 없음 = 지금 값");
  const half = { ...far, mg: { ...far.mg!, pageMm: PAGE_MM.height / 2 } };
  assert.equal(mgFillReasons(half, card).target, Math.round(2 * PAGE_MM.height / 2));
  assert.equal(blockRoom(half, 0)!.slack, Math.round(2 * (PAGE_MM.height / 2) - mgSpecHeight(half)), "블록 여유도 같은 한 쪽 높이");
  const one = (await runMgFill(far, { ...input, rounds: 1 }, deps(growCall(far, () => true))))!;
  assert.equal(one.rounds.filter((r) => !r.cleanup).length, 1, "라운드 상한 1이면 2회차 없음");
  const all = (await runMgFill(far, input, deps(growCall(far, () => true))))!;
  assert.equal(all.rounds.filter((r) => !r.cleanup).length, MG_FILL.rounds, "rounds를 안 주면 지금 상한");
});

// ---------------------------------------------------------------------------
// 평가구분 숫자 블록 지키기(2026-11-25 블라인드 비평 C2 「숫자를 흐린 칸」)

const C = part("3.2.가", 3, "나");
const dataTable = block({ kind: "table", variant: "bars", label: "목표 상향", items: ["지표", "’24 목표", "’26 목표"], cells: [cell("조기 개선율", ["50%", "68.6%"]), cell("소요일수", ["4.18일", "2.09일"])] });
const blurSpec = mgSpec([[A, dataTable], [A, bullets("추진내용", ["조기 개선율 68.6% 목표로 상향"])], [B, bullets("추진성과", ["조기 개선율 68.6% 목표 설정"])], [C, bullets("추진내용", ["소요일수 2.09일 목표"])]], 2);

test("평가구분 반복 수치(repeatsOf unit): 숫자 블록(표·막대 표·수치 띠)은 빼는 쪽에 넣지 않음 — 경영관리(unit 없음)는 예전처럼 숫자 블록도 빼는 쪽", () => {
  assert.ok(holdsFigures(dataTable) && holdsFigures({ kind: "stats", variant: "" }) && !holdsFigures({ kind: "bullets", variant: "" }));
  const mg = repeatsOf(blurSpec);
  const r = mg.find((x) => x.figure.includes("68.6"));
  assert.ok(r && r.others.includes(0), "경영관리: 표(0번)도 빼는 쪽 — 지금 그대로");
  const unit = repeatsOf(blurSpec, undefined, true).find((x) => x.figure.includes("68.6"));
  assert.ok(unit, "글 블록이 빼는 쪽으로 남아 사유는 있음");
  assert.equal(unit!.keep, r!.keep, "남길 자리는 같음");
  assert.ok(!unit!.others.includes(0), "표는 빼는 쪽 아님");
  // 숫자 블록과 남길 자리만 가진 수치는 사유가 아님
  const onlyData = mgSpec([[A, dataTable], [B, block({ ...dataTable, label: "추진성과" })], [C, bullets("추진내용", ["다른 글"])]], 2);
  assert.ok(repeatsOf(onlyData, undefined, true).every((x) => x.others.length > 0));
});

test("숫자 칸을 말로 바꿨나(figuresBlurred): 수치가 있던 칸이 말뿐이면 참, 숫자를 지키며 늘리면 거짓, 값 충돌로 버린 값만 있던 칸은 예외", () => {
  const words = block({ ...dataTable, cells: [cell("조기 개선율", ["1차년도 출발 목표", "68.6%"]), cell("소요일수", ["4.18일", "3차년도 하향 목표"])] });
  assert.ok(figuresBlurred(dataTable, words));
  const kept = block({ ...dataTable, cells: [cell("조기 개선율", ["50%(1차년도)", "68.6%(3차년도)"]), cell("소요일수", ["4.18일", "2.09일(임기 말)"])] });
  assert.ok(!figuresBlurred(dataTable, kept));
  assert.ok(!figuresBlurred(dataTable, words, ["50%", "2.09일"]), "버린 값 칸은 말로 바뀌어도 됨");
});

test("보강 받기(acceptFill): 평가구분(subject unit)은 숫자 블록의 숫자 칸을 말로 바꾼 판을 받지 않음, 경영관리는 이 사유로 막지 않음", () => {
  const words = out(block({ ...dataTable, cells: [cell("조기 개선율", ["1차년도 출발 목표", "68.6%"]), cell("소요일수", ["4.18일", "3차년도 하향 목표"])] }));
  const unit = acceptFill(blurSpec, 0, words, { ...input, subject: "unit" }, () => true, null);
  assert.deepEqual(unit, { ok: false, reason: "수치 칸을 말로 바꿈 — 데이터 블록의 숫자는 지우지 않음" });
  const mg = acceptFill(blurSpec, 0, words, input, () => true, null);
  assert.ok(mg.ok || !mg.reason.startsWith("수치 칸을 말로"), "경영관리: 새 사유 없음(지금 그대로)");
});

// ---------------------------------------------------------------------------
// 평가구분 빠진 절 되살리기(2026-11-25 C2 r2 SG-3 — 집필이 승인한 과제1 「추진성과」 절을 통째로 빠뜨림)

const P1 = { ...part("3.1.가", 3, "가"), themeNo: 1, themeTitle: "사업개요" };
const P2 = { ...part("3.2.가", 3, "가"), themeNo: 2, themeTitle: "추진성과" };
const P3 = { ...part("3.3.가", 3, "가"), themeNo: 3, themeTitle: "향후계획" };
const partPlan: FillPlan = {
  materials: [{ id: "m1", kind: "fact", text: "교육 과정 개편과 운영 방식 개선", when: "", source: "카드", quote: "", found: true }],
  blocks: [plan({ kind: "bullets", label: "추진배경", at: P1.key, cells: 1 }), plan({ kind: "bullets", label: "추진성과", at: P2.key, cells: 1, purpose: "성과", materials: ["m1"] }), plan({ kind: "bullets", label: "추진계획", at: P3.key, cells: 1 })],
  mg: { indicator: "지표", parts: [P1, P2, P3] } as any,
};
const partSpec = () => mgSpec([[P1, bullets("추진배경", ["교육 체계 개편 추진"])], [P3, bullets("추진계획", ["’27년 확대 운영"])]], 2);
const fillPart = (shape: string) => (shape.includes("불릿") || shape === "bullets" ? block({ kind: "bullets", label: "추진성과", items: ["교육 과정을 다시 짜 운영 방식을 부서 의견으로 바꿈"] }) : null);

test("빠진 절 찾기·세우기(missingParts·withPart): 초안에 없는 구성안 절(블록 있는 것) — 성과 대주제 먼저, 세울 자리는 앞 구성안 절 뒤(절 순서·블록 자리)", () => {
  const spec = partSpec();
  assert.deepEqual(missingParts(spec, partPlan).map((p) => p.key), [P2.key]);
  const two = mgSpec([[P1, bullets("추진배경", ["개편"])]], 2);
  assert.deepEqual(missingParts(two, partPlan).map((p) => p.key), [P2.key, P3.key], "성과 대주제(추진성과) 먼저");
  const w = withPart(spec, partPlan, P2);
  assert.deepEqual(w.spec.mg!.parts.map((p) => p.key), [P1.key, P2.key, P3.key]);
  assert.equal(w.pos, 1, "P1 마지막 블록 다음");
  assert.equal(w.spec.blocks!.length, spec.blocks!.length, "블록은 부르는 쪽이 끼움");
});

test("빠진 절 되살리기(runMgFill): 평가구분은 그 절 첫 구성안 블록을 빈 모양으로 끼워 채우고 절을 세움 → 「승인한 절」 경고를 다시 셈(다 쓰면 뺌) · 경영관리(subject 없음)는 절째 되살리지 않음(지금 그대로)", async () => {
  const seen: Array<{ prompt: string; t: FillTarget }> = [];
  const unitIn: MgFillInput = { ...input, plan: partPlan, subject: "unit" };
  const run = await runMgFill(partSpec(), unitIn, deps(reviveCall(fillPart, seen)));
  assert.ok(run);
  assert.deepEqual(run.spec.mg!.parts.map((p) => p.key), [P1.key, P2.key, P3.key]);
  assert.equal(run.spec.mg!.at[1], P2.key);
  assert.equal(run.spec.blocks![1].label, "추진성과");
  const r = run.revived.find((x) => x.part);
  assert.ok(r?.ok, JSON.stringify(run.revived));
  assert.match(seen[0].prompt, /「이번 요청 — 블록 고치기」/);
  const first = { spec: partSpec(), warnings: ["구성안: 승인한 절 3개 중 1개(평가내용 3 · 대주제 2 · 가. 가 절)를 쓰지 않았습니다 — 다시 만들거나 구성안을 고쳐 주세요."] };
  const patched = mgFillPatch(first, run, unitIn);
  assert.ok(!patched.warnings.some((w) => w.startsWith("구성안: 승인한 절 ")), "절을 다 썼으면 경고를 뺌");
  assert.ok(fillWarnings(run).some((w) => w.includes("빠진 절 다시 세움")));
  // 경영관리: 절째 빠진 것은 지금처럼 건드리지 않음
  const mgRun = await runMgFill(partSpec(), { ...input, plan: partPlan }, deps(reviveCall(fillPart)));
  assert.ok(!mgRun || mgRun.spec.mg!.parts.length === 2);
  assert.ok(!mgRun || !mgRun.revived.some((x) => x.part));
});

// ---------------------------------------------------------------------------
// 평가구분 평가내용별 부족(lack — 2026-11-25 CE-5 a8: 평가내용 1·2·3 = −29%·+12%·−11%인데 전체 94%라 평가내용 1이 한 번도 보강되지 않음)

/** 안 쓴 원장 사실이 없는 카드(분량 사유만 봄) */
const bare = { ...card, outcome: { quantitative: [], qualitative: [] } };
const D = part("5.1.가", 5, "가");
const MANY = ["계약 공고 기간을 늘려 중소업체 입찰 기회를 넓히고 서류를 간소화함", "청사 에너지 사용량을 층마다 재어 냉난방 시간을 조정함", "노후 장비 교체 순서를 정해 예산을 나누고 고장 이력을 관리함", "감사 지적 이력을 자료실에 올려 같은 실수를 막음", "회의 자료를 전자문서로 바꿔 종이 사용을 줄임", "협력업체 대금을 빨리 지급하고 하도급 실태를 살핌"];
/** A(평가내용 3)는 짧고 B(평가내용 4)는 길고 D(평가내용 5)는 짧음 */
const lackRows: Array<[MgPart, Block]> = [
  [A, bullets("추진배경", ["체계 개편 추진"])],
  [A, bullets("추진내용", ["과정 개편안을 마련하고 담당 부서를 정함", "일정표를 나눔"])],
  [B, bullets("추진내용", MANY.slice(0, 3).flatMap((t) => Array.from({ length: 8 }, () => t)))],
  [B, bullets("향후계획", MANY.slice(3).flatMap((t) => Array.from({ length: 8 }, () => t)))],
  [D, bullets("추진내용", ["민원 창구를 한곳으로 모음", "처리 기한을 새로 정함"])],
];
/** 한 평가내용만 남긴 어림(mm) */
const itemMm = (s: ReportSectionSpec, p: MgPart) => {
  const keep = s.mg!.at.flatMap((k, i) => (k === p.key ? [i] : []));
  return mgSpecHeight({ ...s, blocks: keep.map((i) => s.blocks![i]), mg: { ...s.mg!, parts: [p], at: keep.map(() => p.key) } });
};
/** 평가내용별 배정(mm) → 분량 함수(쪽 근거 「전년 기준」) */
const itemVol = (mm: Array<[MgPart, number]>) => evFillVolume(mm.map(([p, x]) => ({ no: p.evalNo, title: p.evalTitle, pages: x / PAGE_MM.height })), "전년 기준");
const lackReasons = (s: ReportSectionSpec, mm: Array<[MgPart, number]>) => mgFillReasons(s, bare, undefined, [], itemVol(mm));
/** 평가내용 3(A)은 need mm 모자라고 5(D)는 맞고, 4(B)가 넘쳐 전체는 배정의 rate — B 배정 = 전체 배정에서 나머지를 뺀 값 */
const lackPlan = (s: ReportSectionSpec, need: number, rate: number): Array<[MgPart, number]> => {
  const a = itemMm(s, A) + need;
  const d = itemMm(s, D) * 1.02;
  return [[A, a], [B, mgSpecHeight(s) / rate - a - d], [D, d]];
};

test("고르기 lack(평가구분): 전체는 94%로 차도 모자란 평가내용의 절 블록을 골라 모자란 mm를 몫으로 줌 — 다른 절은 안 뽑힘 · 배정 125%를 넘었거나 반복 정리면 안 뽑힘 · lack이 비면 지금 고르기", () => {
  const spec = mgSpec(lackRows);
  const need = 80;
  const r = lackReasons(spec, lackPlan(spec, need, 0.94));
  assert.equal(r.short, false, JSON.stringify([r.height, r.target]));
  assert.deepEqual(Object.keys(r.lack ?? {}), [A.key]);
  assert.deepEqual(r.hold, [B.key], "넘친 평가내용");
  const ts = pickFillTargets(spec, r, [], { over: true });
  assert.deepEqual(ts.map((t) => [t.index, t.why, t.share]), [[0, "short", need / 2], [1, "short", need / 2]], "모자란 평가내용의 두 블록이 shareMin 이상 몫 — B·D절 블록은 안 뽑힘");
  const own = ts[0].part!.share - need;
  assert.ok(ts.every((t) => t.part?.short === need), "요청 글 fill.short 값 = 그 절의 모자람");
  assert.ok(own > 0 && own < itemMm(spec, A), "절 몫 = 지금 절 블록 높이 + 모자람");
  assert.match(fillRequestText(P, ts[0], blockRoom(spec, 0, ts[0].share!)), new RegExp(`절 몫\\(약 ${own + need}mm\\)보다 약 80mm 모자랍니다`));
  // 모자람이 shareMin 두 배보다 작으면 줄 수 적은 블록 하나에 모음
  assert.deepEqual(pickFillTargets(spec, lackReasons(spec, lackPlan(spec, 50, 0.94))).map((t) => [t.index, t.share]), [[0, 50]]);
  // 전체가 125%를 넘으면 안 뽑힘, 반복 정리 라운드는 lack을 보지 않음
  const full = { ...r, target: Math.round(r.height / 1.3) };
  assert.deepEqual(pickFillTargets(spec, full, [], { over: true }), []);
  assert.deepEqual(pickFillTargets(spec, full), [], "over를 안 줘도");
  assert.deepEqual(pickFillTargets(spec, r, [], { over: true, repeat: true }), []);
  // lack이 비면(열쇠 없음) 사유도 고르기도 지금 그대로
  assert.deepEqual(pickFillTargets(spec, { ...r, lack: undefined }, [], { over: true }), []);
});

test("고르기 lack: 전체도 부족하면 모자란 평가내용이 먼저 몫을 받고 나머지 남은 분량만 다른 절로(합이 남은 분량을 넘지 않음) · 다른 까닭으로 고른 블록은 까닭 그대로 몫만 · 절에 빈 칸 블록뿐이면 그 블록이 몫을 받음", () => {
  const spec = mgSpec(lackRows);
  const a = itemMm(spec, A) + 70;
  const d = itemMm(spec, D) + 35;
  const mm: Array<[MgPart, number]> = [[A, a], [B, itemMm(spec, B) + 1], [D, d]];
  const r0 = lackReasons(spec, mm);
  const r = { ...r0, lack: { [A.key]: r0.lack![A.key] } };
  assert.equal(r.short, true);
  const room = r.target! - r.height;
  const ts = pickFillTargets(spec, r, [], { over: true });
  const inA = ts.filter((t) => spec.mg!.at[t.index] === A.key);
  const sumA = inA.reduce((n, t) => n + t.share!, 0);
  assert.equal(sumA, 70, "모자란 평가내용이 먼저");
  const others = ts.filter((t) => spec.mg!.at[t.index] !== A.key);
  assert.deepEqual(others.map((t) => t.share), [d - itemMm(spec, D)], "나머지 남은 분량은 다른 평가내용(D) 블록에 그 평가내용의 남은 몫까지만(itemRoom)");
  assert.ok(sumA + others.reduce((n, t) => n + t.share!, 0) <= room, "두 번 주지 않음");
  // 다른 까닭으로 이미 고른 블록(값 충돌) — 까닭은 그대로, 몫만
  const conflict = { item: "과정", drop: "체계 개편", keep: "제도 개편", why: "" };
  const c = pickFillTargets(spec, { ...r, conflicts: [{ index: 0, conflict }] }, [], { over: true }).find((t) => t.index === 0)!;
  assert.deepEqual([c.why, c.share, c.part], ["conflict", 35, undefined]);
  // 절에 고를 블록이 빈 칸 블록뿐이면 그 블록이 몫을 받음(다른 블록이 있으면 빈 칸 블록은 몫 0)
  const only = mgSpec([[A, hollowCards], ...lackRows.slice(2)]);
  const h = pickFillTargets(only, lackReasons(only, lackPlan(only, 60, 0.94)), [], { over: true }).find((t) => t.index === 0)!;
  assert.deepEqual([h.why, h.share], ["hollow", 60]);
  const both = mgSpec([[A, hollowCards], [A, lackRows[0][1]], ...lackRows.slice(2)]);
  const bt = pickFillTargets(both, lackReasons(both, lackPlan(both, 60, 0.94)), [], { over: true });
  assert.deepEqual(bt.filter((t) => t.index < 2).map((t) => [t.index, t.why, t.share]), [[0, "hollow", 0], [1, "short", 60]]);
});

test("고르기 lack: 한 평가내용의 절이 많고 모자람이 적으면 절마다 흩지 않고 shareMin 이상으로 모음(줄 수 적은 블록 먼저)", () => {
  const parts = ["가", "나", "다", "라"].map((m, i): MgPart => ({ ...part(`3.${i + 1}.${m}`, 3, m), themeNo: i + 1 }));
  const spec = mgSpec([...parts.map((p, i): [MgPart, Block] => [p, bullets(`내용${i}`, i === 2 ? [EXTRA[0]] : [EXTRA_ODD[i], "짧은 줄"])]), ...lackRows.slice(2)]);
  const base = lackReasons(spec, [[B, itemMm(spec, B)], [D, itemMm(spec, D)]]);
  const r = { ...base, target: Math.round(mgSpecHeight(spec)), short: false, hold: [B.key], lack: Object.fromEntries(parts.map((p) => [p.key, 14])) };
  const ts = pickFillTargets(spec, r, [], { over: true });
  assert.deepEqual(ts.map((t) => [t.index, t.share]), [[2, 56]], "14mm × 4절 = 56mm를 줄 수 적은 블록 하나에(호출 4번 대신 1번)");
  assert.equal(ts[0].part!.short, 56, "요청 글의 모자람도 준 몫");
  // 절마다 shareMin 이상이면 절마다 하나씩
  const wide = pickFillTargets(spec, { ...r, lack: Object.fromEntries(parts.map((p) => [p.key, 40])) }, [], { over: true });
  assert.deepEqual(wide.map((t) => [t.index, t.share]), [[0, 40], [1, 40], [2, 40], [3, 40]]);
});

test("라운드 lack(runMgFill): 전체는 차고 모자란 평가내용만 남으면 최대 2회(2회차는 그 몫을 받은 블록만 — 빈 칸 블록을 다시 안 부름), 풀리면 1회, 라운드 상한 1이면 1회 · 반복 정리는 예전대로 몫 0", async () => {
  const spec = mgSpec([...lackRows, [D, hollowCards]]);
  const vol = (mm: Array<[MgPart, number]>) => ({ ...input, card: bare, volume: itemVol(mm) });
  // B가 넘쳐 전체는 찬 채 A만 크게 모자람(한 줄씩 늘어도 −25% 밖)
  const run = (await runMgFill(spec, vol(lackPlan(spec, 200, 0.96)), deps(growCall(spec, (i) => i <= 1))))!;
  const fills = run.rounds.filter((r) => !r.cleanup);
  assert.equal(fills.length, 2, JSON.stringify(run.rounds.map((r) => [r.round, r.reasons.short, r.reasons.lack, r.targets.map((t) => t.index)])));
  assert.ok(fills.every((r) => !r.reasons.short && r.reasons.lack), "두 라운드 모두 전체는 참");
  assert.ok(fills[0].targets.some((t) => t.index === 5 && t.why === "hollow"), "1회차는 빈 칸 블록도");
  assert.deepEqual(fills[1].targets.map((t) => t.index).sort(), [0, 1], "2회차는 모자란 평가내용 블록만");
  assert.ok(fills[1].results.every((r) => r.ok), JSON.stringify(fills.map((r) => r.results.map((x) => [x.index, x.ok, x.mm, x.reason]))));
  assert.ok(itemMm(run.spec, A) > itemMm(spec, A));
  assert.equal(itemMm(run.spec, B), itemMm(spec, B), "넘친 평가내용은 그대로");
  // 1회로 풀리면(배정의 90% 이상) 2회차 없음
  const need = Math.ceil(itemMm(spec, A) / 9) + 2;
  const once = (await runMgFill(spec, vol(lackPlan(spec, need, 0.96)), deps(growCall(spec, (i) => i <= 1))))!;
  assert.ok(once.rounds[0].reasons.lack, "1회차에는 모자람");
  assert.equal(once.rounds.filter((r) => !r.cleanup).length, 1);
  assert.ok(!mgFillReasons(once.spec, bare, undefined, [], vol(lackPlan(spec, need, 0.96)).volume).lack);
  // 최소 짜임의 라운드 상한(1)은 그대로
  const min = (await runMgFill(spec, { ...vol(lackPlan(spec, 200, 0.96)), rounds: 1 }, deps(growCall(spec, (i) => i <= 1))))!;
  assert.equal(min.rounds.filter((r) => !r.cleanup).length, 1);
  // 모자란 평가내용이 남아도 반복 정리 라운드는 반복 블록만 몫 0(lack 블록을 더 부르지 않음)
  const rep = mgSpec([...lackRows, ...[A, B, D].map((p, i): [MgPart, Block] => [p, bullets(`반복${i}`, [["교육 340명이 마침", "수료 인원 340명을 넘김", "과정에 340명이 참여"][i]])])].sort((x, y) => x[0].evalNo - y[0].evalNo));
  const rr = (await runMgFill(rep, vol(lackPlan(rep, 200, 0.96)), deps(async () => ({ ok: false, stop: false, message: "가짜 실패" }))))!;
  const clean = rr.rounds.filter((r) => r.cleanup);
  assert.equal(clean.length, 1);
  assert.ok(clean[0].reasons.lack && clean[0].targets.length > 0 && clean[0].targets.every((t) => t.repeats.length > 0 && t.share === 0));
  assert.equal(rr.rounds.length, 3, "보강 2회 + 반복 정리");
});

test("경영관리(분량 함수 없음)는 lack과 무관: 사유에 lack 열쇠가 없고 고르기·몫이 예전 셈(남은 분량 ÷ 늘릴 블록) 그대로, 받기도 평가내용별 125%를 보지 않음", () => {
  const spec = mgSpec(lackRows, 2);
  const r = mgFillReasons(spec, card);
  assert.ok(!("lack" in r) && !("hold" in r));
  const ts = pickFillTargets(spec, r);
  assert.deepEqual(pickFillTargets(spec, { ...r, lack: {} }), ts, "빈 lack = 지금 고르기");
  const room = r.target! - r.height;
  const grow = ts.filter((t) => t.why !== "hollow" && t.share! > 0);
  assert.ok(grow.length > 0);
  assert.ok(grow.every((t) => t.share === Math.floor(room / grow.length)));
  const b0 = spec.blocks![0];
  assert.equal(acceptFill(spec, 0, out({ ...b0, items: [...b0.items, ...EXTRA] }), input, () => true, r.target).ok, true);
});

test("받기(평가구분): 늘려서 그 평가내용이 배정의 125%를 넘게 되면 안 받음 — 그 안이면 받음, 높이가 그대로면 보지 않음", () => {
  const spec = mgSpec(lackRows);
  const b0 = spec.blocks![0];
  const more = out({ ...b0, items: [...b0.items, ...EXTRA] });
  const a = itemMm(spec, A);
  const grown = itemMm({ ...spec, blocks: spec.blocks!.map((b, i) => (i === 0 ? { ...b, items: [...b.items, ...EXTRA] } : b)) }, A);
  assert.ok(grown > (a + 1) * 1.25);
  const target = Math.round(mgSpecHeight(spec) * 2);
  const vol = (mm: number) => ({ ...input, volume: itemVol([[A, mm], [B, 1000], [D, 1000]]) });
  assert.deepEqual(acceptFill(spec, 0, more, vol(a + 1), () => true, target), { ok: false, reason: "평가내용 분량이 상한(배정의 125%, 규정이면 100%)을 넘음" });
  assert.equal(acceptFill(spec, 0, more, vol(grown), () => true, target).ok, true);
});


// ---------------------------------------------------------------------------
// 2026-12-11 평가구분 초안 개선 고치기(FA — EC#1·#3)

test("첫 블록 어림(EC#1): 집필이 길어도(CE-1 458초) 첫 보강 블록은 MG_FILL.blockSec까지로 어림 — Vercel 기한 690초 안이면 보강이 돎(예전엔 470 + 458 × 1.1 > 690으로 0건)", async () => {
  let calls = 0;
  const run = (await runMgFill(mgSpec(twoRows, 2), input, deps(async () => ((calls += 1), { ok: false, stop: false, message: "x" }), { t0: 0, now: () => 470_000, firstMs: 458_000, deadlineMs: 690_000 })))!;
  assert.ok(calls > 0);
  assert.notEqual(run.rounds[0].skipped?.why, "time");
  // 집필이 블록 상한보다 짧으면 그 값 그대로(640 + 40 × 1.1 ≤ 690 → 돎, 640 + 60 × 1.1 > 690)
  let short = 0;
  await runMgFill(mgSpec(twoRows, 2), input, deps(async () => ((short += 1), { ok: false, stop: false, message: "x" }), { t0: 0, now: () => 640_000, firstMs: 40_000, deadlineMs: 690_000 }));
  assert.ok(short > 0);
});

test("되풀이 금지 목록(EC#3): 이 블록에 쓰면 바로 반복이 되는 수치(다른 절에 있음)는 상한(20) 없이 전부 먼저, 지난 라운드 「새 반복」 까닭(다른 블록 문장)은 겹침 순 목록 밖이어도 다음 라운드 그 블록 목록 맨 앞에", async () => {
  // A절 한 블록에 수치 25개(B절 블록에 쓰면 절 둘 — 바로 반복), B절 다른 블록에 같은 절 수치 하나(한 번 더 써도 반복 아님)
  const figs = Array.from({ length: 25 }, (_, i) => `과정 ${i + 1}차 수료 ${100 + i}명`);
  const many = mgSpec([[A, bullets("추진배경", figs)], [B, bullets("추진내용", ["운영 점검 결과 공유", "협력 기관 77곳 참여"])], [B, bullets("개선", ["운영 방식 개선"])]], 6);
  const t = { index: 2, why: "short" as const, boxes: [], share: 30, facts: [], refFacts: [], repeats: [], sentences: [], conflicts: [] };
  const a = avoidList(many, t);
  assert.equal(a.figures.length, 25, "바로 반복이 될 수치 25개 전부(예전 상한 20 — 124명이 빠졌음)");
  assert.ok(a.figures.includes("124명") && !a.figures.includes("77곳"), "같은 절 수치(블록 둘 — 반복 아님)는 뒤라 상한에 밀림");
  assert.deepEqual(avoidList(many, { ...t, avoid: { figures: ["77곳"], sentences: [] } }).figures[0], "77곳", "까닭 수치는 맨 앞");
  // 라운드: 1번 블록이 0번 블록 문장 S를 그대로 써 1회차에 「새 반복(문장 1쌍)」 → 2회차 1번 블록 요청 글 목록에 S(1번 블록 글과 겹침이 없어 예전 목록엔 없음)
  const S = "협약 기관과 공동 점검반을 꾸려 분기마다 현장 안전 상태를 살핌";
  const spec = mgSpec([[A, bullets("추진내용", ["교육 마침", S])], [B, bullets("개선", ["운영 방식 개선"])]], 6);
  const seen: string[] = [];
  const run = (await runMgFill(spec, { ...input, card: bare }, deps(async (p, x) => {
    if (x.index !== 1) return { ok: false, stop: false, message: "가짜 실패" };
    seen.push(JSON.stringify(p));
    const b = spec.blocks![1];
    return { ok: true, output: { block: out({ ...b, items: [...b.items, S] }), reply: "" }, usage, model: "fake" };
  })))!;
  const tries = run.rounds.flatMap((r) => r.results.filter((x) => x.index === 1).map((x) => x.reason));
  assert.ok(tries.length >= 2 && tries.every((why) => why === "새 반복(문장 1쌍)"), JSON.stringify(tries));
  assert.doesNotMatch(seen[0], /협약 기관과 공동 점검반/, "1회차 목록에는 없음");
  assert.match(seen[1], /문장: 「협약 기관과 공동 점검반/, "2회차는 거절 까닭 문장이 맨 앞");
  assert.deepEqual(run.rounds[1].targets.find((x) => x.index === 1)?.avoid, { figures: [], sentences: [S] });
});
