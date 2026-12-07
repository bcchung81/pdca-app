import { type AccessEventExportRow, type AccessLogExportRow, type LogLookups, type PersonInfo, type UsageExportRow, accessEventSheet, accessLogSheet, exportFileName, exportPeriodText, exportRange, noticeSheet, parseExportPeriod, readAll, usageSheet } from "../../../../../lib/admin/log-export.ts";
import { requireAtLeast } from "../../../../../lib/auth/dal.ts";
import { EVAL_YEAR } from "../../../../../lib/evals/kinds.ts";
import { currentPeriod } from "../../../../../lib/cards/view.ts";
import { logAccess } from "../../../../../lib/ops/access-log.ts";
import { createClient } from "../../../../../lib/supabase/server.ts";
import { writeXlsx } from "../../../../../lib/xlsx/write.ts";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const fail = (msg: string, status: number) => new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/**
 * 관리자 · 로그 통합 엑셀 내려받기 — AI 호출 기록·접속 기록·권한 변경 기록을 한 파일(시트별)로.
 * 관리자만(사용자·IP가 든 파일), 읽기는 사용자 권한(RLS) 클라이언트(서비스 키 안 씀), 줄 상한을 넘으면 잘라 담지 않고 멈춤.
 * 주소가 /export로 끝나 하루 첫 접속으로 세지 않음(lib/ops/access-log-core.ts) — 내려받기는 download로 따로 남김.
 */
export async function GET(request: Request) {
  const me = await requireAtLeast("admin", "/admin/access-log");
  if (!me) return fail("관리자만 내려받을 수 있습니다.", 403);
  const period = parseExportPeriod(new URL(request.url).searchParams.get("period"), currentPeriod());
  if (!period) return fail("기간은 YYYY-MM 또는 all이어야 합니다.", 400);
  const { from, to } = exportRange(period);
  const supabase = await createClient();

  // 기간 거르기 + 같은 순서로 쪽 나눠 읽기(created_at·id 내림차순 — 쪽 사이에 빠지거나 겹치지 않게 id로 마무리)
  const ranged = <Q extends { gte(c: string, v: string): Q; lt(c: string, v: string): Q }>(q: Q): Q => {
    let r = q;
    if (from) r = r.gte("created_at", from);
    if (to) r = r.lt("created_at", to);
    return r;
  };
  const [usage, access, events, people, teams, cards, unitRows, units] = await Promise.all([
    readAll<UsageExportRow>((a, b) =>
      ranged(supabase.from("ai_requests").select("id, user_id, card_id, feature, mode, model, status, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cache_write_1h_tokens, error, created_at, duration_ms")).order("created_at", { ascending: false }).order("id", { ascending: false }).range(a, b),
    ),
    readAll<AccessLogExportRow>((a, b) => ranged(supabase.from("access_logs").select("id, user_id, created_at, action, target, ip, ua, detail")).order("created_at", { ascending: false }).order("id", { ascending: false }).range(a, b)),
    readAll<AccessEventExportRow>((a, b) => ranged(supabase.from("access_events").select("id, actor_id, target_user_id, action, detail, created_at")).order("created_at", { ascending: false }).order("id", { ascending: false }).range(a, b)),
    readAll<PersonInfo>((a, b) => supabase.from("profiles").select("id, display_name, email, team_id").order("id").range(a, b)),
    supabase.from("teams").select("id, name"),
    readAll<{ id: string; uid: string; task_no: string; title: string }>((a, b) => supabase.from("cards").select("id, uid, task_no, title").order("id").range(a, b)),
    supabase.from("eval_unit_settings").select("eval_unit_id, meta, unit:eval_units(name)").eq("year", EVAL_YEAR),
    readAll<{ id: string; name: string }>((a, b) => supabase.from("eval_units").select("id, name").order("id").range(a, b)),
  ]);
  const sources = [
    ["AI 호출 기록", usage],
    ["접속 기록", access],
    ["권한 변경 기록", events],
    ["사용자", people],
    ["과제", cards],
    ["평가단위", units],
  ] as const;
  for (const [name, r] of sources) {
    if (r.ok) continue;
    if (r.reason === "over") return fail(`${name}이(가) ${r.max.toLocaleString("ko-KR")}줄을 넘습니다. 월 단위 기간으로 나누어 내려받아 주세요.`, 413);
    return fail(`${name}을(를) 읽지 못했습니다(${r.message}).`, 500);
  }
  if (!usage.ok || !access.ok || !events.ok || !people.ok || !cards.ok || !units.ok) return fail("읽기 실패", 500);
  if (teams.error || unitRows.error) return fail(`팀·평가단위를 읽지 못했습니다(${(teams.error ?? unitRows.error)?.message}).`, 500);

  const l: LogLookups = {
    person: new Map(people.rows.map((p) => [p.id, p])),
    team: new Map((teams.data ?? []).map((t) => [t.id as number, t.name as string])),
    cardByUid: new Map(cards.rows.map((c) => [c.uid, c])),
    cardById: new Map(cards.rows.map((c) => [c.id, c])),
    unitName: new Map(units.rows.map((u) => [u.id, u.name])),
    unitText: new Map(
      (unitRows.data ?? []).map((u) => {
        const no = (u.meta as { officialNo?: unknown } | null)?.officialNo;
        const name = (u.unit as unknown as { name?: string } | null)?.name ?? "";
        return [u.eval_unit_id as string, `${typeof no === "string" && no ? no : u.eval_unit_id} ${name}`.trim()];
      }),
    ),
  };
  const now = Date.now();
  const data = [usageSheet(usage.rows, l, now), accessLogSheet(access.rows, l), accessEventSheet(events.rows, l)];
  const notice = noticeSheet({ at: new Date(now).toISOString(), period, by: me.displayName || me.email, counts: data.map((s) => ({ sheet: s.name, n: s.rows.length })) });
  const bytes = await writeXlsx([notice, ...data]);
  const name = exportFileName(period);
  await logAccess(supabase, { action: "download", target: `로그 엑셀 ${exportPeriodText(period)}`, detail: { kind: "logs_xlsx", name, count: data.reduce((n, s) => n + s.rows.length, 0) } });
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": XLSX_TYPE, "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
