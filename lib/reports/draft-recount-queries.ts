// 저장된 과제별 초안의 숫자 근거 글 읽기(2026-11-16 시큐어 코딩 2차 점검 후속 — 다시 세기는 draft-recount.ts).
// prepareDraft(app/(app)/reports/cards/draft-prepare.ts)를 직접 고침·되돌리기처럼 초안 근거 목록(spec.sources·priorKeys)으로 부를 때와 같은 규칙으로 known을 만듭니다:
// 카드 전용 자료·연결(확정)한 보고서 추가자료의 읽은 글 + 전년 절(주요사업) + 실사 답변 평가 근거 + 이 과제에 연결된 2025 절·실사 조각
// (+ 경영관리: 그 지표 2025 보고서·핵심공통항목 + 고른 주요사업 원장·붙임·가린 초안 글). 모두 로그인 사용자 권한(RLS·DB 함수)으로 읽음.
// 다른 점: 첨부는 올릴 때 읽어 둔 글(parsed_text)만 쓰고 여기서 새로 읽지 않음(화면을 열 때 파일 파싱·그림 설명 호출이 없게) — 못 읽은 첨부는 빠져 없는 숫자가 더 잡히는 쪽.
// 그림 판독 사람 확인(image_reads)은 만들 때처럼 글에 반영(lib/ai/material-text.ts withImageChecks — 확인 전 구간은 「그림 판독·확인 전」으로 셈, 2026-12-07)
// 실패하면 막힘(2026-11-17 3차): 화면은 recountStored·recountSubmitCards·recountLayoutItems만 부르고, 근거 읽기·다시 세기가 던지면 저장값을 그대로 믿지 않고
// 「없는 숫자 확인 불가」(draft-recount.ts recountFailed)로 둠 — 이 모듈의 함수는 던지지 않음(오류는 서버 로그 한 줄)
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { type SelectKeys, loadMethodChunks, loadSelectKeysFor } from "../ai/context.ts";
import { readImageChecks } from "../ai/image-reads.ts";
import { withImageChecks } from "../ai/material-text.ts";
import { runPool } from "../ai/pool.ts";
import { isMgmtCard } from "../cards/mgmt-card.ts";
import { type EvalKind, evalKindOfUnit } from "../evals/kinds.ts";
import { readCardLedgers, readKindSettingsRow, readUnitSettingsRow } from "../evals/request-reads.ts";
import { scopeOfRow, unitIdFor } from "../evals/scope.ts";
import { type KindSettingsDbRow, type KindSettingsView, type UnitSettingsDbRow, type UnitSettingsView, toKindView, toUnitView } from "../evals/settings.ts";
import { isoDay } from "../format.ts";
import { buildBundle, relevantRefs } from "../knowledge/bundle.ts";
import { selectPurposes, selectTrackOn } from "../knowledge/select.ts";
import { trackSpecOfUnit } from "../tracks/index.ts";
import type { KnowledgeRef } from "../ai/writer.ts";
import { loadScopeKeys } from "../prep/scope-queries.ts";
import { yearActuals } from "./actuals.ts";
import { type RecountView, evSourceIds, recountDraft, recountFailed, specIssue } from "./draft-recount.ts";
import { specSources } from "./draft-sources.ts";
import { type LensPre, type LensScope, type LensShared, loadLens, loadLensScopes, loadLensShared, trackChunks } from "./lens-queries.ts";
import type { LensRef } from "./lens.ts";
import { fileRelation } from "./material-match.ts";
import { bizMaterials } from "./mg-biz.ts";
import { BIZ_TEXT_MAX, type BizRefText, loadBizRefTexts } from "./mg-biz-queries.ts";
import { loadMgNumberEvidence } from "./mg-queries.ts";
import { reportUnitOf } from "./mg-items.ts";
import type { PriorPick, PriorSection } from "./prior.ts";
import { loadPriorSections } from "./prior-queries.ts";
import { type ReportFile, type ReportSectionSpec, draftEvidence } from "./section.ts";
import type { SubmitCard } from "./submission.ts";

