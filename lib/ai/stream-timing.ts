// API 스트림의 첫 응답·첫 글 시각(순수 — 시각은 주입). lib/ai/run.ts structuredApi가 SDK MessageStream의 `streamEvent`마다 부르고,
// 값은 Usage.latency → 호출 기록 ai_requests.timings(ttft·text·chars, lib/ai/request-log.ts finisher)로 갑니다. API 경로에서만(CLI는 이벤트가 없어 키째 없음).
// 2026-11-25 AI 응답 속도 조사: 「시간 ≈ 출력 토큰」을 생각 몫·첫 응답 시간으로 나눠 실측하려고 둠.

/** 호출 기록 timings에 합치는 값(ms·글자 수) — text − ttft ≈ 생각 시간 */
export interface StreamLatency {
  /** 시도 시작 → 첫 스트림 이벤트(message_start) */
  ttft?: number;
  /** 시도 시작 → 첫 글 블록 시작(content_block_start, 블록 종류 text) */
  text?: number;
  /** 최종 답의 글 블록 글자 수 합(보이는 답 길이) */
  chars?: number;
}

/** 스트림 이벤트의 필요한 모양만(SDK MessageStreamEvent와 호환) */
type StreamEventLike = { type: string; content_block?: { type: string } };

/**
 * 시도 하나의 시계. start()는 시도마다 다시 불러 표시를 지움 — 재시도(같은 키 다음 시도·다음 키)면 성공한 시도의 시작이 기준이 됨.
 * event()는 첫 message_start와 첫 text 블록 시작만 기록(뒤 이벤트는 무시)
 */
export function streamClock(now: () => number) {
  let start = now();
  let first: number | undefined;
  let text: number | undefined;
  return {
    start() {
      start = now();
      first = undefined;
      text = undefined;
    },
    event(e: StreamEventLike) {
      if (first === undefined && e.type === "message_start") first = now();
      if (text === undefined && e.type === "content_block_start" && e.content_block?.type === "text") text = now();
    },
    /** 최종 답 내용(content 블록) → 값. 일어나지 않은 시각은 키를 뺌 */
    latency(content: ReadonlyArray<{ type: string; text?: string }>): StreamLatency {
      const chars = content.reduce((n, b) => n + (b.type === "text" && typeof b.text === "string" ? b.text.length : 0), 0);
      return { ...(first === undefined ? {} : { ttft: first - start }), ...(text === undefined ? {} : { text: text - start }), chars };
    },
  };
}
