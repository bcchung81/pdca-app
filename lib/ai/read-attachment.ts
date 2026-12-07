// 첨부 하나 읽기의 판단(참고자료 4단계, docs/reference-materials.md §4.5 · 2026-12-07 그림 판독) — 순수 함수. kordoc·모델 호출은 deps로 받아 시험에서 바꿔 끼운다(실제 연결은 lib/ai/attachments.ts).
//  · 그림 파일(JPG·PNG·WebP·GIF): kordoc으로 읽지 않고 그림 설명을 판독 구간 하나(lib/ai/image-reads.ts — 이름 「그림 파일」, 열쇠 = 파일 바이트)로 글을 만든다
//  · 그 밖: kordoc으로 글과 문서 속 그림을 읽는다. PDF인데 글이 거의 없으면(스캔 문서) PDF를 그림 설명으로 읽어 구간 하나(「스캔 문서」)로.
//    문서 속 그림은 글 안 그림 자리 표시(「![image](이름)」·표 안 「<img src="이름" …>」)를 그 그림의 판독 구간으로 제자리에서 바꾼다(맥락 보존 — 「1월~11월」 칸 등).
//    파이프 표(「|」 줄) 안 그림은 줄을 깨지 않게 자리 표시를 두고 구간을 표 바로 뒤에 둔다. 같은 그림이 여러 번 나오면 처음 자리에만.
//  · 그림 설명은 API 경로에서만 만든다(Claude Code CLI는 그림을 못 받음) — 그림 파일·스캔 문서를 못 만들면 pending(나중에 읽음), 모델·한도 문제는 failed.
//    문서 속 그림을 못 읽으면(보류) 문서 글은 그대로 두고 그 그림 자리 표시만 남긴 채 pendingImages를 세어 저장 판에 보류 표지를 단다(material-text.ts parseColumns — 다음 요청 때 다시 읽음).
//  · 다시 읽을 때 같은 그림(같은 열쇠)은 저장해 둔 판독 글을 그대로 씀(prior — 같은 그림설명 판일 때만): 다시 부르지 않고, 글이 같아 사람 확인도 그대로 유효
// 읽지 못해도 던지지 않고 결과로 돌려준다(올리기·요청을 막지 않고 「AI가 못 읽음」으로 표시).

import { createHash } from "node:crypto";
import { type DescribeInput, SCANNED_TEXT_MIN_CHARS, cleanDescription, describeKindFor, describeLimitError, imageMime, isNoFigureText } from "./describe.ts";
import { type ImageRead, imageKeyOf, imageReadBlock, imageSegmentMeta } from "./image-reads.ts";
import type { DescribeInfo, ParseOutcome } from "./material-text.ts";
import { runPool } from "./pool.ts";
import { DESCRIBE_LIMITS } from "./request-log.ts";

export type DescribeCallResult = { ok: true; description: string; model: string; usage: DescribeInfo["usage"] } | { ok: false; unavailable: boolean; error: string };

/** kordoc이 꺼낸 문서 속 그림(kordoc ExtractedImage 모양) */
export interface DocImage {
  /** 글에서 참조하는 이름(예: image_001.png) */
  filename: string;
  data: Uint8Array;
  mimeType: string;
}

export interface ReadDeps {
  /** kordoc으로 글 읽기(마크다운) + 문서 속 그림(없으면 그림 판독 없이 글만) */
  kordoc(bytes: Uint8Array): Promise<{ ok: true; markdown: string; images?: DocImage[] } | { ok: false; code: string }>;
  /** 그림 설명 만들기(API 전용 — 못 만들면 unavailable) */
  describe(input: DescribeInput): Promise<DescribeCallResult>;
  isAttachable(name: string): boolean;
  /** 허용 형식 안내 글(「PDF·한글…」) */
  attachLabel: string;
  /**
   * 문서 속 그림 → API가 받는 꼴(BMP는 PNG·JPEG로, 5MB를 넘으면 줄임 — lib/cards/hwp/image.ts). 못 바꾸면 null(그 그림은 건너뜀).
   * 없으면 API가 받는 형식(png·jpeg·webp·gif)이고 5MB 안인 그림만 그대로 보냄(시험)
   */
  toApiImage?(img: DocImage): { data: Uint8Array; mime: string } | null;
}

