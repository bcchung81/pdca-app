import "server-only";

// 지표 목록의 초안 읽기(서버, 사용자 권한 RLS) — 초안 spec은 커서 목록 첫 그림이 기다리지 않게 Suspense 안에서만 부름(요청 안에서 한 번 — React.cache).

import { cache } from "react";
import { EVAL_YEAR, isEvalKind } from "../../../lib/evals/kinds.ts";
import { type PageFormat, readPageFormat } from "../../../lib/evals/page-format.ts";
import { type UnitTodos, draftPages, unitTodos } from "../../../lib/evals/overview.ts";
import { loadUnitSettings } from "../../../lib/evals/settings.ts";
import { readDraftSpec } from "../../../lib/reports/draft-recount.ts";
import { createClient } from "../../../lib/supabase/server.ts";

export interface UnitDraftView {
  id: string;
  label: string;
  name: string;
  assigned: number | null;
  /** none 초안(집필본) 없음 · broken 저장된 초안을 읽지 못함 */
  state: "none" | "broken" | "draft";
  pages: number | null;
  todos: UnitTodos | null;
}

export interface KindDrafts {
  ok: boolean;
  units: UnitDraftView[];
  /** eval_kind_settings.meta(쪽수 한도) */
  meta: unknown;
}

export const loadKindDraftsOnce = cache(async (kind: string): Promise<KindDrafts> => {
  if (!isEvalKind(kind)) return { ok: false, units: [], meta: null };
  const supabase = await createClient();
  const units = await loadUnitSettings(kind);
  const ids = units.map((u) => u.id);
  const [drafts, settings] = await Promise.all([
    ids.length ? supabase.from("eval_unit_drafts").select("eval_unit_id, spec").eq("year", EVAL_YEAR).in("eval_unit_id", ids) : Promise.resolve({ data: [] as Array<{ eval_unit_id: string; spec: unknown }>, error: null }),
    supabase.from("eval_kind_settings").select("meta, page_format").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle(),
  ]);
  const failed = drafts.error ?? settings.error;
  if (failed) {
    console.error("loadKindDrafts", kind, failed.message);
    return { ok: false, units: [], meta: null };
  }
  let fmt: PageFormat | null = null;
  try {
    fmt = readPageFormat(settings.data?.page_format);
  } catch {
    // 판형 값이 틀리면 작업대와 같이 화면 판면 기준
  }
  const specs = new Map((drafts.data ?? []).map((d) => [d.eval_unit_id, readDraftSpec(d.spec)]));
  return {
    ok: true,
    meta: settings.data?.meta ?? null,
    units: units.map((u) => {
      const read = specs.get(u.id);
      const spec = read?.spec ?? null;
      return {
        id: u.id,
        label: u.officialNo ?? u.id,
        name: u.name,
        assigned: u.pages,
        state: spec ? "draft" : read?.issue ? "broken" : "none",
        pages: draftPages(spec, fmt),
        todos: spec ? unitTodos(spec) : null,
      };
    }),
  };
});
