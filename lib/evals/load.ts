// 평가구분 지표 적재 JSON — 타입·검증·자체 검산·덮어쓰기 합치기·적재 계획·실적표 내보내기(순수). 계획 §3.3·§4.6, 핸드오프 §4.4·§10.4.
// 입력은 회신 엑셀을 바꾼 것(reply-xlsx.ts) 또는 손으로 쓴 JSON. 파일·DB 입출력은 scripts/evals/load.ts만 합니다.
// 원문 글 칸과 파생 칸(쪽·배점·날짜)을 함께 둡니다 — 파생을 못 하면 null로 두고 경고(추측하지 않음).
// 화면이 고치는 칸(지표 pages·guide·item_notes·평가내용별 themes·points·pages, 평가구분 guide·page_format·meta 원문 칸)은 --force가 아니면 DB의 지금 값을 지킵니다.

import { z } from "zod";
import { canonicalJson } from "../cards/fixed.ts";
import { compareUnitId } from "../cards/view.ts";
import type { LooseJson } from "../loose-json.ts";
import { EVAL_KINDS, EVAL_KIND_PREFIX, EVAL_YEAR, type EvalKind, evalKindOfUnit, isEvalUnitId } from "./kinds.ts";
import { PageFormatSchema } from "./page-format.ts";
import { KIND_FIELDS } from "./settings.ts";

export const LOAD_VERSION = 1;

/** 검산·변환 문제 한 줄. error가 하나라도 있으면 적재하지 않음 */
export interface LoadIssue {
  level: "error" | "warn";
  /** 어디(시트·지표 id 등) */
  where: string;
  message: string;
}

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** 원문 + 날짜(못 읽으면 null) */
const RawDate = z.strictObject({ raw: z.string(), date: iso.nullable() });
/** 원문 + 숫자(못 읽으면 null) */
const RawNum = z.strictObject({ raw: z.string(), value: z.number().nullable() });
const nullStr = z.string().nullable();

/** 「지표 id 아닌 과제번호」 — cards.id 모양(주요사업1/1-가 · 경영관리7/7-1) */
export const CARD_ID = /^(주요사업|경영관리)\d+\/\d+-[0-9A-Za-z가-힣]+$/;

export const ChapterSchema = z.strictObject({
  name: z.string(),
  in2025: z.boolean().nullable(),
  /** ○ · × · 미정(원문) */
  in2026: z.string(),
  /** 지표마다 · 해당 지표만(순번) · 보고서에 한 번(원문) */
  scope: z.string(),
  pages: RawNum,
  /** 지표별 할당 쪽수에 포함 */
  counted: z.boolean().nullable(),
});

export const KindSchema = z.strictObject({
  kind: z.enum(EVAL_KINDS),
  period: z.strictObject({ raw: z.string(), from: iso.nullable(), to: iso.nullable() }),
  asOf: RawDate,
  submitDue: RawDate,
  draftDue: RawDate,
  owner: z.string(),
  basisDocs: z.string(),
  held: z.string(),
  reportUnit: z.string(),
  /** 판형 칸 원문(파생은 pageFormat) */
  pageSize: z.string(),
  pageFormat: PageFormatSchema,
  totalPagesLimit: RawNum,
  unitPagesRule: z.string(),
  template: z.string(),
  typography: z.string(),
  extraChapters: z.array(ChapterSchema),
  /** 평가구분 공통 지침(붙임5 「공통」 줄) */
  guide: nullStr,
});

export const EvalItemSchema = z.strictObject({
  /** 평가내용 번호(1부터 연속) */
  no: z.number().int().positive(),
  title: z.string().min(1),
  /** 평가내용별 쪽(못 읽거나 비면 null) */
  pages: z.number().positive().nullable(),
  pagesRaw: z.string(),
  /** 전년 보고서 대주제 제목 */
  themes: z.array(z.string()),
  note: z.string(),
  /** 착안사항 줄(MgItem.points 자리) */
  points: z.array(z.string()),
});

