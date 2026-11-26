// 과제 매칭 화면의 순수 모델 — 저장된 매칭 행(eval_unit_cards)과 추천 후보를 슬롯(평가내용 번호)별 화면 모양으로 합치고,
// 지표마다 재료 크기(공통 파일 + 지표 파일 + 확정 매칭 원장) 어림을 셉니다. 입출력 없음(화면·시험이 import).
// 추천 계산 자체는 lib/evals/match.ts(결정론) — 여기는 그 결과를 받아 그리기 좋게 묶기만 하고, 글자 유사도로 확정하지 않습니다.

import { INPUT_BUDGET, estimateTokens } from "../../../../lib/ai/budget.ts";
import { compareUnitId } from "../../../../lib/cards/view.ts";
import type { MaterialSize } from "../../../../lib/evals/files.ts";

/** 평가내용 번호 0 = 지표 전체(사업 방식 지표에서는 「슬롯 모두에 쓰는 과제」) */
export const ALL_SLOTS = 0;

export type MatchStatus = "auto" | "confirmed" | "rejected";

/** eval_unit_cards 한 줄(화면이 쓰는 칸) */
export interface StoredMatch {
  cardId: string;
  evalNo: number;
  status: MatchStatus;
  method: "rule" | "human";
  basis: string | null;
  rank: number | null;
}

/** 원장 rpc가 준 과제 한 장(원장 전문은 들고 있지 않음 — 글자 수만) */
export interface LedgerCardInfo {
  id: string;
  /** cards.uid — 과제원장 보기 주소(matchCardHref) */
  uid: string;
  taskNo: string;
  title: string;
  team: string;
  /** 원장 JSON 글자 수(재료 크기 어림용) */
  chars: number;
}

/** 추천 한 건(lib/evals/match.ts 결과를 화면용으로 옮긴 것) */
export interface Recommendation {
  cardId: string;
  evalNo: number;
  rank: number;
  terms: string[];
  basis: string | null;
}

/** 화면의 후보 한 줄. stored = 저장된 행(auto 포함), recommended = 저장 전 추천 */
export interface Candidate {
  cardId: string;
  /** cards.uid — 과제원장 보기 주소 */
  uid: string;
  taskNo: string;
  title: string;
  team: string;
  evalNo: number;
  status: MatchStatus | "recommended";
  /** auto = 회신·규칙으로 들어온 초기 후보(표지로 구분) */
  origin: "stored" | "recommended";
  fromAuto: boolean;
  rank: number | null;
  terms: string[];
  basis: string | null;
  chars: number;
}

export interface SlotView {
  evalNo: number;
  label: string;
  /** 설정에서 사람이 적은 사업명(사업 방식 지표의 슬롯만) */
  projectTitle: string | null;
  /** 사업 방식인데 사업명이 비어 추천을 낼 수 없음 */
  needsTitle: boolean;
  confirmed: Candidate[];
  pending: Candidate[];
  rejected: Candidate[];
}

/** 추천 근거 줄에 보이는 겹친 낱말 수 */
export const TERMS_SHOWN = 4;

/**
 * 근거 줄에 보일 겹친 낱말(점수 기여 큰 순 앞 n개)과 남은 수. 낱말 목록이 있으면 그것을, 없으면(추천에서 빠진 저장 행) 근거 글(why — 「겹친 낱말 n개(가·나 외 m개)」)의 괄호 안 낱말을 씀.
 * 둘 다 없으면 빈 목록(근거 글은 쓰는 쪽이 그대로 보임)
 */
export function shownTerms(c: Pick<Candidate, "terms" | "basis">, n = TERMS_SHOWN): { words: string[]; rest: number } {
  if (c.terms.length) return { words: c.terms.slice(0, n), rest: Math.max(0, c.terms.length - n) };
  const m = /겹친 낱말 (\d+)개\(([^)]*)\)/.exec(c.basis ?? "");
  if (!m) return { words: [], rest: 0 };
  const all = m[2].replace(/\s*외 \d+개$/, "").split("·").map((w) => w.trim()).filter(Boolean);
  const words = all.slice(0, n);
  return { words, rest: Math.max(0, Number(m[1]) - words.length) };
}

