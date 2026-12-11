// 경영관리 경평 초안 「집필」(순수) — 승인된 구성안(평가내용 → 대주제 → 절)대로 카드 1장의 대주제 묶음을 한 번에 씀(설계 결정 2026-10-09 「카드당 1회」).
// 요청 글(구성안·집필 공용 자료 블록)·승인된 구성안 글·AI 답 정리(블록 정리·원문 대조·숫자 대조·문체·올해 실적·근거 겹침)는 주요사업 부품을 그대로 씀.
// 다른 것: 절마다 블록을 받아 한 줄 블록 목록 + 절 표지(spec.mg.at)로 펼침, 판면 맞추기·자동 고치기 없음(2026-10-12 사용자 결정 — 경고까지만), 추진성과는 절마다 블록으로.
// 분량(2026-10-12 사용자 결정 D1): 목차·쪽 배정의 이 카드 쪽수(지표 총량은 작성분량(규정), 카드 몫은 2025 쪽 비율로 앱이 어림한 배정)를 「분량 목표」로 요청에 넣고, 쓴 뒤 높이 어림(사업 조판과 같은 mgSpecHeight)이 ±25% 밖이면 경고만.
// 닫기(D2): 2025 절이 모두 「추진성과」로 닫힌 지표는 절마다 마지막 블록 라벨 「추진성과」(mg-outline.ts mgCloseRule), 아니면 기본 규칙.
// AI 지시문은 resources/prompts/report-draft-mg/*.md(공통 지식 절은 _shared/knowledge-mg.md).

import { z } from "zod";
import { dataEnvelope, dataText } from "../ai/envelope.ts";
import { cardOutline } from "../ai/writer.ts";
import { inspectionCardText } from "../ai/inspect.ts";
import { KB_MG_SECTIONS, KB_SECTIONS } from "../knowledge/kb-sections.ts";
import { flattenHtmlTables } from "../knowledge/rich-text.ts";
import { type Descriptions, type PromptSet, type PromptSpec, described, fillFrom } from "../prompts/template.ts";
import { NEEDS_MAX, type YearActuals, pastTitleIssues, stripNeeds, yearIssues } from "./actuals.ts";
import { BLOCK_OUT_FIELDS, type Block, FIGURE_LABEL, blockOutSchema, blockTexts, cleanBlocks, isGridTable } from "./blocks.ts";
import { type LedgerTagReader, fillClosingOutcome } from "./mg-close.ts";
import type { FillVolume } from "./mg-fill.ts";
import { mgSpecHeight } from "./business-layout.ts";
import { type Composition, MATERIAL_LABEL, applyPlanLayout, blockPerLine, planBlockCap, planLayoutText, planReviseText, sideBySide } from "./composition.ts";
import type { PlanRevise } from "./draft-sources.ts";
import { mgVarietyIssues, repeatedKinds } from "./diagram-hints.ts";
import { HEAD_PART_MM, PAGE_MM, blockCosts, guardFigures, hollowBoxes, hollowWarning, mgBulletCell, mgBulletLines, plainText, tableShapeCosts, titleMm } from "./fit.ts";
import { isNoFindingLine } from "./findings.ts";
import { MG_FRAMEWORKS } from "./frameworks-mg.ts";
import { storyLabel } from "./frameworks.ts";
import { GROUND_WEAK, bigramSet, groundScores } from "./ground.ts";
import { LENS_GROUPS, type LensRef } from "./lens.ts";
import { MG_LIMITS, type MgLimits, type MgPriorSection, isCloseTarget, mgCloseRule, mgClosePrompt, mgPartLabel, partOrder, skeletonLines, unclosedPartKeys } from "./mg-outline.ts";
import { isOutcomeTheme } from "./mg-outcomes.ts";
import type { MgCloseTheme, MgDraftMeta, MgPart } from "./mg-types.ts";
import type { MgItem } from "./mg-items.ts";
import { PDCA_REQUEST_SECTIONS, mgPdcaPrompt, mgPdcaSkeleton } from "./mg-pdca.ts";
import { conflictWarnings, titleDoneWarning } from "./mg-consistency.ts";
import { proseIssues } from "./prose.ts";
import { resultPlanWarning } from "./result-plan.ts";
import { type Marker, type ReportFile, type ReportSectionSpec, cleanLine, evidenceKey, fileRelationText, imagePendingWarning, knownNumbers, numberStates, quoteFoundIn, resultRepeatIssue, sectionText, signalWarnings, styleWarnings } from "./section.ts";
import { textShapeWarnings } from "./text-shape.ts";
import { arrowTitleWarnings, bareBoxWarnings } from "./title-checks.ts";
import type { LooseJson } from "../loose-json.ts";

type Json = LooseJson;

/** 요청 글(구성안·집필 공용)의 맥락 */
export interface MgDraftContext {
  /** 평가단위(MG-N) */
  unit: string;
  /** 지표 이름 */
  indicator: string;
  taskNo: string;
  /** 앱이 붙일 마커(지적개선·신규) */
  markers: Marker[];
  /** 그 지표의 2025 보고서 골격(절·절 없는 대주제 본문 — 글 포함, 평가내용 번호는 '26 편람 번호로 옮긴 것 — mg-queries.ts loadMgPrior) */
  prior: MgPriorSection[];
  /** 그 지표의 편람 항목표('26 편람 11.13 수정 — mg-items.ts mgItems, 2026-11-19). 없으면(이 필드 전 맥락·시험) 골격은 2025 골격만 */
  items?: MgItem[];
  /** 이 카드의 추천 평가내용(분석 §5 첫 대응 — mg-outline.ts defaultEvals) */
  evals: number[];
  /** 분량 목표 = 목차·쪽 배정의 이 카드 쪽수(저장된 배정, 없으면 목차 화면의 기본 배정 — mg-queries.ts loadMgCardPages). 못 정하면 없음(분량 절·경고 없음) */
  pages?: number | null;
  /** 카드 원장의 시점 글(mgCardAsOf — 요청 「카드」 머리). 없으면 「시점 모름」 */
  cardAsOf?: string;
  /** 한 쪽 높이(mm — 평가구분 지표의 판형 환산, MgDraftMeta.pageMm). 분량 mm 예산에만 씀. 없으면 판면 높이(PAGE_MM.height) — 경영관리는 늘 없음 */
  pageMm?: number | null;
  /** 평가구분 지표: 쪽 근거(지표 설정 pagesBasis — 규정·내부 배정·전년 기준, 2026-12-11 EC#8). 「규정」이 아니면 구성안·집필 분량 글이 「넘기지 않음」 대신 「±25% 안」. 없으면(경영관리) 지금 글 */
  basis?: string;
  /** 평가구분 지표: 원장 줄 출처 표지 읽기(lib/evals/unit-card.ts readLedgerTag) — 추진성과 원장 보강이 그 평가내용 줄만 고르고 표지를 걷음(fillClosingOutcome tagOf). 없으면(경영관리) 지금 고르기 */
  ledgerTag?: LedgerTagReader;
  /**
   * 평가구분 지표: 전체 분량 경고의 목표(lib/evals/engine.ts evFillVolume — 절이 선 평가내용만, 분량 채움 보강 목표와 같은 셈). 없거나 null을 내면 배정 쪽 전체(mgVolumeWarning).
   * itemOnly면 전체 경고를 내지 않음(쪽 있는 평가내용이 하나뿐이고 그 평가내용별 분량 경고가 같은 셈을 이미 냄 — 2026-11-24 표본 SG-9 중복)
   */
  volume?: (spec: ReportSectionSpec) => (FillVolume & { itemOnly?: boolean }) | null;
  /** 평가구분 지표(주체 열쇠 unit: — app/(app)/evals/prepare-unit.ts): 경고 글을 지표 말로(카드·경영관리 기준을 빼고). 없으면(경영관리) 지금 글 그대로 */
  subject?: "unit";
  /**
   * 평가구분 지표: 성과 대주제가 따로 있는 평가내용(lib/evals/unit-card.ts evCloseThemes, 2026-11-25) — 닫기 관례 글(mgClosePrompt close.themes)·닫기 점검(unclosedPartKeys)이 그 대주제만 봄.
   * 없으면(경영관리·성과 대주제 없는 지표) 지금 그대로
   */
  closeThemes?: MgCloseTheme[];
}

