// 카드 작성본 판 기록(card_version_edits — supabase/migrations/20261127100000_card_version_edits.sql)의 요약·출처(입출력 없는 순수 로직). 구역 되살리기 판정은 lib/cards/blocks.ts.
// 기록은 DB 트리거가 남기고, 앱은 작성본 data를 바꾸는 쓰기마다 요약(card_versions.edit_note)만 같이 싣습니다:
//   saveDraft(app/(app)/my/actions.ts) — 출처별 요약(직접 고침·AI 작성지원 제안 반영·카드 리뷰어 코멘트 반영, 처음 만들면 「작성본 시작(…)」)
//   applyImportToDraft(app/(app)/cards/import/actions.ts) — 「작성본 채우기: <파일> (<구역>)」
//   restoreCardBlocks(app/(app)/my/actions.ts — 구역 되살리기) — 「되돌림: <시각> <원래 요약> 전|후(기록 #id | 이력 #id) — <구역>」(blockRestoreNote)
// 합치는 요약(DRAFT_EDIT_MERGEABLE)은 트리거 함수 private.record_card_version_edit의 v_mergeable과 같은 목록이어야 합니다(draft-edits.test.ts가 대조).

import { type RevertSide, kstStamp } from "./revert.ts";

/** 저장 출처(편집기가 payload.source로 보냄) → 요약. 서버는 이 목록만 받고 모르는 값은 직접 고침 */
export const DRAFT_SOURCES = {
  edit: "직접 고침",
  ai: "AI 작성지원 제안 반영",
  comment: "카드 리뷰어 코멘트 반영",
} as const;
export type DraftSource = keyof typeof DRAFT_SOURCES;
const SOURCE_KEYS = Object.keys(DRAFT_SOURCES) as DraftSource[];

/** 요약을 안 실은 쓰기(옛 앱·스크립트)의 기본 요약 — 트리거와 같은 글 */
export const DRAFT_EDIT_DEFAULTS = { insert: "작성본 시작", update: "작성본 저장" } as const;
/** 같은 사람이 10분 안에 이어 저장하면 한 행으로 합치는 요약(직접 고침류). 채우기·되돌림·AI·코멘트 반영은 늘 새 행 */
export const DRAFT_EDIT_MERGEABLE: readonly string[] = [DRAFT_SOURCES.edit, DRAFT_EDIT_DEFAULTS.update];
export const DRAFT_EDIT_MERGE_MINUTES = 10;
export const DRAFT_FILL_PREFIX = "작성본 채우기:";
export const DRAFT_RESTORE_PREFIX = "되돌림:";
/** card_versions.edit_note 상한(DB check card_versions_edit_note_len와 같은 값) */
export const EDIT_NOTE_MAX = 500;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 편집기가 보낸 출처 힌트 → 허용 목록 안의 값(모르는 값·빈 값은 직접 고침) */
export function draftSourceOf(raw: unknown): DraftSource {
  return typeof raw === "string" && (SOURCE_KEYS as string[]).includes(raw) ? (raw as DraftSource) : "edit";
}

/** saveDraft의 요약: 열린 작성본을 고치면 출처 이름, 새로 만들면 「작성본 시작(출처)」(시작 행은 합치지 않음) */
export function draftSaveNote(source: DraftSource, starting: boolean): string {
  const label = DRAFT_SOURCES[source];
  return starting ? `${DRAFT_EDIT_DEFAULTS.insert}(${label})` : label;
}

/** 한글 파일로 작성본 채우기의 요약(현행화 이력 「현행화: <파일> (<구역>)」과 같은 꼴) */
export function draftFillNote(fileName: string, labels: string): string {
  return clip(`${DRAFT_FILL_PREFIX} ${clip(fileName, 120)} (${labels})`, EDIT_NOTE_MAX);
}

/** 트리거가 이 요약을 합치는가(같은 사람·같은 요약·10분 안일 때) */
export function draftEditMergeable(summary: string | null | undefined): boolean {
  return DRAFT_EDIT_MERGEABLE.includes(String(summary ?? "").trim());
}

/**
 * 구역 되살리기의 요약(작성본 기록 card_version_edits.summary): 「되돌림: 2026-11-26 14:05 작성본 채우기: a.hwp (…) 전(기록 #12) — [Do] 추진내용·▣ 월별 실적(3월)」.
 * 출처가 원장 이력이면 「이력 #id」. 원래 요약은 60자로 자르고 전체는 500자 안. 앞머리 「되돌림:」이라 트리거가 합치지 않음(늘 새 행)
 */
export function blockRestoreNote(pick: { kind: "draft" | "ledger"; id: number; at: string; summary: string | null }, side: RevertSide, applied: string[]): string {
  const summary = clip(String(pick.summary ?? "").trim() || "수정", 60);
  const where = `${pick.kind === "draft" ? "기록" : "이력"} #${pick.id}`;
  return clip(`${DRAFT_RESTORE_PREFIX} ${kstStamp(pick.at)} ${summary} ${side === "after" ? "후" : "전"}(${where}) — ${applied.join("·")}`, EDIT_NOTE_MAX);
}