/** 후보 정렬: 순위가 있는 것 먼저(작은 수), 같으면 과제번호 → id — 같은 입력이면 같은 순서 */
export function compareCandidates(a: Candidate, b: Candidate): number {
  const ra = a.rank ?? Number.POSITIVE_INFINITY;
  const rb = b.rank ?? Number.POSITIVE_INFINITY;
  return ra - rb || a.taskNo.localeCompare(b.taskNo, "ko", { numeric: true }) || a.cardId.localeCompare(b.cardId);
}

const group = (c: Candidate) => (c.status === "confirmed" ? "confirmed" : c.status === "rejected" ? "rejected" : "pending");

/**
 * 슬롯 하나의 후보를 만든다. 저장된 행이 있으면 그 행이 이기고(확정·제외 상태 유지), 저장 안 된 추천만 「추천」으로 더함.
 * 원장 목록에 없는 과제(보관·삭제)의 저장 행은 건너뜀(재료로 못 쓰므로)
 */
export function candidatesOf(evalNo: number, stored: readonly StoredMatch[], recs: readonly Recommendation[], cards: ReadonlyMap<string, LedgerCardInfo>): Candidate[] {
  const out = new Map<string, Candidate>();
  const recBy = new Map(recs.filter((r) => r.evalNo === evalNo).map((r) => [r.cardId, r]));
  for (const s of stored) {
    if (s.evalNo !== evalNo) continue;
    const card = cards.get(s.cardId);
    if (!card) continue;
    const rec = recBy.get(s.cardId);
    out.set(s.cardId, {
      cardId: s.cardId,
      uid: card.uid,
      taskNo: card.taskNo,
      title: card.title,
      team: card.team,
      evalNo,
      status: s.status,
      origin: "stored",
      fromAuto: s.method === "rule",
      rank: s.rank ?? rec?.rank ?? null,
      terms: rec?.terms ?? [],
      basis: s.basis ?? rec?.basis ?? null,
      chars: card.chars,
    });
  }
  for (const r of recBy.values()) {
    if (out.has(r.cardId)) continue;
    const card = cards.get(r.cardId);
    if (!card) continue;
    out.set(r.cardId, { cardId: r.cardId, uid: card.uid, taskNo: card.taskNo, title: card.title, team: card.team, evalNo, status: "recommended", origin: "recommended", fromAuto: false, rank: r.rank, terms: r.terms, basis: r.basis, chars: card.chars });
  }
  return [...out.values()].sort(compareCandidates);
}

export interface SlotInput {
  itemMode: "criteria" | "project";
  evals: ReadonlyArray<{ no: number; title: string }>;
  /** item_notes에서 읽은 평가내용별 사업명 */
  itemTitles: Readonly<Record<string, string | undefined>>;
}

/**
 * 지표의 슬롯 목록. 평가 기준 방식 지표는 슬롯 하나(지표 전체), 사업 방식 지표는 「모든 슬롯에 쓰는 과제」(0) + 평가내용 슬롯마다.
 * 사업명이 비면 그 슬롯은 추천이 없다(needsTitle) — 확정된 행이 있으면 보이되 새 추천은 안 붙음(호출하는 쪽이 추천을 넣지 않음)
 */
export function buildSlots(unit: SlotInput, stored: readonly StoredMatch[], recs: readonly Recommendation[], cards: ReadonlyMap<string, LedgerCardInfo>): SlotView[] {
  const make = (evalNo: number, label: string, projectTitle: string | null, needsTitle: boolean): SlotView => {
    const list = candidatesOf(evalNo, stored, recs, cards);
    return {
      evalNo,
      label,
      projectTitle,
      needsTitle,
      confirmed: list.filter((c) => group(c) === "confirmed"),
      pending: list.filter((c) => group(c) === "pending"),
      rejected: list.filter((c) => group(c) === "rejected"),
    };
  };
  if (unit.itemMode !== "project") return [make(ALL_SLOTS, "이 지표", null, false)];
  return [
    make(ALL_SLOTS, "모든 평가내용에 쓰는 과제", null, false),
    ...unit.evals.map((e) => {
      const t = (unit.itemTitles[String(e.no)] ?? "").trim();
      return make(e.no, `평가내용 ${e.no} · ${e.title}`, t || null, !t);
    }),
  ];
}