/** 다시 세기에 쓰는 카드 한 장(cards 행 — eval_unit_id는 원장 지표, 경평 보고서 지표는 reportUnitOf로 셈) */
export interface RecountCard {
  id: string;
  eval_unit_id: string;
  task_no: string | null;
  team_id: number | string | null;
  data: unknown;
}

/**
 * 화면이 이미 읽은 값(같은 것을 다시 읽지 않음) — reportId는 이 카드가 속한 부서 보고서(없으면 null, 안 주면 여기서 찾음).
 * 약속(Promise)으로 주면 다른 읽기와 겹쳐 기다림(과제별 초안 화면이 평가 관점·전년 절을 다 읽기 전에 다시 세기를 시작 — 2026-12-08 속도 2단계).
 * lensPre = lens를 안 줄 때 loadLens에 넘길 평가단위 공통 근거·대응표 키, linked = 이 과제 대응표 키(auto·confirmed, 유형 무관 — loadScopeKeys와 같은 값)
 */
export interface RecountPre {
  lens?: LensRef[] | Promise<LensRef[]>;
  lensPre?: LensPre;
  linked?: string[] | Promise<string[]>;
  priorSections?: PriorSection[] | Promise<PriorSection[]>;
  reportId?: number | null | Promise<number | null>;
  /** 경영관리: 그 지표 2025 보고서 숫자 근거(loadMgNumberEvidence — 같은 지표 과제 여럿을 셀 때 한 번만 읽음) */
  mgNumbers?: string;
}

interface TextRow {
  id: number | string;
  file_name: string;
  parsed_text: string | null;
  parse_status: string | null;
  image_reads?: unknown;
}

/** 읽어 둔 글에 그림 판독 사람 확인을 반영(만들 때 draft-prepare.ts·prepare-unit.ts와 같은 셈) */
const checkedText = (r: { parsed_text: string | null; image_reads?: unknown }) => withImageChecks(r.parsed_text ?? "", readImageChecks(r.image_reads));

/** 읽어 둔 글이 있는 자료만(읽기 실패는 prepareDraft처럼 뺌) */
const readable = (rows: TextRow[] | null) => (rows ?? []).filter((r) => r.parse_status !== "failed" && typeof r.parsed_text === "string");

/** 카드 전용 자료·보고서 추가자료(이 카드·이 보고서 소속만 — prepareDraft와 같은 조건)와 이 과제에 연결(확정)한 추가자료 → 숫자 근거 여부가 붙은 첨부 */
async function loadFiles(supabase: SupabaseClient, card: RecountCard, year: number, ids: { card: string[]; report: string[] }, pre: RecountPre): Promise<ReportFile[]> {
  const cardRows = ids.card.length ? readable((await supabase.from("card_materials").select("id, file_name, parsed_text, parse_status, image_reads").eq("card_id", card.id).in("id", ids.card)).data as TextRow[] | null) : [];
  let reportRows: TextRow[] = [];
  let confirmed = new Set<string>();
  if (ids.report.length) {
    const reportId = pre.reportId !== undefined ? await pre.reportId : ((await supabase.from("reports").select("id").eq("eval_unit_id", reportUnitOf(card)).eq("team_id", card.team_id).eq("year", year).maybeSingle()).data?.id ?? null);
    if (reportId != null) {
      const [{ data: rows }, { data: links }] = await Promise.all([
        supabase.from("report_materials").select("id, file_name, parsed_text, parse_status, image_reads").eq("report_id", reportId).in("id", ids.report),
        supabase.from("report_material_cards").select("material_id").eq("card_id", card.id).eq("status", "confirmed").in("material_id", ids.report),
      ]);
      reportRows = readable(rows as TextRow[] | null);
      confirmed = new Set((links ?? []).map((l: { material_id: unknown }) => String(l.material_id)));
    }
  }
  const docs = [...cardRows.map((r) => ({ id: String(r.id), kind: "card" as const, name: r.file_name, text: checkedText(r) })), ...reportRows.map((r) => ({ id: String(r.id), kind: "report" as const, name: r.file_name, text: checkedText(r) }))];
  return docs.map((d) => ({ ...d, ...fileRelation(d, confirmed) }));
}

