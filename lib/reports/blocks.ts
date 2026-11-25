// 과제별 초안 spec v3 「블록 목록」(순수). 2025 최종본 평가내용2 소항목 62개는 블록 종류·순서가 모두 달라(같은 짜임 0),
// 고정 행(추진배경·현황 및 문제점…)과 행↔도식 짝을 버리고 「블록을 이야기 순서대로 + 블록마다 선택 라벨」로 씁니다.
// 라벨이 있는 연속 블록은 한 사다리 표의 행이 되고(같은 라벨은 한 행), 라벨 없는 블록은 전폭입니다. 배치(전폭·단 띠·가로 반씩)는 블록의 layout·span(lib/reports/layout.ts).

import { z } from "zod";
import { type Descriptions, described } from "../prompts/template.ts";
import { PLAN_BAR } from "./actuals.ts";
import type { BlockLayout, BlockSpan } from "./layout.ts";
import type { LooseJson } from "../loose-json.ts";

type Json = LooseJson;

// strategy(전략체계도)·pdca(P·D·C·A 순환)는 2026-10-09 — 경영관리 평가내용 첫 「전략수립」 대주제·PDCA 체계 도식(분석 §8.3·§8.7)을 표·칸 4행으로 흉내 내던 것
/** 경영관리가 쓰는 블록 종류(두 트랙 공용 19종) — 경영관리 답 스키마(blockOutSchema·mg-outline.ts)의 종류 목록이라 늘리지 않음(경영관리 프롬프트·답 스키마 불변) */
export const MG_BLOCK_KINDS = ["bullets", "cards", "compare", "steps", "timeline", "hub", "voices", "define", "band", "banner", "quotes", "case", "chart", "subhead", "stats", "qa", "table", "strategy", "pdca"] as const;
/**
 * 블록 종류 전체 = 공용 19종 + 주요사업 전용 2종(2026-11-10 — 경평 초안 프레임워크 확장 계획 P5, frameworks.ts BIZ_ONLY_SHAPES):
 * matrix = 갈래 × 단계 행렬(열 = 갈래 2~4, 행 = 단계 2~4 — 필드는 수치 표처럼 items·cells, matrixRows), remap = 재편 매핑도(AS-IS 분류 ↔ TO-BE 분류 다대다 선 — rows, remapLinks).
 * 새 필드 없이 기존 답 필드를 다시 써서 공용 답 스키마 필드는 그대로
 */