/**
 * 카드 원장의 시점(2026-10-12): 원본 판(cards.edition YYMMDD)과 그 뒤 원장 JSON 저장 횟수(data_rev)·마지막 수정일 — 카드와 첨부의 같은 항목 값이 다를 때
 * AI가 「더 최근 자료」를 고르는 근거. 요청에 카드 날짜가 없으면 「올해 실적 재료」의 작성일(오늘)을 카드 날짜로 읽어 옛 카드 값을 고른 일이 있었음(13-4)
 */
export function mgCardAsOf(c: { edition?: string | null; data_rev?: number | null; updated_at?: string | null }): string {
  const m = /^(\d\d)(\d\d)(\d\d)$/.exec(String(c.edition ?? ""));
  const ed = m ? `’${m[1]}.${Number(m[2])}.${Number(m[3])}. 판` : "판 모름";
  const rev = Number(c.data_rev ?? 0);
  const d = /^\d\d(\d\d)-(\d\d)-(\d\d)/.exec(String(c.updated_at ?? ""));
  if (rev > 0) return `${ed}(그 뒤 원장 수정 ${rev}회${d ? ` — 마지막 ’${d[1]}.${Number(d[2])}.${Number(d[3])}.` : ""})`;
  return `${ed}(그 뒤 원장 수정 없음)`;
}

/** 카드 「지적 및 개선방안」의 실제 지적 행(행마다 지적 줄을 이은 글 — 빈 표시·「지적사항 없음」 줄은 뺌, findings.ts) */
export function mgFindingRows(card: Json): string[] {
  return (card?.findings?.rows ?? [])
    .map((r: Json) =>
      (Array.isArray(r?.finding) ? r.finding : [])
        .map((x: unknown) => String(typeof x === "string" ? x : ((x as Json)?.text ?? "")))
        .filter((t: string) => t.replace(/[\s∙•·\-]/g, "") && !isNoFindingLine(t))
        .join(" "),
    )
    .filter(Boolean);
}

/** 경영관리 마커: 지적 및 개선방안 칸에 지적이 있으면 지적개선(「지적사항 없음」 줄은 지적 아님 — findings.ts), 26년 신규 체크면 신규 */
export function mgMarkers(card: Json): Marker[] {
  const out: Marker[] = [];
  if (mgFindingRows(card).length) out.push("지적개선");
  if (card?.overview?.checks?.new) out.push("신규");
  return out;
}

/** 지적개선 표지 자리 문턱: 지적 행의 글자 두 개 묶음 중 그 절 글에만 있는 묶음(모든 절에 있는 묶음은 뺌)의 비율 — 이보다 낮으면 첫 자리(예전 그대로) */
export const MG_FINDING_MIN = 0.3;

/**
 * 지적개선 표지를 붙일 절(결정론, 2026-10-15): 지적 행마다 글이 가장 많이 겹치는 절 열쇠(같으면 앞 절, 중복 없음).
 * 절 글 = 대주제 제목·절 제목·그 절 블록 글(blockTexts), 겹침 = 지적 행 글자 두 개 묶음(ground.ts bigramSet) 중 그 절 글에 있고 모든 절에 있지는 않은 묶음의 비율.
 * 마커에 지적개선이 없거나(「지적사항 없음」뿐) 문턱(MG_FINDING_MIN) 아래면 그 행은 빼고, 다 빠지면 빈 목록(렌더러는 예전처럼 첫 대주제 띠)
 */
export function mgFindingParts(spec: ReportSectionSpec, card: Json): string[] {
  const parts = spec.mg?.parts ?? [];
  const rows = mgFindingRows(card);
  if (!parts.length || !rows.length || !spec.sub.markers.includes("지적개선")) return [];
  const at = spec.mg?.at ?? [];
  const blocks = spec.blocks ?? [];
  const sets = parts.map((p) => bigramSet(plainText([p.themeTitle, p.title, ...blocks.flatMap((b, i) => (at[i] === p.key ? blockTexts(b) : []))].join("\n"))));
  const common = sets.length >= 2 ? new Set([...sets[0]].filter((g) => sets.every((s) => s.has(g)))) : new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    const f = [...bigramSet(plainText(row))];
    if (!f.length) continue;
    let best = -1;
    let top = 0;
    sets.forEach((s, i) => {
      const r = f.filter((g) => s.has(g) && !common.has(g)).length / f.length;
      if (r > top) [best, top] = [i, r];
    });
    if (best >= 0 && top >= MG_FINDING_MIN && !out.includes(parts[best].key)) out.push(parts[best].key);
  }
  return out;
}

/** spec.mg.finding을 다시 정함(집필 답 정리·다시 점검 공용) — 고를 절이 없으면 필드를 지움 */
function withFinding(spec: ReportSectionSpec, card: Json): void {
  if (!spec.mg) return;
  const finding = mgFindingParts(spec, card);
  const mg: MgDraftMeta = { ...spec.mg, finding };
  if (!finding.length) delete mg.finding;
  spec.mg = mg;
}

/** 요청 글에 넣는 전년 절 글 상한(자): 고른 평가내용의 절 본문 — 넘치면 뒤 절은 제목만 */
export const MG_PRIOR_CHARS = 40_000;

/** request.md에 있어야 하는 절 */
export const MG_REQUEST_SECTIONS = [
  "header",
  "markers.none",
  "skeleton.head",
  "skeleton.line",
  "skeleton.defaults",
  "skeleton.none",
  "actuals.head",
  "actuals.kpi",
  "actuals.kpiExpected",
  "actuals.kpiNone",
  "actuals.kpiOutcome",
  "actuals.outcomeHead",
  "actuals.outcomeItem",
  "actuals.monthlyHead",
  "actuals.monthlyItem",
  "actuals.monthlyNone",
  "lens.head",
  ...LENS_GROUPS.map((g) => `lens.group.${g}` as const),
  "lens.item",
  "lens.itemPlain",
  "prior.head",
  "prior.item",
  "prior.titleOnly",
  "prior.tail",
  "files.head",
  "files.item",
  "files.relation.card",
  "files.relation.matched",
  "files.relation.same",
  "files.relation.biz",
  "files.relation.biz-draft",
  "files.relation.described",
  "files.relation.biz-described",
  "files.relation.imageRead",
  "plan.head",
  "plan.conflict.head",
  "plan.conflict.item",
  "volume.plan",
  "close.strict",
  "close.majority",
  "close.loose",
  "close.none",
  "plan.part",
  "plan.block",
  "plan.human",
  "plan.materialsHead",
  "plan.material",
  "plan.tail",
  "plan.added",
  "plan.request",
  ...PDCA_REQUEST_SECTIONS,
] as const;
type RequestKey = (typeof MG_REQUEST_SECTIONS)[number];

/** AI 답 필드(schema.md 절 이름) */
export const MG_DRAFT_OUT_FIELDS = ["parts", "part.key", "part.title", "part.blocks", "caption"] as const;
export const MG_DRAFT_SCHEMA_FIELDS = [...MG_DRAFT_OUT_FIELDS, ...BLOCK_OUT_FIELDS.map((k) => `block.${k}`)];

/** 경영관리 집필 프롬프트 파일(resources/prompts/report-draft-mg)에 있어야 하는 절 */
export const MG_DRAFT_PROMPT_SPEC: PromptSpec = { system: ["system"], request: [...MG_REQUEST_SECTIONS, ...KB_SECTIONS, ...KB_MG_SECTIONS], schema: MG_DRAFT_SCHEMA_FIELDS };

export function mgDraftOutSchema(desc?: Descriptions) {
  const d = <T extends z.ZodType>(s: T, key: (typeof MG_DRAFT_OUT_FIELDS)[number]) => described(s, desc, key);
  return z.object({
    parts: d(z.array(z.object({ key: d(z.string(), "part.key"), title: d(z.string(), "part.title"), blocks: d(z.array(blockOutSchema(desc)), "part.blocks") })), "parts"),
    caption: d(z.string(), "caption"),
  });
}
export const MgDraftOut = mgDraftOutSchema();
export type MgDraftOutput = z.infer<typeof MgDraftOut>;

const yy = (n: number) => String(n % 100).padStart(2, "0");

