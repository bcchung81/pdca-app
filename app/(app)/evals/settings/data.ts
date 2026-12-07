// 설정 화면(자료 파일·과제 매칭 탭)이 읽는 것 — 사용자 권한(RLS)으로 읽고, 원장은 rpc eval_card_ledgers로만(평가담당은 다른 부서 과제를 직접 못 읽음).
// 원장 전문은 화면에 그리지 않고 과제번호·제목·부서·글자 수만 뽑아 씀(금기 4 — 카드 전용 자료·경평 초안은 읽지 않음).
// 예외: 과제명을 눌러 연 과제원장 한 장(loadCardView — rpc eval_card_view)은 원본 배치 그대로 읽기 전용으로 그림(보기 전용, AI 재료 아님).

import type { EvalMaterialItem } from "../../../../components/evals/file-row.tsx";
import { signedImageUrls } from "../../../../lib/cards/queries.ts";
import { renderCard } from "../../../../lib/cards/render.ts";
import { type CardLayout, layoutImageKeys } from "../../../../lib/hwp/layout.ts";
import { EVAL_MATERIALS_BUCKET, isEvalDocType, materialIsEvidence } from "../../../../lib/evals/files.ts";
import { EVAL_YEAR, type EvalKind } from "../../../../lib/evals/kinds.ts";
import { scopeOfRow } from "../../../../lib/evals/scope.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { type LedgerCardInfo, type SearchCard, type StoredMatch, isCardUid, ledgerChars } from "./match-model.ts";

/**
 * 이 평가구분의 자료 파일 목록(최신순). 읽은 글 전문은 읽지 않음(글자 수만).
 * sign = 내려받기 서명 주소(item.url)를 만들 파일 — 기본은 전부(설정 화면·자료 창). false면 하나도(목록은 개수만 씀),
 * 함수면 범위(scope — null은 평가구분 공통)가 맞는 파일만(작업대 근거 자료 창은 이 지표 범위·공통 파일 링크만 씀, 2026-12-07 속도 P4). 안 만든 파일은 url null
 */
export async function loadEvalMaterialItems(kind: EvalKind, sign: boolean | ((scope: readonly string[] | null) => boolean) = true): Promise<{ items: EvalMaterialItem[] }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("eval_materials")
    .select("id, eval_unit_id, unit_ids, file_name, bytes, doc_type, is_evidence, eval_no, edition, as_of, scanned, sensitive, ai_excluded, storage_path, parse_status, parse_error, parsed_chars, created_at")
    .eq("kind", kind)
    .eq("year", EVAL_YEAR)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("loadEvalMaterialItems", error.code ?? "", error.message);
    return { items: [] };
  }
  const rows = data ?? [];
  const toSign = sign === true ? rows : sign === false ? [] : rows.filter((r) => sign(scopeOfRow(r) ?? null));
  const { data: signed } = toSign.length
    ? await supabase.storage.from(EVAL_MATERIALS_BUCKET).createSignedUrls(toSign.map((r) => r.storage_path), 600)
    : { data: [] as Array<{ path: string | null; signedUrl: string }> };
  const urlOf = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const items = rows.map(
    (r): EvalMaterialItem => ({
      id: String(r.id),
      unitId: r.eval_unit_id ?? null,
      // 범위(unit_ids — null이면 올린 자리 그대로: 공통 null · 지표 하나, lib/evals/scope.ts scopeOfRow)
      scope: scopeOfRow(r)?.slice() ?? null,
      fileName: r.file_name,
      bytes: r.bytes === null ? null : Number(r.bytes),
      docType: Number(r.doc_type),
      isEvidence: r.is_evidence === true,
      // 읽은 글이 그림 설명인지는 글 전문이 있어야 앎 — 올릴 때 서버가 이미 근거를 꺼 두므로 여기서는 칸·종류·스캔만 봄
      evidenceEffective: isEvalDocType(r.doc_type) && materialIsEvidence({ doc_type: Number(r.doc_type), is_evidence: r.is_evidence === true, scanned: r.scanned === true, ai_excluded: r.ai_excluded === true }),
      evalNo: Number(r.eval_no ?? 0),
      edition: r.edition ?? null,
      asOf: r.as_of ?? null,
      scanned: r.scanned === true,
      sensitive: r.sensitive === true,
      aiExcluded: r.ai_excluded === true,
      parseStatus: r.parse_status === "parsed" || r.parse_status === "failed" ? r.parse_status : "pending",
      parseError: r.parse_error ?? null,
      chars: r.parsed_chars === null ? null : Number(r.parsed_chars),
      createdAt: r.created_at,
      url: urlOf.get(r.storage_path) ?? null,
    }),
  );
  return { items };
}

