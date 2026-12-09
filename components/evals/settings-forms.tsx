"use client";

import { useActionState, useId, useState } from "react";
import { saveKindFacts, saveKindGuide, saveKindPageFormat, saveUnitGuide, saveUnitSettings, type EvalFormState } from "../../app/(app)/evals/settings/actions";
import { evalPagesNotice } from "../../lib/evals/eval-pages.ts";
import { KIND_GUIDE, UNIT_GUIDE, guideCount, guideRows } from "../../lib/evals/guide-view.ts";
import type { FormGroup } from "../../lib/evals/settings.ts";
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

/** 지표 설정 창의 평가내용 하나(번호·제목은 편람 고정 — 보이기만). projectTitle이 null이면 사업명 칸 없음(「평가내용 = 사업」 지표만) */
export interface EvalItemField {
  no: number;
  title: string;
  pages: number | null;
  themes: string[];
  points: string[];
  projectTitle: string | null;
}

/** 평가내용 편집 상한(lib/evals/settings.ts — 서버가 다시 검사) */
export interface EvalItemLimits {
  themesMax: number;
  pointsMax: number;
}

const pageNum = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Number(s) : null);

/** 대주제 목록(순서 있는 목록 — 이름 고치기·위아래·삭제·추가). 칸 이름은 모두 ev_theme_<번호>라 서버가 순서대로 읽음(빈 칸은 서버가 뺌) */
function ThemeList({ no, initial, max, nameMax }: { no: number; initial: string[]; max: number; nameMax: number }) {
  const [rows, setRows] = useState(() => initial.map((text, id) => ({ id, text })));
  const nextId = () => rows.reduce((m, r) => Math.max(m, r.id), -1) + 1;
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const n = [...rs];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs font-medium text-muted">대주제 (위에서부터 보고서 순서)</span>
      {rows.length === 0 && <p className="text-xs text-muted">대주제가 없습니다.</p>}
      <ol className="flex min-w-0 flex-col gap-1.5">
        {rows.map((r, i) => (
          <li key={r.id} className="flex min-w-0 items-center gap-1.5">
            <span className="w-5 shrink-0 text-right font-mono text-xs text-muted-2">{i + 1}</span>
            <input
              name={`ev_theme_${no}`}
              value={r.text}
              onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)))}
              maxLength={nameMax}
              aria-label={`평가내용 ${no} 대주제 ${i + 1}`}
              className={T.field}
            />
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`대주제 ${i + 1} 위로`} title="위로" className={T.btnSm}>
              ↑
            </button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`대주제 ${i + 1} 아래로`} title="아래로" className={T.btnSm}>
              ↓
            </button>
            <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} aria-label={`대주제 ${i + 1} 삭제`} title="삭제" className={T.btnSm}>
              삭제
            </button>
          </li>
        ))}
      </ol>
      <button type="button" onClick={() => setRows((rs) => [...rs, { id: nextId(), text: "" }])} disabled={rows.length >= max} className={`${T.btnQuiet} self-start`}>
        + 대주제 추가{rows.length >= max ? `(${max}개까지)` : ""}
      </button>
    </div>
  );
}

/**
 * 지표 설정 옆 창: 지표의 쪽수 → 평가내용마다 사업명(「평가내용 = 사업」 지표만)·쪽·대주제·착안사항. 평가내용 번호·제목·개수는 편람 고정이라 고치지 않음.
 * 평가내용 쪽 합이 지표 쪽수와 다르면 알리기만 함(저장은 막지 않음). 지침은 UnitGuideForm(지침 창)에서만
 */
export function UnitSettingsForm({
  unitId,
  version,
  pages,
  assigned,
  evals,
  limits,
  itemLimits,
}: {
  unitId: string;
  /** 저장 뒤 서버가 정리한 값(updatedAt 등) — 바뀌면 칸만 새로 맞춤(저장 결과 문구는 남음) */
  version: string;
  pages: number | null;
  /** 할당 쪽수(알림 글에만) */
  assigned: number | null;
  evals: EvalItemField[];
  limits: SettingsLimits;
  itemLimits: EvalItemLimits;
}) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveUnitSettings, idle);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="unit" value={unitId} />
      <UnitSettingsFields key={version} pages={pages} assigned={assigned} evals={evals} limits={limits} itemLimits={itemLimits} />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** 지표 설정 칸 묶음(상태를 들고 있어 version이 바뀌면 다시 마운트해 저장된 값으로 맞춤) */
