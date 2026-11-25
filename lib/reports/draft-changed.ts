// 「집필 뒤 첨부가 바뀜」 알림(순수, 2026-11-25 — 주요사업·경영관리 카드 초안, 평가구분 지표는 lib/evals/changed.ts): 초안 근거 목록(spec.sources의 card·report)과
// 지금 자료를 견줘 지워진 근거 파일과 초안 뒤에 올라온 파일을 도구줄 칩 하나로 냄. 참고 등급 — 초안 글·저장 값은 바꾸지 않음.

import { CHANGED_HEAD } from "../evals/changed.ts";

/** 지금 있는 자료 한 건 */
export interface NowFile {
  id: string;
  name: string;
  createdAt: string;
  /** AI가 읽을 수 있는가(읽기 실패한 것은 초안에 넣을 수 없어 새 파일로 세지 않음) */
  attachable: boolean;
}

/** 이름 목록 한 줄(앞 5개, 나머지는 「외 N건」 — lib/evals/changed.ts와 같은 모양) */
const names = (xs: readonly string[]) => `${xs.slice(0, 5).map((x) => `「${x}」`).join(" · ")}${xs.length > 5 ? ` 외 ${xs.length - 5}건` : ""}`;

/**
 * 지워진 근거 파일·초안 뒤 올라온 파일(이름). sources = 초안 근거 목록(없는 옛 초안은 대조하지 않음), at = 초안 시각 — 이보다 뒤에 올린 자료가
 * 「지난 초안 뒤 올린 자료」(근거 고르기 useDraftSelection의 used.at과 같은 기준). report가 null이면(보고서 준비 전이거나 못 읽음) 추가자료는 견주지 않음
 */
export function draftFileChanges(o: { sources: ReadonlyArray<{ kind: string; id: string; name: string }> | undefined; at: string | null; card: readonly NowFile[]; report: readonly NowFile[] | null }): { gone: string[]; added: string[] } {
  const { sources, at } = o;
  if (!sources || !at) return { gone: [], added: [] };
  const gone: string[] = [];
  const added: string[] = [];
  for (const [kind, now] of [["card", o.card], ["report", o.report]] as const) {
    if (!now) continue;
    const used = sources.filter((s) => s.kind === kind);
    const have = new Set(now.map((f) => f.id));
    const usedIds = new Set(used.map((s) => s.id));
    gone.push(...used.filter((s) => !have.has(s.id)).map((s) => s.name));
    added.push(...now.filter((f) => f.attachable && f.createdAt > at && !usedIds.has(f.id)).map((f) => f.name));
  }
  return { gone, added };
}

/** 도구줄 칩 글·title(바뀐 것이 없으면 null) */
export function draftFileChangeLabel(c: { gone: readonly string[]; added: readonly string[] }): { text: string; title: string } | null {
  const parts = [c.gone.length ? `지워진 파일 ${c.gone.length}` : "", c.added.length ? `새 파일 ${c.added.length}` : ""].filter(Boolean);
  if (!parts.length) return null;
  return {
    text: `${CHANGED_HEAD} — ${parts.join(" · ")}`,
    title: [
      c.gone.length ? `근거 파일 ${c.gone.length}건이 지워졌습니다 — ${names(c.gone)}(다시 셀 때 그 파일의 숫자는 근거에서 빠짐).` : "",
      c.added.length ? `초안 뒤 올라온 파일 ${c.added.length}건이 초안에 없습니다 — ${names(c.added)}(다시 집필하거나 「자료 반영 고치기」로 넣음).` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
