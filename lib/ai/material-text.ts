// 첨부(카드 전용 자료·보고서 추가자료·평가구분 자료 파일)의 읽은 글 저장본 — 순수 함수(saveParsed만 받은 클라이언트로 씀). 읽기·내려받기는 lib/ai/attachments.ts.
// 참고자료 설계 1단계(docs/reference-materials.md §4.1): 올릴 때 kordoc으로 한 번 읽어 전체 글을 저장하고, AI 요청 때는 저장본만 씀(자르지 않음).
// 저장본이 없거나(1단계 전에 올린 자료) 파서 판이 다르면 요청 때 다시 읽어 채움.

import type { SupabaseClient } from "@supabase/supabase-js";
import { DESCRIBE_VERSION } from "./describe.ts";
import { type ImageChecks, type ImageRead, type ImageSegmentMeta, imageReadSegments, imageSegmentMeta, validCheck } from "./image-reads.ts";
import type { KnowledgeRef } from "./writer.ts";

/**
 * 파서 판 — kordoc 판이나 첨부 글 만드는 법(그림 설명 판 포함)이 바뀌면 올림(저장본과 다르면 요청 때 다시 읽음). 테스트가 설치된 kordoc 판과 대조.
 * att-3(2026-12-07 그림 판독): 문서 속 그림을 판독 구간으로 끼우고, 그림 파일·스캔 PDF는 구간 하나로(lib/ai/read-attachment.ts)
 */
export const PARSER_VERSION = `kordoc-4.15.3/att-3+${DESCRIBE_VERSION}`;
/** 문서 속 그림 중 아직 못 읽은 것(보류)이 있는 저장본의 판 꼬리 — 판이 PARSER_VERSION과 달라 materialState가 stale(요청 때 다시 읽음 — 앞서 읽은 그림은 prior로 다시 부르지 않음) */
export const PENDING_IMAGES_SUFFIX = "+pending-images";

export type ParseStatus = "pending" | "parsed" | "failed";

/** card_materials·report_materials·eval_materials 공통 칸(읽은 글 저장본 포함) */
export interface MaterialRow {
  id: string;
  file_name: string;
  storage_path: string;
  bytes: number | null;
  parsed_text: string | null;
  parse_status: ParseStatus;
  parser_version: string | null;
  parse_error: string | null;
  /** 그림 판독 사람 확인(20261207120000 — ImageChecks, readImageChecks로 읽음). 이 칸을 고르지 않은 행은 없음 */
  image_reads?: unknown;
}

export const MATERIAL_COLS = "id, file_name, storage_path, bytes, parsed_text, parse_status, parser_version, parse_error, image_reads";

/** 첨부를 읽지 못함(연기 시험 스크립트 등에서 던짐 — 순수 파일에 둬서 run.ts와 attachments.ts가 서로 불러오지 않게) */
export class AttachmentError extends Error {}

/** 그림 설명을 만들 때 쓴 모델·토큰(ai_requests에 남김) */
export interface DescribeInfo {
  model: string;
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h: number };
  /** 설명 호출에 걸린 ms(ai_requests.duration_ms에 남김) */
  ms?: number;
}

/**
 * 파일 하나를 읽은 결과. 실패도 결과(요청을 막지 않고 「AI가 못 읽음」으로 빠짐).
 * pending = 지금은 읽을 수 없고 나중에 읽음(그림 설명은 API 경로에서만 만들 수 있어 CLI로 돌 때) — 저장본은 「아직 안 읽음」이라 요청 때 다시 읽어 봄
 */
