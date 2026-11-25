"use client";

import { Fragment, type ReactNode } from "react";
import type { CardLayout } from "../../lib/hwp/layout.ts";
import { CardEditor } from "../cards/card-editor";
import { PaneResizer, usePaneWidth } from "./pane-resizer";
import { paneWidthStyle } from "./right-pane.ts";

/**
 * 옆 창 나눔 틀: 왼쪽 = 과제원장(원본 배치 그대로, 읽기 전용 — 과제관리카드 편집기의 읽기 모드: 이어 보기·쪽 보기·확대, 끌어 고르는 AI 도구줄은 없음),
 * 오른쪽 = 화면마다 다른 패널(머리 띠 strip + 스크롤 본문). 가운데 구분선으로 오른쪽 폭을 바꾸고 이 브라우저에 storageKey별로 기억.
 * 쓰는 곳: 월간 점검(InspectionSplit — 점검표), 평가구분 과제 매칭(매칭 목록).
 * cardClass·paneClass에 max-md: 클래스를 더해 휴대폰 폭만 바꿀 수 있음(데스크톱 모양은 그대로).
 */
export function CardSplit(props: {
  card: { uid: string; data: unknown; imageUrls: Record<string, string>; layout: CardLayout | null };
  defaultPeriod: string;
  /** 오른쪽 폭을 기억할 열쇠(localStorage) */
  storageKey: string;
  /** 오른쪽 기본 폭 클래스(기억한 폭이 없을 때) */
  paneClass: string;
  cardLabel: string;
  paneLabel: string;
  resizerLabel: string;
  /** 왼쪽 칸에 더할 클래스(휴대폰 폭 숨김 등) */
  cardClass?: string;
  strip: ReactNode;
  children: ReactNode;
}) {
  const { width, setWidth, setLive, dragging, setDragging } = usePaneWidth(props.storageKey);
  return (
    <div className="flex min-h-0 min-w-0 grow">
      <section aria-label={props.cardLabel} className={`flex min-w-0 grow flex-col${props.cardClass ? ` ${props.cardClass}` : ""}`}>
        <CardEditor uid={props.card.uid} initial={props.card.data} imageUrls={props.card.imageUrls} layout={props.card.layout} readOnly preview defaultPeriod={props.defaultPeriod} zoomPaused={dragging} />
      </section>
      <PaneResizer width={width} onWidth={setLive} onDragging={setDragging} onCommit={setWidth} label={props.resizerLabel} />
      <section aria-label={props.paneLabel} className={`flex min-h-0 flex-col border-l border-line bg-paper ${width === null ? props.paneClass : "shrink-0"}`} style={paneWidthStyle(width)}>
        {/* 서버에서 만든 요소(strip)를 형제와 나란히 놓으면 개발 모드에서 「Each child in a list should have a unique key」 경고가 나므로 키 있는 Fragment로 감쌈 */}
        <Fragment key="strip">{props.strip}</Fragment>
        <div className="min-h-0 grow overflow-y-auto">{props.children}</div>
      </section>
    </div>
  );
}
