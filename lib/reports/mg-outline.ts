// 경영관리 경평 초안 「구성안」(순수) — 카드 1장 → 평가내용·대주제·절(가·나·다) 골격 + 절마다 블록(설계 docs/plan/경영관리-경평초안-설계.md §7·§10).
// 주요사업 구성안(composition.ts)의 재료표·블록 정리·사람 편집을 그대로 쓰고, 다른 것만 여기: 골격(Composition.mg)·블록의 절 표지(PlanBlock.at)·
// 절 단위 점검·전년 보고서 골격(공통 지식 rpt25-mg-NN의 절 조각)·카드 ↔ 평가내용 첫 대응(추천 기본값 — 사람이 구성안에서 고름).
// 판면 어림·높이 예산은 쓰지 않음(쪽 수(작성분량)는 2026-10-12 확보, 판형·글자 규격 자료가 없고 2026-10-12 사용자 결정대로 경고까지만 — 설계 §7-3). AI 지시문은 resources/prompts/report-outline-mg/*.md.

import { z } from "zod";
import { dataText } from "../ai/envelope.ts";
import { type Descriptions, type PromptSet, type PromptSpec, described, fillFrom } from "../prompts/template.ts";
import { FIGURE_KINDS, FIGURE_POS, FIGURE_SIZES, type BlockKind, MG_BLOCK_KINDS, VARIANTS } from "./blocks.ts";
import { type DiagramHint, type HintOptions, mgVarietyIssues } from "./diagram-hints.ts";
import { COMPOSITION_LIMITS, type Composition, type CompositionEdit, FRAME_INPUT_SECTIONS, INSPECTION_INPUT_SECTIONS, MATERIAL_KINDS, type OutlineFile, PLAN_LAYOUTS, PLAN_SPANS, type PlanBlock, SPLIT_INPUT_SECTIONS, applyCompositionEdit, cleanMaterials, cleanPlanBlock, notEvidenceKind, notNumberEvidence } from "./composition.ts";
import { dropLoneSpans } from "./layout.ts";
import { MG_MAIN_STORIES, MG_STORIES, type MgMainStory, type MgStory } from "./frameworks-mg.ts";
import { matchName, shapeName, storyLabel } from "./frameworks.ts";
import { type FrameInput, type OutlineFrame, framePrompt } from "./framework-pick.ts";
import { hasFigure } from "./actuals.ts";
import { CLOSE_LABEL, isOutcomeTheme, outcomeRefs } from "./mg-outcomes.ts";
import { type FigureBundle, type MgBundle, materialBundle } from "./mg-bundles.ts";
import { MG_COVERAGE_STATES, type MgCloseTheme, type MgCoverage, type MgCoverageState, type MgOutcome, type MgPart, mgPartKey } from "./mg-types.ts";
import { MG_CARD_EVALS, MG_OUTSIDE_REPORT, MG_REPORT_MOVES, type MgItem, isNewItem, mgItemTag, to26 } from "./mg-items.ts";
import { type PdcaSkeleton, cleanStage, pdcaIssues } from "./mg-pdca.ts";
import { cleanConflicts, sameConflict } from "./mg-consistency.ts";
import { flattenHtmlTables } from "../knowledge/rich-text.ts";
import { cleanLine, clipLine, quoteFoundIn, sourceKey } from "./section.ts";
import { cleanChip, matchAxis } from "./split-axes.ts";
import type { LooseJson } from "../loose-json.ts";
import { isEvalUnitId } from "../evals/kinds.ts";

type Json = LooseJson;

/** 절·블록 상한 — 카드 1장이 평균 절 4.2개(분석 §5)라 넉넉히 */
export const MG_LIMITS = { parts: 8, blocks: 32 } as const;
/** 절·블록 상한의 모양 — 평가구분 지표는 지표 크기에 맞춘 값(lib/evals/engine.ts evLimits)을 인자로 줌. 인자를 안 주면 MG_LIMITS */
export interface MgLimits {
  parts: number;
  blocks: number;
}

/**
 * 재료 상한(2026-10-12 C6): 절 수 × 6개, 최소 주요사업과 같은 20개·최대 40개. 절 하나는 블록 3~6개가 보통이고(report-outline-mg/system.md) 블록마다 재료 1~2개라 절당 6개 안팎 —
 * 고정 20개일 때 절 4개인 8-1 구성안이 재료 20/20으로 꽉 차 뒤 절이 얇아졌음. 40개는 주요사업 상한의 두 배(요청이 이미 약 18만 자라 답 길이를 묶어 둠)
 */
export const mgMaterialCap = (parts: number) => Math.min(40, Math.max(COMPOSITION_LIMITS.materials, Math.round(parts) * 6));

// ---------------------------------------------------------------------------
// 전년 보고서 골격(공통 지식 rpt25-mg-NN — lib/knowledge/parsers/report25-mg.ts)

/** 전년 보고서의 절 하나 또는 절 없는 대주제 본문(mark 빈 글) */
export interface MgPriorSection {
  /** 조각 키 */
  key: string;
  /** 평가내용 번호 — 지표(unit)를 주고 읽으면 '26 편람 번호(mg-items.ts to26), 아니면 2025 연번 그대로 */
  evalNo: number;
  /** 2025 보고서 평가내용 번호(지표를 주고 읽었을 때만 — 출처 이름 「2025 보고서 평가내용 N」용) */
  evalNo2025?: number;
  evalTitle: string;
  themeNo: number;
  themeTitle: string;
  mark: string;
  title: string;
  /** 앞 대주제에 붙은 표지(BP 등)와 절 표지 */
  markers: string[];
  text: string;
  page: number | null;
}

/**
 * 조각 한 줄 → 전년 절(세부평가내용별 장의 절 report_section·절 없는 대주제 본문 detail_theme만 — 그 밖은 null).
 * unit(MG-N)을 주면 평가내용 번호를 '26 편람 번호로 옮기고(to26 — 2026-11-19 D1 안 2) 2025 번호는 evalNo2025에 남김
 */
export function toMgPriorSection(row: { chunk_key: string; text?: string | null; meta?: Json; report_page_2025?: number | null }, unit?: string): MgPriorSection | null {
  const m = row.meta ?? {};
  const evalNo = Number(m.eval_no);
  const themeNo = Number(m.theme_no);
  if (!Number.isInteger(evalNo) || evalNo < 1 || !Number.isInteger(themeNo) || themeNo < 1) return null;
  const detail = m.chapter === "detail";
  if (!detail && !(m.chapter === "detail_theme")) return null;
  // 절이 있는 대주제의 도입 글(has_sections)은 골격의 칸이 아님 — 절에 붙여 읽음(근거 글로는 씀)
  return {
    key: row.chunk_key,
    evalNo: unit ? to26(unit, evalNo) : evalNo,
    ...(unit ? { evalNo2025: evalNo } : {}),
    evalTitle: String(m.eval_title ?? ""),
    themeNo,
    themeTitle: String(m.theme_title ?? ""),
    mark: detail ? String(m.mark ?? "") : "",
    title: detail ? String(m.title ?? "") : "",
    markers: [...(Array.isArray(m.theme_markers) ? m.theme_markers : []), ...(Array.isArray(m.markers) ? m.markers : [])].map(String),
    text: String(row.text ?? ""),
    page: row.report_page_2025 ?? null,
  };
}

/**
 * 골격 글(요청·화면): 평가내용 → 대주제 → 절 제목 줄. items(편람 항목표 — '26 번호)를 주면 평가내용 줄은 항목표 순서·제목이고(수정·신설 표지, 2025 번호가 다르면 괄호),
 * 2025에 없는 신설 항목은 「대주제 하나를 새로」 줄과 2025 참고 절(짜임 참고 — 근거 아님)을 붙임. 없으면 예전 그대로(2025 골격만)
 */
export function skeletonLines(secs: MgPriorSection[], items?: readonly MgItem[]): string[] {
  if (items?.length) return itemSkeletonLines(secs, items);
  const out: string[] = [];
  let ev = -1;
  let th = "";
  for (const s of [...secs].sort(partOrder)) {
    if (s.evalNo !== ev) {
      ev = s.evalNo;
      th = "";
      out.push(`평가내용 ${s.evalNo}. ${s.evalTitle}`);
    }
    const t = `${s.evalNo}.${s.themeNo}`;
    if (t !== th) {
      th = t;
      out.push(`  대주제 ${s.themeNo}. ${s.themeTitle || "(제목 없음)"}${s.mark ? "" : " — 절 없이 대주제 본문"}`);
    }
    if (s.mark) out.push(`    ${s.mark}. ${s.title}`);
  }
  return out;
}

/** 항목표 기준 골격 줄(skeletonLines items) */
function itemSkeletonLines(secs: MgPriorSection[], items: readonly MgItem[]): string[] {
  const out: string[] = [];
  const sorted = [...secs].sort(partOrder);
  for (const it of items) {
    const tag = mgItemTag(it.kind);
    const moved = it.from2025 !== null && it.from2025 !== it.no ? ` (2025 평가내용 ${it.from2025})` : "";
    out.push(`평가내용 ${it.no}. ${it.title}${tag ? ` [${tag}]` : ""}${moved}`);
    const mine = sorted.filter((s) => s.evalNo === it.no);
    if (!mine.length) {
      out.push(`  (2025 보고서에 없음${isNewItem(it) ? " — 신설 평가내용: 대주제 하나를 새로(번호 1)" : ""}${it.ref25 ? ` · 2025 참고: ${it.ref25.label} — 짜임 참고일 뿐 근거 아님` : ""})`);
      continue;
    }
    let th = -1;
    for (const s of mine) {
      if (s.themeNo !== th) {
        th = s.themeNo;
        out.push(`  대주제 ${s.themeNo}. ${s.themeTitle || "(제목 없음)"}${s.mark ? "" : " — 절 없이 대주제 본문"}`);
      }
      if (s.mark) out.push(`    ${s.mark}. ${s.title}`);
    }
  }
  return out;
}

const MARK_ORDER = "가나다라마바사아자차카타파하";
const markRank = (m: string) => (m ? MARK_ORDER.indexOf(m) + 1 || 99 : 0);
/** 평가내용 → 대주제 → 절 표지 순(대주제 본문이 그 대주제의 절보다 앞) */
export const partOrder = (a: { evalNo: number; themeNo: number; mark: string }, b: { evalNo: number; themeNo: number; mark: string }) => a.evalNo - b.evalNo || a.themeNo - b.themeNo || markRank(a.mark) - markRank(b.mark);

/**
 * 카드 ↔ 평가내용 추천 기본값('26 편람 번호 — 표는 lib/reports/mg-items.ts, 2026-11-19 사용자 결정 D8·D10으로 4-3 → 2·3-1 → 1·3·5·6·6-1 → 1·6·7-4 → 3·7-5 → 4).
 * 구성안의 추천 기본값으로만 쓰고(설계 결정 2026-10-09) 사람이 구성안·목차에서 고름
 */
export { MG_CARD_EVALS };

/**
 * 이 카드의 추천 평가내용(그 지표 평가내용에 있는 번호만 — 대응이 없거나 없는 번호면 그 지표의 평가내용 모두). items(편람 항목표)를 주면 항목표 번호(신설 포함),
 * 아니면 전년 골격 번호
 */
export function defaultEvals(taskNo: string, secs: MgPriorSection[], items?: readonly MgItem[]): number[] {
  return evalsFor(taskNo, items?.length ? items.map((x) => x.no) : secs.map((s) => s.evalNo));
}

/**
 * defaultEvals를 평가내용 번호 목록으로(목차·쪽 배정 lib/reports/mg-page-plan.ts도 씀). 본보고서 밖 카드(MG_OUTSIDE_REPORT — 2026-12-02)는 빈 목록(맡는 평가내용 없음),
 * 다른 지표 보고서로 옮긴 카드(MG_REPORT_MOVES — 2026-12-08)는 옮긴 지표의 평가내용
 */
export function evalsFor(taskNo: string, evalNos: number[]): number[] {
  if (MG_OUTSIDE_REPORT[taskNo]) return [];
  const all = [...new Set(evalNos)].sort((a, b) => a - b);
  const want = (MG_REPORT_MOVES[taskNo]?.evals ?? MG_CARD_EVALS[taskNo] ?? []).filter((n) => all.includes(n));
  return want.length ? want : all;
}

// ---------------------------------------------------------------------------
// AI 답 스키마(구조는 여기, 필드 설명은 resources/prompts/report-outline-mg/schema.md)

