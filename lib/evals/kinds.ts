// 평가구분(기관장평가·동반성장) 계약 — 창 사이 약속(docs/design/evals.md §2, 구현계획 docs/plan/동반성장-비계량-구현계획-2026-11-23.md §6.3).
// 평가구분은 카드 트랙(TrackId — 주요사업·경영관리)과 다른 축입니다: 카드가 없고 지표(`eval_units.id` = CE-n·SG-n)마다 초안을 씀.
// 이름을 바꾸면 다른 창의 import가 깨지므로 바꾸지 않습니다(바꾸려면 멈추고 보고).

/** 평가구분 두 값(`eval_units.track`의 새 값과 같은 글) */
export const EVAL_KINDS = ["기관장평가", "동반성장"] as const;
export type EvalKind = (typeof EVAL_KINDS)[number];

/** 지금 쓰는 평가 연도(설정·지표 행의 `year`) */
export const EVAL_YEAR = 2026;

/** 지표 id 앞머리(CE-n·SG-n) */
export const EVAL_KIND_PREFIX: Record<EvalKind, "CE" | "SG"> = { 기관장평가: "CE", 동반성장: "SG" };

/** 저장 경로·주소에 쓰는 영문 이름(저장소 키에 한글 금지) */
export const EVAL_KIND_SLUG: Record<EvalKind, "ce" | "sg"> = { 기관장평가: "ce", 동반성장: "sg" };

/** 평가구분 지표 id 모양 — DB check와 같은 식 */
export const EVAL_UNIT_ID = /^(CE|SG)-[0-9]+$/;

export function isEvalKind(v: unknown): v is EvalKind {
  return typeof v === "string" && (EVAL_KINDS as readonly string[]).includes(v);
}

export function isEvalUnitId(id: unknown): id is string {
  return typeof id === "string" && EVAL_UNIT_ID.test(id);
}

/** 지표 id → 평가구분(CE-n 기관장평가 · SG-n 동반성장), 평가구분 지표가 아니면 null */
export function evalKindOfUnit(id: string | null | undefined): EvalKind | null {
  if (!isEvalUnitId(id)) return null;
  const prefix = id.slice(0, 2);
  return EVAL_KINDS.find((k) => EVAL_KIND_PREFIX[k] === prefix) ?? null;
}