function UnitSettingsFields({ pages, assigned, evals, limits, itemLimits }: { pages: number | null; assigned: number | null; evals: EvalItemField[]; limits: SettingsLimits; itemLimits: EvalItemLimits }) {
  const [unitPages, setUnitPages] = useState(pages === null ? "" : String(pages));
  const [itemPages, setItemPages] = useState<Record<number, string>>(() => Object.fromEntries(evals.map((e) => [e.no, e.pages === null ? "" : String(e.pages)])));
  const notice = evalPagesNotice(
    evals.map((e) => pageNum(itemPages[e.no] ?? "")),
    pageNum(unitPages),
    assigned,
  );
  return (
    <>
      <label className={T.label}>
        쪽수 (0.5쪽 단위)
        <input name="pages" type="number" step={0.5} min={0.5} max={limits.pagesMax} required value={unitPages} onChange={(e) => setUnitPages(e.target.value)} className={`${T.field} max-w-[140px]`} />
      </label>
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-xs font-semibold text-muted">평가내용 {evals.length}개</h3>
          <p className="text-xs leading-5 break-keep text-muted">번호·제목은 편람 고정이라 고치지 않습니다. 대주제·착안사항·쪽을 바꾸면 이미 쓴 초안에 「집필 뒤 재료가 바뀜」이 뜹니다.</p>
          {notice && (
            <p role="status" className="text-xs leading-5 break-keep text-warn">
              {notice}
            </p>
          )}
        </div>
        {evals.map((e) => (
          <fieldset key={e.no} className="flex min-w-0 flex-col gap-3 rounded-md border border-line p-3">
            <legend className="px-1 text-sm break-keep text-ink">
              <span className="mr-1.5 font-mono text-xs text-muted-2">{e.no}</span>
              {e.title}
            </legend>
            {e.projectTitle !== null && (
              <label className={T.label}>
                사업명 (사람이 정함·AI가 고르지 않음)
                <input name={`title_${e.no}`} defaultValue={e.projectTitle} maxLength={limits.titleMax} placeholder="사업명" className={T.field} />
              </label>
            )}
            <label className={T.label}>
              쪽 (0.5쪽 단위·비우면 없음)
              <input
                name={`ev_pages_${e.no}`}
                type="number"
                step={0.5}
                min={0.5}
                max={limits.pagesMax}
                value={itemPages[e.no] ?? ""}
                onChange={(ev) => setItemPages((p) => ({ ...p, [e.no]: ev.target.value }))}
                className={`${T.field} max-w-[140px]`}
              />
            </label>
            <ThemeList no={e.no} initial={e.themes} max={itemLimits.themesMax} nameMax={limits.titleMax} />
            <label className={T.label}>
              착안사항 (한 줄에 하나·{itemLimits.pointsMax}줄까지)
              <textarea
                name={`ev_points_${e.no}`}
                defaultValue={e.points.join("\n")}
                rows={Math.min(8, Math.max(2, e.points.length + 1))}
                className="w-full min-w-0 resize-y rounded-md border border-field-line bg-paper px-2.5 py-2 text-sm leading-6 text-ink"
              />
            </label>
          </fieldset>
        ))}
      </div>
    </>
  );
}

/** 지표 하나의 작성 지침: 평가구분 설정의 목록(줄을 펼친 자리)과 지표 초안 작업대의 지침 창(?guide=1)에서 바로 저장. className = 놓이는 자리의 여백 */
export function UnitGuideForm({ unitId, version, base, label, guide, limits, className = "px-5 pb-4 max-md:px-4" }: { unitId: string; version: string; base: string; label: string; guide: string | null; limits: SettingsLimits; className?: string }) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveUnitGuide, idle);
  return (
    <form action={action} className={`flex flex-col gap-3 ${className}`}>
      <input type="hidden" name="unit" value={unitId} />
      <input type="hidden" name="base" value={base} />
      <GuideField key={version} words={{ label: `${label} — ${UNIT_GUIDE.label}`, help: UNIT_GUIDE.help }} guide={guide} max={limits.guideMax} minRows={14} hideLabel />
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
export function KindGuideForm({ kind, version, base, guide, limits }: { kind: string; version: string; base: string; guide: string | null; limits: SettingsLimits }) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveKindGuide, idle);
  return (
    <form action={action} className="flex flex-col gap-3 p-5 max-md:p-4">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="base" value={base} />
      <GuideField key={version} words={KIND_GUIDE} guide={guide} max={limits.guideMax} minRows={14} hideLabel />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** 평가구분 공통 값 양식의 칸 묶음(서버가 넘긴 칸 이름·기본값을 그리기만 — lib/evals/settings.ts pageFormatInputs·kindFactInputs) */
function GroupFields({ groups }: { groups: FormGroup[] }) {
  return groups.map((g) => (
    <fieldset key={g.legend} className="flex min-w-0 flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <legend className="text-xs font-semibold text-muted">{g.legend}</legend>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        {g.inputs.map((i) => (
          <label key={i.name} className={`${T.label} ${i.type === "textarea" || (i.type === "text" && g.inputs.length < 3) ? "col-span-full" : ""}`}>
            {i.label}
            {i.type === "textarea" ? (
              <textarea name={i.name} defaultValue={i.value} rows={Math.min(4, Math.max(1, i.value.split("\n").length))} className="w-full min-w-0 resize-y rounded-md border border-field-line bg-paper px-2.5 py-1.5 text-sm leading-6 text-ink" />
            ) : (
              <input name={i.name} type={i.type} step={i.step} min={i.type === "number" ? 0 : undefined} defaultValue={i.value} className={T.field} />
            )}
          </label>
        ))}
      </div>
    </fieldset>
  ));
}

/** 평가구분 판형·분량 편집(빈 칸은 값 없음 — 다 비우면 지금 판면 그대로). 저장하면 분량 환산·한글 쪽 정의가 새 값으로 */
export function KindPageFormatForm({ kind, version, groups }: { kind: string; version: string; groups: FormGroup[] }) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveKindPageFormat, idle);
  return (
    <form action={action} className="flex flex-col gap-3 p-5 max-md:p-4">
      <input type="hidden" name="kind" value={kind} />
      <GroupFields key={version} groups={groups} />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** 평가구분 원문 칸(실적 기간·기한 등) 편집 — 원문 글과 날짜·값을 같이 고침(평가의견·본문 밖 장 표는 적재 그대로) */
export function KindFactsForm({ kind, version, groups }: { kind: string; version: string; groups: FormGroup[] }) {
  const [state, action, pending] = useActionState<EvalFormState, FormData>(saveKindFacts, idle);
  return (
    <form action={action} className="flex flex-col gap-3 p-5 max-md:p-4">
      <input type="hidden" name="kind" value={kind} />
      <GroupFields key={version} groups={groups} />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={T.btnPrimary}>
          {pending ? "저장 중…" : "저장"}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}
