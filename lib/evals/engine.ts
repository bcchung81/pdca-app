// 평가구분 지표(기관장평가·동반성장) 초안이 경영관리 경평 초안 엔진(lib/reports/mg-*.ts)에 주는 값(순수).
// 경영관리 상수(MG_LIMITS·MG_FILL·MG_VOLUME·LENS_LIMITS)는 그대로 두고 평가구분 값만 여기 둡니다 — 엔진 함수는 이 값을 맨 뒤 인자로 받고, 안 주면 지금 동작.
// 계획 docs/plan/동반성장-비계량-구현계획-2026-11-23.md §4.2(분량 환산)·§4.7(P3 상한·B19① 평가내용별 쪽)·§4.8(1쪽 최소 짜임).

import type { LooseJson } from "../loose-json.ts";
import { stripNeeds } from "../reports/actuals.ts";
import { type Block, isGridTable, isLadderTable, resultHeads } from "../reports/blocks.ts";
import { mgSpecHeight } from "../reports/business-layout.ts";
import { PAGE_MM, blockRooms, bodyLayout, figuresWidth, slotOf, tableColsMm } from "../reports/fit.ts";
import { MG_VOLUME_BAND } from "../reports/mg-draft.ts";
import type { FillVolume } from "../reports/mg-fill.ts";
import { MG_LIMITS, type MgLimits } from "../reports/mg-outline.ts";
import { type ReportSectionSpec, knownNumbers, numberTokens } from "../reports/section.ts";
import { type PageFormat, volumeScale } from "./page-format.ts";

/**
 * 한 쪽 높이(mm — 엔진 판면 255mm × 분량 환산 volumeScale, 정수로 반올림). 환산이 1이면 undefined(spec·구성안에 열쇠를 넣지 않음 — 경영관리와 같은 직렬화).
 * 쓰는 곳: MgDraftContext.pageMm · cleanMgComposition ctx.pageMm(구성안 mg.pageMm) — 분량 mm 예산에만, 쪽수 표시는 배정 쪽 그대로
 */
export function evPageMm(fmt: PageFormat): number | undefined {
  const scale = volumeScale(fmt);
  return scale === 1 ? undefined : Math.round(PAGE_MM.height * scale);
}

/**
 * 구성안 절·블록 상한(P3): 절 = max(경영관리 8, 평가내용 수 × 대주제 수), 블록 = max(경영관리 32, 절 × 3).
 * 대주제 수는 평가내용 하나의 대주제 수(평가내용마다 다르면 가장 많은 수). 카드 한 장 전제인 MG_LIMITS로는 평가내용 4 × 대주제 4 = 16절 지표가 잘림
 */
export function evLimits(evals: number, themes: number): MgLimits {
  const parts = Math.max(MG_LIMITS.parts, Math.max(0, Math.round(evals)) * Math.max(0, Math.round(themes)));
  return { parts, blocks: Math.max(MG_LIMITS.blocks, parts * 3) };
}

/** 최소 짜임을 쓰는 할당 쪽 상한(이하) — 계획 §4.8 「할당 1쪽 이하」 */
export const EV_MIN_PAGES = 1;

/** 1쪽 이하 지표의 최소 짜임(§4.8) — mgVolumePrompt opts.min에 themes·blocks를 그대로 넘김 */
export interface EvMinShape {
  /** 대주제 본문 수(= 구성안 절 수 — 절 표지 없음, 절을 더 세우지 않음) */
  themes: number;
  /** 블록 수(대주제마다 1개) */
  blocks: number;
  /** 시각 블록(표·도식) 상한 — 나머지는 불릿 2~3줄 */
  visualMax: number;
  /** 분량 채움 보강 라운드 상한(MgFillInput.rounds) — 분량 하한(배정의 MG_FILL.low)은 그대로 */
  fillRounds: number;
}

/**
 * 할당 쪽·대주제 수 → 최소 짜임. 할당이 EV_MIN_PAGES 이하일 때만 값, 그보다 크면 null(지금 식 — 쪽당 절 2~3개 + 상한 evLimits).
 * 대주제 수를 모르면(1보다 작음 — 전년 골격에 대주제 제목이 없음) null: 코드가 대주제를 지어내지 않고 지금 식으로 둠
 */
export function evMinShape(pages: number, themes: number): EvMinShape | null {
  const n = Math.round(themes);
  if (!(pages > 0) || pages > EV_MIN_PAGES || !(n >= 1)) return null;
  return { themes: n, blocks: n, visualMax: 1, fillRounds: 1 };
}

