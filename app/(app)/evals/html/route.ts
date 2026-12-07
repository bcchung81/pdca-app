import type { NextRequest } from "next/server";
import { requireEvalReader } from "../../../../lib/evals/access.ts";
import { kindCopyDocument } from "../../../../lib/evals/kind-copy.ts";
import { kindHwpxName, kindOfSlug } from "../../../../lib/evals/kind-volume.ts";
import { EVAL_YEAR } from "../../../../lib/evals/kinds.ts";
import { loadKindCopy } from "../hwpx/copy.ts";

/**
 * 평가구분 「한 권」 숨은 사본(?kind=sg&for=hwpx — 2026-12-07): 목록 머리 「HWPX 한 권」이 숨은 iframe으로 여는 표지 없는 사본. 지표 순서대로 지표마다 새 쪽(띠 + 초안 본문,
 * 초안 없는 지표는 자리만). 내용·판은 lib/evals/kind-copy.ts(변환 라우트와 같은 함수). 볼 수 있는 사람만(평가구분 게이트 + RLS — 성과관리팀도 읽기).
 * 우리 출처에서 inline으로 열리므로 지표 하나 사본과 같이 인라인 스크립트 하나만 허용하는 CSP meta를 둠. 접속 기록은 남기지 않음(내려받기가 아니라 변환 재료)
 */
export async function GET(request: NextRequest) {
  const kind = kindOfSlug(request.nextUrl.searchParams.get("kind"));
  if (!kind) return new Response("평가구분을 찾을 수 없습니다.", { status: 404 });
  if (!(await requireEvalReader(kind))) return new Response("볼 수 없는 평가구분입니다.", { status: 403 });
  if (request.nextUrl.searchParams.get("for") !== "hwpx") return new Response("지원하지 않는 요청입니다.", { status: 400 });
  const r = await loadKindCopy(kind);
  if (!r.ok) return new Response(r.message, { status: r.status });
  if (!r.copy.drafts) return new Response("지표 초안이 아직 없습니다.", { status: 404 });
  const { no, title } = kindHwpxName(kind, EVAL_YEAR);
  const html = kindCopyDocument(r.copy, { title: `${no} ${title}` });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": "inline", "cache-control": "private, no-store" } });
}