/**
 * 요청 글의 자료 블록(구성안·집필 공용 — 절 다시 짜기도 구성안 요청이라 같음): 머리(지표·카드·마커) → PDCA 뼈대(카드 칸을 단계별로 — mg-pdca.ts, 평문 카드 글은 그대로) → 전년 보고서 골격과 추천 평가내용 → 올해 실적 재료 → 평가 기준·평가위원 관점 →
 * 전년 보고서 절 글(evals의 절 — 상한 MG_PRIOR_CHARS) → 첨부. evals = 글을 넣을 평가내용(구성안은 추천 값, 집필은 승인된 구성안의 평가내용)
 */
export function mgMaterialsPrompt(p: PromptSet, card: Json, ctx: MgDraftContext, year: number, evals: number[], files: ReportFile[] = [], lens: LensRef[] = [], actuals?: YearActuals): string {
  const r = (key: RequestKey, vars: Record<string, string | number> = {}) => fillFrom(p, "request", key, vars);
  const lines = [r("header", { year, indicator: ctx.indicator, taskNo: ctx.taskNo, title: dataText(String(card?.title ?? "")), markers: ctx.markers.join("·") || r("markers.none"), card: dataEnvelope("card", inspectionCardText(card)), asOf: ctx.cardAsOf || "시점 모름" })];
  // PDCA 뼈대 줄은 카드 글 그대로(봉투 밖) — 봉투 이름 태그만 무력화(dataText, 틀 글에는 봉투 이름이 없음)
  const pdca = dataText(mgPdcaPrompt(p, mgPdcaSkeleton(card)));
  if (pdca) lines.push("", pdca);
  lines.push("", r("skeleton.head", { priorYear: year - 1 }));
  const sk = skeletonLines(ctx.prior, ctx.items);
  if (sk.length) lines.push(...sk.map((line) => r("skeleton.line", { line })));
  else lines.push(r("skeleton.none"));
  lines.push(r("skeleton.defaults", { evals: ctx.evals.length ? ctx.evals.map((n) => `평가내용 ${n}`).join("·") : "—" }));
  if (actuals) {
    // 봉투 밖 줄이라 카드 칸 값은 dataText(봉투 이름 태그만 무력화 — 다른 글자는 그대로, 2026-11-17)
    lines.push("", r("actuals.head", { year, today: actuals.today || "—" }));
    for (const k of actuals.kpi) {
      const name = dataText(k.name);
      const actual = k.outcome ? r("actuals.kpiOutcome", { value: dataText(k.outcome) }) : k.expected ? r("actuals.kpiExpected", { value: dataText(k.expected) }) : r("actuals.kpiNone", { yy: yy(year), name });
      lines.push(r("actuals.kpi", { name, unit: dataText(k.unit) || "—", prevYY: yy(year - 1), prev: dataText(k.prev) || "—", yy: yy(year), target: dataText(k.target) || "—", actual }));
    }
    if (actuals.monthly.length) {
      lines.push(r("actuals.monthlyHead", { yy: yy(year) }));
      for (const m of actuals.monthly) lines.push(r("actuals.monthlyItem", { period: dataText(m.period) || "—", line: dataText(m.line) }));
    } else lines.push(r("actuals.monthlyNone"));
    if (actuals.outcome?.length) {
      lines.push(r("actuals.outcomeHead"));
      for (const line of actuals.outcome) lines.push(r("actuals.outcomeItem", { line: dataText(line) }));
    }
  }
  if (lens.length) {
    lines.push("", r("lens.head"));
    for (const g of LENS_GROUPS) {
      const refs = lens.filter((x) => x.group === g);
      if (!refs.length) continue;
      lines.push("", r(`lens.group.${g}`));
      refs.forEach((x, i) => lines.push("", r(x.where ? "lens.item" : "lens.itemPlain", { n: i + 1, title: x.title, where: x.where, text: x.text })));
    }
  }
  const secs = ctx.prior.filter((s) => evals.includes(s.evalNo)).sort(partOrder);
  if (secs.length) {
    lines.push("", r("prior.head", { priorYear: year - 1, priorYY: yy(year - 1), count: secs.length }));
    let used = 0;
    secs.forEach((s, i) => {
      const label = mgPartLabel(s);
      if (used + s.text.length > MG_PRIOR_CHARS) lines.push("", r("prior.titleOnly", { n: i + 1, label }));
      else {
        used += s.text.length;
        lines.push("", r("prior.item", { n: i + 1, label, text: s.text }));
      }
    });
    lines.push("", r("prior.tail"));
  }
  if (files.length) {
    lines.push("", r("files.head", { count: files.length }));
    files.forEach((f, i) => {
      lines.push("", r("files.item", { n: i + 1, name: dataText(f.name), relation: fileRelationText((k) => r(k as RequestKey), f) }));
      // 첨부 글은 HTML 표를 편 글(flattenHtmlTables — 주요사업 sectionPrompt·작성지원과 같게, 2026-11-26)로 봉투에 넣음(봉투 이름의 여닫는 태그만 무력화, lib/ai/envelope.ts).
      // 숫자 대조는 원문 그대로, 인용 대조 열쇠(evidenceKey)는 원문 + 편 글
      lines.push(dataEnvelope("attachment", flattenHtmlTables(f.text)));
    });
  }
  return lines.join("\n");
}

/** 분량 목표 쪽수(0보다 큰 수만) */
const targetPages = (pages: number | null | undefined) => (typeof pages === "number" && pages > 0 ? pages : null);

/** 절 머리만 있는 빈 초안 — mgSpecHeight(사업 조판과 같은 셈)로 머리 높이(평가내용 상자·대주제 띠·절 제목 줄 + 위아래 여백)를 잼(구성안 분량 어림 mg-data-blocks.ts도 이 틀에 블록을 얹음) */
export const headOnly = (parts: MgPart[]): ReportSectionSpec => ({ version: 3, card: { id: "", taskNo: "", title: "" }, business: { no: 0, name: "" }, task: { no: "", title: "", bp: false }, sub: { mark: "", title: "", markers: [] }, rows: [], blocks: [], results: [], caption: "", module: 1, mg: { indicator: "", parts, at: [] } });

/** 블록 종류별 어림 높이 줄(주요사업 「판면 예산」과 같은 표 — lib/reports/fit.ts blockCosts, 표 모양 4종 줄은 경영관리만 tableShapeCosts). 칸 불릿은 글 한도와 같은 「불릿 하나 = L줄」(2026-10-29) */
const costLines = () => [...blockCosts(true, true), tableShapeCosts(true)].map((x) => `  - ${x}`).join("\n");

/** 평가내용별 쪽 목표 한 줄(평가구분 지표 — 계획 §4.7 B19①, 지표 설정의 평가내용 쪽) */
export interface MgItemPages {
  no: number;
  title: string;
  pages: number;
  /**
   * 재료 없는 평가내용(「자료 필요」 — lib/evals/materials.ts evItemHasMaterial과 같은 판정, 2026-11-24 표본 SG-3): 구성안 분량 안내(mgVolumePrompt)의
   * 쪽·높이·블록 수·절 수에서 이 쪽을 빼고 평가내용별 줄도 안 냄. 집필(mgPlanPrompt)은 이 표지 대신 승인된 구성안의 절로 가름. 없으면 지금 셈
   */
  need?: boolean;
  /** 이 평가내용의 설정 대주제 수(평가구분 지표 — 구성안 분량 안내의 절 수 하한에 재료 있는 평가내용 것만 더함, 2026-12-11 EA#2). 없으면 0 */
  themes?: number;
}

/** 구성안 분량 글 선택값(평가구분 지표). 하나도 주지 않으면 지금 글 그대로 */
export interface MgVolumeOpts {
  /** 한 쪽 높이(mm — 판형 환산, MgOutlineMeta.pageMm과 같은 값). mm 예산(height·블록 영역)과 블록 수 감·절 수(환산 쪽 = 배정 쪽 × pageMm ÷ 판면 높이)에 씀. 없으면 판면 높이 */
  pageMm?: number;
  /** 절 상한(lib/evals/engine.ts evLimits). 없으면 MG_LIMITS */
  limits?: MgLimits;
  /** 평가내용별 쪽 목표 — volume.items 머리 + 평가내용마다 volume.item(쪽이 0보다 큰 것만). 없거나 비면 줄 없음 */
  items?: MgItemPages[];
  /** 최소 짜임(할당 1쪽 이하 — lib/evals/engine.ts evMinShape): 절 수 = 대주제 수(대주제 본문만 — 절 표지 없음), 블록 수 감 = blocks, volume.min 줄. 없으면 쪽당 2~3절 */
  min?: { themes: number; blocks: number };
  /** min 줄(volume.min)과 p가 평가구분 구성안 묶음이 아닐 때의 items 줄(volume.items·volume.item)을 채울 묶음 — 평가구분 절은 집필 묶음(report-draft-ev)에 있음. 없으면 p */
  extra?: PromptSet;
  /** 쪽 근거(지표 설정 pagesBasis — 규정·내부 배정·전년 기준). 「규정」이 아니면 평가구분 구성안 글이 「넘기지 않음」 대신 「±25% 안」(2026-12-11 EC#8). 없으면 규정 */
  basis?: string;
}

