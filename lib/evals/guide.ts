// 평가구분 지침 두 자리(평가구분 공통 지침·지표 지침 — DB eval_kind_settings.guide·eval_unit_settings.guide)를 요청 글에 끼우고 판을 남김(순수).
// 지침은 평가담당이 쓴 작성 지시일 뿐 근거가 아닙니다 — 숫자·인용 대조(knownNumbers 등)에 넣지 않습니다. 시스템 프롬프트에도 넣지 않고 요청 글 쪽 절(report-draft-ev/request.md guide.*)에만.
// 지표 지침(eval_unit_settings.guide)이 그 지표 보고서의 주 작성 지시(지표별 메타프롬프트)이고 평가구분 공통 지침은 지표 지침에 없는 것만 채움(2026-11-25).
// 자리(2026-11-25): 구성안·집필은 재료 뒤·작업 요청 앞(materials.ts evMaterialsPrompt 끝 — 긴 문맥은 지시를 자료 뒤에 둘 때 더 잘 따름. 집필은 바로 다음이 「승인된 구성안」,
// 구성안은 「평가 항목」·「도식 고르기」 다음이 「이번 요청 — 구성안」 — 그 둘은 lib/ai/run.ts callReportOutlineMg가 붙임),
// 분량 채움 보강은 블록 요청 tail 맨 앞(근거 절 뒤·「이번 요청」 바로 앞 — guideFillLead, 경영관리 보강 요청 글은 그대로)

import { createHash } from "node:crypto";
import { dataText } from "../ai/envelope.ts";
import { type PromptSet, fillFrom } from "../prompts/template.ts";

/** 지침 글 정리: 줄바꿈 CRLF → LF, 앞뒤 빈칸 걷음(빈 글이면 지침 없음) */
const clean = (text: string | null | undefined) => String(text ?? "").replace(/\r\n?/g, "\n").trim();

/** 지침 판 — 초안 spec에 남겨 확정 뒤 지침이 바뀌었는지 대조(정리한 글의 sha256 앞 8자). 지침이 비면 빈 글 */
export function guideHash(text: string | null | undefined): string {
  const t = clean(text);
  return t ? createHash("sha256").update(t).digest("hex").slice(0, 8) : "";
}

/** 저장 충돌 판정 — 양식을 불러올 때의 지침 판(base)과 지금 저장된 지침 판이 다르면 그사이 다른 사람이 고친 것(updated_at은 쪽수·사업명 저장도 바꿔 기준으로 못 씀) */
export const guideConflict = (base: string, current: string | null | undefined): boolean => guideHash(current) !== base;

export const GUIDE_CONFLICT_MSG = "그사이 다른 사람이 지침을 고쳤습니다. 쓰던 글을 복사해 둔 뒤 화면을 새로 고쳐 다시 저장해 주세요.";

export interface EvalGuides {
  /** 평가구분 공통 지침 */
  kindGuide?: string | null;
  /** 지표 지침 */
  indicatorGuide?: string | null;
}

/**
 * 지침 두 자리를 요청 글 절로 — 자료 블록 끝(재료 뒤)에 평가구분 공통 지침 → 지표 작성 지침 순서로 붙임(지표 지침이 작업 요청에 가장 가까움).
 * 빈 지침은 null(절을 넣지 않음). 지침 글은 봉투 밖 줄이라 봉투 이름 태그만 무력화(dataText — 다른 글자는 그대로)
 */
export function guideBlocks(p: PromptSet, g: EvalGuides): { kind: string | null; indicator: string | null } {
  const kind = clean(g.kindGuide);
  const indicator = clean(g.indicatorGuide);
  return {
    kind: kind ? fillFrom(p, "request", "guide.kind", { kindGuide: dataText(kind) }) : null,
    indicator: indicator ? fillFrom(p, "request", "guide.indicator", { indicatorGuide: dataText(indicator) }) : null,
  };
}

/**
 * 분량 채움 보강 블록 요청 맨 앞에 붙일 지표 작성 지침 절(report-draft-ev/request.md guide.fill — lib/reports/mg-fill.ts MgFillDeps.lead).
 * 지표 지침만(평가구분 공통 지침은 넣지 않음). 비면 undefined(요청 글 그대로)
 */
export function guideFillLead(p: PromptSet, indicatorGuide: string | null | undefined): string | undefined {
  const t = clean(indicatorGuide);
  return t ? fillFrom(p, "request", "guide.fill", { indicatorGuide: dataText(t) }) : undefined;
}
