// 저장된 과제별 초안의 「없는 숫자」 다시 세기(순수, 2026-11-16 시큐어 코딩 2차 점검 후속).
// card_report_drafts의 unknown_numbers·warnings는 초안을 쓸 수 있는 사람이 앱 밖에서도 바꿀 수 있는 저장값이라(쓰기 RLS = can_write_card),
// 검토 화면·HTML 내려받기·보고서 검토는 그 값을 그대로 믿지 않고 저장 경로(edit-actions.ts recheck)와 같은 다시 점검으로 셉니다. 근거 글 읽기는 draft-recount-queries.ts.
// 보이는 값 = 저장값 ∪ 다시 센 값: 저장값을 지워도 다시 센 숫자는 남고, 저장 뒤 근거가 늘어 다시 센 값에서 빠진 숫자는 예전처럼 남음(정상 초안은 화면·내려받기가 그대로)
// 실패하면 막힘(2026-11-17 3차): spec도 앱 밖에서 바꿀 수 있어 모양이 앱이 쓰는 꼴이 아니거나(빈 행 객체·null·글이 아닌 칸) 글 칸이 저장 경로 한도를 크게 넘으면
// 다시 세지 않고, 다시 세기·근거 읽기가 던져도 저장값을 그대로 믿지 않고 「없는 숫자 확인 불가」(막힘 — warning-levels.ts)를 앞에 붙임.
// 모양 검사(specIssue)는 화면이 그리기 전에도 씀(readDraftSpec) — 걸린 초안은 그리지 않고 같은 까닭을 보임

import { isDescribedText } from "../ai/describe.ts";
import type { LooseJson } from "../loose-json.ts";
import { BLOCK_KINDS, FIGURE_KINDS, FIGURE_POS, FIGURE_SIZES } from "./blocks.ts";
import { BLOCK_LAYOUTS, BLOCK_SPANS } from "./layout.ts";
import { recheckMgSection } from "./mg-draft.ts";
import { IMAGE_PENDING_HEAD, type ReportFile, type ReportSectionSpec, imagePendingWarning, numberFinder, readSection, recheckSection } from "./section.ts";

// ---------------------------------------------------------------------------
// 모양·크기 검사

/** 글 칸 하나 상한 — 저장 경로 한도(AI 정리 cleanLine 기본 400자·직접 고침 DRAFT_TEXT_MAX 600자·짜임 요청 FRAME_REQUEST_MAX 500자)의 3배 넘게 여유 */
export const SPEC_STRING_MAX = 2_000;
/** 초안 글 전체 상한(글자) — 앱이 쓰는 초안은 많아야 수만 자 */
export const SPEC_TEXT_MAX = 300_000;
/** 초안 값 개수 상한(배열·객체·글·수 모두) — 앱이 쓰는 초안은 수천 개 */
export const SPEC_NODES_MAX = 50_000;

const fmt = (n: number) => n.toLocaleString("ko-KR");

/** 크기 검사(재귀 없이 — 깊게 겹친 값에서도 스택을 넘지 않음) */
function sizeIssue(root: unknown): string | null {
  const stack: unknown[] = [root];
  let nodes = 0;
  let chars = 0;
  while (stack.length) {
    const v = stack.pop();
    nodes++;
    if (typeof v === "string") {
      if (v.length > SPEC_STRING_MAX) return `글 칸 하나가 ${fmt(v.length)}자로 한도 ${fmt(SPEC_STRING_MAX)}자를 넘음`;
      chars += v.length;
      if (chars > SPEC_TEXT_MAX) return `초안 글이 모두 ${fmt(SPEC_TEXT_MAX)}자를 넘음`;
      continue;
    }
    if (typeof v !== "object" || v === null) continue;
    const kids = Array.isArray(v) ? v : Object.values(v);
    if (nodes + stack.length + kids.length > SPEC_NODES_MAX) return `초안 값이 ${fmt(SPEC_NODES_MAX)}개를 넘음`;
    for (const k of kids) stack.push(k);
  }
  return null;
}