/** 평가내용별 쪽 목표 줄(volume.items·volume.item — 구성안·집필 분량 글 공용). 쪽이 0보다 큰 평가내용이 없으면 빈 목록 */
function itemPageLines(p: PromptSet, items: readonly MgItemPages[] | undefined, pageMm: number, basis?: string): string[] {
  const list = (items ?? []).filter((x) => x.pages > 0);
  if (!list.length) return [];
  // 평가구분 집필 묶음(report-draft-ev)은 쪽 근거가 「규정」이 아닐 때 volume.items.loose(2026-12-11 EC#8)
  const head = basisRule(basis) === "loose" && "volume.items.loose" in p.request ? fillFrom(p, "request", "volume.items.loose", { basis: basis ?? "" }) : fillFrom(p, "request", "volume.items");
  return [head, ...list.map((x) => fillFrom(p, "request", "volume.item", { no: x.no, title: x.title, pages: x.pages, height: Math.round(x.pages * pageMm) }))];
}

/**
 * 성과 대주제 절인가(평가구분 수치 띠 전년 칸 과반 검사 yearIssues outcomeAt — mg-data-blocks.ts outcomePart와 같은 판정, 그 모듈이 이 모듈을 import해 따로 둠):
 * 대주제 이름이 성과 대주제이거나, 그 평가내용에 설정 성과 대주제가 있고 그 대주제 절. 성과 대주제가 없는 평가내용은 isCloseTarget이 늘 참이라 some(evalNo)로 막음
 */
const outcomePart = (p: MgPart | undefined, themes?: readonly MgCloseTheme[]) => Boolean(p && (isOutcomeTheme(p.themeTitle) || ((themes ?? []).some((t) => t.evalNo === p.evalNo) && isCloseTarget(p, themes))));

/** 쪽 근거 → 분량 글 갈래: 없거나 「규정」이면 rule(넘기지 않음), 그 밖은 loose(±25% 안) */
const basisRule = (basis: string | undefined) => (!basis || basis === "규정" ? "rule" : "loose");

/**
 * 분량 안내에 쓸 쪽(평가구분 지표 — 2026-11-24 표본 SG-3: 8쪽 중 재료 있는 평가내용 4쪽인데 8쪽 기준 블록 21개를 안내해 평가내용마다 약 3쪽이 됨):
 * 배정 쪽 − 빠지는 평가내용 쪽 합(drop — 쪽이 0보다 큰 것만). 빠지는 것이 없거나 남는 쪽이 0 이하면 배정 쪽 그대로(지금 셈)
 */
function shareOf(pages: number | null | undefined, drop: readonly MgItemPages[]): number | null | undefined {
  const n = targetPages(pages);
  const minus = drop.reduce((s, x) => s + (x.pages > 0 ? x.pages : 0), 0);
  return n && minus > 0 && n - minus > 0 ? n - minus : pages;
}

/**
 * 구성안 요청 「분량 목표」(report-outline-mg/request.md volume.* — 2026-10-12 D1): 배정 쪽 · 판면 높이 · 머리 높이 · 블록 수 감 · 절 수(쪽당 2~3절 언저리)별 블록 영역과 절당 분량.
 * 배정이 없으면 빈 글(분량 목표 없이). opts(평가구분 지표 — 없으면 지금 글): pageMm = 환산한 한 쪽 높이(mm 예산과 블록 수 감·절 수 — 배정 쪽·판면 높이 표시는 그대로),
 * limits = 절 상한, items = 평가내용별 쪽 목표 줄, min = 최소 짜임(절 수·블록 수 감을 그 값으로 + volume.min 줄).
 * 블록 수 감·절 수는 판면 기준 환산 쪽(배정 쪽 × pageMm ÷ 판면 높이)으로 셈(2026-11-24 표본 — 배정 6쪽 × 112mm를 6쪽으로 세어 블록 36개를 안내했음, 환산 약 2.6쪽이면 16개)
 * items에 재료 없는 평가내용(need)이 있으면 쪽·높이·블록 수·절 수는 그 쪽을 뺀 몫(shareOf)으로 세고 그 평가내용 줄은 안 냄
 * 평가구분 구성안 묶음(report-outline-ev, 2026-12-11 EA#2·EC#8): 쪽 근거(basis)가 「규정」일 때만 「넘기지 않음」(아니면 「±25% 안」), 평가내용 줄은 그 묶음의 volume.item(블록 수 감 = 블록 수 감 × 쪽 비율),
 * 절 수 하한 ≥ 재료 있는 평가내용의 설정 대주제 수 합(items[].themes). 경영관리 묶음은 지금 글 그대로
 */
export function mgVolumePrompt(p: PromptSet, pages: number | null | undefined, opts: MgVolumeOpts = {}): string {
  const n = targetPages(shareOf(pages, (opts.items ?? []).filter((x) => x.need)));
  if (!n) return "";
  const pageMm = opts.pageMm ?? PAGE_MM.height;
  const limits = opts.limits ?? MG_LIMITS;
  const height = Math.round(n * pageMm);
  const eq = opts.pageMm && opts.pageMm !== PAGE_MM.height ? (n * opts.pageMm) / PAGE_MM.height : n;
  const cap = opts.min ? opts.min.blocks : planBlockCap(eq);
  const kept = opts.items?.filter((x) => !x.need);
  // 평가구분: 절 수 하한 ≥ 재료 있는 평가내용의 설정 대주제 수 합(2026-12-11 EA#2 — 대주제마다 절이나 본문 하나)
  const themes = (kept ?? []).reduce((s, x) => s + (x.themes ?? 0), 0);
  const lo = opts.min ? opts.min.themes : Math.min(limits.parts, Math.max(1, Math.floor(eq * 2), themes));
  const hi = opts.min ? opts.min.themes : Math.min(limits.parts, Math.max(lo, Math.ceil(eq * 3)));
  const marks = "가나다라마바사아";
  // 평가구분 구성안 묶음(report-outline-ev — 쪽 근거 절이 있음): 쪽 근거 글·평가내용별 블록 수 감. 경영관리 묶음은 지금 글 그대로
  const ev = "volume.limit.rule" in p.request;
  const rule = basisRule(opts.basis);
  const lines = [fillFrom(p, "request", "volume.head", { pages: n, pageMm: PAGE_MM.height, height, blocks: cap, evalMm: HEAD_PART_MM.biz, themeMm: HEAD_PART_MM.task, titleMm: titleMm("", []).toFixed(1), costs: costLines() })];
  for (let k = lo; k <= hi; k++) {
    // 최소 짜임은 대주제 본문 k개(절 표지 없음 — 대주제 띠만), 아니면 한 대주제의 절 k개
    const heads = opts.min ? Array.from({ length: k }, (_, i) => part(i + 1, "")) : Array.from({ length: k }, (_, i) => part(1, marks[i]));
    const area = Math.max(0, Math.round(height - mgSpecHeight(headOnly(heads))));
    lines.push(fillFrom(p, "request", "volume.part", { parts: k, area, perPart: Math.round(area / k), perBlocks: Math.max(1, Math.round(cap / k)) }));
  }
  const ex = opts.extra ?? p;
  if (ev) lines.push(fillFrom(p, "request", `volume.limit.${rule}`, { pages: n, basis: opts.basis ?? "" }));
  const listed = (kept ?? []).filter((x) => x.pages > 0);
  if (ev && listed.length) {
    // 평가내용별 블록 수 감 = 지표 블록 수 감 × 그 평가내용 쪽 비율(2026-12-11 EA#2 — CE-5 평가내용 3이 배정의 48%인 블록 6개)
    lines.push(fillFrom(p, "request", `volume.items.${rule}`, { basis: opts.basis ?? "", blocks: cap }));
    lines.push(...listed.map((x) => fillFrom(p, "request", "volume.item", { no: x.no, title: x.title, pages: x.pages, height: Math.round(x.pages * pageMm), blocks: Math.max(1, Math.round((cap * x.pages) / n)) })));
  } else lines.push(...itemPageLines(ex, kept, pageMm));
  if (opts.min) lines.push(fillFrom(ex, "request", "volume.min", { pages: n, themes: opts.min.themes }));
  lines.push(fillFrom(p, "request", "volume.tail"));
  return lines.join("\n");
}

