// 평가구분 설정 화면(지표·평가구분 탭)의 읽기·검증 — 입력 검증과 값 풀이는 순수, 읽기는 사용자 권한(RLS)으로.
// 화면이 고칠 수 있는 칸은 DB 열 권한과 같음: 지표 pages·guide·item_notes·evals, 평가구분 guide·page_format·meta(docs/design/evals.md, 열 권한 20261207100000).
// evals는 평가내용마다 대주제(themes)·착안사항(points)·쪽(pages)만 바꾸고 번호·제목·개수·나머지 칸은 그대로(mergeEvalItems — 편람 고정),
// meta는 실적 기간·기한 등 원문 칸(KIND_FIELDS)만 바꾸고 findings·extraChapters 등은 그대로(mergeKindMeta). 나머지 칸(지표 meta·parts·findings)은 적재 스크립트만.

import { compareUnitId } from "../cards/view.ts";
import { EVAL_YEAR, type EvalKind } from "./kinds.ts";
import { type PageFormat, PageFormatSchema, readPageFormat, volumeScale } from "./page-format.ts";

/** 화면 입력 상한(DB는 1 MiB — 화면 maxLength는 이보다 작아야 함) */
export const PAGES_MAX = 30;
export const GUIDE_MAX = 50_000;
export const TITLE_MAX = 100;
/** 평가내용 하나의 대주제 수·착안사항 줄 수·착안사항 한 줄 상한 */
export const THEMES_MAX = 12;
export const POINTS_MAX = 30;
export const POINT_MAX = 500;
/** 평가구분 원문 칸 한 칸 상한 */
export const FACT_MAX = 2_000;

export type Check<T> = { ok: true; value: T } | { ok: false; message: string };

/** 쪽수: 0 초과 30 이하, 0.5쪽 단위(DB check와 같음) */
export function checkPages(raw: unknown): Check<number> {
  const s = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!s) return { ok: false, message: "쪽수를 입력해 주세요." };
  const n = Number(s);
  if (!Number.isFinite(n)) return { ok: false, message: "쪽수는 숫자로 적어 주세요." };
  if (n <= 0 || n > PAGES_MAX) return { ok: false, message: `쪽수는 0보다 크고 ${PAGES_MAX} 이하여야 합니다.` };
  if (n * 2 !== Math.floor(n * 2)) return { ok: false, message: "쪽수는 0.5쪽 단위로 적어 주세요." };
  return { ok: true, value: n };
}

/** 지침 글: 줄바꿈을 \n으로 맞추고 앞뒤 공백을 지움. 빈 글은 null(지침 없음) */
export function checkGuide(raw: unknown): Check<string | null> {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, message: "지침은 글로 적어 주세요." };
  const text = raw.replace(/\r\n?/g, "\n").trim();
  if (text.length > GUIDE_MAX) return { ok: false, message: `지침은 ${GUIDE_MAX.toLocaleString("ko-KR")}자까지 적을 수 있습니다(지금 ${text.length.toLocaleString("ko-KR")}자).` };
  return { ok: true, value: text || null };
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

/** item_notes 읽기: 평가내용 번호 → { title, memo } (모르는 모양은 건너뜀) */
export function readItemNotes(json: unknown): Record<string, { title?: string; memo?: string }> {
  const out: Record<string, { title?: string; memo?: string }> = {};
  if (!isObj(json)) return out;
  for (const [k, v] of Object.entries(json)) {
    if (!isObj(v)) continue;
    const title = str(v.title);
    const memo = str(v.memo);
    out[k] = { ...(title ? { title } : {}), ...(memo ? { memo } : {}) };
  }
  return out;
}

/**
 * 평가내용별 사업명을 item_notes에 합침: 보낸 번호만 바꾸고 나머지 칸·번호는 그대로 둠(memo 등 다른 값 보존).
 * 보낸 번호는 그 지표의 평가내용 번호에 있어야 하고, 사업명은 한 줄 TITLE_MAX자까지. 빈 사업명은 그 칸을 지움
 */