export const BLOCK_KINDS = [...MG_BLOCK_KINDS, "matrix", "remap"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/**
 * 이야기 틀 20종 — ①~⑧은 2025 소항목에서, ⑨~⑪은 주요사업 프레임워크 한글 3개(실행과제 틀 36개)를 그려 8종에 안 잡히는 반복 짜임에서 뽑음(2026-10-10).
 * ⑫ AX 전환형은 2025 산업진흥군 타기관 보고서 짜임 분석에서 뽑음(2026-10-13 — KCA 2025 예시 없음).
 * ⑬~⑯(시범→확산·환류 개선·위험관리·안전·데이터 기반 의사결정)은 2026-11-04 사용자 승인으로 더함(KCA 2025 예시 없음).
 * ⑰~⑳(핵심키워드 연결·문제·원인별 해결·로드맵·대상별 맞춤)은 2026-11-09 성과관리팀 교육 자료로 더함(경평 초안 프레임워크 확장 계획 P1 — KCA 2025 예시 없음).
 * 구성안 AI는 이 중에서 주 틀과 보조 틀을 고름(2026-10-09 — 섞음 대신 주 + 보조)
 */
export const MAIN_STORIES = ["단계 전개형", "한계 극복·다자협업형", "이슈→해결책형", "현장 목소리형", "원스톱 통합형", "왜-어떻게형", "가치 축 분할형", "연혁·연도 사다리형", "기존→개선형", "구분표 중심형", "현황분석→대응형", "AX 전환형", "시범→확산형", "환류 개선형", "위험관리·안전형", "데이터 기반 의사결정형", "핵심키워드 연결형", "문제·원인별 해결형", "로드맵형", "대상별 맞춤형"] as const;
export type MainStory = (typeof MAIN_STORIES)[number];
/** 이야기 틀(20종 + 섞음) — 짜임을 고르는 기준이자 형제 초안과 겹침을 보는 이름. 섞음은 옛 구성안·집필 답과 틀 갤러리(「AI가 주 + 보조를 고름」)에만 */
export const STORIES = [...MAIN_STORIES, "섞음"] as const;
export type Story = (typeof STORIES)[number];
export const isMainStory = (s: unknown): s is MainStory => (MAIN_STORIES as readonly string[]).includes(String(s));

/**
 * 갈래 반복 틀(2026-11-09, 경평 초안 프레임워크 확장 계획 D2): 갈래(라벨 행)마다 같은 모양을 되풀이하는 것이 맞는 틀 — 자료(적용사례 12·29·36장)가 같은 갈래를 같은 모양으로 되풀이하는 일관성을 요구함.
 * 이 틀에서는 서로 다른 갈래 라벨 행에 하나씩 쓴 같은 모양 반복을 다양성·같은 도식 반복 경고에서 뺌(diagram-hints.ts repeatedKinds·bizVarietyIssue). 이름은 MAIN_STORIES ⑰·⑱·⑳과 같은 글자
 */
export const BRANCH_REPEAT_STORIES: readonly string[] = ["핵심키워드 연결형", "문제·원인별 해결형", "대상별 맞춤형"];

/** 블록 칸(카드·단계·시기·기관·말풍선·인용 공용) */
export interface BlockCell {
  head: string;
  tag: string;
  bullets: string[];
  note: string;
  /**
   * 이 칸을 강조(전체 중 이 과제 범위 — steps·timeline 칸). 없음 = 강조 안 함. 그리기는 cellFocus(2026-11-09 P4 — 논리모형 steps:logic은 이 값을 보지 않고 칸 머리로 정함)
   */
  focus?: boolean;
}

/**
 * 그림 자리표시(사진·삽화·지도·시스템 화면·기관 로고) — 초안은 영역만 차지하고 「무엇을 보여줄 그림인지」만 적음, 담당자가 채움.
 * 2025 최종본 119~126쪽 실측(docs/analysis/2025-119-126-표현-분석.md): 소항목 11개 모두에 그림(28개)이 있고, 그림만 따로 선 경우는 없이
 * 글·도식 옆에 붙음 — 현황 양옆·칸 옆(left/right), 전후 비교 패널 안 또는 가운데(compare: left=As-Is·right=To-Be·center), 우수사례 상자 오른쪽,
 * 협업 가운데 로고(hub center). 시험·재정·제도 과제는 그림이 없는 소항목도 있음(사업2·3 표본)
 */
export const FIGURE_KINDS = ["photo", "illust", "map", "screen", "logo"] as const;
export type FigureKind = (typeof FIGURE_KINDS)[number];
export const FIGURE_LABEL: Record<FigureKind, string> = { photo: "사진", illust: "삽화", map: "지도", screen: "화면", logo: "로고" };
/** 크기 등급(가로×세로 mm, 2025 실측): S 칸 안 작은 사진 18~25×11~19 · M 현황 양옆·패널 안·사례 옆 28~35×18~25 · L 구성·가운데 삽화 45~47×22~44 · W 가로형 개념 삽화 79~90×17~27 · MAP 지도 25~49×32~66 */
export const FIGURE_SIZES = ["S", "M", "L", "W", "MAP"] as const;
export type FigureSize = (typeof FIGURE_SIZES)[number];
export const FIGURE_MM: Record<FigureSize, { w: number; h: number }> = { S: { w: 20, h: 15 }, M: { w: 32, h: 20 }, L: { w: 46, h: 24 }, W: { w: 80, h: 20 }, MAP: { w: 30, h: 40 } };
/** 로고 한 개 크기(2025: 기관 로고 18~24×8~11) — 로고 묶음은 기관 수만큼 넓어짐(logoMm) */
export const LOGO_MM = { w: 22, h: 10 } as const;
/** 로고 묶음 서술의 기관 이름들(「해양경찰청･KCA･KOMSA 기관 로고」 → 3곳) */
export const logoNames = (desc: string) =>
  desc
    .replace(/(기관\s*)?로고(\s*묶음)?/g, "")
    .split(/[･·,、/+]|\s및\s|\s와\s|\s과\s/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2);
/** 로고 묶음 폭: 기관 하나에 12mm + 여백 10mm, 46mm까지(협업 가운데 칸 폭) */
const logoMm = (desc: string) => ({ w: Math.min(46, 10 + 12 * Math.max(2, logoNames(desc).length)), h: LOGO_MM.h });
export const FIGURE_POS = ["left", "right", "center"] as const;
export type FigurePos = (typeof FIGURE_POS)[number];
export interface Figure {
  kind: FigureKind;
  /** 보여줄 내용(간단 서술 — 「설악산 음영구간 현장 측정 차량」) */
  desc: string;
  pos: FigurePos;
  size: FigureSize;
}
/** 그림 한 개가 차지하는 폭·높이(mm) */
/** 도식 크기(mm). 모르는 크기 값은 M(AI 답 읽기와 같은 기본값 — 저장된 초안 JSON에 이상한 값이 있어도 화면이 오류로 끝나지 않게, 2026-11-17 웹 취약점 점검 W6) */
export const figureMm = (f: Figure) => (f.kind === "logo" ? logoMm(f.desc) : Object.hasOwn(FIGURE_MM, f.size) ? FIGURE_MM[f.size] : FIGURE_MM.M);
/** 그림 칸과 글 사이 간격(mm) */
export const FIGURE_GAP_MM = 2.5;

export interface Block {
  kind: BlockKind;
  /** 왼쪽 라벨(이야기 단계 이름). 비면 전폭 */
  label: string;
  title: string;
  variant: string;
  text: string;
  items: string[];
  cells: BlockCell[];
  rows: Array<{ key: string; before: string[]; after: string[] }>;
  series: Array<{ label: string; value: string }>;
  badge: string;
  /** 그림 자리표시(블록마다 2개까지). 이 기능 전 초안은 없음 */
  figures?: Figure[];
  /** 배치(내용 아닌 필드 — lib/reports/layout.ts): 없음 = 라벨 사다리, full = 전폭, stage = 단 띠. 이 기능(2026-10-12) 전 초안은 없음 */
  layout?: BlockLayout;
  /** 폭(내용 아닌 필드): half = 다음 블록과 가로 반씩. 없으면 그릇 폭 전부 */
  span?: BlockSpan;
  /**
   * 보고서 연도(내용 아닌 필드 — 로드맵 표 table:roadmap에만, 코드가 넣음: 집필·다시 점검 때 초안 연도 — section.ts verifySection·recheckSection).
   * 올해 열 판정(roadmapCols)이 열 머리 연도와 견주는 값. AI 답 필드가 아님. 없으면 연도 없이 판정(roadmapCols 규칙)
   */
  year?: number;
}

/** kind별 모양 — 목록 밖이면 첫째 */
export const VARIANTS: Partial<Record<BlockKind, readonly string[]>> = {
  // vs = 두 입장·두 방식을 맞세우는 2칸(2025 1-4 가·사업3 기금수입)
  cards: ["plus", "arrow", "plain", "vs"],
  // diag = 진단 ▶ 처방 짝(2026-10-13 — panels와 같은 두 패널, 꼬리표만 「현황·문제」 ▶ 「추진방향」)
  compare: ["table", "panels", "diag"],
  // 단계·시기 모양(2026-11-09 — 경평 초안 프레임워크 확장 계획 P4, 주요사업만 — frameworks.ts BIZ_ONLY_SHAPES): logic = 논리모형(투입 → 활동 → 산출 → 결과 → 영향 — 결과·영향 칸은 코드가 강조, cellFocus),
  // funnel = 깔때기(단계마다 폭이 줄어드는 띠 + 오른쪽 집계 기준 칸), layers = 다층 차단(1차 ~ n차 세로 층), status = 진행 상태(칸 tag를 완료·진행·예정으로 — statusTag)
  steps: ["row", "zigzag", "logic", "funnel", "layers"],
  timeline: ["chevron", "dots", "status"],
  // 우수사례·협업 구조 모양(2026-11-09 — 경평 초안 프레임워크 확장 계획 P4 뒤 절반, 주요사업만 — frameworks.ts BIZ_ONLY_SHAPES). 첫째 빈 글 = 예전 상자 그대로.
  // case: steps = 사례 안 STEP 흐름(items = 단계 2~4줄 「단계 이름 | 내용」), quote = 인용 + 결과 띠(items[0] = 근거 원문 인용 「화자 | 인용」, 뒤 줄 = 결과 띠 1~2 — 인용은 원문 대조, cleanBlocks)
  // hub: row = 정부 ─ KCA ─ 민간 가로형(가운데 = cells[0], 기관을 양옆에 한 줄로), converge = 여러 기관·활동 → 아래 가운데 결과 칸으로 모임(공동 결과는 가운데 칸 불릿)
  case: ["", "steps", "quote"],
  hub: ["", "row", "converge"],
  // 표 모양(2026-10-12 — 2025 경영관리 보고서 빈출, 분석 「블록 어휘 수준」 표): 빈 글 = 수치·구분표(예전 그대로), result = 오른쪽 「추진실적」 칸(머리만 어둡게 — 2026-10-29),
  // bars = 값 칸 옆 가로 막대(길이는 코드가 셈 — tableBars), chevron = 열 머리가 단계 화살표, ladder = 2단 라벨(큰 라벨 안 하위 라벨 + 내용),
  // roadmap = 다년 로드맵(2026-11-09 — ⑲ 로드맵형, 쉐브론 머리 + 올해 열 강조·뒤 열 「계획」 표지 — roadmapCols가 열 머리 연도로 정함),
  // cascade = 2단 라벨 흐름 표(2026-11-09 P4 — ladder와 같은 칸 + 큰 라벨 묶음 사이 ▼, 주요사업만. ladder 초안의 출력은 그대로)
  table: ["", "result", "bars", "chevron", "ladder", "roadmap", "cascade"],
};

/** 열 머리가 단계 화살표인 표(쉐브론 머리·로드맵) — 그리기·판면 어림·한글이 같은 화살표 머리를 씀 */
export const isChevronTable = (b: Pick<Block, "kind" | "variant">) => b.kind === "table" && (b.variant === "chevron" || b.variant === "roadmap");

/** 열 머리의 연도(두 자리): ’26·'26 · 2026 · 26년, 「’25~’27」처럼 물결·줄표로 이은 두 연도는 그 사이 해까지. 올해·금년은 now로 */
function headYears(head: string): { years: number[]; now: boolean } {
  const re = /[’'‘](\d{2})(?!\d)|(?<!\d)20(\d{2})(?!\d)|(?<![\d.])(\d{2})\s?년/g;
  const hits = [...head.matchAll(re)].map((m) => ({ y: Number(m[1] ?? m[2] ?? m[3]), at: m.index, end: m.index + m[0].length }));
  const years = new Set(hits.map((h) => h.y));
  hits.forEach((h, i) => {
    const next = hits[i + 1];
    if (next && next.y > h.y && /^\s*[~∼\-–]\s*$/.test(head.slice(h.end, next.at))) for (let y = h.y + 1; y < next.y; y++) years.add(y);
  });
  return { years: [...years], now: /올해|금년/.test(head) };
}

/**
 * 로드맵 표(table:roadmap)의 올해 열·「계획」 열(결정론 — AI가 정하지 않음). 값 열 순번 k = items[k + 1](items[0]은 행 머리 열).
 *  · 올해 열(now) = 머리에 「올해·금년」이 있거나 머리 연도가 보고서 연도(year)와 같은 첫 열
 *  · 머리에 연도·올해가 하나도 없으면 마지막 열이 올해(연도 흐름 timeline:chevron의 「마지막이 올해」와 같은 규칙)
 *  · 계획 열(plan) = 올해 열 뒤의 열 전부. 올해 열이 없으면(머리 연도가 보고서 연도와 안 맞음) 머리 연도가 모두 보고서 연도보다 뒤인 열만
 *  · 보고서 연도를 모르는데(year 없음) 머리에 연도만 있으면 어느 열도 정하지 않음(now −1 — 강조·표지 없음)
 */
export function roadmapCols(items: string[], year?: number): { now: number; plan: boolean[] } {
  const heads = items.slice(1).map(headYears);
  const yy = year ? year % 100 : null;
  let now = heads.findIndex((h) => h.now || (yy !== null && h.years.includes(yy)));
  if (now < 0 && !heads.some((h) => h.now || h.years.length)) now = heads.length - 1;
  const plan = heads.map((h, k) => (now >= 0 ? k > now : yy !== null && h.years.length > 0 && Math.min(...h.years) > yy));
  return { now, plan };
}

/** 로드맵 열 머리 「계획」 표지를 붙이는가: 계획 열이고 머리에 「계획」이 이미 없을 때(그리기·어림·한글·원고가 같이 씀) */
export const ROADMAP_PLAN = "계획";
export const roadmapPlanMark = (head: string, plan: boolean) => plan && !head.includes(ROADMAP_PLAN);

/** 논리모형 칸 머리 중 강조할 것(결과·영향 — 성과·효과·Outcome·Impact 포함)과 뺄 것(산출·Output — 「산출 결과」도 산출) */
const LOGIC_FOCUS = /결과|영향|성과|효과|outcome|impact/i;
const LOGIC_OUTPUT = /산출|output/i;

/**
 * 칸마다 강조하는가(그리기 — section-html이 씀, 2026-11-09 P4 부분 강조). steps·timeline만 보고 그 밖 종류는 모두 false.
 *  · 논리모형(steps:logic): 코드가 칸 머리(tag + head)로 정함 — 결과·영향(성과·효과·Outcome·Impact) 칸, 산출(Output)이 든 머리는 뺌. AI·저장된 focus는 보지 않음
 *  · 그 밖 steps·timeline: 칸의 focus === true(AI가 근거로 고른 이 과제 범위 한 곳 — schema.md block.cells.focus)
 */
export function cellFocus(b: Pick<Block, "kind" | "variant" | "cells">): boolean[] {
  if (b.kind === "steps" && b.variant === "logic")
    return b.cells.map((c) => {
      const h = `${c.tag} ${c.head}`;
      return LOGIC_FOCUS.test(h) && !LOGIC_OUTPUT.test(h);
    });
  return b.cells.map((c) => (b.kind === "steps" || b.kind === "timeline") && c.focus === true);
}

/** 진행 상태 표지(timeline:status 칸 tag — 이 셋 또는 빈 글). 「예정」 칸 글·숫자는 계획(그리기는 옅은 머리·점선 칸 + 「예정」 표지) */
export const STATUS_TAGS = ["완료", "진행", "예정"] as const;
/** 칸 tag → 진행 상태(결정론, 모르면 빈 글): 예정·계획을 먼저 봄(「완료 예정」·「진행 예정」은 예정), 그다음 완료·종료·달성, 진행·추진 중·운영 중·시행 중 */
export function statusTag(raw: string): string {
  const s = raw.replace(/\s/g, "");
  if (/예정|계획/.test(s)) return "예정";
  if (/완료|완수|종료|달성/.test(s)) return "완료";
  if (/진행|추진중|운영중|시행중/.test(s)) return "진행";
  return "";
}

/** 다층 차단(steps:layers) 층 표지: 칸 tag가 있으면 그것, 없으면 「N차」(그리기·판면 어림·원고·한글이 같이 씀) */
export const layerMark = (c: Pick<BlockCell, "tag">, i: number) => c.tag.trim() || `${i + 1}차`;

/** 깔때기(steps:funnel) 단계 수치: 칸 머리·불릿에 숫자나 자리표시(【확인: …】)가 있어야 함(집계 기간 note의 숫자는 세지 않음) */
const FUNNEL_NUM = /\d|【확인:/;

/** 두 패널로 그리는 전후 비교(panels·diag — 같은 마크업·같은 판면 어림, 꼬리표만 다름) */
export const isPanelCompare = (b: Pick<Block, "kind" | "variant">) => b.kind === "compare" && (b.variant === "panels" || b.variant === "diag");

/** 2단 라벨 칸으로 그리는 표(ladder·cascade — 같은 칸·같은 정리, cascade는 큰 라벨 묶음 사이 ▼만 더함) */
export const isLadderTable = (b: Pick<Block, "kind" | "variant">) => b.kind === "table" && (b.variant === "ladder" || b.variant === "cascade");

/** 머리 줄(items) + 행마다 값 열(cells[].bullets = 열 순서 값)인 표 — 기본·막대·쉐브론. result·ladder(cascade)는 칸(cells[].bullets = 불릿)으로 씀 */
export const isGridTable = (b: Pick<Block, "kind" | "variant">) => b.kind === "table" && b.variant !== "result" && !isLadderTable(b);

/** 표 칸 값 → 막대용 수(앞 수치 + 단위). 자리표시·음수·0·수치가 둘 이상(괄호 밖)·수치로 시작하지 않는 글은 null */
function barNumber(raw: string): { value: number; unit: string } | null {
  if (/【확인:/.test(raw)) return null;
  const s = raw.replace(/\*\*/g, "").replace(/\^\{[^{}]*\}/g, "").trim();
  const m = /^(?:약\s*)?([-−△▽]?)\s*(\d[\d,]*(?:\.\d+)?)\s*([^\d\s()（）[\]~∼→,·･/]{0,4})(.*)$/.exec(s);
  if (!m || m[1]) return null;
  if (/\d/.test(m[4].replace(/\([^)]*\)|（[^）]*）/g, ""))) return null;
  const value = Number(m[2].replace(/,/g, ""));
  return value > 0 && Number.isFinite(value) ? { value, unit: m[3] } : null;
}

/**
 * PDCA 순환 칸 머리의 단계 표지: 칸 칩(tag)이 두 글자 이하면 그대로, 비었거나 길면 4칸은 P·D·C·A, 5·6칸(n — 주요사업 2026-11-09 P4)은 칸 번호 1~n
 * (P·D·C·A 넷을 다섯·여섯 단계에 나눠 붙이면 뜻이 어긋남). 2026-10-28 표본 카드: 칩 「Step 1」을 앞 두 글자로 잘라 「St」로 그림 — 화면·한글·개조식이 함께 씀
 */
export const pdcaMark = (tag: string, i: number, n = 4) => {
  const t = tag.trim();
  return t && [...t].length <= 2 ? t : n === 4 ? (["P", "D", "C", "A"][i] ?? "") : String(i + 1);
};

/**
 * PDCA 순환 6칸 고리 자리(2026-11-09 P4 — 그리기·옛 한글 렌더러가 같이 씀): 위 줄 1 ▶ 2 ▶ 3, 3 아래 ▼, 아래 줄 4 ◀ 5 ◀ 6(4가 3 아래), 1 아래 ▲.
 * 칸 순번 → [줄, 열](0부터 — 열은 칸 셋 자리 0·1·2)
 */
export const PDCA_RING: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 2],
  [1, 1],
  [1, 0],
];

