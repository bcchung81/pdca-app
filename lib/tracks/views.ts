// 머리띠 「보기」(카드 트랙 2개 + 평가구분 2개)를 정하는 순수 함수 — 카드 트랙(TrackId)과 평가구분(EvalKind)은 다른 축이라 TrackId에 값을 더하지 않고 따로 둡니다
// (구현계획 docs/plan/동반성장-비계량-구현계획-2026-11-23.md §3.1). 쿠키는 같은 `pdca_track`(TRACK_COOKIE).
// 불변: 보이는 평가구분이 없으면 resolveView = resolveTrack(지금 동작)이고 머리띠·메뉴·첫 화면도 지금과 같음(views.test.ts가 조합 전수로 못박음).

import { EVAL_KINDS, type EvalKind, isEvalKind } from "../evals/kinds.ts";
import { type TrackId, parseTrack } from "./index.ts";

/** 머리띠 보기 하나: 카드 트랙(경영관리·주요사업) 또는 평가구분(기관장평가·동반성장) */
export type EvalView = TrackId | EvalKind;

/** 머리띠 순서 */
export const VIEW_ORDER: readonly EvalView[] = ["경영관리", "주요사업", ...EVAL_KINDS];

/** 평가구분 보기에서 카드 트랙 일(일괄 쓰기 액션)을 막을 때의 안내 — 조용히 주요사업으로 떨어지지 않게(lib/tracks/guard-static.test.ts) */
export const CARD_TRACK_ONLY_MSG = "이 일은 과제 트랙(경영관리·주요사업)에서 합니다. 머리띠에서 과제 트랙을 고르세요.";

/** 쿠키·입력 글 → 보기(네 값), 모르면 null */
export function parseView(value: string | null | undefined): EvalView | null {
  return VIEW_ORDER.find((v) => v === value) ?? null;
}

/** 카드 트랙 보기인가(과제 원장·점검·경평 초안 같은 카드 화면이 그릴 수 있는 보기) */
export function isCardView(view: EvalView): view is TrackId {
  return !isEvalKind(view);
}

/** 보기 → 카드 트랙(평가구분 보기면 null) */
export function cardTrackOf(view: EvalView): TrackId | null {
  return isCardView(view) ? view : null;
}

/**
 * 이 사용자에게 보이는 보기(VIEW_ORDER 순). cardTracks: 볼 수 있는 카드의 트랙("all" = 성과관리팀·관리자처럼 두 트랙 모두),
 * evalKinds: 그 해 쓰는 지표가 있고 내가 읽을 수 있는 평가구분(lib/tracks/current.ts visibleEvalKinds)
 */
export function visibleViews({ cardTracks, evalKinds }: { cardTracks: ReadonlySet<TrackId> | "all"; evalKinds: ReadonlySet<EvalKind> }): EvalView[] {
  return VIEW_ORDER.filter((v) => (isEvalKind(v) ? evalKinds.has(v) : cardTracks === "all" || cardTracks.has(v)));
}

/**
 * 화면이 실제로 쓸 보기: 고른 값이 보이면 그대로 → 아니면 그 값을 카드 트랙으로 읽은 것(parseTrack)이 보이면 그것 → 아니면 보이는 보기의 첫 값 →
 * 보이는 것이 없으면 parseTrack(값). 평가구분이 안 보이면 lib/tracks/index.ts resolveTrack과 같은 답
 */
export function resolveView(value: string | null | undefined, visible: readonly EvalView[]): EvalView {
  const picked = parseView(value);
  if (picked && visible.includes(picked)) return picked;
  const track = parseTrack(value);
  if (visible.includes(track)) return track;
  return VIEW_ORDER.find((v) => visible.includes(v)) ?? track;
}