type Obj = Record<string, unknown>;
type Check = (x: unknown) => boolean;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const isStr: Check = (x) => typeof x === "string";
const isNum: Check = (x) => typeof x === "number" && Number.isFinite(x);
const strList: Check = (x) => Array.isArray(x) && x.every(isStr);
const objList =
  (ok: (o: Obj) => boolean): Check =>
  (x) =>
    Array.isArray(x) && x.every((v) => isObj(v) && ok(v));
const obj =
  (ok: (o: Obj) => boolean): Check =>
  (x) =>
    isObj(x) && ok(x);
/** 없거나(이 칸이 생기기 전 초안) 맞는 타입 */
const opt =
  (ok: Check): Check =>
  (x) =>
    x === undefined || ok(x);
/** 없거나 null이거나 맞는 타입 */
const nullable =
  (ok: Check): Check =>
  (x) =>
    x == null || ok(x);
/** 글 칸들: 있어야 하고 글 */
const strs = (o: Obj, ...keys: string[]) => keys.every((k) => isStr(o[k]));
/** 글 칸들: 없거나(이 칸이 생기기 전 초안) 글 */
const optStrs = (o: Obj, ...keys: string[]) => keys.every((k) => o[k] === undefined || isStr(o[k]));
/** 정해진 값 중 하나 */
const oneOf =
  (values: readonly string[]): Check =>
  (x) =>
    typeof x === "string" && values.includes(x);

// 모양 — 앱이 쓰는 칸(section.ts ReportSectionSpec·blocks.ts Block·mg-types.ts MgDraftMeta). 타입 정의의 필수 칸은 있어야 하고(앱이 늘 채움 — 그리기·다시 세기가
// 빠진 칸에서 던짐), 선택 칸(옛 초안에 없을 수 있음)은 있으면 타입만 봄. 블록 종류·그림 종류·크기·자리·배치는 정해진 값만(모르는 값에서 그리기가 던짐)
const pair = (r: Obj) => strs(r, "key") && strList(r.before) && strList(r.after);
const series = (s: Obj) => strs(s, "label", "value");
const chart = (c: Obj) => strs(c, "title", "badge") && objList(series)(c.series);
const cell = (c: Obj) => strs(c, "head", "tag", "note") && strList(c.bullets) && (c.focus === undefined || typeof c.focus === "boolean");
const figure = (f: Obj) => oneOf(FIGURE_KINDS)(f.kind) && strs(f, "desc") && oneOf(FIGURE_POS)(f.pos) && oneOf(FIGURE_SIZES)(f.size);
const block = (b: Obj) =>
  oneOf(BLOCK_KINDS)(b.kind) &&
  strs(b, "label", "title", "variant", "text", "badge") &&
  strList(b.items) &&
  objList(cell)(b.cells) &&
  objList(pair)(b.rows) &&
  objList(series)(b.series) &&
  opt(objList(figure))(b.figures) &&
  opt(oneOf(BLOCK_LAYOUTS))(b.layout) &&
  opt(oneOf(BLOCK_SPANS))(b.span) &&
  opt(isNum)(b.year);
const step = (s: Obj) => strs(s, "title", "note") && strList(s.bullets);
const diagram = (d: Obj) => strs(d, "type", "title") && objList(pair)(d.rows) && objList(step)(d.steps) && objList((a) => strs(a, "effort", "result"))(d.actions);
const row = (r: Obj) => strs(r, "label") && strList(r.bullets) && nullable(obj(diagram))(r.diagram) && nullable(obj(chart))(r.chart);
const part = (p: Obj) =>
  strs(p, "key", "evalTitle", "themeTitle", "mark", "title") && isNum(p.evalNo) && isNum(p.themeNo) && optStrs(p, "story", "why", "subStory", "chip") && opt(isObj)(p.frame);
