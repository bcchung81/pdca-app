// 평가구분 지표 ↔ 과제 원장 매칭 추천(결정론, 순수) — 지표 글(이름·지표정의·평가내용 문구·사업명)과 두 트랙 원장 글의 낱말 겹침으로 순위를 매김.
// 추천일 뿐 확정하지 않음: 확정·제외는 평가담당이 「과제 매칭」 탭에서 함(eval_unit_cards — status confirmed·rejected, method human). 글자 유사도로 확정하지 않습니다.
// 사업 방식 지표(itemMode project — 평가내용 하나가 사업 한 건)는 평가내용 슬롯마다 따로 추천하고, 사업명이 빈 슬롯은 평가내용 제목·착안사항·지표 이름·정의로 추천함
// (2026-12-07 — 예전엔 후보 0. 추천일 뿐 사업을 고르지 않음: 확정은 사람 — 계획 §4.3, 결정 Q4).
// 원장은 rpc eval_card_ledgers(평가담당·관리자 — 두 트랙 활성 과제의 원장 JSON)로 읽은 행을 그대로 받습니다. 카드 전용 자료·경평 초안은 보지 않음(금기 4).

import { cardOutline } from "../ai/writer.ts";
import type { UnitSettingsView } from "./settings.ts";

/** rpc eval_card_ledgers 한 줄(반환 열 그대로 — supabase/migrations/20261123130000_eval_card_ledgers.sql) */
export interface EvalLedgerRow {
  /** cards.id(과제 id — eval_unit_cards.card_id) */
  id: string;
  /** cards.uid */
  uid: string;
  task_no: string;
  title: string;
  team_name: string | null;
  eval_unit_id: string;
  /** 원장 JSON(두 트랙 카드 양식) */
  data: unknown;
  data_rev: number | null;
  updated_at: string | null;
}

/** 추천에 쓰는 지표 설정(설정 화면 모양 그대로 — lib/evals/settings.ts toUnitView) */
export type MatchUnit = Pick<UnitSettingsView, "name" | "definition" | "evals" | "itemMode" | "itemNotes">;

/** 후보 상한(슬롯마다) */
export const MATCH_TOP = 10;
/** 근거 한 줄에 보이는 겹친 낱말 수 */
export const MATCH_WORDS_SHOWN = 6;

export interface MatchCandidate {
  /** cards.id */
  id: string;
  uid: string;
  taskNo: string;
  title: string;
  team: string | null;
  /** 1부터 */
  rank: number;
  /** 겹침 점수(소수 셋째 자리 — 같은 입력이면 같은 값) */
  score: number;
  /** 겹친 낱말(점수 기여 큰 순) */
  words: string[];
  /** 근거 한 줄 */
  why: string;
}

export interface MatchSlot {
  /** 0 = 지표 전체(평가 기준 방식), 1~ = 평가내용 번호(사업 방식) */
  evalNo: number;
  /** 평가 기준 방식은 지표 이름, 사업 방식은 평가내용 제목 */
  title: string;
  /** 사업 방식: 평가담당이 적은 사업명(item_notes) — 비면 null(평가내용 제목으로 추천). 평가 기준 방식은 null */
  business: string | null;
  candidates: MatchCandidate[];
}

/** 낱말 끝 조사(셋 이상 글자 낱말에서만 뗌 — 「동반성장을」 → 「동반성장」) */
const JOSA = /(에서|으로|을|를|이|가|은|는|의|에|로|와|과|도)$/;

/** 글 → 낱말(한글·영문·숫자 두 글자 이상, 끝 조사 뗌, 나온 순·중복 없음) */
export function matchWords(text: string): string[] {
  const out = new Set<string>();
  for (const raw of String(text ?? "").split(/[^가-힣A-Za-z0-9]+/)) {
    const w = raw.length >= 3 ? raw.replace(JOSA, "") : raw;
    if (w.length >= 2 && !/^\d+$/.test(w)) out.add(w);
  }
  return [...out];
}

/** 원장 글(칸 경로를 뗀 칸 글 — 주요사업·경영관리 카드 양식 모두 cardOutline이 풂) */
const ledgerText = (row: EvalLedgerRow) =>
  cardOutline((row.data ?? {}) as Record<string, unknown>)
    .split("\n")
    .map((l) => l.replace(/^[^|]*\|\s/, ""))
    .join("\n");

/**
 * 뜻을 가르지 않는 기능어 — 지표정의·원장 어디에나 나와 겹쳐도 같은 주제라는 근거가 못 됨.
 * 「등에」처럼 두 글자라 조사 떼기(셋 이상 글자만)에 안 걸리는 꼴을 함께 둠. 내용어(체계·수립·성과 등)는 여기 두지 않고 아래 흔한 낱말 비율로 걸러냄.
 */
export const MATCH_STOPWORDS: ReadonlySet<string> = new Set([
  "등", "등에", "등을", "등이", "등의", "등과", "등은", "경우", "포함", "고려", "여부", "위한", "위해", "통한", "통해", "대한", "대해", "관련", "따른", "따라", "대비", "해당", "기타", "각각", "이상", "이하", "및",
]);

/** 원장 이 비율보다 많이 나오는 낱말은 점수에서 뺌(일반 낱말 — 실측: 103장 중 25% 넘게 나오는 낱말은 거의 일반어). 원장이 적으면 아래 하한으로 */
export const MATCH_COMMON_RATIO = 0.25;
/** 흔한 낱말로 보는 최소 원장 수(원장이 몇 장 안 될 때 비율만으로 다 빠지지 않게) */
const COMMON_MIN_DOCS = 2;