export const UnitSchema = z.strictObject({
  id: z.string().refine(isEvalUnitId, "지표 id는 CE-n·SG-n"),
  kind: z.enum(EVAL_KINDS),
  no: z.number().int().positive(),
  group: z.string(),
  officialNo: nullStr,
  name: z.string().min(1),
  /** 전년 지표명 칸 원문과 「신설」 표시 */
  prev: z.strictObject({ raw: z.string(), isNew: z.boolean() }),
  /** eval_units.name_2025 — 칸이 비거나 「—」·「신설」로 시작하면 null, 아니면 원문 */
  name2025: nullStr,
  type: z.enum(["계량", "비계량", "혼합"]),
  priority: z.boolean(),
  /** 붙임1-나 할당 쪽수(원값) */
  pagesAssigned: z.number().positive(),
  pagesBasis: z.enum(["규정", "내부 배정", "전년 기준"]),
  /** 본문 쪽 = 할당 쪽 − 할당에 포함된 본문 밖 장(P12) */
  pages: z.number().positive().max(30),
  parts: z.strictObject({ raw: z.string(), items: z.array(z.strictObject({ name: z.string(), pages: z.number().positive() })).nullable() }),
  prior: z.strictObject({ raw: z.string(), ranges: z.array(z.tuple([z.number().int(), z.number().int()])).nullable(), pages: z.number().nullable() }),
  method: z.string(),
  score: z.strictObject({ raw: z.string(), quant: z.number().nullable(), qual: z.number().nullable() }),
  definition: z.string(),
  criteriaAt: z.string(),
  owners: z.string(),
  /** 참고 과제(cards.id) → eval_unit_cards 후보(auto) */
  cards: z.array(z.string().regex(CARD_ID)),
  evals: z.array(EvalItemSchema).min(1),
  /** 지표 지침(붙임5 순번 줄) */
  guide: nullStr,
  sort: z.number().int(),
  /** criteria = 평가내용이 평가 기준 · project = 평가내용 하나가 사업 한 건(덮어쓰기 파일) */
  itemMode: z.enum(["criteria", "project"]),
  /** 계획서 자체가 평가 대상(덮어쓰기 파일) */
  planSubject: z.boolean(),
});

export const SkippedSchema = z.strictObject({ id: z.string(), kind: z.enum(EVAL_KINDS), no: z.number().int(), name: z.string(), reason: z.string() });

export const FindingSchema = z.strictObject({
  kind: z.enum(EVAL_KINDS),
  /** 지표 id, null = 평가구분 공통 */
  unit: nullStr,
  no: z.number().int().nullable(),
  type: z.string(),
  text: z.string(),
  state: nullStr,
  evidenceFile: nullStr,
});

export const ActualSchema = z.strictObject({
  kind: z.enum(EVAL_KINDS),
  unit: z.string(),
  item: z.string(),
  unitOf: nullStr,
  formula: nullStr,
  polarity: nullStr,
  y24: nullStr,
  y25: nullStr,
  target26: nullStr,
  actual26: nullStr,
  asOf: RawDate,
  status: nullStr,
  sourceFile: nullStr,
});

/** 붙임7 — 대조용(스크립트가 DB에 넣지 않음) */
export const MaterialSchema = z.strictObject({
  file: z.string(),
  kind: z.enum(EVAL_KINDS).nullable(),
  kindRaw: z.string(),
  unit: nullStr,
  unitRaw: z.string(),
  type: z.number().int().min(1).max(7).nullable(),
  evidence: z.boolean().nullable(),
  edition: z.string(),
  asOf: RawDate,
  source: z.string(),
  ai: z.string(),
  sensitive: z.boolean().nullable(),
  note: z.string(),
});

/** 붙임6 — 대조용(사용자 등록은 「사용자」 화면) */
export const ManagerSchema = z.strictObject({
  name: z.string(),
  email: z.string(),
  hq: z.string(),
  team: z.string(),
  tf: z.string(),
  kinds: z.array(z.enum(EVAL_KINDS)),
  note: z.string(),
});

export const EvalLoadSchema = z.strictObject({
  version: z.literal(LOAD_VERSION),
  year: z.number().int(),
  /** 이 파일이 다루는 평가구분(작성 대상 지표가 0개여도 둠 — 빠진 지표를 끄는 범위) */
  kinds: z.array(KindSchema),
  units: z.array(UnitSchema),
  skippedUnits: z.array(SkippedSchema),
  findings: z.array(FindingSchema),
  actuals: z.array(ActualSchema),
  materials: z.array(MaterialSchema),
  managers: z.array(ManagerSchema),
});
export type EvalLoad = z.infer<typeof EvalLoadSchema>;
export type EvalLoadUnit = z.infer<typeof UnitSchema>;
export type EvalLoadKind = z.infer<typeof KindSchema>;

