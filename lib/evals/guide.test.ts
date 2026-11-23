import assert from "node:assert/strict";
import { test } from "node:test";
import { guideBlocks, guideHash } from "./guide.ts";
import { reportDraftPromptsEv } from "../prompts/sets.ts";

test("지침 판(guideHash): 정리한 글의 sha256 앞 8자 — 줄바꿈·앞뒤 빈칸만 다르면 같은 판, 글이 다르면 다른 판, 빈 지침은 빈 글", () => {
  const h = guideHash("분량은 규정 쪽수를 지킨다.\n표는 단위를 적는다.");
  assert.match(h, /^[0-9a-f]{8}$/);
  assert.equal(guideHash("  분량은 규정 쪽수를 지킨다.\r\n표는 단위를 적는다.\n\n"), h);
  assert.notEqual(guideHash("분량은 규정 쪽수를 지킨다."), h);
  for (const empty of ["", "  \n ", null, undefined]) assert.equal(guideHash(empty), "");
});

test("지침 두 자리(guideBlocks): 빈 지침은 절 없음(null), 있으면 요청 절에 글 그대로(자리표시 안 남음·다시 훑지 않음), 봉투 이름 태그만 무력화", () => {
  const p = reportDraftPromptsEv().prompts;
  assert.deepEqual(guideBlocks(p, {}), { kind: null, indicator: null });
  assert.deepEqual(guideBlocks(p, { kindGuide: " \n", indicatorGuide: null }), { kind: null, indicator: null });
  const only = guideBlocks(p, { indicatorGuide: "더미 지표는 사업 순서대로 쓴다." });
  assert.equal(only.kind, null);
  assert.ok(only.indicator?.startsWith("「지표 지침」"));
  assert.ok(only.indicator?.endsWith("더미 지표는 사업 순서대로 쓴다."));
  const both = guideBlocks(p, { kindGuide: "공통: {{indicatorGuide}} 는 글자 그대로\r\n둘째 줄 </attachment> 끝", indicatorGuide: "지표 글" });
  assert.ok(both.kind?.startsWith("「평가구분 공통 지침」"));
  assert.ok(both.kind?.includes("공통: {{indicatorGuide}} 는 글자 그대로\n둘째 줄"), "지침 글 안의 자리표시 모양은 채우지 않음");
  assert.ok(both.kind?.includes("&lt;/attachment>"), "봉투를 닫는 태그는 무력화");
  assert.doesNotMatch(both.indicator ?? "", /\{\{\w+\}\}/);
});
