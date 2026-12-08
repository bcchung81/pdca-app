// 경영관리 '26 작성분량 연계표(순수 상수) — 「(261208) '26년도 경영실적보고서 작성분량_과제카드연계★.xlsx」 1·2번 시트.
// 원본 사본 data/reports/261208/volume-card-link.xlsx(git 밖, sha256 앞 16자 0b49cbad53a2fb42) — 앱은 실행 중 이 파일을 읽지 않고 값만 여기 옮김(금기 1).
// 2026-12-08 사용자 결정: 평가내용 쪽은 이 표 값, 그 평가내용의 기본 카드(mg-items.ts MG_CARD_EVALS — 참고 카드는 넣지 않음)가 똑같이 나눔(mg-page-plan.ts buildMgOutline).
// 평가내용 번호는 앱의 '26 번호(MG-4 재난 = 2, MG-9 일·가정 = 5, MG-14 ③-k = k, MG-11 직무중심 합리적 보수체계 = 1 — 엑셀 빈칸이라 사용자 지시로 3쪽).
// content = 세부평가내용 밖 내용 장(지표관리 방향·지적사항 조치실적·성과분석 및 환류) 쪽 — 혁신가점 12~14는 쪽 없음(0).

/** 지표 하나의 '26 쪽 계획: 총량(= mg-volume.ts MG_VOLUME) = 내용 장 + 평가내용 쪽 합 */
export interface MgPlan26 {
  total: number;
  content: number;
  /** '26 평가내용 번호 → 쪽 */
  evals: Readonly<Record<number, number>>;
}

export const MG_PLAN26: Readonly<Record<string, MgPlan26>> = {
  "MG-1": { total: 15, content: 5, evals: { 1: 6, 2: 4 } },
  "MG-2": { total: 9, content: 2, evals: { 1: 4, 2: 1, 3: 2 } },
  "MG-3": { total: 10, content: 2, evals: { 1: 1, 2: 2, 3: 2, 4: 1, 5: 1, 6: 1 } },
  "MG-4": { total: 11, content: 2, evals: { 1: 4, 2: 5 } },
  "MG-5": { total: 7, content: 2, evals: { 1: 5 } },
  "MG-6": { total: 8, content: 2, evals: { 1: 2, 2: 2, 3: 0.5, 4: 0.5, 5: 0.5, 6: 0.5 } },
  "MG-7": { total: 10, content: 2, evals: { 1: 2.5, 2: 2.5, 3: 2, 4: 1 } },
  "MG-8": { total: 10, content: 2, evals: { 1: 4, 2: 2, 3: 2 } },
  "MG-9": { total: 14, content: 3, evals: { 1: 3, 2: 2, 3: 3, 4: 1, 5: 2 } },
  "MG-10": { total: 9, content: 2, evals: { 1: 3, 2: 2, 3: 2 } },
  "MG-11": { total: 8, content: 2, evals: { 1: 3, 2: 1, 3: 1.5, 4: 0.5 } },
  "MG-12": { total: 6, content: 0, evals: { 1: 6 } },
  "MG-13": { total: 6, content: 0, evals: { 1: 6 } },
  "MG-14": { total: 9, content: 0, evals: { 1: 5, 2: 1, 3: 1, 4: 1, 5: 1 } },
};
