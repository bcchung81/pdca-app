// 「올릴 자료」 안내(순수 — 2026-12-07 사용자 결정 3 A·B): 평가구분 지표 초안의 빈 곳을 「어떤 파일을 어디에 올리면 닫히나」로 모음.
// 재료: 구성안 coverage의 「자료 필요」(item·point·why) · 구성안 경고 「자료 필요 N건: …」(「 · 」로 나눠 「평가내용 N」 머리로 평가내용에 붙임, 못 붙이면 지표 전체)
// · 초안 【확인】 평가내용별 수(lib/evals/overview.ts unitTodos) · 범위 안 자료 파일 · 평가구분 실적 기간 · 확정 매칭 수 · 초안 시각.
// 화면: 자료 창 맨 위 「올릴 자료 N」(components/evals/files-peek.tsx) · 작업대 「채울 자료」의 평가내용별 한 줄(lib/reports/draft-thread.ts TodoInput.unitNeeds — unitNeedsOf).
// 판정·셈만(읽기는 부르는 쪽) — 같은 입력이면 같은 출력.

import type { TodoInput } from "../reports/draft-thread.ts";
import { inScope } from "./scope.ts";

/** 숫자 근거로 올릴 자료의 예(계획서·조치계획은 약속이라 숫자 근거가 아님 — lib/evals/files.ts NON_EVIDENCE_DOC_TYPES) */
export const UPLOAD_EVIDENCE_HINT = "결과보고·내부결재·집계표 — 계획서·조치계획은 숫자 근거가 아닙니다";

/** 범위 안 자료 파일 하나(components/evals/file-row.tsx EvalMaterialItem에서 고른 칸) */
export interface UploadNeedFile {
  id: string;
  name: string;
  docType: number;
  /** 요청 때 실제로 숫자 근거인지(materialIsEvidence — 종류·스캔·그림 설명·AI 제외까지 본 판정) */
  evidence: boolean;
  /** 실적 기준일(YYYY-MM-DD, 없으면 null) */
  asOf: string | null;
  /** 올린 때(ISO) */
  createdAt: string;
  /** 평가내용 번호(0 = 지표 전체) */
  evalNo: number;
  /** 범위(null = 평가구분 공통 — lib/evals/scope.ts) */
  scope: string[] | null;
}

export interface UploadNeedsInput {
  unitId: string;
  /** 평가 연도(빈칸 줄의 「’26」) */
  year: number;
  /** 평가내용 번호·제목(설정 순서) */
  evals: ReadonlyArray<{ no: number; title: string }>;
  /** 구성안 편람 항목 대응(Composition.mg.coverage — 「자료 필요」만 씀, 없으면 빈 목록) */
  coverage: ReadonlyArray<{ item: number; point?: number; state: string; why: string }>;
  /** 구성안 경고(「자료 필요 N건: …」 줄만 읽음) */
  outlineWarnings: readonly string[];
  /** 초안 【확인】 평가내용별(unitTodos(spec).groups — 초안이 없으면 빈 목록) */
  todos: ReadonlyArray<{ evalNo: number | null; evalTitle: string; places: ReadonlyArray<{ needs: readonly string[] }> }>;
  files: readonly UploadNeedFile[];
  /** 평가구분 실적 기간(eval_kind_settings.meta.period — 모르면 null) */
  period: { from: string | null; to: string | null } | null;
  /** 확정 매칭 과제 수 */
  matched: number;
  /** 초안 시각(집필 때 — 없으면 null: 「올림」 판정 안 함) */
  draftAt: string | null;
}

/** 평가내용 하나의 올릴 자료 */
export interface UploadNeedItem {
  /** 평가내용 번호(null = 지표 전체) */
  evalNo: number | null;
  title: string;
  /** 필요한 자료 글(구성안 자료 필요 — 같은 글은 한 번) */
  needs: string[];
  /** 초안 【확인】 수(막힌 자리) */
  blocked: number;
  /** 그 평가내용(또는 지표 전체) 범위에 초안 뒤 올린 숫자 근거 파일이 있음 — 「자료 반영 고치기」가 남음 */
  uploaded: boolean;
}

export interface UploadNeeds {
  /** 맨 위 빈칸 줄(해당할 때만) */
  gaps: string[];
  items: UploadNeedItem[];
}

const NEED_HEAD = /^자료 필요 \d+건:\s*/;
const EVAL_HEAD = /^평가내용\s*(\d+)/;
const yy = (y: number) => `’${String(y).slice(-2)}`;
const outside = (asOf: string, p: { from: string | null; to: string | null }) => (p.from !== null && asOf < p.from) || (p.to !== null && asOf > p.to);
const names = (xs: readonly string[]) => `${xs.slice(0, 3).map((x) => `「${x}」`).join(" · ")}${xs.length > 3 ? ` 외 ${xs.length - 3}건` : ""}`;

