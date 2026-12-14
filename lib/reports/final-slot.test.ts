// 최종본 조판 자리 모양(final-slot.ts)과 작업용 사본 그리기(sectionDocument head·mgCont) 시험 — 가상 과제만
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { Block } from "./blocks.ts";
import { type BusinessItem, layoutBusiness } from "./business-layout.ts";
import { headMismatch, omittedHeadLines, readSlot, sameSlot, slotFromContext, slotHeadDiff, slotHtmlOptions, slotLabel, slotOfCard } from "./final-slot.ts";
import { sectionBodyHtml, sectionDocument } from "./section-html.ts";
import type { ReportSectionSpec } from "./section.ts";

const blk = (label: string): Block => ({ kind: "bullets", label, title: "", variant: "", text: "", items: [`${label} 내용 문장`], cells: [], rows: [], series: [], badge: "" });

function bizSpec(taskNo: string): ReportSectionSpec {
  return {
    version: 3,
    card: { id: `주요사업1/${taskNo}`, taskNo, title: `과제 ${taskNo}` },
    business: { no: 1, name: "가상 대상사업" },
    task: { no: "1-1", title: "가상 실행과제", bp: false },
    sub: { mark: "가", title: `소항목 ${taskNo}`, markers: [] },
    rows: [],
    results: ["가상 추진성과 문장"],
    caption: "",
    blocks: [blk("추진배경")],
    module: 0.5,
  };
}

function mgSpec(parts: Array<[number, number, string]>): ReportSectionSpec {
  return {
    ...bizSpec("9-1"),
    card: { id: "경영관리9/9-1", taskNo: "9-1", title: "가상 경영관리 과제" },
    business: { no: 0, name: "" },
    task: { no: "", title: "", bp: false },
    results: [],
    blocks: parts.map(() => blk("추진내용")),
    mg: {
      indicator: "가상 지표",
      parts: parts.map(([evalNo, themeNo, mark], i) => ({ key: `${evalNo}.${themeNo}.${mark || 0}`, evalNo, evalTitle: `평가내용 ${evalNo}`, themeNo, themeTitle: `대주제 ${themeNo}`, mark, title: mark ? `절 ${i + 1}` : "", story: "", why: "" })),
      at: parts.map(([e, t, m]) => `${e}.${t}.${m || 0}`),
    },
  } as unknown as ReportSectionSpec;
}

const item = (taskNo: string, sort: number, section: string, subsection: string | null, spec: ReportSectionSpec | null = null, included = true): BusinessItem => ({
  cardId: `c-${taskNo}`, uid: `u-${taskNo}`, taskNo, title: taskNo, section, subsection, sort, pages: 1, included, spec, sourceRev: null, dataRev: null,
});

test("slotOfCard 주요사업: 대상사업이 바뀌면 all, 실행과제가 바뀌면 task, 같으면 sub — 뺀 과제·없는 과제는 null", () => {
  const items = [item("1-가", 0, "대상사업1", "1-1. 가"), item("1-나", 1, "대상사업1", "1-1. 가"), item("1-다", 2, "대상사업1", "1-2. 나"), item("2-가", 3, "대상사업2", "2-1. 다"), item("2-나", 4, "대상사업2", "2-1. 다", null, false)];
  const lay = layoutBusiness(items);
  assert.deepEqual(["1-가", "1-나", "1-다", "2-가"].map((t) => slotOfCard(lay, `c-${t}`)), [{ head: "all" }, { head: "sub" }, { head: "task" }, { head: "all" }]);
  assert.equal(slotOfCard(lay, "c-2-나"), null);
  assert.equal(slotOfCard(lay, "없는 과제"), null);
});

test("slotOfCard 경영관리: 앞 과제 마지막 절과 같은 평가내용·대주제면 mgCont, 머리 모드도 따라감", () => {
  const items = [
    item("9-1", 0, "평가내용 1. 가", null, mgSpec([[1, 1, "가"]])),
    item("9-2", 1, "평가내용 1. 가", null, mgSpec([[1, 1, "나"], [1, 2, "가"]])),
    item("9-3", 2, "평가내용 1. 가", null, mgSpec([[1, 3, "가"]])),
    item("9-4", 3, "평가내용 2. 나", null, mgSpec([[2, 1, "가"]])),
  ];
  const lay = layoutBusiness(items, { mg: { budget: 0 } });
  assert.deepEqual(items.map((it) => slotOfCard(lay, it.cardId)), [
    { head: "all", mgCont: { eval: false, theme: false } },
    { head: "sub", mgCont: { eval: true, theme: true } },
    { head: "task", mgCont: { eval: true, theme: false } },
    { head: "all", mgCont: { eval: false, theme: false } },
  ]);
});

