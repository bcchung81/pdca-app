// 경평 초안 최종본 순수 모듈 시험 — 픽스처는 코드로 만듦(dom-hwpx 합성 스냅숏 → 한글 변환기, 기관 자료 없음).
// 지키는 것: 형식 판별(zip·OLE) · 거절(형식·크기·읽기 실패·줄 배치 없음·용지·여백 다름·본문 없음) · 왕복(스냅숏 글이 추출 글·흐름 HTML에 빠짐없이) ·
// 그림 키 결정론(hwp- 모양) · 흐름 높이 양수·결정론·쪽 나누기 무시 · 쪽 보기 쪽 수 ≥ 1 · 남은 【확인: …】 셈 · 글 이스케이프.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { isLayoutImageKey } from "../../cards/layout-build.ts";
import { readHwp5 } from "../../hwp/hwp5.ts";
import { snapshotToHwpx } from "../dom-hwpx/convert.ts";
import type { LayoutSnapshot, SnapBox, SnapNode, SnapStyle } from "../dom-hwpx/snapshot.ts";
import { REPORT_PAGE_MM } from "../section-hwpx.ts";
import { FINAL_MAX_BYTES, finalFormatOf, finalLayout, readFinalFile } from "./read.ts";
import { FINAL_CSS, finalFlowHtml, finalHeightMm, finalPagesHtml } from "./render.ts";
import { finalText, pendingConfirms } from "./text.ts";

const fixture = (name: string): LayoutSnapshot => JSON.parse(readFileSync(new URL(`../dom-hwpx/fixtures/${name}`, import.meta.url), "utf8"));
const toHwpx = async (snap: LayoutSnapshot, lines = true, page: typeof REPORT_PAGE_MM | Record<string, number> = REPORT_PAGE_MM) =>
  (await snapshotToHwpx(snap, { lines, page: page as typeof REPORT_PAGE_MM })).bytes;
const snapTexts = (n: SnapNode): string[] => (n.kind === "text" ? [n.text] : n.kind === "box" ? n.children.flatMap(snapTexts) : []);
const squash = (s: string) => s.replace(/\s+/g, "");
const htmlText = (h: string) =>
  h
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

// 합성 스냅숏(글 몇 줄 + 그림) — 변환기 시험(convert.test.ts)과 같은 짜임
const side = () => ({ w: 0, style: "none", color: "rgb(0, 0, 0)" });
const style = (o: Partial<SnapStyle> = {}): SnapStyle => ({
  display: "block", position: "static", bg: "rgba(0, 0, 0, 0)", bgImage: "none", border: [side(), side(), side(), side()], pad: [0, 0, 0, 0], radius: "0px", shadow: "none",
  clipPath: "none", opacity: 1, fontFamily: '"KcaBody", serif', fontSize: 10, fontWeight: 300, fontStyle: "normal", color: "rgb(17, 17, 17)", lineHeight: 15, textAlign: "justify",
  textAlignLast: "auto", textJustify: "", letterSpacing: 0, wordSpacing: 0, verticalAlign: "baseline", textIndent: 0, textDecoration: "none", whiteSpace: "normal", wordBreak: "keep-all", ...o,
});
const box = (tag: string, r: SnapBox["rect"], children: SnapNode[], st: Partial<SnapStyle> = {}, extra: Partial<SnapBox> = {}): SnapBox => ({ kind: "box", tag, rect: r, style: style(st), children, ...extra });
const line = (y: number, t: string) => box("p", { x: 0, y, w: 170, h: 6 }, [{ kind: "text", text: t, frags: [{ at: 0, x: 0, y: y + 0.5, w: 4 * t.length, h: 5 }] }]);
const PNG1 = { png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", w: 1, h: 1 };
const synthetic = (): LayoutSnapshot => ({
  version: 1,
  frame: { w: 170, h: 60 },
  root: box("div", { x: 0, y: 0, w: 170, h: 60 }, [
    line(0, "올해 실적은 【확인: ’26년 실적】 기준이며 <b>&amp; 표시</b>"),
    line(8, "둘째 줄 【확인: 목표】 · 셋째 【확인 없음】"),
    box("svg", { x: 10, y: 16, w: 20, h: 20 }, [], {}, { replaced: "svg", image: PNG1 }),
    line(40, "끝 문단"),
  ]),
});

test("형식 판별: zip = hwpx, OLE = hwp, 그 밖 null", () => {
  assert.equal(finalFormatOf(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0])), "hwpx");
  assert.equal(finalFormatOf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), "hwp");
  assert.equal(finalFormatOf(new TextEncoder().encode("%PDF-1.7")), null);
  assert.equal(finalFormatOf(new Uint8Array()), null);
});

