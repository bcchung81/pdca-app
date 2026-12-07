// 평가구분(기관장평가·동반성장) 자료 파일 규칙 — 순수(입출력 없음, 화면 부품이 import해도 됨: kordoc·서버 모듈을 끌어오지 않음).
// 자료는 카드 첨부와 같은 파이프라인으로 읽습니다(lib/ai/attachments.ts — 표 eval_materials, 버킷 eval-materials). 여기는 그 위의 평가구분 규칙만:
// 자료 종류 7개와 숫자 근거 규칙, 표지(프롬프트 report-draft-ev/request.md의 files.note.* 절 — 문구는 프롬프트에 있고 여기는 어느 표지인지만),
// 저장 경로, 받는 파일, 등록 칸 검사, 지표별 재료 크기 어림. 설계 docs/design/evals.md §6, 계획 §3.2·§4.3·§4.4, 핸드오프 §10.1 P7·P15·§10.5 P7′·P8′.

import { MATERIAL_MAX_BYTES, materialNameProblem } from "../cards/limits.ts";
import { isDescribedText, isImageName } from "../ai/describe.ts";
import { EVAL_KIND_SLUG, type EvalKind, evalKindOfUnit, isEvalUnitId } from "./kinds.ts";

/** 자료 종류(eval_materials.doc_type) — ① 실적 ② 지침·서식 ③ 계획 ④ 전년 보고서 ⑤ 전년 평가 결과 ⑥ 실사 질의응답 ⑦ 타 기관 사례 */
export const EVAL_DOC_TYPES = [1, 2, 3, 4, 5, 6, 7] as const;
export type EvalDocType = (typeof EVAL_DOC_TYPES)[number];

/** 화면 이름(번호 기호 + 이름) */
export const EVAL_DOC_TYPE_LABEL: Record<EvalDocType, string> = {
  1: "① 실적·통계·결과보고",
  2: "② 편람·지침·작성요령",
  3: "③ 계획서·조치계획",
  4: "④ 전년 보고서",
  5: "⑤ 전년 평가 결과·지적",
  6: "⑥ 실사 질의응답",
  7: "⑦ 타 기관 사례·기타 참고",
};

export const isEvalDocType = (v: unknown): v is EvalDocType => typeof v === "number" && (EVAL_DOC_TYPES as readonly number[]).includes(v);

/** 숫자 근거로 켤 수 없는 종류(②③⑤⑦ — 기준·약속·평가 관점·남의 자료). DB check와 같은 규칙 */
export const NON_EVIDENCE_DOC_TYPES: readonly EvalDocType[] = [2, 3, 5, 7];

/**
 * 이 종류로 숫자 근거를 켤 수 있나. 「AI에 보내지 않음」(aiExcluded) 파일은 종류와 관계없이 끔(AI가 못 읽은 글의 숫자 — DB check eval_materials_ai_excluded와 같은 규칙).
 * 스캔본·그림 파일도 켤 수 있음(2026-12-07 그림 판독 — AI가 읽은 구간의 수치는 사람이 그림과 대조해 확인하기 전까지 「확인 전」, lib/ai/image-reads.ts).
 * scanned는 예전 호출 모양을 지키려고 받기만 함(판정에 안 씀)
 */
export function evidenceAllowed(docType: EvalDocType, _scanned: boolean, aiExcluded = false): boolean {
  return !aiExcluded && !NON_EVIDENCE_DOC_TYPES.includes(docType);
}

/** 올릴 때 근거 칸의 기본값 — ①④⑥이면 켬(스캔본·그림 파일 포함 — 판독 수치는 확인 전까지 「확인 전」), 나머지는 끔 */
export const defaultEvidence = evidenceAllowed;

/** 「AI에 보내지 않음」의 뜻(목록 표지·근거 고르기의 이유 — 화면 여러 곳이 같은 글) */
export const AI_EXCLUDED_REASON = "AI에 보내지 않는 파일입니다 — 구성안·집필 요청과 숫자 근거에 넣지 않고 목록·내려받기에만 남습니다";
/** 「민감」 표시의 뜻 — 표시만 하고 동작은 바꾸지 않음(2026-11-25 사용자 결정 13) */
export const SENSITIVE_MEANING = "민감 자료 표시입니다 — 표시만 하고 AI에는 그대로 씁니다(빼려면 「AI에 보내지 않음」)";

/** 근거 칸을 켤 수 없는 까닭(화면이 칸을 잠그고 title로 보임), 켤 수 있으면 null. 스캔본은 막지 않음(evidenceAllowed — 판독 수치는 확인 전까지 「확인 전」) */
export function evidenceLockReason(docType: EvalDocType, _scanned: boolean, aiExcluded = false): string | null {
  if (aiExcluded) return "AI에 보내지 않는 파일(AI가 읽지 않은 글)은 숫자 근거로 쓰지 않습니다";
  if (NON_EVIDENCE_DOC_TYPES.includes(docType)) return `「${EVAL_DOC_TYPE_LABEL[docType]}」 자료는 숫자 근거로 쓰지 않습니다`;
  return null;
}

