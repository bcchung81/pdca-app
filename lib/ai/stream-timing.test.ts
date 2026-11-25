// 스트림 첫 응답·첫 글 시각(lib/ai/stream-timing.ts) 시험 — 시각 주입

import assert from "node:assert/strict";
import { test } from "node:test";
import { streamClock } from "./stream-timing.ts";

/** 부를 때마다 차례로 값을 돌려주는 가짜 시계 */
const clockOf = (...ts: number[]) => {
  let i = 0;
  return () => ts[Math.min(i++, ts.length - 1)];
};

test("streamClock: 시작 → message_start = ttft, 첫 text 블록 시작 = text(생각 블록은 건너뜀), chars = 글 블록 글자 수 합", () => {
  const c = streamClock(clockOf(1000, 1800, 9000, 9500));
  c.event({ type: "message_start" }); // 1800
  c.event({ type: "content_block_start", content_block: { type: "thinking" } }); // 시각 안 읽음
  c.event({ type: "content_block_start", content_block: { type: "text" } }); // 9000
  c.event({ type: "message_start" }); // 두 번째는 무시(시각 안 읽음)
  c.event({ type: "content_block_start", content_block: { type: "text" } }); // 두 번째 글 블록도 무시
  const l = c.latency([{ type: "thinking" }, { type: "text", text: "가나다" }, { type: "text", text: "ab" }]);
  assert.deepEqual(l, { ttft: 800, text: 8000, chars: 5 });
});

test("streamClock: 재시도면 start()가 표시를 지우고 성공한 시도의 시작을 기준으로 셈", () => {
  const c = streamClock(clockOf(0, 500, 20_000, 20_300, 21_000));
  c.event({ type: "message_start" }); // 첫 시도 500 — 이후 실패
  c.start(); // 다음 시도 20_000
  c.event({ type: "message_start" }); // 20_300
  c.event({ type: "content_block_start", content_block: { type: "text" } }); // 21_000
  assert.deepEqual(c.latency([{ type: "text", text: "{}" }]), { ttft: 300, text: 1000, chars: 2 });
});

test("streamClock: 일어나지 않은 시각은 키를 뺌(글 블록 없음 → chars 0)", () => {
  const c = streamClock(clockOf(0, 10));
  assert.deepEqual(c.latency([]), { chars: 0 });
  c.event({ type: "message_start" });
  assert.deepEqual(c.latency([{ type: "tool_use" }]), { ttft: 10, chars: 0 });
});
