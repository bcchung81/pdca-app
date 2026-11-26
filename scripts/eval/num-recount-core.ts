// 숫자 근거 다시 세기 S1 순수 부분 — 2026-11-26 맥락 전달 방식 개선 XMEAS(보고만 — 앱 규칙은 바꾸지 않음).
// 근거 정의 셋을 같은 초안 글에 대어 「없는 숫자」가 어떻게 바뀌는지 셈:
//  D0 = 지금 규칙(lib/reports/section.ts knownNumbers — 카드 + 근거 글 전체의 숫자 열쇠, 단위 % ·배는 떼고도 인정)
//  D1 = 근거 조각 중 빼기 표시(drop)한 것을 뺀 D0(어느 조각을 뺄지는 실행기가 정함 — 자동 연결 조각·지표 공용 글 중 고르지 않은 평가내용 절)
//  D2 = D1 + 조건: 초안 숫자의 단위(%·배 또는 바로 뒤 단위 글자 첫 자)가 근거 쪽과 같고, 초안 그 줄과 근거 그 줄이 낱말(한글 두 글자 머리) 하나 이상을 나눔.
//       카드 글의 숫자는 조건 없이 인정(카드가 곧 이 과제), 초안 숫자에 단위가 없으면 단위 조건은 통과
// 계산값 인정(lib/reports/number-calc.ts calcExplained — 한 줄의 아는 숫자 두 개의 합·차·비율)은 세 정의 모두 같은 함수에 그 정의의 isKnown을 넘김.
import { calcExplained } from "../../lib/reports/number-calc.ts";
import { numberTokens } from "../../lib/reports/section.ts";

export interface Segment {
  label: string;
  kind: string;
  text: string;
  /** D1·D2에서 뺌 */
  drop?: boolean;
}
export interface Occurrence {
  seg: number;
  unit: string;
  words: Set<string>;
  line: string;
}
export interface UnknownHit {
  tok: string;
  line: string;
}

export const numKey = (t: string) => t.replace(/,/g, "").replace(/\s+/g, "").replace(/퍼센트/, "%");
const base = (k: string) => k.replace(/(%|배)$/, "");

/** 근거 글의 숫자 열쇠(앱 addKnownNumbers와 같음 — 날짜 포함, 단위 뗀 것도) */
export function keySet(text: string, into = new Set<string>()): Set<string> {
  for (const t of numberTokens(text, { dates: true })) {
    into.add(numKey(t));
    into.add(base(numKey(t)));
  }
  return into;
}

/** 숫자 조각 바로 뒤 단위 글자의 첫 자(빈칸 하나까지 건넘, 한글·영문·% — 없으면 빈 글) */
export function unitAt(line: string, end: number): string {
  const m = /^ ?([가-힣A-Za-z%])/.exec(line.slice(end));
  return m ? m[1] : "";
}

/** 줄의 낱말 머리(한글 두 글자 이상 묶음의 앞 두 글자 — 조사가 붙어도 같게) */
export function lineWords(line: string): Set<string> {
  return new Set([...line.matchAll(/[가-힣]{2,}/g)].map((m) => m[0].slice(0, 2)));
}

/** 줄 안 숫자 조각과 그 끝 위치(앞에서부터 차례로 찾음) */
function tokensAt(line: string, dates: boolean): Array<{ tok: string; end: number }> {
  const out: Array<{ tok: string; end: number }> = [];
  let from = 0;
  for (const tok of numberTokens(line, { dates })) {
    const i = line.indexOf(tok, from);
    const at = i >= 0 ? i : line.indexOf(tok);
    out.push({ tok, end: at >= 0 ? at + tok.length : line.length });
    if (i >= 0) from = i + tok.length;
  }
  return out;
}

/** 근거 조각의 숫자가 나온 자리(열쇠 → 자리들). 열쇠는 단위 붙은 것 그대로(%·배 구분) */
export function occurrences(segs: readonly Segment[]): Map<string, Occurrence[]> {
  const idx = new Map<string, Occurrence[]>();
  segs.forEach((s, seg) => {
    if (s.drop) return;
    for (const line of s.text.split("\n")) {
      const words = lineWords(line);
      for (const { tok, end } of tokensAt(line, true)) {
        const k = numKey(tok);
        const o = { seg, unit: /(%|배)$/.test(k) ? k.slice(-1) : unitAt(line, end), words, line };
        idx.set(k, [...(idx.get(k) ?? []), o]);
      }
    }
  });
  return idx;
}

/** 앱 unknownNumbersIn과 같은 셈 — isKnown이 줄을 함께 받음. 중복 없이 처음 나온 줄과 함께 */
export function unknownIn(text: string, isKnown: (tok: string, line: string) => boolean): UnknownHit[] {
  const out = new Map<string, UnknownHit>();
  for (const line of text.split("\n")) {
    const bad = numberTokens(line).filter((t) => !isKnown(t, line));
    if (!bad.length) continue;
    const explained = calcExplained(line, bad, (t) => isKnown(t, line));
    for (const t of bad) if (!explained.has(numKey(t)) && !out.has(t)) out.set(t, { tok: t, line });
  }
  return [...out.values()];
}

/** D0·D1 판정(열쇠 모음 — 단위 뗀 것도 인정) */
export const setJudge = (keys: ReadonlySet<string>) => (t: string) => keys.has(numKey(t)) || keys.has(base(numKey(t)));

/** D2 판정: 카드 열쇠는 조건 없이, 근거 자리는 단위·같은 줄 낱말 조건 */
export function contextJudge(card: ReadonlySet<string>, idx: Map<string, Occurrence[]>): (t: string, line: string) => boolean {
  return (t, line) => {
    if (setJudge(card)(t)) return true;
    const k = numKey(t);
    const suffix = /(%|배)$/.test(k);
    const at = line.indexOf(t);
    const unit = suffix ? k.slice(-1) : at >= 0 ? unitAt(line, at + t.length) : "";
    const words = lineWords(line);
    // %·배가 붙은 초안 숫자는 같은 단위가 붙은 근거 자리만, 안 붙은 것은 같은 열쇠 자리(뒤 단위 글자 비교)
    const occ = idx.get(k) ?? [];
    return occ.some((o) => (unit === "" || o.unit === unit) && [...words].some((w) => o.words.has(w)));
  };
}

/** 두 자리 정수(10~99) 중 열쇠 모음에 든 비율 — 임의의 두 자리 수가 통과할 확률(Fable 지표) */
export function twoDigitPass(keys: ReadonlySet<string>): number {
  let n = 0;
  for (let i = 10; i <= 99; i++) if (keys.has(String(i))) n++;
  return Math.round((n / 90) * 1000) / 1000;
}

/** 그 숫자가 나온 근거 조각(라벨·종류·줄) — 표본의 「D0에서 근거였던 출처」 */
export function sourcesOf(segs: readonly Segment[], tok: string, max = 3): Array<{ label: string; kind: string; line: string }> {
  const k = numKey(tok);
  const want = new Set([k, base(k)]);
  const out: Array<{ label: string; kind: string; line: string }> = [];
  for (const s of segs) {
    for (const line of s.text.split("\n")) {
      if (tokensAt(line, true).some(({ tok: t }) => want.has(numKey(t)) || want.has(base(numKey(t))))) {
        out.push({ label: s.label, kind: s.kind, line: line.trim().slice(0, 300) });
        break;
      }
    }
    if (out.length >= max) break;
  }
  return out;
}

/** 씨앗이 같으면 같은 순서(표본 뽑기) */
export function seededPick<T>(xs: readonly T[], n: number, seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  const rand = () => {
    h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return h / 2 ** 32;
  };
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}
