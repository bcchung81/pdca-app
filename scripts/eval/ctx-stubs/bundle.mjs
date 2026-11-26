// 공통 지식 덩이(sharedTexts)를 그대로 돌려주되 층별 글자 수를 ctx.shared에 남김(요청 크기 측정의 ①②③ 나누기)
export * from "pdca-root:/lib/knowledge/bundle.ts?real";
import * as real from "pdca-root:/lib/knowledge/bundle.ts?real";
import { ctx } from "./state.mjs";
export function sharedTexts(p, b) {
  const out = real.sharedTexts(p, b);
  try {
    const blocks = typeof real.layerBlocks === "function" ? real.layerBlocks(b.layers) : {};
    const refs = (id) => b.layers.find((l) => l.id === id)?.refs.length ?? 0;
    ctx.shared.push({
      at: Date.now(),
      select: Boolean(b.select),
      layers: { institution: blocks.institution?.length ?? null, common: blocks.common?.length ?? null, business: blocks.business?.length ?? null },
      refs: { institution: refs("institution"), common: refs("common"), business: refs("business") },
      picked: b.select ? { n: b.select.picked?.length ?? 0 } : null,
      digest: b.select ? { track: b.select.digest?.track?.length ?? 0, unit: b.select.digest?.unit?.length ?? 0 } : null,
      blocks: out.map((s) => s.length),
    });
  } catch (e) {
    ctx.shared.push({ at: Date.now(), error: String(e?.message ?? e), blocks: out.map((s) => s.length) });
  }
  return out;
}