/** 머리 높이 어림용 절(평가내용 1·대주제 1, 제목 한 줄) */
const part = (themeNo: number, mark: string): MgPart => ({ key: `1.${themeNo}.${mark}`, evalNo: 1, evalTitle: "", themeNo, themeTitle: "", mark, title: "", story: "", why: "" });

/**
 * 집필 요청 블록 줄의 글 한도(칸 폭으로 센 한 줄 글자 수 P — composition.ts blockPerLine, 주요사업 글 한도와 같은 폭 셈). 판면 맞추기가 없어 줄 수 상한은 안 둠.
 * 칸 블록(2026-10-29): 「칸마다 불릿 하나 약 T자(한 줄 약 P자 × L줄)」 — L = mgBulletLines(P)(2025 경영관리 불릿 평균 글자 수 기준), T = L × P.
 * 「한 줄 약 P자」만 주면 좁은 칸(4칸 격자 8자)에 한 줄짜리 조각 불릿이 나옴(6-2 초안). 나란한 칸은 줄 수가 아니라 불릿 수·글자 수를 맞춤(AI는 줄바꿈 자리를 못 셈).
 * 인용·목소리(원문 길이)·막대 표(값 칸은 수치만)는 예전 글(한 줄 글자 수만 — fit.ts mgBulletCell)
 */
function mgLimitText(b: Composition["blocks"][number]): string {
  const w = blockPerLine(b);
  if (!w) return "없음(짧은 글)";
  if (w.unit === "line") return `불릿 ${b.cells}줄 이하 · 한 줄 약 ${w.perLine}자`;
  if (!mgBulletCell(b)) return `칸마다 한 줄 약 ${w.perLine}자${sideBySide(b) ? " · 나란한 칸은 줄 수를 같게(±1줄)" : ""}`;
  const l = mgBulletLines(w.perLine);
  return `칸마다 불릿 하나 약 ${l * w.perLine}자(한 줄 약 ${w.perLine}자 × ${l}줄)${sideBySide(b) ? " · 나란한 칸은 불릿 수와 칸 글자 수를 같게" : ""}`;
}

/**
 * 승인된 구성안 글(집필 요청 — 이 지표의 닫기 관례·분량 목표, 절마다 이야기 틀과 블록·글 한도). revise = 구성안 뒤 추가된 자료·담당자 요청(없으면 예전 글 그대로).
 * 값 충돌(구성안 mg.conflicts — 2026-10-30)이 있으면 머리 바로 뒤에 「쓰지 않을 값 → 쓸 값」 목록(plan.conflict.*), 없으면 예전 글 그대로.
 * 평가구분 지표: 한 쪽 높이는 ctx.pageMm → 구성안 mg.pageMm → 판면 높이 순(mm 예산만), items(평가내용별 쪽 목표)를 주면 분량 줄 뒤에 volume.items·volume.item 줄(집필 묶음 report-draft-ev). 없으면 지금 글.
 * items를 주면 구성안에 절이 없는 평가내용(「자료 필요」)의 쪽은 분량 글의 쪽·높이·블록 영역에서 빼고 그 줄도 안 냄(shareOf — 구성안 mgVolumePrompt·보강 목표 evFillVolume과 같은 뜻)
 */
export function mgPlanPrompt(p: PromptSet, c: Composition, ctx: Pick<MgDraftContext, "indicator" | "prior" | "pages" | "pageMm" | "closeThemes" | "basis">, revise?: PlanRevise | null, items?: readonly MgItemPages[]): string {
  const r = (key: RequestKey, vars: Record<string, string | number> = {}) => fillFrom(p, "request", key, vars);
  const lines = [r("plan.head", { message: c.message || "—", points: c.points.join(" · ") || "—" })];
  const conflicts = c.mg?.conflicts ?? [];
  if (conflicts.length) lines.push(r("plan.conflict.head"), ...conflicts.map((x) => r("plan.conflict.item", { item: x.item, drop: x.drop, keep: x.keep, why: x.why || "—" })));
  // 성과 대주제(평가구분 지표) — 맥락 값, 없으면 구성안 값(둘 다 없으면 지금 글)
  const themes = ctx.closeThemes ?? c.mg?.closeThemes;
  lines.push(mgClosePrompt(p, ctx.prior, ctx.indicator, themes?.length ? { themes } : undefined));
  const parts = c.mg?.parts ?? [];
  const planned = new Set(parts.map((x) => x.evalNo));
  const pages = targetPages(shareOf(ctx.pages, (items ?? []).filter((x) => !planned.has(x.no))));
  if (pages && parts.length) {
    const pageMm = ctx.pageMm || c.mg?.pageMm || PAGE_MM.height;
    const height = Math.round(pages * pageMm);
    const head = mgSpecHeight(headOnly(parts));
    const area = Math.max(0, Math.round(height - head));
    lines.push(r("volume.plan", { pages, parts: parts.length, blocks: c.blocks.length, height, headMm: Math.round(head), area, perPart: Math.round(area / parts.length), perBlock: c.blocks.length ? Math.round(area / c.blocks.length) : area, costs: costLines() }));
    // 평가구분 집필 묶음(report-draft-ev — 쪽 근거 절이 있음): 쪽 근거 줄(2026-12-11 EC#8). 경영관리 묶음은 지금 글 그대로
    if ("volume.limit.rule" in p.request) lines.push(fillFrom(p, "request", `volume.limit.${basisRule(ctx.basis)}`, { pages, basis: ctx.basis ?? "" }));
    lines.push(...itemPageLines(p, items?.filter((x) => planned.has(x.no)), pageMm, ctx.basis));
  }
  let n = 0;
  for (const part of parts) {
    const fw = MG_FRAMEWORKS.find((f) => f.story === part.story);
    lines.push(r("plan.part", { key: part.key, where: mgPartLabel(part), story: storyLabel(part.story, part.subStory) || "—", fit: fw?.fit ?? "—", why: part.why || "—" }));
    for (const b of c.blocks.filter((x) => x.at === part.key)) {
      n += 1;
      const figs = b.figures.map((f) => `${FIGURE_LABEL[f.kind]}/${f.size}/${f.pos} 「${f.desc}」`).join(", ");
      lines.push(r("plan.block", { n, kind: b.variant ? `${b.kind}:${b.variant}` : b.kind, label: b.label || "전폭", layout: planLayoutText(b), stage: b.stage ? ` · 단계 ${b.stage}` : "", purpose: b.purpose || "—", cells: b.cells, limit: mgLimitText(b), materials: b.materials.join("·") || "—", figures: figs || "없음" }));
      if (b.by === "human" || b.memo) lines.push(r("plan.human", { memo: b.memo || "없음" }));
    }
  }
  lines.push(r("plan.materialsHead"));
  for (const m of c.materials) lines.push(r("plan.material", { id: m.id, kind: MATERIAL_LABEL[m.kind], text: m.text, when: m.when || "—", source: m.source || "—", found: m.kind === "need" ? "자료 필요" : m.found ? "원문 확인" : "원문 못 찾음" }));
  lines.push(r("plan.tail", { memo: c.memo || "없음" }));
  return lines.join("\n") + planReviseText(p, revise);
}

/** 【확인】 자리표시 상한 — 절마다 2개(report-draft-mg/inputs.md), 절이 둘 이하면 주요사업 소항목과 같은 4개 */
const needsCap = (parts: number) => Math.max(NEEDS_MAX, parts * 2);

const numKey = (tok: string) => tok.replace(/,/g, "").replace(/\s+/g, "").replace(/퍼센트/, "%");