/**
 * 자료 파일 읽은 판(spec.sources stamp — lib/evals/assemble.ts fileStamp 「판#글자 수」)의 글자 수 부분. 「집필 뒤 다시 읽음」 대조는 글자 수만(2026-12-07 그림 판독 —
 * 파서 판(PARSER_VERSION)을 올렸거나 판독 보류 꼬리가 붙어도 읽은 글이 같으면 다시 읽은 것이 아님: app/(app)/evals/prepare-unit.ts loadUnitChanges)
 */
export const stampChars = (stamp: string) => stamp.slice(stamp.lastIndexOf("#") + 1);

/** 초안 근거 목록의 자료 파일 판(eval)을 글자 수만 남긴 사본(초안 spec은 바꾸지 않음 — 지금 값 stampChars와 견줌) */
export function withStampChars<S extends { sources?: Array<{ kind: string; stamp?: string }> }>(spec: S): S {
  return { ...spec, sources: spec.sources?.map((s) => (s.kind === "eval" && s.stamp !== undefined ? { ...s, stamp: stampChars(s.stamp) } : s)) };
}

/** 이 파일을 스캔본(그림 설명으로 읽는 파일)으로 볼지 — 사람이 「스캔」이라 했거나 이미지 파일이면 */
export const isScannedFile = (fileName: string, markedScanned: boolean) => markedScanned || isImageName(fileName);

/**
 * 요청 때 숫자 근거로 쓰는가(만들 때·다시 셀 때 같은 판정). 칸이 켜져 있어도 종류·「AI에 보내지 않음」이 막거나,
 * 읽은 글이 옛 그림 설명(describe-1 판 「[그림 설명」 글 — 다시 읽힐 때까지)이면 근거가 아님. 그림 판독 구간 글은 근거(구간 수치는 확인 전까지 「확인 전」)
 */
export function materialIsEvidence(row: { doc_type: number; is_evidence: boolean; scanned: boolean; ai_excluded?: boolean; parsed_text?: string | null }): boolean {
  if (!row.is_evidence || !isEvalDocType(row.doc_type)) return false;
  if (!evidenceAllowed(row.doc_type, row.scanned, row.ai_excluded === true)) return false;
  return !(row.parsed_text && isDescribedText(row.parsed_text));
}

/**
 * 「AI에 보내지 않음」 파일 가르기 — use만 요청·숫자 근거(evKnown)·인용 대조·다시 세기에 넣음(순서 그대로). excluded는 읽지도 않음(그림 설명 호출도 없음).
 * 켠 파일이 없으면 use = 받은 목록
 */
export function splitAiExcluded<T extends { ai_excluded?: boolean | null }>(rows: readonly T[]): { use: T[]; excluded: T[] } {
  return { use: rows.filter((r) => r.ai_excluded !== true), excluded: rows.filter((r) => r.ai_excluded === true) };
}

/** 고른 근거에 「AI에 보내지 않음」 파일이 있어 뺐다는 초안 경고(참고 — 막지 않음. 저장된 근거 목록에 예전에 든 파일일 수 있음) */
export const aiExcludedWarning = (names: readonly string[]) =>
  `재료: AI에 보내지 않는 파일 ${names.length}건을 빼고 썼습니다 — ${names.map((n) => `「${n}」`).join(" · ")}(요청·숫자 근거·인용 대조에 넣지 않음. 그 파일을 읽고 만든 구성안이면 다시 만들어 주세요).`;

// ---------------------------------------------------------------------------
// 표지 — 요청 글에서 파일 이름 뒤에 붙는 글의 종류(문구는 resources/prompts/report-draft-ev/request.md의 `files.note.<표지>` 절)

/** standard 기준 문서 · plan 계획(약속) · planSubject 평가 대상 계획 · prior 전년 보고서 · review 전년 평가 결과 · peer 타 기관 사례 · reference 참고(근거를 끈 ①④⑥ — 숫자 근거 아님) */
export const EVAL_FILE_NOTES = ["standard", "plan", "planSubject", "prior", "review", "peer", "reference"] as const;
export type EvalFileNote = (typeof EVAL_FILE_NOTES)[number];

/** 표지 → 프롬프트 절 이름 */
export const fileNoteSection = (note: EvalFileNote) => `files.note.${note}` as const;

