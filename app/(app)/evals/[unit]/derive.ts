// 지표 초안 화면·목록의 파생 값(순수 — 조회는 load.ts, 그리기는 page.tsx·components/evals/*.tsx). 읽기 전용 판정·상태 표지·분량 한 줄·옆 창 주소·머리 단추·더보기 메뉴.
// 입출력·server-only 없음(시험이 import) — 카드 초안 화면(app/(app)/reports/cards/[uid]/derive.ts)의 지표판.

import type { FileAreaUnit } from "../../../../components/evals/file-area";
import type { EvalMaterialItem } from "../../../../components/evals/file-row";
import type { SourceFile } from "../../../../components/reports/draft-workbench";
import type { MenuItem } from "../../../../components/reports/draft-workspace";
import { AI_EXCLUDED_REASON } from "../../../../lib/evals/files.ts";
import { type PageFormat, volumeScale } from "../../../../lib/evals/page-format.ts";
import { UNIT_GUIDE } from "../../../../lib/evals/guide-view.ts";
import { inScope } from "../../../../lib/evals/scope.ts";
import { unitKey } from "../../../../lib/evals/subject.ts";
import { evPageMm } from "../../../../lib/evals/engine.ts";
import { withReturn } from "../../../../lib/nav/return-to.ts";
import { mgSpecHeight } from "../../../../lib/reports/business-layout.ts";
import { FILL_AGAIN_MENU } from "../../../../lib/reports/mg-fill-again.ts";
import { PAGE_MM } from "../../../../lib/reports/fit.ts";
import type { ReportSectionSpec } from "../../../../lib/reports/section.ts";

/** 확정 중 쓰기를 막는 문구(서버 액션과 같은 글 — 화면 띠) */
export const CONFIRMED_NOTE = "확정한 지표입니다 — 고치려면 확정을 풀어 주세요.";
/** 평가담당이 아닌 사람의 안내 */
export const VIEWER_NOTE = "보기 전용입니다 — 이 평가구분의 초안은 평가담당·관리자만 씁니다(성과관리팀은 보기만).";

/** 화면 단추 노출 판정 — 쓰기·확정·풀기 단추는 여기서 거짓이면 그리지 않음(서버가 다시 막음) */
export interface UnitUi {
  /** 구성안·집필·고치기·되돌리기·자료 올리기 등 쓰기 도구 */
  canWrite: boolean;
  /** 「확정」 단추(집필본이 있고 확정 전) */
  canConfirm: boolean;
  /** 「확정 풀기」 단추 */
  canUnlock: boolean;
  /** 읽기 전용 까닭(없으면 null) */
  note: string | null;
}

/** 쓰기 권한(평가담당·관리자) · 확정 여부 · 집필본 유무 → 단추 노출. 성과관리팀(canManage 거짓)은 늘 보기만 */
export function unitUiState(o: { canManage: boolean; confirmed: boolean; hasSpec: boolean }): UnitUi {
  if (!o.canManage) return { canWrite: false, canConfirm: false, canUnlock: false, note: VIEWER_NOTE };
  if (o.confirmed) return { canWrite: false, canConfirm: false, canUnlock: true, note: CONFIRMED_NOTE };
  return { canWrite: true, canConfirm: o.hasSpec, canUnlock: false, note: null };
}

/** 초안 상태(목록·머리 표지) */
export type DraftState = "none" | "outline" | "draft" | "confirmed";
export const DRAFT_STATE_LABEL: Record<DraftState, string> = { none: "없음", outline: "구성안", draft: "집필", confirmed: "확정" };

/** eval_unit_drafts 한 줄에서 상태 — confirmed_at → 확정, spec(집필본) → 집필, outline_status → 구성안. 행이 없으면 없음 */
export function draftStateOf(row: { confirmed_at: string | null; has_spec: boolean; outline_status: string | null } | null): DraftState {
  if (!row) return "none";
  if (row.confirmed_at) return "confirmed";
  if (row.has_spec) return "draft";
  return row.outline_status ? "outline" : "none";
}

