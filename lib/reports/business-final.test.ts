// 사업 조판에 경평 초안 최종본 끼우기(2026-12-14, docs/plan/경평초안-최종본-설계.md §3.4) 시험 — 합성 초안·합성 최종본만(기관 원문·실명 없음).
// 지키는 것: ① 최종본이 없는 입력은 조판·쪽 HTML·사본 문서·판이 예전과 바이트까지 같음(변경 전 출력 해시 고정 · final 칸이 undefined여도 같음)
// ② 최종본 자리: 높이 = 최종본 흐름 높이(출처 final, 머리 빼기 0·머리 지도 없음)·자리 모양 비교(slotOk)·남은 【확인】 수·같은 문장 점검에서 뺌, 다른 과제의 머리·높이는 그대로
// ③ 화면 쪽 HTML·사본: 최종본 흐름 HTML(그림은 서명 주소)·검토 표지 없음, 사본 문서는 최종본이 있을 때만 FINAL_CSS, 판은 서명 주소와 무관하고 최종본 행이 바뀌면 다른 값

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Block } from "./blocks.ts";
import { businessCopy, businessCopyDocument } from "./business-copy.ts";
import { sheetHtml } from "./business-html.ts";
import { type BusinessItem, layoutBusiness, sheetsOf } from "./business-layout.ts";
import { snapshotToHwpx } from "./dom-hwpx/convert.ts";
import type { LayoutSnapshot, SnapBox, SnapNode, SnapStyle } from "./dom-hwpx/snapshot.ts";
import { finalLayout, readFinalFile } from "./final/read.ts";
import { FINAL_CSS, finalFlowHtml } from "./final/render.ts";
import { REPORT_PAGE_MM } from "./section-hwpx.ts";

