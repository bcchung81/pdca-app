import type { NextRequest } from "next/server";
import { requireEvalReader } from "../../../../../lib/evals/access.ts";
import { EVAL_YEAR, evalKindOfUnit } from "../../../../../lib/evals/kinds.ts";
import { fmtDateTime } from "../../../../../lib/format.ts";
import { REPORT_DOC_CSP_META } from "../../../../../lib/reports/doc-csp.ts";
import { readDraftSpec, recountFailWarning } from "../../../../../lib/reports/draft-recount.ts";
import { DRAFT_VERSION_META } from "../../../../../lib/reports/dom-hwpx/policy.ts";
import { sectionDocument } from "../../../../../lib/reports/section-html.ts";
import { createClient } from "../../../../../lib/supabase/server.ts";

const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * 지표 초안 숨은 사본(`?for=hwpx`) — 「한글 내려받기(화면 그대로)」가 숨은 iframe으로 여는 표지 없는 사본. 카드 초안 html 라우트와 같은 모양:
 * 검토 표지(없는 숫자 붉은 점선·되풀이 노란 바탕)를 빼고 화면에 띄우며(inline), 초안 판(updated_at)을 meta(DRAFT_VERSION_META)로 실음.
 * 그 밖(검토용 HTML 내려받기)은 지표에는 없음. 볼 수 있는 사람만(평가구분 게이트 + RLS)
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ unit: string }> }) {
  const { unit: unitId } = await params;
  const kind = evalKindOfUnit(unitId);
  if (!kind) return new Response("지표를 찾을 수 없습니다.", { status: 404 });
  if (!(await requireEvalReader(kind))) return new Response("볼 수 없는 평가구분입니다.", { status: 403 });
  if (request.nextUrl.searchParams.get("for") !== "hwpx") return new Response("지원하지 않는 요청입니다.", { status: 400 });
  const supabase = await createClient();
  const { data: draft } = await supabase.from("eval_unit_drafts").select("spec, model, updated_at").eq("eval_unit_id", unitId).eq("year", EVAL_YEAR).maybeSingle();
  const { spec, issue } = readDraftSpec(draft?.spec);
  if (issue) return brokenDoc(issue);
  if (!spec) return new Response("초안이 없습니다.", { status: 404 });
  const meta = { year: EVAL_YEAR, generatedAt: fmtDateTime(draft?.updated_at), model: draft?.model ?? "" };
  let doc: string;
  try {
    doc = sectionDocument(spec, [], meta, { repeats: false });
  } catch (e) {
    console.error("eval draft html", unitId, e);
    return brokenDoc("초안을 그리지 못함");
  }
  const version = String(draft?.updated_at ?? "").replace(/[&"<>]/g, "");
  const html = doc.replace("<head>", `<head>\n${REPORT_DOC_CSP_META}\n<meta name="${DRAFT_VERSION_META}" content="${version}">`);
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "content-disposition": "inline", "cache-control": "private, no-store" } });
}

/** 그릴 수 없는 초안의 안내 문서(422 — 화면에 띄움) */
function brokenDoc(reason: string): Response {
  const band = `<p role="alert" style="max-width:220mm;margin:0 auto 12px;padding:8px 12px;border:1.5px solid #c62828;border-radius:4px;background:#fdecea;color:#8e1c1c;font:13px/1.6 '맑은 고딕','Malgun Gothic',sans-serif">${escHtml(recountFailWarning(reason))}</p>`;
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>초안을 그릴 수 없습니다</title></head><body style="margin:0;background:#e9eae9;padding:24px 16px">${band}<p style="max-width:220mm;margin:0 auto;font:13px/1.6 '맑은 고딕','Malgun Gothic',sans-serif;color:#333">저장된 초안이 앱 밖에서 바뀌었거나 손상돼 그리지 않았습니다. 지표 초안 화면에서 다시 만들어 주세요.</p></body></html>`;
  return new Response(html, { status: 422, headers: { "content-type": "text/html; charset=utf-8", "content-disposition": "inline", "cache-control": "private, no-store" } });
}
