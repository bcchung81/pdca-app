// 읽기만 하는지 확인하는 fetch 감시(평가 전용, 2026-11-26 XMEAS): Supabase로 가는 요청 중 GET·HEAD가 아닌 것(PostgREST 쓰기·rpc·저장소 올리기)을 막고 적음.
// 읽기 rpc(search_knowledge 등 — 아래 목록)는 통과. 실행: node --import ./scripts/eval/ctx-fetch-guard.mjs … (막힌 요청은 stderr에 「[guard] 막음 …」, 끝에 「[guard] 쓰기 시도 N건」)
const READ_RPCS = new Set(["search_knowledge", "report_outline_context", "mg_biz_stale", "mg_biz_refs", "mg_biz_ref_texts", "eval_card_view", "eval_card_ledgers"]);
const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const real = globalThis.fetch;
let blocked = 0;
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : (input.url ?? String(input));
  const method = String(init.method ?? input.method ?? "GET").toUpperCase();
  if (base && url.startsWith(base) && !["GET", "HEAD"].includes(method)) {
    const rpc = /\/rest\/v1\/rpc\/([\w]+)/.exec(url)?.[1];
    if (!(rpc && READ_RPCS.has(rpc))) {
      blocked++;
      process.stderr.write(`[guard] 막음 ${method} ${url.slice(base.length, base.length + 120)}\n`);
      return new Response(JSON.stringify({ message: "ctx-fetch-guard: 쓰기 막음" }), { status: 403, headers: { "content-type": "application/json" } });
    }
  }
  return real(input, init);
};
process.on("exit", () => process.stderr.write(`[guard] 쓰기 시도 ${blocked}건\n`));