const B = (kind: Block["kind"], label: string, over: Partial<Block> = {}): Block => ({ kind, label, title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", ...over });
const bizSpec = (task: string, sub: string, text: string, total?: number): any => ({
  version: 3,
  card: { id: `주요사업1/${task}`, taskNo: task, title: "과제" },
  business: { no: 1, name: "전파 진흥" },
  task: { no: "1-1", title: "실행과제", bp: false },
  sub: { mark: "가", title: sub, markers: [] },
  blocks: [B("bullets", "추진내용", { items: [text, `${text}의 둘째 줄로 현장 점검 체계를 넓힘`] })],
  results: [`${task} 추진성과로 처리 기간을 줄임`],
  caption: "",
  module: 1,
  ...(total ? { fit: { total, budget: 255 } } : {}),
});
const mgSpec = (parts: Array<[number, number, string]>): any => ({
  version: 3,
  sub: { title: "과제 제목", markers: [] },
  business: { no: 0, name: "" },
  task: { no: "", title: "", bp: false },
  blocks: parts.map(() => B("bullets", "추진내용", { items: ["경영관리 추진 내용 1번 줄", "경영관리 추진 내용 2번 줄"] })),
  results: [],
  caption: "",
  module: 1,
  mg: { parts: parts.map(([evalNo, themeNo, mark], i) => ({ key: `${evalNo}.${themeNo}.${mark || 0}`, evalNo, evalTitle: `평가내용 ${evalNo} 제목`, themeNo, themeTitle: `대주제 ${themeNo}`, mark, title: mark ? `절 ${i + 1} 제목` : "" })), at: parts.map(([e, t, m]) => `${e}.${t}.${m || 0}`) },
});
const item = (id: string, sort: number, section: string, subsection: string | null, spec: any, over: Partial<BusinessItem> = {}): BusinessItem => ({ cardId: id, uid: id, taskNo: id, title: `${id} 제목`, section, subsection, sort, pages: 1, included: true, spec, sourceRev: 1, dataRev: 1, ...over });
/** 주요사업 표본: 같은 실행과제 둘(이어 씀)·다른 실행과제·다른 대상사업(초안 없음)·뺀 과제·같은 문장 쌍 */
const bizItems = (): BusinessItem[] => [
  item("1-가", 1, "가. 전파", "1-1. 검사", bizSpec("1-가", "첫 소항목", "무선국 검사 일정을 앞당겨 현장 대기를 줄였음")),
  item("1-나", 2, "가. 전파", "1-1. 검사", bizSpec("1-나", "둘째 소항목", "무선국 검사 일정을 앞당겨 현장 대기를 줄였음", 120)),
  item("2-가", 3, "가. 전파", "1-2. 품질", bizSpec("2-가", "셋째 소항목", "전파 품질 측정 지점을 늘림"), { dataRev: 2 }),
  item("3-가", 4, "나. 방송", "2-1. 지원", null, { pages: 0.5 }),
  item("4-가", 5, "나. 방송", "2-1. 지원", bizSpec("4-가", "뺀 소항목", "빠진 글"), { included: false }),
];
/** 경영관리 표본: 평가내용 이어 씀·대주제 이어 씀·평가내용 바뀜 */
const mgItems = (): BusinessItem[] => [
  item("m1", 1, "평가내용 1.", null, mgSpec([[1, 1, "가"], [1, 2, "가"]])),
  item("m2", 2, "평가내용 1.", null, mgSpec([[1, 2, "나"]])),
  item("m3", 3, "평가내용 2.", null, mgSpec([[2, 1, ""]])),
];

const h = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

// 합성 최종본(글 두 줄 + 그림 하나 — final.test.ts와 같은 짜임): 변환기로 한글 파일을 만들고 최종본 읽기(readFinalFile → finalLayout)로 배치를 뜸
const side = () => ({ w: 0, style: "none", color: "rgb(0, 0, 0)" });
const style = (o: Partial<SnapStyle> = {}): SnapStyle => ({
  display: "block", position: "static", bg: "rgba(0, 0, 0, 0)", bgImage: "none", border: [side(), side(), side(), side()], pad: [0, 0, 0, 0], radius: "0px", shadow: "none",
  clipPath: "none", opacity: 1, fontFamily: '"KcaBody", serif', fontSize: 10, fontWeight: 300, fontStyle: "normal", color: "rgb(17, 17, 17)", lineHeight: 15, textAlign: "justify",
  textAlignLast: "auto", textJustify: "", letterSpacing: 0, wordSpacing: 0, verticalAlign: "baseline", textIndent: 0, textDecoration: "none", whiteSpace: "normal", wordBreak: "keep-all", ...o,
});
const box = (tag: string, r: SnapBox["rect"], children: SnapNode[], extra: Partial<SnapBox> = {}): SnapBox => ({ kind: "box", tag, rect: r, style: style(), children, ...extra });
const line = (y: number, t: string) => box("p", { x: 0, y, w: 170, h: 6 }, [{ kind: "text", text: t, frags: [{ at: 0, x: 0, y: y + 0.5, w: 4 * t.length, h: 5 }] }]);
const PNG1 = { png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", w: 1, h: 1 };
const snap = (): LayoutSnapshot => ({
  version: 1,
  frame: { w: 170, h: 44 },
  root: box("div", { x: 0, y: 0, w: 170, h: 44 }, [line(0, "최종본 첫 줄 무선국 검사 일정을 앞당겨 현장 대기를 줄였음"), box("svg", { x: 10, y: 8, w: 20, h: 20 }, [], { replaced: "svg", image: PNG1 }), line(32, "최종본 끝 줄")]),
});
let layoutP: Promise<any> | null = null;
const finalLayoutOnce = () =>
  (layoutP ??= (async () => {
    const r = await readFinalFile((await snapshotToHwpx(snap(), { lines: true, page: REPORT_PAGE_MM })).bytes);
    if (!r.ok) throw new Error(r.message);
    return finalLayout(r.doc).layout;
  })());
const final = async (over: Partial<NonNullable<BusinessItem["final"]>> = {}): Promise<NonNullable<BusinessItem["final"]>> => ({ id: 7, folder: "u-1/up-1", layout: await finalLayoutOnce(), heightMm: 77.7, slot: { head: "sub" }, pending: 2, ...over });
const withFinal = (items: BusinessItem[], id: string, f: NonNullable<BusinessItem["final"]>) => items.map((it) => (it.cardId === id ? { ...it, final: f } : it));

test("최종본 없는 입력 = 예전 결과(변경 전 출력 해시 고정): 조판·쪽 HTML·사본 판·사본 문서 — 주요사업·머리 지도·경영관리", () => {
  const runs = { biz: layoutBusiness(bizItems()), map: layoutBusiness(bizItems(), { map: true }), mg: layoutBusiness(mgItems(), { mg: { budget: 2 } }) };
  const out: Record<string, string> = {};
  for (const [k, l] of Object.entries(runs)) {
    out[`${k}.layout`] = h(JSON.stringify(l));
    out[`${k}.sheets`] = h(sheetsOf(l.pages).map((s) => sheetHtml(s, l, "/back")).join("\n"));
    const c = businessCopy({ layout: l, view: null, remarks: {}, mg: k === "mg" });
    out[`${k}.version`] = c.version;
    out[`${k}.doc`] = h(businessCopyDocument(c, { title: "t", mg: k === "mg" }));
    assert.equal(c.finals, 0);
  }
  assert.deepEqual(out, {
    "biz.layout": "cb0016a4ef1a0b1b",
    "biz.sheets": "4a6aebc5569bb841",
    "biz.version": "bz1-59c6e5eb63aa0da195412f9e6f7fd71f",
    "biz.doc": "52868173b589034f",
    "map.layout": "7d2e9cc2d6a0ce6b",
    "map.sheets": "a439501a57766a60",
    "map.version": "bz1-b29c1f51999f994023b489a884aa22e7",
    "map.doc": "83e0f8c16071fe33",
    "mg.layout": "6f5999678876fafe",
    "mg.sheets": "74e14895bf3b78fd",
    "mg.version": "bz1-cccff3ce3ca86c9d0288dff3ae637cdd",
    "mg.doc": "1cf910a8fb59d53b"
  });
});

test("final 칸이 undefined인 입력 = final 칸이 없는 입력(조판·쪽 HTML·사본)", () => {
  for (const [items, opts, mg] of [[bizItems(), { map: true }, false], [mgItems(), { mg: { budget: 2 } }, true]] as const) {
    const a = layoutBusiness(items, opts);
    const b = layoutBusiness(items.map((it) => ({ ...it, final: undefined })), opts);
    assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)));
    assert.equal(sheetsOf(b.pages).map((s) => sheetHtml(s, b)).join(""), sheetsOf(a.pages).map((s) => sheetHtml(s, a)).join(""));
    assert.equal(businessCopy({ layout: b, view: null, remarks: {}, mg }).version, businessCopy({ layout: a, view: null, remarks: {}, mg }).version);
  }
});

