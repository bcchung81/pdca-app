// 평가구분 「한 권」 한글 내려받기(화면 그대로 — 2026-12-07)의 가벼운 약속(순수) — 목록 머리 단추(브라우저)·숨은 사본·변환 라우트가 같이 씀.
// 사본 본문·판(node:crypto)은 kind-copy.ts(서버). 단추를 보일지는 평가구분 이름이 아니라 데이터(eval_kind_settings.meta.reportUnit)로 정함:
// 원문이 「한 권」(동반성장 추진실적보고서)이면 보이고 「지표마다 한 파일」(기관장평가)이면 안 보임

import { EVAL_KINDS, EVAL_KIND_SLUG, type EvalKind } from "./kinds.ts";

/** 사본 안 바깥 틀 표지 속성(추출기는 이 요소부터 뜸 — 폭 170mm, 안에 지표마다 새 쪽에서 시작하는 묶음) */
export const KIND_COPY_FRAME_ATTR = "data-ev-hwpx-frame";

/** meta.reportUnit(원문 글 또는 { raw }) → 글(없으면 빈 글) */
export function readReportUnit(meta: unknown): string {
  if (typeof meta !== "object" || meta === null || Array.isArray(meta)) return "";
  const v = (meta as Record<string, unknown>).reportUnit;
  if (typeof v === "string") return v;
  if (typeof v === "object" && v !== null && typeof (v as { raw?: unknown }).raw === "string") return (v as { raw: string }).raw;
  return "";
}

/** 보고서 단위가 한 권인가 — 원문에 「한 권」이 있으면 참(「한 권(추진실적보고서: …)」), 「지표마다 한 파일」·빈 글은 거짓 */
export function isSingleVolume(reportUnit: string): boolean {
  return /한\s*권/.test(reportUnit);
}

/** 주소의 영문 이름(sg·ce) → 평가구분, 모르면 null */
export function kindOfSlug(slug: string | null | undefined): EvalKind | null {
  return EVAL_KINDS.find((k) => EVAL_KIND_SLUG[k] === slug) ?? null;
}

/** 숨은 사본(GET)·변환 라우트(POST) 주소 — 평가구분은 영문 이름(주소에 한글을 쓰지 않음) */
export function kindCopyHrefs(kind: EvalKind): { copy: string; post: string } {
  const k = EVAL_KIND_SLUG[kind];
  return { copy: `/evals/html?kind=${k}&for=hwpx`, post: `/evals/hwpx?kind=${k}` };
}

/** 내려받는 파일 이름 재료: 한글 이름은 hwpxFileName(no, title) 관례(「동반성장_2026년도 지표 초안.hwpx」), ascii는 filename= 대체 이름 */
export function kindHwpxName(kind: EvalKind, year: number): { no: string; title: string; ascii: string } {
  return { no: kind, title: `${year}년도 지표 초안`, ascii: `eval-${EVAL_KIND_SLUG[kind]}-${year}.hwpx` };
}
