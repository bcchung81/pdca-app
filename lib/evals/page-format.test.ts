import assert from "node:assert/strict";
import test from "node:test";
import { KCA_GONGMUN } from "../hwpx/kca-profile.ts";
import { gongmunOverride, pageDefOf, readPageFormat, volumeScale } from "./page-format.ts";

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
