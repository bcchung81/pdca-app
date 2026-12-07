// 경평 초안 목록 화면(/reports·/my/report)이 카드 원장에서 읽는 구역만(순수) — data 통째 대신 JSON 경로로 읽어 같은 자리에 되돌림.
// 읽는 쪽: yearActuals(kpi·do.monthly·outcome.quantitative), crossCardDuplicates(do.monthly·outcome.quantitative), orphanFindings(findings.rows).
// 이 화면들에서 다른 구역을 새로 쓰면 여기에도 더할 것.

export const CARD_PART_COLS = "kpi:data->kpi, monthly:data->do->monthly, quantitative:data->outcome->quantitative, findings:data->findings";

export function cardParts(row: object): Record<string, unknown> {
  const r = row as Record<string, unknown>;
  return { kpi: r.kpi, do: { monthly: r.monthly }, outcome: { quantitative: r.quantitative }, findings: r.findings };
}
