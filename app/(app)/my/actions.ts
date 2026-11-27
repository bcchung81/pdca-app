"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "../../../lib/auth/dal.ts";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../lib/auth/preview.ts";
import { mergeIntoLedger } from "../../../lib/cards/confirm.ts";
import type { CurrentUser } from "../../../lib/auth/dal.ts";
import { BOX_ID_MAX, PICK_BOXES_MAX, RESTORE_STOP_MESSAGE, planBlockRestore, touchedBlocks } from "../../../lib/cards/blocks.ts";
import { blockRestoreNote, draftSaveNote, draftSourceOf } from "../../../lib/cards/draft-edits.ts";
import { checkEditable, recomputeDerived } from "../../../lib/cards/edit.ts";
import { canonicalJson } from "../../../lib/cards/fixed.ts";
import { signedImageUrls } from "../../../lib/cards/queries.ts";
import { renderCard } from "../../../lib/cards/render.ts";
import { ALL_BLOCK_KEYS, type BlockKey } from "../../../lib/cards/hwp/sync.ts";
import { REVERT_SIDES, SYNC_PREFIX, kstStamp } from "../../../lib/cards/revert.ts";
import { latestVersion, openVersion, withFixedFrom } from "../../../lib/cards/versions.ts";
import { currentPeriod } from "../../../lib/cards/view.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import type { LooseJson } from "../../../lib/loose-json.ts";
import type { RestoreExpect, RestorePick, RestorePreview, RestoreResult, RestoreSource, RestoreStop, RestoreTarget } from "../../../lib/cards/restore-types.ts";
import type { SaveState } from "../cards/actions";

/**
 * 작성본 저장(부서 담당자 자동 저장·지금 저장). 원장은 그대로 두고 열린 작성본(card_versions)에 씁니다.
 * 새로 시작할 때는 편집을 시작한 원장(base)을 함께 남겨, 확정 때 부서가 바꾼 구역만 원장에 반영하게 합니다.
 * 권한은 RLS(자기 부서 카드)와 트리거(제출 잠금·고정 영역)가 판정합니다.
 * 요약(edit_note — 작성본 기록 card_version_edits)은 편집기가 보낸 출처 힌트(payload.source)를 허용 목록으로만 읽음(lib/cards/draft-edits.ts — 모르는 값은 직접 고침).
 */
