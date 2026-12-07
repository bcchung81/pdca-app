// 그림 판독 구간의 원본 그림 보기(확인 페이지 왼쪽 — 2026-12-07 그림 판독).
//   GET /materials/image?table=<첨부 표>&id=<자료 id>&key=<구간 열쇠>
// 행은 사용자 권한으로 읽고(RLS — 읽을 수 있는 자료만), 열쇠가 그 행 image_segments에 없으면 404. 파일도 사용자 권한으로 저장소에서 내려받음.
// 그림 파일·스캔 PDF는 파일 그대로(열쇠 = 파일 해시), 문서는 kordoc으로 그림을 꺼내 열쇠가 같은 그림(BMP는 웹용으로). 그림·PDF만 내보냄(SVG·HTML 없음).
import { readImageSegmentMeta } from "../../../../lib/ai/image-reads.ts";
import { MATERIAL_TABLES } from "../../../../lib/ai/material-text.ts";
import { getCurrentUser } from "../../../../lib/auth/dal.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { isImageKey, isImageTable, isMaterialId } from "../image-model.ts";
import { findImage } from "../image-source.ts";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const me = await getCurrentUser();
  if (!me?.active) return Response.json({ error: "로그인이 필요합니다." }, { status: 401, headers: NO_STORE });
  const url = new URL(request.url);
  const table = url.searchParams.get("table");
  const id = url.searchParams.get("id");
  const key = url.searchParams.get("key");
  if (!isImageTable(table) || !isMaterialId(id) || !isImageKey(key)) return Response.json({ error: "요청 값이 올바르지 않습니다." }, { status: 400, headers: NO_STORE });
  const supabase = await createClient();
  const { data: row, error } = await supabase.from(table).select("storage_path, file_name, image_segments").eq("id", id).maybeSingle();
  if (error) {
    console.error("[image-view] 자료 읽기 실패", error.message);
    return Response.json({ error: "자료를 읽지 못했습니다." }, { status: 500, headers: NO_STORE });
  }
  const r = row as { storage_path: string; file_name: string; image_segments: unknown } | null;
  if (!r || !readImageSegmentMeta(r.image_segments).some((s) => s.key === key)) return Response.json({ error: "그림을 찾을 수 없습니다." }, { status: 404, headers: NO_STORE });
  const { data: blob, error: dlError } = await supabase.storage.from(MATERIAL_TABLES[table].bucket).download(r.storage_path);
  if (dlError || !blob) return Response.json({ error: "저장소에서 파일을 읽지 못했습니다." }, { status: 404, headers: NO_STORE });
  const out = await findImage(new Uint8Array(await blob.arrayBuffer()), r.file_name, key);
  if (!out) return Response.json({ error: "이 그림을 보일 수 없습니다(파일에서 찾지 못했거나 브라우저가 보일 수 없는 형식)." }, { status: 404, headers: NO_STORE });
  return new Response(Buffer.from(out.data), {
    headers: {
      "Content-Type": out.mime,
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
