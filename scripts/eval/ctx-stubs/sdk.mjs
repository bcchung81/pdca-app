// 붙잡기 스텁(CTX_CAPTURE=1): 앱이 만든 API 요청(시스템·user 블록·캐시 표지)을 ctx.captures에 남기고 던짐 — 네트워크로 나가지 않음
import Real from "@anthropic-ai/sdk";
import { ctx } from "./state.mjs";
export * from "@anthropic-ai/sdk";
export class CtxCaptureStop extends Error {
  constructor() {
    super("ctx: 요청 글만 잡고 멈춤(AI를 부르지 않음)");
    this.name = "CtxCaptureStop";
  }
}
const keep = (p) => ({ model: p.model, max_tokens: p.max_tokens, effort: p.output_config?.effort ?? null, system: p.system, messages: p.messages });
export default class Anthropic extends Real {
  constructor(o = {}) {
    super({ ...o, apiKey: "sk-ctx-capture", baseURL: "http://127.0.0.1:9", maxRetries: 0 });
    const cap = (params) => {
      ctx.captures.push({ at: Date.now(), params: keep(params) });
      throw new CtxCaptureStop();
    };
    Object.defineProperty(this, "messages", { value: { stream: cap, create: cap, parse: cap, countTokens: cap }, configurable: true, writable: true });
  }
}