/**
 * 표지 표: 자료 종류 × 지표의 planSubject → 표지(없으면 null — ①⑥은 표지 없이 숫자 근거 여부만 따름).
 * 숫자 근거 여부는 표지와 따로(materialIsEvidence): ④는 근거여도 「전년 값」 표지, ③은 늘 근거 아님이고 planSubject 지표에서만 「평가 대상 계획」(목표 근거 — lib/evals/known.ts planKnown).
 * unit.evidence가 false(요청 때 materialIsEvidence가 거짓 — 사람이 껐거나 스캔본)인 ①④⑥은 「참고 — 숫자 근거 아님」(reference). 안 주면 예전 표(①⑥ 없음·④ 전년 보고서)
 */
export function fileNoteOf(docType: EvalDocType, unit: { planSubject: boolean; evidence?: boolean }): EvalFileNote | null {
  if (unit.evidence === false && (docType === 1 || docType === 4 || docType === 6)) return "reference";
  switch (docType) {
    case 2:
      return "standard";
    case 3:
      return unit.planSubject ? "planSubject" : "plan";
    case 4:
      return "prior";
    case 5:
      return "review";
    case 7:
      return "peer";
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// 저장 경로 — 비공개 버킷 eval-materials, `<ce|sg>/<지표 id 또는 common>/<파일 uuid>.<확장자>`(영문·숫자·하이픈만, 한글 금지)

export const EVAL_MATERIALS_BUCKET = "eval-materials";
/** 경로 꼴(DB check와 같은 식) */
export const EVAL_MATERIAL_PATH = /^(ce|sg)\/(common|(CE|SG)-[0-9]+)\/[0-9a-f-]{36}\.[a-z0-9]{1,8}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 지표 id가 그 평가구분 것인가(null = 평가구분 공통) */
export const unitInKind = (kind: EvalKind, unitId: string | null) => unitId === null || (isEvalUnitId(unitId) && evalKindOfUnit(unitId) === kind);

/** 저장 경로(서버가 올리기 시작 때 만듦). ext는 「.pdf」·「pdf」 모두 받음. 값이 틀리면 던짐(서버가 만든 값만 들어옴) */
export function evalMaterialPath(kind: EvalKind, unitId: string | null, uuid: string, ext: string): string {
  const e = ext.replace(/^\./, "").toLowerCase();
  if (!/^[a-z0-9]{1,8}$/.test(e)) throw new Error(`확장자가 올바르지 않습니다: ${ext}`);
  if (!UUID.test(uuid)) throw new Error("파일 id가 uuid가 아닙니다");
  if (!unitInKind(kind, unitId)) throw new Error(`지표 ${unitId}는 ${kind} 지표가 아닙니다`);
  return `${EVAL_KIND_SLUG[kind]}/${unitId ?? "common"}/${uuid}.${e}`;
}

/** 등록하는 경로가 이 평가구분·대상(지표 또는 공통)에 서버가 만든 꼴인가(다른 지표·평가구분 파일을 이 자리로 등록하지 못하게) */
export function isEvalMaterialPath(kind: EvalKind, unitId: string | null, path: string): boolean {
  if (!EVAL_MATERIAL_PATH.test(path) || !unitInKind(kind, unitId)) return false;
  const [slug, target] = path.split("/");
  return slug === EVAL_KIND_SLUG[kind] && target === (unitId ?? "common");
}

// ---------------------------------------------------------------------------
// 받는 파일 — 카드 전용 자료와 같음(11종·50MB)

export const EVAL_MATERIAL_MAX_BYTES = MATERIAL_MAX_BYTES;
export const evalMaterialNameProblem = materialNameProblem;

// ---------------------------------------------------------------------------
// 등록·고치기 칸 검사

/** 판(작성일·판) 글 상한 — 서버 검사와 화면 maxLength가 같은 값 */
export const EVAL_EDITION_MAX = 100;

/** 등록·고치기 때 사람이 고르는 칸(종류·근거·평가내용·판·기준일) */
export interface EvalMaterialFields {
  docType: number;
  isEvidence: boolean;
  /** 0 = 지표 전체(또는 평가구분 공통), 1~ = 평가내용 번호(사업 방식 지표의 지표 파일만) */
  evalNo: number;
  edition: string;
  /** 실적 기준일 YYYY-MM-DD, 비면 null */
  asOf: string | null;
}

/** 검사에 쓰는 대상 지표의 설정(평가구분 공통 파일이면 null) */
export interface EvalMaterialTarget {
  /** eval_unit_settings.meta.itemMode — project면 평가내용마다 파일을 나눌 수 있음 */
  itemMode: "criteria" | "project";
  /** 평가내용 수(eval_unit_settings.evals 길이) */
  evalCount: number;
}

const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/**
 * 칸 검사 → DB에 넣을 값 또는 사람이 읽을 문구. 스캔본(scanned)·「AI에 보내지 않음」(aiExcluded)이면 근거를 켤 수 없음.
 * 평가내용 번호는 지표 파일이고 사업 방식(itemMode project)일 때만 1~평가내용 수, 그 밖은 0.
 * units = 범위의 지표 수(lib/evals/scope.ts — 0 공통, 안 주면 예전처럼 target만 봄): 평가내용 번호는 범위가 지표 하나일 때만(2026-11-27 XFILE §14 Q3 — 번호가 지표마다 뜻이 다름)
 */
export function checkEvalMaterialFields(
  f: EvalMaterialFields,
  ctx: { scanned: boolean; aiExcluded?: boolean; target: EvalMaterialTarget | null; units?: number },
): { ok: true; value: { doc_type: EvalDocType; is_evidence: boolean; eval_no: number; edition: string | null; as_of: string | null } } | { ok: false; message: string } {
  if (!isEvalDocType(f.docType)) return { ok: false, message: "자료 종류를 골라 주세요." };
  if (f.isEvidence && !evidenceAllowed(f.docType, ctx.scanned, ctx.aiExcluded)) return { ok: false, message: `${evidenceLockReason(f.docType, ctx.scanned, ctx.aiExcluded)}.` };
  if (!Number.isInteger(f.evalNo) || f.evalNo < 0) return { ok: false, message: "평가내용 번호가 올바르지 않습니다." };
  if (f.evalNo > 0) {
    if (ctx.units !== undefined && ctx.units > 1) return { ok: false, message: "여러 지표에 쓰는 파일은 평가내용을 고르지 않습니다(평가내용 번호는 지표 하나 전용 — 여러 지표에 쓰려면 지표 전체로)." };
    if (!ctx.target) return { ok: false, message: "평가구분 공통 파일은 평가내용을 고르지 않습니다." };
    if (ctx.target.itemMode !== "project") return { ok: false, message: "이 지표는 평가내용별로 파일을 나누지 않습니다." };
    if (f.evalNo > ctx.target.evalCount) return { ok: false, message: `평가내용 ${f.evalNo}이 이 지표에 없습니다.` };
  }
  const edition = f.edition.trim();
  if (edition.length > EVAL_EDITION_MAX) return { ok: false, message: `판은 ${EVAL_EDITION_MAX}자까지 적습니다.` };
  const asOf = f.asOf?.trim() || null;
  if (asOf !== null && !isIsoDate(asOf)) return { ok: false, message: "실적 기준일이 날짜가 아닙니다." };
  return { ok: true, value: { doc_type: f.docType, is_evidence: f.isEvidence, eval_no: f.evalNo, edition: edition || null, as_of: asOf } };
}

/** 외부 AI 경고(P15) — 등록 액션은 이 확인을 받아야 등록(「AI에 보내지 않음」으로 올리면 받지 않고, 나중에 끌 때 받음) */
export const EVAL_AI_ACK_MSG = "이 파일의 글 전체가 외부 AI로 보내집니다. 개인 연락처·대외비가 없는지 확인했다고 표시해 주세요.";

// ---------------------------------------------------------------------------
// 재료 크기 어림(옛 계기 — 화면·서버는 lib/evals/estimate.ts로 옮김, 남은 호출은 gitignore된 data/evals/{ce,sg}/upload-materials*.ts 일회용 올리기 스크립트뿐이라 그 스크립트를 정리할 때 함께 지움) — 지표마다 (평가구분 공통 파일 + 지표 파일) 읽은 글자 수 합(화면 표시용, 자르지 않음 — 넘으면 요청이 BudgetError로 멈춤)

export interface MaterialSize {
  /** 평가구분 공통 파일 글자 수 */
  common: number;
  /** 이 지표 파일 글자 수 */
  unit: number;
  total: number;
  /** 아직 안 읽었거나 못 읽어 글자 수에 안 든 파일 수 */
  unread: number;
}

/** 한 평가구분의 파일 행(그 평가구분 것만 넘김) → 지표 id별 크기. unitIds에 없는 지표 파일·「AI에 보내지 않음」 파일은 셈하지 않음(안 읽은 수에도) */
export function materialSizes(rows: ReadonlyArray<{ eval_unit_id: string | null; parsed_chars: number | null; ai_excluded?: boolean }>, unitIds: readonly string[]): Record<string, MaterialSize> {
  let common = 0;
  let commonUnread = 0;
  const per = new Map(unitIds.map((id) => [id, { unit: 0, unread: 0 }]));
  for (const r of splitAiExcluded(rows).use) {
    const n = r.parsed_chars;
    if (r.eval_unit_id === null) {
      if (n == null) commonUnread += 1;
      else common += n;
      continue;
    }
    const u = per.get(r.eval_unit_id);
    if (!u) continue;
    if (n == null) u.unread += 1;
    else u.unit += n;
  }
  return Object.fromEntries([...per].map(([id, u]) => [id, { common, unit: u.unit, total: common + u.unit, unread: commonUnread + u.unread }]));
}
