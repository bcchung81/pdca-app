// 첨부 파일별 그림 판독 수(파일 줄 칩 — components/materials/image-read-chip.tsx가 스스로 부름, 서버 로더를 고치지 않으려는 것).
//   GET /materials/image-status?table=<첨부 표>&ids=<자료 id>,<자료 id>…   → { items: { <id>: { total, pending } } }
// 사용자 권한(RLS)으로 읽으므로 읽을 수 없는 자료는 빠짐. 판독 구간이 없는 파일은 total 0.
import { getCurrentUser } from "../../../../lib/auth/dal.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { type ImageStatus, isImageTable, parseMaterialIds } from "../image-model.ts";
import { imageStatus } from "../image-status.ts";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const me = await getCurrentUser();
  if (!me?.active) return Response.json({ error: "로그인이 필요합니다." }, { status: 401, headers: NO_STORE });
  const url = new URL(request.url);
  const table = url.searchParams.get("table");
  const ids = parseMaterialIds(url.searchParams.get("ids"));
  if (!isImageTable(table) || !ids.length) return Response.json({ error: "table과 ids가 필요합니다." }, { status: 400, headers: NO_STORE });
  const supabase = await createClient();
  const { data, error } = await supabase.from(table).select("id, image_segments, image_reads").in("id", ids);
  if (error) {
    console.error("[image-status] 읽기 실패", error.message);
    return Response.json({ error: "그림 판독 상태를 읽지 못했습니다." }, { status: 500, headers: NO_STORE });
  }
  const items: Record<string, ImageStatus> = {};
  for (const r of (data ?? []) as Array<{ id: string; image_segments: unknown; image_reads: unknown }>) items[String(r.id)] = imageStatus(r.image_segments, r.image_reads);
  return Response.json({ items }, { headers: NO_STORE });
}
