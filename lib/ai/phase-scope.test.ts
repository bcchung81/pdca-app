// 「답을 쓰는 중」 신호(lib/ai/phase-scope.ts — 2026-12-08 속도 2단계 A3): 작업 범위 안 같은 기능 호출에서만, 작업마다 한 번, 범위 밖·다른 기능은 신호 없음, 표시 실패는 던지지 않음.
// 실제 DB 판정(writing은 비어 있을 때만 — first_saved를 덮지 않음)은 마이그레이션 20261208110000 본문(request-phase.test.ts가 글로 대조).
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from "node:assert/strict";
import { test } from "node:test";
import { withPhaseScope, writingSignal } from "./phase-scope.ts";
import { writingProgress, WRITING_TAIL } from "./progress.ts";

const fakeDb = (calls: any[], fail = false) => ({ rpc: async (fn: string, a: any) => (calls.push([fn, a]), fail ? { data: null, error: { message: "거절" } } : { data: true, error: null }) }) as any;
const tick = () => new Promise((r) => setTimeout(r, 0));

test("writingSignal: 범위 밖·다른 기능이면 null, 같은 기능이면 작업마다 처음 한 번만 rpc(writing)", async () => {
  assert.equal(writingSignal("card_assist"), null, "작업 밖(과제 매칭·업로드 그림 판독 등)");
  const calls: any[] = [];
  await withPhaseScope({ db: fakeDb(calls), id: 7, feature: "card_assist" }, async () => {
    assert.equal(writingSignal("material_describe"), null, "작업 안의 다른 기능 호출(그림 판독)");
    const a = writingSignal("card_assist")!;
    await tick();
    a();
    a();
    writingSignal("card_assist")!(); // 같은 작업의 다음 호출(재시도·고치기)도 다시 안 보냄
    await tick();
  });
  assert.deepEqual(calls, [["mark_ai_request_phase", { p_id: 7, p_phase: "writing" }]]);
  // 다른 작업은 따로
  const other: any[] = [];
  await withPhaseScope({ db: fakeDb(other), id: 8, feature: "report_outline" }, async () => writingSignal("report_outline")!());
  assert.deepEqual(other, [["mark_ai_request_phase", { p_id: 8, p_phase: "writing" }]]);
});

test("writingSignal: 표시가 실패해도 던지지 않음(AI 요청은 그대로)", async () => {
  const err = console.error;
  console.error = () => {};
  try {
    const calls: any[] = [];
    const out = await withPhaseScope({ db: fakeDb(calls, true), id: 9, feature: "inspection" }, async () => {
      writingSignal("inspection")!();
      await tick();
      return "답";
    });
    assert.equal(out, "답");
    assert.equal(calls.length, 1);
  } finally {
    console.error = err;
  }
});

test("writingProgress: 제목 끝만 바꾸고 보통 걸리는 시간·근거는 그대로", () => {
  const spec = { title: "개선 제안 쓰는 중", expect: { min: 30, max: 120 }, sources: [{ label: "카드", detail: "d" }] };
  assert.deepEqual(writingProgress(spec), { ...spec, title: `개선 제안 쓰는 중 — ${WRITING_TAIL}` });
});
