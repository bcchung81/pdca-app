"use client";

import { useActionState } from "react";
import { saveKindGuide, saveUnitSettings, type EvalFormState } from "../../app/(app)/evals/settings/actions";
import { T } from "../ui/kit";

const idle: EvalFormState = { status: "idle" };

function Result({ state }: { state: EvalFormState }) {
  if (state.status === "idle") return null;
  return (
    <p role={state.status === "error" ? "alert" : "status"} className={`min-w-0 text-sm ${state.status === "error" ? "text-error" : "text-muted-2"}`}>
      {state.message}
    </p>
  );
}

export interface SettingsLimits {
  pagesMax: number;
  guideMax: number;
  titleMax: number;
}

/** 옆 창: 지표의 쪽수·지침, 「평가내용 = 사업」인 지표는 평가내용별 사업명(items가 null이면 사업명 칸 없음) */
export function UnitSettingsForm({
  unitId,
  pages,
  guide,
  items,
  limits,
}: {
  unitId: string;
  pages: number | null;
  guide: string | null;
  items: Array<{ no: number; label: string; title: string }> | null;
  limits: SettingsLimits;
}) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveUnitSettings, idle);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="unit" value={unitId} />
      <label className={T.label}>
        쪽수 (0.5쪽 단위)
        <input name="pages" type="number" step={0.5} min={0.5} max={limits.pagesMax} required defaultValue={pages ?? ""} className={`${T.field} max-w-[140px]`} />
      </label>
      {items && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-medium text-muted">평가내용별 사업명 (사람이 정함 — AI가 고르지 않음)</legend>
          {items.map((it) => (
            <label key={it.no} className={T.label}>
              <span className="truncate" title={it.label}>
                평가내용 {it.no} · {it.label}
              </span>
              <input name={`title_${it.no}`} defaultValue={it.title} maxLength={limits.titleMax} placeholder="사업명" className={T.field} />
            </label>
          ))}
        </fieldset>
      )}
      <label className={T.label}>
        지표 지침 (요청 글에 끼워 넣음)
        <textarea name="guide" defaultValue={guide ?? ""} maxLength={limits.guideMax} rows={10} className="min-h-32 w-full min-w-0 resize-y rounded-md border border-field-line bg-paper px-2.5 py-2 text-sm leading-6 text-ink" />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** 평가구분 탭: 공통 지침 */
export function KindGuideForm({ kind, guide, limits }: { kind: string; guide: string | null; limits: SettingsLimits }) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveKindGuide, idle);
  return (
    <form action={action} className="flex flex-col gap-3 p-5 max-md:p-4">
      <input type="hidden" name="kind" value={kind} />
      <label className={T.label}>
        공통 지침 (이 평가구분의 모든 지표 요청 글에 끼워 넣음)
        <textarea name="guide" defaultValue={guide ?? ""} maxLength={limits.guideMax} rows={14} className="min-h-40 w-full min-w-0 resize-y rounded-md border border-field-line bg-paper px-2.5 py-2 text-sm leading-6 text-ink" />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}
