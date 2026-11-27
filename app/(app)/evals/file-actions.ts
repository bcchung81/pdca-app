"use server";

import { randomUUID } from "node:crypto";
import { isDescribedText } from "../../../lib/ai/describe.ts";
import { parseAndStore } from "../../../lib/ai/attachments.ts";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../lib/auth/preview.ts";
import { requireEvalManager } from "../../../lib/evals/access.ts";
import {
  EVAL_AI_ACK_MSG,
  EVAL_MATERIALS_BUCKET,
  EVAL_MATERIAL_MAX_BYTES,
  type EvalMaterialFields,
  type EvalMaterialTarget,
  checkEvalMaterialFields,
  evalMaterialNameProblem,
  evalMaterialPath,
  isEvalDocType,
  isEvalMaterialPath,
  isScannedFile,
  unitInKind,
} from "../../../lib/evals/files.ts";
import { type EstChange, type SizeRow, blockedRows, sizeRows } from "../../../lib/evals/estimate.ts";
import { overMessage } from "../../../lib/evals/scope-view.ts";
import { EVAL_YEAR, type EvalKind, evalKindOfUnit, isEvalKind } from "../../../lib/evals/kinds.ts";
import { type EvScope, checkScope, homeOf, scopeColumn, scopeOfRow } from "../../../lib/evals/scope.ts";
import { safeExt } from "../../../lib/reports/model.ts";
import { removeObjects } from "../../../lib/storage/remove.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { loadKindEstimates } from "./estimate-load.ts";

// 평가구분 자료 파일(eval-materials/<ce|sg>/<지표 id 또는 common>/<uuid>.<확장자>): 올리기 시작·등록·칸 고치기·지우기.
// 카드 전용 자료(cards/materials-actions.ts)와 같은 흐름 — 서명 업로드(components/ui/file-drop.tsx) → 등록 때 kordoc으로 한 번 읽어 전체 글 저장(parseAndStore).
// 모든 액션은 맨 앞에서 부서 화면 보기 쓰기를 막고(previewWriteBlocked) 평가담당·관리자만 받음(requireEvalManager — 성과관리팀은 보기만). 최종 판정은 RLS(is_eval_manager).
// 자료 규칙(종류·근거·평가내용·경로)은 lib/evals/files.ts(순수, 화면과 같은 함수).
// 「AI에 보내지 않음」(ai_excluded): 그림 설명(외부 AI 호출)도 하지 않고 숫자 근거를 켤 수 없음. 올릴 때 외부 AI 확인은 켠 파일에는 받지 않음(보내지 않으니 확인할 것이 없음) —
// 대신 나중에 끄는 순간 받음(updateEvalMaterial aiAck — 확인 없이 올린 파일이 확인 없이 AI로 가지 않게).
// 범위(unit_ids — lib/evals/scope.ts, 2026-11-27 XFILE §3.3): 한 파일을 여러 지표·공통에 지정. 저장 경로(올린 자리 eval_unit_id)는 범위의 첫 지표(homeOf)·공통이면 common.
// 저장 전 크기 검사(§14 Q1·Q2): 범위·종류·「AI에 보내지 않음」을 바꾸거나 새로 올리면 지표별 요청 크기(실제 요청 조립 함수 — estimate-load.ts)를 다시 세어
// 상한(INPUT_BUDGET)을 넘고 커지는 지표가 생기면 저장하지 않음(올린 파일은 행·파일을 지움), 80%를 넘는 지표는 알림(near). 못 세면 막지 않음 — 마지막 방어는 요청 때 checkBudget.

type Result = { ok: true } | { ok: false; message: string };
const NO_RIGHT = "평가담당·관리자만 자료를 올리고 고칩니다.";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** 그 해 이 평가구분의 활성 지표 id(범위 검사)와 크기 표 이름 */
async function activeUnits(supabase: Supabase, kind: EvalKind): Promise<{ ids: string[]; label: (id: string) => string }> {
  const { data } = await supabase.from("eval_unit_settings").select("eval_unit_id, unit:eval_units!inner(name)").eq("year", EVAL_YEAR).eq("active", true);
  const names = new Map(((data ?? []) as unknown as Array<{ eval_unit_id: string; unit: { name?: string } | null }>).filter((r) => evalKindOfUnit(r.eval_unit_id) === kind).map((r) => [r.eval_unit_id, r.unit?.name ?? ""]));
  return { ids: [...names.keys()], label: (id) => [id, names.get(id) ?? ""].filter(Boolean).join(" ") };
}

