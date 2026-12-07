// 평가구분 지표 목록의 모아 보기 값(순수): 전체 쪽수(배정 합·초안 어림 합·한도)와 지표 초안의 【확인: …】 자리표시.
// 초안 어림 쪽은 작업대 분량 칩(app/(app)/evals/[unit]/derive.ts volumeLine)과 같은 셈(mgSpecHeight ÷ 한 쪽 높이 — 시험이 대조),
// 자리표시는 카드 경평 「채울 것」(lib/reports/todo-board.ts)과 같은 규칙(needsIn(sectionText) — 초안마다 같은 이름은 한 번).

import { needsIn } from "../reports/actuals.ts";
import { blockTexts } from "../reports/blocks.ts";
import { mgSpecHeight } from "../reports/business-layout.ts";
import { PAGE_MM } from "../reports/fit.ts";
import { type ReportSectionSpec, sectionText } from "../reports/section.ts";
import { evPageMm } from "./engine.ts";
import type { PageFormat } from "./page-format.ts";

/** 초안 한 건의 어림 쪽(블록이 없으면 null) */
export function draftPages(spec: ReportSectionSpec | null, fmt: PageFormat | null): number | null {
  if (!spec?.blocks?.length) return null;
  return mgSpecHeight(spec) / (spec.mg?.pageMm || evPageMm(fmt ?? {}) || PAGE_MM.height);
}

export interface PageTotals {
  /** 지표 쪽 배정 합(배정 없는 지표는 뺌) */
  assigned: number;
  /** 초안 어림 합 · 어림에 든 초안 수 */
  draft: number;
  drafts: number;
  /** 평가구분 전체 쪽수 한도(숫자를 못 읽었으면 null)와 원문 */
  limit: number | null;
  limitRaw: string;
  /** 지표 쪽에 안 드는 장 수(표지·요약·계량 등 — 앱이 쓰지 않음) */
  outside: number;
  overAssigned: boolean;
  overDraft: boolean;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * meta = eval_kind_settings.meta(totalPagesLimit {raw, value} · extraChapters[].counted).
 * 합은 지표 본문만이라 한도가 더 넓어도(앱이 안 쓰는 장 포함) 「넘음」은 늘 참 — 「한도 안」이라고는 판정하지 않음
 */
export function pageTotals(assigned: ReadonlyArray<number | null>, drafts: ReadonlyArray<number | null>, meta: unknown): PageTotals {
  const { totalPagesLimit, extraChapters } = obj(meta);
  const { raw, value } = obj(totalPagesLimit);
  const limit = typeof value === "number" && value > 0 ? value : null;
  const made = drafts.filter((n): n is number => n !== null);
  const a = r1(assigned.reduce<number>((s, n) => s + (n ?? 0), 0));
  const d = r1(made.reduce((s, n) => s + n, 0));
  return {
    assigned: a,
    draft: d,
    drafts: made.length,
    limit,
    limitRaw: typeof raw === "string" ? raw.trim() : "",
    outside: Array.isArray(extraChapters) ? extraChapters.filter((c) => obj(c).counted !== true).length : 0,
    overAssigned: limit !== null && a > limit,
    overDraft: limit !== null && d > limit,
  };
}

/** 지표 한 줄의 분량 칸(목록 「초안」 칸): 「어림/배정쪽」 — 판정(off)은 작업대 분량 칩(derive.ts volumeLine)과 같은 ±25% 규칙. 어림이 없으면 null */
export interface UnitVolume {
  text: string;
  title: string;
  off: boolean;
}

/** pages = draftPages(통계 「초안 어림 합」에 더하는 값 그대로), assigned = 지표 쪽 배정 */
export function unitVolume(pages: number | null, assigned: number | null): UnitVolume | null {
  if (pages === null) return null;
  const has = typeof assigned === "number" && assigned > 0;
  return {
    text: has ? `${r1(pages)}/${assigned}쪽` : `${r1(pages)}쪽`,
    title: has ? `초안 어림 ${r1(pages)}쪽 / 배정 ${assigned}쪽 — 작업대 분량 칩과 같은 어림` : `초안 어림 ${r1(pages)}쪽(쪽 배정 없음)`,
    off: has ? Math.abs(pages - assigned) / assigned > 0.25 : false,
  };
}

/** 목록 위 한 줄(쪽수): 넘으면 경고, 아니면 지표 본문 합 한 마디. 긴 원문(한도 원문·세지 않는 장)은 title. 보일 것이 없으면 null(PageNote와 같은 조건) */
export function pageNote(t: PageTotals): { text: string; title: string; over: boolean } | null {
  const over = [t.overAssigned && `쪽 배정 합 ${t.assigned}쪽`, t.overDraft && `초안 어림 합 ${t.draft}쪽`].filter(Boolean).join(" · ");
  if (!over && !(t.limitRaw && t.outside)) return null;
  if (over) {
    return { text: `${over} — 한도 ${t.limit}쪽 넘음`, title: `${over}이 전체 쪽수 한도 ${t.limit}쪽을 넘습니다${t.limitRaw ? ` — 한도 원문: ${t.limitRaw}` : ""}`, over: true };
  }
  return {
    text: `본문 ${t.assigned}${t.limit !== null ? `/${t.limit}` : ""}쪽 · 초안 어림 ${t.draft}쪽`,
    title: `합은 지표 본문만 셉니다(앱이 쓰지 않는 장 ${t.outside}개 제외) — 한도 원문: ${t.limitRaw}`,
    over: false,
  };
}

export interface TodoPlace {
  /** 블록 순번(1부터 — 작업대의 「N번 블록」), 블록 밖(추진성과 등)이면 null */
  block: number | null;
  title: string;
  needs: string[];
}

export interface TodoGroup {
  /** 평가내용 번호(블록 밖·절을 모르면 null) */
  evalNo: number | null;
  evalTitle: string;
  places: TodoPlace[];
}

export interface UnitTodos {
  count: number;
  groups: TodoGroup[];
}

/** 초안 한 건의 자리표시를 평가내용 → 블록으로. 같은 이름은 처음 나온 블록에 한 번만 */
export function unitTodos(spec: ReportSectionSpec): UnitTodos {
  const all = needsIn(sectionText(spec));
  const seen = new Set<string>();
  const parts = new Map((spec.mg?.parts ?? []).map((p) => [p.key, p]));
  const groups: TodoGroup[] = [];
  const add = (evalNo: number | null, evalTitle: string, place: TodoPlace) => {
    let g = groups.find((x) => x.evalNo === evalNo);
    if (!g) groups.push((g = { evalNo, evalTitle, places: [] }));
    g.places.push(place);
  };
  (spec.blocks ?? []).forEach((b, i) => {
    const needs = needsIn(blockTexts(b).join("\n")).filter((n) => !seen.has(n));
    if (!needs.length) return;
    for (const n of needs) seen.add(n);
    const p = parts.get(spec.mg?.at?.[i] ?? "");
    add(p?.evalNo ?? null, p?.evalTitle ?? "", { block: i + 1, title: b.title || b.label || p?.title || p?.themeTitle || "", needs });
  });
  const rest = all.filter((n) => !seen.has(n));
  if (rest.length) add(null, "", { block: null, title: "블록 밖(제목·추진성과 등)", needs: rest });
  return { count: all.length, groups };
}