export async function saveDraft(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const me = await requireUser("/my");
  if (await previewWriteBlocked()) return { status: "error", message: PREVIEW_WRITE_MSG };
  const uid = String(formData.get("uid") ?? "");
  const raw = String(formData.get("payload") ?? "");
  if (!raw || raw.length > 1_600_000) return { status: "error", message: "보낼 내용이 없거나 너무 큽니다." };
  let payload: { data?: Record<string, unknown>; base?: Record<string, unknown>; versionId?: unknown; rev?: unknown; source?: unknown };
  try {
    payload = JSON.parse(raw);
  } catch {
    return { status: "error", message: "내용을 읽지 못했습니다." };
  }
  if (!payload.data || typeof payload.data !== "object") return { status: "error", message: "카드 내용이 없습니다." };
  const source = draftSourceOf(payload.source);
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, data, team_id, fixed_locked_at").eq("uid", uid).maybeSingle();
  if (!card) return { status: "error", message: "카드를 찾을 수 없습니다." };
  if (me.role === "dept_user" && (me.team?.id ?? -1) !== card.team_id) return { status: "error", message: "자기 부서 과제만 작성할 수 있습니다." };
  // 고정 영역이 확정된 카드는 그 영역을 원장 값으로 맞춤(트리거도 같은 일을 함)
  let after = recomputeDerived(payload.data);
  if (card.fixed_locked_at) after = withFixedFrom(after, card.data);
  const problem = checkEditable(card.data, after);
  if (problem) return { status: "error", message: problem };
  try {
    renderCard(after);
  } catch {
    return { status: "error", message: "원본 양식으로 그리지 못했습니다. 입력을 확인해 주세요." };
  }

  const open = await openVersion(supabase, card.id);
  const now = new Date().toISOString();
  if (open?.status === "submitted") return { status: "error", message: "제출한 작성본입니다. 고치려면 먼저 「제출 취소」를 눌러 주세요." };
  // 편집기가 불러온 작성본과 지금 열린 작성본이 다르면(그사이 확정·교체) 오래된 내용으로 덮지 않게 거절
  const expected = typeof payload.versionId === "number" ? payload.versionId : null;
  if ((open?.id ?? null) !== expected) return { status: "error", message: "작성본이 다른 곳에서 바뀌었습니다(확정·제출 등). 화면을 새로 고친 뒤 다시 고쳐 주세요." };
  if (open) {
    // 같은 작성본을 다른 사람·다른 창이 먼저 저장했으면 거절(개정 번호)
    const rev = typeof payload.rev === "number" ? payload.rev : open.rev;
    if (rev !== open.rev) return { status: "error", message: "다른 사람(또는 다른 창)이 이 작성본을 먼저 고쳤습니다. 화면을 새로 고친 뒤 다시 고쳐 주세요." };
    if (canonicalJson(open.data) === canonicalJson(after)) return { status: "ok", message: "저장됨", at: now, versionId: open.id, rev: open.rev };
    const { data, error } = await supabase.from("card_versions").update({ data: after, rev: open.rev + 1, edit_note: draftSaveNote(source, false) }).eq("id", open.id).eq("status", "draft").eq("rev", open.rev).select("id, rev");
    if (error || !data?.length) return { status: "error", message: "저장하지 못했습니다(다른 곳에서 먼저 고쳤거나 자기 부서 카드가 아닙니다)." };
    revalidatePath("/my");
    return { status: "ok", message: "저장됨", at: now, versionId: open.id, rev: data[0].rev as number };
  }
  if (canonicalJson(card.data) === canonicalJson(after)) return { status: "ok", message: "바뀐 내용 없음", at: now };
  // 작성본을 시작한 원장(base): 편집기가 불러온 원장. 잠긴 고정 영역은 원장 값으로
  let base = payload.base && typeof payload.base === "object" && !checkEditable(card.data, payload.base) ? payload.base : card.data;
  if (card.fixed_locked_at) base = withFixedFrom(base, card.data);
  const period = currentPeriod();
  const latest = await latestVersion(supabase, card.id, period);
  const { data: inserted, error } = await supabase
    .from("card_versions")
    .insert({ card_id: card.id, period, version: (latest?.version ?? 0) + 1, status: "draft", data: after, base, created_by: me.id, edit_note: draftSaveNote(source, true) })
    .select("id")
    .single();
  if (error || !inserted) {
    console.error("saveDraft insert", error?.message);
    return { status: "error", message: "저장하지 못했습니다(자기 부서 카드만 작성할 수 있습니다)." };
  }
  revalidatePath("/my");
  return { status: "ok", message: "저장됨", at: now, versionId: inserted.id, rev: 0 };
}

/**
 * 작성본 확정(원장 반영) — 부서 담당자(2026-10-27 사용자 결정: 성과관리팀 제출·확정 단계 없이 부서가 바로 반영, 성과관리팀은 원장 이력에서 보고 필요하면 원장을 고침).
 * 병합은 성과관리팀 확정과 같은 규칙(lib/cards/confirm.ts — 부서가 바꾼 구역만, 잠긴 고정 영역은 원장 값, 개정 번호 조건 쓰기, 이력, 매칭 작업).
 * 순서는 원장 먼저 → 작성본 「확정」: 부서는 확정한 작성본을 되돌릴 권한이 없어(RLS) 「작성본 선점 → 실패하면 되돌림」을 못 씀.
 * 원장을 쓴 뒤 작성본 확정이 실패해도(그사이 다른 창이 작성본을 고침) 원장은 그대로이고, 다시 확정하면 같은 구역을 다시 반영할 뿐(병합은 같은 결과).
 */