export function mergeItemTitles(current: unknown, titles: Record<string, string>, evalNos: number[]): Check<Json> {
  const valid = new Set(evalNos.map(String));
  const next: Json = isObj(current) ? { ...current } : {};
  for (const [no, raw] of Object.entries(titles)) {
    if (!valid.has(no)) return { ok: false, message: `평가내용 ${no}번은 이 지표에 없습니다.` };
    const title = raw.replace(/\s+/g, " ").trim();
    if (title.length > TITLE_MAX) return { ok: false, message: `평가내용 ${no}번 사업명은 ${TITLE_MAX}자까지 적을 수 있습니다.` };
    const entry: Json = isObj(next[no]) ? { ...(next[no] as Json) } : {};
    if (title) entry.title = title;
    else delete entry.title;
    if (Object.keys(entry).length) next[no] = entry;
    else delete next[no];
  }
  return { ok: true, value: next };
}

/** 화면에서 고친 평가내용 하나(번호로 찾고 이 세 칸만 바꿈) */
export interface EvalItemEdit {
  no: number;
  /** 평가내용별 쪽(비우면 null) */
  pages: number | null;
  /** 대주제(순서 그대로) */
  themes: string[];
  /** 착안사항 줄 */
  points: string[];
}

/** 양식에서 온 평가내용 하나(쪽 글·대주제 칸들·착안사항 글 — 한 줄에 하나) */
export interface EvalItemInput {
  no: number;
  pages: string;
  themes: readonly string[];
  points: string;
}

/**
 * 평가내용 편집 검증: 쪽은 비우면 null, 아니면 checkPages와 같은 규칙. 대주제는 한 줄로 정리해 빈 칸을 빼고 THEMES_MAX개·TITLE_MAX자까지·같은 이름 두 번 금지.
 * 착안사항은 줄마다 앞뒤 공백을 지우고 빈 줄을 빼서 POINTS_MAX줄·POINT_MAX자까지. 번호는 그 지표의 평가내용 번호여야 함
 */
export function checkEvalEdits(inputs: readonly EvalItemInput[], evalNos: readonly number[]): Check<EvalItemEdit[]> {
  const valid = new Set(evalNos);
  const out: EvalItemEdit[] = [];
  for (const it of inputs) {
    const at = `평가내용 ${it.no}번`;
    if (!valid.has(it.no)) return { ok: false, message: `${at}은 이 지표에 없습니다.` };
    let pages: number | null = null;
    if (it.pages.trim()) {
      const p = checkPages(it.pages);
      if (!p.ok) return { ok: false, message: `${at} 쪽: ${p.message}` };
      pages = p.value;
    }
    const themes = it.themes.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (themes.length > THEMES_MAX) return { ok: false, message: `${at} 대주제는 ${THEMES_MAX}개까지 둘 수 있습니다.` };
    const long = themes.find((t) => t.length > TITLE_MAX);
    if (long) return { ok: false, message: `${at} 대주제는 ${TITLE_MAX}자까지 적을 수 있습니다(「${long.slice(0, 20)}…」).` };
    const dup = themes.find((t, i) => themes.indexOf(t) !== i);
    if (dup) return { ok: false, message: `${at} 대주제 「${dup}」가 두 번 있습니다.` };
    const points = it.points
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (points.length > POINTS_MAX) return { ok: false, message: `${at} 착안사항은 ${POINTS_MAX}줄까지 적을 수 있습니다.` };
    if (points.some((l) => l.length > POINT_MAX)) return { ok: false, message: `${at} 착안사항은 한 줄에 ${POINT_MAX}자까지 적을 수 있습니다.` };
    out.push({ no: it.no, pages, themes, points });
  }
  return { ok: true, value: out };
}

/**
 * 고친 평가내용을 evals(jsonb 배열)에 합침: 번호가 같은 항목의 themes·points·pages만 바꾸고 번호·제목·비고·쪽 원문(pagesRaw) 등 나머지 칸과 항목 수·순서는 그대로(편람 고정).
 * evals에 없는 번호를 고치려 하면 거절. 입력은 바꾸지 않음
 */