/** 지표정의의 「◇」 줄 = 평가기준(착안사항) */
export const criteriaOf = (definition: string) =>
  definition
    .split("\n")
    .filter((l) => l.startsWith("◇"))
    .map((l) => l.replace(/^◇\s*/, ""));

/** 지표 id = 앞머리 + 순번 */
export const unitIdOf = (kind: EvalKind, no: number) => `${EVAL_KIND_PREFIX[kind]}-${no}`;

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 1000) / 1000;

/** 자체 검산(JSON 수준 — 회신 엑셀에서 왔든 손으로 썼든 같음). 기대 건수는 못박지 않음 */
export function checkLoad(json: EvalLoad): LoadIssue[] {
  const out: LoadIssue[] = [];
  const err = (where: string, message: string) => out.push({ level: "error", where, message });
  const warn = (where: string, message: string) => out.push({ level: "warn", where, message });
  if (json.year !== EVAL_YEAR) err("year", `연도가 ${json.year}입니다(EVAL_YEAR ${EVAL_YEAR}만 적재)`);
  const kinds = new Set<string>();
  for (const k of json.kinds) {
    if (kinds.has(k.kind)) err(k.kind, "평가구분이 두 번 나옵니다");
    kinds.add(k.kind);
  }
  const ids = new Set<string>();
  for (const u of json.units) {
    if (ids.has(u.id)) err(u.id, "지표 id가 겹칩니다");
    ids.add(u.id);
    if (u.id !== unitIdOf(u.kind, u.no) || evalKindOfUnit(u.id) !== u.kind) err(u.id, `지표 id가 평가구분·순번(${u.kind} ${u.no})과 맞지 않습니다`);
    if (!kinds.has(u.kind)) err(u.id, `평가구분 ${u.kind}가 kinds에 없습니다`);
    u.evals.forEach((e, i) => {
      if (e.no !== i + 1) err(u.id, `평가내용 번호가 1부터 이어지지 않습니다(${u.evals.map((x) => x.no).join("·")})`);
    });
    const known = u.evals.filter((e) => e.pages !== null).map((e) => e.pages as number);
    if (known.length === u.evals.length) {
      if (sum(known) !== u.pagesAssigned) err(u.id, `평가내용 쪽 합 ${sum(known)} ≠ 할당 쪽수 ${u.pagesAssigned}`);
    } else if (known.length) warn(u.id, `평가내용 ${u.evals.length}개 중 ${u.evals.length - known.length}개에 쪽이 없어 쪽 합을 견주지 않음`);
    if (u.parts.items && sum(u.parts.items.map((p) => p.pages)) !== u.pagesAssigned) err(u.id, `구분별 쪽 합 ${sum(u.parts.items.map((p) => p.pages))} ≠ 할당 쪽수 ${u.pagesAssigned}`);
    if (new Set(u.cards).size !== u.cards.length) warn(u.id, "참고 과제가 겹칩니다(한 번만 넣음)");
  }
  for (const s of json.skippedUnits) {
    if (ids.has(s.id)) err(s.id, "작성 대상 지표와 건너뛴 지표에 같이 있습니다");
    if (s.id !== unitIdOf(s.kind, s.no)) err(s.id, "건너뛴 지표 id가 평가구분·순번과 맞지 않습니다");
  }
  const skipped = new Set(json.skippedUnits.map((s) => s.id));
  for (const f of json.findings) {
    if (!kinds.has(f.kind)) err("findings", `평가구분 ${f.kind}가 kinds에 없습니다`);
    if (f.unit === null) continue;
    if (skipped.has(f.unit)) warn(f.unit, "작성 대상이 아닌 지표의 평가의견 — 적재하지 않음");
    else if (!ids.has(f.unit)) err(f.unit, "평가의견이 가리키는 지표가 없습니다");
  }
  for (const a of json.actuals) if (!ids.has(a.unit) && !skipped.has(a.unit)) err(a.unit, "실적표가 가리키는 지표가 없습니다");
  return out;
}

// ---------------------------------------------------------------------------
// 덮어쓰기 파일(git 밖) — 회신 양식에 칸이 없는 구조 값만. 얕게 합침: pageFormat은 칸 단위로 위에 얹음

const OverridesSchema = z.strictObject({
  kinds: z.record(z.string(), z.strictObject({ pageFormat: PageFormatSchema.optional() })).optional(),
  units: z.record(z.string(), z.strictObject({ itemMode: z.enum(["criteria", "project"]).optional(), planSubject: z.boolean().optional() })).optional(),
});
export type LoadOverrides = z.infer<typeof OverridesSchema>;

