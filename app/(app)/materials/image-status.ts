// 그림 판독 확인 상태 세기(순수 — 서버 라우트·확인 페이지용). lib/ai/image-reads.ts(node:crypto)를 불러오므로 클라이언트 부품은 image-model.ts만 씀.

import { type ImageChecks, type ImageRead, pendingSegments, readImageChecks, readImageSegmentMeta, validCheck } from "../../../lib/ai/image-reads.ts";
import type { ImageStatus } from "./image-model.ts";

/** DB 값(image_segments·image_reads jsonb) → 파일 한 건의 판독 수 */
export function imageStatus(segments: unknown, reads: unknown): ImageStatus {
  const meta = readImageSegmentMeta(segments);
  const keys = new Set(meta.map((m) => m.key));
  const pending = new Set(pendingSegments(meta, readImageChecks(reads)).map((m) => m.key));
  return { total: keys.size, pending: pending.size };
}

/** 구간 하나의 확인 상태 — 확인 전·확인됨·고침. stale = 확인했지만 그 뒤 판독 글이 바뀌어 확인이 무효(다시 확인 필요) */
export function segmentState(seg: Pick<ImageRead, "key" | "text">, checks: ImageChecks): { state: "pending" | "confirmed" | "edited"; stale: boolean; text?: string } {
  const c = validCheck(seg, checks);
  if (!c) return { state: "pending", stale: Boolean(checks[seg.key]) };
  return c.status === "edited" ? { state: "edited", stale: false, text: c.text } : { state: "confirmed", stale: false };
}

