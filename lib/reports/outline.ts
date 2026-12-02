// 경평 초안 목차·쪽 배정(순수). 목차는 카드의 대상사업 → 실행과제 → 과제에서 만들고, 평가내용2 쪽 예산(15±1)을 셉니다.

// 근거(2026-10-12 확인): 작성분량 표(260211)의 사업 총 26·26·27쪽(「… 사업 성과관리의 적정성」 전체) 중 2025 보고서 평가내용2는 인쇄 17·17·18쪽, 그중 과제 소항목(세부 1·2)이 15·15·16쪽.
export const PAGE_BUDGET = { target: 15, tolerance: 1 } as const;
/**
 * 쪽 배정 선택지: 0~max쪽(0.5쪽 단위, report_outline 한도 10쪽) + 지금 값이 그 밖이면 더함 — 주요사업은 3쪽까지(과제당 관행),
 * 경영관리는 기본 배정(작성분량 기준)이 3쪽을 넘을 수 있어(1-1 6쪽·14-2 8쪽) 10쪽까지. 목록에 없는 값은 선택 상자가 첫 항목(0쪽)으로 보여 잘못 저장될 수 있었음(2026-10-10)
 */
export function pageSteps(max: number, current?: number): number[] {
  const top = Math.min(10, Math.max(0, max));
  const steps = Array.from({ length: Math.floor(top * 2) + 1 }, (_, i) => i / 2);
  return current !== undefined && isPageStep(current) && !steps.includes(current) ? [...steps, current].sort((a, b) => a - b) : steps;
}

export interface OutlineCard {
  id: string;
  evalUnitId: string;
  taskNo: string;
  targetBusiness: string;
  executionTask: string;
  executionTaskNo: string;
}

export interface OutlineRow {
  card_id: string;
  eval_unit_id: string;
  section: string;
  subsection: string | null;
  sort: number;
  pages: number;
  /** 목차에 넣을지(경영관리 본보고서 밖 카드는 false — mg-page-plan.ts buildMgOutline). 없으면 넣음(예전과 같음) */
  included?: boolean;
}

/** 이름 끝 원장 목차 메모 하나: 「(11개)」 과제 수 · 「[8p]」·「[1.5p]」 쪽 수(앞 공백 있어도 없어도) */
const MEMO_COUNT = /\s*\((\d+)\s*개\)\s*$/;
const MEMO_PAGES = /\s*\[\s*(\d+(?:\.\d+)?)\s*p\s*\]\s*$/i;

/**
 * 원장 목차 메모 떼기(2026-12-02 사용자 결정): 카드의 대상사업·실행과제 글 끝에 붙은 「(N개)」(과제 수)·「[Np]」(원장 쪽 수)를 떼어 이름과 나눔.
 * 끝에 붙은 것만(순서 「(11개) [8p]」·「[8p] (11개)」 모두), 이름 중간 괄호는 그대로. 메모가 없으면 name은 받은 글 그대로(바이트까지 같음).
 * 카드 데이터·파서(lib/cards/hwp/parse.ts)는 고치지 않고 보이는 곳·쪽 배정만 이 함수로 읽음
 */
export function outlineMemo(text: string): { name: string; count: number | null; pages: number | null } {
  let name = text;
  let count: number | null = null;
  let pages: number | null = null;
  for (;;) {
    const p: RegExpExecArray | null = pages === null ? MEMO_PAGES.exec(name) : null;
    if (p) {
      pages = Number(p[1]);
      name = name.slice(0, p.index);
      continue;
    }
    const c: RegExpExecArray | null = count === null ? MEMO_COUNT.exec(name) : null;
    if (c) {
      count = Number(c[1]);
      name = name.slice(0, c.index);
      continue;
    }
    break;
  }
  return { name: count === null && pages === null ? text : name.trimEnd(), count, pages };
}

/** 메모를 뗀 이름(outlineMemo().name) — 보이는 곳·AI 요청 글 */
export const outlineName = (text: string) => outlineMemo(text).name;

const taskOrder = (t: string) => {
  const [n, s = ""] = t.split("-");
  return [Number(n) || 0, s] as const;
};

/**
 * 카드 → 목차 행(사업별 과제번호 순, 대상사업·실행과제가 1·2단 — 글은 카드 글 그대로, 원장 메모 포함). 기본 쪽수(2026-12-02 사용자 결정):
 * 그 사업 카드의 실행과제 글에 모두 원장 쪽 수 「[Np]」가 있으면 실행과제마다 N쪽을 그 안 과제(과제번호 순)에 0.5쪽 단위로(splitHalves — 과제마다 0.5~3쪽이라 원장보다 많을 수 있음),
 * 하나라도 없으면 예전처럼 예산 ÷ 과제 수(splitBudget)
 */
