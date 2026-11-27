// CLI 호출: CLI 붙잡기(CTX_CLI_CAPTURE=1 — ctx-size --cli)면 CLI에 넘길 시스템·요청 글을 ctx.captures에 남기고 던짐(CLI를 부르지 않음),
//  API 붙잡기(CTX_CAPTURE=1만)면 던짐(측정은 API 경로로만), 비교 실행이면 실제 CLI 그대로 + 요청 글·답·시간을 CTX_PROMPT_DIR에 남김
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { runClaudeCli as real } from "pdca-root:/lib/ai/cli.ts?real";
export * from "pdca-root:/lib/ai/cli.ts?real";
import { ctx } from "./state.mjs";
let n = 0;
export async function runClaudeCli(opts) {
  if (process.env.CTX_CLI_CAPTURE === "1") {
    // 측정기(measureRequest)가 읽는 모양으로: 시스템 블록 하나 + 요청 글 블록 하나(CLI는 공통 지식 덩이를 요청 글 앞에 이어 붙여 넘김 — run.ts knowledgeStructured)
    ctx.captures.push({ at: Date.now(), cli: true, params: { model: opts.model, effort: opts.effort ?? null, system: [{ type: "text", text: opts.system }], messages: [{ role: "user", content: [{ type: "text", text: opts.prompt }] }] } });
    throw new Error("ctx: CLI 요청 글만 잡고 멈춤(CLI를 부르지 않음)");
  }
  if (process.env.CTX_CAPTURE === "1") throw new Error("ctx: 붙잡기 실행에서는 CLI를 부르지 않음");
  const dir = process.env.CTX_PROMPT_DIR;
  const i = String(++n).padStart(2, "0");
  // 재생(배선 시험 전용 — AI 호출 없음): CTX_REPLAY=<기록 접두>면 <접두>-NN.answer.json의 답을 차례로 돌려줌(요청 글과 무관, 없으면 실패)
  if (process.env.CTX_REPLAY) {
    if (dir) writeFileSync(`${dir}/${process.env.CTX_TAG ?? "x"}-${i}.prompt.md`, `<!-- system ${opts.system.length}자 · 재생 -->\n${opts.prompt}`);
    const f = `${process.env.CTX_REPLAY}-${i}.answer.json`;
    ctx.cli.push({ i, ms: 0, chars: opts.system.length + opts.prompt.length, replay: true });
    if (!existsSync(f)) throw new Error(`ctx 재생: 기록 없음 ${f}`);
    return JSON.parse(readFileSync(f, "utf8")).result;
  }
  const tag = process.env.CTX_TAG ?? "x";
  if (dir) writeFileSync(`${dir}/${tag}-${i}.prompt.md`, `<!-- system ${opts.system.length}자 -->\n${opts.prompt}`);
  const t = Date.now();
  try {
    const r = await real(opts);
    ctx.cli.push({ i, ms: Date.now() - t, chars: opts.system.length + opts.prompt.length, usage: r.usage, model: r.model });
    if (dir) writeFileSync(`${dir}/${tag}-${i}.answer.json`, JSON.stringify({ ms: Date.now() - t, model: opts.model, effort: opts.effort, result: r }, null, 1));
    return r;
  } catch (e) {
    ctx.cli.push({ i, ms: Date.now() - t, chars: opts.system.length + opts.prompt.length, error: String(e?.message ?? e) });
    if (dir) writeFileSync(`${dir}/${tag}-${i}.answer.json`, JSON.stringify({ ms: Date.now() - t, error: String(e?.message ?? e) }, null, 1));
    throw e;
  }
}