// 평가구분 지표 초안의 근거 목록(spec.ev — EvDraftMeta): 매칭 카드는 id·쓸 때 data_rev·평가내용 번호, 쪽수·지침 해시는 있으면 타입만
const evCard = (c: Obj) => strs(c, "id") && isNum(c.rev) && opt(isNum)(c.evalNo);
const evItem = (it: Obj) => isNum(it.no) && opt(isNum)(it.pages) && strList(it.themes);
const evMeta = (m: Obj) => objList(evCard)(m.cards) && opt(isNum)(m.pages) && opt(obj((g) => optStrs(g, "kind", "unit")))(m.guides) && opt(objList(evItem))(m.items);
const mgMeta = (m: Obj) =>
  strs(m, "indicator") && objList(part)(m.parts) && strList(m.at) && opt(isNum)(m.pages) && opt(strList)(m.finding) && opt(objList((c) => strs(c, "item", "drop", "keep", "why")))(m.conflicts);

const SPEC_FIELDS: ReadonlyArray<readonly [string, Check]> = [
  ["card", obj((c) => strs(c, "id", "taskNo", "title"))],
  ["business", obj((b) => strs(b, "name") && opt(isNum)(b.no))],
  ["task", obj((t) => strs(t, "no", "title"))],
  ["sub", obj((s) => strs(s, "mark", "title") && strList(s.markers) && optStrs(s, "chip"))],
  ["rows", objList(row)],
  ["results", strList],
  ["blocks", opt(objList(block))],
  ["caption", isStr],
  ["module", isNum],
  ["banner", opt(isStr)],
  ["resultBand", opt(isStr)],
  ["story", opt(isStr)],
  ["promptVersion", opt(isStr)],
  ["head", opt(isStr)],
  ["context", opt(objList((c) => strs(c, "chip", "title", "quote", "cite")))],
  ["cases", opt(objList((c) => strs(c, "tab", "title") && strList(c.items)))],
  ["resultCards", opt(objList((c) => strs(c, "tag", "headline", "figure")))],
  ["resultChart", nullable(obj(chart))],
  ["sources", opt(objList((s) => strs(s, "kind", "id", "name") && optStrs(s, "stamp", "at")))],
  ["priorKeys", opt(strList)],
  ["fit", opt(obj((f) => isNum(f.total) && isNum(f.budget) && opt(isNum)(f.passes)))],
  ["ground", opt(obj((g) => strList(g.weak) && isNum(g.checked)))],
  ["plan", opt(obj((p) => strs(p, "story") && optStrs(p, "subStory") && isNum(p.matched) && isNum(p.total)))],
  ["humanEdits", opt((x) => Array.isArray(x) && x.every(isNum))],
  ["mg", opt(obj(mgMeta))],
  ["ev", opt(obj(evMeta))],
];

/**
 * 저장된 초안(spec)이 앱이 쓰는 꼴인가 — 아니면 까닭(화면 글), 맞으면 null. 크기(글 칸 하나 SPEC_STRING_MAX·전체 SPEC_TEXT_MAX·값 개수 SPEC_NODES_MAX)를 먼저 보고
 * 칸 타입을 봄. 걸린 초안은 다시 세지도 그리지도 않음(다시 세기의 2제곱 정규식·그리기의 TypeError를 앞에서 막는 이중 장치)
 */
export function specIssue(spec: unknown): string | null {
  const size = sizeIssue(spec);
  if (size) return size;
  if (!isObj(spec)) return "초안 형식이 아님";
  const bad = SPEC_FIELDS.find(([key, ok]) => !ok(spec[key]));
  return bad ? `초안 칸 「${bad[0]}」의 형식이 앱이 쓰는 꼴과 다름` : null;
}

/** 화면용 초안 읽기: 판이 맞고(readSection) 모양 검사를 지난 것만 spec. 걸리면 spec 없이 까닭 — 초안이 없으면 둘 다 null */
export function readDraftSpec(raw: unknown): { spec: ReportSectionSpec | null; issue: string | null } {
  const spec = readSection(raw);
  if (!spec) return { spec: null, issue: null };
  const issue = specIssue(spec);
  return issue ? { spec: null, issue } : { spec, issue: null };
}

// ---------------------------------------------------------------------------
// 평가구분 지표 초안(eval_unit_drafts — 동반성장 비계량, 회차 3)의 근거 목록

