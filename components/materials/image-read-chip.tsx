"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { type ImageStatus, imageCheckHref, imageChipLabel } from "../../app/(app)/materials/image-model.ts";
import type { MaterialTable } from "../../lib/ai/material-text.ts";
import { withReturn } from "../../lib/nav/return-to.ts";
import { Tag } from "../ui/kit";

/**
 * 파일 줄의 그림 판독 칩(2026-12-07 그림 판독): 「그림 판독 N · 확인 전 M」(모두 확인하면 「그림 판독 N · 확인됨」), 누르면 확인 페이지(돌아올 주소 = 지금 화면).
 * 수는 스스로 GET /materials/image-status로 읽음(목록 서버 로더를 고치지 않으려는 것 — 사용자 권한). 판독 구간이 없는 파일·못 읽으면 아무것도 안 그림
 */
export function ImageReadChip({ table, id }: { table: MaterialTable; id: string }) {
  const [status, setStatus] = useState<ImageStatus | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/materials/image-status?table=${table}&ids=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { items?: Record<string, ImageStatus> } | null) => {
        if (live) setStatus(j?.items?.[id] ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [table, id]);
  const label = status ? imageChipLabel(status) : null;
  if (!status || !label) return null;
  // 서버 렌더·첫 그리기에는 칩이 없음(수를 받은 뒤에만 그림) — 그래서 지금 주소를 그릴 때 읽어도 하이드레이션이 어긋나지 않음
  const here = `${window.location.pathname}${window.location.search}`;
  return (
    <Link href={withReturn(imageCheckHref(table, id), here)} className="shrink-0 no-underline" title="AI가 그림을 보고 적은 수치 — 원본 그림과 대조해 확인한 것만 숫자 근거가 됩니다">
      <Tag tone={status.pending > 0 ? "warn" : "link"}>{label}</Tag>
    </Link>
  );
}
