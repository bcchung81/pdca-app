"use client";

import { FileDown } from "lucide-react";
import { BUSINESS_COPY_FRAME_ATTR } from "../../lib/reports/business-copy-marks.ts";
import { DRAFT_VERSION_META } from "../../lib/reports/dom-hwpx/policy.ts";
import { T } from "../ui/kit";
import { useDomHwpx } from "./dom-hwpx-download";
import { reportFontsReady } from "./report-font-probe";

// 사업 조판 머리의 「HWPX 내려받기」(2026-12-01 — 두 트랙 공용): 과제별 초안 더보기와 같은 화면 그대로(DOM 방식).
// 숨은 사본(/reports/business/<평가단위>/html — 화면과 같은 주소 인자)을 떠서 변환 라우트(…/hwpx POST)로 보냄. 묶음마다 새 쪽(사본 CSS → 변환기 쪽 나눔).
// 글꼴 정책은 경평 초안과 같고(본문·돋움 없으면 막음), 판면 넘침은 재지 않음(여러 쪽이 정상), 스냅숏이 커서 gzip으로 보냄. 실패하면 까닭만(대체 내려받기 없음)

export function BusinessHwpxDownload({ copyHref, postHref, version, skipped }: { copyHref: string; postHref: string; /** 화면이 그린 사본 판(business-copy.ts) */ version: string; /** 빠지는 과제 수(초안 없음·그리지 못함) */ skipped: number }) {
  const { startTarget, busy, ui } = useDomHwpx();
  const start = () =>
    startTarget({
      copyHref,
      postHref,
      frameSelector: `[${BUSINESS_COPY_FRAME_ATTR}]`,
      markAttr: "data-kfont",
      expectMark: reportFontsReady,
      requireMark: false,
      fontAttr: "data-kfont",
      versionMeta: DRAFT_VERSION_META,
      version,
      fonts: true,
      limitMm: null,
      gzip: true,
      fallback: null,
    });
  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        aria-label="HWPX 내려받기"
        title={`HWPX 내려받기 — 화면 그대로(목차 순서, 새 쪽에서 시작하는 묶음은 한글에서도 새 쪽). 초안 없는 과제는 빠짐${skipped > 0 ? `(지금 ${skipped}개)` : ""}`}
        className={`${T.iconLabelBtn} border-field-line text-ink hover:border-navy`}
      >
        <FileDown size={16} aria-hidden />
        <span className={T.deskOnly}>HWPX 내려받기</span>
      </button>
      {ui}
    </>
  );
}