/** 사람이 보낸 범위 값 → 검사할 값: 안 보냄 undefined(그대로) · null·빈 배열 = 평가구분 공통 · 배열 = 지표들 */
const askedScope = (ids: readonly string[] | null | undefined): readonly string[] | null | undefined => (ids === undefined ? undefined : ids === null || ids.length === 0 ? null : ids);

/** 크기를 다시 셀 지표: 범위들에 든 지표, 공통이 하나라도 있으면 전부(undefined) */
const unitsOf = (...ss: EvScope[]): string[] | undefined => (ss.some((s) => s === null) ? undefined : [...new Set(ss.flatMap((s) => s ?? []))]);

/**
 * 저장 전 크기 검사 — change를 가정한 지표별 지금 → 바꾼 뒤 표와 막는 지표(blockedRows: 넘고 커진 것). reverse면 change가 「바꾼 뒤 → 지금」을 뜻함
 * (올린 파일은 이미 등록·읽기가 끝나 DB 쪽이 바꾼 뒤라 「그 파일을 뺀 값」을 가정으로 셈). 못 세면 빈 표(막지 않음)
 */
async function sizeCheck(supabase: Supabase, kind: EvalKind, change: EstChange, only: readonly string[] | undefined, label: (id: string) => string, reverse = false): Promise<{ rows: SizeRow[]; blocked: SizeRow[] }> {
  const est = await loadKindEstimates(supabase, kind, EVAL_YEAR, change, only);
  if (!est.ok) {
    console.error("eval material sizeCheck", kind, "요청 크기를 세지 못함 — 막지 않음");
    return { rows: [], blocked: [] };
  }
  const rows = reverse ? sizeRows(est.after, est.before, label) : sizeRows(est.before, est.after, label);
  return { rows, blocked: blockedRows(rows) };
}

/** 대상 지표의 설정(평가내용 수·사업 방식) — 그 해 설정 행이 없으면 null. 평가구분 공통이면 target null */
async function targetOf(supabase: Supabase, unitId: string | null): Promise<{ found: boolean; target: EvalMaterialTarget | null }> {
  if (unitId === null) return { found: true, target: null };
  const { data } = await supabase.from("eval_unit_settings").select("evals, meta").eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle();
  if (!data) return { found: false, target: null };
  const meta = (data.meta ?? {}) as { itemMode?: unknown };
  return { found: true, target: { itemMode: meta.itemMode === "project" ? "project" : "criteria", evalCount: Array.isArray(data.evals) ? data.evals.length : 0 } };
}

/** 올리기 시작: 서명 업로드 주소. unitId null = 평가구분 공통 파일 */
export async function startEvalMaterialUpload(kind: string, unitId: string | null, fileName: string, bytes: number): Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!isEvalKind(kind) || !unitInKind(kind, unitId)) return { ok: false, message: "평가구분·지표가 올바르지 않습니다." };
  if (!(await requireEvalManager(kind))) return { ok: false, message: NO_RIGHT };
  if (!fileName || bytes <= 0) return { ok: false, message: "파일을 골라 주세요." };
  const nameProblem = evalMaterialNameProblem(fileName);
  if (nameProblem) return { ok: false, message: nameProblem };
  if (bytes > EVAL_MATERIAL_MAX_BYTES) return { ok: false, message: "파일은 50MB 이하만 올릴 수 있습니다." };
  const supabase = await createClient();
  if (!(await targetOf(supabase, unitId)).found) return { ok: false, message: "지표를 찾을 수 없습니다." };
  const path = evalMaterialPath(kind, unitId, randomUUID(), safeExt(fileName));
  const { data, error } = await supabase.storage.from(EVAL_MATERIALS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, message: "올릴 수 없습니다(그 평가구분의 평가담당만 올립니다)." };
  return { ok: true, path: data.path, token: data.token };
}

