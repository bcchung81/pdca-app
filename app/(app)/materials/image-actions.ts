"use server";

import { revalidatePath } from "next/cache";
import { imageReadSegments, readTextHash } from "../../../lib/ai/image-reads.ts";
import type { MaterialTable } from "../../../lib/ai/material-text.ts";
import { requireUser } from "../../../lib/auth/dal.ts";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../lib/auth/preview.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { CHECK_REFUSED, IMAGE_EDIT_MAX, type ImageCheckAction, isImageCheckAction, isImageKey, isImageTable, isMaterialId } from "./image-model.ts";

// 그림 판독 사람 확인(2026-12-07 사용자 결정 1): 그림 한 장 단위로 「맞음」(confirm)·「고쳐서 저장」(edit)·「확인 취소」(clear).
// 저장은 rpc material_image_check(마이그레이션 20261207120000)만 — 권한(그 자료의 읽은 글을 고칠 수 있는 사람)·열쇠 확인·by·at은 DB가 정함.
// 확인한 글의 해시는 화면이 보낸 값을 믿지 않고 서버가 그 행의 지금 판독 글로 계산(readTextHash). 다시 읽어 글이 바뀌면 그 확인은 무효(validCheck).

/** 행에서 함께 읽는 소속 칸(바뀐 화면 다시 그리기용) */
const OWNER_COLS: Record<MaterialTable, string> = {
  card_materials: "parsed_text, card_id",
  report_materials: "parsed_text, report_id",
  eval_materials: "parsed_text, eval_unit_id",
};

type Row = { parsed_text: string | null; card_id?: string; report_id?: number; eval_unit_id?: string | null };

/** 확인이 숫자 근거를 바꾸므로(확인 전 → 근거) 그 자료를 쓰는 화면을 다시 그림 */
async function revalidateFor(supabase: Awaited<ReturnType<typeof createClient>>, table: MaterialTable, row: Row) {
  if (table === "card_materials" && row.card_id) {
    const { data: card } = await supabase.from("cards").select("uid").eq("id", row.card_id).maybeSingle();
    if (card?.uid) {
      revalidatePath(`/cards/${card.uid}`);
      revalidatePath(`/reports/cards/${card.uid}`);
    }
  } else if (table === "report_materials" && row.report_id != null) {
    revalidatePath(`/reports/${row.report_id}`);
    revalidatePath("/my/report");
  } else if (table === "eval_materials") {
    revalidatePath(row.eval_unit_id ? `/evals/${row.eval_unit_id}` : "/evals", row.eval_unit_id ? "page" : "layout");
  }
}

export async function checkImageRead(input: { table: string; id: string; key: string; action: ImageCheckAction; text?: string }): Promise<{ ok: boolean; message?: string }> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  await requireUser("/");
  const { table, id, key, action } = input ?? {};
  if (!isImageTable(table) || !isMaterialId(id) || !isImageKey(key) || !isImageCheckAction(action)) return { ok: false, message: "요청 값이 올바르지 않습니다." };
  const text = action === "edit" ? String(input.text ?? "").trim() : null;
  if (action === "edit" && (!text || text.length > IMAGE_EDIT_MAX)) return { ok: false, message: `고친 글은 1~${IMAGE_EDIT_MAX.toLocaleString("ko-KR")}자로 적어 주세요.` };
  const supabase = await createClient();
  const { data, error } = await supabase.from(table).select(OWNER_COLS[table]).eq("id", id).maybeSingle();
  const row = data as Row | null;
  if (error || !row) return { ok: false, message: "자료를 찾을 수 없습니다." };
  let hash: string | null = null;
  if (action !== "clear") {
    const seg = imageReadSegments(row.parsed_text ?? "").find((s) => s.key === key);
    if (!seg) return { ok: false, message: "이 그림의 판독 글을 찾을 수 없습니다 — 화면을 새로 고쳐 다시 확인해 주세요." };
    hash = readTextHash(seg.text);
  }
  const { data: done, error: rpcError } = await supabase.rpc("material_image_check", { p_table: table, p_id: id, p_key: key, p_action: action, p_text_hash: hash, p_text: text });
  if (rpcError) {
    console.error("checkImageRead", rpcError.code ?? "", rpcError.message);
    return { ok: false, message: "확인을 저장하지 못했습니다." };
  }
  if (done !== true) return { ok: false, message: CHECK_REFUSED };
  await revalidateFor(supabase, table, row);
  return { ok: true };
}
