// 평가구분 지표 초안의 결정론 점검 두 가지(순수, 참고 등급 — lib/reports/warning-levels.ts). 글을 바꾸지 않고 알리기만 함.
// ① 계획 수치 완료형(결정 Q9, 계획 §4.4): 계획 평가 지표(planSubject)에서 목표 근거(planKnown)에만 있는 숫자가 완료형으로 끝나는 문장에 나옴 — 목표를 달성한 실적처럼 씀.
//    원장 목표(2026-11-24 사용자 결정): 모든 평가구분 지표에서 원장 목표 근거(ledgerTargets — 계량지표 목표·예상 칸·추진성과 정량 칸 전체, 2026-12-09부터 계획 칸 포함)에만 있는 숫자도 같은 앞머리로 알림(ledgerTargetDoneWarnings).
//    완료형 낱말은 경영관리 「제목 완료형」 점검의 것을 그대로(lib/reports/mg-consistency.ts doneClaims).
//    계획서 안의 지난 실적(전년·’25 실적·추진 경과·의견 수렴 결과 줄)은 「계획 목표」로 보지 않음(planTargetText — 2026-11-24 실호출 표본 오탐: 계획서 「수렴 방법」 칸의 간담회 참여 기업 수).
// ② 다른 사업의 숫자(계획 §4.3): 사업 방식 지표(평가내용 = 사업 한 건)에서 어떤 절의 숫자가 그 평가내용 묶음 재료에는 없고 다른 평가내용 묶음 재료에만 있음.
//    숫자 근거는 지표 한 목록이라(knownNumbers 하나) 다른 사업 숫자를 써도 「없는 숫자」가 아니어서 따로 봄.

import { inspectionCardText } from "../ai/inspect.ts";
import type { LooseJson } from "../loose-json.ts";
import { PLAN_BAR, stripNeeds } from "../reports/actuals.ts";
import { blockNumberTexts } from "../reports/blocks.ts";
import { doneClaims } from "../reports/mg-consistency.ts";
import { mgSpecText } from "../reports/mg-draft.ts";
import { type ReportSectionSpec, knownNumbers, numberTokens, styleTail } from "../reports/section.ts";
import { EVAL_YEAR } from "./kinds.ts";
import type { EvFile, EvKnown } from "./known.ts";
import type { EvLedger, EvUnit } from "./unit-card.ts";

/** 경고 하나에 보이는 곳 수 */
const SHOWN = 3;

const key = (t: string) => t.replace(/,/g, "").replace(/\s+/g, "").replace(/퍼센트/, "%");
/** 숫자 모음(knownNumbers와 같은 정규화 — 끝 %·배를 뗀 꼴도 넣음) */
function numbersOf(text: string): Set<string> {
  const s = new Set<string>();
  for (const t of numberTokens(text, { dates: true })) {
    s.add(key(t));
    s.add(key(t).replace(/(%|배)$/, ""));
  }
  return s;
}
const has = (s: Set<string>, t: string) => s.has(key(t)) || s.has(key(t).replace(/(%|배)$/, ""));

/** 완료형 끝말 뒤에 붙는 꼬리(「달성함」·「완료하였음」 → 「달성」·「완료」) */
const DONE_TAIL = /(하였습니다|했습니다|되었습니다|됐습니다|하였음|했음|되었음|됐음|하였다|했다|되었다|됐다|됨|함)$/;

/** 문장이 완료형으로 끝나는가: 끝 괄호 덧말·마침표를 걷고(styleTail) 꼬리를 뗀 마지막 낱말이 완료 끝말(doneClaims) */
export function endsDone(sentence: string): boolean {
  const tail = styleTail(sentence).replace(DONE_TAIL, "").trim();
  const last = tail.split(/\s+/).pop() ?? "";
  return Boolean(last) && doneClaims(last).length > 0;
}

/** 숫자 바로 앞(8자)이나 뒤(6자)에 목표·계획·예상·전망이 붙었나(목표로 밝힌 숫자 — 완료형이어도 계획 인용) */
function planNear(sentence: string, tok: string): boolean {
  const at = sentence.indexOf(tok);
  if (at < 0) return false;
  return PLAN_BAR.test(sentence.slice(Math.max(0, at - 8), at)) || PLAN_BAR.test(sentence.slice(at + tok.length, at + tok.length + 6));
}