test("sameSlot·slotLabel·readSlot", () => {
  assert.ok(sameSlot(null, null));
  assert.ok(!sameSlot(null, { head: "all" }));
  assert.ok(sameSlot({ head: "task" }, { head: "task" }));
  assert.ok(!sameSlot({ head: "task" }, { head: "sub" }));
  assert.ok(!sameSlot({ head: "all" }, { head: "all", mgCont: { eval: false, theme: false } }));
  assert.ok(sameSlot({ head: "sub", mgCont: { eval: true, theme: true } }, { head: "sub", mgCont: { eval: true, theme: true } }));
  assert.ok(!sameSlot({ head: "task", mgCont: { eval: true, theme: false } }, { head: "task", mgCont: { eval: true, theme: true } }));
  assert.equal(slotLabel(null), "조판에 없음");
  assert.equal(slotLabel({ head: "all" }), "대상사업 상자부터");
  assert.match(slotLabel({ head: "sub", mgCont: { eval: true, theme: true } }), /^대주제 이어 씀/);
  const ok = { head: "task", mgCont: { eval: true, theme: false } };
  assert.deepEqual(readSlot(ok), ok);
  assert.deepEqual(readSlot({ head: "sub" }), { head: "sub" });
  for (const bad of [null, undefined, "all", [], {}, { head: "x" }, { head: 1 }, { head: "all", mgCont: null }, { head: "all", mgCont: { eval: 1, theme: false } }, { head: "all", mgCont: { eval: true } }]) assert.equal(readSlot(bad), null, JSON.stringify(bad));
});

test("slotFromContext 주요사업: 목차 줄만으로 조판과 같은 머리 모드(부서가 앞 과제를 못 읽어도), 뺀·없는 과제는 null", () => {
  const items = [item("1-가", 0, "대상사업1", "1-1. 가"), item("1-나", 1, "대상사업1", "1-1. 가"), item("1-다", 2, "대상사업1", "1-2. 나"), item("2-가", 3, "대상사업2", "2-1. 다"), item("2-나", 4, "대상사업2", "2-1. 다", null, false)];
  const rows = items.map((it) => ({ task_no: it.taskNo, section: it.section, subsection: it.subsection, sort: it.sort, included: it.included }));
  const lay = layoutBusiness(items);
  for (const it of items.slice(0, 4)) assert.deepEqual(slotFromContext(rows, it.taskNo, false), slotOfCard(lay, it.cardId), it.taskNo);
  // 부서가 1-나만 읽고 그것만 조판하면 all로 틀림 — 목차 줄 전부를 받으면 sub
  assert.deepEqual(slotOfCard(layoutBusiness([items[1]]), "c-1-나"), { head: "all" });
  assert.deepEqual(slotFromContext(rows, "1-나", false), { head: "sub" });
  assert.equal(slotFromContext(rows, "2-나", false), null);
  assert.equal(slotFromContext(rows, "없음", false), null);
});

test("slotFromContext 경영관리: 초안 절 끝 번호로 조판(layoutBusiness mg)과 같은 자리 모양, 초안 없는 줄은 목차 평가내용 번호로", () => {
  const specs: Array<[string, string, Array<[number, number, string]> | null]> = [
    ["9-1", "평가내용 1. 가", [[1, 1, "가"]]],
    ["9-2", "평가내용 1. 가", [[1, 1, "나"], [1, 2, "가"]]],
    ["9-3", "평가내용 1. 가", [[1, 3, "가"]]],
    ["9-4", "평가내용 1. 가", null],
    ["9-5", "평가내용 1. 가", [[1, 3, "나"]]],
    ["9-6", "평가내용 2. 나", null],
    ["9-7", "평가내용 2. 나", [[2, 1, "가"]]],
  ];
  const items = specs.map(([t, sec, p], i) => item(t, i, sec, null, p ? mgSpec(p) : null));
  const rows = specs.map(([t, sec, p], i) => ({
    task_no: t, section: sec, subsection: null, sort: String(i), included: true,
    first_eval: p ? p[0][0] : null, first_theme: p ? p[0][1] : null, last_eval: p ? p[p.length - 1][0] : null, last_theme: p ? p[p.length - 1][1] : null,
  }));
  const lay = layoutBusiness(items, { mg: { budget: 0 } });
  for (const it of items) assert.deepEqual(slotFromContext(rows, it.taskNo, true), slotOfCard(lay, it.cardId), it.taskNo);
  assert.deepEqual(slotFromContext(rows, "9-2", true), { head: "sub", mgCont: { eval: true, theme: true } });
  // 초안 없는 9-4: 앞 9-3과 같은 평가내용(목차 번호) → 평가내용만 이어 씀, 9-5도 앞(9-4) 대주제를 몰라 평가내용만
  assert.deepEqual(slotFromContext(rows, "9-4", true), { head: "task", mgCont: { eval: true, theme: false } });
  assert.deepEqual(slotFromContext(rows, "9-5", true), { head: "task", mgCont: { eval: true, theme: false } });
  assert.deepEqual(slotFromContext(rows, "9-7", true), { head: "task", mgCont: { eval: true, theme: false } });
  // 부서가 9-1을 못 읽어도(재료 rpc는 줄을 다 줌) 같은 값 — 읽은 것만 조판하면 틀림
  assert.deepEqual(slotOfCard(layoutBusiness([items[1]], { mg: { budget: 0 } }), "c-9-2"), { head: "all", mgCont: { eval: false, theme: false } });
  assert.equal(slotFromContext(rows, "없음", true), null);
});