/** 지표 초안에 남는 매칭 원장 한 장(쓸 때 값) */
export interface EvDraftCard {
  /** cards.id(eval_card_ledgers의 id) */
  id: string;
  /** 쓸 때 원장 data_rev */
  rev: number;
  /** 사업 방식 지표의 평가내용 번호(슬롯 — 0 또는 없음 = 지표 공통) */
  evalNo?: number;
}

/**
 * 지표 초안 근거 목록(spec.ev — 집필 때 지표 준비 함수가 남김). 자료 파일은 여기가 아니라 spec.sources의 { kind: "eval", id: eval_materials.id } —
 * 확정본 근거 잠금(DB 20261123140000 eval_material_locked)이 그 자리를 봄. pageMm은 spec.mg.pageMm(엔진이 남김)
 */
export interface EvDraftMeta {
  cards: EvDraftCard[];
  /** 설정 쪽수(쓸 때) */
  pages?: number;
  /** 지침 해시(쓸 때 — 평가구분 공통 kind·지표 unit) */
  guides?: { kind?: string; unit?: string };
  /** 평가내용별 대주제·쪽(쓸 때 설정 — 2026-12-07부터. 없는 옛 초안은 「대주제·평가내용 쪽 바뀜」을 견주지 않음, lib/evals/changed.ts evItemsMeta) */
  items?: EvDraftItem[];
}

/** 지표 초안에 남는 평가내용 하나의 설정(쓸 때 값 — 쪽이 없으면 열쇠 없음) */
export interface EvDraftItem {
  no: number;
  pages?: number;
  themes: string[];
}

/** 지표 초안의 근거 id: 자료 파일(spec.sources의 eval, 중복 없이)·매칭 원장(spec.ev.cards, 같은 id는 처음 것). 모양 검사(specIssue)를 지난 spec에 씀 */
export function evSourceIds(spec: ReportSectionSpec): { files: string[]; cards: EvDraftCard[] } {
  const files = [...new Set((spec.sources ?? []).filter((s) => (s.kind as string) === "eval").map((s) => s.id))];
  const ev = (spec as ReportSectionSpec & { ev?: EvDraftMeta }).ev;
  const seen = new Set<string>();
  const cards: EvDraftCard[] = [];
  for (const c of ev?.cards ?? []) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    cards.push(c);
  }
  return { files, cards };
}

// ---------------------------------------------------------------------------
// 다시 세기

/**
 * 저장 경로와 같은 다시 점검(트랙별)으로 센 숫자 상태: unknown = 근거에 없는 숫자, imagePending = 근거 글에 남은 확인 전 그림 판독 구간에만 있는 숫자
 * (section.ts numberStates — 2026-12-07). known = 숫자 근거 글(카드 글은 함수가 따로 셈 — 확인한 구간은 부르는 쪽이 풀어 둠)
 */
export function recountNumbers(spec: ReportSectionSpec, card: unknown, known: string): { unknown: string[]; imagePending: string[] } {
  const r = spec.mg ? recheckMgSection(spec, card as LooseJson, known) : recheckSection(spec, card as LooseJson, known);
  return { unknown: r.unknownNumbers, imagePending: r.imagePending };
}

/** 저장 경로와 같은 다시 점검(트랙별)으로 센 근거에 없는 숫자(recountNumbers의 unknown) */
export function recountUnknown(spec: ReportSectionSpec, card: unknown, known: string): string[] {
  return recountNumbers(spec, card, known).unknown;
}

export interface UnknownView {
  /** 칠하고 셀 숫자 = 저장값 ∪ 다시 센 값(저장값 순서 먼저) */
  unknown: string[];
  /** 다시 셌더니 저장값에 없던 숫자 — 저장 뒤 근거가 줄었거나 초안을 앱 밖에서 고친 흔적 */
  added: string[];
}

/** 저장값에서 받는 숫자 조각 수·길이 상한(앱이 저장하는 없는 숫자는 수십 개·조각마다 몇 글자 — 칠하기가 이 목록으로 찾기를 만듦) */
const STORED_MAX = 300;
const STORED_LEN_MAX = 40;

