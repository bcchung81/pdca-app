// 지금 고른 트랙(머리띠 전환, 쿠키 `pdca_track`)을 서버에서 읽습니다. 권한이 아니라 보기 선택이라 데이터 접근은 늘 RLS가 정함.
// 트랙을 따르는 화면(과제 원장·내 과제·내려받기)은 이 값으로 카드를 거르고, 경영관리가 아직 지원하지 않는 화면은 「준비 중」 안내를 그림(components/shell/track-gate.tsx).
// 부서 담당자가 한 트랙의 과제만 볼 수 있으면(트랙 전환이 숨겨짐) 고른 값과 상관없이 그 트랙(resolveTrack, 2026-11-17).

import { cookies } from "next/headers";
import { cache } from "react";
import { getCurrentUser } from "../auth/dal.ts";
import { EVAL_YEAR, type EvalKind, isEvalKind } from "../evals/kinds.ts";
import { createClient } from "../supabase/server.ts";
import { TRACK_COOKIE, type TrackId, parseTrack, resolveTrack, trackOfUnit } from "./index.ts";
import { type EvalView, cardTrackOf, resolveView, visibleViews } from "./views.ts";

/**
 * 내가 볼 수 있는 활성 카드(RLS) — 앱 머리의 과제 빠른 찾기와 부서 트랙 셈이 같이 씀, 요청마다 한 번(2026-12-07 속도 R5: 같은 카드 행을 두 번 훑지 않음).
 * 읽은 결과를 그대로 돌려주고 받은 행은 고치지 않음
 */
export const activeCards = cache(async () => {
  const supabase = await createClient();
  return supabase.from("cards").select("uid, task_no, title, eval_unit_id, team:teams(name), unit:eval_units(card_group, track)").eq("status", "active");
});

/** 부서 담당자가 볼 수 있는(지정된) 활성 카드의 트랙 — RLS로 셈, 요청마다 한 번. 성과관리팀·관리자는 모든 카드를 보므로(두 트랙) 조회하지 않음 */
const deptTracks = cache(async (): Promise<Set<TrackId>> => {
  const user = await getCurrentUser();
  if (user?.role !== "dept_user") return new Set();
  const { data } = await activeCards();
  return new Set((data ?? []).map((c) => trackOfUnit(c.eval_unit_id)));
});

export async function getTrack(): Promise<TrackId> {
  return resolveTrack((await cookies()).get(TRACK_COOKIE)?.value, await deptTracks());
}

/**
 * 보이는 평가구분(기관장평가·동반성장): 그 해(EVAL_YEAR) 쓰는 지표(eval_unit_settings.active)가 하나 이상 있고 내가 읽을 수 있는 것 — 읽기 권한은 RLS가 거름, 요청마다 한 번.
 * 표가 없거나(db:push 전) 오류면 빈 집합 — 그러면 머리띠·메뉴·화면이 평가구분 작업 전과 같음(lib/tracks/views.ts 불변)
 */
export const visibleEvalKinds = cache(async (): Promise<Set<EvalKind>> => {
  const user = await getCurrentUser();
  if (!user?.active) return new Set();
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("eval_unit_settings").select("unit:eval_units!inner(track)").eq("year", EVAL_YEAR).eq("active", true);
    if (error) {
      console.error("visibleEvalKinds", error.code ?? "", error.message);
      return new Set();
    }
    const kinds = new Set<EvalKind>();
    for (const row of data ?? []) for (const u of [row.unit].flat()) if (isEvalKind(u?.track)) kinds.add(u.track);
    return kinds;
  } catch (e) {
    console.error("visibleEvalKinds", e instanceof Error ? e.message : String(e));
    return new Set();
  }
});

/** 머리띠에서 고른 보기(카드 트랙 2개 + 보이는 평가구분). 보이는 평가구분이 없으면 getTrack()과 같은 값 */
export async function getView(): Promise<EvalView> {
  const user = await getCurrentUser();
  const value = (await cookies()).get(TRACK_COOKIE)?.value;
  // 성과관리팀·관리자가 평가구분이 아닌 값을 골랐으면 두 트랙이 다 보여 답이 쿠키만으로 정해짐 — 평가구분 조회를 기다리지 않음(앱 머리 배지가 한 단계 앞당겨짐)
  if (user && user.role !== "dept_user" && !isEvalKind(value)) return parseTrack(value);
  const [cardTracks, evalKinds] = await Promise.all([user?.role === "dept_user" || !user ? deptTracks() : ("all" as const), visibleEvalKinds()]);
  return resolveView(value, visibleViews({ cardTracks, evalKinds }));
}

/** 카드 트랙 화면이 쓸 트랙 — 평가구분 보기면 null(그 화면은 맨 앞에서 안내·404·거절, lib/tracks/guard-static.test.ts). null이 아니면 getTrack()과 같은 값 */
export async function getCardTrack(): Promise<TrackId | null> {
  return cardTrackOf(await getView());
}
