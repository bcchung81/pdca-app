import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvalLedgerRow } from "../../../../lib/evals/match.ts";
import { evFileViews } from "../../../../lib/evals/file-sections.ts";
import type { EvalKind } from "../../../../lib/evals/kinds.ts";
import { evBuildWithout } from "../../../../lib/evals/known.ts";
import { evModelText } from "../../../../lib/evals/materials.ts";
import { evalLens } from "../../../../lib/evals/lens.ts";
import type { UnitSettingsView } from "../../../../lib/evals/settings.ts";
import type { LensRef } from "../../../../lib/reports/lens.ts";
import { evSourceIds } from "../../../../lib/reports/draft-recount.ts";
import type { UnitKnownBuild } from "../../../../lib/reports/draft-recount-queries.ts";
import type { ReportSectionSpec } from "../../../../lib/reports/section.ts";
import type { DraftRow, EditRow } from "../../reports/cards/[uid]/load.ts";
import type { StoredMatch } from "../settings/match-model.ts";
import type { EvalMaterialItem } from "../../../../components/evals/file-row";
import { loadEvSiblings } from "../prepare-unit.ts";

/**
 * 재료 목록·재료 크기에 보이는 「보내는 글」 글자 수(파일 id → 글자 수): 요청과 같은 정리(절 나누기 lib/evals/file-sections.ts + 표 평탄화 — materials.ts evModelText).
 * 이 지표·공통 파일 중 읽은 것만 글을 읽음(화면을 그릴 때마다 한 번). 못 읽으면 null — 화면은 저장된 글자 수(parsed_chars) 그대로
 */
export async function loadSentChars(supabase: SupabaseClient, unit: UnitSettingsView, kind: EvalKind, year: number, items: readonly EvalMaterialItem[]): Promise<Map<string, number> | null> {
  const mine = items.filter((m) => (m.unitId === null || m.unitId === unit.id) && !m.aiExcluded && m.chars !== null);
  if (!mine.length) return new Map();
  try {
    const [{ data, error }, sibs] = await Promise.all([supabase.from("eval_materials").select("id, parsed_text").in("id", mine.map((m) => m.id)), loadEvSiblings(supabase, kind, year)]);
    if (error) throw new Error(error.message);
    const text = new Map((data ?? []).map((r) => [String(r.id), typeof r.parsed_text === "string" ? r.parsed_text : null]));
    const files = mine.flatMap((m) => {
      const t = text.get(m.id);
      return t == null ? [] : [{ id: m.id, text: t, unitId: m.unitId, evalNo: m.evalNo ?? 0 }];
    });
    const views = evFileViews(files, unit, sibs);
    return new Map(files.map((f) => [f.id, evModelText(f, views.get(f.id)).length]));
  } catch (e) {
    console.error("loadSentChars", unit.id, e);
    return null;
  }
}

/** 이 지표 × 연도의 초안 행(eval_unit_drafts — 카드 초안 행과 같은 칸 + 확정 칸) */
export interface UnitDraftRow extends DraftRow {
  confirmed_at: string | null;
  confirmed_by: string | null;
}

const DRAFT_COLS = "spec, warnings, unknown_numbers, model, source_rev, updated_at, outline, outline_status, outline_warnings, outline_model, outline_at, outline_approved_at, confirmed_at, confirmed_by";

/** 지표 초안 행(없으면 null). 사용자 권한(RLS) */
export async function loadUnitDraft(supabase: SupabaseClient, unitId: string, year: number): Promise<UnitDraftRow | null> {
  const { data, error } = await supabase.from("eval_unit_drafts").select(DRAFT_COLS).eq("eval_unit_id", unitId).eq("year", year).maybeSingle();
  if (error) console.error("loadUnitDraft", error.code ?? "", error.message);
  return (data ?? null) as UnitDraftRow | null;
}

/** 블록 고치기 이력(대화 차례 — 직접 고침은 lib/reports/draft-thread.ts가 뺌, 자동 저장마다 한 줄이라 넉넉히 읽음) */
export async function loadUnitEdits(supabase: SupabaseClient, unitId: string, year: number): Promise<EditRow[]> {
  const { data, error } = await supabase.from("eval_unit_draft_edits").select("id, block_index, kind, request, created_at, ref_id").eq("eval_unit_id", unitId).eq("year", year).order("created_at", { ascending: false }).limit(80);
  if (error) console.error("loadUnitEdits", error.code ?? "", error.message);
  return (data ?? []) as EditRow[];
}

/** 확정 매칭 과제의 원장(rpc eval_card_ledgers — 평가담당·성과관리팀·관리자만 받음, 금기 4: 원장 JSON만). 확정이 없거나 못 읽으면 빈 목록 */
export async function loadMatchedLedgers(supabase: SupabaseClient, matches: readonly StoredMatch[]): Promise<EvalLedgerRow[]> {
  const ids = [...new Set(matches.filter((m) => m.status === "confirmed").map((m) => m.cardId))];
  if (!ids.length) return [];
  const { data, error } = await supabase.rpc("eval_card_ledgers", { p_ids: ids });
  if (error || !Array.isArray(data)) {
    if (error) console.error("loadMatchedLedgers", error.code ?? "", error.message);
    return [];
  }
  return data as EvalLedgerRow[];
}

/** 평가 관점 조각(지표 평가 기준 + 전년 평가의견) — 준비 함수와 같은 입력(지표 findings + 평가구분 meta.findings). 못 읽으면 빈 목록 */
export async function loadUnitLens(supabase: SupabaseClient, unit: UnitSettingsView, kind: string, year: number): Promise<LensRef[]> {
  const [u, k] = await Promise.all([
    supabase.from("eval_unit_settings").select("findings").eq("eval_unit_id", unit.id).eq("year", year).maybeSingle(),
    supabase.from("eval_kind_settings").select("meta").eq("kind", kind).eq("year", year).maybeSingle(),
  ]);
  const meta = (k.data?.meta ?? {}) as { findings?: unknown };
  try {
    return evalLens({ id: unit.id, name: unit.name, definition: unit.definition, method: unit.method, scoreRaw: unit.scoreRaw, evals: unit.evals, findings: u.data?.findings ?? [] }, { findings: meta.findings ?? [] });
  } catch (e) {
    console.error("loadUnitLens", unit.id, e);
    return [];
  }
}

/**
 * 다시 세기의 숫자 근거 조립(만들 때와 같은 evBuild 하나 — 준비 함수도 같은 함수를 부름). 초안이 쓴 파일 중 지금 「AI에 보내지 않음」인 것은 만들 때(prepareUnitDraft)처럼 뺌.
 * 그 칸을 읽지 못하면 조립이 던져 「없는 숫자 확인 불가」(막힘). 던지지 않음
 */
export async function loadUnitBuild(supabase: SupabaseClient, spec: ReportSectionSpec): Promise<UnitKnownBuild> {
  let excluded: Set<string> | null = new Set();
  try {
    const { files } = evSourceIds(spec);
    if (files.length) {
      const { data, error } = await supabase.from("eval_materials").select("id").eq("ai_excluded", true).in("id", files);
      if (error) throw new Error(error.message);
      excluded = new Set((data ?? []).map((r) => String(r.id)));
    }
  } catch (e) {
    console.error("loadUnitBuild", e);
    excluded = null;
  }
  const build = evBuildWithout(excluded);
  return (x) => build({ unit: x.unit, files: x.files, ledgers: x.ledgers });
}
