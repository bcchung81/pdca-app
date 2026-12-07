// 평가구분 「한 권」 한글 내려받기의 가벼운 약속(kind-volume.ts) 시험 — 합성 값만.
// 지키는 것: 단추 보일 조건은 보고서 단위 원문(「한 권」이면 보임, 「지표마다 한 파일」·빈 글·없는 칸은 안 보임 — 평가구분 이름과 무관) ·
// meta.reportUnit 읽기(글·{ raw }·모르는 모양) · 주소의 영문 이름 ↔ 평가구분 · 사본·변환 주소(한글 없음) · 파일 이름 재료(hwpxFileName 관례)

import assert from "node:assert/strict";
import { test } from "node:test";
import { isSingleVolume, kindCopyHrefs, kindHwpxName, kindOfSlug, readReportUnit } from "./kind-volume.ts";

test("보일 조건: 보고서 단위 원문이 「한 권」일 때만 — 평가구분 이름으로 가르지 않음", () => {
  assert.equal(isSingleVolume("한 권"), true);
  assert.equal(isSingleVolume("한 권(추진실적보고서: 요약·일반현황·비계량·계량·가감점). 앱은 Ⅲ 비계량 지표 추진실적만 작성"), true);
  assert.equal(isSingleVolume("한권"), true);
  assert.equal(isSingleVolume("지표마다 한 파일"), false);
  assert.equal(isSingleVolume(""), false);
  assert.equal(isSingleVolume("동반성장"), false, "평가구분 이름은 조건이 아님");
});

test("meta.reportUnit 읽기: 글·{ raw }·모르는 모양은 빈 글", () => {
  assert.equal(readReportUnit({ reportUnit: "한 권" }), "한 권");
  assert.equal(readReportUnit({ reportUnit: { raw: "지표마다 한 파일" } }), "지표마다 한 파일");
  assert.equal(readReportUnit({ reportUnit: 3 }), "");
  assert.equal(readReportUnit({}), "");
  assert.equal(readReportUnit(null), "");
  assert.equal(readReportUnit(["한 권"]), "");
});

test("주소: 영문 이름 ↔ 평가구분, 사본·변환 주소에 한글 없음", () => {
  assert.equal(kindOfSlug("sg"), "동반성장");
  assert.equal(kindOfSlug("ce"), "기관장평가");
  assert.equal(kindOfSlug("동반성장"), null);
  assert.equal(kindOfSlug(null), null);
  assert.equal(kindOfSlug(""), null);
  assert.deepEqual(kindCopyHrefs("동반성장"), { copy: "/evals/html?kind=sg&for=hwpx", post: "/evals/hwpx?kind=sg" });
  for (const h of Object.values(kindCopyHrefs("기관장평가"))) assert.match(h, /^[\x21-\x7e]+$/);
});

test("파일 이름 재료: 평가구분·연도(라우트가 hwpxFileName(no, title)로 「동반성장_2026년도 지표 초안.hwpx」) + 영문 대체 이름", () => {
  assert.deepEqual(kindHwpxName("동반성장", 2026), { no: "동반성장", title: "2026년도 지표 초안", ascii: "eval-sg-2026.hwpx" });
  assert.deepEqual(kindHwpxName("기관장평가", 2026), { no: "기관장평가", title: "2026년도 지표 초안", ascii: "eval-ce-2026.hwpx" });
});