export const MG_OUTLINE_OUT_FIELDS = [
  "message",
  "points",
  "parts",
  "part.evalNo",
  "part.themeNo",
  "part.themeTitle",
  "part.mark",
  "part.title",
  "part.story",
  "part.subStory",
  "part.why",
  "part.chip",
  "materials",
  "material.kind",
  "material.text",
  "material.when",
  "material.source",
  "material.quote",
  "blocks",
  "block.part",
  "block.kind",
  "block.variant",
  "block.label",
  "block.purpose",
  "block.cells",
  "block.materials",
  "block.figures",
  "block.alts",
  "block.layout",
  "block.span",
  "block.stage",
  "splitAxis",
  "conflicts",
  "conflict.item",
  "conflict.drop",
  "conflict.keep",
  "conflict.why",
  "coverage",
  "coverage.item",
  "coverage.part",
  "coverage.state",
  "coverage.why",
] as const;

export function mgOutlineOutSchema(desc?: Descriptions) {
  const d = <T extends z.ZodType>(s: T, key: (typeof MG_OUTLINE_OUT_FIELDS)[number]) => described(s, desc, key);
  const part = z.object({
    evalNo: d(z.number(), "part.evalNo"),
    themeNo: d(z.number(), "part.themeNo"),
    themeTitle: d(z.string(), "part.themeTitle"),
    mark: d(z.string(), "part.mark"),
    title: d(z.string(), "part.title"),
    // 주 틀 15종(섞음 없음 — 2026-10-12 C5, 두 틀이 필요하면 보조 틀). enum이 아니라 문자열로 받고 정리가 15종으로 맞춤(matchName — 가운뎃점 변형·띄어쓰기 하나로
    // 답 전체 파싱이 실패하지 않게, 2026-10-12). 모르는 이름·섞음은 빈 글. 옛 구성안의 섞음은 정리·편집에서만 읽음
    story: d(z.string(), "part.story"),
    subStory: d(z.string(), "part.subStory").optional(),
    why: d(z.string(), "part.why"),
    // 갈래 칩(2026-10-13 — 카드의 갈래 축 값, 선택 문자열: 정리가 표준 값·근거 글로 걸러 냄 — split-axes.ts cleanChip)
    chip: d(z.string(), "part.chip").optional(),
  });
  const material = z.object({
    id: z.string(),
    kind: d(z.enum(MATERIAL_KINDS), "material.kind"),
    text: d(z.string(), "material.text"),
    when: d(z.string(), "material.when"),
    source: d(z.string(), "material.source"),
    quote: d(z.string(), "material.quote"),
  });
  const block = z.object({
    part: d(z.number(), "block.part"),
    // 종류는 두 트랙 공용 19종만(주요사업 전용 행렬·재편 매핑도 — 2026-11-10 P5 — 는 경영관리 답 스키마에 넣지 않음)
    kind: d(z.enum(MG_BLOCK_KINDS), "block.kind"),
    variant: d(z.string(), "block.variant"),
    label: d(z.string(), "block.label"),
    purpose: d(z.string(), "block.purpose"),
    cells: d(z.number(), "block.cells"),
    materials: d(z.array(z.string()), "block.materials"),
    figures: d(z.array(z.object({ kind: z.enum(FIGURE_KINDS), desc: z.string(), pos: z.enum(FIGURE_POS), size: z.enum(FIGURE_SIZES) })), "block.figures"),
    alts: d(z.array(z.object({ kind: z.enum(MG_BLOCK_KINDS), variant: z.string(), why: z.string() })), "block.alts"),
    // 배치(라벨 사다리·전폭·단 띠)·폭(가로 반씩) — 2026-10-12, 주요사업 구성안과 같은 값(lib/reports/layout.ts)
    layout: d(z.enum(PLAN_LAYOUTS), "block.layout").optional(),
    span: d(z.enum(PLAN_SPANS), "block.span").optional(),
    // PDCA 단계(2026-10-30 — P·D·C·A, 빈 글 허용): 한 값 enum으로 묶지 않고 문자열로 받아 정리가 넷만 남김(cleanStage — 한 글자 어긋남으로 답 전체 파싱이 실패하지 않게)
    stage: d(z.string(), "block.stage").optional(),
  });
  return z.object({
    message: d(z.string(), "message"),
    points: d(z.array(z.string()), "points"),
    parts: d(z.array(part), "parts"),
    materials: d(z.array(material), "materials"),
    blocks: d(z.array(block), "blocks"),
    // 갈래 축(카드 하나 — 절을 나누는 축, 선택 문자열: 정리가 사전 이름으로 맞춤 — split-axes.ts matchAxis)
    splitAxis: d(z.string(), "splitAxis").optional(),
    // 값 충돌(2026-10-30 — 선택 목록, 모두 문자열: 정리가 근거 수치로 거름 — mg-consistency.ts cleanConflicts)
    conflicts: d(z.array(z.object({ item: d(z.string(), "conflict.item"), drop: d(z.string(), "conflict.drop"), keep: d(z.string(), "conflict.keep"), why: d(z.string(), "conflict.why") })), "conflicts").optional(),
    // 편람 항목 대응(B1 — 2026-11-19, 선택 목록): item(「E6」·「E6.1」)·state(씀·자료 필요·다른 카드)는 코드가 이미 정한 값이라 enum·literal로 묶지 않고 문자열로 받아 정리가 맞춤(cleanCoverage — 한 글자 어긋남으로 답 전체 파싱이 실패하지 않게)
    coverage: d(z.array(z.object({ item: d(z.string(), "coverage.item"), part: d(z.number(), "coverage.part"), state: d(z.string(), "coverage.state"), why: d(z.string(), "coverage.why") })), "coverage").optional(),
  });
}
export const MgOutlineOut = mgOutlineOutSchema();
export type MgOutlineOutput = z.infer<typeof MgOutlineOut>;

/** 경영관리 구성안 프롬프트 파일(resources/prompts/report-outline-mg)에 있어야 하는 절 */
export const MG_OUTLINE_PROMPT_SPEC: PromptSpec = {
  system: ["system"],
  request: ["task", "memo", "storyHints", "storyHints.item", "storyHints.none", "storyHints.siblings", "siblings.head", "siblings.item", "diagram.head", "diagram.item", "part.head", "part.asked.story", "part.asked.free", "part.story", "part.storyFree", "part.item", "volume.head", "volume.part", "volume.tail", "close.strict", "close.majority", "close.loose", "close.none", ...INSPECTION_INPUT_SECTIONS, ...FRAME_INPUT_SECTIONS, ...SPLIT_INPUT_SECTIONS, "siblings.axis", "part.split", "outcomes.head", "outcomes.item", "outcomes.from.quantitative", "outcomes.from.monthly", "outcomes.from.qualitative", "outcomes.figure", "outcomes.plain", "outcomes.used", "outcomes.listed", "bundles.head", "bundles.item", "bundles.from.kpi", "bundles.from.monthly", "bundles.from.linked", "bundles.more", "bundles.cut", "items.head", "items.item", "items.point", "items.mine", "items.other", "items.candidates", "items.none", "items.taken", "items.ref", "items.tail"],
  schema: MG_OUTLINE_OUT_FIELDS,
};

// ---------------------------------------------------------------------------
// 정리·대조(결정론)

const cleanMark = (s: unknown) => {
  const m = String(s ?? "").replace(/[.\s]/g, "");
  return /^[가-하]$/.test(m) ? m : "";
};

/**
 * 절을 둔 이유(why) 한도(2026-10-29): 160자였을 때 표본 구성안(docs/analysis/eval/2026-10-29-fill r0~r5b) 절 73개 중 55개(75%)가 정확히 160자에서 잘려
 * 「값 어긋남: 두 값·출처·시점 → 쓴 값」 같은 집필 지시가 끊긴 채 집필 요청(mg-draft.ts mgPlanPrompt 절 줄)에 갔음. 저장본은 모두 잘린 값이라 원래 길이의 최대·95백분위는
 * 잴 수 없음(CLI 호출은 답 원문을 남기지 않음) — 안 잘린 18개는 103~158자(항목 하나·둘). 스키마(part.why)가 이어진 절·고른 이유·값 어긋남·짜임 네 가지를 적게 하므로
 * 항목 하나 약 100자 × 4 = 400자로 올리고, 넘으면 문장 끝에서 자름(clipSentences)
 */
const WHY_MAX = 400;

/** 한도로 자르되 한도 안의 마지막 문장 끝(마침표·물음표·느낌표 뒤 빈칸이나 글 끝)에서 끊음. 한도 안에 문장 끝이 없으면 clipLine(닫히지 않은 괄호 앞) */
function clipSentences(s: string, max: number): string {
  if (s.length <= max) return s;
  const ends = [...s.slice(0, max + 1).matchAll(/[.?!](?=\s|$)/g)].map((m) => m.index + 1).filter((i) => i <= max);
  return ends.length ? s.slice(0, ends.at(-1)).trim() : clipLine(s, max);
}
export const isMgStory = (s: unknown): s is MgStory => (MG_STORIES as readonly string[]).includes(String(s));
/** 주 틀 15종인가(섞음 아님) — AI 답·절 다시 짜기·보조 틀은 이것만 */
export const isMgMainStory = (s: unknown): s is MgMainStory => (MG_MAIN_STORIES as readonly string[]).includes(String(s));

/** 절 이름(화면·경고): 「평가내용 1 · 대주제 2 · 가. 제목」 */
export function mgPartLabel(p: Pick<MgPart, "evalNo" | "themeNo" | "mark" | "title" | "themeTitle">): string {
  return `평가내용 ${p.evalNo} · 대주제 ${p.themeNo}${p.mark ? ` · ${p.mark}. ${p.title}` : p.themeTitle ? ` ${p.themeTitle}` : ""}`;
}

/** 절 순서대로 블록 정렬(같은 절 안은 원래 순서). 정렬 뒤 짝이 없어진 가로 반씩(절을 넘는 짝 포함)은 지운 사본으로(받은 블록은 바꾸지 않음) */
export function sortByParts(blocks: PlanBlock[], parts: MgPart[]): PlanBlock[] {
  const order = new Map(parts.map((p, i) => [p.key, i]));
  const sorted = blocks
    .map((b, i) => ({ b, i, o: order.get(b.at ?? "") ?? Number.MAX_SAFE_INTEGER }))
    .sort((x, y) => x.o - y.o || x.i - y.i)
    .map((x) => x.b);
  const probe = sorted.map((b) => ({ kind: b.kind, label: b.label, layout: b.layout, span: b.span }));
  dropLoneSpans(probe, sorted.map((b) => b.at ?? ""));
  return sorted.map((b, i) => {
    if (b.span === undefined || probe[i].span !== undefined) return b;
    const rest = { ...b };
    delete rest.span;
    return rest;
  });
}

/**
 * AI 구성안(경영관리) → 저장할 구성안 + 경고. 재료·블록은 주요사업과 같은 정리(cleanMaterials·cleanPlanBlock — 재료 상한만 절 수에 비례 mgMaterialCap), 절은 번호·표지를 정리하고
 * 평가내용·대주제 제목은 전년 골격에 있으면 그 이름을 씀(전년 골격에 없는 평가내용 번호는 버리지 않고 경고 — 보고서에 빈 평가내용 상자가 나옴).
 * 이야기 틀은 주 틀 15종만(섞음·모르는 틀은 빈 글), 보조 틀은 주 틀과 다를 때만. 블록은 가리킨 절(1부터 세는 번호)이 없으면 버리고, 블록이 없는 절도 뺌.
 * 갈래 축은 사전 이름으로(모르면 버림 — ctx.axis를 주면(절 다시 짜기) AI 답 대신 그 축), 절 칩은 그 축의 표준 값이거나 근거 원문(hayKey)에 있는 낱말만(split-axes.ts cleanChip — 축이 없거나 절 표지가 없는 절은 칩 없음).
 * ctx.outcomes(요청에 준 절 성과 재료 — mg-close.ts ledgerOutcomeItems)는 mg.outcomes에 남겨 구성안 점검 「성과 배정」이 씀.
 * 값 충돌(out.conflicts — 2026-10-30)은 두 값의 수치가 근거(known)에 있는 것만 mg.conflicts로(mg-consistency.ts cleanConflicts — 근거로 확인되지 않은 충돌은 지어낸 것으로 보고 경고 없이 버림).
 * 절마다 첫 블록의 재료가 지적 재료로 시작하면 지적 재료를 첫 비지적 재료 뒤로 옮김(findingAfterFirst).
 * ctx.files(요청 글 첨부 — 순서 그대로)가 있으면 숫자 근거가 아닌 첨부(연결하지 않은 같은 보고서 자료)를 출처로 든 수치 재료는 「자료 필요」로(composition.ts unlinkedToNeed),
 * 그 첨부의 값을 쓸 값으로 고른 값 충돌은 뺌(unlinkedConflicts).
 * ctx.items(편람 항목표 — '26 번호, 2026-11-19 B1)를 주면: 평가내용 제목은 항목표 제목(같음 = 2025 제목, 수정·신설 = 편람 문구), 번호 확인은 항목표 기준(「편람 항목표에 없는 번호」),
 * AI 답 coverage를 정리해 mg.coverage에 남기고(cleanCoverage), 「자료 필요」 항목에 need 재료가 없으면 앱이 하나 더함(coverageNeeds — 블록 없음, 부서 자료 요청으로 흐름).
 * ctx.pageMm(판형으로 환산한 한 쪽 높이 — 평가구분 지표)를 주면 mg.pageMm에 남김(없으면 열쇠 없음). limits = 절·블록 상한(없으면 MG_LIMITS)
 */
