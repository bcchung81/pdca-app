// 팀을 본부로 묶기·열람 범위 요약 — 입출력 없는 순수 로직(클라이언트 컴포넌트도 import)
const NO_HQ = "본부 없음";

/** 본부별로 묶음(본부 이름 가나다순, 본부 안 팀은 입력 순서). 본부 없으면 「본부 없음」 */
export function groupByHq<T extends { hq: string | null }>(teams: T[]): Array<[string, T[]]> {
  const by = new Map<string, T[]>();
  for (const t of teams) by.set(t.hq ?? NO_HQ, [...(by.get(t.hq ?? NO_HQ) ?? []), t]);
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0], "ko"));
}

/** 열람 범위 표지 글. 팀을 다 고른 본부는 본부로 접고(「본부 없음」은 접지 않음), 나머지는 낱팀 수 */
export function scopeSummary(
  scope: { all: boolean; teamIds: number[] },
  teams: Array<{ id: number; name: string; hq: string | null }>,
): { text: string; title: string } {
  if (scope.all) return { text: "전체", title: "모든 팀" };
  const picked = new Set(scope.teamIds);
  const full: string[] = [];
  let loose = picked.size; // 본부로 접히지 않은 팀 수(목록에 없는 id 포함)
  const lines: string[] = [];
  for (const [hq, list] of groupByHq(teams)) {
    const on = list.filter((t) => picked.has(t.id));
    if (on.length === 0) continue;
    lines.push(`${hq}: ${on.map((t) => t.name).join(", ")}`);
    if (hq !== NO_HQ && on.length === list.length) {
      full.push(hq);
      loose -= on.length;
    }
  }
  const parts: string[] = [];
  if (full.length > 0) parts.push(full.length <= 2 ? full.join("·") : `본부 ${full.length}`);
  if (loose > 0) parts.push(`팀 ${loose}`);
  return { text: parts.join(" · "), title: lines.join("\n") };
}
