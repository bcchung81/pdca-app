// 사업 조판 「HWPX 내려받기(화면 그대로)」 숨은 사본의 표지 이름과 주소 인자(2026-12-01) — 내려받기 단추(브라우저)·사본·변환 라우트가 같이 쓰는 가벼운 모듈.
// 사본 본문은 business-copy.ts(서버 — 해시에 node:crypto를 씀)

/** 사본 안 바깥 틀 표지 속성(추출기는 이 요소부터 뜸 — 폭 170mm, 안에 새 쪽에서 시작하는 묶음들) */
export const BUSINESS_COPY_FRAME_ATTR = "data-bz-hwpx-frame";

/** 사본·변환이 따르는 화면 주소 인자: 대상사업 머리 지도(?map=1 — 주요사업만), 비고 시작 쪽(?start=N — 경영관리만) */
export interface UnitCopyQuery {
  map: boolean;
  start: number | null;
}

/** 주소 인자 → 사본 인자(화면 page.tsx와 같은 규칙) */
export function unitCopyQuery(mg: boolean, get: (key: string) => string | null): UnitCopyQuery {
  const start = Number(get("start"));
  return { map: !mg && get("map") === "1", start: mg && start > 0 ? start : null };
}

/** 사본 인자 → 주소 꼬리(?map=1 · ?start=N, 없으면 빈 글) */
export function unitCopySearch(q: UnitCopyQuery): string {
  const s = new URLSearchParams();
  if (q.map) s.set("map", "1");
  if (q.start) s.set("start", String(q.start));
  const t = s.toString();
  return t ? `?${t}` : "";
}