/** 고른 주요사업 초안(DB 함수 한 번 상한씩) — prepareDraft loadBizRefsChunked와 같음 */
async function loadBizTexts(supabase: SupabaseClient, cardId: string, year: number, ids: string[]): Promise<BizRefText[]> {
  const out: BizRefText[] = [];
  for (let i = 0; i < ids.length; i += BIZ_TEXT_MAX) out.push(...(await loadBizRefTexts(supabase, cardId, year, ids.slice(i, i + BIZ_TEXT_MAX))));
  return out;
}

/**
 * 이 과제에 연결된 공통 지식 조각(숫자 근거) — 만들 때(prepareDraft)의 relevantRefs(loadCardBundle(…, "report"))와 같은 값:
 * relevantRefs는 층(buildBundle)에 든 조각 중 대응표 키만 고르고, 선별 방식(applySelection)도 선별 전 층·같은 키를 써서 선별 결과·과제 목록 행(task_map)·
 * 외부 컨설팅 의견(층에 안 듦 — layerOf)은 값에 영향이 없어 읽지 않음. 대응표 키가 없으면 빈 목록이라 조각도 안 읽음(2026-12-08 속도 2단계)
 */
async function linkedRefs(supabase: SupabaseClient, ref: { id: string; evalUnitId: string; data: unknown }, linked: string[]): Promise<KnowledgeRef[]> {
  if (!linked.length) return [];
  const [chunks, method] = await Promise.all([trackChunks(supabase, ref.evalUnitId), loadMethodChunks(supabase)]);
  // 트랙 조각 + 그 트랙 조각에 없는 작성 방법론 조각(loadCardBundle의 withMethod와 같음)
  const have = new Set(chunks.map((c) => c.chunk_key));
  return relevantRefs(buildBundle([...chunks, ...method.filter((c) => !have.has(c.chunk_key))], ref as Parameters<typeof buildBundle>[1], linked, null, "report"));
}

/** 저장된 초안 하나의 숫자 근거 글(known)과 그 초안의 첨부(files — 지금 연결 상태·그림 설명 판정) — draft-recount.ts recountDraft에 넘김 */
export async function loadDraftKnown(supabase: SupabaseClient, card: RecountCard, spec: ReportSectionSpec, year: number, pre: RecountPre = {}): Promise<{ known: string; files: ReportFile[] }> {
  const src = specSources(spec.sources, spec.priorKeys);
  const ids = { card: [...new Set(src.card)], report: [...new Set(src.report)] };
  const mg = isMgmtCard(card.data);
  const bizIds = mg ? [...new Set(src.biz ?? [])] : [];
  // 만들 때(prepareDraft)와 같게: 평가 관점·전년 절·2025 숫자 근거는 경평 보고서 지표(reportUnitOf — 옮긴 카드는 옮긴 지표), 공통 지식 연결 조각은 원장 지표
  const ru = reportUnitOf(card);
  const ref = { id: card.id, evalUnitId: card.eval_unit_id, data: card.data };
  const [files, lens, refs, priorSections, mgNumbers, bizRefs] = await Promise.all([
    loadFiles(supabase, card, year, ids, pre),
    pre.lens ?? loadLens(supabase, { ...ref, evalUnitId: ru }, pre.lensPre),
    Promise.resolve(pre.linked ?? loadScopeKeys(supabase, card.id)).then((linked) => linkedRefs(supabase, ref, linked)),
    mg ? Promise.resolve([] as PriorSection[]) : (pre.priorSections ?? loadPriorSections(supabase as Parameters<typeof loadPriorSections>[0], ru)),
    mg ? (pre.mgNumbers ?? loadMgNumberEvidence(supabase, ru)) : Promise.resolve(""),
    bizIds.length ? loadBizTexts(supabase, card.id, year, bizIds) : Promise.resolve([] as BizRefText[]),
  ]);
  // 전년 절: 초안 근거 목록의 키(최대 2개 — prepareDraft와 같음, 이 사업 절만)
  const prior: PriorPick[] = [...new Set(src.prior ?? [])]
    .slice(0, 2)
    .flatMap((key) => priorSections.filter((s) => s.key === key).slice(0, 1))
    .map((section) => ({ section, score: 0 }));
  const actuals = yearActuals(card.data, isoDay(), mg ? { wide: true } : {});
  const ev = draftEvidence(files, prior, lens, actuals, refs);
  if (!mg) return { known: ev.known, files };
  const biz = bizRefs.length ? bizMaterials(bizRefs) : null;
  return { known: [ev.known, mgNumbers, ...(biz ? [biz.known] : [])].join("\n"), files: [...files, ...(biz?.docs ?? [])] };
}

