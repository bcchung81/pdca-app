// 평가구분(기관장평가·동반성장) 화면·쓰기 판정 — 평가담당은 그 평가구분의 모든 지표를 쓰고, 성과관리팀은 보기만, 관리자는 전부(docs/design/evals.md §3).
// 이 평가구분에서는 「윗 역할이 아랫 역할을 모두 봄」의 쓰기 쪽이 성립하지 않으므로 requireAtLeast로 대신하지 않습니다. 최종 판정은 RLS(private.is_eval_manager 등)이고 여기는 화면·서버 액션 앞단.
// 판정식(순수 canReadEval·canManageEval)은 시험으로 고정하고, 서버 함수는 필요한 서버 모듈을 부를 때 읽어 시험이 server-only에 걸리지 않게 함.

import { cache } from "react";
import type { AppRole } from "../auth/access.ts";
import type { CurrentUser } from "../auth/dal.ts";
import { type EvalKind, isEvalKind } from "./kinds.ts";

/** 판정에 쓰는 사용자 요약(역할·팀 지정 여부) */
export interface EvalActor {
  role: AppRole;
  hasTeam: boolean;
}

/**
 * 보기: 그 평가구분이 「보이는 평가구분」에 있고(지표가 있고 RLS가 읽게 함), 부서 담당자는 그 평가구분의 평가담당일 때만.
 * 성과관리팀·관리자는 평가담당이 아니어도 봄
 */
export function canReadEval(actor: EvalActor, assigned: boolean, visible: boolean): boolean {
  if (!visible) return false;
  return actor.role !== "dept_user" || (assigned && actor.hasTeam);
}

/**
 * 쓰기(지침·쪽수·사업명·매칭·자료): 관리자이거나 그 평가구분의 평가담당.
 * 부서 담당자는 팀이 지정돼 있어야 함(DB is_member와 같음 — 성과관리팀은 팀이 없어도 평가담당 행이 살아 있으면 참). 성과관리팀은 평가담당이 아니면 거짓
 */
export function canManageEval(actor: EvalActor, assigned: boolean): boolean {
  if (actor.role === "admin") return true;
  return assigned && (actor.role !== "dept_user" || actor.hasTeam);
}

const actorOf = (u: CurrentUser): EvalActor => ({ role: u.role, hasTeam: u.team !== null });

/**
 * 내가 평가담당인 평가구분(eval_managers — 본인 행은 RLS가 읽게 함). 표가 없거나 오류면 빈 집합.
 * 요청마다 한 번(React cache, 인자는 userId 문자열 — 2026-12-08 속도 T2: 화면 게이트가 보기·쓰기 판정에서 두 번 부름). 렌더 밖(서버 액션)에서는 cache가 그냥 부르므로 예전과 같음(getCurrentUser와 같은 방식)
 */
export const myEvalKinds = cache(async (userId: string): Promise<Set<EvalKind>> => {
  const { createClient } = await import("../supabase/server.ts");
  const supabase = await createClient();
  const { data, error } = await supabase.from("eval_managers").select("kind").eq("user_id", userId);
  if (error) {
    console.error("myEvalKinds", error.code ?? "", error.message);
    return new Set();
  }
  return new Set((data ?? []).map((r) => r.kind).filter(isEvalKind));
});

/** 화면 게이트: 그 평가구분을 볼 수 있으면 사용자, 아니면 null(화면이 안내를 보여 줌). 로그인·사용 중지는 requireUser가 처리 */
export async function requireEvalReader(kind: EvalKind): Promise<CurrentUser | null> {
  if (!isEvalKind(kind)) return null;
  const [{ requireUser }, { visibleEvalKinds }] = await Promise.all([import("../auth/dal.ts"), import("../tracks/current.ts")]);
  const user = await requireUser("/evals");
  // 보이는 평가구분과 평가담당 여부는 서로 기다릴 일이 없어 같이 읽음(속도 T2)
  const [visibleKinds, assignedKinds] = await Promise.all([visibleEvalKinds(), user.role === "dept_user" ? myEvalKinds(user.id) : null]);
  const visible = visibleKinds.has(kind);
  const assigned = assignedKinds?.has(kind) ?? false;
  return canReadEval(actorOf(user), assigned, visible) ? user : null;
}

/** 쓰기 액션 게이트: 쓸 수 있으면 사용자, 아니면 null(바로 거절). 서버 액션은 공개 API처럼 안에서 사용자를 다시 확인 */
export async function requireEvalManager(kind: EvalKind): Promise<CurrentUser | null> {
  if (!isEvalKind(kind)) return null;
  const { requireUser } = await import("../auth/dal.ts");
  const user = await requireUser("/evals");
  if (user.role === "admin") return user;
  const assigned = (await myEvalKinds(user.id)).has(kind);
  return canManageEval(actorOf(user), assigned) ? user : null;
}
