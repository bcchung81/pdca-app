// 경평 초안 판면 맞추기(결정론, 순수) — 글 폭과 칸 폭으로 줄 수를 어림하고 블록 높이를 더해 쪽 예산과 견줍니다.
// 칸 폭·여백·글꼴은 lib/reports/section-css.ts(2025 최종본 실측)와 같은 값입니다. CSS를 바꾸면 여기 SLOT·높이 상수도 함께 바꿉니다.
// 쓰임: ① 요청 글의 「판면 예산」(칸마다 한 줄 글자 수·쪽 줄 수) ② 초안 뒤 높이 어림 → 넘치면 경고·맞추기 요청.

import { type Block, FIGURE_GAP_MM, FIGURE_MM, FIGURE_SIZES, type Figure, LOGO_MM, MATRIX_LEAD, MATRIX_NO, ROADMAP_PLAN, caseLabel, figureMm, isChevronTable, isGridTable, isLadderTable, isPanelCompare, ladderGroups, layerMark, matrixCorner, matrixRows, remapLinks, resultHeads, resultPerRow, resultTimeText, roadmapCols, roadmapPlanMark } from "./blocks.ts";
import { type LayoutBlock, type LayoutGroup, PAIR_GAP_MM, cleanSpan, containerOf, layoutGroups } from "./layout.ts";
import { MGMT_TRACK } from "../tracks/index.ts";
import { REPORT_STYLE } from "./section-css.ts";

/** 2025 최종본 판면: 본문 폭 172mm(CSS 170mm), 본문 높이 약 255mm(본문 시작 y≈25mm ~ 쪽번호 위 ≈280mm) */
export const PAGE_MM = { width: 170, height: 255 } as const;
const PT = 25.4 / 72;
const PX = 25.4 / 96;
/** 본문 글: KoPub바탕 10.6pt, 줄 간격 1.52 */
const BODY_PT = 10.6;
/** 라벨 글(맑은 고딕 굵게 10.4pt — 사다리 라벨·표 머리): 이 크기의 돋움 호출은 예전 글 폭 그대로(글꼴 실측 전) */
const LABEL_PT = REPORT_STYLE.pt.label;
export const LINE_MM = BODY_PT * 1.52 * PT;
/** 불릿 들여쓰기 0.95em */
const INDENT_MM = REPORT_STYLE.bullet.padEm * BODY_PT * PT;
/** 사다리 표: 라벨 열 18mm, 칸 안 여백 좌우 3px */
const LADDER_TD_MM = PAGE_MM.width - 18 - 6 * PX;
/** 사다리 행 끝 막대 칸(42mm + 사이 2.5mm — 머리는 막대 위) */
const ROW_CHART_MM = 42 + 2.5;
/** 추진성과 상자 안 막대(section-css REPORT_STYLE.sideChart — 머리 세로 칸 + 막대 그림, 2026-10-29) */
const SIDE_CHART = REPORT_STYLE.sideChart;
/** 추진성과 상자 안 막대 칸(머리 18mm + 막대 42mm + 사이 2.5mm) */
const BOX_CHART_MM = SIDE_CHART.headMm + SIDE_CHART.barMm + 2.5;

// ---------------------------------------------------------------------------
// 글 폭(em) — 2026-10-28 크롬 실측(KoPub바탕체 Light·Bold, KoPub돋움체 Bold, 자간 0 — 화면이 진짜 글꼴을 찾으면 자간 보정이 0, report-fonts.ts).
// 바탕은 Light·Bold 폭이 같고, 영문은 초안 글의 글자 빈도로 가중한 평균. 라벨(맑은 고딕 10.4pt)·제목 띠(나눔스퀘어 ExtraBold)는 이 Mac에 글꼴이 없어
// 못 쟀음 — 라벨은 예전 화면 실측(2026-09-27, 대체 글꼴 + 자간 −0.12em) 값을 그대로 두고 기관 PC 실측이 필요함(제목 띠 높이는 HEAD_PART_MM 고정값)

/**
 * 글자 폭(em) — [본문 바탕, 돋움, 라벨]. 본문·돋움은 2026-10-28 실측(자간 0), 라벨은 예전 돋움 값(2026-09-27 — 기관 PC 실측 필요).
 * 대문자 I는 다른 대문자의 절반쯤이라 따로 둠(「AI」「ICT」를 대문자 평균으로 세면 소항목 제목이 2mm쯤 넓게 나옴)
 */