export interface ParseOutcome {
  status: "parsed" | "failed" | "pending";
  /** 읽은 전체 글(kordoc 글, 또는 그림 설명 — 머리에 「[그림 설명」 표지). 실패·보류면 "" */
  text: string;
  /** 사용자에게 보일 실패·보류 사유 */
  error: string | null;
  sha256: string;
  /** 그림 설명을 만들었으면 그 호출 기록(성공·실패 모두 토큰이 나갔으면 — 문서 속 그림은 여러 장의 합) */
  describe?: DescribeInfo;
  /** 읽은 글의 판독 구간 요약(image_segments 칸 — 없으면 parseColumns가 글에서 셈) */
  segments?: ImageSegmentMeta[];
  /** 문서 속 그림 중 아직 못 읽은(보류) 수 — 있으면 저장 판에 보류 꼬리(PENDING_IMAGES_SUFFIX)를 달아 다음 요청 때 다시 읽음 */
  pendingImages?: number;
  /** 읽기는 됐지만 알릴 것(그림 상한을 넘어 넣지 않은 그림·보류한 그림 — 저장하지 않음, 올리기 응답·로그용) */
  note?: string;
}

/** AI에 넣는 첨부 하나(전체 글) — kind는 어느 표의 자료인지(MATERIAL_TABLES). 인자 없이 쓰면 예전처럼 카드·보고서 자료만(평가구분 자료는 MaterialDoc<"eval">) */
export interface MaterialDoc<K extends MaterialKind = "card" | "report"> {
  id: string;
  kind: K;
  name: string;
  text: string;
  /** 그림 판독 사람 확인(*_materials.image_reads) — 글(text)은 저장본 그대로이고, 숫자 근거를 세는 쪽이 withImageChecks로 반영 */
  imageChecks?: ImageChecks;
}

/** 저장본 상태: ready = 같은 판의 읽은 글, failed = 같은 판에서 읽기 실패(다시 안 읽음), stale = 아직 안 읽었거나 판이 다름 */
export function materialState(row: MaterialRow): "ready" | "failed" | "stale" {
  if (row.parser_version !== PARSER_VERSION) return "stale";
  if (row.parse_status === "parsed") return row.parsed_text != null ? "ready" : "stale";
  if (row.parse_status === "failed") return "failed";
  return "stale";
}

/** 읽은 결과 → DB에 넣을 칸. 판독 구간 요약(image_segments)도 같은 길로 씀(20261207120000), 문서 속 그림 보류가 있으면 판에 보류 꼬리 */
export function parseColumns(o: ParseOutcome, now: Date = new Date()) {
  const ok = o.status === "parsed";
  return {
    sha256: o.sha256,
    parsed_text: ok ? o.text : null,
    parse_status: o.status, // parsed·failed·pending(보류는 요청 때 다시 읽음)
    parser_version: ok && o.pendingImages ? `${PARSER_VERSION}${PENDING_IMAGES_SUFFIX}` : PARSER_VERSION,
    parsed_at: now.toISOString(),
    parse_error: ok ? null : o.error,
    parsed_chars: ok ? o.text.length : null,
    image_segments: ok ? (o.segments ?? imageSegmentMeta(o.text)) : [],
  };
}

/**
 * 저장본의 판독 구간 → 다시 읽을 때 쓸 앞선 판독(열쇠 → 이름·글). 같은 그림설명 판(DESCRIBE_VERSION)으로 만든 저장본만 — 판이 바뀌면 새로 읽음.
 * 같은 열쇠를 같은 글로 다시 쓰면 사람 확인(글 해시)이 그대로 유효
 */
export function priorImageReads(row: Pick<MaterialRow, "parsed_text" | "parser_version">): Map<string, ImageRead> {
  const out = new Map<string, ImageRead>();
  if (!row.parsed_text || !row.parser_version?.includes(`+${DESCRIBE_VERSION}`)) return out;
  for (const s of imageReadSegments(row.parsed_text)) if (!out.has(s.key)) out.set(s.key, { key: s.key, label: s.label, text: s.text });
  return out;
}

/**
 * 사람 확인을 반영한 글(숫자 근거·AI 요청용): 확인한 구간은 표지를 걷어 글만(고친 구간은 사람 글로), 확인 전 구간은 표지째 그대로.
 * 숫자 근거를 세는 쪽(lib/reports/section.ts knownNumbers)은 남은 구간(확인 전)을 근거에서 빼고 「그림 판독·확인 전」으로 셈 —
 * 남은 글에서 구간을 빼면 splitImageReads(글, 확인).confirmed와 같은 글. 확인이 없거나 구간이 없으면 글 그대로
 */