export function cleanMgComposition(out: MgOutlineOutput, hayKey: string, known: Set<string>, ctx: { indicator: string; prior: MgPriorSection[]; axis?: string; outcomes?: MgOutcome[]; files?: readonly OutlineFile[]; items?: readonly MgItem[]; pageMm?: number; closeThemes?: readonly MgCloseTheme[]; renumberMarks?: boolean }, limits: MgLimits = MG_LIMITS): { composition: Composition; warnings: string[] } {
  // 재료 상한의 절 수 = AI가 낸 절 중 번호가 맞는 서로 다른 절(절 상한까지)
  const partCount = Math.min(limits.parts, new Set((out.parts ?? []).filter((x) => Math.round(Number(x?.evalNo)) >= 1 && Math.round(Number(x?.themeNo)) >= 1).map((x) => mgPartKey(Math.round(Number(x.evalNo)), Math.round(Number(x.themeNo)), cleanMark(x.mark)))).size);
  const files = ctx.files ?? [];
  const { materials, warnings } = cleanMaterials(out.materials, hayKey, known, mgMaterialCap(partCount), files);
  const ids = new Set(materials.map((m) => m.id));
  const axis = ctx.axis !== undefined ? ctx.axis : matchAxis(out.splitAxis, "mg");
  if (ctx.axis === undefined && !axis && String(out.splitAxis ?? "").trim()) warnings.push(`갈래: 「${String(out.splitAxis).trim()}」은(는) 경영관리 갈래 축 사전에 없어 뺐습니다.`);
  const chipWarnings = new Set<string>();
  const parts: MgPart[] = [];
  const keyAt: Array<string | null> = [];
  for (const raw of (out.parts ?? []).slice(0, limits.parts * 2)) {
    const evalNo = Math.round(Number(raw?.evalNo));
    const themeNo = Math.round(Number(raw?.themeNo));
    if (!(evalNo >= 1) || !(themeNo >= 1)) {
      keyAt.push(null);
      continue;
    }
    const mark = cleanMark(raw?.mark);
    const key = mgPartKey(evalNo, themeNo, mark);
    if (!parts.some((p) => p.key === key)) {
      if (parts.length >= limits.parts) {
        keyAt.push(null);
        continue;
      }
      const ev = ctx.prior.find((s) => s.evalNo === evalNo);
      const it = ctx.items?.find((x) => x.no === evalNo);
      const th = ctx.prior.find((s) => s.evalNo === evalNo && s.themeNo === themeNo);
      const story = matchName(raw?.story, MG_MAIN_STORIES);
      const sub = matchName(raw?.subStory, MG_MAIN_STORIES);
      // 갈래 칩: 축이 있고 절 표지가 있는 절만(대주제 본문은 제목 줄이 없음)
      const chip = mark ? partChip(raw?.chip, axis, hayKey, "", chipWarnings) : "";
      parts.push({
        key,
        evalNo,
        evalTitle: it?.title ?? ev?.evalTitle ?? "",
        themeNo,
        themeTitle: cleanLine(raw?.themeTitle, 80) || th?.themeTitle || "",
        mark,
        title: mark ? cleanLine(raw?.title, 80) : "",
        story,
        ...(story && sub && sub !== story ? { subStory: sub } : {}),
        why: clipSentences(cleanLine(raw?.why, Infinity), WHY_MAX),
        ...(chip ? { chip } : {}),
      });
    }
    keyAt.push(key);
  }
  parts.sort(partOrder);
  const blocks: PlanBlock[] = [];
  let lost = 0;
  for (const b of (out.blocks ?? []).slice(0, limits.blocks)) {
    const at = keyAt[Math.round(Number(b?.part)) - 1] ?? null;
    const x = cleanPlanBlock(b, ids, true);
    if (!x) continue;
    if (!at) {
      lost += 1;
      continue;
    }
    const stage = cleanStage(b.stage);
    blocks.push({ ...x, at, ...(stage ? { stage } : {}) });
  }
  if (lost) warnings.push(`구성: 놓일 절을 알 수 없는 블록 ${lost}개를 뺐습니다.`);
  const figs = dropResultFigures(blocks);
  if (figs.warning) warnings.push(figs.warning);
  warnings.push(...chipWarnings);
  const used = new Set(blocks.map((b) => b.at));
  const empty = parts.filter((p) => !used.has(p.key));
  if (empty.length) warnings.push(`구성: 블록이 없는 절 ${empty.length}개(${empty.map(mgPartLabel).join(" / ")})를 뺐습니다.`);
  const kept = parts.filter((p) => used.has(p.key));
  // 평가내용 번호 확인(2026-10-12 C11 → 2026-11-19 항목표 기준): 그 번호가 없으면 경고만(버리지 않음). 항목표가 없으면 예전처럼 전년 골격 기준
  if (ctx.items?.length) {
    const nos = ctx.items.map((x) => x.no);
    for (const n of [...new Set(kept.map((p) => p.evalNo))].filter((n) => !nos.includes(n))) warnings.push(`평가내용: ${n}번은 편람 항목표에 없는 번호입니다('26 편람: ${nos.join("·")}) — 평가내용 상자가 제목 없이 나옵니다. 맞는 번호로 다시 만들어 주세요.`);
  } else if (ctx.prior.length) {
    const knownEvals = new Set(ctx.prior.map((s) => s.evalNo));
    for (const n of [...new Set(kept.map((p) => p.evalNo))].filter((n) => !knownEvals.has(n))) warnings.push(`평가내용: ${n}번은 2025 보고서에 없는 번호입니다(2025: ${[...knownEvals].sort((a, b) => a - b).join("·")}) — 평가내용 상자가 제목 없이 나옵니다. 새 평가내용이면 확인하고, 아니면 맞는 번호로 다시 만들어 주세요.`);
  }
  const cut = unlinkedConflicts(cleanConflicts(out.conflicts, hayKey, known), files);
  const conflicts = cut.conflicts;
  // 평가구분 지표(첨부에 evRole)는 근거 아닌 지표 파일이라 「연결하면 근거」 안내가 틀림 — 문구만 다름(카드 경로 첨부에는 evRole이 없어 예전 문구).
  // 그림 설명 글에서만 온 값도 연결해서 근거가 되지 않아 따로 셈(2026-11-25)
  const unit = files.some((f) => f.evRole);
  const drawn = unit ? 0 : cut.described;
  if (cut.dropped > drawn)
    warnings.push(
      unit
        ? `재료: 숫자 근거가 아닌 자료의 값을 쓸 값으로 고른 값 충돌 ${cut.dropped}건을 뺐습니다 — 그 값은 실적 근거로 쓰지 않습니다.`
        : `재료: 이 과제에 연결하지 않은 같은 보고서 자료의 값을 쓸 값으로 고른 값 충돌 ${cut.dropped - drawn}건을 뺐습니다 — 그 자료를 이 과제에 연결하면 근거로 씁니다.`,
    );
  if (drawn) warnings.push(`재료: AI가 그림을 보고 적은 글의 값을 쓸 값으로 고른 값 충돌 ${drawn}건을 뺐습니다 — 숫자 근거가 아니니 원본 글이 있는 파일로 올리거나 원자료로 확인해 주세요.`);
  // 편람 항목 대응(B1): 항목표가 있을 때만 — AI 답 coverage 정리, 「자료 필요」 항목에 need 재료가 없으면 앱이 더함
  const coverage = ctx.items?.length ? cleanCoverage(out.coverage, ctx.items, keyAt, kept) : null;
  const added = coverage ? coverageNeeds(coverage, ctx.items!, materials) : [];
  if (added.length) warnings.push(`평가내용: 「자료 필요」로 둔 편람 항목 ${[...new Set(coverage!.filter((x) => x.state === "자료 필요").map((x) => x.item))].filter((n) => added.some((m) => m.text.includes(`평가내용 ${n}(`))).join("·")}에 필요한 자료(need 재료)가 없어 앱이 ${added.length}건 더했습니다 — 부서 자료 요청에 들어갑니다.`);
  const composition: Composition = {
    version: 1,
    message: cleanLine(out.message, 120),
    points: (out.points ?? []).map((x) => cleanLine(x, 120)).filter(Boolean).slice(0, 3),
    story: "",
    storyWhy: "",
    alternative: "",
    blocks: findingAfterFirst(sortByParts(figs.blocks, kept), materials, kept),
    results: "",
    resultShape: "bullets",
    materials: [...materials, ...added],
    memo: "",
    mg: { indicator: ctx.indicator, parts: kept, ...(mgCloseRule(ctx.prior).strict ? { strictClose: true } : {}), ...(axis ? { axis } : {}), ...(ctx.outcomes?.length ? { outcomes: ctx.outcomes } : {}), ...(conflicts.length ? { conflicts } : {}), ...(coverage ? { coverage } : {}), ...(ctx.pageMm ? { pageMm: ctx.pageMm } : {}), ...(ctx.closeThemes?.length ? { closeThemes: [...ctx.closeThemes] } : {}) },
  };
  // 평가구분 전체 구성안(ctx.renumberMarks)은 절 표지를 대주제마다 가부터 다시 매김(renumberMgMarks). 없으면(경영관리·절 다시 짜기) 지금 그대로
  return { composition: ctx.renumberMarks ? renumberMgMarks(composition) : composition, warnings };
}

// ---------------------------------------------------------------------------
// 편람 항목 대응(B1 — 2026-11-19, 설계 .team/H3-design.md §5)

/** 대응 상태 글 → 세 값(띄어쓰기·어미 차이 허용). 모르는 글은 null(버림) */
function coverageState(raw: unknown): MgCoverageState | null {
  const t = String(raw ?? "").replace(/\s/g, "");
  if (!t) return null;
  if (/자료|필요/.test(t)) return "자료 필요";
  if (/다른/.test(t)) return "다른 카드";
  if (/씀|작성|썼/.test(t)) return "씀";
  return (MG_COVERAGE_STATES as readonly string[]).includes(t) ? (t as MgCoverageState) : null;
}

/**
 * AI 답 coverage → 저장할 대응(항목 번호 순): item은 「E6」·「E6.1」·「6」처럼 적힌 번호(항목표에 없으면 버림), state는 세 값으로(모르면 버림).
 * 「씀」은 part(1부터 — 답의 parts 순서)를 절 열쇠로 바꾸고, 그 절이 빠졌으면(블록 없는 절 등) 같은 평가내용의 남은 첫 절, 그것도 없으면 「자료 필요」.
 * 착안사항 번호는 「자료 필요」일 때만 남김(사용자 결정 D9). 같은 항목·착안사항이 여럿이면 앞의 것
 */
export function cleanCoverage(raw: unknown, items: readonly MgItem[], keyAt: ReadonlyArray<string | null>, kept: readonly MgPart[]): MgCoverage[] {
  if (!Array.isArray(raw)) return [];
  const keys = new Set(kept.map((p) => p.key));
  const out: MgCoverage[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(0, 60) as Json[]) {
    const m = /(\d+)(?:\s*\.\s*(\d+))?/.exec(String(x?.item ?? ""));
    const it = m ? items.find((i) => i.no === Number(m[1])) : undefined;
    let state = coverageState(x?.state);
    if (!it || !state) continue;
    let part: string | undefined;
    if (state === "씀") {
      const key = keyAt[Math.round(Number(x?.part)) - 1] ?? null;
      part = key && keys.has(key) ? key : kept.find((p) => p.evalNo === it.no)?.key;
      if (!part) state = "자료 필요";
    }
    const pn = m?.[2] ? Number(m[2]) : 0;
    const point = state === "자료 필요" && pn >= 1 && pn <= it.points.length ? pn : undefined;
    const id = `${it.no}.${point ?? 0}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ item: it.no, ...(point ? { point } : {}), state, ...(part ? { part } : {}), why: cleanLine(x?.why, 160) });
  }
  return out.sort((a, b) => a.item - b.item || (a.point ?? 0) - (b.point ?? 0));
}

/** need 재료가 그 항목을 가리키는지: 글에 「평가내용 N」 또는 짧은 이름(띄어쓰기 무시) */
const needCovers = (m: { text: string }, it: MgItem) => new RegExp(`평가내용\\s*${it.no}(?!\\d)|E${it.no}(?!\\d)`).test(m.text) || m.text.replace(/\s/g, "").includes(it.short.replace(/\s/g, ""));

/**
 * 「자료 필요」 항목인데 그 항목을 가리키는 need 재료가 없으면 앱이 더할 need 재료(다음 m 번호 — 블록에 넣지 않음, 부서 「자료 요청」(material-requests.ts needRequestsOf)으로 흐름).
 * 글 = 「'26 편람 평가내용 N(짧은 이름) 올해 실적 자료 — 착안사항: …」(착안사항 번호가 적힌 줄이 있으면 그 착안사항, 없으면 첫 착안사항)
 */
export function coverageNeeds(coverage: readonly MgCoverage[], items: readonly MgItem[], materials: Composition["materials"]): Composition["materials"] {
  const out: Composition["materials"] = [];
  let top = Math.max(0, ...materials.map((m) => materialNo(m.id)));
  for (const no of [...new Set(coverage.filter((x) => x.state === "자료 필요").map((x) => x.item))]) {
    const it = items.find((x) => x.no === no);
    if (!it || materials.some((m) => m.kind === "need" && needCovers(m, it))) continue;
    const asked = coverage.filter((x) => x.item === no && x.point).map((x) => it.points[x.point! - 1]).filter(Boolean);
    const pts = (asked.length ? asked : it.points.slice(0, 1)).map((t) => clipLine(t, 60)).join(" · ");
    out.push({ id: `m${++top}`, kind: "need", text: cleanLine(`'26 편람 평가내용 ${no}(${it.short}) 올해 실적 자료${pts ? ` — 착안사항: ${pts}` : ""}`, 200), when: "", source: "편람 항목표", quote: "", found: false });
  }
  return out;
}

/** 계획·예정 재료(올해 실적이 아님 — 억지 절 판정) */
const planLike = (m: { kind: string; text: string; when: string }) => m.kind === "need" || /예정|계획|추진할|착수 예정/.test(`${m.text} ${m.when}`);

/**
 * 편람 항목 점검(B1 — 참고 경고, 결정론): ① 이 카드 추천 항목(evals)인데 절도 대응(coverage)도 없음 ② 신설 항목 절의 재료가 모두 자료 필요·계획(「억지 절」 — 실적이 없으면 절 대신 「자료 필요」)
 * ③ 추천 카드가 따로 있는 항목에 절을 두었고 그 카드 구성안(형제)도 같은 항목에 절이 있음(「나눔 확인」). 같은 열쇠·제목 겹침은 mgOverlapIssues가 맡음
 * ④ 평가구분 지표(taskNo가 지표 id)에 설정 골격(prior)을 주면 대주제 더함·빠짐(mgThemeIssues) — 경영관리 카드는 prior를 줘도 보지 않음(카드 경로 출력 그대로)
 */
export function mgItemIssues(c: Composition, items: readonly MgItem[], opts: { evals: readonly number[]; taskNo: string; siblings?: readonly MgSibling[]; prior?: readonly MgPriorSection[] }): string[] {
  if (!items.length || !c.mg) return [];
  const out: string[] = [];
  const parts = c.mg.parts;
  const cov = c.mg.coverage ?? [];
  const name = (it: MgItem) => `편람 항목 ${it.no}(${it.short})`;
  for (const no of opts.evals) {
    const it = items.find((x) => x.no === no);
    if (it && !parts.some((p) => p.evalNo === no) && !cov.some((x) => x.item === no)) out.push(`평가내용: ${name(it)}은 이 카드 추천 항목인데 절도 대응도 없습니다 — 실적이 있으면 절로 쓰고, 없으면 「자료 필요」로 남겨 주세요.`);
  }
  for (const it of items.filter(isNewItem)) {
    const mine = parts.filter((p) => p.evalNo === it.no);
    if (!mine.length) continue;
    const ids = new Set(c.blocks.filter((b) => mine.some((p) => p.key === b.at)).flatMap((b) => b.materials));
    const used = c.materials.filter((m) => ids.has(m.id));
    if (!used.length || used.every(planLike)) out.push(`평가내용: 신설 ${name(it)}의 절 재료가 모두 자료 필요·계획입니다(억지 절) — 올해 실적이 없으면 절을 빼고 「자료 필요」로 남겨 주세요.`);
  }
  for (const it of items) {
    if (!it.cards.length || it.cards.includes(opts.taskNo) || !parts.some((p) => p.evalNo === it.no)) continue;
    const owners = (opts.siblings ?? []).filter((sb) => it.cards.includes(sb.taskNo) && sb.parts.some((x) => x.evalNo === it.no)).map((sb) => sb.taskNo);
    if (owners.length) out.push(`평가내용: ${name(it)}은 ${owners.join("·")} 카드 추천 항목이고 그 카드 구성안도 절을 두었습니다(나눔 확인) — 이 카드 근거가 그 항목 착안사항에 직접 답할 때만, 그 카드와 다른 대주제·절로 써 주세요.`);
  }
  if (opts.prior && isEvalUnitId(opts.taskNo)) out.push(...mgThemeIssues(parts, opts.prior));
  return out;
}

/**
 * 대주제 더함·빠짐(평가구분 지표 — 2026-11-24 표본: 설정 5개에 「전년도 평가결과·의견 반영」을 더해 6개, 사업 슬롯마다 「향후계획」이 빠져 3개).
 * 설정 골격(prior — lib/evals/unit-card.ts evPrior: 평가내용 × 설정 대주제)과 구성안·초안의 절을 평가내용마다 대주제 번호로 견줌(구성안 정리 cleanMgComposition도 번호로 설정 대주제를 붙임).
 * 절이 선 평가내용만 봄(절이 없는 평가내용은 「자료 필요」·대응 점검이 다룸). 설정에 대주제가 없는 평가내용은 견주지 않음(코드가 대주제를 지어내지 않음). 참고 경고 「대주제」(warning-levels.ts).
 * 구성안은 mgItemIssues가, 초안은 spec.mg.parts로 부름
 */
export function mgThemeIssues(parts: readonly MgPart[], prior: readonly MgPriorSection[]): string[] {
  const out: string[] = [];
  for (const no of [...new Set(prior.map((s) => s.evalNo))].sort((a, b) => a - b)) {
    const mine = parts.filter((p) => p.evalNo === no);
    if (!mine.length) continue;
    const want = new Map(prior.filter((s) => s.evalNo === no).map((s) => [s.themeNo, s.themeTitle] as const));
    const have = new Map<number, string>();
    for (const p of mine) if (!have.has(p.themeNo)) have.set(p.themeNo, p.themeTitle);
    const byNo = (a: readonly [number, string], b: readonly [number, string]) => a[0] - b[0];
    const extra = [...have].filter(([n]) => !want.has(n)).sort(byNo);
    const lost = [...want].filter(([n]) => !have.has(n)).sort(byNo);
    if (!extra.length && !lost.length) continue;
    const list = (xs: Array<readonly [number, string]>) => xs.map(([n, t]) => `${n}${t.trim() ? `(${t.trim()})` : ""}`).join("·");
    const what = [extra.length ? `더함 ${list(extra)}` : "", lost.length ? `빠짐 ${list(lost)}` : ""].filter(Boolean).join(" · ");
    out.push(`대주제: 평가내용 ${no}의 대주제가 설정(${want.size}개)과 다릅니다 — ${what}. 설정의 대주제대로 쓰거나, 바꿀 까닭이 있으면 지표 설정의 대주제를 먼저 고쳐 주세요.`);
  }
  return out;
}

/**
 * 구성안 요청 「'26 편람 평가 항목」(report-outline-mg/request.md items.* — B1, 2026-11-19): 항목표의 항목 id(E번호)·제목·수정/신설 표지·담당(이 카드 추천·다른 추천 카드·후보·없음)·
 * 다른 카드 구성안이 둔 절 수·2025 참고 절, 착안사항 id(E번호.k). 항목표가 없으면 빈 글
 */
export function mgItemsPrompt(p: PromptSet, items: readonly MgItem[], ctx: { evals: readonly number[]; taskNo: string }): string {
  if (!items.length) return "";
  const r = (key: string, vars: Record<string, string | number> = {}) => fillFrom(p, "request", key, vars);
  const lines = [r("items.head", { count: items.length })];
  for (const it of items) {
    const tag = mgItemTag(it.kind);
    const others = it.cards.filter((t) => t !== ctx.taskNo);
    const who = [
      ctx.evals.includes(it.no) ? r("items.mine") : "",
      others.length ? r("items.other", { cards: others.join("·") }) : "",
      it.candidates.length ? r("items.candidates", { cards: it.candidates.join("·") }) : "",
      !it.cards.length && !it.candidates.length && !ctx.evals.includes(it.no) ? r("items.none") : "",
    ].join("");
    const taken = it.taken.filter((x) => x.taskNo !== ctx.taskNo);
    lines.push(
      r("items.item", {
        no: it.no,
        title: it.title,
        tag: tag ? ` [${tag}]` : "",
        who,
        taken: taken.length ? r("items.taken", { list: taken.map((x) => `${x.taskNo} 절 ${x.parts}`).join("·") }) : "",
        ref: it.ref25 ? r("items.ref", { label: it.ref25.label }) : "",
      }),
    );
    it.points.forEach((t, i) => lines.push(r("items.point", { no: it.no, k: i + 1, text: t })));
  }
  lines.push(r("items.tail"));
  return lines.join("\n");
}

/**
 * 값 충돌 중 쓸 값(keep — 근거 원문 구절)이 숫자 근거가 아닌 첨부에서 온 것을 뺌: 그 구절이 숫자 근거가 아닌 첨부 글에만 있고 숫자 근거 첨부(card·matched)에는 없을 때.
 * 충돌에는 출처 칸이 없어 구절이 놓인 자료로 가림(값 대조 아님). 어느 첨부에도 없는 구절(카드·공통 지식)은 그대로. described = 뺀 것 중 그림 설명 글에만 있는 것
 */
export function unlinkedConflicts<T extends { keep: string }>(conflicts: T[], files: readonly OutlineFile[]): { conflicts: T[]; dropped: number; described: number } {
  if (!files.some(notNumberEvidence)) return { conflicts, dropped: 0, described: 0 };
  // 첨부마다 원문 + 편 글(요청 글은 첨부를 flattenHtmlTables로 편 글로 줌 — 편 글을 옮긴 구절도 그 첨부에서 찾게, section.ts evidenceKey와 같은 결)
  const keys = files.map((f) => {
    const text = f.text ?? "";
    const flat = flattenHtmlTables(text);
    return sourceKey(flat === text ? text : `${text}\n${flat}`);
  });
  let described = 0;
  const kept = conflicts.filter((c) => {
    const at = files.map((_, i) => i).filter((i) => quoteFoundIn(keys[i], c.keep));
    if (!at.length || at.some((i) => !notNumberEvidence(files[i]))) return true;
    if (at.every((i) => notEvidenceKind(files[i]) === "described")) described++;
    return false;
  });
  return { conflicts: kept, dropped: conflicts.length - kept.length, described };
}

/** 지적 재료인지(재료 글·원문 구절에 지적 어휘 — mgFindingOpenIssue의 재료 기준과 같음) */
const isFindingMaterial = (materials: Composition["materials"], id: string) => {
  const m = materials.find((x) => x.id === id);
  return m ? [m.text, m.quote].some((s) => FINDING_WORDS.test(s ?? "")) : false;
};

/**
 * 절마다 첫 블록의 재료 순서(AI 답 정리): 재료가 지적 재료로 시작하고 뒤에 지적이 아닌 재료가 있으면, 앞의 지적 재료를 첫 비지적 재료 바로 뒤로 옮김(나머지 순서 유지).
 * 근거: 2026-10-30 사용자 결정 「지적은 첫 절 여는 블록 문제 칸 한 줄까지, 첫 항목은 아님」(mgFindingOpenIssue와 같은 기준 — 첫 재료가 지적이면 경고). 지적 재료만 있는 블록은 그대로
 */
function findingAfterFirst(blocks: PlanBlock[], materials: Composition["materials"], parts: MgPart[]): PlanBlock[] {
  const firsts = new Set(parts.map((p) => blocks.findIndex((b) => b.at === p.key)).filter((i) => i >= 0));
  return blocks.map((b, i) => {
    if (!firsts.has(i) || !b.materials.length || !isFindingMaterial(materials, b.materials[0])) return b;
    const k = b.materials.findIndex((id) => !isFindingMaterial(materials, id));
    if (k < 0) return b;
    return { ...b, materials: [b.materials[k], ...b.materials.slice(0, k), ...b.materials.slice(k + 1)] };
  });
}

/**
 * 추진실적 열 표(table:result) 옆 그림 자리는 뺌(2026-10-29, AI 답·사람 편집 공용): 2025 경영관리 원본의 추진실적 열 표는 판면 폭을 다 쓰고 옆에 그림이 붙지 않음 —
 * 그림이 붙으면 추진내용·결과 칸이 그림 폭만큼 좁아져 칸 글이 여러 줄로 접힘. 뺐으면 참고 경고 한 줄(「그림 자리:」)
 */
function dropResultFigures(blocks: PlanBlock[]): { blocks: PlanBlock[]; warning: string } {
  const n = blocks.reduce((k, b) => k + (b.kind === "table" && b.variant === "result" ? b.figures.length : 0), 0);
  if (!n) return { blocks, warning: "" };
  return {
    blocks: blocks.map((b) => (b.kind === "table" && b.variant === "result" && b.figures.length ? { ...b, figures: [] } : b)),
    warning: `그림 자리: 추진실적 열 표 옆 그림 자리 ${n}개를 뺐습니다 — 2025 보고서의 추진실적 열 표는 옆에 그림 없이 폭을 다 씁니다(그림은 다른 블록에 붙여 주세요).`,
  };
}

/** 절 칩 하나 정리(AI 답·사람 편집 공용): 축이 없으면 칩을 버리고(적었으면 경고), 있으면 cleanChip. 경고는 warnings에 모음 */
function partChip(raw: unknown, axis: string, hayKey: string, keep: string, warnings: Set<string>): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (!axis) {
    warnings.add("갈래: 갈래 축이 없어 절 칩을 뺐습니다.");
    return "";
  }
  const c = cleanChip(s, axis, hayKey, keep);
  if (c.warning) warnings.add(c.warning);
  return c.chip;
}