/**
 * 올릴 자료 셈. 빈칸 줄(이 순서, 해당할 때만): 실적 기간 안(기준일이 없으면 안으로 봄) 숫자 근거 파일 0개 · ① 실적 파일 중 기준일이 실적 기간 밖인 것 · 확정 매칭 0건.
 * 평가내용별 항목: 자료 필요 글이나 【확인】이 있는 평가내용만, 번호 순(지표 전체는 끝). 제목은 설정 → 【확인】 묶음 순.
 * 「올림」: 초안 시각 뒤에 올린 숫자 근거 파일 중 평가내용 번호가 같거나 0(지표 전체)인 것이 있음(지표 전체 항목은 어느 파일이든)
 */
export function uploadNeeds(i: UploadNeedsInput): UploadNeeds {
  const files = i.files.filter((f) => inScope(f.scope, i.unitId));
  const evidence = files.filter((f) => f.evidence);
  const p = i.period && (i.period.from || i.period.to) ? i.period : null;
  const gaps: string[] = [];
  const inPeriod = evidence.filter((f) => !p || f.asOf === null || !outside(f.asOf, p));
  if (!inPeriod.length) gaps.push(`${yy(i.year)} 실적 근거 파일 0개`);
  if (p) {
    const off = evidence.filter((f) => f.docType === 1 && f.asOf !== null && outside(f.asOf, p));
    if (off.length) {
      const years = [...new Set(off.map((f) => yy(Number(f.asOf!.slice(0, 4)))))].sort();
      gaps.push(`① 실적 파일 ${off.length}개의 기준일이 실적 기간(${p.from ?? ""}~${p.to ?? ""}) 밖(예: ${years.join("·")}) — ${names(off.map((f) => f.name))}`);
    }
  }
  if (i.matched === 0) gaps.push("확정 매칭 0건");

  const byNo = new Map<number | null, UploadNeedItem>();
  const titleOf = new Map(i.evals.map((e) => [e.no, e.title] as const));
  const item = (no: number | null) => {
    let it = byNo.get(no);
    if (!it) byNo.set(no, (it = { evalNo: no, title: no === null ? "지표 전체" : (titleOf.get(no) ?? ""), needs: [], blocked: 0, uploaded: false }));
    return it;
  };
  const addNeed = (no: number | null, text: string) => {
    const t = text.trim();
    if (!t) return;
    const it = item(no);
    if (!it.needs.includes(t)) it.needs.push(t);
  };
  for (const c of i.coverage) if (c.state === "자료 필요") addNeed(c.item, `${c.point ? `착안사항 ${c.point}: ` : ""}${c.why}`);
  for (const w of i.outlineWarnings) {
    if (!NEED_HEAD.test(w)) continue;
    for (const part of w.replace(NEED_HEAD, "").split(" · ")) {
      const m = EVAL_HEAD.exec(part.trim());
      addNeed(m ? Number(m[1]) : null, part);
    }
  }
  for (const g of i.todos) {
    const n = g.places.reduce((s, pl) => s + pl.needs.length, 0);
    if (!n) continue;
    const it = item(g.evalNo);
    it.blocked += n;
    if (!it.title && g.evalTitle) it.title = g.evalTitle;
  }
  const items = [...byNo.values()].sort((a, b) => (a.evalNo ?? Number.POSITIVE_INFINITY) - (b.evalNo ?? Number.POSITIVE_INFINITY));
  if (i.draftAt) {
    const after = evidence.filter((f) => Date.parse(f.createdAt) > Date.parse(i.draftAt!));
    for (const it of items) it.uploaded = after.some((f) => it.evalNo === null || f.evalNo === 0 || f.evalNo === it.evalNo);
  }
  return { gaps, items };
}

/** 자료 창의 항목 자리(작업대 「채울 자료」 링크의 # 열쇠) */
export const needAnchor = (evalNo: number | null) => `need-${evalNo ?? "all"}`;

/** 올리기 양식 자리(「이 자료 올리기」가 펼친 양식으로 내려감) */
export const UPLOAD_ANCHOR = "upload";

/** 「이 자료 올리기」 주소: 자료 창 주소(base) + need=<평가내용 번호, 지표 전체 0> → 페이지가 readNeedPreset으로 읽어 올리기 양식을 펼치고 미리 채움 */
export function needUploadHref(base: string, evalNo: number | null): string {
  const path = base.split("#")[0];
  return `${path}${path.includes("?") ? "&" : "?"}need=${evalNo ?? 0}#${UPLOAD_ANCHOR}`;
}

/** 주소의 need 값 → 올리기 양식 미리 채움(없거나 틀리면 null) */
export function readNeedPreset(v: string | string[] | undefined): { evalNo: number } | null {
  if (typeof v !== "string" || !/^\d{1,3}$/.test(v)) return null;
  return { evalNo: Number(v) };
}

/** 올릴 자료 → 작업대 할 일 묶음 값(TodoInput.unitNeeds). href = 자료 창 그 항목(부르는 쪽이 자료 창 주소로 만듦) */
export function unitNeedsOf(n: UploadNeeds, hrefOf: (evalNo: number | null) => string): NonNullable<TodoInput["unitNeeds"]> {
  return n.items.map((it) => ({ evalNo: it.evalNo, title: it.title, blocked: it.blocked, need: it.needs.join(" · "), href: hrefOf(it.evalNo) }));
}
