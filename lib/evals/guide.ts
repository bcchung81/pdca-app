// 평가구분 지침 두 자리(평가구분 공통 지침·지표 지침 — DB eval_kind_settings.guide·eval_unit_settings.guide)를 요청 글에 끼우고 판을 남김(순수).
// 지침은 평가담당이 쓴 작성 지시일 뿐 근거가 아닙니다 — 숫자·인용 대조(knownNumbers 등)에 넣지 않습니다. 시스템 프롬프트에도 넣지 않고 요청 글 쪽 절(report-draft-ev/request.md guide.*)에만.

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

export interface EvalGuides {
  /** 평가구분 공통 지침 */
  kindGuide?: string | null;
  /** 지표 지침 */
  indicatorGuide?: string | null;
}

/**
 * 지침 두 자리를 요청 글 절로 — 재료 순서가 ① 평가구분 공통 지침 → ② 공통 파일 → ③ 지표 지침 → ④ 지표 파일이라 따로 돌려줌.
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
