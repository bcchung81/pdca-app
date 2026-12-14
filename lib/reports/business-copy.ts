// 사업 조판 「HWPX 내려받기(화면 그대로)」의 표지 없는 사본(2026-12-01, 순수 — 글은 각 렌더러가 이스케이프). 숨은 iframe이 열어 화면 배치 스냅숏을 뜸(lib/reports/dom-hwpx).
// 사업 조판 화면(app/(app)/reports/business/[unit]/page.tsx)이 종이에 그리는 것과 같은 내용·순서를 「묶음」(화면에서 새 쪽으로 시작하는 단위)으로 나눔:
//   경영관리 표지 → 앞(지적사항 조치실적 + 전년 대비) → 본문(조판 규칙이 정한 새 쪽마다 한 묶음) → 뒤(성과분석 및 환류). 주요사업은 본문만.
//   본문 묶음 경계는 조판 규칙 경계(pageBoundary — 주요사업 대상사업·실행과제, 경영관리 평가내용)뿐 — 화면이 어림 높이로 다음 쪽에 민 곳·한 쪽보다 큰 소항목은
//   나누지 않고 흐름대로 둠(어림과 한글 실제 높이가 어긋나면 빈 쪽·몇 줄짜리 쪽이 생기므로, 2026-12-01 검토)
//  · 소항목은 화면과 같은 렌더러·같은 머리 모드(sectionBodyHtml — head·mgCont·머리 지도), 카드 밖 장은 같은 장 렌더러(unitPartChapterHtml — 비고 쪽 remarks)
//  · 검토 표지는 뺌: 쪽 경계·판면 끝 선·넘친 부분 붉은 바탕·쪽 번호(종이 껍데기를 쓰지 않음), 없는 숫자 붉은 점선(빈 목록), 되풀이 표지(끔), 작성 화면 링크
//  · 초안 없는·그리지 못한 과제는 뺌(빈 칸 대신 — 빈 쪽이 생기지 않게, 다 빠진 묶음은 묶음째 뺌)
//  · 쪽 나눔: 묶음(표지·앞·본문 규칙 경계·뒤)마다 CSS break-before: page만 줌 — 추출기가 계산값을 싣고 변환기가 그 묶음 첫 문단에 쪽 나눔을 둠. 묶음 안은 흐름대로(한글이 나눔)
//  · 판(version): 묶음 HTML 전체의 해시 — 화면(단추)·사본(meta)·변환 라우트(409)가 같은 함수로 같은 재료에서 셈. 초안·카드 밖 부분·목차·주소 인자 중
//    사본 내용을 바꾸는 것이 하나라도 바뀌면 다른 값(내용이 같은 다시 저장은 같은 값)
//  · 최종본(2026-12-14): 그 과제 자리에 올린 파일의 흐름 HTML(finalPieceHtml — 그림은 서명 주소). 서명 주소는 열 때마다 바뀌므로 판은 최종본 조각을 「최종본 행 id」로 바꾼 글로 셈
//    (최종본 행은 내리기만 되고 내용이 바뀌지 않음 — 화면·사본·변환 라우트가 서명 여부와 상관없이 같은 판). 최종본이 없으면 판 셈 글 = 사본 글(예전 판 그대로)

import { createHash } from "node:crypto";
import { BUSINESS_COPY_FRAME_ATTR } from "./business-copy-marks.ts";
import { BUSINESS_CSS, bizMapHtml, finalPieceHtml } from "./business-html.ts";
import { type BusinessLayout, SUB_GAP_MM, pageBoundary } from "./business-layout.ts";
import { REPORT_DOC_CSP_META } from "./doc-csp.ts";
import { FINAL_CSS } from "./final/render.ts";
import { DRAFT_VERSION_META } from "./dom-hwpx/policy.ts";
import { REPORT_CSS, UNIT_PARTS_CSS } from "./section-css.ts";
import { REPORT_DOC_SCRIPT, sectionBodyHtml } from "./section-html.ts";
import { unitPartChapterHtml } from "./unit-parts-html.ts";
import type { UnitPartsMg } from "./unit-parts-mg.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 묶음 표지 클래스(사본 CSS가 break-before: page를 줌) */
const GROUP_CLASS = "bz-copy__group";

export interface BusinessCopyInput {
  /** 화면과 같은 조판(loadUnitLayout) */
  layout: Pick<BusinessLayout, "items" | "sections" | "outside">;
  /** 경영관리 지표인가(새 쪽 규칙이 다름 — pageBoundary) */
  mg: boolean;
  /** 경영관리 카드 밖 부분(화면과 같은 loadUnitParts 결과 — 못 읽었거나 주요사업이면 null) */
  view: UnitPartsMg | null;
  /** 지적 행 id → 비고(「p.N」 — 화면과 같은 값) */
  remarks: Record<string, string>;
}

export interface BusinessCopy {
  /** 묶음 HTML(새 쪽에서 시작하는 단위 — 순서대로) */
  groups: string[];
  /** 판(묶음 HTML 해시) */
  version: string;
  /** 사본에 넣은 과제 초안 수(0이면 내려받기 단추를 그리지 않음) */
  drafts: number;
  /** 빠진 과제 수(초안 없음·그리지 못함) */
  skipped: number;
  /** 사본에 넣은 최종본 수(0이 아니면 문서에 FINAL_CSS) */
  finals: number;
}

/** 묶음 HTML → 판 */
export function businessCopyVersion(groups: string[]): string {
  return `bz1-${createHash("sha256").update(groups.join("\n\u0000\n"), "utf8").digest("hex").slice(0, 32)}`;
}