/** 분량 한 줄: 어림 쪽(그린 초안의 높이 ÷ 한 쪽 높이) / 배정 쪽. 판형이 있으면 「A4 기준 어림」(분량 환산 반영) + 출처·확인일 title */
export interface VolumeLine {
  text: string;
  title: string;
  /** 어림이 배정의 ±25% 밖 */
  off: boolean;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function volumeLine(spec: ReportSectionSpec | null, assigned: number | null, fmt: PageFormat | null): VolumeLine | null {
  if (!spec?.blocks?.length || !(typeof assigned === "number" && assigned > 0)) return null;
  const page = spec.mg?.pageMm || evPageMm(fmt ?? {}) || PAGE_MM.height;
  const pages = mgSpecHeight(spec) / page;
  const hasFormat = Boolean(fmt) && volumeScale(fmt ?? {}) !== 1;
  const src = fmt ? [fmt.source && `출처 ${fmt.source}`, fmt.asOf && `확인 ${fmt.asOf}`].filter(Boolean).join(" · ") : "";
  return {
    text: `${hasFormat ? "A4 기준 " : ""}어림 ${r1(pages)}쪽 / 배정 ${assigned}쪽`,
    title: hasFormat ? `판형 환산(한 쪽 ${Math.round(page)}mm)${src ? ` — ${src}` : ""}` : `화면 판면 기준 어림(한 쪽 ${Math.round(page)}mm)`,
    off: Math.abs(pages - assigned) / assigned > 0.25,
  };
}

/** 작업대 옆 창 주소(같은 화면 위에 겹침 — 떠나지 않아 적던 요청·고른 근거가 남음) */
export interface UnitPeekHrefs {
  /** 지표 작성 지침(?guide=1) */
  guide: string;
  /** 지표 설정 — 쪽수·사업명·평가 기준(?unit=1) */
  unit: string;
  /** 과제 매칭(?match=1) — 과제원장은 matchCardHref(match, uid)로 card만 더함 */
  match: string;
  /** 자료 — 이 지표·평가구분 공통 자료 파일 관리와 재료 크기(?files=1) */
  files: string;
  /** 옆 창 닫기(작업대 그대로) */
  close: string;
}

/** 작업대 옆 창 넷과 닫기 주소 — 모두 같은 화면 /evals/<지표>이고 돌아갈 주소(from, 목록 복귀)를 이어 둠(앱 밖 주소는 버림) */
export function unitPeekHrefs(unitId: string, from: string | null): UnitPeekHrefs {
  const base = `/evals/${encodeURIComponent(unitId)}`;
  return {
    guide: withReturn(`${base}?guide=1`, from),
    unit: withReturn(`${base}?unit=1`, from),
    match: withReturn(`${base}?match=1`, from),
    files: withReturn(`${base}?files=1`, from),
    close: withReturn(base, from),
  };
}

export type UnitPeek = "guide" | "unit" | "match" | "files";

/** 주소에서 열 옆 창 하나 — 한 번에 하나만, 겹치면 지침 > 지표 설정 > 과제 매칭 > 자료 */
export function unitPeekOf(sp: Readonly<Record<string, string | string[] | undefined>>): UnitPeek | null {
  const on = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) === "1";
  return on("guide") ? "guide" : on("unit") ? "unit" : on("match") ? "match" : on("files") ? "files" : null;
}

/** 머리 옆 창 단추 하나(작업대 머리 「수정 이력」 앞 — components/evals/unit-head.tsx가 그림) */
export interface UnitHeadButton {
  key: "guide" | "match" | "files";
  /** 보이는 이름(아이콘 옆) */
  label: string;
  /** 이름 뒤 수(지침은 없음) */
  count: number | null;
  /** 누르면 갈 주소 — 이 창이 열려 있으면 닫기(작업대 그대로), 아니면 이 창 열기 */
  href: string;
  /** 이 창이 열려 있음(눌린 모양) */
  on: boolean;
  title: string;
}

/**
 * 머리 옆 창 단추 셋(지침 · 과제 매칭 N · 자료 N) — 모두 주소로 여는 옆 창(한 번에 하나). 열려 있는 창의 단추는 눌린 모양이고 다시 누르면 닫음.
 * matched = 재료로 들어가는 확정 매칭 과제 수, files = 이 지표 + 평가구분 공통 자료 파일 수
 */
export function unitHeadButtons(o: { hrefs: UnitPeekHrefs; peek: UnitPeek | null; matched: number; files: number }): UnitHeadButton[] {
  const make = (key: UnitHeadButton["key"], label: string, count: number | null, title: string): UnitHeadButton => {
    const on = o.peek === key;
    return { key, label, count, href: on ? o.hrefs.close : o.hrefs[key], on, title: on ? `${label} 창 닫기` : title };
  };
  return [
    make("guide", "지침", null, `${UNIT_GUIDE.label} — ${UNIT_GUIDE.help}`),
    make("match", "과제 매칭", o.matched, `과제 매칭 — 확정 ${o.matched}건, 확정한 과제의 원장만 재료로 들어감`),
    make("files", "자료", o.files, `자료 — 이 지표·평가구분 공통 자료 파일 ${o.files}개 올리기·고치기와 재료 크기`),
  ];
}

