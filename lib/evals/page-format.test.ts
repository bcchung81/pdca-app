import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { draftToKcaHwpx } from "../hwpx/generate.ts";
import { KCA_GONGMUN } from "../hwpx/kca-profile.ts";
import { gongmunBodyMm, gongmunOverride, pageDefOf, readPageFormat, volumeScale } from "./page-format.ts";

test("판형 {}·null: 개조식 원고 덮어쓰기 없음 · 쪽 정의 없음 · 분량 환산 1", () => {
  for (const fmt of [readPageFormat({}), readPageFormat(null), readPageFormat(undefined)]) {
    assert.deepEqual(fmt, {});
    assert.equal(gongmunOverride(fmt), undefined);
    assert.equal(pageDefOf(fmt), undefined);
    assert.equal(volumeScale(fmt), 1);
  }
  // 출처·확인일만 있어도 판형 값은 없음
  assert.equal(volumeScale({ source: "더미", asOf: "2026-11-23" }), 1);
  assert.equal(gongmunOverride({ source: "더미" }), undefined);
});

test("판형: 모르는 열쇠·틀린 값은 던짐", () => {
  assert.throws(() => readPageFormat({ paper: { widthMm: 210, heightMm: 297 }, pageSize: "A4" }));
  assert.throws(() => readPageFormat({ body: { pt: 0 } }));
  assert.throws(() => readPageFormat({ margins: { top: -1 } }));
});

test("분량 환산: A4·본문 15pt·줄간격 160% → 0.4~0.5(엔진 판면 170×255mm·10.6pt·1.52 대비)", () => {
  const a4 = { paper: { name: "A4", widthMm: 210, heightMm: 297 }, body: { pt: 15, lineSpacingPct: 160 } };
  const v = volumeScale(a4);
  assert.ok(v > 0.4 && v < 0.5, String(v));
  // 여백을 적으면 그 값으로(위 15 + 머리말 10 · 아래 15 + 꼬리말 10 · 좌우 20)
  const v2 = volumeScale({ ...a4, margins: { top: 15, bottom: 15, left: 20, right: 20, header: 10, footer: 10 } });
  assert.ok(v2 > 0.4 && v2 < 0.5, String(v2));
  // 용지만 있으면 개조식 원고가 실제로 쓰는 본문 값(KCA_GONGMUN 15pt·160%)으로 셈 — 위와 같은 값
  assert.equal(volumeScale({ paper: a4.paper }), v);
  // 같은 판형이면 늘 같은 값(소수 셋째 자리)
  assert.equal(volumeScale(a4), v);
  assert.equal(Math.round(v * 1000) / 1000, v);
  // 글자가 작아지면 한 쪽에 더 들어감
  assert.ok(volumeScale({ ...a4, body: { pt: 12, lineSpacingPct: 160 } }) > v);
});

test("분량 환산: 명시 volumeScale이 계산값보다 앞섬", () => {
  assert.equal(volumeScale({ paper: { widthMm: 210, heightMm: 297 }, body: { pt: 15 }, volumeScale: 0.62 }), 0.62);
  assert.equal(volumeScale({ volumeScale: 0.5 }), 0.5);
});

test("개조식 원고 덮어쓰기: 위·아래 여백에 머리말·꼬리말을 더하고, 없는 변은 KCA_GONGMUN 값", () => {
  assert.deepEqual(gongmunOverride({ margins: { top: 15, bottom: 15, left: 20, right: 20, header: 10, footer: 10 }, body: { pt: 15, lineSpacingPct: 160 }, refPt: 12 }), {
    margins: { top: 25, bottom: 25, left: 20, right: 20 },
    bodyPt: 15,
    lineSpacing: 160,
    refPt: 12,
  });
  assert.deepEqual(gongmunOverride({ margins: { left: 30 } }), { margins: { ...KCA_GONGMUN.margins, left: 30 } });
  // 머리말만 있고 위 여백이 없으면 위는 KCA 값(머리말 몫이 이미 들어 있음)
  assert.deepEqual(gongmunOverride({ margins: { header: 10 } }), undefined);
  assert.deepEqual(gongmunOverride({ body: { pt: 14 } }), { bodyPt: 14 });
});

test("화면 그대로 쪽 정의: 용지 + 네 변 여백이 다 있을 때만", () => {
  assert.deepEqual(pageDefOf({ paper: { widthMm: 210, heightMm: 297 }, margins: { top: 15, bottom: 15, left: 20, right: 20, header: 10, footer: 10 } }), {
    width: 210,
    height: 297,
    inside: 20,
    outside: 20,
    top: 15,
    bottom: 15,
    header: 10,
    footer: 10,
    gutter: 0,
  });
  assert.deepEqual(pageDefOf({ paper: { widthMm: 210, heightMm: 297 }, margins: { top: 15, bottom: 15, left: 20, right: 20 } })?.header, 0);
  assert.equal(pageDefOf({ paper: { widthMm: 210, heightMm: 297 } }), undefined);
  assert.equal(pageDefOf({ paper: { widthMm: 210, heightMm: 297 }, margins: { top: 15, bottom: 15, left: 20 } }), undefined);
  assert.equal(pageDefOf({ margins: { top: 15, bottom: 15, left: 20, right: 20 } }), undefined);
});

