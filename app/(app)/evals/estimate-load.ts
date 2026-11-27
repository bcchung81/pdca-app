import "server-only";

// 평가구분 지표 요청 크기 어림 읽기(서버 — XFILE 계약 §3.4·계획 §4.2). 한 평가구분의 활성 지표 설정·평가구분 설정·자료 행(읽은 글)·확정 매칭 원장(rpc eval_card_ledgers 한 번)·저장된 구성안을
// 사용자 권한(RLS)으로 읽어 지표마다 준비 함수와 같은 조립(lib/evals/assemble.ts evAssemble) → estimateUnit. 넣는 파일은 범위에 든 것 전부(「AI에 보내지 않음」 제외) = 근거 자료 창의 기본 선택(가장 큰 경우).
// 안 읽힌 파일(읽은 글 없음 — 보류·실패)은 0자로 세고 unread에 수만. 읽은 판이 옛 판이어도 저장된 글로 셈(요청 때 다시 읽으면 조금 달라질 수 있음 — 마지막 방어는 요청 때 checkBudget).
// change(가정 변경)가 있으면 그 변경이 닿는 지표(add·scopeOnly = 그 범위의 지표, set = 옛 범위 ∪ 새 범위)만 before·after에 담음(only를 주면 그 지표). 원장은 rpc로만(평가담당은 카드 표를 직접 못 읽음).
// 읽기와 셈을 나눠(readKindInputs → estimateKind) 측정 스크립트(scripts/eval/est-check.ts)가 서비스 키로 읽은 값에 같은 셈을 돌림.
// 파일 글은 셀 지표의 범위에 든 파일만 읽음(작업대 only = 그 지표 파일 + 공통 파일 — 평가구분 전부가 아님). 행 정보(범위·종류·읽은 글자 수)는 늘 전부 읽음(변경이 닿는 지표 판정)

import type { SupabaseClient } from "@supabase/supabase-js";
import { compareUnitId } from "../../../lib/cards/view.ts";
import { type EvAssembled, evAssemble } from "../../../lib/evals/assemble.ts";
import { type EstChange, type UnitEstimate, estimateUnit } from "../../../lib/evals/estimate.ts";
import { type EvalKind, evalKindOfUnit } from "../../../lib/evals/kinds.ts";
import type { EvFile } from "../../../lib/evals/known.ts";
import type { EvalLedgerRow } from "../../../lib/evals/match.ts";
import { type EvScope, inScope, scopeOfRow, unitIdFor } from "../../../lib/evals/scope.ts";
import { type KindSettingsDbRow, type KindSettingsView, type UnitSettingsDbRow, type UnitSettingsView, toKindView, toUnitView } from "../../../lib/evals/settings.ts";
import { type EvalMatchRow, confirmedLedgers } from "../../../lib/evals/unit-card.ts";
import { isoDay } from "../../../lib/format.ts";
import { type Composition, readComposition } from "../../../lib/reports/composition.ts";

const UNIT_COLS = "eval_unit_id, pages, guide, evals, item_notes, findings, meta, sort, active, updated_by, updated_at, unit:eval_units!inner(name, track)";
const KIND_COLS = "guide, page_format, meta, updated_by, updated_at";
const FILE_COLS = "id, file_name, parse_status, parsed_chars, eval_unit_id, unit_ids, eval_no, doc_type, is_evidence, scanned, ai_excluded";
/** 가정 변경 add의 자료 id(실제 id는 uuid라 겹치지 않음) */
const NEW_ID = "__new__";

type UnitRow = UnitSettingsDbRow & { findings: unknown };
type FileRow = { id: string; file_name: string; parse_status: string | null; parsed_chars: number | null; eval_unit_id: string | null; unit_ids?: string[] | null; eval_no: number | null; doc_type: number; is_evidence: boolean; scanned: boolean; ai_excluded: boolean };

/** 어림에 넣는 자료 파일 한 건(text null = 아직 읽지 못함 — 셀 지표의 범위 밖 파일은 글을 읽지 않아 null이지만 그 지표 요청에 들지 않음) */
export interface EstMat {
  id: string;
  name: string;
  text: string | null;
  scope: EvScope;
  docType: number;
  isEvidence: boolean;
  scanned: boolean;
  evalNo: number;
  aiExcluded: boolean;
}

/** 한 평가구분의 어림 재료(DB에서 읽은 값) */
export interface KindInputs {
  kind: EvalKind;
  year: number;
  /** 올해 실적 기준일(준비 함수와 같은 isoDay) */
  today: string;
  /** 활성 지표(지표 순) — 보기와 지표 행의 지적 원문 */
  units: Array<{ view: UnitSettingsView; findings: unknown }>;
  kindView: KindSettingsView | null;
  kindFindings: unknown;
  /** 이 평가구분·연도 자료 파일 전부(「AI에 보내지 않음」 포함 — 가정 변경이 끌 수 있음). 글은 셀 지표의 범위에 든 파일만 */
  mats: EstMat[];
  /** 지표 → 매칭 행(확정 아닌 것 포함 — confirmedLedgers가 거름) */
  matches: Map<string, EvalMatchRow[]>;
  ledgerRows: EvalLedgerRow[];
  /** 지표 → 저장된 구성안 */
  plans: Map<string, Composition>;
}

