// 옛 설정 주소 넘기기(순수 — 2026-11-26 화면 흐름 통합): 설정이 「평가구분」 공통만 남고 지표 하나의 일(지표 설정·과제 매칭)은
// 지표 초안 작업대 옆 창으로 옮겨, 즐겨찾기·문서에 남은 탭 주소를 새 자리로 보냅니다. 입출력 없음(설정 화면·시험이 import).

import { isEvalUnitId } from "../../../../lib/evals/kinds.ts";
import { withReturn } from "../../../../lib/nav/return-to.ts";
import { isCardUid } from "./match-model.ts";

type Params = Readonly<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * 옛 설정 주소 → 새 주소(넘기지 않으면 null — 설정 화면을 그대로 그림).
 * ?tab=unit&open=X → /evals/X?unit=1 · ?tab=match&open=X[&card=U] → /evals/X?match=1[&card=U] · ?tab=unit·?tab=match(지표 없음) → /evals ·
 * ?tab=kind·탭 없음 → null. X는 평가구분 지표 id 꼴일 때만, card는 uuid 꼴일 때만 받고(아니면 지표 없음·card 없음으로 다룸), 안전한 from은 이어 둠
 */
export function legacySettingsTarget(sp: Params): string | null {
  const tab = one(sp.tab);
  if (tab !== "unit" && tab !== "match") return null;
  const open = one(sp.open);
  if (!isEvalUnitId(open)) return "/evals";
  const card = one(sp.card);
  const query = tab === "unit" ? "unit=1" : `match=1${isCardUid(card) ? `&card=${card}` : ""}`;
  return withReturn(`/evals/${encodeURIComponent(open)}?${query}`, one(sp.from) || null);
}