export async function confirmMyDraft(uid: string): Promise<{ ok: boolean; message?: string }> {
  const me = await requireUser("/my");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (me.role !== "dept_user") return { ok: false, message: "부서 담당자의 작성본 확정입니다 — 성과관리팀·관리자는 과제 원장에서 바로 고칩니다." };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const open = await openVersion(supabase, card.id);
  if (open?.status === "submitted") return { ok: false, message: "제출한 작성본입니다 — 「제출 취소」를 누른 뒤 확정해 주세요." };
  if (!open) return { ok: false, message: "확정할 작성본이 없습니다. 카드에서 실적을 먼저 고쳐 주세요." };
  const month = `${Number(open.period.slice(5))}월`;
  const res = await mergeIntoLedger(supabase, { id: me.id, staff: false }, card.id, { data: open.data, base: open.base }, `${month} 작성본 확정(부서)`);
  if (!res.ok) return { ok: false, message: res.message };
  // 작성본을 확정으로(확정자 = 본인 — DB 트리거 guard_card_version이 작성 중·본인만 허용). 병합한 내용 그대로일 때만(개정 번호)
  const { data: done, error } = await supabase
    .from("card_versions")
    .update({ status: "confirmed", confirmed_by: me.id, confirmed_at: new Date().toISOString() })
    .eq("id", open.id)
    .eq("status", "draft")
    .eq("rev", open.rev)
    .select("id");
  revalidatePath("/my");
  revalidatePath("/cards");
  revalidatePath("/inspections");
  if (error || !done?.length) {
    console.error("confirmMyDraft version", error?.message ?? "0 rows");
    return { ok: false, message: "원장에는 반영했지만 작성본을 확정으로 바꾸지 못했습니다(그사이 작성본이 바뀜). 화면을 새로 고친 뒤 다시 확정해 주세요." };
  }
  const overlap = res.conflicts.length ? ` 원장에서도 따로 바뀐 구역(${res.conflicts.join("·")})은 작성본 내용으로 바뀌었습니다.` : "";
  return { ok: true, message: `${month} 작성본을 확정해 원장에 반영했습니다.${overlap} 성과관리팀은 수정 이력에서 봅니다.` };
}

/** 남은 제출 작성본의 제출 취소(2026-10-27부터 부서는 제출하지 않고 확정 — confirmMyDraft. 예전 「제출」은 받지 않음) */
export async function setDraftStatus(uid: string, op: "withdraw"): Promise<{ ok: boolean; message?: string }> {
  await requireUser("/my");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (op !== "withdraw") return { ok: false, message: "제출 단계는 없어졌습니다 — 「확정(원장 반영)」을 눌러 주세요." };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const open = await openVersion(supabase, card.id);
  if (!open || open.status !== "submitted") return { ok: false, message: "제출한 작성본이 없습니다." };
  const { data, error } = await supabase.from("card_versions").update({ status: "draft", submitted_at: null }).eq("id", open.id).eq("status", "submitted").select("id");
  if (error || !data?.length) return { ok: false, message: "제출을 취소하지 못했습니다." };
  revalidatePath("/my");
  revalidatePath("/cards");
  return { ok: true };
}

/** 받은 월간 점검 결과 확인(부서 담당자) */
export async function acknowledgeInspection(id: number): Promise<{ ok: boolean; message?: string }> {
  await requireUser("/my/inspections");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const supabase = await createClient();
  const { data, error } = await supabase.from("inspections").update({ status: "acknowledged" }).eq("id", id).eq("status", "sent").select("id");
  if (error || !data?.length) return { ok: false, message: "확인 처리하지 못했습니다(자기 부서 과제의 보낸 점검만 확인할 수 있습니다)." };
  revalidatePath("/my/inspections");
  return { ok: true };
}

