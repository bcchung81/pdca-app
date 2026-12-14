// 과제별 초안 행(card_report_drafts) 저장 — 버전 확인(낙관적 잠금, 2026-10-10 개선 계획 P0-2).
// AI 집필·구성안은 몇 분씩 걸려, 예전처럼 upsert로 덮으면 그 사이 사람이 「직접 고치기」·구성안 편집으로 고친 것을 지웠음.
// 시작할 때 읽은 updated_at(행이 없었으면 null)이 그대로일 때만 저장하고, 바뀌었으면 덮지 않고 conflict — 블록 고치기·직접 고치기와 같은 규칙.
// 클라이언트를 인자로 받는 얇은 함수(서버 액션·연기 시험 공용, 시험은 가짜 클라이언트). 지표 단위 부분(eval_unit_report_parts, R5b)도 같은 규칙(saveUnitPartRow).

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalJson } from "../cards/fixed.ts";
import type { LooseJson } from "../loose-json.ts";
import { DRAFT_SAVE_HEADER, type DraftSaveKind } from "./draft-versions.ts";
import { FINAL_DRAFT_LOCKED_MSG, isFinalLockError } from "./final-rules.ts";

export const DRAFT_CONFLICT_MSG = "AI가 쓰는 동안 이 과제의 초안(구성안)이 바뀌었습니다 — 새 결과는 저장하지 않았습니다. 화면을 새로 고친 뒤 다시 만들어 주세요.";

export type DraftSaveResult = { ok: true; version: string } | { ok: false; conflict: true; message: string } | { ok: false; conflict: false; message: string };

/**
 * key 행에 row를 씀. base = 시작할 때 읽은 updated_at(없던 행이면 null). base가 있으면 updated_at 조건 update(0행이면 conflict),
 * null이면 insert(유일 위반 23505면 그 사이 누가 먼저 만든 것 — conflict). 성공하면 새 updated_at(다음 저장의 base).
 * kind = 판 기록의 저장 종류(머리글 x-draft-save — lib/reports/draft-versions.ts, 판 되돌리기만 restore). 없으면 머리글 없음
 */
export function saveDraftRow(db: SupabaseClient, key: { cardId: string; year: number }, row: Record<string, unknown>, base: string | null, kind?: DraftSaveKind): Promise<DraftSaveResult> {
  return saveVersionedRow(db, "card_report_drafts", { card_id: key.cardId, year: key.year }, row, base, DRAFT_CONFLICT_MSG, kind);
}

/** 지표 초안이 0행(그사이 바뀜 또는 확정 — 확정 중 쓰기는 정책이 0행으로 막음, 20261123120000)·먼저 넣은 행이 있을 때 */
export const UNIT_DRAFT_CONFLICT_MSG = "AI가 쓰는 동안 이 지표의 초안(구성안)이 바뀌었거나 확정되었습니다 — 새 결과는 저장하지 않았습니다. 화면을 새로 고친 뒤 다시 만들어 주세요.";

/** 평가구분 지표 초안 행(eval_unit_drafts — 키 = 지표·연도, 카드 초안과 같은 열) 저장: saveDraftRow와 같은 버전 조건·판 기록 머리글. 확정 칸은 보내지 않음(rpc eval_unit_confirm만) */
export function saveUnitDraftRow(db: SupabaseClient, key: { evalUnitId: string; year: number }, row: Record<string, unknown>, base: string | null, kind?: DraftSaveKind): Promise<DraftSaveResult> {
  return saveVersionedRow(db, "eval_unit_drafts", { eval_unit_id: key.evalUnitId, year: key.year }, row, base, UNIT_DRAFT_CONFLICT_MSG, kind);
}

export const UNIT_PART_CONFLICT_MSG = "그사이 이 부분이 다른 곳(다른 창·다른 사람)에서 바뀌었습니다 — 저장하지 않았습니다. 화면을 새로 고친 뒤 다시 해 주세요.";

/** 지표 단위 부분 행(eval_unit_report_parts — R5b, 설계 §3.3) 저장: saveDraftRow와 같은 버전 조건(키 = 평가단위·연도·부분) */
export function saveUnitPartRow(db: SupabaseClient, key: { evalUnitId: string; year: number; part: string }, row: Record<string, unknown>, base: string | null): Promise<DraftSaveResult> {
  return saveVersionedRow(db, "eval_unit_report_parts", { eval_unit_id: key.evalUnitId, year: key.year, part: key.part }, row, base, UNIT_PART_CONFLICT_MSG);
}