/** 지표의 확정 매칭 과제(중복 없이) — 원장 글자 수 합의 대상 */
export function confirmedCardIds(stored: readonly StoredMatch[]): string[] {
  return [...new Set(stored.filter((s) => s.status === "confirmed").map((s) => s.cardId))];
}

export interface MaterialMeter {
  /** 공통 파일 글자 수 */
  common: number;
  /** 지표 파일 글자 수 */
  unit: number;
  /** 확정 매칭 원장 글자 수 */
  ledgers: number;
  total: number;
  /** 상한(토큰) 대비 비율(0~) */
  ratio: number;
  /** ok = 여유 · near = 80% 이상 · over = 넘음(집필이 멈춤) */
  level: "ok" | "near" | "over";
  /** 아직 안 읽혀 글자 수에 안 든 파일 수 */
  unread: number;
}

/** 재료 크기 어림: 공통 파일 + 지표 파일 + 확정 원장. 요청에는 지침·프롬프트·공통 지식이 더 붙으므로 어림일 뿐(자르지 않음 — 넘으면 요청이 멈춤) */
export function materialMeter(size: MaterialSize, ledgerChars: number): MaterialMeter {
  const total = size.total + ledgerChars;
  const ratio = estimateTokens(total) / INPUT_BUDGET;
  return { common: size.common, unit: size.unit, ledgers: ledgerChars, total, ratio, level: ratio > 1 ? "over" : ratio >= 0.8 ? "near" : "ok", unread: size.unread };
}

/** 원장 JSON 글자 수 */
export function ledgerChars(data: unknown): number {
  try {
    return JSON.stringify(data ?? null).length;
  } catch {
    return 0;
  }
}

/** 「과제 찾아 추가」 검색 대상 한 장 — 원장 JSON은 없이 표시용 칸만(클라이언트로 넘김) */
export interface SearchCard {
  id: string;
  /** cards.uid — 과제원장 보기 주소 */
  uid: string;
  taskNo: string;
  title: string;
  team: string;
  /** 트랙 표지(주요사업·경영관리) */
  track: string;
}

/** 공백 무시·NFC·대소문자 무시로 비교용 글을 만든다 */
const fold = (s: string) => s.normalize("NFC").replace(/\s+/g, "").toLowerCase();

/** 과제번호·과제명·팀(공백·대소문자 무시, 과제번호 일부 포함)으로 거른다. 빈 검색어는 빈 결과. 과제번호 숫자 순, 상한 넘는 건수는 more */
export function searchCards(cards: readonly SearchCard[], q: string, limit: number): { rows: SearchCard[]; more: number } {
  const needle = fold(q);
  if (!needle) return { rows: [], more: 0 };
  const hit = cards.filter((c) => fold(`${c.taskNo} ${c.title} ${c.team}`).includes(needle) || fold(c.taskNo).includes(needle));
  hit.sort((a, b) => compareUnitId(a.taskNo, b.taskNo) || a.id.localeCompare(b.id));
  return { rows: hit.slice(0, limit), more: Math.max(0, hit.length - limit) };
}

/** cards.uid 꼴(uuid) — 주소의 card 값이 이 꼴일 때만 과제원장을 읽음 */
export const isCardUid = (s: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/**
 * 과제 매칭 옆 창에서 그 과제원장을 왼쪽에 펼친 주소: 기준 주소(card 없는 매칭 창 주소 — 작업대 /evals/<지표>?match=1 · 목록 /evals?match=<지표>)에
 * card=<uid>만 넣고 뺌(다른 쿼리·from은 그대로). 과제원장은 원본 배치 그대로 읽기 전용이고 보기에만 씀 — AI 재료는 예전처럼 확정 매칭의 원장 JSON뿐
 * (docs/design/evals.md §2 금기 4). uid를 빼면(null) 매칭 목록만
 */
export function matchCardHref(base: string, uid: string | null): string {
  const [path, query = ""] = base.split("?");
  const p = new URLSearchParams(query);
  if (uid) p.set("card", uid);
  else p.delete("card");
  const q = p.toString();
  return q ? `${path}?${q}` : path;
}
