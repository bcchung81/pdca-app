"use client";

import { useActionState, useId, useState } from "react";
import { saveKindGuide, saveUnitGuide, saveUnitSettings, type EvalFormState } from "../../app/(app)/evals/settings/actions";
import { KIND_GUIDE, UNIT_GUIDE, guideCount, guideRows } from "../../lib/evals/guide-view.ts";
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

/** 지침 칸(설명·글자 수 + 내용 길이에 맞춘 편집 칸). 값을 상태로 들어 저장이 거절돼도 고친 글이 남음. hideLabel = 패널 제목이 이름을 대신함 */
function GuideField({ words, guide, max, minRows, hideLabel = false }: { words: { label: string; help: string }; guide: string | null; max: number; minRows: number; hideLabel?: boolean }) {
  const id = useId();
  const [text, setText] = useState(guide ?? "");
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-end gap-3 max-md:flex-col max-md:items-start max-md:gap-0.5">
        <div className="flex min-w-0 grow flex-col">
          <label htmlFor={id} className={hideLabel ? "sr-only" : "text-xs font-semibold text-muted"}>
            {words.label}
          </label>
          <p id={`${id}-help`} className="text-xs leading-5 break-keep text-muted">
            {words.help}
          </p>
        </div>
        <span className="shrink-0 font-mono text-xs leading-5 text-muted">{guideCount(text, max)}</span>
      </div>
      <textarea
        id={id}
        name="guide"
        aria-describedby={`${id}-help`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={max}
        rows={guideRows(guide, minRows)}
        className="min-h-40 w-full min-w-0 resize-y rounded-md border border-field-line bg-paper px-2.5 py-2 text-sm leading-6 text-ink"
      />
    </div>
  );
}

/** 지표 설정 옆 창: 지표의 쪽수, 「평가내용 = 사업」인 지표는 평가내용별 사업명(items가 null이면 사업명 칸 없음). 지침은 UnitGuideForm(지침 창)에서만 */
export function UnitSettingsForm({
  unitId,
  pages,
  items,
  limits,
}: {
  unitId: string;
  pages: number | null;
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
          <legend className="mb-1 text-xs font-medium text-muted">평가내용별 사업명 (사람이 정함·AI가 고르지 않음)</legend>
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
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** 지표 하나의 작성 지침: 평가구분 설정의 목록(줄을 펼친 자리)과 지표 초안 작업대의 지침 창(?guide=1)에서 바로 저장. className = 놓이는 자리의 여백 */
export function UnitGuideForm({ unitId, label, guide, limits, className = "px-5 pb-4 max-md:px-4" }: { unitId: string; label: string; guide: string | null; limits: SettingsLimits; className?: string }) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveUnitGuide, idle);
  return (
    <form action={action} className={`flex flex-col gap-3 ${className}`}>
      <input type="hidden" name="unit" value={unitId} />
      <GuideField words={{ label: `${label} — ${UNIT_GUIDE.label}`, help: UNIT_GUIDE.help }} guide={guide} max={limits.guideMax} minRows={14} hideLabel />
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
      <GuideField words={KIND_GUIDE} guide={guide} max={limits.guideMax} minRows={14} hideLabel />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}