export function mergeEvalItems(current: unknown, edits: readonly EvalItemEdit[]): Check<Json[]> {
  const items = Array.isArray(current) ? current : [];
  const byNo = new Map(edits.map((e) => [e.no, e]));
  const seen = new Set<number>();
  const next = items.map((item) => {
    if (!isObj(item)) return item as Json;
    const no = num(item.no);
    const e = no === null ? undefined : byNo.get(no);
    if (!e) return item;
    seen.add(e.no);
    return { ...item, pages: e.pages, themes: [...e.themes], points: [...e.points] };
  });
  const missing = edits.find((e) => !seen.has(e.no));
  if (missing) return { ok: false, message: `평가내용 ${missing.no}번은 이 지표에 없습니다.` };
  return { ok: true, value: next };
}

// ── 읽기 모양 ─────────────────────────────────────────────────────────────────────────────────

export interface EvalItemView {
  no: number;
  title: string;
  pages: number | null;
  pagesRaw: string;
  themes: string[];
  note: string;
  /** 착안사항(평가기준) 줄 */
  points: string[];
}

export interface UnitSettingsView {
  id: string;
  name: string;
  sort: number;
  /** 보고서 지표 번호(원문) — 없으면 null */
  officialNo: string | null;
  type: string;
  pages: number | null;
  pagesAssigned: number | null;
  pagesBasis: string;
  guide: string | null;
  /** criteria = 평가내용이 평가 기준 · project = 평가내용 하나가 사업 한 건 */
  itemMode: "criteria" | "project";
  planSubject: boolean;
  evals: EvalItemView[];
  itemNotes: Record<string, { title?: string; memo?: string }>;
  definition: string;
  method: string;
  scoreRaw: string;
  /** 화면에서 고친 적이 있으면(updated_by) true — updated_at은 적재 때도 바뀜 */
  editedByScreen: boolean;
  updatedAt: string | null;
}

/** eval_unit_settings 한 줄(+ 지표 이름) → 화면 모양. jsonb는 믿지 않고 모양을 확인함 */
export interface UnitSettingsDbRow {
  eval_unit_id: string;
  pages: number | string | null;
  guide: string | null;
  evals: unknown;
  item_notes: unknown;
  meta: unknown;
  sort: number | null;
  updated_by: string | null;
  updated_at: string | null;
  unit: { name: string } | { name: string }[] | null;
}

/** evals(jsonb) 읽기 — 객체가 아닌 항목은 건너뛰고 칸 모양을 맞춤(지표 설정 화면·「집필 뒤 재료가 바뀜」의 지금 값 공용) */
export function readEvalItems(json: unknown): EvalItemView[] {
  return (Array.isArray(json) ? json : []).filter(isObj).map(
    (e): EvalItemView => ({
      no: num(e.no) ?? 0,
      title: str(e.title),
      pages: num(e.pages),
      pagesRaw: str(e.pagesRaw),
      themes: Array.isArray(e.themes) ? e.themes.filter((t): t is string => typeof t === "string") : [],
      note: str(e.note),
      points: Array.isArray(e.points) ? e.points.filter((t): t is string => typeof t === "string") : [],
    }),
  );
}

export function toUnitView(row: UnitSettingsDbRow): UnitSettingsView {
  const meta: Json = isObj(row.meta) ? row.meta : {};
  const unit = Array.isArray(row.unit) ? row.unit[0] : row.unit;
  const evals = readEvalItems(row.evals);
  const score = isObj(meta.score) ? str(meta.score.raw) : "";
  return {
    id: row.eval_unit_id,
    name: unit?.name ?? row.eval_unit_id,
    sort: row.sort ?? 0,
    officialNo: str(meta.officialNo) || null,
    type: str(meta.type),
    pages: num(row.pages),
    pagesAssigned: num(meta.pagesAssigned),
    pagesBasis: str(meta.pagesBasis),
    guide: row.guide,
    itemMode: meta.itemMode === "project" ? "project" : "criteria",
    planSubject: meta.planSubject === true,
    evals,
    itemNotes: readItemNotes(row.item_notes),
    definition: str(meta.definition),
    method: str(meta.method),
    scoreRaw: score,
    editedByScreen: row.updated_by !== null,
    updatedAt: row.updated_at,
  };
}