/** 저장값(배열이 아니면 빈 값, 글 조각만)과 다시 센 값을 합침 */
export function unknownView(stored: unknown, fresh: readonly string[]): UnknownView {
  const list = Array.isArray(stored) ? stored.filter((x): x is string | number => (typeof x === "string" || typeof x === "number") && String(x).length <= STORED_LEN_MAX).slice(0, STORED_MAX) : [];
  const base = [...new Set(list.map(String))];
  const have = new Set(base);
  const added = [...new Set(fresh)].filter((x) => !have.has(x));
  return { unknown: [...base, ...added], added };
}

/** 초안 경고의 없는 숫자 줄(section.ts·mg-draft.ts 「…에 없는 숫자 N개 — …」, 등급은 warning-levels.ts 글 규칙으로 막힘) */
const UNKNOWN_LINE = /에 없는 숫자 \d+개/;

/** 초안 경고의 그림 판독 수치 줄(section.ts imagePendingWarning — 앞머리 IMAGE_PENDING_HEAD) */
const isImageLine = (w: string) => w.startsWith(`${IMAGE_PENDING_HEAD}:`);

/**
 * 그림 판독 수치를 지금 값으로(저장 뒤 사람이 그림을 확인·고쳤거나 첨부를 다시 읽으면 바뀜 — 2026-12-07): 저장된 그림 판독 수치 줄을 빼고 지금 확인 전 수치가 있으면
 * 없는 숫자 줄 바로 뒤(없으면 맨 앞)에 다시 넣음. 저장된 없는 숫자 중 지금은 확인 전 수치인 것(옛 초안 — 그림 설명 글이라 근거가 아니던 수치 등)을 붉은 점선에서 뺐으면
 * 없는 숫자 줄도 보이는 수로 바꿈(0이면 그 줄을 뺌). 판독 구간이 없는 초안은 경고 그대로
 */
export function imageWarnings(warnings: readonly string[], imagePending: readonly string[], moved: { unknown: readonly string[]; where: string } | null = null): string[] {
  const line = imagePending.length ? imagePendingWarning(imagePending) : null;
  let out = [...warnings];
  /** 새 그림 판독 줄을 넣을 자리(없는 숫자 줄 바로 뒤 — 그 줄을 뺐으면 그 자리) */
  let slot = -1;
  if (moved) {
    const at = out.findIndex((w) => UNKNOWN_LINE.test(w));
    if (at >= 0 && moved.unknown.length) {
      out[at] = `${moved.where}에 없는 숫자 ${moved.unknown.length}개 — 원자료로 확인하거나 지워 주세요: ${moved.unknown.slice(0, 8).join(", ")}`;
      slot = at + 1;
    } else if (at >= 0) {
      out.splice(at, 1);
      slot = at;
    }
  }
  // 저장된 그림 판독 줄은 그 자리에서 지금 값으로 바꾸거나(첫 줄만 남김) 뺌
  const was = out.findIndex(isImageLine);
  if (was >= 0) {
    out = out.filter((w, i) => i === was || !isImageLine(w));
    if (line) out[was] = line;
    else out.splice(was, 1);
    return out;
  }
  if (!line) return out;
  if (slot < 0) {
    const u = out.findIndex((w) => UNKNOWN_LINE.test(w));
    slot = u < 0 ? 0 : u + 1;
  }
  out.splice(slot, 0, line);
  return out;
}

/**
 * 다시 센 숫자가 저장값에 없으면 경고의 없는 숫자 줄을 보이는 값으로 바꿈(줄이 없으면 맨 앞에 더함). 저장값과 같으면 경고 그대로.
 * 앞머리 없이 같은 글 모양이라 등급(막힘)·경고 표가 그대로 받음. where = 숫자 근거가 있으면 「카드·첨부 자료」, 없으면 「카드」(다시 점검과 같은 말)
 */