/** 덮어쓰기 합치기 — 모르는 열쇠·없는 평가구분·없는 지표는 던짐. 입력은 바꾸지 않음 */
export function mergeOverrides(json: EvalLoad, overrides: unknown): EvalLoad {
  const o = OverridesSchema.parse(overrides);
  for (const k of Object.keys(o.kinds ?? {})) if (!json.kinds.some((x) => x.kind === k)) throw new Error(`덮어쓰기: 평가구분 「${k}」가 적재 자료에 없습니다`);
  for (const id of Object.keys(o.units ?? {})) if (!json.units.some((u) => u.id === id)) throw new Error(`덮어쓰기: 지표 ${id}가 적재 자료(작성 대상)에 없습니다`);
  return {
    ...json,
    kinds: json.kinds.map((k) => {
      const pf = o.kinds?.[k.kind]?.pageFormat;
      return pf ? { ...k, pageFormat: { ...k.pageFormat, ...pf } } : k;
    }),
    units: json.units.map((u) => {
      const x = o.units?.[u.id];
      if (!x) return u;
      return { ...u, ...(x.itemMode !== undefined ? { itemMode: x.itemMode } : {}), ...(x.planSubject !== undefined ? { planSubject: x.planSubject } : {}) };
    }),
  };
}

/**
 * 사업 방식(itemMode project — 평가내용 하나가 사업 한 건) 지표에서 지표정의의 평가기준(◇)이 한 줄이고 평가내용이 여럿이며 착안사항이 모두 비었으면
 * 그 한 줄을 평가내용마다 넣음(같은 기준으로 사업마다 평가 — SG-3 꼴). 덮어쓰기를 합친 뒤에 부름(itemMode는 덮어쓰기 파일에서 옴). 입력은 바꾸지 않음
 */
export function spreadProjectPoints(json: EvalLoad): { json: EvalLoad; spread: string[] } {
  const spread: string[] = [];
  const units = json.units.map((u) => {
    if (u.itemMode !== "project" || u.evals.length < 2 || u.evals.some((e) => e.points.length)) return u;
    const crit = criteriaOf(u.definition);
    if (crit.length !== 1) return u;
    spread.push(u.id);
    return { ...u, evals: u.evals.map((e) => ({ ...e, points: [crit[0]] })) };
  });
  return { json: spread.length ? { ...json, units } : json, spread };
}

/** 평가의견을 싣지 않음(--no-findings — 평가의견 저장 결정 Q8·외부 AI 입력 Q1 보류 대비). 지표 설정 findings·평가구분 meta.findings가 빈 배열이 됨 */
export const withoutFindings = (json: EvalLoad): EvalLoad => ({ ...json, findings: [] });

// ---------------------------------------------------------------------------
// 적재 계획(순수) — 지금 DB 행을 받아 바꿀 행만 냄. 같은 입력이면 같은 계획, 계획대로 쓰고 다시 세우면 빈 계획

export interface EvalUnitRow {
  id: string;
  track: EvalKind;
  card_group: null;
  name: string;
  name_2025: string | null;
  sort: number;
}
export interface KindSettingsRow {
  kind: EvalKind;
  year: number;
  guide: string | null;
  page_format: LooseJson;
  meta: LooseJson;
}
export interface UnitSettingsRow {
  eval_unit_id: string;
  year: number;
  pages: number | null;
  parts: LooseJson;
  evals: LooseJson;
  guide: string | null;
  item_notes: LooseJson;
  findings: LooseJson;
  meta: LooseJson;
  sort: number | null;
  active: boolean;
}
export interface UnitCardRow {
  eval_unit_id: string;
  year: number;
  card_id: string;
  eval_no: number;
  status: "auto";
  method: "human";
  basis: string;
  rank: number;
}

/** 지금 DB(scripts/evals/load.ts가 select한 것) — 이 파일의 평가구분 행만 */
export interface DbEvalState {
  units: Array<{ id: string; track: string; name: string; name_2025: string | null; sort: number | null; card_group: string | null }>;
  kindSettings: KindSettingsRow[];
  unitSettings: UnitSettingsRow[];
  unitCards: Array<{ eval_unit_id: string; year: number; card_id: string; eval_no: number }>;
  /** 활성 카드 id(cards.id, status = active) */
  activeCards: string[];
}

