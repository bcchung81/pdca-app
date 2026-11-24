// 지표 초안 화면 왼쪽 재료 열의 접힘 상태(순수) — 화면 부품(side-fold.tsx)과 시험이 import.
// 첫 그림은 서버와 같게 「auto」(넓이는 CSS 미디어 질의가 정함)로 그리고, 붙은 뒤 저장된 선택이 있으면 그것으로 바꿈 — 하이드레이션 어긋남이 없음.

/** 이 폭(px) 이상이면 기본으로 펼침, 미만이면 접힘 */
export const SIDE_WIDE_PX = 1680;
/** 사용자가 고른 상태를 기억하는 localStorage 열쇠 */
export const SIDE_FOLD_KEY = "pdca_eval_side";

/** auto = 사용자가 아직 고르지 않음(폭으로 정함) */
export type SideFoldMode = "auto" | "open" | "closed";

/** 저장된 값 → 상태(모르는 값·없음은 auto) */
export function readSideFold(stored: string | null | undefined): SideFoldMode {
  return stored === "open" || stored === "closed" ? stored : "auto";
}

/** 지금 펼쳐져 있는지: 고른 값이 있으면 그것, 없으면 폭이 SIDE_WIDE_PX 이상일 때 */
export function sideFoldOpen(mode: SideFoldMode, width: number): boolean {
  return mode === "auto" ? width >= SIDE_WIDE_PX : mode === "open";
}
