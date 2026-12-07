import type { NextRequest } from "next/server";
import { getCurrentUser } from "../../../../lib/auth/dal.ts";
import { HWPX_MIME, hwpxFileName } from "../../../../lib/cards/hwp/export.ts";
import { requireEvalReader } from "../../../../lib/evals/access.ts";
import { kindHwpxName, kindOfSlug } from "../../../../lib/evals/kind-volume.ts";
import { EVAL_YEAR } from "../../../../lib/evals/kinds.ts";
import { pageDefOf } from "../../../../lib/evals/page-format.ts";
import { logAccess } from "../../../../lib/ops/access-log.ts";
import { snapshotToHwpx } from "../../../../lib/reports/dom-hwpx/convert.ts";
import { judgeDomHwpx, parseDomHwpxPost, spacingUndoFor } from "../../../../lib/reports/dom-hwpx/policy.ts";
import { readSnapshotText } from "../../../../lib/reports/dom-hwpx/read-body.ts";
import { REPORT_PAGE_MM } from "../../../../lib/reports/section-hwpx.ts";
import { loadKindCopy } from "./copy.ts";

/**
 * 평가구분 「한 권」 한글(HWPX) 내려받기 — 화면 그대로(DOM 방식, POST ?kind=sg — 2026-12-07). 브라우저가 숨은 사본(../html)에서 뜬 화면 배치 스냅숏을 받아
 * 범용 변환기(lib/reports/dom-hwpx/convert.ts)로 HWPX를 만듦. 지표마다 새 쪽(사본 CSS break-before → 변환기 쪽 나눔).
 * 판정은 지표 하나와 같은 policy.ts: 401 로그인 없음 · 413 본문 상한 넘음 · 400 JSON·스냅숏·글꼴 막힘 · 404 평가구분·초안 없음 · 403 볼 수 없는 평가구분 ·
 * 409 화면을 연 뒤 내용이 바뀜(판 = 지표별 판 묶음 해시, lib/evals/kind-copy.ts). 쪽 정의는 지표 하나와 같이 판형이 있으면 pageDefOf(판형), 없으면 REPORT_PAGE_MM.
 * 판면 넘침은 재지 않음(여러 쪽이 정상). 읽기만 하므로 성과관리팀도 됨
 */
export async function POST(request: NextRequest) {
  const me = await getCurrentUser();
  const authed = Boolean(me?.active);
  const text = authed ? await readSnapshotText(request) : "";
  const pre = parseDomHwpxPost({ authed, tooLarge: text === null, text });
  if (!pre.ok) return new Response(pre.message, { status: pre.status });
  const kind = kindOfSlug(request.nextUrl.searchParams.get("kind"));
  if (!kind) return new Response("평가구분을 찾을 수 없습니다.", { status: 404 });
  if (!(await requireEvalReader(kind))) return new Response("볼 수 없는 평가구분입니다.", { status: 403 });
  const r = await loadKindCopy(kind);
  if (!r.ok) return new Response(r.message, { status: r.status });
  const v = judgeDomHwpx({ body: pre.body, draftVersion: r.copy.drafts ? r.copy.version : null, limitMm: null });
  if (!v.ok) return new Response(v.message, { status: v.status });
  try {
    const { no, title, ascii } = kindHwpxName(kind, EVAL_YEAR);
    const { bytes } = await snapshotToHwpx(v.snap, { lines: false, title: `${no} ${title}`, page: pageDefOf(r.fmt) ?? REPORT_PAGE_MM, spacingUndo: spacingUndoFor(v.snap.fontMark) });
    const name = hwpxFileName(no, title);
    await logAccess(r.supabase, { action: "download", target: kind, detail: { kind: "eval_kind_hwpx_screen", name } });
    return new Response(Buffer.from(bytes), {
      headers: {
        "content-type": HWPX_MIME,
        "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("eval kind hwpx dom", e);
    return new Response("한글 파일을 만들지 못했습니다.", { status: 500 });
  }
}