/** 읽기 옵션 — prior: 앞서 읽어 저장해 둔 판독 구간(열쇠 → 이름·글, material-text.ts priorImageReads). 같은 그림이면 다시 부르지 않고 그 글을 씀 */
export interface ReadOpts {
  prior?: ReadonlyMap<string, ImageRead>;
}

/** 「AI에 보내지 않음」 파일의 그림 설명 자리 — AI를 부르지 않고 보류(pending)만. 끄면 다음 요청 때 다시 읽음 */
export const NO_DESCRIBE_MSG = "AI에 보내지 않는 파일이라 읽지 않음";
export const noDescribe: ReadDeps["describe"] = async () => ({ ok: false, unavailable: true, error: NO_DESCRIBE_MSG });

// ---------------------------------------------------------------------------
// 문서 속 그림 고르기(2026-12-07 실측 — 로컬 문서 69개(공통 지식 원본·경영관리 프레임워크·실사 답변·매뉴얼)의 kordoc 그림 7,190장:
// 짧은 변 중앙값 118px, 150px 미만이 3,685장(51%) — 눈으로 본 표본(150px 미만)은 모두 구분선·기관 로고·제목 띠·결재란·글머리 아이콘이었음)

/** 판독하는 그림 형식(API가 받는 png·jpeg·webp·gif + PNG·JPEG로 바꿔 보내는 bmp). tiff·emf·wmf 등은 건너뜀 */
export const DOC_IMAGE_TYPES = ["png", "jpeg", "webp", "gif", "bmp"] as const;
export type DocImageType = (typeof DOC_IMAGE_TYPES)[number];
/** 짧은 변이 이보다 작은 그림은 건너뜀(선·로고·띠·결재란·아이콘 — 위 실측) */
export const DOC_IMAGE_MIN_SIDE = 150;
/** 바이트가 이보다 작은 그림도 건너뜀(단색 선·빈 칸 — 같은 실측 하위 10%가 1KB 안팎) */
export const DOC_IMAGE_MIN_BYTES = 4 * 1024;
/**
 * 파일 하나에서 판독하는 그림 수 상한(넘은 그림은 자리 표시 그대로 + 알림 — ParseOutcome.note). 올릴 때(finish*Upload) 읽으므로 함수 시간 안에 들어야 함:
 * 12장 ÷ 동시 3(DESCRIBE_LIMITS.running) = 4차례 × 그림당 최대 약 20초(light 모델 그림 한 장 — 답 상한 FEATURE_MAX_TOKENS.material_describe) ≈ 80초,
 * + 내려받기·kordoc 읽기 ≤ 60초 → 140초로 올리기 화면 함수 시간(Vercel 기본 300초, 과제별 초안·지표 화면 800초) 안.
 * 그림 설명 분당 한도 15(DESCRIBE_LIMITS.perMinute — DB start_ai_request) 안에서 같은 분에 다른 파일 3장 여유
 */
export const DOC_IMAGE_MAX = 12;
/** 문서 속 그림 동시 판독 수 — 그림 설명 동시 한도와 같음(넘으면 DB가 거절해 보류) */
export const DOC_IMAGE_CONCURRENCY = DESCRIBE_LIMITS.running;
/** API 이미지 한도(장당 5MB — describe.ts DESCRIBE_IMAGE_MAX_BYTES와 같음, toApiImage가 없을 때 그대로 보낼 수 있는 크기) */
const API_IMAGE_MAX = 5 * 1024 * 1024;

const TYPE_MIME: Record<DocImageType, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp" };

