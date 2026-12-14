import type { NextRequest } from "next/server";
import { atLeast } from "../../../../../../lib/auth/access.ts";
import { getCurrentUser } from "../../../../../../lib/auth/dal.ts";
import { HWPX_MIME, hwpxFileName } from "../../../../../../lib/cards/hwp/export.ts";
import { snapshotToHwpx } from "../../../../../../lib/reports/dom-hwpx/convert.ts";
import { PICTURES_HEADER, picturesHeader, resolvePictures, snapshotPictureUrls } from "../../../../../../lib/reports/dom-hwpx/pictures.ts";
import { judgeDomHwpx, parseDomHwpxPost, spacingUndoFor } from "../../../../../../lib/reports/dom-hwpx/policy.ts";
import { readSnapshotText } from "../../../../../../lib/reports/dom-hwpx/read-body.ts";
import { REPORT_PAGE_MM } from "../../../../../../lib/reports/section-hwpx.ts";
import { logAccess } from "../../../../../../lib/ops/access-log.ts";
import { FINAL_BUCKET } from "../../../../../../lib/storage/orphans.ts";
import { supabaseEnv } from "../../../../../../lib/supabase/env.ts";
import { createClient } from "../../../../../../lib/supabase/server.ts";
import { loadBusinessCopy, unitHwpxName } from "../copy.ts";

/**
 * 사업 조판 한글(HWPX) 내려받기 — 화면 그대로(DOM 방식, 2026-12-01 — 두 트랙). 브라우저가 표지 없는 숨은 사본(../html — 화면과 같은 주소 인자)에서 뜬
 * 화면 배치 스냅숏을 받아 범용 변환기(lib/reports/dom-hwpx/convert.ts)로 HWPX를 만듦. 묶음(표지·앞·본문 쪽 묶음·뒤)마다 새 쪽(사본 CSS break-before → 변환기 쪽 나눔).
 * 성과관리팀·관리자만(화면과 같음 — 읽기는 RLS). 판정은 과제별 초안과 같은 함수(lib/reports/dom-hwpx/policy.ts):
 * 401 로그인 없음 · 403 성과관리팀 아님 · 413 본문 상한 넘음 · 400 JSON·스냅숏·글꼴(본문·돋움) 막힘 · 404 평가단위·초안 없음 · 409 화면을 연 뒤 내용이 바뀜(판 = 사본 묶음 해시, business-copy.ts).
 * 판면 넘침은 재지 않음(여러 쪽이 정상). 그림은 최종본이 든 지표만: report-finals 버킷의 그 지표 최종본 폴더들 안 키만 요청 사용자 권한으로 받음(카드 원장 라우트와 같은 pictures.ts —
 * 허용 밖 주소는 자리만, 상한 같음). 최종본이 없으면 그림을 받지 않음(예전 그대로). 개조식 원고 GET(unit-report-md.ts → draftToKcaHwpx)은 2026-12-01에 뺌(변환 라이브러리는 남김)
 */
export async function POST(request: NextRequest, { params }: RouteContext<"/reports/business/[unit]/hwpx">) {
  const { unit } = await params;
  const me = await getCurrentUser();
  const authed = Boolean(me?.active);
  if (me && authed && !atLeast(me.role, "pmo")) return new Response("성과관리팀·관리자만 내려받을 수 있습니다.", { status: 403 });
  const text = authed ? await readSnapshotText(request) : "";
  const pre = parseDomHwpxPost({ authed, tooLarge: text === null, text });
  if (!pre.ok) return new Response(pre.message, { status: pre.status });
  const supabase = await createClient();
  const r = await loadBusinessCopy(supabase, unit, request.nextUrl.searchParams);
  if (!r.ok) return new Response(r.message, { status: r.status });
  const v = judgeDomHwpx({ body: pre.body, draftVersion: r.copy.drafts ? r.copy.version : null, limitMm: null });
  if (!v.ok) return new Response(v.message, { status: v.status });
  try {
    const { no, title } = unitHwpxName(r.unit, r.mg, r.year);
    const pics = r.finalFolders.length ? await resolvePictures(snapshotPictureUrls(v.snap), { base: supabaseEnv().url, bucket: FINAL_BUCKET, folder: r.finalFolders, storage: supabase.storage }) : null;
    // 서명 주소의 토큰(질의 글)은 로그에 남기지 않음
    if (pics?.skipped.length) console.warn("unit hwpx dom pictures", JSON.stringify({ unit, skipped: pics.skipped.map((s) => ({ reason: s.reason, url: s.url.split("?")[0].slice(0, 200) })) }));
    const { bytes } = await snapshotToHwpx(v.snap, { lines: false, title, page: REPORT_PAGE_MM, spacingUndo: spacingUndoFor(v.snap.fontMark), ...(pics ? { pictures: pics.pictures } : {}) });
    const name = hwpxFileName(no, title);
    await logAccess(supabase, { action: "download", target: unit, detail: { kind: "unit_hwpx_screen", name } });
    return new Response(Buffer.from(bytes), {
      headers: {
        "content-type": HWPX_MIME,
        "content-disposition": `attachment; filename="unit-report.hwpx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "private, no-store",
        ...(pics ? { [PICTURES_HEADER]: picturesHeader(pics) } : {}),
      },
    });
  } catch (e) {
    console.error("unit report hwpx dom", e);
    return new Response("한글 파일을 만들지 못했습니다.", { status: 500 });
  }
}