/** 재료 없이도 되는 글·띠 블록 */
const TEXT_KINDS = new Set<BlockKind>(["band", "banner", "subhead"]);

/** '25 지적 대응 어휘(2026-10-17 서사 순서 측정과 같은 정규식) */
const FINDING_WORDS = /지적|평가위원|개선\s?요구|평가\s?의견/;

/** 목적이 지적 어휘로 시작(앞의 공백·따옴표·'25 같은 연도 머리는 건너뜀 — 2026-10-30) */
const FINDING_LEAD = /^[\s'"‘’“”]*(?:['‘’]?\d{2}\s*)?(?:지적|평가위원|개선\s?요구|평가\s?의견)/;

/**
 * 여는 블록이 '25 지적 대응에서 시작하는지(경영관리 구성안 — 경고만, 2026-10-17 서사 순서 S): 핵심 메시지 또는 절마다 첫 블록의 목적·라벨에 지적 어휘.
 * 2026-10-30 사용자 결정: 문제 칸 한 줄까지 허용 — 첫 항목·라벨이 지적일 때만 경고(라벨에 지적 어휘, 목적이 지적으로 시작, 첫 재료가 지적 어휘를 담음).
 * 2025 경영관리 보고서는 지적 대응을 지표 단위 「Ⅰ. 지적사항 조치실적」 표가 맡고 본문 절은 지적에서 시작하지 않음. 없으면 빈 글
 */
