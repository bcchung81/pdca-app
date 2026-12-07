import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parse } from "kordoc";
import { jpegOnWhite, toWebImage } from "../cards/hwp/image.ts";
import { DESCRIBE_IMAGE_MAX_BYTES, isRetryableDescribeError } from "./describe.ts";
import { type ImageRead, readImageChecks } from "./image-reads.ts";
import { type ReadDeps, imageInfo, noDescribe, readAttachmentWith } from "./read-attachment.ts";
import { DESCRIBE_FEATURE, startAiRequest } from "./request-log.ts";
import { AttachmentError, MATERIAL_TABLES, type MaterialDoc, type MaterialKindOf, type MaterialRow, type MaterialTable, type ParseOutcome, materialState, priorImageReads, saveParsed } from "./material-text.ts";
import { AiUnavailableError, aiErrorMessage, aiProvider, callDescribe } from "./run.ts";
import { ATTACH_LABEL, isAttachableName } from "./writer.ts";

// 첨부(카드 전용 자료·보고서 추가자료·평가구분 자료 파일) 읽기. 한글(HWP·HWPX)·PDF·워드·엑셀을 kordoc으로 글(마크다운)로 바꾸고, 이미지와 글 없는 스캔 PDF는 그림 설명으로 글을 만듭니다(4단계).
// 2026-12-07 그림 판독: 문서 속 그림도 꺼내(kordoc images) 그림 설명으로 읽어 그 자리에 판독 구간으로 끼움(lib/ai/read-attachment.ts) — 수치는 사람이 확인하기 전까지 「확인 전」.
// 참고자료 설계 1단계: 올릴 때 한 번 읽어 전체 글을 저장하고(finish*Upload), AI 요청 때는 저장본만 씀 — 자르지 않음.
// 글이 있는 PDF는 글만 씁니다(D2 — 원본 문서로 보내지 않음). 그래서 API·CLI 두 경로와 숫자 대조가 같은 글을 봅니다. 판단은 lib/ai/read-attachment.ts(순수).

export { ATTACH_LABEL, AttachmentError };
export const isAttachable = isAttachableName;

/**
 * 문서 속 그림 → API가 받는 꼴: BMP는 PNG·JPEG 중 작은 쪽(lib/cards/hwp/image.ts toWebImage — 한글이 넣는 무압축 BMP), API 한도(5MB)를 넘으면 흰 바탕 JPEG로 줄임(jpegOnWhite).
 * 못 풀거나 줄여도 넘으면 null(그 그림은 건너뜀 — 자리 표시 그대로)
 */
function toApiImage(img: { filename: string; data: Uint8Array; mimeType: string }): { data: Uint8Array; mime: string } | null {
  const info = imageInfo(img.data);
  if (!info) return null;
  let web = info.type === "bmp" ? toWebImage(img.data, img.filename, "image/bmp") : { data: img.data, mime: `image/${info.type}` };
  if (web.mime === "image/bmp") return null; // 풀 수 없는 BMP(RLE 압축 등)
  if (web.data.byteLength > DESCRIBE_IMAGE_MAX_BYTES) {
    const small = web.mime === "image/png" || web.mime === "image/jpeg" ? jpegOnWhite(web.data, img.filename, DESCRIBE_IMAGE_MAX_BYTES) : null;
    if (!small) return null;
    web = small;
  }
  return { data: web.data, mime: web.mime };
}

/** 실제 의존성: kordoc(글 + 문서 속 그림) + 그림 설명(API 전용 — CLI로 돌면 unavailable → 보류) */
const realDeps: ReadDeps = {
  async kordoc(bytes) {
    const res = await parse(Buffer.from(bytes), { images: true });
    return res.success ? { ok: true, markdown: res.markdown, images: res.images ?? [] } : { ok: false, code: res.code ?? "형식 오류" };
  },
  toApiImage,
  async describe(input) {
    try {
      const c = await callDescribe(input);
      return { ok: true, description: c.description, model: c.model, usage: c.usage };
    } catch (e) {
      if (e instanceof AiUnavailableError) return { ok: false, unavailable: true, error: e.message };
      // 크레딧 부족·속도 제한·서버·연결·키 문제는 일시적이라 보류(나중에 다시), 첨부 자체가 받아들여지지 않는 오류만 실패로 굳힘
      const retry = isRetryableDescribeError({ status: e instanceof Anthropic.APIError ? e.status : undefined, message: e instanceof Error ? e.message : "", connection: e instanceof Anthropic.APIConnectionError });
      return { ok: false, unavailable: retry, error: `그림 설명을 만들지 못했습니다 — ${aiErrorMessage(e)}${retry ? " (나중에 다시 읽습니다)" : ""}` };
    }
  },
  isAttachable,
  attachLabel: ATTACH_LABEL,
};