/** 등록 입력 — 서명 업로드가 준 경로·파일 + 사람이 고른 칸 + 외부 AI 확인 */
export interface EvalMaterialUpload extends EvalMaterialFields {
  kind: string;
  /** null = 평가구분 공통 */
  unitId: string | null;
  path: string;
  fileName: string;
  bytes: number;
  /** 원본 / 스캔 — 스캔이면 근거를 켤 수 없음(이미지 파일은 늘 스캔) */
  scanned: boolean;
  /** 민감도(일반 false / 민감 true) — 표시만, AI에는 그대로 씀 */
  sensitive: boolean;
  /** 「AI에 보내지 않음」 — 켜면 근거를 켤 수 없고 그림 설명도 만들지 않음 */
  aiExcluded: boolean;
  /** 「이 파일의 글 전체가 외부 AI로 보내짐」을 확인함(P15) — 아니면 등록하지 않음(aiExcluded면 보지 않음) */
  aiAck: boolean;
}

/**
 * 올린 파일을 목록에 등록하고 kordoc으로 한 번 읽어 전체 글을 저장(카드 첨부와 같은 함수). 못 읽어도 등록은 되고 parseError로 사유를 돌려줌.
 * 읽어 보니 그림 설명(스캔 문서)이면 숫자 근거를 끄고 evidenceOff로 알림. 등록을 먼저 해(storage_path unique) 같은 경로로 다시 불러도 다시 읽지 않음.
 * unitIds(범위 — XFILE 계약 §3.3): 안 주면 옛 뜻(unit_ids null — 올린 자리 하나·공통), 빈 배열 = 공통, 지표들이면 올린 자리(unitId)가 그 첫 지표여야 함.
 * 등록 → 읽기 → 크기 검사(§14 Q1·Q2): 넘고 커지는 지표가 있으면 행·파일을 지우고 over(넘는 지표 표)와 거절, 80%를 넘는 지표는 저장하고 near로 돌려줌
 */
export async function finishEvalMaterialUpload(input: EvalMaterialUpload & { unitIds?: string[] }): Promise<{ ok: boolean; message?: string; id?: string; parseError?: string; evidenceOff?: string; over?: SizeRow[]; near?: SizeRow[] }> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const { kind, unitId } = input;
  if (!isEvalKind(kind) || !unitInKind(kind, unitId)) return { ok: false, message: "평가구분·지표가 올바르지 않습니다." };
  const me = await requireEvalManager(kind);
  if (!me) return { ok: false, message: NO_RIGHT };
  const aiExcluded = input.aiExcluded === true;
  if (!aiExcluded && input.aiAck !== true) return { ok: false, message: EVAL_AI_ACK_MSG };
  if (!isEvalMaterialPath(kind, unitId, input.path)) return { ok: false, message: "경로가 올바르지 않습니다." };
  const supabase = await createClient();
  const { found, target } = await targetOf(supabase, unitId);
  if (!found) return { ok: false, message: "지표를 찾을 수 없습니다." };
  const units = await activeUnits(supabase, kind);
  // 범위: 안 주면 올린 자리 그대로(unit_ids null), 주면 활성 지표 검사 + 올린 자리 = 범위의 첫 지표(공통이면 common)
  const asked = askedScope(input.unitIds);
  let scope: EvScope = scopeOfRow({ eval_unit_id: unitId, unit_ids: null });
  if (asked !== undefined) {
    const checked = checkScope(kind, asked, units.ids);
    if (!checked.ok) return { ok: false, message: checked.message };
    if (homeOf(checked.value) !== unitId) return { ok: false, message: "범위와 올린 자리가 맞지 않습니다. 화면을 새로 고친 뒤 다시 올려 주세요." };
    scope = checked.value;
  }
  const name = input.fileName.slice(0, 300);
  const scanned = isScannedFile(name, input.scanned === true);
  const fields = checkEvalMaterialFields(input, { scanned, aiExcluded, target, units: scope === null ? 0 : scope.length });
  if (!fields.ok) return { ok: false, message: fields.message };
  const { data, error } = await supabase
    .from("eval_materials")
    .insert({
      kind,
      year: EVAL_YEAR,
      eval_unit_id: unitId,
      storage_path: input.path,
      file_name: name,
      bytes: input.bytes,
      scanned,
      sensitive: input.sensitive === true,
      ai_excluded: aiExcluded,
      ...(asked !== undefined ? { unit_ids: scopeColumn(scope) } : {}),
      ...fields.value,
      created_by: me.id,
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("finishEvalMaterialUpload", error?.message);
    return { ok: false, message: "목록에 등록하지 못했습니다." };
  }
  const id = String(data.id);
  // 그림 설명은 이 사용자의 호출 기록·그림 설명 한도 안에서(넘으면 보류 — 요청 때 다시 읽음). 과제가 없어 기록의 card_id는 비움.
  // 「AI에 보내지 않음」은 kordoc으로만 읽고 이미지·스캔 문서는 보류(끄면 다음 요청 때 읽음)
  const parsed = await parseAndStore(supabase, "eval_materials", { id, storage_path: input.path, file_name: name }, null, { describe: !aiExcluded });
  // 크기 검사 — 요청에 들어가는 파일(AI에 보냄 + 읽은 글 있음)만. 등록·읽기가 끝나 DB 쪽이 「올린 뒤」라 「이 파일을 뺀 값」을 가정해 거꾸로 셈
  let near: SizeRow[] = [];
  if (!aiExcluded && parsed.status === "parsed") {
    const size = await sizeCheck(supabase, kind, { set: { id, aiExcluded: true } }, unitsOf(scope), units.label, true);
    if (size.blocked.length) {
      const del = await supabase.from("eval_materials").delete().eq("id", id).eq("kind", kind).select("id");
      if (del.error || !del.data?.length) console.error("finishEvalMaterialUpload 크기 초과 행 지우기", del.error?.message ?? "0행");
      await removeObjects(supabase, EVAL_MATERIALS_BUCKET, [input.path], "finishEvalMaterialUpload 크기 초과");
      return { ok: false, message: overMessage(size.blocked, "upload"), over: size.blocked };
    }
    near = size.rows.filter((r) => r.level === "near" && r.after > r.before);
  }
  let evidenceOff: string | undefined;
  if (fields.value.is_evidence && parsed.status === "parsed" && isDescribedText(parsed.text)) {
    const off = await supabase.from("eval_materials").update({ is_evidence: false }).eq("id", id).select("id");
    if (off.error || !off.data?.length) console.error("finishEvalMaterialUpload 근거 끄기", off.error?.message ?? "0행"); // 요청 때 materialIsEvidence가 다시 막음
    evidenceOff = "스캔 문서로 읽혀(AI가 그림을 보고 적은 글) 숫자 근거를 껐습니다.";
  }
  return { ok: true, id, ...(parsed.status !== "parsed" && parsed.sha256 && !(aiExcluded && parsed.status === "pending") ? { parseError: parsed.error ?? "읽지 못했습니다" } : {}), ...(evidenceOff ? { evidenceOff } : {}), ...(near.length ? { near } : {}) };
}