/** 계획서 안 지난 실적 문맥 낱말(결정론 — 조각에 이 낱말이 있고 올해·목표 표시가 없으면 그 조각의 숫자는 계획 목표가 아님) */
export const PLAN_PAST_WORDS: readonly string[] = ["전년", "작년", "지난해", "실적", "추진 경과", "추진경과", "결과", "수렴 방법"];
/** 올해·목표 표시(같은 조각에 있으면 지난 실적 낱말이 있어도 계획 쪽 — 「’25년 83건 → ’26년 92건(전년 대비 …)」의 뒤 조각) */
const PLAN_NOW_WORDS = /목표|계획|예정|예상|전망/;
/** 연도 표기(’25·‘24·2025년 — 두 자리로 견줌) */
const YEAR_MARK = /[’'‘`]\s?(\d{2})(?!\d)|20(\d{2})\s*년/g;
/** 비교 기준 표시(「’25년 대비 30% 증가」·「전년 대비」 — 지난 시점이 기준일 뿐 숫자는 올해 목표라 문맥 판정에서 걷음) */
const BASELINE = /(?:[’'‘`]\s?\d{2}\s*년?도?|20\d{2}\s*년도?|전년도?|작년|지난해)\s*대비/g;
/** 칸 머리 기호(표 칸 안 「◦ 수렴 방법」처럼 아래 줄들의 문맥을 정하는 줄) */
const CELL_HEAD = /^\s*[□■◦○ㅇ∎◆⬥]/;

type PlanCtx = "past" | "now" | null;

/** 조각 하나의 문맥(비교 기준 표시는 걷고 봄): 올해 이후 연도·목표 표시 → now, 지난 연도·지난 실적 낱말 → past, 둘 다 없으면 null(앞 문맥을 이음) */
function ctxOf(raw: string): PlanCtx {
  const s = raw.replace(BASELINE, " ");
  const years = [...s.matchAll(YEAR_MARK)].map((m) => Number(m[1] ?? m[2]));
  const yy = EVAL_YEAR % 100;
  if (years.some((y) => y >= yy) || PLAN_NOW_WORDS.test(s)) return "now";
  if (years.some((y) => y < yy) || PLAN_PAST_WORDS.some((w) => s.includes(w))) return "past";
  return null;
}

/**
 * 계획 파일 글에서 계획 목표로 보는 글(지난 실적 조각을 뺀 글 — 숫자 모음용). 줄 → 표 칸(HTML td·th, 마크다운 |) → 칸 안 줄(<br>) → 「A → B」 조각으로 나눠
 * 조각마다 문맥(ctxOf)을 정함: 제 문맥이 없으면 앞 조각, 칸 안 첫 조각이면 그 칸의 머리 줄(CELL_HEAD) 문맥을 이음. past 조각만 뺌(나머지는 지금처럼 계획 목표)
 */
export function planTargetText(text: string): string {
  const kept: string[] = [];
  for (const line of String(text ?? "").split("\n")) {
    for (const cell of line.split(/<\/?(?:table|tr|td|th)\b[^>]*>|\|/)) {
      let head: PlanCtx = null;
      for (const seg of cell.split(/<br\s*\/?>/)) {
        const own = ctxOf(seg);
        if (CELL_HEAD.test(seg)) head = own;
        let prev: PlanCtx = head;
        for (const piece of seg.split(/→|->/)) {
          const c = ctxOf(piece) ?? prev;
          prev = c;
          if (c !== "past") kept.push(piece);
        }
      }
    }
  }
  return kept.join("\n");
}

const clip = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * 완료형 문장 속 목표 숫자(①의 본체 — 계획 파일·원장 목표 공용): 초안 글(절 제목 포함, 【확인】 자리표시는 걷음)의 문장 중 완료형으로 끝나고,
 * 목표 숫자 모음(target)에는 있지만 실적 숫자 모음(actual)에는 없는 숫자가 목표·계획 표시 없이 든 문장. 경고 앞머리 줄(곳 3개까지) 또는 빈 목록
 */
function doneWithTargets(spec: ReportSectionSpec, target: Set<string>, actual: Set<string>, tail: string): string[] {
  const hits: Array<{ s: string; figs: string[] }> = [];
  for (const line of stripNeeds(mgSpecText(spec, true)).split("\n")) {
    for (const s of line.split(/(?<=[.!?])\s+/)) {
      if (!s.trim() || !endsDone(s)) continue;
      const figs = [...new Set(numberTokens(s).filter((t) => has(target, t) && !has(actual, t) && !planNear(s, t)))];
      if (figs.length) hits.push({ s: s.trim(), figs });
    }
  }
  if (!hits.length) return [];
  const shown = hits.slice(0, SHOWN).map((h) => `「${clip(h.s)}」(${h.figs.join("·")})`);
  const more = hits.length > SHOWN ? ` 외 ${hits.length - SHOWN}곳` : "";
  return [`계획 수치 완료형: ${shown.join(" / ")}${more} — ${tail}`];
}

/**
 * ① 계획 수치 완료형: 완료형 문장에 목표 근거(planKnown — 지난 실적 조각을 뺀 planTargetText)에는 있지만 실적 근거(지표 재료 카드 + known)에는 없는 숫자(doneWithTargets).
 * planKnown이 비면(계획 평가 지표가 아님) 빈 목록. 경고는 한 줄(곳 3개까지)
 */
export function planDoneWarnings(spec: ReportSectionSpec, card: LooseJson, k: EvKnown): string[] {
  if (!k.planKnown.trim()) return [];
  return doneWithTargets(spec, numbersOf(planTargetText(k.planKnown)), knownNumbers(card, k.known), "계획(목표)에만 있는 숫자를 완료형 문장에 썼습니다 — 실적 근거가 없으면 「…을 목표로 설정」처럼 계획으로 씁니다");
}

/**
 * ① 원장 목표 완료형(모든 평가구분 지표 — 2026-11-24 사용자 결정): 완료형 문장에 원장 목표 근거(ledgerTargets — 계량지표 목표·예상 칸·추진성과 정량 칸 전체·정성 칸 기대 수치 줄·계획(개선방안) 칸)에는 있지만
 * 실적 근거(known — 근거 파일·원장 실적 칸·실사 답변)에는 없는 숫자. 지표 재료 카드는 목표 표지 줄을 담아 실적 모음에 넣지 않음. 원장 목표가 없으면 빈 목록
 */
export function ledgerTargetDoneWarnings(spec: ReportSectionSpec, k: Pick<EvKnown, "known" | "ledgerTargets">): string[] {
  if (!k.ledgerTargets.trim()) return [];
  return doneWithTargets(spec, numbersOf(k.ledgerTargets), knownNumbers({}, k.known), "과제 원장 추진성과(기대성과)·계량지표 목표·계획(개선방안) 칸에만 있는 숫자를 완료형 문장에 썼습니다 — 실적 자료(실적 파일·원장 월별 실적)에 없으면 「…을 목표로 설정」처럼 목표로 씁니다");
}

/** 평가내용 묶음별 재료 글(사업 방식): 지표 파일(그 평가내용 번호) + 그 평가내용에 확정한 원장 글. 0 = 지표 공통(번호 0 파일·원장 + 평가구분 공통 파일) */
export function evItemTexts(files: readonly EvFile[], ledgers: readonly EvLedger[]): Map<number, string> {
  const out = new Map<number, string[]>();
  const add = (no: number, t: string) => out.set(no, [...(out.get(no) ?? []), t]);
  for (const f of files) add(f.unitId === null ? 0 : (f.evalNo ?? 0), f.text);
  for (const l of ledgers) {
    const text = inspectionCardText(l.data ?? {});
    if (!l.evalNos.length || l.evalNos.includes(0)) add(0, text);
    else for (const no of l.evalNos) add(no, text);
  }
  return new Map([...out].map(([no, ts]) => [no, ts.join("\n")]));
}

/**
 * ② 다른 사업의 숫자: 사업 방식 지표만. 평가내용 N(≥1) 절마다 절 글(제목·블록)의 숫자 중 그 평가내용 묶음 재료에도 지표 공통 재료에도 없고 다른 평가내용 묶음 재료에만 있는 것.
 * 어느 묶음에도 없는 숫자는 「없는 숫자」가 따로 잡으므로 여기서는 안 셈. 경고는 한 줄(절 3개까지)
 */
export function otherItemNumberWarnings(spec: ReportSectionSpec, unit: Pick<EvUnit, "itemMode">, files: readonly EvFile[], ledgers: readonly EvLedger[]): string[] {
  if (unit.itemMode !== "project" || !spec.mg) return [];
  const texts = evItemTexts(files, ledgers);
  const sets = new Map([...texts].map(([no, t]) => [no, numbersOf(t)]));
  const shared = sets.get(0) ?? new Set<string>();
  const blocks = spec.blocks ?? [];
  const hits: string[] = [];
  for (const p of spec.mg.parts) {
    if (p.evalNo < 1) continue;
    const own = sets.get(p.evalNo) ?? new Set<string>();
    const text = stripNeeds([p.themeTitle, p.title, ...blocks.flatMap((b, i) => (spec.mg!.at[i] === p.key ? blockNumberTexts(b) : []))].join("\n"));
    const found = new Map<string, number[]>();
    for (const t of numberTokens(text)) {
      if (has(own, t) || has(shared, t) || found.has(key(t))) continue;
      const others = [...sets].filter(([no, s]) => no >= 1 && no !== p.evalNo && has(s, t)).map(([no]) => no);
      if (others.length) found.set(key(t), others);
    }
    if (!found.size) continue;
    const label = p.mark ? `${p.mark}. ${p.title}` : p.themeTitle;
    const where = [...new Set([...found.values()].flat())].sort((a, b) => a - b).join("·");
    hits.push(`평가내용 ${p.evalNo} 「${clip(label, 24)}」의 ${[...found.keys()].join("·")}(평가내용 ${where} 묶음에만 있음)`);
  }
  if (!hits.length) return [];
  const more = hits.length > SHOWN ? ` 외 ${hits.length - SHOWN}절` : "";
  return [`다른 사업의 숫자: ${hits.slice(0, SHOWN).join(" / ")}${more} — 그 평가내용(사업) 재료에는 없는 숫자입니다 — 다른 사업의 실적을 옮겨 쓰지 않았는지 확인해 주세요`];
}
