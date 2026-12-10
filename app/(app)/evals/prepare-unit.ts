import "server-only";

// 평가구분 지표(기관장평가·동반성장) 초안의 근거 모으기·작업 시작·저장 — 경평 초안 서버 액션(app/(app)/reports/cards/*)의 지표 갈래가 부름(주체 열쇠 unit:<지표 id> — lib/evals/subject.ts).
// prepareUnitDraft는 카드 갈래(draft-prepare.ts prepareDraft)와 같은 모양(Prepared)을 돌려줘 경영관리 엔진 함수(lib/reports/mg-*.ts)를 그대로 쓰게 하고, 지표에만 있는 값은 unit 칸에 둠.
// 판정: 쓰기는 requireEvalManager(평가담당·관리자 — 성과관리팀은 보기만), 읽기 전용 호출(블록 질문·목록)은 requireEvalReader. 확정 중에는 쓰기를 거절(최종 판정은 RLS — 확정 중 쓰기는 0행).
// 재료(핸드오프 §4.3, 계획 §4.3): 범위(unit_ids)에 이 지표가 든 자료 파일 + 평가구분 공통 자료 파일(고른 것만 — 범위 밖 파일 id는 「찾을 수 없음」으로 거절, 「AI에 보내지 않음」 파일은 읽지 않고 빼며 경고) · 확정 매칭 과제 원장(rpc eval_card_ledgers — auto·rejected는 뺌) ·
// 지표·평가구분 설정(지침 두 자리·판형·평가 관점). 공통 지식·카드 전용 자료·경평 초안·형제 짜임·목차·쪽 배정은 읽지 않음(D8·금기 4).
// 숫자 근거는 저장 초안 다시 세기(lib/reports/draft-recount-queries.ts recountUnitStored)와 같은 조립(lib/evals/known.ts evBuild) — 만들 때 = 다시 셀 때.

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { loadMaterialTexts } from "../../../lib/ai/attachments.ts";
import { type AiJobStart, launchAiJob, startAiJob } from "../../../lib/ai/background.ts";
import { withPrep } from "../../../lib/ai/job-run.ts";
import type { JobKind } from "../../../lib/ai/jobs.ts";
import { MATERIAL_COLS, type MaterialRow, PARSER_VERSION, withImageChecks } from "../../../lib/ai/material-text.ts";
import { RECORDED_MODEL_MS, matchRecordedModel } from "../../../lib/ai/recorded-model.ts";
import { type AiRequestStart, startAiRequest } from "../../../lib/ai/request-log.ts";
import type { MgEngineInput, MgEngineSets } from "../../../lib/ai/run.ts";
import type { CurrentUser } from "../../../lib/auth/dal.ts";
import { requireEvalManager, requireEvalReader } from "../../../lib/evals/access.ts";
import { changedLines, evItemsMeta, type UnitNow } from "../../../lib/evals/changed.ts";
import { type EvMinShape, evEqPages, evItemVolumeWarnings, evLimits, evMinTableWarnings, evTitleTimingWarnings } from "../../../lib/evals/engine.ts";
import { guideHash } from "../../../lib/evals/guide.ts";
import type { EvFileView, EvSibling } from "../../../lib/evals/file-sections.ts";
import { aiExcludedWarning, materialIsEvidence, splitAiExcluded, stampChars, withStampChars } from "../../../lib/evals/files.ts";
import { EVAL_YEAR, type EvalKind, evalKindOfUnit } from "../../../lib/evals/kinds.ts";
import { scopeOfRow, unitIdFor } from "../../../lib/evals/scope.ts";
import { type EvFile, type EvKnown, evYearSources } from "../../../lib/evals/known.ts";
import { evAssemble, fileStamp } from "../../../lib/evals/assemble.ts";
import type { EvalLedgerRow } from "../../../lib/evals/match.ts";
import type { PageFormat } from "../../../lib/evals/page-format.ts";
import { readCardLedgers, readKindSettingsRow, readUnitSettingsRow } from "../../../lib/evals/request-reads.ts";
import { ledgerTargetDoneWarnings, otherItemNumberWarnings, planDoneWarnings } from "../../../lib/evals/plan-check.ts";
import { type KindSettingsDbRow, type UnitSettingsDbRow, type UnitSettingsView, readEvalItems, toKindView, toUnitView } from "../../../lib/evals/settings.ts";
import { subjectOf, unitModePattern, unitMode } from "../../../lib/evals/subject.ts";
import { type EvLedger, type EvalMatchRow, confirmedLedgers, evCardJson, evItemPages, evThemeCount, missingLedgers } from "../../../lib/evals/unit-card.ts";
import { isoDay } from "../../../lib/format.ts";
import type { KnowledgeBundle } from "../../../lib/knowledge/bundle.ts";
import type { LooseJson } from "../../../lib/loose-json.ts";
import type { Block } from "../../../lib/reports/blocks.ts";
import type { ResultBox } from "../../../lib/reports/block-edit.ts";
import { type Composition, readComposition } from "../../../lib/reports/composition.ts";
import { type EvDraftMeta, evSourceIds } from "../../../lib/reports/draft-recount.ts";
import { type DraftPick, missingSources } from "../../../lib/reports/draft-sources.ts";
import { type DraftSaveResult, OUTLINE_SIDE_COLS, outlineSideKey, saveUnitDraftRow } from "../../../lib/reports/draft-store.ts";
import { DRAFT_SAVE_HEADER, type DraftSaveKind } from "../../../lib/reports/draft-versions.ts";
import { LENS_LABEL } from "../../../lib/reports/lens.ts";
import type { MgDraftContext } from "../../../lib/reports/mg-draft.ts";
import { recheckMgSection } from "../../../lib/reports/mg-draft.ts";
import { type MgLimits, mgThemeIssues } from "../../../lib/reports/mg-outline.ts";
import { type ReportSectionSpec, type ReportSource, evidenceOf, readSection, sectionContext } from "../../../lib/reports/section.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import type { DraftSources, Prepared, ReportDraftState } from "../reports/cards/draft-prepare.ts";