test("조판: 최종본 자리는 높이 = 최종본 흐름 높이(출처 final·머리 빼기 0), 자리 모양 같으면 slotOk, 같은 문장 점검에서 빠지고 다른 과제 머리·높이는 그대로", async () => {
  const base = layoutBusiness(bizItems());
  const l = layoutBusiness(withFinal(bizItems(), "1-나", await final()));
  const i = l.sections.findIndex((s) => s.cardId === "1-나");
  const s = l.sections[i];
  assert.equal(s.head, "sub");
  assert.deepEqual([s.height, s.fullHeight, s.source, s.drafted], [77.7, 77.7, "final", true]);
  assert.deepEqual(s.final, { slotOk: true, pending: 2 });
  assert.equal(s.delta, Math.round((77.7 - 255) * 10) / 10);
  assert.equal(s.fit, "under");
  // 같은 문장 쌍(1-가 ↔ 1-나)이 최종본 쪽이라 빠짐 — 최종본 없으면 셈
  const has1na = (c: typeof base.checks) => c.sameSentences.some((p) => p.a.cardId === "1-나" || p.b.cardId === "1-나");
  assert.ok(has1na(base.checks));
  assert.ok(!has1na(l.checks));
  assert.ok(l.checks.sameSentenceCount < base.checks.sameSentenceCount);
  assert.equal(l.summary.drafted, base.summary.drafted);
  for (const [k, t] of l.sections.entries()) if (k !== i) assert.deepEqual([t.head, t.height, t.source, t.fit, t.final], [base.sections[k].head, base.sections[k].height, base.sections[k].source, base.sections[k].fit, undefined]);
  // 같은 짜임·이야기 틀·다시 만들기 권장에서도 빠짐(최종본은 초안이 잠겨 따를 수 없음) — 2-가(원장 바뀜)를 최종본으로
  const sb = layoutBusiness(bizItems());
  const sf = layoutBusiness(withFinal(bizItems(), "2-가", await final({ slot: { head: "task" } })));
  assert.ok(sb.checks.stale.some((x) => x.cardId === "2-가"));
  assert.ok(!sf.checks.stale.some((x) => x.cardId === "2-가"));
  assert.ok(sb.checks.sameLayouts.some((g) => g.taskNos.includes("2-가")));
  assert.ok(!sf.checks.sameLayouts.some((g) => g.taskNos.includes("2-가")));
  assert.ok(!sf.checks.stories.some((g) => g.taskNos.includes("2-가")));
  // 자리 모양이 다르면(올릴 때 대상사업 상자부터 → 지금 소항목 제목부터) slotOk false, 자리 모양 확인 못 함(null)도 false
  assert.equal(layoutBusiness(withFinal(bizItems(), "1-나", await final({ slot: { head: "all" } }))).sections[i].final?.slotOk, false);
  assert.equal(layoutBusiness(withFinal(bizItems(), "1-나", await final({ slot: null }))).sections[i].final?.slotOk, false);
  // 저장된 높이는 과제 상한까지만
  assert.equal(layoutBusiness(withFinal(bizItems(), "1-나", await final({ heightMm: 1e9 }))).sections[i].height, 30 * 255);
});