/** 조판 → 사본 묶음·판(화면 단추·사본 라우트·변환 라우트 공용) */
export function businessCopy(input: BusinessCopyInput): BusinessCopy {
  const { layout, view, remarks, mg } = input;
  const outside = layout.outside;
  const groups: string[] = [];
  // 판 셈 글(최종본 조각만 행 id로 — 위 머리말)
  const keys: string[] = [];
  const group = (pieces: string[], stable: string[] = pieces) => {
    if (!pieces.length) return;
    groups.push(`<div class="${GROUP_CLASS}">${pieces.join("\n")}</div>`);
    keys.push(`<div class="${GROUP_CLASS}">${stable.join("\n")}</div>`);
  };
  // 표지(쪽 수에 안 셈 — 화면과 같이 카드 밖 부분 표지가 있을 때만)
  const cover = view ? unitPartChapterHtml(view, "cover") : "";
  if (cover) group([`<div class="k-frame">${cover}</div>`]);
  // 카드 밖 장 묶음(앞·뒤): 화면 outsideSheetHtml 안쪽과 같은 조각(종이 껍데기만 뺌)
  const outsideGroup = (o: NonNullable<typeof outside>["front"] | undefined) => {
    if (!view || !o || o.pages <= 0) return;
    const html = o.chapters.map((c) => unitPartChapterHtml(view, c.key as "findings" | "prior" | "outcome", { remarks })).join("\n");
    group([`<div class="k-frame bz-piece">${html}</div>`]);
  };
  outsideGroup(outside?.front);
  // 본문: 조판 규칙이 정한 새 쪽(pageBoundary — 주요사업 대상사업·실행과제, 경영관리 평가내용 경계)에서만 새 묶음. 어림으로 다음 쪽에 밀린 곳·한 쪽보다 큰 소항목은 흐름대로(한글이 나눔)
  let drafts = 0;
  let finals = 0;
  let pieces: string[] = [];
  let stable: string[] = [];
  layout.sections.forEach((s, i) => {
    if (i > 0 && pageBoundary(s.head, mg)) {
      group(pieces, stable);
      pieces = [];
      stable = [];
    }
    const it = layout.items[i];
    if (it.final) {
      let html: string;
      try {
        html = finalPieceHtml(it.final);
      } catch {
        return;
      }
      const gap = pieces.length ? ` style="margin-top:${SUB_GAP_MM}mm"` : "";
      pieces.push(`<div class="bz-piece bz-final"${gap}>${html}</div>`);
      stable.push(`<div class="bz-piece bz-final"${gap}>final:${it.final.id}</div>`);
      drafts += 1;
      finals += 1;
      return;
    }
    if (!it.spec) return;
    let body: string;
    try {
      body = sectionBodyHtml(it.spec, [], { head: s.head, ...(s.mgCont ? { mgCont: s.mgCont } : {}), ...(s.map ? { bizMap: bizMapHtml(s.map) } : {}) });
    } catch {
      return;
    }
    // 같은 묶음 둘째 과제부터 띄움(화면 같은 쪽 소항목 사이와 같은 간격) — 앞 과제가 빠져 묶음 첫 조각이 되면 띄우지 않음
    const gap = pieces.length ? ` style="margin-top:${SUB_GAP_MM}mm"` : "";
    pieces.push(`<div class="k-frame bz-piece"${gap}>${body}</div>`);
    stable.push(pieces[pieces.length - 1]);
    drafts += 1;
  });
  group(pieces, stable);
  outsideGroup(outside?.back);
  return { groups, version: businessCopyVersion(keys), drafts, skipped: layout.sections.length - drafts, finals };
}

/** 사본 CSS: 바깥 틀 폭 = 쪽 본문 폭(170mm — 변환 라우트가 대조), 묶음마다 새 쪽 */
const COPY_CSS = `
body{margin:0;background:#fff}
.kca-dg-doc .bz-copy{width:var(--k-body-w)}
.kca-dg-doc .${GROUP_CLASS}{break-before:page}
`;

/**
 * 사본 HTML 문서(글꼴 파일·외부 링크 없이 한 파일 — 최종본 그림만 저장소 서명 주소): 과제별 초안 사본(section-html.ts sectionDocument + html?for=hwpx)과 같은 글꼴 면·글꼴 표지·자간 맞춤 스크립트·CSP meta,
 * 판 meta(DRAFT_VERSION_META). CSS는 화면과 같이 REPORT_CSS + BUSINESS_CSS(+ 경영관리 UNIT_PARTS_CSS, + 최종본이 있을 때만 FINAL_CSS — 없으면 문서 바이트 그대로)
 */
export function businessCopyDocument(copy: BusinessCopy, o: { title: string; mg: boolean }): string {
  return `<!doctype html>
<html lang="ko">
<head>
${REPORT_DOC_CSP_META}
<meta name="${DRAFT_VERSION_META}" content="${esc(copy.version)}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<style>
${REPORT_CSS}
${BUSINESS_CSS}
${o.mg ? UNIT_PARTS_CSS : ""}
${copy.finals ? `${FINAL_CSS}\n` : ""}${COPY_CSS}
</style>
</head>
<body>
<div class="kca-dg-doc"><div class="bz-copy" ${BUSINESS_COPY_FRAME_ATTR}>
${copy.groups.join("\n")}
</div></div>
<script>${REPORT_DOC_SCRIPT}</script>
</body>
</html>
`;
}