export interface LoadPlan {
  /** upsert(새로·바뀐 것만) */
  units: EvalUnitRow[];
  kindSettings: KindSettingsRow[];
  /** upsert(새로·바뀐 것만, 끄는 지표 포함) — 행은 늘 모든 칸을 실음(빠진 칸이 null로 덮이지 않게) */
  unitSettings: UnitSettingsRow[];
  /** insert(없는 것만 — 사람이 확정·제외한 행은 건드리지 않음) */
  unitCards: UnitCardRow[];
  /** 이번 자료에 없어 끄는 지표 */
  deactivate: string[];
  /** 활성 카드에 없어 뺀 참고 과제 */
  droppedCards: Array<{ unit: string; card: string }>;
  /** 화면 값을 지킨 칸(파일 값과 다름) */
  kept: Array<{ id: string; field: string }>;
  /** 사람이 읽는 차이 줄 */
  lines: string[];
}

/** 참고 과제 → eval_unit_cards basis */
export const REPLY_CARD_BASIS = "회신 참고 과제(붙임1-다)";

const same = (a: LooseJson, b: LooseJson) => canonicalJson(a ?? null) === canonicalJson(b ?? null);
const changed = (next: Record<string, LooseJson>, prev: Record<string, LooseJson> | undefined) =>
  prev ? Object.keys(next).filter((k) => !same(next[k], prev[k])) : Object.keys(next);

/** 평가구분 설정 meta(원문 + 파생) — 공통 평가의견도 여기(지표 행이 없는 「공통」 줄) */
function kindMeta(k: EvalLoadKind, json: EvalLoad) {
  const rest: Partial<EvalLoadKind> = { ...k };
  delete rest.kind;
  delete rest.guide;
  delete rest.pageFormat;
  const findings = json.findings.filter((f) => f.kind === k.kind && f.unit === null).map(({ no, type, text, state, evidenceFile }) => ({ no, type, text, state, evidenceFile }));
  return { ...rest, findings };
}

/** 지표 설정 meta */
function unitMeta(u: EvalLoadUnit) {
  return {
    group: u.group,
    officialNo: u.officialNo,
    prev: u.prev,
    type: u.type,
    priority: u.priority,
    pagesAssigned: u.pagesAssigned,
    pagesBasis: u.pagesBasis,
    partsRaw: u.parts.raw,
    prior: u.prior,
    method: u.method,
    score: u.score,
    definition: u.definition,
    criteriaAt: u.criteriaAt,
    owners: u.owners,
    itemMode: u.itemMode,
    planSubject: u.planSubject,
  };
}

/** 비었다고 볼 값(지킬 화면 값이 없음 — 처음 싣는 칸) */
const blankValue = (v: LooseJson | undefined) => v === undefined || v === null || (typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0);
const asObj = (v: LooseJson | undefined): Record<string, LooseJson> => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, LooseJson>) : {});

/** 평가내용에서 화면이 고치는 칸(설정 화면 — lib/evals/settings.ts mergeEvalItems) */
const SCREEN_ITEM_FIELDS = ["themes", "points", "pages"] as const;

/**
 * 파일 평가내용에 DB의 화면 값을 얹음: 번호가 같은 DB 항목의 themes·points·pages가 파일과 다르면 DB 값(지킨 칸은 kept에 「evals.<번호>.<칸>」).
 * 번호·제목·비고 등 나머지 칸과 항목 수는 파일 그대로. DB 항목에 칸이 없으면 파일 값
 */
function keepItemEdits(id: string, items: EvalLoadUnit["evals"], prev: LooseJson, kept: LoadPlan["kept"]): EvalLoadUnit["evals"] {
  const before = new Map((Array.isArray(prev) ? prev : []).map((p) => asObj(p)).filter((p) => typeof p.no === "number").map((p) => [p.no as number, p]));
  return items.map((e) => {
    const p = before.get(e.no);
    if (!p) return e;
    let out = e;
    for (const f of SCREEN_ITEM_FIELDS) {
      if (p[f] === undefined || same(p[f], e[f] as LooseJson)) continue;
      out = { ...out, [f]: p[f] };
      kept.push({ id, field: `evals.${e.no}.${f}` });
    }
    return out;
  });
}

