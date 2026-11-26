// 지표 지침 절(guideBlocks·guideFillLead)을 그대로 돌려주되 그 글을 ctx.guides에 남김(요청 크기 측정의 「지침」 나누기)
export * from "pdca-root:/lib/evals/guide.ts?real";
import * as real from "pdca-root:/lib/evals/guide.ts?real";
import { ctx } from "./state.mjs";
export function guideBlocks(p, g) {
  const out = real.guideBlocks(p, g);
  for (const t of [out.kind, out.indicator]) if (t) ctx.guides.push(t);
  return out;
}
export function guideFillLead(p, g) {
  const out = real.guideFillLead(p, g);
  if (out) ctx.guides.push(out);
  return out;
}
