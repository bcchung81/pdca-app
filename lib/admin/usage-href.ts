// 관리 › AI 사용량 화면의 주소 만들기(순수). 탭(view)·월(period)·「최근 AI 호출」 거르기 값은 서로 이어받음.

export const USAGE_VIEWS = ["feature", "user", "recent"] as const;
export type UsageView = (typeof USAGE_VIEWS)[number];
export const DEFAULT_USAGE_VIEW: UsageView = "feature";

/** 모르는 값은 기본 탭(기능별) */
export function parseUsageView(v: string): UsageView {
  return (USAGE_VIEWS as readonly string[]).includes(v) ? (v as UsageView) : DEFAULT_USAGE_VIEW;
}

export type UsageQuery = { period: string; view: UsageView; user: string; feature: string; status: string; n: number };

/** 지금 값에 덮어쓸 것만 주면 나머지는 이어받음. 기본 탭·빈 거르기·n=0은 주소에서 뺌 */
export function usageHref(cur: UsageQuery, over: Partial<UsageQuery> = {}): string {
  const q = { ...cur, ...over };
  const p = new URLSearchParams();
  p.set("period", q.period);
  if (q.view !== DEFAULT_USAGE_VIEW) p.set("view", q.view);
  if (q.user) p.set("user", q.user);
  if (q.feature) p.set("feature", q.feature);
  if (q.status) p.set("status", q.status);
  if (q.n) p.set("n", String(q.n));
  return `/admin/usage?${p.toString()}`;
}
