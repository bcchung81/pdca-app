// 화면 배치 스냅숏 → 한글(HWPX) 범용 변환기(시험판 2026-10-28) 테스트 — 합성 스냅숏만(기관 원문·실명 없음).
// 지키는 것: 세로로 쌓인 두 글 흐름 → 문단 둘(사이 빈틈 = 문단 위 간격) · 가로로 나란한 꾸민 상자 셋 → 한 행 세 칸 표(열 폭 = 상자 폭) ·
// 테두리·배경 → 칸 테두리/배경(굵기·색·채움) + 안 여백 = 테두리 + 안 여백 · 칩(테두리 있는 인라인 상자 → 글자 테두리, 배경만 → 음영) ·
// 절대 위치 ::before 한 글자(왼쪽 안 여백 안) → 문단 글머리표 · 그라데이션 → 색 평균 + 근사 기록 ·
// 줄 상자 → (나) linesegarray 시작 글자·세로 위치, (가)는 줄 배치 없음 · 표 칸 자리 빠짐·겹침 없음 · validateHwpx 통과 ·
// 한 줄 글 → 줄 넘김 SQUEEZE(여러 줄은 BREAK — 쓰기 계층 기본값) · 끝 열 칸 폭 여유 · 정렬 대응 표(justify·text-align-last·text-justify) ·
// 어절 단위 양쪽 정렬에서 화면이 어절 가운데서 줄을 나눴으면 왼쪽 정렬 · word-break 대응 표(이름과 뜻이 반대) · SVG 그림(PNG) → 한글 그림 자리·크기 ·
// 배경 그림 층 자리(background-size·position·repeat): 안쪽 가는 선 → 격자 경계선(채운 칸 뒤로 가려짐, 상자를 칠하지 않음)·가장자리 가는 선 → 칸 테두리 한 변·
// 홀로 있는 선 → 가는 칸 · 대부분 투명·일부만 칠하는 층 → 칠하지 않음 · 그라데이션 멈춤 읽기·평균 ·
// 위첨자(둘레 글보다 작은 글을 1/4 이상 올림·super) → supscript + 둘레 글 크기, 칩의 작은 줄 맞춤 이동 → 글자 위치 음수(한글은 음수가 위) · 아래첨자 ·
// 원본 그림(pictures 옵션): 글 속·블록 <img> → 한글 그림(같은 주소 한 벌, 조상이 자른 부분은 그림 자르기) · 칸 배경 url → 칸 그림 채우기(채우기 방식 표) ·
// 옵션이 없으면 예전 그대로(생략·자리만), 바이트가 없으면 같은 크기 빈 그림 ·
// 줄 간격(2026-10-28): line-height 0·font-size 0 문단 상자에 줄 높이를 준 인라인 블록 줄(원본 배치 카드) → 잰 줄 간격·줄 상자 높이(겹침 0) ·
// 큰 글자 상자 안 작은 글 → 비율 기준은 글 크기 · 겹침 점검(overlapCheck): 줄 간격 < 글자 × 0.9 문단·같은 칸 세로 겹침 문단(표 안까지) ·
// 글 보존(2026-10-28): 딱지(안에 블록이 든 inline-block) 옆 글자 크기 0 inline이 감싼 글 → 버리지 않고 딱지와 한 행 나란히 ·
// 격자에서 칸을 얻지 못하는 글 흐름(상자 높이가 거의 0이고 글이 상자 밖으로 넘침) → 버리지 않고 차례로 쌓음 · 딱지 아래 줄로 감긴 글은 옆 상자가 아님(글 보존) ·
// 소스 규칙: 추출기·변환기·스냅숏·사본 뜨기(capture)·판정(policy)·그림 받기(pictures)에 화면 클래스(k-…)·블록 종류 이름·클래스 선택자가 없음(범용성) ·
// 글꼴 판정 기억(2026-11-17): 같은 style 아래 글 조각이 많아도 글꼴 목록은 style마다 한 번 — 글자 모양·근사 기록 횟수 그대로, 시간은 글 조각 수에 비례.
// 쪽 나눔(2026-12-01 — 사업 조판 묶음): 맨 위 흐름의 break-before: page 상자 → 그 첫 문단에 쪽 나눔(맨 첫 문단·꾸민 상자 안·비강제 값은 아님) ·
// 칸이 없거나 강제가 아니면 예전과 바이트까지 같음 · 고정 자료(예전 스냅숏)는 쪽 나눔 0.
// 2026-12-02: break-after: avoid 상자의 맨 아래 띠 마지막 문단(표면 품은 문단) → keepWithNext(칸 없음·page는 예전 바이트) · 글 든 SVG → 칸 안 글 + 칸 바탕 그림 채우기 ·
// 원·알약 모양 상자(decoImage) → 칸 바탕 그림 채우기(칠·테두리 없음, 근사 문구) · 딱지 빈칸(기하 — 안쪽·바깥, 공백으로 붙은 글·줄 바뀐 자리는 넣지 않음, 문단 끝·머리여도 남김).
// 2026-12-02(뷰어 실험 E·⑤·⑥): 첫 문단 커서(글자처럼 취급한 높은 표 → 문단 끝 글자 = 본문 글자) · 긴 영문·숫자 덩어리 양쪽 정렬 → 왼쪽 · 칸 끝 줄 반 여백(아래 안 여백, 가운데는 위에도).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import JSZip from "jszip";
import { validateHwpx } from "kordoc";
import type { Para, Table } from "../../hwp/model.ts";
import { BLOCK_KINDS } from "../blocks.ts";
import { REPORT_PAGE_MM } from "../section-hwpx.ts";
import { hangCheck } from "../../hwpx/hang.ts";
import { alignOf, gradientMean, imageFillMode, lastAlignOf, lenMm, overlapCheck, parseGradient, shadowRing, snapshotHwpxInput, snapshotToHwpx, splitTop, wordBreakOf } from "./convert.ts";
import type { LayoutSnapshot, Rect, SnapBox, SnapNode, SnapPseudo, SnapStyle, SnapText } from "./snapshot.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** 시험 쪽 정의: 경평 초안 판면(section-hwpx.ts REPORT_PAGE_MM) — 변환기는 쪽 정의를 인자로 받음 */
const PAGE = REPORT_PAGE_MM;
const HU = 7200 / 25.4;
const hu = (v: number) => Math.round(v * HU);
const side = (w = 0, style = "none", color = "rgb(0, 0, 0)") => ({ w, style, color });
function style(o: Partial<SnapStyle> = {}): SnapStyle {
  return {
    display: "block",
    position: "static",
    bg: "rgba(0, 0, 0, 0)",
    bgImage: "none",
    border: [side(), side(), side(), side()],
    pad: [0, 0, 0, 0],
    radius: "0px",
    shadow: "none",
    clipPath: "none",
    opacity: 1,
    fontFamily: '"KcaBody", serif',
    fontSize: 10,
    fontWeight: 300,
    fontStyle: "normal",
    color: "rgb(17, 17, 17)",
    lineHeight: 15,
    textAlign: "justify",
    textAlignLast: "auto",
    textJustify: "",
    letterSpacing: 0,
    wordSpacing: 0,
    verticalAlign: "baseline",
    textIndent: 0,
    textDecoration: "none",
    whiteSpace: "normal",
    wordBreak: "keep-all",
    ...o,
  };
}
const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
/** 한 줄 글(줄 부분 하나) */
const text = (t: string, r: Rect): SnapText => ({ kind: "text", text: t, frags: [{ at: 0, ...r }] });
const box = (tag: string, r: Rect, children: SnapNode[], st: Partial<SnapStyle> = {}, extra: Partial<SnapBox> = {}): SnapBox => ({ kind: "box", tag, rect: r, style: style(st), children, ...extra });
const snap = (children: SnapNode[], h = 100): LayoutSnapshot => ({ version: 1, frame: { w: 170, h }, root: box("div", rect(0, 0, 170, h), children) });
const allBorder = (w: number, color: string): SnapStyle["border"] => [side(w, "solid", color), side(w, "solid", color), side(w, "solid", color), side(w, "solid", color)];

const texts = (p: Para) => p.items.map((it) => (it.kind === "text" ? it.text : "")).join("");
function tablesIn(ps: Para[], out: Table[] = []): Table[] {
  for (const p of ps)
    for (const it of p.items)
      if (it.kind === "obj" && it.obj.kind === "table") {
        out.push(it.obj);
        for (const c of it.obj.cells) tablesIn(c.paras, out);
      }
  return out;
}
/** 표 칸 자리: 행·열 자리마다 칸이 꼭 하나, 첫 행 칸 폭 합 = 표 폭 */
function checkGrid(t: Table) {
  const seen = Array.from({ length: t.rows }, () => Array.from({ length: t.cols }, () => 0));
  for (const c of t.cells) for (let r = c.row; r < c.row + c.rowSpan; r++) for (let k = c.col; k < c.col + c.colSpan; k++) seen[r][k] += 1;
  assert.ok(seen.every((row) => row.every((v) => v === 1)), `칸 자리가 비거나 겹침 ${JSON.stringify(seen)}`);
  const row0 = t.cells.filter((c) => c.row === 0).reduce((a, c) => a + c.width, 0);
  assert.equal(row0, t.pos.width);
}

test("세로로 쌓인 두 글 흐름 → 문단 둘, 사이 빈틈은 둘째 문단 위 간격 · 표 없음", () => {
  const s = snap([box("p", rect(0, 0, 170, 6), [text("첫째 문단", rect(0, 0.5, 20, 4))]), box("p", rect(0, 10, 170, 6), [text("둘째 문단", rect(0, 10.5, 20, 4))])]);
  const { input } = snapshotHwpxInput(s, { lines: false, page: PAGE });
  assert.equal(input.paras.length, 2);
  assert.deepEqual(input.paras.map(texts), ["첫째 문단", "둘째 문단"]);
  assert.equal(tablesIn(input.paras).length, 0);
  const pp = input.doc.paraPrs;
  assert.equal(pp[input.paras[0].paraPr].before, 0);
  assert.equal(pp[input.paras[1].paraPr].before, hu(4));
  // 줄 높이 15pt ÷ 글자 10pt → 150%, keep-all → 한글 어절 단위(BREAK_WORD)
  assert.equal(pp[input.paras[0].paraPr].lineSpacing, 150);
  assert.equal(pp[input.paras[0].paraPr].breakNonLatin, "BREAK_WORD");
});

test("가로로 나란한 꾸민 상자 셋 → 한 행 세 칸 표(열 폭 = 상자 폭) · 칸 자리 빠짐·겹침 없음", () => {
  const cell = (x: number, w: number, t: string) => box("div", rect(x, 0, w, 20), [text(t, rect(x + 1, 1, 10, 4))], { border: allBorder(0.5, "rgb(75, 76, 75)") });
  const s = snap([cell(0, 50, "가"), cell(50, 60, "나"), cell(110, 60, "다")]);
  const { input } = snapshotHwpxInput(s, { lines: false, page: PAGE });
  assert.equal(input.paras.length, 1);
  const [t] = tablesIn(input.paras);
  assert.equal(t.rows, 1);
  assert.equal(t.cols, 3);
  checkGrid(t);
  const ws = [...t.cells].sort((a, b) => a.col - b.col).map((c) => c.width);
  assert.deepEqual(ws, [hu(50) - hu(0), hu(110) - hu(50), hu(170) - hu(110)]);
  assert.deepEqual([...t.cells].sort((a, b) => a.col - b.col).map((c) => texts(c.paras[0])), ["가", "나", "다"]);
});

test("테두리·배경이 있는 칸 → 칸 테두리/배경(굵기·색·채움) · 안 여백 = 테두리 + 안 여백", () => {
  const b = box("div", rect(10, 0, 100, 20), [text("칸 글", rect(13, 2, 10, 4))], { border: allBorder(0.5, "rgb(126, 127, 126)"), bg: "rgb(215, 216, 215)", pad: [1, 2, 1, 2] });
  const { input } = snapshotHwpxInput(snap([b]), { lines: false, page: PAGE });
  const [t] = tablesIn(input.paras);
  checkGrid(t);
  const c = t.cells[0];
  const bf = input.doc.borderFills[c.borderFill]!;
  assert.deepEqual([bf.left, bf.top].map((x) => [x.type, x.width, x.color]), [
    ["SOLID", 0.5, "#7E7F7E"],
    ["SOLID", 0.5, "#7E7F7E"],
  ]);
  assert.equal(bf.fill?.color, "#D7D8D7");
  // 아래 안 여백 = 테두리 + 안 여백 + 끝 줄 반 여백((줄 간격 15pt − 글자 10pt) ÷ 2 = 2.5pt = 250 — 2026-12-02 칸 끝 줄 여유)
  assert.deepEqual(c.margin, [hu(12.5) - hu(10), hu(110) - hu(107.5), hu(1.5), hu(20) - hu(18.5) + 250]);
  // 영역보다 좁은 표: 품은 문단의 왼쪽 여백 = 왼쪽 빈틈
  assert.equal(input.doc.paraPrs[input.paras[0].paraPr].left, hu(10));
});

test("그림자 고리(shadowRing): 오프셋·흐림 없이 번지기만 있는 한 겹만 고리 — 여러 겹·오프셋·흐림·none은 null", () => {
  assert.deepEqual(shadowRing("rgb(75, 76, 75) 0px 0px 0px 0.64px inset"), { w: 0.64 * (25.4 / 96), color: "rgb(75, 76, 75)" });
  assert.deepEqual(shadowRing("rgb(199, 154, 0) 0px 0px 0px 1px"), { w: 25.4 / 96, color: "rgb(199, 154, 0)" });
  assert.equal(shadowRing("none"), null);
  assert.equal(shadowRing(""), null);
  assert.equal(shadowRing("rgba(255, 255, 255, 0.35) 2px 2px 0px 0px inset"), null);
  assert.equal(shadowRing("rgb(126, 127, 126) 1.86667px 1.86667px 0px 0px"), null);
  assert.equal(shadowRing("rgb(0, 0, 0) 0px 0px 4px 1px"), null);
  assert.equal(shadowRing("rgb(255, 255, 255) 0px 0px 0px 2px inset, rgb(185, 186, 185) 0px 0px 0px 2.8px inset"), null);
});