test("거절: 형식·크기·읽기 실패·줄 배치 없음·용지·여백 다름(값 적음)·본문 없음", async () => {
  const no = async (bytes: Uint8Array, re: RegExp) => {
    const r = await readFinalFile(bytes);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.message, re);
  };
  await no(new TextEncoder().encode("%PDF-1.7 아님"), /HWPX·HWP\)만/);
  await no(new Uint8Array(FINAL_MAX_BYTES + 1), /너무 큽니다/);
  await no(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), /읽지 못했습니다/);
  await no(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), /읽지 못했습니다/);
  await no(await toHwpx(fixture("one-page.snapshot.json"), false), /한글에서 열어 저장한 파일/);
  await no(await toHwpx(fixture("one-page.snapshot.json"), true, { ...REPORT_PAGE_MM, top: 20, header: 15 }), /위쪽 20mm\(양식 15\.5mm\), 머리말 15mm\(양식 10mm\)/);
  await no(await toHwpx(fixture("one-page.snapshot.json"), true, { ...REPORT_PAGE_MM, width: 210, height: 297 }), /용지 폭 210mm/);
  // 허용 오차 0.5mm 안은 통과
  assert.equal((await readFinalFile(await toHwpx(fixture("one-page.snapshot.json"), true, { ...REPORT_PAGE_MM, top: 15.8 }))).ok, true);
  await no(await toHwpx({ version: 1, frame: { w: 170, h: 10 }, root: box("div", { x: 0, y: 0, w: 170, h: 10 }, [line(0, "   ")]) }), /본문이 비어/);
});

// 경영관리 내려받기처럼 본문 글이 표 칸 안에만 있는 문서(테두리 상자 → 한 칸 표)
test("줄 배치 검사는 표 칸 안 문단까지: 본문 글이 표 안에만 있고 줄 배치가 없으면 거절, 있으면 통과", async () => {
  const b = { w: 0.5, style: "solid", color: "rgb(0, 0, 0)" };
  const cell = box("td", { x: 0, y: 0, w: 170, h: 10 }, [line(0, "칸 안 본문")], { display: "table-cell", border: [b, b, b, b] });
  const snap: LayoutSnapshot = { version: 1, frame: { w: 170, h: 10 }, root: box("div", { x: 0, y: 0, w: 170, h: 10 }, [cell]) };
  const bad = await readFinalFile(await toHwpx(snap, false));
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.message, /줄 배치 정보가 없는 파일/);
  const ok = await readFinalFile(await toHwpx(snap));
  assert.ok(ok.ok, ok.ok ? "" : ok.message);
  if (!ok.ok) return;
  const top = ok.doc.sections.flatMap((s) => s.paras);
  assert.ok(!top.some((p) => p.items.some((it) => it.kind === "text" && it.text.trim())), "맨 위 문단에는 글이 없음");
});

for (const name of ["one-page.snapshot.json", "multi-page.snapshot.json"])
  test(`왕복(${name}): 스냅숏 글이 추출 글·흐름 HTML에 빠짐없이 · 높이 양수·결정론 · 쪽 보기 ≥ 1쪽`, async () => {
    const snap = fixture(name);
    const r = await readFinalFile(await toHwpx(snap));
    assert.ok(r.ok, r.ok ? "" : r.message);
    if (!r.ok) return;
    assert.equal(r.format, "hwpx");
    const { layout } = finalLayout(r.doc);
    const flow = squash(htmlText(finalFlowHtml(layout, () => null)));
    const text = squash(finalText(r.doc));
    for (const t of snapTexts(snap.root).map(squash).filter(Boolean)) {
      assert.ok(text.includes(t), `추출 글에 없음: ${t}`);
      assert.ok(flow.includes(t), `흐름 HTML에 없음: ${t}`);
    }
    const h = finalHeightMm(layout);
    assert.ok(h > 0, `높이 ${h}`);
    assert.equal(finalHeightMm(finalLayout(r.doc).layout), h);
    assert.equal(Math.round(h * 10) / 10, h, "0.1mm 단위");
    const pages = (finalPagesHtml(layout, () => null).match(/class="hw-page"/g) ?? []).length;
    assert.ok(pages >= 1);
    // 흐름 높이는 파일 쪽 나눔을 무시: 쪽 수 × 본문 높이를 크게 넘지 않음(쪽 하나 몫 이상 어긋나지 않음)
    assert.ok(h <= pages * 255 + 1, `높이 ${h}mm · ${pages}쪽`);
    console.log(`${name}: 높이 ${h}mm · ${pages}쪽 · 배치 JSON ${JSON.stringify(layout).length}B`);
  });