/** 낡음(미리보기를 본 뒤 작성본·원장이 바뀜) — 화면은 미리보기를 다시 부름 */
const STALE_RESTORE = "그사이 작성본(또는 원장)이 바뀌었습니다. 구역을 새로 불러왔으니 확인한 뒤 다시 되살려 주세요.";
const RESTORE_KINDS: readonly RestoreSource["kind"][] = ["draft", "ledger"];

type RestoreStopResult = { ok: false; code: RestoreStop; message: string };
const restoreStop = (code: RestoreStop, message = RESTORE_STOP_MESSAGE[code]): RestoreStopResult => ({ ok: false, code, message });

/** 출처 한 행(작성본 기록·원장 이력 공통 칸) */
interface RestoreRow {
  id: number;
  edited_at: string;
  summary: string | null;
  before: LooseJson;
  after: LooseJson;
}

/**
 * 구역 되살리기 두 액션의 공통 판정(.team/XHIST-plan.md §4-2 순서 2~7): 출처 검사 → 카드(RLS) → 부서 담당자·자기 팀 → 열린 작성본(제출이면 막음, 작성 중이면 그 작성본, 없으면 새 작성본 — 기준 내용은 지금 원장)
 * → 출처 행(이 카드의 것만) → 그 시점 뒤 한글 현행화(원장 이력 「현행화:」)가 있으면 막음.
 * 출처가 원장 이력이면 이력 순서(id)로 「뒤」를 보고(before면 그 행 자신 포함 — revert.ts planRevert와 같음), 작성본 기록이면 그 내용의 시각 기준
 * (after = 그 기록 시각, before = 같은 작성본의 앞 기록 시각 — 합친 행의 before는 묶음 시작 전 내용이라).
 */
async function restoreContext(uid: string, source: RestoreSource, me: CurrentUser) {
  if (!source || typeof source !== "object" || !RESTORE_KINDS.includes(source.kind) || !REVERT_SIDES.includes(source.side) || !Number.isSafeInteger(source.id)) return restoreStop("invalid", "되살릴 시점을 다시 골라 주세요.");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, data, data_rev, team_id, fixed_locked_at, status").eq("uid", String(uid)).maybeSingle();
  if (!card) return restoreStop("missing", "카드를 찾을 수 없습니다.");
  if (card.status !== "active") return restoreStop("retired");
  if (me.role !== "dept_user" || (me.team?.id ?? -1) !== card.team_id) return restoreStop("role");
  const open = await openVersion(supabase, card.id);
  if (open?.status === "submitted") return restoreStop("submitted");

  let row: (RestoreRow & { version_id?: number }) | null;
  if (source.kind === "draft") {
    ({ data: row } = await supabase.from("card_version_edits").select("id, version_id, edited_at, summary, before, after").eq("card_id", card.id).eq("id", source.id).maybeSingle());
  } else {
    ({ data: row } = await supabase.from("card_edits").select("id, edited_at, summary, before, after").eq("card_id", card.id).eq("id", source.id).maybeSingle());
  }
  if (!row) return restoreStop("missing");

  let syncs = supabase.from("card_edits").select("id", { count: "exact", head: true }).eq("card_id", card.id).like("summary", `${SYNC_PREFIX}%`);
  if (source.kind === "ledger") syncs = source.side === "before" ? syncs.gte("id", row.id) : syncs.gt("id", row.id);
  else {
    let since = row.edited_at;
    if (source.side === "before") {
      const { data: prev } = await supabase.from("card_version_edits").select("edited_at").eq("version_id", row.version_id!).lt("id", row.id).order("id", { ascending: false }).limit(1).maybeSingle();
      if (prev) since = prev.edited_at;
    }
    syncs = syncs.gt("edited_at", since);
  }
  const { count, error } = await syncs;
  if (error) {
    console.error("restoreContext sync", error.message);
    return restoreStop("missing", "수정 이력을 읽지 못했습니다. 다시 열어 주세요.");
  }
  if (count) return restoreStop("sync");

  const target: RestoreTarget = open ? "draft" : "new";
  return {
    ok: true as const,
    supabase,
    card,
    open,
    target,
    /** draft면 작성본 rev, new면 원장 data_rev */
    rev: open ? open.rev : (card.data_rev as number),
    row,
    plan: { point: row[source.side], touched: touchedBlocks(row.before, row.after), current: open ? open.data : card.data, ledger: { data: card.data, locked: Boolean(card.fixed_locked_at) } },
  };
}

