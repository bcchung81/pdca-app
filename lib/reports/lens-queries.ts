import "server-only";

// 경평 초안 「평가 기준·평가위원 관점」 근거 읽기 — 로그인 사용자 권한(공통 지식은 모두 읽음). 고르기 규칙은 lens.ts(순수)
import type { SupabaseClient } from "@supabase/supabase-js";
import { type SelectKeys, loadBundleChunks, loadCardSelection } from "../ai/context.ts";
import type { BundleChunk } from "../knowledge/bundle.ts";
import { bonusDrop } from "../knowledge/bonus-scope.ts";
import { layerOf } from "../knowledge/bundle.ts";
import { buildSearchQuery } from "../knowledge/search-query.ts";
import { selectPurposes } from "../knowledge/select.ts";
import { trackSpecOfUnit } from "../tracks/index.ts";
import { loadScopeKeys } from "../prep/scope-queries.ts";
import { displayKeys } from "../prep/scope.ts";
import type { ScopeRow } from "../prep/types.ts";
import { CRITIQUE_TYPES, LENS_CRITERIA_KEYS, type LensRef, type LensRow, MG_LENS_CRITERIA_KEYS, PEER_GRADES, SURVEY_TYPES, handbookOrder, lensTopic, pickLens } from "./lens.ts";

const COLS = "chunk_key, title, unit_type, text, context_prefix, meta";
const LENS_TYPES: readonly string[] = [...CRITIQUE_TYPES, ...SURVEY_TYPES];

/** 질의 결과 → 조각 행(오류는 빈 목록 — 예전 `data ?? []`와 같음) */
const rowsOf = (q: PromiseLike<{ data: unknown }>): Promise<LensRow[]> => Promise.resolve(q).then((r) => (r.data ?? []) as LensRow[]);

const inflight = new Map<string, Promise<BundleChunk[]>>();

/**
 * 평가단위 트랙의 공통 지식 조각(loadBundleChunks — 캐시 5분) + 같은 트랙을 읽는 중이면 그 읽기를 같이 기다림: 캐시가 빈 새 인스턴스에서
 * 평가 관점·다시 세기(과제별 초안은 둘이 겹쳐 돎)·여러 과제(사업 조판 동시 4장)가 2MB를 따로따로 읽지 않게(2026-12-08 속도 2단계). 값은 loadBundleChunks 그대로
 */
export function trackChunks(supabase: SupabaseClient, evalUnitId: string): Promise<BundleChunk[]> {
  const track = trackSpecOfUnit(evalUnitId);
  const hit = inflight.get(track.id);
  if (hit) return hit;
  const p = loadBundleChunks(supabase, track).finally(() => inflight.delete(track.id));
  inflight.set(track.id, p);
  return p;
}

/**
 * 평가단위(사업·지표) 하나에 공통인 평가 근거 — 카드마다 같아서 여러 장을 볼 때(사업 조판 다시 세기) 한 번만 읽어 loadLens에 넘김.
 * 주요사업: 평가 기준(고정 조각) · 이 사업 '25 「집행」 의견 · 붙임2 사례(B+·B0만 — pickLens가 그 밖 등급은 버림, 2026-12-08 속도 2단계)
 * 경영관리: 지표 편람 조각 · 공통 평가 기준 · '25 평가위원 의견 · 중간보고서 지적
 */
export type LensShared =
  | { kind: "biz"; criteria: LensRow[]; execution: LensRow[]; peers: LensRow[] }
  | { kind: "mg"; handbook: LensRow[]; common: LensRow[]; evaluator: LensRow[]; mid: LensRow[] };

// 질의는 loadLens가 예전에 만들던 순서 그대로(조각 질의 하나씩 — 따로 부를 때도 같은 질의)
const criteriaQ = (s: SupabaseClient) => rowsOf(s.from("knowledge_chunks").select(COLS).in("chunk_key", [...LENS_CRITERIA_KEYS]));
// 평가내용2 = '25 평가보고서의 「집행」 의견(eval25/<사업>/e2)
const executionQ = (s: SupabaseClient, unit: string) => rowsOf(s.from("knowledge_chunks").select(COLS).eq("unit_type", "evaluator_comment").like("chunk_key", `%/eval25/${unit}/e2/%`).order("seq"));
const peersQ = (s: SupabaseClient) => rowsOf(s.from("knowledge_chunks").select(COLS).eq("unit_type", "peer_case").in("meta->>grade", [...PEER_GRADES]).order("seq"));
const handbookQ = (s: SupabaseClient, unit: string) => rowsOf(s.from("knowledge_chunks").select(COLS).like("chunk_key", `%/handbook26/${unit}/%`).order("seq"));
const mgCommonQ = (s: SupabaseClient) => rowsOf(s.from("knowledge_chunks").select(COLS).in("chunk_key", [...MG_LENS_CRITERIA_KEYS]));
const evaluatorQ = (s: SupabaseClient, unit: string) => rowsOf(s.from("knowledge_chunks").select(COLS).eq("unit_type", "evaluator_comment").like("chunk_key", `plan-2607/eval25/${unit}/%`).order("seq"));
const midQ = (s: SupabaseClient, unit: string) => rowsOf(s.from("knowledge_chunks").select(COLS).eq("unit_type", "finding_row").like("chunk_key", `mid25-mg/${unit}/%`).order("seq"));

