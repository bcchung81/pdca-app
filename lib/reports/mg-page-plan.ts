// 경영관리 목차·쪽 배정(결정론, 순수) — 지표 총 쪽수는 작성분량(규정 — mg-volume.ts, 2026-10-12 사용자 결정), 평가내용·과제로 나눈 값은 앱이 어림한 배정(성과관리팀이 고침).
// 2025 지표별 보고서(공통 지식 rpt25-mg-NN)의 「세부평가내용별」 장 쪽 수(인쇄 쪽 — 간지·빈 쪽 제외)를 평가내용마다 나누고(한 쪽에 평가내용이 둘이면 반씩 — mgPageRef),
// 2026-12-08부터 평가내용 쪽·내용 장·총량은 '26 작성분량 연계표(mg-plan26.ts — withMgPlan26)가 정하고 2025 쪽은 참고(pages2025·body2025)로만 남음.
// 카드 ↔ 평가내용 대응(MG_CARD_EVALS — 연계표의 기본 카드)으로 과제마다 0.5쪽 단위로 나눔(2026-10-10 사용자 결정 「2안」).
// 목차 1단 = 평가내용(카드의 첫 평가내용), 2단 = 둘 이상 걸칠 때만 「평가내용 1·3에 걸침」. 저장은 주요사업과 같은 report_outline.

import { evalsFor } from "./mg-outline.ts";
import { MG_OUTSIDE_REPORT, MG_REPORT_MOVES, type MgItem } from "./mg-items.ts";
import type { MgPlan26 } from "./mg-plan26.ts";
import type { OutlineRow } from "./outline.ts";

/** 2025 보고서 조각 하나의 쪽 정보(knowledge_chunks — meta.chapter·eval_no·eval_title·printed_pages, pdf_page_start·end) */
export interface MgPageChunk {
  chapter: string;
  evalNo: number | null;
  evalTitle: string;
  start: number | null;
  end: number | null;
  /** 인쇄 쪽 번호(쪽 꼬리표 — meta.printed_pages). 간지·표지 조각은 빈 목록 */
  printed?: number[] | null;
}

/** 평가내용 하나의 쪽 수(2025 쪽을 나눈 소수 — 표시는 0.5쪽 단위로. '26 연계표를 얹었으면(withMgPlan26) 표 값이고 2025 값은 pages2025) */
export interface MgEvalPages {
  no: number;
  title: string;
  pages: number;
  pages2025?: number;
  /** 편람 항목표에서 더한 2025에 없는 평가내용(withMgItems — 0쪽, 담당 카드 몫 안에서 씀). 없으면 2025 평가내용 */
  added?: true;
  /** 담당 미정 항목의 후보 카드(mg-items.ts MG_ITEM_CANDIDATES — 목차 「카드 없는 평가내용」 줄). 없으면 후보 없음 */
  candidates?: string[];
}

/**
 * 지표 하나의 쪽 기준: 2025 전체 PDF 쪽·본문(인쇄 쪽 — 카드가 쓰는 쪽, 작성분량을 적용하면 본문 예산)·그 밖(전체 − 본문: 표지·간지·내용 장)·그중 본문 아닌 내용 장(인쇄 쪽)·평가내용별.
 * volume·body2025는 '26 연계표를 얹은 뒤(withMgPlan26)에만
 */
export interface MgPageRef {
  total: number;
  body: number;
  common: number;
  content: number;
  evals: MgEvalPages[];
  volume?: number;
  body2025?: number;
  /** 2025 지표관리 방향 장 쪽(MG-1만 3쪽 — 본문과 겹치지 않는 인쇄 쪽, content에 들어 있음). 없으면 생략 — 이 앱이 쓰지 않는 장이라 조판의 카드 밖 부분 쪽 비교(content − direction)에서 뺌 */
  direction?: number;
}