/** 서버가 받는 고른 것: 모양이 틀리면 null, 구역은 아는 키만(월별은 상자로만), 상자 열쇠는 개수·길이 상한 */
function cleanPick(pick: unknown): RestorePick | null {
  if (!pick || typeof pick !== "object") return null;
  const { blocks, boxes } = pick as { blocks?: unknown; boxes?: unknown };
  if (!Array.isArray(blocks) || !Array.isArray(boxes) || blocks.length > ALL_BLOCK_KEYS.size || boxes.length > PICK_BOXES_MAX) return null;
  return {
    blocks: [...new Set(blocks.filter((k): k is BlockKey => typeof k === "string" && k !== "monthly" && ALL_BLOCK_KEYS.has(k)))],
    boxes: [...new Set(boxes.filter((b): b is string => typeof b === "string" && b.length > 0 && b.length <= BOX_ID_MAX))],
  };
}

const monthOf = (period: string) => `${Number(period.slice(5))}월`;

/**
 * 구역 되살리기 미리보기(읽기만) — 출처(작성본 기록·원장 이력 한 행의 전/직후)와 지금(작성 중 작성본, 없으면 원장)이 다른 구역 목록.
 * 판정은 restoreContext + lib/cards/blocks.ts planBlockRestore. expect(대상·개정 번호)를 돌려주고 실행 때 대조함.
 * 계약 lib/cards/restore-types.ts · 계획 .team/XHIST-plan.md §4-2.
 */
export async function previewCardRestore(uid: string, source: RestoreSource): Promise<RestorePreview> {
  const me = await requireUser("/my");
  const ctx = await restoreContext(uid, source, me);
  if (!ctx.ok) return ctx;
  const plan = planBlockRestore(ctx.plan);
  if (!plan.ok) return { ok: false, code: plan.code, message: plan.reason };
  return {
    ok: true,
    expect: { target: ctx.target, rev: ctx.rev },
    at: kstStamp(ctx.row.edited_at),
    summary: String(ctx.row.summary ?? "").trim() || "수정",
    month: monthOf(ctx.open?.period ?? currentPeriod()),
    blocks: plan.blocks,
  };
}

/**
 * 구역 되살리기(쓰기) — 고른 구역·월별 상자만 그때 내용으로 부서 작성본에 넣음(작성 중이면 그 작성본, 없으면 base = 지금 원장인 새 작성본). 원장·이력(card_edits)에는 쓰지 않음.
 * 원장 반영은 기존 「확정(원장 반영)」(confirmMyDraft) — base가 지금 원장이라 되살린 구역이 확정 때 「바꾼 구역」으로 잡힘.
 * 쓰기 규칙은 saveDraft와 같음(자기 부서 카드·잠긴 고정 영역은 원장 값·checkEditable·원본 양식 그리기). 미리보기 때의 대상·개정 번호(expect)가 다르면 낡음(stale),
 * 작성본은 조건부 update(rev), 새 작성본은 넣기 직전 원장 개정 번호를 다시 확인. 되살린 일도 작성본 기록에 새 행(「되돌림: …」 — 합치지 않음)으로 남아 다시 되돌릴 수 있음.
 * 계약 lib/cards/restore-types.ts · 계획 .team/XHIST-plan.md §4-2.
 */
