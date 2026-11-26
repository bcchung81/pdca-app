import assert from "node:assert/strict";
import { test } from "node:test";
import { type Segment, contextJudge, keySet, lineWords, occurrences, seededPick, setJudge, sourcesOf, twoDigitPass, unitAt, unknownIn } from "./num-recount-core.ts";

const segs: Segment[] = [
  { label: "첨부 a", kind: "file", text: "교육 참여 기업 45개사\n만족도 87% 달성" },
  { label: "지표 공용", kind: "mg-report", text: "다른 과제 상담 건수 45건", drop: true },
];

test("keySet·setJudge: 앱 규칙처럼 단위 뗀 열쇠도 인정", () => {
  const k = keySet("만족도 87% 달성, 1,200명");
  assert.ok(setJudge(k)("87"));
  assert.ok(setJudge(k)("87%"));
  assert.ok(setJudge(k)("1200"));
  assert.equal(setJudge(k)("88"), false);
});

test("unitAt·lineWords: 뒤 단위 첫 자, 한글 두 글자 머리", () => {
  assert.equal(unitAt("45개사 참여", 2), "개");
  assert.equal(unitAt("45 건", 2), "건");
  assert.equal(unitAt("45.", 2), "");
  assert.deepEqual([...lineWords("교육 참여 기업을 지원")].sort(), ["교육", "기업", "지원", "참여"].sort());
});

test("D1: 빼기 표시한 조각의 숫자는 근거가 아님", () => {
  const all = keySet(segs.map((s) => s.text).join("\n"));
  const kept = keySet(segs.filter((s) => !s.drop).map((s) => s.text).join("\n"));
  const text = "상담 건수 45건 처리";
  assert.equal(unknownIn(text, setJudge(all)).length, 0);
  // 45는 첨부(45개사)에도 있어 D1에서도 통과(열쇠만 봄)
  assert.equal(unknownIn(text, setJudge(kept)).length, 0);
});

test("D2: 단위가 다르거나 같은 줄 낱말이 없으면 없는 숫자", () => {
  const card = keySet("카드 글 숫자 12건");
  const judge = contextJudge(card, occurrences(segs));
  // 45건 — 근거 자리는 45개사(단위 다름) → 없는 숫자
  assert.deepEqual(unknownIn("상담 건수 45건 처리", judge).map((h) => h.tok), ["45"]);
  // 45개사 + 같은 낱말(기업) → 근거
  assert.equal(unknownIn("참여 기업 45개사", judge).length, 0);
  // 87% — 같은 단위지만 낱말이 안 겹침 → 없는 숫자
  assert.deepEqual(unknownIn("예산 집행률 87%", judge).map((h) => h.tok), ["87%"]);
  // 카드 숫자는 조건 없이
  assert.equal(unknownIn("전혀 다른 줄 12", judge).length, 0);
});

test("unknownIn: 계산값(합)은 그 정의의 판정으로 인정", () => {
  const k = keySet("상반기 30건 하반기 25건");
  assert.equal(unknownIn("상반기 30건, 하반기 25건, 합계 55건", setJudge(k)).length, 0);
});

test("twoDigitPass·sourcesOf·seededPick", () => {
  assert.equal(twoDigitPass(keySet("10 20 30")), 0.033);
  assert.deepEqual(sourcesOf(segs, "45").map((s) => s.label), ["첨부 a", "지표 공용"]);
  assert.deepEqual(seededPick([1, 2, 3, 4, 5], 3, "s"), seededPick([1, 2, 3, 4, 5], 3, "s"));
  assert.equal(seededPick([1, 2, 3], 5, "s").length, 3);
});
