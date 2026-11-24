// 평가구분 지표(기관장평가·동반성장) 초안이 경영관리 경평 초안 엔진(lib/reports/mg-*.ts)에 주는 값(순수).
// 경영관리 상수(MG_LIMITS·MG_FILL·MG_VOLUME·LENS_LIMITS)는 그대로 두고 평가구분 값만 여기 둡니다 — 엔진 함수는 이 값을 맨 뒤 인자로 받고, 안 주면 지금 동작.
// 계획 docs/plan/동반성장-비계량-구현계획-2026-11-23.md §4.2(분량 환산)·§4.7(P3 상한·B19① 평가내용별 쪽)·§4.8(1쪽 최소 짜임).

import { mgSpecHeight } from "../reports/business-layout.ts";
import { PAGE_MM } from "../reports/fit.ts";
import { MG_VOLUME_BAND } from "../reports/mg-draft.ts";
import type { FillVolume } from "../reports/mg-fill.ts";
import { MG_LIMITS, type MgLimits } from "../reports/mg-outline.ts";
import type { ReportSectionSpec } from "../reports/section.ts";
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
 * 평가내용별 쪽이 하나도 없거나 쪽 있는 평가내용에 절이 하나도 없으면 null(지금 셈). 한 쪽 높이 = pageMm → spec.mg.pageMm → 판면 높이(evItemVolumeWarnings와 같음)
 */
export function evFillVolume(items: readonly EvItemBudget[], basis: string | null | undefined, pageMm?: number): (spec: ReportSectionSpec) => FillVolume | null {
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
      else room += budget - mm;
    }
    return any ? { target: Math.round(mgSpecHeight(spec) + room), hold } : null;
  };
}
