"use server";

import { randomUUID } from "node:crypto";
import { parseAndStore } from "../../../lib/ai/attachments.ts";
import type { ParseOutcome } from "../../../lib/ai/material-text.ts";
import { requireUser } from "../../../lib/auth/dal.ts";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../lib/auth/preview.ts";
import { safeExt } from "../../../lib/reports/model.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { removeObjects } from "../../../lib/storage/remove.ts";
import { MATERIAL_MAX_BYTES, isMaterialPath, materialNameProblem } from "../../../lib/cards/limits.ts";
import { type DraftSourceRow, MATERIAL_LOCKED_MSG, lockedMaterialIds } from "../../../lib/cards/material-lock.ts";
import { joinNotices, sameFileNames, sameFileNotice, sizeNearNotice, sizeOverMessage, textsOf, uploadSize } from "../../../lib/cards/material-size.ts";
import { currentPeriod } from "../../../lib/cards/view.ts";
import { reportUnitOf } from "../../../lib/reports/mg-items.ts";
import { loadWho } from "../../../lib/users/who.ts";

// 카드 전용 자료(card-materials/{cards.uid}/…): 그 카드 안에서만 씀. 권한은 RLS(can_read_card·can_write_card)가 판정합니다.

export interface CardMaterial {
  id: string;
  fileName: string;
  mimeType: string | null;
  bytes: number | null;
  createdAt: string;
  /** 올린 사람 이름(읽을 수 없는 프로필은 「다른 사용자」, 기록 없음은 null) */
  uploadedBy: string | null;
  /** 지울 수 없는 까닭(확정된 보고서의 근거 자료) — 있으면 목록의 삭제 단추를 끔 */
  locked: string | null;
  url: string | null;
  /** AI가 읽었는지(참고자료 설계 1단계 — pending은 아직 안 읽음, 요청 때 서버가 읽음) */
  parseStatus: "pending" | "parsed" | "failed";
  /** 못 읽은 사유(parseStatus가 failed일 때) */
  parseError: string | null;
  /** 읽은 글 수(parsed일 때) */
  chars: number | null;
}