/**
 * 갈래 × 단계 행렬(matrix — 2026-11-10 P5)의 행: items[0] = 구석 머리(빈 글이면 그리기가 「구분」), items[1..] = 행(단계) 머리 —
 * 열(갈래)은 cells(head 갈래 이름, bullets[k] = 행 k의 칸 값 한 명제 — 자리를 지켜 빈 칸은 빈 글). 그리기·판면 어림·원고·한글이 같이 씀
 */
export const matrixRows = (b: Pick<Block, "items">) => b.items.slice(1);
/** 행렬 구석 머리(비면 「구분」) */
export const matrixCorner = (b: Pick<Block, "items">) => b.items[0]?.trim() || "구분";
/** 행렬 열 머리 앞 갈래 번호(①~④ — 코드가 붙임, AI가 앞에 적은 동그라미 번호는 걷음) */
export const MATRIX_NO = "①②③④";
export const MATRIX_LEAD = /^\s*[①-⑳❶-❿➀-➓]\s*/;

/**
 * 재편 매핑도(remap — 2026-11-10 P5): rows[j] = TO-BE 분류 하나(key 이름, before = 그 TO-BE로 모인 AS-IS 분류 이름들 — 여러 TO-BE에 같은 이름이 나오면 다대다, after = TO-BE 설명 1~2줄).
 * 왼쪽 열(from) = before에 나온 AS-IS 이름을 처음 나온 순서로 한 번씩, 선(links) = [AS-IS 순번, TO-BE 순번]. 이름은 앞뒤 공백만 걷고 글자가 같아야 같은 분류
 */