/** 세부평가내용별 장(절·대주제 본문) — lib/knowledge/parsers/report25-mg.ts의 chapter 값 */
const BODY_CHAPTERS = new Set(["detail", "detail_theme"]);
/** 본문 아닌 내용 장(지표관리 방향·지적사항 조치실적·전년 대비·성과분석 및 환류) — 표지(cover)·간지처럼 내용이 아닌 쪽은 작성분량에 안 들어가 빼지 않음 */
const CONTENT_CHAPTERS = new Set(["direction", "findings", "prior", "outcome"]);

/** 조각이 차지한 쪽: 인쇄 쪽으로 셀 때는 인쇄 쪽 번호(없으면 어디에도 안 셈 — 간지·표지·빈 쪽), 아니면 PDF 쪽 범위 */
const pagesOf = (c: MgPageChunk, printed: boolean): number[] =>
  printed ? (c.printed ?? []) : c.start && c.end ? Array.from({ length: c.end - c.start + 1 }, (_, i) => c.start! + i) : [];

/**
 * 2025 지표 보고서 조각 → 쪽 기준. 본문·내용 장은 인쇄 쪽 번호로 셈(2026-10-12 — 2025 본문 = 인쇄 쪽 기준, 간지·빈 쪽 제외: PDF 쪽으로 세면
 * 두 칸 지표(안전 및 재난관리·조직 및 인적자원관리)의 두 번째 칸 간지·표지 2쪽이 본문에 섞였음). 인쇄 쪽 정보가 한 조각에도 없으면(옛 데이터·시험 픽스처) PDF 쪽으로.
 * 본문 쪽마다 그 쪽에 걸친 평가내용 수로 나눠 셈(합 = 본문 쪽 수), 내용 장 쪽은 본문과 겹치지 않는 쪽만. total은 PDF 쪽 수(common = total − 본문)
 */
export function mgPageRef(chunks: MgPageChunk[]): MgPageRef {
  const printed = chunks.some((c) => c.printed?.length);
  const total = Math.max(0, ...chunks.map((c) => c.end ?? 0));
  const body = chunks.filter((c) => BODY_CHAPTERS.has(c.chapter)).map((c) => ({ ...c, at: new Set(pagesOf(c, printed)) }));
  const titles = new Map<number, string>();
  for (const c of body) if (c.evalNo !== null && c.evalTitle && !titles.has(c.evalNo)) titles.set(c.evalNo, c.evalTitle);
  const pages = new Map<number, number>();
  const bodyPages = new Set<number>();
  for (const c of body) for (const p of c.at) bodyPages.add(p);
  for (const p of bodyPages) {
    const here = [...new Set(body.filter((c) => c.evalNo !== null && c.at.has(p)).map((c) => c.evalNo!))];
    for (const e of here) pages.set(e, (pages.get(e) ?? 0) + 1 / here.length);
  }
  const evals = [...pages].sort((a, b) => a[0] - b[0]).map(([no, n]) => ({ no, title: titles.get(no) ?? "", pages: Math.round(n * 100) / 100 }));
  const contentPages = new Set<number>();
  for (const c of chunks) if (CONTENT_CHAPTERS.has(c.chapter)) for (const p of pagesOf(c, printed)) if (!bodyPages.has(p)) contentPages.add(p);
  const directionPages = new Set<number>();
  for (const c of chunks) if (c.chapter === "direction") for (const p of pagesOf(c, printed)) if (!bodyPages.has(p)) directionPages.add(p);
  return { total, body: bodyPages.size, common: total - bodyPages.size, content: contentPages.size, evals, ...(directionPages.size ? { direction: directionPages.size } : {}) };
}

/**
 * 쪽 기준에 '26 작성분량 연계표(mg-plan26.ts — 2026-12-08 사용자 결정)를 얹음: 표의 평가내용 쪽 = 표 값(2025 쪽은 pages2025 — 2025에 없던 항목은 없음),
 * 표에만 있는 평가내용은 더함(제목은 없음 — 보통 withMgItems가 먼저 더해 둠), 본문 = 표 평가내용 합(2025 본문은 body2025), 내용 장 = 표 값, volume = 총량
 */
