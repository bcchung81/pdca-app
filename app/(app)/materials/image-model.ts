// 그림 판독 확인 화면·칩·라우트가 함께 쓰는 순수 판정(2026-12-07 그림 판독 — 사람 확인). 입출력 없음.
// 판독 구간 글 형식·확인 판정은 lib/ai/image-reads.ts(약속 모듈)를 그대로 쓰고, 여기는 요청 값 검사·화면 문구만 둡니다.
// 칩·확인 단추(클라이언트)도 불러오므로 node:crypto를 쓰는 image-reads.ts를 불러오지 않음 — 상태 세기는 image-status.ts.

import type { MaterialTable } from "../../../lib/ai/material-text.ts";

/** 그림 판독 칸이 있는 첨부 표(마이그레이션 20261207120000 — 세 표 같게) */
export const IMAGE_TABLES = ["card_materials", "report_materials", "eval_materials"] as const satisfies readonly MaterialTable[];

export const isImageTable = (v: unknown): v is MaterialTable => typeof v === "string" && (IMAGE_TABLES as readonly string[]).includes(v);
/** 첨부 행 id(세 표 모두 uuid) */
export const isMaterialId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
/** 구간 열쇠(그림 바이트 sha256 앞 16자 — imageKeyOf) */
export const isImageKey = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{16}$/.test(v);

/** 확인 동작 — DB rpc material_image_check의 p_action과 같은 값 */
export const IMAGE_CHECK_ACTIONS = ["confirm", "edit", "clear"] as const;
export type ImageCheckAction = (typeof IMAGE_CHECK_ACTIONS)[number];
export const isImageCheckAction = (v: unknown): v is ImageCheckAction => typeof v === "string" && (IMAGE_CHECK_ACTIONS as readonly string[]).includes(v);

/** 사람이 고친 글 상한(DB rpc와 같은 값) */
export const IMAGE_EDIT_MAX = 8000;

/** 상태 라우트 한 번에 받는 자료 수 */
export const IMAGE_STATUS_IDS_MAX = 50;

/** 파일 한 건의 판독 구간 수 — total = 구간(같은 그림이 두 번 나와도 하나), pending = 그중 유효한 확인이 없는 것 */
export interface ImageStatus {
  total: number;
  pending: number;
}

/** 파일 줄 칩 글 — 구간이 없으면 null(칩을 그리지 않음) */
export function imageChipLabel(s: ImageStatus): string | null {
  if (s.total === 0) return null;
  return s.pending > 0 ? `그림 판독 ${s.total} · 확인 전 ${s.pending}` : `그림 판독 ${s.total} · 확인됨`;
}

/**
 * 확인 페이지에 판독 구간이 없을 때의 빈 상태(2026-12-07 사용자 화면 검토 #8) — 아직 안 읽음·읽지 못함·그림 없음을 가름.
 * state는 저장본 상태(lib/ai/material-text.ts materialState): stale = 판이 낮거나 그림 판독 보류(다음 AI 요청 때 다시 읽음)
 */
export function emptyImageNote(state: "ready" | "failed" | "stale", error: string | null): { title: string; body: string } {
  if (state === "stale") return { title: "아직 읽지 않음", body: "다음 AI 요청 때 이 파일을 읽습니다 — 읽은 판이 낮거나 그림 판독이 보류된 파일입니다." };
  if (state === "failed") return { title: "읽지 못함", body: `사유: ${error?.trim() || "남은 사유 없음"}` };
  return { title: "판독할 그림 없음", body: "읽은 결과 그림이 없거나 그림에 글자·수치가 없어 확인할 것이 없습니다." };
}

/**
 * 과제별 초안·지표 초안 도구줄의 「그림 판독 · 확인 전 N」 칩(2026-12-07 사용자 화면 검토 #13) — 확인 전 수치가 없으면 null(칩 없음, 예전 출력 그대로).
 * href = 확인 전 파일의 첫 확인 페이지(없으면 링크 없이)
 */
export function imagePendingChip(p: { count: number; href: string | null } | undefined): { text: string; title: string; href: string | null } | null {
  if (!p || p.count <= 0) return null;
  return { text: `그림 판독 · 확인 전 ${p.count}`, title: "미리보기의 주황 점선: 그림에서 읽은 수치 — 원본 그림과 대조해 확인", href: p.href };
}

/** 확인 페이지 주소(돌아갈 주소는 쓰는 쪽이 withReturn으로 붙임) */
export const imageCheckHref = (table: MaterialTable, id: string): string => `/materials/check?table=${table}&id=${id}`;

/** 그림 보기 라우트 주소 */
export const imageViewHref = (table: MaterialTable, id: string, key: string): string => `/materials/image?table=${table}&id=${id}&key=${key}`;

export const SEGMENT_STATE_LABEL = { pending: "확인 전", confirmed: "확인됨", edited: "고침" } as const;

/** 판독 글을 수치·나머지 조각으로(화면이 수치를 굵게) — 숫자로 시작해 숫자·쉼표·점·%가 이어지는 덩이 */
export function numberParts(text: string): Array<{ text: string; num: boolean }> {
  const out: Array<{ text: string; num: boolean }> = [];
  let at = 0;
  for (const m of text.matchAll(/\d(?:[\d,.]*\d)?%?/g)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), num: false });
    out.push({ text: m[0], num: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), num: false });
  return out;
}

/** 파일 통째가 구간 하나(그림 파일·스캔 PDF)일 때 내보낼 형식 — 브라우저가 안전하게 보이는 그림과 PDF만(SVG 등은 null) */
const WHOLE_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", pdf: "application/pdf" };
export const wholeFileMime = (fileName: string): string | null => WHOLE_MIME[fileName.toLowerCase().split(".").pop() ?? ""] ?? null;

/** 그림 보기 라우트가 내보내는 그림 형식(웹용으로 바꾼 뒤) — 나머지(EMF·WMF·SVG 등)는 보이지 않음 */
export const SAFE_IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** 상태 라우트 ids 값 → 자료 id(꼴이 맞는 것만, 중복 없이, 상한까지) */
export const parseMaterialIds = (raw: string | null): string[] => [...new Set((raw ?? "").split(",").filter(isMaterialId))].slice(0, IMAGE_STATUS_IDS_MAX);

/** 확정 확인 창의 그림 판독 알림 글(확정은 막지 않음) — n이 없거나 0이면 null */
export const imagePendingText = (n?: number, per: "수치" | "그림" = "수치"): string | null =>
  n ? `확인 안 한 ${per === "그림" ? `그림 ${n}장(판독 수치)` : `그림 수치 ${n}개`} — 원본 그림과 대조해 주세요(확정은 됩니다)` : null;

/** 확인을 쓰지 못했을 때(rpc가 false — 권한 없음·확정한 초안의 근거·판독 구간에 없는 그림) */
export const CHECK_REFUSED = "확인을 저장하지 못했습니다 — 이 자료를 고칠 수 있는 사람만 확인하고, 확정한 초안이 근거로 쓴 자료는 확정을 푼 뒤 확인합니다.";