/** spec의 모든 글 + 절 제목(숫자 대조) */
/**
 * 추진성과 블록의 수치 반복 경고(경고만 — 경영관리는 자동 고치기 없음, 2026-10-14): 절마다 라벨이 추진성과·추진실적·성과인 블록의 글을
 * 같은 절의 다른 블록 글과 견줌(주요사업 resultRepeatIssue와 같은 규칙)
 */
export function mgResultRepeats(spec: ReportSectionSpec): string[] {
  const blocks = spec.blocks ?? [];
  const at = spec.mg?.at ?? [];
  const out: string[] = [];
  for (const key of [...new Set(at)]) {
    const mine = blocks.filter((_, i) => at[i] === key);
    const isRes = (b: Block) => /^(추진성과|추진실적|성과)$/.test(b.label.trim());
    const issue = resultRepeatIssue(mine.filter(isRes).flatMap(blockTexts).join("\n"), mine.filter((b) => !isRes(b)).flatMap(blockTexts).join("\n"));
    if (issue) out.push(issue);
  }
  return out;
}

export const mgSpecText = (spec: ReportSectionSpec, rowUnits = false) => [sectionText(spec, rowUnits), ...(spec.mg?.parts ?? []).map((p) => `${p.themeTitle}\n${p.title}`)].join("\n");

/** 성과로 닫지 않은 절(대주제 본문 제외) — 구성안 점검과 같은 규칙(mg-outline.ts unclosedPartKeys — 기본은 「추진실적」 열·대주제 공용 추진성과 인정, 엄격 지표는 마지막 블록 「추진성과」만) */
function unclosedParts(parts: MgPart[], blocks: Block[], at: string[], strict: boolean, closeThemes?: readonly MgCloseTheme[]): MgPart[] {
  const open = new Set(unclosedPartKeys(parts, blocks.map((b, i) => ({ at: at[i] ?? "", label: b.label, kind: b.kind, variant: b.variant })), strict, closeThemes));
  return parts.filter((p) => open.has(p.key));
}

/** 승인한 절을 쓰지 않은 경고(집필 점검·분량 보강이 절을 되살린 뒤 다시 셀 때 공용 — mg-fill.ts mgFillPatch). 모두 썼으면 null */
export function missingPartsWarning(planned: readonly MgPart[], used: readonly MgPart[]): string | null {
  const missing = planned.filter((p) => !used.some((u) => u.key === p.key));
  return missing.length ? `${MISSING_PARTS_HEAD}${planned.length}개 중 ${missing.length}개(${missing.map(mgPartLabel).join(" / ")})를 쓰지 않았습니다 — 다시 만들거나 구성안을 고쳐 주세요.` : null;
}
/** 승인한 절 경고의 앞부분(mgFillPatch가 1차 경고를 찾아 바꿈) */
export const MISSING_PARTS_HEAD = "구성안: 승인한 절 ";

/** 닫기 경고 한 줄(집필·다시 점검 공용) */
const closeWarning = (open: MgPart[], strict: boolean) =>
  strict
    ? `절: ${open.map(mgPartLabel).join(" / ")}의 마지막 블록이 라벨 「추진성과」가 아닙니다 — 이 지표의 2025 보고서는 절마다 「추진성과」 행으로 닫았습니다.`
    : `절: ${open.map(mgPartLabel).join(" / ")}이(가) 성과(「추진성과」 행·「추진실적」 열)로 닫히지 않았습니다.`;

/** 분량 경고 폭(±25%) — 카드 몫은 2025 쪽 비율로 나눈 어림이라 넓게(2026-10-12 사용자 결정 D1) */
export const MG_VOLUME_BAND = 0.25;

/**
 * 분량 경고(D1): 어림 높이(mm — mgSpecHeight)가 배정 쪽 × 한 쪽 높이의 ±25% 밖이면 한 줄, 안이거나 배정이 없으면 null.
 * pageMm = 한 쪽 높이(평가구분 지표의 판형 환산 — 없으면 판면 높이). 글의 「약 N쪽」은 배정 쪽 단위(어림 mm ÷ 한 쪽 높이)
 */
export function mgVolumeWarning(mm: number, pages: number | null | undefined, pageMm: number = PAGE_MM.height, unit = false): string | null {
  const n = targetPages(pages);
  if (!n) return null;
  const budget = n * pageMm;
  const ratio = (mm - budget) / budget;
  if (Math.abs(ratio) <= MG_VOLUME_BAND) return null;
  const pct = Math.round(ratio * 100);
  return `분량: 어림 ${Math.round(mm)}mm(약 ${(mm / pageMm).toFixed(1)}쪽) — 배정 ${n}쪽(${unit ? "지표 설정 쪽 수" : "작성분량 기준"}) 대비 ${pct > 0 ? "+" : ""}${pct}% — ${ratio > 0 ? "블록·칸 글을 줄이거나 구성안에서 블록을 빼 주세요." : "근거가 있으면 블록·칸을 보태 주세요."}`;
}

/**
 * 평가구분 지표의 전체 분량 경고(2026-11-24 표본 SG-3 — 「자료 필요」로 절이 없는 평가내용 몫까지 세어 평가내용별 「규정 분량 초과」와 부딪혔음):
 * 목표 = 분량 채움 보강 목표(FillVolume.target — 절이 선 평가내용의 배정 + 규정을 넘은 평가내용은 그 어림). 폭·문구는 mgVolumeWarning과 같고 배정 글만 「자료가 있는 평가내용 몫」
 */
function evVolumeWarning(mm: number, target: number, pageMm: number): string | null {
  const ratio = (mm - target) / target;
  if (Math.abs(ratio) <= MG_VOLUME_BAND) return null;
  const pct = Math.round(ratio * 100);
  return `분량: 어림 ${Math.round(mm)}mm(약 ${(mm / pageMm).toFixed(1)}쪽) — 자료가 있는 평가내용 몫 약 ${(target / pageMm).toFixed(1)}쪽 대비 ${pct > 0 ? "+" : ""}${pct}% — ${ratio > 0 ? "블록·칸 글을 줄이거나 구성안에서 블록을 빼 주세요." : "근거가 있으면 블록·칸을 보태 주세요."}`;
}

/**
 * 집필 점검 보강(2026-10-12 — 경고만, 집필·다시 점검 공용): 표의 빈 값 칸·수치 띠의 빈 큰 수치(자리표시 없이 빈 칸), 초안 전체 그림 자리 0
 * (report-draft-mg/blocks.md 그림 자리 — 2025 경영관리 보고서는 절마다 사진·삽화 1~3장), 같은 절 안 같은 도식 반복(주요사업 repeatedKinds — 경영관리는 표도 예외), 분량.
 * unit(평가구분 지표): 그림 자리·분량 글에서 경영관리 기준(2025 경영관리 보고서·작성분량)을 뺌
 */