/** 그림 머리에서 형식·가로세로(px)를 읽음(png·jpeg·gif·bmp·webp). 모르는 형식·깨진 머리는 null */
export function imageInfo(b: Uint8Array): { type: DocImageType; width: number; height: number } | null {
  const u16be = (o: number) => (b[o] << 8) | b[o + 1];
  const u16le = (o: number) => b[o] | (b[o + 1] << 8);
  const u24le = (o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  const u32be = (o: number) => (b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3])) >>> 0;
  const i32le = (o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
  const ascii = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === "PNG") return { type: "png", width: u32be(16), height: u32be(20) };
  if (b.length >= 10 && ascii(0, 4) === "GIF8") return { type: "gif", width: u16le(6), height: u16le(8) };
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) {
    const core = i32le(14) === 12;
    return { type: "bmp", width: core ? u16le(18) : Math.abs(i32le(18)), height: core ? u16le(20) : Math.abs(i32le(22)) };
  }
  if (b.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const chunk = ascii(12, 4);
    if (chunk === "VP8 ") return { type: "webp", width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { type: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") return { type: "webp", width: u24le(24) + 1, height: u24le(27) + 1 };
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) {
        o += 1;
        continue;
      }
      const m = b[o + 1];
      if (m === 0xff) {
        o += 1;
        continue;
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        o += 2;
        continue;
      }
      // SOF0~15(허프만 표 C4·산술 C8·CC 제외) — 높이·너비
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: "jpeg", width: u16be(o + 7), height: u16be(o + 5) };
      o += 2 + u16be(o + 2);
    }
    return null;
  }
  return null;
}

/** 글 안 그림 자리 표시 한 곳 */
export interface DocImageRef {
  /** 참조 이름(DocImage.filename) */
  name: string;
  start: number;
  end: number;
}

const REF = /!\[[^\]\n]*\]\(([^)\s]+)\)|<img\b[^>]*?\bsrc="([^"]+)"[^>]*>/g;

/** kordoc 글의 그림 자리 표시(나온 순서) — 「![…](이름)」과 표 안 「<img src="이름" …>」 */
export function docImageRefs(markdown: string): DocImageRef[] {
  return [...markdown.matchAll(REF)].map((m) => ({ name: m[1] ?? m[2], start: m.index, end: m.index + m[0].length }));
}

/** 고른 그림 한 장(열쇠 = 원래 바이트 — 약속) */
export interface DocImagePick {
  key: string;
  image: DocImage;
  /** 문서 안 순번(1부터 — 이름 「문서 속 그림 N(image_00N.png)」) */
  n: number;
}

/**
 * 판독할 문서 속 그림 고르기(나온 순서): 글에서 참조되고, 형식이 DOC_IMAGE_TYPES이며, 작지 않은(짧은 변 DOC_IMAGE_MIN_SIDE·바이트 DOC_IMAGE_MIN_BYTES 이상) 그림 —
 * 같은 바이트(같은 열쇠)는 한 번. 상한(max)을 넘은 그림은 over로 셈(자리 표시 그대로)
 */
export function pickDocImages(markdown: string, images: readonly DocImage[], max = DOC_IMAGE_MAX): { picks: DocImagePick[]; over: number } {
  const byName = new Map(images.map((im) => [im.filename, im]));
  const picks: DocImagePick[] = [];
  const seenName = new Set<string>();
  const seenKey = new Set<string>();
  let over = 0;
  let n = 0;
  for (const ref of docImageRefs(markdown)) {
    if (seenName.has(ref.name)) continue;
    seenName.add(ref.name);
    const image = byName.get(ref.name);
    if (!image) continue;
    n += 1;
    const info = imageInfo(image.data);
    if (!info || image.data.byteLength < DOC_IMAGE_MIN_BYTES || Math.min(info.width, info.height) < DOC_IMAGE_MIN_SIDE) continue;
    const key = imageKeyOf(image.data);
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    if (picks.length >= max) {
      over += 1;
      continue;
    }
    picks.push({ key, image, n });
  }
  return { picks, over };
}

/** 문서 속 그림 이름(구간 머리 — 「문서 속 그림 2(image_002.png)」) */
export const docImageLabel = (p: Pick<DocImagePick, "n" | "image">) => `문서 속 그림 ${p.n}(${p.image.filename})`;

