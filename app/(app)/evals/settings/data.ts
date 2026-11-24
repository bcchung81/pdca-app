// 설정 화면(자료 파일·과제 매칭 탭)이 읽는 것 — 사용자 권한(RLS)으로 읽고, 원장은 rpc eval_card_ledgers로만(평가담당은 다른 부서 과제를 직접 못 읽음).
// 원장 전문은 화면에 그리지 않고 과제번호·제목·부서·글자 수만 뽑아 씀(금기 4 — 카드 전용 자료·경평 초안은 읽지 않음).

import type { EvalMaterialItem } from "../../../../components/evals/file-row.tsx";
import { EVAL_MATERIALS_BUCKET, isEvalDocType, materialIsEvidence } from "../../../../lib/evals/files.ts";
import { EVAL_YEAR, type EvalKind } from "../../../../lib/evals/kinds.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { type LedgerCardInfo, type SearchCard, type StoredMatch, ledgerChars } from "./match-model.ts";

/** 이 평가구분의 자료 파일 목록(최신순). 읽은 글 전문은 읽지 않음(글자 수만) */
export async function loadEvalMaterialItems(kind: EvalKind): Promise<{ items: EvalMaterialItem[]; sizeRows: Array<{ eval_unit_id: string | null; parsed_chars: number | null }> }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("eval_materials")
    .select("id, eval_unit_id, file_name, bytes, doc_type, is_evidence, eval_no, edition, as_of, scanned, storage_path, parse_status, parse_error, parsed_chars, created_at")
    .eq("kind", kind)
    .eq("year", EVAL_YEAR)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("loadEvalMaterialItems", error.code ?? "", error.message);
    return { items: [], sizeRows: [] };
  }
  const rows = data ?? [];
  const { data: signed } = rows.length
    ? await supabase.storage.from(EVAL_MATERIALS_BUCKET).createSignedUrls(rows.map((r) => r.storage_path), 600)
    : { data: [] as Array<{ path: string | null; signedUrl: string }> };
  const urlOf = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const items = rows.map(
    (r): EvalMaterialItem => ({
      id: String(r.id),
      unitId: r.eval_unit_id ?? null,
      fileName: r.file_name,
      bytes: r.bytes === null ? null : Number(r.bytes),
      docType: Number(r.doc_type),
      isEvidence: r.is_evidence === true,
      // 읽은 글이 그림 설명인지는 글 전문이 있어야 앎 — 올릴 때 서버가 이미 근거를 꺼 두므로 여기서는 칸·종류·스캔만 봄
      evidenceEffective: isEvalDocType(r.doc_type) && materialIsEvidence({ doc_type: Number(r.doc_type), is_evidence: r.is_evidence === true, scanned: r.scanned === true }),
      evalNo: Number(r.eval_no ?? 0),
      edition: r.edition ?? null,
      asOf: r.as_of ?? null,
      scanned: r.scanned === true,
      parseStatus: r.parse_status === "parsed" || r.parse_status === "failed" ? r.parse_status : "pending",
      parseError: r.parse_error ?? null,
      chars: r.parsed_chars === null ? null : Number(r.parsed_chars),
      createdAt: r.created_at,
      url: urlOf.get(r.storage_path) ?? null,
    }),
  );
  return { items, sizeRows: rows.map((r) => ({ eval_unit_id: r.eval_unit_id ?? null, parsed_chars: r.parsed_chars === null ? null : Number(r.parsed_chars) })) };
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
  new Map(rows.map((r) => [r.id, { id: r.id, taskNo: r.task_no, title: r.title, team: r.team_name ?? "", chars: ledgerChars(r.data) }]));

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
  rows.map((r) => ({ id: r.id, taskNo: r.task_no, title: r.title, team: r.team_name ?? "", track: r.eval_unit_id?.startsWith("MG-") || r.task_no.startsWith("경영관리") ? "경영관리" : "주요사업" }));
