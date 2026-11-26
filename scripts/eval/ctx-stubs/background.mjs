// 백그라운드 작업 시작(가짜 호출 기록) — 작업은 ctx.jobs에 모으고 실행기가 drain으로 기다림
import { JOB_KINDS } from "pdca-root:/lib/ai/jobs.ts";
import { unitMode } from "pdca-root:/lib/evals/subject.ts";
import { ctxDb, fakeReq } from "./db.mjs";
import { ctx } from "./state.mjs";
export * from "pdca-root:/lib/ai/background.ts?real";
export async function startAiJob(o) {
  const unit = o.unitId !== undefined;
  const mode = unit ? unitMode(o.unitId, o.mode ?? "") : (o.mode ?? null);
  const feature = JOB_KINDS[o.kind].feature;
  const reqs = [];
  for (let i = 0; i < (o.n ?? 1); i++) reqs.push(await fakeReq(feature, mode));
  return { ok: true, db: ctxDb(), reqs, requestId: reqs[0].id, kind: o.kind, userId: o.userId, cardId: unit ? null : o.cardId };
}
export function launchAiJob(s, work) {
  ctx.jobs.push(work().then((r) => ({ kind: s.kind, result: r }), async (e) => { for (const r of s.reqs) await r.finish({ status: "error", error: String(e?.message ?? e) }); return { kind: s.kind, result: { ok: false, message: String(e?.message ?? e) } }; }));
}
