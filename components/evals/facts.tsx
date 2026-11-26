import type { ReactNode } from "react";

/** 라벨 · 값 줄(읽기 전용) — 평가구분 설정의 판형·실적 기간, 지표 설정 옆 창의 지표정의·평가방법 */
export function Facts({ rows }: { rows: Array<{ label: string; value: ReactNode }> }) {
  return (
    <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm max-md:grid-cols-1 max-md:gap-y-0.5">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-xs font-medium text-muted max-md:mt-2">{r.label}</dt>
          <dd className="min-w-0 break-keep whitespace-pre-wrap text-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
