// 점검 목록용 가벼운 읽기(순수) — 목록이 쓰는 셈(충족 수·보완 건수·집중보완: tally·needsCount)은 행의 판단만 봄.
// 점검표 전체(result) 대신 판단 칸만 JSON 경로로 읽어 readResult가 읽는 모양으로 되돌림. 판단 밖의 칸(총평·보완방안·근거…)은 비므로 옆 창·내보내기는 result 전체를 읽을 것.

import { TABLE_KEYS, formTablesOf } from "./model.ts";

/** PostgREST select 조각: result->>form + 표마다 행 판단(두 양식의 행 수가 같음 — slim.test.ts) */
export const JUDGMENT_COLS = [
  "form:result->>form",
  ...TABLE_KEYS.flatMap((k) => formTablesOf()[k].rows.map((_, i) => `${k}${i}:result->${k}->${i}->>judgment`)),
].join(", ");

/** JUDGMENT_COLS로 읽은 행 → readResult에 넣는 점검표(판단만) */
export function judgmentResult(row: object): unknown {
  const r = row as Record<string, unknown>;
  return {
    form: r.form,
    ...Object.fromEntries(TABLE_KEYS.map((k) => [k, formTablesOf()[k].rows.map((_, i) => ({ judgment: r[`${k}${i}`] }))])),
  };
}