/** 저장값(unknown_numbers·warnings) — 그대로 넘기면 됨 */
export interface StoredCheck {
  unknown: unknown;
  warnings: readonly string[];
}

/**
 * 저장된 초안 하나를 다시 셈(과제별 초안 화면·검토용 HTML·여러 장 다시 세기 공용). 모양 검사에 걸리면 근거를 읽지 않고, 근거 읽기·다시 세기가 던지면
 * 저장값을 그대로 믿지 않고 「없는 숫자 확인 불가」(막힘). 던지지 않음 — 오류는 서버 로그 한 줄(카드 id만, 초안 글은 남기지 않음)
 */
export async function recountStored(supabase: SupabaseClient, card: RecountCard, spec: ReportSectionSpec, year: number, stored: StoredCheck, pre: RecountPre = {}): Promise<RecountView> {
  const issue = specIssue(spec);
  if (issue) return recountFailed(stored, issue);
  let read: Awaited<ReturnType<typeof loadDraftKnown>>;
  try {
    read = await loadDraftKnown(supabase, card, spec, year, pre);
  } catch (e) {
    console.error("recountStored known", card.id, e);
    return recountFailed(stored, "근거 자료를 읽지 못함", e);
  }
  const v = recountDraft(spec, card.data, read.known, stored, read.files);
  if (v.error !== undefined) console.error("recountStored", card.id, v.error);
  return v;
}

/** 과제 여러 장을 다시 셀 때 동시에 읽는 과제 수(과제 하나가 근거 읽기 여러 번) */
const RECOUNT_CONCURRENCY = 4;

/** 다시 센 과제(보고서 검토) — recountFail이 있으면 저장값만 보이고 「없는 숫자 확인 불가」 */
export type RecountedSubmitCard = SubmitCard & { recountFail?: string };

/**
 * 부서 보고서 하나(같은 사업·부서·연도)의 과제별 초안 묶음(loadSubmitCards)의 없는 숫자를 다시 셈 — 보고서 검토 화면(/reports/[id])의 점선·확인 목록 건수.
 * 초안(spec)이 있는 과제만, 카드 글은 한 번에, 전년 절(주요사업)·2025 보고서 숫자 근거(경영관리)는 한 번 읽음.
 * 실패하면 막힘: 모양 검사에 걸린 초안은 spec을 빼고(초안 있음 표시는 남김 — hasSpec) 그리지 않으며, 다시 세지 못한 과제는 recountFail(저장값만)
 */