/**
 * 칸 고치기(종류·근거·평가내용·판·기준일·AI에 보내지 않음) — 준 칸만 바꾸고 나머지는 지금 값. 종류를 근거가 안 되는 것으로 바꾸거나 「AI에 보내지 않음」을 켜면 근거를 함께 끔(켜 달라고 했으면 거절).
 * 「AI에 보내지 않음」을 끌 때는 외부 AI 확인(aiAck)을 받음. 확정된 지표 초안의 근거 파일은 DB가 막음(0행)
 * kind = 그 자료의 평가구분(사용자 확인을 DB보다 먼저 하려고 받음 — 행의 평가구분과 다르면 「찾을 수 없음」)
 * patch.unitIds(범위 — null·빈 배열 = 공통으로, 안 주면 그대로): 활성 지표만, 평가내용 번호는 범위가 지표 하나일 때만(§14 Q3). 올린 자리(저장 폴더)는 그대로.
 * 범위·종류·「AI에 보내지 않음」을 바꾸면 저장 전에 크기를 다시 세어 넘고 커지는 지표가 있으면 고치지 않고 over(넘는 지표 표)와 거절(§14 Q2)
 */
export async function updateEvalMaterial(kind: string, id: string, patch: Partial<EvalMaterialFields> & { aiExcluded?: boolean; aiAck?: boolean; unitIds?: string[] | null }): Promise<Result & { over?: SizeRow[] }> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!isEvalKind(kind)) return { ok: false, message: "평가구분이 올바르지 않습니다." };
  if (!(await requireEvalManager(kind))) return { ok: false, message: NO_RIGHT };
  const supabase = await createClient();
  const { data: row } = await supabase.from("eval_materials").select("id, kind, eval_unit_id, unit_ids, file_name, doc_type, is_evidence, eval_no, edition, as_of, scanned, ai_excluded").eq("id", id).eq("kind", kind).maybeSingle();
  if (!row) return { ok: false, message: "자료를 찾을 수 없습니다." };
  const units = await activeUnits(supabase, kind);
  const asked = askedScope(patch.unitIds);
  const before = scopeOfRow(row);
  let scope = before;
  if (asked !== undefined) {
    const checked = checkScope(kind, asked, units.ids);
    if (!checked.ok) return { ok: false, message: checked.message };
    scope = checked.value;
  }
  // 평가내용 번호 검사 대상: 범위가 지표 하나이고 지표 자리로 올린 파일만(공통 자리 파일은 DB check eval_materials_common_slot이 번호를 막음)
  const { target } = await targetOf(supabase, scope?.length === 1 && row.eval_unit_id !== null ? scope[0] : null);
  const scanned = isScannedFile(row.file_name, row.scanned === true);
  const aiExcluded = patch.aiExcluded === undefined ? row.ai_excluded === true : patch.aiExcluded === true;
  if (row.ai_excluded === true && !aiExcluded && patch.aiAck !== true) return { ok: false, message: EVAL_AI_ACK_MSG };
  const docType = patch.docType ?? row.doc_type;
  let isEvidence = patch.isEvidence ?? row.is_evidence;
  // 종류만 바꿨거나 「AI에 보내지 않음」을 켰는데 근거가 될 수 없으면 근거를 끔(사람이 켜 달라고 한 게 아님)
  if (patch.isEvidence === undefined && isEvidence) isEvidence = checkEvalMaterialFields({ docType, isEvidence: true, evalNo: 0, edition: "", asOf: null }, { scanned, aiExcluded, target: null }).ok;
  const fields = checkEvalMaterialFields(
    { docType, isEvidence, evalNo: patch.evalNo ?? row.eval_no, edition: patch.edition ?? row.edition ?? "", asOf: patch.asOf !== undefined ? patch.asOf : row.as_of },
    { scanned, aiExcluded, target, units: scope === null ? 0 : scope.length },
  );
  if (!fields.ok) return { ok: false, message: fields.message };
  // 근거를 새로 켤 때는 읽은 글이 그림 설명(스캔 문서)인지도 봄
  if (fields.value.is_evidence && !row.is_evidence) {
    const { data: t } = await supabase.from("eval_materials").select("parsed_text").eq("id", id).maybeSingle();
    if (t?.parsed_text && isDescribedText(t.parsed_text)) return { ok: false, message: "스캔 문서로 읽힌 자료(AI가 그림을 보고 적은 글)는 숫자 근거로 쓰지 않습니다." };
  }
  // 크기 검사 — 요청에 남는 파일(바꾼 뒤 AI에 보냄)의 범위·종류·AI 제외를 바꿀 때만(끄면 줄기만 함)
  const sizeChange = { ...(asked !== undefined ? { scope } : {}), ...(aiExcluded !== (row.ai_excluded === true) ? { aiExcluded } : {}), ...(docType !== row.doc_type ? { docType } : {}) };
  if (!aiExcluded && Object.keys(sizeChange).length) {
    const size = await sizeCheck(supabase, kind, { set: { id, ...sizeChange } }, unitsOf(before, scope), units.label);
    if (size.blocked.length) return { ok: false, message: overMessage(size.blocked, "edit"), over: size.blocked };
  }
  const { data, error } = await supabase
    .from("eval_materials")
    .update({ ...fields.value, ai_excluded: aiExcluded, ...(asked !== undefined ? { unit_ids: scopeColumn(scope) } : {}) })
    .eq("id", id)
    .select("id");
  if (error || !data?.length) {
    if (error) console.error("updateEvalMaterial", error.message);
    return { ok: false, message: "고치지 못했습니다(확정된 지표 초안의 근거 자료이면 확정을 푼 뒤 고칩니다)." };
  }
  return { ok: true };
}

