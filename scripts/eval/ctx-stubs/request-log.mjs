export * from "pdca-root:/lib/ai/request-log.ts?real";
import { fakeReq } from "./db.mjs";
export async function startAiRequest(_db, o) { return fakeReq(o.feature, o.mode ?? null); }
export async function startAiRequests(_db, o, n) { const reqs = []; for (let i = 0; i < n; i++) reqs.push(await fakeReq(o.feature, o.mode ?? null)); return { ok: true, reqs }; }