/** 확정 중 쓰기 거절(화면 띠 app/(app)/evals/[unit]/derive.ts CONFIRMED_NOTE와 같은 글) */
export const UNIT_CONFIRMED_MSG = "확정한 지표입니다 — 고치려면 확정을 풀어 주세요.";
export const UNIT_NO_RIGHT_MSG = "평가담당·관리자만 지표 초안을 씁니다(성과관리팀은 보기만).";
export const UNIT_NO_READ_MSG = "이 평가구분의 지표 초안을 볼 권한이 없습니다.";
const NO_UNIT_MSG = "지표를 찾을 수 없습니다(그 해에 쓰는 평가구분 지표가 아님).";
/** 카드 갈래(prepareDraft)와 같은 글 — 고른 자료가 이 지표·평가구분 공통 자료가 아니거나 지워짐 */
const MISSING_MSG = "고른 자료 중 찾을 수 없는 것이 있습니다. 화면을 새로 고친 뒤 다시 골라 주세요.";

const UNIT_COLS = "eval_unit_id, pages, guide, evals, item_notes, findings, meta, sort, active, updated_by, updated_at, unit:eval_units!inner(name, track)";
const KIND_COLS = "guide, page_format, meta, updated_by, updated_at";
const FILE_COLS = `${MATERIAL_COLS}, kind, year, eval_unit_id, unit_ids, eval_no, doc_type, is_evidence, scanned, ai_excluded`;

type EvalFileRow = MaterialRow & { kind: string; year: number; eval_unit_id: string | null; unit_ids?: string[] | null; eval_no: number | null; doc_type: number; is_evidence: boolean; scanned: boolean; ai_excluded: boolean };
type UnitRow = UnitSettingsDbRow & { findings: unknown; active: boolean };

/** 주체 열쇠 → 지표 id(지표 열쇠가 아니면 null — 카드 열쇠·쓰레기 값). 서버 액션 맨 앞 분기가 씀 */
export function unitOf(key: unknown): string | null {
  const s = subjectOf(key);
  return s?.kind === "unit" ? s.unitId : null;
}

/** 지표 갈래가 경영관리 엔진 밖에서 쓰는 값 */
export interface UnitCtx {
  id: string;
  evalKind: EvalKind;
  view: UnitSettingsView;
  format: PageFormat;
  /** 요청 순서의 자료 파일(공통 → 지표, lib/evals/materials.ts evOrderFiles) — 읽은 것만, 글은 원문 그대로(숫자 근거·인용 대조·읽은 판) */
  files: EvFile[];
  /** 요청 때 절 나누기(파일 id → 보기 — lib/evals/file-sections.ts). 모델이 읽는 자료 블록과 같은 판정 */
  views: Map<string, EvFileView>;
  /** 몫 단위 파일(나눈 파일은 평가내용 몫마다 — 「다른 사업의 숫자」 묶음·「자료 필요」 판정이 씀) */
  itemFiles: EvFile[];
  /** 고른 자료 파일(이 지표·공통 — unitId는 이 지표 관점의 값(공통 null · 이 지표 id, lib/evals/scope.ts unitIdFor), 못 읽은 것 포함, 구성안 근거 목록에 남겨 승인 때 다시 읽어 봄: 카드 갈래 picked와 같음. 「AI에 보내지 않음」 파일은 뺌) */
  picked: Array<{ id: string; unitId: string | null }>;
  /** 고른 자료 중 「AI에 보내지 않음」이라 뺀 파일 이름(경고 — unitWarnings) */
  excluded: string[];
  /** 확정 매칭 원장만 */
  ledgers: EvLedger[];
  /** 숫자 근거 세 벌(근거·목표 근거·인용 대조) — 계획 수치 완료형 점검이 씀 */
  k: EvKnown;
  engine: MgEngineInput & { sets: Required<MgEngineSets>; limits: MgLimits };
  /** 집필 요청 엔진 값(자료 블록 stage draft — lib/evals/assemble.ts). ⑦ 타 기관 사례 본문을 뺀 글 */
  engineDraft: MgEngineInput & { sets: Required<MgEngineSets>; limits: MgLimits };
  /** 1쪽 이하 지표의 최소 짜임(없으면 null) */
  min: EvMinShape | null;
  /** 분량 채움 보강 블록 요청 맨 앞의 지표 작성 지침 절(lib/evals/guide.ts guideFillLead — 지표 지침이 비면 없음) */
  fillLead?: string;
  /** 초안 spec.ev(D6 — 매칭 카드별 data_rev·설정 쪽수·지침 해시 2개) */
  meta: EvDraftMeta;
  /** 초안 spec.sources의 자료 파일 줄(eval — 읽은 판 stamp) */
  sources: ReportSource[];
  /** 집필 경고에 더할 재료 알림(읽지 못한 매칭 원장·깨진 판형) */
  notes: string[];
}

