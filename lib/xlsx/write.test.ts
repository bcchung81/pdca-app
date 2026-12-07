// 최소 엑셀 쓰기(lib/xlsx/write.ts) 시험 — 압축을 다시 풀어 구조·글·숫자·수식 주입 방지·빈 칸·시트 이름·제어 문자를 확인.

import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { CELL_TEXT_MAX, colName, sheetNames, writeXlsx, xmlText } from "./write.ts";

const open = async (bytes: Uint8Array) => JSZip.loadAsync(bytes);
const read = async (zip: JSZip, path: string) => (await zip.file(path)!.async("string"));

test("colName: A·Z·AA·AZ·BA", () => {
  assert.deepEqual([0, 25, 26, 51, 52].map(colName), ["A", "Z", "AA", "AZ", "BA"]);
});

test("sheetNames: 금지 문자·31자·빈 이름·앞뒤 작은따옴표·대소문자 무시 중복", () => {
  const n = sheetNames(["AI: 호출/기록?", "'따옴표'", "", "a", "A", "가".repeat(40), "History"]);
  assert.equal(n[0], "AI  호출 기록");
  assert.equal(n[1], "따옴표");
  assert.equal(n[2], "시트3");
  assert.equal(n[3], "a");
  assert.equal(n[4], "A_2");
  assert.equal(Array.from(n[5]).length, 31);
  assert.equal(n[6], "History_");
  assert.equal(new Set(n.map((x) => x.toLowerCase())).size, n.length);
});

test("xmlText: 특수문자 이스케이프, 제어 문자·짝 없는 서로게이트·U+FFFE 제거, 탭·줄바꿈 유지", () => {
  assert.equal(xmlText('a&b<c>"d"'), "a&amp;b&lt;c&gt;&quot;d&quot;");
  assert.equal(xmlText("a\u0000b\u0008c\ud800d\ufffee\tf\ng"), "abcde\tf\ng");
  assert.equal(xmlText("😀"), "😀");
});

test("writeXlsx: 압축 구조·시트·머리·숫자·글·빈 칸·고정·자동 필터", async () => {
  const bytes = await writeXlsx([
    { name: "첫째", header: ["이름", "건수", "금액"], rows: [["가나", 1234, 0.5], ["다", null, undefined], ["", Number.NaN, 7]], formats: [undefined, "int", "dec4"], widths: [20, 8, 12] },
    { name: "둘째", header: ["x"], rows: [] },
  ]);
  const zip = await open(bytes);
  for (const p of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) assert.ok(zip.file(p), p);
  const wb = await read(zip, "xl/workbook.xml");
  assert.match(wb, /<sheet name="첫째" sheetId="1" r:id="rId1"\/>/);
  assert.match(wb, /<sheet name="둘째" sheetId="2" r:id="rId2"\/>/);
  const s1 = await read(zip, "xl/worksheets/sheet1.xml");
  assert.match(s1, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
  assert.match(s1, /<autoFilter ref="A1:C4"\/>/);
  assert.match(s1, /<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">이름<\/t><\/is><\/c>/);
  assert.match(s1, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">가나<\/t><\/is><\/c>/);
  assert.match(s1, /<c r="B2" s="2"><v>1234<\/v><\/c>/);
  assert.match(s1, /<c r="C2" s="4"><v>0.5<\/v><\/c>/);
  // 빈 칸·null·빈 글·NaN은 칸 자체가 없음
  assert.doesNotMatch(s1, /r="B3"|r="C3"|r="A4"|r="B4"/);
  assert.match(s1, /<c r="C4" s="4"><v>7<\/v><\/c>/);
  const s2 = await read(zip, "xl/worksheets/sheet2.xml");
  assert.match(s2, /<autoFilter ref="A1:A1"\/>/);
});

test("writeXlsx: 수식 주입 방지 — =·+·-·@로 시작하는 글은 수식 칸(<f>)이 아니라 글 칸, 값 그대로", async () => {
  const texts = ["=1+1", "+SUM(A1)", "-2+3", "@cmd", '=HYPERLINK("http://x","y")'];
  const zip = await open(await writeXlsx([{ name: "t", header: ["h"], rows: texts.map((t) => [t]) }]));
  const s = await read(zip, "xl/worksheets/sheet1.xml");
  assert.doesNotMatch(s, /<f[ >]/);
  assert.equal((s.match(/t="inlineStr"/g) ?? []).length, texts.length + 1);
  assert.match(s, /<t xml:space="preserve">=1\+1<\/t>/);
  assert.match(s, /<t xml:space="preserve">=HYPERLINK\(&quot;http:\/\/x&quot;,&quot;y&quot;\)<\/t>/);
});

test("writeXlsx: XML 특수문자·제어 문자·긴 글·줄바꿈 처리, 결과 XML이 잘 짜임", async () => {
  const zip = await open(await writeXlsx([{ name: "a&b", header: ["<머리>"], rows: [["x</t><evil/>"], ["a\u0000b\r\nc"], ["가".repeat(CELL_TEXT_MAX + 50)]] }]));
  const s = await read(zip, "xl/worksheets/sheet1.xml");
  assert.doesNotMatch(s, /<evil/);
  assert.match(s, /&lt;머리&gt;/);
  assert.match(s, /<t xml:space="preserve">ab\nc<\/t>/);
  assert.equal((s.match(/가/g) ?? []).length, CELL_TEXT_MAX);
  assert.doesNotMatch(s, /[\u0000-\u0008]/);
  assert.match(await read(zip, "xl/workbook.xml"), /name="a&amp;b"/);
});

test("writeXlsx: 시트가 없거나 머리가 없으면 거절", async () => {
  await assert.rejects(() => writeXlsx([]));
  await assert.rejects(() => writeXlsx([{ name: "x", header: [], rows: [] }]));
});
