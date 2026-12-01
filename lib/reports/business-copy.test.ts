// 사업 조판 「HWPX 내려받기(화면 그대로)」 표지 없는 사본(business-copy.ts) 시험 — 합성 초안만(기관 원문·실명 없음).
// 지키는 것: 본문 묶음 경계 = 조판 규칙 새 쪽(pageBoundary — 주요사업 대상사업·실행과제, 경영관리 평가내용)뿐 — 어림으로 다음 쪽에 밀린 곳·한 쪽보다 큰 소항목은 흐름대로,
// 카드 밖 앞·뒤(경영관리) 순서, 묶음마다 break-before: page(사본 CSS), 같은 묶음 둘째 과제부터 간격 · 검토 표지 없음(쪽 경계·판면 끝 선·쪽 번호·붉은 바탕·
// 없는 숫자 붉은 점선·초안 없음 빈 칸·작성 화면 링크) · 초안 없는·그리지 못한 과제는 빠지고(빈 묶음은 묶음째) 그 수를 셈 · 앞 과제가 빠지면 첫 조각 위 간격 없음 ·
// 판: 같은 재료 같은 값, 사본 내용을 바꾸는 재료(초안 글·비고·순서) 하나만 바뀌어도 다른 값, 사본에 안 들어가는 재료(없는 숫자 목록)는 같은 값 ·
// 문서: CSP meta·판 meta·바깥 틀 표지·글꼴 표지 스크립트 · 주소 인자(머리 지도는 주요사업만, 시작 쪽은 경영관리만)

import assert from "node:assert/strict";
import { test } from "node:test";
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Block } from "./blocks.ts";
import { businessCopy, businessCopyDocument } from "./business-copy.ts";
import { BUSINESS_COPY_FRAME_ATTR, unitCopyQuery, unitCopySearch } from "./business-copy-marks.ts";
import { sheetHtml } from "./business-html.ts";
import { type BusinessItem, layoutBusiness, pageBoundary, sheetsOf } from "./business-layout.ts";
import { REPORT_DOC_CSP_META } from "./doc-csp.ts";
import { DRAFT_VERSION_META } from "./dom-hwpx/policy.ts";
import { REPORT_DOC_SCRIPT } from "./section-html.ts";
import { unitPartsOutside } from "./unit-parts-layout.ts";
import type { UnitPartsMg } from "./unit-parts-mg.ts";

