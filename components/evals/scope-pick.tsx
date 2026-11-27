"use client";

import { PICK_HELP, type PickMode } from "../../lib/evals/scope-view.ts";
import { T } from "../ui/kit";

/** 범위 고르기에 보이는 지표 한 줄(번호 · 이름) */
export interface PickUnit {
  id: string;
  /** 지표 번호(공식 번호, 없으면 id) */
  no: string;
  name: string;
}

/**
 * 범위 고르기(2026-11-27 XFILE): 「이 지표만」(작업대에서 올릴 때만) · 「지표 지정」(이 평가구분 지표 체크 목록, 2열) · 「평가구분 공통 (모든 지표)」.
 * 작업대의 지금 지표(home)는 지표 지정에서 체크·잠금. lockReason이 있으면(평가내용 번호가 붙은 파일 — 지표 하나 전용) 선택을 잠그고 까닭을 보임.
 * 고른 값은 쓰는 쪽(FileArea·FileRow)이 들고 있고, 이 부품은 그리기만 함
 */
export function ScopePick({
  units,
  mode,
  ids,
  home,
  lockReason,
  onChange,
}: {
  units: readonly PickUnit[];
  mode: PickMode;
  ids: readonly string[];
  /** 작업대에서 여는 지금 지표 — 있으면 「이 지표만」 선택지가 생기고 지표 지정에서 체크·잠금 */
  home?: PickUnit | null;
  lockReason?: string | null;
  onChange: (mode: PickMode, ids: string[]) => void;
}) {
  const locked = Boolean(lockReason);
  const change = (value: string) => {
    const next: PickMode = value === "pick" ? "pick" : value === "common" ? "common" : "home";
    onChange(next, next === "pick" && ids.length === 0 && home ? [home.id] : [...ids]);
  };
  const toggle = (id: string, on: boolean) => {
    const set = new Set(ids);
    if (on) set.add(id);
    else set.delete(id);
    onChange("pick", units.filter((u) => set.has(u.id)).map((u) => u.id));
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label className={T.label} title={lockReason ?? undefined}>
        범위
        <select value={mode} disabled={locked} onChange={(e) => change(e.target.value)} className={T.field}>
          {home && <option value="home">이 지표만 ({home.name})</option>}
          <option value="pick">지표 지정</option>
          <option value="common">평가구분 공통 (모든 지표)</option>
        </select>
      </label>
      {mode === "pick" && (
        <fieldset disabled={locked} className="min-w-0">
          <legend className="sr-only">범위에 넣을 지표</legend>
          <ul className="grid max-h-52 min-w-0 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto rounded-md border border-line bg-field p-2 max-md:grid-cols-1">
            {units.map((u) => (
              <li key={u.id} className="min-w-0">
                <label className="flex min-w-0 items-center gap-2 text-sm text-ink" title={home?.id === u.id ? "지금 보는 지표는 늘 들어갑니다" : undefined}>
                  <input type="checkbox" checked={ids.includes(u.id)} disabled={locked || home?.id === u.id} onChange={(e) => toggle(u.id, e.target.checked)} />
                  <span className="w-10 shrink-0 font-mono text-xs text-muted-2">{u.no}</span>
                  <span className="min-w-0 truncate" title={u.name}>
                    {u.name}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      {(mode === "pick" || locked) && <p className="text-xs leading-5 break-keep text-muted">{lockReason ?? PICK_HELP}</p>}
    </div>
  );
}