/** 지우기 — 행 → 파일 순서(카드 첨부와 같음). 확정된 지표 초안이 근거로 쓴 파일은 DB가 막음(확정을 푼 뒤 지움). kind는 updateEvalMaterial과 같음 */
export async function deleteEvalMaterial(kind: string, id: string): Promise<Result> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!isEvalKind(kind)) return { ok: false, message: "평가구분이 올바르지 않습니다." };
  if (!(await requireEvalManager(kind))) return { ok: false, message: NO_RIGHT };
  const supabase = await createClient();
  const { data: row } = await supabase.from("eval_materials").select("id, storage_path").eq("id", id).eq("kind", kind).maybeSingle();
  if (!row) return { ok: false, message: "자료를 찾을 수 없습니다." };
  const { data, error } = await supabase.from("eval_materials").delete().eq("id", id).eq("kind", kind).select("id");
  if (error || !data?.length) {
    if (error) console.error("deleteEvalMaterial", error.message);
    return { ok: false, message: "지우지 못했습니다(확정된 지표 초안의 근거 자료이면 확정을 푼 뒤 지웁니다)." };
  }
  // 행은 이미 지워짐 — 파일을 못 지우면 서버 로그만 남기고 결과는 그대로(남은 파일은 pnpm storage:prune-orphans)
  await removeObjects(supabase, EVAL_MATERIALS_BUCKET, [row.storage_path], "deleteEvalMaterial");
  return { ok: true };
}

