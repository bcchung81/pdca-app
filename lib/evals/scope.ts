// 평가구분 자료 파일의 범위(어느 지표 요청에 넣나 — 2026-11-27 XFILE 계약 §3.1, 순수). DB 칸 eval_materials.unit_ids(text[])와 올린 자리 eval_unit_id를 한 값으로 풂.
// 세 값(§2.2): unit_ids null(안 정함) = 지금 뜻 그대로(eval_unit_id null이면 공통, 아니면 그 지표 하나) · {} = 평가구분 공통 · {CE-1,CE-8} = 그 지표들.
// 경계 규칙: DB 행을 요청·다시 세기·화면 재료로 바꾸는 곳은 unitIdFor(scopeOfRow(행), 이 지표)를 파일의 unitId로 넣고 undefined면 뺌 — 그 아래 순수 코드는 「null = 공통, 이 지표 id = 이 지표 파일」 그대로.

import { compareUnitId } from "../cards/view.ts";
import { EVAL_KIND_PREFIX, type EvalKind } from "./kinds.ts";

/** null = 평가구분 공통, 배열 = 그 지표들(1개 이상, compareUnitId 순·중복 없음) */
export type EvScope = readonly string[] | null;

/** 지표 id 목록 → 정렬·중복 없는 새 배열 */
const sorted = (ids: readonly string[]): string[] => [...new Set(ids)].sort(compareUnitId);

/** DB 행 → 범위(§2.2 세 값 풀이) */
export function scopeOfRow(r: { eval_unit_id: string | null; unit_ids?: readonly string[] | null }): EvScope {
  if (r.unit_ids === null || r.unit_ids === undefined) return r.eval_unit_id === null ? null : [r.eval_unit_id];
  return r.unit_ids.length ? sorted(r.unit_ids) : null;
}

/** 이 지표 요청에 들어가는가(공통은 모든 지표) */
export const inScope = (s: EvScope, unitId: string): boolean => s === null || s.includes(unitId);

/** 이 지표 요청 관점의 unitId — 공통 null · 범위 안 unitId · 범위 밖 undefined(요청에 안 넣음) */
export function unitIdFor(s: EvScope, unitId: string): string | null | undefined {
  if (s === null) return null;
  return s.includes(unitId) ? unitId : undefined;
}

/** DB에 쓰는 값: 공통 [] · 지표들 정렬본 */
export const scopeColumn = (s: EvScope): string[] => (s === null ? [] : sorted(s));

/** 올린 자리(eval_unit_id — 저장 폴더): 공통 null · 아니면 첫 지표(compareUnitId 순) */
export const homeOf = (s: EvScope): string | null => (s === null || !s.length ? null : sorted(s)[0]);

/** 사람이 고른 범위 검사(평가구분 접두·활성 지표·중복) → 값 또는 문구. ids null = 평가구분 공통 */
export function checkScope(kind: EvalKind, ids: readonly string[] | null, active: readonly string[]): { ok: true; value: EvScope } | { ok: false; message: string } {
  if (ids === null) return { ok: true, value: null };
  if (!ids.length) return { ok: false, message: "범위에 넣을 지표를 하나 이상 골라 주세요." };
  if (new Set(ids).size !== ids.length) return { ok: false, message: "같은 지표를 두 번 골랐습니다." };
  const prefix = `${EVAL_KIND_PREFIX[kind]}-`;
  const other = ids.filter((id) => !id.startsWith(prefix));
  if (other.length) return { ok: false, message: `이 평가구분(${kind})의 지표가 아닙니다: ${sorted(other).join(", ")}` };
  const off = ids.filter((id) => !active.includes(id));
  if (off.length) return { ok: false, message: `지금 쓰지 않는 지표입니다: ${sorted(off).join(", ")}` };
  return { ok: true, value: sorted(ids) };
}

/** 줄 표지 글: 「공통」·「CE-1」·「지표 3개」(title에 지표 번호·이름) */
export function scopeLabel(s: EvScope, nameOf: (id: string) => string): { text: string; title: string } {
  if (s === null) return { text: "공통", title: "평가구분 공통 (모든 지표)" };
  const ids = sorted(s);
  const line = (id: string) => [id, nameOf(id)].filter(Boolean).join(" ");
  if (ids.length === 1) return { text: ids[0], title: line(ids[0]) };
  return { text: `지표 ${ids.length}개`, title: ids.map(line).join(", ") };
}
