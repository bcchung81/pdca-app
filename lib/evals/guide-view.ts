// 지침 두 자리(지표 작성 지침·평가구분 공통 지침)의 화면 이름·설명 한 줄·글자 수·편집 칸 줄 수(순수 — 클라이언트·서버 부품 모두 import).
// 이름은 프롬프트(resources/prompts/report-draft-ev/request.md guide.*)가 부르는 이름과 같음. 글 자체의 검증·상한은 settings.ts(checkGuide·GUIDE_MAX).

export const UNIT_GUIDE = {
  label: "지표 작성 지침",
  help: "이 지표 보고서를 쓰는 방법 — AI 구성안·집필·분량 보강의 주 작성 지시(근거 아님)",
} as const;

export const KIND_GUIDE = {
  label: "평가구분 공통 지침",
  help: "이 평가구분의 모든 지표에 함께 적용하는 규칙 — 지표 작성 지침에 없는 것만 채움(근거 아님)",
} as const;

/** 글자 수 표시 「지금 n / 상한」(화면 maxLength·서버 checkGuide와 같은 셈 — 문자열 길이) */
export const guideCount = (text: string | null, max: number) => `${(text ?? "").length.toLocaleString("ko-KR")} / ${max.toLocaleString("ko-KR")}자`;

/** 편집 칸 줄 수 어림에서 한 줄에 드는 글자 수(옆 창 폭의 한글 글) */
const CHARS_PER_ROW = 45;
/** 이보다 길면 칸 안에서 스크롤(저장 단추가 너무 멀어지지 않게 — 세로 늘리기는 됨) */
export const GUIDE_ROWS_MAX = 40;

/** 편집 칸 줄 수: 접힌 줄까지 어림한 글 길이에 맞추되 min ~ GUIDE_ROWS_MAX */
export function guideRows(text: string | null, min: number): number {
  const rows = (text ?? "").split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / CHARS_PER_ROW)), 0);
  return Math.min(GUIDE_ROWS_MAX, Math.max(min, rows + 1));
}