export interface KindSettingsView {
  kind: EvalKind;
  guide: string | null;
  /** 판형 JSON(모양이 틀리면 null + pageFormatBroken) */
  pageFormat: PageFormat | null;
  pageFormatBroken: boolean;
  /** 판형 값 줄(라벨·값) — 값이 없으면 빈 배열 */
  pageRows: Array<{ label: string; value: string }>;
  /** 값의 출처 문서·확인일(판형 JSON의 source·asOf) */
  source: string;
  asOf: string;
  /** 실적 기간·제출 기한 등(적재 meta의 원문 글) */
  facts: Array<{ label: string; value: string }>;
  /** 같은 칸의 편집 값(양식 기본값 — KIND_FIELDS 순서, 빈 칸 포함) */
  fields: KindFieldView[];
  editedByScreen: boolean;
  updatedAt: string | null;
}

const rawOf = (v: unknown): string => (typeof v === "string" ? v : isObj(v) ? str(v.raw) : "");

/**
 * 평가구분 meta에서 화면에 보이고 고칠 수 있는 칸(원문 글 그대로 보임, 빈 칸은 건너뜀). 꼴은 적재 스키마와 같음(lib/evals/load.ts KindSchema):
 * text = 글 · date = { raw, date } · num = { raw, value } · period = { raw, from, to }. 여기 없는 meta 칸(findings·extraChapters·held)은 적재 스크립트만
 */
export const KIND_FIELDS = [
  { key: "period", label: "실적 기간", type: "period" },
  { key: "asOf", label: "실적 기준일", type: "date" },
  { key: "draftDue", label: "초안 기한", type: "date" },
  { key: "submitDue", label: "제출 기한", type: "date" },
  { key: "owner", label: "평가 주관", type: "text" },
  { key: "basisDocs", label: "기준 문서", type: "text" },
  { key: "reportUnit", label: "보고서 단위", type: "text" },
  { key: "unitPagesRule", label: "쪽수 규정", type: "text" },
  { key: "totalPagesLimit", label: "전체 쪽수 상한", type: "num" },
  { key: "pageSize", label: "판형(원문)", type: "text" },
  { key: "template", label: "서식", type: "text" },
  { key: "typography", label: "글자", type: "text" },
] as const;
export type KindFieldType = (typeof KIND_FIELDS)[number]["type"];

/** 편집 양식 한 칸의 지금 값(파생 칸은 꼴에 맞는 것만 — 없으면 빈 글) */
export interface KindFieldView {
  key: string;
  label: string;
  type: KindFieldType;
  raw: string;
  /** date: 날짜 · period: 시작(from)·끝(to) · num: 값 — YYYY-MM-DD 또는 숫자 글, 없으면 빈 글 */
  date: string;
  from: string;
  to: string;
  value: string;
}

const fieldView = (f: (typeof KIND_FIELDS)[number], v: unknown): KindFieldView => {
  const o: Json = isObj(v) ? v : {};
  const n = num(o.value);
  return { key: f.key, label: f.label, type: f.type, raw: rawOf(v), date: str(o.date), from: str(o.from), to: str(o.to), value: n === null ? "" : String(n) };
};

export function pageFormatRows(fmt: PageFormat): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [];
  if (fmt.paper) rows.push({ label: "용지", value: `${fmt.paper.name ? `${fmt.paper.name} ` : ""}${fmt.paper.widthMm} × ${fmt.paper.heightMm}mm` });
  const m = fmt.margins;
  if (m) {
    const parts = ([["위", m.top], ["아래", m.bottom], ["왼쪽", m.left], ["오른쪽", m.right], ["머리말", m.header], ["꼬리말", m.footer]] as const).filter(([, v]) => v !== undefined).map(([k, v]) => `${k} ${v}`);
    if (parts.length) rows.push({ label: "여백(mm)", value: parts.join(" · ") });
  }
  if (fmt.body) {
    const parts = [fmt.body.pt !== undefined ? `${fmt.body.pt}pt` : "", fmt.body.lineSpacingPct !== undefined ? `줄간격 ${fmt.body.lineSpacingPct}%` : ""].filter(Boolean);
    if (parts.length) rows.push({ label: "본문 글자", value: parts.join(" · ") });
  }
  if (fmt.refPt !== undefined) rows.push({ label: "참고 글자", value: `${fmt.refPt}pt` });
  if (rows.length || fmt.volumeScale !== undefined) rows.push({ label: "분량 환산", value: `×${Math.round(volumeScale(fmt) * 100) / 100}${fmt.volumeScale !== undefined ? " (보정값)" : " (판형에서 계산)"}` });
  return rows;
}

