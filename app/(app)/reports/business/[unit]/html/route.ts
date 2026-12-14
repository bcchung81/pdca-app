import type { NextRequest } from "next/server";
import { requireAtLeast } from "../../../../../../lib/auth/dal.ts";
import { businessCopyDocument } from "../../../../../../lib/reports/business-copy.ts";
import { createClient } from "../../../../../../lib/supabase/server.ts";
import { loadBusinessCopy, unitHwpxName } from "../copy.ts";

/**
 * 사업 조판 「HWPX 내려받기(화면 그대로)」가 숨은 iframe으로 여는 표지 없는 사본(2026-12-01). 성과관리팀·관리자만(화면과 같은 가드 — 읽기는 RLS).
 * 화면과 같은 주소 인자(?map=1 주요사업 머리 지도 · ?start=N 경영관리 비고 시작 쪽)를 따르고, 내용·판은 lib/reports/business-copy.ts(화면 단추·변환 라우트와 같은 함수).
 * 최종본 과제는 올린 파일 그대로(그림은 서명 주소 — 판은 서명과 무관). 우리 출처에서 inline으로 열리므로 과제별 사본과 같이 인라인 스크립트 하나만 허용하는 CSP meta를 둠(lib/reports/doc-csp.ts). 접속 기록은 남기지 않음(내려받기가 아니라 변환 재료)
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/reports/business/[unit]/html">) {
  const { unit } = await params;
  const me = await requireAtLeast("pmo", `/reports/business/${encodeURIComponent(unit)}`);
  if (!me) return new Response("성과관리팀·관리자만 볼 수 있습니다.", { status: 403 });
  const supabase = await createClient();
  const r = await loadBusinessCopy(supabase, unit, request.nextUrl.searchParams, { sign: true });
  if (!r.ok) return new Response(r.message, { status: r.status });
  if (!r.copy.drafts) return new Response("과제별 초안이 아직 없습니다.", { status: 404 });
  const { no, title } = unitHwpxName(r.unit, r.mg, r.year);
  const html = businessCopyDocument(r.copy, { title: `${no} ${title}`, mg: r.mg });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": "inline", "cache-control": "private, no-store" } });
}