export async function recountSubmitCards(supabase: SupabaseClient, report: { id: number; evalUnitId: string; teamId: number; year: number }, cards: SubmitCard[]): Promise<RecountedSubmitCard[]> {
  const drafted = cards.filter((c) => c.draft?.spec);
  if (!drafted.length) return cards;
  const mg = report.evalUnitId.startsWith("MG-");
  // 미리 읽기가 실패하면 null — 모든 장이 「근거 자료를 읽지 못함」(막힘)
  let pre: { dataOf: Map<string, { data: unknown; eval_unit_id: string; task_no: string | null }>; priorSections: PriorSection[]; mgNumbers?: string } | null;
  try {
    const [{ data }, priorSections, mgNumbers] = await Promise.all([
      supabase.from("cards").select("id, data, eval_unit_id, task_no").in("id", drafted.map((c) => c.id)),
      mg ? Promise.resolve([] as PriorSection[]) : loadPriorSections(supabase as Parameters<typeof loadPriorSections>[0], report.evalUnitId),
      mg ? loadMgNumberEvidence(supabase, report.evalUnitId) : Promise.resolve(undefined),
    ]);
    pre = { dataOf: new Map(((data ?? []) as Array<{ id: string; data: unknown; eval_unit_id: string; task_no: string | null }>).map((x) => [x.id, x])), priorSections, ...(mgNumbers !== undefined ? { mgNumbers } : {}) };
  } catch (e) {
    console.error("recountSubmitCards pre", report.id, e);
    pre = null;
  }
  const views = await runPool(
    drafted,
    RECOUNT_CONCURRENCY,
    async (c): Promise<RecountView> => {
      const stored = { unknown: c.draft?.unknownNumbers, warnings: [] };
      if (!pre) return recountFailed(stored, "근거 자료를 읽지 못함");
      if (!pre.dataOf.has(c.id)) return recountFailed(stored, "카드 글을 읽지 못함");
      const row = pre.dataOf.get(c.id)!;
      const card: RecountCard = { id: c.id, eval_unit_id: row.eval_unit_id, task_no: row.task_no, team_id: report.teamId, data: row.data };
      return recountStored(supabase, card, c.draft!.spec!, report.year, stored, { priorSections: pre.priorSections, reportId: report.id, ...(pre.mgNumbers !== undefined ? { mgNumbers: pre.mgNumbers } : {}) });
    },
    { onError: (e, i) => console.error("recountSubmitCards", drafted[i]?.id, e) },
  );
  const byId = new Map(drafted.map((c, i) => [c.id, views[i] ?? recountFailed({ unknown: c.draft?.unknownNumbers, warnings: [] }, "다시 세다가 오류가 남")]));
  return cards.map((c) => {
    const v = byId.get(c.id);
    if (!v || !c.draft?.spec) return c;
    // 모양 검사에 걸린 초안은 그리지 않음 — 제출 판정은 초안 있음으로 셈(spec 대신 hasSpec)
    const draft = specIssue(c.draft.spec) ? { ...c.draft, spec: null, hasSpec: true } : c.draft;
    return { ...c, draft: { ...draft, unknownNumbers: v.unknown }, ...(v.failed ? { recountFail: v.failed } : {}) };
  });
}

/** 사업 조판 과제(목차 + 과제별 초안 — unit-layout-queries.ts loadBusinessItems)에서 다시 세기에 쓰는 것 */
export interface LayoutRecountItem {
  cardId: string;
  spec: ReportSectionSpec | null;
  unknownNumbers?: string[];
}

/**
 * 사업 조판(/reports/business/<지표>) 과제들의 없는 숫자를 다시 셈(동시 RECOUNT_CONCURRENCY장) → 과제 id별 보기. 초안이 없는 과제는 빠짐.
 * 카드 글·팀(부서 보고서 id)·전년 절(주요사업)·2025 보고서 숫자 근거(경영관리)는 한 번씩만 읽음. 던지지 않음(실패한 장은 recountFailed)
 */