function mgShapeWarnings(spec: ReportSectionSpec, volume?: MgDraftContext["volume"], unit = false): string[] {
  const out: string[] = [];
  const blocks = spec.blocks ?? [];
  for (const b of blocks) {
    const where = b.label ? `[${b.label}] ` : "";
    if (isGridTable(b)) {
      const cols = new Map<string, number>();
      for (const c of b.cells)
        c.bullets.forEach((v, k) => {
          if (v.trim()) return;
          const name = b.items[k + 1] || `${k + 2}번째 열`;
          cols.set(name, (cols.get(name) ?? 0) + 1);
        });
      if (cols.size) out.push(`빈 칸: ${where}표의 ${[...cols].map(([name, n]) => `「${name}」 ${n}칸`).join("·")}이 비었습니다 — 값이 근거에 없으면 【확인: …】로 두고, 올해 값이 하나도 없는 열은 빼고 그 실적은 자리표시 한 줄로 알립니다.`);
    }
    if (b.kind === "stats") {
      // 성과 문장(bullets[0])이 있으면 head가 비어도 정상(프롬프트: 수치가 아닌 성과는 head를 비우고 문장만) — 문장도 수치도 없는 칸만 빈 칸
      const n = b.cells.filter((c) => !c.head.trim() && !(c.bullets[0] ?? "").trim()).length;
      if (n) out.push(`빈 칸: ${where}수치 띠의 큰 수치 ${n}칸이 비었습니다 — 값이 근거에 없으면 【확인: …】로 둡니다.`);
    }
  }
  if (blocks.length && !blocks.some((b) => b.figures?.length))
    out.push(unit ? "그림 자리: 초안에 그림 자리가 없습니다 — 근거에 행사·현장·시스템 화면 같은 그릴 대상이 있으면 구성안 블록에 그림 자리를 더해 주세요." : "그림 자리: 초안에 그림 자리가 없습니다 — 2025 경영관리 보고서는 절마다 사진·삽화가 1~3장 붙습니다(제도·재무·보수처럼 그릴 대상이 없는 절은 0개). 근거에 행사·현장·시스템 화면 같은 그릴 대상이 있으면 구성안 블록에 그림 자리를 더해 주세요.");
  const at = spec.mg?.at ?? [];
  for (const p of spec.mg?.parts ?? []) {
    const again = repeatedKinds(blocks.filter((_, i) => at[i] === p.key)).filter((k) => k !== "table");
    if (again.length) out.push(`도식: ${mgPartLabel(p)}에서 같은 도식(${again.join("·")})을 두 번 이상 썼습니다 — 한 절 안에서는 한 번(표·불릿·막대·소주제 제외).`);
  }
  // 모양 다양성(2026-10-12 — 경고만): 한 절에 같은 표 모양 하나까지, 카드 전체 서로 다른 모양이 절반 넘게
  out.push(...mgVarietyIssues(blocks, at, (spec.mg?.parts ?? []).map((p) => ({ key: p.key, name: mgPartLabel(p) }))));
  // 빈 상자 칸(2026-10-15 후속 5 — 주요사업과 같은 셈·문구, 경고만)
  const hollow = hollowWarning(hollowBoxes(blocks, at));
  if (hollow) out.push(hollow);
  // 평가구분 지표는 절이 선 평가내용 몫과 견줌(volume — 함수가 null·목표 없음을 내면 배정 쪽 전체)
  const vol = volume?.(spec) ?? null;
  const mm = mgSpecHeight(spec);
  const page = spec.mg?.pageMm || PAGE_MM.height;
  const warn = vol?.itemOnly ? null : vol && vol.target && vol.target > 0 ? evVolumeWarning(mm, vol.target, page) : mgVolumeWarning(mm, spec.mg?.pages, spec.mg?.pageMm, unit);
  if (warn) out.push(warn);
  return out;
}

export interface MgDraftCheck {
  spec: ReportSectionSpec;
  unknownNumbers: string[];
  /** 근거에는 없지만 확인 전 그림 판독 구간에 있는 숫자(section.ts numberStates — 막힘 경고, 저장하지 않음) */
  imagePending: string[];
  warnings: string[];
  /** 앱이 정리하며 뺀 블록의 종류·모양(cleanBlocks) — 구성안 지킴 셈에서 덜어냄 */
  droppedShapes: Array<{ kind: string; variant: string }>;
  /** 추진성과 원장 보강(mg-close.ts fillClosingOutcome)으로 코드가 채운 절 열쇠 — 분량 채움 보강(mg-fill.ts)이 그 절 「추진성과」 블록을 다시 쓰지 않게 */
  closed: string[];
}

/**
 * AI 답 정리 + 점검(경영관리): 절마다 블록 정리(cleanBlocks — 원문 없는 인용·사례·정의는 뺌)를 하고 승인된 구성안의 절 순서로 펼침(spec.mg.at).
 * 숫자 대조 근거 = 카드 + extraText(첨부·전년 보고서 절·실사 답변), quoteOnly = 인용 대조에만(평가 기준·지적).
 * 경고: 구성안에 있는데 안 쓴 절·모르는 절·추진성과로 닫지 않은 절(이 지표 닫기 관례대로)·뺀 블록·빈 칸·그림 자리 0·절 안 같은 도식 반복·분량(배정 ±25%)·근거에 없는 숫자·값 충돌·제목 완료형·문체·올해 실적·문장·근거 약함.
 * 판면을 맞추지는 않음(자동 고치기 없음 — 경고만). 배정 쪽수·닫기 관례·지적개선 표지 자리는 spec.mg(pages·strictClose·finding)에 남겨 다시 점검·블록 고치기·렌더러가 씀
 */
export function verifyMgDraft(out: MgDraftOutput, card: Json, plan: Composition, ctx: MgDraftContext, extraText = "", quoteOnly = "", year?: number, today?: string): MgDraftCheck {
  // 인용·말풍선 대조는 두 트랙 공용 대조 열쇠(section.ts evidenceKey — 표를 편 글·카드 표 행 한 줄까지, 2026-10-29)
  const hay = evidenceKey(card, extraText, quoteOnly);
  const parts = plan.mg?.parts ?? [];
  const byKey = new Map(parts.map((p) => [p.key, p]));
  const got = new Map<string, { title: string; blocks: Block[] }>();
  const dropped: string[] = [];
  const droppedShapes: MgDraftCheck["droppedShapes"] = [];
  let strange = 0;
  for (const op of out.parts ?? []) {
    const key = String(op?.key ?? "").trim();
    const p = byKey.get(key);
    if (!p || got.has(key)) {
      strange += 1;
      continue;
    }
    // 평가구분 지표는 수치 표 칸을 덜 자름(blocks.ts cleanBlocks unit — 2026-11-25 C2 「잘린 표 글」)
    const c = cleanBlocks(op.blocks ?? [], cleanLine, (q) => quoteFoundIn(hay, q), { mg: true, ...(ctx.subject === "unit" ? { unit: true } : {}) });
    // 배치(전폭·단 띠·가로 반씩)는 승인된 구성안의 이 절 블록에서 옮김(AI가 정하지 않음)
    applyPlanLayout({ blocks: plan.blocks.filter((b) => b.at === key) }, c.blocks);
    dropped.push(...c.dropped);
    droppedShapes.push(...c.droppedShapes);
    got.set(key, { title: cleanLine(op.title, 80).replace(/^[가-하]\.\s*/, ""), blocks: c.blocks });
  }
  // 닫는 추진성과 원장 보강(집필이 빼거나 비운 추진성과 — 카드 원장 줄만, mg-close.ts)
  const closed = fillClosingOutcome(plan, got, card, cleanLine, ctx.ledgerTag);
  // 앱이 정리하며 뺐다고 센 블록을 보강으로 되살렸으면 뺀 셈에서 덜어냄(구성안 따름 셈이 어긋나지 않게)
  for (const sh of closed.shapes) {
    const i = droppedShapes.findIndex((d) => d.kind === sh.kind && d.variant === sh.variant);
    if (i >= 0) droppedShapes.splice(i, 1);
  }
  const blocks: Block[] = [];
  const at: string[] = [];
  const used: MgPart[] = [];
  const strict = mgCloseRule(ctx.prior).strict;
  // 성과 대주제(평가구분 지표 — 맥락 값, 없으면 구성안 값). spec.mg에 남겨 다시 점검이 같은 판정
  const closeThemes = ctx.closeThemes ?? plan.mg?.closeThemes;
  const pages = targetPages(ctx.pages);
  const unit = ctx.subject === "unit";
  // 한 쪽 높이(평가구분 지표의 판형 환산) — 맥락 값, 없으면 구성안 값. 둘 다 없으면 열쇠를 넣지 않음(경영관리 spec 직렬화 그대로)
  const pageMm = ctx.pageMm || plan.mg?.pageMm;
  for (const p of parts) {
    const g = got.get(p.key);
    if (!g || !g.blocks.length) continue;
    used.push({ ...p, title: p.mark ? g.title || p.title : "", why: "" });
    for (const b of g.blocks) {
      blocks.push(b);
      at.push(p.key);
    }
  }
  const spec: ReportSectionSpec = {
    version: 3,
    card: { id: String(card?.id ?? ""), taskNo: String(card?.taskNo ?? ""), title: String(card?.title ?? "") },
    business: { no: 0, name: ctx.indicator },
    task: { no: ctx.taskNo, title: String(card?.title ?? ""), bp: false },
    sub: { mark: "", title: String(card?.title ?? ""), markers: ctx.markers },
    rows: [],
    blocks,
    story: "",
    results: [],
    caption: cleanLine(out.caption, 200),
    module: 1,
    // 값 충돌은 구성안 것을 옮김(다시 점검이 구성안 없이 같은 경고를 내게 — 렌더러·높이 어림은 안 읽음)
    mg: { indicator: ctx.indicator, parts: used, at, ...(pages ? { pages } : {}), ...(strict ? { strictClose: true } : {}), ...(plan.mg?.conflicts?.length ? { conflicts: plan.mg.conflicts } : {}), ...(pageMm ? { pageMm } : {}), ...(closeThemes?.length ? { closeThemes: [...closeThemes] } : {}) },
  };
  withFinding(spec, card);
  const known = knownNumbers(card, extraText);
  const isKnown = (t: string) => known.has(numKey(t)) || known.has(numKey(t).replace(/(%|배)$/, ""));
  const text = mgSpecText(spec);
  const { unknown: unknownNumbers, imagePending } = numberStates(stripNeeds(mgSpecText(spec, true)), isKnown, extraText);
  const warnings: string[] = [];
  const missingPart = missingPartsWarning(parts, used);
  if (missingPart) warnings.push(missingPart);
  if (strange) warnings.push(`구성안: 구성안에 없는 절 ${strange}개를 답에 넣어 뺐습니다.`);
  const open = unclosedParts(used, blocks, at, strict, closeThemes);
  if (open.length) warnings.push(closeWarning(open, strict));
  // 블록 제목 화살표·표기 없는 상자(참고 — 두 트랙 공용, lib/reports/title-checks.ts, 2026-10-28)
  warnings.push(...guardFigures(blocks, at), ...dropped, ...closed.warnings, ...mgShapeWarnings(spec, ctx.volume, unit), ...styleWarnings(spec), ...arrowTitleWarnings(blocks), ...bareBoxWarnings(blocks), ...textShapeWarnings(blocks));
  if (year) warnings.push(...yearIssues(blocks, [], text, year, needsCap(used.length), unit ? { unit, outcomeAt: (i) => outcomePart(used.find((p) => p.key === at[i]), closeThemes) } : {}).map((x) => `올해 실적: ${x}`));
  if (year && unit) warnings.push(...pastTitleIssues(used.map((p) => p.title), year));
  const where = unit ? "근거 자료" : extraText.trim() ? "카드·근거 자료" : "카드";
  if (unknownNumbers.length) warnings.push(`${where}에 없는 숫자 ${unknownNumbers.length}개 — 원자료로 확인하거나 지워 주세요: ${unknownNumbers.slice(0, 8).join(", ")}`);
  if (imagePending.length) warnings.push(imagePendingWarning(imagePending));
  warnings.push(...consistencyWarnings(spec, today));
  const scores = groundScores(spec, `${cardOutline(card)}\n${inspectionCardText(card)}\n${extraText}`);
  const weak = scores.filter((x) => x.overlap < GROUND_WEAK);
  if (weak.length) {
    spec.ground = { weak: weak.map((x) => x.text), checked: scores.length };
    warnings.push(`근거 약함: 근거 글과 겹치는 말이 적은 문장 ${weak.length}개(판단 ${scores.length}개 중) — 원자료로 확인해 주세요: ${[...weak].sort((a, b) => a.overlap - b.overlap).slice(0, 5).map((x) => `「${x.text.slice(0, 30)}…」`).join(" / ")}`);
  }
  warnings.push(...proseIssues(spec).map((x) => `문장: ${x}`), ...mgResultRepeats(spec));
  const planned = resultPlanWarning(spec, today);
  if (planned) warnings.push(planned);
  warnings.push(...signalWarnings(spec, card));
  return { spec, unknownNumbers, imagePending, warnings, droppedShapes, closed: closed.keys };
}

