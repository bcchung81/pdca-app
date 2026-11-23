import type { NextRequest } from "next/server";
import { getCurrentUser } from "../../../../../lib/auth/dal.ts";
import { HWPX_MIME, hwpxFileName } from "../../../../../lib/cards/hwp/export.ts";
import { requireEvalReader } from "../../../../../lib/evals/access.ts";
import { EVAL_YEAR, evalKindOfUnit } from "../../../../../lib/evals/kinds.ts";
import { gongmunOverride, pageDefOf } from "../../../../../lib/evals/page-format.ts";
import { loadKindSettings, loadUnitSettings } from "../../../../../lib/evals/settings.ts";
import { draftToKcaHwpx } from "../../../../../lib/hwpx/generate.ts";
import { logAccess } from "../../../../../lib/ops/access-log.ts";
import { snapshotToHwpx } from "../../../../../lib/reports/dom-hwpx/convert.ts";
import { OVERFLOW_HEADER, judgeDomHwpx, parseDomHwpxPost, spacingUndoFor } from "../../../../../lib/reports/dom-hwpx/policy.ts";
import { readSnapshotText } from "../../../../../lib/reports/dom-hwpx/read-body.ts";
import { REPORT_PAGE_MM } from "../../../../../lib/reports/section-hwpx.ts";
import { sectionMarkdown } from "../../../../../lib/reports/section-md.ts";
import { readSection } from "../../../../../lib/reports/section.ts";
import { createClient } from "../../../../../lib/supabase/server.ts";

/** 내려받기 머리(카드 초안 라우트와 같은 모양) */
function hwpxHeaders(name: string): Record<string, string> {
  return {
    "content-type": HWPX_MIME,
    "content-disposition": `attachment; filename="report-draft.hwpx"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "cache-control": "private, no-store",
  };
}

/** 지표 초안 한 줄(spec·판) + 파일 이름 재료(지표 번호·이름)와 판형 — 볼 수 있는 사람만(평가구분 게이트 + RLS). 못 읽으면 응답 */
async function loadForDownload(unitId: string) {
  const kind = evalKindOfUnit(unitId);
  if (!kind) return { res: new Response("지표를 찾을 수 없습니다.", { status: 404 }) } as const;
  if (!(await requireEvalReader(kind))) return { res: new Response("볼 수 없는 평가구분입니다.", { status: 403 }) } as const;
  const supabase = await createClient();
  const [{ data: draft }, units, kindView] = await Promise.all([
    supabase.from("eval_unit_drafts").select("spec, updated_at").eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle(),
    loadUnitSettings(kind),
    loadKindSettings(kind),
  ]);
  const unit = units.find((u) => u.id === unitId);
  return { supabase, kind, draft, spec: readSection(draft?.spec), unit, no: unit?.officialNo ?? unitId, fmt: kindView?.pageFormat ?? {} } as const;
}

/**
 * 지표 초안 한글(HWPX) 내려받기 — 개조식 원고(GET). 판형이 있으면 그 여백·본문 글자(gongmunOverride), 없으면 KCA 양식 그대로(경영관리와 같음).
 * 볼 수 있는 사람만(평가담당·성과관리팀·관리자 — 읽기만 하므로 성과관리팀도 됨)
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ unit: string }> }) {
  const { unit: unitId } = await params;
  const r = await loadForDownload(unitId);
  if ("res" in r) return r.res;
  if (!r.spec) return new Response("초안이 없습니다.", { status: 404 });
  try {
    const { md, warnings } = sectionMarkdown(r.spec);
    if (warnings.length) console.warn("eval hwpx", warnings);
    const { bytes } = await draftToKcaHwpx(md, gongmunOverride(r.fmt));
    const name = hwpxFileName(r.no, r.spec.card.title || r.unit?.name || unitId);
    await logAccess(r.supabase, { action: "download", target: unitId, detail: { kind: "eval_hwpx", name } });
    return new Response(Buffer.from(bytes), { headers: hwpxHeaders(name) });
  } catch (e) {
    console.error("eval hwpx", e);
    return new Response("한글 파일을 만들지 못했습니다.", { status: 500 });
  }
}

/**
 * 한글 내려받기 — 화면 그대로(DOM 방식, POST). 브라우저가 숨은 사본(html?for=hwpx)에서 뜬 화면 배치 스냅숏을 받아 범용 변환기로 HWPX를 만듦.
 * 판정은 카드 초안과 같은 policy.ts(401·413·400·404·409). 쪽 정의는 판형이 있으면 pageDefOf(판형), 없으면 REPORT_PAGE_MM.
 * 판면 넘침은 재지 않음(경영관리와 같음 — 여러 쪽이 정상). 읽기만 하므로 성과관리팀도 됨
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ unit: string }> }) {
  const { unit: unitId } = await params;
  const me = await getCurrentUser();
  const authed = Boolean(me?.active);
  const text = authed ? await readSnapshotText(request) : "";
  const pre = parseDomHwpxPost({ authed, tooLarge: text === null, text });
  if (!pre.ok) return new Response(pre.message, { status: pre.status });
  const r = await loadForDownload(unitId);
  if ("res" in r) return r.res;
  const v = judgeDomHwpx({ body: pre.body, draftVersion: r.spec && r.draft?.updated_at ? String(r.draft.updated_at) : null, limitMm: null });
  if (!v.ok) return new Response(v.message, { status: v.status });
  try {
    const title = r.spec?.card.title || r.unit?.name || "";
    const { bytes } = await snapshotToHwpx(v.snap, { lines: false, title, page: pageDefOf(r.fmt) ?? REPORT_PAGE_MM, spacingUndo: spacingUndoFor(v.snap.fontMark) });
    const name = hwpxFileName(r.no, title);
    const headers = hwpxHeaders(name);
    if (v.overflowMm > 0) headers[OVERFLOW_HEADER] = v.overflowMm.toFixed(1);
    await logAccess(r.supabase, { action: "download", target: unitId, detail: { kind: "eval_hwpx_screen", name } });
    return new Response(Buffer.from(bytes), { headers });
  } catch (e) {
    console.error("eval hwpx dom", e);
    return new Response("한글 파일을 만들지 못했습니다.", { status: 500 });
  }
}