export function mgFindingOpenIssue(c: Composition): string {
  const where: string[] = [];
  if (FINDING_WORDS.test(c.message)) where.push("핵심 메시지");
  for (const p of c.mg?.parts ?? []) {
    const first = c.blocks.find((b) => b.at === p.key);
    if (!first) continue;
    const id = first.materials[0];
    const m = c.materials.find((x) => x.id === id);
    const material = m ? [m.text, m.quote].some((s) => FINDING_WORDS.test(s ?? "")) : false;
    if (FINDING_WORDS.test(first.label) || FINDING_LEAD.test(first.purpose) || material) where.push(`${mgPartLabel(p)} 첫 블록`);
  }
  return where.length ? `구성안: 여는 블록이 '25 지적 대응에서 시작 — 이 과제의 가치(왜)에서 시작하고 지적 대응은 그것을 해소하는 블록 하나로(${where.join(" · ")}).` : "";
}

/** 경고에 보일 원장 줄 앞부분 */
const clip = (s: string) => (s.length > 24 ? `${s.slice(0, 24)}…` : s);

/**
 * 평가구분 지표 재료 카드의 사업 방식 원장 줄 표지 「[평가내용 N·M · 과제번호] 」·「[지표 공통 · 과제번호] 」(lib/evals/unit-card.ts ledgerTag·readLedgerTag와 같은 모양 — unit-card.ts가 이 파일을 거쳐 순환하므로 읽기만 여기 둠).
 * 성과 재료는 글 정리(cleanLine)를 거쳐 「[평가내용 1･2･1-가] 」 꼴(마지막 조각이 과제번호). 경영관리 카드 줄에는 없음(맞는 줄이 없으면 지금 셈 그대로)
 */
const EV_ITEM_TAG = /^\[(?:평가내용 ((?:[0-9]+\s*[·･]\s*)+)|지표 공통\s*[·･]\s*)[^[\]]+\]\s*/;

/**
 * 구성안 점검 「성과 배정」(참고, 2026-10-29): 절마다 닫는 라벨 「추진성과」 블록의 재료가 가리키는 절 성과 재료(mg.outcomes — 재료 글·원문 구절로 이음, mg-outcomes.ts outcomeRefs).
 * ① 두 절의 닫는 블록이 같은 성과 재료를 가리킴 ② 닫는 블록 재료에 수치가 하나도 없는데 어느 닫는 블록도 가리키지 않은 수치 성과 재료가 남음. mg.outcomes가 없으면 빈 목록.
 * 평가구분 지표(성과 재료에 평가내용 표지 EV_ITEM_TAG가 있음 — 사업 방식)는 ②에서 그 절 평가내용(같은 번호)·지표 공통 재료만 권하고 표지를 걷어 보임(2026-11-24 표본 SG-3 — 다른 평가내용 재료로 닫으라고 권했음)
 */
export function mgOutcomeIssues(c: Composition): string[] {
  const items = c.mg?.outcomes ?? [];
  if (!items.length) return [];
  const refs = outcomeRefs(c.materials, items.map((x) => x.text));
  const used = new Map<number, string[]>();
  const bare: MgPart[] = [];
  for (const p of c.mg!.parts) {
    const ids = new Set(c.blocks.filter((b) => b.at === p.key && b.label.trim() === CLOSE_LABEL).flatMap((b) => b.materials));
    if (!ids.size) continue;
    for (const i of new Set([...ids].flatMap((id) => refs.get(id) ?? []))) used.set(i, [...(used.get(i) ?? []), mgPartLabel(p)]);
    if (!c.materials.some((m) => ids.has(m.id) && m.kind !== "need" && hasFigure(m.text))) bare.push(p);
  }
  const out = [...used].filter(([, at]) => at.length > 1).map(([i, at]) => `성과 배정: ${at.join(" / ")}의 추진성과가 같은 성과 재료 「${clip(items[i].text)}」를 씁니다 — 절마다 다른 성과 재료로 닫아 주세요.`);
  // 평가내용 번호(지표 공통·표지 없음은 null — 어느 절에도 권함)
  const tags = items.map((x) => EV_ITEM_TAG.exec(x.text)?.[1]?.split(/[·･]/).map((s) => s.trim()).filter(Boolean).map(Number) ?? null);
  // 그 절에 권할 수 있는 재료(표지가 없으면 모든 재료 — 경영관리 카드)
  const fits = (p: MgPart, i: number) => tags[i] === null || tags[i]!.includes(p.evalNo);
  const owners = bare.filter((p) => items.some((x, i) => x.figure && !used.has(i) && fits(p, i)));
  const left = items.filter((x, i) => x.figure && !used.has(i) && owners.some((p) => fits(p, i)));
  if (owners.length && left.length) out.push(`성과 배정: ${owners.map(mgPartLabel).join(" / ")}의 추진성과 재료에 수치가 없는데 어느 절 추진성과에도 배정되지 않은 수치 성과 재료 ${left.length}개가 남았습니다(${left.map((x) => `「${clip(x.text.replace(EV_ITEM_TAG, ""))}」`).join(" · ")}) — 그 재료로 닫아 주세요.`);
  return out;
}

/**
 * 데이터 블록(스타일 규칙 S2, 2026-10-29): 수치를 행·열이나 막대로 보이는 블록 — 수치·구분표(table 모양 빈 글)·값 옆 막대 표(table:bars)·추진실적 열 표(table:result — 큰 수치 칸)·막대(chart).
 * 쉐브론 머리 표(chevron — 단계 이름 열의 한 명제)·2단 라벨 표(ladder — 불릿 칸)는 글 표라 아님(blocks.ts VARIANTS의 table 모양 설명)
 */
const DATA_TABLES = new Set(["", "bars", "result"]);
export const isDataBlock = (b: Pick<PlanBlock, "kind" | "variant">) => b.kind === "chart" || (b.kind === "table" && DATA_TABLES.has(b.variant));

/**
 * 구성안 점검 「데이터 블록」(참고, 2026-10-29 S2): 절의 블록이 쓰는 재료 중 수치 묶음 재료(재료 하나의 글·원문 구절에 같은 단위 값 3개 이상 — mg-bundles.ts materialBundle)가 있는데
 * 그 절에 데이터 블록(isDataBlock)이 하나도 없으면 절마다 한 줄. 재료가 근거 원문 그대로라 표를 지어내라는 뜻이 아님(그 묶음을 표·막대로 옮기라는 알림)
 */
export function mgBundleIssues(c: Composition): string[] {
  return mgBundleGaps(c).map(({ part, bundles }) => `데이터 블록: ${mgPartLabel(part)}에 수치 묶음 재료 ${bundles.map(({ id, bundle }) => `${id}(${bundle.unit} 값 ${bundle.values.length}개)`).join(" · ")}가 있는데 수치 표·막대 표 같은 데이터 블록이 없습니다 — 그 묶음을 표(table·table:bars·table:result)나 같은 라벨 글 블록 오른쪽 막대(chart)로 보여 주세요.`);
}

/** 데이터 블록이 빈 절(mgBundleIssues 판정 — 구성안 점검 경고와 데이터 블록 넣기(mg-data-blocks.ts)가 같은 셈): 절 순서, 묶음 재료는 그 절 블록이 처음 쓴 순 */
export function mgBundleGaps(c: Composition): Array<{ part: MgPart; bundles: Array<{ id: string; bundle: FigureBundle }> }> {
  const bundled = new Map(c.materials.flatMap((m) => {
    const g = materialBundle(m);
    return g ? [[m.id, g] as const] : [];
  }));
  if (!bundled.size) return [];
  const out: ReturnType<typeof mgBundleGaps> = [];
  for (const p of c.mg?.parts ?? []) {
    const bs = c.blocks.filter((b) => b.at === p.key);
    if (bs.some(isDataBlock)) continue;
    const ids = [...new Set(bs.flatMap((b) => b.materials))].filter((id) => bundled.has(id));
    if (ids.length) out.push({ part: p, bundles: ids.map((id) => ({ id, bundle: bundled.get(id)! })) });
  }
  return out;
}

/**
 * 구성안 점검(경영관리 — 화면 경고): 블록 없는 절, 추진성과로 닫지 않은 절, 지적으로 여는 절(mgFindingOpenIssue), 성과 배정(mgOutcomeIssues), 데이터 블록(mgBundleIssues),
 * PDCA 단계 빠짐(pdca — 카드로 만든 뼈대 mg-pdca.ts mgPdcaSkeleton를 줄 때만, 카드 전체 구성안에서만 — 절 하나만 본 견본에는 주지 않음), 자료 필요, 재료·목적 없는 블록. 판면 어림은 하지 않음
 */
