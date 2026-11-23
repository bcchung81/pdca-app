// 주체 열쇠(창 사이 계약 — docs/design/evals.md §2, 구현계획 §6.3): 경평 초안 서버 액션·AI 작업이 받는 첫 인자 하나로 카드와 지표를 함께 받음.
// 카드 = cards.uid(uuid) 그대로, 지표 = 「unit:<지표 id>」(예 unit:SG-3). cards.uid가 uuid라 두 꼴이 겹치지 않음(core.sql cards.uid).
// AI 작업 행(ai_requests)은 DB를 바꾸지 않고 지표를 card_id null + mode 앞머리 「unit:<지표 id>|」로 남김(DB가 mode를 60자에서 자름 — 앞머리는 남음).

import { type EvalKind, evalKindOfUnit, isEvalUnitId } from "./kinds.ts";

/** 풀린 주체 — 카드(uid) 또는 평가구분 지표 */
export type Subject = { kind: "card"; uid: string } | { kind: "unit"; unitId: string; evalKind: EvalKind };

/** 지표 열쇠·mode 앞머리 */
export const UNIT_KEY_PREFIX = "unit:";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** mode 앞머리(「unit:SG-3|…」)에서 지표 id — EVAL_UNIT_ID(kinds.ts)와 같은 꼴 */
const UNIT_MODE = /^unit:((?:CE|SG)-[0-9]+)\|/;

/** 열쇠 → 주체. uuid 꼴이면 카드, 「unit:」 + 평가구분 지표 id면 지표, 그 밖(빈 글·다른 꼴·글이 아닌 값)은 null */
export function subjectOf(key: unknown): Subject | null {
  if (typeof key !== "string") return null;
  if (UUID.test(key)) return { kind: "card", uid: key };
  if (!key.startsWith(UNIT_KEY_PREFIX)) return null;
  const unitId = key.slice(UNIT_KEY_PREFIX.length);
  const evalKind = evalKindOfUnit(unitId);
  return evalKind ? { kind: "unit", unitId, evalKind } : null;
}

/** 지표 id → 주체 열쇠(「unit:SG-3」) */
export function unitKey(unitId: string): string {
  return `${UNIT_KEY_PREFIX}${unitId}`;
}

/** 지표 작업의 호출 기록 mode(「unit:SG-3|<rest>」). rest가 길면 DB가 60자에서 자름 — 앞머리는 남음 */
export function unitMode(unitId: string, rest = ""): string {
  return `${unitKey(unitId)}|${rest}`;
}

/** 이 지표 작업 행을 찾는 like 꼴(「unit:SG-3|%」) — 지표 id는 평가구분 꼴만(LIKE 특수 글자 _·%가 없음) */
export function unitModePattern(unitId: string): string {
  if (!isEvalUnitId(unitId)) throw new Error("평가구분 지표 id가 아님");
  return unitMode(unitId, "%");
}

/** 호출 기록 mode → 지표 id(앞머리가 없거나 꼴이 다르면 null) */
export function unitOfMode(mode: string | null | undefined): string | null {
  if (typeof mode !== "string") return null;
  return UNIT_MODE.exec(mode)?.[1] ?? null;
}
