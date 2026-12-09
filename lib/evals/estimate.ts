// 평가구분 지표 요청 크기 어림(XFILE 계약 §3.4·계획 §4). 따로 식을 두지 않고 실제 요청을 만드는 함수로 글을 만들어 길이를 잼(1자 = 1토큰 — lib/ai/budget.ts checkBudget과 같은 셈):
// 구성안 = outlineSystem + mgOutlineAsk 요청 글(도식 후보는 준비 쪽과 같은 sectionHints(evHintInput)), 집필 = reportSystem + mgDraftAsk(자료 블록 stage draft — ⑦ 본문 뺌 + 저장된 구성안 글, 없으면 PLAN_ALLOWANCE),
// 블록 = 블록 시스템 글 + blockEditPrompt(근거 = 원장 묶음 카드 글 두 벌(cardOutline + inspectionCardText) + 숫자 근거 글 — 원장이 세 번 들어 원장이 많은 지표는 구성안보다 클 수 있음, 2026-12-09)
// + 분량 보강의 지표 작성 지침(fillLead) + 블록·요청 몫 BLOCK_ALLOWANCE(블록 고치기·질문·「다른 모양으로」·보강 모두 같은 근거라 하나로 셈).
// 입력은 준비 함수와 같은 조립(lib/evals/assemble.ts evAssemble)이라 구성안 어림 = 실제 요청(담당자 메모 500자 몫만 빠짐).
// lib/ai/run.ts를 불러와 server-only — 클라이언트 부품은 타입만 가져다 씀(import type).

import { INPUT_BUDGET } from "../ai/budget.ts";
import { inspectionCardText } from "../ai/inspect.ts";
import { type MgEngineSets, mgDraftAsk, mgOutlineAsk, outlineSystem, reportSystem } from "../ai/run.ts";
import { cardOutline } from "../ai/writer.ts";
import { compareUnitId } from "../cards/view.ts";
import { flattenHtmlTables } from "../knowledge/rich-text.ts";
import { fillFrom } from "../prompts/template.ts";
import { blockEditPrompt, promptText } from "../reports/block-edit.ts";
import type { Composition } from "../reports/composition.ts";
import { emptyBlock } from "../reports/mg-fill.ts";
import { mgHintOptions } from "../reports/mg-outline.ts";
import { type ReportFile, type ReportSectionSpec, sectionHints } from "../reports/section.ts";
import type { EvAssembled } from "./assemble.ts";
import { evHintInput } from "./hints.ts";
import { EVAL_YEAR } from "./kinds.ts";
import { PEER_DOC_TYPE, evModelText } from "./materials.ts";
import type { EvScope } from "./scope.ts";
import { type SizeRow, sizeLevel } from "./size-rows.ts";

// 표·등급 판정은 순수 모듈 size-rows.ts(클라이언트 부품도 씀) — 기존 import 자리를 위해 다시 내보냄
export { NEAR_RATIO, type SizeRow, blockedRows, sizeLevel } from "./size-rows.ts";

export interface UnitEstimate {
  unitId: string;
  /** 구성안 요청 = 시스템 + 요청 글(실제 조립 함수) */
  outline: number;
  /** 집필 요청 = 시스템 + 자료 블록(⑦ 본문 뺌) + 구성안 글(저장된 것, 없으면 어림 상수) */
  draft: number;
  /** 블록 고치기·질문·보강 요청 = 블록 시스템 + 근거(원장 카드 글 두 벌 + 숫자 근거 글) + 지표 작성 지침 + 블록·요청 몫(어림 상수) */
  block: number;
  /** max(outline, draft, block) — 계기·검사 기준 */
  total: number;
  /** total 쪽 요청의 풀이(fixed = 나머지 전부) */
  parts: { fixed: number; common: number; own: number; ledgers: number };
  /** 파일 id → 보내는 글자(절 나누기 + 표 평탄화) — 근거 자료 창 글자 수 */
  files: Record<string, number>;
  ratio: number;
  level: "ok" | "near" | "over";
  /** 아직 읽지 못한 파일 수(0자로 셈) */
  unread: number;
}