test("조판: 머리 지도는 최종본 자리에 넣지 않음(높이 그대로) · 초안이 깨져 없어도 최종본이 있으면 초안 없음이 아님", async () => {
  const l = layoutBusiness(withFinal(bizItems(), "1-가", await final({ slot: { head: "all" } })), { map: true });
  const s = l.sections[0];
  assert.deepEqual([s.head, s.map, s.height, s.final?.slotOk], ["all", undefined, 77.7, true]);
  const broken = withFinal(bizItems(), "1-가", await final({ slot: { head: "all" } })).map((it) => (it.cardId === "1-가" ? { ...it, spec: null } : it));
  const lb = layoutBusiness(broken);
  assert.equal(lb.sections[0].drafted, true);
  assert.ok(!lb.checks.missing.some((m) => m.cardId === "1-가"));
});

test("경영관리 조판: 이어쓰기(mgCont)는 초안 짜임 그대로, 최종본 자리 모양 = { 머리, mgCont } 비교", async () => {
  const base = layoutBusiness(mgItems(), { mg: { budget: 2 } });
  const ok = layoutBusiness(withFinal(mgItems(), "m2", await final({ slot: { head: "sub", mgCont: { eval: true, theme: true } } })), { mg: { budget: 2 } });
  assert.deepEqual(ok.sections.map((s) => [s.head, s.mgCont]), base.sections.map((s) => [s.head, s.mgCont]));
  assert.deepEqual(ok.sections[1].final, { slotOk: true, pending: 2 });
  assert.equal(ok.sections[1].source, "final");
  const bad = layoutBusiness(withFinal(mgItems(), "m2", await final({ slot: { head: "sub" } })), { mg: { budget: 2 } });
  assert.equal(bad.sections[1].final?.slotOk, false);
});

test("쪽 HTML: 최종본 자리는 최종본 흐름 HTML(그림 = 서명 주소)·검토 표지 없음, 다른 과제 조각은 예전 그대로", async () => {
  const f = await final({ imageUrls: {} });
  const key = f.layout.bins.find((b: any) => b.key)?.key as string;
  assert.ok(key);
  f.imageUrls = { [key]: "https://proj.supabase.example/storage/v1/object/sign/report-finals/u-1/up-1/x.png?token=a" };
  const l = layoutBusiness(withFinal(bizItems(), "1-나", f));
  const html = sheetsOf(l.pages).map((s) => sheetHtml(s, l, "/back")).join("\n");
  const body = finalFlowHtml(f.layout, (k) => f.imageUrls?.[k] ?? null);
  // 같은 실행과제 둘째 소항목이라 위 간격(SUB_GAP_MM)만 붙음
  assert.ok(html.includes(`<div class="bz-piece bz-final" id="bz-1-나" style="margin-top:3mm;">${body}</div>`));
  assert.match(body, /token=a/);
  assert.doesNotMatch(body, /k-unv|k-rep|bz-empty/);
  // 최종본 아닌 과제(1-가)는 예전과 같은 조각
  const base = layoutBusiness(bizItems());
  const piece = (x: string) => /<div class="k-frame bz-piece" id="bz-1-가">[\s\S]*?(?=\n<div|<p class="bz-no">)/.exec(x)?.[0];
  assert.ok(piece(html)?.includes("첫 소항목"));
  assert.equal(piece(html), piece(sheetsOf(base.pages).map((s) => sheetHtml(s, base, "/back")).join("\n")));
});

test("사본: 최종본 본문이 들어가고 문서에 FINAL_CSS(최종본 있을 때만), 판은 서명 주소와 무관·최종본 행이 바뀌면 다른 값·최종본 없을 때와 다른 값", async () => {
  const mk = async (over: Partial<NonNullable<BusinessItem["final"]>> = {}) => businessCopy({ layout: layoutBusiness(withFinal(bizItems(), "1-나", await final(over))), view: null, remarks: {}, mg: false });
  const f = await final();
  const key = f.layout.bins.find((b: any) => b.key)?.key as string;
  const a = await mk({ imageUrls: { [key]: "https://x.example/sign/a?token=1" } });
  const b = await mk({ imageUrls: { [key]: "https://x.example/sign/a?token=2" } });
  const none = await mk();
  assert.equal(a.finals, 1);
  assert.equal(a.drafts, 3);
  assert.ok(a.groups.join("").includes(finalFlowHtml(f.layout, () => "https://x.example/sign/a?token=1")));
  assert.equal(a.version, b.version);
  assert.equal(a.version, none.version);
  assert.notEqual((await mk({ id: 8 })).version, a.version);
  assert.notEqual(a.version, businessCopy({ layout: layoutBusiness(bizItems()), view: null, remarks: {}, mg: false }).version);
  const doc = businessCopyDocument(a, { title: "t", mg: false });
  assert.ok(doc.includes(FINAL_CSS));
  assert.ok(!businessCopyDocument(businessCopy({ layout: layoutBusiness(bizItems()), view: null, remarks: {}, mg: false }), { title: "t", mg: false }).includes(FINAL_CSS));
  assert.doesNotMatch(a.groups.join(""), /bz-line|bz-no|k-unv|href=/);
});