/** 지표 갈래의 근거 모음 — 엔진 자리는 카드 갈래와 같고(card = 지표 재료 카드, mg = 지표 맥락), unit에 지표 값 */
export type UnitPrepared = Prepared & { mg: MgDraftContext; unit: UnitCtx };

/** 공통 지식 묶음 자리(지표는 공통 지식을 쓰지 않음 — D8). AI 호출에는 넘기지 않음 */
const emptyBundle = (unit: string): KnowledgeBundle => ({ unit, layers: [], list: { relevant: [], taskRow: null, peers: [], prior: [], similar: [] } });

/** 부품이 보내는 근거(카드 전용 자료 자리 card — 지표 화면은 자료 파일을 이 자리로 넘김) 또는 구성안 근거(eval)의 자료 파일 id. 같은 id는 한 번 */
export function unitFileIds(s?: { card?: readonly string[]; report?: readonly string[]; eval?: readonly string[] } | null): string[] {
  return [...new Set([...(s?.eval ?? []), ...(s?.card ?? []), ...(s?.report ?? [])])];
}

/** 저장된 구성안 근거 → prepareUnitDraft 인자 */
export const unitOutlineSources = (c: Composition | null | undefined): DraftSources => ({ card: unitFileIds(c?.sources), report: [] });
/**
 * 구성안에 남기는 근거 — 부품 자리(지표 화면 app/(app)/evals/[unit]/derive.ts: 지표 파일 = card, 평가구분 공통 파일 = report)와
 * eval(전부 — 확정본 근거 파일 잠금이 봄, 20261123140000)
 */
export const unitCompositionSources = (p: UnitPrepared): NonNullable<Composition["sources"]> => ({
  card: p.unit.picked.filter((f) => f.unitId !== null).map((f) => f.id),
  report: p.unit.picked.filter((f) => f.unitId === null).map((f) => f.id),
  prior: [],
  eval: p.unit.picked.map((f) => f.id),
});

/**
 * 저장된 근거(자료 파일 id) ∪ 지금 고른 근거 − 뺀 자료(draft-sources.ts mergeSources의 지표판): 지표 화면은 지표 파일을 card·공통 파일을 report 자리로 보내고 저장된 근거는
 * 자리 구분 없이 id만 있으므로, 고른 것·뺀 것을 두 자리 모두에서 받음(자료 id는 uuid라 자리끼리 겹치지 않음). pick이 없으면 저장된 근거 그대로. 순서는 저장된 것 먼저
 */
export function mergeUnitPick(saved: readonly string[], pick?: DraftPick | null): { ids: string[]; added: string[] } {
  if (!pick) return { ids: [...new Set(saved)], added: [] };
  const off = new Set([...(pick.off?.card ?? []), ...(pick.off?.report ?? [])]);
  const had = new Set(saved);
  const ids = [...new Set([...saved, ...pick.card, ...pick.report])].filter((id) => !off.has(id));
  return { ids, added: ids.filter((id) => !had.has(id)) };
}

/** 판정: 쓰기(평가담당·관리자) 또는 읽기(성과관리팀 포함). 사용자 확인이 DB 읽기보다 먼저 */
export async function unitGate(unitId: string, write: boolean): Promise<{ ok: true; me: CurrentUser; evalKind: EvalKind } | { ok: false; message: string }> {
  const evalKind = evalKindOfUnit(unitId);
  if (!evalKind) return { ok: false, message: NO_UNIT_MSG };
  const me = write ? await requireEvalManager(evalKind) : await requireEvalReader(evalKind);
  if (!me) return { ok: false, message: write ? UNIT_NO_RIGHT_MSG : UNIT_NO_READ_MSG };
  return { ok: true, me, evalKind };
}

/** 같은 평가구분·같은 해 활성 지표(절 나누기 대조 대상 — 이름·평가내용 제목·사업명). 못 읽으면 빈 목록(파일은 통째) */
export async function loadEvSiblings(supabase: SupabaseClient, kind: EvalKind, year: number): Promise<EvSibling[]> {
  const { data, error } = await supabase.from("eval_unit_settings").select(UNIT_COLS).eq("year", year).eq("active", true);
  if (error) {
    console.error("loadEvSiblings", error.message);
    return [];
  }
  return ((data ?? []) as UnitRow[]).filter((r) => evalKindOfUnit(r.eval_unit_id) === kind).map(toUnitView);
}

/** 확정 매칭 원장(rpc eval_card_ledgers — 확정 id만 넘김, 화면 한 렌더에서는 한 번 — lib/evals/request-reads.ts) + 읽지 못한 확정 과제 id */
async function confirmedOf(supabase: SupabaseClient, matches: EvalMatchRow[]): Promise<{ ok: true; ledgers: EvLedger[]; missing: string[] } | { ok: false }> {
  const ids = [...new Set(matches.filter((m) => m.status === "confirmed").map((m) => m.card_id))];
  if (!ids.length) return { ok: true, ledgers: [], missing: [] };
  const { data, error } = await readCardLedgers(supabase, ids);
  if (error) {
    console.error("eval_card_ledgers", error.message);
    return { ok: false };
  }
  const rows = (data ?? []) as EvalLedgerRow[];
  return { ok: true, ledgers: confirmedLedgers(matches, rows), missing: missingLedgers(matches, rows) };
}

