import "server-only";

// 경평 초안 최종본 읽기(로그인 사용자 권한 — RLS card_report_finals_read: 성과관리팀·관리자·담당 부서·열람 전용, 설계 D3).
// 활성 판 = withdrawn_at is null(과제 × 연도 하나 — D10). 못 읽는 사람은 초안도 못 쓰므로 잠금 판정(finalActiveFor)도 이 권한으로 읽음.
// 표가 아직 없거나(마이그레이션 전) 읽기 오류면 최종본 없음으로 봄 — 최종본 없는 과제는 예전 동작 그대로(설계 §2 원칙)

import type { SupabaseClient } from "@supabase/supabase-js";
import { layoutImageKeys } from "../hwp/layout.ts";
import { FINAL_BUCKET } from "../storage/orphans.ts";
import type { FinalFormat, FinalLayout } from "./final/read.ts";
import { pendingConfirms } from "./final/text.ts";
import { type FinalSlot, readSlot } from "./final-slot.ts";
import { finalImageFolder } from "./final-rules.ts";

export { FINAL_DRAFT_LOCKED_MSG, FINAL_SUBMIT_LOCKED_MSG, isFinalLockError } from "./final-rules.ts";

/** 활성 판 한 행(글 대신 남은 【확인】 수) — layout은 opts.layout일 때만 */
export interface ActiveFinal {
  id: number;
  storage_path: string;
  file_name: string;
  format: FinalFormat;
  bytes: number | null;
  height_mm: number;
  slot: FinalSlot | null;
  /** 최종본 글에 남은 【확인: …】 수(D7) */
  pending: number;
  created_at: string;
  uploaded_by: string | null;
  layout?: FinalLayout;
}

/** 이력 한 행(내린 판 포함, 배치·글 없이) */
export interface FinalVersion {
  id: number;
  file_name: string;
  format: FinalFormat;
  bytes: number | null;
  height_mm: number;
  created_at: string;
  uploaded_by: string | null;
  withdrawn_at: string | null;
  withdrawn_by: string | null;
}

const ACTIVE_COLS = "id, storage_path, file_name, format, bytes, height_mm, slot, text, created_at, uploaded_by";

/** 활성 판(없거나 못 읽으면 null) */
export async function loadActiveFinal(supabase: SupabaseClient, cardId: string, year: number, opts: { layout?: boolean } = {}): Promise<ActiveFinal | null> {
  const { data, error } = await supabase.from("card_report_finals").select(opts.layout ? `${ACTIVE_COLS}, layout` : ACTIVE_COLS).eq("card_id", cardId).eq("year", year).is("withdrawn_at", null).maybeSingle();
  if (error) console.error("loadActiveFinal", error.message);
  if (!data) return null;
  const r = data as unknown as Record<string, unknown>;
  return {
    id: Number(r.id),
    storage_path: String(r.storage_path),
    file_name: String(r.file_name),
    format: r.format as FinalFormat,
    bytes: r.bytes == null ? null : Number(r.bytes),
    height_mm: Number(r.height_mm),
    slot: readSlot(r.slot),
    pending: pendingConfirms(String(r.text ?? "")),
    created_at: String(r.created_at),
    uploaded_by: (r.uploaded_by as string | null) ?? null,
    ...(opts.layout ? { layout: r.layout as FinalLayout } : {}),
  };
}

/** 이력(내린 판 포함, 최신순) */
export async function listFinals(supabase: SupabaseClient, cardId: string, year: number): Promise<FinalVersion[]> {
  const { data, error } = await supabase.from("card_report_finals").select("id, file_name, format, bytes, height_mm, created_at, uploaded_by, withdrawn_at, withdrawn_by").eq("card_id", cardId).eq("year", year).order("id", { ascending: false });
  if (error) console.error("listFinals", error.message);
  return ((data ?? []) as FinalVersion[]).map((r) => ({ ...r, id: Number(r.id), bytes: r.bytes == null ? null : Number(r.bytes), height_mm: Number(r.height_mm) }));
}

/** 활성 최종본이 있는가(초안 쓰기 잠금 — D2) */
export async function finalActiveFor(supabase: SupabaseClient, cardId: string, year: number): Promise<boolean> {
  const { data, error } = await supabase.from("card_report_finals").select("id").eq("card_id", cardId).eq("year", year).is("withdrawn_at", null).maybeSingle();
  if (error) console.error("finalActiveFor", error.message);
  return Boolean(data);
}

/** 배치 그림 서명 주소(한 번에 — 폴더 = 원본 경로에서 확장자 뺀 것). 못 만든 그림은 null */
export async function finalImageUrls(supabase: SupabaseClient, row: { storage_path: string; layout: FinalLayout }, ttlSec = 600): Promise<(key: string) => string | null> {
  const keys = layoutImageKeys(row.layout);
  if (!keys.length) return () => null;
  const folder = finalImageFolder(row.storage_path);
  const { data, error } = await supabase.storage.from(FINAL_BUCKET).createSignedUrls(keys.map((k) => `${folder}/${k}`), ttlSec);
  if (error) console.error("finalImageUrls", error.message);
  const url = new Map((data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path.slice(folder.length + 1), d.signedUrl] as const] : [])));
  return (key) => url.get(key) ?? null;
}
