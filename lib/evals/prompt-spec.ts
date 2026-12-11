// 평가구분 지표 초안(기관장평가·동반성장) 프롬프트 폴더의 절 명세 — 경영관리 명세를 펼쳐 받고 평가구분 절을 더함.
// 폴더: resources/prompts/report-outline-ev·report-draft-ev·report-block-ev(평가구분 공용, 일반 문구만). 경영관리 엔진(mg-*.ts)이 같은 절을 같은 값으로 채우므로
// 경영관리 절은 하나도 빼지 않고, 평가구분 절은 지표 재료를 조립하는 코드(lib/evals/*)가 씁니다. mg-*.ts는 고치지 않습니다.

import { BLOCK_EDIT_MG_PROMPT_SPEC } from "../reports/block-edit.ts";
import { MG_DRAFT_PROMPT_SPEC } from "../reports/mg-draft.ts";
import { MG_OUTLINE_PROMPT_SPEC } from "../reports/mg-outline.ts";
import type { PromptSpec } from "../prompts/template.ts";

/**
 * 평가구분 요청 절(report-draft-ev/request.md — 구성안·집필이 함께 쓰는 자료 블록):
 * 지침 두 자리(비면 코드가 절을 안 넣음 — guide.ts, 재료 뒤·작업 요청 앞)와 분량 채움 보강 앞의 지표 작성 지침(guide.fill) · 재료 묶음 머리(평가구분 공통 파일·지표 파일·확정 매칭 과제 원장) ·
 * 자료 표지(files.item의 relation 자리에 넣는 글 — 기준 문서·계획·평가 대상 계획·전년 보고서·전년 평가 결과·타 기관 사례·참고(근거를 끈 ①④⑥),
 * 집필 자료 블록의 타 기관 사례는 본문 없이 files.note.peer.draft — lib/evals/materials.ts stage draft, 2026-11-27) ·
 * 요청 때 절 나누기 표지(다른 지표 절을 뺀 파일 files.trimmed · 평가내용 몫으로 나눈 파일 files.item.part·files.part.* — lib/evals/file-sections.ts) ·
 * 평가내용 묶음 머리(번호 0 = 지표 공통, 재료 없는 평가내용) · 지표 방식(사업 방식 itemMode = project, 계획 평가 planSubject) · 평가내용별 쪽 목표·1쪽 이하 최소 짜임
 */
export const EV_REQUEST_SECTIONS = [
  "guide.kind",
  "guide.indicator",
  "guide.fill",
  "close.themes",
  "close.themes.rest",
  "files.common.head",
  "files.unit.head",
  "ledgers.head",
  "files.note.standard",
  "files.note.plan",
  "files.note.planSubject",
  "files.note.prior",
  "files.note.review",
  "files.note.peer",
  "files.note.peer.draft",
  "files.note.reference",
  "files.trimmed",
  "files.item.part",
  "files.part.item",
  "files.part.rest",
  "items.group",
  "items.group.common",
  "items.group.shared",
  "items.group.none",
  "mode.project",
  "mode.planSubject",
  "volume.items",
  "volume.items.loose",
  "volume.limit.rule",
  "volume.limit.loose",
  "volume.item",
  "volume.min",
] as const;
export type EvRequestKey = (typeof EV_REQUEST_SECTIONS)[number];

/** 평가구분 구성안 전용 절(report-outline-ev/request.md — mg-draft.ts mgVolumePrompt가 이 묶음일 때만 씀, 2026-12-11 EA#2·EC#8): 쪽 근거(규정·그 밖)·평가내용별 쪽과 블록 수 감 */
export const EV_OUTLINE_SECTIONS = ["volume.limit.rule", "volume.limit.loose", "volume.items.rule", "volume.items.loose", "volume.item"] as const;
/** 구성안(report-outline-ev) — 경영관리 구성안과 같은 절 + 평가구분 분량 절(자료 블록은 집필 묶음 report-draft-ev가 줌) */
export const EV_OUTLINE_PROMPT_SPEC: PromptSpec = { ...MG_OUTLINE_PROMPT_SPEC, request: [...MG_OUTLINE_PROMPT_SPEC.request, ...EV_OUTLINE_SECTIONS] };
/** 집필(report-draft-ev) — 경영관리 집필 절 + 평가구분 요청 절 */
export const EV_DRAFT_PROMPT_SPEC: PromptSpec = { ...MG_DRAFT_PROMPT_SPEC, request: [...MG_DRAFT_PROMPT_SPEC.request, ...EV_REQUEST_SECTIONS] };
/** 블록 고치기(report-block-ev) — 경영관리 블록 고치기와 같은 절(분량 채움 보강 fill.* 포함) */
export const EV_BLOCK_PROMPT_SPEC: PromptSpec = { ...BLOCK_EDIT_MG_PROMPT_SPEC };
