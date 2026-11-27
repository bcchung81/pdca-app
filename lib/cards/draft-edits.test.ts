import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  DRAFT_EDIT_DEFAULTS,
  DRAFT_EDIT_MERGEABLE,
  DRAFT_EDIT_MERGE_MINUTES,
  DRAFT_RESTORE_PREFIX,
  DRAFT_SOURCES,
  EDIT_NOTE_MAX,
  blockRestoreNote,
  draftEditMergeable,
  draftFillNote,
  draftSaveNote,
  draftSourceOf,
} from "./draft-edits.ts";

const MIGRATION = readFileSync(resolve(import.meta.dirname, "../../supabase/migrations/20261127100000_card_version_edits.sql"), "utf8");

test("출처 허용 목록: ai·comment·edit만 받고 모르는 값·빈 값·이상한 꼴은 직접 고침", () => {
  assert.equal(draftSourceOf("ai"), "ai");
  assert.equal(draftSourceOf("comment"), "comment");
  assert.equal(draftSourceOf("edit"), "edit");
  for (const raw of [undefined, null, "", "AI", "toString", "constructor", 1, {}, ["ai"]]) assert.equal(draftSourceOf(raw), "edit", String(raw));
});

test("저장 요약: 열린 작성본이면 출처 이름, 처음 만들면 「작성본 시작(출처)」", () => {
  assert.equal(draftSaveNote("edit", false), "직접 고침");
  assert.equal(draftSaveNote("ai", false), "AI 작성지원 제안 반영");
  assert.equal(draftSaveNote("comment", false), "카드 리뷰어 코멘트 반영");
  assert.equal(draftSaveNote("edit", true), "작성본 시작(직접 고침)");
  assert.equal(draftSaveNote("ai", true), "작성본 시작(AI 작성지원 제안 반영)");
});

test("채우기 요약: 「작성본 채우기: <파일> (<구역>)」, 긴 파일 이름은 잘라 500자 안", () => {
  assert.equal(draftFillNote("1-가.hwp", "기본정보·월별 실적"), "작성본 채우기: 1-가.hwp (기본정보·월별 실적)");
  const long = draftFillNote("가".repeat(400) + ".hwp", "Do");
  assert.ok(long.length <= EDIT_NOTE_MAX && long.length < 200, String(long.length));
  assert.ok(long.startsWith("작성본 채우기: 가") && long.endsWith(" (Do)"));
});

test("합치기: 직접 고침류(직접 고침·옛 앱 기본 「작성본 저장」)만 — 시작·채우기·되돌림·AI·코멘트 반영은 늘 새 행", () => {
  assert.deepEqual([...DRAFT_EDIT_MERGEABLE], ["직접 고침", "작성본 저장"]);
  assert.equal(DRAFT_EDIT_MERGE_MINUTES, 10);
  assert.equal(draftEditMergeable(DRAFT_SOURCES.edit), true);
  assert.equal(draftEditMergeable(DRAFT_EDIT_DEFAULTS.update), true);
  for (const s of [DRAFT_SOURCES.ai, DRAFT_SOURCES.comment, DRAFT_EDIT_DEFAULTS.insert, draftSaveNote("edit", true), draftFillNote("a.hwp", "Do"), blockRestoreNote({ kind: "draft", id: 1, at: "2026-11-26T05:05:00Z", summary: "직접 고침" }, "after", ["[Do] 추진내용"]), null, ""])
    assert.equal(draftEditMergeable(s), false, String(s));
});

test("합치는 요약 목록·기본 요약·10분이 트리거(마이그레이션)와 같은 글", () => {
  const list = DRAFT_EDIT_MERGEABLE.map((s) => `'${s}'`).join(", ");
  assert.ok(MIGRATION.includes(`v_mergeable constant text[] := array[${list}];`), "v_mergeable 목록");
  assert.ok(MIGRATION.includes(`'${DRAFT_EDIT_DEFAULTS.insert}'`) && MIGRATION.includes(`'${DRAFT_EDIT_DEFAULTS.update}'`), "기본 요약");
  assert.ok(MIGRATION.includes(`interval '${DRAFT_EDIT_MERGE_MINUTES} minutes'`), "합치는 시간");
  assert.ok(MIGRATION.includes(`char_length(edit_note) <= ${EDIT_NOTE_MAX}`), "요약 길이 상한");
});

test("구역 되살리기 요약: 「되돌림: <서울 시각> <원래 요약> 전|후(기록 #id | 이력 #id) — <구역>」, 원래 요약 60자·전체 500자 안, 합치지 않음", () => {
  const at = "2026-11-26T05:05:00Z";
  assert.equal(
    blockRestoreNote({ kind: "draft", id: 12, at, summary: "작성본 채우기: a.hwp ([Do] 추진내용)" }, "before", ["[Do] 추진내용", "▣ 월별 실적(3월·4월)"]),
    "되돌림: 2026-11-26 14:05 작성본 채우기: a.hwp ([Do] 추진내용) 전(기록 #12) — [Do] 추진내용·▣ 월별 실적(3월·4월)",
  );
  assert.equal(blockRestoreNote({ kind: "ledger", id: 315, at, summary: "11월 작성본 확정(부서)" }, "after", ["추진성과"]), "되돌림: 2026-11-26 14:05 11월 작성본 확정(부서) 후(이력 #315) — 추진성과");
  assert.equal(blockRestoreNote({ kind: "ledger", id: 3, at, summary: null }, "after", ["추진성과"]), "되돌림: 2026-11-26 14:05 수정 후(이력 #3) — 추진성과", "요약 없는 옛 이력");
  const long = blockRestoreNote({ kind: "draft", id: 1, at, summary: "가".repeat(200) }, "after", ["[Do] 추진내용"]);
  assert.ok(long.includes(`${"가".repeat(59)}… 후(기록 #1)`), "원래 요약은 60자로 자름");
  const huge = blockRestoreNote({ kind: "draft", id: 1, at, summary: "가" }, "after", Array.from({ length: 80 }, (_, i) => `구역 ${i}`));
  assert.ok(huge.length <= EDIT_NOTE_MAX && huge.endsWith("…"));
  for (const s of [long, huge]) {
    assert.ok(s.startsWith(`${DRAFT_RESTORE_PREFIX} `));
    assert.equal(draftEditMergeable(s), false);
  }
});
