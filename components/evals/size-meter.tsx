import type { MaterialMeter } from "../../app/(app)/evals/settings/match-model.ts";
import { INPUT_BUDGET } from "../../lib/ai/budget.ts";

/** 글자 수 표기(1만 이상은 「6.0만」) — 지표 목록 「재료 크기」 칸도 씀 */
export const man = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)}만` : n.toLocaleString("ko-KR"));

/** 재료 크기 어림 막대: 공통 파일 + 지표 파일 + 확정 매칭 원장 글자 수 ÷ 요청 입력 상한. 넘으면 집필이 멈춤을 미리 알림(자르지 않음) */
export function SizeMeter({ meter, compact }: { meter: MaterialMeter; compact?: boolean }) {
  const pct = Math.min(100, Math.round(meter.ratio * 100));
  const tone = meter.level === "over" ? "bg-warn" : meter.level === "near" ? "bg-handoff" : "bg-navy";
  const detail = `공통 파일 ${meter.common.toLocaleString("ko-KR")}자 · 지표 파일 ${meter.unit.toLocaleString("ko-KR")}자 · 확정 과제 원장 ${meter.ledgers.toLocaleString("ko-KR")}자`;
  return (
    <div className="flex min-w-0 flex-col gap-1" title={detail}>
      <div className="flex min-w-0 items-center gap-2">
        <div role="meter" aria-label="재료 크기 어림" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 min-w-0 grow overflow-hidden rounded-full bg-line">
          <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
        </div>
        <span className={`shrink-0 font-mono text-xs ${meter.level === "over" ? "text-warn" : "text-muted-2"}`}>
          {man(meter.total)}자 / {man(INPUT_BUDGET)}
        </span>
      </div>
      {!compact && <p className="text-xs leading-5 break-keep text-muted">{detail}</p>}
      {meter.level === "over" && (
        <p role="alert" className="text-xs leading-5 break-keep text-warn">
          요청 입력 상한({man(INPUT_BUDGET)} 토큰)을 넘습니다. 이대로는 입력을 자르지 않고 집필을 멈춥니다 — 큰 파일을 빼거나 확정 과제를 줄여 주세요.
        </p>
      )}
      {meter.level === "near" && !compact && <p className="text-xs leading-5 break-keep text-muted-2">상한의 80%를 넘었습니다. 요청에는 지침·프롬프트가 더 붙어 어림보다 큽니다.</p>}
      {meter.unread > 0 && !compact && <p className="text-xs leading-5 break-keep text-muted">아직 읽지 못한 파일 {meter.unread}개는 글자 수에 들지 않았습니다.</p>}
    </div>
  );
}
