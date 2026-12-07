// 그림 판독(2026-12-07 사용자 결정 — 문서 속 그림·그림 파일·스캔 쪽을 API로 읽어 수치를 바로 쓰고, 사람이 그림 한 장 단위로 확인). 순수 — 입출력 없음.
// 첨부 읽은 글(*_materials.parsed_text) 안에 판독 구간을 끼우는 글 형식, 구간 풀기, 사람 확인(*_materials.image_reads)으로 「확인됨 / 확인 전」을 가르는 판정만 둔다.
// 읽기는 lib/ai/read-attachment.ts(구간을 만들어 그림 자리에 끼움), 수치 셈은 lib/reports/section.ts·lib/evals/known.ts(확인됨만 근거, 확인 전은 「그림 판독·확인 전」),
// 확인 저장은 서버 액션·rpc(마이그레이션 — image_reads 칸). 구간 열쇠는 그림 바이트의 해시라 다시 읽어도 같은 그림이면 같은 열쇠.

import { createHash } from "node:crypto";

/** 판독 구간 머리의 앞부분 — 글에서 구간을 찾는 표지 */
export const IMAGE_READ_HEAD = "[그림 판독 ";

/** 구간 열쇠 꼴(그림 바이트 sha256 앞 16자) */
const KEY = "[0-9a-f]{16}";

/** 그림 바이트 → 구간 열쇠 */
export const imageKeyOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex").slice(0, 16);

/** 판독 글 → 글 해시(확인한 글과 지금 글이 같은지 — 다시 읽어 글이 바뀌면 확인을 다시 받음) */
export const readTextHash = (text: string): string => createHash("sha256").update(text.trim()).digest("hex").slice(0, 16);

export interface ImageRead {
  key: string;
  /** 사람이 보는 이름(예: 「문서 속 그림 2(image_002)」·「그림 파일」·「스캔 문서 3쪽」) — 줄바꿈·대괄호·「 — 」 없이 */
  label: string;
  /** AI가 그림을 보고 적은 글(표지 없이) */
  text: string;
}

const cleanLabel = (s: string) => s.replace(/[\[\]\n\r]/g, " ").replace(/ — /g, " - ").replace(/\s+/g, " ").trim() || "그림";

/** 구간 하나의 글(첨부 읽은 글에 그대로 끼움). 머리 = 「[그림 판독 <열쇠> · <이름> — 안내]」, 꼬리 = 「[/그림 판독 <열쇠>]」 */
export function imageReadBlock(r: ImageRead): string {
  return `${IMAGE_READ_HEAD}${r.key} · ${cleanLabel(r.label)} — AI가 그림을 보고 적은 글입니다. 사람이 확인하기 전 수치는 「확인 전」입니다]\n${r.text.trim()}\n[/그림 판독 ${r.key}]`;
}

export interface ImageReadSegment extends ImageRead {
  /** 구간(머리부터 꼬리까지)의 글 안 위치 [start, end) */
  start: number;
  end: number;
}

const SEGMENT = new RegExp(`\\[그림 판독 (${KEY}) · ([^\\]\\n]*?) — [^\\]\\n]*\\]\\n([\\s\\S]*?)\\n\\[/그림 판독 \\1\\]`, "g");

/** 글 안의 판독 구간(나온 순서). 꼬리가 없거나 열쇠가 어긋난 머리는 구간이 아님 */
export function imageReadSegments(text: string): ImageReadSegment[] {
  const out: ImageReadSegment[] = [];
  for (const m of text.matchAll(SEGMENT)) out.push({ key: m[1], label: m[2], text: m[3], start: m.index, end: m.index + m[0].length });
  return out;
}

/** 판독 구간이 하나라도 있는 글인가 */
export const hasImageReads = (text: string): boolean => text.includes(IMAGE_READ_HEAD) && imageReadSegments(text).length > 0;