async function cardFor(uid: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("cards").select("id, uid, team_id, eval_unit_id, task_no").eq("uid", uid).maybeSingle();
  return { supabase, card: data };
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * 올릴 때 AI 요청 크기·같은 파일 검사(2026-11-27 — 평가구분 자료 sizeCheck와 같은 규칙, lib/cards/material-size.ts).
 * 어림 = 트랙 고정 몫 + 이 카드 전용 자료 + 이 카드 보고서(같은 평가단위·팀·올해) 추가자료의 편 글 — 사용자 권한(RLS)으로 읽음.
 * reject = 상한을 넘겨 저장하지 않을 까닭, notice = 80% 알림·같은 파일 알림. 못 읽은·보류 파일과 DB를 못 읽은 경우는 세지 않고 막지 않음(마지막 방어는 요청 때 checkBudget)
 */
async function uploadCheck(supabase: Supabase, card: { id: string; eval_unit_id: string; team_id: number | null; task_no: string }, id: string, parsed: ParseOutcome): Promise<{ reject?: string; notice?: string }> {
  if (!parsed.sha256) return {}; // 저장소에서 못 내려받음 — 읽은 것이 없어 셀 것도 없음
  const year = Number(currentPeriod().slice(0, 4));
  const [mine, report] = await Promise.all([
    supabase.from("card_materials").select("id, file_name, sha256, parsed_text").eq("card_id", card.id),
    card.team_id ? supabase.from("reports").select("id").eq("eval_unit_id", reportUnitOf(card)).eq("team_id", card.team_id).eq("year", year).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (mine.error) {
    console.error("finishCardMaterialUpload size", mine.error.message, "— 세지 못함, 막지 않음");
    return {};
  }
  const dup = sameFileNotice(sameFileNames(mine.data ?? [], parsed.sha256, id));
  if (parsed.status !== "parsed") return { notice: joinNotices([dup]) };
  const others = textsOf(mine.data ?? [], id);
  if (report.error) {
    console.error("finishCardMaterialUpload size", report.error.message, "— 세지 못함, 막지 않음");
    return { notice: joinNotices([dup]) };
  }
  if (report.data) {
    const { data: rm, error } = await supabase.from("report_materials").select("id, parsed_text").eq("report_id", report.data.id);
    if (error) {
      console.error("finishCardMaterialUpload size", error.message, "— 세지 못함, 막지 않음");
      return { notice: joinNotices([dup]) };
    }
    others.push(...textsOf(rm ?? [], ""));
  }
  const s = uploadSize(card.eval_unit_id, others, parsed.text);
  if (s.blocked) return { reject: sizeOverMessage(s, [card.task_no]) };
  return { notice: joinNotices([s.level === "near" ? sizeNearNotice(s, [card.task_no]) : null, dup]) };
}

/**
 * 이 카드에서 확정(제출·승인)한 보고서 초안·구성안이 근거로 쓴 자료 id — DB 정책 private.card_material_locked(20261104100000)와 같은 규칙.
 * 사용자 권한으로 읽음(지울 수 있는 사람은 그 카드 초안과 그 팀 보고서를 읽음). 못 읽어 놓쳐도 DB 정책이 지우기를 막음
 */
async function lockedIds(supabase: Supabase, cardId: string): Promise<Set<string>> {
  const { data: card } = await supabase.from("cards").select("eval_unit_id, task_no, team_id").eq("id", cardId).maybeSingle();
  if (!card?.team_id) return new Set();
  const [{ data: drafts }, { data: reports }] = await Promise.all([
    supabase.from("card_report_drafts").select("year, sources:spec->sources, outlineCard:outline->sources->card").eq("card_id", cardId),
    // 경평 보고서 지표(옮긴 카드는 옮긴 지표 — reportUnitOf, 2026-12-08)
    supabase.from("reports").select("year").eq("eval_unit_id", reportUnitOf(card)).eq("team_id", card.team_id).in("status", ["submitted", "approved"]),
  ]);
  return lockedMaterialIds((drafts ?? []) as DraftSourceRow[], new Set((reports ?? []).map((r) => Number(r.year))));
}

export async function listCardMaterials(uid: string): Promise<{ ok: boolean; items: CardMaterial[]; canEdit: boolean; message?: string }> {
  const me = await requireUser("/cards");
  const { supabase, card } = await cardFor(uid);
  if (!card) return { ok: false, items: [], canEdit: false, message: "카드를 찾을 수 없습니다." };
  const { data } = await supabase
    .from("card_materials")
    .select("id, file_name, mime_type, bytes, storage_path, created_at, uploaded_by, parse_status, parse_error, parsed_chars")
    .eq("card_id", card.id)
    .order("created_at", { ascending: false });
  const rows = data ?? [];
  const [{ data: signed }, who, locked] = await Promise.all([
    rows.length ? supabase.storage.from("card-materials").createSignedUrls(rows.map((r) => r.storage_path), 600) : Promise.resolve({ data: [] as Array<{ signedUrl: string }> }),
    loadWho(supabase, rows.map((r) => r.uploaded_by)),
    rows.length ? lockedIds(supabase, card.id) : Promise.resolve(new Set<string>()),
  ]);
  const canEdit = me.role !== "dept_user" || (me.team?.id ?? -1) === card.team_id;
  return {
    ok: true,
    canEdit,
    items: rows.map((r, i) => ({
      id: r.id,
      fileName: r.file_name,
      mimeType: r.mime_type,
      bytes: r.bytes,
      createdAt: r.created_at,
      uploadedBy: who(r.uploaded_by),
      locked: locked.has(String(r.id)) ? MATERIAL_LOCKED_MSG : null,
      url: signed?.[i]?.signedUrl ?? null,
      parseStatus: (r.parse_status ?? "pending") as "pending" | "parsed" | "failed",
      parseError: r.parse_error ?? null,
      chars: r.parsed_chars ?? null,
    })),
  };
}

export async function startCardMaterialUpload(uid: string, fileName: string, bytes: number): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  await requireUser("/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!fileName || bytes <= 0) return { ok: false, message: "파일을 골라 주세요." };
  const nameProblem = materialNameProblem(fileName);
  if (nameProblem) return { ok: false, message: nameProblem };
  if (bytes > MATERIAL_MAX_BYTES) return { ok: false, message: "파일은 50MB 이하만 올릴 수 있습니다." };
  const { supabase, card } = await cardFor(uid);
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const path = `${card.uid}/${randomUUID()}${safeExt(fileName)}`;
  const { data, error } = await supabase.storage.from("card-materials").createSignedUploadUrl(path);
  if (error || !data) return { ok: false, message: "올릴 수 없습니다(자기 부서 카드에만 올립니다)." };
  return { ok: true, path: data.path, token: data.token };
}

/**
 * 올린 파일을 목록에 등록. id = 새 자료 번호. 등록할 때 kordoc으로 한 번 읽어 전체 글을 함께 저장합니다(참고자료 설계 1단계 — AI 요청 때는 저장본만 씀).
 * 못 읽는 파일도 등록은 되고 parseError로 「AI가 못 읽음」 사유를 돌려줌. 이미지·스캔 PDF는 그림 설명으로 글을 만듦(4단계, API 경로에서만 — CLI로 돌면 보류).
 * 저장소에서 못 내려받거나 그림 설명을 못 만들면 읽기를 미뤄 두고(pending) 요청 때 다시 읽음.
 * 읽은 파일을 넣으면 이 과제의 AI 요청 어림이 상한을 넘으면 행·파일을 지우고 거절, 80%부터·같은 파일은 저장하고 notice로 알림(uploadCheck)
 */
export async function finishCardMaterialUpload(uid: string, path: string, fileName: string, mime: string, bytes: number): Promise<{ ok: boolean; message?: string; id?: string; parseError?: string; notice?: string }> {
  const me = await requireUser("/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const { supabase, card } = await cardFor(uid);
  if (!card || !isMaterialPath(card.uid, path)) return { ok: false, message: "경로가 올바르지 않습니다." };
  const name = fileName.slice(0, 300);
  // 등록을 먼저(storage_path unique) — 같은 경로로 다시 불러도 등록이 거절돼 파일을 다시 읽지(kordoc·AI 그림 설명) 않음. 읽은 글은 서버가 등록한 행에 채움(사용자는 그 칸을 못 씀)
  const { data, error } = await supabase
    .from("card_materials")
    .insert({ card_id: card.id, storage_path: path, file_name: name, mime_type: mime.slice(0, 200) || null, bytes, uploaded_by: me.id })
    .select("id")
    .single();
  if (error || !data) {
    console.error("finishCardMaterialUpload", error?.message);
    return { ok: false, message: "목록에 등록하지 못했습니다." };
  }
  // 그림 설명은 이 사용자의 호출 기록·그림 설명 한도 안에서(넘으면 보류). 읽은 글을 못 채우면 「아직 안 읽음」으로 남아 요청 때 다시 읽음
  const parsed = await parseAndStore(supabase, "card_materials", { id: String(data.id), storage_path: path, file_name: name }, card.id);
  const check = await uploadCheck(supabase, card, String(data.id), parsed);
  if (check.reject) {
    // 등록한 행·올린 파일을 지움(행을 못 지우면 파일은 남겨 둠 — 목록에 보이고 요청 때 checkBudget이 멈춤)
    const { error: delError } = await supabase.from("card_materials").delete().eq("id", data.id);
    if (delError) console.error("finishCardMaterialUpload size reject", delError.message);
    else await removeObjects(supabase, "card-materials", [path], "finishCardMaterialUpload");
    return { ok: false, message: check.reject };
  }
  // 실패와 보류(그림 설명은 API 경로에서만 — CLI로 돌면 나중에 읽음) 모두 사유를 돌려줘 「AI가 못 읽음」으로 보임
  return { ok: true, id: String(data.id), ...(parsed.status !== "parsed" && parsed.sha256 ? { parseError: parsed.error ?? "읽지 못했습니다" } : {}), ...(check.notice ? { notice: check.notice } : {}) };
}

export async function deleteCardMaterial(id: string): Promise<{ ok: boolean; message?: string }> {
  await requireUser("/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const supabase = await createClient();
  const { data: row } = await supabase.from("card_materials").select("id, card_id, storage_path").eq("id", id).maybeSingle();
  if (!row) return { ok: false, message: "자료를 찾을 수 없습니다." };
  // 확정된 보고서의 근거 자료는 누구도 못 지움(DB 정책 card_materials_delete도 같은 규칙으로 막음)
  if ((await lockedIds(supabase, row.card_id)).has(String(row.id))) return { ok: false, message: MATERIAL_LOCKED_MSG };
  const { data, error } = await supabase.from("card_materials").delete().eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, message: "지우지 못했습니다(자기 부서 카드만)." };
  // 행은 이미 지워짐 — 파일을 못 지우면 서버 로그만 남기고 결과는 그대로(남은 파일은 pnpm storage:prune-orphans)
  await removeObjects(supabase, "card-materials", [row.storage_path], "deleteCardMaterial");
  return { ok: true };
}
