// 열람 전용(부서장·기관장) 판정 — 부서 담당자 + 팀 없음 + 활성 + 열람 범위(public.view_scopes) 행이 있는 사람(2026-12-11).
// 열람자는 늘 「부서 화면 보기」(읽기 전용) 모양으로 보고, 데이터 범위는 RLS(읽기 정책)가 정함. 판정식(viewScopeOf 등)은 순수 함수라 시험으로 고정하고,
// DB 조회는 서버 모듈을 부를 때 읽어 시험이 server-only에 걸리지 않게 함(lib/evals/access.ts와 같은 방식).

import { cache } from "react";
import type { AppRole } from "./access.ts";

/** 열람 범위: 전체 팀이거나 고른 팀들 */
export interface ViewScope {
  all: boolean;
  teamIds: number[];
}

/** view_scopes 행 → 열람 범위(team_id null = 전체). 행이 없으면 null */
export function scopeFromRows(rows: ReadonlyArray<{ team_id: number | null }> | null | undefined): ViewScope | null {
  if (!rows?.length) return null;
  const all = rows.some((r) => r.team_id === null);
  return { all, teamIds: all ? [] : [...new Set(rows.map((r) => r.team_id as number))].sort((a, b) => a - b) };
}

/** 열람자 자격(DB 지정 조건과 같음): 활성 부서 담당자이고 팀이 없음 — 이 조건이 아니면 행이 있어도 열람자가 아님 */
export const viewerCandidate = (u: { role: AppRole; active: boolean; team: unknown }) => u.role === "dept_user" && u.active && u.team == null;

export function viewScopeOf(u: { role: AppRole; active: boolean; team: unknown }, rows: ReadonlyArray<{ team_id: number | null }> | null | undefined): ViewScope | null {
  return viewerCandidate(u) ? scopeFromRows(rows) : null;
}

/** 부서 고르기 목록을 열람 범위로 거름(범위가 없거나 전체면 그대로) */
export function scopeTeams<T extends { id: number }>(list: T[], scope: ViewScope | null): T[] {
  return !scope || scope.all ? list : list.filter((t) => scope.teamIds.includes(t.id));
}

/** 서버 액션 입력 검사: { all: boolean, teamIds: 양의 정수 200개까지 } — 아니면 null */
export function parseViewScopeInput(v: unknown): ViewScope | null {
  if (!v || typeof v !== "object") return null;
  const { all, teamIds } = v as { all?: unknown; teamIds?: unknown };
  if (typeof all !== "boolean" || !Array.isArray(teamIds) || teamIds.length > 200 || teamIds.some((t) => !Number.isSafeInteger(t) || (t as number) <= 0)) return null;
  return { all, teamIds: all ? [] : [...new Set(teamIds as number[])].sort((a, b) => a - b) };
}

/** 본인 view_scopes 행(RLS — 본인 행은 읽힘), 요청마다 한 번. 표가 없거나(db:push 전) 오류면 null */
const myRows = cache(async (userId: string): Promise<Array<{ team_id: number | null }> | null> => {
  try {
    const { createClient } = await import("../supabase/server.ts");
    const supabase = await createClient();
    const { data, error } = await supabase.from("view_scopes").select("team_id").eq("user_id", userId);
    if (error) {
      console.error("myViewScope", error.code ?? "", error.message);
      return null;
    }
    return data ?? [];
  } catch (e) {
    console.error("myViewScope", e instanceof Error ? e.message : String(e));
    return null;
  }
});

/** 내 열람 범위 — 열람자가 아니면 null(자격이 없으면 조회하지 않음) */
export async function myViewScope(u: { id: string; role: AppRole; active: boolean; team: unknown }): Promise<ViewScope | null> {
  return viewerCandidate(u) ? viewScopeOf(u, await myRows(u.id)) : null;
}