export function remapLinks(rows: Block["rows"]): { from: string[]; links: Array<[number, number]> } {
  const from: string[] = [];
  const links: Array<[number, number]> = [];
  rows.forEach((r, j) => {
    for (const raw of r.before) {
      const name = raw.trim();
      if (!name) continue;
      let i = from.indexOf(name);
      if (i < 0) i = from.push(name) - 1;
      if (!links.some(([a, b]) => a === i && b === j)) links.push([i, j]);
    }
  });
  return { from, links };
}
/** 재편 매핑도 왼쪽 AS-IS 상자 수 상한(넘는 이름은 정리가 뺌 — 판면·선이 엉키지 않게) */
export const REMAP_FROM_MAX = 6;

/** 우수사례 줄 「라벨 | 내용」(라벨 8자까지) — 상자·STEP 흐름·인용 화자가 같이 씀. 라벨이 없으면 null */
export function caseLabel(x: string): { label: string; text: string } | null {
  const m = /^([^|:：]{1,8}?)\s*[|:：]\s+(.+)$/.exec(x);
  return m ? { label: m[1], text: m[2] } : null;
}

/**
 * 막대·추진실적 열 수치의 뜻(series label)은 16자까지 — 낱말 가운데서 자르지 않고, 자른 끝에 닫히지 않은 괄호가 남으면 그 괄호째 뺌
 * (2026-10-28 표본 카드: 「고객 상담 접수 처리 현황(’26.6)」이 「…현황(’26.6」으로 잘려 괄호 짝이 깨져 보임)
 */
export function seriesLabel(s: string): string {
  if (s.length <= 16) return s;
  const cut = s.slice(0, 16);
  if (/[(（][^)）]*$/.test(cut)) return cut.replace(/\s*[(（][^)）]*$/, "");
  // 낱말 가운데서 잘리면(「…등 지원」 → 「…등 지」) 앞 빈칸까지
  const sp = cut.lastIndexOf(" ");
  return /\S/.test(s[16]) && sp > 0 ? cut.slice(0, sp) : cut;
}

/**
 * 막대 표(table:bars) 한 행의 막대 길이(%, 0~100): 같은 행에서 단위가 같은 값끼리 가장 큰 값에 견줌(결정론 — AI는 숫자만 씀).
 * 수치가 아닌 칸·음수·0·자리표시는 null(막대 없음), 같은 단위 값이 하나뿐이면 견줄 것이 없어 null.
 * items = 표 머리 줄 전체(첫째 = 행 머리 열, 값 열은 둘째부터) — 목표·계획·예상·전망 열은 막대 없음(chart의 「목표만이면 뺌」과 같은 규칙, 남은 실적 값끼리만 견줌)
 */
export function tableBars(values: string[], items: string[] = []): Array<number | null> {
  const nums = values.map((v, k) => (PLAN_BAR.test(items[k + 1] ?? "") ? null : barNumber(v)));
  const max = new Map<string, { n: number; top: number }>();
  for (const x of nums) if (x) max.set(x.unit, { n: (max.get(x.unit)?.n ?? 0) + 1, top: Math.max(max.get(x.unit)?.top ?? 0, x.value) });
  return nums.map((x) => {
    const g = x && max.get(x.unit);
    return x && g && g.n >= 2 ? Math.round((x.value / g.top) * 1000) / 10 : null;
  });
}

/** 2단 라벨 표(table:ladder)의 큰 라벨 묶음: 이어진 행의 head가 같거나 비면 한 칸(rowspan). start = 첫 행 순번 */
export function ladderGroups(cells: BlockCell[]): Array<{ head: string; start: number; rows: number }> {
  const out: Array<{ head: string; start: number; rows: number }> = [];
  cells.forEach((c, i) => {
    const last = out.at(-1);
    if (last && (!c.head || c.head === last.head)) last.rows += 1;
    else out.push({ head: c.head, start: i, rows: 1 });
  });
  return out;
}

/**
 * 추진실적 열 표(table:result) 머리 행(2026-10-29 — 2025 경영관리 원본 「구분 | 추진내용 | 추진실적」): 행 머리가 하나라도 있으면 세 칸, 없으면 「추진내용 | 추진실적」.
 * items에 글이 있으면 앞 칸부터 그 글을 머리로(원본은 「구분」 대신 내용 이름을 단 머리도 있음), 마지막 칸은 늘 「추진실적」. 그리기·한글·높이 어림·원고가 같이 씀
 */
export function resultHeads(b: Pick<Block, "cells" | "items">): string[] {
  const left = b.cells.some((c) => c.head) ? ["구분", "추진내용"] : ["추진내용"];
  return [...left.map((x, i) => b.items[i] || x), "추진실적"];
}

/** 추진실적 열 표의 결과 칸을 행마다 두는가: 어느 행이든 결과 글(cells[i].note)이 있으면(2025 MG-3 「행마다 결과」 표) — 아니면 한 칸이 모든 행에 걸침 */
export const resultPerRow = (b: Pick<Block, "cells">) => b.cells.some((c) => c.note);

/** 추진실적 칸 시점 줄(text): 글 전체가 이미 한 괄호로 싸였으면 그대로, 아니면 괄호로 감쌈(2025 「(’24년 … → ’25년 …)」 꼴) */
export function resultTimeText(s: string): string {
  const t = s.trim();
  if (!t) return "";
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "(") depth += 1;
    else if (t[i] === ")") depth -= 1;
    // 첫 여는 괄호가 끝보다 먼저 닫히면 「(가) 및 (나)」처럼 한 괄호가 아님
    if (depth === 0 && i < t.length - 1) return `(${t})`;
  }
  return t[0] === "(" && t.at(-1) === ")" ? t : `(${t})`;
}

/** focus의 schema.md 설명 절 — 주요사업 report-draft/schema.md에만 있음(경영관리 schema.md에는 없어 경영관리 답 스키마에는 focus를 안 넣음 — 경영관리 프롬프트·스키마 불변) */
export const CELL_FOCUS_FIELD = "block.cells.focus";
/** 칸 스키마. 설명 묶음을 주면 CELL_FOCUS_FIELD 절이 있을 때만 focus(선택)를 더하고, 묶음이 없으면(타입·검증용) 늘 더함 */
const cellSchema = (desc?: Descriptions) => {
  const base = { head: z.string(), tag: z.string(), bullets: z.array(z.string()), note: z.string() };
  return !desc ? z.object({ ...base, focus: z.boolean().optional() }) : CELL_FOCUS_FIELD in desc ? z.object({ ...base, focus: described(z.boolean(), desc, CELL_FOCUS_FIELD).optional() }) : z.object(base);
};