/** 만든 HWPX 첫 구역 쪽 정의(mm, 소수 첫째 자리) — 한글은 본문을 위 + 머리말에서 시작함 */
async function pageMarginsMm(bytes: Uint8Array): Promise<Record<string, number>> {
  const xml = await (await JSZip.loadAsync(bytes)).file("Contents/section0.xml")!.async("string");
  const attrs = /<hp:pagePr\b[^>]*width="(\d+)"[^>]*height="(\d+)"[^>]*>\s*<hp:margin ([^>]*)\/>/.exec(xml)!;
  const hu = (k: string) => Number(new RegExp(`\\b${k}="(\\d+)"`).exec(attrs[3])![1]);
  const mm = (v: number) => Math.round((v * 254) / 7200) / 10;
  return { width: mm(Number(attrs[1])), height: mm(Number(attrs[2])), top: mm(hu("top")), header: mm(hu("header")), bottom: mm(hu("bottom")), footer: mm(hu("footer")), left: mm(hu("left")), right: mm(hu("right")) };
}

test("판형(위 15·머리말 15) → 개조식 원고 → 다시 읽기: 본문 시작 30mm·끝 30mm(머리말·꼬리말을 두 번 더하지 않음), 본문 높이 = gongmunBodyMm = volumeScale이 쓰는 값", async () => {
  const fmt = readPageFormat({ paper: { name: "A4", widthMm: 210, heightMm: 297 }, margins: { top: 15, bottom: 15, left: 20, right: 20, header: 15, footer: 15 }, body: { pt: 15, lineSpacingPct: 160 } });
  const { bytes } = await draftToKcaHwpx("# 더미 제목\n\n□ 더미 항목\n\n ㅇ 더미 사업을 운영함\n", gongmunOverride(fmt));
  const m = await pageMarginsMm(bytes);
  assert.equal(m.top + m.header, 30, JSON.stringify(m));
  assert.equal(m.bottom + m.footer, 30, JSON.stringify(m));
  assert.equal(m.height - (m.top + m.header) - (m.bottom + m.footer), gongmunBodyMm(fmt).height);
  assert.deepEqual(gongmunBodyMm(fmt), { width: 170, height: 237 });
  // 본문 값만 있는 판형도 KCA 여백(머리말 몫 포함)으로 본문이 잡힘 — volumeScale이 쓰는 본문과 같음
  const bodyOnly = await draftToKcaHwpx("□ 더미 항목\n", gongmunOverride({ body: { pt: 14 } }));
  const b = await pageMarginsMm(bodyOnly.bytes);
  assert.equal(b.top + b.header, KCA_GONGMUN.margins.top);
  assert.equal(b.height - (b.top + b.header) - (b.bottom + b.footer), gongmunBodyMm({ body: { pt: 14 } }).height);
});

test("판형 용지 216×303 → 개조식 원고 → 다시 읽기: 용지 216×303mm(kordoc은 늘 A4), 본문 폭·높이 = gongmunBodyMm(2026-11-24 기관장평가 표본)", async () => {
  const fmt = readPageFormat({ paper: { name: "216×303", widthMm: 216, heightMm: 303 }, margins: { top: 11, bottom: 11, left: 22, right: 22, header: 14, footer: 10 } });
  assert.deepEqual(gongmunOverride(fmt)?.paper, { widthMm: 216, heightMm: 303 });
  const { bytes } = await draftToKcaHwpx("# 더미 제목\n\n□ 더미 항목\n\n ㅇ 더미 사업을 운영함\n", gongmunOverride(fmt));
  const m = await pageMarginsMm(bytes);
  assert.equal(m.width, 216, JSON.stringify(m));
  assert.equal(m.height, 303, JSON.stringify(m));
  const body = gongmunBodyMm(fmt);
  assert.deepEqual(body, { width: 172, height: 257 }); // 2025 제출본 판면 어림 172×257mm와 같음
  assert.equal(Math.round((m.width - m.left - m.right) * 10) / 10, body.width);
  assert.equal(Math.round((m.height - (m.top + m.header) - (m.bottom + m.footer)) * 10) / 10, body.height);
  // 용지만 있는 판형도 용지를 고침(여백·글자는 KCA 양식 그대로)
  const only = await pageMarginsMm((await draftToKcaHwpx("□ 더미 항목\n", gongmunOverride({ paper: { widthMm: 216, heightMm: 303 } }))).bytes);
  assert.deepEqual([only.width, only.height, only.top + only.header], [216, 303, KCA_GONGMUN.margins.top]);
});

// 압축 파일 바이트에는 만든 시각(2초 단위)이 들어가 두 번 만들 때 시각 경계를 넘으면 달라짐 — 압축을 푼 항목 이름·내용으로 비교
async function zipEntries(bytes: Uint8Array): Promise<[string, string][]> {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).sort();
  return Promise.all(names.map(async (n): Promise<[string, string]> => [n, Buffer.from(await zip.files[n].async("uint8array")).toString("base64")]));
}

test("판형 용지가 없거나 A4면 개조식 원고 내용이 지금과 같음(경영관리·주요사업 기본 경로·A4 판형)", async () => {
  const md = "# 더미 제목\n\n□ 더미 항목\n\n ㅇ 더미 사업을 운영함\n";
  const hwpx = async (o?: Parameters<typeof draftToKcaHwpx>[1]) => zipEntries((await draftToKcaHwpx(md, o)).bytes);
  const base = await hwpx();
  assert.deepEqual(await hwpx(gongmunOverride({})), base);
  assert.deepEqual(await hwpx(gongmunOverride({ paper: { name: "A4", widthMm: 210, heightMm: 297 } })), base);
  const withBody = { margins: { top: 15, bottom: 15, left: 20, right: 20 }, body: { pt: 14 } };
  assert.deepEqual(await hwpx(gongmunOverride({ ...withBody, paper: { widthMm: 210, heightMm: 297 } })), await hwpx(gongmunOverride(withBody)));
});