/** 평가단위 공통 평가 근거 읽기(LensShared) */
export async function loadLensShared(supabase: SupabaseClient, unit: string): Promise<LensShared> {
  if (unit.startsWith("MG-")) {
    const [handbook, common, evaluator, mid] = await Promise.all([handbookQ(supabase, unit), mgCommonQ(supabase), evaluatorQ(supabase, unit), midQ(supabase, unit)]);
    return { kind: "mg", handbook, common, evaluator, mid };
  }
  const [criteria, execution, peers] = await Promise.all([criteriaQ(supabase), executionQ(supabase, unit), peersQ(supabase)]);
  return { kind: "biz", criteria, execution, peers };
}

/** 과제 하나의 대응표 키(auto·confirmed, 순위 순 — loadScopeKeys와 같은 displayKeys): all = 유형 무관, lens = 지적·실사 조각만 */
export interface LensScope {
  all: string[];
  lens: string[];
}

/**
 * 여러 과제의 대응표 키를 한 번에(card_id in — 과제마다 loadScopeKeys 두 번 대신). 대응표의 chunk_key는 knowledge_chunks를 가리키는 외래 키라 조각 유형은 늘 있음.
 * 읽기 오류면 모든 과제가 빈 목록(loadScopeKeys가 오류를 빈 목록으로 두는 것과 같음)
 */
export async function loadLensScopes(supabase: SupabaseClient, cardIds: readonly string[]): Promise<Map<string, LensScope>> {
  const rows: Array<ScopeRow & { chunk: { unit_type: string } | Array<{ unit_type: string }> | null }> = [];
  for (let from = 0; cardIds.length; from += 1000) {
    const { data, error } = await supabase
      .from("card_knowledge_scope")
      .select("card_id, chunk_key, status, method, score, rank, basis, chunk:knowledge_chunks(unit_type)")
      .in("card_id", [...cardIds])
      .in("status", ["auto", "confirmed"])
      .order("card_id")
      .order("chunk_key")
      .range(from, from + 999);
    if (error) return new Map(cardIds.map((id) => [id, { all: [], lens: [] }]));
    rows.push(...((data ?? []) as unknown as typeof rows));
    if ((data ?? []).length < 1000) break;
  }
  const typeOf = (r: (typeof rows)[number]) => (Array.isArray(r.chunk) ? r.chunk[0]?.unit_type : r.chunk?.unit_type);
  return new Map(
    cardIds.map((id) => {
      const own = rows.filter((r) => r.card_id === id);
      return [id, { all: displayKeys(own), lens: displayKeys(own.filter((r) => LENS_TYPES.includes(String(typeOf(r))))) }];
    }),
  );
}

/** 이미 읽은 것(같은 것을 다시 읽지 않음) — shared는 같은 평가단위여야 함 */
export interface LensPre {
  shared?: LensShared;
  /** 약속이면 다른 읽기(검색 등)와 겹쳐 기다림 */
  scope?: LensScope | Promise<LensScope>;
  /** 선별 결과 키(loadSelectKeysFor — 여러 과제를 한 번에 읽은 것, 2026-12-08 속도 3단계 T3). 없으면 선별 방식일 때 과제마다 읽음 */
  select?: SelectKeys | Promise<SelectKeys>;
}

/**
 * 공통 지식 선별 방식(실험, KNOWLEDGE_SELECT에 report)이 이 카드에 선별을 냈으면 고른 조각 중 지적·실사 조각(고른 순서) — 검색 순(searched)을 대신함.
 * 꺼져 있거나 선별이 없으면 null(검색 순 그대로). AI 가점 실사는 공통 지식 묶음과 같은 판정으로 관련 카드에만(bonusDrop — 대응표 키는 유형으로 거르지 않은 전부)
 */
async function selectedLensRows(supabase: SupabaseClient, card: { id: string; evalUnitId: string; data: unknown }, scopeAll?: Promise<string[]>, selectKeys?: SelectKeys | Promise<SelectKeys>): Promise<LensRow[] | null> {
  if (!selectPurposes(process.env.KNOWLEDGE_SELECT).has("report")) return null;
  const chunks = await trackChunks(supabase, card.evalUnitId);
  const [sel, linked] = await Promise.all([loadCardSelection(supabase, card, "report", { chunks, ...(selectKeys ? { selectKeys } : {}) }), scopeAll ?? loadScopeKeys(supabase, card.id)]);
  if (!sel) return null;
  const drop = bonusDrop(chunks, { unit: card.evalUnitId, data: card.data, linked });
  const byKey = new Map(chunks.filter((c) => LENS_TYPES.includes(c.unit_type) && layerOf(c, card.evalUnitId, "report") && !drop(c)).map((c) => [c.chunk_key, c]));
  return sel.keys.flatMap((k) => byKey.get(k) ?? []);
}