/** AI 답 블록 한 개의 필드 — 설명(뜻·채우는 법)은 resources/prompts/report-draft/schema.md의 block.* 절 */
export const BLOCK_OUT_FIELDS = ["kind", "label", "title", "variant", "text", "items", "cells", "rows", "series", "badge", "evidence", "figures"] as const;

/**
 * 블록 스키마. desc(schema.md 절)를 주면 모델에 보내는 설명을 붙이고, 없으면 구조만(타입·검증용).
 * 종류 목록: 설명이 없거나 주요사업 설명(CELL_FOCUS_FIELD 절이 있음 — cellSchema와 같은 판별)이면 BLOCK_KINDS 전체, 경영관리 설명이면 MG_BLOCK_KINDS(경영관리 답 스키마 불변 — 2026-11-10 P5)
 */
export function blockOutSchema(desc?: Descriptions) {
  const d = <T extends z.ZodType>(s: T, key: (typeof BLOCK_OUT_FIELDS)[number]) => described(s, desc, `block.${key}`);
  return z.object({
    kind: d(z.enum(!desc || CELL_FOCUS_FIELD in desc ? BLOCK_KINDS : MG_BLOCK_KINDS), "kind"),
    label: d(z.string(), "label"),
    title: d(z.string(), "title"),
    variant: d(z.string(), "variant"),
    text: d(z.string(), "text"),
    items: d(z.array(z.string()), "items"),
    cells: d(z.array(cellSchema(desc)), "cells"),
    rows: d(z.array(z.object({ key: z.string(), before: z.array(z.string()), after: z.array(z.string()) })), "rows"),
    series: d(z.array(z.object({ label: z.string(), value: z.string() })), "series"),
    badge: d(z.string(), "badge"),
    evidence: d(z.string(), "evidence"),
    figures: d(z.array(z.object({ kind: z.enum(FIGURE_KINDS), desc: z.string(), pos: z.enum(FIGURE_POS), size: z.enum(FIGURE_SIZES) })), "figures"),
  });
}
export const BlockOut = blockOutSchema();
export type BlockOutput = z.infer<typeof BlockOut>;

// ---------------------------------------------------------------------------
// 정리·검증(결정론)

/** 평가구분 지표 수치 표 칸 상한(opts.unit — 행 머리·값 칸, 쉐브론 표 값 칸과 같은 120) */
export const UNIT_TABLE_LIMITS = { head: 80, value: 120, tag: 40 } as const;
/** 상한 판정 전에 글 정리만 할 때의 길이(사실상 자르지 않음) */
const UNIT_CELL_FULL = 10_000;

/** 글자 한도로 자르되 닫히지 않은 【…】·(…)는 여는 기호 앞에서 끊음(lib/reports/section.ts clipLine과 같은 규칙 — section.ts가 이 파일을 import해 여기 따로 둠) */
function clipCell(s: string, max: number): string {
  let t = s.slice(0, max);
  for (const [open, close] of [["【", "】"], ["(", ")"]]) {
    const i = t.lastIndexOf(open);
    if (i >= 0 && !t.includes(close, i)) t = t.slice(0, i);
  }
  return t.replace(/[\s,･·—-]+$/, "");
}

export interface BlockClean {
  blocks: Block[];
  /** 뺀 블록 이유(경고) */
  dropped: string[];
  /** 앱이 뺀 블록의 종류·모양 — 구성안 지킴 셈(planAdherence)에서 이 블록만큼은 구성안에서도 덜어냄(앱이 뺀 것을 AI가 안 따랐다고 세지 않음) */
  droppedShapes: Array<{ kind: string; variant: string }>;
}

/**
 * AI 블록 → spec 블록. line = 글 정리(표기 통일 포함), found = 근거 원문 대조.
 * quotes·voices는 칸마다 원문을 찾은 것만, case·define은 evidence를 찾을 때만 남깁니다(지어낸 인용·수상·정의 차단).
 * opts.biz(주요사업 집필 검증만 — section.ts verifySection): 핵심 수치 띠를 뺌(2026-10-28 — 주요사업 새 초안은 수치 띠를 쓰지 않음, frameworks.ts BIZ_RETIRED_SHAPES.
 * 예전 2026-10-15부터는 올해 실적 칸이 2개 미만인 띠만 뺐음). 경영관리·블록 고치기는 주지 않음 — 경영관리 수치 띠는 절을 닫는 추진성과라 빼면 「성과로 닫지 않은 절」이 생기고,
 * 블록 고치기는 저장된 초안의 띠를 그대로 고침(모양 바꾸기로 새 띠를 만드는 것은 block-shape.ts shapeAllowed가 막음).
 * opts.mg(경영관리 집필·블록 고치기 — mg-draft.ts·block-edit.ts checkBlock): PDCA 순환을 4칸까지만(주요사업은 6칸까지 — 2026-11-09 P4, 경영관리는 예전 그대로).
 * 주요사업 전용 종류(2026-11-10 P5)도 경영관리면 기존 표로 되돌림 — 행렬(matrix)은 쉐브론 머리 표(table:chevron — 행 = 갈래, 열 머리 = 단계), 재편 매핑도(remap)는 전후 비교 표(compare:table)
 */
