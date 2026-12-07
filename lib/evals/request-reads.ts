// 평가구분 화면 한 렌더(서버 컴포넌트 요청 하나) 안에서 같은 표를 한 번만 읽기(2026-12-07 속도 P2·P3 — .team/uxr/reports/PERF.md).
// 작업대(/evals/<지표>) 한 렌더가 원장 rpc를 4번(화면·다시 세기·바뀜 알림·재료 크기), 평가구분 설정·지표 설정을 5번씩 읽던 것을 요청마다 한 번으로 줄임.
// React cache는 요청 범위: 렌더 밖(서버 액션·after()·스크립트·시험)에서는 부를 때마다 새 저장소라 예전처럼 매번 읽음 — 저장 직후 다시 읽는 곳이 낡은 값을 받지 않음.
// 열쇠는 글자(평가구분·지표·연도·과제 id)뿐이고 클라이언트는 열쇠에 넣지 않음: 한 요청의 createClient()는 모두 같은 로그인 세션이라 RLS·rpc 결과가 같음
// (서비스 키 클라이언트는 Auth 관리 API에만 쓰고 이 함수를 부르지 않음). 읽은 값({ data, error })을 그대로 돌려주고 오류 처리·거름·모양 풀이는 부르는 쪽이 예전처럼 함 — 받은 행은 고치지 않음.
import type { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";

/** 읽은 결과(supabase 응답의 data·error) */
export interface ReadResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

/** 요청 하나의 저장소(열쇠 → 읽는 중이거나 읽은 결과) */
const requestStore = cache(() => new Map<string, Promise<ReadResult>>());

function once(key: string, load: () => PromiseLike<ReadResult>): Promise<ReadResult> {
  const store = requestStore();
  let hit = store.get(key);
  if (!hit) {
    hit = Promise.resolve(load());
    store.set(key, hit);
  }
  return hit;
}

/** 평가구분 설정 칸(eval_kind_settings — toKindView가 받는 칸 전부, 일부만 쓰는 곳도 이 줄을 같이 씀) */
const KIND_COLS = "guide, page_format, meta, updated_by, updated_at";
/** 지표 설정 칸(eval_unit_settings — toUnitView 칸 + 지적 원문 findings·active + 지표 이름·평가구분) */
const UNIT_COLS = "eval_unit_id, pages, guide, evals, item_notes, findings, meta, sort, active, updated_by, updated_at, unit:eval_units!inner(name, track)";

/** 평가구분 설정 한 줄(없으면 data null) */
export const readKindSettingsRow = (supabase: SupabaseClient, kind: string, year: number): Promise<ReadResult> =>
  once(`kind|${kind}|${year}`, () => supabase.from("eval_kind_settings").select(KIND_COLS).eq("kind", kind).eq("year", year).maybeSingle());

/** 지표 설정 한 줄(쓰지 않는 지표도 — active로 거르지 않음, 없으면 data null) */
export const readUnitSettingsRow = (supabase: SupabaseClient, unitId: string, year: number): Promise<ReadResult> =>
  once(`unit|${unitId}|${year}`, () => supabase.from("eval_unit_settings").select(UNIT_COLS).eq("eval_unit_id", unitId).eq("year", year).maybeSingle());

/** 그 평가구분의 쓰는(active) 지표 설정 전부(순서 없음 — 부르는 쪽이 정렬) */
export const readUnitSettingsRows = (supabase: SupabaseClient, kind: string, year: number): Promise<ReadResult> =>
  once(`units|${kind}|${year}`, () => supabase.from("eval_unit_settings").select(UNIT_COLS).eq("year", year).eq("active", true).eq("unit.track", kind));

/**
 * 과제 원장(rpc eval_card_ledgers — 평가담당·성과관리팀·관리자만 받음, 금기 4: 원장 JSON만). 열쇠는 정렬한 id라 순서·중복이 달라도 같은 묶음이면 한 번.
 * rpc가 행 순서를 스스로 정하므로(group·과제번호) 넘기는 id 순서와 관계없이 결과가 같음
 */
export function readCardLedgers(supabase: SupabaseClient, ids: readonly string[]): Promise<ReadResult> {
  const uniq = [...new Set(ids)];
  return once(`ledgers|${[...uniq].sort().join(",")}`, () => supabase.rpc("eval_card_ledgers", { p_ids: uniq }));
}
