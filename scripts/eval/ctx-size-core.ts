// 요청 크기 스냅샷(S0) 순수 부분 — 2026-11-26 XMEAS. 붙잡은 API 요청(시스템·user 블록·캐시 표지)을 부분별 글자 수로 나눔.
// 부분: system(시스템 글) · shared(요청 앞 공통 지식 덩이 — 층별은 실행기가 따로 기록) · card(<card> 봉투) · attachment(<attachment> 봉투 — 블록 요청이면 known)
//  · file(<source key="file:N"> — 과제원장 AI 카드 전용 자료) · kbSource(그 밖 <source> — 요청 글 안 근거 조각) · guide(지표 지침 절 — 기록한 글을 찾아 셈) · rest(요청 지시·목록표·칸 안내 등 나머지)
// 캐시: 마지막 캐시 표지가 달린 블록까지가 「앞」(캐시로 읽힐 수 있는 접두), 그 뒤가 「뒤」. prefixHash = 앞 글 전부의 sha256 앞 16자(전후 접두 바이트 같음 판정)
import { createHash } from "node:crypto";

export interface CapturedBlock {
  type: string;
  text?: string;
  cache_control?: unknown;
}
export interface CapturedRequest {
  model?: string;
  max_tokens?: number;
  effort?: string | null;
  system: CapturedBlock[];
  messages: Array<{ role: string; content: CapturedBlock[] | string }>;
}

export interface RequestSize {
  total: number;
  system: number;
  shared: number[];
  prompt: number;
  tail: number;
  parts: { card: number; attachment: number; known: number; file: number; kbSource: number; guide: number; rest: number };
  cache: { markers: number; before: number; after: number; prefixHash: string; boundaryHashes: string[] };
}

const ENVELOPES: Array<[keyof RequestSize["parts"] | "src", RegExp]> = [
  ["card", /<card>[\s\S]*?<\/card>/g],
  ["attachment", /<attachment>[\s\S]*?<\/attachment>/g],
  ["src", /<source\b[^>]*>[\s\S]*?<\/source>/g],
];

/** 글 하나를 봉투별로 셈(겹치지 않음 — 봉투 본문은 같은 이름 태그를 무력화해 둠) */
export function envelopeParts(text: string, guides: readonly string[] = [], block = false): RequestSize["parts"] {
  const parts = { card: 0, attachment: 0, known: 0, file: 0, kbSource: 0, guide: 0, rest: 0 };
  let rest = text;
  for (const [k, re] of ENVELOPES) {
    for (const m of rest.matchAll(re)) {
      const n = m[0].length;
      if (k === "src") {
        if (/^<source\s+key="file:/.test(m[0])) parts.file += n;
        else parts.kbSource += n;
      } else if (k === "attachment" && block) parts.known += n;
      else parts[k as "card" | "attachment"] += n;
    }
    rest = rest.replace(re, "");
  }
  for (const g of new Set(guides)) {
    if (g && rest.includes(g)) {
      parts.guide += g.length;
      rest = rest.replace(g, "");
    }
  }
  parts.rest = rest.length;
  return parts;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const textOf = (b: CapturedBlock) => (typeof b.text === "string" ? b.text : "");

/**
 * 붙잡은 요청 하나 → 크기. shared = 요청 글(prompt) 앞의 user 블록(공통 지식 덩이 — 표지 유무와 관계없이), prompt = 공유 덩이 다음 첫 글 블록, tail = 그 뒤 글 블록.
 * 공유 덩이 수는 실행기가 sharedTexts 기록으로 알려 줌(sharedCount) — 모르면 마지막 블록 하나만 prompt
 */
export function measureRequest(req: CapturedRequest, o: { sharedCount?: number; guides?: readonly string[]; block?: boolean } = {}): RequestSize {
  const sys = req.system ?? [];
  const content = typeof req.messages?.[0]?.content === "string" ? [{ type: "text", text: req.messages[0].content as string }] : ((req.messages?.[0]?.content as CapturedBlock[]) ?? []);
  const texts = content.filter((b) => b.type === "text");
  const nShared = Math.min(o.sharedCount ?? Math.max(0, texts.length - 1), Math.max(0, texts.length - 1));
  const shared = texts.slice(0, nShared).map((b) => textOf(b).length);
  const promptBlock = texts[nShared];
  const prompt = promptBlock ? textOf(promptBlock) : "";
  const tail = texts.slice(nShared + 1).map(textOf).join("");
  const all: CapturedBlock[] = [...sys, ...content];
  let lastMark = -1;
  all.forEach((b, i) => {
    if (b.cache_control) lastMark = i;
  });
  let acc = "";
  const boundaryHashes: string[] = [];
  let before = 0;
  all.forEach((b, i) => {
    acc += textOf(b);
    if (b.cache_control) boundaryHashes.push(sha(acc));
    if (i === lastMark) before = acc.length;
  });
  const total = all.reduce((n, b) => n + textOf(b).length, 0);
  return {
    total,
    system: sys.reduce((n, b) => n + textOf(b).length, 0),
    shared,
    prompt: prompt.length,
    tail: tail.length,
    parts: envelopeParts(prompt + tail, o.guides, o.block),
    cache: { markers: all.filter((b) => b.cache_control).length, before, after: total - before, prefixHash: lastMark >= 0 ? sha(all.slice(0, lastMark + 1).map(textOf).join("")) : "", boundaryHashes },
  };
}

/** 정렬된 수의 최소·중앙·최대(빈 배열이면 null) */
export function spread(xs: readonly number[]): { n: number; min: number; median: number; max: number } | null {
  if (!xs.length) return null;
  const v = [...xs].sort((a, b) => a - b);
  return { n: v.length, min: v[0], median: v[Math.floor((v.length - 1) / 2)], max: v[v.length - 1] };
}