export function cleanBlocks(raw: BlockOutput[], line: (s: unknown, max?: number) => string, found: (s: string) => boolean, opts: { biz?: boolean; mg?: boolean; unit?: boolean } = {}): BlockClean {
  const dropped: string[] = [];
  // 평가구분 지표(opts.unit — 2026-11-25 블라인드 비평 C2: 수치 표 행 머리 40자·값 칸 60자에서 글 중간·괄호 안이 잘림): 수치 표 칸 상한을 UNIT_TABLE_LIMITS로 늘리고,
  // 그래도 넘으면 닫히지 않은 괄호 앞에서 끊고(clipCell) 「표 칸」 경고. 없으면(경영관리·주요사업) 지금 그대로 line(…, max)
  const clipped: string[] = [];
  const cell = (s: unknown, max: number) => {
    if (!opts.unit) return line(s, max);
    const full = line(s, UNIT_CELL_FULL);
    if (full.length <= max) return full;
    clipped.push(full);
    return clipCell(full, max);
  };
  const droppedShapes: BlockClean["droppedShapes"] = [];
  const list = (a: unknown, max: number, len = 200) => (Array.isArray(a) ? a.map((x) => line(x, len)).filter(Boolean).slice(0, max) : []);
  // ladder = 2단 라벨 표(큰 라벨 head·하위 라벨 tag): 평가구분(opts.unit)은 큰 라벨 80자·하위 라벨 UNIT_TABLE_LIMITS.tag자까지 두고 괄호 앞에서 끊음(2026-11-25 C2 r3 SG-1 — 하위 라벨
  // 「②-1 공공·해외 판로개척(중소기업 판로지원)」이 20자에서 잘려 괄호가 안 닫힘). 그 밖(다른 종류·경영관리)은 지금 그대로
  const cells = (a: unknown, max: number, ladder = false) =>
    (Array.isArray(a) ? a : [])
      .map((c: Json) => ({ head: ladder && opts.unit ? cell(c?.head, UNIT_TABLE_LIMITS.head) : line(c?.head, 60), tag: ladder && opts.unit ? cell(c?.tag, UNIT_TABLE_LIMITS.tag) : line(c?.tag, 20), bullets: list(c?.bullets, 5, 160), note: line(c?.note, 120), ...(c?.focus === true ? { focus: true } : {}) }))
      .filter((c) => c.head || c.bullets.length || c.note)
      .slice(0, max);
  // 수치 표 칸 값은 자리를 지켜야 하므로(빈 칸도 한 열) 거르지 않고 열 수에 맞춤
  const tableRows = (a: unknown, cols: number, len = 60) =>
    (Array.isArray(a) ? a : [])
      .map((c: Json) => ({ head: cell(c?.head, opts.unit ? UNIT_TABLE_LIMITS.head : 40), tag: "", bullets: Array.from({ length: cols }, (_, i) => cell(Array.isArray(c?.bullets) ? c.bullets[i] : "", opts.unit ? Math.max(len, UNIT_TABLE_LIMITS.value) : len)), note: "" }))
      .filter((c) => c.head || c.bullets.some(Boolean))
      .slice(0, 6);
  const blocks: Block[] = [];
  for (const b of (raw ?? []).slice(0, 16)) {
    const kind = BLOCK_KINDS.includes(b?.kind) ? b.kind : null;
    if (!kind) continue;
    const vs = VARIANTS[kind];
    const variant = vs ? (vs.includes(String(b.variant)) ? String(b.variant) : vs[0]) : "";
    const x: Block = {
      kind,
      label: line(b.label, 24),
      title: line(b.title, 80),
      variant,
      text: line(b.text, 200),
      items: list(b.items, 8, 160),
      cells: cells(b.cells, kind === "voices" || kind === "quotes" ? 3 : kind === "strategy" ? 4 : kind === "pdca" ? (opts.mg ? 4 : 6) : 5),
      rows: (Array.isArray(b.rows) ? b.rows : []).map((r: Json) => ({ key: line(r?.key, 30), before: list(r?.before, 4, 120), after: list(r?.after, 4, 120) })).filter((r: Json) => r.before.length || r.after.length).slice(0, 5),
      series: (Array.isArray(b.series) ? b.series : []).map((s: Json) => ({ label: seriesLabel(line(s?.label, 40)), value: line(s?.value, 24) })).filter((s: Json) => s.label && /\d/.test(s.value)).slice(0, 4),
      badge: line(b.badge, 24),
      figures: cleanFigures(kind, b.figures, line),
    };
    const name = `${kind}${x.label ? `(${x.label})` : ""}`;
    // 수치 표: items = 머리 줄 전체(첫째 = 행 머리 열 이름, 값 열 2~5개), 칸마다 head = 행 머리·bullets = 값 열 순서대로
    // 추진실적 열 표(result): cells = 왼쪽 행(head 구분 — 선택·bullets 추진내용 불릿·note 그 행의 결과 — 선택) 4행까지, series = 오른쪽 칸 「뜻 수치」 줄 1~2(label 뜻·value 수치), text = 시점 줄(선택).
    // items = 머리 글(선택 — 왼쪽 칸 수 이하일 때만, 「추진실적」은 앱이 붙이므로 걷음 — resultHeads). 결과(수치·시점 줄·행 결과)가 하나도 없으면 오른쪽 칸을 그릴 수 없어 평범한 칸(2행 이상) 또는 불릿으로
    if (kind === "table" && x.variant === "result") {
      x.cells = cells(b.cells, 12).filter((c) => c.bullets.length).slice(0, 4);
      const heads = list(b.items, 4, 30).filter((h) => h !== "추진실적");
      x.items = heads.length <= (x.cells.some((c) => c.head) ? 2 : 1) ? heads : [];
      x.series = x.series.slice(0, 2);
      if (!x.series.length && !x.text && !resultPerRow(x)) Object.assign(x, x.cells.length >= 2 ? { variant: "plain", kind: "cards", items: [] } : { kind: "bullets", variant: "", items: x.cells.flatMap((c) => c.bullets).slice(0, 8), cells: [] });
    } else if (isLadderTable(x)) {
      // 2단 라벨 표(ladder): cells = 행(head 큰 라벨 — 이어진 같은 라벨·빈 글은 한 칸으로 합침, tag 하위 라벨, bullets 내용) 6행까지
      // 흐름 표(cascade — 묶음 사이 ▼)는 큰 라벨 묶음이 둘 이상일 때만(하나면 ▼가 없어 2단 라벨 표와 같음 — ladder로)
      x.items = [];
      x.cells = cells(b.cells, 12, true).filter((c) => c.bullets.length).slice(0, 6);
      if (x.variant === "cascade" && ladderGroups(x.cells).length < 2) x.variant = "ladder";
    } else if (kind === "table") {
      // 쉐브론 머리 표(chevron)·로드맵(roadmap)은 값 칸이 단계별 내용이라 조금 길게(120자)
      // 평가구분(opts.unit)은 열 머리도 행 머리 상한까지 두고 괄호 앞에서 끊음(2026-11-25 C2 r3 CE-6 — 「…(’27~’31 중장기 계획 기준」 30자에서 닫는 괄호가 잘림)
      x.items = opts.unit ? (Array.isArray(b.items) ? b.items.map((s: unknown) => cell(s, UNIT_TABLE_LIMITS.head)).filter(Boolean).slice(0, 6) : []) : list(b.items, 6, 30);
      x.cells = x.items.length >= 3 ? tableRows(b.cells, x.items.length - 1, isChevronTable(x) ? 120 : 60) : [];
    } else if (kind === "matrix") {
      // 갈래 × 단계 행렬(2026-11-10 P5): items = [구석 머리(빈 글도 자리를 지킴), 행(단계) 머리 2~4], cells = 열(갈래) 4개까지(head 갈래 이름, bullets = 행 순서대로 칸 값 160자 — 수치 표처럼 빈 칸도 자리를 지킴).
      // 구석 머리를 빼고 행 머리만 적은 답(items 수 = 열마다 값 수)은 모두 행 머리로 봄
      const raw = Array.isArray(b.items) ? b.items.map((s: unknown) => line(s, 30)) : [];
      const vals = Math.max(0, ...(Array.isArray(b.cells) ? b.cells : []).map((c: Json) => (Array.isArray(c?.bullets) ? c.bullets.length : 0)));
      const noCorner = raw.length >= 2 && raw.length === vals;
      const rows = (noCorner ? raw : raw.slice(1)).filter(Boolean).slice(0, 4);
      x.items = [noCorner ? "" : (raw[0] ?? ""), ...rows];
      x.cells = tableRows(b.cells, rows.length, 160).slice(0, 4);
      x.rows = [];
      // 경영관리: 쉐브론 머리 표로(행 = 갈래, 열 머리 = 단계 — 같은 칸, 값은 쉐브론 표 칸 길이 120자)
      if (opts.mg) Object.assign(x, { kind: "table", variant: "chevron", items: [matrixCorner(x), ...rows], cells: x.cells.map((c) => ({ ...c, bullets: c.bullets.map((v) => line(v, 120)) })) });
    } else if (kind === "remap") {
      // 재편 매핑도(2026-11-10 P5): 행 = TO-BE(key 이름 필수, before = 모인 AS-IS 이름 30자, after = 설명 2줄까지). 왼쪽 AS-IS 이름은 처음 나온 순서로 REMAP_FROM_MAX개까지(넘는 이름은 뺌)
      const seen = new Set<string>();
      const take = (s: string) => {
        if (!seen.has(s) && seen.size >= REMAP_FROM_MAX) return false;
        seen.add(s);
        return true;
      };
      x.rows = x.rows
        .filter((r) => r.key)
        .map((r) => ({ key: r.key, before: [...new Set(r.before.map((s) => line(s, 30)).filter(Boolean))].filter(take), after: r.after.slice(0, 2) }))
        .filter((r) => r.before.length);
      x.items = [];
      x.cells = [];
      // 선이 둘 미만(1 → 1뿐)이거나 경영관리면 전후 비교 표(구분 = TO-BE · 기존 = AS-IS · 개선 = 설명)
      if (opts.mg || remapLinks(x.rows).links.length < 2) Object.assign(x, { kind: "compare", variant: "table" });
    }
    // 단계·시기 모양(2026-11-09 P4). 논리모형: 3~5칸, 강조는 코드가 칸 머리로 정하므로 AI의 focus는 버림(cellFocus), 칸이 모자라면 단계 흐름.
    // 깔때기: 3~5단계이고 단계마다 수치(또는 【확인: …】)가 있어야 — 아니면 단계 흐름. 다층 차단: 4층까지. 진행 상태: 칸 tag를 완료·진행·예정 또는 빈 글로(statusTag)
    if (kind === "steps" && x.variant === "logic") {
      x.cells = x.cells.map((c) => ({ head: c.head, tag: c.tag, bullets: c.bullets, note: c.note }));
      if (x.cells.length < 3) x.variant = "row";
    } else if (kind === "steps" && x.variant === "funnel") {
      if (x.cells.length < 3 || !x.cells.every((c) => FUNNEL_NUM.test([c.head, ...c.bullets].join(" ")))) x.variant = "row";
    } else if (kind === "steps" && x.variant === "layers") x.cells = x.cells.slice(0, 4);
    else if (kind === "timeline" && x.variant === "status") x.cells = x.cells.map((c) => ({ ...c, tag: statusTag(c.tag) }));
    // 전략체계도: items = 왼쪽 층 이름(목표·전략·과제·지표 — 지표마다 달라 자유, 4개까지·짧게)
    if (kind === "strategy") x.items = list(b.items, 4, 20);
    // PDCA 순환은 4칸 이상일 때만(칸이 모자라면 단계 흐름 — 환류 띠는 뺌). 남는 칸은 위 cells가 자름(주요사업 6칸·경영관리 4칸까지)
    if (kind === "pdca" && x.cells.length < 4) Object.assign(x, { kind: "steps", variant: "row", text: "" });
    // 협업 가로형·수렴형: 가운데 + 기관 둘 이상(셋 미만이면 예전 협업 구조)
    if (kind === "hub" && x.variant && x.cells.length < 3) x.variant = "";
    // VS 대립은 두 칸일 때만(칸이 셋 이상이면 평범한 칸)
    if (kind === "cards" && x.variant === "vs" && x.cells.length !== 2) x.variant = "plain";
    // Q&A 상자: 질문(head)과 답(bullets)이 다 있는 쌍만, 3쌍까지
    if (kind === "qa") x.cells = x.cells.filter((c) => c.head && c.bullets.length).slice(0, 3).map((c) => ({ ...c, bullets: c.bullets.slice(0, 2) }));
    if (kind === "quotes" || kind === "voices") {
      const kept = x.cells.filter((c) => c.bullets[0] && found(c.bullets[0].replace(/^[“"]|[”"]$/g, "")));
      if (kept.length < x.cells.length) dropped.push(`${name}: 근거 원문에서 찾지 못한 ${kind === "quotes" ? "인용" : "말풍선"} ${x.cells.length - kept.length}개를 뺐습니다(지어낸 인용 차단).`);
      x.cells = kept.map((c) => ({ ...c, bullets: [c.bullets[0].replace(/^[“"]|[”"]$/g, "")] }));
    }
    if ((kind === "case" || kind === "define") && !(b.evidence && found(String(b.evidence)))) {
      dropped.push(`${name}: 근거 원문(evidence)을 찾지 못해 뺐습니다 — ${kind === "case" ? "수상·보도 자료" : "정의가 적힌 자료"}를 첨부하면 넣을 수 있습니다.`);
      droppedShapes.push({ kind: x.kind, variant: x.variant });
      continue;
    }
    // 우수사례 STEP 흐름: 단계 2~4줄(모자라면 예전 상자). 인용형: 첫 줄 인용(「화자 | 인용」이면 인용 글만)을 근거 원문에서 찾아야 함 — 못 찾으면 그 줄을 빼고 예전 상자(지어낸 인용 차단, quotes와 같은 대조),
    // 결과 띠 줄이 하나도 없으면 예전 상자(인용만이면 인용 상자 quotes의 몫)
    if (kind === "case" && x.variant === "steps") {
      x.items = x.items.slice(0, 4);
      if (x.items.length < 2) x.variant = "";
    } else if (kind === "case" && x.variant === "quote") {
      const q = x.items[0] ?? "";
      const said = (caseLabel(q)?.text ?? q).replace(/^[“"]|[”"]$/g, "");
      if (q && !found(said)) {
        dropped.push(`${name}: 근거 원문에서 찾지 못한 인용 1개를 뺐습니다(지어낸 인용 차단).`);
        Object.assign(x, { variant: "", items: x.items.slice(1) });
      } else x.items = x.items.slice(0, 3);
      if (x.items.length < 2) x.variant = "";
    }
    if (!enough(x)) {
      // 수치 띠는 뺀 까닭을 남김(2026-10-29 — 경영관리 닫는 추진성과가 소리 없이 빠지고 원장 보강이 수치 없는 문장으로 채웠음)
      if (kind === "stats") dropped.push("수치 띠: 수치가 든 칸이 없어 뺐습니다 — 칸 머리(head)에 성과 수치를 적어야 남습니다");
      droppedShapes.push({ kind: x.kind, variant: x.variant });
      continue;
    }
    // 막대: 실적 값이 2개 미만(목표·계획 값만 더한 막대)이면 뺌
    if (kind === "chart" && actualBars(x.series).length < 2) {
      dropped.push("막대: 실적 값이 2개 미만(목표·계획 값만 더한 막대)이라 뺐습니다 — 실적 값이 쌓이면 다시 쓸 수 있습니다");
      droppedShapes.push({ kind: x.kind, variant: x.variant });
      continue;
    }
    // 핵심 수치 띠(주요사업): 새 초안에는 두지 않음 — 띠에 쓴 수치는 단계 결과 줄·추진성과로(2026-10-28 사용자 결정)
    if (kind === "stats" && opts.biz) {
      dropped.push(`수치 띠: 주요사업 초안은 따로 떨어진 수치 띠를 쓰지 않아 뺐습니다(${x.cells.map((c) => c.head).join("·")}) — 그 수치는 단계 칸 결과 줄·표 결과 열·추진성과에 씁니다`);
      droppedShapes.push({ kind: x.kind, variant: x.variant });
      continue;
    }
    blocks.push(x);
  }
  if (clipped.length) dropped.push(`표 칸: 표 칸 글 ${clipped.length}개가 길어(머리 ${UNIT_TABLE_LIMITS.head}자·하위 라벨 ${UNIT_TABLE_LIMITS.tag}자·값 칸 ${UNIT_TABLE_LIMITS.value}자 넘음) 잘랐습니다(${clipped.slice(0, 3).map((t) => `「${t.slice(0, 24)}…」`).join(" · ")}) — 칸 글을 줄이거나 설명은 표 밖 줄로 옮겨 주세요`);
  return { blocks, dropped, droppedShapes };
}