/** 질의 낱말 → 무게(여러 곳에서 나오면 큰 값, 기능어와 배점 조각(「3.0점」→「0점」)은 뺌) */
function queryWeights(parts: Array<[text: string, weight: number]>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [text, weight] of parts) for (const w of matchWords(text)) if (!MATCH_STOPWORDS.has(w) && !/^\d+점$/.test(w)) out.set(w, Math.max(out.get(w) ?? 0, weight));
  return out;
}

/** 긴 원장 보정(BM25식 길이 정규화) — 원장 낱말 수가 평균의 몇 배인지로 점수를 나눔(b = 0.75) */
const LENGTH_B = 0.75;

/** 무게: 사업명 3 · 지표 이름 2 · 평가내용 제목·착안사항·지표정의 1(사업명이 빈 사업 방식 슬롯은 평가내용 제목이 2). 원장 과제명에 있으면 2배 */
const W = { business: 3, name: 2, text: 1, title: 2 } as const;

function rank(query: Map<string, number>, docs: Array<{ row: EvalLedgerRow; text: string; title: string }>, top: number): MatchCandidate[] {
  const n = docs.length;
  const lens = docs.map((d) => matchWords(`${d.title} ${d.text}`).length);
  const avgLen = lens.reduce((a, b) => a + b, 0) / (n || 1) || 1;
  const commonCut = Math.max(COMMON_MIN_DOCS, n * MATCH_COMMON_RATIO);
  const df = new Map<string, number>();
  for (const w of query.keys()) df.set(w, docs.filter((d) => d.text.includes(w) || d.title.includes(w)).length);
  const scored = docs
    .map((d, di) => {
      const hits: Array<{ w: string; s: number; inTitle: boolean }> = [];
      for (const [w, weight] of query) {
        const inTitle = d.title.includes(w);
        if (!inTitle && !d.text.includes(w)) continue;
        if ((df.get(w) ?? 0) > commonCut) continue; // 일반 낱말
        // 흔한 낱말(여러 원장에 다 있음)은 작게 — 매끈한 역문서빈도 ln(1 + N/df)
        const idf = Math.log(1 + n / (df.get(w) || 1));
        hits.push({ w, s: weight * idf * (inTitle ? W.title : 1), inTitle });
      }
      hits.sort((a, b) => b.s - a.s || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0));
      // 모든 원장에 다 있는 낱말만 겹치면 후보가 아님(원장이 둘 이상일 때) — 가려 주는 낱말이 하나는 있어야 함(흔한 낱말은 위에서 이미 뺌)
      const telling = n <= 1 || hits.some((h) => (df.get(h.w) ?? 0) < n);
      const norm = 1 - LENGTH_B + (LENGTH_B * lens[di]) / avgLen;
      const score = telling ? Math.round((hits.reduce((a, h) => a + h.s, 0) / norm) * 1000) / 1000 : 0;
      return { d, hits, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.d.row.id < b.d.row.id ? -1 : a.d.row.id > b.d.row.id ? 1 : 0))
    .slice(0, top);
  return scored.map((x, i) => {
    const words = x.hits.map((h) => h.w);
    const shown = words.slice(0, MATCH_WORDS_SHOWN);
    const inTitle = x.hits.filter((h) => h.inTitle).length;
    const more = words.length > shown.length ? ` 외 ${words.length - shown.length}개` : "";
    return {
      id: x.d.row.id,
      uid: x.d.row.uid,
      taskNo: x.d.row.task_no,
      title: x.d.row.title,
      team: x.d.row.team_name,
      rank: i + 1,
      score: x.score,
      words,
      why: `겹친 낱말 ${words.length}개(${shown.join("·")}${more})${inTitle ? ` — 과제명에 ${inTitle}개` : ""}`,
    };
  });
}

/**
 * 추천(결정론 — 같은 입력이면 같은 순서): 점수 큰 순, 같으면 과제 id 순, 슬롯마다 top(기본 MATCH_TOP)개까지. 모든 원장에 있는 낱말만 겹친 원장은 빠짐.
 * 평가 기준 방식: 슬롯 하나(번호 0 — 지표 이름·지표정의·모든 평가내용 제목·착안사항).
 * 사업 방식: 평가내용마다 슬롯(사업명·그 평가내용 제목·착안사항·지표 이름·지표정의). 사업명이 빈 슬롯은 평가내용 제목을 주 낱말(무게 2)로 같은 셈 — business null로 표지.
 * 「모든 사업에 쓰는 과제」(번호 0)는 추천하지 않음(사람이 고름)
 */
export function recommendCards(input: { unit: MatchUnit; ledgers: readonly EvalLedgerRow[]; top?: number }): MatchSlot[] {
  const { unit } = input;
  const top = input.top ?? MATCH_TOP;
  const docs = input.ledgers.map((row) => ({ row, text: ledgerText(row), title: String(row.title ?? "") }));
  if (unit.itemMode !== "project") {
    const q = queryWeights([[unit.name, W.name], [unit.definition, W.text], ...unit.evals.flatMap((e): Array<[string, number]> => [[e.title, W.text], ...e.points.map((p): [string, number] => [p, W.text])])]);
    return [{ evalNo: 0, title: unit.name, business: null, candidates: rank(q, docs, top) }];
  }
  return unit.evals.map((e) => {
    const business = unit.itemNotes[String(e.no)]?.title?.trim() || null;
    const head: Array<[string, number]> = business ? [[business, W.business], [e.title, W.text]] : [[e.title, W.name]];
    const q = queryWeights([...head, ...e.points.map((p): [string, number] => [p, W.text]), [unit.name, W.text], [unit.definition, W.text]]);
    return { evalNo: e.no, title: e.title, business, candidates: rank(q, docs, top) };
  });
}