/** 가정 변경(미리보기·저장 전 검사) */
export type EstChange =
  | { add: { name: string; text: string; scope: EvScope; docType: number; isEvidence: boolean; scanned: boolean; evalNo: number } }
  | { set: { id: string; scope?: EvScope; aiExcluded?: boolean; docType?: number } }
  /** 파일 고르기 전: 그 범위 지표의 지금 크기·여유만 */
  | { scopeOnly: EvScope };

/**
 * 저장된 구성안이 없을 때 집필 요청의 「승인된 구성안」 글 몫(계획 §4.1). 2026-11-27 운영 구성안 6건(기관장평가 3·동반성장 3) 실측 5,169~12,861자 — 최대값 × 1.2(15,433)를 올림.
 * scripts/eval/est-check.ts가 다시 재서 최대값 × 1.2가 이 값을 넘으면 실패로 알림
 */
export const PLAN_ALLOWANCE = 15_500;

/**
 * 블록 요청의 「블록·요청」 몫(근거 절 밖 — 블록 JSON·앞뒤 블록 줄·사람 요청 2,000자(BLOCK_EDIT_LIMITS.request)·보강 사유와 보탤 사실). 실측이 아니라 그 합의 어림 —
 * 블록 요청 머리 틀 글은 빈 블록으로 실제로 만들어 따로 셈(blockSize)
 */
export const BLOCK_ALLOWANCE = 8_000;

/** 블록 요청 머리 틀 글을 재는 빈 초안(블록 하나 — 근거 절은 이 초안과 무관) */
const PROBE_SPEC: ReportSectionSpec = {
  version: 3,
  card: { id: "", taskNo: "", title: "" },
  business: { no: 0, name: "" },
  task: { no: "", title: "", bp: false },
  sub: { mark: "", title: "", markers: [] },
  rows: [],
  results: [],
  caption: "",
  blocks: [emptyBlock({ kind: "bullets", variant: "", label: "", purpose: "", cells: 1, materials: [], figures: [] })],
  module: 1,
};
/** 어림 선택값 — year: 요청 연도(도식 후보의 연도 표기, 없으면 EVAL_YEAR — 준비 함수와 같음), bare: 같은 입력을 원장 0건으로 조립한 값(있으면 parts.ledgers = 두 요청 글의 차) */
export interface EstimateOpts {
  year?: number;
  bare?: EvAssembled | null;
}

/** 엔진에 넘기는 첨부(lib/ai/run.ts reportFiles와 같은 모양 — 이름·글·관계·숫자 근거 여부) */
const askFiles = (a: EvAssembled): ReportFile[] => a.draftFiles.map((d) => ({ name: d.name, text: d.text, relation: d.relation, numberEvidence: d.numberEvidence }));

/** 구성안 요청 크기(callReportOutlineMg — 지표 갈래 callUnitOutline과 같은 입력, 메모 없음) */
function outlineSize(a: EvAssembled, sets: Required<MgEngineSets>, year: number): number {
  const h = evHintInput(a);
  const hints = sectionHints(h.card, [], h.files, a.lens, a.actuals, year, mgHintOptions(a.mg));
  const ask = mgOutlineAsk({ card: a.card, ctx: a.mg, year, lens: a.lens, actuals: a.actuals, hints, engine: { ...a.engine, sets }, hintInput: h });
  return outlineSystem(sets.outline.prompts).length + ask(askFiles(a)).length;
}

/**
 * 집필 요청 크기(callReportDraftMg — 지표 갈래 writeUnitDraftWork와 같은 입력). 구성안 근거에 없던 파일은 「구성안 뒤 추가된 자료」 줄로(approveUnitOutline revise — 근거 자료 창에서 다 고른 셈).
 * 구성안이 없으면 자료 블록 + PLAN_ALLOWANCE
 */
function draftSize(a: EvAssembled, sets: Required<MgEngineSets>, plan: Composition | null, year: number): number {
  const engine = { ...a.engineDraft, sets };
  const system = reportSystem(sets.draft.prompts).length;
  if (!plan?.mg) return system + engine.materials!(askFiles(a), a.mg.evals).length + "\n\n".length + PLAN_ALLOWANCE;
  const saved = new Set([...(plan.sources?.eval ?? []), ...(plan.sources?.card ?? []), ...(plan.sources?.report ?? [])]);
  const revise = { added: a.files.filter((f) => !saved.has(f.id)).map((f) => f.name), request: "" };
  return system + mgDraftAsk({ card: a.card, ctx: a.mg, year, lens: a.lens, actuals: a.actuals, plan, revise, engine })(askFiles(a)).length;
}