/**
 * 판독 구간을 글에 끼움(순수): 판독(reads — 그림 파일 이름 → 열쇠·이름·글)이 있는 그림의 첫 자리 표시를 구간으로 바꿈. 파이프 표 줄(「|」로 시작) 안이면
 * 줄을 깨지 않게 자리 표시를 두고 구간을 그 표 바로 뒤(빈 줄 사이)에. 판독이 없는 그림·같은 그림(같은 열쇠)의 두 번째 이후 자리는 자리 표시 그대로
 */
export function insertImageReads(markdown: string, reads: ReadonlyMap<string, ImageRead>): string {
  if (!reads.size) return markdown;
  const done = new Set<string>();
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const tail = new Map<number, string[]>();
  for (const ref of docImageRefs(markdown)) {
    const r = reads.get(ref.name);
    if (!r || done.has(r.key)) continue;
    done.add(r.key);
    const lineStart = markdown.lastIndexOf("\n", ref.start - 1) + 1;
    if (!markdown.slice(lineStart, ref.start).trimStart().startsWith("|")) {
      edits.push({ start: ref.start, end: ref.end, text: imageReadBlock(r) });
      continue;
    }
    const end = tableEnd(markdown, ref.end);
    tail.set(end, [...(tail.get(end) ?? []), imageReadBlock(r)]);
  }
  for (const [pos, blocks] of tail) edits.push({ start: pos, end: pos, text: `\n\n${blocks.join("\n\n")}\n` });
  edits.sort((a, b) => a.start - b.start);
  let out = "";
  let at = 0;
  for (const e of edits) {
    out += markdown.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + markdown.slice(at);
}

/** from이 든 줄부터 「|」로 시작하는 줄이 이어지는 끝(마지막 표 줄의 줄바꿈 자리 — 글 끝이면 글 길이) */
function tableEnd(md: string, from: number): number {
  let end = md.indexOf("\n", from);
  if (end < 0) return md.length;
  for (;;) {
    const next = md.indexOf("\n", end + 1);
    const line = md.slice(end + 1, next < 0 ? md.length : next);
    if (!line.trimStart().startsWith("|")) return end;
    if (next < 0) return md.length;
    end = next;
  }
}

/** toApiImage가 없을 때: API가 받는 형식(bmp 밖)이고 5MB 안인 그림만 그대로 */
function asIsApiImage(img: DocImage): { data: Uint8Array; mime: string } | null {
  const info = imageInfo(img.data);
  if (!info || info.type === "bmp" || img.data.byteLength > API_IMAGE_MAX) return null;
  return { data: img.data, mime: TYPE_MIME[info.type] };
}

/** 그림 설명 사용량 합(문서 속 그림 여러 장) */
function addUsage(a: DescribeInfo["usage"] | undefined, b: DescribeInfo["usage"]): DescribeInfo["usage"] {
  if (!a) return { ...b };
  return { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h };
}

export async function readAttachmentWith(bytes: Uint8Array, name: string, deps: ReadDeps, opts: ReadOpts = {}): Promise<ParseOutcome> {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const failed = (error: string, describe?: DescribeInfo): ParseOutcome => ({ status: "failed", text: "", error, sha256, ...(describe ? { describe } : {}) });
  const parsed = (text: string): ParseOutcome => ({ status: "parsed", text, error: null, sha256, segments: imageSegmentMeta(text) });
  if (!deps.isAttachable(name)) return failed(`AI가 읽는 형식이 아닙니다(${deps.attachLabel}만)`);

  /** 그림 파일·스캔 문서 한 벌 → 판독 구간 하나(열쇠 = 파일 바이트). 앞서 읽은 같은 파일이면 그 글 그대로 */
  const describeWhole = async (kind: "image" | "pdf"): Promise<ParseOutcome> => {
    const key = imageKeyOf(bytes);
    const label = kind === "pdf" ? "스캔 문서" : "그림 파일";
    const was = opts.prior?.get(key);
    if (was) return parsed(imageReadBlock({ key, label, text: was.text }));
    const limit = describeLimitError(kind, bytes.byteLength);
    if (limit) return failed(limit);
    const mime = kind === "pdf" ? "application/pdf" : imageMime(name);
    if (!mime) return failed("이미지 형식을 알 수 없습니다");
    const t0 = Date.now();
    const r = await deps.describe({ kind, mime, bytes, name });
    if (!r.ok) return r.unavailable ? { status: "pending", text: "", error: r.error, sha256 } : failed(r.error);
    const info: DescribeInfo = { model: r.model, usage: r.usage, ms: Date.now() - t0 };
    const clean = cleanDescription(r.description);
    if (!clean.ok) return failed(clean.error, info);
    return { ...parsed(imageReadBlock({ key, label, text: clean.text })), describe: info };
  };

  /** 문서 글 + 문서 속 그림 → 판독 구간을 제자리에 끼운 글. 그림 하나가 실패해도 글은 지킴(그 그림만 자리 표시 그대로) */
  const withDocImages = async (text: string, images: readonly DocImage[]): Promise<ParseOutcome> => {
    if (!images.length) return parsed(text);
    const { picks, over } = pickDocImages(text, images);
    const reads = new Map<string, ImageRead>();
    const todo: DocImagePick[] = [];
    for (const p of picks) {
      const was = opts.prior?.get(p.key);
      if (was) reads.set(p.image.filename, { key: p.key, label: docImageLabel(p), text: was.text });
      else todo.push(p);
    }
    let pending = 0;
    let calls = 0;
    let ms = 0;
    let model = "";
    let usage: DescribeInfo["usage"] | undefined;
    await runPool(todo, DOC_IMAGE_CONCURRENCY, async (p) => {
      const api = (deps.toApiImage ?? asIsApiImage)(p.image);
      if (!api) return; // 보낼 수 없는 그림(풀 수 없는 BMP·5MB 넘는 GIF 등) — 자리 표시 그대로
      const t0 = Date.now();
      let r: DescribeCallResult;
      try {
        r = await deps.describe({ kind: "image", mime: api.mime, bytes: api.data, name: `${name} — ${docImageLabel(p)}`, inDoc: true });
      } catch (e) {
        r = { ok: false, unavailable: false, error: e instanceof Error ? e.message : String(e) };
      }
      if (!r.ok) {
        if (r.unavailable) pending += 1; // API 아님·한도·일시 오류 — 다음 요청 때 다시
        return;
      }
      calls += 1;
      ms += Date.now() - t0;
      model = r.model;
      usage = addUsage(usage, r.usage);
      if (isNoFigureText(r.description)) return; // 글자·수치 없는 그림 — 끼우지 않음
      const clean = cleanDescription(r.description);
      if (clean.ok) reads.set(p.image.filename, { key: p.key, label: docImageLabel(p), text: clean.text });
    });
    const out = insertImageReads(text, reads);
    const notes = [
      ...(over ? [`그림이 많아 앞 ${DOC_IMAGE_MAX}장만 읽었습니다 — 나머지 ${over}장은 글에 넣지 않았습니다(필요한 그림은 그림 파일로 따로 올려 주세요)`] : []),
      ...(pending ? [`문서 속 그림 ${pending}장은 아직 읽지 못했습니다(다음 요청 때 다시 읽음)`] : []),
    ];
    return { ...parsed(out), ...(pending ? { pendingImages: pending } : {}), ...(notes.length ? { note: notes.join(" · ") } : {}), ...(calls && usage ? { describe: { model, usage, ms } } : {}) };
  };

  if (describeKindFor(name, null) === "image") return describeWhole("image");
  let res: Awaited<ReturnType<ReadDeps["kordoc"]>>;
  try {
    res = await deps.kordoc(bytes);
  } catch {
    return failed("읽지 못했습니다 — 파일이 손상되었거나 암호가 걸려 있는지 확인해 주세요");
  }
  if (!res.ok) return failed(`읽지 못했습니다(${res.code}) — 다른 이름으로 저장해 다시 올려 주세요`);
  const text = res.markdown.trim();
  if (describeKindFor(name, text.length) === "pdf") return describeWhole("pdf"); // 글이 거의 없는 PDF = 스캔 문서
  if (!text) return failed("글자를 읽지 못했습니다 — 글자가 있는 파일로 올려 주세요");
  return withDocImages(text, res.images ?? []);
}

export { SCANNED_TEXT_MIN_CHARS };