test("합성 문서: 그림 키 결정론(hwp- 모양, 같은 그림 같은 키) · 흐름·쪽 보기에 그림 주소 · null이면 자리만 · 【확인】 셈 · 글 이스케이프 · CSS", async () => {
  const bytes = await toHwpx(synthetic());
  const r = await readFinalFile(bytes);
  assert.ok(r.ok, r.ok ? "" : r.message);
  if (!r.ok) return;
  const a = finalLayout(r.doc);
  const b = finalLayout((await readFinalFile(bytes) as { doc: typeof r.doc }).doc);
  assert.equal(a.images.length, 1);
  assert.deepEqual(a.images.map((i) => i.key), b.images.map((i) => i.key));
  const img = a.images[0];
  assert.ok(isLayoutImageKey(img.key), img.key);
  assert.equal(img.mime, "image/png");
  assert.equal(img.ext, "png");
  assert.deepEqual(a.layout.bins.map((x) => x.key), [img.key]);
  const url = (k: string) => `https://example.test/${k}`;
  assert.ok(finalFlowHtml(a.layout, url).includes(url(img.key)));
  // 쪽 보기는 줄 배치로 놓음 — 우리 변환기는 그림만 든 문단에 줄 배치를 안 써서 한글 저장본처럼 한 줄(그림 높이)을 채워 봄
  const saved = structuredClone(a.layout);
  for (const blk of saved.blocks) if (blk.kind === "para" && !blk.para.lines.length) blk.para.lines = [{ textpos: 0, vertpos: 0, vertsize: 5669, textheight: 5669, baseline: 4800, spacing: 0, horzpos: 0, horzsize: 48188, flags: 0 }];
  assert.ok(finalPagesHtml(saved, url).includes(url(img.key)));
  assert.ok(finalHeightMm(saved) > finalHeightMm(a.layout), "그림 줄 높이가 흐름 높이에 듦");
  assert.ok(!finalFlowHtml(a.layout, () => null).includes("example.test"));
  assert.equal(pendingConfirms(finalText(r.doc)), 2);
  assert.equal(pendingConfirms("없음 【확인 없음】"), 0);
  const flow = finalFlowHtml(a.layout, () => null);
  assert.ok(!flow.includes("<b>"), "글 속 태그 모양은 이스케이프");
  assert.ok(flow.includes("&lt;b&gt;"));
  assert.match(flow, /^<div class="kca-hwp" lang="ko"><div class="hw-doc" style="width:[\d.]+px">/);
  assert.match(FINAL_CSS, /\.hw-page\{/);
  assert.match(FINAL_CSS, /\.kca-hwp \.hw-doc/);
});

test("높이: 쪽 나누기 문단이 있어도 흐름으로 셈(쪽 나누기를 뺀 것과 같음)", async () => {
  const r = await readFinalFile(await toHwpx(fixture("multi-page.snapshot.json")));
  assert.ok(r.ok);
  if (!r.ok) return;
  const { layout } = finalLayout(r.doc);
  const broken = structuredClone(layout);
  assert.ok(broken.blocks.length > 1);
  const last = broken.blocks[broken.blocks.length - 1];
  if (last.kind === "para") last.para.pageBreak = true;
  else if (last.host) last.host.pageBreak = true;
  assert.equal(finalHeightMm(broken), finalHeightMm(layout));
});

// HWP 5: 저장소 안에 가상 HWP 5 파일이 없어 git 밖 원본(data/cards/…)이 있을 때만 읽기·배치·높이를 확인(용지가 경평 양식이 아니라 거절 문구까지)
const HWP_DIR = new URL("../../../data/cards/260916/", import.meta.url);
const hwpFile = existsSync(HWP_DIR) ? readdirSync(HWP_DIR).find((f) => f.toLowerCase().endsWith(".hwp")) : undefined;
test("HWP 5 원본: 형식 hwp · 읽기 뒤 용지 검사(카드 원본은 A4라 용지 거절) · 배치·높이·그림 키", { skip: !hwpFile && "HWP 5 원본(data/cards/260916/*.hwp — git 밖)이 없음" }, async () => {
  const bytes = new Uint8Array(readFileSync(new URL(hwpFile as string, HWP_DIR)));
  assert.equal(finalFormatOf(bytes), "hwp");
  const r = await readFinalFile(bytes);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.message, /용지·여백이 경평 양식과 다릅니다 — 용지 폭/);
  // 배치·높이는 HWP 5에서도 같은 부품으로 나옴
  const { layout, images } = finalLayout(readHwp5(bytes));
  assert.ok(layout.blocks.length > 0 && finalHeightMm(layout) > 0);
  assert.ok(images.every((i) => isLayoutImageKey(i.key)));
});