/**
 * 블록 요청 크기(edit-actions.ts runUnitBlockEdit·draft-write.ts 분량 보강 runMgFill과 같은 근거): 시스템(callReportBlock — 블록 묶음 system) + 근거 절·빈 블록 머리(blockEditPrompt) +
 * 지표 작성 지침(보강만 — tail 앞에 빈 줄 둘로) + BLOCK_ALLOWANCE. 초안과 무관(근거는 지금 재료로)
 */
function blockSize(a: EvAssembled, sets: Required<MgEngineSets>): number {
  const p = sets.block.prompts;
  const prompt = blockEditPrompt(p, PROBE_SPEC, { blockIndex: 0, kind: "edit", request: "", quote: "" }, { card: `${cardOutline(a.card)}\n${inspectionCardText(a.card)}`, extra: a.known });
  return fillFrom(p, "system", "system", {}).length + promptText(prompt).length + (a.fillLead ? a.fillLead.length + 2 : 0) + BLOCK_ALLOWANCE;
}

const sum = (xs: readonly number[]) => xs.reduce((n, x) => n + x, 0);

/** 지표 하나의 어림. unread는 부르는 쪽이 채움(조립 입력에는 읽은 파일만 듦 — 여기서는 0) */
export function estimateUnit(a: EvAssembled, sets: Required<MgEngineSets>, plan: Composition | null, opts: EstimateOpts = {}): UnitEstimate {
  const year = opts.year ?? EVAL_YEAR;
  const files = Object.fromEntries(a.files.map((f) => [f.id, evModelText(f, a.views.get(f.id)).length]));
  const outline = outlineSize(a, sets, year);
  const draft = draftSize(a, sets, plan, year);
  const block = blockSize(a, sets);
  const side = block > Math.max(outline, draft) ? "block" : draft > outline ? "draft" : "outline";
  const total = Math.max(outline, draft, block);
  // 풀이는 total 쪽 요청 기준 — 집필 쪽이면 ⑦ 파일은 본문이 없어 0, 블록 쪽이면 숫자 근거 글(known)에 든 파일만 원문(표 평탄화) 그대로
  const inKnown = new Set(a.draftFiles.filter((d) => d.numberEvidence || d.evRole === "target").map((d) => d.id));
  const sent = (f: EvAssembled["files"][number]) => (side === "block" ? (inKnown.has(f.id) ? flattenHtmlTables(f.text).length : 0) : side === "draft" && f.docType === PEER_DOC_TYPE ? 0 : files[f.id]);
  const common = sum(a.files.filter((f) => f.unitId === null).map(sent));
  const own = sum(a.files.filter((f) => f.unitId !== null).map(sent));
  const sizeOf = (x: EvAssembled) => (side === "block" ? blockSize(x, sets) : side === "draft" ? draftSize(x, sets, plan, year) : outlineSize(x, sets, year));
  const bare = opts.bare && a.meta.cards.length ? sizeOf(opts.bare) : total;
  const ledgers = Math.min(Math.max(0, total - bare), Math.max(0, total - common - own));
  return { unitId: a.unitId, outline, draft, block, total, parts: { fixed: total - common - own - ledgers, common, own, ledgers }, files, ratio: total / INPUT_BUDGET, level: sizeLevel(total), unread: 0 };
}

/**
 * 바꾸기 전후 표 — after에 든 지표마다 한 줄(바뀌지 않은 지표도 — before = after, before에 없으면 0). 여유가 적은 순(after 큰 순 → 지표 순).
 * before·after는 같은 지표 묶음(lib/evals/estimate-load.ts loadKindEstimates가 변경이 닿는 지표만 담음)
 */
export function sizeRows(before: readonly UnitEstimate[], after: readonly UnitEstimate[], labelOf: (id: string) => string): SizeRow[] {
  const was = new Map(before.map((e) => [e.unitId, e.total]));
  return after
    .map((e) => ({ unitId: e.unitId, label: labelOf(e.unitId), before: was.get(e.unitId) ?? 0, after: e.total, ratio: e.ratio, level: e.level }))
    .sort((x, y) => y.after - x.after || compareUnitId(x.unitId, y.unitId));
}

