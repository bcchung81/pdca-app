"use server";

import { revalidatePath } from "next/cache";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../lib/auth/preview.ts";
import { requireEvalManager } from "../../../lib/evals/access.ts";
import { EVAL_YEAR, evalKindOfUnit, isEvalUnitId } from "../../../lib/evals/kinds.ts";
import { subjectOf } from "../../../lib/evals/subject.ts";
import { createClient } from "../../../lib/supabase/server.ts";

// 지표 초안 확정·풀기(핸드오프 D5 — 2상태): rpc eval_unit_confirm(20261123120000 — 표지 + can_write_eval_unit, 확정은 집필본이 있을 때만)으로만 함.
// 평가담당·관리자만(성과관리팀은 보기만). 확정 중에는 누구도(관리자도) 초안·구성안·판 되돌리기를 못 하고 근거 파일을 지울 수 없음 — DB 정책·트리거가 최종 판정.
// 확정·풀기는 초안 행 updated_at을 바꾸므로 그 전에 시작한 AI 작업의 저장은 충돌로 거절됨.

export type ConfirmEvalUnitResult = { ok: true; confirmed: boolean; changed: boolean; version: string | null; message: string } | { ok: false; message: string };

/** rpc 오류 코드 → 사용자 글(42501 권한·표지, P0002 초안 없음, 22023 값·집필본 없음) */
function errorMessage(code: string | undefined, on: boolean): string {
  if (code === "42501") return "평가담당·관리자만 확정하고 풉니다(성과관리팀은 보기만).";
  if (code === "P0002") return "이 지표의 초안이 없습니다. 먼저 구성안을 만들고 집필해 주세요.";
  if (code === "22023") return on ? "집필한 초안이 있어야 확정할 수 있습니다(구성안만으로는 확정하지 않음)." : "확정 상태를 바꾸지 못했습니다(값을 확인해 주세요).";
  return "확정 상태를 바꾸지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
}

/** 확정(on) 또는 풀기. key = 지표 id(SG-3) 또는 주체 열쇠(unit:SG-3) */
export async function confirmEvalUnit(key: string, on: boolean): Promise<ConfirmEvalUnitResult> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const s = subjectOf(key);
  const unitId = s?.kind === "unit" ? s.unitId : isEvalUnitId(key) ? key : null;
  const kind = unitId ? evalKindOfUnit(unitId) : null;
  if (!unitId || !kind) return { ok: false, message: "지표를 찾을 수 없습니다." };
  if (!(await requireEvalManager(kind))) return { ok: false, message: errorMessage("42501", on) };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("eval_unit_confirm", { p_unit: unitId, p_year: EVAL_YEAR, p_on: on === true });
  if (error) {
    if (!["42501", "P0002", "22023"].includes(error.code ?? "")) console.error("eval_unit_confirm", error.code ?? "", error.message);
    return { ok: false, message: errorMessage(error.code, on === true) };
  }
  const r = (data ?? {}) as { confirmed?: boolean; changed?: boolean; updated_at?: string | null };
  revalidatePath(`/evals/${unitId}`);
  revalidatePath("/evals");
  const confirmed = r.confirmed === true;
  const changed = r.changed === true;
  const message = confirmed
    ? changed
      ? "확정했습니다 — 풀기 전에는 누구도 초안·구성안을 고칠 수 없고, 근거로 쓴 자료 파일은 지울 수 없습니다."
      : "이미 확정한 지표입니다."
    : changed
      ? "확정을 풀었습니다 — 다시 고칠 수 있습니다."
      : "확정하지 않은 지표입니다.";
  return { ok: true, confirmed, changed, version: r.updated_at ? String(r.updated_at) : null, message };
}