const GLYPH: Array<[RegExp, number, number, number]> = [
  [/[ \u00a0]/, 0.312, 0.29, 0.212],
  [/[0-9]/, 0.573, 0.563, 0.422],
  [/I/, 0.352, 0.283, 0.505],
  [/[A-Z]/, 0.663, 0.63, 0.505],
  [/[a-z]/, 0.513, 0.479, 0.384],
  [/[.,:;!|]/, 0.338, 0.32, 0.149],
  [/[’‘']/, 0.312, 0.253, 0.102],
  [/[()[\]]/, 0.312, 0.31, 0.23],
  [/[「」“”"]/, 0.404, 0.408, 0.216],
  [/[･·∙]/, 0.471, 0.473, 0.282],
  [/%/, 0.745, 0.874, 0.758],
  [/[~∼]/, 0.774, 0.714, 0.528],
  [/[-/]/, 0.486, 0.508, 0.25],
];
/** 한글(과 → ▶ ① 같은 기호) 폭 — [본문 바탕, 돋움, 라벨] */
const HANGUL_EM = [0.936, 0.872, 0.745] as const;

const isHangul = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0;
  return (c >= 0xac00 && c <= 0xd7a3) || (c >= 0x3131 && c <= 0x318e) || (c >= 0x4e00 && c <= 0x9fff);
};

/** 글꼴 갈래 번호: 0 본문 바탕 · 1 돋움 · 2 라벨(맑은 고딕 10.4pt — 예전 값) */
const faceOf = (dotum: boolean, label: boolean) => (!dotum ? 0 : label ? 2 : 1);

function charEm(ch: string, dotum: boolean, label = false): number {
  const f = faceOf(dotum, label);
  if (isHangul(ch)) return HANGUL_EM[f];
  for (const [re, ...w] of GLYPH) if (re.test(ch)) return w[f];
  return HANGUL_EM[f]; // → ▶ ↑ ① ✚ 등(한글 폭과 같음 — 2026-10-28 실측 화살표 0.87em)
}

/** 위첨자 표기 ^{…}(추진성과 전후 비교 — ^{’24년}100국 → ^{’25년}200국): 6.1pt라 본문 10.6pt 글자의 0.58배 폭 */
export const SUP_RE = /\^\{([^{}]{1,20})\}/g;
const SUP_SCALE = 6.1 / 10.6;

/** 강조 표시(**…**)·위첨자 표기(^{…})를 뺀 글 */
export const plainText = (s: string) => s.replace(/\*\*/g, "").replace(SUP_RE, "$1");

/** 글자마다 폭(em) — 강조(**…**)는 돋움 폭, 위첨자는 줄인 폭, 표기 글자는 뺌(textEm과 같은 셈) */
function glyphEms(s: string, dotum = false, label = false): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  const segs = s.split("**");
  segs.forEach((part, i) => {
    const bold = dotum || (i % 2 === 1 && segs.length > 2);
    let last = 0;
    for (const m of part.matchAll(SUP_RE)) {
      for (const ch of part.slice(last, m.index)) out.push([ch, charEm(ch, bold, label)]);
      for (const ch of m[1]) out.push([ch, charEm(ch, bold, label) * SUP_SCALE]);
      last = m.index + m[0].length;
    }
    for (const ch of part.slice(last)) out.push([ch, charEm(ch, bold, label)]);
  });
  return out;
}

/**
 * 글 폭(em). 강조(**…**)는 명조 본문 안에서 굵은 돋움으로 그려져(section-css .k-frame li b) 돋움 폭으로 셈 —
 * 2026-09-27 화면 실측: 「건당 25분」을 강조하면 한 줄이 약 1em 좁아짐(바탕 폭으로 세면 Q&A 답이 한 줄 더 나온다고 어림)
 */
export function textEm(s: string, dotum = false, label = false): number {
  return glyphEms(s, dotum, label).reduce((n, [, w]) => n + w, 0);
}

/** 줄 첫머리에 못 오는 글자(닫는 괄호·문장부호·가운데점 — 앞 글자에 붙음)와 줄 끝에 못 오는 여는 괄호 */
const NO_START = /[.,:;!?)\]}”’」】%･·]/;
const NO_END = /[(\[“‘「【]/;

/**
 * 한 어절을 줄을 넘길 수 있는 조각(em)으로(본문 글자 단위 — CSS word-break: normal·한글 「글자 단위」 줄 나눔):
 * 한글 글자 사이에서 끊고, 영문·숫자·기호가 이어진 덩어리는 끊지 않으며, 닫는 부호는 앞에·여는 부호는 뒤에 붙임
 */
function wordPieces(w: string, dotum: boolean): number[] {
  const out: number[] = [];
  let prev = "";
  for (const [ch, em] of glyphEms(w, dotum)) {
    const cut = out.length > 0 && !NO_START.test(ch) && !NO_END.test(prev) && (isHangul(ch) || isHangul(prev));
    if (cut) out.push(em);
    else if (out.length) out[out.length - 1] += em;
    else out.push(em);
    prev = ch;
  }
  return out;
}

/**
 * 글 → 줄 수. chars = false(제목·라벨·머리·칩 — word-break: keep-all)는 띄어쓰기 단위로 넘기고 한 낱말이 줄보다 길면 글자 단위로 나눔,
 * chars = true(본문 글 — 불릿·칸 글·표 글·추진성과 문장, 2025 최종본처럼 글자 단위)는 어절 안 한글 글자 사이에서도 넘김(wordPieces)
 */
export function lineCount(s: string, widthMm: number, pt = BODY_PT, dotum = false, chars = false): number {
  return lineLayout(s, widthMm, pt, dotum, chars).lines;
}

/** 줄 수와 마지막 줄 채움 비율(0~1). 라벨(맑은 고딕 10.4pt 돋움 호출)은 예전 글 폭 그대로 */
export function lineLayout(s: string, widthMm: number, pt = BODY_PT, dotum = false, chars = false): { lines: number; last: number } {
  // 위첨자는 폭을 줄여 셈(textEm) — 위첨자 안 빈칸은 줄을 넘기지 않게 붙임. 강조 표시는 낱말마다 다시 싸서 돋움 폭으로 셈
  const t = s.replace(SUP_RE, (m) => m.replace(/\s/g, "\u00a0")).replace(/\*\*([^*]+?)\*\*/g, (_, x: string) => x.split(/[ \t\n]+/).map((w) => `**${w}**`).join(" ")).trim();
  if (!plainText(t).trim()) return { lines: 0, last: 0 };
  const cap = widthMm / (pt * PT); // 줄 폭(em)
  const label = dotum && pt === LABEL_PT;
  let lines = 1;
  let used = 0;
  for (const w of t.split(/[ \t\n]+/)) {
    (chars && !dotum ? wordPieces(w, dotum) : [textEm(w, dotum, label)]).forEach((we, k) => {
      // 어절 첫 조각만 앞 빈칸을 셈(조각 사이에는 빈칸이 없음)
      const need = used ? used + (k ? 0 : charEm(" ", dotum, label)) + we : we;
      if (need <= cap) {
        used = need;
        return;
      }
      if (used) lines += 1;
      if (we > cap) {
        lines += Math.ceil(we / cap) - 1;
        used = we % cap;
      } else used = we;
    });
  }
  return { lines, last: Math.min(1, used / cap) };
}

/**
 * 자간 맞춤: 한글 편집 관행대로 1~2글자 넘침은 문단 자간을 줄여 한 줄 덜 씀(fit-dom.ts가 화면에서 −0.06em까지 — 본문 한글 0.936em의 약 6.4%).
 * 줄을 하나 줄일 수 있으면 그 줄 배치를, 아니면 그대로
 */
export const SQUEEZE = 0.065;
export function fitLayout(s: string, widthMm: number, pt = BODY_PT, dotum = false, chars = false): { lines: number; last: number; squeezed: boolean } {
  const base = lineLayout(s, widthMm, pt, dotum, chars);
  if (base.lines < 2) return { ...base, squeezed: false };
  const tight = lineLayout(s, widthMm * (1 + SQUEEZE), pt, dotum, chars);
  return tight.lines < base.lines ? { ...tight, squeezed: true } : { ...base, squeezed: false };
}

/** 본문 칸 글(불릿 — 글자 단위 + 자간 맞춤, fit-dom.ts가 맞추는 .k-frame li)의 줄 배치 */
export const bodyLayout = (s: string, widthMm: number) => fitLayout(s, widthMm, BODY_PT, false, true);
/** 본문 글이지만 자간 맞춤이 없는 문단(협업 역할·시기 점 글·수치 설명·정의 글 — li가 아님)의 줄 수(글자 단위) */
export const bodyLines = (s: string, widthMm: number) => lineCount(s, widthMm, BODY_PT, false, true);

/** 줄 폭에 들어가는 한글 글자 수(요청 글 안내용 — 한글 기준, 빈칸·숫자는 더 좁음). 본문은 글자 단위라 이 수만큼 한 줄에 듦 */
export const hangulPerLine = (widthMm: number, pt = BODY_PT, dotum = false) => Math.floor(widthMm / (pt * PT) / HANGUL_EM[faceOf(dotum, pt === LABEL_PT)]);

/**
 * 칸 불릿 하나의 줄 수 L = max(1, round(불릿 기준 글자 수 ÷ 한 줄 글자 수))(2026-10-29, 두 트랙 공용 규칙 — 기준 글자 수는 트랙마다 TrackSpec.reportBulletChars).
 * 2025에도 4칸 격자처럼 좁은 칸이 흔했지만 불릿 하나가 2~3줄을 채움 — 「한 줄 약 N자」만 주면 좁은 칸에 8자 조각 불릿이 나옴(경영관리 6-2 초안 20개 중 14개)
 */
export const bulletLines = (perLine: number, chars: number) => Math.max(1, Math.round(chars / Math.max(1, perLine)));
/** 경영관리 칸 불릿 하나의 글자 수 = MGMT_TRACK.reportBulletChars(2025 경영관리 보고서 14건 불릿 평균의 지표별 중앙값 23.05자 — scripts/eval/mg-fill-baseline.ts, 지표별 19.2~30.2자, 10자 이하 2~14%) */
export const MG_BULLET_CHARS = MGMT_TRACK.reportBulletChars;
/** 경영관리 칸 불릿 하나의 줄 수(bulletLines의 경영관리 값) — 글 한도(mg-draft.ts mgLimitText)·높이 어림(canonicalBlock·blockCosts의 mg)·블록 고치기(block-edit.ts blockRoom) 공용 */
export const mgBulletLines = (perLine: number) => bulletLines(perLine, MG_BULLET_CHARS);
/** 불릿 글자 수 기준을 받는 칸 블록인지(두 트랙 — 주요사업 글 한도 composition.ts blockLimits도 씀) — 인용·목소리(원문 길이 그대로)와 막대 표(값 칸은 수치만 — report-draft-mg/blocks.md)는 아님 */
export const mgBulletCell = (b: Pick<Block, "kind" | "variant">) => !(b.kind === "quotes" || b.kind === "voices" || (b.kind === "table" && b.variant === "bars"));

// ---------------------------------------------------------------------------
// 칸 폭(mm): 블록 종류·모양·칸 수·놓인 자리(사다리 칸 / 전폭 / 막대 옆)마다

export interface Slot {
  /** 칸 글(불릿) 한 줄 폭 */
  body: number;
  /** 칸 머리(돋움) 한 줄 폭 */
  head: number;
  /** 결과 줄(note) 한 줄 폭 */
  note: number;
}

/** Q&A 상자의 Q·A 표지 칸(section-css .k-qa grid 첫 열) */
export const QA_MARK_MM = 6;
/** VS 칸 사이(section-css .k-cards--vs 가운데 열) */
const QA_VS_MM = 9;
/** 추진실적 열 표의 행 머리 열 폭(예전 수치 표 규칙 그대로 — 폭의 22%, 18~34mm) */
export const tableRowHeadMm = (width: number) => Math.max(18, Math.min(34, width * 0.22));

/**
 * 수치 표(기본·막대·쉐브론) 열 폭 규칙(2026-10-29 — 「표의 칸 간격은 글 길이에 따라」). 칸 안 여백은 좌우 4px(section-css table.k-tbl th·td).
 * - headMin: 행 머리 열 최소(예전 규칙의 아래 끝 18mm)
 * - headCap: 행 머리 열 상한 = 표 폭의 40% — 값 열이 셋이어도 한 열 20%(150mm 사다리 칸에서 30mm, 본문 한글 약 8자)가 남아 짧은 수치 값이 접히지 않는 선.
 *   행 머리를 한 줄에 두는 것보다 값 칸을 지킴(이보다 긴 행 머리는 접힘)
 * - valueMin: 값 열 최소 = 본문 한글 4자 + 칸 여백(「12,345건」 한 개가 한 줄에 드는 폭). 막대 표는 막대 칸(14mm + 사이 1.5mm)을 더함
 * - slack: 어림과 화면 글꼴의 차이로 한 줄 글이 접히지 않게 자연 폭에 더하는 여유
 */
export const TABLE_COL = { headMin: 18, headCap: 0.4, valueMinChars: 4, slack: 1 } as const;

/**
 * 수치 표 열 폭(mm, [행 머리, 값 열…], 합 = width) — 그리기(section-html colgroup)·한글(section-hwpx gridTable)·높이 어림(blockHeight·slotOf)이 이 함수 하나를 씀.
 * ① 열마다 자연 폭(한 줄로 둘 때 폭) = 가장 긴 머리 줄 글(맑은 고딕 10.4pt — 라벨 폭)·칸 글(행 머리는 돋움 10.4pt, 값은 본문 바탕) + 칸 여백 + slack.
 *    행 머리(tbody th)는 화면에서 돋움(--k-f-dotum)으로 그려지므로 돋움 실측 폭으로 잼(라벨 폭 0.745em보다 넓은 0.872em — 좁게 재면 화면에서 접힘)
 * ② 행 머리 열 = 자연 폭을 headMin~상한(headCap·값 열 최소 합을 뺀 폭 중 작은 것) 안으로
 * ③ 값 열 = 남은 폭을 자연 폭(최소 valueMin)에 비례해 나눔 — 열 최소에 못 미치는 열은 최소로 묶고 나머지를 다시 비례 배분. 값이 모두 짧으면 모두 최소 → 균등
 * 열 수 = 머리 줄(items)이 있으면 items − 1, 없으면 첫 행 칸 수(slotOf가 items 없이 부를 때)
 */
export function tableColsMm(b: Pick<Block, "variant" | "cells"> & Partial<Pick<Block, "items" | "year">>, width: number): number[] {
  const items = b.items ?? [];
  const road = roadmapHeadsMm(b);
  const nv = Math.max(1, items.length ? items.length - 1 : (b.cells[0]?.bullets.length ?? 2));
  const pad = 8 * PX;
  const mmOf = (s: string | undefined, pt: number, dotum: boolean, label: boolean) => (s?.trim() ? textEm(s.trim(), dotum, label) * pt * PT : 0);
  const longest = (xs: Array<string | undefined>, pt: number, dotum: boolean, label: boolean) => max(xs.map((x) => mmOf(x, pt, dotum, label)));
  const bar = b.variant === "bars" ? TABLE_SHAPE_MM.bar + TABLE_SHAPE_MM.barGap : 0;
  const valueMin = TABLE_COL.valueMinChars * HANGUL_EM[0] * BODY_PT * PT + pad + bar;
  // ② 행 머리 열
  const headNat = Math.max(mmOf(items[0], LABEL_PT, true, true), longest(b.cells.map((c) => c.head), LABEL_PT, true, false)) + pad + TABLE_COL.slack;
  const cap = Math.max(TABLE_COL.headMin, Math.min(width * TABLE_COL.headCap, width - nv * valueMin));
  const head = Math.min(width, Math.max(TABLE_COL.headMin, Math.min(cap, headNat)));
  // ③ 값 열: 머리 줄 글(쉐브론은 화살표 안 여백)·칸 글(막대 표는 막대 칸) 중 긴 것
  const rest = Math.max(0, width - head);
  const need = Array.from({ length: nv }, (_, k) => {
    const th = mmOf(road.text[k] ?? items[k + 1], LABEL_PT, true, true) + road.extra[k] + (b.variant === "chevron" || b.variant === "roadmap" ? TABLE_SHAPE_MM.chevronPad : pad);
    const td = longest(b.cells.map((c) => c.bullets[k]), BODY_PT, false, false) + pad + bar;
    return Math.max(valueMin, Math.max(th, td) + TABLE_COL.slack);
  });
  const floor = Math.min(valueMin, rest / nv);
  const out = new Array<number>(nv).fill(0);
  const free = new Set(need.keys());
  let room = rest;
  for (;;) {
    const sum = [...free].reduce((n, k) => n + need[k], 0);
    const low = [...free].filter((k) => (room * need[k]) / sum < floor);
    if (!low.length || low.length === free.size) {
      for (const k of free) out[k] = low.length === free.size ? room / free.size : (room * need[k]) / sum;
      break;
    }
    for (const k of low) {
      out[k] = floor;
      room -= floor;
      free.delete(k);
    }
  }
  return [head, ...out];
}
/**
 * 표 모양(2026-10-12, section-html·section-css와 같은 값): 추진실적 열 표의 오른쪽 결과 칸 폭 · 막대 표의 막대 칸(막대 14mm + 사이 1.5mm) ·
 * 2단 라벨 표의 큰 라벨 열·하위 라벨 열 · 쉐브론 머리의 화살표 안 여백(좌우 합).
 * 결과 칸 36 → 32mm(2026-10-29 — 2025 경영관리 원본 모양): 원본 「추진실적」 칸은 표 폭의 약 17~21%(MG-3·5·11·13 쪽 캡처 여섯 곳의 칸 폭 ÷ 표 폭)이고
 * 큰 수치(15pt)를 세로로 쌓던 칸을 「뜻 수치」 본문 크기 줄로 바꿔 넓을 까닭이 없어짐 — 32mm = 사다리 칸 150mm의 21%·전폭 170mm의 19%
 */
export const TABLE_SHAPE_MM = { result: 32, bar: 14, barGap: 1.5, ladderBig: 24, ladderSub: 30, chevronPad: 7 } as const;
/** 로드맵 표 「계획」 표지(section-css .k-road__plan — 머리 글 뒤 빈칸 + 좌우 안 여백 2px씩·테두리)의 글 밖 폭(mm) */
export const ROADMAP_MARK_PAD_MM = 4 * PX + 0.2;
/**
 * 로드맵 표(table:roadmap) 값 열 머리의 그려지는 글(「계획」 표지가 붙으면 「머리 계획」)과 표지 글 밖 폭 — 그리기(section-html)와 같은 판정(roadmapCols·roadmapPlanMark).
 * 로드맵이 아니면 빈 배열(예전 셈 그대로)
 */
function roadmapHeadsMm(b: Pick<Block, "variant"> & Partial<Pick<Block, "items" | "year">>): { text: string[]; extra: number[] } {
  const items = b.items ?? [];
  if (b.variant !== "roadmap") return { text: [], extra: items.slice(1).map(() => 0) };
  const { plan } = roadmapCols(items, b.year);
  const marked = items.slice(1).map((x, k) => roadmapPlanMark(x, plan[k]));
  return { text: items.slice(1).map((x, k) => (marked[k] ? `${x} ${ROADMAP_PLAN}` : x)), extra: marked.map((m) => (m ? ROADMAP_MARK_PAD_MM : 0)) };
}

/**
 * 깔때기(steps:funnel — 2026-11-09 P4, section-css .k-fun): 오른쪽 집계 기준 칸(어느 칸이든 note가 있을 때만) 폭 비율 · 띠 자리와 그 칸 사이(mm) ·
 * 마지막 띠 폭 비율(첫 띠 = 띠 자리 전부, 사이는 고르게 줄어듦) · 띠 안 여백 좌우(px — 비스듬한 옆 7px 포함) · 집계 기준 칸 왼쪽 선 + 안 여백(px) · 띠 사이(mm)
 */
export const FUNNEL = { noteRatio: 0.34, gapMm: 2, minRatio: 0.6, padPx: 10, notePadPx: 5, rowGapMm: 0.8 } as const;
/** 깔때기 폭(mm): 집계 기준 칸(없으면 0)·띠 자리(area)·단계마다 띠 폭 — 그리기(section-html)·판면 어림이 같이 씀 */
export function funnelMm(b: Pick<Block, "cells">, width: number): { note: number; area: number; bands: number[] } {
  const note = b.cells.some((c) => c.note) ? width * FUNNEL.noteRatio : 0;
  const area = width - (note ? note + FUNNEL.gapMm : 0);
  const n = b.cells.length;
  return { note, area, bands: b.cells.map((_, i) => area * (n > 1 ? 1 - (i / (n - 1)) * (1 - FUNNEL.minRatio) : 1)) };
}
/** 다층 차단(steps:layers — 2026-11-09 P4, section-css .k-lay): 왼쪽 층 표지 칸 · 층 이름 칸(어느 층이든 이름이 있을 때만) 폭(mm) — 나머지가 조치 불릿·결과 줄 칸 */
export const LAYER_MM = { mark: 14, head: 30 } as const;
/**
 * 모양 변형 뒤 절반(2026-11-09 P4 — section-css와 같은 값, mm): PDCA 6칸 고리의 두 줄 사이 화살표 줄(.k-pdca--6 가운데 줄) · 협업 수렴형 ▼ 줄(.k-hubc__arr) ·
 * 협업 수렴형 기관 칸 사이(.k-hubc__nodes) · 협업 가로형 같은 쪽 기관 사이(.k-hub--row 사이 칸) · 2단 라벨 흐름 표 묶음 사이 ▼ 줄(tr.k-lad__arr)
 */
export const SHAPE_GAP_MM = { pdcaRing: 5, hubArrow: 5, hubNodes: 3, ladderArrow: 4 } as const;
/** 갈래 × 단계 행렬(matrix — 2026-11-10 P5, section-css table.k-mx): 왼쪽 행(단계) 머리 열 폭(mm) — 나머지를 갈래 열이 고르게 나눔 */
export const MATRIX_MM = { rowHead: 20 } as const;
/**
 * 재편 매핑도(remap — 2026-11-10 P5, section-css .k-remap): 가운데 선 칸 폭(mm) · 왼쪽 AS-IS 열 비율(선 칸을 뺀 폭의) · 상자를 감싼 자리의 위아래 여백(mm, 한 쪽) ·
 * 상자 안 여백 좌우·위아래(px) · 머리 줄(AS-IS · TO-BE 칩 — 칩 8pt/1.35 + 테두리 + 아래 1mm)
 */
export const REMAP = { linkMm: 14, fromRatio: 0.36, slotPadMm: 0.8, padXPx: 5, padYPx: 2, headMm: 8 * 1.35 * PT + 0.4 + 1 } as const;
/** 재편 매핑도 열 폭(mm): 왼쪽 AS-IS 열 · 가운데 선 칸 · 오른쪽 TO-BE 열 — 그리기(section-html)·판면 어림이 같이 씀 */
export function remapMm(width: number): { from: number; link: number; to: number } {
  const from = (width - REMAP.linkMm) * REMAP.fromRatio;
  return { from, link: REMAP.linkMm, to: width - REMAP.linkMm - from };
}

/** 추진실적 열 표의 왼쪽 행 머리 열(행 머리가 하나라도 있을 때) */
export const resultRowHeadMm = (width: number) => tableRowHeadMm(width - TABLE_SHAPE_MM.result);

/**
 * 블록이 놓이는 폭: 라벨 있는 사다리 칸 150mm, 전폭 170mm(전폭 종류·라벨 없음·배치 전폭·단 띠), 막대가 붙은 행은 막대 칸만큼 좁음,
 * 가로 반씩(span half)은 그 그릇 폭에서 사이 4mm를 뺀 절반 — 짝이 있다고 보고 셈(짝 없는 half는 렌더러·어림이 그릇 폭 전부로 그림 — blockRooms)
 */
export function blockWidth(b: LayoutBlock, withChart = false): number {
  const base = containerOf(b) === "row" ? LADDER_TD_MM : PAGE_MM.width;
  const w = withChart ? base - ROW_CHART_MM : base;
  return cleanSpan(b.kind, b.span) ? (w - PAIR_GAP_MM) / 2 : w;
}

/** 짝 없이 혼자 놓인 블록의 폭(span을 무시 — 짝이 없는 half는 그릇 폭 전부) */
export const soloWidth = (b: LayoutBlock, withChart = false) => blockWidth(b.span === undefined ? b : { kind: b.kind, label: b.label, layout: b.layout }, withChart);

/** 전략체계도 왼쪽 층 이름 열 폭(section-css .k-strat th) */
export const STRAT_TIER_MM = 16;
/** 칸 사이 기호 칸 — 카드 묶음 ✚·▶·시기 흐름 ▶·PDCA ▶(section-css·section-html·section-hwpx와 같은 REPORT_STYLE.join.gapMm) */
const JOIN_GAP_MM = REPORT_STYLE.join.gapMm;
/** 좁은 칸 본문 안 여백 좌우 합 — 카드·PDCA 칸(.k-card__b)·단계(.k-proc__b)·시기(.k-tl__b) 본문(REPORT_STYLE.boxPadX) */
const BOX_PAD_MM = 2 * REPORT_STYLE.boxPadX * PX;
/** PDCA 칸 머리의 단계 표지 원(section-css .k-pdca__m — 지름 4.6mm + 사이 1.4mm) */
const PDCA_MARK_MM = 6;

export function slotOf(b: Pick<Block, "kind" | "variant" | "cells"> & Partial<Pick<Block, "items">>, width: number): Slot {
  const n = Math.max(1, b.cells.length);
  const pad = (px: number) => px * PX;
  switch (b.kind) {
    case "strategy": {
      // 표 열: (폭 − 층 이름 열) ÷ 열 수, 칸 안 여백 좌우 3px
      const col = (width - (b.items?.length ? STRAT_TIER_MM : 0)) / n;
      return { body: col - pad(6) - INDENT_MM, head: col - pad(6), note: col - pad(6) };
    }
    case "matrix": {
      // 행렬(2026-11-10 P5): 행 머리 열(MATRIX_MM.rowHead) + 갈래 열 n개를 고르게 — body = 칸 값 불릿, head = 갈래 머리, note = 행 머리. 칸 안 여백 좌우 4px
      const col = (width - MATRIX_MM.rowHead) / n;
      return { body: col - pad(8) - INDENT_MM, head: col - pad(8), note: MATRIX_MM.rowHead - pad(8) };
    }
    case "remap": {
      // 재편 매핑도(2026-11-10 P5): body = TO-BE 설명 불릿, head = TO-BE 이름(돋움 11pt), note = AS-IS 이름 상자 — 상자 안 여백 좌우 REMAP.padXPx·가는 테두리
      const g = remapMm(width);
      const box = (w: number) => w - pad(2 * REMAP.padXPx) - 0.34;
      return { body: box(g.to) - INDENT_MM, head: box(g.to), note: box(g.from) };
    }
    case "pdca": {
      // 4칸·5칸은 한 줄, 6칸은 세 칸씩 두 줄 고리(2026-11-09 P4 — blocks.ts PDCA_RING)
      const cols = b.cells.length === 6 ? 3 : b.cells.length === 5 ? 5 : 4;
      const cell = (width - JOIN_GAP_MM * (cols - 1)) / cols;
      return { body: cell - BOX_PAD_MM - INDENT_MM, head: cell - pad(8) - PDCA_MARK_MM, note: cell - pad(8) };
    }
    case "cards": {
      const cols = Math.min(4, n);
      // 칸 사이: ✚·▶ JOIN_GAP_MM, VS 원 9mm(두 칸), 그 밖 3mm
      const gaps = b.variant === "vs" ? QA_VS_MM : b.variant === "plus" || b.variant === "arrow" ? JOIN_GAP_MM * (cols - 1) : 3 * (cols - 1);
      const cell = (width - gaps) / cols;
      return { body: cell - BOX_PAD_MM - INDENT_MM, head: cell - pad(8), note: cell - pad(8) };
    }
    case "steps": {
      if (b.variant === "zigzag") {
        const cell = (width - 7 - pad(6)) / 2;
        return { body: cell - pad(8) - INDENT_MM, head: cell - 12, note: cell - pad(8) };
      }
      // 깔때기: 칸 글은 가장 좁은(마지막) 띠 안 — 높이 어림은 단계마다 제 띠 폭(funnelMm), note = 오른쪽 집계 기준 칸
      if (b.variant === "funnel") {
        const g = funnelMm(b, width);
        const band = g.bands[g.bands.length - 1] - pad(2 * FUNNEL.padPx);
        return { body: band, head: band, note: g.note - pad(FUNNEL.notePadPx) };
      }
      // 다층 차단: 층 표지 칸 | 층 이름 칸(head) | 조치 불릿·결과 줄 칸(body·note), 칸 안 여백 좌우 4px
      if (b.variant === "layers") {
        const head = b.cells.some((c) => c.head) ? LAYER_MM.head : 0;
        const body = width - LAYER_MM.mark - head - pad(8);
        return { body: body - INDENT_MM, head: head - pad(8), note: body };
      }
      const cell = width / n;
      return { body: cell - BOX_PAD_MM - INDENT_MM, head: cell - pad(12) - 5, note: cell - pad(6) };
    }
    case "timeline": {
      if (b.variant === "dots") {
        const cell = width / n - pad(6);
        return { body: cell, head: cell, note: cell - pad(16) };
      }
      // 결과 줄(note)도 본문 칸(.k-tl__b) 안
      const cell = (width - JOIN_GAP_MM * (n - 1)) / n;
      return { body: cell - BOX_PAD_MM - INDENT_MM, head: cell, note: cell - BOX_PAD_MM };
    }
    case "compare":
      if (isPanelCompare(b)) {
        const cell = (width - 8) / 2;
        return { body: cell - pad(10) - INDENT_MM - 5, head: cell - pad(8), note: cell };
      }
      return { body: width * 0.39 - pad(10) - INDENT_MM, head: width * 0.15 - pad(10), note: width * 0.4 - pad(10) - INDENT_MM - 1.2 };
    case "hub": {
      // 가로형(2026-11-09 P4): 기관을 가운데 양옆 한 줄로 — 가운데 옆 손 잡기 칸 9mm 둘 + 같은 쪽 기관 사이 3mm, 가운데는 기관 칸의 1.2배(기관 둘이면 예전 협업 구조와 같은 폭)
      if (b.variant === "row" && n >= 3) {
        const unit = (width - 18 - SHAPE_GAP_MM.hubNodes * (n - 3)) / (n - 1 + 1.2);
        return { body: unit * 1.2 - pad(10) - INDENT_MM, head: unit - pad(18), note: unit - pad(10) };
      }
      // 수렴형: 기관 칸이 위 한 줄(사이 3mm), 가운데 결과 칸은 그 아래 전폭
      if (b.variant === "converge" && n >= 3) {
        const cell = (width - SHAPE_GAP_MM.hubNodes * (n - 2)) / (n - 1);
        return { body: width - pad(10) - INDENT_MM, head: cell - pad(18), note: cell - pad(10) };
      }
      if (n - 1 === 2) {
        const unit = (width - 18) / 3.2;
        return { body: unit * 1.2 - pad(10) - INDENT_MM, head: unit - pad(18), note: unit - pad(10) };
      }
      const center = ((width - 9) * 0.9) / 2.5;
      const list = ((width - 9) * 1.6) / 2.5;
      return { body: center - pad(10) - INDENT_MM, head: list * 0.3 - pad(8), note: list * 0.7 - pad(8) - INDENT_MM };
    }
    case "voices": {
      const cols = Math.min(2, n);
      const cell = (width - 4 * (cols - 1)) / cols - 15 - 3 - pad(12);
      return { body: cell, head: cell, note: cell };
    }
    case "quotes": {
      const cell = n > 1 ? (width - 6) / 2 : width;
      return { body: cell - pad(10) - INDENT_MM, head: cell - pad(8), note: cell };
    }
    case "band":
      return { body: width - 18 - 2 - 4, head: 18, note: width };
    case "stats":
      // 수치 띠 = 추진성과 굵은 불릿 목록(2026-10-28 — 칸마다 한 줄 「성과 문장(시점 수치)」, statsLine): 놓인 폭 전체가 한 줄
      return { body: width - INDENT_MM, head: width, note: width };
    case "case":
      // 우수사례 STEP 흐름(2026-11-09 P4): 상자 안 여백 좌우 5px 안에 단계 칸이 ▶(JOIN_GAP_MM) 사이로 나란히 — 단계 칸 안 여백 좌우 4px, 칸 머리(STEP + 단계 이름)·글이 같은 폭
      if (b.variant === "steps") {
        const k = Math.max(1, b.items?.length ?? 1);
        const st = (width - pad(10) - JOIN_GAP_MM * (k - 1)) / k - pad(8);
        return { body: st, head: st, note: width };
      }
      // 인용형: 인용 문단(불릿 없음 — 가운데) · 결과 띠(상자 안 여백 안, 띠 안 여백 좌우 6px)
      if (b.variant === "quote") return { body: width - pad(12), head: width - 30, note: width - pad(10) - pad(12) };
      return { body: width - pad(12) - INDENT_MM, head: width - 30, note: width };
    case "define":
      return { body: width - pad(12) - INDENT_MM, head: width - 30, note: width };
    case "qa":
      // Q&A 상자: 테두리·안 여백 12px, 왼쪽 Q·A 표지 칸(QA_MARK_MM) — 질문은 돋움 굵게, 답은 불릿
      return { body: width - pad(12) - QA_MARK_MM - INDENT_MM, head: width - pad(12) - QA_MARK_MM, note: width };
    case "table": {
      // 추진실적 열 표: 오른쪽 결과 칸(TABLE_SHAPE_MM.result) + 왼쪽 행 머리 열(행 머리가 있을 때) + 추진내용 불릿 칸 — body = 불릿, head = 행 머리, note = 결과 칸
      if (b.variant === "result") {
        const rowHead = b.cells.some((c) => c.head) ? resultRowHeadMm(width) : 0;
        return { body: width - TABLE_SHAPE_MM.result - rowHead - pad(8) - INDENT_MM, head: rowHead - pad(8), note: TABLE_SHAPE_MM.result - pad(8) };
      }
      // 2단 라벨 표(흐름 표 cascade도): 큰 라벨 열 + 하위 라벨 열(tag가 있을 때) + 내용 불릿 칸 — body = 불릿, head = 큰 라벨, note = 하위 라벨
      if (isLadderTable(b)) {
        const sub = b.cells.some((c) => c.tag) ? TABLE_SHAPE_MM.ladderSub : 0;
        return { body: width - TABLE_SHAPE_MM.ladderBig - sub - pad(8) - INDENT_MM, head: TABLE_SHAPE_MM.ladderBig - pad(8), note: sub - pad(8) };
      }
      // 수치 표: 행 머리 열 + 값 열(tableColsMm — 글 길이를 따름, 여기 값 칸은 값 열 평균 폭) — 칸 안 여백 좌우 4px. 막대 표는 값 옆 막대 칸만큼 글이 좁고, 쉐브론 머리는 화살표 안 여백만큼 머리 글이 좁음.
      // 높이 어림(blockHeight)은 열마다 폭을 따로 씀
      const [rowHead, ...vals] = tableColsMm(b, width);
      const cell = (width - rowHead) / vals.length;
      if (b.variant === "bars") return { body: cell - pad(8) - TABLE_SHAPE_MM.bar - TABLE_SHAPE_MM.barGap, head: cell - pad(8), note: rowHead - pad(8) };
      if (isChevronTable(b)) return { body: cell - pad(8), head: cell - TABLE_SHAPE_MM.chevronPad, note: rowHead - pad(8) };
      return { body: cell - pad(8), head: cell - pad(8), note: rowHead - pad(8) };
    }
    default:
      return { body: width - INDENT_MM, head: width, note: width };
  }
}

// ---------------------------------------------------------------------------
// 수치 띠(stats) — 2026-10-28: 2025 추진성과 행 모양(굵은 테두리 상자 + 진회색 라벨 칸 + 굵은 불릿 — 경영관리 rpt25-mg-04 39·41쪽, 주요사업 최종본 119·120쪽).
// 예전 「큰 수치 칸 2~4개 가운데 정렬」은 2025·도식Pool·프레임워크에 원형이 없는 앱 고유 모양이라 버림. 렌더러(section-html)·한글(section-hwpx)·어림이 아래 규칙 하나를 같이 씀

/** 시점만 적은 덧글(「’26.8」·「’25년」·「’26.4~」·「’26 상반기」, 뒤 「기준」 허용) — 수치 앞 위첨자로(2025 「^{’24년}164명」). 위첨자에서 「기준」은 뺌 */
const TIME_NOTE = /^((?:’\d{2}|\d{4})(?:\.\d{1,2}){0,2}(?:년도?|월)?(?:\s?(?:상반기|하반기|말))?~?)(?:\s?기준)?$/;

/**
 * 수치 띠 칸 → 추진성과 불릿 한 줄의 조각: 칩(tag) · 성과 문장(bullets[0]) · 여는 괄호 · 위첨자 시점(note가 시점뿐일 때) · 수치(head) · 덧글(시점이 아닌 note) · 닫는 괄호.
 * 「성과 문장(^{시점}수치, 덧글)」 — 문장이 없으면 괄호 없이 「^{시점}수치, 덧글」, 수치가 없으면 「성과 문장(덧글)」. 문장이 닫는 괄호로 끝나면 괄호 앞을 띄움
 */
export function statsParts(c: Pick<Block["cells"][number], "tag" | "head" | "bullets" | "note">): { tag: string; text: string; open: string; sup: string; head: string; rest: string; close: string } {
  const text = (c.bullets[0] ?? "").trim();
  let head = c.head.trim();
  const note = c.note.trim();
  // 수치에 이미 위첨자 시점이 있으면(전후 비교 「^{’24년}164명 → ^{’25년}126명」) 덧글은 위첨자로 겹쳐 쓰지 않고 뒤에.
  // 위첨자 시점은 2025 관례상 수치 앞에만 — 머리에 숫자가 없으면(「활용 중심」) 위첨자 없이 덧글을 평범하게 이음(【확인: …】 자리표시는 그대로 위첨자)
  const time = head && !head.includes("^{") && /[\d【]/.test(head) ? TIME_NOTE.exec(note) : null;
  const sup = time ? time[1] : "";
  let rest = time ? "" : note;
  const wrap = Boolean(text) && Boolean(head || rest);
  // 문장 괄호 안에 또 괄호가 들면 겹치지 않게 안쪽 괄호를 「·」 잇기로 풂(「기준(진행 중)」 → 「기준·진행 중」). 【확인: …】 자리표시 안은 건드리지 않음
  if (wrap) {
    const flat = (s: string) => (s.includes("【") ? s : s.replace(/(^|\S)?\s*[(（]([^()（）]*)[)）]/g, (_, pre: string | undefined, x: string) => (pre ? `${pre}·${x}` : x)));
    head = flat(head);
    rest = flat(rest);
  }
  return { tag: c.tag.trim(), text, open: wrap ? `${/[)\]】」]$/.test(text) ? " " : ""}(` : "", sup, head, rest: rest && head ? `, ${rest}` : rest, close: wrap ? ")" : "" };
}

/** 수치 띠 칸 한 줄 글(어림·한글 쓰기용 — 위첨자는 ^{…}, 칩은 글 앞에 빈칸으로). 빈 칸이면 빈 글 */
export function statsLine(c: Pick<Block["cells"][number], "tag" | "head" | "bullets" | "note">): string {
  const p = statsParts(c);
  const body = `${p.text}${p.open}${p.sup ? `^{${p.sup}}` : ""}${p.head}${p.rest}${p.close}`;
  return body ? `${p.tag ? `${p.tag} ` : ""}${body}` : "";
}

/** 수치 띠 블록의 불릿 줄(빈 칸 제외) */
export const statsLines = (b: Pick<Block, "cells">) => b.cells.map(statsLine).filter(Boolean);

/** 소항목에 추진성과 상자가 따로 있는가(section-html resultHtml이 상자를 그리는 조건과 같음) */
export const ownResult = (spec: { results?: unknown[]; resultCards?: unknown[]; resultChart?: { series: unknown[] } | null }) => Boolean(spec.results?.length || spec.resultCards?.length || (spec.resultChart?.series.length ?? 0) >= 2);

/** 소항목 추진성과 상자가 따로 있을 때 사다리 밖 수치 띠를 놓는 사다리 행 라벨(2025 관례 — 추진성과 상자는 소항목 끝 하나, 본문 실적은 「추진실적」 행) */
export const STATS_ROW_LABEL = "추진실적";

/** 사다리 밖(전폭·단 띠·가로 반씩) 수치 띠 상자의 라벨: 전폭 배치에 라벨이 있으면 그 라벨, 아니면 「추진성과」 */
export const statsBoxLabel = (b: LayoutBlock) => (b.label && containerOf(b) === "full" ? b.label : "추진성과");

/**
 * 사다리 행 묶음이 수치 띠 상자인지: 짝 없는 블록만이고 끝 막대를 뺀 나머지가 모두 수치 띠면 그 행 전체를 상자로(라벨 = 행 라벨, 막대는 상자 안 오른쪽).
 * 소항목 추진성과 상자가 따로 있으면(own) 상자를 두 번 그리지 않게 null(그대로 사다리 행 — 수치 띠는 불릿 목록)
 */
export function statsRow(g: LayoutGroup, blocks: LayoutBlock[], own: boolean): { main: number[]; chart?: number } | null {
  if (own || g.type !== "row" || !g.units.every((u) => u.length === 1)) return null;
  const flat = g.units.flat();
  const last = flat.at(-1)!;
  const chart = flat.length > 1 && blocks[last].kind === "chart" ? last : undefined;
  const main = chart === undefined ? flat : flat.slice(0, -1);
  return main.every((k) => blocks[k].kind === "stats") ? { main, ...(chart === undefined ? {} : { chart }) } : null;
}

// ---------------------------------------------------------------------------
// 높이(mm) 어림

const HEAD_MM = 10.6 * 1.5 * PT; // 돋움 10.6pt/1.5
const HEAD11_MM = 11 * 1.5 * PT;
/**
 * 블록 제목 띠(section-css .k-dg-title — REPORT_STYLE.titleBand, 2026-10-29) 높이: 줄 수 × 돋움 10.6pt/1.5 + 안 여백 위아래(바깥 여백 0).
 * 줄 수는 띠 폭(놓인 폭 − 안 여백 좌우)에서 돋움 굵게 어절 단위로 셈. 예전은 늘 한 줄 + 위 여백 1mm로 셌으나 화면의 위 여백은 0이었음(초기화 규칙이 이김). 제목이 없으면 0.
 * mg = 경영관리 블록 위 제목(.k-dg-title--mg — REPORT_STYLE.titleMark, 2026-11-03): 「□ 」 + 제목 — 줄 수 × 돋움 굵게 pt.subhead/lh.subhead + 바깥 여백 위아래,
 * 줄 폭 = 놓인 폭 − 내어쓰기(표지 자리). 수치 띠 상자 안 제목(statsBoxMm)은 mg여도 띠
 */
export function blockTitleMm(title: string, widthMm: number, mg = false): number {
  if (!title) return 0;
  if (mg) {
    const tm = REPORT_STYLE.titleMark;
    const pt = REPORT_STYLE.pt.subhead;
    return Math.max(1, lineCount(title, widthMm - tm.hangEm * pt * PT, pt, true)) * pt * REPORT_STYLE.lh.subhead * PT + (tm.beforePx + tm.afterPx) * PX;
  }
  const tb = REPORT_STYLE.titleBand;
  return Math.max(1, lineCount(title, widthMm - 2 * tb.padX * PX, 10.6, true)) * HEAD_MM + 2 * tb.padY * PX;
}
// 칸 글(본문)은 자간 맞춤을 반영한 줄 수로 셈(화면과 같게)
const lines = (xs: string[], w: number, pt = BODY_PT, dotum = false) => xs.reduce((s, x) => s + (dotum || pt !== BODY_PT ? lineCount(x, w, pt, dotum) : bodyLayout(x, w).lines), 0);
const max = (xs: number[]) => (xs.length ? Math.max(...xs) : 0);

/** 인용 한 칸의 줄 수: 인용 글(본문 크기, 자간 맞춤) 뒤에 출처(9.5pt 작은 글)가 이어 붙음 */
function quoteLines(c: Block["cells"][number], w: number): number {
  const q = bodyLayout(`“${c.bullets[0] ?? ""}”`, w);
  if (!c.note) return q.lines;
  const noteMm = textEm(`(${c.note})`) * 9.5 * PT;
  // 자간 맞춤(fit-dom fitTextLines)은 출처까지 한 칸 글로 줄이므로, 줄마다 SQUEEZE만큼 더 들어감
  const room = (1 - q.last) * w + SQUEEZE * w * q.lines;
  return q.lines + (noteMm > room ? Math.ceil((noteMm - room) / w) : 0);
}

/** 정의 상자 칩 줄(9.5pt 돋움 칩 + 칩 사이 화살표, 넘치면 다음 줄 — CSS flex-wrap): 줄 수만큼 높이 */
function chipRowsMm(items: string[], w: number): number {
  if (!items.length) return 0;
  const chip = (x: string) => Math.min(w, textEm(x, true) * 9.5 * PT + 12 * PX + 0.3);
  let rows = 1;
  let used = 0;
  let extra = 0;
  items.forEach((x, i) => {
    const cw = chip(x);
    // 칩 하나가 줄보다 길면 칩 안에서 줄바꿈
    if (cw >= w) extra += (lineCount(x, w - 12 * PX, 9.5, true) - 1) * 9.5 * 1.5 * PT;
    const need = (i ? 1.6 + 3.4 + 1.6 : 0) + cw;
    if (used && used + need > w) {
      rows += 1;
      used = cw;
    } else used += need;
  });
  return rows * (9.5 * 1.5 * PT + 0.3) + (rows - 1) * 1.6 + extra + 0.8;
}

/** 블록 하나의 높이(mm) — width는 blockWidth(막대가 붙은 행이면 좁은 폭), centerExtra는 협업 가운데 칸에 더할 높이(로고 묶음), mg = 경영관리 블록 위 제목 모양(blockTitleMm) */
export function blockHeight(b: Block, width: number, centerExtra = 0, mg = false): number {
  const s = slotOf(b, width);
  const L = LINE_MM;
  const cellBody = (c: Block["cells"][number]) => lines(c.bullets, s.body) * L;
  // 단계 흐름은 렌더러처럼 칸 제목·칩의 「Step N」·「N단계」를 뗀 글로 셈(번호 칩이 차례를 보임)
  // 연도 흐름(chevron)은 렌더러가 칸 머리에 head만 씀(tag는 안 그림 — 2026-09-27 행별 실측)
  const headText = (c: Block["cells"][number]) => (b.kind === "steps" ? [c.tag.replace(/^(Step\s?\d+|\d단계)$/, ""), c.head.replace(/^(Step\s?\d+|\d단계)\s*/, "")] : b.kind === "timeline" ? [c.head] : [c.tag, c.head]).filter(Boolean).join(" ");
  const heads = (pt = 10.6) => max(b.cells.map((c) => lineCount(headText(c), s.head, pt, true))) * (pt === 11 ? HEAD11_MM : HEAD_MM);
  const notes = max(b.cells.map((c) => lineCount(c.note, s.note))) * L;
  switch (b.kind) {
    case "bullets":
      return blockTitleMm(b.title, width, mg) + lines(b.items, s.body) * L + 0.5;
    case "cards":
      return blockTitleMm(b.title, width, mg) + heads() + max(b.cells.map(cellBody)) + (notes ? notes + 0.6 : 0) + 1.9;
    case "steps":
      if (b.variant === "zigzag") {
        const row = (cs: Block["cells"]) => max(cs.map((c) => lineCount(c.head, s.head, 10.6, true))) * HEAD_MM + max(cs.map((c) => lines(c.bullets, s.body) * L + (c.note ? lineCount(c.note, s.note) * L + 0.8 : 0))) + 1.2;
        // ㄹ자: 위 줄 = 1·4단계, 아래 줄 = 2·3단계
        return row([b.cells[0], b.cells[3]].filter(Boolean)) + row([b.cells[1], b.cells[2]].filter(Boolean)) + 5 + 2.4;
      }
      if (b.variant === "funnel") {
        // 깔때기(section-css .k-fun): 단계마다 [띠(머리 돋움 11pt + 수치 문단, 안 여백 위아래 1px) | 집계 기준 칸(본문 문단)] 중 큰 것 + 띠 사이, 위 여백 3px
        const g = funnelMm(b, width);
        const rows = b.cells.map((c, i) => {
          const w = g.bands[i] - 2 * FUNNEL.padPx * PX;
          const band = lineCount(c.head, w, 11, true) * HEAD11_MM + c.bullets.reduce((n, x) => n + bodyLines(x, w), 0) * L + 2 * PX;
          return Math.max(band, c.note ? bodyLines(c.note, s.note) * L : 0);
        });
        return blockTitleMm(b.title, width, mg) + rows.reduce((a, x) => a + x, 0) + FUNNEL.rowGapMm * Math.max(0, rows.length - 1) + 3 * PX;
      }
      if (b.variant === "layers") {
        // 다층 차단(section-css .k-lay): 층마다 [층 표지(맑은 고딕 10.4pt) | 층 이름(돋움 11pt) | 불릿 + 결과 줄] 중 큰 것 + 안 여백 위아래 2px, 굵은 테두리 1.2mm
        const TH = 10.4 * 1.45 * PT;
        return blockTitleMm(b.title, width, mg) + b.cells.reduce((n, c, i) => n + Math.max(lineCount(layerMark(c, i), LAYER_MM.mark - 8 * PX, 10.4, true) * TH, c.head ? lineCount(c.head, s.head, 11, true) * HEAD11_MM : 0, lines(c.bullets, s.body) * L + (c.note ? bodyLines(c.note, s.note) * L : 0)) + 4 * PX, 0) + 1.2;
      }
      return blockTitleMm(b.title, width, mg) + heads(11) + max(b.cells.map(cellBody)) + (notes ? notes + 0.8 : 0) + 2.6;
    case "timeline":
      // 연혁 점 칸 글은 문단 p(자간 맞춤 없음)
      if (b.variant === "dots") return 4.6 + 5.6 + max(b.cells.map((c) => c.bullets.reduce((n, x) => n + bodyLines(x, s.body), 0) * L + (c.note ? 5.2 : 0))) + 2.6;
      // 진행 상태(status — 2026-11-09 P4): 칸 머리 뒤 상태 표지(머리와 같은 글꼴 + 좌우 안 여백·테두리 — 로드맵 「계획」 표지와 같은 모양 ROADMAP_MARK_PAD_MM)까지 한 머리 글
      if (b.variant === "status")
        return blockTitleMm(b.title, width, mg) + max(b.cells.map((c) => lineCount(c.tag ? `${c.head} ${c.tag}` : c.head, s.head - (c.tag ? ROADMAP_MARK_PAD_MM : 0), 11, true))) * HEAD11_MM + max(b.cells.map((c) => cellBody(c) + (c.note ? lineCount(c.note, s.note) * L + 0.3 : 0))) + 1.8;
      return blockTitleMm(b.title, width, mg) + heads(11) + max(b.cells.map((c) => cellBody(c) + (c.note ? lineCount(c.note, s.note) * L + 0.3 : 0))) + 1.8;
    case "compare":
      if (isPanelCompare(b)) {
        // 그림(section-html): 왼쪽 = As-Is 패널 안·오른쪽 = To-Be 패널 안(그 패널 글 폭만 그림 폭 + 사이 2mm + 오른쪽 여백 2mm 줄어듦), 가운데 = 두 패널 사이 칸(그림 폭 + 4mm)
        const figs = b.figures ?? [];
        const center = figs.find((f) => f.pos === "center");
        const inside = (to: boolean) => figs.filter((f) => f.pos === (to ? "right" : "left"));
        const side = (to: boolean) =>
          Math.max(
            max([lineCount(b.items[to ? 1 : 0] ?? "", s.head, 10.6, true), 1]) * HEAD_MM + b.rows.reduce((n, r) => n + bodyLines(panelRowText(r, to), panelTextMm(b, s, to)) * L, 0) + 1.6,
            ...inside(to).map((f) => HEAD_MM + figureBoxMm(f) + 1.2),
          );
        return blockTitleMm(b.title, width, mg) + Math.max(side(false), side(true), 18, center ? figureBoxMm(center) + 1 : 0) + 1;
      }
      // 기존→개선 화살표 칸(세로 24mm)이 표 몸통의 최소 높이
      // 표 테두리·머리 행 여백: 행별 실측(2026-09-27, 32행)이 평균 1.8mm 커서 끝 여백 1 → 2.6mm
      return blockTitleMm(b.title, width, mg) + HEAD11_MM + Math.max(24.5, b.rows.reduce((n, r) => n + Math.max(lineCount(r.key, s.head, 11, true) * HEAD11_MM, lines(r.before, s.body) * L, lines(r.after, s.note) * L) + 1.1, 0)) + 2.6;
    case "hub": {
      const [center, ...nodes] = b.cells;
      if (!center) return 0;
      const t = blockTitleMm(b.title, width, mg);
      // 가로형·수렴형(2026-11-09 P4): 기관 칸 = 이름(돋움 10.6pt — 좁은 칸은 여러 줄) + 역할 한 문단. 가로형은 가운데 칸과 나란히, 수렴형은 기관 줄 + ▼ 줄 + 가운데 결과 칸(전폭)
      const node = (c: Block["cells"][number]) => lineCount(c.head, s.head, 10.6, true) * HEAD_MM + bodyLines(c.bullets.join(" / "), s.note) * L + 1.3;
      const mid = HEAD_MM + lines(center.bullets, s.body) * L + centerExtra;
      if (b.variant === "row" && nodes.length >= 2) return t + max([mid, ...nodes.map(node)]) + 1.2;
      if (b.variant === "converge" && nodes.length >= 2) return t + max(nodes.map(node)) + SHAPE_GAP_MM.hubArrow + mid + 1 + 1.2;
      if (nodes.length === 2) return t + max([HEAD_MM + lines(center.bullets, s.body) * L + centerExtra, ...nodes.map((c) => HEAD_MM + bodyLines(c.bullets.join(" / "), s.note) * L + 1.3)]) + 1.2;
      const list = nodes.reduce((n, c) => n + Math.max(lineCount(c.head, s.head, 10.2, true) * 5, lines(c.bullets, s.note) * L) + 0.6, 0);
      return t + Math.max(HEAD_MM + lines(center.bullets, s.body) * L + 1 + centerExtra, list) + 1.2;
    }
    case "voices": {
      const cols = Math.min(2, b.cells.length);
      const rowsN = Math.ceil(b.cells.length / cols);
      return blockTitleMm(b.title, width, mg) + rowsN * Math.max(15, max(b.cells.map((c) => bodyLines(`“${c.bullets[0] ?? ""}”`, s.body) * L + 1.2))) + (rowsN - 1) * 4 + 1.6;
    }
    case "quotes":
      return max(b.cells.map((c) => HEAD_MM + 0.3 + quoteLines(c, s.body) * L)) + 0.8;
    case "define":
      return HEAD_MM + (b.text ? bodyLines(b.text, s.body + INDENT_MM) * L : 0) + chipRowsMm(b.items, s.body + INDENT_MM) + 2.1;
    case "band":
      return Math.max(1, lineCount(`▶ ${b.text} ◀`, s.body, 10.6, true)) * 10.6 * 1.6 * PT + 1.3;
    case "banner":
      return lineCount(b.text, width - 6, 12.8, true) * 12.8 * 1.45 * PT + 3.2;
    case "subhead":
      return lineCount(b.text, width, 12, true) * 12 * 1.4 * PT + 2.4;
    case "case":
      // STEP 흐름(2026-11-09 P4, section-css .k-case__steps): 단계 칸마다 STEP 띠(돋움 10.6pt 한 줄 + 아래 1px) + 「단계 이름」 굵게 이은 글(본문 문단) + 칸 아래 여백 2px·테두리 0.5mm 중 가장 높은 칸, 위 여백 1px
      if (b.variant === "steps")
        return (
          HEAD11_MM +
          max(
            b.items.map((x) => {
              const kv = caseLabel(x);
              return HEAD_MM + PX + bodyLines(kv ? `${kv.label} ${kv.text}` : x, s.body) * L + 2 * PX + 0.5;
            }),
          ) +
          PX +
          2.6
        );
      // 인용형: 인용 문단(“…” — 화자 칩이 있으면 앞에) + 결과 띠 줄마다(본문 굵게 한 문단, 띠 안 여백 위아래 1px·띠 사이 2px)
      if (b.variant === "quote") {
        const [q = "", ...res] = b.items;
        const kv = caseLabel(q);
        return HEAD11_MM + bodyLines(`${kv ? `${kv.label} ` : ""}“${kv?.text ?? q}”`, s.body) * L + res.reduce((n, x) => n + bodyLines(x, s.note) * L + 4 * PX, 0) + 2.6;
      }
      return HEAD11_MM + lines(b.items, s.body) * L + 2.6;
    case "chart":
      return CHART_MM;
    case "qa":
      // 쌍마다 질문 줄(돋움 굵게) + 답(하나면 불릿 점·들여쓰기 없음), 쌍 사이 0.8mm, 상자 테두리·여백 1.6mm
      return blockTitleMm(b.title, width, mg) + b.cells.reduce((n, c) => n + lineCount(c.head, s.head, 10.6, true) * HEAD_MM + lines(c.bullets, qaAnswerWidth(c, s)) * L + 0.8, 0) + 1.6;
    case "table": {
      // 머리 줄(맑은 고딕 10.4pt/1.45) + 행마다 가장 긴 칸(행 머리는 돋움 10.4pt, 값은 본문) + 칸 여백 2px, 위 굵은 선·아래 선 1.2mm
      const TH = 10.4 * 1.45 * PT;
      const t = blockTitleMm(b.title, width, mg);
      if (b.variant === "result") {
        // 머리 행(resultHeads — 수치 표 머리 칸과 같은 맑은 고딕 10.4pt) + 본문. 결과 칸(section-html resultTableHtml): series마다 「뜻 수치」 돋움 굵게 본문 크기 한 줄(어절 단위) ·
        // 시점 줄(text — 괄호, 바탕 9.5pt, 위 1px) · series 없으면 text는 불릿 · 행마다 결과(note)는 그 행 칸의 불릿. 칸 안 여백 위아래 2px(왼쪽 칸은 1px)
        const RL = REPORT_STYLE.lh;
        const head = max(resultHeads(b).map((x, k, all) => lineCount(x, k === all.length - 1 ? s.note : k === 0 && all.length === 3 ? s.head : s.body + INDENT_MM, 10.4, true))) * TH + 2 * PX;
        const bulletW = s.note - INDENT_MM;
        const result = b.series.reduce((n, x) => n + lineCount([x.label, x.value].filter(Boolean).join(" "), s.note, BODY_PT, true) * BODY_PT * RL.resSeries * PT, 0) +
          (!b.text ? 0 : b.series.length ? lineCount(resultTimeText(b.text), s.note, 9.5, false, true) * 9.5 * RL.resLine * PT + PX : lines([b.text], bulletW) * L);
        const leftRow = (c: Block["cells"][number]) => Math.max(c.head ? lineCount(c.head, s.head, 10.4, true) * TH : 0, lines(c.bullets, s.body) * L) + 2 * PX;
        if (resultPerRow(b)) return t + head + b.cells.reduce((n, c, i) => n + Math.max(leftRow(c), (i === 0 ? result : 0) + (c.note ? lines([c.note], bulletW) * L : 0) + 4 * PX), 0) + 1.2;
        return t + head + Math.max(b.cells.reduce((n, c) => n + leftRow(c), 0), result + 4 * PX) + 1.2;
      }
      if (isLadderTable(b)) {
        // 큰 라벨 묶음마다: 행(하위 라벨 돋움 · 내용 불릿) 합과 큰 라벨 줄 중 큰 것. 흐름 표(cascade — 2026-11-09 P4)는 묶음 사이 ▼ 줄마다 더함
        const groups = ladderGroups(b.cells);
        const arrows = b.variant === "cascade" ? (groups.length - 1) * SHAPE_GAP_MM.ladderArrow : 0;
        return t + groups.reduce((n, g) => {
          const rows = b.cells.slice(g.start, g.start + g.rows).reduce((m, c) => m + Math.max(c.tag ? lineCount(c.tag, s.note, 10.4, true) * TH : 0, lines(c.bullets, s.body) * L) + 2 * PX, 0);
          return n + Math.max(rows, lineCount(g.head, s.head, 10.4, true) * TH + 2 * PX);
        }, 0) + 1.2 + arrows;
      }
      // 열마다 폭(tableColsMm — 그리기와 같은 값). 쉐브론 머리(로드맵 포함): 화살표 칸 위아래 여백 1px씩 더(section-css .k-chev), 로드맵 계획 열은 「계획」 표지까지 한 머리 글
      const cols = tableColsMm(b, width);
      const colAt = (k: number) => cols[k + 1] ?? cols.at(-1)!;
      const chev = isChevronTable(b);
      const road = roadmapHeadsMm(b);
      const headW = (k: number) => colAt(k) - (chev ? TABLE_SHAPE_MM.chevronPad : 8 * PX) - (road.extra[k] ?? 0);
      const bodyW = (k: number) => colAt(k) - 8 * PX - (b.variant === "bars" ? TABLE_SHAPE_MM.bar + TABLE_SHAPE_MM.barGap : 0);
      const head = max([lineCount(b.items[0] ?? "", s.note, 10.4, true), ...b.items.slice(1).map((x, k) => lineCount(road.text[k] ?? x, headW(k), 10.4, true))]) * TH + 2 * PX + (chev ? 2 * PX : 0);
      const body = b.cells.reduce((n, c) => n + Math.max(lineCount(c.head, s.note, 10.4, true) * TH, max(c.bullets.map((x, k) => bodyLines(x, bodyW(k)) * L))) + 2 * PX, 0);
      return blockTitleMm(b.title, width, mg) + head + body + 1.2;
    }
    case "strategy": {
      // 표 행마다 칸 안 여백 위아래 2px + 테두리: 목표 띠(돋움 굵게, 있을 때) · 열 머리(돋움 굵게) · 과제(본문 불릿) · 지표(9.5pt 돋움, 있을 때) — 층 이름 칸(9.5pt 돋움)이 더 길면 그 높이
      const ROW = 4 * PX + 0.3;
      const tierW = STRAT_TIER_MM - 4 * PX;
      const tier = (i: number) => (b.items[i] ? lineCount(b.items[i], tierW, 9.5, true) * 9.5 * 1.3 * PT : 0);
      const cols = width - (b.items.length ? STRAT_TIER_MM : 0);
      const top = b.text ? Math.max(lineCount(b.text, cols - 8 * PX, 10.6, true) * HEAD_MM, tier(0)) + ROW : 0;
      const head = Math.max(max(b.cells.map((c) => lineCount([c.tag, c.head].filter(Boolean).join(" "), s.head, 10.6, true))) * HEAD_MM, tier(b.text ? 1 : 0)) + ROW;
      const body = Math.max(max(b.cells.map((c) => lines(c.bullets, s.body))) * L, tier(b.text ? 2 : 1)) + ROW;
      const hasNote = b.cells.some((c) => c.note);
      const foot = hasNote ? Math.max(max(b.cells.map((c) => lineCount(c.note, s.note, 9.5, true))) * 9.5 * 1.45 * PT, tier(b.text ? 3 : 2)) + ROW : 0;
      return blockTitleMm(b.title, width, mg) + top + head + body + foot + 0.8;
    }
    case "pdca": {
      // 4칸(머리 = 단계 표지 원 + 단계 이름, 몸통 = 불릿, 꼬리 = 결과 줄) + 환류 띠(9.5pt 돋움, 있을 때). 5칸은 같은 한 줄
      const heads4 = max(b.cells.map((c) => lineCount(c.head, s.head, 10.6, true))) * HEAD_MM;
      const fb = b.text ? lineCount(`↺ ${b.text}`, width - 12 * PX, 9.5, true) * 9.5 * 1.45 * PT + 4 * PX + 1.2 : 0;
      if (b.cells.length === 6) {
        // 6칸 고리(2026-11-09 P4 — section-css .k-pdca--6): 위 줄(1~3)·아래 줄(4~6)마다 머리 + 몸통 + 결과 줄, 두 줄 사이 화살표 줄, 아래 줄 칸 테두리·여백 1.1mm
        const row = (cs: Block["cells"]) => {
          const ns = max(cs.map((c) => lineCount(c.note, s.note))) * L;
          return max(cs.map((c) => lineCount(c.head, s.head, 10.6, true))) * HEAD_MM + max(cs.map(cellBody)) + (ns ? ns + 0.6 : 0);
        };
        return blockTitleMm(b.title, width, mg) + row(b.cells.slice(0, 3)) + row(b.cells.slice(3)) + SHAPE_GAP_MM.pdcaRing + 1.9 + 1.1 + fb;
      }
      return blockTitleMm(b.title, width, mg) + heads4 + max(b.cells.map(cellBody)) + (notes ? notes + 0.6 : 0) + 1.9 + fb;
    }
    case "stats":
      // 불릿 목록 모양(사다리 칸 안 — 상자 모양은 statsBoxMm): 칸마다 「성과 문장(시점 수치)」 한 불릿
      return blockTitleMm(b.title, width, mg) + lines(statsLines(b), s.body) * L + 0.5;
    case "matrix": {
      // 행렬(2026-11-10 P5, section-css table.k-mx — 수치 표 k-tbl과 같은 칸): 머리 줄(구석 + 「① 갈래」 맑은 고딕 10.4pt) + 행마다 [행 머리(돋움 10.4pt) | 칸 값 불릿] 중 큰 것 + 칸 여백 2px, 위 굵은 선·아래 선 1.2mm
      const TH = 10.4 * 1.45 * PT;
      const head = max([lineCount(matrixCorner(b), s.note, 10.4, true), ...b.cells.map((c, i) => lineCount(`${MATRIX_NO[i] ?? ""} ${c.head.replace(MATRIX_LEAD, "")}`, s.head, 10.4, true))]) * TH + 2 * PX;
      const body = matrixRows(b).reduce((n, r, k) => n + Math.max(lineCount(r, s.note, 10.4, true) * TH, max(b.cells.map((c) => (c.bullets[k] ? lines([c.bullets[k]], s.body) * L : 0)))) + 2 * PX, 0);
      return blockTitleMm(b.title, width, mg) + head + body + 1.2;
    }
    case "remap": {
      // 재편 매핑도(2026-11-10 P5, section-css .k-remap): 머리 줄 + 두 열 중 높은 쪽 — 열마다 상자 자리가 같은 높이(grid 1fr)라 「상자 수 × 가장 높은 상자 자리」.
      // AS-IS 상자 = 이름(돋움 11pt 굵게, 가운데), TO-BE 상자 = 이름(돋움 11pt 굵게) + 설명 불릿. 상자 안 여백 위아래 REMAP.padYPx·가는 테두리, 자리 위아래 REMAP.slotPadMm, 위 여백 3px
      const { from } = remapLinks(b.rows);
      const box = 2 * REMAP.padYPx * PX + 0.34 + 2 * REMAP.slotPadMm;
      const left = from.length * (max(from.map((x) => lineCount(x, s.note, 11, true))) * HEAD11_MM + box);
      const right = b.rows.length * (max(b.rows.map((r) => lineCount(r.key, s.head, 11, true) * HEAD11_MM + lines(r.after, s.body) * L)) + box);
      return blockTitleMm(b.title, width, mg) + REMAP.headMm + Math.max(left, right) + 3 * PX;
    }
  }
}

/**
 * 전후 비교 패널 한쪽 글 폭(section-css): 패널 칸 − 테두리 − 목록 안 여백 10px − 번호 자리 1.3em(− 그림 + 사이 2mm + 오른쪽 여백 2mm).
 * 가운데 그림이 있으면 두 패널이 (그림 폭 + 4mm − 8mm)의 절반씩 좁아짐. to = 오른쪽(개선) 패널
 */
function panelTextMm(b: Block, s: Slot, to: boolean): number {
  const figs = b.figures ?? [];
  const center = figs.find((f) => f.pos === "center");
  const shrink = center ? (figureMm(center).w + 4 - 8) / 2 : 0;
  const inside = figs.filter((f) => f.pos === (to ? "right" : "left"));
  return Math.max(20, s.head + 8 * PX - 0.3 - 10 * PX - 1.3 * BODY_PT * PT - shrink - inside.reduce((n, f) => n + figureMm(f).w + 2, 0) - (inside.length ? 2 : 0));
}

/** 전후 비교 패널의 한 줄 글(구분 칩(r.key)은 글 앞에 붙은 글자로 셈) */
const panelRowText = (r: Block["rows"][number], to: boolean) => `${r.key ? `${r.key} ` : ""}${(to ? r.after : r.before).join(" / ")}`;

/** Q&A 답 한 줄 폭: 답이 하나면 불릿 들여쓰기가 없음(section-css .k-qa dd li:only-child) */
const qaAnswerWidth = (c: Block["cells"][number], s: Slot) => (c.bullets.length === 1 ? s.body + INDENT_MM : s.body);

/** 협업 구조 가운데 칸 안에 들어가는 그림(로고 묶음) — 폭이 아니라 높이를 더함 */
const insideHub = (b: Block, f: Figure) => b.kind === "hub" && f.pos === "center";

/**
 * 그림 칸의 실제 높이(section-html figHtml: 등급 높이 이상, 1.6배까지): 종류 칩 + 서술 줄(7.8pt, 로고 7pt — 칸 폭에서 안 여백을 뺀 폭)이
 * 등급 높이보다 길면 늘어남. 2026-09-27 행별 실측(M 라운드): S(20mm) 칸의 25자 서술이 4줄이 되어 칸이 15mm → 약 20mm
 */
export function figureBoxMm(f: Figure): number {
  const { w, h } = figureMm(f);
  const logo = f.kind === "logo";
  const pt = logo ? 7 : 7.8;
  const inner = w - (logo ? 4 : 6) * PX - 2 * PX;
  const content = 7.5 * 1.25 * PT + PX + lineCount(f.desc, inner, pt) * pt * 1.3 * PT + (logo ? 2 : 4) * PX + 2 * PX;
  return Math.min(Math.round(h * 1.6), Math.max(h, content));
}

/** 그림 자리표시가 차지하는 폭(그림 폭 + 간격의 합, 협업 가운데 로고 제외) */
export const figuresWidth = (b: Block) => (b.figures ?? []).filter((f) => !insideHub(b, f)).reduce((n, f) => n + figureMm(f).w + FIGURE_GAP_MM, 0);

/** 그림 자리표시가 붙은 블록 높이: 글 폭은 그림 폭 + 간격만큼 좁고, 높이는 그림 높이 이상(2025: 그림은 옆 글 상자 높이에 맞춰 놓임). 협업 가운데 로고는 로고 줄 높이를 더함 */
export function blockHeightWithFigures(b: Block, width: number, mg = false): number {
  const figs = b.figures ?? [];
  if (!figs.length) return blockHeight(b, width, 0, mg);
  if (isPanelCompare(b)) return blockHeight(b, width, 0, mg);
  const side = figs.filter((f) => !insideHub(b, f));
  const logos = figs.length - side.length ? LOGO_MM.h + 2 : 0;
  // 그림이 행 높이를 정할 때: 사다리 행 여백만 더해짐(2026-09-27 K·L·M 행별 실측 19행 — 예전 「그림 높이 + 1mm」는 한결같이 1.3mm 큼)
  return Math.max(blockHeight(b, Math.max(40, width - figuresWidth(b)), logos, mg), ...side.map((f) => figureBoxMm(f) - 0.3));
}

/** 블록마다 놓이는 폭(mm) — fitReport·렌더러와 같은 묶음(lib/reports/layout.ts layoutGroups: 라벨 행·막대가 붙은 행·전폭·단 띠·가로 반씩 짝). at = 경영관리 절 열쇠 */
export function blockRooms(blocks: LayoutBlock[], at?: string[]): number[] {
  const out: number[] = new Array(blocks.length).fill(0);
  for (const g of layoutGroups(blocks, at)) {
    // 막대가 붙은 행(짝 없는 블록만 둘 이상이고 마지막이 막대) — 예전과 같은 규칙
    const side = g.type === "row" && g.units.length > 1 && g.units.every((u) => u.length === 1) && blocks[g.units.at(-1)![0]].kind === "chart";
    for (const u of g.units) for (const k of u) out[k] = u.length === 2 ? blockWidth(blocks[k]) : soloWidth(blocks[k], side);
  }
  return out;
}

/** 그림 옆에 남아야 하는 글 폭(mm): 블록 옆 = 놓인 폭의 55%와 70mm 중 큰 것, 전후 비교 패널 한쪽 = 40mm, 우수사례 = 100mm */
export const FIGURE_TEXT_MIN = { side: 70, sideShare: 0.55, panel: 40, case: 100 } as const;

/**
 * 그림 자리 판면 지킴이(결정론 — 검증에서 부름): 그림을 넣고 남는 글 폭이 모자라면 그 그림을 S로 줄이고, 그래도 모자라면 뺌.
 * 평가 시험(2026-09-27): 막대가 붙은 좁은 행의 전후 비교 패널 안에 M 그림 둘을 넣자 패널 글 칸이 약 14mm가 되어 판면 376mm(0.5쪽 예산 127.5mm)
 */
export function guardFigures(blocks: Block[], at?: string[]): string[] {
  const warnings: string[] = [];
  const rooms = blockRooms(blocks, at);
  blocks.forEach((b, i) => {
    const room = rooms[i];
    const figs = b.figures ?? [];
    if (!figs.length) return;
    const textLeft = (fs: Figure[]): number => {
      if (isPanelCompare(b)) {
        const center = fs.find((f) => f.pos === "center");
        const half = (room - (center ? figureMm(center).w + 4 : 8)) / 2;
        return Math.min(...(["left", "right"] as const).map((pos) => half - fs.filter((f) => f.pos === pos).reduce((n, f) => n + figureMm(f).w + 2, 0)));
      }
      return room - fs.filter((f) => !insideHub(b, f)).reduce((n, f) => n + figureMm(f).w + FIGURE_GAP_MM, 0);
    };
    const need = isPanelCompare(b) ? FIGURE_TEXT_MIN.panel : b.kind === "case" ? FIGURE_TEXT_MIN.case : Math.max(FIGURE_TEXT_MIN.side, room * FIGURE_TEXT_MIN.sideShare);
    let fs = figs.map((f) => ({ ...f }));
    // 큰 것부터 S로 줄이고(지도·로고 제외), 그래도 모자라면 뒤에서부터 뺌
    for (const f of [...fs].sort((a, c) => figureMm(c).w - figureMm(a).w)) {
      if (textLeft(fs) >= need) break;
      if (f.kind !== "logo" && f.kind !== "map" && f.size !== "S") f.size = "S";
    }
    let dropped = 0;
    while (fs.length && textLeft(fs) < need) {
      fs = fs.slice(0, -1);
      dropped += 1;
    }
    const shrunk = fs.filter((f, k) => f.size !== figs[k].size).length;
    if (shrunk) warnings.push(`그림: ${b.label || b.kind} 옆 글 폭이 모자라 그림 ${shrunk}개를 작게(S) 줄였습니다.`);
    if (dropped) warnings.push(`그림: ${b.label || b.kind}의 폭이 좁아 그림 ${dropped}개를 뺐습니다 — 전폭 블록이나 넓은 행으로 옮기면 넣을 수 있습니다.`);
    b.figures = fs;
  });
  return warnings;
}

/** 그림 옆 칸 글의 한 줄 한글 글자 수 하한(주요사업 — 2026-11-04 A: 1-가 전후 패널 안 M 그림 둘이 패널 글을 한 줄 10자로 줄여 칸 글이 낱말 조각이 됨) */
export const FIGURE_LINE_MIN = 14;

/** 블록 칸 글의 한 줄 한글 글자 수(그림 자리를 뺀 실제 글 폭 — 전후 패널은 두 패널 중 좁은 쪽 panelTextMm, 그 밖은 판면 어림과 같은 폭·칸) */
function textLineChars(b: Block, room: number): number {
  if (isPanelCompare(b)) {
    const s = slotOf(b, room);
    return Math.min(hangulPerLine(panelTextMm(b, s, false)), hangulPerLine(panelTextMm(b, s, true)));
  }
  const w = Math.max(40, room - figuresWidth(b));
  if (b.kind === "bullets" || b.kind === "case") return hangulPerLine(w - (b.kind === "case" ? 12 : 4));
  return hangulPerLine(slotOf(b, w).body);
}

/**
 * 그림이 칸 글 폭을 잠식하지 않게(결정론, 주요사업 — 승인된 구성안을 집필 요청으로 옮길 때(composition.ts draftPlan)와 집필 검증(section.ts verifySection)이 같이 씀):
 * 그림 때문에 칸 글 한 줄이 FIGURE_LINE_MIN자 아래로 떨어지면 그 블록의 그림(지도·로고 제외)을 큰 것부터 S로 줄임 — 그림이 없을 때도 그만 못 하면(좁은 칸 자체) 그대로.
 * 그림을 블록 밖으로 옮기지 않는 까닭: 렌더러·판면 어림·한글 변환의 그림 자리는 left·right·center뿐이고 S는 셋 다 이미 그림
 */
export function guardFigureText(blocks: Block[], at?: string[]): string[] {
  const rooms = blockRooms(blocks, at);
  const out: string[] = [];
  blocks.forEach((b, i) => {
    const figs = b.figures ?? [];
    if (!figs.some((f) => !insideHub(b, f))) return;
    const chars = (fs: Figure[]) => textLineChars({ ...b, figures: fs }, rooms[i]);
    const fs = figs.map((f) => ({ ...f }));
    for (const f of [...fs].sort((a, c) => figureMm(c).w - figureMm(a).w)) {
      if (chars(fs) >= FIGURE_LINE_MIN) break;
      if (f.kind !== "logo" && f.kind !== "map" && f.size !== "S" && !insideHub(b, f)) f.size = "S";
    }
    const shrunk = fs.filter((f, k) => f.size !== figs[k].size).length;
    if (!shrunk) return;
    out.push(`그림: ${b.label || b.kind}의 칸 글이 그림 때문에 한 줄 ${chars(figs)}자로 좁아 그림 ${shrunk}개를 작게(S) 줄였습니다(한 줄 ${chars(fs)}자).`);
    b.figures = fs;
  });
  return out;
}

/** 사다리 행 끝 막대(42mm 칸) 높이 — svg 150×104 비율 + 제목 줄 */
export const CHART_MM = 42 * (104 / 150) + 9.5 * 1.45 * PT + 0.6;
/** 막대 머리(제목·배지 — section-css .k-chart figcaption·.k-chart__badge) */
export interface ChartHead {
  title?: string;
  badge?: string;
}
/**
 * 추진성과 상자 안 막대 높이(2026-10-29 — 소항목 추진성과·수치 띠 상자, 머리를 막대 왼쪽 세로 칸으로, section-html miniChartHtml side): max(머리 칸 글 높이, 막대 그림 높이) + 테두리.
 * 머리 칸 = 제목 줄 수(돋움 굵게 9.5pt × 1.45, 어절 단위) + 배지 줄(8pt × 1.45, 칩 안 여백 좌우 5px, 위 1px) + 위아래 여백 2px, 줄 수는 머리 글 길이와 칸 폭(안 여백 3px·오른쪽 가는 선을 뺀 폭)으로 셈.
 * 막대 그림 = svg 150×104 비율 × 42mm. 머리가 없으면(또는 모르면 — 구성안 어림) 막대 그림 높이
 */
export function sideChartMm(c: ChartHead = {}): number {
  const w = SIDE_CHART.headMm - 6 * PX - 0.2;
  const title = c.title ? lineCount(c.title, w, 9.5, true) * 9.5 * 1.45 * PT : 0;
  const badge = c.badge ? lineCount(c.badge, w - 10 * PX, 8, true) * 8 * 1.45 * PT + PX : 0;
  const head = title || badge ? title + badge + 4 * PX : 0;
  return Math.max(head, SIDE_CHART.barMm * (104 / 150)) + 0.6;
}
/** 라벨만 있는 막대(행에 다른 블록이 없음) — 가운데 48mm */
const LONE_CHART_MM = 48 * (104 / 150) + 9.5 * 1.45 * PT + 2;

/**
 * 머리 모드(사업 단위 조판 — 2025 최종본: 대상사업이 바뀔 때만 대상사업 상자, 실행과제가 바뀔 때만 실행과제 띠).
 * all = 대상사업 상자 + 실행과제 띠 + 제목, task = 실행과제 띠 + 제목, sub = 제목만(section-html sectionBodyHtml의 head와 같음)
 */
export type HeadMode = "all" | "task" | "sub";
/**
 * 머리 조각 높이(mm): 대상사업 상자 6.4, 실행과제 띠 6.8(frameHeight 제목부), 평가내용 상자(경영관리·지표 — .k-biz--eval) 6.1.
 * 2026-12-02 제목 글꼴 변경(나눔스퀘어)·크기 14/13/12pt에 맞춰 헤드리스 Chrome(나눔스퀘어 Bold·ExtraBold 실제 글꼴, section-css.ts 규칙 그대로)에서 잼:
 * 대상사업 6.42 · 실행과제 6.79 · 평가내용 6.10mm (예전 15pt 값 6.9·7.2). 평가내용은 글자(12pt×1.3 = 5.5mm)보다 딱지(11pt 상자 + 안 여백·테두리)가 커서 딱지가 높이를 정함
 */
export const HEAD_PART_MM = { biz: 6.4, task: 6.8, eval: 6.1 } as const;
/** 머리를 뺀 만큼(mm): 대상사업 상자를 빼면 6.4, 실행과제 띠까지 빼면 13.2 */
export const headCut = (head: HeadMode = "all") => (head === "all" ? 0 : head === "task" ? HEAD_PART_MM.biz : HEAD_PART_MM.biz + HEAD_PART_MM.task);

/** 추진성과 강조 띠(오른쪽 칩 — 돋움 11pt 굵게, 안 여백 좌우 6px) 폭: 한 줄에 들면 글 폭, 아니면 40mm에서 줄바꿈 */
export const resultBandMm = (band: string) => Math.min(RESULT_BAND_MAX, textEm(band, true) * 11 * PT + 12 * PX + 1);
const RESULT_BAND_MAX = 40;
/** 추진성과 곁들임(막대·강조 띠). chart = 막대 머리(높이를 셈 — sideChartMm) 또는 true(머리를 모름 — 구성안 어림) */
export interface ResultExtras {
  chart?: boolean | ChartHead;
  band?: string;
}

/** 추진성과 불릿 한 줄 폭: 라벨 21mm·안 여백을 빼고, 막대(머리 18mm + 막대 42mm + 2.5mm)·강조 띠(칩 + 2mm)가 있으면 그만큼 좁음. width = 상자 폭(수치 띠 상자가 반 폭에 놓일 때만 다름) */
export function resultWidth(x: ResultExtras = {}, width: number = PAGE_MM.width): number {
  return width - 21 - 12 * PX - INDENT_MM - (x.chart ? BOX_CHART_MM : 0) - (x.band ? resultBandMm(x.band) + 2 : 0);
}

/** 추진성과 상자 높이(본문 글 높이 mm → 상자 안팎 여백 포함): 추진성과(frameHeight)·수치 띠 상자(statsBoxMm) 공용 */
const resultBoxMm = (body: number) => Math.max(12, body + 2.6) + 1.6;

/**
 * 수치 띠 상자 높이(2026-10-28 — 2025 추진성과 행 모양): 라벨 21mm + 굵은 불릿(칸마다 statsLine 한 불릿, 블록 제목이 있으면 그 위) + 막대(있으면 오른쪽 — 머리 왼쪽 칸, sideChartMm).
 * width = 상자 폭(사다리 행·전폭은 판면 폭, 가로 반씩이면 반 폭), chart = 상자 안 막대 블록(없으면 막대 없음)
 */
export function statsBoxMm(main: Block[], width: number, chart?: ChartHead): number {
  const w = resultWidth({ chart: Boolean(chart) }, width);
  const text = main.reduce((n, b) => n + blockTitleMm(b.title, w) + lines(statsLines(b), w) * LINE_MM, 0);
  return resultBoxMm(Math.max(text, chart ? sideChartMm(chart) : 0));
}

/** 갈래 칩을 붙인 제목(렌더러 section-html.ts와 같은 글 — 「[값] 제목」, lib/reports/split-axes.ts). 칩이 없으면 제목 그대로 */
export const chipTitle = (title: string, chip?: string) => (chip ? `[${chip}] ${title}` : title);

/**
 * 소항목 제목 줄 높이: 「가. 제목」(돋움 14pt) 끝에 마커 칩(11pt, 줄바꿈 없이 한 덩어리)이 붙음 — 마지막 줄에 칩이 안 들어가면 한 줄 더.
 * markers를 모르면(구성안 어림) 「지적개선 AI」가 붙는다고 보고 셈. 2026-09-27 M 라운드: 마커 없는 카드도 늘 붙여 세어 한 줄(5.3mm) 크게 어림
 */
export function titleMm(title: string, markers?: string[]): number {
  const line = 14 * 1.3 * PT;
  if (!markers) return lineCount(`가. ${title} 지적개선 AI`, PAGE_MM.width, 14, true) * line;
  const l = lineLayout(`가. ${title}`, PAGE_MM.width, 14, true);
  const chips = markerChipsMm(markers);
  return (l.lines + (chips && l.last * PAGE_MM.width + chips > PAGE_MM.width ? 1 : 0)) * line;
}

/** 마커 칩 묶음 폭(mm — 11pt 굵은 돋움, 칩마다 안 여백·앞 6px). 마커 칩은 자간 0이고 돋움 폭이 자간 0 실측이라 그대로 — 「지적개선」 칩 17.7mm 실측 */
export const markerChipsMm = (markers: readonly string[]) => markers.reduce((n, m) => n + textEm(m, true) * 11 * PT + (m === "BP" ? 27 : 10) * PX + 6 * PX, 0);

/** 소항목 제목 글 크기(돋움 굵게 14pt — section-css .k-sub) */
export const SUB_TITLE_PT = 14;

/**
 * 소항목 제목을 줄바꿈 없이 한 줄로 놓을 때의 폭(mm, 2026-10-28): 「{표지}. 」 + 갈래 칩 「[칩] 」 + 제목 + 마커 칩.
 * 글 폭은 titleMm과 같은 모델(textEm 돋움 · markerChipsMm)이라 이 값이 PAGE_MM.width 안이면 titleMm도 한 줄로 셈(fit.test가 대조).
 * 표지를 모르면 「가」(한글 한 자 — 표지마다 폭이 같음)
 */
export function subTitleMm(title: string, o: { mark?: string; chip?: string; markers?: readonly string[] } = {}): number {
  return textEm(`${o.mark || "가"}. ${chipTitle(title, o.chip)}`, true) * SUB_TITLE_PT * PT + markerChipsMm(o.markers ?? []);
}

/** 소항목 제목에 쓸 수 있는 한글 글자 수(요청 글 안내 — 표지·갈래 칩·마커 칩을 뺀 폭 ÷ 한글 한 자 폭, 빈칸·숫자는 더 좁음) */
export const subTitleMax = (o: { mark?: string; chip?: string; markers?: readonly string[] } = {}) => hangulPerLine(PAGE_MM.width - subTitleMm("", o), SUB_TITLE_PT, true);

/** 제목부(대상사업 상자·실행과제 띠·소항목 제목 — 머리 모드대로) + 추진성과 상자(불릿 또는 3칸, 곁들임 막대·강조 띠). markers = 소항목 마커(모르면 생략) */
export function frameHeight(title: string, results: string[], resultCards: number, x: ResultExtras = {}, markers?: string[], mode: HeadMode = "all"): number {
  // 대상사업 상자·실행과제 띠·제목 사이 여백: K·L·M 행별 실측 24장에서 한 줄 제목 제목부가 22.9mm(예전 어림 21.8mm)
  const head = HEAD_PART_MM.biz + HEAD_PART_MM.task - headCut(mode) + titleMm(title, markers) + 2.4;
  const text = resultCards ? 16 + results.length * LINE_MM : lines(results, resultWidth(x), BODY_PT) * LINE_MM;
  const band = x.band ? lineCount(x.band, RESULT_BAND_MAX - 12 * PX, 11, true) * 11 * 1.3 * PT + 2 : 0;
  const body = Math.max(text, x.chart ? sideChartMm(x.chart === true ? {} : x.chart) : 0, band);
  // 상자 안팎 여백 2.6mm(2026-09-27 행별 실측 96장 — 예전 4.8mm는 상자마다 2.2mm 크게 어림)
  return head + (results.length || resultCards || x.chart ? resultBoxMm(body) : 0);
}

export interface FitRow {
  /** 사다리 행 라벨(전폭 블록은 빈 문자열) */
  label: string;
  kinds: string;
  mm: number;
}

export interface FitReport {
  /** 쪽 예산(모듈 × 255mm) */
  budget: number;
  /** 어림 높이 */
  total: number;
  rows: FitRow[];
  /** 두 줄 이상이 되는 칸 글(자간 맞춤 뒤 — 정보용: 두 줄을 꽉 채우면 괜찮음) */
  wrapped: FitLine[];
  /** 한두 글자만 다음 줄로 넘어간 칸 글(마지막 줄 35% 미만) — 줄바꿈이 끊겨 보임 */
  ragged: FitLine[];
  /** 칸을 덜 채운 한 줄 칸 글(그 칸 한 줄의 60% 미만) — 빈 곳이 보임 */
  sparse: FitLine[];
  /** 나란한 상자 중 형제 칸보다 줄이 적어 비어 보이는 칸(hollowBoxes — 맞추기 판정에는 안 씀, 고치기 요청·경고·점수에만) */
  hollow?: HollowBox[];
  /** 살펴본 칸 글 수 */
  bullets: number;
}

export interface FitLine {
  where: string;
  text: string;
  lines: number;
  /** 그 칸 한 줄 한글 글자 수 */
  perLine: number;
  /** 마지막 줄 채움(0~1) */
  fill: number;
}

/** 라벨 줄 수(18mm 칸, 맑은고딕 10.4pt/1.3 — Step N·연도 라벨은 칩 + 줄바꿈) */
const labelMm = (label: string) => {
  const m = /^(Step\s?\d+|’\d\d년~?|\d{4}년~?|\d단계)\s*(.*)$/.exec(label);
  const n = m ? 1 + (m[2] ? lineCount(m[2], 18 - 6 * PX, 10.4, true) : 0) : lineCount(label, 18 - 6 * PX, 10.4, true);
  return n * 10.4 * 1.3 * PT + 1.2;
};

/**
 * 단 띠 머리 높이(mm — section-css .k-stage: 돋움 10.6pt/1.5 한 줄 + 아래 선 1.2pt + 아래 여백 1px). 띠 이름이 한 줄을 넘으면 줄만큼.
 * 위 여백 6px는 앞 행의 끝 여백(전폭 1.3mm·사다리 행 여백)과 겹쳐 따로 세지 않음 — 2026-10-12 Chrome 실측(견본 3단, 띠 + 불릿 2줄 행 19.1mm · 어림 19.3mm)
 */
export const stageHeadMm = (label: string) => Math.max(1, lineCount(label, PAGE_MM.width - 30 * PX, 10.6, true)) * HEAD_MM + 1.2 * PT + PX;

/**
 * 블록 목록 → 행(렌더러 blocksBody와 같은 묶음 — lib/reports/layout.ts layoutGroups: 라벨 있는 연속 블록은 사다리 행, 같은 라벨은 한 행, 행 끝 막대는 오른쪽,
 * 단 띠는 띠 머리 + 그 아래 블록, 가로 반씩 짝은 반 폭으로 두 블록을 각각 어림한 뒤 큰 쪽). 경영관리 spec은 mg.at으로 짝·단 띠가 절을 넘지 않게
 */
export function fitReport(spec: { sub: { title: string; markers?: string[]; chip?: string }; head?: HeadMode; blocks?: Block[]; results: string[]; resultCards?: unknown[]; resultChart?: ({ series: unknown[] } & ChartHead) | null; resultBand?: string; module: number; mg?: { at: string[] } }): FitReport {
  const blocks = spec.blocks ?? [];
  const rows: FitRow[] = [];
  const wrapped: FitLine[] = [];
  const ragged: FitLine[] = [];
  const sparse: FitLine[] = [];
  let bullets = 0;
  const check = (text: string, w: number, where: string) => {
    if (!plainText(text).trim()) return;
    bullets += 1;
    const l = bodyLayout(text, w);
    const line = { where, text, lines: l.lines, perLine: hangulPerLine(w), fill: Math.round(l.last * 100) / 100 };
    if (l.lines > 1) wrapped.push(line);
    if (l.lines > 1 && l.last < 0.35) ragged.push(line);
    if (l.lines === 1 && l.last < 0.6) sparse.push(line);
  };
  const noteWraps = (b: Block, width: number, where: string) => {
    const s = slotOf(b, width);
    if (["cards", "steps", "timeline", "quotes", "strategy", "pdca", "matrix"].includes(b.kind)) for (const c of b.cells) for (const x of c.bullets) check(x, s.body, where);
    if (b.kind === "remap") for (const r of b.rows) for (const x of r.after) check(x, s.body, where);
    if (b.kind === "hub") for (const c of b.cells.slice(1)) for (const x of c.bullets) check(x, s.note, where);
    if (b.kind === "compare") for (const r of b.rows) for (const x of [...r.before, ...r.after]) check(x, s.body, where);
    if (b.kind === "bullets" || b.kind === "case") for (const x of b.items) check(x, s.body, where);
    if (b.kind === "qa") for (const c of b.cells) for (const x of c.bullets) check(x, qaAnswerWidth(c, s), where);
    if (b.kind === "table" && !isGridTable(b)) for (const c of b.cells) for (const x of c.bullets) check(x, s.body, where);
  };
  // 소항목 추진성과 상자가 따로 있으면 수치 띠는 상자가 아니라 사다리 행(렌더러 sectionBodyInner와 같은 판정 — 경영관리는 추진성과 상자를 그리지 않음)
  const own = !spec.mg && ownResult(spec);
  // 경영관리 블록 위 제목은 「□ 제목」 줄(blockTitleMm mg — 렌더러 mgBody MG_TITLE와 같은 갈래, 수치 띠 상자 안은 띠)
  const mg = Boolean(spec.mg);
  // 단위(블록 하나 또는 가로 반씩 짝) 높이: 짝은 반 폭으로 두 블록을 각각 어림해 큰 쪽(그리드 한 줄 — 짧은 쪽 아래는 빔). outside = 사다리 행 밖(전폭·단 띠 — 수치 띠는 상자)
  const one = (p: Block, w: number, outside = false) => (p.kind === "chart" ? LONE_CHART_MM : outside && p.kind === "stats" && !own ? statsBoxMm([p], w) : blockHeightWithFigures(p, w, mg));
  const unitMm = (u: number[], where: string, outside = false) => {
    if (u.length === 1) {
      const p = blocks[u[0]];
      noteWraps(p, soloWidth(p) - figuresWidth(p), where ? `${where} · ${p.kind}` : p.kind);
      return one(p, soloWidth(p), outside);
    }
    return Math.max(
      ...u.map((k) => {
        const p = blocks[k];
        noteWraps(p, blockWidth(p) - figuresWidth(p), `${where ? `${where} · ` : ""}반 · ${p.kind}`);
        return one(p, blockWidth(p), outside);
      }),
    );
  };
  const kindsOf = (units: number[][]) => units.map((u) => u.map((k) => blocks[k].kind).join("|")).join("+");
  for (const g of layoutGroups(blocks, spec.mg?.at)) {
    const flat = g.units.flat();
    if (g.type === "full") {
      const b = blocks[flat[0]];
      if (flat.length === 1) {
        const w = soloWidth(b);
        // 수치 띠: 상자(끝 여백은 상자 위 여백에 듦), 소항목 추진성과 상자가 따로 있으면 라벨 「추진실적」 사다리 행(statsRow)
        if (b.kind === "stats") rows.push(own ? { label: STATS_ROW_LABEL, kinds: b.kind, mm: Math.max(labelMm(STATS_ROW_LABEL), blockHeight(b, LADDER_TD_MM)) + 6 * PX + 0.3 } : { label: "", kinds: b.kind, mm: statsBoxMm([b], w) });
        else rows.push({ label: "", kinds: b.kind, mm: b.kind === "chart" ? LONE_CHART_MM : blockHeightWithFigures(b, w, mg) + 1.3 });
        noteWraps(b, w - figuresWidth(b), b.kind);
      } else rows.push({ label: "", kinds: kindsOf(g.units), mm: unitMm(flat, "", true) + 1.3 });
      continue;
    }
    if (g.type === "stage") {
      // 단 띠: 띠 머리 + 단위마다 전폭 블록(전폭 행과 같은 끝 여백 1.3mm)
      const mm = g.units.reduce((n, u) => n + unitMm(u, g.label, true) + 1.3, stageHeadMm(g.label));
      rows.push({ label: g.label, kinds: `띠:${kindsOf(g.units)}`, mm });
      continue;
    }
    // 수치 띠(+ 끝 막대)만 있는 사다리 행 = 추진성과 상자(라벨 = 행 라벨, 판면 폭)
    const box = statsRow(g, blocks, own);
    if (box) {
      rows.push({ label: g.label, kinds: flat.map((k) => blocks[k].kind).join("+"), mm: statsBoxMm(box.main.map((k) => blocks[k]), PAGE_MM.width, box.chart === undefined ? undefined : blocks[box.chart]) });
      continue;
    }
    // 같은 라벨 연속 블록 = 한 행(짝 없는 블록만이면 예전과 같은 셈 — 행 끝 막대는 오른쪽)
    if (g.units.every((u) => u.length === 1)) {
      const parts = flat.map((k) => blocks[k]);
      const last = parts.at(-1)!;
      const side = parts.length > 1 && last.kind === "chart";
      const main = side ? parts.slice(0, -1) : parts;
      const content = main.reduce((n, p) => n + one(p, soloWidth(p, side)), 0);
      main.forEach((p) => noteWraps(p, soloWidth(p, side) - figuresWidth(p), `${g.label} · ${p.kind}`));
      rows.push({ label: g.label, kinds: parts.map((p) => p.kind).join("+"), mm: Math.max(labelMm(g.label), side ? Math.max(content, CHART_MM) : content) + 6 * PX + 0.3 });
      continue;
    }
    const content = g.units.reduce((n, u) => n + unitMm(u, g.label), 0);
    rows.push({ label: g.label, kinds: kindsOf(g.units), mm: Math.max(labelMm(g.label), content) + 6 * PX + 0.3 });
  }
  const extras: ResultExtras = { chart: spec.resultChart && spec.resultChart.series.length >= 2 ? spec.resultChart : false, band: spec.resultBand || "" };
  const total = frameHeight(chipTitle(spec.sub.title, spec.sub.chip), spec.results, spec.resultCards?.length ?? 0, extras, spec.sub.markers, spec.head) + rows.reduce((n, r) => n + r.mm, 0) + 1.3;
  for (const x of spec.results) check(x, resultWidth(extras), "추진성과");
  return { budget: spec.module * PAGE_MM.height, total: Math.round(total), rows: rows.map((r) => ({ ...r, mm: Math.round(r.mm * 10) / 10 })), wrapped, ragged, sparse, hollow: hollowBoxes(blocks, spec.mg?.at), bullets };
}

// ---------------------------------------------------------------------------
// 빈 상자(2026-10-15 후속 5): 나란한 상자는 가장 긴 칸이 높이를 정해 짧은 칸 아래가 빔 — 초안 G 64건 실측 상자 채움 72~75%·상자당 불릿 1.0~1.4개

/** 나란한 상자 도식 — 카드·단계·연도 흐름(chevron·status)·전후 패널(panels·diag)·PDCA(연혁 점·표·막대·수치 띠는 아님, 세로로 쌓는 깔때기·다층 차단도 아님 — 2026-11-09) */
export const isBoxBlock = (b: Pick<Block, "kind" | "variant">) =>
  ["cards", "pdca"].includes(b.kind) || (b.kind === "steps" && b.variant !== "funnel" && b.variant !== "layers") || (b.kind === "timeline" && b.variant !== "dots") || isPanelCompare(b);

export interface HollowBox {
  /** 어디(「라벨 n번째 칸」·전후 패널은 「라벨 왼쪽/오른쪽 패널」 — 라벨 없는 블록은 블록 종류) */
  where: string;
  /** 쓴 줄(불릿마다 줄 수 − 1 + 마지막 줄 채움, 결과 줄 포함 — 소수 한 자리) */
  used: number;
  /** 같은 줄에 나란한 형제 칸 중 가장 긴 칸의 줄 수 */
  most: number;
  /** 이 칸 한 줄 한글 글자 수 */
  perLine: number;
  /** 형제 최장 줄의 90%까지 늘릴 글자 수 어림 */
  add: number;
}

/** 빈 칸 기준: 형제 최장 칸이 2줄 이상이고, 쓴 줄이 그보다 1줄 넘게 모자람 — 집필 요청의 「나란한 칸은 ±1줄」과 같은 폭(75% 기준은 초안 G 상자 칸의 53~57%가 걸려 경고가 소음이 됨, 2026-10-15) */
export const HOLLOW = { minLines: 2, gap: 1 } as const;

/**
 * 빈 상자 재기(결정론): 칸 폭은 렌더러·판면 어림과 같은 blockRooms·figuresWidth·slotOf. 칸 불릿은 자간 맞춤 뒤 줄(fitLayout), 결과 줄(note)은 결과 줄 폭으로,
 * 전후 패널은 행마다 한 줄 글(blockHeight와 같은 폭). 형제 = 한 줄에 나란한 칸(ㄹ자 단계는 1·4단계 / 2·3단계, 카드는 4칸마다 줄바꿈). at = 경영관리 절 열쇠
 */
export function hollowBoxes(blocks: Block[], at?: string[]): HollowBox[] {
  const rooms = blockRooms(blocks, at);
  const out: HollowBox[] = [];
  const filled = (l: { lines: number; last: number }) => (l.lines ? l.lines - 1 + l.last : 0);
  blocks.forEach((b, i) => {
    if (!isBoxBlock(b)) return;
    const panel = isPanelCompare(b);
    const s = slotOf(b, panel ? rooms[i] : Math.max(40, rooms[i] - figuresWidth(b)));
    const name = b.label || b.kind;
    const boxes = panel
      ? [false, true].map((to) => {
          const w = panelTextMm(b, s, to);
          const ls = b.rows.map((r) => lineLayout(panelRowText(r, to), w, BODY_PT, false, true));
          return { where: `${name} ${to ? "오른쪽" : "왼쪽"} 패널`, lines: ls.reduce((n, l) => n + l.lines, 0), used: ls.reduce((n, l) => n + filled(l), 0), w };
        })
      : b.cells.map((c, k) => {
          const ls = [...c.bullets.map((x) => bodyLayout(x, s.body)), lineLayout(c.note, s.note)];
          return { where: `${name} ${k + 1}번째 칸`, lines: ls.reduce((n, l) => n + l.lines, 0), used: ls.reduce((n, l) => n + filled(l), 0), w: s.body };
        });
    const n = boxes.length;
    const cols = b.kind === "cards" ? 4 : n;
    const groups = panel ? [[0, 1]] : b.kind === "steps" && b.variant === "zigzag" ? [[0, 3], [1, 2]] : b.kind === "pdca" && n === 6 ? [[0, 1, 2], [3, 4, 5]] : Array.from({ length: Math.ceil(n / cols) }, (_, r) => Array.from({ length: Math.min(cols, n - r * cols) }, (_, k) => r * cols + k));
    for (const g of groups) {
      const sib = g.filter((k) => k < n);
      if (sib.length < 2) continue;
      const most = Math.max(...sib.map((k) => boxes[k].lines));
      if (most < HOLLOW.minLines) continue;
      for (const k of sib) {
        const x = boxes[k];
        if (x.used >= most - HOLLOW.gap) continue;
        const perLine = hangulPerLine(x.w);
        out.push({ where: x.where, used: Math.round(x.used * 10) / 10, most, perLine, add: Math.max(1, Math.round((most * 0.9 - x.used) * perLine)) });
      }
    }
  });
  return out;
}

/** 빈 칸 경고 한 줄(두 트랙 공용 — 덜 찬 순 4곳까지). 자동 고치기 사유가 아님(경고·고치기 요청 목록·판면 점수에만) */
export function hollowWarning(boxes: HollowBox[] = []): string | null {
  if (!boxes.length) return null;
  const top = [...boxes].sort((a, b) => b.most - b.used - (a.most - a.used)).slice(0, 4);
  const more = boxes.length - top.length;
  return `칸 채우기: ${top.map((x) => `[${x.where}] ${x.used}/${x.most}줄`).join(" · ")}${more ? ` 외 ${more}칸` : ""} — 나란한 칸보다 줄이 적어 상자가 비어 보입니다. 근거에 있는 사실로 짧은 칸을 보강하고, 더 쓸 사실이 없으면 긴 칸을 줄여 줄 수를 맞춰 주세요.`;
}

// ---------------------------------------------------------------------------
// 요청 글 「판면 예산」(칸 폭별 한 줄 글자 수) · 맞추기 판단

const cell = (kind: Block["kind"], variant: string, n: number, width = LADDER_TD_MM) => slotOf({ kind, variant, cells: Array.from({ length: n }, () => ({ head: "", tag: "", bullets: [], note: "" })) }, width);
const per = (mm: number) => hangulPerLine(mm);
const perHead = (mm: number, pt = 10.6) => hangulPerLine(mm, pt, true);

/** 칸 폭별 한 줄 한글 글자 수(사다리 칸 기준 — 라벨 없는 전폭 블록은 조금 넓음) */
export function capacityLines(): string[] {
  const c2 = cell("cards", "plain", 2);
  const c3 = cell("cards", "plain", 3);
  const c3j = cell("cards", "plus", 3);
  const c4 = cell("cards", "plain", 4);
  const s3 = cell("steps", "row", 3);
  const s4 = cell("steps", "row", 4);
  const z = cell("steps", "zigzag", 4);
  const t3 = cell("timeline", "chevron", 3);
  const t4 = cell("timeline", "chevron", 4);
  const d3 = cell("timeline", "dots", 3);
  const cmp = cell("compare", "table", 1);
  const pan = cell("compare", "panels", 1);
  const hub = cell("hub", "", 3);
  const hubL = cell("hub", "", 4);
  const q1 = cell("quotes", "", 1, PAGE_MM.width);
  const qa = cell("qa", "", 2);
  const vs = cell("cards", "vs", 2);
  const tb3 = slotOf({ kind: "table", variant: "", cells: [{ head: "", tag: "", bullets: ["", "", ""], note: "" }] }, LADDER_TD_MM);
  const st3 = slotOf({ kind: "strategy", variant: "", cells: Array.from({ length: 3 }, () => ({ head: "", tag: "", bullets: [], note: "" })), items: ["목표", "전략", "과제"] }, LADDER_TD_MM);
  const pd = cell("pdca", "", 4);
  return [
    `bullets(라벨 옆 사다리 칸) ${per(LADDER_TD_MM - INDENT_MM)}자 · 막대가 붙은 행 ${per(LADDER_TD_MM - ROW_CHART_MM - INDENT_MM)}자 · 전폭 ${per(PAGE_MM.width - INDENT_MM)}자`,
    `cards 2칸 ${per(c2.body)}자 · 3칸 ${per(c3.body)}자(✚·▶ 잇기 ${per(c3j.body)}자) · 4칸 ${per(c4.body)}자 — 칸 머리 3칸 ${perHead(c3.head)}자·4칸 ${perHead(c4.head)}자`,
    `steps 3단계 ${per(s3.body)}자 · 4단계 ${per(s4.body)}자 · zigzag ${per(z.body)}자 — 단계 머리 4단계 ${perHead(s4.head, 11)}자`,
    `timeline 3칸 ${per(t3.body)}자 · 4칸 ${per(t4.body)}자(시기 머리 ${perHead(t3.head, 11)}자) · dots 3칸 ${per(d3.body)}자`,
    `compare 표 기존·개선 칸 ${per(cmp.body)}자(구분 ${perHead(cmp.head, 11)}자) · panels ${per(pan.body)}자`,
    `hub 참여 기관 2곳: 가운데 ${per(hub.body)}자·기관 역할 ${per(hub.note)}자 · 목록형 역할 ${per(hubL.note)}자`,
    `quotes 1개 ${per(q1.body)}자(두 개면 절반) · banner ${perHead(PAGE_MM.width - 6, 12.8)}자`,
    `qa 질문 ${perHead(qa.head)}자·답 ${per(qa.body)}자 · table 값 칸(값 열 3) ${per(tb3.body)}자(행 머리 ${perHead(tb3.note, 10.4)}자) · cards vs 칸 ${per(vs.body)}자 · strategy 3열 과제 ${per(st3.body)}자 · pdca 칸 ${per(pd.body)}자`,
    `추진성과 불릿 ${per(resultWidth())}자 · 막대를 곁들이면 ${per(resultWidth({ chart: true }))}자`,
  ];
}

/**
 * 단계·시기 모양(2026-11-09 P4)의 보통 칸(견본 그림·판면 어림 — canonicalBlock): 논리모형은 뒤에서 n칸(투입 … 영향 — 결과·영향 칸이 강조돼 보임), 깔때기는 탐지부터
 * n단계(집계 기준 칸이 서게 note 자리표시 — 글은 canonicalBlock이 칸 폭으로 채움), 다층 차단은 층 2~4(표지는 「N차」), 진행 상태는 완료 … 진행 · 예정. 그 밖 모양은 null(예전 칸 그대로)
 */
function shapedCells(kind: Block["kind"], variant: string, n: number): Block["cells"] | null {
  const mk = (head: string, tag = "", note = "") => ({ head, tag, bullets: [] as string[], note });
  const k = Math.max(3, Math.min(5, n));
  if (kind === "steps" && variant === "logic") return ["투입", "활동", "산출", "결과", "영향"].slice(5 - k).map((h) => mk(h));
  if (kind === "steps" && variant === "funnel") return ["탐지", "확인", "조치", "환수", "재발 방지"].slice(0, k).map((h) => mk(h, "", "집계 기준"));
  if (kind === "steps" && variant === "layers") return Array.from({ length: Math.max(2, Math.min(4, n)) }, () => mk("층 이름"));
  if (kind === "timeline" && variant === "status") return Array.from({ length: n }, (_, i) => mk(`${i + 1}단계`, i < n - 2 ? "완료" : i === n - 2 ? "진행" : "예정"));
  return null;
}

/**
 * 칸을 채운 보통 모양의 블록(구성안 판면 어림용 — lib/reports/composition.ts). n = 칸·행·줄·막대 수(종류마다 뜻이 다름),
 * 칸 불릿 2개 × 약 1.4줄(칸 채우기 규칙), 인용 1.6줄, 수치 띠 뜻 1.8줄, 전후 비교 행마다 1.5줄 — blockCosts와 같은 채움.
 * mg = 경영관리 높이 어림(2026-10-29): 칸 불릿 하나를 그 칸 폭의 mgBulletLines줄로 채움(불릿 수는 그대로, mgBulletCell이 아닌 인용·목소리·막대 표는 그대로). lines를 주면 lines가 앞섬
 */
export function canonicalBlock(kind: Block["kind"], variant: string, n: number, label: string, figures: Figure[] = [], lines?: number, place: Pick<Block, "layout" | "span"> = {}, mg = false): Block {
  // lines를 주면 칸(전후 비교는 기존·개선 칸, 인용·수치 띠는 뜻 줄) 글이 그 줄 수를 채운 모양 — 구성안 글 한도 셈(lib/reports/composition.ts blockLimits)
  // place = 배치·폭(lib/reports/layout.ts) — 칸 글을 놓인 폭(전폭·반 폭)으로 채움
  const fill = (mm: number, lines = 1) => "가".repeat(Math.max(4, Math.floor(hangulPerLine(mm) * 0.9 * lines)));
  // 칸 불릿 하나의 보통 줄 수(경영관리 불릿 칸이면 칸 폭으로 센 불릿 줄 수)
  const bl = mg && mgBulletCell({ kind, variant });
  const per = (mm: number, usual: number) => (bl ? mgBulletLines(hangulPerLine(mm)) : usual);
  const count = Math.max(1, Math.min(8, Math.round(n)));
  const base: Block = { kind, label, title: "", variant, text: "", items: [], cells: [], rows: [], series: [], badge: "", figures, ...(place.layout ? { layout: place.layout } : {}), ...(place.span ? { span: place.span } : {}) };
  const cells = (k: number) => Array.from({ length: k }, () => ({ head: "머리", tag: "", bullets: [] as string[], note: "" }));
  const inner = (b: Block) => Math.max(40, blockWidth(b) - figuresWidth(b));
  switch (kind) {
    case "bullets":
      return { ...base, items: Array.from({ length: count }, () => fill(inner(base) - INDENT_MM)) };
    case "compare": {
      const sl = slotOf(base, inner(base));
      return { ...base, items: isPanelCompare({ kind: "compare", variant }) ? ["기존", "개선"] : [], rows: Array.from({ length: count }, () => ({ key: "구분", before: [fill(sl.body, lines ?? per(sl.body, 1.5))], after: [fill(sl.body, lines ?? per(sl.body, 1.5))] })) };
    }
    case "quotes":
    case "voices": {
      const b = { ...base, cells: cells(Math.min(count, kind === "quotes" ? 2 : 3)) };
      const sl = slotOf(b, inner(b));
      return { ...b, cells: b.cells.map((c) => ({ ...c, bullets: [fill(sl.body, lines ?? (kind === "quotes" ? 1.6 : 1.4))], note: kind === "quotes" ? "’25.6, 출처" : "" })) };
    }
    case "stats": {
      // 칸마다 추진성과 불릿 한 줄(statsLine): 성과 문장은 줄 수의 85%만 채워 뒤 「(’26.8약 3만국)」까지 그 줄 수 안에
      const b = { ...base, cells: cells(Math.min(4, Math.max(2, count))) };
      const sl = slotOf(b, inner(b));
      return { ...b, cells: b.cells.map((c) => ({ ...c, head: "약 3만국", bullets: [fill(sl.body, (lines ?? per(sl.body, 1)) * 0.85)], note: "’26.8 기준" })) };
    }
    case "define":
      return { ...base, title: "무엇인가?", text: fill(inner(base) - 12, 2), items: ["단계", "단계", "단계"] };
    case "case": {
      // STEP 흐름(2026-11-09 P4): 단계 2~4줄 「단계 | 글 약 1.4줄」 · 인용형: 인용 약 1.6줄 + 결과 띠 한 줄씩(1~2)
      if (variant === "steps" || variant === "quote") {
        const k = variant === "steps" ? Math.max(2, Math.min(4, count)) : Math.max(2, Math.min(3, count));
        const b = { ...base, title: "우수사례", items: Array.from({ length: k }, () => "") };
        const sl = slotOf(b, inner(b));
        return { ...b, items: b.items.map((_, i) => (variant === "steps" ? `단계 | ${fill(sl.body, lines ?? 1.4)}` : i ? fill(sl.note, 1) : fill(sl.body, lines ?? 1.6))) };
      }
      return { ...base, title: "우수사례", items: Array.from({ length: count }, () => fill(inner(base) - 12)) };
    }
    case "band":
    case "banner":
    case "subhead":
      return { ...base, text: "가".repeat(30) };
    case "chart":
      return { ...base, title: "지표", series: Array.from({ length: Math.min(4, Math.max(2, count)) }, (_, i) => ({ label: `’2${4 + i}년`, value: `${10 + i}` })) };
    case "qa": {
      // 쌍마다 질문 한 줄 + 답 불릿 1개(약 1.6줄)
      const b = { ...base, cells: cells(Math.min(3, count)) };
      const sl = slotOf(b, inner(b));
      return { ...b, cells: b.cells.map((c) => ({ ...c, head: "왜 이 일이 필요한가?", bullets: [fill(sl.body, lines ?? per(sl.body, 1.6))] })) };
    }
    case "strategy": {
      // 목표 띠 한 줄 + 층 이름 넷 + 열마다 머리·과제 불릿 2개(약 1.2줄)·지표 한 줄
      const b = { ...base, text: "가".repeat(24), items: ["목표", "전략", "과제", "지표"], cells: cells(Math.min(4, Math.max(2, count))) };
      const sl = slotOf(b, inner(b));
      return { ...b, cells: b.cells.map((c) => ({ ...c, head: "전략목표", bullets: lines ? [fill(sl.body, lines)] : [fill(sl.body, per(sl.body, 1.2)), fill(sl.body, per(sl.body, 1.2))], note: "성과지표" })) };
    }
    case "pdca": {
      // 4칸(불릿 2개 × 약 1.4줄) + 환류 띠 한 줄. 주요사업 5·6칸(2026-11-09 P4)은 칸 수대로
      const b = { ...base, text: "가".repeat(30), cells: cells(Math.max(4, Math.min(6, count))) };
      const sl = slotOf(b, inner(b));
      return { ...b, cells: b.cells.map((c) => ({ ...c, head: "계획수립", bullets: lines ? [fill(sl.body, lines)] : [fill(sl.body, per(sl.body, 1.4)), fill(sl.body, per(sl.body, 1.4))] })) };
    }
    case "matrix": {
      // 행렬(2026-11-10 P5): 단계 행 셋(현황·추진내용·성과) × 갈래 열 n(2~4) — 칸마다 값 한 명제(약 1.4줄)
      const b = { ...base, items: ["구분", "현황", "추진내용", "성과"], cells: Array.from({ length: Math.max(2, Math.min(4, count)) }, () => ({ head: "갈래", tag: "", bullets: ["", "", ""], note: "" })) };
      const sl = slotOf(b, inner(b));
      return { ...b, cells: b.cells.map((c) => ({ ...c, bullets: c.bullets.map(() => fill(sl.body, lines ?? per(sl.body, 1.4))) })) };
    }
    case "remap": {
      // 재편 매핑도(2026-11-10 P5): TO-BE n행(1~5), 행마다 AS-IS 둘(이웃 행과 하나를 나눠 가짐 — 왼쪽 상자 n + 1) + 설명 불릿 하나(약 1.4줄)
      const k = Math.max(1, Math.min(5, count));
      const b = { ...base, rows: Array.from({ length: k }, (_, j) => ({ key: "새 분류", before: [`기존 ${j + 1}`, `기존 ${j + 2}`], after: [] as string[] })) };
      const sl = slotOf(b, inner(b));
      return { ...b, rows: b.rows.map((r) => ({ ...r, after: [fill(sl.body, lines ?? per(sl.body, 1.4))] })) };
    }
    case "table": {
      // 추진실적 열 표: 행(구분 + 추진내용 불릿 2개 × 약 1.2줄) 1~4개 + 오른쪽 「뜻 수치」 줄 2개·시점 줄
      if (variant === "result") {
        const b = { ...base, cells: Array.from({ length: Math.min(4, count) }, () => ({ head: "구분", tag: "", bullets: [] as string[], note: "" })), series: [{ label: "결과의 뜻", value: "약 3만국" }, { label: "결과의 뜻", value: "97%" }], text: "가".repeat(12) };
        const sl = slotOf(b, inner(b));
        return { ...b, cells: b.cells.map((c) => ({ ...c, bullets: lines ? [fill(sl.body, lines)] : [fill(sl.body, per(sl.body, 1.2)), fill(sl.body, per(sl.body, 1.2))] })) };
      }
      // 2단 라벨 표(흐름 표 cascade도): 큰 라벨 하나에 하위 라벨 행 둘씩(행마다 내용 불릿 1개 × 약 1.4줄)
      if (variant === "ladder" || variant === "cascade") {
        const b = { ...base, cells: Array.from({ length: Math.min(6, Math.max(2, count)) }, (_, i) => ({ head: `${"①②③"[Math.floor(i / 2)]} 큰 라벨`, tag: `${"①②③"[Math.floor(i / 2)]}-${(i % 2) + 1} 하위 라벨`, bullets: [] as string[], note: "" })) };
        const sl = slotOf(b, inner(b));
        return { ...b, cells: b.cells.map((c) => ({ ...c, bullets: [fill(sl.body, lines ?? per(sl.body, 1.4))] })) };
      }
      // 쉐브론 머리 표: 단계 머리 3개 + 행마다 단계별 내용(약 1.5줄)
      if (variant === "chevron") {
        const b = { ...base, items: ["구분", "현황", "개선방향", "적용 결과"], cells: Array.from({ length: Math.min(4, count) }, () => ({ head: "행 머리", tag: "", bullets: ["", "", ""], note: "" })) };
        const sl = slotOf(b, inner(b));
        return { ...b, cells: b.cells.map((c) => ({ ...c, bullets: c.bullets.map(() => fill(sl.body, lines ?? per(sl.body, 1.5))) })) };
      }
      // 로드맵 표: 단계·연도 머리 3개(가운데가 올해 — 연도 없이도 정해지게 「올해」, 마지막은 「계획」 표지) + 추진내용·산출·기대 효과 행마다 단계별 내용(약 1.5줄)
      if (variant === "roadmap") {
        const b = { ...base, items: ["구분", "Step 1(’25)", "Step 2(올해)", "Step 3(’27)"], cells: Array.from({ length: Math.min(4, count) }, (_, i) => ({ head: ["추진내용", "산출", "기대 효과", "추진체계"][i], tag: "", bullets: ["", "", ""], note: "" })) };
        const sl = slotOf(b, inner(b));
        return { ...b, cells: b.cells.map((c) => ({ ...c, bullets: c.bullets.map(() => fill(sl.body, lines ?? per(sl.body, 1.5))) })) };
      }
      // 머리 줄(구분 + 값 열 3개) + 행마다 값(짧은 수치 — lines를 주면 그 줄 수를 채운 글). 막대 표도 같은 모양(값 옆 막대 칸만큼 글이 좁음)
      const b = { ...base, items: ["구분", "’24년", "’25년", "’26년"], cells: Array.from({ length: Math.max(2, count) }, () => ({ head: "행 머리", tag: "", bullets: ["", "", ""], note: "" })) };
      const sl = slotOf(b, inner(b));
      return { ...b, cells: b.cells.map((c) => ({ ...c, bullets: c.bullets.map(() => (lines ? fill(sl.body, lines) : bl ? fill(sl.body, per(sl.body, 1)) : "12,345건")) })) };
    }
    default: {
      // cards·steps·timeline·hub: 칸마다 불릿 2개 × 약 1.4줄(단계·시기는 결과 줄). 깔때기는 단계마다 수치 한 줄, 다층 차단은 넓은 층 행이라 불릿 하나 × 약 1.4줄(2단 라벨 표와 같은 채움)
      const k = kind === "hub" ? Math.max(3, count) : Math.max(2, count);
      const b = { ...base, cells: shapedCells(kind, variant, k) ?? cells(k) };
      const sl = slotOf(b, inner(b));
      const note = ["steps", "timeline"].includes(kind) ? fill(sl.note) : "";
      const one = kind === "steps" && variant === "funnel" ? 1 : kind === "steps" && variant === "layers" ? per(sl.body, 1.4) : 0;
      // 협업 수렴형(2026-11-09 P4): 가운데 결과 칸은 전폭(sl.body)이라 기관 칸 글은 기관 칸 폭(sl.note)으로 채움
      const w = (i: number) => (kind === "hub" && variant === "converge" && i > 0 ? sl.note : sl.body);
      return { ...b, cells: b.cells.map((c, i) => ({ ...c, bullets: lines ? [fill(w(i), lines)] : one ? [fill(sl.body, one)] : [fill(w(i), per(w(i), 1.4)), fill(w(i), per(w(i), 1.4))], note })) };
    }
  }
}

/**
 * 블록 종류별 어림 높이(mm) — 칸을 채운 보통 모양(칸 불릿 2개·각 한 줄, 머리·결과 줄 한 줄)을 blockHeight로 잰 값.
 * 요청 글 「판면 예산」에 넣어 AI가 블록 영역 안에서 블록 수·종류를 고르게 함(③ 평가 라운드: 0.5쪽에 인용 상자를 기본 도식에 더해 113~120%로 넘침).
 * stats = 핵심 수치 띠 줄을 넣는지 — 주요사업 요청 글은 false(2026-10-28: 주요사업 새 초안은 수치 띠를 쓰지 않음 — frameworks.ts BIZ_RETIRED_SHAPES), 경영관리는 그대로.
 * mg = 경영관리 분량 안내(2026-10-29): 칸 불릿 하나를 칸 폭의 mgBulletLines줄로 채운 모양(글 한도 「불릿 하나 약 T자」와 같은 셈, 인용은 그대로) — 주요사업(false)은 예전 글 그대로
 */
export function blockCosts(stats = true, mg = false): string[] {
  const fill = (mm: number, lines = 1) => "가".repeat(Math.max(4, Math.floor(hangulPerLine(mm) * 0.9 * lines)));
  const per = (mm: number, usual: number) => (mg ? mgBulletLines(hangulPerLine(mm)) : usual);
  const mk = (kind: Block["kind"], variant: string, cells: number, label = "라벨", o: Partial<Block> = {}): Block => {
    const base: Block = { kind, label, title: "", variant, text: "", items: [], cells: Array.from({ length: cells }, () => ({ head: "머리", tag: "", bullets: [], note: "" })), rows: [], series: [], badge: "", ...o };
    const sl = slotOf(base, blockWidth(base));
    const note = ["steps", "timeline"].includes(kind) ? fill(sl.note) : "";
    return { ...base, cells: base.cells.map((c) => ({ ...c, bullets: [fill(sl.body, per(sl.body, 1.4)), fill(sl.body, per(sl.body, 1.4))], note })), ...o };
  };
  const mm = (b: Block) => Math.round(blockHeight(b, blockWidth(b)));
  const cmp = (variant: string, rows: number) => {
    const b = mk("compare", variant, 0);
    const sl = slotOf(b, blockWidth(b));
    return mm({ ...b, items: isPanelCompare({ kind: "compare", variant }) ? ["기존", "개선"] : [], rows: Array.from({ length: rows }, () => ({ key: "구분", before: [fill(sl.body, per(sl.body, 1.5))], after: [fill(sl.body, per(sl.body, 1.5))] })) });
  };
  const quote = (n: number) => {
    const b = mk("quotes", "", n, "");
    const sl = slotOf(b, blockWidth(b));
    return mm({ ...b, cells: b.cells.map((c) => ({ ...c, bullets: [fill(sl.body, 1.6)], note: "’25.6, 출처" })) });
  };
  const bullets = (n: number) => mm({ ...mk("bullets", "", 0), items: Array.from({ length: n }, () => fill(LADDER_TD_MM - INDENT_MM)) });
  const statsMm = Math.round(statsBoxMm([canonicalBlock("stats", "", 3, "추진성과", [], undefined, {}, mg)], PAGE_MM.width));
  const define = mm({ ...mk("define", "", 0, ""), text: fill(PAGE_MM.width - 12, 2), items: ["단계", "단계", "단계"] });
  const kase = mm({ ...mk("case", "", 0, ""), items: [fill(PAGE_MM.width - 12), fill(PAGE_MM.width - 12), fill(PAGE_MM.width - 12)] });
  const canon = (kind: Block["kind"], variant: string, n: number) => {
    const b = canonicalBlock(kind, variant, n, "라벨", [], undefined, {}, mg);
    return Math.round(blockHeight(b, blockWidth(b)));
  };
  return [
    `(${mg ? `칸 불릿 하나가 「글 한도」의 불릿 글자 수(약 ${MG_BULLET_CHARS}자 — 좁은 칸은 2~3줄)를 채운 모양 기준` : "칸 글을 채운 보통 모양 기준"} — 칸 글이 길면 더 높음) bullets 줄당 약 ${LINE_MM.toFixed(1)}mm(3줄 ${bullets(3)}mm) · quotes 1개 ${quote(1)}mm·2개 나란히 ${quote(2)}mm · banner 약 ${mm({ ...mk("banner", "", 0, ""), text: "가".repeat(30) })}mm`,
    `cards 3칸 ${mm(mk("cards", "plain", 3))}mm · steps 3단계 ${mm(mk("steps", "row", 3))}mm·4단계 ${mm(mk("steps", "row", 4))}mm·zigzag ${mm(mk("steps", "zigzag", 4))}mm · timeline 3칸 ${mm(mk("timeline", "chevron", 3))}mm`,
    `compare 표 2행 ${cmp("table", 2)}mm·3행 ${cmp("table", 3)}mm · panels 3행 ${cmp("panels", 3)}mm · hub 기관 3곳 ${mm(mk("hub", "", 4))}mm`,
    `${stats ? `stats 3칸(추진성과 상자 — 칸마다 굵은 불릿 한 줄) ${statsMm}mm · ` : ""}define ${define}mm · case 3줄 ${kase}mm · chart는 앞 블록 행 오른쪽(높이 0, 그 행 칸이 좁아짐)`,
    `qa 2쌍 ${canon("qa", "", 2)}mm·3쌍 ${canon("qa", "", 3)}mm · table 3행(값 열 3) ${canon("table", "", 3)}mm·4행 ${canon("table", "", 4)}mm · cards vs 2칸 ${mm(mk("cards", "vs", 2))}mm · strategy ${canon("strategy", "", 3)}mm(3열·목표 띠·지표 줄) · pdca ${canon("pdca", "", 4)}mm(4칸·환류 띠)`,
    `그림 자리(figures)는 블록 옆에 붙어 그 블록 글 폭을 그림 폭 + ${FIGURE_GAP_MM}mm만큼 줄이고 높이는 그림 높이 이상: ${FIGURE_SIZES.map((k) => `${k} ${FIGURE_MM[k].w}×${FIGURE_MM[k].h}`).join(" · ")} · 로고 ${LOGO_MM.w}×${LOGO_MM.h}`,
  ];
}

/** 표 모양 4종의 어림 높이 한 줄(경영관리 분량 안내에만 — 주요사업 요청 글 blockCosts는 그대로, 2026-10-12). mg = 칸 불릿을 칸 폭의 mgBulletLines줄로(blockCosts의 mg와 같음, 2026-10-29) */
export function tableShapeCosts(mg = false): string {
  const canon = (variant: string, n: number) => {
    const b = canonicalBlock("table", variant, n, "라벨", [], undefined, {}, mg);
    return Math.round(blockHeight(b, blockWidth(b)));
  };
  return `table:result 2행(오른쪽 추진실적 칸) ${canon("result", 2)}mm · table:bars 3행 ${canon("bars", 3)}mm · table:chevron 2행(단계 머리 3) ${canon("chevron", 2)}mm · table:ladder 4행(큰 라벨 2) ${canon("ladder", 4)}mm`;
}

/** 쪽 모듈 → 블록 영역 높이(mm): 제목부(대상사업·실행과제·소항목 제목 약 21mm — 머리 모드대로 줄어듦)와 추진성과(약 22mm)를 뺀 것 */
export const blockAreaMm = (module: number, head: HeadMode = "all") => Math.max(40, Math.round(module * PAGE_MM.height - 21 + headCut(head) - 22));

/** 채움 목표: 2025 최종본 쪽은 빈 곳 없이 꽉 참 — 어림(±4%, 1-가 실측 ±1mm)이 예산의 95~102%면 맞음 */
export const FIT_BAND = { under: 0.95, over: 1.02 } as const;

/** 판면 넘침 경고 기준(초안 어림 ÷ 예산) — 과제별 초안 맞추기(OVER_AGAIN)와 같은 4%. 제출 확인 목록(submission.ts)이 씀 — 판면 판정(fitVerdict)과 한 곳에 두려고 여기 둠 */
export const SUBMIT_OVER = 1.04;

/** 판면 판정 등급: 빔 · 맞음 · 조금 넘침 · 넘침(제출 전 확인) */
export type FitLevel = "under" | "ok" | "slight" | "over";
/** 판정 톤(상태 톤 이름 — components/ui/status-tone.ts): 맞음은 끝·중립, 빔·조금 넘침은 우리 차례, 넘침만 경고(2026-10-18 「경고색은 막힘에만」) */
export type FitTone = "done" | "doing" | "alert";
export interface FitVerdict {
  level: FitLevel;
  /** 화면에 먼저 보이는 뜻(「분량 맞음 · 101%」의 앞) */
  label: string;
  /** 짧은 풀이(title) */
  hint: string;
  tone: FitTone;
}

/** 판정 범위 한 줄(title) — 문턱 상수에서 만듦 */
export const FIT_RANGE_TEXT = `맞음 ${Math.round(FIT_BAND.under * 100)}~${Math.round(FIT_BAND.over * 100)}% · 조금 넘침 ~${Math.round(SUBMIT_OVER * 100)}% · 넘침 ${Math.round(SUBMIT_OVER * 100)}% 초과`;

/**
 * 판면 판정 하나(2026-10-21 사용자 결정): 판면 어림 ÷ 예산(%)을 95% 미만 빔 · 95~102% 분량 맞음 · 102~104% 조금 넘침 · 104% 초과 넘침(제출 전 확인)으로.
 * 문턱은 FIT_BAND(맞추기·판면 경고)와 SUBMIT_OVER(제출 확인 목록)를 그대로 씀 — 과제별 초안 도구줄·구성안·여러 안·부서 허브·보고서 검토가 같이 씀.
 */
export function fitVerdict(pct: number): FitVerdict {
  if (pct > SUBMIT_OVER * 100) return { level: "over", label: "넘침", hint: "배정 쪽을 넘김 — 제출 전 확인", tone: "alert" };
  if (pct > FIT_BAND.over * 100) return { level: "slight", label: "조금 넘침", hint: "배정 쪽을 조금 넘김 — 줄일 곳이 있으면 줄임", tone: "doing" };
  if (pct < FIT_BAND.under * 100) return { level: "under", label: "분량 빔", hint: "배정 쪽에 빈 곳이 남음 — 채울 곳이 있으면 채움", tone: "doing" };
  return { level: "ok", label: "분량 맞음", hint: "배정 쪽에 맞음", tone: "done" };
}

export type FitNeed = "over" | "under" | "ragged" | "sparse";

/** 맞추기가 필요한가: 예산을 2% 넘거나 95%에 못 미치거나, 한두 글자 넘어간 칸 글이 3개 이상이거나, 덜 채운 칸 글이 30%(최소 4개)를 넘음 */
export function fitNeeded(r: FitReport): FitNeed | null {
  if (r.total > r.budget * FIT_BAND.over) return "over";
  if (r.total < r.budget * FIT_BAND.under) return "under";
  if (r.ragged.length >= 3) return "ragged";
  if (r.sparse.length >= Math.max(4, Math.ceil(r.bullets * 0.3))) return "sparse";
  return null;
}

/** 판면 점수(작을수록 좋음): 넘침은 두 배로, 예산 95% 아래 빈 곳, 한두 글자 넘어간 칸 글 하나에 3, 덜 채운 칸 글·빈 상자 칸 하나에 1 */
export function fitScore(r: FitReport): number {
  return (r.total > r.budget ? (r.total - r.budget) * 2 : Math.max(0, r.budget * 0.95 - r.total)) + r.ragged.length * 3 + r.sparse.length + (r.hollow?.length ?? 0);
}