/** 값 충돌(막힘 — spec.mg.conflicts의 버린 값이 남은 블록)·제목 완료형(참고) — 집필 점검·다시 점검이 같은 spec에서 같은 글을 냄(mg-consistency.ts, 2026-10-30) */
function consistencyWarnings(spec: ReportSectionSpec, today?: string): string[] {
  const title = titleDoneWarning(spec, today);
  return [...conflictWarnings(spec), ...(title ? [title] : [])];
}

/** 사람이 고친 경영관리 초안 다시 점검(블록 고치기·직접 고치기·되돌리기 뒤): 숫자 대조·값 충돌·제목 완료형(spec.mg.conflicts — 구성안 없이)·문체·올해 실적·문장·근거 약함·추진성과로 닫기·빈 칸·그림 자리·도식 반복·분량(spec.mg.pages — 평가구분 지표는 opts.volume, verifyMgDraft ctx.volume과 같은 셈). 판면 맞추기 없음 */
export function recheckMgSection(spec: ReportSectionSpec, card: Json, extraText = "", year?: number, today?: string, opts: { volume?: MgDraftContext["volume"]; subject?: MgDraftContext["subject"] } = {}): { spec: ReportSectionSpec; unknownNumbers: string[]; imagePending: string[]; warnings: string[] } {
  const known = knownNumbers(card, extraText);
  const next: ReportSectionSpec = { ...spec };
  // 평가구분 지표: 부르는 쪽 표지 또는 지표 초안에만 있는 spec.ev(분량 채움 보강 mg-fill.ts mgFillPatch의 다시 점검도 집필 점검과 같은 글을 내게)
  const unit = opts.subject === "unit" || Boolean(next.ev);
  delete next.fit;
  // 지적개선 표지 자리도 고친 블록 글로 다시 정함(필드가 없던 초안도 이때 정해짐)
  withFinding(next, card);
  const text = mgSpecText(next);
  const { unknown: unknownNumbers, imagePending } = numberStates(stripNeeds(mgSpecText(next, true)), (t) => known.has(numKey(t)) || known.has(numKey(t).replace(/(%|배)$/, "")), extraText);
  const warnings: string[] = [];
  const strict = Boolean(next.mg?.strictClose);
  const open = next.mg ? unclosedParts(next.mg.parts, next.blocks ?? [], next.mg.at, strict, next.mg.closeThemes) : [];
  if (open.length) warnings.push(closeWarning(open, strict));
  warnings.push(...mgShapeWarnings(next, opts.volume, unit), ...styleWarnings(next), ...arrowTitleWarnings(next.blocks ?? []), ...bareBoxWarnings(next.blocks ?? []), ...textShapeWarnings(next.blocks ?? []));
  if (year) warnings.push(...yearIssues(next.blocks ?? [], [], text, year, needsCap(next.mg?.parts.length ?? 1), unit ? { unit, outcomeAt: (i) => outcomePart(next.mg?.parts.find((p) => p.key === next.mg?.at[i]), next.mg?.closeThemes) } : {}).map((x) => `올해 실적: ${x}`));
  if (year && unit) warnings.push(...pastTitleIssues((next.mg?.parts ?? []).map((p) => p.title), year));
  const where = unit ? "근거 자료" : extraText.trim() ? "카드·근거 자료" : "카드";
  if (unknownNumbers.length) warnings.push(`${where}에 없는 숫자 ${unknownNumbers.length}개 — 원자료로 확인하거나 지워 주세요: ${unknownNumbers.slice(0, 8).join(", ")}`);
  if (imagePending.length) warnings.push(imagePendingWarning(imagePending));
  warnings.push(...consistencyWarnings(next, today));
  warnings.push(...proseIssues(next).map((x) => `문장: ${x}`), ...mgResultRepeats(next));
  const planned = resultPlanWarning(next, today);
  if (planned) warnings.push(planned);
  warnings.push(...signalWarnings(next, card));
  const scores = groundScores(next, `${cardOutline(card)}\n${inspectionCardText(card)}\n${extraText}`);
  const weak = scores.filter((x) => x.overlap < GROUND_WEAK);
  if (weak.length) {
    next.ground = { weak: weak.map((x) => x.text), checked: scores.length };
    warnings.push(`근거 약함: 근거 글과 겹치는 말이 적은 문장 ${weak.length}개(판단 ${scores.length}개 중) — 원자료로 확인해 주세요: ${[...weak].sort((a, b) => a.overlap - b.overlap).slice(0, 5).map((x) => `「${x.text.slice(0, 30)}…」`).join(" / ")}`);
  } else delete next.ground;
  if (next.humanEdits?.length) warnings.push(`사람이 고친 블록 ${next.humanEdits.length}개(${next.humanEdits.map((i) => i + 1).join("·")}번) — 다시 만들면 사라집니다(수정 이력에는 남음).`);
  return { spec: next, unknownNumbers, imagePending, warnings };
}
