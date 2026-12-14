// 경평 초안 최종본 그리기·높이 — 카드 원본 배치 그리기 부품(lib/hwp/html.ts·pages.ts) 그대로. 입출력 없음.
//  · 흐름(조판·사업 조판 한글 사본): 카드 화면 흐름(lib/cards/layout-render.ts renderLayoutCard)과 같은 짜임, 폭 = 쪽 본문 폭
//  · 쪽 보기(과제별 화면): 카드 쪽 보기와 같은 모양(pagesHtml)
//  · 높이: 쪽 보기 셈(layoutPages)을 아주 긴 쪽 하나로 돌려 끝 자리 = 흐름 높이(파일 자기 쪽 나눔은 무시 — 조판에 흐름으로 끼움)

import { CARD_LAYOUT_CSS } from "../../cards/layout-render.ts";
import { type HtmlCtx, f3, paraHtml, px, tableHtml } from "../../hwp/html.ts";
import { type LayoutBlock, layoutDoc } from "../../hwp/layout.ts";
import type { PageDef, Para } from "../../hwp/model.ts";
import { layoutPages, pagesHtml } from "../../hwp/pages.ts";
import type { FinalLayout } from "./read.ts";

/** 두 HTML이 혼자 선 문서(외부 CSS 없음)에서도 같게 그려지는 CSS — 카드 원본 그리기 CSS 그대로(HW_CSS + 되돌림 + PAGES_CSS) */
export const FINAL_CSS = CARD_LAYOUT_CSS;

const HU_PER_MM = 7200 / 25.4;
/** 흐름 높이 셈의 쪽 본문 높이(HWPUNIT) — 어떤 최종본도 한 쪽에 들어가게(약 3.5km) */
const TALL = 1e9;

function ctxOf(l: FinalLayout, imageUrl: (key: string) => string | null): HtmlCtx {
  const keyOfBin = new Map(l.bins.map((b) => [b.id, b.key]));
  return { doc: layoutDoc(l), imageUrl: (bin) => (keyOfBin.get(bin) ? imageUrl(keyOfBin.get(bin) as string) : null) };
}

const wrap = (attrs: string, body: string) => `<div class="kca-hwp" lang="ko"><div ${attrs}>${body}</div></div>`;

/** 흐름 높이(mm, 0.1mm) — 표·그림·글상자는 줄 배치·표 높이에 든 만큼. 쪽 나누기는 무시 */
export function finalHeightMm(layout: FinalLayout): number {
  const page: PageDef = layout.page ?? { width: layout.textWidth, height: 0, left: 0, right: 0, top: 0, bottom: 0, header: 0, footer: 0, gutter: 0, landscape: false };
  const blocks: LayoutBlock[] = layout.blocks.map((b) => (b.kind === "para" ? { kind: "para", para: { ...b.para, pageBreak: false } } : b.host ? { ...b, host: { ...b.host, pageBreak: false } } : b));
  // 끝 표지: 줄 하나(높이 0)인 빈 문단 — 놓인 자리 = 앞 덩이들이 끝난 자리(마지막 문단 아래 간격 포함)
  const end: Para = { paraPr: -1, style: 0, items: [], length: 1, pageBreak: false, lines: [{ textpos: 0, vertpos: 0, vertsize: 0, textheight: 0, baseline: 0, spacing: 0, horzpos: 0, horzsize: 0, flags: 0 }] };
  const pages = layoutPages({ doc: layoutDoc(layout), imageUrl: () => null }, [...blocks, { kind: "para", para: end }], { ...page, height: page.top + page.bottom + page.header + page.footer + TALL }, 0, { measure: true });
  const y = pages[pages.length - 1].at(-1)?.y ?? 0;
  return Math.round((y / HU_PER_MM) * 10) / 10;
}

/** 조판·사본용 흐름 HTML(폭 = 쪽 본문 폭). imageUrl이 null이면 그림 자리만 */
export function finalFlowHtml(layout: FinalLayout, imageUrl: (key: string) => string | null): string {
  const ctx = ctxOf(layout, imageUrl);
  // 띄운 표와 같은 문단의 글자처럼 놓은 표(딱지)는 원본에서 문단 줄(위)에 있으므로 띄운 표보다 먼저(renderLayoutCard와 같음)
  const order = layout.blocks.slice();
  for (let i = 1; i < order.length; i++) {
    const b = order[i];
    const a = order[i - 1];
    if (b.kind === "table" && b.host?.join && a.kind === "table" && !a.table.pos.treatAsChar) [order[i - 1], order[i]] = [b, a];
  }
  let prevTable = false;
  const html = order.map((b) => {
    if (b.kind === "table") {
      const s = `<div class="hw-blk"${prevTable ? ' style="margin-top:8px"' : ""}>${tableHtml(ctx, b.table)}</div>`;
      prevTable = true;
      return s;
    }
    prevTable = false;
    return paraHtml(ctx, b.para, { first: false, last: false, prevAfter: 0, width: layout.textWidth, depth: 0 }).html;
  });
  return wrap(`class="hw-doc" style="width:${f3(px(layout.textWidth))}px"`, html.join(""));
}

/** 과제별 화면 쪽 보기 HTML(카드 쪽 보기와 같은 모양). 쪽 정의가 없으면 흐름 */
export function finalPagesHtml(layout: FinalLayout, imageUrl: (key: string) => string | null): string {
  if (!layout.page) return finalFlowHtml(layout, imageUrl);
  return wrap('class="hw-doc hw-pages"', pagesHtml(ctxOf(layout, imageUrl), layout.blocks, layout.page, 0, { footer: layout.footer, pageNum: layout.pageNum }));
}