export function planLoad(json: EvalLoad, db: DbEvalState, opts: { force?: boolean } = {}): LoadPlan {
  const force = !!opts.force;
  const plan: LoadPlan = { units: [], kindSettings: [], unitSettings: [], unitCards: [], deactivate: [], droppedCards: [], kept: [], lines: [] };
  const year = json.year;
  const scope = new Set<string>(json.kinds.map((k) => k.kind));

  // 평가구분 설정 — 작성 대상 지표가 있는 평가구분만 행을 만듦(지표가 없으면 기존 행만 둠)
  for (const k of json.kinds) {
    if (!json.units.some((u) => u.kind === k.kind)) continue;
    const prev = db.kindSettings.find((r) => r.kind === k.kind && r.year === year);
    let guide = k.guide;
    if (prev && !force && !same(prev.guide, guide)) {
      plan.kept.push({ id: k.kind, field: "guide" });
      guide = prev.guide;
    }
    // 판형은 통째로, meta는 화면이 고치는 원문 칸(KIND_FIELDS)마다 — DB에 값이 있고 파일과 다르면 DB 값
    let pageFormat: LooseJson = k.pageFormat;
    const meta: Record<string, LooseJson> = kindMeta(k, json) as unknown as Record<string, LooseJson>;
    if (prev && !force) {
      if (!blankValue(prev.page_format) && !same(prev.page_format, pageFormat)) {
        plan.kept.push({ id: k.kind, field: "page_format" });
        pageFormat = prev.page_format;
      }
      const prevMeta = asObj(prev.meta);
      for (const { key } of KIND_FIELDS) {
        if (prevMeta[key] === undefined || same(prevMeta[key], meta[key])) continue;
        plan.kept.push({ id: k.kind, field: `meta.${key}` });
        meta[key] = prevMeta[key];
      }
    }
    const row: KindSettingsRow = { kind: k.kind, year, guide, page_format: pageFormat, meta };
    const diff = changed(row as unknown as Record<string, LooseJson>, prev as unknown as Record<string, LooseJson> | undefined);
    if (diff.length) {
      plan.kindSettings.push(row);
      plan.lines.push(prev ? `평가구분 ${k.kind} 설정 바뀜: ${diff.join("·")}` : `평가구분 ${k.kind} 설정 새로`);
    }
  }

  for (const u of json.units) {
    // 지표
    const prevUnit = db.units.find((r) => r.id === u.id);
    const unitRow: EvalUnitRow = { id: u.id, track: u.kind, card_group: null, name: u.name, name_2025: u.name2025, sort: u.sort };
    const unitDiff = changed(unitRow as unknown as Record<string, LooseJson>, prevUnit as unknown as Record<string, LooseJson> | undefined);
    if (unitDiff.length) {
      plan.units.push(unitRow);
      plan.lines.push(prevUnit ? `지표 ${u.id} 바뀜: ${unitDiff.join("·")}` : `지표 ${u.id} 새로 — ${u.name}`);
    }

    // 지표 설정
    const prev = db.unitSettings.find((r) => r.eval_unit_id === u.id && r.year === year);
    let pages: number | null = u.pages;
    let guide = u.guide;
    let evals = u.evals;
    if (prev && !force) {
      evals = keepItemEdits(u.id, evals, prev.evals, plan.kept);
      if (!same(prev.pages, pages)) {
        plan.kept.push({ id: u.id, field: "pages" });
        pages = prev.pages;
      }
      if (!same(prev.guide, guide)) {
        plan.kept.push({ id: u.id, field: "guide" });
        guide = prev.guide;
      }
    }
    const row: UnitSettingsRow = {
      eval_unit_id: u.id,
      year,
      pages,
      parts: u.parts.items,
      evals,
      guide,
      // 사람이 적는 칸(평가내용별 사업명·메모) — 회신에 칸이 없어 --force여도 지금 값을 둠
      item_notes: prev?.item_notes ?? {},
      findings: json.findings.filter((f) => f.unit === u.id).map(({ no, type, text, state, evidenceFile }) => ({ no, type, text, state, evidenceFile })),
      meta: unitMeta(u),
      sort: u.sort,
      active: true,
    };
    const diff = changed(row as unknown as Record<string, LooseJson>, prev as unknown as Record<string, LooseJson> | undefined);
    if (diff.length) {
      plan.unitSettings.push(row);
      plan.lines.push(prev ? `지표 ${u.id} 설정 바뀜: ${diff.join("·")}` : `지표 ${u.id} 설정 새로(${u.pages}쪽 · 평가내용 ${u.evals.length}개)`);
    }

    // 참고 과제 → 매칭 후보(auto). 없는 카드는 빼고, 이미 있는 행(확정·제외 포함)은 그대로
    const active = new Set(db.activeCards);
    [...new Set(u.cards)].forEach((card, i) => {
      if (!active.has(card)) {
        plan.droppedCards.push({ unit: u.id, card });
        plan.lines.push(`지표 ${u.id} 참고 과제 ${card} — 활성 카드에 없어 뺌`);
        return;
      }
      if (db.unitCards.some((r) => r.eval_unit_id === u.id && r.year === year && r.card_id === card && r.eval_no === 0)) return;
      plan.unitCards.push({ eval_unit_id: u.id, year, card_id: card, eval_no: 0, status: "auto", method: "human", basis: REPLY_CARD_BASIS, rank: i + 1 });
      plan.lines.push(`지표 ${u.id} 매칭 후보 ${card} 더함(auto)`);
    });
  }

  // 이번 자료에서 빠진 지표(같은 평가구분) → 지우지 않고 active = false
  const loaded = new Set(json.units.map((u) => u.id));
  const missing = db.unitSettings
    .filter((r) => r.year === year && r.active && !loaded.has(r.eval_unit_id) && scope.has(evalKindOfUnit(r.eval_unit_id) ?? ""))
    .sort((a, b) => compareUnitId(a.eval_unit_id, b.eval_unit_id));
  for (const r of missing) {
    plan.unitSettings.push({ ...r, active: false });
    plan.deactivate.push(r.eval_unit_id);
    plan.lines.push(`지표 ${r.eval_unit_id} 끔(active = false — 이번 자료에 없음)`);
  }
  for (const k of plan.kept) plan.lines.push(`${k.id} ${k.field}: 화면 수정이라 건너뜀(DB 값을 지킴 — 파일 값과 다름, 덮으려면 --force)`);
  return plan;
}