/**
 * 지표 근거 모으기(prepareDraft의 지표판 — 같은 인자·같은 모양). sources의 card(·report) 자리 = 고른 자료 파일 id(이 지표 + 평가구분 공통만 — 다른 지표·다른 평가구분 id는 찾을 수 없음),
 * lenient(직접 고침·되돌리기)는 못 찾은 자료를 빼고, loose(저장된 근거)에 든 id는 지웠으면 뺌(draft-sources.ts missingSources). readOnly(블록 질문)는 읽기 판정·확정 중에도 됨
 */
export async function prepareUnitDraft(unitId: string, sources?: DraftSources, opts: { lenient?: boolean; readOnly?: boolean; loose?: DraftSources } = {}): Promise<({ ok: true } & UnitPrepared) | { ok: false; message: string }> {
  // 서버 액션 진입 시각(함수 시간 예산의 기준점 — prepareDraft와 같음, X-01)
  const entryAt = Date.now();
  const gate = await unitGate(unitId, !opts.readOnly);
  if (!gate.ok) return gate;
  const { me, evalKind } = gate;
  const supabase = await createClient();
  const year = EVAL_YEAR;
  const [{ data: unitRow }, { data: kindRow }, { data: matchRows }, { data: cur }, sibs] = await Promise.all([
    supabase.from("eval_unit_settings").select(UNIT_COLS).eq("eval_unit_id", unitId).eq("year", year).maybeSingle(),
    supabase.from("eval_kind_settings").select(KIND_COLS).eq("kind", evalKind).eq("year", year).maybeSingle(),
    supabase.from("eval_unit_cards").select("card_id, eval_no, status").eq("eval_unit_id", unitId).eq("year", year),
    supabase.from("eval_unit_drafts").select(`updated_at, confirmed_at, ${OUTLINE_SIDE_COLS}`).eq("eval_unit_id", unitId).eq("year", year).maybeSingle(),
    loadEvSiblings(supabase, evalKind, year),
  ]);
  const row = unitRow as UnitRow | null;
  if (!row || row.active === false) return { ok: false, message: NO_UNIT_MSG };
  if (!opts.readOnly && cur?.confirmed_at) return { ok: false, message: UNIT_CONFIRMED_MSG };
  const base: string | null = cur?.updated_at ?? null;
  const view = toUnitView(row);
  const kindView = kindRow ? toKindView(evalKind, kindRow as KindSettingsDbRow) : null;
  // 자료 파일: 범위(unit_ids — lib/evals/scope.ts)에 이 지표가 든 것 + 평가구분 공통만(같은 평가구분·연도). 범위 밖 파일은 읽지 않고 「찾을 수 없음」.
  // at = 이 지표 요청 관점의 unitId(공통 null · 이 지표 id) — 여러 지표 파일도 이 지표 요청에서는 「이 지표 파일」(아래 순수 코드는 그대로)
  const want = unitFileIds(sources);
  const { data: fileRows } = want.length ? await supabase.from("eval_materials").select(FILE_COLS).eq("kind", evalKind).eq("year", year).in("id", want) : { data: [] };
  const mine = ((fileRows ?? []) as EvalFileRow[]).flatMap((r) => {
    const at = unitIdFor(scopeOfRow(r), unitId);
    return at === undefined ? [] : [{ ...r, at }];
  });
  const found = mine.map((r) => String(r.id));
  const missing = missingSources({ card: want, report: [] }, { card: found, report: [] }, opts.lenient ? true : opts.loose ? { card: unitFileIds(opts.loose), report: [] } : undefined);
  if (missing.length) return { ok: false, message: MISSING_MSG };
  const byId = new Map(mine.map((r) => [String(r.id), r]));
  // 「AI에 보내지 않음」 파일은 읽지도 넣지도 않음(막지 않고 빼고 알림 — 저장된 근거 목록에 예전에 든 파일일 수 있음)
  const { use: rows, excluded } = splitAiExcluded(want.flatMap((id) => byId.get(id) ?? []));
  const read = await loadMaterialTexts(supabase, "eval_materials", rows);
  const docOf = new Map(read.docs.map((d) => [d.id, d]));
  // 글 = 그림 판독 사람 확인을 반영한 글(확인한 구간은 표지를 걷고 고친 구간은 사람 글, 확인 전 구간은 표지째 — 숫자 셈이 「확인 전」으로 가름, lib/ai/material-text.ts withImageChecks)
  const readFiles = rows.flatMap((r): EvFile[] => {
    const d = docOf.get(String(r.id));
    return d === undefined ? [] : [{ id: String(r.id), name: r.file_name, text: withImageChecks(d.text, d.imageChecks), docType: Number(r.doc_type), isEvidence: r.is_evidence === true, scanned: r.scanned === true, unitId: r.at, evalNo: Number(r.eval_no ?? 0) }];
  });
  // 읽은 판(spec.sources stamp)은 저장된 읽은 글의 글자 수로(확인을 반영한 글 길이가 아님 — 확인만 바뀌어도 「다시 읽음」으로 보이지 않게, loadUnitChanges와 같은 셈)
  const savedChars = new Map(read.docs.map((d) => [d.id, d.text.length]));
  const skipped = read.failed.map((f) => `「${f.name}」(${f.error})`);

  // 확정 매칭 원장(auto·rejected는 재료가 아님)
  const conf = await confirmedOf(supabase, (matchRows ?? []) as EvalMatchRow[]);
  if (!conf.ok) return { ok: false, message: "매칭 과제 원장을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요." };
  const { ledgers } = conf;

  // 재료 순수 조립(요청 순서 파일·절 나누기·숫자 근거·맥락·엔진 값 — lib/evals/assemble.ts, 요청 크기 어림과 같은 함수)
  const a = evAssemble({ view, kindView, findings: { unit: row.findings, kind: (kindRow?.meta as { findings?: unknown } | null)?.findings }, files: readFiles, ledgers, sibs, today: isoDay(), year });
  const { files, lens, actuals, k, mg } = a;
  const notes = [...a.notes];
  if (conf.missing.length) notes.push(`매칭: 확정한 과제 ${conf.missing.length}건의 원장을 읽지 못해(보관·삭제된 과제) 빼고 썼습니다 — 과제 매칭을 확인해 주세요.`);
  return {
    ok: true,
    me,
    supabase,
    card: { id: unitId, eval_unit_id: unitId, task_no: null, data: a.card, status: "active", data_rev: null, team_id: null, edition: null, updated_at: null },
    year,
    picked: [],
    files: a.draftFiles,
    skipped,
    ctx: sectionContext(a.card, [], null),
    prior: [],
    siblingsLayout: [],
    lens,
    actuals,
    known: a.known,
    quoteOnly: k.quoteOnly,
    own: [],
    kb: emptyBundle(unitId),
    mode: a.mode,
    mg,
    mgSiblings: [],
    splitSiblings: [],
    base,
    outlineBase: outlineSideKey(cur),
    entryAt,
    biz: null,
    unit: {
      id: unitId,
      evalKind,
      view,
      format: a.format,
      files,
      views: a.views,
      itemFiles: a.itemFiles,
      picked: rows.map((r) => ({ id: String(r.id), unitId: r.at })),
      excluded: excluded.map((r) => r.file_name),
      ledgers,
      k,
      engine: a.engine,
      engineDraft: a.engineDraft,
      min: a.min,
      fillLead: a.fillLead,
      meta: a.meta,
      sources: a.sources.map((s) => (s.kind === "eval" && savedChars.has(s.id) ? { ...s, stamp: fileStamp(PARSER_VERSION, savedChars.get(s.id)!) } : s)),
      notes,
    },
  };
}

