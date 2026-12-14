import { Tag } from "../ui/kit";

/**
 * 경평 초안 「최종본」 표시(2026-12-14 — docs/plan/경평초안-최종본-설계.md D7): 한글에서 다듬어 올린 활성 최종본이 있는 과제.
 * 초안 상태 값(DraftState)은 바꾸지 않고 이 칩만 덧붙임 — 과제별 초안 도구줄·부서 경평 초안 표·보고서 검토·과제별 초안 목록 공용
 */
export function FinalTag({ pending, title }: { /** 최종본 글에 남은 【확인: …】 수(알면) */ pending?: number; title?: string }) {
  return (
    <Tag tone="navy" title={title ?? `한글에서 다듬어 올린 최종본 — 시스템 점검(없는 숫자·판면) 제외${pending ? ` · 남은 【확인】 ${pending}` : ""}`}>
      최종본
    </Tag>
  );
}
