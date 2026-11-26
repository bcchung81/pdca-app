// 지표 초안 비교의 결정론 지표 — 순수, 2026-11-26 XMEAS(CLI 비교 실행기 ctx-run.ts·지표 심사 묶음 ctx-judge-unit.ts 공용).
// 입력은 저장소의 지표 초안 행(eval_unit_drafts 모양)과 실행기가 앱 함수로 잰 높이 어림(쪽)·CLI 호출 기록. 앱 경고 앞머리(lib/reports/warning-levels.ts WARNING_HEADS)로 셈:
//  「다른 사업의 숫자」(다른 평가내용 숫자)·「계획 수치 완료형」(+ 원장 목표 완료형도 같은 앞머리) — 경고 한 줄의 「 / 」로 나뉜 보기 수, 「없는 숫자」 = unknown_numbers 수,
//  인용 원문 확인율 = 구성안 재료(outline.materials)의 found 비율, 「자료 필요」 평가내용 = 지표 설정 평가내용 중 초안 절(spec.mg.parts)이 없는 것, 배정 대비 분량 = 어림 ÷ 배정 쪽.

export interface UnitDraftRow {
  spec?: { blocks?: unknown[]; mg?: { parts?: Array<{ evalNo: number }> } } | null;
  warnings?: string[] | null;
  unknown_numbers?: string[] | null;
  outline?: { materials?: Array<{ found?: boolean }> } | null;
  outline_warnings?: string[] | null;
}
export interface UnitMetrics {
  unknown: number;
  otherItem: number;
  planDone: number;
  quotes: { found: number; total: number; rate: number | null };
  needItems: number[];
  volume: { assigned: number | null; est: number | null; ratio: number | null; offBand: number[] };
  confirmMarks: number;
  input: { calls: number; chars: number; first: number | null; errors: number };
}

/** 경고 한 줄에 든 보기 수(「앞머리: a / b / c — 꼬리」) — 그 앞머리 경고가 없으면 0 */
export function warningHits(warnings: readonly string[], head: string): number {
  let n = 0;
  for (const w of warnings) {
    if (!w.startsWith(`${head}:`)) continue;
    const body = w.slice(head.length + 1).split(" — ")[0];
    const more = /외 (\d+)/.exec(body);
    n += body.split(" / ").filter((x) => x.trim()).length + (more ? Number(more[1]) : 0);
  }
  return n;
}

/** 배정 대비 ±band 밖 평가내용 번호 */
export function offBand(items: ReadonlyArray<{ no: number; pages?: number | null; est: number | null }>, band = 0.25): number[] {
  return items.filter((i) => i.est !== null && i.pages && Math.abs(i.est / i.pages - 1) > band).map((i) => i.no);
}

export function unitMetrics(
  row: UnitDraftRow | null,
  o: {
    evals: ReadonlyArray<{ no: number }>;
    assigned: number | null;
    est: number | null;
    items: ReadonlyArray<{ no: number; pages?: number | null; est: number | null }>;
    cli: ReadonlyArray<{ chars: number; error?: string }>;
  },
): UnitMetrics {
  const warnings = row?.warnings ?? [];
  const mats = row?.outline?.materials ?? [];
  const found = mats.filter((m) => m.found).length;
  const parts = row?.spec?.mg?.parts ?? [];
  return {
    unknown: (row?.unknown_numbers ?? []).length,
    otherItem: warningHits(warnings, "다른 사업의 숫자"),
    planDone: warningHits(warnings, "계획 수치 완료형"),
    quotes: { found, total: mats.length, rate: mats.length ? Math.round((found / mats.length) * 1000) / 1000 : null },
    needItems: o.evals.filter((e) => !parts.some((p) => p.evalNo === e.no)).map((e) => e.no),
    volume: { assigned: o.assigned, est: o.est, ratio: o.est !== null && o.assigned ? Math.round((o.est / o.assigned) * 100) / 100 : null, offBand: offBand(o.items) },
    confirmMarks: (JSON.stringify(row?.spec?.blocks ?? []).match(/【확인:/g) ?? []).length,
    input: { calls: o.cli.length, chars: o.cli.reduce((n, c) => n + c.chars, 0), first: o.cli[0]?.chars ?? null, errors: o.cli.filter((c) => c.error).length },
  };
}