test("그림자 고리 → 칸 실선 테두리(자기 테두리가 없는 변만) · 칩도 글자 테두리 · 오프셋 그림자는 예전처럼 테두리 없음", () => {
  // 확인 질문 A 표지 모양: 흰 바탕 + 0.64px 안쪽 고리
  const ring = box("span", rect(10, 0, 4.4, 4.2), [text("A", rect(11, 0, 2, 4))], { bg: "rgb(255, 255, 255)", shadow: "rgb(75, 76, 75) 0px 0px 0px 0.64px inset" });
  const own = box("div", rect(30, 0, 40, 10), [text("자기 선", rect(31, 1, 10, 4))], { bg: "rgb(241, 242, 241)", border: [side(0.5, "solid", "rgb(0, 0, 0)"), side(), side(), side()], shadow: "rgb(185, 186, 185) 0px 0px 0px 0.64px inset" });
  const drop = box("div", rect(80, 0, 40, 10), [text("그림자", rect(81, 1, 10, 4))], { bg: "rgb(241, 242, 241)", shadow: "rgb(126, 127, 126) 1.86667px 1.86667px 0px 0px" });
  const { input, approx } = snapshotHwpxInput(snap([ring, own, drop]), { lines: false, page: PAGE });
  const bfOf = (word: string) => {
    const t = tablesIn(input.paras).find((x) => x.cells.some((c) => texts(c.paras[0]) === word))!;
    return input.doc.borderFills[t.cells.find((c) => texts(c.paras[0]) === word)!.borderFill]!;
  };
  const a = bfOf("A");
  assert.deepEqual([a.left, a.right, a.top, a.bottom].map((x) => [x.type, x.color]), Array(4).fill(["SOLID", "#4B4C4B"]));
  const o = bfOf("자기 선");
  assert.deepEqual([o.top.width, o.top.color], [0.5, "#000000"]);
  assert.deepEqual([o.left.type, o.left.color], ["SOLID", "#B9BAB9"]);
  const d = bfOf("그림자");
  assert.deepEqual([d.left, d.top].map((x) => x.type), ["NONE", "NONE"]);
  assert.ok(approx.some((x) => x.kind === "그림자 고리(box-shadow 번지기) → 실선 테두리"));
  assert.ok(approx.some((x) => x.kind === "그림자(box-shadow) 생략"));
  // 글 속 칩(「확인」 칩 모양): 고리 → 글자 테두리
  const chip = box("span", rect(20, 0.5, 12, 4), [text("확인", rect(21, 0.5, 8, 4))], { display: "inline-block", bg: "rgb(255, 241, 184)", shadow: "rgb(199, 154, 0) 0px 0px 0px 1px inset" });
  const p = box("p", rect(0, 0, 170, 6), [text("앞 글 ", rect(0, 0.5, 18, 4)), chip]);
  const r2 = snapshotHwpxInput(snap([p]), { lines: false, page: PAGE });
  const cps = r2.input.paras[0].items.flatMap((it) => (it.kind === "text" && it.text.includes("확인") ? [r2.input.doc.charPrs[it.charPr]] : []));
  assert.ok(cps.length > 0 && cps.every((c) => c.borderFill !== undefined && r2.input.doc.borderFills[c.borderFill!]!.left.type === "SOLID"));
});

test("막대 그래프 트랙의 안쪽 고리: width:100% 막대(트랙을 다 덮어 한 칸) → 짙은 칸 테두리 없음 · 부분 막대 → 트랙 테두리 있음", () => {
  // 화면의 .k-barc__t(옅은 채움 + 안쪽 고리) 안 .k-barc__b(짙은 채움). 안쪽 고리는 자식 아래에 그려져 100% 막대면 안 보임
  const track = (y: number, w: number) =>
    box("span", rect(10, y, 40, 3), [box("span", rect(10, y, w, 3), [], { bg: "rgb(75, 76, 75)" })], { bg: "rgb(241, 242, 241)", shadow: "rgb(185, 186, 185) 0px 0px 0px 0.64px inset" });
  const lab = (y: number, t: string) => box("p", rect(0, y, 170, 5), [text(t, rect(0, y, 10, 4))]);
  const { input } = snapshotHwpxInput(snap([lab(0, "가득"), track(6, 40), lab(12, "부분"), track(18, 14)]), { lines: false, page: PAGE });
  const tbs = tablesIn(input.paras);
  const sides = (bf: number) => {
    const x = input.doc.borderFills[bf]!;
    return [x.left, x.right, x.top, x.bottom].map((e) => e.type);
  };
  const full = tbs.find((t) => t.cells.length === 1 && Math.abs(t.pos.width - hu(40)) <= 1)!;
  assert.deepEqual(sides(full.cells[0].borderFill), Array(4).fill("NONE"));
  const part = tbs.find((t) => t !== full && Math.abs(t.pos.width - hu(40)) <= 1)!;
  const partSides = part.cells.flatMap((c) => sides(c.borderFill));
  assert.ok(partSides.includes("SOLID"), "부분 막대 트랙에는 고리 테두리");
});

test("칩: 테두리 있는 인라인 상자 → 글자 테두리/배경 · 배경만 → 음영 · 화면 1px 선 → 한글 가는 선 0.12mm", () => {
  const chip = box("span", rect(20, 0.5, 12, 4), [text("칩", rect(21, 0.5, 4, 4))], { display: "inline-block", border: allBorder(25.4 / 96, "rgb(75, 76, 75)"), bg: "rgb(255, 255, 255)" });
  const shade = box("span", rect(40, 0.5, 12, 4), [text("음영", rect(40, 0.5, 8, 4))], { display: "inline", bg: "rgb(255, 241, 184)" });
  const p = box("p", rect(0, 0, 170, 6), [text("앞 글 ", rect(0, 0.5, 18, 4)), chip, text(" 가운데 ", rect(33, 0.5, 6, 4)), shade]);
  const { input, approx } = snapshotHwpxInput(snap([p]), { lines: false, page: PAGE });
  const items = input.paras[0].items.filter((it) => it.kind === "text") as Extract<Para["items"][number], { kind: "text" }>[];
  const chipRun = items.find((it) => it.text === "칩")!;
  const cp = input.doc.charPrs[chipRun.charPr];
  assert.ok(cp.borderFill > 0, "칩 글자에 테두리/배경");
  const bf = input.doc.borderFills[cp.borderFill]!;
  assert.equal(bf.left.width, 0.12);
  assert.equal(bf.fill?.color, "#FFFFFF");
  const shadeRun = items.find((it) => it.text === "음영")!;
  assert.equal(input.doc.charPrs[shadeRun.charPr].shade, "#FFF1B8");
  assert.equal(input.doc.charPrs[shadeRun.charPr].borderFill, 0);
  // 2026-12-02 딱지 빈칸(기하): 칩 글이 테두리 안쪽에서 0.74mm·6.7mm(≥ 0.2em) 떨어져 안쪽 빈칸 둘, 음영 상자 글 뒤 4mm 빈자리 → 안쪽 빈칸(늘 남김)
  assert.equal(texts(input.paras[0]), "앞 글  칩  가운데 음영 ");
  assert.ok(approx.some((a) => a.kind.startsWith("화면 1px 선")));
});

test("절대 위치 ::before 한 글자(왼쪽 안 여백 안) → 문단 글머리표 · 그라데이션 → 색 평균 + 근사 기록", () => {
  const before: SnapPseudo = { text: "•", style: style({ position: "absolute", display: "block" }), rect: rect(0.2, 0, 1.5, 5) };
  const li = box("li", rect(0, 0, 170, 6), [text("글머리 문단", rect(3.5, 0.5, 20, 4))], { display: "list-item", position: "relative", pad: [0, 0, 0, 3.5] }, { before });
  const grad = box("div", rect(0, 10, 170, 8), [text("띠", rect(1, 11, 4, 4))], { bgImage: "linear-gradient(90deg, rgb(215, 216, 215) 0%, rgb(255, 255, 255) 100%)" });
  const { input, approx } = snapshotHwpxInput(snap([li, grad]), { lines: false, page: PAGE });
  const pp = input.doc.paraPrs[input.paras[0].paraPr];
  assert.equal(pp.headingType, "BULLET");
  assert.equal(input.doc.bullets[pp.headingId - 1].char, "•");
  assert.equal(input.doc.bullets[pp.headingId - 1].head.textOffset, hu(3.5 - 1.7));
  // 내어쓰기(2026-10-28): 첫 줄은 부호 자리(left), 둘째 줄부터 글 시작(left − intent) · 자동 내어쓰기는 끔(켜면 한글이 글머리표 폭을 더함)
  assert.equal(pp.left, hu(0.2));
  assert.equal(pp.indent, -hu(3.5 - 0.2));
  assert.equal(input.doc.bullets[pp.headingId - 1].head.autoIndent, false);
  assert.equal(texts(input.paras[0]), "글머리 문단");
  const [t] = tablesIn(input.paras);
  // (215+255)/2 = 235(EB) · (216+255)/2 = 235.5 → 236(EC)
  assert.equal(input.doc.borderFills[t.cells[0].borderFill]!.fill?.color, "#EBECEB");
  assert.ok(approx.some((a) => a.kind === "그라데이션 배경 → 색 평균 단색"));
});

test("줄 상자 → (나) linesegarray 시작 글자·세로 위치 · (가)는 줄 배치 없음 · 두 판 모두 validateHwpx 통과", async () => {
  // 표 다음의 두 줄 문단: 「가나다라 」(0~4) 다음 줄 「마바사」(5~) — 줄 높이 15pt(5.29mm).
  // (첫 문단은 쓰기 계층이 구역 정의 조종 문자만큼 둘째 줄부터 시작 위치를 미루므로 둘째 문단으로 시험)
  const L = (15 * 25.4) / 72;
  const t: SnapText = { kind: "text", text: "가나다라 마바사", frags: [{ at: 0, x: 0, y: 21, w: 30, h: 4 }, { at: 5, x: 0, y: 21 + L, w: 20, h: 4 }] };
  const s = snap([box("div", rect(0, 0, 60, 10), [text("칸", rect(1, 1, 4, 4))], { border: allBorder(0.5, "rgb(0, 0, 0)") }), box("p", rect(0, 20, 40, 2 * L), [t], { textAlign: "left" })]);
  const a = snapshotHwpxInput(s, { lines: false, page: PAGE });
  assert.equal(a.input.paras[1].lines.length, 0);
  const b = snapshotHwpxInput(s, { lines: true, page: PAGE });
  const ls = b.input.paras[1].lines;
  assert.deepEqual(
    ls.map((l) => l.textpos),
    [0, 5],
  );
  assert.ok(Math.abs(ls[1].vertpos - ls[0].vertpos - hu(L)) <= 1, `줄 간격 ${ls[1].vertpos - ls[0].vertpos} ≈ ${hu(L)}`);
  assert.equal(ls[0].vertpos, hu(23 - L / 2));
  assert.equal(ls[0].vertsize, 1000);
  assert.equal(ls[0].spacing, hu(L) - 1000);
  for (const lines of [false, true]) {
    const { bytes } = await snapshotToHwpx(s, { lines, page: PAGE });
    const v: any = await (validateHwpx as any)(Buffer.from(bytes));
    assert.equal(v.ok, true, JSON.stringify(v.issues));
    const zip = await JSZip.loadAsync(bytes);
    const sec = await zip.file("Contents/section0.xml")!.async("string");
    if (lines) assert.match(sec, /<hp:lineseg textpos="0"[^>]*\/><hp:lineseg textpos="5"/);
    else assert.doesNotMatch(sec, /<hp:linesegarray>/);
  }
});

test("격자: 맞닿은 표 행(같은 열 경계)·여러 행에 걸친 칸 → 한 표, 칸 합치기 · 칸 자리 빠짐·겹침 없음", () => {
  const c = (x: number, y: number, w: number, h: number, t: string) => box("td", rect(x, y, w, h), [text(t, rect(x + 1, y + 1, 4, 4))], { display: "table-cell", border: allBorder(0.5, "rgb(0, 0, 0)") });
  // 2행 × 3열, 가운데 열은 두 행에 걸침
  const s = snap([c(0, 0, 40, 10, "가"), c(40, 0, 20, 20, "걸침"), c(60, 0, 110, 10, "나"), c(0, 10, 40, 10, "다"), c(60, 10, 110, 10, "라")]);
  const { input } = snapshotHwpxInput(s, { lines: false, page: PAGE });
  const ts = tablesIn(input.paras);
  assert.equal(ts.length, 1);
  checkGrid(ts[0]);
  assert.equal(ts[0].rows, 2);
  assert.equal(ts[0].cols, 3);
  const span = ts[0].cells.find((x) => texts(x.paras[0]) === "걸침")!;
  assert.equal(span.rowSpan, 2);
});

