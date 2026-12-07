import { imagePendingText } from "../../app/(app)/materials/image-model.ts";

/** 확정 확인 창의 그림 판독 알림(2026-12-07 그림 판독): 확인 안 한 그림 수치가 있으면 한 줄 — 확정은 막지 않음. n이 없거나 0이면 안 그림 */
export function ImagePendingNote({ n, per = "수치" }: { n?: number; per?: "수치" | "그림" }) {
  const text = imagePendingText(n, per);
  if (!text) return null;
  return (
    <p role="note" className="rounded-md border border-warn bg-warn-bg px-3 py-2 text-xs leading-5 break-keep text-warn">
      {text}
    </p>
  );
}
