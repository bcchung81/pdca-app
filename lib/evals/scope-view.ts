// 평가구분 자료 범위·요청 크기 화면의 순수 도우미(2026-11-27 XFILE X3 — 화면 부품이 쓰고 시험이 직접 import, 입출력 없음).
// lib/evals/estimate.ts는 서버 조립 코드(lib/ai/run.ts)를 런타임에 import하므로 클라이언트 부품은 그 파일의 타입만 가져오고, 줄·막는 지표 판정은 순수 모듈 size-rows.ts를 서버와 같이 씀.

import { INPUT_BUDGET } from "../ai/budget.ts";
import { compareUnitId } from "../cards/view.ts";
import type { EstChange } from "./estimate.ts";
import { type EvalDocType, fileNoteOf, isEvalDocType } from "./files.ts";
import { type EvScope, scopeColumn } from "./scope.ts";
import { type SizeRow, blockedRows } from "./size-rows.ts";

/** 글자 수 표기(1만 이상은 「6.0만」) — 지표 목록 「재료 크기」 칸도 씀 */
export const man = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)}만` : n.toLocaleString("ko-KR"));

/** 올리기·고치기에서 고르는 범위 방식: home = 지금 이 지표만(작업대에서 올릴 때) · pick = 지표 지정 · common = 평가구분 공통 */
export type PickMode = "home" | "pick" | "common";

/** 고른 방식·지표 → 범위. home은 지금 지표 하나, pick은 고른 지표(아무것도 안 골랐으면 빈 배열 — rangeProblem이 먼저 막음), common은 null */
export function scopeOfPick(mode: PickMode, ids: readonly string[], homeId: string | null): EvScope {
  if (mode === "common") return null;
  if (mode === "home") return homeId === null ? null : [homeId];
  return scopeColumn(ids);
}

/** 고른 범위가 올릴 수 없는 모양이면 문구(지표 지정인데 하나도 안 고름) */
export const rangeProblem = (mode: PickMode, ids: readonly string[]): string | null => (mode === "pick" && ids.length === 0 ? "범위에 넣을 지표를 하나 이상 골라 주세요." : null);

/** 같은 범위인가(순서·중복 무시) */
export function sameScope(a: EvScope, b: EvScope): boolean {
  if (a === null || b === null) return a === b;
  return scopeColumn(a).join(",") === scopeColumn(b).join(",");
}

/** 범위를 좁히는 변경인가(지표를 뺌, 공통 → 지표 지정) — 빠진 지표의 저장된 초안에 알림이 뜸 */
export function narrows(before: EvScope, after: EvScope): boolean {
  if (after === null) return false;
  if (before === null) return true;
  return before.some((id) => !after.includes(id));
}

/** 타 기관 사례(⑦)인가 — 구성안에만 들어가는 종류(lib/evals/files.ts 표지 표) */
export const isPeerDoc = (docType: number): boolean => isEvalDocType(docType) && fileNoteOf(docType as EvalDocType, { planSubject: false }) === "peer";

/** 자료 종류 ⑦을 고를 때·목록 표지의 안내 */
export const PEER_NOTE = "타 기관 사례는 구성안을 만들 때만 AI가 읽습니다. 집필·고치기 요청에는 넣지 않습니다(근거 아님).";
export const PEER_TAG_TITLE = "타 기관 사례는 구성안을 만들 때만 AI가 읽습니다(집필·고치기 요청에는 넣지 않음)";
/** 지표 지정 목록 곁글 */
export const PICK_HELP = "같은 파일을 지표마다 따로 올리지 않아도 됩니다 — 쓸 지표만 고르세요.";
/** 평가내용 번호가 붙은 파일은 범위를 넓힐 수 없음(지표마다 번호의 뜻이 다름) */
export const EVAL_NO_LOCK = "평가내용 번호가 붙은 파일은 그 지표 하나 전용입니다 — 평가내용을 「지표 전체」로 바꾼 뒤 범위를 넓힙니다.";
/** 범위에서 지표를 빼는 변경의 알림 */
export const NARROW_NOTE = "뺀 지표의 저장된 초안에는 「집필 뒤 재료가 바뀜」 알림이 뜹니다.";

/** 고치기 전·후 값 중 크기에 닿는 것(범위·자료 종류·「AI에 보내지 않음」) */
export interface EditState {
  scope: EvScope;
  docType: number;
  aiExcluded: boolean;
}

/** 고치기 미리보기에 보낼 가정 변경 — 바뀐 칸만 담고, 크기에 닿는 칸이 하나도 안 바뀌었으면 null(미리보기 없음) */
export function editChange(id: string, before: EditState, after: EditState): EstChange | null {
  const set: { id: string; scope?: EvScope; aiExcluded?: boolean; docType?: number } = { id };
  if (!sameScope(before.scope, after.scope)) set.scope = after.scope;
  if (before.aiExcluded !== after.aiExcluded) set.aiExcluded = after.aiExcluded;
  if (before.docType !== after.docType) set.docType = after.docType;
  return Object.keys(set).length > 1 ? { set } : null;
}

/** 미리보기 줄을 여유가 가장 적은 지표부터(같으면 지표 번호 순) */
export const sortByRoom = (rows: readonly SizeRow[]): SizeRow[] => [...rows].sort((a, b) => b.after - a.after || compareUnitId(a.unitId, b.unitId));

/** 남은 여유 글: 상한 안이면 남은 글자 수, 넘었으면 「n만 넘음」 */
export function roomLabel(after: number): string {
  const room = INPUT_BUDGET - after;
  return room < 0 ? `${man(-room)} 넘음` : man(room);
}

export const pctOf = (ratio: number): number => Math.round(ratio * 100);

/** 막는 줄: 서버 저장 검사(file-actions.ts)와 같은 함수(lib/evals/size-rows.ts blockedRows) */
export const blockedOf = blockedRows;

/** 한 줄: 「CE-1 26.7만 → 177.7만」 */
export const rowLine = (r: SizeRow): string => `${r.label} ${man(r.before)} → ${man(r.after)}`;

/** 막는 줄 하나의 까닭(고치기 미리보기) */
export const blockedLine = (r: SizeRow): string => `${rowLine(r)} — 상한을 넘어 이 지표의 구성안·집필이 멈춥니다`;

/** 저장 거절 문구(올리기·고치기 공통) — 행 label들이 상한을 넘는 지표 */
export function overMessage(rows: readonly SizeRow[], how: "upload" | "edit"): string {
  const head = `이 범위로는 저장할 수 없습니다 — 지표 ${rows.length}개(${rows.map((r) => r.label).join(" · ")})가 요청 입력 상한(${man(INPUT_BUDGET)})을 넘습니다.`;
  return how === "upload" ? `${head} 쓸 지표만 고르거나(지표 지정), 「AI에 보내지 않음」으로 올려 주세요.` : `${head} 쓸 지표만 고르거나, 「AI에 보내지 않음」을 켜 주세요.`;
}

/** 상한의 80%를 넘은(넘지는 않은) 지표 한 줄 — 없으면 null */
export function nearLine(rows: readonly SizeRow[]): string | null {
  const near = rows.filter((r) => r.level === "near");
  return near.length ? `상한의 80%를 넘는 지표: ${near.map((r) => `${r.label}(${pctOf(r.ratio)}%)`).join(" · ")}` : null;
}

/** 이미 상한을 넘은 지표 한 줄(저장을 막는 줄은 제외 — 그건 blockedLine) */
export function alreadyOverLine(rows: readonly SizeRow[]): string | null {
  const over = rows.filter((r) => r.level === "over" && r.after <= r.before);
  return over.length ? `이미 상한을 넘은 지표: ${over.map((r) => r.label).join(" · ")} — 구성안·집필이 지금도 멈춥니다.` : null;
}

/** 올리기 성공 뒤 80% 알림(넘은 것이 없으면 null) */
export function nearNotice(rows: readonly SizeRow[]): string | null {
  const line = nearLine(rows);
  return line ? `저장했습니다 — ${line}` : null;
}
