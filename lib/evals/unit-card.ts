// 평가구분 지표(기관장평가·동반성장) → 경영관리 경평 초안 엔진 입력(순수) — 지표 설정·확정 매칭 원장을 엔진이 받는 모양(MgItem·MgPriorSection·카드 JSON·YearActuals·MgDraftContext)으로.
// DB·파일 읽기는 지표 준비 함수(app/(app)/evals/prepare-unit.ts — 회차 4)가 하고 여기는 바꾸기만. 계획 docs/plan/동반성장-비계량-구현계획-2026-11-23.md §4.3·§4.7, 핸드오프 §4.3.
// 엔진 함수(lib/reports/mg-*.ts)는 고치지 않음 — 카드 자리에 「지표 재료 카드」(경영관리 카드 양식의 합성 JSON)를 넣어 성과로 닫기·안 쓴 원장 사실 보강·숫자 대조가 원장 줄을 찾게 함.
// 금기 4: 매칭 과제의 원장 JSON만 씀(rpc eval_card_ledgers). 카드 전용 자료·경평 초안은 받지 않음. 확정(confirmed) 아닌 매칭(auto·rejected)은 재료·근거에 넣지 않음.

import { isMgmtCard } from "../cards/mgmt-card.ts";
import type { LooseJson } from "../loose-json.ts";
import { type YearActuals, yearActuals } from "../reports/actuals.ts";
import { isNoFindingLine } from "../reports/findings.ts";
import type { MgDraftContext, MgItemPages } from "../reports/mg-draft.ts";
import type { MgItem } from "../reports/mg-items.ts";
import { isOutcomeTheme } from "../reports/mg-outcomes.ts";
import type { MgCloseTheme } from "../reports/mg-types.ts";
import type { MgPriorSection } from "../reports/mg-outline.ts";
import { evPageMm } from "./engine.ts";
import type { EvalLedgerRow } from "./match.ts";
import type { PageFormat } from "./page-format.ts";
import type { UnitSettingsView } from "./settings.ts";

type Json = LooseJson;

/** 엔진 입력을 만드는 데 쓰는 지표 설정(설정 화면 모양 — lib/evals/settings.ts toUnitView) */
export type EvUnit = Pick<UnitSettingsView, "id" | "name" | "pages" | "evals" | "itemMode" | "planSubject" | "itemNotes">;

/** eval_unit_cards 한 줄(읽는 칸만) */
export interface EvalMatchRow {
  card_id: string;
  eval_no: number;
  status: string;
}

/** 확정 매칭 과제 하나(원장 + 확정한 평가내용 번호 — 0 = 지표 전체) */
export interface EvLedger {
  /** cards.id */
  id: string;
  uid: string;
  taskNo: string;
  title: string;
  team: string | null;
  data: Json;
  dataRev: number | null;
  updatedAt: string | null;
  /** 확정한 평가내용 번호(작은 순, 0 = 지표 전체·모든 사업) */
  evalNos: number[];
}

