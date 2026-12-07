import "server-only";

import { parse } from "kordoc";
import { imageKeyOf } from "../../../lib/ai/image-reads.ts";
import { toWebImage } from "../../../lib/cards/hwp/image.ts";
import { SAFE_IMAGE_MIME, wholeFileMime } from "./image-model.ts";

// 그림 보기 라우트의 원본 찾기: 판독 구간 열쇠(lib/ai/image-reads.ts imageKeyOf)로 그 구간의 원본 그림을 파일에서 다시 꺼냄.
// 열쇠 약속(.team/imx/common.md §1): 그림 파일·스캔 PDF = 파일 바이트 해시(구간 하나), 문서 속 그림 = kordoc이 꺼낸 그림의 원래 바이트 해시(BMP를 PNG로 바꾸기 전).

export interface ImageOut {
  data: Uint8Array;
  mime: string;
}

/** 파일 바이트·이름·열쇠 → 보일 그림(웹용 — BMP는 PNG·JPEG). 그 열쇠의 그림이 없거나 브라우저가 못 보이는 형식(EMF·SVG 등)이면 null */
export async function findImage(bytes: Uint8Array, fileName: string, key: string): Promise<ImageOut | null> {
  if (imageKeyOf(bytes) === key) {
    const mime = wholeFileMime(fileName);
    if (!mime) return null;
    if (mime === "application/pdf") return { data: bytes, mime };
    const web = toWebImage(bytes, fileName, mime);
    return SAFE_IMAGE_MIME.has(web.mime) ? { data: web.data, mime: web.mime } : null;
  }
  const res = await parse(Buffer.from(bytes), { images: true });
  if (!res.success) return null;
  for (const img of res.images ?? []) {
    const raw = new Uint8Array(img.data);
    if (imageKeyOf(raw) !== key) continue;
    const web = toWebImage(raw, img.filename, img.mimeType);
    return SAFE_IMAGE_MIME.has(web.mime) ? { data: web.data, mime: web.mime } : null;
  }
  return null;
}