export function mgCompositionIssues(c: Composition, pdca?: PdcaSkeleton): string[] {
  if (!c.blocks.length) return ["구성안에 블록이 없습니다."];
  const out: string[] = [];
  const parts = c.mg?.parts ?? [];
  const strict = Boolean(c.mg?.strictClose);
  const open = new Set(unclosedPartKeys(parts, c.blocks.map((b) => ({ at: b.at ?? "", label: b.label, kind: b.kind, variant: b.variant })), strict, c.mg?.closeThemes));
  for (const p of parts) {
    const bs = c.blocks.filter((b) => b.at === p.key);
    if (!bs.length) out.push(`절: ${mgPartLabel(p)}에 블록이 없습니다.`);
    // 막지 않고 알림만(대주제 본문은 예외) — 성과로 닫음 = 「추진성과」·「추진실적」·「성과」 라벨 또는 같은 대주제 마지막 절의 공용 추진성과(분석 §8.8), 엄격 지표는 마지막 블록 라벨 「추진성과」만
    else if (open.has(p.key)) out.push(strict ? `절: ${mgPartLabel(p)}의 마지막 블록이 라벨 「추진성과」가 아닙니다 — 이 지표의 2025 보고서는 절마다 「추진성과」 행으로 닫았습니다(성과 재료가 없으면 「자료 필요」로 남김).` : `절: ${mgPartLabel(p)}이(가) 성과로 닫히지 않습니다 — 「추진성과」 행이나 「추진실적」 열이 든 구분표(또는 대주제 마지막 절의 공용 추진성과)로 성과를 보일 재료가 있으면 둡니다.`);
  }
  // 모양 다양성(2026-10-12 — 경고만): 한 절에 같은 표 모양 하나까지, 카드 전체 서로 다른 모양이 절반 넘게
  out.push(...mgVarietyIssues(c.blocks, c.blocks.map((b) => b.at ?? ""), parts.map((p) => ({ key: p.key, name: mgPartLabel(p) }))));
  const opening = mgFindingOpenIssue(c);
  if (opening) out.push(opening);
  out.push(...mgOutcomeIssues(c));
  out.push(...mgBundleIssues(c));
  if (pdca) out.push(...pdcaIssues(c, pdca));
  const need = c.materials.filter((m) => m.kind === "need");
  if (need.length) out.push(`자료 필요 ${need.length}건: ${need.map((m) => m.text).join(" · ")}`);
  const name = (b: PlanBlock, i: number) => `${i + 1}번 ${b.label || shapeName(b.kind, b.variant)}`;
  const bare = c.blocks.map((b, i) => ({ b, i })).filter(({ b }) => !TEXT_KINDS.has(b.kind) && !b.materials.length);
  if (bare.length) out.push(`재료 없는 블록: ${bare.map(({ b, i }) => name(b, i)).join(" · ")} — 재료를 넣지 않으면 집필이 근거 없이 채우지 못합니다.`);
  const aimless = c.blocks.map((b, i) => ({ b, i })).filter(({ b }) => !b.purpose.trim());
  if (aimless.length) out.push(`목적 없는 블록: ${aimless.map(({ b, i }) => name(b, i)).join(" · ")} — 이 블록이 보여 줄 것을 한 줄 적어 주세요.`);
  return out;
}

/**
 * 절 이야기 틀 고치기(사람 편집): 주 틀은 15종(옛 섞음은 원래 섞음이던 절이 그대로 둘 때만 — 새로 섞음을 고를 수는 없음), 모르는 틀이면 그대로.
 * 보조 틀은 빈 글이면 지우고 주 틀과 다른 15종이면 받음(빠뜨리면 그대로). 주 틀을 바꾸면서 보조 틀을 옛 값 그대로 보내면 지움(주요사업처럼 주 틀에 딸린 것)
 */
function partStories(p: MgPart, x: { story?: string; subStory?: string } | undefined): Pick<MgPart, "story" | "subStory"> {
  const story: MgPart["story"] = isMgMainStory(x?.story) || (x?.story === "섞음" && p.story === "섞음") ? (x!.story as MgStory) : p.story;
  const raw = x && "subStory" in x ? x.subStory : p.subStory;
  const stale = story !== p.story && raw === p.subStory;
  const sub = !stale && isMgMainStory(raw) && raw !== story && isMgMainStory(story) ? raw : undefined;
  return { story, subStory: sub };
}

/**
 * 사람 편집(경영관리): 블록 편집은 주요사업과 같은 규칙(applyCompositionEdit — 블록 상한만 limits, 없으면 MG_LIMITS)에 절 표지를 얹음.
 * 절은 저장된 구성안 안의 열쇠만 — 순서·제목·이야기 틀(주 틀·보조 틀 — partStories)·갈래 칩을 바꾸고, 목록에서 빠진 절은 뺌(모두 빼면 원래대로). 놓일 절이 없는 블록은 첫 절로, 블록은 절 순서대로 다시 섬.
 * 갈래 축(e.split.axis — 빈 글이면 지움, 빠뜨리면 그대로)·절 칩은 AI 답과 같은 규칙(hayKey = 근거 글 — 서버가 카드·재료표 글로 만듦, 같은 축이면 저장된 칩은 그대로 둘 수 있음)
 */
export function applyMgCompositionEdit(c: Composition, e: CompositionEdit, hayKey = "", limits: MgLimits = MG_LIMITS): { composition: Composition; notes: string[] } {
  const r = applyCompositionEdit(c, e, limits.blocks);
  if (!c.mg) return r;
  const known = new Map(c.mg.parts.map((p) => [p.key, p]));
  const chipNotes = new Set<string>();
  const rawAxis = e.split && typeof e.split === "object" ? String(e.split.axis ?? "") : null;
  const axis = rawAxis === null ? (c.mg.axis ?? "") : matchAxis(rawAxis, "mg");
  if (rawAxis?.trim() && !axis) chipNotes.add(`갈래: 「${rawAxis.trim()}」은(는) 경영관리 갈래 축 사전에 없어 뺐습니다.`);
  const sameAxis = axis === (c.mg.axis ?? "");
  const parts: MgPart[] = [];
  for (const x of Array.isArray(e.parts) ? e.parts : c.mg.parts) {
    const p = known.get(String(x?.key ?? ""));
    if (!p || parts.some((q) => q.key === p.key)) continue;
    const next: MgPart = { ...p, title: p.mark ? cleanLine(x?.title, 80) || p.title : "", ...partStories(p, x) };
    if (!next.subStory) delete next.subStory;
    const rawChip = x && "chip" in x ? x.chip : p.chip;
    const chip = p.mark ? partChip(rawChip, axis, hayKey, sameAxis ? (p.chip ?? "") : "", chipNotes) : "";
    if (chip) next.chip = chip;
    else delete next.chip;
    parts.push(next);
  }
  const kept = parts.length ? parts : c.mg.parts;
  const keys = new Set(kept.map((p) => p.key));
  const notes = [...r.notes];
  let moved = 0;
  const blocks = r.composition.blocks.map((b) => {
    if (b.at && keys.has(b.at)) return b;
    moved += 1;
    return { ...b, at: kept[0].key, by: "human" as const };
  });
  if (moved) notes.push(`놓일 절이 없는 블록 ${moved}개를 첫 절로 옮겼습니다.`);
  const figs = dropResultFigures(blocks);
  if (figs.warning) notes.push(figs.warning);
  notes.push(...[...chipNotes].map((w) => w.replace(/^갈래:\s*/, "갈래 칩: ")));
  const mg = { ...c.mg, parts: kept };
  if (axis) mg.axis = axis;
  else delete mg.axis;
  return { composition: { ...r.composition, story: "", blocks: sortByParts(figs.blocks, kept), mg }, notes };
}

// ---------------------------------------------------------------------------
// 같은 지표 다른 카드의 짜임(형제) — 대주제·절 겹침 점검과 구성안 요청(2026-10-09).
// 경영관리는 카드 여러 장이 한 지표의 평가내용·대주제를 나눠 맡아(MG-4는 카드 3장 : 대주제 6개) 두 카드가 같은 절 표지를 고르면 보고서에서 절이 겹침

export interface MgSiblingPart {
  key: string;
  evalNo: number;
  themeNo: number;
  mark: string;
  title: string;
  /** 「평가내용 N · 대주제 N · 가. 제목」 */
  label: string;
  story: string;
  /** 보조 틀(없으면 주 틀 하나) */
  subStory?: string;
  /** 이 절 블록의 종류(모양) 순서 */
  signature: string;
  /** 갈래 칩(없으면 칩 없음) */
  chip?: string;
}

export interface MgSibling {
  /** 카드 과제번호(9-1 등) */
  taskNo: string;
  parts: MgSiblingPart[];
  /** 그 카드 구성안의 갈래 축(없으면 축 없음) */
  axis?: string;
}

const blockSig = (b: Pick<PlanBlock, "kind" | "variant">) => (b.variant && b.variant !== (VARIANTS[b.kind]?.[0] ?? "") ? `${b.kind}:${b.variant}` : b.kind);

/** 구성안 → 형제 짜임(절마다 열쇠·이름·틀·블록 서명). 구성안이 없거나 경영관리 골격이 없으면 null */
export function mgSiblingOf(taskNo: string, c: Composition | null): MgSibling | null {
  if (!c?.mg?.parts.length) return null;
  return {
    taskNo,
    parts: c.mg.parts.map((p) => ({
      key: p.key,
      evalNo: p.evalNo,
      themeNo: p.themeNo,
      mark: p.mark,
      title: p.title,
      label: mgPartLabel(p),
      story: p.story,
      ...(p.subStory ? { subStory: p.subStory } : {}),
      signature: c.blocks.filter((b) => b.at === p.key).map(blockSig).join(" → "),
      ...(p.chip ? { chip: p.chip } : {}),
    })),
    ...(c.mg.axis ? { axis: c.mg.axis } : {}),
  };
}