const META = { year: 2026, generatedAt: "2026-12-14 10:00", model: "m" };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// 고정 해시는 이 변경 전(section-html.ts 타입·주석만 바뀜) 출력 — REPORT_CSS·스크립트를 일부러 바꾸면 함께 갱신
test("sectionDocument: 자리 모양 옵션이 없으면 예전 바이트 그대로(빈 옵션·slotHtmlOptions(null)도)", () => {
  for (const spec of [bizSpec("1-가"), mgSpec([[1, 1, "가"], [1, 2, "가"]])]) {
    const old = sectionDocument(spec, [], META, { repeats: false });
    assert.equal(sectionDocument(spec, [], META, { repeats: false, ...slotHtmlOptions(null) }), old);
  }
  assert.equal(sha(sectionDocument(bizSpec("1-가"), [], META, { repeats: false })), "d245fdf0b57c7be5f4dd7bd94ce459775801477998f4cc01f9e50c16a24c2fcf");
  assert.equal(sha(sectionDocument(mgSpec([[1, 1, "가"], [1, 2, "가"]]), [], META, { repeats: false })), "1f15f1a012d37973c7f02570769079ba25db2da8f8fcb90a2351a4869221d8a4");
});

test("sectionDocument: 자리 모양을 주면 본문이 sectionBodyHtml(head·mgCont)와 같음", () => {
  const cases: Array<[ReportSectionSpec, Parameters<typeof slotHtmlOptions>[0]]> = [
    [bizSpec("1-가"), { head: "task" }],
    [bizSpec("1-가"), { head: "sub" }],
    [mgSpec([[1, 1, "가"], [1, 2, "가"]]), { head: "sub", mgCont: { eval: true, theme: true } }],
    [mgSpec([[1, 1, "가"]]), { head: "task", mgCont: { eval: true, theme: false } }],
  ];
  for (const [spec, slot] of cases) {
    const doc = sectionDocument(spec, [], META, { repeats: false, ...slotHtmlOptions(slot) });
    const body = sectionBodyHtml(spec, [], { repeats: false, ...slotHtmlOptions(slot) });
    assert.ok(doc.includes(`<div class="k-frame">${body}</div>`), JSON.stringify(slot));
    assert.notEqual(doc, sectionDocument(spec, [], META, { repeats: false }), JSON.stringify(slot));
  }
  assert.ok(!sectionDocument(bizSpec("1-가"), [], META, { repeats: false, head: "sub" }).includes('class="k-biz"'));
});

// 올린 파일 글 흉내: 렌더러 출력의 블록 태그 경계 줄(finalText처럼 줄바꿈 구분 — 상자 칸은 따로 줄)
const fileTextOf = (html: string) =>
  html.replace(/<\/?(p|h\d|li|ul|div|span|table|tr|td|th)\b[^>]*>/g, "\n").replace(/<[^>]*>/g, "").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
const full = (spec: ReportSectionSpec) => fileTextOf(sectionBodyHtml(spec, [], { repeats: false }));
const work = (spec: ReportSectionSpec, slot: Parameters<typeof slotHtmlOptions>[0]) => fileTextOf(sectionBodyHtml(spec, [], { repeats: false, ...slotHtmlOptions(slot) }));
const MG2 = (): ReportSectionSpec => mgSpec([[1, 1, "가"], [1, 2, "가"]]);