/**
 * 카드 1장의 평가 근거: 평가 기준(고정 조각) · 이 카드에 연결된 지적·실사(자동·확정) · 이 사업 '25 평가보고서 「집행」 의견 ·
 * 과제명·계량지표·지적으로 찾은 이 사업의 지적·실사 · 붙임2 사례(적재돼 있을 때). pre = 이미 읽은 평가단위 공통 근거·대응표 키(없으면 여기서 읽음 — 결과는 같음)
 */
export async function loadLens(supabase: SupabaseClient, card: { id: string; evalUnitId: string; data: unknown }, pre: LensPre = {}): Promise<LensRef[]> {
  if (card.evalUnitId.startsWith("MG-")) return loadLensMg(supabase, card, pre);
  const topic = lensTopic(card.data as Record<string, unknown>);
  const q = buildSearchQuery(topic, "any");
  const sh = pre.shared?.kind === "biz" ? pre.shared : null;
  const scope = pre.scope ? Promise.resolve(pre.scope) : null;
  const [criteria, linkedKeys, execution, peers, found, selected] = await Promise.all([
    sh ? sh.criteria : criteriaQ(supabase),
    scope ? scope.then((x) => x.lens) : loadScopeKeys(supabase, card.id, LENS_TYPES),
    sh ? sh.execution : executionQ(supabase, card.evalUnitId),
    sh ? sh.peers : peersQ(supabase),
    q ? supabase.rpc("search_knowledge", { query: q, businesses: [card.evalUnitId], unit_types: [...LENS_TYPES], max_rows: 12 }) : Promise.resolve({ data: [] }),
    selectedLensRows(supabase, card, scope?.then((x) => x.all), pre.select),
  ]);
  const foundKeys = ((found.data as Array<{ chunk_key: string }> | null) ?? []).map((r) => r.chunk_key);
  const extra = [...new Set([...linkedKeys, ...foundKeys])];
  const rows: LensRow[] = extra.length ? (((await supabase.from("knowledge_chunks").select(COLS).in("chunk_key", extra)).data ?? []) as LensRow[]) : [];
  const byKey = (keys: string[]) => keys.flatMap((k) => rows.filter((r) => r.chunk_key === k).slice(0, 1));
  return pickLens({ criteria, linked: byKey(linkedKeys), execution, searched: selected ?? byKey(foundKeys), peers });
}

/**
 * 경영관리 카드의 평가 근거(설계 §4.3): 평가 기준 = 그 지표 '26 편람 조각(handbook26/MG-N/k* — 편람 수정본 hb26r-2611 조각은 옛 조각 바로 앞, handbookOrder) + '25 경영관리 총평 + 보고서 작성 착안사항 ·
 * 지적 = 이 카드에 연결된 것 → 그 지표 '25 평가보고서 평가위원 의견(eval25/MG-N) → 중간보고서 지적(mid25-mg/MG-N) → 검색 · 실사 = 연결 → 검색.
 * 붙임2 경영관리판이 없어 유관기관 사례는 넣지 않음
 */
async function loadLensMg(supabase: SupabaseClient, card: { id: string; evalUnitId: string; data: unknown }, pre: LensPre): Promise<LensRef[]> {
  const unit = card.evalUnitId;
  const q = buildSearchQuery(lensTopic(card.data as Record<string, unknown>), "any");
  const sh = pre.shared?.kind === "mg" ? pre.shared : null;
  const scope = pre.scope ? Promise.resolve(pre.scope) : null;
  const [handbook, common, linkedKeys, evaluator, mid, found, selected] = await Promise.all([
    sh ? sh.handbook : handbookQ(supabase, unit),
    sh ? sh.common : mgCommonQ(supabase),
    scope ? scope.then((x) => x.lens) : loadScopeKeys(supabase, card.id, LENS_TYPES),
    sh ? sh.evaluator : evaluatorQ(supabase, unit),
    sh ? sh.mid : midQ(supabase, unit),
    q ? supabase.rpc("search_knowledge", { query: q, businesses: [unit], unit_types: [...LENS_TYPES], max_rows: 12 }) : Promise.resolve({ data: [] }),
    selectedLensRows(supabase, card, scope?.then((x) => x.all), pre.select),
  ]);
  const foundKeys = ((found.data as Array<{ chunk_key: string }> | null) ?? []).map((r) => r.chunk_key);
  const extra = [...new Set([...linkedKeys, ...foundKeys])];
  const rows: LensRow[] = extra.length ? (((await supabase.from("knowledge_chunks").select(COLS).in("chunk_key", extra)).data ?? []) as LensRow[]) : [];
  const byKey = (keys: string[]) => keys.flatMap((k) => rows.filter((r) => r.chunk_key === k).slice(0, 1));
  const hb = handbookOrder(handbook);
  return pickLens({
    criteria: [...hb, ...common],
    criteriaOrder: [...hb.map((r) => r.chunk_key), ...MG_LENS_CRITERIA_KEYS],
    linked: byKey(linkedKeys),
    execution: [...evaluator, ...mid],
    searched: selected ?? byKey(foundKeys),
    peers: [],
  });
}
