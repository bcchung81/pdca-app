// 경평 초안 한글 내려받기의 주소 두 개(순수) — 카드(uuid 열쇠)는 예전 주소 그대로, 지표(unit:<지표 id>)는 /evals/<id>/….
// components/reports/dom-hwpx-download.tsx가 부르고, 카드 주소가 전과 같음을 시험이 고정합니다.

import { subjectOf } from "../../lib/evals/subject.ts";

/** 숨은 사본(GET)·변환 라우트(POST) 주소 */
export function draftHrefs(uid: string): { copy: string; post: string } {
  const s = subjectOf(uid);
  const base = s?.kind === "unit" ? `/evals/${s.unitId}` : `/reports/cards/${uid}`;
  return { copy: `${base}/html?for=hwpx`, post: `${base}/hwpx` };
}