export function withMgPlan26(ref: MgPageRef, plan: MgPlan26): MgPageRef {
  const pagesOf = (no: number) => plan.evals[no];
  const evals: MgEvalPages[] = ref.evals.map((e) => (pagesOf(e.no) === undefined ? e : { ...e, pages: pagesOf(e.no), ...(e.added ? {} : { pages2025: e.pages }) }));
  for (const [no, pages] of Object.entries(plan.evals)) if (!evals.some((e) => e.no === Number(no))) evals.push({ no: Number(no), title: "", pages, added: true });
  const body = Object.values(plan.evals).reduce((n, v) => n + v, 0);
  return { ...ref, body, body2025: ref.body, content: plan.content, volume: plan.total, evals: evals.sort((a, b) => a.no - b.no) };
}

/**
 * 쪽 기준에 편람 항목표('26 번호 — mg-items.ts, 2026-11-19 사용자 결정 D3)를 얹음: 평가내용 제목은 항목표 제목(같음 = 2025 제목, 수정·신설 = 편람 문구)으로,
 * 2025에 없는 항목은 0쪽으로 더함(작성분량 불변 — 담당 카드가 있으면 그 카드 몫 안에서 쓰고, 없으면 목차 「카드 없는 평가내용」에 「자료 필요」). 항목표에 없는 2025 평가내용은 그대로 둠.
 * 담당 미정 항목의 후보 카드도 붙임. 항목표가 없으면 그대로
 */
export function withMgItems(ref: MgPageRef, items: readonly MgItem[]): MgPageRef {
  if (!items.length) return ref;
  const evals: MgEvalPages[] = ref.evals.map((e) => {
    const it = items.find((x) => x.no === e.no);
    return it ? { ...e, title: it.title, ...(it.candidates.length ? { candidates: [...it.candidates] } : {}) } : e;
  });
  for (const it of items) if (!evals.some((e) => e.no === it.no)) evals.push({ no: it.no, title: it.title, pages: 0, added: true, ...(it.candidates.length ? { candidates: [...it.candidates] } : {}) });
  return { ...ref, evals: evals.sort((a, b) => a.no - b.no) };
}

/** 목차 「카드 없는 평가내용」 줄의 꼬리: 2025에 없는 항목·담당 미정이면 「자료 필요 — 담당 카드 없음(후보 …)」, 아니면 빈 글 */
export function orphanNote(e: MgEvalPages): string {
  if (!e.added && !e.candidates?.length) return "";
  return `자료 필요 — 담당 카드 없음${e.candidates?.length ? `(후보 ${e.candidates.join("·")})` : ""}`;
}

/** 0.5쪽 단위로 반올림(표시용) */
export const halfPage = (n: number) => Math.round(n * 2) / 2;

/** 목차 1단 글 「평가내용 N. 제목」에서 평가내용 번호 */
export function evalNoOf(section: string): number | null {
  const m = /^평가내용 (\d+)\./.exec(section);
  return m ? Number(m[1]) : null;
}

const taskKey = (t: string) => t.split("-").map((x) => Number(x) || 0);
const byTask = (a: string, b: string) => {
  const [x, y] = [taskKey(a), taskKey(b)];
  return x[0] - y[0] || (x[1] ?? 0) - (y[1] ?? 0);
};

/** 지표 하나의 배정안: 목차 행(카드마다) + 카드가 없는 평가내용(참고 — 성과관리팀이 쓰는 자리) */
export interface MgOutlinePlan {
  rows: OutlineRow[];
  /** 카드가 하나도 대응하지 않는 평가내용 */
  orphan: MgEvalPages[];
  /** 옮겨 온 카드(MG_REPORT_MOVES)만 맡은 평가내용에서 고정 쪽을 빼고 남아 배정하지 않은 쪽(합 — 없으면 0) */
  open: number;
}

