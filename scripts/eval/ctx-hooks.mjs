// 측정·비교 실행기(ctx-*) 모듈 훅 — 2026-11-26 XMEAS. 로그인 세션 없이 서버 액션을 그대로 부르려고 요청 API·사용자·AI 호출 기록·DB 클라이언트만 바꿔 끼움(나머지 코드는 CTX_ROOT의 것 그대로).
//  CTX_ROOT(필수) = 앱 코드 위치(기준선 사본 또는 지금 체크아웃). 「pdca-root:/경로」 지정자를 그 위치 파일로 풂 — 스텁·실행기는 이것으로 CTX_ROOT 코드를 부름
//  CTX_CAPTURE=1 = @anthropic-ai/sdk를 붙잡기 스텁으로(요청 원문만 남기고 던짐 — 네트워크 없음, AI 호출 없음)
//  바꿔 끼우는 것은 CTX_ROOT 아래 모듈뿐(스텁이 「?real」로 부르는 원래 모듈은 그대로)
// 실행: node --conditions=react-server --import ./scripts/eval/ctx-hooks.mjs … (cwd = CTX_ROOT — run.ts가 process.cwd()로 지침 사본을 읽음)
import { registerHooks } from "node:module";
import { resolve as resolvePath } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.env.CTX_ROOT) throw new Error("CTX_ROOT(앱 코드 위치)가 필요합니다");
const rootUrl = pathToFileURL(resolvePath(process.env.CTX_ROOT) + "/").href;
const here = new URL("./ctx-stubs/", import.meta.url).href;
const capture = process.env.CTX_CAPTURE === "1";
const bare = { "next/headers": "next-headers.mjs", "next/cache": "next-cache.mjs", "next/server": "next-server.mjs", "next/navigation": "next-navigation.mjs" };
const suffix = [
  ["lib/supabase/server.ts", "supabase-server.mjs"],
  ["lib/supabase/job-client.ts", "job-client.mjs"],
  ["lib/auth/dal.ts", "dal.mjs"],
  ["lib/ai/background.ts", "background.mjs"],
  ["lib/ai/request-log.ts", "request-log.mjs"],
  ["lib/ai/cli.ts", "cli.mjs"],
  ["lib/knowledge/bundle.ts", "bundle.mjs"],
  ["lib/evals/guide.ts", "guide.mjs"],
];
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith("pdca-root:/")) return { url: rootUrl + spec.slice("pdca-root:/".length), shortCircuit: true };
    if (bare[spec]) return { url: here + bare[spec], shortCircuit: true };
    if (capture && spec === "@anthropic-ai/sdk" && ctx.parentURL !== here + "sdk.mjs") return { url: here + "sdk.mjs", shortCircuit: true };
    const r = next(spec, ctx);
    if (r.url.includes("?real") || !r.url.startsWith(rootUrl)) return r;
    for (const [s, f] of suffix) if (r.url === rootUrl + s) return { url: here + f, shortCircuit: true };
    return r;
  },
});
