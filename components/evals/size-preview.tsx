"use client";

import { useEffect, useState } from "react";
import { previewEvalMaterialSize } from "../../app/(app)/evals/file-actions";
import { INPUT_BUDGET } from "../../lib/ai/budget.ts";
import type { EstChange, SizeRow } from "../../lib/evals/estimate.ts";
import { alreadyOverLine, blockedLine, blockedOf, man, nearLine, overMessage, pctOf, roomLabel, sortByRoom } from "../../lib/evals/scope-view.ts";

/** 미리보기 상태 — idle(가정 없음) · loading · ok(rows, blocked = 저장을 막는 줄) · error */
export interface SizePreviewState {
  status: "idle" | "loading" | "ok" | "error";
  rows: SizeRow[];
  message: string | null;
  blocked: SizeRow[];
}

const IDLE: SizePreviewState = { status: "idle", rows: [], message: null, blocked: [] };
const LOADING: SizePreviewState = { status: "loading", rows: [], message: null, blocked: [] };

/** 가정 변경(change)을 서버 액션 previewEvalMaterialSize로 지표별 크기로 바꿈 — 값이 바뀌면 0.2초 뒤 다시 부르고, 늦게 온 옛 답은 버림. change null이면 부르지 않음 */
export function useSizePreview(kind: string, change: EstChange | null): SizePreviewState {
  const key = change ? JSON.stringify(change) : "";
  const [done, setDone] = useState<{ key: string; state: SizePreviewState } | null>(null);
  useEffect(() => {
    if (!key) return;
    let stale = false;
    const timer = setTimeout(() => {
      void previewEvalMaterialSize(kind, JSON.parse(key) as EstChange)
        .then((r) => {
          if (stale) return;
          setDone({ key, state: r.ok ? { status: "ok", rows: r.rows, message: null, blocked: blockedOf(r.rows) } : { status: "error", rows: [], message: r.message, blocked: [] } });
        })
        .catch(() => {
          if (!stale) setDone({ key, state: { status: "error", rows: [], message: "요청 크기를 읽지 못했습니다.", blocked: [] } });
        });
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [kind, key]);
  if (!key) return IDLE;
  return done && done.key === key ? done.state : LOADING;
}

const TONE = { ok: "text-muted-2", near: "text-st-handoff", over: "text-warn" } as const;

/** 지표별 크기 표: 지표 · 지금(바뀌면 「지금 → 바꾼 뒤」) · 남은 여유. 여유가 가장 적은 지표가 맨 위 */
export function SizeTable({ rows }: { rows: readonly SizeRow[] }) {
  const changed = rows.some((r) => r.before !== r.after);
  return (
    <div className="max-h-44 min-w-0 overflow-y-auto">
      <table className="w-full table-fixed border-collapse text-xs">
        <thead>
          <tr className="text-left text-muted">
            <th scope="col" className="w-[30%] py-1 pr-2 font-medium">
              지표
            </th>
            <th scope="col" className="py-1 pr-2 font-medium">
              {changed ? "지금 → 바꾼 뒤" : "지금"}
            </th>
            <th scope="col" className="w-[26%] py-1 font-medium">
              남은 여유
            </th>
          </tr>
        </thead>
        <tbody>
          {sortByRoom(rows).map((r, i) => (
            // 여유가 가장 적은 지표(맨 윗줄)는 굵게 — 상한에 가까우면(near·over) 색도 경고색
            <tr key={r.unitId} className={`border-t border-row-line ${TONE[r.level]} ${i === 0 ? "font-semibold" : ""}`}>
              <td className="truncate py-1 pr-2 font-mono" title={r.label}>
                {r.label}
              </td>
              <td className="py-1 pr-2 font-mono whitespace-nowrap">
                {r.before !== r.after && `${man(r.before)} → `}
                {man(r.after)} ({pctOf(r.ratio)}%)
              </td>
              <td className="py-1 font-mono whitespace-nowrap">{roomLabel(r.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 요청 크기 미리보기 상자(올리기 양식·칸 고치기): 가장 큰 요청(구성안·집필) 기준, 상한 {man(INPUT_BUDGET)}. 상한을 넘게 키우는 지표가 있으면 그 줄과 저장 거절 문구(저장 단추는 쓰는 쪽이 끔),
 * 이미 넘은 지표·80%를 넘는 지표는 알림만. how = 올리기(파일 글자 수는 읽은 뒤에야 앎 → 올린 뒤 서버가 다시 셈) / 고치기
 */
export function SizePreview({ state, how }: { state: SizePreviewState; how: "upload" | "edit" }) {
  if (state.status === "idle") return null;
  if (state.status === "loading") {
    return (
      <p role="status" className="text-xs text-muted-2">
        요청 크기를 계산하는 중…
      </p>
    );
  }
  if (state.status === "error") {
    return <p className="text-xs leading-5 break-keep text-muted">요청 크기를 미리 계산하지 못했습니다 — 저장할 때 서버가 다시 셉니다.{state.message ? ` (${state.message})` : ""}</p>;
  }
  if (!state.rows.length) return null;
  const already = alreadyOverLine(state.rows);
  const near = nearLine(state.rows.filter((r) => !state.blocked.includes(r)));
  return (
    <section aria-label="요청 크기 미리보기" className="flex min-w-0 flex-col gap-1.5 rounded-md border border-line bg-field px-3 py-2">
      <h4 className="text-xs font-semibold text-muted">
        요청 크기 미리보기 <span className="font-normal">— 가장 큰 요청(구성안·집필) 기준 · 상한 {man(INPUT_BUDGET)}</span>
      </h4>
      <SizeTable rows={state.rows} />
      {state.blocked.length > 0 && (
        <div role="alert" className="flex min-w-0 flex-col gap-0.5 text-xs leading-5 break-keep text-warn">
          {how === "edit" && state.blocked.map((r) => <p key={r.unitId}>{blockedLine(r)}</p>)}
          <p>{overMessage(state.blocked, how)}</p>
        </div>
      )}
      {already && <p className="text-xs leading-5 break-keep text-warn">{already}</p>}
      {near && <p className="text-xs leading-5 break-keep text-muted">{near}</p>}
      {how === "upload" && <p className="text-xs leading-5 break-keep text-muted-2">올린 뒤 읽은 글자 수로 다시 셉니다. 어느 지표든 상한을 넘으면 저장하지 않습니다.</p>}
    </section>
  );
}