const toMat = (r: FileRow, text: string | null): EstMat => ({
  id: String(r.id),
  name: r.file_name,
  text,
  scope: scopeOfRow(r),
  docType: Number(r.doc_type),
  isEvidence: r.is_evidence === true,
  scanned: r.scanned === true,
  evalNo: Number(r.eval_no ?? 0),
  aiExcluded: r.ai_excluded === true,
});

/** 읽은 글이 있는 행(읽기 완료 — 보류·실패·아직 안 읽음은 0자로 셈) */
const isRead = (r: FileRow) => r.parse_status === "parsed" && r.parsed_chars != null;

/**
 * 한 평가구분의 어림 재료 읽기(읽기 실패면 null). target = 셀 지표를 고르는 함수(활성 지표·자료 행 → 지표 id, 없으면 전부) — 파일 글·매칭·원장·구성안은 그 지표 것만 읽음.
 * also = 범위와 관계없이 글을 읽을 파일 id(가정 변경 set의 파일 — 범위를 옮겨 셀 지표에 새로 들어올 수 있음). 같은 평가구분 지표 설정은 늘 전부(절 나누기 대조)
 */
export async function readKindInputs(supabase: SupabaseClient, kind: EvalKind, year: number, target?: (active: readonly string[], mats: readonly EstMat[]) => readonly string[], also: readonly string[] = []): Promise<KindInputs | null> {
  const [units, kindRes, files] = await Promise.all([
    supabase.from("eval_unit_settings").select(UNIT_COLS).eq("year", year).eq("active", true),
    supabase.from("eval_kind_settings").select(KIND_COLS).eq("kind", kind).eq("year", year).maybeSingle(),
    supabase.from("eval_materials").select(FILE_COLS).eq("kind", kind).eq("year", year).order("created_at"),
  ]);
  const failed = units.error ?? kindRes.error ?? files.error;
  if (failed) {
    console.error("readKindInputs", kind, failed.message);
    return null;
  }
  const rows = ((units.data ?? []) as UnitRow[]).filter((r) => evalKindOfUnit(r.eval_unit_id) === kind).sort((a, b) => compareUnitId(a.eval_unit_id, b.eval_unit_id));
  const fileRows = (files.data ?? []) as FileRow[];
  const active = rows.map((r) => r.eval_unit_id);
  const ids = target ? target(active, fileRows.map((r) => toMat(r, null))) : active;
  // 글은 셀 지표의 범위에 든 읽은 파일만(전부면 평가구분·연도로, 아니면 id로)
  const need = fileRows.filter((r) => isRead(r) && (also.includes(String(r.id)) || ids.some((id) => inScope(scopeOfRow(r), id)))).map((r) => String(r.id));
  const all = need.length === fileRows.filter(isRead).length;
  const textQuery = () => {
    const q = supabase.from("eval_materials").select("id, parsed_text");
    return all ? q.eq("kind", kind).eq("year", year) : q.in("id", need);
  };
  const [matchRes, draftRes, textRes] = await Promise.all([
    ids.length ? supabase.from("eval_unit_cards").select("eval_unit_id, card_id, eval_no, status").eq("year", year).in("eval_unit_id", ids) : { data: [], error: null },
    ids.length ? supabase.from("eval_unit_drafts").select("eval_unit_id, outline").eq("year", year).in("eval_unit_id", ids) : { data: [], error: null },
    need.length ? textQuery() : { data: [], error: null },
  ]);
  const late = matchRes.error ?? draftRes.error ?? textRes.error;
  if (late) {
    console.error("readKindInputs", kind, late.message);
    return null;
  }
  const texts = new Map(((textRes.data ?? []) as Array<{ id: string; parsed_text: string | null }>).map((t) => [String(t.id), t.parsed_text]));
  const matches = new Map<string, EvalMatchRow[]>();
  for (const m of (matchRes.data ?? []) as Array<EvalMatchRow & { eval_unit_id: string }>) matches.set(m.eval_unit_id, [...(matches.get(m.eval_unit_id) ?? []), m]);
  const confirmed = [...new Set([...matches.values()].flat().filter((m) => m.status === "confirmed").map((m) => m.card_id))];
  const led = confirmed.length ? await supabase.rpc("eval_card_ledgers", { p_ids: confirmed }) : { data: [], error: null };
  if (led.error) {
    console.error("readKindInputs eval_card_ledgers", led.error.message);
    return null;
  }
  const plans = new Map<string, Composition>();
  for (const d of (draftRes.data ?? []) as Array<{ eval_unit_id: string; outline: unknown }>) {
    const c = readComposition(d.outline);
    if (c) plans.set(d.eval_unit_id, c);
  }
  return {
    kind,
    year,
    today: isoDay(),
    units: rows.map((r) => ({ view: toUnitView(r), findings: r.findings })),
    kindView: kindRes.data ? toKindView(kind, kindRes.data as KindSettingsDbRow) : null,
    kindFindings: (kindRes.data?.meta as { findings?: unknown } | null)?.findings,
    mats: fileRows.map((r) => toMat(r, isRead(r) ? (texts.get(String(r.id)) ?? null) : null)),
    matches,
    ledgerRows: (led.data ?? []) as EvalLedgerRow[],
    plans,
  };
}