/**
 * 배정안: 평가내용마다 쪽('26 연계표 값 — withMgPlan26, 표가 없으면 2025 쪽)을 그 평가내용에 대응한 카드 수로 똑같이 나누고 카드마다 더함 → 0.5쪽 단위(카드당 0.5~10쪽, 큰 나머지 순으로 합을 맞춤).
 * 카드 ↔ 평가내용은 evalsFor(MG_CARD_EVALS ∩ 2025 평가내용, 없으면 그 지표의 평가내용 모두 — 혁신가점 12·13).
 * 본보고서 밖 카드(MG_OUTSIDE_REPORT — 2026-12-02)는 어떤 평가내용도 맡지 않고 맨 뒤 행 「본보고서 밖 — 이름」·0쪽·included false. 그런 카드가 없으면 출력은 예전과 같음.
 * 다른 지표에서 옮겨 온 카드(MG_REPORT_MOVES — 2026-12-08, cards에 넘긴 경우)는 고정 쪽: 그 평가내용 쪽에서 고정 쪽을 먼저 빼고 남는 쪽을 기본 카드가 나눔
 * (기본 카드가 없으면 남는 쪽은 배정 없음 — open, 그 평가내용은 orphan이 아님). 옮겨 온 카드가 없으면 출력은 예전과 같음
 */
export function buildMgOutline(unit: string, ref: MgPageRef, cards: Array<{ id: string; taskNo: string }>): MgOutlinePlan {
  const nos = ref.evals.map((e) => e.no);
  const sorted = [...cards].sort((a, b) => byTask(a.taskNo, b.taskNo));
  const outside = sorted.filter((c) => MG_OUTSIDE_REPORT[c.taskNo]);
  const list = sorted.filter((c) => !MG_OUTSIDE_REPORT[c.taskNo]).map((c) => ({ ...c, evals: evalsFor(c.taskNo, nos) }));
  const fixedOf = (c: { taskNo: string }) => (MG_REPORT_MOVES[c.taskNo]?.unit === unit ? MG_REPORT_MOVES[c.taskNo].pages : null);
  const moved = list.filter((c) => fixedOf(c) !== null);
  const base = list.filter((c) => fixedOf(c) === null);
  const raw = new Map(base.map((c) => [c.id, 0]));
  const orphan: MgEvalPages[] = [];
  let open = 0;
  for (const e of ref.evals) {
    const holders = base.filter((c) => c.evals.includes(e.no));
    const fixed = moved.filter((c) => c.evals.includes(e.no)).reduce((n, c) => n + fixedOf(c)! / c.evals.length, 0);
    const rest = Math.max(0, e.pages - fixed);
    if (!holders.length) {
      if (fixed > 0) open += rest;
      else orphan.push(e);
      continue;
    }
    for (const c of holders) raw.set(c.id, raw.get(c.id)! + rest / holders.length);
  }
  // 0.5쪽(반쪽) 단위: 내림 뒤 남는 반쪽을 나머지가 큰 카드부터 — 합이 반올림한 전체와 같게, 카드마다 최소 반쪽·최대 20반쪽(report_outline 10쪽)
  const target = Math.round([...raw.values()].reduce((n, v) => n + v, 0) * 2);
  const halves = new Map(base.map((c) => [c.id, Math.min(20, Math.max(1, Math.floor(raw.get(c.id)! * 2)))]));
  let rest = target - [...halves.values()].reduce((n, v) => n + v, 0);
  for (const c of [...base].sort((a, b) => (raw.get(b.id)! * 2 - Math.floor(raw.get(b.id)! * 2)) - (raw.get(a.id)! * 2 - Math.floor(raw.get(a.id)! * 2)) || byTask(a.taskNo, b.taskNo))) {
    if (rest <= 0) break;
    if (halves.get(c.id)! >= 20) continue;
    halves.set(c.id, halves.get(c.id)! + 1);
    rest--;
  }
  for (const c of moved) halves.set(c.id, Math.round(fixedOf(c)! * 2));
  const title = (no: number) => ref.evals.find((e) => e.no === no)?.title ?? "";
  const ordered = [...list].sort((a, b) => (a.evals[0] ?? 0) - (b.evals[0] ?? 0) || byTask(a.taskNo, b.taskNo));
  const rows: OutlineRow[] = ordered.map((c, i) => {
    const first = c.evals[0];
    return {
      card_id: c.id,
      eval_unit_id: unit,
      section: first ? `평가내용 ${first}. ${title(first)}`.trim() : "평가내용 미지정",
      subsection: c.evals.length > 1 ? `평가내용 ${c.evals.join("·")}에 걸침` : null,
      sort: i,
      pages: halves.get(c.id)! / 2,
    };
  });
  for (const c of outside) rows.push({ card_id: c.id, eval_unit_id: unit, section: `본보고서 밖 — ${MG_OUTSIDE_REPORT[c.taskNo]}`, subsection: null, sort: rows.length, pages: 0, included: false });
  return { rows, orphan, open: halfPage(open) };
}

