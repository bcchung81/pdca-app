// 평가구분 「한 권」 한글 내려받기(화면 그대로 — 2026-12-07)의 표지 없는 사본(순수 — 글은 렌더러가 이스케이프). 숨은 iframe이 열어 화면 배치 스냅숏을 뜸(lib/reports/dom-hwpx).
// 사업 조판 사본(lib/reports/business-copy.ts)과 같은 꼴: 지표마다 한 묶음(새 쪽 — CSS break-before: page → 추출기 → 변환기 쪽 나눔), 순서는 지표 순서(sort, 같으면 지표 id).
//  · 묶음 = 지표 이름 띠(공식 번호 + 이름) + 그 지표 초안 본문 — 본문은 지표 하나 사본(app/(app)/evals/[unit]/html)과 같은 렌더러·같은 인자(sectionBodyHtml(spec, [], { repeats: false }))
//  · 검토 표지는 뺌(지표 하나 사본과 같음 — 없는 숫자 붉은 점선 없음·되풀이 표지 끔)
//  · 초안 없는 지표·모양 검사(readDraftSpec)에 걸리거나 그리다 던진 지표는 띠 + 「초안 없음」·「초안을 그리지 못함」 자리만(빼지 않음 — 한 권의 지표 순서가 보이게)
//  · 판(version): 지표별 판 묶음(지표 id·띠 글·초안 updated_at)의 해시 — 사본(meta)과 변환 라우트(409)가 같은 함수로 같은 재료에서 셈.
//    지표 하나의 초안이 바뀌거나 지표가 늘고 줄거나 이름·번호·순서가 바뀌면 다른 값

import { createHash } from "node:crypto";
import { compareUnitId } from "../cards/view.ts";
import { REPORT_DOC_CSP_META } from "../reports/doc-csp.ts";
import { readDraftSpec } from "../reports/draft-recount.ts";
import { DRAFT_VERSION_META } from "../reports/dom-hwpx/policy.ts";
import { REPORT_CSS } from "../reports/section-css.ts";
import { REPORT_DOC_SCRIPT, sectionBodyHtml } from "../reports/section-html.ts";
import { KIND_COPY_FRAME_ATTR } from "./kind-volume.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 묶음 표지 클래스(사본 CSS가 break-before: page를 줌) */
const GROUP_CLASS = "ev-copy__group";

/** 사본에 넣는 지표 한 줄(지표 설정 + 그 해 초안 행 — 없으면 draft null) */
export interface KindCopyUnit {
  id: string;
  sort: number;
  officialNo: string | null;
  name: string;
  draft: { spec: unknown; updatedAt: string | null } | null;
}

export interface KindCopy {
  /** 묶음 HTML(지표마다 하나 — 지표 순서) */
  groups: string[];
  /** 판(지표별 판 묶음 해시) */
  version: string;
  /** 본문을 그린 지표 수(0이면 사본·변환 라우트가 404) */
  drafts: number;
  /** 「초안 없음」·「초안을 그리지 못함」 자리만 둔 지표 id(지표 순서) */
  missing: string[];
}

/** 지표 순서: sort, 같으면 지표 id(compareUnitId — 지표 목록과 같음) */
export function orderUnits<T extends { id: string; sort: number }>(units: readonly T[]): T[] {
  return [...units].sort((a, b) => a.sort - b.sort || compareUnitId(a.id, b.id));
}

/** 지표 이름 띠 글: 공식 번호가 있으면 「번호 이름」, 없으면 이름 */
export function unitBand(u: Pick<KindCopyUnit, "officialNo" | "name">): string {
  return u.officialNo ? `${u.officialNo} ${u.name}` : u.name;
}

/** 지표별 판 묶음 → 판(지표 순서대로 「id·띠·초안 판」 줄의 해시, 초안 행이 없으면 판 자리에 -) */
export function kindCopyVersion(units: readonly KindCopyUnit[]): string {
  const lines = orderUnits(units).map((u) => [u.id, unitBand(u), u.draft ? (u.draft.updatedAt ?? "") : "-"].join("\t"));
  return `ek1-${createHash("sha256").update(lines.join("\n"), "utf8").digest("hex").slice(0, 32)}`;
}

/** 지표 목록 → 사본 묶음·판(사본 라우트·변환 라우트 공용) */
export function kindCopy(units: readonly KindCopyUnit[]): KindCopy {
  const groups: string[] = [];
  const missing: string[] = [];
  let drafts = 0;
  for (const u of orderUnits(units)) {
    const band = `<p class="ev-copy__band">${esc(unitBand(u))}</p>`;
    const { spec, issue } = readDraftSpec(u.draft?.spec);
    let body: string | null = null;
    if (spec) {
      try {
        body = sectionBodyHtml(spec, [], { repeats: false });
      } catch {
        body = null;
      }
    }
    if (body === null) {
      missing.push(u.id);
      body = `<p class="ev-copy__none">${spec || issue ? "초안을 그리지 못함" : "초안 없음"}</p>`;
    } else drafts += 1;
    groups.push(`<div class="${GROUP_CLASS}"><div class="k-frame">${band}\n${body}</div></div>`);
  }
  return { groups, version: kindCopyVersion(units), drafts, missing };
}

/** 사본 CSS: 바깥 틀 폭 = 쪽 본문 폭(170mm — 변환 라우트가 대조), 지표마다 새 쪽, 지표 이름 띠·빈 자리 */
const COPY_CSS = `
body{margin:0;background:#fff}
.kca-dg-doc .ev-copy{width:var(--k-body-w)}
.kca-dg-doc .${GROUP_CLASS}{break-before:page}
.kca-dg-doc .k-frame .ev-copy__band{font:700 var(--k-fs-head)/1.35 var(--k-f-head);letter-spacing:var(--k-ls-head);margin:0 0 4mm;padding:0 0 1.5mm;border-bottom:var(--k-thick) solid var(--k-ink)}
.kca-dg-doc .k-frame .ev-copy__none{font:400 var(--k-fs-label)/1.6 var(--k-f-label);letter-spacing:var(--k-ls-label);color:var(--k-g4);margin:0;padding:6mm 0;text-align:center;border:var(--k-hair) dashed var(--k-g3)}
`;

/**
 * 사본 HTML 문서(글꼴 파일·외부 링크 없이 한 파일): 지표 하나 사본(sectionDocument + html?for=hwpx)과 같은 글꼴 면·글꼴 표지·자간 맞춤 스크립트·CSP meta,
 * 판 meta(DRAFT_VERSION_META). CSS는 지표 하나 사본과 같은 REPORT_CSS + 사본 CSS
 */
export function kindCopyDocument(copy: KindCopy, o: { title: string }): string {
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
${COPY_CSS}
</style>
</head>
<body>
<div class="kca-dg-doc"><div class="ev-copy" ${KIND_COPY_FRAME_ATTR}>
${copy.groups.join("\n")}
</div></div>
<script>${REPORT_DOC_SCRIPT}</script>
</body>
</html>
`;
}