/** 가정 변경을 적용한 자료 목록(scopeOnly·없음 = 그대로) */
function applyChange(mats: readonly EstMat[], change?: EstChange): EstMat[] {
  if (!change || "scopeOnly" in change) return [...mats];
  if ("add" in change) {
    const x = change.add;
    return [...mats, { id: NEW_ID, name: x.name, text: x.text, scope: x.scope, docType: x.docType, isEvidence: x.isEvidence, scanned: x.scanned, evalNo: x.evalNo, aiExcluded: false }];
  }
  const s = change.set;
  return mats.map((m) => (m.id !== s.id ? m : { ...m, ...(s.scope !== undefined ? { scope: s.scope } : {}), ...(s.aiExcluded !== undefined ? { aiExcluded: s.aiExcluded } : {}), ...(s.docType !== undefined ? { docType: s.docType } : {}) }));
}

/** 변경이 닿는 지표(활성 지표 순) — 변경이 없으면 전부 */
function touched(change: EstChange | undefined, mats: readonly EstMat[], active: readonly string[]): string[] {
  if (!change) return [...active];
  const within = (s: EvScope) => active.filter((id) => inScope(s, id));
  if ("scopeOnly" in change) return within(change.scopeOnly);
  if ("add" in change) return within(change.add.scope);
  const old = mats.find((m) => m.id === change.set.id);
  if (!old) return [];
  const next = change.set.scope === undefined ? old.scope : change.set.scope;
  return active.filter((id) => inScope(old.scope, id) || inScope(next, id));
}

/** 지표 하나의 조립(준비 함수와 같은 evAssemble — 범위에 든 읽은 파일 전부·확정 원장 전부) + 원장 0건 조립(원장 몫 풀이) + 안 읽힌 파일 수 */
export function assembleUnit(inputs: KindInputs, mats: readonly EstMat[], unitId: string): { a: EvAssembled; bare: EvAssembled | null; unread: number } | null {
  const u = inputs.units.find((x) => x.view.id === unitId);
  if (!u) return null;
  const files: EvFile[] = [];
  let unread = 0;
  for (const m of mats) {
    const at = unitIdFor(m.scope, unitId);
    if (at === undefined || m.aiExcluded) continue;
    if (m.text === null) unread += 1;
    else files.push({ id: m.id, name: m.name, text: m.text, docType: m.docType, isEvidence: m.isEvidence, scanned: m.scanned, unitId: at, evalNo: m.evalNo });
  }
  const ledgers = confirmedLedgers(inputs.matches.get(unitId) ?? [], inputs.ledgerRows);
  const base = { view: u.view, kindView: inputs.kindView, findings: { unit: u.findings, kind: inputs.kindFindings }, files, ledgers, sibs: inputs.units.map((x) => x.view), today: inputs.today, year: inputs.year };
  return { a: evAssemble(base), bare: ledgers.length ? evAssemble({ ...base, ledgers: [] }) : null, unread };
}

/** 지표별 어림(before = 지금, after = change를 가정한 값 — 변경이 없거나 scopeOnly면 before와 같은 배열) */
export function estimateKind(inputs: KindInputs, change?: EstChange, only?: readonly string[]): { before: UnitEstimate[]; after: UnitEstimate[] } {
  const target = targetOf(change, only)(inputs.units.map((u) => u.view.id), inputs.mats);
  const run = (mats: readonly EstMat[]) =>
    target.flatMap((id) => {
      const made = assembleUnit(inputs, mats, id);
      return made ? [{ ...estimateUnit(made.a, made.a.engine.sets, inputs.plans.get(id) ?? null, { year: inputs.year, bare: made.bare }), unread: made.unread }] : [];
    });
  const before = run(inputs.mats);
  return { before, after: change && !("scopeOnly" in change) ? run(applyChange(inputs.mats, change)) : before };
}

/** 셀 지표(estimateKind와 같은 판정 — only면 그 지표, 아니면 변경이 닿는 지표) */
const targetOf = (change?: EstChange, only?: readonly string[]) => (active: readonly string[], mats: readonly EstMat[]) => (only ? active.filter((id) => only.includes(id)) : touched(change, mats, active));

/** 한 평가구분의 지표별 어림(before = 지금, after = change를 가정한 값 — change가 없으면 before와 같음). only면 그 지표만. 읽기 실패면 ok false·빈 목록 */
export async function loadKindEstimates(supabase: SupabaseClient, kind: EvalKind, year: number, change?: EstChange, only?: readonly string[]): Promise<{ ok: boolean; before: UnitEstimate[]; after: UnitEstimate[] }> {
  const inputs = await readKindInputs(supabase, kind, year, targetOf(change, only), change && "set" in change ? [change.set.id] : []);
  if (!inputs) return { ok: false, before: [], after: [] };
  return { ok: true, ...estimateKind(inputs, change, only) };
}