export interface KindSettingsDbRow {
  guide: string | null;
  page_format: unknown;
  meta: unknown;
  updated_by: string | null;
  updated_at: string | null;
}

export function toKindView(kind: EvalKind, row: KindSettingsDbRow): KindSettingsView {
  let pageFormat: PageFormat | null = null;
  let broken = false;
  try {
    pageFormat = readPageFormat(row.page_format);
  } catch {
    broken = true;
  }
  const meta: Json = isObj(row.meta) ? row.meta : {};
  const facts = KIND_FIELDS.map((f) => ({ label: f.label, value: rawOf(meta[f.key]) })).filter((f) => f.value);
  return {
    kind,
    guide: row.guide,
    pageFormat,
    pageFormatBroken: broken,
    pageRows: pageFormat ? pageFormatRows(pageFormat) : [],
    source: pageFormat?.source ?? "",
    asOf: pageFormat?.asOf ?? "",
    facts,
    fields: KIND_FIELDS.map((f) => fieldView(f, meta[f.key])),
    editedByScreen: row.updated_by !== null,
    updatedAt: row.updated_at,
  };
}

// ── 평가구분 공통 값 편집(판형·원문 칸) ─────────────────────────────────────────────────────────

/** 편집 양식 칸 하나(이름·기본값은 서버가 정해 넘김 — 양식 부품은 그리기만) */
export interface FormInput {
  name: string;
  label: string;
  value: string;
  type: "text" | "textarea" | "date" | "number";
  /** number 칸의 단계 */
  step?: number;
}
export interface FormGroup {
  legend: string;
  inputs: FormInput[];
}

const nstr = (n: number | undefined) => (n === undefined ? "" : String(n));

/** 판형 편집 칸(지금 값이 기본값 — 모양이 틀려 못 읽은 판형은 null로 넘겨 빈 칸에서 다시 적음) */
export function pageFormatInputs(fmt: PageFormat | null): FormGroup[] {
  const f = fmt ?? {};
  const n = (name: string, label: string, v: number | undefined, step = 0.1): FormInput => ({ name, label, value: nstr(v), type: "number", step });
  return [
    { legend: "용지", inputs: [{ name: "pf_paper_name", label: "이름", value: f.paper?.name ?? "", type: "text" }, n("pf_paper_w", "폭(mm)", f.paper?.widthMm), n("pf_paper_h", "높이(mm)", f.paper?.heightMm)] },
    {
      legend: "여백(mm)",
      inputs: [n("pf_m_top", "위", f.margins?.top), n("pf_m_bottom", "아래", f.margins?.bottom), n("pf_m_left", "왼쪽", f.margins?.left), n("pf_m_right", "오른쪽", f.margins?.right), n("pf_m_header", "머리말", f.margins?.header), n("pf_m_footer", "꼬리말", f.margins?.footer)],
    },
    { legend: "글자", inputs: [n("pf_body_pt", "본문(pt)", f.body?.pt, 0.5), n("pf_body_line", "본문 줄간격(%)", f.body?.lineSpacingPct, 1), n("pf_ref_pt", "참고(pt)", f.refPt, 0.5)] },
    { legend: "분량 환산", inputs: [n("pf_scale", "보정값(비우면 판형에서 계산)", f.volumeScale, 0.01)] },
    { legend: "출처", inputs: [{ name: "pf_source", label: "출처 문서", value: f.source ?? "", type: "text" }, { name: "pf_as_of", label: "확인일", value: f.asOf ?? "", type: "text" }] },
  ];
}

/**
 * 판형 양식 → 판형 JSON(빈 칸은 열쇠를 안 넣음 — 다 비우면 {} = 지금 판면 그대로). 숫자는 여백 0 이상·나머지 0 초과,
 * 용지는 폭·높이를 함께(이름만은 거절). 마지막에 PageFormatSchema로 한 번 더 확인
 */
