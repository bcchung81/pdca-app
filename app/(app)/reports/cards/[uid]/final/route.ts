import type { NextRequest } from "next/server";
import { requireUser } from "../../../../../../lib/auth/dal.ts";
import { currentPeriod } from "../../../../../../lib/cards/view.ts";
import { logAccess } from "../../../../../../lib/ops/access-log.ts";
import type { FinalFormat } from "../../../../../../lib/reports/final/read.ts";
import { loadActiveFinal } from "../../../../../../lib/reports/final-queries.ts";
import { finalDownloadHeaders } from "../../../../../../lib/reports/final-rules.ts";
import { FINAL_BUCKET } from "../../../../../../lib/storage/orphans.ts";
import { createClient } from "../../../../../../lib/supabase/server.ts";

/**
 * 경평 초안 최종본 원본 내려받기(올린 바이트 그대로 — 설계 §2 #2). ?id=N이면 그 판(내린 판도), 없으면 올해 활성 판.
 * 그 과제를 읽을 수 있는 사람만(RLS — 담당 부서·성과관리팀·관리자·열람 전용, D3). 읽기만 하므로 부서 화면 보기(?team=)에서도 됨
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ uid: string }> }) {
  const { uid } = await params;
  const me = await requireUser(`/reports/cards/${uid}`);
  if (!me) return new Response("로그인이 필요합니다.", { status: 401 });
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id").eq("uid", uid).maybeSingle();
  if (!card) return new Response("카드를 찾을 수 없습니다.", { status: 404 });
  const idParam = request.nextUrl.searchParams.get("id");
  let row: { storage_path: string; file_name: string; format: FinalFormat } | null;
  if (idParam !== null) {
    const id = Number(idParam);
    if (!Number.isSafeInteger(id) || id <= 0) return new Response("최종본을 찾을 수 없습니다.", { status: 404 });
    const { data } = await supabase.from("card_report_finals").select("storage_path, file_name, format").eq("id", id).eq("card_id", card.id).maybeSingle();
    row = data;
  } else row = await loadActiveFinal(supabase, card.id, Number(currentPeriod().slice(0, 4)));
  if (!row) return new Response("최종본이 없습니다.", { status: 404 });
  const { data: blob, error } = await supabase.storage.from(FINAL_BUCKET).download(row.storage_path);
  if (error || !blob) {
    if (error) console.error("report final download", error.message);
    return new Response("최종본 파일을 찾지 못했습니다.", { status: 404 });
  }
  await logAccess(supabase, { action: "download", target: uid, detail: { kind: "report_final", name: row.file_name } });
  return new Response(await blob.arrayBuffer(), { headers: finalDownloadHeaders(row.format, row.file_name) });
}
