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
  isEvalMaterialPath,
  isScannedFile,
  unitInKind,
} from "../../../lib/evals/files.ts";
import { EVAL_YEAR, isEvalKind } from "../../../lib/evals/kinds.ts";
import { safeExt } from "../../../lib/reports/model.ts";
import { removeObjects } from "../../../lib/storage/remove.ts";
import { createClient } from "../../../lib/supabase/server.ts";

// 평가구분 자료 파일(eval-materials/<ce|sg>/<지표 id 또는 common>/<uuid>.<확장자>): 올리기 시작·등록·칸 고치기·지우기.
// 카드 전용 자료(cards/materials-actions.ts)와 같은 흐름 — 서명 업로드(components/ui/file-drop.tsx) → 등록 때 kordoc으로 한 번 읽어 전체 글 저장(parseAndStore).
// 모든 액션은 맨 앞에서 부서 화면 보기 쓰기를 막고(previewWriteBlocked) 평가담당·관리자만 받음(requireEvalManager — 성과관리팀은 보기만). 최종 판정은 RLS(is_eval_manager).
// 자료 규칙(종류·근거·평가내용·경로)은 lib/evals/files.ts(순수, 화면과 같은 함수).
// 「AI에 보내지 않음」(ai_excluded): 그림 설명(외부 AI 호출)도 하지 않고 숫자 근거를 켤 수 없음. 올릴 때 외부 AI 확인은 켠 파일에는 받지 않음(보내지 않으니 확인할 것이 없음) —
// 대신 나중에 끄는 순간 받음(updateEvalMaterial aiAck — 확인 없이 올린 파일이 확인 없이 AI로 가지 않게).

type Result = { ok: true } | { ok: false; message: string };
const NO_RIGHT = "평가담당·관리자만 자료를 올리고 고칩니다.";

type Supabase = Awaited<ReturnType<typeof createClient>>;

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
 * 읽어 보니 그림 설명(스캔 문서)이면 숫자 근거를 끄고 evidenceOff로 알림. 등록을 먼저 해(storage_path unique) 같은 경로로 다시 불러도 다시 읽지 않음
 */
export async function finishEvalMaterialUpload(input: EvalMaterialUpload): Promise<{ ok: boolean; message?: string; id?: string; parseError?: string; evidenceOff?: string }> {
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
  const name = input.fileName.slice(0, 300);
  const scanned = isScannedFile(name, input.scanned === true);
  const fields = checkEvalMaterialFields(input, { scanned, aiExcluded, target });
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
  let evidenceOff: string | undefined;
  if (fields.value.is_evidence && parsed.status === "parsed" && isDescribedText(parsed.text)) {
    const off = await supabase.from("eval_materials").update({ is_evidence: false }).eq("id", id).select("id");
    if (off.error || !off.data?.length) console.error("finishEvalMaterialUpload 근거 끄기", off.error?.message ?? "0행"); // 요청 때 materialIsEvidence가 다시 막음
    evidenceOff = "스캔 문서로 읽혀(AI가 그림을 보고 적은 글) 숫자 근거를 껐습니다.";
  }
  return { ok: true, id, ...(parsed.status !== "parsed" && parsed.sha256 && !(aiExcluded && parsed.status === "pending") ? { parseError: parsed.error ?? "읽지 못했습니다" } : {}), ...(evidenceOff ? { evidenceOff } : {}) };
}

/**
 * 칸 고치기(종류·근거·평가내용·판·기준일·AI에 보내지 않음) — 준 칸만 바꾸고 나머지는 지금 값. 종류를 근거가 안 되는 것으로 바꾸거나 「AI에 보내지 않음」을 켜면 근거를 함께 끔(켜 달라고 했으면 거절).
 * 「AI에 보내지 않음」을 끌 때는 외부 AI 확인(aiAck)을 받음. 확정된 지표 초안의 근거 파일은 DB가 막음(0행)
 * kind = 그 자료의 평가구분(사용자 확인을 DB보다 먼저 하려고 받음 — 행의 평가구분과 다르면 「찾을 수 없음」)
 */
export async function updateEvalMaterial(kind: string, id: string, patch: Partial<EvalMaterialFields> & { aiExcluded?: boolean; aiAck?: boolean }): Promise<Result> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!isEvalKind(kind)) return { ok: false, message: "평가구분이 올바르지 않습니다." };
  if (!(await requireEvalManager(kind))) return { ok: false, message: NO_RIGHT };
  const supabase = await createClient();
  const { data: row } = await supabase.from("eval_materials").select("id, kind, eval_unit_id, file_name, doc_type, is_evidence, eval_no, edition, as_of, scanned, ai_excluded").eq("id", id).eq("kind", kind).maybeSingle();
  if (!row) return { ok: false, message: "자료를 찾을 수 없습니다." };
  const { target } = await targetOf(supabase, row.eval_unit_id);
  const scanned = isScannedFile(row.file_name, row.scanned === true);
  const aiExcluded = patch.aiExcluded === undefined ? row.ai_excluded === true : patch.aiExcluded === true;
  if (row.ai_excluded === true && !aiExcluded && patch.aiAck !== true) return { ok: false, message: EVAL_AI_ACK_MSG };
  const docType = patch.docType ?? row.doc_type;
  let isEvidence = patch.isEvidence ?? row.is_evidence;
  // 종류만 바꿨거나 「AI에 보내지 않음」을 켰는데 근거가 될 수 없으면 근거를 끔(사람이 켜 달라고 한 게 아님)
  if (patch.isEvidence === undefined && isEvidence) isEvidence = checkEvalMaterialFields({ docType, isEvidence: true, evalNo: 0, edition: "", asOf: null }, { scanned, aiExcluded, target: null }).ok;
  const fields = checkEvalMaterialFields(
    { docType, isEvidence, evalNo: patch.evalNo ?? row.eval_no, edition: patch.edition ?? row.edition ?? "", asOf: patch.asOf !== undefined ? patch.asOf : row.as_of },
    { scanned, aiExcluded, target },
  );
  if (!fields.ok) return { ok: false, message: fields.message };
  // 근거를 새로 켤 때는 읽은 글이 그림 설명(스캔 문서)인지도 봄
  if (fields.value.is_evidence && !row.is_evidence) {
    const { data: t } = await supabase.from("eval_materials").select("parsed_text").eq("id", id).maybeSingle();
    if (t?.parsed_text && isDescribedText(t.parsed_text)) return { ok: false, message: "스캔 문서로 읽힌 자료(AI가 그림을 보고 적은 글)는 숫자 근거로 쓰지 않습니다." };
  }
  const { data, error } = await supabase.from("eval_materials").update({ ...fields.value, ai_excluded: aiExcluded }).eq("id", id).select("id");
  if (error || !data?.length) {
    if (error) console.error("updateEvalMaterial", error.message);
    return { ok: false, message: "고치지 못했습니다." };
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