export async function restoreCardBlocks(uid: string, source: RestoreSource, pick: RestorePick, expect: RestoreExpect): Promise<RestoreResult> {
  const me = await requireUser("/my");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const chosen = cleanPick(pick);
  if (!chosen || !expect || typeof expect !== "object" || (expect.target !== "draft" && expect.target !== "new") || !Number.isSafeInteger(expect.rev)) return { ok: false, message: "되살릴 구역을 다시 골라 주세요." };
  if (!chosen.blocks.length && !chosen.boxes.length) return { ok: false, message: "되살릴 구역을 하나 이상 골라 주세요." };
  const ctx = await restoreContext(uid, source, me);
  if (!ctx.ok) return { ok: false, message: ctx.message };
  if (ctx.target !== expect.target || ctx.rev !== expect.rev) return { ok: false, message: STALE_RESTORE, stale: true };
  const plan = planBlockRestore({ ...ctx.plan, pick: chosen });
  if (!plan.ok) return { ok: false, message: plan.reason };
  if (!plan.data || !plan.applied?.length) return { ok: false, message: "되살릴 구역을 하나 이상 골라 주세요." };
  let html: string;
  try {
    html = renderCard(plan.data);
  } catch {
    return { ok: false, message: "그 내용을 원본 양식으로 그리지 못했습니다." };
  }
  const { supabase, card, open } = ctx;
  const note = blockRestoreNote({ kind: source.kind, id: ctx.row.id, at: ctx.row.edited_at, summary: ctx.row.summary }, source.side, plan.applied);
  const labels = plan.applied.join("·");
  let versionId: number;
  let rev: number;
  let month: string;
  if (open) {
    const { data: updated, error } = await supabase.from("card_versions").update({ data: plan.data, rev: open.rev + 1, edit_note: note }).eq("id", open.id).eq("status", "draft").eq("rev", open.rev).select("id, rev");
    if (error || !updated?.length) {
      console.error("restoreCardBlocks update", error?.message ?? "0 rows");
      return { ok: false, message: STALE_RESTORE, stale: true };
    }
    versionId = open.id;
    rev = updated[0].rev as number;
    month = monthOf(open.period);
  } else {
    // 새 작성본의 base = 미리보기 때의 원장(expect.rev) — 그사이 원장이 바뀌었으면 낡음
    const { data: fresh } = await supabase.from("cards").select("data_rev").eq("id", card.id).maybeSingle();
    if (!fresh || fresh.data_rev !== expect.rev) return { ok: false, message: STALE_RESTORE, stale: true };
    const period = currentPeriod();
    const latest = await latestVersion(supabase, card.id, period);
    const { data: inserted, error } = await supabase
      .from("card_versions")
      .insert({ card_id: card.id, period, version: (latest?.version ?? 0) + 1, status: "draft", data: plan.data, base: card.data, created_by: me.id, edit_note: note })
      .select("id, rev")
      .single();
    if (error || !inserted) {
      console.error("restoreCardBlocks insert", error?.message);
      // 카드마다 열린 작성본은 하나 — 그사이 다른 창이 작성본을 시작했으면 낡음
      return error?.code === "23505" ? { ok: false, message: STALE_RESTORE, stale: true } : { ok: false, message: "작성본을 만들지 못했습니다(자기 부서 카드만 작성할 수 있습니다)." };
    }
    versionId = inserted.id as number;
    rev = (inserted.rev as number | null) ?? 0;
    month = monthOf(period);
  }
  revalidatePath("/my");
  revalidatePath("/cards");
  // 되살린 내용에만 있는 그림(앞서 채운 한글 파일 그림 등)의 서명 주소 — 편집기가 처음 받은 주소에 더함
  const imageUrls = Object.fromEntries(await signedImageUrls(String(uid), html));
  const message = open
    ? `고른 구역(${labels})을 되살렸습니다. 되살린 일도 작성본 기록에 남습니다.`
    : `고른 구역(${labels})으로 ${month} 작성본을 시작했습니다. 확인한 뒤 「확정(원장 반영)」을 눌러 주세요.`;
  return { ok: true, message, data: plan.data, rev, versionId, started: !open, imageUrls };
}
