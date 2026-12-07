// 경평 초안 「분량 보강 다시」(2026-12-07 사용자 결정 「오픈 전에 분량 보강 다시 단추를 만든다」)의 순수 판정·글.
// 경영관리 카드·평가구분 지표 초안은 집필 뒤 같은 작업 안에서 분량 채움 보강(mg-fill.ts runMgFill)을 돌지만, 큰 지표(기관장평가 CE-1 배정 12쪽)는
// 시간 한도(Vercel fixDeadlineMs 690초·로컬 MG_FILL.maxSec)에 걸려 블록 여럿을 시작하지 못한 채 끝남. 저장된 초안에 같은 보강을 한 번 더 돌림 —
// 서버 액션 app/(app)/reports/cards/actions.ts fillReportDraftAgain → draft-write.ts fillMgDraftAgain·fillUnitDraftAgain, 화면은 초안 작업대 더보기 메뉴.
// 주요사업은 대상이 아님(분량 보강 경로가 없음 — 판면 맞추기·자동 고치기).

import { type Composition, readComposition } from "./composition.ts";
import { CLOSE_LABEL } from "./mg-outcomes.ts";
import { type ReportSectionSpec, readSection } from "./section.ts";

/**
 * 첫 보강 블록의 시간 어림(ms — runMgFill deps.firstMs). 집필 뒤 보강은 집필 호출 시간을 넘기지만 다시 돌릴 때는 집필이 없음 —
 * 블록 하나 호출의 실측 위쪽 44초(mg-fill-limits.ts maxSec 주석 「실측 블록 호출 16~44초」)로 둠(기한 셈 canFixAgain이 첫 블록을 시작할지 볼 때만 쓰고, 그 뒤는 직전 블록 호출 ms)
 */
export const FILL_AGAIN_FIRST_MS = 44_000;

export const FILL_AGAIN_MSG = {
  /** 주요사업 카드(경영관리 엔진 초안이 아님) */
  biz: "주요사업 초안에는 「분량 보강 다시」가 없습니다(판면 맞추기·자동 고치기로 씀) — 블록 고치기나 「다시 만들기」를 써 주세요.",
  noDraft: "보강할 초안이 없습니다 — 먼저 「승인하고 집필」로 초안을 써 주세요.",
  noOutline: "승인한 구성안이 없어 분량 보강을 다시 돌릴 수 없습니다 — 구성안을 승인하고 집필한 초안에만 씁니다.",
  started: "분량 보강을 다시 시작했습니다 — 다른 화면으로 가도 서버에서 끝까지 채웁니다.",
  none: "보탤 것이 없습니다 — 분량이 배정에 가깝고 빈 칸·안 쓴 원장 성과·되풀이가 없어 AI를 부르지 않았습니다(초안 그대로).",
  conflict: "그사이 초안이 바뀌어(지표는 확정되어도) 분량 보강 결과는 저장하지 않았습니다 — 화면을 새로 고친 뒤 다시 눌러 주세요.",
  saveError: "분량 보강 결과를 저장하지 못했습니다(권한을 확인해 주세요).",
} as const;

/**
 * 저장된 초안 행에서 다시 돌릴 수 있는지(서버 액션의 앞 판정 — 권한·잠금은 따로). 막히면 까닭 글, 되면 null.
 * 블록 목록 초안(v3)이고 경영관리 엔진 초안(spec.mg)이며, 승인한 구성안(outline_status approved + 구성안 mg)이 있어야 함 — 보강의 빠진 블록 되살리기·반복 수치 남길 자리가 구성안을 씀
 */
export function fillAgainBlock(row: { spec: ReportSectionSpec | null; outline: Composition | null; outlineStatus: string | null }): string | null {
  const s = row.spec;
  if (!s || s.version !== 3 || !s.blocks?.length) return FILL_AGAIN_MSG.noDraft;
  if (!s.mg) return FILL_AGAIN_MSG.biz;
  if (row.outlineStatus !== "approved" || !row.outline?.mg) return FILL_AGAIN_MSG.noOutline;
  return null;
}

/** 더보기 메뉴 항목 글(카드·지표 작업대 같은 글 — 확인 창·말풍선 이름도 「분량 보강 다시」, components/reports/draft-compose.tsx FILL_LABEL) */
export const FILL_AGAIN_MENU = { label: "분량 보강 다시", hint: "모자란 분량·빈 칸·되풀이를 AI가 블록마다 다시 써서 보탬" } as const;