/** 자료 파일의 읽은 판(정의는 lib/evals/assemble.ts — 조립과 「집필 뒤 재료가 바뀜」이 같은 함수) */
export { fileStamp } from "../../../lib/evals/assemble.ts";
/** 지표 초안 경고(엔진 점검 뒤에 붙임 — 평가내용별 분량·최소 짜임 표(1쪽 이하 지표)·계획 수치 완료형(계획 파일·원장 목표)·다른 사업의 숫자·제목 수치 시점·「AI에 보내지 않음」이라 뺀 파일). 다시 점검(블록 고치기 등)도 같은 것 */
export function unitWarnings(spec: ReportSectionSpec, p: UnitPrepared): string[] {
  const u = p.unit;
  return [...evItemVolumeWarnings(spec, evItemPages(u.view), u.view.pagesBasis), ...(u.min ? evMinTableWarnings(spec) : []), ...planDoneWarnings(spec, p.card.data as LooseJson, u.k), ...ledgerTargetDoneWarnings(spec, u.k), ...otherItemNumberWarnings(spec, u.view, u.itemFiles, u.ledgers), ...mgThemeIssues(spec.mg?.parts ?? [], p.mg?.prior ?? []), ...evTitleTimingWarnings(spec, evYearSources({ files: u.files, ledgers: u.ledgers }), p.card.data as LooseJson), ...(u.excluded.length ? [aiExcludedWarning(u.excluded)] : [])];
}

/** 다시 점검(숫자 대조 — 경영관리 recheckMgSection과 같은 근거) + 지표 경고 */
export function unitRecheck(p: UnitPrepared, spec: ReportSectionSpec): { spec: ReportSectionSpec; unknownNumbers: string[]; warnings: string[] } {
  const r = recheckMgSection(spec, p.card.data as LooseJson, p.known, p.year, p.actuals.today, { volume: p.mg.volume, subject: "unit" });
  return { ...r, warnings: [...r.warnings, ...unitWarnings(r.spec, p)] };
}

/** 초안 근거 목록에 지금 쓴 자료 파일(eval)을 더함(이미 있으면 그대로 — 다음 직접 고침·되돌리기·다시 세기가 그 파일을 근거로 씀) */
export function withUnitSources(sources: ReportSource[] | undefined, add: readonly ReportSource[]): ReportSource[] | undefined {
  const s = sources ?? [];
  const have = new Set(s.filter((x) => x.kind === "eval").map((x) => x.id));
  const extra = add.filter((x) => !have.has(x.id));
  if (!extra.length) return sources;
  const last = s.reduce((at, x, i) => (x.kind === "eval" ? i : at), -1);
  return [...s.slice(0, last + 1), ...extra, ...s.slice(last + 1)];
}

/** spec.ev 합치기: 집필 때 값(쓸 때 data_rev·쪽·지침)은 그대로, 그 뒤 새로 쓴 매칭 원장만 더함(다시 세기가 같은 원장을 읽게) */
export function withUnitMeta(old: EvDraftMeta | undefined, now: EvDraftMeta): EvDraftMeta {
  if (!old) return now;
  const have = new Set(old.cards.map((c) => c.id));
  const extra = now.cards.filter((c) => !have.has(c.id));
  return extra.length ? { ...old, cards: [...old.cards, ...extra] } : old;
}