export async function recountLayoutItems(supabase: SupabaseClient, unit: string, year: number, items: readonly LayoutRecountItem[]): Promise<Map<string, RecountView>> {
  const drafted = items.filter((it) => it.spec);
  const out = new Map<string, RecountView>();
  if (!drafted.length) return out;
  const mg = unit.startsWith("MG-");
  // 미리 읽기가 실패하면 null — 모든 장이 「근거 자료를 읽지 못함」(막힘)
  // 평가 관점의 평가단위 공통 근거(평가 기준·집행 의견·유관기관 사례 등)와 과제별 대응표 키도 한 번씩(2026-12-08 속도 2단계 — 예전에는 과제마다 다시 읽음)
  // 선별 방식(KNOWLEDGE_SELECT에 report, 이 트랙이 KNOWLEDGE_SELECT_TRACKS에 듦)이면 평가 관점 선별의 선별 결과 키·뺌 행도 과제 전체를 한 번에
  // (속도 3단계 T3 — 예전에는 과제마다 2질의). 꺼져 있으면 안 읽음(dbSelection이 같은 판정으로 표를 안 읽고 돌아감)
  const ids = drafted.map((it) => it.cardId);
  let pre: { cardOf: Map<string, { team_id: number | string | null; data: unknown; eval_unit_id: string; task_no: string | null }>; reportOf: Map<string, number>; priorSections: PriorSection[]; mgNumbers?: string; shared: LensShared; scopes: Map<string, LensScope>; selects: Map<string, SelectKeys> | null } | null;
  try {
    const [{ data: cards }, { data: reports }, priorSections, mgNumbers, shared, scopes, selects] = await Promise.all([
      supabase.from("cards").select("id, team_id, data, eval_unit_id, task_no").in("id", ids),
      supabase.from("reports").select("id, team_id").eq("eval_unit_id", unit).eq("year", year),
      mg ? Promise.resolve([] as PriorSection[]) : loadPriorSections(supabase as Parameters<typeof loadPriorSections>[0], unit),
      mg ? loadMgNumberEvidence(supabase, unit) : Promise.resolve(undefined),
      loadLensShared(supabase, unit),
      loadLensScopes(supabase, ids),
      selectPurposes(process.env.KNOWLEDGE_SELECT).has("report") && selectTrackOn(process.env.KNOWLEDGE_SELECT_TRACKS, trackSpecOfUnit(unit).id, "report") ? loadSelectKeysFor(supabase, ids) : Promise.resolve(null),
    ]);
    pre = {
      shared,
      scopes,
      selects,
      cardOf: new Map(((cards ?? []) as Array<{ id: string; team_id: number | string | null; data: unknown; eval_unit_id: string; task_no: string | null }>).map((c) => [String(c.id), c])),
      reportOf: new Map(((reports ?? []) as Array<{ id: number; team_id: number | string | null }>).map((r) => [String(r.team_id), Number(r.id)])),
      priorSections,
      ...(mgNumbers !== undefined ? { mgNumbers } : {}),
    };
  } catch (e) {
    console.error("recountLayoutItems pre", unit, e);
    pre = null;
  }
  const views = await runPool(
    drafted,
    RECOUNT_CONCURRENCY,
    async (it): Promise<RecountView> => {
      const stored = { unknown: it.unknownNumbers, warnings: [] };
      if (!pre) return recountFailed(stored, "근거 자료를 읽지 못함");
      const row = pre.cardOf.get(it.cardId);
      if (!row) return recountFailed(stored, "카드 글을 읽지 못함");
      const card: RecountCard = { id: it.cardId, eval_unit_id: row.eval_unit_id, task_no: row.task_no, team_id: row.team_id, data: row.data };
      const scope = pre.scopes.get(it.cardId) ?? { all: [], lens: [] };
      return recountStored(supabase, card, it.spec!, year, stored, {
        priorSections: pre.priorSections,
        reportId: pre.reportOf.get(String(row.team_id)) ?? null,
        lensPre: { shared: pre.shared, scope, ...(pre.selects ? { select: pre.selects.get(it.cardId) ?? { keys: [], rejected: new Set<string>() } } : {}) },
        linked: scope.all,
        ...(pre.mgNumbers !== undefined ? { mgNumbers: pre.mgNumbers } : {}),
      });
    },
    { onError: (e, i) => console.error("recountLayoutItems", drafted[i]?.cardId, e) },
  );
  drafted.forEach((it, i) => out.set(it.cardId, views[i] ?? recountFailed({ unknown: it.unknownNumbers, warnings: [] }, "다시 세다가 오류가 남")));
  return out;
}