/** 시작할 때 읽은 저장된 초안(보강 대상·저장된 경고·승인한 구성안·버전 — 저장은 이 updated_at 조건으로만) */
export interface FillAgainDraft {
  spec: ReportSectionSpec;
  warnings: string[];
  plan: Composition & { mg: NonNullable<Composition["mg"]> };
  version: string;
}

/** 초안 행(card_report_drafts·eval_unit_drafts의 spec·warnings·updated_at·outline·outline_status) → 다시 돌릴 초안 또는 막는 까닭(fillAgainBlock) */
export function readFillAgainDraft(row: { spec: unknown; warnings: unknown; updated_at: unknown; outline: unknown; outline_status: unknown } | null | undefined): { ok: true; draft: FillAgainDraft } | { ok: false; message: string } {
  const spec = row?.spec ? readSection(row.spec) : null;
  const outline = readComposition((row?.outline ?? null) as Parameters<typeof readComposition>[0]);
  const why = fillAgainBlock({ spec, outline, outlineStatus: typeof row?.outline_status === "string" ? row.outline_status : null });
  if (why || !row || !spec || !outline?.mg) return { ok: false, message: why ?? FILL_AGAIN_MSG.noDraft };
  return { ok: true, draft: { spec, warnings: Array.isArray(row.warnings) ? row.warnings.map(String) : [], plan: { ...outline, mg: outline.mg }, version: String(row.updated_at) } };
}

/**
 * 더보기 메뉴 「분량 보강 다시」를 보일지(카드·지표 작업대 공용 — app/(app)/reports/cards/[uid]/derive.ts menuOf·app/(app)/evals/[unit]/derive.ts unitMenuOf).
 * 경영관리 엔진 초안(경영관리 카드·평가구분 지표) · 초안 있음 · 구성안 승인 · 쓰기 가능(읽기 전용·부서 화면 보기 아님) · 확정·제출·승인으로 잠기지 않음. 서버가 같은 조건을 다시 봄
 */
export function fillAgainVisible(o: { mg: boolean; hasSpec: boolean; outlineApproved: boolean; canWrite: boolean; locked: boolean }): boolean {
  return o.mg && o.hasSpec && o.outlineApproved && o.canWrite && !o.locked;
}

/**
 * 지난 보강이 남긴 경고(「분량 보강: …」·「분량 보강 실패: …」 — mg-fill.ts fillWarnings)를 뺀 저장 경고. 다시 돌린 보강의 경고는 mgFillPatch가 새로 붙이므로
 * 빼지 않으면 지난 판과 이번 판의 보강 경고가 함께 남음(분량 어림·실패 까닭이 서로 다름). 「분량: …」(배정 대비 — 다시 점검이 다시 셈)은 그대로
 */
export function withoutFillWarnings(warnings: readonly string[]): string[] {
  return warnings.filter((w) => !w.startsWith("분량 보강: ") && !w.startsWith("분량 보강 실패: "));
}

/**
 * 다시 돌릴 때의 「추진성과 원장 보강으로 채운 절」(runMgFill MgFillInput.closed): 집필 때는 verifyMgDraft의 closed(코드가 원장 줄로 「추진성과」 블록을 채운 절)지만 초안 행에 저장하지 않음.
 * 저장본에서는 코드가 채운 블록과 AI·사람이 쓴 「추진성과」를 가를 수 없어, 「추진성과」 블록이 있는 절을 모두 채운 절로 봄 — 그러면
 * ① 빠진 블록 되살리기(missingBlocks)가 모양이 달라 짝이 안 맞는 그 절의 구성안 「추진성과」를 한 번 더 끼우지 않고(같은 절에 추진성과 둘이 생기지 않음)
 * ② 그 블록은 보강 대상에서 빠짐(fillable — 원장 줄을 AI가 다시 쓰지 않음; 대가는 AI가 쓴 추진성과 블록도 이번엔 늘리지 않는 것).
 * 「추진성과」가 없는 절은 넣지 않아 구성안의 추진성과 블록을 되살릴 수 있음(집필 때와 같음)
 */
export function closedPartsOf(spec: ReportSectionSpec): string[] {
  const at = spec.mg?.at ?? [];
  return [...new Set((spec.blocks ?? []).flatMap((b, i) => (b.label.trim() === CLOSE_LABEL && at[i] ? [at[i]] : [])))];
}
