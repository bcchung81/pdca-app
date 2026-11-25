"use client";

import type { ReactNode } from "react";
import type { CardLayout } from "../../lib/hwp/layout.ts";
import { CardSplit } from "../workspace/card-split";

/** 점검표 쪽 기본 폭(점검표 표가 5열이라 과제관리카드 작업 공간 오른쪽 패널보다 넓게) — 구분선으로 바꾸면 이 브라우저에 기억 */
const INSPECT_PANE = "w-[clamp(520px,48vw,860px)] shrink-0";

/**
 * 월간 점검 옆 창(2026-09-28 사용자 요구 「과제관리카드를 누르면 과제 원문도 왼쪽에 같이」): 왼쪽 = 확정 카드(원장) 원문(원본 배치 그대로, 읽기 전용 —
 * 과제관리카드 편집기의 읽기 모드: 이어 보기·쪽 보기·확대, 끌어 고르는 AI 도구줄은 없음), 오른쪽 = 점검표(상태 띠 + 점검표 편집기). 가운데 구분선으로 폭을 바꿈.
 * 월간 점검의 근거가 확정 카드이므로 작성본이 아니라 원장을 보여 줌. 카드를 고치려면 머리의 「원장에서 고치기」(카드 전체 페이지).
 * 나눔 틀은 공용 CardSplit(평가구분 과제 매칭도 씀)
 */
export function InspectionSplit(props: { card: { uid: string; data: unknown; imageUrls: Record<string, string>; layout: CardLayout | null }; defaultPeriod: string; strip: ReactNode; children: ReactNode }) {
  return (
    <CardSplit card={props.card} defaultPeriod={props.defaultPeriod} storageKey="inspect-pane-w" paneClass={INSPECT_PANE} cardLabel="과제 원문" paneLabel="점검표" resizerLabel="점검표 폭 조절" strip={props.strip}>
      {props.children}
    </CardSplit>
  );
}