/** 평가내용 하나의 예산·배정(목차 화면 — mgEvalShortfalls) */
export interface MgEvalAssign {
  no: number;
  title: string;
  /** 예산(halfPage(평가내용 쪽)) */
  budget: number;
  /** 배정(걸친 카드 몫까지 — 0.1쪽 반올림) */
  assigned: number;
  /** 그 평가내용을 맡은 카드(목차에서 뺀 카드 포함) 과제번호 */
  cards: string[];
  /** 배정 < 예산 − 1(지표 단위 mgBudgetState와 같은 1쪽 관용) */
  short: boolean;
}

/**
 * 평가내용별 예산 vs 배정(2026-12-02 사용자 결정 — 목차 1단은 카드의 첫 평가내용이라 둘 이상 걸친 카드의 뒤 평가내용 몫이 안 보였음): 넣은 카드(included, 본보고서 밖 제외)마다
 * 그 카드 쪽을 맡은 평가내용들(evalsFor)에 그 평가내용 예산 비율로 나눠(예산이 모두 0이면 똑같이) 평가내용마다 더함. 맡은 카드가 하나도 없는 평가내용(목차 「카드 없는 평가내용」 줄)은 빼고 돌려줌
 */
export function mgEvalShortfalls(ref: MgPageRef, cards: Array<{ taskNo: string; pages: number; included: boolean }>): MgEvalAssign[] {
  const nos = ref.evals.map((e) => e.no);
  const budget = new Map(ref.evals.map((e) => [e.no, halfPage(e.pages)]));
  const held = cards.filter((c) => !MG_OUTSIDE_REPORT[c.taskNo]).map((c) => ({ ...c, evals: evalsFor(c.taskNo, nos) }));
  const sum = new Map<number, number>();
  for (const c of held) {
    if (!c.included || !c.evals.length) continue;
    const w = c.evals.reduce((n, no) => n + budget.get(no)!, 0);
    for (const no of c.evals) sum.set(no, (sum.get(no) ?? 0) + (w > 0 ? (c.pages * budget.get(no)!) / w : c.pages / c.evals.length));
  }
  return ref.evals
    .map((e) => {
      const assigned = Math.round((sum.get(e.no) ?? 0) * 10) / 10;
      const b = budget.get(e.no)!;
      return { no: e.no, title: e.title, budget: b, assigned, cards: held.filter((c) => c.evals.includes(e.no)).map((c) => c.taskNo), short: assigned < b - 1 };
    })
    .filter((x) => x.cards.length > 0);
}

/** 본문 예산 중 카드가 맡은 쪽(본문 − 카드 없는 평가내용 − 배정 없는 쪽(buildMgOutline open), 0.5쪽 단위) — 목차·쪽 배정과 사업 조판이 같은 값을 씀 */
export function mgCardPages(ref: MgPageRef, orphan: MgEvalPages[], open = 0): number {
  return halfPage(ref.body - orphan.reduce((n, e) => n + e.pages, 0) - open);
}

/** 배정 합과 카드가 맡은 본문 예산 비교 — ±1쪽 안이면 예산 수준 */
export function mgBudgetState(sum: number, ref: MgPageRef, orphan: MgEvalPages[], open = 0): "under" | "ok" | "over" {
  const base = mgCardPages(ref, orphan, open);
  if (sum < base - 1) return "under";
  if (sum > base + 1) return "over";
  return "ok";
}
