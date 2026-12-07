// 카드 옆 창·카드 전체 페이지 머리의 「경평 초안」 바로가기 주소(순수, 2026-12-07 사용자 화면 검토 P1).
// 부서 화면 보기(?team=)에서 열린 카드면 과제별 초안에도 team을 이어 붙여 읽기 전용으로 열리게 함 —
// 부서 경평 초안 목록 행 링크(app/(app)/my/report/page.tsx draftHref)와 같은 꼴: /reports/cards/<uid>?team=<id>&from=<돌아갈 곳>

import { withReturn } from "../nav/return-to.ts";

/** 과제별 초안 주소 — team이 있으면 ?team=을 잇고, here(지금 화면 주소)를 돌아갈 곳으로 넘김 */
export function cardReportHref(uid: string, here: string, team: string | null | undefined): string {
  return withReturn(`/reports/cards/${uid}${team ? `?team=${encodeURIComponent(team)}` : ""}`, here);
}
