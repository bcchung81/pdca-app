import { cache } from "react";
import { man } from "../../../components/evals/size-meter";
import type { UnitEstimate } from "../../../lib/evals/estimate.ts";
import { EVAL_YEAR, isEvalKind } from "../../../lib/evals/kinds.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { loadKindEstimates } from "./estimate-load.ts";

/**
 * 평가구분 한 곳의 지표별 재료 크기 어림(요청 안에서 한 번만 읽음 — React.cache, 인자는 문자열만).
 * 목록은 이 약속을 await하지 않고 「재료 크기」 칸(SizeCell)만 Suspense 안에서 기다림 — 느린 읽기가 목록 전체를 붙잡지 않게.
 * 매칭 옆 창이 열렸을 때만 그 지표 값을 같은 약속으로 await(읽기 중복 없음).
 */
export const loadEstimatesOnce = cache(async (kind: string): Promise<Map<string, UnitEstimate>> => {
  if (!isEvalKind(kind)) return new Map();
  const supabase = await createClient();
  const { before } = await loadKindEstimates(supabase, kind, EVAL_YEAR);
  return new Map(before.map((e) => [e.unitId, e]));
});

/** 「재료 크기」 칸 안의 값(async 서버 부품 — 목록의 td 안 Suspense에서 기다림). 문구·경고색(80% 넘으면)은 그대로, 못 읽었으면 「—」 */
export async function SizeCell({ kind, unitId }: { kind: string; unitId: string }) {
  const est = (await loadEstimatesOnce(kind)).get(unitId) ?? null;
  return (
    <span
      className={!est || est.level === "ok" ? "text-muted-2" : "text-warn"}
      title={
        est
          ? `프롬프트·요청 ${man(est.parts.fixed)} · 공통 파일 ${man(est.parts.common)} · 지표 파일 ${man(est.parts.own)} · 확정 과제 원장 ${man(est.parts.ledgers)} — 구성안·집필·블록·보강 중 큰 요청 기준(작업대 「자료」 창과 같은 값)`
          : "요청 크기를 읽지 못했습니다"
      }
    >
      {est ? (
        <>
          {man(est.total)}자 <span className="text-xs">({Math.round(est.ratio * 100)}%)</span>
        </>
      ) : (
        "—"
      )}
    </span>
  );
}