/** 사람 확인 한 건(*_materials.image_reads의 열쇠별 값). confirmed = 판독 글 그대로 맞음, edited = 사람이 고친 글(text)로 대신 */
export interface ImageCheck {
  status: "confirmed" | "edited";
  /** 확인할 때 본 판독 글의 해시(readTextHash) — 지금 글과 다르면 confirmed는 무효(edited는 사람 글이라 그대로) */
  textHash: string;
  /** edited일 때 사람이 고친 글 */
  text?: string;
  by: string;
  at: string;
}
export type ImageChecks = Readonly<Record<string, ImageCheck>>;

/** DB 값(jsonb) → 확인 표(모양이 틀린 항목은 버림) */
export function readImageChecks(v: unknown): ImageChecks {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, ImageCheck> = {};
  for (const [key, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!new RegExp(`^${KEY}$`).test(key) || !raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    if ((c.status !== "confirmed" && c.status !== "edited") || typeof c.textHash !== "string" || typeof c.by !== "string" || typeof c.at !== "string") continue;
    if (c.status === "edited" && typeof c.text !== "string") continue;
    out[key] = { status: c.status, textHash: c.textHash, by: c.by, at: c.at, ...(c.status === "edited" ? { text: c.text as string } : {}) };
  }
  return out;
}

/** 이 구간에 유효한 확인 — edited는 늘 유효, confirmed는 확인한 글과 지금 글이 같을 때만. 없으면 null(확인 전) */
export function validCheck(seg: Pick<ImageRead, "key" | "text">, checks: ImageChecks): ImageCheck | null {
  const c = checks[seg.key];
  if (!c) return null;
  if (c.status === "edited") return c;
  return c.textHash === readTextHash(seg.text) ? c : null;
}

export interface SplitReads {
  /** 확인된 글: 판독 구간 밖 글 + 확인된 구간의 글(고친 구간은 사람 글) — 확인 전 구간은 뺌. 숫자 근거는 이 글로 셈 */
  confirmed: string;
  /** 확인 전 구간(나온 순서) — 이 글의 수치는 「그림 판독·확인 전」 */
  pending: ImageRead[];
}

/** 첨부 읽은 글을 확인 상태로 나눔(판독 구간이 없으면 confirmed = 글 그대로, pending 없음) */
export function splitImageReads(text: string, checks: ImageChecks): SplitReads {
  const segs = imageReadSegments(text);
  if (!segs.length) return { confirmed: text, pending: [] };
  const pending: ImageRead[] = [];
  let out = "";
  let at = 0;
  for (const s of segs) {
    out += text.slice(at, s.start);
    const c = validCheck(s, checks);
    if (c) out += c.status === "edited" ? (c.text ?? "") : s.text;
    else pending.push({ key: s.key, label: s.label, text: s.text });
    at = s.end;
  }
  out += text.slice(at);
  return { confirmed: out, pending };
}

/** 판독 구간 요약(*_materials.image_segments — 읽을 때 서버가 함께 저장, 화면이 글 전문 없이 확인 상태를 셈) */
export interface ImageSegmentMeta {
  key: string;
  label: string;
  textHash: string;
}

export const imageSegmentMeta = (text: string): ImageSegmentMeta[] => imageReadSegments(text).map((s) => ({ key: s.key, label: s.label, textHash: readTextHash(s.text) }));

/** DB 값(jsonb 배열) → 구간 요약(모양이 틀린 항목은 버림) */
export function readImageSegmentMeta(v: unknown): ImageSegmentMeta[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => (x && typeof x === "object" && typeof x.key === "string" && typeof x.label === "string" && typeof x.textHash === "string" ? [{ key: x.key, label: x.label, textHash: x.textHash }] : []));
}

/** 구간 요약 중 확인 전(유효한 확인이 없는 것) — 화면의 「그림 판독 N · 확인 전 M」·할 일 목록 */
export function pendingSegments(meta: readonly ImageSegmentMeta[], checks: ImageChecks): ImageSegmentMeta[] {
  return meta.filter((m) => {
    const c = checks[m.key];
    return !c || (c.status === "confirmed" && c.textHash !== m.textHash);
  });
}