/** rpc eval_card_ledgers가 돌려주는 한 줄(원장 JSON 포함 — 서버 안에서만 쓰고 화면에는 안 넘김) */
export interface LedgerRow {
  id: string;
  uid: string;
  task_no: string;
  title: string;
  team_name: string | null;
  eval_unit_id: string | null;
  data: unknown;
}

/** 두 트랙 활성 과제의 원장(평가담당·성과관리팀만 받음, 아니면 빈 목록) */
export async function loadLedgers(): Promise<LedgerRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("eval_card_ledgers", { p_ids: null });
  if (error || !Array.isArray(data)) {
    if (error) console.error("loadLedgers", error.code ?? "", error.message);
    return [];
  }
  return data as LedgerRow[];
}

export const ledgerInfo = (rows: readonly LedgerRow[]): Map<string, LedgerCardInfo> =>
  new Map(rows.map((r) => [r.id, { id: r.id, uid: r.uid, taskNo: r.task_no, title: r.title, team: r.team_name ?? "", chars: ledgerChars(r.data) }]));

/** 지표별 저장된 매칭 행(auto·confirmed·rejected) */
export async function loadStoredMatches(unitIds: readonly string[]): Promise<Record<string, StoredMatch[]>> {
  const out: Record<string, StoredMatch[]> = Object.fromEntries(unitIds.map((id) => [id, []]));
  if (unitIds.length === 0) return out;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("eval_unit_cards")
    .select("eval_unit_id, card_id, eval_no, status, method, basis, rank")
    .eq("year", EVAL_YEAR)
    .in("eval_unit_id", [...unitIds]);
  if (error) {
    console.error("loadStoredMatches", error.code ?? "", error.message);
    return out;
  }
  for (const r of data ?? []) {
    if (r.status !== "auto" && r.status !== "confirmed" && r.status !== "rejected") continue;
    out[r.eval_unit_id]?.push({ cardId: r.card_id, evalNo: Number(r.eval_no), status: r.status, method: r.method === "human" ? "human" : "rule", basis: r.basis ?? null, rank: r.rank === null ? null : Number(r.rank) });
  }
  return out;
}

/** 「과제 찾아 추가」 검색 대상(id·과제번호·과제명·팀·트랙만 — 원장 JSON은 안 넘김) */
export const searchCardsOf = (rows: readonly LedgerRow[]): SearchCard[] =>
  rows.map((r) => ({ id: r.id, uid: r.uid, taskNo: r.task_no, title: r.title, team: r.team_name ?? "", track: r.eval_unit_id?.startsWith("MG-") || r.task_no.startsWith("경영관리") ? "경영관리" : "주요사업" }));

/** 과제원장 보기 한 장(읽기 전용 화면용 — 원장 JSON·원본 배치·원장 그림 서명 주소) */
export interface CardView {
  uid: string;
  taskNo: string;
  title: string;
  team: string;
  data: Record<string, unknown>;
  layout: CardLayout | null;
  imageUrls: Record<string, string>;
}

/**
 * 두 트랙 활성 과제 한 장의 원장을 원본 배치 그대로 그릴 재료(rpc eval_card_view — 평가담당·성과관리팀만, 아니면 null).
 * 그림 서명 주소는 원장이 가리키는 그림만(원장 JSON의 그림 칸 + 원본 배치 그림) — 저장소 정책도 평가담당에게는 그것만 엶(20261125100000).
 * 보기에만 씀: AI 재료(집필·다시 세기)는 예전처럼 eval_card_ledgers의 원장 JSON뿐
 */
export async function loadCardView(uid: string): Promise<CardView | null> {
  if (!isCardUid(uid)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("eval_card_view", { p_uid: uid });
  if (error || !Array.isArray(data) || !data[0]) {
    if (error) console.error("loadCardView", error.code ?? "", error.message);
    return null;
  }
  const r = data[0] as { uid: string; task_no: string; title: string; team_name: string | null; data: unknown; layout: unknown };
  const card = (r.data ?? {}) as Record<string, unknown>;
  const layout = (r.layout as CardLayout | null) ?? null;
  let html = "";
  try {
    html = renderCard(card);
  } catch {
    // 그리지 못하면 원장 그림 서명만 빠짐(원본 배치 그림은 그대로)
  }
  const urls = await signedImageUrls(r.uid, html, layoutImageKeys(layout));
  return { uid: r.uid, taskNo: r.task_no, title: r.title, team: r.team_name ?? "", data: card, layout, imageUrls: Object.fromEntries(urls) };
}
