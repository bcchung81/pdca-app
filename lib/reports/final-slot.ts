// 경평 초안 최종본(한글 파일)의 조판 자리 모양(slot, 순수 — 입출력 없음, 2026-12-14 docs/plan/경평초안-최종본-설계.md D1).
// 부서가 한글에서 다듬어 올린 최종본은 사업 조판에 머리째 그대로 끼우므로, 작업용 사본(html?for=hwpx&slot=1)은 조판의 그 과제 자리 모양으로 그리고
// 올릴 때 자리 모양을 기록해 조판 자리 모양이 달라지면 경고함. 자리 모양 = 머리 모드(head)와 경영관리 이어쓰기(mgCont)뿐 —
// 대상사업 머리 지도(bizMap, 화면 ?map=1)는 넣지 않음(최종본 과제에는 머리 지도를 그리지 않기로 함).
import { type BusinessItem, type BusinessLayout, type HeadMode, layoutBusiness, mgContinuations, orderItems } from "./business-layout.ts";
import { type SectionHtmlOptions, sectionBodyHtml } from "./section-html.ts";
import type { ReportSectionSpec } from "./section.ts";

export interface FinalSlot {
  head: HeadMode;
  /** 경영관리만(주요사업은 없음): 앞 과제 마지막 절과 같은 평가내용(eval)·대주제(theme)라 평가내용 상자·대주제 띠를 다시 그리지 않음 */
  mgCont?: { eval: boolean; theme: boolean };
}

/** 조판(layoutBusiness)에서 그 과제의 자리 모양 — 조판에 없는 과제(목차에 없거나 뺌)면 null */
export function slotOfCard(layout: Pick<BusinessLayout, "sections">, cardId: string): FinalSlot | null {
  const s = layout.sections.find((x) => x.cardId === cardId);
  if (!s) return null;
  return { head: s.head, ...(s.mgCont ? { mgCont: { eval: s.mgCont.eval, theme: s.mgCont.theme } } : {}) };
}

export function sameSlot(a: FinalSlot | null, b: FinalSlot | null): boolean {
  if (!a || !b) return a === b;
  if (a.head !== b.head || Boolean(a.mgCont) !== Boolean(b.mgCont)) return false;
  return !a.mgCont || (a.mgCont.eval === b.mgCont?.eval && a.mgCont.theme === b.mgCont?.theme);
}

/** 경고·안내 문구용 짧은 말(화면 용어 — 대상사업 상자·실행과제 띠·평가내용 상자·대주제 띠) */
export function slotLabel(s: FinalSlot | null): string {
  if (!s) return "조판에 없음";
  if (s.mgCont) return s.mgCont.theme ? "대주제 이어 씀(평가내용 상자·대주제 띠 없음)" : s.mgCont.eval ? "평가내용 이어 씀(평가내용 상자 없음)" : "평가내용 상자부터";
  return s.head === "all" ? "대상사업 상자부터" : s.head === "task" ? "실행과제 띠부터(대상사업 상자 없음)" : "소항목 제목부터(대상사업 상자·실행과제 띠 없음)";
}

const HEADS: readonly string[] = ["all", "task", "sub"];

/** DB jsonb → 자리 모양(모양이 틀리면 null) */
export function readSlot(v: unknown): FinalSlot | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.head !== "string" || !HEADS.includes(o.head)) return null;
  const head = o.head as HeadMode;
  if (o.mgCont === undefined) return { head };
  const c = o.mgCont as Record<string, unknown> | null;
  if (!c || typeof c !== "object" || typeof c.eval !== "boolean" || typeof c.theme !== "boolean") return null;
  return { head, mgCont: { eval: c.eval, theme: c.theme } };
}

/** 그리기 옵션(sectionDocument·sectionBodyHtml) — 자리 모양이 없으면 빈 옵션(예전 출력 그대로) */
export function slotHtmlOptions(s: FinalSlot | null): Pick<SectionHtmlOptions, "head" | "mgCont"> {
  return s ? { head: s.head, ...(s.mgCont ? { mgCont: s.mgCont } : {}) } : {};
}