export function checkPageFormatForm(get: (name: string) => string): Check<PageFormat> {
  const bad = (message: string): Check<PageFormat> => ({ ok: false, message });
  const numOf = (name: string, label: string, min: "pos" | "nonneg"): number | undefined | string => {
    const s = get(name).trim();
    if (!s) return undefined;
    const v = Number(s);
    if (!Number.isFinite(v)) return `${label}은 숫자로 적어 주세요.`;
    if (min === "pos" ? v <= 0 : v < 0) return `${label}은 ${min === "pos" ? "0보다 커야" : "0 이상이어야"} 합니다.`;
    return v;
  };
  const read: Record<string, number | undefined> = {};
  const specs: Array<[string, string, "pos" | "nonneg"]> = [
    ["pf_paper_w", "용지 폭", "pos"], ["pf_paper_h", "용지 높이", "pos"],
    ["pf_m_top", "위 여백", "nonneg"], ["pf_m_bottom", "아래 여백", "nonneg"], ["pf_m_left", "왼쪽 여백", "nonneg"], ["pf_m_right", "오른쪽 여백", "nonneg"], ["pf_m_header", "머리말", "nonneg"], ["pf_m_footer", "꼬리말", "nonneg"],
    ["pf_body_pt", "본문 글자", "pos"], ["pf_body_line", "본문 줄간격", "pos"], ["pf_ref_pt", "참고 글자", "pos"], ["pf_scale", "분량 환산 보정값", "pos"],
  ];
  for (const [name, label, min] of specs) {
    const v = numOf(name, label, min);
    if (typeof v === "string") return bad(v);
    read[name] = v;
  }
  const text = (name: string) => get(name).replace(/\s+/g, " ").trim();
  for (const name of ["pf_paper_name", "pf_source", "pf_as_of"]) if (text(name).length > FACT_MAX) return bad(`글 칸은 ${FACT_MAX.toLocaleString("ko-KR")}자까지 적을 수 있습니다.`);
  const out: PageFormat = {};
  const paperName = text("pf_paper_name");
  const [w, h] = [read.pf_paper_w, read.pf_paper_h];
  if (paperName || w !== undefined || h !== undefined) {
    if (w === undefined || h === undefined) return bad("용지는 폭과 높이를 함께 적어 주세요.");
    out.paper = { ...(paperName ? { name: paperName } : {}), widthMm: w, heightMm: h };
  }
  const margins = Object.fromEntries(
    ([["top", "pf_m_top"], ["bottom", "pf_m_bottom"], ["left", "pf_m_left"], ["right", "pf_m_right"], ["header", "pf_m_header"], ["footer", "pf_m_footer"]] as const).flatMap(([k, n]) => (read[n] !== undefined ? [[k, read[n]]] : [])),
  );
  if (Object.keys(margins).length) out.margins = margins;
  if (read.pf_body_pt !== undefined || read.pf_body_line !== undefined) out.body = { ...(read.pf_body_pt !== undefined ? { pt: read.pf_body_pt } : {}), ...(read.pf_body_line !== undefined ? { lineSpacingPct: read.pf_body_line } : {}) };
  if (read.pf_ref_pt !== undefined) out.refPt = read.pf_ref_pt;
  if (read.pf_scale !== undefined) out.volumeScale = read.pf_scale;
  if (text("pf_source")) out.source = text("pf_source");
  if (text("pf_as_of")) out.asOf = text("pf_as_of");
  const parsed = PageFormatSchema.safeParse(out);
  return parsed.success ? { ok: true, value: parsed.data } : bad("판형 값의 모양이 틀립니다.");
}

