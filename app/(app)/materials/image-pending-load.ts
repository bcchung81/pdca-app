// 그림 판독 확인 전 세기(서버 — 할 일 「그림 수치 확인」·부서 확정 창, 2026-12-07 그림 판독). 사용자 권한(RLS)으로 판독 구간 요약·확인 칸만 읽음(읽은 글 전문은 옮기지 않음).
// 셈은 app/(app)/materials/image-status.ts imageStatus(상태 라우트와 같음). 확인 페이지 주소는 image-model.ts imageCheckHref.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { MaterialTable } from "../../../lib/ai/material-text.ts";
import { withReturn } from "../../../lib/nav/return-to.ts";
import { imageCheckHref } from "./image-model.ts";
import { imageStatus } from "./image-status.ts";

export interface ImagePendingFile {
  table: MaterialTable;
  id: string;
  name: string;
  /** 같은 파일 행의 카드(card_materials만) — 부서 허브가 보고서별로 모음 */
  cardId?: string;
  total: number;
  pending: number;
}

/** 표마다 고른 id의 판독 수(구간이 있는 파일만, 파일 이름 순) — 못 읽으면 그 표는 건너뜀(화면을 막지 않음) */
export async function loadImagePending(supabase: SupabaseClient, groups: ReadonlyArray<{ table: MaterialTable; ids?: readonly string[]; cardIds?: readonly string[] }>): Promise<ImagePendingFile[]> {
  const out: ImagePendingFile[] = [];
  await Promise.all(
    groups.map(async (g) => {
      const ids = [...new Set(g.ids ?? [])];
      const cardIds = [...new Set(g.cardIds ?? [])];
      if (!ids.length && !cardIds.length) return;
      const cols = g.table === "card_materials" ? "id, file_name, card_id, image_segments, image_reads" : "id, file_name, image_segments, image_reads";
      const q = supabase.from(g.table).select(cols);
      const { data, error } = await (cardIds.length ? q.in("card_id", cardIds) : q.in("id", ids));
      if (error) return void console.error("loadImagePending", g.table, error.message);
      for (const r of (data ?? []) as unknown as Array<Record<string, unknown>>) {
        const s = imageStatus(r.image_segments, r.image_reads);
        if (s.total) out.push({ table: g.table, id: String(r.id), name: String(r.file_name), ...(r.card_id ? { cardId: String(r.card_id) } : {}), ...s });
      }
    }),
  );
  return out.sort((a, b) => a.name.localeCompare(b.name, "ko") || a.id.localeCompare(b.id));
}

/** 할 일 「그림 수치 확인」 줄(lib/reports/draft-thread.ts TodoInput.imageChecks) — 확인 전이 있는 파일만, 링크는 확인 페이지(돌아올 주소 from) */
export const imageCheckTodos = (files: readonly ImagePendingFile[], from: string) =>
  files.filter((f) => f.pending > 0).map((f) => ({ name: f.name, pending: f.pending, total: f.total, href: withReturn(imageCheckHref(f.table, f.id), from) }));