export function unknownWarnings(warnings: readonly string[], v: UnknownView, where: string): string[] {
  if (!v.added.length) return [...warnings];
  const rest = v.unknown.filter((x) => !v.added.includes(x));
  const line = `${where}에 없는 숫자 ${v.unknown.length}개(저장된 점검 결과에 없던 ${v.added.length}개를 다시 셈 — 저장 뒤 근거가 바뀌었거나 초안을 앱 밖에서 고쳤을 수 있음) — 원자료로 확인하거나 지워 주세요: ${[...v.added, ...rest].slice(0, 8).join(", ")}`;
  const at = warnings.findIndex((w) => UNKNOWN_LINE.test(w));
  return at < 0 ? [line, ...warnings] : warnings.map((w, i) => (i === at ? line : w));
}

/** 이름·숫자 목록 한 줄(앞 n개, 나머지는 「외 N」) */
const few = (xs: readonly string[], n: number, sep: string, unit = "개") => `${xs.slice(0, n).join(sep)}${xs.length > n ? ` 외 ${xs.length - n}${unit}` : ""}`;

/**
 * 없는 숫자가 숫자 근거로 안 쓰는 첨부 글에 있으면 그 파일과 할 일(2026-11-25): 이 과제에 연결하지 않은 추가자료(same-report) → 연결하면 근거,
 * AI가 그림·스캔을 보고 적은 글(그림 설명 — 카드 전용·연결한 자료·추가자료) → 근거 아님. 한 숫자가 둘 다에 있으면 연결로 풀리는 쪽만. 해당이 없으면 빈 글
 */
export function unlinkedHint(unknown: readonly string[], files: readonly ReportFile[]): string {
  const look = (list: readonly ReportFile[]) => list.map((f) => ({ name: f.name, has: numberFinder(f.text) }));
  const rest = files.filter((f) => f.numberEvidence === false);
  const unlinked = look(rest.filter((f) => f.relation === "same-report" && !isDescribedText(f.text)));
  const described = look(rest.filter((f) => isDescribedText(f.text)));
  const found = (list: ReturnType<typeof look>, toks: readonly string[]) => ({ toks: toks.filter((t) => list.some((f) => f.has(t))), names: list.filter((f) => toks.some((t) => f.has(t))).map((f) => `「${f.name}」`) });
  const a = found(unlinked, unknown);
  const b = found(described, unknown.filter((t) => !a.toks.includes(t)));
  const part = (x: typeof a, what: string) => (x.toks.length ? `${few(x.toks, 5, ", ")}${what.replace("%s", () => few(x.names, 3, "·", "건"))}` : "");
  return [
    part(a, "은(는) 이 과제에 연결하지 않은 추가자료 %s에 있음 — 추가자료에서 이 과제에 연결하면 근거로 인정"),
    part(b, "은(는) %s에 있으나 AI가 그림을 보고 적은 글이라 근거로 인정하지 않음 — 원본 글이 있는 파일로 올리거나 원자료로 확인"),
  ]
    .filter(Boolean)
    .join(" / ");
}

/** 경고의 없는 숫자 줄 끝에 그 안내를 덧붙임(앞부분 글·등급 그대로). 안내가 없거나 그 줄이 없으면 경고 그대로 */
export function withUnlinkedHint(warnings: readonly string[], unknown: readonly string[], files: readonly ReportFile[]): string[] {
  const at = warnings.findIndex((w) => UNKNOWN_LINE.test(w));
  const hint = at < 0 ? "" : unlinkedHint(unknown, files);
  return hint ? warnings.map((w, i) => (i === at ? `${w} (${hint})` : w)) : [...warnings];
}

/** 다시 세지 못했을 때 경고 앞머리(막힘 — warning-levels.ts WARNING_HEADS) */
export const RECOUNT_FAIL_HEAD = "없는 숫자 확인 불가";

/** 과제 하나를 다시 세지 못했을 때 경고(막힘) — reason은 화면 글(specIssue 까닭·「근거 자료를 읽지 못함」 등) */
export function recountFailWarning(reason: string): string {
  return `없는 숫자 확인 불가: ${reason} — 저장된 점검 결과만으로는 근거에 없는 숫자를 확인할 수 없습니다(붉은 점선·건수가 빠졌을 수 있음). 원자료로 숫자를 확인하거나 초안을 다시 만들어 주세요.`;
}