/** 평가내용 하나의 쪽 예산(지표 설정의 평가내용 쪽 — 쪽이 없으면 대조하지 않음) */
export interface EvItemBudget {
  no: number;
  title: string;
  pages: number | null;
}

/** 초안에서 한 평가내용의 절·블록만 남긴 spec(높이 어림용 — 평가내용 상자·대주제 띠·절 머리 포함) */
function itemSpec(spec: ReportSectionSpec, no: number): ReportSectionSpec | null {
  const mg = spec.mg;
  if (!mg) return null;
  const parts = mg.parts.filter((p) => p.evalNo === no);
  if (!parts.length) return null;
  const keys = new Set(parts.map((p) => p.key));
  const idx = mg.at.flatMap((k, i) => (keys.has(k) ? [i] : []));
  return { ...spec, blocks: idx.map((i) => (spec.blocks ?? [])[i]), mg: { ...mg, parts, at: idx.map((i) => mg.at[i]) } };
}

/**
 * 평가내용별 분량 대조(B19①): 평가내용마다 어림 높이(mgSpecHeight — 그 평가내용의 절만) ÷ (그 평가내용 쪽 × 한 쪽 높이).
 * 근거가 「규정」이면 넘는 즉시 「규정 분량 초과(어림)」(막힘 표시 — 저장은 막지 않음), 아니면 ±25%(MG_VOLUME_BAND) 밖일 때 「분량」(많음 막힘·적음 참고 — warning-levels.ts 규칙).
 * 쪽이 없거나 초안에 절이 없는 평가내용은 대조하지 않음(빠진 평가내용은 대응 점검이 다룸). 한 쪽 높이 = pageMm → spec.mg.pageMm → 판면 높이. 글의 쪽수는 배정 쪽 단위
 */
export function evItemVolumeWarnings(spec: ReportSectionSpec, items: readonly EvItemBudget[], basis: string | null | undefined, pageMm?: number): string[] {
  const page = pageMm || spec.mg?.pageMm || PAGE_MM.height;
  const out: string[] = [];
  for (const it of items) {
    if (!(typeof it.pages === "number" && it.pages > 0)) continue;
    const sub = itemSpec(spec, it.no);
    if (!sub) continue;
    const mm = mgSpecHeight(sub);
    const budget = it.pages * page;
    const ratio = (mm - budget) / budget;
    const pct = Math.round(ratio * 100);
    const head = `평가내용 ${it.no}(${it.title}) 어림 ${Math.round(mm)}mm(약 ${(mm / page).toFixed(1)}쪽)`;
    if (basis === "규정") {
      if (mm > budget) out.push(`규정 분량 초과(어림): ${head} — 규정 ${it.pages}쪽 대비 +${pct}% — 쪽 수가 규정이라 블록·칸 글을 줄여 주세요.`);
      continue;
    }
    if (Math.abs(ratio) <= MG_VOLUME_BAND) continue;
    out.push(`분량: ${head} — 배정 ${it.pages}쪽 대비 ${pct > 0 ? "+" : ""}${pct}% — ${ratio > 0 ? "블록·칸 글을 줄이거나 구성안에서 블록을 빼 주세요." : "근거가 있으면 블록·칸을 보태 주세요."}`);
  }
  return out;
}

/**
 * 지표 초안 분량 채움 보강의 목표(MgFillInput.volume — 보강 라운드마다 지금 초안으로 다시 잼, 2026-11-24 표본 SG-3 결함 수정).
 * 배정 쪽 전체(spec.mg.pages — 「자료 필요」로 절이 없는 평가내용 몫까지)가 아니라 절이 선 평가내용만 셈: 목표 = 지금 어림 + Σ(배정 − 어림) — 절이 선 평가내용 가운데 아래 hold가 아닌 것만.
 * 쪽 근거가 「규정」이고 이미 넘은 평가내용(evItemVolumeWarnings 「규정 분량 초과」와 같은 판정)은 그 어림 그대로 셈하고(넘은 만큼이 다른 평가내용 몫을 지우지 않음) 그 절은 hold(보태지 않음).
 * 규정이 아니어도 이미 배정 쪽을 채우거나 넘은 평가내용의 절은 hold(목표 셈은 예전 그대로) — 2026-11-25 C2 r2: 쪽 근거 「전년 기준」인 CE-5 평가내용 2가 이미 배정을 넘었는데
 * 보강이 그 블록에 +85mm를 더 줘 +25%가 되고, 모자란 평가내용 1(−40%)은 그대로였음.
 * 평가내용별 쪽이 하나도 없거나 쪽 있는 평가내용에 절이 하나도 없으면 null(지금 셈). 한 쪽 높이 = pageMm → spec.mg.pageMm → 판면 높이(evItemVolumeWarnings와 같음).
 * 쪽 있는 평가내용이 하나뿐이고 그 평가내용별 분량 경고(evItemVolumeWarnings)가 나면 itemOnly(전체 분량 경고를 내지 않음 — 같은 셈이 두 번 뜸, 2026-11-24 표본 SG-9). 보강 목표·hold는 그대로
 */
