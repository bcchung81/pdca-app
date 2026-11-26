// ctx 실행기 공용 상태(프로세스 하나 — 같은 지표의 두 팔은 서로 다른 프로세스라 섞이지 않음)
export const ctx = (globalThis.__ctx ??= { calls: [], jobs: [], captures: [], shared: [], guides: [], cli: [], writes: [], skipped: [], rpcs: [], seq: 0 });

/** 백그라운드 작업(after·launchAiJob)이 다 끝날 때까지 */
export async function drain() {
  const out = [];
  while (ctx.jobs.length) for (const r of await Promise.allSettled(ctx.jobs.splice(0))) out.push(r.status === "fulfilled" ? r.value : { kind: "error", result: { ok: false, message: String(r.reason?.message ?? r.reason) } });
  return out;
}