const byTask = (a: { taskNo: string; id: string }, b: { taskNo: string; id: string }) => a.taskNo.localeCompare(b.taskNo, "ko", { numeric: true }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * 확정 매칭 원장(status confirmed만 — auto·rejected는 뺌). 같은 과제를 여러 평가내용에 확정했으면 한 줄에 번호를 모음.
 * 원장 rpc가 돌려주지 않은 과제(보관·없는 카드)는 빠짐 — missingLedgers로 알 수 있음. 순서: 가장 앞 평가내용 번호 → 과제번호 → 과제 id
 */
export function confirmedLedgers(matches: readonly EvalMatchRow[], rows: readonly EvalLedgerRow[]): EvLedger[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const nos = new Map<string, Set<number>>();
  for (const m of matches) {
    if (m.status !== "confirmed" || !byId.has(m.card_id)) continue;
    const s = nos.get(m.card_id) ?? new Set<number>();
    s.add(m.eval_no);
    nos.set(m.card_id, s);
  }
  return [...nos]
    .map(([id, s]): EvLedger => {
      const r = byId.get(id)!;
      return { id, uid: r.uid, taskNo: r.task_no, title: r.title, team: r.team_name, data: (r.data ?? {}) as Json, dataRev: r.data_rev, updatedAt: r.updated_at, evalNos: [...s].sort((a, b) => a - b) };
    })
    .sort((a, b) => a.evalNos[0] - b.evalNos[0] || byTask(a, b));
}

/**
 * 원장 한 장을 EvLedger로 — 확정 매칭(confirmedLedgers)과 다시 세기 재료(lib/reports/draft-recount-queries.ts UnitRecountLedger — teamName·evalNo 하나)를 같은 모양으로.
 * 평가내용 번호는 evalNos(여럿) 또는 evalNo(하나), 둘 다 없으면 0(지표 전체)
 */
export function evLedger(l: { id: string; uid: string; taskNo: string; title: string; team?: string | null; teamName?: string | null; data: unknown; dataRev: number | null; updatedAt?: string | null; evalNos?: readonly number[]; evalNo?: number }): EvLedger {
  const nos = l.evalNos?.length ? [...new Set(l.evalNos)].sort((a, b) => a - b) : [l.evalNo ?? 0];
  return { id: l.id, uid: l.uid, taskNo: l.taskNo, title: l.title, team: l.team ?? l.teamName ?? null, data: (l.data ?? {}) as Json, dataRev: l.dataRev, updatedAt: l.updatedAt ?? null, evalNos: nos };
}

/** 확정했는데 원장 rpc가 돌려주지 않은 과제 id(보관·삭제된 카드 — 재료에서 빠졌음을 화면이 알림) */
export function missingLedgers(matches: readonly EvalMatchRow[], rows: readonly EvalLedgerRow[]): string[] {
  const have = new Set(rows.map((r) => r.id));
  return [...new Set(matches.filter((m) => m.status === "confirmed" && !have.has(m.card_id)).map((m) => m.card_id))].sort();
}

/** 사업명(사업 방식 지표의 평가내용별 item_notes 제목). 없거나 평가 기준 방식이면 null */
export function evBusiness(unit: Pick<EvUnit, "itemMode" | "itemNotes">, no: number): string | null {
  if (unit.itemMode !== "project") return null;
  return unit.itemNotes[String(no)]?.title?.trim() || null;
}

/** 평가내용 제목(사업 방식이고 사업명이 있으면 「제목 — 사업명」) */
const itemTitle = (unit: EvUnit, e: EvUnit["evals"][number]) => {
  const b = evBusiness(unit, e.no);
  return b ? `${e.title} — ${b}` : e.title;
};

/**
 * 원장 줄 출처 표지: 평가 기준 방식 「[과제번호]」, 사업 방식 「[평가내용 N · 과제번호]」(여러 평가내용이면 「N·M」, 번호 0이 있으면 「지표 공통」).
 * 합성 카드·올해 실적 줄 앞에 붙어 어느 과제(사업)의 줄인지 남김
 */
export function ledgerTag(l: Pick<EvLedger, "taskNo" | "evalNos">, itemMode: EvUnit["itemMode"]): string {
  if (itemMode !== "project") return `[${l.taskNo}]`;
  if (!l.evalNos.length || l.evalNos.includes(0)) return `[지표 공통 · ${l.taskNo}]`;
  return `[평가내용 ${l.evalNos.join("·")} · ${l.taskNo}]`;
}

/**
 * 원장 줄 앞 출처 표지(ledgerTag) 읽기 — 평가내용 번호와 표지를 걷은 글(글머리 기호는 지킴). 번호는 사업 방식 「[평가내용 N·M · 과제번호]」만,
 * 「[지표 공통 · 과제번호]」·평가 기준 방식 「[과제번호]」·표지 없는 줄은 null(지표 공통 — 어느 평가내용에도 씀). 표지는 줄 맨 앞(글머리 뒤) 하나만 걷음.
 * 글 정리(section.ts cleanLine)를 거친 줄은 가운뎃점이 ･로 바뀌고 앞뒤 빈칸이 빠져 「[평가내용 1･2･1-가]」가 되므로 둘 다 읽음(마지막 조각이 과제번호).
 * 쓰는 곳: 추진성과 원장 보강(mg-close.ts fillClosingOutcome — 그 평가내용 줄만 고르고 본문에는 표지를 걷음, 2026-11-24 표본 SG-3)
 */
const LEDGER_TAG = /^\[(?:평가내용 ((?:[0-9]+\s*[·･]\s*)+)|지표 공통\s*[·･]\s*)?[^[\]]+\]\s*/;
export function readLedgerTag(line: string): { evalNos: number[] | null; text: string } {
  const lead = LEAD.exec(line)?.[1] ?? "";
  const m = LEDGER_TAG.exec(line.slice(lead.length));
  if (!m) return { evalNos: null, text: line };
  return { evalNos: m[1] ? m[1].split(/[·･]/).map((s) => s.trim()).filter(Boolean).map(Number) : null, text: `${lead}${line.slice(lead.length + m[0].length)}` };
}

/** 글머리 기호(있으면 표지를 그 뒤에 — 글머리 없는 줄은 앞 항목에 이어지는 줄이라는 원장 규칙을 지킴, actuals.ts·mg-close.ts) */
const LEAD = /^(\s*[∙·•\-－–—○◦▪□■◆※*]+\s*)/;

/**
 * 목표·계획·기대 표시(원장 추진성과 정성 칸의 기대 수치 줄 — actuals.ts PLAN_BAR(목표·계획·예상·전망) + 예정·기대).
 * 이 표시가 든 수치 줄은 숫자 근거가 아님(실호출 표본 2026-11-24: 추진성과 칸의 목표와 같은 기대 수치를 초안이 실적처럼 씀) — evLedgerEvidence.
 * 정량 칸은 표시와 관계없이 칸 전체가 기대성과(목표)라 이 낱말로 가르지 않음(사용자 결정 2026-11-24)
 */
export const EV_TARGET_WORDS = /목표|계획|예상|전망|예정|기대/;
const ARROW = /\s*(?:→|->)\s*/;

/**
 * 원장 목표·기대성과 표지(지표 재료 카드 — 계량지표 목표 칸·추진성과 정량 칸 전체·정성 칸 기대 수치 줄 앞에 붙임). AI가 실적과 헷갈리지 않게 지우지 않고 표지로 남김(2026-11-24).
 * 「목표」 낱말이 들어 있어 엔진의 계획 줄 거르기(mg-close.ts isPlanLine)가 이 줄을 성과 재료(추진성과 보강·절 성과 재료)에서 뺌
 */
export const EV_TARGET_MARK = "목표(근거 아님)";
/** 계량지표 예상 칸(’26년 실적(예상)) 표지 — 실적이 아니라 예상이라 숫자 근거가 아님 */
export const EV_EXPECTED_MARK = "예상(근거 아님)";

/** 앞뒤 짝 없는 괄호 걷기(「(’26년 목표 A → ’26년 성과 B)」에서 목표 조각을 뺀 「’26년 성과 B)」 → 「’26년 성과 B」) */
function tidyParens(s: string): string {
  let t = s.trim();
  const open = (x: string) => (x.match(/\(/g) ?? []).length;
  const close = (x: string) => (x.match(/\)/g) ?? []).length;
  if (t.endsWith(")") && close(t) > open(t)) t = t.slice(0, -1).trim();
  if (t.startsWith("(") && open(t) > close(t)) t = t.slice(1).trim();
  return t;
}

/**
 * 추진성과 칸 줄 목록 → 숫자 근거로 쓰는 줄(actual)과 뺀 기대 수치 줄(target — 원문 그대로, 인용 대조에만).
 * 수치가 있고 목표·계획·기대 표시(EV_TARGET_WORDS)가 든 줄만 봄: 「A → B」 조각 중 표시 없는 조각에 수치가 있으면 그 조각만 남기고(글머리는 지킴), 아니면 줄을 뺌.
 * 뺀 줄이 항목 머리(글머리 줄)면 이어지는 줄(글머리 없는 줄 — 그 항목의 덧말)도 뺌. 표·그림 항목과 수치 없는 줄은 그대로
 */
export function splitOutcomeTargets(raw: unknown): { actual: Json[]; target: string[] } {
  const actual: Json[] = [];
  const target: string[] = [];
  let dropping = false;
  for (const x of Array.isArray(raw) ? raw : []) {
    if (typeof x !== "string") {
      actual.push(x);
      dropping = false;
      continue;
    }
    const head = LEAD.test(x);
    if (!head && dropping) {
      if (x.trim()) target.push(x);
      continue;
    }
    dropping = false;
    if (!/\d/.test(x) || !EV_TARGET_WORDS.test(x)) {
      actual.push(x);
      continue;
    }
    target.push(x);
    const lead = LEAD.exec(x)?.[1] ?? "";
    const kept = x.slice(lead.length).split(ARROW).filter((p) => !EV_TARGET_WORDS.test(p));
    if (kept.some((p) => /\d/.test(p))) actual.push(`${lead}${tidyParens(kept.join(" → "))}`);
    else dropping = head;
  }
  return { actual, target };
}

/** 칸 항목(글 · {table} · {image}) → 글(표는 칸 글을 「 | 」로 이음 — 목표 근거 글용, 그림은 빈 글) */
function itemText(x: unknown): string {
  if (typeof x === "string") return x;
  const rows: unknown = (x as Json)?.table?.rows;
  if (!Array.isArray(rows)) return "";
  return rows.map((row: unknown) => (Array.isArray(row) ? row.map((c: Json) => (Array.isArray(c?.lines) ? c.lines.map(itemText).join(" ") : str(c?.text))).join(" | ") : "")).filter((t) => t.trim()).join("\n");
}

/** 칸 줄 목록(글 · {table} · {image}) → 글 줄(빈 줄·그림은 뺌) */
const lineTexts = (raw: unknown): string[] => (Array.isArray(raw) ? raw.map(itemText).filter((t) => t.trim()) : []);

/**
 * 원장 한 장의 숫자 근거 모양(결함 5, 2026-11-24): 계량지표의 목표·예상 칸(target·expected)을 비우고, 추진성과 정량 칸은 칸 전체를 빼고(기대성과 — 사용자 결정 2026-11-24),
 * 정성 칸은 기대 수치 줄(splitOutcomeTargets)을 뺀 사본 + 뺀 글(targets — 목표 근거, 지표 재료 카드에는 표지와 함께 남음).
 * 계획 칸(2026-12-09 사용자 결정 「목표로 옮기기」): 주요사업 [Plan] 조치 및 개선방향(plan.lines)·경영관리 '26년 개선방안(feedback·findings 행의 plan)도 비우고 targets로.
 * '25 지적 칸(주요사업 act.findings·경영관리 findings 행의 finding — 평가위원 지적 글)은 비우고 quotes(인용 대조에만).
 * 실적 근거는 자료 파일과 원장의 실적 칸(전년 실적 prev·월별 실적·Do·Check·자체평가 칸)뿐 — 그 칸은 그대로. 원본은 바꾸지 않음(지표 재료 카드 글은 원본 칸을 씀 — evCardJson)
 */
export function evLedgerEvidence(data: Json): { data: Json; targets: string[]; quotes: string[] } {
  const d: Json = data ?? {};
  const targets: string[] = [];
  const quotes: string[] = [];
  const out: Json = { ...d };
  if (isMgmtCard(d)) {
    for (const key of ["feedback", "findings"] as const) {
      if (!Array.isArray(d[key]?.rows)) continue;
      out[key] = {
        ...d[key],
        rows: d[key].rows.map((r: Json) => {
          if (!r || typeof r !== "object") return r;
          targets.push(...lineTexts(r.plan));
          if (key === "findings") quotes.push(...lineTexts(r.finding));
          return { ...r, plan: [], ...(key === "findings" ? { finding: [] } : {}) };
        }),
      };
    }
  } else {
    if (Array.isArray(d.plan?.lines)) {
      targets.push(...lineTexts(d.plan.lines));
      out.plan = { ...d.plan, lines: [] };
    }
    if (Array.isArray(d.act?.findings)) {
      quotes.push(...lineTexts(d.act.findings));
      out.act = { ...d.act, findings: [] };
    }
  }
  if (Array.isArray(d.kpi?.rows)) {
    out.kpi = {
      ...d.kpi,
      rows: d.kpi.rows.map((k: Json) => {
        const t = [str(k?.target), str(k?.expected)].filter(Boolean);
        if (t.length) targets.push(`${str(k?.nameRaw) || str(k?.name)} ${t.join(" ")}`);
        return k && typeof k === "object" ? { ...k, target: "", expected: "" } : k;
      }),
    };
  }
  if (d.outcome && typeof d.outcome === "object") {
    const quant: unknown[] = Array.isArray(d.outcome.quantitative) ? d.outcome.quantitative : [];
    const l = splitOutcomeTargets(d.outcome.qualitative);
    targets.push(...quant.map(itemText).filter((t) => t.trim()), ...l.target);
    out.outcome = { ...d.outcome, ...(Array.isArray(d.outcome.quantitative) ? { quantitative: [] } : {}), ...(Array.isArray(d.outcome.qualitative) ? { qualitative: l.actual } : {}) };
  }
  return { data: out, targets, quotes };
}

/** 줄 하나에 출처 표지(빈 줄은 그대로) */
export function tagLine(line: string, tag: string): string {
  if (!line.trim()) return line;
  const m = LEAD.exec(line);
  return m ? `${m[1]}${tag} ${line.slice(m[1].length)}` : `${tag} ${line}`;
}

/** 줄 목록(글 · {table} · {image})에 표지 — 글 줄만(표·그림은 그대로 — 표 안 칸 글에는 표지가 없음). 「지적사항 없음」 줄은 뺌(opts.dropNoFinding) */
function tagLines(raw: unknown, tag: string, opts: { dropNoFinding?: boolean } = {}): Json[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((x) => !(opts.dropNoFinding && typeof x === "string" && isNoFindingLine(x)))
    .map((x) => (typeof x === "string" ? tagLine(x, tag) : x));
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const hasLines = (raw: unknown) => Array.isArray(raw) && raw.some((x) => (typeof x === "string" ? x.trim() : x && typeof x === "object"));

/**
 * 엔진 카드 자리의 「지표 재료 카드」 묶음 표지 — 경영관리 카드 양식(lib/cards/mgmt-card.ts isMgmtCard: 묶음 id 경영관리N)으로 읽히게 하는 값.
 * 0번 지표는 없으므로 실제 경영관리 카드와 섞이지 않음. 이 카드는 DB에 저장하지 않고 요청·점검에만 씀
 */
export const EV_CARD_GROUP = "경영관리0";

/**
 * 지표 재료 카드(엔진 card 자리 — 경영관리 카드 양식): 제목 = 지표 이름, 과제번호 칸 = 지표 id, 칸마다 확정 매칭 원장의 줄을 과제 순서대로 합치고 줄 앞에 출처 표지(ledgerTag).
 * 두 트랙 카드 양식을 받음 — 경영관리: 개요·전년 환류·지적 및 개선방안·추진내용·월별 실적·계량지표·추진성과 / 주요사업: 개요·경영평가 지적(→ 지적 행)·자체평가와 조치 및 개선방향(→ 환류 행)·추진내용과 성과점검(→ 추진내용, 점검 낱말 줄은 PDCA 뼈대가 C로)·월별 실적·계량지표·추진성과.
 * 개요 칸 첫 줄은 과제마다 「표지 과제명 · 부서」. 지표정의·평가기준은 넣지 않음(평가 관점 묶음 — 숫자 근거가 아니라서 카드 글에 두면 안 됨). 전략 연계 칸(주요사업)은 PDCA·성과가 아니라 뺌.
 * 원장의 목표·기대성과(계량지표 목표·예상 칸, 추진성과 정량 칸 전체, 정성 칸 기대 수치 줄 — evLedgerEvidence의 targets와 같은 칸)는 지우지 않고 표지(EV_TARGET_MARK·EV_EXPECTED_MARK)를 붙여 남김(2026-11-24 —
 * 1차 수정이 목표 칸을 지워 AI가 「목표」 표지를 잃고 목표값을 전년 대비 성과 열에 실적처럼 썼음). 이 카드 글은 엔진 숫자 대조의 카드 숫자라 목표 자리에 쓴 목표값은 「없는 숫자」가 아니고,
 * 완료형 문장에 쓰면 plan-check.ts ledgerTargetDoneWarnings가 알림. 표지 줄은 「목표」 낱말이 있어 엔진의 성과 재료(mg-close.ts ledgerOutcomeItems)에서 빠짐
 */
export function evCardJson(unit: Pick<EvUnit, "id" | "name" | "itemMode">, ledgers: readonly EvLedger[]): Json {
  const card = {
    group: EV_CARD_GROUP,
    taskNo: unit.id,
    title: unit.name,
    deptText: "",
    overview: { cells: [] as string[] },
    feedback: { headers: { self: "과제 원장 전년 자체평가", plan: "과제 원장 개선방안" }, rows: [] as Json[] },
    findings: { headers: { finding: "과제 원장 경영평가 지적", plan: "과제 원장 개선방안" }, rows: [] as Json[] },
    do: { lines: [] as Json[], monthly: [] as Json[] },
    kpi: { columns: ["name", "unit", "prev", "target", "expected"], headers: { prev: "전년 실적", target: EV_TARGET_MARK, expected: EV_EXPECTED_MARK }, rows: [] as Json[] },
    outcome: { headers: { quantitative: `정량 성과 — 기대성과 ${EV_TARGET_MARK}`, qualitative: "정성 성과" }, quantitative: [] as Json[], qualitative: [] as Json[] },
  };
  for (const l of ledgers) {
    const tag = ledgerTag(l, unit.itemMode);
    const raw: Json = l.data ?? {};
    // 계량지표·추진성과만 숫자 근거 모양을 씀 — 계획·지적 칸(evLedgerEvidence가 비우는 칸)은 원본 글 그대로(모델이 읽는 글 불변)
    const d: Json = evLedgerEvidence(raw).data;
    const marked = `${tag} ${EV_TARGET_MARK}`;
    card.overview.cells.push(`${tag} ${l.title}${l.team ? ` · ${l.team}` : ""}`);
    for (const c of Array.isArray(d.overview?.cells) ? d.overview.cells : []) if (typeof c === "string" && c.trim()) card.overview.cells.push(tagLine(c, tag));
    if (isMgmtCard(d)) {
      for (const r of Array.isArray(raw.feedback?.rows) ? raw.feedback.rows : []) if (hasLines(r?.self) || hasLines(r?.plan)) card.feedback.rows.push({ self: tagLines(r.self, tag), plan: tagLines(r.plan, tag) });
      for (const r of Array.isArray(raw.findings?.rows) ? raw.findings.rows : []) {
        const finding = tagLines(r?.finding, tag, { dropNoFinding: true });
        if (finding.length || hasLines(r?.plan)) card.findings.rows.push({ finding, plan: tagLines(r?.plan, tag) });
      }
      card.do.lines.push(...tagLines(d.do?.lines, tag));
    } else {
      const finding = tagLines(raw.act?.findings, tag, { dropNoFinding: true });
      if (finding.length) card.findings.rows.push({ finding, plan: [] });
      if (hasLines(d.act?.selfAssessment) || hasLines(raw.plan?.lines)) card.feedback.rows.push({ self: tagLines(d.act?.selfAssessment, tag), plan: tagLines(raw.plan?.lines, tag) });
      card.do.lines.push(...tagLines(d.do?.lines, tag), ...tagLines(d.check?.items, tag));
    }
    for (const m of Array.isArray(d.do?.monthly) ? d.do.monthly : []) if (hasLines(m?.items)) card.do.monthly.push({ period: str(m?.period), items: tagLines(m.items, tag) });
    for (const k of Array.isArray(raw.kpi?.rows) ? raw.kpi.rows : []) {
      const name = str(k?.name);
      if (!name || /^[-–—·]+$/.test(name)) continue;
      const mark = (m: string, v: string) => (v ? `${m} ${v}` : "");
      card.kpi.rows.push({ name: `${tag} ${name}`, nameRaw: `${tag} ${str(k?.nameRaw) || name}`, unit: str(k?.unit), prev: str(k?.prev), target: mark(EV_TARGET_MARK, str(k?.target)), expected: mark(EV_EXPECTED_MARK, str(k?.expected)), ...(str(k?.sub) ? { sub: str(k.sub) } : {}) });
    }
    card.outcome.quantitative.push(...tagLines(raw.outcome?.quantitative, marked));
    card.outcome.qualitative.push(...tagLines(d.outcome?.qualitative, tag), ...tagLines(splitOutcomeTargets(raw.outcome?.qualitative).target, marked));
  }
  return card;
}

/**
 * 올해 실적 재료(YearActuals — 요청 「올해 실적 재료」·초안 올해 실적 점검): 확정 매칭 원장마다 yearActuals(경영관리 카드는 넓게 — 경영관리 경로와 같음)를 따로 뽑아
 * 과제 순서대로 합치고 계량지표 이름·월별 줄·성과 줄 앞에 출처 표지. 원장에 올해 값이 없으면 비워 둠(전년·목표로 채우지 않음 — 요청 글이 【확인】 자리표시로 남김).
 * 추진성과 정량 칸은 기대성과(목표 — 2026-11-24 사용자 결정)라 올해 실적 줄로 읽지 않음(칸을 비우고 yearActuals — 계량지표 목표·예상 칸은 「목표」·「예상 칸」 표지로 그대로)
 */
export function evActuals(ledgers: readonly EvLedger[], today: string, itemMode: EvUnit["itemMode"]): YearActuals {
  const out: YearActuals = { today, kpi: [], monthly: [] };
  const outcome: string[] = [];
  let dated = false;
  for (const l of ledgers) {
    const tag = ledgerTag(l, itemMode);
    const data: Json = l.data ?? {};
    const a = yearActuals(data.outcome && typeof data.outcome === "object" ? { ...data, outcome: { ...data.outcome, quantitative: [] } } : data, today, { wide: isMgmtCard(data) });
    out.kpi.push(...a.kpi.map((k) => ({ ...k, name: `${tag} ${k.name}` })));
    out.monthly.push(...a.monthly.map((m) => ({ period: m.period, line: tagLine(m.line, tag) })));
    if (a.outcome) {
      dated = true;
      outcome.push(...a.outcome.map((x) => tagLine(x, tag)));
    }
  }
  // yearActuals와 같은 모양: 작성일이 있을 때만 outcome 칸
  return dated || /^\d{4}-/.test(today) ? { ...out, outcome } : out;
}

/**
 * 편람 항목표 자리(MgItem[] — 구성안 골격 「평가 항목」): 평가내용마다 제목·착안사항(평가기준 줄)·종류 「같음」(신설 규칙 — 대주제 1개·0쪽 — 을 쓰지 않음).
 * 사업 방식은 제목에 사업명을 붙임. 추천·후보 카드·형제 절은 없음(지표 한 건이 초안 한 건)
 */
export function evItems(unit: EvUnit): MgItem[] {
  return unit.evals.map((e) => ({ no: e.no, title: itemTitle(unit, e), short: e.title, kind: "같음", points: [...e.points], cards: [], candidates: [], from2025: null, ref25: null, taken: [] }));
}

/**
 * 전년 보고서 골격 자리(MgPriorSection[]): 평가내용 × 전년 대주제 제목(설정 evals[].themes — 절 표지 없는 대주제 본문, 글은 빈 글).
 * 대주제 제목이 없는 평가내용은 줄이 없음(코드가 표준 제목을 넣지 않음 — 구성안이 평가기준에서 세움). 전년 글이 없어 닫기 관례는 「없음」(mgCloseRule)
 */
export function evPrior(unit: Pick<EvUnit, "id" | "evals">): MgPriorSection[] {
  return unit.evals.flatMap((e) =>
    e.themes
      .map((t) => t.trim())
      .filter(Boolean)
      .map((themeTitle, i): MgPriorSection => ({ key: `${unit.id}/${e.no}/${i + 1}`, evalNo: e.no, evalTitle: e.title, themeNo: i + 1, themeTitle, mark: "", title: "", markers: [], text: "", page: null })),
  );
}

/** 평가내용별 쪽 목표(엔진 engine.volume.items — 쪽이 0보다 큰 평가내용만, 제목은 evItems와 같음) */
export function evItemPages(unit: EvUnit): MgItemPages[] {
  return unit.evals.filter((e) => typeof e.pages === "number" && e.pages > 0).map((e) => ({ no: e.no, title: itemTitle(unit, e), pages: e.pages as number, themes: e.themes.filter((t) => t.trim()).length }));
}

/**
 * 성과 대주제(닫기 관례 — 2026-11-25): 평가내용마다 설정 대주제(evals[].themes) 중 성과를 맡는 대주제(mg-outcomes.ts isOutcomeTheme — 「추진성과」·「주요성과」로 끝나거나 「성과」)가 있으면 그 이름.
 * 그 평가내용은 그 대주제만 성과로 닫음(사업개요·향후계획 등은 닫기 요구·경고 밖). 없는 평가내용은 목록에 없음(지금 규칙)
 */
export function evCloseThemes(unit: Pick<EvUnit, "evals">): MgCloseTheme[] {
  return unit.evals.flatMap((e) => e.themes.map((t) => t.trim()).filter((t) => t && isOutcomeTheme(t)).map((title) => ({ evalNo: e.no, title })));
}

/** 평가내용 하나의 가장 많은 전년 대주제 수(evLimits·evMinShape의 대주제 수 — 없으면 0) */
export function evThemeCount(unit: Pick<EvUnit, "evals">): number {
  return Math.max(0, ...unit.evals.map((e) => e.themes.filter((t) => t.trim()).length));
}

/** 원장 시점 글(요청 「지표 재료」 머리 — 경영관리 mgCardAsOf 자리): 확정 매칭 원장마다 원장 수정 횟수·마지막 수정일 */
export function ledgersAsOf(ledgers: readonly EvLedger[]): string {
  if (!ledgers.length) return "확정 매칭 원장 없음";
  const one = (l: EvLedger) => {
    const rev = Number(l.dataRev ?? 0);
    const d = /^\d\d(\d\d)-(\d\d)-(\d\d)/.exec(String(l.updatedAt ?? ""));
    return `${l.taskNo} 원장 수정 ${rev}회${d ? `(마지막 ’${d[1]}.${Number(d[2])}.${Number(d[3])}.)` : ""}`;
  };
  return `확정 매칭 원장 ${ledgers.length}건 — ${ledgers.map(one).join(" · ")}`;
}

/**
 * 엔진 요청 맥락(MgDraftContext): 지표 id·이름, 마커 없음, 골격(evPrior·evItems), 평가내용 전부, 분량 = 설정 쪽수 그대로(「전년 본문보다 늘리지 않음」을 쓰지 않음 — 계획 §4.7②),
 * 원장 시점, 한 쪽 높이 = 판형 환산(evPageMm — 환산 1이면 열쇠 없음). 평가내용별 쪽은 evItemPages(엔진 engine.volume.items)
 */
export function evContext(input: { unit: EvUnit; ledgers: readonly EvLedger[]; format: PageFormat }): MgDraftContext {
  const { unit } = input;
  const pageMm = evPageMm(input.format);
  const closeThemes = evCloseThemes(unit);
  return {
    unit: unit.id,
    indicator: unit.name,
    taskNo: unit.id,
    markers: [],
    prior: evPrior(unit),
    items: evItems(unit),
    evals: unit.evals.map((e) => e.no),
    pages: unit.pages,
    cardAsOf: ledgersAsOf(input.ledgers),
    ...(pageMm ? { pageMm } : {}),
    ...(closeThemes.length ? { closeThemes } : {}),
  };
}