export function evFillVolume(items: readonly EvItemBudget[], basis: string | null | undefined, pageMm?: number): (spec: ReportSectionSpec) => (FillVolume & { itemOnly?: true }) | null {
  const paged = items.filter((it) => typeof it.pages === "number" && it.pages > 0).length;
  return (spec) => {
    const page = pageMm || spec.mg?.pageMm || PAGE_MM.height;
    let room = 0;
    let any = false;
    const hold: string[] = [];
    for (const it of items) {
      if (!(typeof it.pages === "number" && it.pages > 0)) continue;
      const sub = itemSpec(spec, it.no);
      if (!sub) continue;
      any = true;
      const mm = mgSpecHeight(sub);
      const budget = it.pages * page;
      if (basis === "규정" && mm > budget) hold.push(...sub.mg!.parts.map((p) => p.key));
      else {
        room += budget - mm;
        // 규정이 아니어도 이미 배정을 채운 평가내용은 보태지 않음(목표 셈은 예전 그대로 — 넘은 만큼은 전체 목표에서 빠져 전체 분량 경고가 그대로 남음)
        if (mm >= budget) hold.push(...sub.mg!.parts.map((p) => p.key));
      }
    }
    if (!any) return null;
    const out = { target: Math.round(mgSpecHeight(spec) + room), hold };
    return paged === 1 && evItemVolumeWarnings(spec, items, basis, pageMm).length ? { ...out, itemOnly: true as const } : out;
  };
}

/** 최소 짜임 표의 열 상한(report-draft-ev/request.md volume.min 「표는 2열까지」) */
export const EV_MIN_TABLE_COLS = 2;

/** 표 블록의 보이는 열 수(그리기와 같은 판정 — 추진실적 열 표 resultHeads · 2단 라벨 표 큰 라벨·하위 라벨(tag가 있을 때)·내용 · 수치 표 tableColsMm) */
function tableCols(b: Block, width: number): number {
  if (b.variant === "result") return resultHeads(b).length;
  if (isLadderTable(b)) return b.cells.some((c) => c.tag) ? 3 : 2;
  return tableColsMm(b, width).length;
}

/** 표의 글 칸(행 머리·라벨 칸 제외 — 돋움 라벨이라 본문 폭 어림 밖)과 그 글 폭(mm, slotOf — 판면 어림과 같은 값): 추진실적 열 표 = 추진내용 칸 + 행마다 결과 칸, 2단 라벨 표 = 내용 칸, 수치 표 = 값 칸 */
function tableTextCells(b: Block, width: number): Array<{ texts: string[]; mm: number }> {
  const slot = slotOf(b, width);
  if (b.variant === "result") return b.cells.flatMap((c) => [{ texts: c.bullets, mm: slot.body }, ...(c.note ? [{ texts: [c.note], mm: slot.note }] : [])]);
  if (isLadderTable(b)) return b.cells.map((c) => ({ texts: c.bullets, mm: slot.body }));
  return isGridTable(b) ? b.cells.flatMap((c) => c.bullets.map((v) => ({ texts: [v], mm: slot.body }))) : [];
}

/**
 * 최소 짜임(evMinShape가 켜진 1쪽 이하 지표) 표 점검(2026-11-24 표본 SG-9 — 3열 표에 긴 칸 글을 써 1쪽에 1.44쪽): 표 블록마다 보이는 열이 2열을 넘거나
 * 글 칸이 한 줄 폭을 넘으면(본문 줄 어림 bodyLayout — 블록 폭은 blockRooms(layoutGroups)·그림 폭을 뺌, 칸 글 폭은 slotOf) 한 줄. 경고만(글을 바꾸지 않음)
 */