/** 초안에 남기는 근거 목록(자료 파일 → 평가 관점) */
export const unitSpecSources = (p: UnitPrepared): ReportSource[] => [...p.unit.sources, ...p.lens.map((x): ReportSource => ({ kind: "lens", id: x.key, name: `${LENS_LABEL[x.group]} · ${x.title}` }))];

/** AI 호출 기록(지표 — card_id null + mode 앞머리 unit:<id>|, lib/evals/subject.ts) */
export const beginUnitAi = (p: UnitPrepared, feature: string, mode = p.mode): Promise<AiRequestStart> => startAiRequest(p.supabase, { userId: p.me.id, cardId: null, feature, mode: unitMode(p.unit.id, mode) });
export type UnitAiReq = Extract<AiRequestStart, { ok: true }>;

/** 시작한 지표 백그라운드 작업 + after 안에서 쓸 근거(supabase를 작업 클라이언트로) */
export interface UnitJob {
  job: AiJobStart;
  ai: UnitAiReq;
  p: UnitPrepared;
}

/** 지표 경평 초안 AI 작업 시작(같은 지표·같은 묶음 작업 중복 막기 → 1분 5회·동시 2건 → running 행 — lib/ai/background.ts startAiJob unitId). n = 여러 안 수 */
export async function beginUnitJob(p: UnitPrepared, kind: JobKind, mode = p.mode, n?: number): Promise<({ ok: true } & UnitJob) | { ok: false; message: string }> {
  const started = await startAiJob({ userId: p.me.id, unitId: p.unit.id, kind, mode, n });
  if (!started.ok) return started;
  // 작업 행 끝맺기에 준비 ms(timings.prep — beginJob과 같음)
  const job = { ...started, reqs: withPrep(started.reqs, p.entryAt) };
  return { ok: true, job, ai: job.reqs[0], p: { ...p, supabase: job.db as Prepared["supabase"] } };
}

/** 작업을 응답 뒤(after)에 돌리고 곧바로 시작 알림(draft-prepare.ts launchReportJob의 지표판) */
export function launchUnitJob(r: UnitJob, started: string, work: (r: UnitJob) => Promise<ReportDraftState | { ok: boolean; message: string; data?: unknown }>): ReportDraftState {
  launchAiJob(r.job, () => work(r));
  return { ok: true, message: started, requestId: r.job.requestId };
}

/** 지표 초안 행 쓰기(버전 조건 — lib/reports/draft-store.ts saveUnitDraftRow) */
export const saveUnitDraft = (db: SupabaseClient, unitId: string, year: number, row: Record<string, unknown>, base: string | null, kind?: DraftSaveKind): Promise<DraftSaveResult> => saveUnitDraftRow(db, { evalUnitId: unitId, year }, row, base, kind);

/** mg-fill.ts saveFirstThenFill의 지표판(1차 저장 → 보강 → 1차 버전 조건으로 갱신) */
export async function saveUnitFirstThenFill<T>(db: SupabaseClient, unitId: string, year: number, row: Record<string, unknown>, base: string | null, fill: () => Promise<{ patch: Record<string, unknown>; value: T } | null>, onFirst?: () => Promise<unknown>): Promise<{ ok: false; conflict: boolean; message: string } | { ok: true; version: string; second: "none" | "saved" | "conflict" | "error"; value: T | null; message: string | null }> {
  const first = await saveUnitDraft(db, unitId, year, row, base);
  if (!first.ok) return { ok: false, conflict: first.conflict, message: first.message };
  // 1차 저장 성공 직후 한 번(단계 표시 — lib/reports/mg-fill.ts saveFirstThenFill과 같음)
  if (onFirst) await onFirst().catch((e: unknown) => console.error("saveUnitFirstThenFill onFirst", e));
  let got: { patch: Record<string, unknown>; value: T } | null;
  try {
    got = await fill();
  } catch (e) {
    console.error("saveUnitFirstThenFill fill", e);
    return { ok: true, version: first.version, second: "error", value: null, message: e instanceof Error ? e.message : String(e) };
  }
  if (!got) return { ok: true, version: first.version, second: "none", value: null, message: null };
  const second = await saveUnitDraft(db, unitId, year, got.patch, first.version);
  if (second.ok) return { ok: true, version: second.version, second: "saved", value: got.value, message: null };
  return { ok: true, version: first.version, second: second.conflict ? "conflict" : "error", value: got.value, message: second.message };
}

/** 지표 초안 화면 다시 그리기 */
export function refreshUnit(unitId: string) {
  revalidatePath(`/evals/${unitId}`);
  revalidatePath("/evals");
}

/** 고치기 이력 한 행(edit-actions.ts EditLog와 같은 모양 — 블록 하나) */
export interface UnitEditLog {
  blockIndex: number;
  kind: "edit" | "undo";
  request: string;
  quote: string;
  reply: string;
  before: Block | ResultBox;
  after: Block | ResultBox;
  model: string | null;
  wasHuman: boolean;
  refId?: number;
}

const UNIT_EDIT_CONFLICT = "그사이 초안이 바뀌었거나 확정되었습니다(다시 만들기·다른 수정·확정). 화면을 새로 고친 뒤 다시 요청해 주세요.";