// ---------------------------------------------------------------------------
// 평가구분 지표 초안(eval_unit_drafts — 동반성장 비계량, 회차 3). 카드 경로(loadDraftKnown·recountStored)는 그대로 두고 지표용을 따로 둠.
// 만들 때 = 다시 셀 때: 여기서는 초안 근거 목록(spec.sources의 eval 파일·spec.ev.cards 매칭 원장)이 가리키는 재료만 사용자 권한으로 읽고,
// 숫자 근거 글(known)·엔진 카드 JSON은 지표 준비 함수(app/(app)/evals/prepare-unit.ts)가 만들 때 쓴 순수 조립(lib/evals/known.ts evKnown 등)을 build로 받아 같게 만듦.
// 공통 지식·카드 전용 자료·경평 초안은 읽지 않음(금기 4 — 원장은 rpc eval_card_ledgers의 JSON만)

/** 지표 초안 근거 파일 한 개(eval_materials — 읽어 둔 글이 있는 것만, 범위에 이 지표가 든 것 또는 평가구분 공통) */
export interface UnitRecountFile {
  id: string;
  name: string;
  text: string;
  /** 자료 종류(1~7 — lib/evals/files.ts EVAL_DOC_TYPES) */
  docType: number;
  isEvidence: boolean;
  scanned: boolean;
  /** null = 평가구분 공통 */
  unitId: string | null;
}

/** 확정 매칭 원장 한 장(rpc eval_card_ledgers 행 + 근거 목록의 평가내용 번호·쓸 때 data_rev) */
export interface UnitRecountLedger {
  id: string;
  uid: string;
  taskNo: string;
  title: string;
  teamName: string | null;
  evalUnitId: string;
  data: unknown;
  /** 지금 data_rev */
  dataRev: number;
  /** 쓸 때 data_rev(spec.ev.cards) — 다르면 집필 뒤 원장이 바뀜 */
  savedRev: number;
  evalNo?: number;
}

/** 지표 초안 하나를 다시 셀 재료 */
export interface UnitRecountInputs {
  unitId: string;
  evalKind: EvalKind;
  year: number;
  /** 지표 설정(없거나 못 읽으면 null) */
  unit: UnitSettingsView | null;
  /** 평가구분 설정(없으면 null) */
  kind: KindSettingsView | null;
  /** 근거 목록 순서(근거 목록에 있어도 다른 지표·다른 평가구분·다른 연도·읽은 글 없는 파일은 빠짐) */
  files: UnitRecountFile[];
  /** 근거 목록 순서(보관·권한 밖이라 rpc가 안 준 카드는 빠짐) */
  ledgers: UnitRecountLedger[];
}

/** 만들 때와 같은 순수 조립: 재료 → 숫자 근거 글(known — 집필 점검에 넘긴 것과 같은 글)·엔진이 받은 카드 JSON */
export type UnitKnownBuild = (x: UnitRecountInputs) => { known: string; card: unknown };

interface EvalFileRow {
  id: string;
  file_name: string;
  parsed_text: string | null;
  parse_status: string | null;
  image_reads?: unknown;
  doc_type: number;
  is_evidence: boolean;
  scanned: boolean;
  eval_unit_id: string | null;
  unit_ids?: string[] | null;
}

interface LedgerRow {
  id: string;
  uid: string;
  task_no: string;
  title: string;
  team_name: string | null;
  eval_unit_id: string;
  data: unknown;
  data_rev: number;
}