/** 소항목 HTML → 글 줄(블록 태그 경계로 나누고 마커 딱지(BP·지적개선 등 — 자리 모양에 따라 붙는 띠가 달라짐)는 뺌, 인라인 태그는 띄어 씀) */
function htmlLines(html: string): string[] {
  return html
    .replace(/<span class="mk [^"]*"[^>]*>[^<]*<\/span>/g, "")
    .replace(/<\/?(p|h\d|li|ul|ol|div|section|figure|figcaption|table|tr|td|th|thead|tbody|dl|dt|dd|aside|blockquote|br)\b[^>]*>/g, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}
const bare = (s: string) => s.replace(/\s+/g, "");

/**
 * 자리 모양이 빼는 머리의 글 줄(올리기 판정 — 머리 전부인 기존 「HWPX 내려받기」 파일을 거름). 숨은 사본(html?for=hwpx)과 같은 옵션(repeats: false)으로
 * 머리 전부·자리 모양 본문을 그려 앞부분에서만 빠진 줄(공백 걷은 글 2자 이하는 뺌). 자리 모양이 없거나(null) 빠지는 머리가 없으면 빈 배열.
 * first = 자리 모양 본문의 첫 줄(보통 소항목 제목 — headMismatch가 파일 앞부분의 끝을 찾는 데 씀)
 */
export function omittedHeadLines(spec: ReportSectionSpec, slot: FinalSlot | null): string[] {
  return slotHeadDiff(spec, slot).omitted;
}
export function slotHeadDiff(spec: ReportSectionSpec, slot: FinalSlot | null): { omitted: string[]; first?: string } {
  if (!slot) return { omitted: [] };
  const full = htmlLines(sectionBodyHtml(spec, [], { repeats: false }));
  const mine = htmlLines(sectionBodyHtml(spec, [], { repeats: false, ...slotHtmlOptions(slot) }));
  const at = mine.length ? full.indexOf(mine[0]) : -1;
  if (at <= 0) return { omitted: [], first: mine[0] };
  return { omitted: full.slice(0, at).filter((l) => bare(l).length > 2), first: mine[0] };
}

/**
 * 올린 파일 글(final/text.ts finalText)의 앞부분에 빠져야 할 머리 줄이 들었으면 그 줄들(공백 걷고 견줌). 앞부분 = 자리 모양 본문 첫 줄이 처음 나오는 줄 앞까지,
 * 못 찾으면(사용자가 제목을 고침 등) 앞 15줄. 앞부분은 이어 붙여 견줌 — 상자가 한글 파일에서 칸으로 나뉘어도 같은 순서면 잡힘
 */
export function headMismatch(fileText: string, omitted: string[], firstBodyLine?: string): string[] {
  if (!omitted.length) return [];
  const lines = fileText.split("\n").map(bare);
  const first = firstBodyLine ? bare(firstBodyLine) : "";
  const end = first ? lines.findIndex((l) => l.includes(first)) : -1;
  const front = lines.slice(0, end >= 0 ? end : 15).join("");
  return omitted.filter((l) => front.includes(bare(l)));
}

/** 자리 모양 재료 한 줄(rpc report_slot_context — 같은 평가단위 목차 줄 전부 + 초안 첫·끝 절의 평가내용·대주제 번호, 초안·절이 없거나 숫자가 아니면 null) */
export interface SlotContextRow {
  task_no: string;
  section: string;
  subsection: string | null;
  sort: number | string;
  included: boolean | null;
  first_eval?: number | null;
  first_theme?: number | null;
  last_eval?: number | null;
  last_theme?: number | null;
}

/** 절 끝 번호만 든 자리 표시 초안(mgContinuations → mgEnds가 읽는 spec.mg.parts 첫·끝 원소만 채움). 첫 절 번호가 없으면 초안 없음(null) — mgEnds가 목차 「평가내용 N.」으로 셈 */
function endsSpec(r: SlotContextRow): ReportSectionSpec | null {
  if (r.first_eval == null) return null;
  const last = r.last_eval == null ? { evalNo: r.first_eval, themeNo: r.first_theme ?? null } : { evalNo: r.last_eval, themeNo: r.last_theme ?? null };
  return { mg: { parts: [{ evalNo: r.first_eval, themeNo: r.first_theme ?? null }, last] } } as unknown as ReportSectionSpec;
}

/**
 * 자리 모양 재료(목차 줄 전부 + 초안 절 끝 번호 — 부서 권한에서도 다른 과제 줄을 받음)로 그 과제의 자리 모양. 목차에 없거나 뺀 과제면 null.
 * 주요사업은 조판(layoutBusiness)의 머리 모드 그대로, 경영관리는 mgContinuations(같은 뜻)에 layoutBusiness의 머리 모드 대응(theme → sub, eval → task, 아니면 all)
 */
export function slotFromContext(rows: SlotContextRow[], taskNo: string, mg: boolean): FinalSlot | null {
  const items: BusinessItem[] = rows.map((r) => ({
    cardId: r.task_no,
    uid: "",
    taskNo: r.task_no,
    title: "",
    section: r.section,
    subsection: r.subsection,
    sort: Number(r.sort),
    pages: 0,
    included: Boolean(r.included),
    spec: mg ? endsSpec(r) : null,
    sourceRev: null,
    dataRev: null,
  }));
  // 경영관리는 자리 표시 초안이라 높이 어림(layoutBusiness — mgSpecHeight)을 부르지 않고 이어쓰기만 셈
  if (!mg) return slotOfCard(layoutBusiness(items), taskNo);
  const order = orderItems(items);
  const i = order.findIndex((it) => it.taskNo === taskNo);
  if (i < 0) return null;
  const c = mgContinuations(order)[i];
  return { head: c.theme ? "sub" : c.eval ? "task" : "all", mgCont: c };
}