/** 목표·계획·예상·전망 표시가 라벨이나 값에 있는 막대(정의는 actuals.ts — 수치 띠 칸과 같은 낱말) */
export { PLAN_BAR };

/**
 * 막대 중 실적 막대(목표·계획·예상·전망 표시가 없고 값이 막대용 수로 읽히는 것) — 블록 막대와 추진성과 막대가 같은 규칙.
 * 값이 자리표시(【확인: ’26년 …】)거나 수로 읽히지 않으면(barNumber null) 실적이 아님(2026-10-15 — 「’25 실적·’26 목표·’26 실적 【확인】」이 실적 2개로 통과하던 것)
 */
export const actualBars = <T extends { label: string; value: string }>(series: T[]): T[] => series.filter((x) => !PLAN_BAR.test(`${x.label} ${x.value}`) && barNumber(x.value) !== null);

/** 블록마다 그림 2개까지 — 모르는 종류·빈 서술은 버리고, 자리·크기는 목록 밖이면 기본값(가운데는 전후 비교·협업만, 지도는 MAP) */
export function cleanFigures(kind: BlockKind, raw: unknown, line: (s: unknown, max?: number) => string): Figure[] {
  if (!Array.isArray(raw)) return [];
  const out: Figure[] = [];
  for (const f of raw as Json[]) {
    if (!FIGURE_KINDS.includes(f?.kind)) continue;
    const desc = line(f?.desc, 60);
    if (!desc) continue;
    // 로고는 협업 기관 2곳 이상의 묶음 하나만(2025 협업 구조 가운데 로고 묶음 — KCA 하나만 둔 로고는 뺌, 평가 라운드 G)
    if (f.kind === "logo" && (logoNames(desc).length < 2 || out.some((x) => x.kind === "logo"))) continue;
    let pos: FigurePos = FIGURE_POS.includes(f?.pos) ? f.pos : "right";
    if (pos === "center" && kind !== "compare" && kind !== "hub") pos = "right";
    const size: FigureSize = f.kind === "map" ? "MAP" : FIGURE_SIZES.includes(f?.size) ? f.size : "M";
    out.push({ kind: f.kind, desc, pos, size });
    if (out.length === 2) break;
  }
  return out;
}