/**
 * 고친 지표 초안 저장(edit-actions.ts saveEditedDraft의 지표판): 근거 목록에 새로 쓴 자료·매칭 원장을 더하고 다시 점검(지표 경고 포함) → updated_at 조건 update(0행 = 바뀜·확정) →
 * 이력은 rpc eval_unit_draft_edit_add로만(넣은 사람 = 로그인 사용자, 20261123120000)
 */
export async function saveUnitEdited(p: UnitPrepared, edited: ReportSectionSpec, version: string, edit: UnitEditLog | UnitEditLog[] | null, kind?: DraftSaveKind): Promise<{ ok: true; version: string; editId: number | null; unknown: number; fit: ReportSectionSpec["fit"] | null } | { ok: false; message: string; conflict?: boolean }> {
  const spec: ReportSectionSpec = { ...edited, sources: withUnitSources(edited.sources, p.unit.sources), ev: withUnitMeta(edited.ev, p.unit.meta) };
  const checked = unitRecheck(p, spec);
  let q = p.supabase.from("eval_unit_drafts").update({ spec: checked.spec, warnings: checked.warnings, unknown_numbers: checked.unknownNumbers }).eq("eval_unit_id", p.unit.id).eq("year", p.year).eq("updated_at", version);
  if (kind) q = q.setHeader(DRAFT_SAVE_HEADER, kind);
  const { data: saved, error } = await q.select("updated_at");
  if (error) {
    console.error("saveUnitEdited", error.message);
    return { ok: false, message: "초안을 저장하지 못했습니다(권한을 확인해 주세요)." };
  }
  if (!saved?.length) return { ok: false, conflict: true, message: UNIT_EDIT_CONFLICT };
  const next = String(saved[0].updated_at);
  const rows = (Array.isArray(edit) ? edit : edit ? [edit] : []).map((e) => ({ block_index: e.blockIndex, kind: e.kind, request: e.request, quote: e.quote, reply: e.reply, before: e.before, after: e.after, model: e.model, was_human: e.wasHuman, ref_id: e.refId ?? null }));
  if (!rows.length) return { ok: true, version: next, editId: null, unknown: checked.unknownNumbers.length, fit: checked.spec.fit ?? null };
  const { data: ids, error: logError } = await p.supabase.rpc("eval_unit_draft_edit_add", { p_unit: p.unit.id, p_year: p.year, p_rows: rows });
  if (logError) console.error("eval_unit_draft_edit_add", logError.message);
  const first = Array.isArray(ids) && ids.length ? Number(ids[0]) : null;
  return { ok: true, version: next, editId: Number.isFinite(first) ? first : null, unknown: checked.unknownNumbers.length, fit: checked.spec.fit ?? null };
}

/** 고칠 지표 초안과 그 근거(edit-actions.ts loadDraftForEdit의 지표판 — 저장된 근거 ∪ 지금 고른 근거, 블록 목록 경영관리 엔진 초안만) */
export async function loadUnitDraftForEdit(unitId: string, pick?: DraftPick) {
  const supabase = await createClient();
  const { data: row } = await supabase.from("eval_unit_drafts").select("spec, updated_at, outline").eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle();
  const spec = row?.spec ? readSection(row.spec) : null;
  if (!row || !spec || spec.version !== 3 || !spec.blocks?.length || !spec.mg) return null;
  const saved = evSourceIds(spec).files;
  const sources: DraftSources = { card: mergeUnitPick(saved, pick).ids, report: [] };
  return { spec, version: String(row.updated_at), sources, saved: { card: saved, report: [] } as DraftSources, composition: readComposition(row.outline) };
}

/**
 * 저장된 지표 구성안 + 고칠 권한(outline-actions.ts loadOutline의 지표판): write면 평가담당·관리자 + 확정 아님, 아니면 읽기 판정(미리보기·도식 목록).
 * 구성안 편집의 재료 원문 대조·PDCA 뼈대가 쓰는 지표 재료 카드(확정 매칭 원장)와 상한(evLimits)도
 */
export async function loadUnitOutline(unitId: string, write = true) {
  const gate = await unitGate(unitId, write);
  if (!gate.ok) return gate;
  const supabase = await createClient();
  const year = EVAL_YEAR;
  const [{ data: row }, { data: unitRow }, { data: matchRows }] = await Promise.all([
    supabase.from("eval_unit_drafts").select(`outline_warnings, updated_at, confirmed_at, ${OUTLINE_SIDE_COLS}`).eq("eval_unit_id", unitId).eq("year", year).maybeSingle(),
    supabase.from("eval_unit_settings").select(UNIT_COLS).eq("eval_unit_id", unitId).eq("year", year).maybeSingle(),
    supabase.from("eval_unit_cards").select("card_id, eval_no, status").eq("eval_unit_id", unitId).eq("year", year),
  ]);
  if (write && row?.confirmed_at) return { ok: false as const, message: UNIT_CONFIRMED_MSG };
  const outline = readComposition(row?.outline);
  if (!outline || !row) return { ok: false as const, message: "구성안이 없습니다. 먼저 「구성안 만들기」를 눌러 주세요." };
  if (!unitRow) return { ok: false as const, message: NO_UNIT_MSG };
  const view = toUnitView(unitRow as UnitRow);
  const conf = await confirmedOf(supabase, (matchRows ?? []) as EvalMatchRow[]);
  if (!conf.ok) return { ok: false as const, message: "매칭 과제 원장을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요." };
  const card = evCardJson(view, conf.ledgers);
  const materialWarnings = (Array.isArray(row.outline_warnings) ? row.outline_warnings.map(String) : []).filter((w: string) => w.startsWith("재료:"));
  /** 읽은 행의 버전 — 고친 구성안은 이 값이 그대로일 때만 저장 */
  const version: string = row.updated_at;
  const hayKey = evidenceOf(card, outline.materials.filter((m) => m.found).map((m) => m.quote).join("\n")).hayKey;
  return { ok: true as const, me: gate.me, supabase, unitId, year, outline, card, view, ctx: sectionContext(card, [], null), materialWarnings, hayKey, version, outlineBase: outlineSideKey(row), limits: evLimits(view.evals.length, evThemeCount(view), evEqPages(view.pages, outline.mg?.pageMm)) };
}