/** 원문 칸 편집 칸(이름 f_<열쇠>, 파생은 f_<열쇠>_date·_value·_from·_to — 원문은 줄바꿈을 지키려고 textarea) */
export function kindFactInputs(fields: readonly KindFieldView[]): FormGroup[] {
  return fields.map((f) => {
    const raw: FormInput = { name: `f_${f.key}`, label: "원문", value: f.raw, type: "textarea" };
    const more: FormInput[] =
      f.type === "date"
        ? [{ name: `f_${f.key}_date`, label: "날짜", value: f.date, type: "date" }]
        : f.type === "num"
          ? [{ name: `f_${f.key}_value`, label: "값", value: f.value, type: "number", step: 0.5 }]
          : f.type === "period"
            ? [{ name: `f_${f.key}_from`, label: "시작", value: f.from, type: "date" }, { name: `f_${f.key}_to`, label: "끝", value: f.to, type: "date" }]
            : [];
    return { legend: f.label, inputs: [raw, ...more] };
  });
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 원문 칸 양식을 meta(jsonb)에 합침: KIND_FIELDS 칸만 적재 스키마와 같은 꼴로 바꾸고 나머지 칸(findings·extraChapters·held 등)은 그대로.
 * 원문은 줄바꿈을 \n으로·앞뒤 공백을 지움(FACT_MAX자까지), 날짜는 YYYY-MM-DD 또는 비움(null), 값은 숫자 또는 비움(null).
 * meta에 없던 칸을 다 비워 보내면 칸을 만들지 않음. 입력은 바꾸지 않음
 */
export function mergeKindMeta(current: unknown, get: (name: string) => string): Check<Json> {
  const next: Json = isObj(current) ? { ...current } : {};
  for (const f of KIND_FIELDS) {
    const raw = get(`f_${f.key}`).replace(/\r\n?/g, "\n").trim();
    if (raw.length > FACT_MAX) return { ok: false, message: `${f.label}은 ${FACT_MAX.toLocaleString("ko-KR")}자까지 적을 수 있습니다.` };
    const day = (part: string): string | null | false => {
      const s = get(`f_${f.key}_${part}`).trim();
      return !s ? null : ISO.test(s) ? s : false;
    };
    let value: unknown;
    let blank = !raw;
    if (f.type === "text") value = raw;
    else if (f.type === "date") {
      const date = day("date");
      if (date === false) return { ok: false, message: `${f.label} 날짜는 YYYY-MM-DD로 적어 주세요.` };
      value = { raw, date };
      blank &&= date === null;
    } else if (f.type === "num") {
      const s = get(`f_${f.key}_value`).trim();
      const n = s ? Number(s) : null;
      if (n !== null && !Number.isFinite(n)) return { ok: false, message: `${f.label} 값은 숫자로 적어 주세요.` };
      value = { raw, value: n };
      blank &&= n === null;
    } else {
      const [from, to] = [day("from"), day("to")];
      if (from === false || to === false) return { ok: false, message: `${f.label} 날짜는 YYYY-MM-DD로 적어 주세요.` };
      if (from && to && from > to) return { ok: false, message: `${f.label}의 시작이 끝보다 늦습니다.` };
      value = { raw, from, to };
      blank &&= from === null && to === null;
    }
    if (blank && !(f.key in next)) continue;
    next[f.key] = value;
  }
  return { ok: true, value: next };
}

// ── 읽기(사용자 권한, RLS가 거름) ────────────────────────────────────────────────────────────────

/** 평가구분 설정 한 줄. 표가 없거나 읽을 수 없으면 null */
export async function loadKindSettings(kind: EvalKind): Promise<KindSettingsView | null> {
  const { createClient } = await import("../supabase/server.ts");
  const supabase = await createClient();
  const { data, error } = await supabase.from("eval_kind_settings").select("guide, page_format, meta, updated_by, updated_at").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle();
  if (error) {
    console.error("loadKindSettings", error.code ?? "", error.message);
    return null;
  }
  return data ? toKindView(kind, data) : null;
}

/** 그 평가구분의 쓰는 지표(active) 목록 — 순서는 sort, 같으면 지표 id */
export async function loadUnitSettings(kind: EvalKind): Promise<UnitSettingsView[]> {
  const { createClient } = await import("../supabase/server.ts");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("eval_unit_settings")
    .select("eval_unit_id, pages, guide, evals, item_notes, meta, sort, updated_by, updated_at, unit:eval_units!inner(name, track)")
    .eq("year", EVAL_YEAR)
    .eq("active", true)
    .eq("unit.track", kind);
  if (error) {
    console.error("loadUnitSettings", error.code ?? "", error.message);
    return [];
  }
  return (data ?? []).map((r) => toUnitView(r as UnitSettingsDbRow)).sort((a, b) => a.sort - b.sort || compareUnitId(a.id, b.id));
}
