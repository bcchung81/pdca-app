// 평가구분 지표(기관장평가·동반성장) 초안이 경영관리 경평 초안 엔진(lib/reports/mg-*.ts)에 주는 값(순수).
// 경영관리 상수(MG_LIMITS·MG_FILL·MG_VOLUME·LENS_LIMITS)는 그대로 두고 평가구분 값만 여기 둡니다 — 엔진 함수는 이 값을 맨 뒤 인자로 받고, 안 주면 지금 동작.
// 계획 docs/plan/동반성장-비계량-구현계획-2026-11-23.md §4.2(분량 환산)·§4.7(P3 상한·B19① 평가내용별 쪽)·§4.8(1쪽 최소 짜임).

import type { LooseJson } from "../loose-json.ts";
import { stripNeeds } from "../reports/actuals.ts";
import { type Block, isGridTable, isLadderTable, resultHeads } from "../reports/blocks.ts";
import { mgSpecHeight } from "../reports/business-layout.ts";
import { type Composition, type PlanBlock, planBlockCap } from "../reports/composition.ts";
import { shapeName } from "../reports/frameworks.ts";
import { planHeight } from "../reports/mg-data-blocks.ts";
import type { MgPart } from "../reports/mg-types.ts";
import { PAGE_MM, blockRooms, bodyLayout, figuresWidth, slotOf, tableColsMm } from "../reports/fit.ts";
import { MG_VOLUME_BAND } from "../reports/mg-draft.ts";
import type { FillVolume } from "../reports/mg-fill.ts";
import { MG_FILL } from "../reports/mg-fill-limits.ts";
import { MG_LIMITS, type MgLimits, closesResult, isDataBlock } from "../reports/mg-outline.ts";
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
 * eqPages(판면 기준 환산 쪽 — evEqPages)를 주면 블록 상한이 같은 요청의 분량 안내(mgVolumePrompt planBlockCap(환산 쪽))보다 작지 않게 max로 올림. 안 주면 예전 값
 */
export function evLimits(evals: number, themes: number, eqPages?: number): MgLimits {
  const parts = Math.max(MG_LIMITS.parts, Math.max(0, Math.round(evals)) * Math.max(0, Math.round(themes)));
  const cap = eqPages && eqPages > 0 ? planBlockCap(eqPages) : 0;
  return { parts, blocks: Math.max(MG_LIMITS.blocks, parts * 3, cap) };
}