test("omittedHeadLines: 주요사업 sub·task, 경영관리 이어쓰기 eval·theme 자리에서 빠질 머리 줄, all·null은 빈 배열", () => {
  const biz = bizSpec("1-나");
  assert.deepEqual(omittedHeadLines(biz, { head: "sub" }), ["대상사업1 가상 대상사업", "1-1 가상 실행과제"]);
  assert.deepEqual(omittedHeadLines(biz, { head: "task" }), ["대상사업1 가상 대상사업"]);
  assert.deepEqual(omittedHeadLines(biz, { head: "all" }), []);
  assert.deepEqual(omittedHeadLines(biz, null), []);
  assert.equal(slotHeadDiff(biz, { head: "sub" }).first, "가. 소항목 1-나");
  assert.deepEqual(omittedHeadLines(MG2(), { head: "sub", mgCont: { eval: true, theme: true } }), ["평가내용1 평가내용 1", "1 대주제 1"]);
  assert.deepEqual(omittedHeadLines(MG2(), { head: "task", mgCont: { eval: true, theme: false } }), ["평가내용1 평가내용 1"]);
  assert.deepEqual(omittedHeadLines(MG2(), { head: "all", mgCont: { eval: false, theme: false } }), []);
  // 마커 딱지는 줄에서 빼므로 이어쓰기로 마커가 절 제목에 옮겨 가도 첫 본문 줄이 맞음
  const marked = { ...MG2(), sub: { ...MG2().sub, markers: ["신규"] } } as ReportSectionSpec;
  assert.deepEqual(omittedHeadLines(marked, { head: "task", mgCont: { eval: true, theme: false } }), ["평가내용1 평가내용 1"]);
});

test("headMismatch: 머리 전부 파일은 걸리고 작업용(자리 모양) 파일은 안 걸림 — 주요사업·경영관리", () => {
  const cases: Array<[ReportSectionSpec, NonNullable<Parameters<typeof slotHtmlOptions>[0]>]> = [
    [bizSpec("1-나"), { head: "sub" }],
    [bizSpec("1-나"), { head: "task" }],
    [MG2(), { head: "task", mgCont: { eval: true, theme: false } }],
    [MG2(), { head: "sub", mgCont: { eval: true, theme: true } }],
  ];
  for (const [spec, slot] of cases) {
    const { omitted, first } = slotHeadDiff(spec, slot);
    assert.ok(omitted.length, JSON.stringify(slot));
    assert.deepEqual(headMismatch(full(spec), omitted, first), omitted, JSON.stringify(slot));
    assert.deepEqual(headMismatch(work(spec, slot), omitted, first), [], JSON.stringify(slot));
  }
  // 상자가 한 줄로 와도(칸이 아닌 문단) 공백을 걷어 견줌
  assert.deepEqual(headMismatch("대상사업1  가상 대상사업\n1-1 가상 실행과제\n가. 소항목 1-나", omittedHeadLines(bizSpec("1-나"), { head: "sub" }), "가. 소항목 1-나").length, 2);
});

test("headMismatch: 본문 안(앞부분 밖)의 같은 글은 안 걸리고, 제목을 고쳐 첫 줄을 못 찾으면 앞 15줄만 봄", () => {
  const spec = bizSpec("1-나");
  const { omitted, first } = slotHeadDiff(spec, { head: "sub" });
  const body = work(spec, { head: "sub" });
  assert.deepEqual(headMismatch(`${body}\n대상사업1\n가상 대상사업\n1-1\n가상 실행과제`, omitted, first), []);
  // 제목을 고친 작업용 파일: 첫 줄을 못 찾음 → 앞 15줄 — 머리가 없으면 안 걸림, 머리가 있으면 걸림, 16줄째 뒤의 같은 글은 안 걸림
  const edited = body.replace("소항목 1-나", "고친 제목");
  assert.deepEqual(headMismatch(edited, omitted, first), []);
  assert.deepEqual(headMismatch(full(spec).replace("소항목 1-나", "고친 제목"), omitted, first), omitted);
  const pad = Array.from({ length: 15 }, (_, i) => `본문 ${i}`).join("\n");
  assert.deepEqual(headMismatch(`${pad}\n대상사업1 가상 대상사업`, omitted, first), []);
  assert.deepEqual(headMismatch(full(spec), [], first), []);
});