/** 파일 하나 읽기 — 던지지 않고 실패도 결과로(올리기·요청을 막지 않고 「AI가 못 읽음」으로 표시). 호출 기록·한도 없음(연기 시험 스크립트용) */
export async function parseAttachment(bytes: Uint8Array, name: string): Promise<ParseOutcome> {
  return readAttachmentWith(bytes, name, realDeps);
}

/**
 * describe false = 그림 설명(외부 AI 호출)을 하지 않음 — 평가구분 자료의 「AI에 보내지 않음」 파일.
 * prior = 앞서 읽어 저장해 둔 판독(material-text.ts priorImageReads — 같은 그림은 다시 부르지 않고 그 글을 씀)
 */
export interface ParseOpts {
  describe?: boolean;
  prior?: ReadonlyMap<string, ImageRead>;
}

/**
 * 로그인 사용자 이름으로 파일 하나 읽기: 그림 설명 한 번(그림 파일·스캔 문서 한 벌, 문서 속 그림 한 장)마다 부르기 전에 호출 기록을 시작하고
 * (start_ai_request — 그림 설명 한도 DESCRIBE_LIMITS), 한도에 걸리거나 기록을 못 남기면 AI를 부르지 않고 보류(pending — 요청 때 다시 읽음).
 * 부른 호출은 돌아오자마자 끝맺기로 남김(성공이면 모델·토큰, 실패면 오류 — 본문은 저장 안 함, 답 검사(글자 수)는 기록 뒤).
 * opts.describe가 false(「AI에 보내지 않음」 파일)면 kordoc으로만 읽고 그림 설명은 부르지도 기록하지도 않음
 */
async function parseLogged(supabase: SupabaseClient, bytes: Uint8Array, name: string, cardId: string | null, opts: ParseOpts = {}): Promise<ParseOutcome> {
  const read = { prior: opts.prior };
  if (opts.describe === false) return readAttachmentWith(bytes, name, { ...realDeps, describe: noDescribe }, read);
  const deps: ReadDeps = {
    ...realDeps,
    async describe(input) {
      if (aiProvider() !== "api") return realDeps.describe(input); // CLI 경로는 AI를 부르지 않고 보류만(기록·한도 없음)
      const s = await startAiRequest(supabase, { cardId, feature: DESCRIBE_FEATURE });
      if (!s.ok) return { ok: false, unavailable: true, error: `그림 설명을 미뤘습니다 — ${s.message} (요청 때 다시 읽습니다)` };
      const r = await realDeps.describe(input);
      await s.finish(r.ok ? { status: "ok", model: r.model, usage: r.usage } : { status: "error", error: r.error });
      return r;
    },
  };
  return readAttachmentWith(bytes, name, deps, read);
}

/** 저장소에 올린 파일을 사용자 권한으로 내려받아 읽기(그림 설명은 그 사용자의 호출 기록·한도 안에서 — cardId는 기록에 남길 과제, opts.prior는 앞선 판독) */
export async function parseStored(supabase: SupabaseClient, bucket: string, path: string, name: string, cardId: string | null = null, opts: ParseOpts = {}): Promise<ParseOutcome> {
  const { data: blob, error } = await supabase.storage.from(bucket).download(path);
  if (error || !blob) return { status: "failed", text: "", error: "저장소에서 파일을 읽지 못했습니다", sha256: "" };
  return parseLogged(supabase, new Uint8Array(await blob.arrayBuffer()), name, cardId, opts);
}

