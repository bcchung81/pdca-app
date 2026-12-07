// AI 사용량 화면의 지표 요청 풀이(순수). 지표 작업 행은 card_id가 null이고 mode 앞머리가 「unit:<지표 id>|」(lib/evals/subject.ts).

import { unitMode, unitOfMode } from "../evals/subject.ts";

/** 호출 기록 mode → 지표 id와 앞머리를 뗀 나머지. 지표 요청이 아니면 unitId null + mode 그대로, 나머지가 비면 mode null(기능 이름이 보이게) */
export function usageMode(mode: string | null): { unitId: string | null; mode: string | null } {
  const unitId = unitOfMode(mode);
  if (!unitId) return { unitId: null, mode };
  return { unitId, mode: (mode as string).slice(unitMode(unitId).length) || null };
}