test("소스 규칙: 추출기·변환기·스냅숏·사본 뜨기·판정에 화면 클래스 이름(k-…)·블록 종류 이름·클래스 선택자가 없음", () => {
  for (const f of ["extract.ts", "convert.ts", "snapshot.ts", "capture.ts", "policy.ts", "read-body.ts", "pictures.ts"]) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /(^|[^\w-])k-[a-z]/m, `${f}: 화면 클래스 이름`);
    assert.doesNotMatch(src, /className|classList/, `${f}: 클래스로 가름`);
    assert.doesNotMatch(src, /querySelector(All)?\(\s*["'`][^"'`]*[.#[]/, `${f}: 클래스·id·속성 선택자`);
    // 블록 종류 이름(따옴표 글) — "table"은 한글 모델의 개체 종류(kind: "table")라 뺌
    for (const k of BLOCK_KINDS.filter((x) => x !== "table")) assert.ok(!src.includes(`"${k}"`) && !src.includes(`'${k}'`), `${f}: 블록 종류 「${k}」`);
  }
});

/** 여러 줄 글(줄마다 [시작 글자, 세로 위치]) */
const lined = (t: string, x: number, w: number, starts: [number, number][]): SnapText => ({ kind: "text", text: t, frags: starts.map(([at, y]) => ({ at, x, y, w, h: 4 })) });
const ppOf = (input: ReturnType<typeof snapshotHwpxInput>["input"], p: Para) => input.doc.paraPrs[p.paraPr];

test("한 줄 글 → 줄 넘김 SQUEEZE(한글이 자간을 줄여 한 줄로) · 여러 줄·줄바꿈 있는 글은 BREAK(파일에 기본값) · 상자 안 칩 글도", async () => {
  const one = box("p", rect(0, 0, 170, 6), [text("한 줄 제목", rect(0, 0.5, 30, 4))], { textAlign: "left" });
  const two = box("p", rect(0, 10, 40, 11), [lined("여러 줄 문단 글입니다", 0, 40, [[0, 10.5], [7, 15.5]])], { textAlign: "left" });
  const br = box("p", rect(0, 25, 40, 11), [text("윗줄", rect(0, 25.5, 10, 4)), { kind: "br" }, text("아랫줄", rect(0, 30.5, 12, 4))], { textAlign: "left" });
  // 글 폭에 딱 맞춘 작은 상자(칩) 안 글
  const chip = box("span", rect(100, 40, 8, 4.5), [text("사진", rect(101, 40, 6, 4))], { border: allBorder(0.3, "rgb(0, 0, 0)"), pad: [0, 1, 0, 1], textAlign: "center" });
  const { input, stats } = snapshotHwpxInput(snap([one, two, br, chip]), { lines: false, page: PAGE });
  assert.equal(ppOf(input, input.paras[0]).lineWrap, "SQUEEZE");
  assert.equal(ppOf(input, input.paras[1]).lineWrap, undefined);
  assert.equal(ppOf(input, input.paras[2]).lineWrap, undefined);
  const [t] = tablesIn(input.paras);
  assert.equal(texts(t.cells[0].paras[0]), "사진");
  assert.equal(input.doc.paraPrs[t.cells[0].paras[0].paraPr].lineWrap, "SQUEEZE");
  assert.equal(stats.squeezed, 2);
  const { bytes } = await snapshotToHwpx(snap([one, two, br, chip]), { lines: false, page: PAGE });
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.equal(v.ok, true, JSON.stringify(v.issues));
  const head = await (await JSZip.loadAsync(bytes)).file("Contents/header.xml")!.async("string");
  assert.match(head, /lineWrap="SQUEEZE"/);
  assert.match(head, /lineWrap="BREAK"/);
});

test("칸 폭 여유: 영역 왼쪽에 붙은 열 나눔 띠는 끝 열을 영역 오른쪽 끝까지 넓힘 · 가운데 놓인 띠는 그대로", () => {
  const chip = (x: number) => box("span", rect(x, 0, 20, 6), [text("머리", rect(x + 2, 1, 16, 4))], { bg: "rgb(215, 216, 215)" });
  const title = (x: number) => box("span", rect(x, 0, 28, 6), [text("한 줄 이름", rect(x, 1, 28, 4))], { textAlign: "left" });
  const left = snapshotHwpxInput(snap([chip(0), title(22)]), { lines: false, page: PAGE });
  const [t1] = tablesIn(left.input.paras);
  checkGrid(t1);
  assert.equal(t1.pos.width, hu(170) - hu(0));
  const mid = snapshotHwpxInput(snap([chip(60), title(82)]), { lines: false, page: PAGE });
  const [t2] = tablesIn(mid.input.paras);
  assert.equal(t2.pos.width, hu(110) - hu(60));
  assert.equal(mid.input.doc.paraPrs[mid.input.paras[0].paraPr].align, "CENTER");
});

test("정렬 대응 표: text-align·text-align-last·text-justify → 한글 정렬(여러 줄·마지막 줄)", () => {
  const A = (textAlign: string, textAlignLast = "auto", textJustify = "") => ({ textAlign, textAlignLast, textJustify });
  const rows: [ReturnType<typeof A>, string, string][] = [
    [A("justify"), "JUSTIFY", "LEFT"],
    [A("justify", "auto", "inter-character"), "JUSTIFY", "LEFT"],
    [A("justify", "justify"), "DISTRIBUTE", "DISTRIBUTE"],
    [A("justify", "auto", "none"), "LEFT", "LEFT"],
    [A("justify", "center"), "JUSTIFY", "CENTER"],
    [A("left", "justify"), "LEFT", "DISTRIBUTE"],
    [A("start"), "LEFT", "LEFT"],
    [A("center"), "CENTER", "CENTER"],
    [A("-webkit-center"), "CENTER", "CENTER"],
    [A("right"), "RIGHT", "RIGHT"],
    [A("end"), "RIGHT", "RIGHT"],
  ];
  for (const [st, many, last] of rows) assert.deepEqual([alignOf(st), lastAlignOf(st)], [many, last], JSON.stringify(st));
});

test("정렬: 여러 줄 양쪽 → JUSTIFY · 마지막 줄까지 펴면 DISTRIBUTE(한 줄 글도) · 한 줄 양쪽 글은 펴지 않음", () => {
  const p = (y: number, st: Partial<SnapStyle>, multi: boolean) =>
    box("p", rect(0, y, 40, multi ? 11 : 6), [multi ? lined("양쪽 정렬 문단 글", 0, 40, [[0, y + 0.5], [6, y + 5.5]]) : text("한 줄 글", rect(0, y + 0.5, 40, 4))], st);
  const { input } = snapshotHwpxInput(snap([p(0, {}, true), p(20, { textAlignLast: "justify" }, true), p(40, { textAlignLast: "justify" }, false), p(60, {}, false)]), { lines: false, page: PAGE });
  assert.deepEqual(
    input.paras.map((x) => ppOf(input, x).align),
    ["JUSTIFY", "DISTRIBUTE", "DISTRIBUTE", "LEFT"],
  );
});

test("어절 단위 양쪽 정렬에서 화면이 어절 가운데(닫는 괄호 뒤)서 줄을 나눴으면 왼쪽 정렬 · 글자 단위면 양쪽 그대로", () => {
  // 「통합(’26.9.)」 뒤 「에」에서 화면 줄바꿈 — 한글 어절 단위는 여기서 못 나눔
  const t = "코레일 통합(’26.9.)에 맞춰";
  const at = t.indexOf("에");
  const mk = (wordBreak: string) => box("li", rect(0, 0, 37, 11), [lined(t, 0, 37, [[0, 0.5], [at, 5.5]])], { wordBreak });
  const keep = snapshotHwpxInput(snap([mk("keep-all")]), { lines: false, page: PAGE });
  assert.equal(ppOf(keep.input, keep.input.paras[0]).align, "LEFT");
  assert.ok(keep.approx.some((a) => a.kind.startsWith("어절 단위 양쪽 정렬인데")));
  // 글자 단위는 어절 가운데 줄바꿈 규칙을 쓰지 않음 — 이 글은 「(’26.9.)」(8자)가 꽉 찬 줄(13자)의 절반을 넘어 긴 덩어리 규칙으로 왼쪽(2026-12-02)
  const norm = snapshotHwpxInput(snap([mk("normal")]), { lines: false, page: PAGE });
  assert.equal(ppOf(norm.input, norm.input.paras[0]).align, "LEFT");
  assert.ok(!norm.approx.some((a) => a.kind.startsWith("어절 단위 양쪽 정렬인데")));
  assert.ok(norm.approx.some((a) => a.kind.startsWith("양쪽 정렬 좁은 줄에 끊을 수 없는")));
  // 공백에서 나눈 어절 단위 문단은 양쪽 그대로
  const sp = snapshotHwpxInput(snap([box("li", rect(0, 0, 37, 11), [lined(t, 0, 37, [[0, 0.5], [4, 5.5]])])]), { lines: false, page: PAGE });
  assert.equal(ppOf(sp.input, sp.input.paras[0]).align, "JUSTIFY");
});

test("word-break 대응 표: keep-all → 어절(BREAK_WORD) · normal·break-word → 글자(KEEP_WORD) · break-all → 영문도 글자 — 문단마다", () => {
  assert.deepEqual(wordBreakOf("keep-all"), { nonLatin: "BREAK_WORD", latin: "KEEP_WORD" });
  assert.deepEqual(wordBreakOf("normal"), { nonLatin: "KEEP_WORD", latin: "KEEP_WORD" });
  assert.deepEqual(wordBreakOf("break-word"), { nonLatin: "KEEP_WORD", latin: "KEEP_WORD" });
  assert.deepEqual(wordBreakOf("break-all"), { nonLatin: "KEEP_WORD", latin: "BREAK_WORD" });
  const p = (y: number, wordBreak: string) => box("p", rect(0, y, 170, 6), [text("문단", rect(0, y + 0.5, 10, 4))], { wordBreak });
  const { input } = snapshotHwpxInput(snap([p(0, "keep-all"), p(10, "normal"), p(20, "break-all")]), { lines: false, page: PAGE });
  assert.deepEqual(
    input.paras.map((x) => [ppOf(input, x).breakNonLatin, ppOf(input, x).breakLatin]),
    [
      ["BREAK_WORD", "KEEP_WORD"],
      ["KEEP_WORD", "KEEP_WORD"],
      ["KEEP_WORD", "BREAK_WORD"],
    ],
  );
});

test("SVG 그림(PNG) → 한글 그림(글자처럼 취급, 화면 상자 크기) · 같은 그림은 한 벌 · 그리지 못한 SVG는 자리만 · validateHwpx 통과", async () => {
  // 1×1 투명 PNG(합성)
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const svg = (x: number, y: number, image?: { png: string; w: number; h: number }) => box("svg", rect(x, y, 6, 24), [], {}, { replaced: "svg", ...(image ? { image } : {}) });
  const cellBox = (x: number, w: number, t: string) => box("div", rect(x, 0, w, 24), [text(t, rect(x + 1, 1, 10, 4))], { border: allBorder(0.5, "rgb(0, 0, 0)") });
  const s = snap([cellBox(0, 60, "앞"), svg(62, 0, { png, w: 23, h: 91 }), cellBox(70, 60, "뒤"), svg(80, 40, { png, w: 23, h: 91 }), svg(120, 40)]);
  const { input, stats, approx } = snapshotHwpxInput(s, { lines: false, page: PAGE });
  assert.equal(stats.pics, 2);
  assert.equal(input.images.size, 1);
  assert.deepEqual([...input.images.values()][0].data.slice(0, 4), Uint8Array.from([0x89, 0x50, 0x4e, 0x47]));
  const pics: any[] = [];
  const walk = (ps: Para[]) => {
    for (const p of ps)
      for (const it of p.items)
        if (it.kind === "obj") {
          if (it.obj.kind === "pic") pics.push(it.obj);
          else if (it.obj.kind === "table") for (const c of it.obj.cells) walk(c.paras);
        }
  };
  walk(input.paras);
  assert.equal(pics.length, 2);
  for (const p of pics) {
    assert.deepEqual([p.curW, p.curH, p.pos.treatAsChar], [hu(6), hu(24), true]);
    assert.equal(p.bin, 1);
  }
  assert.ok(approx.some((a) => a.kind === "SVG 도형 → 자리만(생략)"));
  const { bytes } = await snapshotToHwpx(s, { lines: false, page: PAGE });
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.equal(v.ok, true, JSON.stringify(v.issues));
  const zip = await JSZip.loadAsync(bytes);
  assert.ok(zip.file("BinData/image1.png"));
  assert.match(await zip.file("Contents/section0.xml")!.async("string"), /<hp:pic [^>]*>.*<hc:img binaryItemIDRef="image1"/);
});

/** 표 안 모든 칸(깊이 상관없이) */
function cellsIn(ps: Para[]): Table["cells"] {
  return tablesIn(ps).flatMap((t) => t.cells);
}
const PX = 25.4 / 96;

test("배경 안쪽 가는 선(한 줄 크기·no-repeat) → 상자를 칠하지 않고 그 자리 격자 경계선 · 선을 가로지르는 채운 상자는 선을 가림 · 화면 채움 기록에 어두운 색 없음", async () => {
  // 연혁 띠 꼴(합성): 꾸밈 없는 상자 위 8.2mm 자리에 0.8px 가로 선 배경, 흰 점 셋이 선에 걸쳐 있음 · 위에 칩 글, 아래에 글
  const line = { bgImage: "linear-gradient(rgb(75, 76, 75), rgb(75, 76, 75))", bgSize: "100% 0.8px", bgPosition: `0px ${(8.2 / PX).toFixed(4)}px`, bgRepeat: "no-repeat" };
  const dot = (x: number) => box("span", rect(x, 18, 3.2, 3.2), [], { bg: "rgb(255, 255, 255)", radius: "50%" });
  const label = (x: number, t: string) => box("p", rect(x, 12, 40, 5), [text(t, rect(x, 12.5, 20, 4))], { textAlign: "left" });
  const body = (x: number, t: string) => box("p", rect(x, 23, 40, 5), [text(t, rect(x, 23.5, 30, 4))], { textAlign: "left" });
  const strip = box("ol", rect(10, 10, 150, 20), [label(10, "첫 단계"), label(60, "둘째 단계"), label(110, "셋째 단계"), dot(30), dot(80), dot(130), body(10, "첫 글"), body(60, "둘째 글"), body(110, "셋째 글")], { display: "grid", ...line });
  const s = snap([strip]);
  const { input, fills, stats, approx } = snapshotHwpxInput(s, { lines: false, page: PAGE });
  assert.ok(!fills.some((f) => f.color === "#4B4C4B"), "선 색으로 칠한 칸이 없음");
  assert.ok(approx.some((a) => a.kind === "가는 선 배경(그라데이션) → 그 자리 칸 경계선"));
  const cells = cellsIn(input.paras);
  const bfOf = (c: (typeof cells)[number]) => input.doc.borderFills[c.borderFill]!;
  const ruled = cells.filter((c) => bfOf(c).top.color === "#4B4C4B");
  // 점 사이·양 끝 빈 칸 4개에 위 변, 흰 점 칸에는 없음
  assert.equal(ruled.length, 4);
  assert.equal(stats.rules, 4);
  for (const c of ruled) assert.deepEqual([bfOf(c).top.type, bfOf(c).top.width, bfOf(c).fill], ["SOLID", 0.12, null]);
  const dots = cells.filter((c) => bfOf(c).fill?.color === "#FFFFFF");
  assert.equal(dots.length, 3);
  for (const c of dots) assert.equal(bfOf(c).top.type, "NONE");
  for (const t of tablesIn(input.paras)) checkGrid(t);
  // 글은 그대로
  const all = (ps: Para[]): string => ps.map((p) => texts(p) + p.items.map((it) => (it.kind === "obj" && it.obj.kind === "table" ? it.obj.cells.map((c) => all(c.paras)).join("") : "")).join("")).join("");
  for (const t of ["첫 단계", "둘째 단계", "셋째 단계", "첫 글", "둘째 글", "셋째 글"]) assert.ok(all(input.paras).includes(t), t);
  const { bytes } = await snapshotToHwpx(s, { lines: false, page: PAGE });
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.equal(v.ok, true, JSON.stringify(v.issues));
});

test("배경 가장자리 가는 선(아래 끝·폭 전체) → 칸 테두리 아래 변(칠하지 않음) · 홀로 있는 선 → 가는 칸 하나(위 변)", () => {
  const under = box("div", rect(0, 0, 170, 8), [text("밑줄 띠", rect(1, 1, 20, 4))], { bgImage: "linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))", bgSize: "100% 1px", bgPosition: "0% 100%", bgRepeat: "no-repeat" });
  const lone = box("div", rect(0, 12, 170, 6), [], { bgImage: "linear-gradient(rgb(126, 127, 126), rgb(126, 127, 126))", bgSize: "50% 2px", bgPosition: `0px ${(3 / PX).toFixed(3)}px`, bgRepeat: "no-repeat" });
  const { input, fills } = snapshotHwpxInput(snap([under, lone]), { lines: false, page: PAGE });
  assert.equal(fills.length, 0);
  const [t1, t2] = tablesIn(input.paras);
  const b1 = input.doc.borderFills[t1.cells[0].borderFill]!;
  assert.deepEqual([b1.bottom.type, b1.bottom.width, b1.bottom.color, b1.top.type, b1.fill], ["SOLID", 0.12, "#000000", "NONE", null]);
  assert.equal(texts(t1.cells[0].paras[0]), "밑줄 띠");
  // 2px 선은 0.5mm 굵기 표에서 가장 가까운 값, 폭은 상자의 절반
  const b2 = input.doc.borderFills[t2.cells[0].borderFill]!;
  assert.deepEqual([b2.top.type, b2.top.width, b2.top.color], ["SOLID", 0.5, "#7E7F7E"]);
  assert.equal(t2.pos.width, hu(85));
});

test("대부분 투명한 층(대각선 그라데이션)·상자 일부만 칠하는 층 → 칠하지 않음 · 꽉 찬 층은 색 평균 그대로 · 여러 층은 아래부터 섞음", () => {
  const diag = box("div", rect(0, 0, 50, 20), [text("대각", rect(1, 1, 8, 4))], {
    border: allBorder(0.5, "rgb(0, 0, 0)"),
    bgImage: "linear-gradient(to right top, rgba(0, 0, 0, 0) calc(50% - 0.533333px), rgb(170, 170, 170) 50%, rgba(0, 0, 0, 0) calc(50% + 0.533333px))",
  });
  const corner = box("div", rect(60, 0, 50, 20), [text("구석", rect(61, 1, 8, 4))], { border: allBorder(0.5, "rgb(0, 0, 0)"), bgImage: "linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))", bgSize: "20% 20%", bgRepeat: "no-repeat" });
  const both = box("div", rect(120, 0, 50, 20), [text("둘", rect(121, 1, 8, 4))], {
    border: allBorder(0.5, "rgb(0, 0, 0)"),
    bgImage: "linear-gradient(to right top, rgba(0, 0, 0, 0) calc(50% - 0.533333px), rgb(170, 170, 170) 50%, rgba(0, 0, 0, 0) calc(50% + 0.533333px)), linear-gradient(rgb(238, 238, 238), rgb(255, 255, 255))",
    bgSize: "auto, auto",
    bgPosition: "0% 0%, 0% 0%",
    bgRepeat: "repeat, repeat",
  });
  const { input, approx } = snapshotHwpxInput(snap([diag, corner, both]), { lines: false, page: PAGE });
  const fillOf = (t: string) => {
    const c = cellsIn(input.paras).find((x) => x.paras.some((p) => texts(p) === t))!;
    return input.doc.borderFills[c.borderFill]!.fill?.color ?? null;
  };
  assert.equal(fillOf("대각"), null);
  assert.equal(fillOf("구석"), null);
  // 아래 층(238→255 평균 246.5)만 칠함, 위 대각선 층은 생략
  assert.equal(fillOf("둘"), "#F7F7F7");
  assert.ok(approx.some((a) => a.kind.startsWith("배경 그림이 상자 대부분을 칠하지 않음")));
});

test("그라데이션 읽기: 맨 위 수준 나누기·계산값 길이(px·%·calc)·멈춤 자리 채우기·선을 따라 잰 평균(불투명도·색)", () => {
  assert.deepEqual(splitTop("linear-gradient(rgb(1, 2, 3), red), url(a.png)", ","), ["linear-gradient(rgb(1, 2, 3), red)", "url(a.png)"]);
  assert.deepEqual(splitTop("calc(100% - 3px) 90%", " "), ["calc(100% - 3px)", "90%"]);
  assert.equal(lenMm("96px", 0), 25.4);
  assert.equal(lenMm("50%", 40), 20);
  assert.ok(Math.abs((lenMm("calc(100% - 3px)", 10) as number) - (10 - 3 * PX)) < 1e-9);
  assert.equal(lenMm("auto", 10), null);
  // 두 자리 멈춤(0 40%)이 계산값에서 둘로 풀린 꼴: 40%까지 짙은 색, 뒤는 옅은 색 → 넓이로 잰 평균
  const hard = parseGradient("linear-gradient(90deg, rgb(75, 76, 75) 0px, rgb(75, 76, 75) 40%, rgb(238, 238, 238) 40%)", 100)!;
  assert.deepEqual(hard.stops.map((x) => x.at), [0, 0.4, 0.4]);
  const m = gradientMean(hard);
  assert.equal(m.a, 1);
  assert.ok(Math.abs(m.r - (0.4 * 75 + 0.6 * 238)) < 1e-9);
  // 자리 없는 멈춤은 고르게, 양 끝 투명 → 평균 불투명도 0.88
  const fade = parseGradient("linear-gradient(90deg, rgba(0, 0, 0, 0), rgb(255, 255, 255) 12%, rgb(255, 255, 255) 88%, rgba(0, 0, 0, 0))", 100)!;
  assert.deepEqual(fade.stops.map((x) => x.at), [0, 0.12, 0.88, 1]);
  assert.ok(Math.abs(gradientMean(fade).a - 0.88) < 1e-9);
  // 반복 그라데이션은 한 주기(px 자리 → 선 길이에 대한 몫)
  const rep = parseGradient("repeating-linear-gradient(45deg, rgb(241, 242, 241) 0px, rgb(241, 242, 241) 5px, rgb(230, 231, 230) 5px, rgb(230, 231, 230) 10px)", 50)!;
  assert.equal(rep.repeating, true);
  assert.ok(Math.abs(gradientMean(rep).r - 235.5) < 1e-9);
  assert.equal(parseGradient("url(a.png)", 10), null);
});

test("위첨자: 둘레 글보다 작은 글을 1/4 이상 올림 → supscript + 둘레 글 크기(카드 원본 방식) · 칩의 작은 이동·같은 크기 글 → 글자 위치 음수(한글은 음수가 위) · 내림 → 아래첨자", async () => {
  // 10.6pt 글 안: 6.1pt 위첨자(4pt 올림 = 5.333px), 8pt 칩(1.5pt 올림 = 2px), 같은 크기 글 2px 올림, 6.1pt 4pt 내림, super
  const sup = box("sup", rect(30, 0.5, 5, 2.4), [text("’25년", rect(30, 0.5, 5, 2.4))], { display: "inline", fontSize: 6.1, verticalAlign: "5.33333px", lineHeight: 0 });
  const chip = box("span", rect(40, 0.5, 10, 4), [text("칩", rect(41, 0.5, 4, 4))], { display: "inline-block", fontSize: 8, verticalAlign: "2px", border: allBorder(PX, "rgb(0, 0, 0)") });
  const same = box("span", rect(55, 0.5, 6, 4), [text("같은", rect(55, 0.5, 6, 4))], { display: "inline", fontSize: 10.6, verticalAlign: "2px" });
  const low = box("sub", rect(65, 2, 5, 2.4), [text("아래", rect(65, 2, 5, 2.4))], { display: "inline", fontSize: 6.1, verticalAlign: "-5.33333px" });
  const kw = box("sup", rect(75, 0.5, 3, 2.4), [text("주", rect(75, 0.5, 3, 2.4))], { display: "inline", fontSize: 8.8, verticalAlign: "super" });
  const p = box("p", rect(0, 0, 170, 6), [text("수치 ", rect(0, 0.5, 20, 4)), sup, text(" 18대 ", rect(35, 0.5, 5, 4)), chip, same, low, kw], { fontSize: 10.6, textAlign: "left" });
  const { input } = snapshotHwpxInput(snap([p]), { lines: false, page: PAGE });
  const run = (t: string) => {
    const it = input.paras[0].items.find((x) => x.kind === "text" && x.text.includes(t))!;
    const c = input.doc.charPrs[it.charPr];
    return [c.supscript, c.subscript, c.offset[0], c.height];
  };
  assert.deepEqual(run("’25년"), [true, false, 0, 1060]);
  assert.deepEqual(run("칩"), [false, false, -19, 800]);
  assert.deepEqual(run("같은"), [false, false, -14, 1060]);
  assert.deepEqual(run("아래"), [false, true, 0, 1060]);
  assert.deepEqual(run("주"), [true, false, 0, 1060]);
  const { bytes } = await snapshotToHwpx(snap([p]), { lines: false, page: PAGE });
  const head = await (await JSZip.loadAsync(bytes)).file("Contents/header.xml")!.async("string");
  // 쓰기 계층이 위첨자를 <hh:supscript/>로, 글자 위치 0으로 적음
  assert.ok(
    head.split("</hh:charPr>").some((c) => /height="1060"/.test(c) && /<hh:offset hangul="0"/.test(c) && c.includes("<hh:supscript/>")),
    "높이 10.6pt·글자 위치 0·위첨자 글자 모양",
  );
  assert.match(head, /<hh:offset hangul="-19"/);
});

test("바탕과 같은 채움은 꾸밈 아님: 흰 바탕 위 흰 상자(테두리 없음)는 감싸지 않고 안 글이 문단 · 어두운 바탕 위 흰 상자·그림자 있는 흰 상자는 칸 그대로", () => {
  const para = (y: number, t: string) => box("p", rect(0, y, 170, 6), [text(t, rect(0, y + 0.5, 20, 4))]);
  // 문서 틀처럼 흰 채움만 있는 상자(과제관리카드 .kca-card) → 표 없음
  const plain = snapshotHwpxInput(snap([box("div", rect(0, 0, 170, 20), [para(0, "첫 글"), para(10, "둘째 글")], { bg: "rgb(255, 255, 255)" })]), { lines: false, page: PAGE });
  assert.equal(tablesIn(plain.input.paras).length, 0);
  assert.deepEqual(plain.input.paras.map(texts), ["첫 글", "둘째 글"]);
  // 어두운 바탕 위 흰 상자는 보임 → 바깥 칸 안에 흰 칸
  const onDark = snapshotHwpxInput(snap([box("div", rect(0, 0, 170, 20), [box("div", rect(10, 5, 40, 8), [text("흰 칸", rect(11, 6, 10, 4))], { bg: "rgb(255, 255, 255)" })], { bg: "rgb(75, 76, 75)" })]), { lines: false, page: PAGE });
  const ts = tablesIn(onDark.input.paras);
  assert.equal(ts.length, 2);
  assert.equal(onDark.input.doc.borderFills[ts[1].cells[0].borderFill]?.fill?.color, "#FFFFFF");
  // 흰 상자라도 그림자(고리)가 있으면 보이는 상자
  const ring = snapshotHwpxInput(snap([box("span", rect(10, 0, 4, 4), [text("A", rect(11, 0.5, 2, 3))], { bg: "rgb(255, 255, 255)", shadow: "rgb(75, 76, 75) 0px 0px 0px 0.64px inset" })]), { lines: false, page: PAGE });
  assert.equal(tablesIn(ring.input.paras).length, 1);
});

test("테두리 덧그림 의사요소(글 없는 절대 위치 ::before가 상자를 선 굵기 반쯤 넘쳐 덮고 가는 선만 그림) → 칸 테두리 변 · 채움이 있는 의사요소는 도형(생략 기록)", () => {
  const C = "rgb(25, 45, 135)";
  const lines = {
    bgImage: `linear-gradient(to right, ${C} 0px, ${C} 1px, rgba(0, 0, 0, 0) 1px), none, none, linear-gradient(to top, ${C} 0px, ${C} 1px, rgba(0, 0, 0, 0) 1px)`,
    bgSize: "1px 100%, auto, auto, 100% 1px",
    bgPosition: "0px 0px, 0% 0%, 0% 0%, 0px 100%",
    bgRepeat: "no-repeat, repeat, repeat, no-repeat",
  };
  const before: SnapPseudo = { text: "", style: style({ position: "absolute", display: "block", ...lines }), rect: rect(9.9, -0.1, 100.2, 20.2) };
  const cell = box("td", rect(10, 0, 100, 20), [text("칸 글", rect(12, 2, 10, 4))], { display: "table-cell", position: "relative" }, { before });
  const r = snapshotHwpxInput(snap([cell]), { lines: false, page: PAGE });
  const [t] = tablesIn(r.input.paras);
  assert.ok(t, "덧그림 선이 있는 상자는 칸");
  const bf = r.input.doc.borderFills[t.cells[0].borderFill]!;
  assert.deepEqual([bf.left.type, bf.left.width, bf.left.color, bf.bottom.type, bf.top.type, bf.right.type, bf.fill], ["SOLID", 0.12, "#192D87", "SOLID", "NONE", "NONE", null]);
  assert.ok(!r.approx.some((a) => a.kind.startsWith("의사요소 도형")), "덧그림은 생략 기록 없음");
  assert.ok(!r.approx.some((a) => a.kind.startsWith("그림 배경(url)")), "none 층은 그림 배경으로 세지 않음");
  // 채움이 있는 절대 위치 의사요소(삼각형 등 도형)는 덧그림이 아님
  const shape: SnapPseudo = { text: "", style: style({ position: "absolute", display: "block", bg: "rgb(75, 76, 75)" }), rect: rect(10, 0, 100, 20) };
  const r2 = snapshotHwpxInput(snap([box("div", rect(10, 0, 100, 20), [text("글", rect(12, 2, 10, 4))], { position: "relative" }, { before: shape })]), { lines: false, page: PAGE });
  assert.equal(tablesIn(r2.input.paras).length, 0);
  assert.ok(r2.approx.some((a) => a.kind.startsWith("의사요소 도형")));
});

test("글자 크기 0으로 그린 빈칸(줄 끝 빈칸 — 추출기가 낱말 경계로 남김) → 둘레 글 크기의 빈칸(낱말이 붙지 않음)", () => {
  const zero = box("span", rect(20, 0.5, 0, 0), [{ kind: "text", text: " ", frags: [] }], { display: "inline", fontSize: 0 });
  const p = box("p", rect(0, 0, 170, 12), [text("국민", rect(0, 0.5, 8, 4)), zero, text("접근성", rect(0, 6.5, 12, 4))], { fontSize: 12 });
  const { input } = snapshotHwpxInput(snap([p]), { lines: false, page: PAGE });
  assert.equal(texts(input.paras[0]), "국민 접근성");
  const space = input.paras[0].items.find((it) => it.kind === "text" && it.text === " ");
  assert.ok(space && space.kind === "text");
  assert.equal(input.doc.charPrs[space.charPr].height, 1200);
});

// ───────────────────────── 원본 그림(pictures 옵션 — 2026-10-28)

const PIC_URL = "https://proj.supabase.example/storage/v1/object/sign/card-originals/u/a.jpg?token=t";
const BG_URL = "https://proj.supabase.example/storage/v1/object/sign/card-originals/u/b.png?token=t";
const JPG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const PNG_BYTES = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const PICS = new Map([
  [PIC_URL, { data: JPG_BYTES, ext: "jpg" }],
  [BG_URL, { data: PNG_BYTES, ext: "png" }],
]);
/** 모든 그림 개체(깊이 상관없이) */
function picsIn(ps: Para[], out: any[] = []): any[] {
  for (const p of ps)
    for (const it of p.items)
      if (it.kind === "obj") {
        if (it.obj.kind === "pic") out.push(it.obj);
        else if (it.obj.kind === "table") for (const c of it.obj.cells) picsIn(c.paras, out);
      }
  return out;
}
const imgBox = (r: Rect, url: string, extra: Partial<SnapBox> = {}, st: Partial<SnapStyle> = {}) => box("img", r, [], { display: "inline-block", ...st }, { replaced: "img", src: { url }, ...extra });

test("원본 그림: 글 속 <img> → 문단 안 그림 개체(화면 상자 크기, 글자처럼 취급) · 블록 <img> → 그림 문단 · 같은 주소는 한 벌 · validateHwpx 통과", async () => {
  const line = box("p", rect(0, 0, 170, 30), [text("앞 글 ", rect(0, 20, 12, 4)), imgBox(rect(12, 0, 40, 24), PIC_URL), text(" 뒤 글", rect(52, 20, 12, 4))], { textAlign: "left" });
  const block = imgBox(rect(10, 40, 60, 30), PIC_URL, {}, { display: "block" });
  const s = snap([line, block]);
  const { input, stats, approx } = snapshotHwpxInput(s, { lines: false, page: PAGE, pictures: PICS });
  assert.equal(stats.images, 2);
  assert.equal(stats.imageVoids, 0);
  assert.equal(stats.pics, 0);
  assert.equal(input.images.size, 1);
  assert.deepEqual([...input.images.values()][0], { data: JPG_BYTES, ext: "jpg" });
  // 글 속 그림: 앞뒤 글과 한 문단
  assert.equal(texts(input.paras[0]), "앞 글  뒤 글");
  assert.ok(input.paras[0].items.some((it) => it.kind === "obj" && it.obj.kind === "pic"));
  const ps = picsIn(input.paras);
  assert.deepEqual(
    ps.map((p) => [p.curW, p.curH, p.pos.treatAsChar, p.bin]),
    [
      [hu(40), hu(24), true, 1],
      [hu(60), hu(30), true, 1],
    ],
  );
  assert.ok(!approx.some((a) => /그림·대체 대상/.test(a.kind)));
  const { bytes } = await snapshotToHwpx(s, { lines: false, page: PAGE, pictures: PICS });
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.equal(v.ok, true, JSON.stringify(v.issues));
  const zip = await JSZip.loadAsync(bytes);
  assert.ok(zip.file("BinData/image1.jpg"));
});

test("원본 그림: 조상이 잘라 낸 <img>(clip) → 보이는 크기 + 한글 그림 자르기(원래 크기 = 화면 상자) · 다 잘린 그림은 생략", () => {
  const img = imgBox(rect(0, -2, 50, 34), PIC_URL, { src: { url: PIC_URL, clip: rect(0, 0, 50, 30) } }, { display: "block", position: "absolute" });
  const gone = imgBox(rect(0, 40, 10, 10), PIC_URL, { src: { url: PIC_URL, clip: rect(0, 40, 0, 0) } }, { display: "block" });
  const { input, approx } = snapshotHwpxInput(snap([box("span", rect(0, 0, 50, 30), [img], { display: "inline-block" }), gone]), { lines: false, page: PAGE, pictures: PICS });
  const [p] = picsIn(input.paras);
  assert.equal(picsIn(input.paras).length, 1);
  assert.deepEqual([p.orgW, p.orgH, p.curW, p.curH], [hu(50), hu(34), hu(50), hu(30)]);
  assert.deepEqual(p.crop, [0, hu(2), hu(50), hu(2) + hu(30)]);
  assert.ok(approx.some((a) => a.kind === "다 잘려 안 보이는 그림 생략"));
});

test("원본 그림: 칸 배경 url(100% 100%·반복 없음) → 칸 그림 채우기(TOTAL) · 배경색과 함께 · 그림만 있어도 꾸민 칸 · validateHwpx 통과", async () => {
  const cell = (x: number, bg: string) => box("td", rect(x, 0, 50, 20), [text("칸", rect(x + 1, 1, 10, 4))], { display: "table-cell", bg, bgImage: `url("${BG_URL}")`, bgSize: "100% 100%", bgRepeat: "no-repeat", bgPosition: "0% 0%" });
  const s = snap([cell(0, "rgba(0, 0, 0, 0)"), cell(50, "rgb(255, 0, 0)")]);
  const { input, stats } = snapshotHwpxInput(s, { lines: false, page: PAGE, pictures: PICS });
  assert.equal(stats.imageFills, 2);
  const [t] = tablesIn(input.paras);
  const fills = t.cells.map((c) => input.doc.borderFills[c.borderFill]?.fill);
  assert.deepEqual(
    fills.map((f) => [f?.color ?? null, f?.image?.mode, f?.image?.bin]),
    [
      [null, "TOTAL", 1],
      ["#FF0000", "TOTAL", 1],
    ],
  );
  const { bytes } = await snapshotToHwpx(s, { lines: false, page: PAGE, pictures: PICS });
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.equal(v.ok, true, JSON.stringify(v.issues));
  const zip = await JSZip.loadAsync(bytes);
  assert.match(await zip.file("Contents/header.xml")!.async("string"), /<hc:imgBrush mode="TOTAL"><hc:img binaryItemIDRef="image1"/);
  assert.ok(zip.file("BinData/image1.png"));
});

test("원본 그림: pictures 옵션이 없으면 예전 그대로(글 속 <img> 생략·블록 <img> 자리만·배경 url 생략) · 옵션이 있어도 바이트가 없으면 같은 크기 빈 그림·배경 생략", () => {
  const line = box("p", rect(0, 0, 170, 30), [text("글 ", rect(0, 20, 8, 4)), imgBox(rect(8, 0, 40, 24), PIC_URL)], { textAlign: "left" });
  const bgCell = box("td", rect(0, 40, 50, 20), [text("칸", rect(1, 41, 10, 4))], { display: "table-cell", border: allBorder(0.5, "rgb(0, 0, 0)"), bgImage: `url("${BG_URL}")`, bgSize: "100% 100%", bgRepeat: "no-repeat" });
  const s = snap([line, bgCell]);
  const without = snapshotHwpxInput(s, { lines: false, page: PAGE });
  const strip = (x: any) => JSON.stringify(x, (k, v) => (v instanceof Map ? [...v] : v));
  // 원본 그림 옵션이 없는 판(예전 동작): 그림·그림 채우기 없음
  assert.equal(picsIn(without.input.paras).length, 0);
  assert.equal(without.input.images.size, 0);
  assert.ok(without.approx.some((a) => a.kind === "글 속 그림·대체 대상 생략"));
  assert.ok(without.approx.some((a) => a.kind === "그림 배경(url) 생략"));
  assert.ok(!without.input.doc.borderFills.some((b) => b?.fill?.image));
  // 빈 지도(받은 그림 없음): 빈 그림 자리만, 배경 생략
  const empty = snapshotHwpxInput(s, { lines: false, page: PAGE, pictures: new Map() });
  const ps = picsIn(empty.input.paras);
  assert.equal(ps.length, 1);
  assert.deepEqual([ps[0].curW, ps[0].curH], [hu(40), hu(24)]);
  assert.equal(empty.input.images.size, 0);
  assert.equal(empty.stats.imageVoids, 1);
  assert.ok(empty.approx.some((a) => a.kind === "그림 배경(url) — 그림을 받지 못해 생략"));
  assert.ok(!empty.input.doc.borderFills.some((b) => b?.fill?.image));
  // 고정 자료(경평 초안 화면)는 옵션이 없을 때 결과가 옵션 전과 같아야 함 — 같은 입력 두 번이 같은 결과(결정론)
  assert.equal(strip(snapshotHwpxInput(s, { lines: false, page: PAGE }).input), strip(without.input));
});

test("배경 그림 채우기 방식 대응 표(imageFillMode): 100% 100% → TOTAL · 반복 → TILE·한 방향 · auto 크기 + 위치 → 아홉 자리 · cover → ZOOM(근사) · 길이 크기 → TOTAL(근사)", () => {
  assert.deepEqual(imageFillMode("100% 100%", "0% 0%", "no-repeat"), { mode: "TOTAL", exact: true });
  assert.deepEqual(imageFillMode("auto", "0% 0%", "repeat"), { mode: "TILE", exact: true });
  assert.deepEqual(imageFillMode("auto", "0% 100%", "repeat-x"), { mode: "TILE_HORZ_BOTTOM", exact: true });
  assert.deepEqual(imageFillMode("auto", "100% 0%", "repeat-y"), { mode: "TILE_VERT_RIGHT", exact: true });
  assert.deepEqual(imageFillMode("auto", "50% 50%", "no-repeat"), { mode: "CENTER", exact: true });
  assert.deepEqual(imageFillMode("auto", "0% 0%", "no-repeat"), { mode: "LEFT_TOP", exact: true });
  assert.deepEqual(imageFillMode("auto", "50% 0%", "no-repeat"), { mode: "CENTER_TOP", exact: true });
  assert.deepEqual(imageFillMode("auto", "100% 50%", "no-repeat no-repeat"), { mode: "RIGHT_CENTER", exact: true });
  assert.deepEqual(imageFillMode("auto auto", "right bottom", "no-repeat"), { mode: "RIGHT_BOTTOM", exact: true });
  assert.deepEqual(imageFillMode("cover", "50% 50%", "no-repeat"), { mode: "ZOOM", exact: false });
  assert.deepEqual(imageFillMode("20px 10px", "0% 0%", "no-repeat"), { mode: "TOTAL", exact: false });
  assert.deepEqual(imageFillMode("auto", "30% 0%", "no-repeat"), { mode: "TOTAL", exact: false });
});

test("줄 간격: line-height 0·font-size 0 문단 상자에 줄 높이를 준 인라인 블록 줄(원본 배치 카드 모양) → 잰 줄 간격 · 한 줄은 줄 상자 높이 · 겹침 0", () => {
  const PT = 25.4 / 72;
  const pitch = 10 * 1.6 * PT; // 160%
  // 줄 하나 = 높이를 준 인라인 블록(line-height 0) — 글 부분은 줄 상자 위쪽에 놓임
  const line = (t: string, y: number, h: number) => box("span", rect(0, y, 150, h), [text(t, rect(0, y - 0.18, 140, 3.97))], { display: "inline-block", fontSize: 10, lineHeight: 0, textAlign: "left" });
  const wrap = (y: number, lines: SnapBox[]) => box("div", rect(0, y, 150, lines.reduce((a, l) => a + l.rect.h, 0)), lines, { fontSize: 0, lineHeight: 0, textAlign: "start" });
  const multi = wrap(10, [line("첫 줄 글입니다", 10, pitch), line("둘째 줄 글입니다", 10 + pitch, pitch)]);
  const single = wrap(30, [line("한 줄 이름", 30, 10 * 1.2 * PT)]);
  const s = snap([multi, single]);
  const a = snapshotHwpxInput(s, { lines: false, page: PAGE });
  assert.deepEqual(
    a.input.paras.map((p) => ppOf(a.input, p).lineSpacing),
    [160, 120],
  );
  assert.deepEqual([a.stats.tight, a.stats.stacked], [0, 0]);
  assert.ok(a.approx.some((x) => x.kind === "줄 높이 계산값 대신 화면에서 잰 줄 간격"));
  assert.ok(!a.approx.some((x) => x.kind.startsWith("겹침 점검")));
  // 줄 배치를 적어도 같은 칸 안 세로 겹침 0, 줄 사이 = 잰 줄 간격
  const b = snapshotHwpxInput(s, { lines: true, page: PAGE });
  assert.deepEqual([b.stats.tight, b.stats.stacked], [0, 0]);
  const [l0, l1] = b.input.paras[0].lines;
  assert.equal(l1.vertpos - l0.vertpos, hu(pitch));
});

test("줄 간격: 큰 글자 상자(15pt) 안 작은 글(10.5pt 인라인 블록) → 비율 기준은 글 크기 — 여러 줄은 잰 간격, 한 줄은 상자 줄 높이", () => {
  const PT = 25.4 / 72;
  const inner = (y: number, lines: number) =>
    box("span", rect(0, y, 60, 5 * lines), [{ kind: "text", text: "’26년 이용 만족도(%)", frags: Array.from({ length: lines }, (_, i) => ({ at: i * 7, x: 0, y: y + 0.5 + 5 * i, w: 50, h: 4.23 })) }], { display: "inline-block", fontSize: 10.5, lineHeight: 14.175 });
  const p = (y: number, lines: number) => box("p", rect(0, y, 60, Math.max(19.5 * PT, 5 * lines)), [inner(y, lines)], { fontSize: 15, lineHeight: 19.5, textAlign: "left" });
  const { input, stats } = snapshotHwpxInput(snap([p(0, 2), p(20, 1)]), { lines: false, page: PAGE });
  assert.deepEqual(
    input.paras.map((x) => ppOf(input, x).lineSpacing),
    [Math.round((5 / (10.5 * PT)) * 100), Math.round((19.5 / 10.5) * 100)],
  );
  assert.equal(stats.tight, 0);
});

test("겹침 점검(overlapCheck): 줄 간격 < 글자 크기 × 0.9인 글 문단 · 줄 배치에서 앞 줄과 세로로 겹치는 문단 — 표 칸 안까지, 글 없는 문단은 줄 간격을 보지 않음", () => {
  const pp = (lineSpacingType: string, lineSpacing: number) => ({ lineSpacingType, lineSpacing }) as any;
  const doc = { charPrs: [{ height: 1000 }, { height: 100 }], paraPrs: [pp("PERCENT", 160), pp("PERCENT", 0), pp("PERCENT", 85), pp("FIXED", 800), pp("AT_LEAST", 500)] } as any;
  const seg = (vertpos: number) => ({ textpos: 0, vertpos, vertsize: 1000, textheight: 1000, baseline: 850, spacing: 600, horzpos: 0, horzsize: 10000, flags: 0 });
  const para = (paraPr: number, text: string, lines: ReturnType<typeof seg>[] = [], items: any[] = []): Para =>
    ({ paraPr, style: 0, items: text ? [{ kind: "text", pos: 0, charPr: 0, text }, ...items] : items, lines, length: text.length + 1, pageBreak: false }) as Para;
  const cell = (paras: Para[]) => ({ paras }) as any;
  const table = { kind: "table", cells: [cell([para(1, "칸 안 0%"), para(0, "칸 안 160%")])] } as any;
  const paras = [
    para(0, "보통", [seg(0), seg(1600)]),
    para(0, "앞 줄과 겹침", [seg(2000)]), // 앞 줄 1600 + 글 높이 1000 × 0.9 = 2500보다 위
    para(2, "85%"),
    para(3, "고정 8pt"),
    para(4, "최소 5pt — 글 크기 10pt가 큼"),
    para(1, "", [], [{ kind: "obj", pos: 0, charPr: 1, obj: table }]), // 표만 든 문단(0%)은 보지 않음
    para(1, "   "), // 빈칸뿐인 문단도 보지 않음
  ];
  assert.deepEqual(overlapCheck({ doc, paras }), { tight: 3, stacked: 1 });
});

/** 문단 글 전부(표 칸 안 문단까지) */
function allTexts(ps: Para[], out: string[] = []): string[] {
  for (const p of ps) {
    out.push(texts(p));
    for (const it of p.items) if (it.kind === "obj" && it.obj.kind === "table") for (const c of it.obj.cells) allTexts(c.paras, out);
  }
  return out;
}
/** 딱지: inline-block 안 flex 안 블록 글(인라인 수준이 아니라 따로 항목이 됨 — 원본 배치 카드의 국정과제 번호 모양) */
const chip = (label: string, x: number, y: number, w: number) =>
  box("span", rect(x, y, w, 3.7), [box("span", rect(x, y, w, 3.7), [box("div", rect(x, y + 0.08, w, 3.5), [text(label, rect(x + 2.5, y + 0.17, w - 5, 3.7))], { fontSize: 10 })], { display: "flex", fontSize: 10.48 })], {
    display: "inline-block",
    fontSize: 10.48,
  });

test("글 보존: 딱지 옆 글자 크기 0 inline(높이 0 상자)이 감싼 인라인 블록 글 → 버리지 않고 딱지와 한 행 두 칸 · 쌓지 않음", () => {
  // 화면: 「#14」 딱지 옆에 글. 글을 감싼 inline은 글자 크기 0이라 상자 높이 0 — 안의 inline-block 글은 그 상자 밖에 그려짐
  const words = "소통하고 혁신하는 정부";
  const wrapper = box("span", rect(30, 20, 37.3, 0), [box("span", rect(30, 20, 37.3, 3.7), [text(words, rect(31.8, 19.97, 30, 3.97))], { display: "inline-block", fontSize: 10.48, textAlign: "left" })], { display: "inline", fontSize: 0 });
  const line = box("div", rect(19, 20, 48.3, 3.7), [chip("#14", 19, 20, 11), wrapper], { fontSize: 0, textAlign: "left" });
  const { input, approx } = snapshotHwpxInput(snap([line]), { lines: false, page: PAGE });
  const all = allTexts(input.paras);
  assert.ok(all.includes(words), `글이 빠짐 ${JSON.stringify(all)}`);
  assert.ok(all.includes("#14"));
  assert.ok(!approx.some((x) => x.kind === "아주 작은 상자(0.3mm 이하) 생략" || x.kind === "겹친 상자 → 차례로 쌓음"), JSON.stringify(approx));
  const t = tablesIn(input.paras).find((x) => x.cells.some((c) => c.paras.some((p) => texts(p) === words)));
  assert.ok(t, "딱지와 글이 한 표에 나란히 있지 않음");
  const at = (w: string) => t.cells.find((c) => c.paras.some((p) => texts(p) === w))!;
  assert.equal(at("#14").row, at(words).row);
  assert.ok(at("#14").col < at(words).col);
});

test("글 보존: 격자에서 칸을 얻지 못하는 글 흐름(상자 높이 0.1mm — 글은 상자 밖으로 넘침) → 버리지 않고 차례로 쌓음", () => {
  const deco = { border: allBorder(0.26, "rgb(0, 0, 0)") };
  // 세로 가는 선 배경(x 65mm)이 있는 상자 → 격자 배치. 안: 위 상자 · 얇은 글 상자 · 아래 상자 — 얇은 글 상자의 위아래 경계(10·10.2)는 한 경계로 묶여 칸을 못 얻음
  const vline = { bgImage: "linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))", bgSize: "0.8px 100%", bgPosition: `${(65 / PX).toFixed(4)}px 0px`, bgRepeat: "no-repeat" };
  const thin = box("div", rect(0, 10, 60, 0.1), [text("넘쳐 보이는 글", rect(0, 10, 40, 4))], { textAlign: "left" });
  const holder = box("div", rect(0, 5, 90, 10), [box("div", rect(0, 5, 60, 5), [], deco), thin, box("div", rect(0, 10.2, 60, 4.8), [], deco)], vline);
  const { input, approx } = snapshotHwpxInput(snap([holder]), { lines: false, page: PAGE });
  assert.ok(allTexts(input.paras).includes("넘쳐 보이는 글"), "글이 빠짐");
  assert.ok(!approx.some((x) => x.kind === "아주 작은 상자(0.3mm 이하) 생략"), JSON.stringify(approx));
  assert.ok(approx.some((x) => x.kind === "겹친 상자 → 차례로 쌓음"), JSON.stringify(approx));
});

test("글 보존: 딱지 아래 줄까지 감긴 글은 딱지 옆 글이 아님 — 블록 폭 그대로(왼쪽 여백 = 블록 왼쪽) 차례로 쌓아 글 보존", () => {
  const words = "지속가능미래를 위한 탄소중립 실현";
  const flow: SnapText = { kind: "text", text: words, frags: [{ at: 0, x: 31.8, y: 20, w: 35, h: 3.97 }, { at: 16, x: 19, y: 23.7, w: 8, h: 3.97 }] };
  const wrapper = box("span", rect(19, 20, 48.3, 0), [box("span", rect(19, 20, 48.3, 7.4), [flow], { display: "inline", fontSize: 10.48, textAlign: "left" })], { display: "inline", fontSize: 0 });
  const line = box("div", rect(19, 20, 48.3, 7.4), [chip("#40", 19, 20, 11), wrapper], { fontSize: 0, textAlign: "left" });
  const { input, approx } = snapshotHwpxInput(snap([line]), { lines: false, page: PAGE });
  const all = allTexts(input.paras);
  assert.ok(all.includes(words) && all.includes("#40"), JSON.stringify(all));
  assert.ok(approx.some((x) => x.kind === "겹친 상자 → 차례로 쌓음"));
  // 글 문단은 블록 왼쪽(19mm)부터 — 딱지 오른쪽(30mm)으로 좁히면 둘째 줄 자리가 사라짐
  const para = input.paras.find((p) => texts(p) === words)!;
  assert.equal(ppOf(input, para).left, hu(19));
});

test("내어쓰기(2026-10-28): 부호 + 빈칸 두 줄 문단 — 화면 둘째 줄 시작 − 첫 줄 시작 → 음수 intent, left = 첫 줄 자리 · 음수 text-indent · 한 줄 부호 글(부호 뒤 글자가 따로 잰 줄 부분) · 점검 0", () => {
  const PT = 25.4 / 72;
  // 원본 배치 카드 모양: 줄마다 인라인 블록, 둘째 줄은 왼쪽 안 여백(내어쓰기) — 부호 「∙」 + 빈칸 폭 3.6mm
  const lineBox = (kids: SnapNode[], y: number, pl = 0) => box("span", rect(1.06, y, 140, 5.6), kids, { display: "inline-block", fontSize: 10, lineHeight: 0, textAlign: "left", whiteSpace: "pre", pad: [0, 0, 0, pl] });
  const two = box("div", rect(0, 10, 150, 11.2), [lineBox([text("∙", rect(1.06, 10, 1.4, 3.97)), text(" ", rect(2.46, 10, 2.2, 3.97)), text("전파 환경 다변화로 민원이 복잡해졌으나", rect(4.66, 10, 100, 3.97))], 10), lineBox([text("전용 창구 부재로 매번 위임장 제출", rect(4.66, 15.6, 90, 3.97))], 15.6, 3.6)], { fontSize: 0, lineHeight: 0, textAlign: "start" });
  // 9.16 양식 모양: padding-left + 음수 text-indent(한 줄 글이어도 CSS가 내어쓰기를 알려 줌)
  const css = box("p", rect(0, 30, 150, 5), [text("□ 해당사항 없음", rect(0, 30.5, 30, 4))], { pad: [0, 0, 0, 3.7], textIndent: -3.7, lineHeight: 10 * 1.5 });
  // 한 줄 부호 글: 부호·빈칸은 의사요소 글(줄 부분을 재지 않음 — 감싼 상자 자리로), 글은 따로 잰 줄 부분
  const gen = (t: string, x: number) => box("span", rect(x, 40, 1.9, 3.97), [], { display: "inline" }, { before: { text: t, style: style({ display: "inline" }), rect: null } });
  const one = box("span", rect(0, 40, 150, 4.23), [gen("□", 0), gen(" ", 1.9), text("고도화과제(기존)", rect(3.68, 40, 30, 3.97))], { display: "inline-block", fontSize: 10, lineHeight: 0, whiteSpace: "pre", textAlign: "left" });
  const plain = box("p", rect(0, 50, 150, 10 * 1.5 * PT * 2), [{ kind: "text", text: "부호 없는 두 줄 글입니다 둘째 줄", frags: [{ at: 0, x: 0, y: 50, w: 140, h: 4 }, { at: 9, x: 0, y: 55, w: 50, h: 4 }] }]);
  const { input, stats } = snapshotHwpxInput(snap([two, css, box("div", rect(0, 40, 150, 4.23), [one]), plain]), { lines: false, page: PAGE });
  const [p2, pc, p1, pn] = input.paras.map((p) => ppOf(input, p));
  assert.equal(p2.left, hu(1.06), "첫 줄 = 부호 자리");
  assert.equal(p2.indent, -hu(3.6), "내어쓰기 = 둘째 줄 시작 − 첫 줄 시작(부호 + 빈칸)");
  assert.ok(Math.abs(-p2.indent - hu(1.4 + 2.2)) <= hu(0.05), "부호 + 빈칸 폭(허용 0.05mm)");
  assert.equal(pc.left, 0, "CSS 내어쓰기: 첫 줄 = 내용 왼쪽 + text-indent");
  assert.equal(pc.indent, -hu(3.7));
  assert.equal(p1.left, 0);
  assert.equal(p1.indent, -hu(3.68), "한 줄: 부호 뒤 첫 글자 자리 − 부호 자리");
  assert.equal(pn.indent, 0, "부호 없고 화면도 내어 쓰지 않은 글은 그대로");
  assert.equal(pn.left, 0);
  assert.deepEqual([stats.marked, stats.flat], [3, 0]);
  assert.deepEqual(hangCheck(input), { marked: 3, flat: 0, samples: [] });
});

test("글꼴 판정 기억(2026-11-17): 같은 style 아래 글 조각이 많아도 글꼴 목록은 style마다 한 번 읽음 — 글자 모양·근사 기록 횟수는 그대로, 시간은 글 조각 수에 비례", () => {
  // 별칭 표에 없는 이름이 앞에 길게 붙은 글꼴 목록(검증 상한보다 긴 값 — 변환기만 시험). 빠진 갈래(라벨) 흉내 자간 −0.04em이 걸린 글
  const fam = `${Array.from({ length: 20000 }, (_, i) => `F${i}`).join(", ")}, KcaLabel, sans-serif`;
  const N = 2000;
  const kids = Array.from({ length: N }, (_, i) => text("가", rect(2 + (i % 10) * 0.001, 1, 0.01, 4)));
  const chip = box("span", rect(0, 0, 20, 6), kids, { bg: "rgb(215, 216, 215)", fontFamily: fam, letterSpacing: -0.4 });
  const label = box("span", rect(22, 0, 40, 6), [text("이름", rect(22, 1, 10, 4))]);
  const t0 = performance.now();
  const { input, approx } = snapshotHwpxInput(snap([chip, label], 30), { lines: false, page: PAGE, spacingUndo: [{ family: "KcaLabel", em: [-0.04] }] });
  const ms = performance.now() - t0;
  const label0 = input.doc.charPrs.filter((c) => c.face[0] === "맑은 고딕");
  assert.ok(label0.length > 0 && label0.every((c) => c.spacing[0] === 0), "흉내 자간을 뺀 자간 0");
  assert.equal(approx.find((a) => a.kind.startsWith("빠진 글꼴 갈래의 흉내 자간"))?.count, 2001, "근사 기록 횟수는 기억 전 코드와 같음(글 조각마다)");
  // 시간 상한은 넉넉히(기억 전에는 이 입력이 수 초 걸림)
  assert.ok(ms < 2000, `${Math.round(ms)}ms`);
});

// ───────────────────────── 쪽 나눔(2026-12-01)

const pLine = (y: number, t: string) => box("p", rect(0, y, 170, 6), [text(t, rect(0, y + 0.5, 20, 4))]);
const sectionXml = async (bytes: Uint8Array) => (await JSZip.loadAsync(bytes)).file("Contents/section0.xml")!.async("string");

test("쪽 나눔: 맨 위 흐름의 break-before: page 상자 → 그 상자 첫 문단에 쪽 나눔 · 맨 첫 문단은 빼고 · 감싸개 안 깊은 상자도 · 꾸민 상자 안·비강제 값은 무시", async () => {
  const s = snap(
    [
      box("div", rect(0, 0, 170, 6), [pLine(0, "표지")], { breakBefore: "page" }),
      box("div", rect(0, 10, 170, 16), [pLine(10, "앞 장 첫"), pLine(20, "앞 장 둘")], { breakBefore: "page" }),
      box("div", rect(0, 30, 170, 6), [box("div", rect(0, 30, 170, 6), [pLine(30, "본문 첫")], { breakBefore: "page" })]),
      box("div", rect(0, 40, 170, 6), [pLine(40, "이어짐")], { breakBefore: "avoid" }),
      box("div", rect(0, 50, 170, 10), [box("p", rect(1, 51, 168, 6), [text("칸 안", rect(1, 51.5, 20, 4))], { breakBefore: "page" })], { border: allBorder(0.3, "rgb(0, 0, 0)") }),
    ],
    60,
  );
  const opts = { lines: false, page: PAGE };
  const { input } = snapshotHwpxInput(s, opts);
  assert.deepEqual(
    input.paras.filter((p) => !p.items.some((it) => it.kind === "obj")).map((p) => [texts(p), p.pageBreak]),
    [
      ["표지", false],
      ["앞 장 첫", true],
      ["앞 장 둘", false],
      ["본문 첫", true],
      ["이어짐", false],
    ],
  );
  const host = input.paras.find((p) => p.items.some((it) => it.kind === "obj"))!;
  assert.equal(host.pageBreak, false, "꾸민 상자(표) 안의 쪽 나눔은 옮기지 않음");
  assert.equal(tablesIn([host])[0].cells[0].paras.some((p) => p.pageBreak), false);
  const { bytes } = await snapshotToHwpx(s, opts);
  assert.equal(((await sectionXml(bytes)).match(/<hp:p [^>]*pageBreak="1"/g) ?? []).length, 2);
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.ok(v.ok, JSON.stringify(v.issues ?? v));
});

test("쪽 나눔 칸이 없거나 강제가 아니면(avoid) 예전과 바이트까지 같음 · 고정 자료(예전 스냅숏 — 칸 없음)는 쪽 나눔 문단 0", async () => {
  const opts = { lines: false, page: PAGE };
  const kids = (st: Partial<SnapStyle>) => [pLine(0, "가"), box("div", rect(0, 10, 170, 6), [pLine(10, "나")], st)];
  const plain = await snapshotToHwpx(snap(kids({})), opts);
  const avoid = await snapshotToHwpx(snap(kids({ breakBefore: "avoid" })), opts);
  assert.deepEqual(Buffer.from(avoid.bytes), Buffer.from(plain.bytes));
  const paged = await snapshotToHwpx(snap(kids({ breakBefore: "page" })), opts);
  assert.notDeepEqual(Buffer.from(paged.bytes), Buffer.from(plain.bytes), "강제 값이면 달라짐(시험이 헛돌지 않음)");
  for (const f of ["one-page.snapshot.json", "multi-page.snapshot.json"]) {
    const raw = readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
    assert.ok(!raw.includes("breakBefore"), `${f}: 예전 스냅숏에는 칸이 없음`);
    const fx = JSON.parse(raw) as LayoutSnapshot;
    assert.equal(snapshotHwpxInput(fx, opts).input.paras.filter((p) => p.pageBreak).length, 0);
    const { bytes } = await snapshotToHwpx(fx, opts);
    assert.doesNotMatch(await sectionXml(bytes), /<hp:p [^>]*pageBreak="1"/);
  }
});


// ───────── 2026-12-02: 다음 문단과 함께(A)·글 든 SVG 그림 바탕(B)·원·알약 모양 상자 그림 바탕(C)·딱지 빈칸(D)
const keptOf = (input: ReturnType<typeof snapshotHwpxInput>["input"]) => input.paras.map((p) => input.doc.paraPrs[p.paraPr].keepWithNext);
const DARK = "rgb(75, 76, 75)";

test("다음 문단과 함께(break-after: avoid): 글 제목·꾸민 상자(표)·풀린 감싸개(맨 아래 띠만 — 띠가 표면 표를 품은 문단) → keepWithNext · 칸이 없거나 avoid가 아니면 예전과 바이트까지 같음", async () => {
  const opts = { lines: false, page: PAGE };
  const kids = (after?: string) => {
    const st = after ? { breakAfter: after } : {};
    return [
      // 글 제목(글뿐인 상자 → 글 흐름)
      box("p", rect(0, 0, 170, 6), [text("가. 제목", rect(0, 0.5, 30, 5))], st),
      pLine(8, "본문 하나"),
      // 꾸민 상자 제목(→ 1×1 표)
      box("p", rect(0, 16, 170, 6), [text("띠 제목", rect(2, 16.5, 30, 5))], { bg: "rgb(215, 216, 215)", ...st }),
      pLine(24, "본문 둘"),
      // 꾸밈 없는 감싸개(풀림): 위 글 + 아래 줄(딱지 상자 + 글 — 한 띠, 열 나눔 표)
      box(
        "div",
        rect(0, 32, 170, 16),
        [
          box("p", rect(0, 32, 170, 6), [text("위 글", rect(0, 32.5, 20, 5))]),
          box("span", rect(0, 40, 20, 8), [text("평가내용", rect(2, 41, 16, 5))], { border: allBorder(0.3, DARK) }),
          box("span", rect(22, 40, 148, 8), [text("머리 글", rect(22, 41, 30, 5))]),
        ],
        st,
      ),
      pLine(50, "본문 셋"),
    ];
  };
  const kept = snapshotHwpxInput(snap(kids("avoid"), 60), opts);
  const label = (p: Para) => texts(p) || tablesIn([p]).flatMap((t) => t.cells.flatMap((c) => c.paras.map(texts))).filter(Boolean).join("|");
  assert.deepEqual(
    kept.input.paras.map((p, i) => [label(p), keptOf(kept.input)[i]]),
    [
      ["가. 제목", true],
      ["본문 하나", false],
      ["띠 제목", true],
      ["본문 둘", false],
      ["위 글", false],
      ["평가내용|머리 글", true],
      ["본문 셋", false],
    ],
  );
  const { bytes } = await snapshotToHwpx(snap(kids("avoid"), 60), opts);
  const header = await (await JSZip.loadAsync(bytes)).file("Contents/header.xml")!.async("string");
  assert.ok(/keepWithNext="1"/.test(header));
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.ok(v.ok, JSON.stringify(v.issues ?? v));
  // 칸 없음 = 강제 쪽 나눔 값(옮기지 않음)과 같은 바이트, avoid면 달라짐(시험이 헛돌지 않음)
  const plain = await snapshotToHwpx(snap(kids(), 60), opts);
  const page = await snapshotToHwpx(snap(kids("page"), 60), opts);
  assert.deepEqual(Buffer.from(page.bytes), Buffer.from(plain.bytes));
  assert.notDeepEqual(Buffer.from(bytes), Buffer.from(plain.bytes));
  assert.ok(!keptOf(snapshotHwpxInput(snap(kids(), 60), opts).input).some(Boolean));
  for (const f of ["one-page.snapshot.json", "multi-page.snapshot.json"]) {
    const raw = readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
    assert.ok(!raw.includes("breakAfter") && !raw.includes("decoImage"), `${f}: 예전 스냅숏에는 새 칸이 없음`);
    const fx = JSON.parse(raw) as LayoutSnapshot;
    assert.equal(snapshotHwpxInput(fx, opts).input.doc.paraPrs.filter((p) => p.keepWithNext).length, 0);
  }
});

// 1×1 투명 PNG(합성) — 그림 바탕 시험용
const PNG1 = { png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", w: 1, h: 1 };
const svgText = (t: string, r: Rect) => box("text", r, [text(t, r)], { display: "inline" });

test("글 든 SVG(그림 + 글 자식): 1×1 칸 안 글 + 칸 바탕 그림 채우기(TOTAL) · 그림만 있는 SVG는 그림 문단 · 글만 있는(예전) SVG는 바탕 그림 없이 예전 그대로 · validateHwpx 통과", async () => {
  const opts = { lines: false, page: PAGE };
  const chart = (image?: typeof PNG1) => box("svg", rect(10, 0, 60, 30), [svgText("1.54억원", rect(15, 5, 12, 4)), svgText("2.89억원", rect(45, 3, 12, 4))], { display: "block" }, { replaced: "svg", ...(image ? { image } : {}) });
  const { input, stats, approx } = snapshotHwpxInput(snap([chart(PNG1), box("svg", rect(80, 0, 6, 18), [], {}, { replaced: "svg", image: PNG1 })], 40), opts);
  const cells = cellsIn(input.paras);
  const filled = cells.filter((c) => input.doc.borderFills[c.borderFill]?.fill?.image);
  assert.equal(filled.length, 1, "글 든 SVG 칸 하나에 그림 채우기");
  assert.equal(input.doc.borderFills[filled[0].borderFill]!.fill!.image!.mode, "TOTAL");
  assert.equal(stats.imageFills, 1);
  assert.equal(stats.pics, 1, "그림만 있는 SVG는 그림 개체");
  assert.ok(allTexts(input.paras).join("").includes("1.54억원") && allTexts(input.paras).join("").includes("2.89억원"), "글은 글로 남음");
  assert.equal(input.images.size, 1, "같은 PNG는 한 벌");
  assert.ok(approx.some((a) => a.kind === "글 든 SVG → 도형 그림(칸 바탕) + 글"));
  const { bytes } = await snapshotToHwpx(snap([chart(PNG1)], 40), opts);
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.ok(v.ok, JSON.stringify(v.issues ?? v));
  // 예전 스냅숏(글 든 SVG에 그림 없음): 그림 채우기 없음 — 바이트는 예전 길 그대로
  const old = snapshotHwpxInput(snap([chart()], 40), opts);
  assert.equal(old.stats.imageFills, 0);
  assert.ok(allTexts(old.input.paras).join("").includes("1.54억원"));
});

test("원·알약 모양 상자(decoImage): 칸 바탕 = 그 그림 채우기(칠·테두리 없음) + 안 글 · 근사 「원·알약 모양 상자 → 그림 바탕」(「둥근 모서리 → 직각」 아님) · 글 없는 점도 칸 · 칸 없으면 예전 그대로", async () => {
  const opts = { lines: false, page: PAGE };
  const vs = (deco?: typeof PNG1) => box("div", rect(80, 0, 8, 8), [text("VS", rect(82, 2, 4, 4))], { display: "flex", radius: "50%", bg: DARK, color: "rgb(255, 255, 255)" }, deco ? { decoImage: deco } : {});
  const dot = (deco?: typeof PNG1) => box("span", rect(40, 20, 3.2, 3.2), [], { radius: "50%", bg: "rgb(255, 255, 255)", shadow: `${DARK} 0px 0px 0px 0.8px, rgb(255, 255, 255) 0px 0px 0px 3.4px inset` }, deco ? { decoImage: deco } : {});
  const { input, stats, approx } = snapshotHwpxInput(snap([vs(PNG1), dot(PNG1)], 30), opts);
  const cells = cellsIn(input.paras);
  const filled = cells.filter((c) => input.doc.borderFills[c.borderFill]?.fill?.image);
  assert.equal(filled.length, 2, "VS 원·연혁 점 모두 그림 채우기");
  for (const c of filled) {
    const bf = input.doc.borderFills[c.borderFill]!;
    assert.equal(bf.fill!.color, null, "칠은 그림에 있음");
    assert.deepEqual([bf.left.type, bf.right.type, bf.top.type, bf.bottom.type], ["NONE", "NONE", "NONE", "NONE"]);
    assert.equal(bf.fill!.image!.mode, "TOTAL");
  }
  assert.equal(stats.imageFills, 2);
  assert.ok(allTexts(input.paras).includes("VS"));
  assert.ok(approx.some((a) => a.kind === "원·알약 모양 상자 → 그림 바탕"));
  assert.ok(!approx.some((a) => a.kind === "둥근 모서리 → 직각"));
  const { bytes } = await snapshotToHwpx(snap([vs(PNG1), dot(PNG1)], 30), opts);
  const v: any = await (validateHwpx as any)(Buffer.from(bytes));
  assert.ok(v.ok, JSON.stringify(v.issues ?? v));
  // 예전 스냅숏(칸 없음): 채움색 칸·둥근 모서리 근사 그대로
  const old = snapshotHwpxInput(snap([vs(), dot()], 30), opts);
  assert.equal(old.stats.imageFills, 0);
  assert.ok(old.approx.some((a) => a.kind === "둥근 모서리 → 직각"));
});

test("딱지 빈칸(기하): 안 여백 0인 가운데 맞춤 딱지 → 안쪽 빈칸(딱지 글자 모양) · 같은 줄 앞뒤 글과 0.2em 이상 떨어지면 둘레 글자 모양 빈칸 · 공백으로 붙은 글·줄이 바뀐 자리는 넣지 않음 · 문단 끝·머리여도 남김", () => {
  const opts = { lines: false, page: PAGE };
  // 둘레 10pt(0.2em ≈ 0.71mm), 딱지 8pt(0.2em ≈ 0.56mm): 딱지 6~12mm, 안 글 「1」 8~10mm, 뒤 글 13mm부터(1mm 떨어짐)
  const tag = (x: number, y: number, t: string) => box("span", rect(x, y, 6, 4), [text(t, rect(x + 2, y, 2, 4))], { display: "inline-block", fontSize: 8, bg: "rgb(126, 127, 126)", color: "rgb(255, 255, 255)" });
  const para = (y: number, nodes: SnapNode[]) => box("p", rect(0, y, 170, 6), nodes);
  const a = para(0, [text("앞", rect(0, 0, 5, 4)), tag(6, 0, "1"), text("시책 시행", rect(13, 0, 20, 4))]);
  // 글이 공백으로 붙어 있으면 바깥 빈칸 없음(낱말 공백이 그 몫)
  const b = para(10, [text("앞 ", rect(0, 10, 5.5, 4)), tag(6, 10, "2"), text(" 뒤", rect(12.2, 10, 6, 4))]);
  // 딱지 뒤 글이 다음 줄로 감김(세로가 다름) → 바깥 빈칸 없음, 딱지가 문단 머리 → 안쪽 빈칸 그대로 남김
  const c = para(20, [tag(0, 20, "P"), { kind: "text", text: "다음 줄", frags: [{ at: 0, x: 0, y: 25, w: 10, h: 4 }] }]);
  // 앞 의사요소 글이 공백으로 끝나는 딱지(「확인 」 표지): 안쪽 빈칸은 테두리 바로 안(의사요소 글 앞)에 하나만 — 두 칸이 되지 않게
  const need = box("span", rect(0, 30, 30, 4), [text("’26.11 기준", rect(9, 30, 20, 4))], { display: "inline", fontSize: 10, bg: "rgb(255, 240, 150)", pad: [0, 0.79, 0, 0.79] });
  need.before = { text: "확인 ", style: { ...need.style, display: "inline", bg: "rgba(0, 0, 0, 0)", pad: [0, 0, 0, 0] }, rect: null };
  const d = para(30, [need, text(" 뒤", rect(30, 30, 5, 4))]);
  const { input } = snapshotHwpxInput(snap([a, b, c, d], 40), opts);
  const [pa, pb, pc, pd] = input.paras;
  assert.equal(texts(pa), "앞  1  시책 시행");
  assert.equal(texts(pb), "앞  2  뒤");
  assert.equal(texts(pc), " P 다음 줄");
  assert.equal(texts(pd), " 확인 ’26.11 기준  뒤");
  // 글자 모양: 딱지 안 빈칸은 음영(딱지), 바깥 빈칸은 둘레 글(음영 없음)
  const runs = pa.items.filter((it) => it.kind === "text") as Extract<Para["items"][number], { kind: "text" }>[];
  const shadeOf = (i: number) => input.doc.charPrs[runs[i].charPr].shade;
  assert.deepEqual(
    runs.map((r, i) => [r.text, shadeOf(i)]),
    [
      ["앞", null],
      [" ", null],
      [" ", "#7E7F7E"],
      ["1", "#7E7F7E"],
      [" ", "#7E7F7E"],
      [" ", null],
      ["시책 시행", null],
    ],
  );
});

test("양쪽 정렬 글자 단위 문단에 끊을 수 없는 긴 영문·숫자 덩어리(꽉 찬 줄 글자 수의 절반 이상) → 왼쪽 정렬 · 영문도 글자 단위(break-all)·짧은 덩어리는 양쪽 그대로(2026-12-02)", () => {
  // 4단 도식 좁은 칸(37.8mm): 화면은 영문·숫자 덩어리 「(ISO…)･」 앞에서 줄을 나눴지만 한글은 다른 자리에서 나눠 남은 줄의 글자 사이가 크게 벌어졌음(한컴 뷰어). 시험 글은 지어낸 글
  const t = "품질경영(ISO90001)･환경경영(ISO14001) 인증 취득 컨설팅";
  const mk = (s: string, starts: [number, number][], wordBreak = "normal") => box("li", rect(0, 0, 37.8, 16), [lined(s, 0, 34.2, starts)], { wordBreak, fontSize: 10.6, lineHeight: 16.1 });
  const long = snapshotHwpxInput(snap([mk(t, [[0, 0.5], [15, 6.2], [30, 11.9]])]), { lines: false, page: PAGE });
  assert.equal(ppOf(long.input, long.input.paras[0]).align, "LEFT");
  assert.ok(long.approx.some((a) => a.kind.startsWith("양쪽 정렬 좁은 줄에 끊을 수 없는")));
  const all = snapshotHwpxInput(snap([mk(t, [[0, 0.5], [15, 6.2], [30, 11.9]], "break-all")]), { lines: false, page: PAGE });
  assert.equal(ppOf(all.input, all.input.paras[0]).align, "JUSTIFY");
  const s = "만족도조사 핵심지표 처리 지연분야 집중 개선 61.5점 하락";
  const short = snapshotHwpxInput(snap([mk(s, [[0, 0.5], [14, 6.2], [28, 11.9]])]), { lines: false, page: PAGE });
  assert.equal(ppOf(short.input, short.input.paras[0]).align, "JUSTIFY");
  assert.ok(!short.approx.some((a) => a.kind.startsWith("양쪽 정렬 좁은 줄에 끊을 수 없는")));
});

test("칸 끝 줄 여유(2026-12-02): 글 문단으로 끝나는 칸 → 아래 안 여백 += (줄 간격 − 글자 크기) ÷ 2 · 가운데 정렬은 위에도 · 표로 끝나는 칸·아래 정렬 칸은 그대로", () => {
  // 한글은 칸 높이를 (줄 수 − 1) × 줄 간격 + 끝 줄 글자 크기로 셈 — 한글 줄이 화면보다 늘면 끝 줄이 아래 테두리에 닿음(한컴 뷰어)
  const lead = 250; // (15pt − 10pt) ÷ 2 = 2.5pt
  const bd = { border: allBorder(0.5, "rgb(0, 0, 0)") };
  const top = box("div", rect(0, 0, 100, 20), [text("위 글", rect(1, 1, 10, 4))], bd);
  const mid = box("div", rect(0, 30, 100, 20), [text("가운데 글", rect(1, 38, 10, 4))], bd);
  const low = box("div", rect(0, 60, 100, 20), [text("아래 글", rect(1, 75.5, 10, 4))], bd);
  const nest = box("div", rect(0, 90, 100, 20), [text("머리", rect(1, 91, 10, 4)), box("div", rect(1, 96, 98, 13), [text("안 표", rect(2, 97, 10, 4))], bd)], bd);
  const { input } = snapshotHwpxInput(snap([top, mid, low, nest], 120), { lines: false, page: PAGE });
  const cells = input.paras.map((p) => tablesIn([p])[0].cells[0]);
  // 테두리 굵기(위·아래 안 여백) — 상자 자리마다 HWPUNIT 반올림이 달라 자리로 셈
  const bw = (y: number) => [hu(y + 0.5) - hu(y), hu(y + 20) - hu(y + 19.5)];
  assert.deepEqual([cells[0].vertAlign, cells[0].margin[2], cells[0].margin[3]], ["TOP", bw(0)[0], bw(0)[1] + lead]);
  assert.deepEqual([cells[1].vertAlign, cells[1].margin[2], cells[1].margin[3]], ["CENTER", bw(30)[0] + lead, bw(30)[1] + lead]);
  assert.deepEqual([cells[2].vertAlign, cells[2].margin[2], cells[2].margin[3]], ["BOTTOM", bw(60)[0], bw(60)[1]]);
  assert.equal(cells[3].margin[3], bw(90)[1]);
});

test("첫 문단 커서(2026-12-02): 첫 문단이 글자처럼 취급한 표이고 본문 글자보다 높으면 문단 끝 글자 = 본문 글자 모양(구역 정의 조종 문자도 — 커서가 1pt 점으로 보이지 않게) · 낮은 표·글 문단은 그대로", async () => {
  const band = (h: number) => box("div", rect(0, 0, 170, h), [text("평가내용1", rect(1, 0.5, 20, 4))], { border: allBorder(0.3, "rgb(0, 0, 0)") });
  const hi = snapshotHwpxInput(snap([band(10)]), { lines: false, page: PAGE });
  const cp = (r: typeof hi, p: Para) => r.input.doc.charPrs[p.endCharPr!].height;
  assert.equal(cp(hi, hi.input.paras[0]), 1000);
  const lo = snapshotHwpxInput(snap([band(2)]), { lines: false, page: PAGE });
  assert.equal(cp(lo, lo.input.paras[0]), 100);
  // 둘째 문단의 표(띠)는 그대로 아주 작은 글자
  const two = snapshotHwpxInput(snap([band(10), box("div", rect(0, 15, 170, 10), [text("둘째 띠", rect(1, 15.5, 20, 4))], { border: allBorder(0.3, "rgb(0, 0, 0)") })]), { lines: false, page: PAGE });
  assert.equal(cp(two, two.input.paras[1]), 100);
  // 쓰기 계층: 구역·단 정의 run이 문단 끝 글자 모양을 씀
  const { bytes } = await snapshotToHwpx(snap([band(10)]), { lines: false, page: PAGE });
  const sec = await (await JSZip.loadAsync(bytes)).file("Contents/section0.xml")!.async("string");
  const run = /<hp:run charPrIDRef="(\d+)"><hp:secPr/.exec(sec)!;
  assert.equal(Number(run[1]), hi.input.paras[0].endCharPr);
});