export function withImageChecks(text: string, checks: ImageChecks | undefined): string {
  if (!checks || !Object.keys(checks).length) return text;
  const segs = imageReadSegments(text);
  if (!segs.length) return text;
  let out = "";
  let at = 0;
  for (const s of segs) {
    out += text.slice(at, s.start);
    const c = validCheck(s, checks);
    out += c ? (c.status === "edited" ? (c.text ?? "") : s.text) : text.slice(s.start, s.end);
    at = s.end;
  }
  return out + text.slice(at);
}

export type MaterialTable = "card_materials" | "report_materials" | "eval_materials";

/**
 * 첨부 표 → 저장소 버킷·자료 종류(MaterialDoc.kind)·인용 대조 근거 종류(KnowledgeRef.unitType). 카드·보고서 값은 예전 삼항과 같음(material-text.test.ts).
 * eval_materials = 평가구분(기관장평가·동반성장) 자료 파일(docs/design/evals.md — 경로 규칙 lib/evals/files.ts)
 */
export const MATERIAL_TABLES = {
  card_materials: { bucket: "card-materials", kind: "card", unitType: "card_material" },
  report_materials: { bucket: "report-materials", kind: "report", unitType: "report_material" },
  eval_materials: { bucket: "eval-materials", kind: "eval", unitType: "eval_material" },
} as const satisfies Record<MaterialTable, { bucket: string; kind: string; unitType: string }>;

export type MaterialKind = (typeof MATERIAL_TABLES)[MaterialTable]["kind"];
/** 표 → 그 표 자료의 kind */
export type MaterialKindOf<T extends MaterialTable> = (typeof MATERIAL_TABLES)[T]["kind"];

/** saveParsed가 쓰는 Supabase 클라이언트 모양(시험에서 가짜로 바꿈) */
type Db = Pick<SupabaseClient, "from">;

/**
 * 읽은 결과를 그 행에 저장 — 사용자 권한 클라이언트(앱 서버 경유 표지를 실은 서버 클라이언트)로 읽은 글 칸만 씀(20261117170000:
 * 로그인 사용자의 update는 그 칸들만, 행은 그 자료를 지울 수 있는 사람만 — 카드 자료는 카드 쓰기 권한 + 잠긴 근거가 아님, 보고서 추가자료는 제출 전 팀·성과관리팀,
 * 평가구분 자료 파일은 그 평가구분 평가담당·관리자).
 * 먼저 그 행이 보이는지, 행의 경로가 방금 내려받아 읽은 파일(storagePath)과 같은지 확인. 잠겼거나 쓸 수 없는 행이면 저장하지 않음(false — 요청 때 다시 읽음). 썼으면 true
 */
export async function saveParsed(db: Db, table: MaterialTable, id: string, storagePath: string, o: ParseOutcome, now: Date = new Date()): Promise<boolean> {
  if (!o.sha256) return false; // 파일을 내려받지 못함(읽은 것이 없음)
  const { data: row } = await db.from(table).select("id, storage_path").eq("id", id).maybeSingle();
  if (!row || row.storage_path !== storagePath) return false;
  const { data, error } = await db.from(table).update(parseColumns(o, now)).eq("id", id).eq("storage_path", storagePath).select("id");
  if (error) console.error("saveParsed", table, error.message);
  return !error && (data?.length ?? 0) === 1;
}

/** 첨부 → 인용 대조용 근거(열쇠 file:N — 프롬프트의 <source key="file:N"> 봉투와 같음). 글은 자르지 않음 */
export function fileRefs(docs: MaterialDoc<MaterialKind>[]): KnowledgeRef[] {
  const unitTypeOf = (k: MaterialKind) => Object.values(MATERIAL_TABLES).find((t) => t.kind === k)!.unitType;
  return docs.map((d, i) => ({ key: `file:${i + 1}`, title: d.name, unitType: unitTypeOf(d.kind), text: d.text }));
}
