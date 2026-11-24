// 평가구분 판형 JSON(eval_kind_settings.page_format) 읽기와 세 군데 적용 값(순수) — 계획 §4.2, docs/design/evals.md §4.
// ① 개조식 원고 HWPX 덮어쓰기(gongmunOverride) ② 화면 그대로 HWPX 쪽 정의(pageDefOf) ③ 분량 환산(volumeScale).
// 값이 없으면 셋 다 「지금 동작」: ①② undefined(부르는 쪽이 KCA_GONGMUN·REPORT_PAGE_MM을 그대로 씀), ③ 1.
// 엔진 쪽 판면 값(본문 170×255mm·10.6pt·줄 1.52)은 fit.ts·section-css.ts에서 가져오고 숫자를 다시 적지 않습니다.

import { z } from "zod";
import { KCA_GONGMUN } from "../hwpx/kca-profile.ts";
import type { PageMm } from "../reports/dom-hwpx/convert.ts";
import { PAGE_MM } from "../reports/fit.ts";
import { REPORT_STYLE } from "../reports/section-css.ts";

const mm = z.number().nonnegative();
const pos = z.number().positive();

/** 판형 JSON — 모든 칸 선택. 모르는 열쇠는 오류(오타가 조용히 무시되지 않게) */
export const PageFormatSchema = z.strictObject({
  /** 용지(mm). 이름은 표시용 */
  paper: z.strictObject({ name: z.string().optional(), widthMm: pos, heightMm: pos }).optional(),
  /** 여백(mm) — 한글 쪽 설정 그대로(머리말·꼬리말은 따로) */
  margins: z.strictObject({ top: mm.optional(), bottom: mm.optional(), left: mm.optional(), right: mm.optional(), header: mm.optional(), footer: mm.optional() }).optional(),
  /** 본문 글자(pt)·줄간격(%) */
  body: z.strictObject({ pt: pos.optional(), lineSpacingPct: pos.optional() }).optional(),
  /** 참고(※·*) 글자(pt) */
  refPt: pos.optional(),
  /** 분량 환산 보정값(엔진 1쪽 높이에 곱함). 없으면 판형에서 계산 */
  volumeScale: pos.optional(),
  /** 값의 출처 문서·확인일(화면 표시) */
  source: z.string().optional(),
  asOf: z.string().optional(),
});
export type PageFormat = z.infer<typeof PageFormatSchema>;

/** 판형 JSON 읽기 — null·undefined는 빈 판형. 틀린 모양이면 던짐 */
export function readPageFormat(json: unknown): PageFormat {
  if (json === null || json === undefined) return {};
  return PageFormatSchema.parse(json);
}

/** 용지 이름 → 크기(mm). 회신 「판형」 칸이 「A4」로 시작할 때만 씀(reply-xlsx.ts) */
export const PAPER_MM = { A4: { widthMm: 210, heightMm: 297 } } as const;

/** 개조식 원고(draftToKcaHwpx)에 덮을 값 — 키 이름은 KCA_GONGMUN과 같음(refPt만 새 칸: 참고 글자 크기, paper만 새 칸: 용지 — kordoc 옵션에 없어 생성 뒤 쪽 정의를 고침) */
export interface GongmunOverride {
  paper?: { widthMm: number; heightMm: number };
  margins?: { top: number; bottom: number; left: number; right: number };
  bodyPt?: number;
  lineSpacing?: number;
  refPt?: number;
}

const has = (o: object | undefined) => !!o && Object.values(o).some((v) => v !== undefined);

/**
 * 판형 → 개조식 원고 덮어쓰기. 값이 하나도 없으면 undefined(= KCA_GONGMUN 그대로).
 * 여백은 KCA_GONGMUN과 같은 셈: 머리말 배너를 옮기지 않으므로 위 = 위 여백 + 머리말, 아래 = 아래 여백 + 꼬리말(kca-profile.ts 주석).
 * 이 값을 받은 개조식 원고는 쪽 정의의 머리말·꼬리말을 0으로 둬(generate.ts withoutHeaderFooter — kordoc이 넣는 12.7mm를 또 더하지 않음) 본문 시작 = 위 여백 + 머리말.
 * 판형에 없는 변은 KCA_GONGMUN 값을 씀(kordoc 옵션은 네 변을 다 받음).
 * 용지(paper)는 kordoc 옵션에 칸이 없어(늘 A4) 생성 뒤 쪽 정의의 폭·높이를 고침(generate.ts — 2026-11-24 표본: 216×303 판형이 A4로 나왔음). gongmunBodyMm과 같은 용지
 */
