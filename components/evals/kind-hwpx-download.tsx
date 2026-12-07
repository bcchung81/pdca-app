"use client";

import { FileDown } from "lucide-react";
import { KIND_COPY_FRAME_ATTR, isSingleVolume, kindCopyHrefs } from "../../lib/evals/kind-volume.ts";
import type { EvalKind } from "../../lib/evals/kinds.ts";
import { DRAFT_VERSION_META } from "../../lib/reports/dom-hwpx/policy.ts";
import { useDomHwpx } from "../reports/dom-hwpx-download";
import { reportFontsReady } from "../reports/report-font-probe";
import { T } from "../ui/kit";

// 평가구분 지표 목록 머리의 「HWPX 한 권」(2026-12-07): 그 평가구분의 지표 초안을 지표 순서대로 한글 한 파일로 — 지표마다 받는 「화면 그대로」와 같은 변환(DOM 방식).
// 숨은 사본(/evals/html?kind=…)을 떠서 변환 라우트(/evals/hwpx?kind=… POST)로 보냄. 지표마다 새 쪽, 초안 없는 지표는 「초안 없음」 자리만.
// 보일 조건은 데이터(보고서 단위 원문이 「한 권」 — lib/evals/kind-volume.ts isSingleVolume)이고 평가구분 이름으로 가르지 않음.
// 글꼴 정책은 경평 초안과 같고(본문·돋움 없으면 막음), 판면 넘침은 재지 않음, 스냅숏이 커서 gzip으로 보냄. 판은 화면이 모르므로 사본 판을 보내고 서버가 대조(409)

export function KindHwpxDownload({ kind, reportUnit }: { kind: EvalKind; /** 평가구분 설정의 보고서 단위 원문(meta.reportUnit) */ reportUnit: string }) {
  if (!isSingleVolume(reportUnit)) return null;
  return <KindHwpxButton kind={kind} />;
}

function KindHwpxButton({ kind }: { kind: EvalKind }) {
  const { startTarget, busy, ui } = useDomHwpx();
  const href = kindCopyHrefs(kind);
  const start = () =>
    startTarget({
      copyHref: href.copy,
      postHref: href.post,
      frameSelector: `[${KIND_COPY_FRAME_ATTR}]`,
      markAttr: "data-kfont",
      expectMark: reportFontsReady,
      requireMark: false,
      fontAttr: "data-kfont",
      versionMeta: DRAFT_VERSION_META,
      version: null,
      fonts: true,
      limitMm: null,
      gzip: true,
      fallback: null,
      unit: true,
    });
  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        aria-label="HWPX 한 권 내려받기"
        title="HWPX 한 권 내려받기 — 지표 초안을 지표 순서대로 한 파일로(화면 그대로, 지표마다 새 쪽). 초안 없는 지표는 「초안 없음」 자리만"
        className={`${T.iconLabelBtn} border-field-line text-ink hover:border-navy`}
      >
        <FileDown size={16} aria-hidden />
        <span className={T.deskOnly}>HWPX 한 권</span>
      </button>
      {ui}
    </>
  );
}
