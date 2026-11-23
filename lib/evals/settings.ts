// 평가구분 설정 화면(지표·평가구분 탭)의 읽기·검증 — 입력 검증과 값 풀이는 순수, 읽기는 사용자 권한(RLS)으로.
// 화면이 고칠 수 있는 칸은 DB 열 권한과 같음: 지표 pages·guide·item_notes, 평가구분 guide(docs/design/evals.md). 나머지(evals·meta·page_format)는 적재 스크립트만 쓰고 여기서는 읽기만.

import { compareUnitId } from "../cards/view.ts";
import { EVAL_YEAR, type EvalKind } from "./kinds.ts";
import { type PageFormat, readPageFormat, volumeScale } from "./page-format.ts";

/** 화면 입력 상한(DB는 1 MiB — 화면 maxLength는 이보다 작아야 함) */
export const PAGES_MAX = 30;
export const GUIDE_MAX = 50_000;
export const TITLE_MAX = 100;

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

export function toUnitView(row: UnitSettingsDbRow): UnitSettingsView {
  const meta: Json = isObj(row.meta) ? row.meta : {};
  const unit = Array.isArray(row.unit) ? row.unit[0] : row.unit;
  const evals = (Array.isArray(row.evals) ? row.evals : []).filter(isObj).map(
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
  editedByScreen: boolean;
  updatedAt: string | null;
}

const rawOf = (v: unknown): string => (typeof v === "string" ? v : isObj(v) ? str(v.raw) : "");

/** 평가구분 meta에서 화면에 보일 칸(원문 글 그대로, 빈 칸은 건너뜀) */
const KIND_FACTS: Array<[key: string, label: string]> = [
  ["period", "실적 기간"],
  ["asOf", "실적 기준일"],
  ["draftDue", "초안 기한"],
  ["submitDue", "제출 기한"],
  ["owner", "평가 주관"],
  ["basisDocs", "기준 문서"],
  ["reportUnit", "보고서 단위"],
  ["unitPagesRule", "쪽수 규정"],
  ["totalPagesLimit", "전체 쪽수 상한"],
  ["pageSize", "판형(원문)"],
  ["template", "서식"],
  ["typography", "글자"],
];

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
  const facts = KIND_FACTS.map(([key, label]) => ({ label, value: rawOf(meta[key]) })).filter((f) => f.value);
  return {
    kind,
    guide: row.guide,
    pageFormat,
    pageFormatBroken: broken,
    pageRows: pageFormat ? pageFormatRows(pageFormat) : [],
    source: pageFormat?.source ?? "",
    asOf: pageFormat?.asOf ?? "",
    facts,
    editedByScreen: row.updated_by !== null,
    updatedAt: row.updated_at,
  };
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
