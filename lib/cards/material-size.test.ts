// 카드 전용 자료·보고서 추가자료 올리기의 요청 크기 어림·같은 파일 알림(lib/cards/material-size.ts) — 순수 함수만
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { INPUT_BUDGET } from "../ai/budget.ts";
import { CARD_FIXED_MAX, cardRequestSize, flatChars, joinNotices, sameFileNames, sameFileNotice, sizeNearNotice, sizeOverMessage, textsOf, uploadSize } from "./material-size.ts";

test("고정 몫은 2026-11-27 실측 상수, 트랙은 평가단위 id로(MG-…면 경영관리)", () => {
  assert.deepEqual(CARD_FIXED_MAX, { 주요사업: 230_000, 경영관리: 325_000 });
  assert.equal(cardRequestSize("BZ-1", []), 230_000);
  assert.equal(cardRequestSize("BZ-4", []), 230_000);
  assert.equal(cardRequestSize("MG-7", []), 325_000);
  assert.equal(cardRequestSize("MG-G1", []), 325_000);
});

test("자료 글은 표를 편 글 길이로 셈(요청 때와 같은 flattenHtmlTables)", () => {
  const table = "<table><tr><th>구분</th><th>실적</th></tr><tr><td>건수</td><td>12</td></tr></table>";
  assert.ok(flatChars(table) < table.length, "HTML 태그는 세지 않음");
  assert.equal(flatChars("가나다"), 3);
  assert.equal(cardRequestSize("BZ-1", ["가나다", table]), 230_000 + 3 + flatChars(table));
});

test("등급 경계: 80%부터 알림, 상한을 넘으면 막음(이 파일로 커졌을 때만)", () => {
  const pad = (n: number) => "가".repeat(n);
  const near0 = INPUT_BUDGET * 0.8 - 230_000;
  assert.equal(uploadSize("BZ-1", [], pad(near0 - 1)).level, "ok");
  assert.equal(uploadSize("BZ-1", [], pad(near0)).level, "near");
  const atMax = uploadSize("BZ-1", [], pad(INPUT_BUDGET - 230_000));
  assert.equal(atMax.level, "near", "상한과 같으면 아직 안 넘음(checkBudget과 같음)");
  assert.equal(atMax.blocked, false);
  const over = uploadSize("BZ-1", [pad(100_000)], pad(INPUT_BUDGET - 330_000 + 1));
  assert.deepEqual([over.level, over.blocked, over.materials, over.file, over.before, over.after], ["over", true, 100_000, INPUT_BUDGET - 330_000 + 1, 330_000, INPUT_BUDGET + 1]);
  // 이미 넘던 과제에 빈 글 파일(편 글 0)은 커지지 않으므로 막지 않음
  const empty = uploadSize("MG-1", [pad(200_000)], "");
  assert.deepEqual([empty.level, empty.blocked], ["over", false]);
});

test("셀 글·같은 파일: 읽은 글 있는 행만·방금 올린 행은 뺌, sha256이 없으면 같은 파일 없음", () => {
  const rows = [
    { id: 1, file_name: "a.pdf", sha256: "x", parsed_text: "가나" },
    { id: 2, file_name: "b.pdf", sha256: "x", parsed_text: null },
    { id: "3", file_name: "c.pdf", sha256: "y", parsed_text: "다" },
  ];
  assert.deepEqual(textsOf(rows, "3"), ["가나"]);
  assert.deepEqual(textsOf(rows, ""), ["가나", "다"]);
  assert.deepEqual(sameFileNames(rows, "x", "1"), ["b.pdf"]);
  assert.deepEqual(sameFileNames(rows, "y", "3"), []);
  assert.deepEqual(sameFileNames(rows, "", "9"), []);
});

test("문구: 거절·80% 알림·같은 파일·합치기", () => {
  const s = uploadSize("BZ-1", ["가".repeat(150_000)], "나".repeat(200_000));
  assert.equal(sizeOverMessage(s, ["1-가"]), "이 파일을 넣으면 과제 1-가의 AI 요청이 상한(50.0만 자)을 넘어 저장하지 않았습니다 — 지금 자료 15.0만 자 · 이 파일 20.0만 자(요청 어림 58.0만 자). 큰 자료를 빼거나 필요한 쪽만 올려 주세요.");
  assert.match(sizeOverMessage(s, ["1-가", "1-나"]), /^이 파일을 넣으면 과제 1-가 · 1-나의 AI 요청/);
  assert.match(sizeOverMessage(s), /^이 파일을 넣으면 이 과제의 AI 요청/);
  const n = uploadSize("BZ-1", [], "가".repeat(200_000));
  assert.equal(sizeNearNotice(n, ["1-가"]), "저장했습니다 — 과제 1-가의 AI 요청 어림이 43.0만 자로 상한(50.0만 자)의 86%입니다. 자료를 더 올리면 요청이 멈출 수 있습니다.");
  assert.equal(sameFileNotice(["실적.pdf"]), "같은 파일이 이미 있습니다: 「실적.pdf」");
  assert.equal(sameFileNotice([]), null);
  assert.equal(joinNotices([null, "가", undefined, "나"]), "가 / 나");
  assert.equal(joinNotices([null]), undefined);
});

test("두 올리기 액션이 이 모듈로 검사함(행·파일 지우기 + notice)", () => {
  const card = readFileSync(new URL("../../app/(app)/cards/materials-actions.ts", import.meta.url), "utf8");
  const report = readFileSync(new URL("../../app/(app)/reports/actions.ts", import.meta.url), "utf8");
  for (const [src, bucket] of [[card, "card-materials"], [report, "report-materials"]] as const) {
    assert.match(src, /lib\/cards\/material-size\.ts/);
    assert.match(src, /uploadSize\(/);
    assert.match(src, new RegExp(`removeObjects\\(supabase, "${bucket}", \\[path\\]`), "거절한 파일은 저장소에서도 지움");
    assert.match(src, /notice: check\.notice/);
  }
});
