// 카드 전용 자료·보고서 추가자료를 올릴 때의 AI 요청 크기 어림·같은 파일 알림(순수 — server-only import 없음, 서버 액션·화면·시험이 같이 씀).
// 평가구분 자료(app/(app)/evals/file-actions.ts sizeCheck)와 같은 규칙: 상한(INPUT_BUDGET 50만)을 넘으면 저장하지 않고 80%부터 알림, 못 세면 막지 않음.
// 실제 요청 조립(카드 103장 × 요청 8종)은 돌리지 않고 「트랙별 고정 몫 + 자료 글(표를 편 글) 합」으로 어림합니다 — 마지막 방어는 요청 때 checkBudget(lib/ai/budget.ts).

import { INPUT_BUDGET } from "../ai/budget.ts";
import { man, pctOf } from "../evals/scope-view.ts";
import { type SizeLevel, sizeLevel } from "../evals/size-rows.ts";
import { flattenHtmlTables } from "../knowledge/rich-text.ts";
import { type TrackId, trackOfUnit } from "../tracks/index.ts";

/**
 * 첨부를 뺀 요청 몫(시스템 프롬프트 + 요청 글 중 자료 글 밖) 최댓값 — 트랙별 고정 상수.
 * 근거(2026-11-27 실측, 운영 DB 읽기·CLI 경로 붙잡기 — AI 호출 없음): 첨부 없이 가장 큰 요청이 주요사업 22.8만(집필)·
 * 경영관리 32.4만(블록 고치기 — 공통 지식 ①②③ 20.1만 + 2025 보고서 숫자 근거 9.6만). 첨부를 다 고른 가장 큰 요청(주요사업1/1-가 집필 29.9만 =
 * 고정 18.8만 + 편 글 11.1만)보다 이 어림(23만 + 11.1만)이 큰 쪽이라 모자라게 세지 않음.
 * 다시 재기: node --env-file=.env.local scripts/eval/ctx-size.ts --root . --out data/evals/ctx/limit/<이름>.json --only cards --cli --pick
 * 경영관리 「주요사업 초안 참고」(rpc mg_biz_*)는 집필 때 고르는 것이라 여기서 세지 않음(넘치면 요청 때 checkBudget이 멈춤)
 */
export const CARD_FIXED_MAX: Record<TrackId, number> = { 주요사업: 230_000, 경영관리: 325_000 };

/** 요청에 들어가는 자료 글 길이 — 요청 때 HTML 표를 줄 글로 펴서 넣으므로(flattenHtmlTables) 편 글로 셈(저장한 parsed_chars보다 짧음) */
export const flatChars = (text: string): number => flattenHtmlTables(text).length;

/**
 * 카드 한 장의 요청 어림 = 트랙 고정 몫(평가단위 id로 — MG-…면 경영관리) + 자료 편 글 합.
 * texts = 그 카드 전용 자료 + 그 카드 보고서(같은 평가단위·팀·연도)의 추가자료 읽은 글 — 경평 초안 화면이 둘 다 전부를 기본으로 고름(draft-prepare.ts)
 */
export const cardRequestSize = (unitId: string, texts: readonly string[]): number => CARD_FIXED_MAX[trackOfUnit(unitId)] + texts.reduce((n, t) => n + flatChars(t), 0);

export interface UploadSize {
  /** 이 파일 말고 지금 자료의 편 글 합 */
  materials: number;
  /** 이 파일의 편 글 */
  file: number;
  /** 이 파일을 넣기 전 어림 */
  before: number;
  /** 넣은 뒤 어림 */
  after: number;
  level: SizeLevel;
  /** 저장하지 않음: 넣은 뒤 상한을 넘고 이 파일로 커짐(평가구분 blockedRows와 같은 규칙) */
  blocked: boolean;
}

/** others = 이 파일 말고 그 카드 요청에 들어가는 자료 글, file = 방금 읽은 이 파일 글 */
export function uploadSize(unitId: string, others: readonly string[], file: string): UploadSize {
  const before = cardRequestSize(unitId, others);
  const add = flatChars(file);
  const after = before + add;
  const level = sizeLevel(after);
  return { materials: before - CARD_FIXED_MAX[trackOfUnit(unitId)], file: add, before, after, level, blocked: level === "over" && after > before };
}

/** 사용자 권한으로 읽은 자료 행(읽은 글·sha256) */
export interface SizeTextRow {
  id: string | number;
  file_name?: string | null;
  sha256?: string | null;
  parsed_text: string | null;
}

/** 셀 글: 읽은 글이 있는 행만(못 읽음·보류는 세지 않음). skip = 방금 올린 행(그 글은 uploadSize의 file로 따로 더함) */
export const textsOf = (rows: readonly SizeTextRow[], skip: string): string[] => rows.flatMap((r) => (r.parsed_text != null && String(r.id) !== skip ? [r.parsed_text] : []));

/** 같은 파일(sha256 같음)인 다른 행의 이름 — sha256을 모르면 없음 */
export const sameFileNames = (rows: readonly SizeTextRow[], sha256: string, skip: string): string[] => (sha256 ? rows.filter((r) => r.sha256 === sha256 && String(r.id) !== skip).map((r) => r.file_name ?? "") : []);

const whose = (taskNos: readonly string[]) => (taskNos.length ? `과제 ${taskNos.join(" · ")}의` : "이 과제의");

/** 저장 거절 문구 — 과제가 여럿이면 수치는 가장 큰 과제 것(s) */
export function sizeOverMessage(s: UploadSize, taskNos: readonly string[] = []): string {
  return `이 파일을 넣으면 ${whose(taskNos)} AI 요청이 상한(${man(INPUT_BUDGET)} 자)을 넘어 저장하지 않았습니다 — 지금 자료 ${man(s.materials)} 자 · 이 파일 ${man(s.file)} 자(요청 어림 ${man(s.after)} 자). 큰 자료를 빼거나 필요한 쪽만 올려 주세요.`;
}

/** 상한의 80%부터 알림(저장은 함) */
export function sizeNearNotice(s: UploadSize, taskNos: readonly string[] = []): string {
  return `저장했습니다 — ${whose(taskNos)} AI 요청 어림이 ${man(s.after)} 자로 상한(${man(INPUT_BUDGET)} 자)의 ${pctOf(s.after / INPUT_BUDGET)}%입니다. 자료를 더 올리면 요청이 멈출 수 있습니다.`;
}

/** 같은 파일 알림(막지 않음) */
export const sameFileNotice = (names: readonly string[]): string | null => (names.length ? `같은 파일이 이미 있습니다: ${names.map((n) => `「${n}」`).join(", ")}` : null);

/** 알림 여러 개를 한 문자열로(없으면 undefined) */
export function joinNotices(list: ReadonlyArray<string | null | undefined>): string | undefined {
  const xs = list.filter((x): x is string => Boolean(x));
  return xs.length ? xs.join(" / ") : undefined;
}
