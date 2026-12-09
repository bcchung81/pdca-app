"use server";

import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../../lib/auth/preview.ts";
import { GUIDE_CONFLICT_MSG, guideConflict } from "../../../../lib/evals/guide.ts";
import { requireEvalManager } from "../../../../lib/evals/access.ts";
import { EVAL_YEAR, evalKindOfUnit, isEvalKind } from "../../../../lib/evals/kinds.ts";
import { type EvalItemInput, checkEvalEdits, checkGuide, checkPageFormatForm, checkPages, mergeEvalItems, mergeItemTitles, mergeKindMeta } from "../../../../lib/evals/settings.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { revalidateEvalScreens } from "../revalidate.ts";

export type EvalFormState = { status: "idle" } | { status: "ok"; message: string } | { status: "error"; message: string };

const error = (message: string): EvalFormState => ({ status: "error", message });
const NO_WRITE = "이 평가구분의 설정은 평가담당·관리자만 고칠 수 있습니다.";
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

/**
 * 지표 설정 저장: 쪽수, 「평가내용 = 사업」인 지표의 평가내용별 사업명(item_notes), 평가내용별 대주제·착안사항·쪽(evals — 양식에 ev_pages_<번호> 칸이 있는 평가내용만,
 * 번호·제목·개수·나머지 칸은 그대로 — mergeEvalItems). 확정된 지표도 막지 않음(D6 — 「집필 뒤 재료가 바뀜」으로 알림).
 * 보내는 칸은 pages·item_notes·evals·updated_*뿐 — 지침(guide)은 saveUnitGuide만 씀(이 양식에 지침 칸이 없어 비워 덮어쓰지 않게). 최종 판정은 RLS — 0행이면 실패로 다룸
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

  const inputs: EvalItemInput[] = evalNos
    .filter((no) => formData.has(`ev_pages_${no}`))
    .map((no) => ({ no, pages: str(formData.get(`ev_pages_${no}`)), themes: formData.getAll(`ev_theme_${no}`).map(str), points: str(formData.get(`ev_points_${no}`)) }));
  let evals: unknown;
  if (inputs.length) {
    const edits = checkEvalEdits(inputs, evalNos);
    if (!edits.ok) return error(edits.message);
    const merged = mergeEvalItems(row.evals, edits.value);
    if (!merged.ok) return error(merged.message);
    evals = merged.value;
  }

  const { data, error: updErr } = await supabase
    .from("eval_unit_settings")
    .update({ pages: pages.value, item_notes: itemNotes, ...(evals !== undefined ? { evals } : {}), updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("eval_unit_id", unitId)
    .eq("year", EVAL_YEAR)
    .select("eval_unit_id");
  if (updErr || !data?.length) {
    console.error("saveUnitSettings", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error("저장하지 못했습니다.");
  }
  revalidateEvalScreens(unitId);
  return { status: "ok", message: "저장했습니다." };
}

/** 지표 작성 지침만 저장(평가구분 설정의 목록·작업대 지침 창 — 보내는 칸은 guide·updated_*뿐, 쪽수·사업명은 건드리지 않음) */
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
  const { data: cur, error: curErr } = await supabase.from("eval_unit_settings").select("guide, updated_at").eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle();
  if (curErr || !cur) return error("지표 설정을 찾을 수 없습니다.");
  if (guideConflict(str(formData.get("base")), cur.guide)) return error(GUIDE_CONFLICT_MSG);
  const { data, error: updErr } = await supabase
    .from("eval_unit_settings")
    .update({ guide: guide.value, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("eval_unit_id", unitId)
    .eq("year", EVAL_YEAR)
    .eq("updated_at", cur.updated_at)
    .select("eval_unit_id");
  if (updErr || !data?.length) {
    console.error("saveUnitGuide", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error(updErr ? "저장하지 못했습니다." : GUIDE_CONFLICT_MSG);
  }
  revalidateEvalScreens(unitId);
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
  const { data: cur, error: curErr } = await supabase.from("eval_kind_settings").select("guide, updated_at").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle();
  if (curErr || !cur) return error("평가구분 설정을 찾을 수 없습니다.");
  if (guideConflict(str(formData.get("base")), cur.guide)) return error(GUIDE_CONFLICT_MSG);
  const { data, error: updErr } = await supabase
    .from("eval_kind_settings")
    .update({ guide: guide.value, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("kind", kind)
    .eq("year", EVAL_YEAR)
    .eq("updated_at", cur.updated_at)
    .select("kind");
  if (updErr || !data?.length) {
    console.error("saveKindGuide", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error(updErr ? "저장하지 못했습니다." : GUIDE_CONFLICT_MSG);
  }
  revalidateEvalScreens(null);
  return { status: "ok", message: "저장했습니다." };
}

/** 평가구분 판형 저장(page_format 통째 — 빈 칸은 열쇠 없음, 다 비우면 {} = 지금 판면 그대로). 보내는 칸은 page_format·updated_*뿐 */
export async function saveKindPageFormat(_prev: EvalFormState, formData: FormData): Promise<EvalFormState> {
  if (await previewWriteBlocked()) return error(PREVIEW_WRITE_MSG);
  const kind = str(formData.get("kind"));
  if (!isEvalKind(kind)) return error("평가구분을 찾을 수 없습니다.");
  const me = await requireEvalManager(kind);
  if (!me) return error(NO_WRITE);

  const fmt = checkPageFormatForm((name) => str(formData.get(name)));
  if (!fmt.ok) return error(fmt.message);
  const supabase = await createClient();
  const { data, error: updErr } = await supabase
    .from("eval_kind_settings")
    .update({ page_format: fmt.value, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("kind", kind)
    .eq("year", EVAL_YEAR)
    .select("kind");
  if (updErr || !data?.length) {
    console.error("saveKindPageFormat", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error("저장하지 못했습니다.");
  }
  revalidateEvalScreens(null);
  return { status: "ok", message: "저장했습니다." };
}

/** 평가구분 원문 칸 저장(실적 기간·기한 등 KIND_FIELDS만 meta에 합침 — findings·extraChapters 등은 그대로). 보내는 칸은 meta·updated_*뿐 */
export async function saveKindFacts(_prev: EvalFormState, formData: FormData): Promise<EvalFormState> {
  if (await previewWriteBlocked()) return error(PREVIEW_WRITE_MSG);
  const kind = str(formData.get("kind"));
  if (!isEvalKind(kind)) return error("평가구분을 찾을 수 없습니다.");
  const me = await requireEvalManager(kind);
  if (!me) return error(NO_WRITE);

  const supabase = await createClient();
  const { data: row, error: readErr } = await supabase.from("eval_kind_settings").select("meta").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle();
  if (readErr || !row) return error("평가구분 설정을 찾을 수 없습니다.");
  const meta = mergeKindMeta(row.meta, (name) => str(formData.get(name)));
  if (!meta.ok) return error(meta.message);
  const { data, error: updErr } = await supabase
    .from("eval_kind_settings")
    .update({ meta: meta.value, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("kind", kind)
    .eq("year", EVAL_YEAR)
    .select("kind");
  if (updErr || !data?.length) {
    console.error("saveKindFacts", updErr?.code ?? "", updErr?.message ?? "0 rows");
    return error("저장하지 못했습니다.");
  }
  revalidateEvalScreens(null);
  return { status: "ok", message: "저장했습니다." };
}