// ---------------------------------------------------------------------------
// 실적표(붙임4) → 지표별 마크다운 두 개('25 실적 = 자료 종류 ① / '26 목표 = 종류 ③). 스크립트 --emit-actuals가 파일로 씀

export interface ActualFile {
  unit: string;
  /** 파일 이름(영문 — 저장 경로 규칙) */
  fileName: string;
  /** 자료 종류(1 실적 · 3 계획) */
  materialType: 1 | 3;
  text: string;
}

const cell = (s: string | null) => (s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ") || "—";

export function emitActuals(json: EvalLoad): ActualFile[] {
  const out: ActualFile[] = [];
  for (const u of json.units) {
    const rows = json.actuals.filter((a) => a.unit === u.id);
    if (!rows.length) continue;
    const head = `${u.id} ${u.name}`;
    if (rows.some((r) => r.y25 !== null)) {
      out.push({
        unit: u.id,
        fileName: `${u.id}-2025-actual.md`,
        materialType: 1,
        text: [
          `# ${head} — '25 실적(회신 붙임4)`,
          "",
          "| 실적 항목 | 단위 | 측정산식 | 극성 | '25 실적 | 실적 기준일 | 잠정 / 확정 | 출처 파일 |",
          "| --- | --- | --- | --- | --- | --- | --- | --- |",
          ...rows.map((r) => `| ${cell(r.item)} | ${cell(r.unitOf)} | ${cell(r.formula)} | ${cell(r.polarity)} | ${cell(r.y25)} | ${cell(r.asOf.raw || null)} | ${cell(r.status)} | ${cell(r.sourceFile)} |`),
          "",
        ].join("\n"),
      });
    }
    if (rows.some((r) => r.target26 !== null)) {
      out.push({
        unit: u.id,
        fileName: `${u.id}-2026-target.md`,
        materialType: 3,
        text: [
          `# ${head} — '26 목표(회신 붙임4 — 계획 값, 실적 아님)`,
          "",
          "| 실적 항목 | 단위 | 측정산식 | 극성 | '26 목표 | 출처 파일 |",
          "| --- | --- | --- | --- | --- | --- |",
          ...rows.map((r) => `| ${cell(r.item)} | ${cell(r.unitOf)} | ${cell(r.formula)} | ${cell(r.polarity)} | ${cell(r.target26)} | ${cell(r.sourceFile)} |`),
          "",
        ].join("\n"),
      });
    }
  }
  return out;
}
