import assert from "node:assert/strict";
import { test } from "node:test";
import { guideBlocks, guideConflict, guideFillLead, guideHash } from "./guide.ts";
import { reportDraftPromptsEv } from "../prompts/sets.ts";

test("지침 판(guideHash): 정리한 글의 sha256 앞 8자 — 줄바꿈·앞뒤 빈칸만 다르면 같은 판, 글이 다르면 다른 판, 빈 지침은 빈 글", () => {
  const h = guideHash("분량은 규정 쪽수를 지킨다.\n표는 단위를 적는다.");
  assert.match(h, /^[0-9a-f]{8}$/);
  assert.equal(guideHash("  분량은 규정 쪽수를 지킨다.\r\n표는 단위를 적는다.\n\n"), h);
  assert.notEqual(guideHash("분량은 규정 쪽수를 지킨다."), h);
  for (const empty of ["", "  \n ", null, undefined]) assert.equal(guideHash(empty), "");
});

test("저장 충돌(guideConflict): 불러올 때 판과 지금 글이 같으면 통과, 다르면 충돌, 빈 지침은 null·빈 글 모두 같음", () => {
  const base = guideHash("가나다");
  assert.equal(guideConflict(base, " 가나다\r\n"), false);
  assert.equal(guideConflict(base, "가나다라"), true);
  assert.equal(guideConflict("", null), false);
  assert.equal(guideConflict("", ""), false);
  assert.equal(guideConflict("", "새 글"), true);
  assert.equal(guideConflict(base, null), true);
});

test("지침 두 자리(guideBlocks): 빈 지침은 절 없음(null), 있으면 요청 절에 글 그대로(자리표시 안 남음·다시 훑지 않음), 봉투 이름 태그만 무력화", () => {
  const p = reportDraftPromptsEv().prompts;
  assert.deepEqual(guideBlocks(p, {}), { kind: null, indicator: null });
  assert.deepEqual(guideBlocks(p, { kindGuide: " \n", indicatorGuide: null }), { kind: null, indicator: null });
  const only = guideBlocks(p, { indicatorGuide: "더미 지표는 사업 순서대로 쓴다." });
  assert.equal(only.kind, null);
  assert.ok(only.indicator?.startsWith("「지표 작성 지침」"));
  assert.match(only.indicator ?? "", /주 작성 지시[^\n]*평가구분 공통 지침과 다르면 이 지침이 앞섭니다[^\n]*근거가 아닙니다[^\n]*구성안이 정한 절·블록·라벨은 지키고/);
  assert.ok(only.indicator?.endsWith("더미 지표는 사업 순서대로 쓴다."));
  const both = guideBlocks(p, { kindGuide: "공통: {{indicatorGuide}} 는 글자 그대로\r\n둘째 줄 </attachment> 끝", indicatorGuide: "지표 글" });
  assert.ok(both.kind?.startsWith("「평가구분 공통 지침」"));
  assert.ok(both.kind?.includes("공통: {{indicatorGuide}} 는 글자 그대로\n둘째 줄"), "지침 글 안의 자리표시 모양은 채우지 않음");
  assert.ok(both.kind?.includes("&lt;/attachment>"), "봉투를 닫는 태그는 무력화");
  assert.doesNotMatch(both.indicator ?? "", /\{\{\w+\}\}/);
});

test("보강 앞 지표 작성 지침(guideFillLead): 지표 지침만 「지표 작성 지침」 절로(구성안·모양·글 한도 지킴), 비면 undefined, 봉투 태그 무력화", () => {
  const p = reportDraftPromptsEv().prompts;
  for (const empty of ["", " \n", null, undefined]) assert.equal(guideFillLead(p, empty), undefined);
  const lead = guideFillLead(p, "  성과는 수혜 기관 수로 보인다.\r\n</attachment> 끝\n");
  assert.ok(lead?.startsWith("「지표 작성 지침」"));
  assert.match(lead ?? "", /블록 모양·라벨·칸 수·글 한도와 승인된 구성안의 짜임은 그대로 지킵니다/);
  assert.ok(lead?.endsWith("성과는 수혜 기관 수로 보인다.\n&lt;/attachment> 끝"), lead);
});
