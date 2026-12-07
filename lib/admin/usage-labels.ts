// AI 사용량 화면과 로그 엑셀(lib/admin/log-export.ts)이 같이 쓰는 라벨(순수): 기능 이름·요청 종류 글·원 환산 상수.
// 화면 문구의 단일 출처 — 고치면 화면과 엑셀이 함께 바뀜.

import { SELECT_MISS_LABEL } from "../ai/progress.ts";
import { splitSelectTag } from "../knowledge/select.ts";
import { usageMode } from "./usage-unit.ts";

/** 1달러 → 원 환산(어림, 표시용 상수) */
export const USD_KRW = 1400;

export const MODE_LABEL: Record<string, string> = {
  improve: "개선 제안",
  review: "점검 대비 리뷰(이전)",
  discover: "실적 발굴",
  reflect: "실적 반영",
  followup: "보완 점검",
  polish: "칸 다듬기(이전)",
  month: "점검월 점검",
  pre: "사전점검",
  "0.5p": "0.5쪽 소항목",
  "1p": "1쪽 소항목",
};
export const FEATURE_LABEL: Record<string, string> = { card_assist: "카드 작성지원", card_comment: "카드 코멘트", card_chat: "카드 작성지원 · 질문", inspection: "월간 점검 AI 초안", report_section: "보고서 과제별 초안", report_outline: "보고서 구성안", report_block: "보고서 블록 고치기", report_fix: "보고서 과제별 초안 · 자동 고치기", report_unit_mg: "보고서 지표 단위 부분 · 문장 채우기", material_describe: "첨부 그림 설명", prep_match: "과제 매칭(백그라운드)" };
/** mode 끝의 선별 표지(lib/knowledge/select.ts selectTag — `+selfill<N>`·`+whole:<사유>`, 2026-11-26)는 떼고 뒤에 글로 붙임 */
export const modeText = (row: { feature: string; mode: string | null }) => {
  // 지표 요청의 앞머리(unit:<지표 id>|)는 「과제」 칸이 지표를 보이므로 뗌
  const r = { feature: row.feature, mode: usageMode(row.mode).mode };
  const { base, note } = splitSelectTag(r.mode ?? "");
  if (!note) return baseModeText(r);
  const tail = "filled" in note ? (note.filled ? ` · 닮은 순 채움 ${note.filled}건` : " · 과제 연결로 채움") : ` · 통째로(${SELECT_MISS_LABEL[note.miss]})`;
  return `${baseModeText({ ...r, mode: base })}${tail}`;
};
/** 코멘트 묶음의 mode는 "edit:2,ask:1"(종류별 개수) */
const baseModeText = (r: { feature: string; mode: string | null }) =>
  r.feature === "card_comment"
    ? `코멘트 ${(r.mode ?? "").replace(/edit:(\d+)/, "수정 $1").replace(/ask:(\d+)/, "질문 $1").replace(",", " · ")}`
    : r.feature === "card_chat"
      ? `질문 ${(r.mode ?? "").replace(/^turn:?/, "") || "1"}번째`
      : r.feature === "report_block"
        ? `블록 ${(r.mode ?? "").startsWith("ask") ? "질문" : "고치기"}`
        : (MODE_LABEL[r.mode ?? ""] ?? r.mode ?? FEATURE_LABEL[r.feature] ?? r.feature);