const B = (kind: Block["kind"], label: string, over: Partial<Block> = {}): Block => ({ kind, label, title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", ...over });
const bizSpec = (task: string, sub: string, text: string): any => ({
  version: 3,
  card: { id: `주요사업1/${task}`, taskNo: task, title: "과제" },
  business: { no: 1, name: "전파 진흥" },
  task: { no: "1-1", title: "실행과제", bp: false },
  sub: { mark: "가", title: sub, markers: [] },
  blocks: [B("bullets", "추진내용", { items: [text] })],
  results: [],
  caption: "",
  module: 1,
});
const item = (id: string, sort: number, section: string, spec: any, over: Partial<BusinessItem> = {}): BusinessItem => ({ cardId: id, uid: id, taskNo: id, title: `${id} 제목`, section, subsection: "1. 실행", sort, pages: 1, included: true, spec, sourceRev: null, dataRev: null, ...over });
/** 렌더러가 던지는 초안(모양 검사를 지났는데 그리기가 던지는 경우의 흉내 — 대상사업이 없음) */
const broken = (): any => ({ ...bizSpec("x", "깨짐", "글"), business: null });

const REVIEW_MARKS = [/bz-line/, /bz-no/, /bz-sheet/, /bz-empty/, /k-unv/, /k-rep/, /href=/, /초안 없음/, /작성 화면/];

test("주요사업: 묶음 = 규칙 경계(대상사업 바뀜), 검토 표지 없음, 초안 없는·그리지 못한 과제는 빠지고 수를 셈", () => {
  const items = [
    item("1-가", 0, "가", bizSpec("1-가", "첫 소항목", "실적 123건 달성"), { unknownNumbers: ["123"] }),
    item("1-나", 1, "가", null, { pages: 0.5 }),
    item("1-다", 2, "나", broken()),
    item("2-가", 3, "다", bizSpec("2-가", "둘째 소항목", "둘째 글")),
  ];
  const layout = layoutBusiness(items);
  const copy = businessCopy({ layout, view: null, remarks: {}, mg: false });
  assert.equal(copy.drafts, 2);
  assert.equal(copy.skipped, 2);
  // 화면 종이에는 검토 표지가 있음(이 시험이 헛돌지 않음을 확인)
  const screen = sheetsOf(layout.pages).map((s) => sheetHtml(s, layout, "/reports/business/BZ-1")).join("");
  for (const re of [/bz-line/, /bz-no/, /k-unv/, /href=/]) assert.match(screen, re);
  const all = copy.groups.join("\n");
  for (const re of REVIEW_MARKS) assert.doesNotMatch(all, re, `사본에 검토 표지 ${re}`);
  assert.match(all, /첫 소항목/);
  assert.match(all, /둘째 소항목/);
  assert.match(all, /실적 <span class="k-nb">123건<\/span> 달성/, "없는 숫자도 글은 그대로(점선만 뺌)");
  // 묶음: 규칙 경계(대상사업 가 → 나 → 다)마다 — 그려진 과제가 없는 「나」는 묶음 없음
  assert.equal(copy.groups.length, 2);
  assert.ok(copy.groups.every((g) => g.startsWith('<div class="bz-copy__group">')));
  assert.match(copy.groups[0], /첫 소항목/);
  assert.match(copy.groups[1], /둘째 소항목/);
});

test("앞 과제가 빠져 묶음 첫 조각이 되면 위 간격 없음 · 같은 묶음 둘째 과제부터 화면과 같은 간격", () => {
  const items = [item("1-가", 0, "가", null, { pages: 0.25 }), item("1-나", 1, "가", bizSpec("1-나", "둘째", "글")), item("1-다", 2, "가", bizSpec("1-다", "셋째", "글"))];
  const layout = layoutBusiness(items);
  const [g] = businessCopy({ layout, view: null, remarks: {}, mg: false }).groups;
  const pieces = g.match(/<div class="k-frame bz-piece"[^>]*>/g) ?? [];
  assert.deepEqual(pieces, ['<div class="k-frame bz-piece">', '<div class="k-frame bz-piece" style="margin-top:3mm">']);
});

test("초안이 하나도 없으면 drafts 0(단추를 그리지 않음)·묶음 없음", () => {
  const copy = businessCopy({ layout: layoutBusiness([item("1-가", 0, "가", null)]), view: null, remarks: {}, mg: false });
  assert.deepEqual([copy.drafts, copy.skipped, copy.groups.length], [0, 1, 0]);
});

test("판: 같은 재료 같은 값 · 초안 글·순서가 바뀌면 다른 값 · 없는 숫자 목록(사본에 안 씀)은 같은 값", () => {
  const mk = (text: string, order: [number, number] = [0, 1], unknown: string[] = []) =>
    businessCopy({ layout: layoutBusiness([item("1-가", order[0], "가", bizSpec("1-가", "첫", text), { unknownNumbers: unknown }), item("1-나", order[1], "가", bizSpec("1-나", "둘", "글"))]), view: null, remarks: {}, mg: false }).version;
  assert.equal(mk("가"), mk("가"));
  assert.match(mk("가"), /^bz1-[0-9a-f]{32}$/);
  assert.notEqual(mk("가"), mk("나"));
  assert.notEqual(mk("가"), mk("가", [1, 0]));
  assert.equal(mk("가 10건"), mk("가 10건", [0, 1], ["10"]));
});

const long = "카드 밖 부분 칸에 들어가는 문장";
const parts = (): UnitPartsMg => ({
  unit: "MG-8",
  indicator: "재무예산관리",
  year: 2026,
  cover: null,
  findings: { part: "findings", code: { unmatched: [] }, rows: [{ id: "c1#0", code: { cardId: "c1", taskNo: "8-1", rowIndex: 0, finding: [long], plan: [], source: null, differs: false }, ai: { actions: [long] } }] },
  prior: { part: "prior", rows: [{ id: "prior/1", code: { evalNo: 1, title: "재무구조", cards: [] }, human: { upTo: [long] }, ai: { now: [long], effect: [] } }] },
  outcome: {
    part: "outcome",
    kpi: [{ id: "c1#0", code: { cardId: "c1", taskNo: "8-1", index: 0, name: "부채비율", unit: "%", prev: "31.7%", target: "31%", actual: "30%", match2025: null, polarity2025: null }, human: { checked: true, polarity: "down" }, ai: { analysis: [long] } }],
    qual: [{ id: "qual/1", code: { evalNo: 1, title: "재무구조" }, human: { label: "재무구조" }, ai: { result: [], analysis: [] } }],
    plan: [{ id: "plan/1", code: { evalNo: 1, title: "재무구조" }, human: { label: "재무구조" }, ai: { self: [], plan: [] } }],
  },
  source: { cards: {}, drafts: {} },
} as any);
const mgSpec = (evalNo: number, title: string): any => ({
  version: 3,
  card: { id: "c", taskNo: "8-1", title: "과제" },
  sub: { title: "과제 제목", markers: [] },
  business: { no: 0, name: "" },
  task: { no: "", title: "", bp: false },
  blocks: [B("bullets", "추진내용", { items: ["경영관리 추진 내용"] })],
  results: [],
  caption: "",
  module: 1,
  mg: { parts: [{ key: `${evalNo}.1.가`, evalNo, evalTitle: `평가내용 ${evalNo} 제목`, themeNo: 1, themeTitle: "대주제", mark: "가", title }], at: [`${evalNo}.1.가`] },
});

test("경영관리: 앞(지적·전년 대비) → 본문(평가내용 경계마다) → 뒤(성과분석) 순서, 비고는 화면과 같은 값, 비고가 바뀌면 다른 판", () => {
  const view = parts();
  const items = [item("8-1", 0, "평가내용 1", mgSpec(1, "첫 절")), item("8-2", 1, "평가내용 2", mgSpec(2, "둘째 절")), item("8-3", 2, "평가내용 2", mgSpec(2, "셋째 절"))];
  const layout = layoutBusiness(items, { mg: { budget: 2, outside: unitPartsOutside(view) } });
  const copy = businessCopy({ layout, view, remarks: { "c1#0": "p.74" }, mg: true });
  assert.equal(copy.drafts, 3);
  assert.equal(copy.groups.length, 4, "앞 1 + 본문(평가내용마다 새 쪽 — 같은 평가내용은 이어 씀) 2 + 뒤 1");
  assert.match(copy.groups[0], /지적사항 조치실적/);
  assert.match(copy.groups[0], /p\.74/);
  assert.match(copy.groups[1], /첫 절/);
  assert.match(copy.groups[2], /둘째 절[\s\S]*margin-top:3mm[\s\S]*셋째 절/);
  assert.match(copy.groups[3], /성과분석 및 환류/);
  for (const re of REVIEW_MARKS) assert.doesNotMatch(copy.groups.join(""), re);
  assert.notEqual(businessCopy({ layout, view, remarks: { "c1#0": "p.75" }, mg: true }).version, copy.version);
  // 카드 밖 부분을 못 읽으면(view null) 화면처럼 본문만
  assert.equal(businessCopy({ layout, view: null, remarks: {}, mg: true }).groups.length, 2);
});

test("문서: CSP meta·판 meta·바깥 틀 표지(폭 = 쪽 본문)·묶음마다 break-before: page·글꼴 표지 스크립트·경영관리 CSS", () => {
  const copy = businessCopy({ layout: layoutBusiness([item("1-가", 0, "가", bizSpec("1-가", "첫", "글"))]), view: null, remarks: {}, mg: false });
  const doc = businessCopyDocument(copy, { title: "주요사업1 <제목>", mg: false });
  assert.ok(doc.indexOf(REPORT_DOC_CSP_META) < doc.indexOf("<meta charset"), "CSP meta가 맨 앞");
  assert.ok(doc.includes(`<meta name="${DRAFT_VERSION_META}" content="${copy.version}">`));
  assert.ok(doc.includes(`<div class="bz-copy" ${BUSINESS_COPY_FRAME_ATTR}>`));
  assert.match(doc, /\.kca-dg-doc \.bz-copy\{width:var\(--k-body-w\)\}/);
  assert.match(doc, /\.kca-dg-doc \.bz-copy__group\{break-before:page\}/);
  assert.ok(doc.includes(`<script>${REPORT_DOC_SCRIPT}</script>`));
  assert.ok(doc.includes("<title>주요사업1 &lt;제목&gt;</title>"));
  const mgDoc = businessCopyDocument(copy, { title: "지표8", mg: true });
  assert.ok(mgDoc.length > doc.length, "경영관리는 카드 밖 부분 CSS를 더함");
});

test("주소 인자: 머리 지도는 주요사업만, 시작 쪽은 경영관리만(양수) · 주소 꼬리", () => {
  const q = (o: Record<string, string>) => (k: string) => o[k] ?? null;
  assert.deepEqual(unitCopyQuery(false, q({ map: "1", start: "70" })), { map: true, start: null });
  assert.deepEqual(unitCopyQuery(true, q({ map: "1", start: "70" })), { map: false, start: 70 });
  assert.deepEqual(unitCopyQuery(true, q({ start: "-3" })), { map: false, start: null });
  assert.deepEqual(unitCopyQuery(false, q({ map: "0" })), { map: false, start: null });
  assert.equal(unitCopySearch({ map: true, start: null }), "?map=1");
  assert.equal(unitCopySearch({ map: false, start: 70 }), "?start=70");
  assert.equal(unitCopySearch({ map: false, start: null }), "");
});

/** 판면 반쪽이 넘는 초안(불릿 많음) */
const tall = (task: string, sub: string, n = 60): any => ({ ...bizSpec(task, sub, "글"), blocks: [B("bullets", "추진내용", { items: Array.from({ length: n }, (_, i) => `추진 내용 ${i + 1}번 줄은 판면 높이를 채우는 긴 문장으로 씁니다`) })] });

test("새 쪽 규칙(pageBoundary): 주요사업은 대상사업·실행과제가 바뀔 때(all·task), 경영관리는 평가내용이 바뀔 때(all)만", () => {
  assert.deepEqual((["all", "task", "sub"] as const).map((h) => pageBoundary(h, false)), [true, true, false]);
  assert.deepEqual((["all", "task", "sub"] as const).map((h) => pageBoundary(h, true)), [true, false, false]);
});

test("어림으로 다음 쪽에 밀린 곳·한 쪽보다 큰 소항목은 나누지 않음(같은 실행과제는 한 묶음) · 실행과제가 바뀌면 새 묶음", () => {
  const items = [item("1-가", 0, "가", tall("1-가", "첫")), item("1-나", 1, "가", tall("1-나", "둘", 200)), item("1-다", 2, "가", tall("1-다", "셋")), item("1-라", 3, "가", tall("1-라", "넷"), { subsection: "2. 실행" })];
  const layout = layoutBusiness(items);
  assert.ok(sheetsOf(layout.pages).length >= 3, "화면은 어림 높이로 여러 쪽 묶음");
  assert.ok(layout.sections[1].height > 255, "둘째는 한 쪽보다 큼(화면은 새 쪽에서 시작)");
  const copy = businessCopy({ layout, view: null, remarks: {}, mg: false });
  assert.equal(copy.groups.length, 2, "실행과제 경계 하나만 새 쪽");
  assert.match(copy.groups[0], /첫[\s\S]*둘[\s\S]*셋/);
  assert.equal((copy.groups[0].match(/margin-top:3mm/g) ?? []).length, 2, "묶음 둘째·셋째 과제에 간격");
  assert.match(copy.groups[1], /넷/);
  assert.doesNotMatch(copy.groups[1], /margin-top/);
});
