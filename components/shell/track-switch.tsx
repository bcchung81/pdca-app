"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { isEvalKind } from "../../lib/evals/kinds.ts";
import { TRACK_COOKIE, type TrackId } from "../../lib/tracks/index.ts";
import type { EvalView } from "../../lib/tracks/views.ts";

const ORDER: TrackId[] = ["경영관리", "주요사업"];

/** 고른 보기를 쿠키에 1년 기억 */
function rememberTrack(t: EvalView) {
  document.cookie = `${TRACK_COOKIE}=${encodeURIComponent(t)}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * 머리띠 로고 옆 트랙 전환(경영관리 | 주요사업, 지표가 있는 평가구분이 보이면 + 기관장평가·동반성장 — views). 고른 값은 쿠키에 1년 기억 — 서버 화면이 읽어 목록·집계를 거르고(lib/tracks/current.ts),
 * 경영관리가 아직 지원하지 않는 화면은 「준비 중」을 보임. 화면 선택 세그먼트(GroupSeg, 네이비 사각)와 헷갈리지 않게 둥근 알약·청록 강조.
 * 좁은 폭(md 미만)에서는 앞 두 글자(경영·주요)만 보이고 단추를 키움 — 단추 이름(aria-label)은 늘 전체 이름. 보기가 3개 이상이면 좁은 폭에서는 선택 상자(데스크톱 모양은 그대로)
 * 평가구분을 고르면 지표 초안(/evals)으로, 지표 화면에서 카드 트랙을 고르면 첫 화면(/ — 역할·보기별 첫 화면으로 보냄)으로 이동(2026-11-24 사용자 요청).
 * 이동은 전체 불러오기(location.assign) — 클라이언트 이동은 공유 레이아웃(머리띠·메뉴)을 다시 그리지 않아 바뀐 보기가 머리띠에 안 보임(Next 부분 렌더링)
 */
export function TrackSwitch({ track, views = ORDER }: { track: EvalView; views?: readonly EvalView[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const pick = (t: EvalView) => {
    if (t === track) return;
    rememberTrack(t);
    const onEvals = pathname === "/evals" || pathname.startsWith("/evals/");
    const to = isEvalKind(t) ? (pathname === "/evals" ? null : "/evals") : onEvals ? "/" : null;
    if (to) window.location.assign(to);
    else start(() => router.refresh());
  };
  const many = views.length > 2;
  const group = (
    <div role="group" aria-label="트랙" aria-busy={pending} className={`flex shrink-0 gap-0.5 rounded-full border border-line-strong bg-paper p-0.5${many ? " max-md:hidden" : ""} ${pending ? "opacity-60" : ""}`}>
      {views.map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={t === track}
          aria-label={t}
          onClick={() => pick(t)}
          className={`h-6 cursor-pointer rounded-full px-3 text-xs font-semibold whitespace-nowrap max-md:h-9 max-md:px-2.5 ${t === track ? "bg-link text-white" : "text-muted-2 hover:bg-desk"}`}
        >
          <span className="max-md:hidden">{t}</span>
          <span className="md:hidden">{t.slice(0, 2)}</span>
        </button>
      ))}
    </div>
  );
  if (!many) return group;
  return (
    <>
      {group}
      <select
        aria-label="트랙"
        aria-busy={pending}
        value={track}
        onChange={(e) => pick(e.target.value as EvalView)}
        className={`h-9 shrink-0 cursor-pointer rounded-full border border-line-strong bg-paper px-2.5 text-xs font-semibold text-link md:hidden ${pending ? "opacity-60" : ""}`}
      >
        {views.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </>
  );
}
