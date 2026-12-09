import { INPUT_BUDGET } from "../../lib/ai/budget.ts";
import type { UnitEstimate } from "../../lib/evals/estimate.ts";
import { man } from "../../lib/evals/scope-view.ts";

/** 글자 수 표기(1만 이상은 「6.0만」) — 지표 목록 「재료 크기」 칸도 씀 */
export { man };

/**
 * 요청 크기 막대(2026-11-27 XFILE — 지표 하나의 UnitEstimate): 구성안·집필·블록(고치기·보강) 요청 중 큰 쪽의 글자 수 ÷ 요청 입력 상한. 실제 요청을 만드는 함수로 센 값이라 어림이 아니라 요청 크기에 가까움.
 * 풀이 줄 = 프롬프트·요청 + 공통 파일 + 지표 파일 + 확정 과제 원장(큰 쪽 요청 기준). 넘으면 구성안·집필이 멈춤을 미리 알림(자르지 않음). est null = 크기를 읽지 못함
 */
export function SizeMeter({ est, compact }: { est: UnitEstimate | null; compact?: boolean }) {
  if (!est) return <p className="text-xs leading-5 break-keep text-muted">요청 크기를 읽지 못했습니다.</p>;
  const pct = Math.min(100, Math.round(est.ratio * 100));
  const tone = est.level === "over" ? "bg-warn" : est.level === "near" ? "bg-handoff" : "bg-navy";
  const detail = `프롬프트·요청 ${man(est.parts.fixed)} · 공통 파일 ${man(est.parts.common)} · 지표 파일 ${man(est.parts.own)} · 확정 과제 원장 ${man(est.parts.ledgers)}`;
  const title = `${detail}\n구성안 요청 ${est.outline.toLocaleString("ko-KR")}자 · 집필 요청 ${est.draft.toLocaleString("ko-KR")}자 · 블록·보강 요청 ${est.block.toLocaleString("ko-KR")}자 — 큰 쪽이 기준`;
  return (
    <div className="flex min-w-0 flex-col gap-1" title={title}>
      <div className="flex min-w-0 items-center gap-2">
        <div role="meter" aria-label="재료 크기" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1.5 min-w-0 grow overflow-hidden rounded-full bg-line">
          <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
        </div>
        <span className={`shrink-0 font-mono text-xs ${est.level === "over" ? "text-warn" : "text-muted-2"}`}>
          {man(est.total)}자 / {man(INPUT_BUDGET)}
        </span>
      </div>
      {!compact && <p className="text-xs leading-5 break-keep text-muted">{detail}</p>}
      {est.level === "over" && (
        <p role="alert" className="text-xs leading-5 break-keep text-warn">
          요청 입력 상한({man(INPUT_BUDGET)} 토큰)을 넘습니다. 이대로는 입력을 자르지 않고 구성안·집필을 멈춥니다 — 큰 파일을 빼거나 범위를 줄이고, 확정 과제를 줄여 주세요.
        </p>
      )}
      {est.level === "near" && !compact && <p className="text-xs leading-5 break-keep text-muted-2">상한의 80%를 넘었습니다.</p>}
      {est.unread > 0 && !compact && <p className="text-xs leading-5 break-keep text-muted">아직 읽지 못한 파일 {est.unread}개는 글자 수에 들지 않았습니다.</p>}
    </div>
  );
}
