"use client";

import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { type ReactNode, useSyncExternalStore } from "react";
import { SIDE_FOLD_KEY, type SideFoldMode, readSideFold, sideFoldOpen } from "./side-fold-state.ts";

// 고른 상태는 이 브라우저에 기억(같은 열쇠를 쓰는 다른 탭에도 storage 이벤트로 알림). 저장소를 못 쓰면 이 창에서만(memo)
const EVENT = "eval-side-fold-change";
let memo: SideFoldMode | null = null;
const subscribe = (on: () => void) => {
  window.addEventListener(EVENT, on);
  window.addEventListener("storage", on);
  return () => {
    window.removeEventListener(EVENT, on);
    window.removeEventListener("storage", on);
  };
};
const getMode = (): SideFoldMode => {
  if (memo) return memo;
  try {
    return readSideFold(window.localStorage.getItem(SIDE_FOLD_KEY));
  } catch {
    return "auto";
  }
};
const saveMode = (m: SideFoldMode) => {
  try {
    window.localStorage.setItem(SIDE_FOLD_KEY, m);
  } catch {
    memo = m;
  }
  window.dispatchEvent(new Event(EVENT));
};

/** 접은 띠에 세로로 보이는 핵심 숫자 */
export interface SideRail {
  /** 분량이 배정 쪽수를 벗어남(띠에 경고 표지) */
  volumeOff: boolean;
  volumeTitle: string | null;
  /** 재료 크기가 상한을 넘음(집필이 멈춤) */
  meterOver: boolean;
  matched: number;
  files: number;
}

/**
 * 지표 재료 열 접기·펼치기(클라이언트 상태). 접으면 44px 띠에 펼치기 단추와 핵심 숫자만.
 * 기본값은 폭 SIDE_WIDE_PX 미만이면 접힘 — 첫 그림은 auto(CSS가 폭으로 고름)라 서버와 같고, 붙은 뒤 저장된 선택(localStorage, useSyncExternalStore)을 반영.
 * 좁은 폭(lg 미만)에서는 열 전체를 숨김(근거 자료 창에서 고름)
 */
export function SideFold({ head, rail, children }: { head: ReactNode; rail: SideRail; children: ReactNode }) {
  // 서버 그림·첫 하이드레이션은 auto(서버와 같음), 붙은 뒤 저장된 선택으로
  const mode = useSyncExternalStore(subscribe, getMode, () => "auto" as const);
  const toggle = () => saveMode(sideFoldOpen(mode, window.innerWidth) ? "closed" : "open");
  // auto: 폭 SIDE_WIDE_PX(1680) 이상이면 펼침 — Tailwind가 클래스 글자를 읽으므로 값을 글자로 적음
  const railCls = mode === "auto" ? "flex min-[1680px]:hidden" : mode === "closed" ? "flex" : "hidden";
  const panelCls = mode === "auto" ? "hidden min-[1680px]:flex" : mode === "open" ? "flex" : "hidden";
  const summary = [`확정 매칭 과제 ${rail.matched}건`, `자료 파일 ${rail.files}개`, rail.volumeOff && rail.volumeTitle, rail.meterOver && "재료 크기가 상한을 넘음"].filter(Boolean).join(" · ");
  return (
    <aside aria-label="지표 재료" className="flex shrink-0 border-r border-line bg-paper max-lg:hidden">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={false}
        aria-label={`재료 열 펼치기 — ${summary}`}
        title={`재료 열 펼치기 — ${summary}`}
        className={`${railCls} w-11 flex-col items-center gap-3 py-3 text-muted-2 hover:bg-row-hover`}
      >
        <ChevronsRight aria-hidden className="size-4 text-muted" />
        {(rail.volumeOff || rail.meterOver) && (
          <span className="flex flex-col items-center text-xs leading-4 font-semibold text-warn">
            <span aria-hidden>!</span>
            <span>{rail.meterOver ? "크기" : "분량"}</span>
          </span>
        )}
        <span className="flex flex-col items-center text-xs leading-4">
          <span className="font-mono text-ink">{rail.matched}</span>
          <span>매칭</span>
        </span>
        <span className="flex flex-col items-center text-xs leading-4">
          <span className="font-mono text-ink">{rail.files}</span>
          <span>파일</span>
        </span>
      </button>
      <div className={`${panelCls} w-[320px] min-w-0 flex-col gap-4 overflow-y-auto px-4 py-4`}>
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex min-w-0 grow flex-wrap items-center gap-1.5">{head}</div>
          <button type="button" onClick={toggle} aria-expanded aria-label="재료 열 접기" title="재료 열 접기" className="-mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-row-hover hover:text-navy">
            <ChevronsLeft aria-hidden className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </aside>
  );
}