/** 여러 과제 중 다시 세지 못한 것 한 줄(보고서 검토 확인 목록·사업 조판 알림, 막힘). 없으면 null */
export function recountFailNote(items: ReadonlyArray<{ taskNo: string }>): string | null {
  if (!items.length) return null;
  return `없는 숫자 확인 불가: 과제 ${items.length}건(${items.map((x) => x.taskNo).join("·")}) — 다시 세지 못해 붉은 점선·건수가 빠졌을 수 있습니다. 과제별 초안을 열어 확인해 주세요.`;
}

export interface RecountView extends UnknownView {
  /** 근거에는 없고 확인 전 그림 판독 구간에만 있는 숫자(주황 점선 k-img — 붉은 점선 unknown과 겹치지 않음). 다시 세지 못했으면 빈 목록 */
  imagePending: string[];
  /** 보일 경고(다시 세지 못했으면 맨 앞에 「없는 숫자 확인 불가」) */
  warnings: string[];
  /** 다시 세지 못한 까닭(화면 글) — 있으면 unknown은 저장값뿐 */
  failed?: string;
  /** 다시 세다가 던진 오류(로그용 — 화면에 내지 않음) */
  error?: unknown;
}

/** 다시 세지 않는 보기(열람 전용 계정 — 첨부·공통 지식을 못 읽어 다시 세면 없는 숫자가 부풀므로 저장값 그대로, 막힘 표지 없음) */
export function storedView(stored: { unknown: unknown; warnings: readonly string[] }): RecountView {
  return { ...unknownView(stored.unknown, []), imagePending: [], warnings: [...stored.warnings] };
}

/** 다시 세지 못한 초안의 보기: 칠할 숫자는 저장값(믿지 않는다는 막힘 경고와 함께), 경고 맨 앞에 「없는 숫자 확인 불가」 */
export function recountFailed(stored: { unknown: unknown; warnings: readonly string[] }, reason: string, error?: unknown): RecountView {
  return { ...unknownView(stored.unknown, []), imagePending: [], warnings: [recountFailWarning(reason), ...stored.warnings], failed: reason, ...(error === undefined ? {} : { error }) };
}

/**
 * 저장된 초안 하나를 다시 셈: 칠할 숫자·경고(저장값 그대로 넘기면 됨). 모양 검사에 걸리거나 다시 세기가 던지면 막힘(recountFailed) — 던지지 않음.
 * files = 초안 근거 첨부(지금 연결 상태) — 없는 숫자가 연결하지 않은 추가자료·그림 설명 글에 있으면 경고에 덧붙임(unlinkedHint, 저장하지 않고 볼 때마다 — 연결하면 바로 사라짐)
 */
export function recountDraft(spec: ReportSectionSpec, card: unknown, known: string, stored: { unknown: unknown; warnings: readonly string[] }, files: readonly ReportFile[] = []): RecountView {
  const issue = specIssue(spec);
  if (issue) return recountFailed(stored, issue);
  let fresh: { unknown: string[]; imagePending: string[] };
  try {
    fresh = recountNumbers(spec, card, known);
  } catch (e) {
    return recountFailed(stored, "다시 세다가 오류가 남", e);
  }
  const where = known.trim() ? "카드·첨부 자료" : "카드";
  const all = unknownView(stored.unknown, fresh.unknown);
  // 저장된 없는 숫자 중 지금 확인 전 그림 판독 수치인 것은 붉은 점선이 아니라 확인 전(주황)으로
  const pend = new Set(fresh.imagePending);
  const v = pend.size ? { unknown: all.unknown.filter((x) => !pend.has(x)), added: all.added.filter((x) => !pend.has(x)) } : all;
  const moved = v.unknown.length !== all.unknown.length && !v.added.length ? { unknown: v.unknown, where } : null;
  const warnings = withUnlinkedHint(imageWarnings(unknownWarnings(stored.warnings, v, where), fresh.imagePending, moved), v.unknown, files);
  return { ...v, imagePending: fresh.imagePending, warnings };
}