export function buildOutline(cards: OutlineCard[]): OutlineRow[] {
  const rows: OutlineRow[] = [];
  for (const unit of [...new Set(cards.map((c) => c.evalUnitId))].sort()) {
    const list = cards
      .filter((c) => c.evalUnitId === unit)
      .sort((a, b) => {
        const [an, as] = taskOrder(a.taskNo);
        const [bn, bs] = taskOrder(b.taskNo);
        return an - bn || as.localeCompare(bs, "ko");
      });
    const built = list.map((c, i) => ({
      card_id: c.id,
      eval_unit_id: unit,
      section: c.targetBusiness.trim() || "대상사업 미지정",
      subsection: c.executionTask.trim() ? `${c.executionTaskNo ? `${c.executionTaskNo}. ` : ""}${c.executionTask.trim()}` : null,
      sort: i,
      pages: 0,
    }));
    const ledger = list.map((c) => outlineMemo(c.executionTask.trim()).pages);
    if (list.length && ledger.every((p) => p !== null)) {
      // 실행과제(대상사업·실행과제 글이 같은 과제) 묶음마다 첫 과제의 원장 쪽 수를 나눔
      const groups = new Map<string, number[]>();
      built.forEach((r, i) => {
        const k = `${r.section}\u0000${r.subsection ?? ""}`;
        groups.set(k, [...(groups.get(k) ?? []), i]);
      });
      for (const idx of groups.values()) {
        const pages = splitHalves(Math.round(ledger[idx[0]]! * 2), idx.length);
        idx.forEach((at, j) => (built[at].pages = pages[j]));
      }
    } else {
      const pages = splitBudget(list.length);
      built.forEach((r, i) => (r.pages = pages[i]));
    }
    rows.push(...built);
  }
  return rows;
}

/** 예산(15쪽)을 과제 n개에 0.5쪽 단위로 나눔: 합이 예산에 맞게(앞 과제부터 0.5쪽씩 더), 과제마다 0.5~3쪽 */
export function splitBudget(n: number): number[] {
  return splitHalves(PAGE_BUDGET.target * 2, n);
}

/** 반쪽 수 halves를 과제 n개에 나눔: 과제마다 1~6반쪽(0.5~3쪽), 내림 뒤 남는 반쪽은 앞 과제부터 1개씩 — 모자라면 최소 0.5쪽이라 합이 넘을 수 있음 */
export function splitHalves(halves: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.min(6, Math.max(1, Math.floor(halves / n)));
  let rest = Math.max(0, halves - base * n);
  return Array.from({ length: n }, () => {
    const extra = rest > 0 && base < 6 ? 1 : 0;
    rest -= extra;
    return (base + extra) / 2;
  });
}

/** 쪽 예산 상태: 모자람·맞음·넘침 */
export function budgetState(sum: number): "under" | "ok" | "over" {
  if (sum < PAGE_BUDGET.target - PAGE_BUDGET.tolerance) return "under";
  if (sum > PAGE_BUDGET.target + PAGE_BUDGET.tolerance) return "over";
  return "ok";
}

/**
 * 실행과제마다 쪽 배정 합이 정수 쪽이 아닌 곳(반쪽이 빔) — 2025 최종본은 대상사업·실행과제가 바뀔 때 새 쪽에서 시작하므로(사업 단위 조판 lib/reports/business-layout.ts)
 * 실행과제 배정 합이 X.5쪽이면 마지막 쪽 반이 빔(09.27 호스티드: 배정 합 15쪽이 조판에서 17·18쪽). 넣은 과제만 셈
 */
export function halfPageTasks(rows: Array<{ section: string; subsection: string | null; pages: number | string; included?: boolean }>): Array<{ section: string; subsection: string; sum: number }> {
  const sums = new Map<string, { section: string; subsection: string; sum: number }>();
  for (const r of rows) {
    if (r.included === false) continue;
    const k = `${r.section}\u0000${r.subsection ?? ""}`;
    const cur = sums.get(k) ?? { section: r.section, subsection: r.subsection ?? "", sum: 0 };
    cur.sum += Number(r.pages) || 0;
    sums.set(k, cur);
  }
  return [...sums.values()].filter((x) => x.sum > 0 && Math.round(x.sum * 2) % 2 === 1);
}

/**
 * 원장 쪽 수와 다른 대상사업·실행과제(2026-12-02 사용자 결정 — 목차 화면 표지): 목차 글 끝 「[Np]」(outlineMemo)가 있는 단마다 넣은 과제의 쪽 배정 합과 견줌.
 * 대상사업은 section, 실행과제는 section·subsection 묶음(halfPageTasks와 같은 묶음). 원장 메모가 없는 단은 안 나옴
 */
export function ledgerGaps(rows: Array<{ section: string; subsection: string | null; pages: number | string; included?: boolean }>): Array<{ section: string; subsection: string | null; ledger: number; sum: number }> {
  const sums = new Map<string, { section: string; subsection: string | null; ledger: number; sum: number }>();
  const add = (k: string, section: string, subsection: string | null, text: string, r: (typeof rows)[number]) => {
    const ledger = outlineMemo(text).pages;
    if (ledger === null) return;
    const cur = sums.get(k) ?? { section, subsection, ledger, sum: 0 };
    if (r.included !== false) cur.sum += Number(r.pages) || 0;
    sums.set(k, cur);
  };
  for (const r of rows) {
    add(r.section, r.section, null, r.section, r);
    if (r.subsection) add(`${r.section}\u0000${r.subsection}`, r.section, r.subsection, r.subsection, r);
  }
  return [...sums.values()].filter((x) => Math.abs(x.sum - x.ledger) > 1e-9);
}

export function isPageStep(v: number): boolean {
  return Number.isFinite(v) && v >= 0 && v <= 10 && Math.round(v * 2) === v * 2;
}