/**
 * 요청 크기 미리보기(읽기만 — 평가담당·관리자, XFILE 계약 §3.3): 가정 변경(change)을 넣었을 때 지표별 지금 → 바꾼 뒤 크기(바뀌는 지표만 — 공통이면 전 지표).
 * 범위는 저장 때와 같은 검사(활성 지표·접두·중복), 고치기(set)는 이 평가구분의 자료만. 부서 화면 보기 주소에서는 부르지 않음(previewWriteBlocked)
 */
export async function previewEvalMaterialSize(kind: string, change: EstChange): Promise<{ ok: true; rows: SizeRow[] } | { ok: false; message: string }> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!isEvalKind(kind)) return { ok: false, message: "평가구분이 올바르지 않습니다." };
  if (!(await requireEvalManager(kind))) return { ok: false, message: NO_RIGHT };
  const supabase = await createClient();
  const units = await activeUnits(supabase, kind);
  const scopeOf = (s: EvScope | undefined) => (s === undefined ? ({ ok: true, value: undefined } as const) : checkScope(kind, s === null ? null : [...s], units.ids));
  let norm: EstChange;
  let only: string[] | undefined;
  if (change && "scopeOnly" in change) {
    const s = scopeOf(change.scopeOnly);
    if (!s.ok) return s;
    norm = { scopeOnly: s.value ?? null };
    only = unitsOf(s.value ?? null);
  } else if (change && "add" in change && change.add) {
    const a = change.add;
    const s = scopeOf(a.scope);
    if (!s.ok) return s;
    if (!isEvalDocType(a.docType)) return { ok: false, message: "자료 종류를 골라 주세요." };
    norm = { add: { name: String(a.name ?? "").slice(0, 300), text: String(a.text ?? ""), scope: s.value ?? null, docType: a.docType, isEvidence: a.isEvidence === true, scanned: a.scanned === true, evalNo: Number.isInteger(a.evalNo) && a.evalNo > 0 ? a.evalNo : 0 } };
    only = unitsOf(s.value ?? null);
  } else if (change && "set" in change && change.set) {
    const c = change.set;
    const s = scopeOf(c.scope);
    if (!s.ok) return s;
    if (c.docType !== undefined && !isEvalDocType(c.docType)) return { ok: false, message: "자료 종류를 골라 주세요." };
    const { data: row } = await supabase.from("eval_materials").select("id, eval_unit_id, unit_ids").eq("id", String(c.id)).eq("kind", kind).maybeSingle();
    if (!row) return { ok: false, message: "자료를 찾을 수 없습니다." };
    norm = { set: { id: String(row.id), ...(s.value !== undefined ? { scope: s.value } : {}), ...(c.aiExcluded !== undefined ? { aiExcluded: c.aiExcluded === true } : {}), ...(c.docType !== undefined ? { docType: c.docType } : {}) } };
    only = s.value === undefined ? unitsOf(scopeOfRow(row)) : unitsOf(scopeOfRow(row), s.value);
  } else return { ok: false, message: "미리 볼 변경이 올바르지 않습니다." };
  const est = await loadKindEstimates(supabase, kind, EVAL_YEAR, norm, only);
  if (!est.ok) return { ok: false, message: "요청 크기를 세지 못했습니다. 잠시 뒤 다시 시도해 주세요." };
  return { ok: true, rows: sizeRows(est.before, est.after, units.label) };
}
