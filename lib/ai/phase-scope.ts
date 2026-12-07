// AI 작업 단계 「답을 쓰는 중」(writing) 신호(2026-12-08 속도 2단계 A3 — 마이그레이션 20261208110000, docs/design/ai-assist.md).
// 백그라운드 작업(lib/ai/background.ts launchAiJob)이 작업 범위(호출 기록 행 id·사용자 권한 클라이언트·작업 기능 키)를 열고, lib/ai/run.ts structuredApi가
// 그 안에서 API 스트림의 첫 글 블록(stream-timing의 text와 같은 순간)을 보면 한 번 부름. 진행 줄은 서버가 실제로 본 이 순간만 알림(지어내지 않음).
// CLI 경로·작업 밖 호출(과제 매칭·업로드 때 그림 판독)은 범위가 없거나 기능이 달라 신호가 없음. 표시가 실패해도 AI 요청은 그대로(markAiPhase는 던지지 않음).
// 서버 전용(node:async_hooks) — 화면 묶음이 읽는 lib/ai/request-phase.ts와 나눔.

import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";
import { markAiPhase } from "./request-phase.ts";

interface PhaseTarget {
  db: Pick<SupabaseClient, "rpc">;
  /** 작업의 호출 기록 행(ai_requests.id) */
  id: number;
  /** 작업 기능 키(JOB_KINDS[kind].feature) — 같은 작업 안의 다른 기능 호출(그림 판독 등)로는 신호를 내지 않음 */
  feature: string;
}

const scope = new AsyncLocalStorage<PhaseTarget & { sent: boolean }>();

/** fn을 작업 범위 안에서 돌림 */
export function withPhaseScope<T>(target: PhaseTarget, fn: () => Promise<T>): Promise<T> {
  return scope.run({ ...target, sent: false }, fn);
}

/**
 * 이 호출(feature)의 「답 쓰기 시작」 신호 — 지금 작업 범위가 같은 기능이면 함수, 아니면 null. 부르면 작업마다 처음 한 번만 rpc(기다리지 않음 — 스트림을 막지 않음).
 * 범위는 호출 시작 때 잡음(스트림 이벤트 처리기 안에서 다시 찾지 않게)
 */
export function writingSignal(feature: string): (() => void) | null {
  const t = scope.getStore();
  if (!t || t.feature !== feature) return null;
  return () => {
    if (t.sent) return;
    t.sent = true;
    void markAiPhase(t.db, t.id, "writing");
  };
}