export function evMinTableWarnings(spec: ReportSectionSpec): string[] {
  const blocks = spec.blocks ?? [];
  const rooms = blockRooms(blocks, spec.mg?.at);
  const out: string[] = [];
  blocks.forEach((b, i) => {
    if (b.kind !== "table") return;
    const width = rooms[i] - figuresWidth(b);
    const cols = tableCols(b, width);
    const lines = tableTextCells(b, width).map((c) => c.texts.reduce((n, t) => n + (t.trim() ? bodyLayout(t, c.mm).lines : 0), 0));
    const long = lines.filter((n) => n > 1);
    const longWhy = `칸 글 ${long.length}칸이 한 줄 폭을 넘습니다(가장 긴 칸 ${Math.max(...long)}줄)`;
    const why = cols > EV_MIN_TABLE_COLS ? (long.length ? `표가 ${cols}열이고 ${longWhy}` : `표가 ${cols}열입니다`) : long.length ? longWhy : "";
    if (why) out.push(`최소 짜임 표: ${b.label ? `[${b.label}] ` : ""}${why} — 1쪽 이하 지표는 표를 ${EV_MIN_TABLE_COLS}열까지, 칸 글을 한 줄 안팎으로 둡니다. 열이나 칸 글을 줄여 주세요(불릿 블록으로 바꿔도 됨).`);
  });
  return out;
}

/** 제목이 숫자의 시점을 밝혔나: 연도 표기(’25·‘24년 上·2025년·2025.)·전년·작년·지난해 또는 목표·계획·예상·전망 표시(목표로 밝힌 숫자) */
const TITLE_TIME = /[’'‘`]\s?\d{2}(?!\d)|20\d{2}\s*(?:년|\.)|전년|작년|지난해|목표|계획|예상|전망/;
/** 제목 수치 시점 경고 하나에 보이는 곳 수 */
const TITLE_TIME_SHOWN = 3;

const numKey = (t: string) => t.replace(/,/g, "").replace(/\s+/g, "").replace(/퍼센트/, "%");
/** 숫자 모음(knownNumbers — 끝 %·배를 뗀 꼴도 들어 있음)에 이 숫자가 있나 */
const hasNum = (s: Set<string>, t: string) => s.has(numKey(t)) || s.has(numKey(t).replace(/(%|배)$/, ""));
const clipTitle = (s: string, n = 36) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * 제목 수치 시점(평가구분 지표만, 2026-11-24 기관장평가 표본 CE-2 「영업이익 △30.3억원 적자에서 5.3억원 흑자 전환」 — 전년 보고서 값이 올해 성과처럼 보였음):
 * 대주제·절·블록 제목의 숫자 중 전년 자료(src.prior — known.ts evYearSources)에만 있고 그 밖의 재료(src.other·지표 재료 카드)에는 없는 숫자가
 * 시점 표기(TITLE_TIME) 없는 제목에 들면 한 줄(곳 3개까지). 어느 쪽에도 없거나 둘 다에 있는 숫자는 출처를 가를 수 없어 경고하지 않음. 경고만(글을 바꾸지 않음)
 */
export function evTitleTimingWarnings(spec: ReportSectionSpec, src: { prior: string; other: string }, card: LooseJson): string[] {
  if (!src.prior.trim()) return [];
  const prior = knownNumbers({}, src.prior);
  const other = knownNumbers(card, src.other);
  const titles: Array<{ where: string; text: string }> = [];
  const themes = new Set<string>();
  for (const p of spec.mg?.parts ?? []) {
    const theme = `${p.evalNo}.${p.themeNo}`;
    if (!themes.has(theme) && p.themeTitle.trim()) titles.push({ where: "대주제", text: p.themeTitle });
    themes.add(theme);
    if (p.mark && p.title.trim()) titles.push({ where: "절", text: `${p.mark}. ${p.title}` });
  }
  for (const b of spec.blocks ?? []) if (b.title.trim()) titles.push({ where: "블록", text: b.title });
  const hits: string[] = [];
  for (const t of titles) {
    const text = stripNeeds(t.text);
    if (TITLE_TIME.test(text)) continue;
    const figs = [...new Set(numberTokens(text).filter((n) => hasNum(prior, n) && !hasNum(other, n)))];
    if (figs.length) hits.push(`[${t.where}] 「${clipTitle(t.text.trim())}」의 ${figs.join("·")}`);
  }
  if (!hits.length) return [];
  const more = hits.length > TITLE_TIME_SHOWN ? ` 외 ${hits.length - TITLE_TIME_SHOWN}곳` : "";
  return [`제목 수치 시점: ${hits.slice(0, TITLE_TIME_SHOWN).join(" / ")}${more} — 전년 자료(전년 보고서·평가 결과·실사 답변)에만 있는 값입니다 — 전년 값이면 시점(’25년 등)을 붙이거나 제목에서 빼 주세요.`];
}