/** 초안의 그림 자리표시 모두(블록 순서대로) — 「채울 자료」 목록·개수 셈 */
export const figuresOf = (blocks: Block[]) => blocks.flatMap((b) => b.figures ?? []);

/** 블록이 그릴 만큼 찼는지 */
function enough(b: Block): boolean {
  switch (b.kind) {
    case "bullets":
      return b.items.length > 0;
    case "cards":
    case "steps":
    case "timeline":
    case "hub":
    case "strategy":
      return b.cells.length >= 2;
    case "pdca":
      return b.cells.length >= 4;
    case "voices":
    case "quotes":
    case "qa":
      return b.cells.length >= 1;
    case "table":
      if (b.variant === "result") return b.cells.length >= 1 && (b.series.length > 0 || Boolean(b.text) || resultPerRow(b));
      if (isLadderTable(b)) return b.cells.length >= 2;
      if (isChevronTable(b)) return b.items.length >= 3 && b.cells.length >= 1;
      return b.items.length >= 3 && b.cells.length >= 2;
    case "compare":
      return b.rows.length >= 1;
    case "chart":
      return b.series.length >= 2;
    case "stats":
      // 수치 띠: 수치(head)가 든 칸이 하나 이상(2026-10-29 — 예전 2칸 이상). 2026-10-28부터 칸마다 추진성과 불릿 한 줄로 그려(section-html.ts statsUl·fit.ts statsLine)
      // 칸 하나여도 그림이 깨지지 않음 — 「수치 1칸 + 성과 문장 칸」인 경영관리 닫는 추진성과가 빠지던 것을 막음. 수치 없는 칸만 있으면 뺌
      return b.cells.some((c) => /\d/.test(c.head));
    case "define":
      return Boolean(b.title && (b.text || b.items.length));
    case "case":
      return Boolean(b.title || b.items.length);
    case "band":
    case "banner":
    case "subhead":
      return Boolean(b.text);
    case "matrix":
      // 행(단계) 2개 이상 × 열(갈래) 2개 이상
      return b.items.length >= 3 && b.cells.length >= 2;
    case "remap":
      return remapLinks(b.rows).links.length >= 2;
  }
}

/** 블록의 모든 글(숫자 대조·문체 경고) */
export function blockTexts(b: Block): string[] {
  return [
    b.label,
    b.title,
    b.text,
    ...b.items,
    ...b.cells.flatMap((c) => [c.head, c.tag, ...c.bullets, c.note]),
    ...b.rows.flatMap((r) => [r.key, ...r.before, ...r.after]),
    ...b.series.map((s) => `${s.label} ${s.value}`),
    b.badge,
  ].filter(Boolean);
}

/**
 * 숫자 대조용 글: 수치 표(isGridTable)는 칸이 아니라 한 행(행 머리 + 그 행의 값 칸 전부)을 한 줄로 냄 — 값이 칸마다 따로라 같은 행 두 값의 차이·증감률(계산값)을
 * 한 단위로 인정해야 하기 때문(number-calc.ts calcExplained는 줄 하나가 한 단위). 다른 블록은 blockTexts 그대로
 */
export function blockNumberTexts(b: Block): string[] {
  if (!isGridTable(b)) return blockTexts(b);
  const rows = b.cells.map((c) => [c.head, ...c.bullets].filter(Boolean).join(" ")).filter(Boolean);
  return [...blockTexts({ ...b, cells: [] }), ...rows];
}

/** 문체 경고를 볼 문장(불릿·칸 불릿 — 인용·말풍선은 원문, 수치 표 칸은 값이라 뺌) */
export function blockBullets(b: Block): string[] {
  if (b.kind === "quotes" || b.kind === "voices") return [];
  if (b.kind === "table") return isGridTable(b) ? [] : b.cells.flatMap((c) => c.bullets);
  // 행렬: 칸 값(문장)만 — items는 행 머리(2026-11-10 P5)
  if (b.kind === "matrix") return b.cells.flatMap((c) => c.bullets).filter(Boolean);
  return [...b.items, ...b.cells.flatMap((c) => c.bullets)];
}

/** 시각 블록 수(불릿·소제목 빼고) */
export const visualCount = (blocks: Block[]) => blocks.filter((b) => b.kind !== "bullets" && b.kind !== "subhead").length;

/** 짜임 서명: 블록 종류(모양)를 순서대로 — 형제 초안과 겹침을 봄 */
export function blockSignature(blocks: Block[]): string {
  return blocks.map((b) => (b.variant && b.variant !== (VARIANTS[b.kind]?.[0] ?? "") ? `${b.kind}:${b.variant}` : b.kind)).join(" → ");
}

// ---------------------------------------------------------------------------
// 전년 절 짜임 뽑기(근사, 결정론) — kordoc 글의 표지로 블록 순서를 추정해 요청에 적음

const HINTS: Array<[string, RegExp]> = [
  ["인용 상자(정부·CEO 원문)", /^(정부|CEO|장관|VIP)\b|’\d\d\.\d{1,2},\s*[^)]*(지시|발표|방침)/],
  // 말투(…요·…까·…죠)로 끝난 따옴표 줄은 말풍선이지 메시지 띠가 아님
  ["메시지 띠", /^“[^|]{8,}(?<![요까죠][.!?]?)”[^|]*$|^[^|]{10,}!$/],
  ["연도 흐름", /’\d\d년[^|]*\|[^|]*’\d\d년/],
  ["Step 사다리", /Step ?\d/],
  ["단계 흐름", /(^|\| )(1 [가-힣]|①|1단계)/],
  ["As-Is/To-Be·기존/개선", /As-Is|To-Be|기\s?존\s*\|.*개\s?선|^구\s?분\s*\|\s*기\s?존/],
  ["✚ 병렬 칸", /✚/],
  ["용어·왜 박스", /란\?|왜 .{2,20}\?/],
  ["말풍선(현장 목소리)", /“[^”]{6,}(요|까|죠|다)[.!?]?”/],
  ["가치 축 띠", /^(공공성|서비스질|효율성|신뢰성|투명성|안전성|편의성)\s*\|?\s*▶/],
  ["로드맵·추진전략", /로드맵|추진전략/],
  ["핵심이슈→해결책", /핵심이슈|주요이슈|해결책/],
  ["협업 구조(기관 역할)", /MOU|업무협약|협력체계|거버넌스|협의체/],
  ["우수사례", /우수사례/],
];

/** 전년 절 글 → 블록 표지 순서(처음 나온 순, 중복 없음) */
export function layoutHints(text: string): string[] {
  const out: string[] = [];
  for (const l of text.split("\n")) {
    for (const [name, re] of HINTS) if (!out.includes(name) && re.test(l)) out.push(name);
  }
  return out;
}
