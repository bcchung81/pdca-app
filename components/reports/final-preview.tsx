import type { FinalLayout } from "../../lib/reports/final/read.ts";
import { FINAL_CSS, finalPagesHtml } from "../../lib/reports/final/render.ts";
import { REPORT_PAGE_MM } from "../../lib/reports/section-hwpx.ts";
import { Empty, T } from "../ui/kit";

/** 작업 공간의 맞춤 확대는 초안 종이 폭(182mm) 기준 — 최종본 쪽(경평 양식 용지 폭, D9)을 그 폭에 맞춰 줄여 그림 */
const FIT = 182 / REPORT_PAGE_MM.width;

/**
 * 과제별 초안 종이 자리의 최종본 쪽 보기(2026-12-14 — 서버에서 그림, 그림은 서명 주소): 올린 한글 파일의 쪽 그대로(lib/reports/final/render.ts finalPagesHtml).
 * 그리기가 던지면 화면 전체 오류 대신 안내(원본 내려받기는 그대로 됨)
 */
export function FinalPreview({ layout, imageUrl }: { layout: FinalLayout | undefined; imageUrl: (key: string) => string | null }) {
  let html: string | null = null;
  try {
    html = layout ? finalPagesHtml(layout, imageUrl) : null;
  } catch (e) {
    console.error("FinalPreview", e);
  }
  if (!html) {
    return (
      <div className="w-[182mm]">
        <section className={T.wrap}>
          <Empty title="올린 최종본을 그릴 수 없습니다.">더보기 「HWPX 내려받기」로 올린 원본을 받아 한글에서 확인하세요.</Empty>
        </section>
      </div>
    );
  }
  return (
    <section aria-label="최종본 쪽 보기" className="min-w-0" style={{ zoom: FIT }}>
      <style>{FINAL_CSS}</style>
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </section>
  );
}