/**
 * 머리 더보기 메뉴(지표에 없는 기능 — 카드 보기·보고서·사업 조판 — 은 없음). HWPX는 화면 그대로(dom — 초안 판 version이 있을 때) 하나.
 * 실패하면 대체 없이 까닭만(2026-12-01 — 개조식 내려받기는 뺌). 지침·과제 매칭은 머리 단추(unitHeadButtons)에 있어 메뉴에는 지표 설정만.
 * fill = 맨 앞에 「분량 보강 다시」(lib/reports/mg-fill-again.ts fillAgainVisible — 카드 경영관리 초안과 같은 항목)
 */
export function unitMenuOf(o: { unitId: string; hasSpec: boolean; version: string | null; hrefs: Pick<UnitPeekHrefs, "unit">; fill?: boolean }): MenuItem[] {
  const hwpx = `/evals/${o.unitId}/hwpx`;
  return [
    ...(o.fill ? [{ href: "", act: "fill" as const, ...FILL_AGAIN_MENU }] : []),
    ...(o.hasSpec && o.version
      ? [{ href: hwpx, label: "HWPX 내려받기", hint: "화면 그대로(HWPX) — 미리보기 배치대로 옮김, 여러 쪽은 한글이 나눔", dom: { uid: unitKey(o.unitId), version: o.version, limitMm: null, fallback: null } }]
      : []),
    { href: o.hrefs.unit, label: "지표 설정", hint: "쪽수·사업명·평가 기준" },
    { href: "/help#report-fonts", label: "글꼴 안내", hint: "화면·한글을 같은 글꼴로 — KoPub 2.0 설치" },
  ];
}

/**
 * 근거 고르기 재료: 범위에 이 지표가 든 지표 지정 파일(이 지표만·여러 지표) → 「카드 전용 자료」 자리(cardFiles), 평가구분 공통 파일 → 「보고서 추가자료」 자리(reportFiles).
 * 요청에 보내는 근거 id는 두 갈래 모두 eval_materials.id(서버 prepare가 범위에 이 지표가 든 파일만 받음 — 범위 밖 파일은 거절). 판정은 inScope(m.scope, unitId)뿐(올린 자리 unitId는 안 봄).
 * 「AI에 보내지 않음」 파일은 고를 수 없고 이유를 읽기 실패 자리(parseError)로 보임(서버도 뺌).
 * 글자 수는 sent(요청 때 보내는 글 — 절 나누기 + 표 평탄화, UnitEstimate.files)가 있으면 그 값, 없으면 저장된 글자 수
 */
export function sourceFilesOfUnit(items: readonly EvalMaterialItem[], unitId: string, sent?: Readonly<Record<string, number>> | null): { cardFiles: SourceFile[]; reportFiles: SourceFile[] } {
  const of = (m: EvalMaterialItem): SourceFile => ({ id: m.id, fileName: m.fileName, bytes: m.bytes, url: m.url, createdAt: m.createdAt, attachable: !m.aiExcluded && m.parseStatus !== "failed", parseError: m.aiExcluded ? AI_EXCLUDED_REASON : m.parseError, chars: sent?.[m.id] ?? m.chars, ...(m.aiExcluded ? { aiExcluded: true } : {}) });
  return { cardFiles: items.filter((m) => m.scope !== null && inScope(m.scope, unitId)).map(of), reportFiles: items.filter((m) => m.scope === null).map(of) };
}

/** 범위 고르기·평가내용 칸에 넘기는 지표 한 줄(번호는 공식 번호, 없으면 id · 평가내용 이름은 설정에서 적은 사업명이 앞섬) */
export function fileAreaUnitOf(u: {
  id: string;
  officialNo: string | null;
  name: string;
  itemMode: "criteria" | "project";
  evals: ReadonlyArray<{ no: number; title: string }>;
  itemNotes: Readonly<Record<string, { title?: string } | undefined>>;
}): FileAreaUnit {
  return { id: u.id, no: u.officialNo ?? u.id, name: u.name, itemMode: u.itemMode, evalNos: u.evals.map((e) => ({ no: e.no, label: `평가내용 ${e.no} · ${u.itemNotes[String(e.no)]?.title || e.title}` })) };
}

/** 이 초안이 쓴 자료(spec.sources의 eval) 중 이 지표 파일·공통 파일 id — 근거 창의 「지난 초안에 넣은 자료」. 집필본이 없거나 근거 목록이 없으면 null(모두 넣음) */
export function usedOfUnit(spec: ReportSectionSpec | null, updatedAt: string | null, files: { cardFiles: readonly SourceFile[]; reportFiles: readonly SourceFile[] }): { card: string[]; report: string[]; at: string } | null {
  if (!spec?.sources || !updatedAt) return null;
  const ids = new Set(spec.sources.filter((s) => (s.kind as string) === "eval").map((s) => s.id));
  return { card: files.cardFiles.map((f) => f.id).filter((id) => ids.has(id)), report: files.reportFiles.map((f) => f.id).filter((id) => ids.has(id)), at: updatedAt };
}
