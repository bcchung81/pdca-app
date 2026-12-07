// 추천 후보 — lib/evals/match.ts(결정론 추천 recommendCards)를 화면 모양(Recommendation)으로 옮기는 자리. 글자 유사도로 확정하지 않고 추천만.
// 사업 방식 지표에서 사업명이 빈 슬롯은 평가내용 제목으로 추천(recommendCards가 business null로 돌려줌 — buildSlots의 needsTitle이 표지, 2026-12-07).

import { type EvalLedgerRow, recommendCards } from "../../../../lib/evals/match.ts";
import type { UnitSettingsView } from "../../../../lib/evals/settings.ts";
import type { LedgerRow } from "./data.ts";
import type { Recommendation } from "./match-model.ts";

export function recommendFor(unit: UnitSettingsView, ledgers: readonly LedgerRow[]): Recommendation[] {
  const rows: EvalLedgerRow[] = ledgers.map((l) => ({ id: l.id, uid: l.uid, task_no: l.task_no, title: l.title, team_name: l.team_name, eval_unit_id: l.eval_unit_id ?? "", data: l.data, data_rev: null, updated_at: null }));
  return recommendCards({ unit, ledgers: rows }).flatMap((slot) => slot.candidates.map((c): Recommendation => ({ cardId: c.id, evalNo: slot.evalNo, rank: c.rank, terms: c.words, basis: c.why })));
}