/** 절 제목 비교용(띄어쓰기·문장부호 걷기) */
const titleKey = (s: string) => s.replace(/[\s·・ㆍ,.'’“”"()（）\-–—]/g, "");

/**
 * 같은 지표 다른 카드와 겹치는 절(결정론 — 구성안 경고): 같은 절 열쇠(같은 평가내용·대주제·표지), 같은 대주제 본문(표지 없음),
 * 같은 대주제 안 같은 절 제목. 같은 대주제의 다른 절은 겹침이 아님(카드 여러 장이 한 대주제를 나눠 맡음)
 */
export function mgOverlapIssues(c: Composition, siblings: MgSibling[]): string[] {
  const out: string[] = [];
  for (const p of c.mg?.parts ?? []) {
    for (const sib of siblings) {
      const hit = sib.parts.find((q) => q.key === p.key);
      const sameTitle = !hit && p.mark && sib.parts.find((q) => q.evalNo === p.evalNo && q.themeNo === p.themeNo && q.mark && titleKey(q.title) && titleKey(q.title) === titleKey(p.title));
      if (hit) out.push(`겹침: ${mgPartLabel(p)} — ${sib.taskNo} 카드 구성안도 같은 ${p.mark ? "절" : "대주제 본문"}(${p.key})을 맡습니다. 이 카드의 절 표지를 다음 글자로 바꾸거나 다른 대주제로 옮겨 주세요.`);
      else if (sameTitle) out.push(`겹침: ${mgPartLabel(p)} — ${sib.taskNo} 카드 구성안의 ${sameTitle.label}과(와) 같은 제목입니다. 두 카드가 같은 내용을 쓰는지 확인해 주세요.`);
    }
  }
  return out;
}

/** 구성안 요청 「같은 지표 다른 카드의 짜임」(report-outline-mg/request.md siblings.*) — 형제가 없으면 빈 글 */
export function mgSiblingsPrompt(p: PromptSet, siblings: MgSibling[]): string {
  // 갈래 축이 있는 카드는 그 카드 절 줄 앞에 축 한 줄(siblings.axis), 절 줄에는 칩(chip — 없으면 빈 글)
  const rows = siblings.flatMap((sb) => [
    ...(sb.axis ? [fillFrom(p, "request", "siblings.axis", { taskNo: sb.taskNo, axis: sb.axis })] : []),
    ...sb.parts.map((x) => fillFrom(p, "request", "siblings.item", { taskNo: sb.taskNo, key: x.key, label: x.label, story: storyLabel(x.story, x.subStory) || "—", signature: x.signature || "—", chip: x.chip ? ` · 칩 [${x.chip}]` : "" })),
  ]);
  if (!rows.length) return "";
  return [fillFrom(p, "request", "siblings.head", { count: siblings.length }), ...rows].join("\n");
}

/** 경영관리 도식 후보 옵션(sectionHints — 2026-10-12 C12): 경영관리 짜임 신호를 켜고, 추천 평가내용의 2025 절 글도 신호를 볼 글로 */
export const mgHintOptions = (ctx: { prior: MgPriorSection[]; evals: number[] }): HintOptions => ({ track: "mg", extraTexts: ctx.prior.filter((s) => ctx.evals.includes(s.evalNo)).map((s) => s.text) });

/** 구성안 요청 「도식 고르기」(report-outline-mg/request.md diagram.*) — 앱이 카드·첨부에서 찾은 도식 후보, 없으면 빈 글 */
export function mgDiagramPrompt(p: PromptSet, hints: DiagramHint[]): string {
  if (!hints.length) return "";
  return [fillFrom(p, "request", "diagram.head"), ...hints.map((h) => fillFrom(p, "request", "diagram.item", { kind: h.kind, why: h.why, group: h.own ? "이 과제만의 요소" : "기본 도식" }))].join("\n");
}

/** 성과로 닫는 블록인지: 라벨에 「추진성과」·「추진실적」·「성과」(띄어쓰기 무시) */
export const closesResult = (label: string) => /추진성과|추진실적|성과/.test(label.replace(/\s/g, ""));

/** 2025 절 글의 라벨 「추진성과」 행 — 조각 글은 kordoc이 표를 「라벨 | 내용」 줄로 편 것이라 줄머리에 남음(lib/knowledge/parsers/report25-mg.ts) */
const RESULT_ROW_RE = /(^|\n)\s*추진\s*성과\s*\|/;

/** 이 지표 2025 보고서의 닫기 관례: 절(표지 있는 것 — 대주제 본문 제외)이 모두 「추진성과」 행을 가지면 엄격 */
export interface MgCloseRule {
  strict: boolean;
  /** 절반 이상이 닫혔으나 전부는 아님(과반 — 성과 있는 절은 모두 닫음). strict와 함께 true가 되지 않음 */
  majority: boolean;
  /** 「추진성과」 행이 글에서 보인 절 수 · 절 수 */
  closed: number;
  total: number;
}

/**
 * 닫기 관례(결정론 — 2026-10-12 사용자 결정 D2): 2025 절 글에 「추진성과 |」 줄머리가 있는 절을 셈. 14개 지표 조각으로 세면 MG-12(11/11)·MG-13(9/9)만 모두이고
 * 이는 육안 판정(분석 docs/analysis/2025-경영관리-경영실적보고서-분석.md §8.7·§8.8 — MG-12 닫음 11/11·공용 0, MG-13 미종결 0)과 같음.
 * 글에서는 표 안 추진성과가 빠지기도 해(MG-8 1-2-나 등 육안 닫음인데 글에 없음) 닫은 절을 덜 세는 쪽으로만 틀림 — 그래서 엄격 판정은 「모두」일 때만
 */
export function mgCloseRule(prior: MgPriorSection[]): MgCloseRule {
  const secs = prior.filter((s) => s.mark);
  const closed = secs.filter((s) => RESULT_ROW_RE.test(s.text)).length;
  const strict = secs.length > 0 && closed === secs.length;
  // 과반(2026-10-29 사용자 방향 「성과를 하나라도 더」): 상수가 아니라 그 지표 2025 절의 실측 비율(닫힘 ≥ 절반)로 판정 — 점검(unclosedPartKeys)은 loose와 같게 둠
  return { strict, majority: !strict && closed * 2 >= secs.length && secs.length > 0, closed, total: secs.length };
}

/**
 * 절 표지를 대주제마다 가부터 다시 매김(결정론, 2026-11-25 C2 r3 — 구성안 AI가 같은 요청 글에서도 회차에 따라 대주제·평가내용을 넘어 가·나·다·라·마로 이어 매김.
 * 답 스키마는 「절 표지 한 글자(가·나·다 …)」뿐이라 범위를 정하지 않음). 절 순서는 그대로(partOrder로 정렬된 mg.parts), 표지 없는 대주제 본문은 그대로.
 * 바뀐 절의 열쇠(mgPartKey)를 블록 at·대응 점검 coverage.part에서도 바꿈. 바뀐 것이 없으면 같은 구성안을 돌려줌
 */
export function renumberMgMarks(c: Composition): Composition {
  if (!c.mg) return c;
  const map = new Map<string, string>();
  const count = new Map<string, number>();
  const parts = c.mg.parts.map((p) => {
    if (!p.mark) return p;
    const theme = `${p.evalNo}.${p.themeNo}`;
    const i = count.get(theme) ?? 0;
    count.set(theme, i + 1);
    const mark = MARK_ORDER[i] ?? p.mark;
    if (mark === p.mark) return p;
    const key = mgPartKey(p.evalNo, p.themeNo, mark);
    map.set(p.key, key);
    return { ...p, key, mark };
  });
  if (!map.size) return c;
  const coverage = c.mg.coverage?.map((x) => (x.part && map.has(x.part) ? { ...x, part: map.get(x.part)! } : x));
  return { ...c, blocks: c.blocks.map((b) => (b.at && map.has(b.at) ? { ...b, at: map.get(b.at)! } : b)), mg: { ...c.mg, parts, ...(coverage ? { coverage } : {}) } };
}

/**
 * 구성안·집필 요청의 「닫기 관례」 한 줄(report-outline-mg·report-draft-mg request.md close.*).
 * 평가구분 지표에 성과 대주제(opts.themes — lib/evals/unit-card.ts evCloseThemes)가 있으면 앞에 close.themes 한 줄(그 대주제만 닫음, 문구는 opts.extra 또는 p — 집필 묶음 report-draft-ev),
 * 성과 대주제가 없는 평가내용(골격 prior의 평가내용 중)이 남으면 그 뒤에 지금 줄. 없으면(경영관리) 지금 줄 그대로
 */
export function mgClosePrompt(p: PromptSet, prior: MgPriorSection[], indicator: string, opts?: { themes?: readonly MgCloseTheme[]; extra?: PromptSet }): string {
  const rule = mgCloseRule(prior);
  const base = !rule.total ? fillFrom(p, "request", "close.none", { indicator }) : fillFrom(p, "request", rule.strict ? "close.strict" : rule.majority ? "close.majority" : "close.loose", { indicator, total: rule.total, closed: rule.closed });
  const themes = opts?.themes ?? [];
  if (!themes.length) return base;
  const q = opts?.extra ?? p;
  const covered = new Set(themes.map((t) => t.evalNo));
  const rest = [...new Set(prior.map((s) => s.evalNo))].filter((n) => !covered.has(n)).sort((a, b) => a - b);
  const line = fillFrom(q, "request", "close.themes", {
    indicator,
    themes: themes.map((t) => `평가내용 ${t.evalNo} 「${dataText(t.title)}」`).join(" · "),
    rest: rest.length ? fillFrom(q, "request", "close.themes.rest", { evals: rest.join("·") }) : "",
  });
  return rest.length ? `${line}\n${base}` : line;
}

/**
 * 닫기 대상 절인가(평가구분 성과 대주제 — 2026-11-25): 그 절의 평가내용에 성과 대주제(themes)가 있으면 그 대주제의 절만(대주제 이름이 설정의 성과 대주제 이름과 같거나 isOutcomeTheme),
 * 없으면 모든 절(지금 규칙). themes가 없으면(경영관리) 늘 참
 */
export function isCloseTarget(p: Pick<MgPart, "evalNo" | "themeTitle">, themes?: readonly MgCloseTheme[]): boolean {
  const mine = (themes ?? []).filter((t) => t.evalNo === p.evalNo);
  if (!mine.length) return true;
  const sq = (s: string) => s.replace(/[^0-9A-Za-z가-힣]/g, "");
  return isOutcomeTheme(p.themeTitle) || mine.some((t) => sq(t.title) === sq(p.themeTitle));
}

/**
 * 성과로 닫지 않은 절 열쇠(대주제 본문은 예외 — 구성안 점검·집필 점검 공용). 2025 경영관리 14개 지표 육안(분석 §8.8): 「추진성과」 행 없이 끝나는 절 46% —
 * 구분표의 「추진실적」 열과 대주제 공용 추진성과를 닫음으로 인정하면 22%. 그래서 라벨에 성과·실적이 든 블록이 있거나, 같은 대주제의 마지막 절이 성과로 닫으면 그 대주제의 앞 절도 닫은 것으로 봄.
 * strict(엄격 지표 — mgCloseRule): 절마다 마지막 블록 라벨이 「추진성과」여야 함 — 「추진실적」·대주제 공용 추진성과는 인정하지 않음(2025 MG-12·13은 공용 추진성과 0)
 */
export function unclosedPartKeys(parts: MgPart[], blocks: Array<{ at: string; label: string; kind?: string; variant?: string }>, strict = false, closeThemes?: readonly MgCloseTheme[]): string[] {
  // 평가구분 성과 대주제가 있는 평가내용은 그 대주제 절만 닫기 대상(isCloseTarget — 사업개요·향후계획 등은 닫기 요구·경고 밖). closeThemes가 없으면 모든 절(지금 그대로)
  const target = (p: MgPart) => isCloseTarget(p, closeThemes);
  if (strict) return parts.filter((p) => p.mark && target(p) && !/추진성과/.test((blocks.filter((b) => b.at === p.key).at(-1)?.label ?? "").replace(/\s/g, ""))).map((p) => p.key);
  // 추진실적 열 표(table:result — 오른쪽 「추진실적」 칸)는 라벨과 상관없이 「추진실적」 닫기(2026-10-12 — 분석 「추진성과로 닫지 않는 절」의 오른쪽 추진실적 열)
  const closed = (key: string) => blocks.some((b) => b.at === key && (closesResult(b.label) || (b.kind === "table" && b.variant === "result")));
  const lastOfTheme = new Map<string, string>();
  for (const p of parts) if (p.mark) lastOfTheme.set(`${p.evalNo}.${p.themeNo}`, p.key);
  return parts.filter((p) => p.mark && target(p) && !closed(p.key) && !closed(lastOfTheme.get(`${p.evalNo}.${p.themeNo}`) ?? "")).map((p) => p.key);
}

/**
 * 절별 「이 틀로 다시 짜기」 요청 대상(2026-10-10 사용자 결정 — 주요사업 「틀 바꾸기」처럼, 다른 절은 그대로).
 * 2026-10-12: 이야기 틀 대신(또는 함께) 구성 패턴·2025 예시 절·요청 글로도 다시 짬 — story가 없으면 AI가 그 절의 주 틀·보조 틀을 고름, frame은 고른 짜임의 요청 글 재료
 */
export interface MgPartRedo {
  part: MgPart;
  /** 고른 주 틀(보조 틀은 다시 짜면 지움). 없으면 AI가 고름 */
  story?: MgMainStory;
  /** 다른 절(겹치지 않게 — 열쇠·이름·틀·블록 라벨) */
  others: Array<{ key: string; label: string; story: string; blocks: string }>;
  /** 담당자가 고른 구성 패턴·2025 예시 절·여러 안 맥락(lib/reports/framework-pick.ts framePrompt) */
  frame?: FrameInput;
  /** 카드의 갈래 축(구성안 mg.axis — 이 절 칩은 그 축의 값으로). 없으면 축 없음 */
  axis?: string;
  /** 구성안의 절 성과 재료(mg.outcomes)와 지금 그것을 가리키는 재료 번호·그 재료로 닫는 다른 절(2026-10-29). mg.outcomes가 없으면 없음 */
  outcomes?: Array<MgOutcome & { ids: string[]; parts: string[] }>;
}

/** 다시 짤 절과 다른 절 요약(구성안의 절·블록에서) */
export function mgPartRedo(c: Composition, key: string, story?: MgMainStory, frame?: FrameInput): MgPartRedo | null {
  const parts = c.mg?.parts ?? [];
  const part = parts.find((p) => p.key === key);
  if (!part) return null;
  const others = parts
    .filter((p) => p.key !== key)
    .map((p) => ({ key: p.key, label: mgPartLabel(p), story: storyLabel(p.story, p.subStory) || "—", blocks: c.blocks.filter((b) => b.at === p.key).map((b) => b.label || shapeName(b.kind, b.variant)).join(" → ") || "—" }));
  const items = c.mg?.outcomes ?? [];
  const refs = outcomeRefs(c.materials, items.map((x) => x.text));
  const outcomes = items.map((x, i) => {
    const ids = [...refs].filter(([, at]) => at.includes(i)).map(([id]) => id);
    const closing = parts.filter((p) => p.key !== key && c.blocks.some((b) => b.at === p.key && b.label.trim() === CLOSE_LABEL && b.materials.some((id) => ids.includes(id))));
    return { ...x, ids, parts: closing.map((p) => `[${p.key}]`) };
  });
  return { part, ...(story ? { story } : {}), others, ...(frame ? { frame } : {}), ...(c.mg?.axis ? { axis: c.mg.axis } : {}), ...(outcomes.length ? { outcomes } : {}) };
}

/**
 * 구성안 요청 「절 성과 재료」(report-outline-mg/request.md outcomes.* — 2026-10-29): 카드 원장에서 뽑은 성과 재료(mg-close.ts ledgerOutcomeItems)와 수치 유무.
 * 절별 다시 짜기면 지금 구성안에서 그 재료를 가리키는 재료 번호와 그 재료로 닫는 다른 절을 붙임(겹치지 않게). 재료가 없으면 빈 글(닫기 관례의 「자료 필요」 규칙이 맡음)
 */
export function mgOutcomePrompt(p: PromptSet, items: ReadonlyArray<MgOutcome & { ids?: string[]; parts?: string[] }>): string {
  if (!items.length) return "";
  const r = (key: string, vars: Record<string, string | number> = {}) => fillFrom(p, "request", key, vars);
  return [
    r("outcomes.head", { count: items.length, figured: items.filter((x) => x.figure).length }),
    ...items.map((x) => r("outcomes.item", { from: r(`outcomes.from.${x.from}`), figure: r(x.figure ? "outcomes.figure" : "outcomes.plain"), text: x.text, used: x.ids?.length ? r(x.parts?.length ? "outcomes.used" : "outcomes.listed", { ids: x.ids.join("·"), parts: x.parts?.join("·") ?? "" }) : "" })),
  ].join("\n");
}

/**
 * 구성안 요청에 보이는 수치 묶음 한 개의 줄 수 상한 — 목록은 후보를 알리는 짧은 표지이고 줄 전체는 같은 요청의 「올해 실적 재료」(계량지표·월별 실적)에 이미 있음.
 * 계량지표 표는 보통 1~3행이라 6이면 다 보이고, 월별 실적은 넘는 줄 수만 bundles.more로 알림
 */
const BUNDLE_LINES_SHOWN = 6;

/**
 * 구성안 요청에 보이는 연결 조각 표 묶음 수 상한(값이 많은 것부터) — S2는 묶음을 다루는 절마다 데이터 블록 하나라, 구성안 절(보통 3~5개, 상한 MG_LIMITS.parts 8개)보다
 * 많은 후보는 고를 수 없음. 카드 묶음(계량지표·월별 실적 최대 2개) + 4 = 6줄이면 절 수 안쪽이고, 넘는 표 수는 bundles.cut으로 알림(표 전체는 같은 요청의 공통 지식에 있음)
 */
const LINKED_BUNDLES_SHOWN = 4;

/**
 * 구성안 요청 「수치 묶음 재료」(report-outline-mg/request.md bundles.* — 2026-10-29 S2): 같은 단위 값 3개 이상의 묶음과 그 값이 든 줄 —
 * 카드 원장(mg-bundles.ts cardBundles)과 이 카드에 연결된 공통 지식 조각의 표(linkedBundles — 조각 이름·키·표 머리, LINKED_BUNDLES_SHOWN개까지).
 * 연결 안 된 실사 답변·첨부의 표는 여기서 찾지 않음(머리 글이 그 묶음도 같게 다루라고 알림 — 구성안 뒤 점검 mgBundleIssues는 재료 글로 모든 출처를 봄). 후보가 없으면 빈 글
 */
export function mgBundlePrompt(p: PromptSet, bundles: readonly MgBundle[]): string {
  const linked = bundles.filter((b) => b.from === "linked");
  const shownLinked = [...linked].sort((a, b) => b.values.length - a.values.length).slice(0, LINKED_BUNDLES_SHOWN);
  const shown = [...bundles.filter((b) => b.from !== "linked"), ...linked.filter((b) => shownLinked.includes(b))];
  if (!shown.length) return "";
  const r = (key: string, vars: Record<string, string | number> = {}) => fillFrom(p, "request", key, vars);
  return [
    r("bundles.head", { count: shown.length }),
    ...shown.map((b) => {
      const rows = b.lines.slice(0, BUNDLE_LINES_SHOWN).join(" / ");
      const more = b.lines.length > BUNDLE_LINES_SHOWN ? r("bundles.more", { n: b.lines.length - BUNDLE_LINES_SHOWN }) : "";
      // 묶음 줄은 카드 칸 글(지표 이름·월별 실적 줄)이라 봉투 밖 — 봉투 이름 태그만 무력화(dataText, 2026-11-18)
      return r("bundles.item", { from: r(`bundles.from.${b.from}`, b.ref ?? {}), unit: b.unit, count: b.values.length, values: b.values.join("·"), lines: `${dataText(rows)}${more}` });
    }),
    ...(linked.length > shownLinked.length ? [r("bundles.cut", { n: linked.length - shownLinked.length, shown: LINKED_BUNDLES_SHOWN })] : []),
  ].join("\n");
}

/**
 * 구성안 요청 「이 절만 다시 짜기」(report-outline-mg/request.md part.*) — 전체 구성안 요청(task 절) 대신 붙임. 틀을 골랐으면 그 틀 하나로(part.story),
 * 아니면 AI가 고른 짜임·요청에 맞게 주 틀을 고름(part.storyFree). 고른 구성 패턴·예시 절은 다른 절 목록 뒤에(framePrompt)
 */
export function mgPartPrompt(p: PromptSet, r: MgPartRedo): string {
  const asked = r.story ? fillFrom(p, "request", "part.asked.story", { story: r.story }) : fillFrom(p, "request", "part.asked.free");
  const storyRule = r.story ? fillFrom(p, "request", "part.story", { story: r.story }) : fillFrom(p, "request", "part.storyFree");
  const head = [
    fillFrom(p, "request", "part.head", { key: r.part.key, label: mgPartLabel(r.part), evalNo: r.part.evalNo, themeNo: r.part.themeNo, mark: r.part.mark || "없음(대주제 본문)", asked, storyRule, maxBlocks: 6 }),
    ...r.others.map((o) => fillFrom(p, "request", "part.item", o)),
    // 갈래 축이 있으면 이 절의 칩도 그 축 값으로(지금 칩 — 없으면 「없음」)
    ...(r.axis && r.part.mark ? [fillFrom(p, "request", "part.split", { axis: r.axis, chip: r.part.chip || "없음" })] : []),
  ].join("\n");
  const frame = r.frame ? framePrompt(p, r.frame, true) : "";
  return frame ? `${head}\n\n${frame}` : head;
}

const materialNo = (id: string) => Number(/^m(\d+)$/.exec(id)?.[1] ?? 0);

/**
 * 절 하나만 다시 짠 AI 구성안(next)을 지금 구성안(current)에 합침(결정론): 그 절의 블록만 새 블록으로 바꾸고(새 블록은 모두 그 절 열쇠로 — AI가 표지를 바꿔도),
 * 새 블록의 재료는 지금 재료와 글·구절이 같으면 그 번호를, 아니면 겹치지 않는 새 번호로 붙임. 그 절의 틀은 고른 주 틀로(보조 틀은 지움 — 주 틀 기준으로 다시 짬),
 * 틀을 고르지 않은 다시 짜기(구성 패턴·예시 절·요청 글만 — 2026-10-12)는 AI가 그 절에 적은 주 틀·보조 틀(정리된 15종 — 없으면 지금 틀), 둔 이유는 새 답에 있으면 바꿈.
 * 고른 짜임(frame)은 그 절에 남김(주면 바꾸고, 안 주면 지움). 갈래 칩은 새 답에 (정리를 통과한) 칩이 있으면 그것, 없으면 지금 칩 그대로(축은 카드의 것 — 절 다시 짜기에서 안 바뀜).
 * 다른 절의 블록·재료·사람이 고친 내용은 그대로. 바뀐 절의 옛 블록만 가리키던 재료는 뺌.
 * 블록 상한(limits.blocks — 없으면 MG_LIMITS)을 넘는 새 블록은 버림. AI가 블록을 내지 못하면 바꾸지 않음(changed false)
 */
export function replaceMgPart(current: Composition, next: Composition, key: string, pick: MgMainStory | { story?: MgMainStory; frame?: OutlineFrame }, limits: MgLimits = MG_LIMITS): { composition: Composition; changed: boolean; notes: string[] } {
  const chosen = typeof pick === "string" ? { story: pick } : pick;
  const notes: string[] = [];
  const parts = current.mg?.parts ?? [];
  if (!current.mg || !parts.some((p) => p.key === key)) return { composition: current, changed: false, notes: ["구성안에 없는 절입니다."] };
  const kept = current.blocks.filter((b) => b.at !== key);
  const room = Math.max(0, limits.blocks - kept.length);
  if (next.blocks.length > room) notes.push(`블록 상한(${limits.blocks}개)을 넘어 새 블록 ${next.blocks.length - room}개를 뺐습니다.`);
  const fresh = next.blocks.slice(0, room);
  if (!fresh.length) return { composition: current, changed: false, notes: [...notes, "AI가 이 절의 블록을 내지 못해 구성안을 그대로 두었습니다."] };
  // 재료 번호 다시 매기기(같은 글·구절이면 지금 번호를 다시 씀)
  const same = (a: { text: string; quote: string }, b: { text: string; quote: string }) => a.text === b.text && a.quote === b.quote;
  let top = Math.max(0, ...current.materials.map((m) => materialNo(m.id)));
  const idMap = new Map<string, string>();
  const added: Composition["materials"] = [];
  for (const m of next.materials) {
    if (!fresh.some((b) => b.materials.includes(m.id))) continue;
    const hit = current.materials.find((x) => same(x, m)) ?? added.find((x) => same(x, m));
    if (hit) idMap.set(m.id, hit.id);
    else {
      const id = `m${++top}`;
      idMap.set(m.id, id);
      added.push({ ...m, id });
    }
  }
  const newBlocks = fresh.map((b) => ({ ...b, at: key, materials: b.materials.map((id) => idMap.get(id)).filter((id): id is string => Boolean(id)) }));
  // 바뀐 절의 옛 블록만 가리키던 재료는 뺌(다른 블록이 쓰거나 어느 블록도 안 쓰던 재료 — 자료 필요 등 — 는 그대로)
  const usedAfter = new Set([...kept, ...newBlocks].flatMap((b) => b.materials));
  const oldOnly = new Set(current.blocks.filter((b) => b.at === key).flatMap((b) => b.materials).filter((id) => !usedAfter.has(id)));
  const materials = [...current.materials.filter((m) => !oldOnly.has(m.id)), ...added];
  const ai = next.mg?.parts[0];
  const why = ai?.why ?? "";
  const nextParts = parts.map((p) => {
    if (p.key !== key) return p;
    const story: MgPart["story"] = chosen.story ?? (isMgMainStory(ai?.story) ? ai.story : p.story);
    const out: MgPart = { ...p, story, ...(why ? { why } : {}) };
    delete out.subStory;
    if (!chosen.story && ai?.subStory && ai.subStory !== story && isMgMainStory(story)) out.subStory = ai.subStory;
    if (chosen.frame) out.frame = chosen.frame;
    else delete out.frame;
    if (ai?.chip && p.mark) out.chip = ai.chip;
    return out;
  });
  // 값 충돌은 카드 전체의 것 — 지금 목록을 그대로 두고 다시 짠 절 답이 새로 찾은 충돌만 더함(정리를 통과한 것 — cleanMgComposition)
  const conflicts = [...(current.mg.conflicts ?? []), ...(next.mg?.conflicts ?? []).filter((x) => !(current.mg?.conflicts ?? []).some((y) => sameConflict(x, y)))];
  const mg = { ...current.mg, parts: nextParts, ...(conflicts.length ? { conflicts } : {}) };
  return {
    composition: { ...current, blocks: sortByParts([...kept, ...newBlocks], nextParts), materials, mg },
    changed: true,
    notes,
  };
}