export function gongmunOverride(fmt: PageFormat): GongmunOverride | undefined {
  const out: GongmunOverride = {};
  if (fmt.paper) out.paper = { widthMm: fmt.paper.widthMm, heightMm: fmt.paper.heightMm };
  const m = fmt.margins;
  if (m && [m.top, m.bottom, m.left, m.right].some((v) => v !== undefined)) {
    const k = KCA_GONGMUN.margins;
    out.margins = {
      top: m.top !== undefined ? m.top + (m.header ?? 0) : k.top,
      bottom: m.bottom !== undefined ? m.bottom + (m.footer ?? 0) : k.bottom,
      left: m.left ?? k.left,
      right: m.right ?? k.right,
    };
  }
  if (fmt.body?.pt !== undefined) out.bodyPt = fmt.body.pt;
  if (fmt.body?.lineSpacingPct !== undefined) out.lineSpacing = fmt.body.lineSpacingPct;
  if (fmt.refPt !== undefined) out.refPt = fmt.refPt;
  return has(out) ? out : undefined;
}

/**
 * 판형 → 화면 그대로 HWPX 쪽 정의(mm). 용지와 네 변 여백이 다 있을 때만(머리말·꼬리말·제본은 없으면 0).
 * 하나라도 없으면 undefined — 부르는 쪽이 REPORT_PAGE_MM(화면 판면과 맞는 용지)을 그대로 씀
 */
export function pageDefOf(fmt: PageFormat): PageMm | undefined {
  const p = fmt.paper;
  const m = fmt.margins;
  if (!p || !m || m.top === undefined || m.bottom === undefined || m.left === undefined || m.right === undefined) return undefined;
  return { width: p.widthMm, height: p.heightMm, inside: m.left, outside: m.right, top: m.top, bottom: m.bottom, header: m.header ?? 0, footer: m.footer ?? 0, gutter: 0 };
}

/**
 * 개조식 원고 한 쪽의 본문 크기(mm) = 용지 − 위·아래·좌우 여백(gongmunOverride와 같은 셈 — 머리말·꼬리말 몫 포함, 생성 HWPX의 머리말·꼬리말은 0).
 * 판형에 없는 값은 개조식 원고가 실제로 쓰는 값: 용지 A4(kordoc 보고서 양식 — 계획 §4.2), 여백은 KCA_GONGMUN. volumeScale과 생성 HWPX 왕복 시험이 같은 값을 씀
 */
export function gongmunBodyMm(fmt: PageFormat): { width: number; height: number } {
  const paper = fmt.paper ?? PAPER_MM.A4;
  const mg = gongmunOverride(fmt)?.margins ?? KCA_GONGMUN.margins;
  return { width: paper.widthMm - mg.left - mg.right, height: paper.heightMm - mg.top - mg.bottom };
}

/** 한 쪽에 들어가는 글의 양(상대값) = 줄 수 × 한 줄 글자 수 ∝ (높이 ÷ 줄 높이) × (폭 ÷ 글자 크기) */
const capacity = (heightMm: number, widthMm: number, pt: number, lineMul: number) => (heightMm / (pt * lineMul)) * (widthMm / pt);

/**
 * 분량 환산: 판형 1쪽에 드는 글 ÷ 엔진(화면 양식) 1쪽에 드는 글. 할당 쪽 × 이 값 = 엔진 쪽.
 * 명시값(volumeScale)이 앞섬. 판형 칸(용지·여백·본문)이 하나도 없으면 1.
 * 판형에 없는 값은 개조식 원고가 실제로 쓰는 값으로 채움: 본문 크기는 gongmunBodyMm(생성 HWPX 본문과 같음), 본문 pt·줄간격은 KCA_GONGMUN(gongmunOverride와 같은 셈).
 * 소수 셋째 자리에서 반올림(같은 판형이면 늘 같은 값)
 */
export function volumeScale(fmt: PageFormat): number {
  if (fmt.volumeScale !== undefined) return fmt.volumeScale;
  if (!fmt.paper && !has(fmt.margins) && !has(fmt.body)) return 1;
  const o = gongmunOverride(fmt);
  const body = gongmunBodyMm(fmt);
  const pt = o?.bodyPt ?? KCA_GONGMUN.bodyPt;
  const ls = (o?.lineSpacing ?? KCA_GONGMUN.lineSpacing) / 100;
  const page = capacity(body.height, body.width, pt, ls);
  const engine = capacity(PAGE_MM.height, PAGE_MM.width, REPORT_STYLE.pt.body, REPORT_STYLE.lineHeight);
  return Math.round((page / engine) * 1000) / 1000;
}