/**
 * 등록된 첨부 행 하나를 저장소에서 사용자 권한으로 내려받아 읽고, 읽은 결과를 같은 사용자 권한으로 그 행에 저장(saveParsed — 읽은 글 칸만,
 * 그 행이 보이고 경로가 같을 때만, 쓰기 판정은 RLS — 20261117170000). 저장 실패(잠긴 근거·쓰기 권한 없음·DB 오류)는 기록만 하고 읽은 결과는 돌려줌
 */
export async function parseAndStore(supabase: SupabaseClient, table: MaterialTable, row: { id: string; storage_path: string; file_name: string }, cardId: string | null = null, opts: ParseOpts = {}): Promise<ParseOutcome> {
  const o = await parseStored(supabase, MATERIAL_TABLES[table].bucket, row.storage_path, row.file_name, cardId, opts);
  if (!o.sha256) return o;
  if (!(await saveParsed(supabase, table, row.id, row.storage_path, o))) console.error("parseAndStore", table, "저장 안 됨(읽을 수 없는 행·경로 다름·잠김·쓰기 권한 없음·DB 오류)"); // 다음 요청에서 다시 읽음
  return o;
}

/**
 * 요청 때 첨부 글 모으기(행 순서대로). 저장본이 같은 판이면 그대로 쓰고, 아직 안 읽었거나 판이 다르면 읽어서 저장합니다(parseAndStore).
 * 못 읽은 자료는 failed로 돌려줌.
 */
export async function loadMaterialTexts<T extends MaterialTable>(
  supabase: SupabaseClient,
  table: T,
  rows: MaterialRow[],
): Promise<{ docs: MaterialDoc<MaterialKindOf<T>>[]; failed: Array<{ id: string; name: string; error: string }> }> {
  const kind = MATERIAL_TABLES[table].kind as MaterialKindOf<T>;
  const docs: MaterialDoc<MaterialKindOf<T>>[] = [];
  const failed: Array<{ id: string; name: string; error: string }> = [];
  for (const r of rows) {
    const id = String(r.id);
    const state = materialState(r);
    const checks = readImageChecks(r.image_reads);
    const imageChecks = Object.keys(checks).length ? { imageChecks: checks } : {};
    if (state === "ready") {
      docs.push({ id, kind, name: r.file_name, text: r.parsed_text ?? "", ...imageChecks });
      continue;
    }
    if (state === "failed") {
      failed.push({ id, name: r.file_name, error: r.parse_error ?? "읽지 못했습니다" });
      continue;
    }
    // 읽어서 저장(parseAndStore — 같은 파일·같은 판이면 누가 일으켜도 같은 글, 저장은 그 자료를 쓸 수 있는 사람만). 저장 실패는 무시 — 다음 요청에서 다시 읽음.
    // 보류(pending)도 저장해 사유를 보이되 같은 판이어도 요청 때 다시 읽어 봄. 그림 설명은 이 사용자의 호출 기록·그림 설명 한도 안에서 — 한도에 걸리면 보류.
    // 문서 속 그림 보류(판 꼬리 PENDING_IMAGES_SUFFIX)·판이 바뀐 저장본은 앞서 읽은 같은 그림의 판독 글을 그대로 씀(prior — 다시 부르지 않고 사람 확인도 유효)
    const o = await parseAndStore(supabase, table, { id, storage_path: r.storage_path, file_name: r.file_name }, null, { prior: priorImageReads(r) });
    if (o.status === "parsed") docs.push({ id, kind, name: r.file_name, text: o.text, ...imageChecks });
    else failed.push({ id, name: r.file_name, error: o.error ?? "읽지 못했습니다" });
  }
  return { docs, failed };
}

/** 이 컴퓨터의 파일을 첨부처럼 읽기(연기 시험 스크립트 전용) — 못 읽으면 AttachmentError */
export async function readAttachment(bytes: Uint8Array, name: string, kind: MaterialDoc["kind"] = "card"): Promise<MaterialDoc> {
  const o = await parseAttachment(bytes, name);
  if (o.status !== "parsed") throw new AttachmentError(`「${name}」 — ${o.error}`);
  return { id: name, kind, name, text: o.text };
}
