import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { EVAL_YEAR, type EvalKind } from "../../../../lib/evals/kinds.ts";
import { type KindCopy, kindCopy } from "../../../../lib/evals/kind-copy.ts";
import { readReportUnit } from "../../../../lib/evals/kind-volume.ts";
import type { PageFormat } from "../../../../lib/evals/page-format.ts";
import { loadKindSettings, loadUnitSettings } from "../../../../lib/evals/settings.ts";
import { createClient } from "../../../../lib/supabase/server.ts";

// 평가구분 「한 권」 한글 내려받기(화면 그대로 — 2026-12-07) 사본 재료 읽기 — 사본 라우트(../html)·변환 라우트(hwpx)가 같이 씀.
// 그 평가구분의 쓰는 지표(loadUnitSettings — 지표 목록과 같은 순서) + 그 해 지표 초안 → kindCopy(lib/evals/kind-copy.ts), 판형(쪽 정의)은 평가구분 설정.
// 읽기는 로그인 사용자 권한(RLS), 평가구분 게이트(requireEvalReader)는 부르는 쪽

export type KindCopyLoad = { ok: false; status: 500; message: string } | { ok: true; supabase: SupabaseClient; copy: KindCopy; fmt: PageFormat };

export async function loadKindCopy(kind: EvalKind): Promise<KindCopyLoad> {
  const supabase = await createClient();
  const units = await loadUnitSettings(kind);
  const ids = units.map((u) => u.id);
  const [drafts, kindView] = await Promise.all([
    ids.length ? supabase.from("eval_unit_drafts").select("eval_unit_id, spec, updated_at").eq("year", EVAL_YEAR).in("eval_unit_id", ids) : Promise.resolve({ data: [], error: null }),
    loadKindSettings(kind),
  ]);
  if (drafts.error) {
    console.error("loadKindCopy", drafts.error.code ?? "", drafts.error.message);
    return { ok: false, status: 500, message: "지표 초안을 읽지 못했습니다." };
  }
  const byId = new Map((drafts.data ?? []).map((d) => [String(d.eval_unit_id), d]));
  const copy = kindCopy(
    units.map((u) => {
      const d = byId.get(u.id);
      return { id: u.id, sort: u.sort, officialNo: u.officialNo, name: u.name, draft: d ? { spec: d.spec, updatedAt: d.updated_at === null ? null : String(d.updated_at) } : null };
    }),
  );
  return { ok: true, supabase, copy, fmt: kindView?.pageFormat ?? {} };
}

/** 목록 머리 단추 재료: 평가구분 설정의 보고서 단위 원문(meta.reportUnit — 못 읽으면 빈 글 → 단추 없음) */
export async function loadReportUnit(kind: EvalKind): Promise<string> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("eval_kind_settings").select("meta").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle();
  if (error) {
    console.error("loadReportUnit", error.code ?? "", error.message);
    return "";
  }
  return readReportUnit(data?.meta);
}
