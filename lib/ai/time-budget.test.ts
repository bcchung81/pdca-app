// 함수 시간 예산을 서버 액션 진입 시각 기준으로(2026-12-10 X-01 — lib/ai/run.ts structuredApi·callReportSectionFitted, lib/ai/api-errors.ts deadlineFrom).
// Vercel(함수 800초)에서 entryAt(서버 액션 진입)을 받으면 ① 자동 고치기 기한 690초를 진입부터 셈 ② API 호출 마감 = 진입 + 770초(호출 시작 + 770초보다 이르면).
// Vercel 밖이거나 entryAt이 없으면 지금 그대로(기한 Infinity·호출마다 770초). 네트워크를 쓰지 않음 — @anthropic-ai/sdk를 가짜 모듈로 바꿔(resolve 훅) 호출 수·답만 흉내 냄.
// 벽시계 경과를 단언하지 않음(진입 시각을 수백 초 앞으로 두고 판정만 봄).
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";

type Resolve = (specifier: string, context: unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
// 가짜 SDK: stream(params, { signal })마다 기록하고 곧바로 답(parsed_output = 빈 초안 모양). 오류 종류는 lib/ai/api-errors.ts가 보는 클래스 이름만
const FAKE_SDK = `
class APIError extends Error {}
class APIUserAbortError extends APIError {}
class APIConnectionError extends APIError {}
class APIConnectionTimeoutError extends APIConnectionError {}
export default class Anthropic {
  static APIError = APIError; static APIUserAbortError = APIUserAbortError; static APIConnectionError = APIConnectionError; static APIConnectionTimeoutError = APIConnectionTimeoutError;
  constructor() {
    this.messages = { stream: (params, opts) => {
      globalThis.__sdk.calls.push({ aborted: opts?.signal?.aborted ?? null });
      const s = { on: () => s, finalMessage: async () => ({ stop_reason: "end_turn", model: "fake-model", parsed_output: { story: "", blocks: [] }, content: [], usage: { input_tokens: 1, output_tokens: 1 } }) };
      return s;
    } };
  }
}`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (specifier === "@anthropic-ai/sdk") return { url: `data:text/javascript,${encodeURIComponent(FAKE_SDK)}`, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const g = globalThis as unknown as { __sdk: { calls: Array<{ aborted: boolean | null }> } };
const run = await import("./run.ts");
const { API_TOTAL_MS, deadlineFrom, remainingMs } = await import("./api-errors.ts");
const { sectionContext } = await import("../reports/section.ts");
const { BIZ_ROW } = await import("../evals/fixtures/ev-dummy.ts");

/** 환경변수를 바꿔 돌리고 되돌림(다른 시험·공급자 판정에 새지 않게) */
async function withEnv<T>(env: Record<string, string | undefined>, f: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  const put = (k: string, v: string | undefined) => {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  };
  for (const [k, v] of Object.entries(env)) put(k, v);
  try {
    return await f();
  } finally {
    for (const [k, v] of Object.entries(saved)) put(k, v);
  }
}
const VERCEL = { VERCEL: "1", ANTHROPIC_API_KEY: "test-key", AI_PROVIDER: undefined, ANTHROPIC_API_KEY_2: undefined, ANTHROPIC_API_KEY_3: undefined };
const LOCAL_API = { VERCEL: undefined, AI_PROVIDER: "api", ANTHROPIC_API_KEY: "test-key", ANTHROPIC_API_KEY_2: undefined, ANTHROPIC_API_KEY_3: undefined };

test("deadlineFrom·remainingMs: Vercel + 진입 시각이면 남은 시간 = 770초 − 진입부터 경과(0 밑으로 안 감), 진입 시각이 없거나 Vercel 밖이면 호출 시작부터 770초", () => {
  const now = 1_000_000_000;
  const vercel = { VERCEL: "1" };
  assert.equal(remainingMs(deadlineFrom(now, now - 150_000, vercel), now), API_TOTAL_MS - 150_000);
  assert.equal(remainingMs(deadlineFrom(now, now - 900_000, vercel), now), 0);
  assert.equal(remainingMs(deadlineFrom(now, undefined, vercel), now), API_TOTAL_MS);
  assert.equal(remainingMs(deadlineFrom(now, now - 150_000, {}), now), API_TOTAL_MS);
  // 진입 시각이 지금보다 뒤(시계 어긋남)여도 호출 시작보다 늦게 세지 않음
  assert.equal(remainingMs(deadlineFrom(now, now + 5_000, vercel), now), API_TOTAL_MS);
});

const card = BIZ_ROW.data;
const input = { card, ctx: sectionContext(card, [], null), year: 2026 };
const blockPrompt = { cached: "근거", tail: "요청" };

test("structuredApi(X-01 ②): Vercel에서 진입 + 770초가 지났으면 API를 부르지 않고 시간 초과로 끝냄 — 진입 시각이 없거나 Vercel 밖이면 그대로 부름", async () => {
  g.__sdk = { calls: [] };
  await withEnv(VERCEL, async () => {
    await assert.rejects(run.callReportBlock({ kind: "ask", prompt: blockPrompt, entryAt: Date.now() - 780_000 }), (e: unknown) => run.aiErrorMessage(e).startsWith("AI 답이 시간 안에 오지 않았습니다"));
    assert.equal(g.__sdk.calls.length, 0, "마감이 지난 호출은 시작하지 않음");
    await run.callReportBlock({ kind: "ask", prompt: blockPrompt, entryAt: Date.now() - 600_000 });
    assert.deepEqual(g.__sdk.calls, [{ aborted: false }], "마감 안이면 부름");
    await run.callReportBlock({ kind: "ask", prompt: blockPrompt });
    assert.equal(g.__sdk.calls.length, 2, "진입 시각 없음 = 호출마다 770초(작업 밖 호출)");
  });
  await withEnv(LOCAL_API, async () => {
    await run.callReportBlock({ kind: "ask", prompt: blockPrompt, entryAt: Date.now() - 780_000 });
    assert.equal(g.__sdk.calls.length, 3, "Vercel 밖(함수 한도 없음)은 진입 기준으로 줄이지 않음");
  });
});

// 판면이 비어(빈 초안 — 판정 under) 고치기 사유가 있는 1차 점검
const verify = () => ({ spec: { version: 3, module: 1, blocks: [], card: { id: "x", taskNo: "1-가", title: "t" }, business: { name: "b" }, task: { no: "1-가", title: "t" }, sub: { mark: "", title: "s", markers: [] }, rows: [], results: [], caption: "" }, warnings: [], unknownNumbers: [], yearIssues: [], composeIssues: [], proseIssues: [], titleIssues: [] }) as never;

test("callReportSectionFitted(X-01 ①): Vercel에서 진입부터 700초 지났으면 고치기를 하지 않음(시간 — 1차만), 진입 시각이 없으면 지금처럼 집필 시작부터 셈", async () => {
  await withEnv(VERCEL, async () => {
    g.__sdk = { calls: [] };
    const late = await run.callReportSectionFitted({ ...input, entryAt: Date.now() - 700_000 }, verify);
    assert.equal(late.trace.skipped, "time", "준비 시간까지 셈 — 690초 기한을 넘김");
    assert.equal(late.passes, 0);
    assert.equal(g.__sdk.calls.length, 1, "1차 호출만");
    g.__sdk = { calls: [] };
    const fresh = await run.callReportSectionFitted(input, verify);
    assert.equal(fresh.trace.skipped, undefined);
    assert.equal(fresh.passes >= 1, true, "진입 시각이 없으면 집필 시작부터 — 고치기를 함");
    assert.ok(g.__sdk.calls.length >= 2);
  });
  await withEnv(LOCAL_API, async () => {
    g.__sdk = { calls: [] };
    const local = await run.callReportSectionFitted({ ...input, entryAt: Date.now() - 700_000 }, verify);
    assert.equal(local.trace.skipped, undefined, "Vercel 밖은 기한 없음(fixDeadlineMs Infinity) — 지금과 같음");
    assert.ok(local.passes >= 1);
  });
});