/** 지표 쪽 × 한 쪽 높이(pageMm, 없으면 판면) ÷ 판면 높이 = 판면 기준 환산 쪽(mgVolumePrompt의 eq와 같은 셈) */
export function evEqPages(pages: number | null | undefined, pageMm?: number | null): number {
  return pages && pages > 0 ? (pages * (pageMm || PAGE_MM.height)) / PAGE_MM.height : 0;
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
 * lack(2026-11-25 사용자 결정 — CE-5 a8 평가내용 1·2·3 = −29%·+12%·−11%인데 전체 94%라 평가내용 1이 한 번도 보강되지 않음): 쪽 있고 절이 선 평가내용 중 어림이 배정 × MG_FILL.low(0.9) 미만인
 * 것의 절마다 (배정 − 어림) ÷ 절 수(mm) — 쪽 근거 「규정」도(2026-12-11 EC#2: SG-3 규정 평가내용 1 −16%의 모자람이 전체 몫으로 평가내용 3 블록에 가 3이 규정 +10%가 됨). 쪽 있고 절이 선 평가내용이 하나뿐이면(전체 판정과 같은 셈) 안 냄.
 * over = 어림이 상한(배정의 125%, 쪽 근거가 「규정」이면 100%)을 넘은 평가내용의 절(받기가 보강 판을 거절 — acceptFill). 둘 다 없으면 열쇠 없음.
 * itemRoom = hold가 아니고 배정에 못 미친 평가내용의 절마다 그 평가내용의 남은 몫(배정 − 어림, mm) — 전체 몫을 그 평가내용 블록에 그 몫까지만 줌(pickFillTargets). 없으면 열쇠 없음.
 * 쪽 있는 평가내용이 하나뿐이고 그 평가내용별 분량 경고(evItemVolumeWarnings)가 나면 itemOnly(전체 분량 경고를 내지 않음 — 같은 셈이 두 번 뜸, 2026-11-24 표본 SG-9). 보강 목표·hold는 그대로
 */
export function evFillVolume(items: readonly EvItemBudget[], basis: string | null | undefined, pageMm?: number): (spec: ReportSectionSpec) => (FillVolume & { itemOnly?: true }) | null {
  const paged = items.filter((it) => typeof it.pages === "number" && it.pages > 0).length;
  return (spec) => {
    const page = pageMm || spec.mg?.pageMm || PAGE_MM.height;
    let room = 0;
    let stood = 0;
    const hold: string[] = [];
    const over: string[] = [];
    const lack: Record<string, number> = {};
    const itemRoom: Record<string, number> = {};
    for (const it of items) {
      if (!(typeof it.pages === "number" && it.pages > 0)) continue;
      const sub = itemSpec(spec, it.no);
      if (!sub) continue;
      stood += 1;
      const mm = mgSpecHeight(sub);
      const budget = it.pages * page;
      const keys = sub.mg!.parts.map((p) => p.key);
      if (mm > budget * (basis === "규정" ? 1 : 1 + MG_VOLUME_BAND)) over.push(...keys);
      // 규정이면 몫을 배정의 95%까지만(상한 100%라 딱 배정을 겨누면 조금만 넘겨도 받기가 거절 — 2026-12-11 FX P1)
      if (mm < budget * MG_FILL.low) for (const k of keys) lack[k] = Math.round(((basis === "규정" ? budget * 0.95 : budget) - mm) / keys.length);
      if (basis === "규정" && mm > budget) hold.push(...keys);
      else {
        room += budget - mm;
        // 규정이 아니어도 이미 배정을 채운 평가내용은 보태지 않음(목표 셈은 예전 그대로 — 넘은 만큼은 전체 목표에서 빠져 전체 분량 경고가 그대로 남음)
        if (mm >= budget) hold.push(...keys);
        else for (const k of keys) itemRoom[k] = Math.round(budget - mm);
      }
    }
    if (!stood) return null;
    const out: FillVolume = { target: Math.round(mgSpecHeight(spec) + room), hold, ...(stood > 1 && Object.keys(lack).length ? { lack } : {}), ...(over.length ? { over } : {}), ...(Object.keys(itemRoom).length ? { itemRoom } : {}) };
    return paged === 1 && evItemVolumeWarnings(spec, items, basis, pageMm).length ? { ...out, itemOnly: true as const } : out;
  };
}

/**
 * 구성안 높이 예산의 집필 늘어남(2026-11-25 표본 a2·a3·a4 25칸 — 평가내용마다 집필 답 어림 ÷ 구성안 보통 모양 어림(planHeight) 중앙값 1.21, 0.98~1.66):
 * 구성안 보통 모양 어림을 배정 ÷ 이 값까지로 묶으면 집필 어림이 배정 언저리에 듦
 */
export const EV_PLAN_GROWTH = 1.2;
/** 평가내용 블록 예산의 쪽당 블록 수(판면 기준 환산 쪽) — 구성안 분량 안내의 쪽당 6개(planBlockCap) × (1 + MG_VOLUME_BAND) = 7.5 → 8. 표본 CE-2 평가내용 1(1쪽에 8~9개)이 집필 뒤 +34~45% */
export const EV_PLAN_BLOCKS_PER_PAGE = 8;

/** 덜 수 있는 블록: 닫는 블록(라벨에 추진성과·추진실적·성과)·데이터 블록(isDataBlock — 수치 표·막대 표·추진실적 열 표·막대)·수치 띠·사람이 넣은 블록은 지킴 */
const trimmable = (b: PlanBlock) => b.by !== "human" && !isDataBlock(b) && b.kind !== "stats" && !closesResult(b.label);

/** 덜 블록 자리: 블록이 가장 많은 절(같으면 뒤 절)의 마지막 덜 수 있는 블록 — 절의 여는 블록(첫 블록)은 지킴(절이 비지 않음). 없으면 -1 */
function trimPick(blocks: readonly PlanBlock[], parts: readonly MgPart[]): number {
  let best = -1;
  let most = 0;
  for (const p of parts) {
    const idx = blocks.flatMap((b, i) => (b.at === p.key ? [i] : []));
    const free = idx.slice(1).filter((i) => trimmable(blocks[i]));
    if (free.length && idx.length >= most) {
      most = idx.length;
      best = free[free.length - 1];
    }
  }
  return best;
}

/** k번 블록을 뺌 — 그 블록만 쓰던 재료는 같은 절 앞 블록으로 옮김(재료표·재료 배정이 끊기지 않음 — 여는 블록을 지키므로 앞 블록은 늘 있음) */
function dropBlock(blocks: readonly PlanBlock[], k: number): PlanBlock[] {
  const gone = blocks[k];
  const rest = blocks.filter((_, i) => i !== k);
  const used = new Set(rest.flatMap((b) => b.materials));
  const orphan = gone.materials.filter((m) => !used.has(m));
  const to = blocks.slice(0, k).findLastIndex((b) => b.at === gone.at);
  return orphan.length && to >= 0 ? rest.map((b, i) => (i === to ? { ...b, materials: [...b.materials, ...orphan] } : b)) : rest;
}

/** 구성안의 한 평가내용 예산: 배정 높이(mm), 구성안 높이 상한(배정 ÷ EV_PLAN_GROWTH), 블록 상한(절 수와 ⌈환산 쪽 × EV_PLAN_BLOCKS_PER_PAGE⌉ 중 큰 값) */
function planBudget(pages: number, parts: number, page: number) {
  const budget = pages * page;
  return { budget, height: budget / EV_PLAN_GROWTH, blocks: Math.max(parts, Math.ceil((budget / PAGE_MM.height) * EV_PLAN_BLOCKS_PER_PAGE)) };
}

/** 구성안에서 한 평가내용의 보통 모양 어림(mm — 평가내용 상자·대주제 띠·절 머리 포함)과 블록 수 */
function planItem(c: Composition, blocks: readonly PlanBlock[], parts: readonly MgPart[]): { mm: number; n: number } {
  const keys = new Set(parts.map((p) => p.key));
  const mine = blocks.filter((b) => keys.has(b.at ?? ""));
  return { mm: planHeight({ ...c, blocks: mine, mg: { ...c.mg!, parts: [...parts] } }), n: mine.length };
}

/**
 * 평가구분 구성안 평가내용별 분량 묶음(결정론 — 2026-11-25 사용자 결정 「구성안 단계에서 평가내용별 블록 수를 배정 쪽에 비례하게 묶고, 넘치면 막힘 경고 — AI 호출은 늘리지 않음」).
 * 표본(CE-2 평가내용 1 +34~45%, CE-5 0.6/2.51/1.42)의 기울기는 집필 단계에서 생기지만 구성안 어림에서 이미 보임 — 평가내용마다 구성안 보통 모양 어림이
 * 배정 ÷ EV_PLAN_GROWTH를 넘거나 블록이 블록 상한을 넘으면 덜 수 있는 블록(trimmable·여는 블록 아님)을 블록 많은 절 뒤부터 하나씩 덜어 냄(재료는 같은 절 앞 블록으로).
 * 덜 블록이 없으면 그대로 두고 남은 넘침은 evPlanVolumeWarnings가 막힘으로 알림. 모자란 평가내용은 늘리지 않음(분량 채움 보강이 맡음).
 * only = 절 열쇠(절 다시 짜기·고른 안 — 그 절이 든 평가내용만 재고 그 절 블록만 덞, 다른 절은 이미 묶었거나 사람이 고친 것이라 그대로).
 * prev(only일 때만 — 다시 짜기 전 구성안): 그 평가내용이 이미 예산을 넘어 있었으면 상한을 전 어림(mm·블록 수)까지 올려, 다시 짜기 전보다 더 넘치게 된 몫만 덞(고른 짜임을 깎지 않음). 쪽이 없는 평가내용·절이 없는 평가내용은 보지 않음. 바뀐 것이 없으면 같은 구성안.
 * 쓰는 곳은 평가구분 구성안(app/(app)/reports/cards/outline-actions.ts runUnitReportOutline·unitPartMerge)뿐 — 경영관리·주요사업 구성안은 부르지 않음
 */
export function evPlanTrim(c: Composition, items: readonly EvItemBudget[], opts: { pageMm?: number; only?: string; prev?: Composition } = {}): { composition: Composition; notes: string[] } {
  const mg = c.mg;
  if (!mg) return { composition: c, notes: [] };
  const onlyEval = opts.only === undefined ? undefined : mg.parts.find((p) => p.key === opts.only)?.evalNo;
  if (opts.only !== undefined && onlyEval === undefined) return { composition: c, notes: [] };
  const page = opts.pageMm || mg.pageMm || PAGE_MM.height;
  let blocks = c.blocks;
  const notes: string[] = [];
  for (const it of items) {
    if (!(typeof it.pages === "number" && it.pages > 0) || (onlyEval !== undefined && it.no !== onlyEval)) continue;
    const parts = mg.parts.filter((p) => p.evalNo === it.no);
    if (!parts.length) continue;
    const pick = opts.only === undefined ? parts : parts.filter((p) => p.key === opts.only);
    const b = planBudget(it.pages, parts.length, page);
    if (opts.only !== undefined && opts.prev?.mg) {
      const was = planItem(opts.prev, opts.prev.blocks, opts.prev.mg.parts.filter((p) => p.evalNo === it.no));
      b.height = Math.max(b.height, was.mm);
      b.blocks = Math.max(b.blocks, was.n);
    }
    const before = planItem(c, blocks, parts);
    const dropped: PlanBlock[] = [];
    for (let now = before; now.mm > b.height || now.n > b.blocks; now = planItem(c, blocks, parts)) {
      const k = trimPick(blocks, pick);
      if (k < 0) break;
      dropped.push(blocks[k]);
      blocks = dropBlock(blocks, k);
    }
    if (!dropped.length) continue;
    const after = planItem(c, blocks, parts);
    const names = dropped.map((x) => {
      const p = parts.find((q) => q.key === x.at)!;
      return `대주제 ${p.themeNo}${p.mark ? ` ${p.mark}.` : ""} 「${x.label.trim() || shapeName(x.kind, x.variant)}」`;
    });
    notes.push(
      `분량 맞추기: 평가내용 ${it.no}의 구성안 블록 ${before.n}개(어림 ${Math.round(before.mm)}mm)가 예산(배정 ${it.pages}쪽 약 ${Math.round(b.budget)}mm ÷ 집필 늘어남 ${EV_PLAN_GROWTH} = ${Math.round(b.height)}mm·블록 ${b.blocks}개)을 넘어 블록 ${dropped.length}개(${names.join(" · ")})를 덜었습니다(어림 ${Math.round(after.mm)}mm) — 덜어 낸 블록의 재료는 같은 절 앞 블록으로 옮겼습니다. 필요하면 구성안에서 블록을 다시 더해 주세요.`,
    );
  }
  return notes.length ? { composition: { ...c, blocks }, notes } : { composition: c, notes };
}

/**
 * 평가구분 구성안 평가내용별 넘침(막힘 「구성안 분량」): 구성안 보통 모양 어림이 배정 높이를 넘는 평가내용마다 한 줄 — 집필 글은 보통 모양보다 길어지므로(EV_PLAN_GROWTH) 넘침이 커짐.
 * 모자람(2026-12-11 EC#7 — CE-5 구성안 배정의 39%·74%·48%): 구성안 어림 × EV_PLAN_GROWTH가 배정의 75%(1 − MG_VOLUME_BAND) 미만이면 한 줄(같은 앞머리) — 보강은 있는 블록만 늘려 블록이 모자라면 못 채움.
 * 덜어 내기(evPlanTrim) 뒤 남은 넘침과 사람 편집 뒤 넘침에 씀(저장·미리보기 모두 지금 구성안으로 셈). 쪽이 없거나 절이 없는 평가내용은 보지 않음
 */
export function evPlanVolumeWarnings(c: Composition, items: readonly EvItemBudget[], pageMm?: number): string[] {
  const mg = c.mg;
  if (!mg) return [];
  const page = pageMm || mg.pageMm || PAGE_MM.height;
  const out: string[] = [];
  for (const it of items) {
    if (!(typeof it.pages === "number" && it.pages > 0)) continue;
    const parts = mg.parts.filter((p) => p.evalNo === it.no);
    if (!parts.length) continue;
    const b = planBudget(it.pages, parts.length, page);
    const now = planItem(c, c.blocks, parts);
    if (now.mm > b.budget)
      out.push(
        `구성안 분량: 평가내용 ${it.no}(${it.title}) 구성안 어림 ${Math.round(now.mm)}mm(블록 ${now.n}개)가 배정 ${it.pages}쪽(약 ${Math.round(b.budget)}mm)을 넘습니다 — 집필 글은 보통 모양보다 약 ${Math.round((EV_PLAN_GROWTH - 1) * 100)}% 길어져 더 넘칩니다. 블록을 빼거나 칸 수를 줄여 주세요(닫는 추진성과·데이터 블록·사람이 넣은 블록은 앱이 덜지 않음).`,
      );
    else if (now.mm * EV_PLAN_GROWTH < b.budget * (1 - MG_VOLUME_BAND))
      out.push(
        `구성안 분량: 평가내용 ${it.no}(${it.title}) 구성안 어림 ${Math.round(now.mm)}mm(블록 ${now.n}개)는 집필 늘어남(×${EV_PLAN_GROWTH})을 셈해도 배정 ${it.pages}쪽(약 ${Math.round(b.budget)}mm)의 ${Math.round(((now.mm * EV_PLAN_GROWTH) / b.budget) * 100)}%입니다 — 분량 보강은 있는 블록만 늘리므로 평가내용 ${it.no}에 근거 있는 블록을 더해 주세요.`,
      );
  }
  return out;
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