/** 구성안 쪽 칸(card_report_drafts·eval_unit_drafts 같은 이름) — 내용·상태·AI가 만든 때·승인. 구성안만 쓰는 저장의 충돌 판정에 씀(saveOutlineSide) */
export const OUTLINE_SIDE_COLS = "outline, outline_status, outline_at, outline_approved_at, outline_approved_by";

/** 구성안 쪽 지문(16자) — 행이 없거나 구성안 칸이 비면 빈 칸의 지문. jsonb 키 순서와 무관(canonicalJson) */
export function outlineSideKey(row: Record<string, unknown> | null | undefined): string {
  const side = OUTLINE_SIDE_COLS.split(", ").map((k) => (row?.[k] ?? null) as LooseJson);
  return createHash("sha256").update(canonicalJson(side), "utf8").digest("hex").slice(0, 16);
}

/**
 * 구성안만 쓰는 저장(AI 구성안·절 다시 짜기·여러 안 고르기 — 2026-12-10 X-03): 행 버전(base) 조건으로 쓰고, 0행(그사이 행이 바뀜)이면 지금 행의 구성안 쪽 지문이
 * 시작 때(side)와 같을 때만 — 본문(spec·직접 고침·블록 고치기·BP)만 바뀜 — 지금 버전 조건으로 한 번 더 씀. 구성안 쪽이 바뀌었으면(사람 고침·승인·판 되돌리기·다른 AI 구성안) conflict 그대로.
 * row는 구성안 칸만 담아야 함(본문을 덮지 않게). 다시 읽고 쓰는 사이에 또 저장이 끼면 conflict(보수적 — 잃는 것 없음)
 */
export async function saveOutlineSide(db: SupabaseClient, key: { cardId: string; year: number } | { evalUnitId: string; year: number }, row: Record<string, unknown>, base: string | null, side: string): Promise<DraftSaveResult> {
  const t: { table: string; key: Record<string, string | number>; msg: string } = "cardId" in key ? { table: "card_report_drafts", key: { card_id: key.cardId, year: key.year }, msg: DRAFT_CONFLICT_MSG } : { table: "eval_unit_drafts", key: { eval_unit_id: key.evalUnitId, year: key.year }, msg: UNIT_DRAFT_CONFLICT_MSG };
  const first = await saveVersionedRow(db, t.table, t.key, row, base, t.msg);
  if (first.ok || !first.conflict) return first;
  let q = db.from(t.table).select(`updated_at, ${OUTLINE_SIDE_COLS}`);
  for (const [k, v] of Object.entries(t.key)) q = q.eq(k, v);
  const { data, error } = await q.maybeSingle();
  if (error || !data || outlineSideKey(data) !== side) return first;
  return saveVersionedRow(db, t.table, t.key, row, String(data.updated_at), t.msg);
}

/**
 * 버전 조건 저장(표·키 열을 받음): 키 열 + updated_at 조건 update, 처음이면 키를 넣어 insert.
 * DB가 활성 최종본으로 거절하면(서버 확인 뒤 최종본이 올라간 경합 — guard_card_report_draft) 그 문구로 conflict(덮지 않음·다시 하지 않음, 부르는 쪽이 글을 그대로 보임)
 */
async function saveVersionedRow(db: SupabaseClient, table: string, key: Record<string, string | number>, row: Record<string, unknown>, base: string | null, conflictMsg: string, kind?: DraftSaveKind): Promise<DraftSaveResult> {
  if (base) {
    let q = db.from(table).update(row);
    for (const [k, v] of Object.entries(key)) q = q.eq(k, v);
    if (kind) q = q.setHeader(DRAFT_SAVE_HEADER, kind);
    const { data, error } = await q.eq("updated_at", base).select("updated_at");
    if (isFinalLockError(error?.message)) return { ok: false, conflict: true, message: FINAL_DRAFT_LOCKED_MSG };
    if (error) return { ok: false, conflict: false, message: error.message };
    if (!data?.length) return { ok: false, conflict: true, message: conflictMsg };
    return { ok: true, version: String(data[0].updated_at) };
  }
  const { data, error } = await db.from(table).insert({ ...row, ...key }).select("updated_at");
  if (error?.code === "23505") return { ok: false, conflict: true, message: conflictMsg };
  if (isFinalLockError(error?.message)) return { ok: false, conflict: true, message: FINAL_DRAFT_LOCKED_MSG };
  if (error || !data?.length) return { ok: false, conflict: false, message: error?.message ?? "저장 결과가 없습니다" };
  return { ok: true, version: String(data[0].updated_at) };
}