/** DB 오류는 던짐(부르는 쪽 recountUnitStored가 막힘으로 바꿈) */
function must<T>(r: { data: T | null; error: { message: string } | null }, what: string): T | null {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

/** 지표 초안 근거 목록이 가리키는 재료 읽기(사용자 권한 — RLS·DB 함수가 거름, 설정 줄·원장은 화면 한 렌더에 한 번 — lib/evals/request-reads.ts). 오류면 던짐 */
export async function loadUnitRecountInputs(supabase: SupabaseClient, unitId: string, spec: ReportSectionSpec, year: number): Promise<UnitRecountInputs> {
  const evalKind = evalKindOfUnit(unitId);
  if (!evalKind) throw new Error("평가구분 지표가 아님");
  const src = evSourceIds(spec);
  const [unitRow, kindRow, fileRows, ledgerRows] = await Promise.all([
    readUnitSettingsRow(supabase, unitId, year).then((r) => must(r, "지표 설정")),
    readKindSettingsRow(supabase, evalKind, year).then((r) => must(r, "평가구분 설정")),
    src.files.length
      ? supabase.from("eval_materials").select("id, file_name, parsed_text, parse_status, image_reads, doc_type, is_evidence, scanned, eval_unit_id, unit_ids").eq("kind", evalKind).eq("year", year).in("id", src.files).then((r) => must(r, "자료 파일"))
      : Promise.resolve([]),
    src.cards.length ? readCardLedgers(supabase, src.cards.map((c) => c.id)).then((r) => must(r, "매칭 원장")) : Promise.resolve([]),
  ]);
  const fileOf = new Map(((fileRows ?? []) as EvalFileRow[]).map((r) => [String(r.id), r]));
  const files = src.files.flatMap((id): UnitRecountFile[] => {
    const r = fileOf.get(id);
    // 범위 밖 파일 id는 근거가 아님(범위에 이 지표가 든 것 + 평가구분 공통만 — 만들 때 prepareUnitDraft와 같은 unitIdFor), 읽기 실패·읽은 글 없음은 prepareDraft처럼 뺌
    const at = r ? unitIdFor(scopeOfRow(r), unitId) : undefined;
    if (!r || at === undefined || r.parse_status === "failed" || typeof r.parsed_text !== "string") return [];
    return [{ id, name: r.file_name, text: checkedText(r), docType: Number(r.doc_type), isEvidence: r.is_evidence === true, scanned: r.scanned === true, unitId: at }];
  });
  const ledgerOf = new Map(((ledgerRows ?? []) as LedgerRow[]).map((r) => [String(r.id), r]));
  const ledgers = src.cards.flatMap((c): UnitRecountLedger[] => {
    const r = ledgerOf.get(c.id);
    if (!r) return [];
    return [{ id: c.id, uid: String(r.uid), taskNo: r.task_no, title: r.title, teamName: r.team_name, evalUnitId: r.eval_unit_id, data: r.data, dataRev: Number(r.data_rev), savedRev: c.rev, ...(c.evalNo !== undefined ? { evalNo: c.evalNo } : {}) }];
  });
  return {
    unitId,
    evalKind,
    year,
    unit: unitRow ? toUnitView(unitRow as unknown as UnitSettingsDbRow) : null,
    kind: kindRow ? toKindView(evalKind, kindRow as KindSettingsDbRow) : null,
    files,
    ledgers,
  };
}

/**
 * 저장된 지표 초안 하나를 다시 셈(지표 초안 화면·내려받기용 — recountStored의 지표판). 모양 검사에 걸리면 재료를 읽지 않고, 재료 읽기·조립·다시 세기가 던지면
 * 저장값을 그대로 믿지 않고 「없는 숫자 확인 불가」(막힘). 던지지 않음 — 오류는 서버 로그 한 줄(지표 id만)
 */
export async function recountUnitStored(supabase: SupabaseClient, unitId: string, spec: ReportSectionSpec, year: number, stored: StoredCheck, build: UnitKnownBuild): Promise<RecountView> {
  const issue = specIssue(spec);
  if (issue) return recountFailed(stored, issue);
  let made: { known: string; card: unknown };
  try {
    made = build(await loadUnitRecountInputs(supabase, unitId, spec, year));
  } catch (e) {
    console.error("recountUnitStored known", unitId, e);
    return recountFailed(stored, "근거 자료를 읽지 못함", e);
  }
  const v = recountDraft(spec, made.card, made.known, stored);
  if (v.error !== undefined) console.error("recountUnitStored", unitId, v.error);
  return v;
}