/** 이 사용자가 이 지표로 최근 7일 안에 끝낸 feature 호출 기록과 맞춘 모델 표기(lib/ai/recorded-model.ts recordedModel의 지표판 — card_id null + mode 앞머리) */
export async function recordedUnitModel(db: SupabaseClient, o: { userId: string; unitId: string; feature: string }, label: unknown, now = Date.now()): Promise<string | null> {
  if (typeof label !== "string" || !label.trim()) return null;
  const { data } = await db
    .from("ai_requests")
    .select("model")
    .eq("user_id", o.userId)
    .is("card_id", null)
    .like("mode", unitModePattern(o.unitId))
    .eq("feature", o.feature)
    .eq("status", "ok")
    .gte("created_at", new Date(now - RECORDED_MODEL_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  return matchRecordedModel(label, data ?? []);
}

/**
 * 「집필 뒤 재료가 바뀜」 알림(D6 — 참고 등급, lib/evals/changed.ts): 저장된 초안의 근거(spec.sources eval·spec.ev)와 지금 값(자료 파일 행(읽은 판·숫자 근거 칸)·확정 매칭 원장 data_rev·설정 쪽수·지침 해시)을 견줌.
 * 지표 초안 화면이 부름(사용자 권한 — RLS). 읽지 못하면 빈 목록(알림은 참고라 화면을 막지 않음)
 */
export async function loadUnitChanges(supabase: SupabaseClient, unitId: string, spec: ReportSectionSpec | null, year = EVAL_YEAR, extra?: Pick<UnitNow, "uploads" | "draftAt">): Promise<string[]> {
  const evalKind = evalKindOfUnit(unitId);
  if (!spec?.ev || !evalKind) return [];
  try {
    const { files } = evSourceIds(spec);
    const [{ data: fileRows }, { data: matchRows }, { data: unitRow }, { data: kindRow }] = await Promise.all([
      files.length ? supabase.from("eval_materials").select("id, file_name, parser_version, parsed_chars, ai_excluded, eval_unit_id, unit_ids, doc_type, is_evidence, scanned").in("id", files) : Promise.resolve({ data: [] }),
      supabase.from("eval_unit_cards").select("card_id, eval_no, status").eq("eval_unit_id", unitId).eq("year", year),
      // 설정 줄은 화면 한 렌더에 한 번(lib/evals/request-reads.ts — 칸은 pages·guide·evals·평가구분 guide만 씀)
      readUnitSettingsRow(supabase, unitId, year).then((r) => ({ data: r.data as { pages?: number | string | null; guide?: string | null; evals?: unknown } | null })),
      readKindSettingsRow(supabase, evalKind, year).then((r) => ({ data: r.data as { guide?: string | null } | null })),
    ]);
    const conf = await confirmedOf(supabase, (matchRows ?? []) as EvalMatchRow[]);
    if (!conf.ok) return [];
    const now: UnitNow = {
      files: ((fileRows ?? []) as Array<{ id: string; file_name: string; parser_version: string | null; parsed_chars: number | null; ai_excluded?: boolean; eval_unit_id: string | null; unit_ids?: string[] | null; doc_type?: number | null; is_evidence?: boolean | null; scanned?: boolean | null }>).map((r) => ({
        id: String(r.id),
        name: r.file_name,
        stamp: stampChars(fileStamp(r.parser_version, r.parsed_chars)),
        ...(r.ai_excluded === true ? { aiExcluded: true } : {}),
        ...(unitIdFor(scopeOfRow(r), unitId) === undefined ? { outOfScope: true } : {}),
        // 지금 칸으로 본 숫자 근거 여부(글은 읽지 않음 — 옛 그림 설명 글은 쓸 때 기록을 남기지 않아 견주지 않음, lib/evals/assemble.ts)
        evidence: materialIsEvidence({ doc_type: Number(r.doc_type), is_evidence: r.is_evidence === true, scanned: r.scanned === true }),
      })),
      ledgers: conf.ledgers.map((l) => ({ id: l.id, taskNo: l.taskNo, title: l.title, dataRev: Number(l.dataRev ?? 0) })),
      pages: unitRow?.pages === null || unitRow?.pages === undefined ? null : Number(unitRow.pages),
      guides: { kind: guideHash(kindRow?.guide), unit: guideHash(unitRow?.guide) },
      ...(unitRow ? { items: evItemsMeta(readEvalItems(unitRow.evals)) } : {}),
      // 집필 뒤 올린 숫자 근거 파일(「자료 반영 고치기」 안내 — lib/evals/changed.ts, 2026-12-07)
      ...(extra ?? {}),
    };
    return changedLines(withStampChars(spec), now);
  } catch (e) {
    console.error("loadUnitChanges", unitId, e);
    return [];
  }
}
