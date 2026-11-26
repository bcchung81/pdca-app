"use server";

import { revalidatePath } from "next/cache";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../../lib/auth/preview.ts";
import { requireEvalManager } from "../../../../lib/evals/access.ts";
import { EVAL_YEAR, evalKindOfUnit, isEvalKind } from "../../../../lib/evals/kinds.ts";
import { checkGuide, checkPages, mergeItemTitles } from "../../../../lib/evals/settings.ts";
import { createClient } from "../../../../lib/supabase/server.ts";

export type EvalFormState = { status: "idle" } | { status: "ok"; message: string } | { status: "error"; message: string };

const error = (message: string): EvalFormState => ({ status: "error", message });
const NO_WRITE = "이 평가구분의 설정은 평가담당·관리자만 고칠 수 있습니다.";
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

/**
 * 지표 설정 저장: 쪽수·지표 지침, 그리고 「평가내용 = 사업」인 지표의 평가내용별 사업명(item_notes).
 * 보내는 칸은 pages·guide·item_notes·updated_*뿐(DB 열 권한과 같음). 최종 판정은 RLS — 0행이면 실패로 다룸
 */
export async function saveUnitSettings(_prev: EvalFormState, formData: FormData): Promise<EvalFormState> {
  if (await previewWriteBlocked()) return error(PREVIEW_WRITE_MSG);
  const unitId = str(formData.get("unit"));
  const kind = evalKindOfUnit(unitId);
  if (!kind) return error("지표를 찾을 수 없습니다.");
  const me = await requireEvalManager(kind);
  if (!me) return error(NO_WRITE);

  const pages = checkPages(formData.get("pages"));
  if (!pages.ok) return error(pages.message);
  const guide = checkGuide(formData.get("guide"));
  if (!guide.ok) return error(guide.message);

  const supabase = await createClient();
  const { data: row, error: readErr } = await supabase.from("eval_unit_settings").select("evals, item_notes, meta").eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle();
  if (readErr || !row) return error("지표 설정을 찾을 수 없습니다.");

  const evalNos = (Array.isArray(row.evals) ? row.evals : []).map((e) => (e as { no?: unknown })?.no).filter((n): n is number => typeof n === "number");
  const isProject = (row.meta as { itemMode?: unknown } | null)?.itemMode === "project";
  let itemNotes = row.item_notes;
  if (isProject) {
    const titles: Record<string, string> = {};
    for (const no of evalNos) if (formData.has(`title_${no}`)) titles[String(no)] = str(formData.get(`title_${no}`));
    const merged = mergeItemTitles(row.item_notes, titles, evalNos);
    if (!merged.ok) return error(merged.message);
    itemNotes = merged.value;
  }

  const { data, error: updErr } = await supabase
    .from("eval_unit_settings")
    .update({ pages: pages.value, guide: guide.value, item_notes: itemNotes, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("eval_unit_id", unitId)
    .eq("year", EVAL_YEAR)
    .select("eval_unit_id");
  if (updErr || !data?.length) {
    console.error("saveUnitSettings", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error("저장하지 못했습니다.");
  }
  revalidatePath("/evals/settings");
  return { status: "ok", message: "저장했습니다." };
}

/** 지표 작성 지침만 저장(평가구분 탭 목록용 — 보내는 칸은 guide·updated_*뿐, 쪽수·사업명은 건드리지 않음) */
export async function saveUnitGuide(_prev: EvalFormState, formData: FormData): Promise<EvalFormState> {
  if (await previewWriteBlocked()) return error(PREVIEW_WRITE_MSG);
  const unitId = str(formData.get("unit"));
  const kind = evalKindOfUnit(unitId);
  if (!kind) return error("지표를 찾을 수 없습니다.");
  const me = await requireEvalManager(kind);
  if (!me) return error(NO_WRITE);

  const guide = checkGuide(formData.get("guide"));
  if (!guide.ok) return error(guide.message);
  const supabase = await createClient();
  const { data, error: updErr } = await supabase
    .from("eval_unit_settings")
    .update({ guide: guide.value, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("eval_unit_id", unitId)
    .eq("year", EVAL_YEAR)
    .select("eval_unit_id");
  if (updErr || !data?.length) {
    console.error("saveUnitGuide", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error("저장하지 못했습니다.");
  }
  revalidatePath("/evals/settings");
  return { status: "ok", message: "저장했습니다." };
}

/** 평가구분 공통 지침 저장(보내는 칸은 guide·updated_*뿐) */
export async function saveKindGuide(_prev: EvalFormState, formData: FormData): Promise<EvalFormState> {
  if (await previewWriteBlocked()) return error(PREVIEW_WRITE_MSG);
  const kind = str(formData.get("kind"));
  if (!isEvalKind(kind)) return error("평가구분을 찾을 수 없습니다.");
  const me = await requireEvalManager(kind);
  if (!me) return error(NO_WRITE);

  const guide = checkGuide(formData.get("guide"));
  if (!guide.ok) return error(guide.message);
  const supabase = await createClient();
  const { data, error: updErr } = await supabase
    .from("eval_kind_settings")
    .update({ guide: guide.value, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("kind", kind)
    .eq("year", EVAL_YEAR)
    .select("kind");
  if (updErr || !data?.length) {
    console.error("saveKindGuide", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error("저장하지 못했습니다.");
  }
  revalidatePath("/evals/settings");
  return { status: "ok", message: "저장했습니다." };
}
