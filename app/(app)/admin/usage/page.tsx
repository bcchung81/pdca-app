import type { Metadata } from "next";
import Link from "next/link";
import { AiSwitchPanel } from "../../../../components/admin/ai-switch-panel";
import { Empty, LinkTabs, NoAccess, PageHeader, Panel, Screen, StatPanel, T, Tag, Toolbar } from "../../../../components/ui/kit";
import { aiProvider } from "../../../../lib/ai/run.ts";
import { cacheStats, estimateUsd, isCliModel } from "../../../../lib/ai/pricing.ts";
import { tierOf } from "../../../../lib/ai/models.ts";
import { medianMs, requestState } from "../../../../lib/ai/request-log.ts";
import { SELECT_MISS_LABEL } from "../../../../lib/ai/progress.ts";
import { splitSelectTag } from "../../../../lib/knowledge/select.ts";
import { requireAtLeast } from "../../../../lib/auth/dal.ts";
import { parseUsageView, usageHref } from "../../../../lib/admin/usage-href.ts";
import { usageMode } from "../../../../lib/admin/usage-unit.ts";
import { EVAL_YEAR } from "../../../../lib/evals/kinds.ts";
import { currentPeriod } from "../../../../lib/cards/view.ts";
import { fmtDateTime, fmtInt, isPeriod, periodLabel, shiftPeriod } from "../../../../lib/format.ts";
import { withReturn } from "../../../../lib/nav/return-to.ts";
import { createClient } from "../../../../lib/supabase/server.ts";

/** 1달러 → 원 환산(어림, 화면 표시용 상수) */
const USD_KRW = 1400;
const fmtUsd = (n: number) => `$${n.toFixed(2)}`;
const fmtKrw = (usd: number) => `약 ${fmtInt(Math.round(usd * USD_KRW))}원`;

type UsageRow = {
  id: number;
  /** 과제 매칭 처리기가 건 작업(사람이 건 것이 아님)은 null — prep_jobs.requested_by가 없을 때(20260930090000) */
  user_id: string | null;
  card_id: string | null;
  feature: string;
  mode: string | null;
  model: string | null;
  status: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  cache_write_1h_tokens: number | null;
  error: string | null;
  created_at: string;
  /** 호출 시작부터 끝맺기까지 ms(2026-10-10 — 그 전 기록은 null) */
  duration_ms: number | null;
};

/** 기능별·사용자별 표 열 몫(%): 이름 · 요청 · 입력 · 출력 · 금액 · 캐시 적중 · 식은 요청 · 시간 · 오류 — 합 100, 표 폭은 1000~1280px 안에서 늘고 줄어 숫자 열 사이가 벌어지지 않음 */
const COL_PCT = [24, 7, 11, 11, 10, 10, 10, 10, 7];
/** 비율 표기(0~1 → 정수 %), 없으면 「—」 */
const fmtPct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
/** 숫자 칸: 오른쪽 맞춤 · 고정폭 숫자 · 한 줄 */
const NUM_TD = "border-b border-row-line px-4 text-right font-mono text-ui tabular-nums whitespace-nowrap";

/** 캐시 열 머리 설명(lib/ai/pricing.ts cacheStats) */
const CACHE_HEAD_TITLE: Record<string, string> = {
  "캐시 적중": "API 호출만(CLI 기록 제외) — 캐시 읽기 ÷ 입력 전체(새 입력 + 캐시 읽기 + 캐시 쓰기). 떨어지면 프롬프트 조립 순서가 깨졌는지 확인",
  "식은 요청": "API 호출만(CLI 기록 제외) — 토큰 기록이 있는 요청 중 캐시 읽기가 0인 요청의 몫",
};

/** 걸린 시간 표기(초 — 1분 넘으면 분·초) */
const fmtDur = (ms: number | null) => (ms == null ? "—" : ms < 60_000 ? `${Math.round(ms / 1000)}초` : `${Math.floor(ms / 60_000)}분 ${Math.round((ms % 60_000) / 1000)}초`);

/** 기록 한 건의 추정 비용(USD) — 모르는 모델이면 null(합계에서는 0으로 셈, 「모름」 건수로 따로 셈) */
const usdOf = (r: UsageRow) =>
  estimateUsd(r.model, {
    input: r.input_tokens ?? 0,
    output: r.output_tokens ?? 0,
    cacheRead: r.cache_read_tokens ?? 0,
    cacheWrite: r.cache_write_tokens ?? 0,
    cacheWrite1h: r.cache_write_1h_tokens ?? 0,
  });

/** 진행 중·끊김 판단 기준 시각(읽을 때 — 그리기 중에는 시각을 부르지 않음) */
async function readNow(): Promise<number> {
  return Date.now();
}

/** ai_requests 읽기(최근 달). 읽기 실패는 0건으로 숨기지 않고 화면에 알림(예: 운영 DB에 마이그레이션 20261010100000이 없으면 duration_ms 열이 없어 실패) */
async function loadUsageRows(supabase: Awaited<ReturnType<typeof createClient>>, period: string, next: string): Promise<{ rows: UsageRow[]; error: string | null }> {
  const from = `${period}-01T00:00:00+09:00`;
  const to = `${next}-01T00:00:00+09:00`;
  const { data, error } = await supabase
    .from("ai_requests")
    .select("id, user_id, card_id, feature, mode, model, status, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cache_write_1h_tokens, error, created_at, duration_ms")
    .gte("created_at", from)
    .lt("created_at", to)
    .order("created_at", { ascending: false })
    .limit(2000);
  return { rows: data ?? [], error: error?.message ?? null };
}

export const metadata: Metadata = { title: "AI 사용량 · 경평AI비서" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
/** 사용자 거르기·묶기 열쇠: 사람이 건 것이 아닌(user_id 없음) 백그라운드 기록 */
const BG = "bg";
const BG_NAME = "백그라운드(과제 매칭)";
const STATUS_FILTER: Record<string, string> = { ok: "성공", error: "오류", running: "진행 중" };
const LIST_PAGE = 100;
const LIST_READ = 2000;
const MODE_LABEL: Record<string, string> = {
  improve: "개선 제안",
  review: "점검 대비 리뷰(이전)",
  discover: "실적 발굴",
  reflect: "실적 반영",
  followup: "보완 점검",
  polish: "칸 다듬기(이전)",
  month: "점검월 점검",
  pre: "사전점검",
  "0.5p": "0.5쪽 소항목",
  "1p": "1쪽 소항목",
};
const FEATURE_LABEL: Record<string, string> = { card_assist: "카드 작성지원", card_comment: "카드 코멘트", card_chat: "카드 작성지원 · 질문", inspection: "월간 점검 AI 초안", report_section: "보고서 과제별 초안", report_outline: "보고서 구성안", report_block: "보고서 블록 고치기", report_fix: "보고서 과제별 초안 · 자동 고치기", report_unit_mg: "보고서 지표 단위 부분 · 문장 채우기", material_describe: "첨부 그림 설명", prep_match: "과제 매칭(백그라운드)" };
/** mode 끝의 선별 표지(lib/knowledge/select.ts selectTag — `+selfill<N>`·`+whole:<사유>`, 2026-11-26)는 떼고 뒤에 글로 붙임 */
const modeText = (row: { feature: string; mode: string | null }) => {
  // 지표 요청의 앞머리(unit:<지표 id>|)는 「과제」 칸이 지표를 보이므로 뗌
  const r = { feature: row.feature, mode: usageMode(row.mode).mode };
  const { base, note } = splitSelectTag(r.mode ?? "");
  if (!note) return baseModeText(r);
  const tail = "filled" in note ? (note.filled ? ` · 닮은 순 채움 ${note.filled}건` : " · 과제 연결로 채움") : ` · 통째로(${SELECT_MISS_LABEL[note.miss]})`;
  return `${baseModeText({ ...r, mode: base })}${tail}`;
};
/** 코멘트 묶음의 mode는 "edit:2,ask:1"(종류별 개수) */
const baseModeText = (r: { feature: string; mode: string | null }) =>
  r.feature === "card_comment"
    ? `코멘트 ${(r.mode ?? "").replace(/edit:(\d+)/, "수정 $1").replace(/ask:(\d+)/, "질문 $1").replace(",", " · ")}`
    : r.feature === "card_chat"
      ? `질문 ${(r.mode ?? "").replace(/^turn:?/, "") || "1"}번째`
      : r.feature === "report_block"
        ? `블록 ${(r.mode ?? "").startsWith("ask") ? "질문" : "고치기"}`
        : (MODE_LABEL[r.mode ?? ""] ?? r.mode ?? FEATURE_LABEL[r.feature] ?? r.feature);

/** 성과관리팀·관리자 · AI 사용량: 달마다 호출·토큰·오류(본문은 저장하지 않음) */
export default async function UsagePage({ searchParams }: PageProps<"/admin/usage">) {
  const me = await requireAtLeast("pmo", "/admin/usage");
  if (!me) return <NoAccess title="AI 사용량" need="성과관리팀" />;
  const sp = await searchParams;
  // 「최근 AI 호출」 목록 거르기: 허용 목록에 있는 값만 받고 모르는 값은 무시(집계는 기간 전체 그대로)
  const fUserRaw = one(sp.user);
  const fFeatureRaw = one(sp.feature);
  const fStatusRaw = one(sp.status);
  const fFeature = fFeatureRaw in FEATURE_LABEL ? fFeatureRaw : "";
  const fStatus = fStatusRaw in STATUS_FILTER ? fStatusRaw : "";
  const nRaw = Number(one(sp.n));
  const shownMax = Number.isFinite(nRaw) && nRaw > LIST_PAGE ? Math.min(LIST_READ, Math.ceil(nRaw / LIST_PAGE) * LIST_PAGE) : LIST_PAGE;
  const period = isPeriod(one(sp.period)) ? one(sp.period) : currentPeriod();
  const next = shiftPeriod(period, 1);
  const view = parseUsageView(one(sp.view));
  const supabase = await createClient();
  const [{ rows: list, error: loadError }, { data: people }, { data: cards }, { data: unitRows }] = await Promise.all([
    loadUsageRows(supabase, period, next),
    supabase.from("profiles").select("id, display_name, email, role"),
    supabase.from("cards").select("id, uid, task_no, title"),
    supabase.from("eval_unit_settings").select("eval_unit_id, meta, unit:eval_units(name)").eq("year", EVAL_YEAR),
  ]);
  const provider = aiProvider();
  const who = new Map((people ?? []).map((p) => [p.id, p.display_name || p.email || "—"]));
  // user_id가 없으면 과제 매칭 처리기(백그라운드), 있는데 프로필이 없으면(권한 밖·삭제) 알 수 없는 사용자
  const nameOf = (id: string | null) => (id === null ? BG_NAME : (who.get(id) ?? "알 수 없는 사용자"));
  const fUser = fUserRaw === BG || (fUserRaw !== "" && who.has(fUserRaw)) ? fUserRaw : "";
  const card = new Map((cards ?? []).map((c) => [c.id, c]));
  // 지표 요청의 「과제」 칸: 지표 번호(공식 번호, 없으면 id)·이름 — 한 번에 읽어 둠
  const units = new Map(
    (unitRows ?? []).map((u) => {
      const no = (u.meta as { officialNo?: unknown } | null)?.officialNo;
      const name = (u.unit as unknown as { name?: string } | null)?.name ?? "";
      return [u.eval_unit_id as string, `${typeof no === "string" && no ? no : u.eval_unit_id} ${name}`.trim()];
    }),
  );
  const sum = (k: "input_tokens" | "output_tokens" | "cache_read_tokens" | "cache_write_tokens") => list.reduce((n, r) => n + (r[k] ?? 0), 0);
  const totalUsd = list.reduce((n, r) => n + (usdOf(r) ?? 0), 0);
  const unknownModelCount = list.filter((r) => r.status !== "error" && usdOf(r) == null).length;
  const errors = list.filter((r) => r.status === "error").length;
  // 진행 중(running)·끊긴 것(끝맺지 못한 오래된 running — lib/ai/request-log.ts requestState)
  const now = await readNow();
  const running = list.filter((r) => requestState(r, now) === "running").length;
  const stalled = list.filter((r) => requestState(r, now) === "stalled").length;
  const group = <K extends string>(key: (r: UsageRow) => K) => {
    const m = new Map<K, { n: number; input: number; output: number; usd: number; errors: number; rows: UsageRow[] }>();
    for (const r of list) {
      const k = key(r);
      const g = m.get(k) ?? { n: 0, input: 0, output: 0, usd: 0, errors: 0, rows: [] };
      g.n += 1;
      g.input += r.input_tokens ?? 0;
      g.output += r.output_tokens ?? 0;
      g.usd += usdOf(r) ?? 0;
      g.errors += r.status === "error" ? 1 : 0;
      g.rows.push(r);
      m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  };
  // 코멘트 묶음은 개수가 달라도 한 줄로
  // 블록 고치기는 mode(edit+b3+1f)에 블록 번호가 있어 고치기·질문 두 줄로만
  const byMode = group((r) => `${r.feature}|${r.feature === "card_comment" || r.feature === "card_chat" ? "" : r.feature === "report_block" ? (r.mode ?? "").split("+")[0] : (r.mode ?? "")}`);
  const byUser = group((r) => r.user_id ?? BG);

  const filtering = Boolean(fUser || fFeature || fStatus);
  const matched = list.filter((r) => (!fUser || (fUser === BG ? r.user_id === null : r.user_id === fUser)) && (!fFeature || r.feature === fFeature) && (!fStatus || r.status === fStatus));
  const visible = matched.slice(0, shownMax);
  /** 주소(탭·기간·거르기 값·더 보기 상한을 이어받고 넘긴 것만 덮어씀) */
  const cur = { period, view, user: fUser, feature: fFeature, status: fStatus, n: shownMax > LIST_PAGE ? shownMax : 0 };
  const href = (over: { user?: string; feature?: string; status?: string; n?: number; view?: typeof view; period?: string }) => usageHref(cur, over);

  // 이름 칸: 기능 이름(위 줄) + 모드(아래 작은 줄)로 나눠 — 좁은 칸에서도 서로 다른 행이 「보고서 과제별 초…」로 똑같이 잘리지 않게(줄바꿈은 안 하고 두 줄로만 나눔)
  const small = (title: string, entries: Array<[string, { n: number; input: number; output: number; usd: number; errors: number; rows: UsageRow[] }]>, label: (k: string) => { name: string; sub?: string }, link?: (k: string) => string) => (
    <Panel title={title}>
      {entries.length === 0 ? (
        <p className="px-5 py-6 text-center text-ui text-muted">기록 없음</p>
      ) : (
        <div className="min-w-0 overflow-x-auto">
          <table className={`${T.table} min-w-[1000px]`}>
            <colgroup>
              {COL_PCT.map((w, i) => (
                <col key={i} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr className={T.headRow}>
                {["", "요청", "입력 토큰", "출력 토큰", "추정 금액", "캐시 적중", "식은 요청", "시간(중앙)", "오류"].map((h, i) => (
                  <th key={i} scope="col" className={`border-b border-line bg-thead px-4 whitespace-nowrap ${i === 0 ? "text-left" : "text-right"}`} title={CACHE_HEAD_TITLE[h]}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map(([k, g]) => {
                const { name, sub } = label(k);
                // 캐시 열은 API 호출만(청구되는 경로 — CLI 기록은 Claude Code가 따로 캐시해 섞으면 조립 회귀가 가려짐)
                const cs = cacheStats(g.rows.filter((r) => !isCliModel(r.model)));
                return (
                  <tr key={k} className="hover:bg-row-hover">
                    <td className="border-b border-row-line px-4 py-1.5 align-middle">
                      {link ? (
                        <Link href={link(k)} className="block truncate text-ui text-navy no-underline hover:underline" title={`${sub ? `${name} · ${sub}` : name} — 이 조건으로 최근 AI 호출 탭에서 거르기`}>
                          {name}
                        </Link>
                      ) : (
                        <span className="block truncate text-ui text-ink" title={sub ? `${name} · ${sub}` : name}>
                          {name}
                        </span>
                      )}
                      {sub && (
                        <span className="block truncate text-xs text-muted-2" title={sub}>
                          {sub}
                        </span>
                      )}
                    </td>
                    <td className={`${NUM_TD} text-ink`}>{g.n}</td>
                    <td className={`${NUM_TD} text-muted-2`}>{fmtInt(g.input)}</td>
                    <td className={`${NUM_TD} text-muted-2`}>{fmtInt(g.output)}</td>
                    <td className={`${NUM_TD} text-muted-2`}>{fmtUsd(g.usd)}</td>
                    <td className={`${NUM_TD} text-muted-2`}>{fmtPct(cs.hit)}</td>
                    <td className={`${NUM_TD} text-muted-2`} title={cs.withTokens ? `API 토큰 기록 ${cs.withTokens}건 중 ${cs.coldCount}건` : "API 토큰 기록 없음"}>
                      {fmtPct(cs.cold)}
                    </td>
                    <td className={`${NUM_TD} text-muted-2`} title="끝맺은 호출의 소요 시간 중앙값(2026-10-10부터 기록)">
                      {fmtDur(medianMs(g.rows))}
                    </td>
                    <td className={`${NUM_TD} ${g.errors ? "text-warn" : "text-muted"}`}>{g.errors}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );

  return (
    <Screen
      header={
        <PageHeader title="AI 사용량">
          <span>
            <Tag tone={provider === "cli" ? "warn" : "navy"}>AI 연결 · {provider === "cli" ? "Claude Code CLI(임시)" : "Claude API"}</Tag>
          </span>
          <AiSwitchPanel canEdit={me.role === "admin"} />
          <nav aria-label="기간" className="flex items-center gap-1">
            <Link href={href({ period: shiftPeriod(period, -1), n: 0 })} className={T.btn} aria-label="이전 달">
              ‹
            </Link>
            <span className="px-2 font-serif text-base font-bold whitespace-nowrap text-navy">{periodLabel(period)}</span>
            <Link href={href({ period: next, n: 0 })} className={T.btn} aria-label="다음 달">
              ›
            </Link>
          </nav>
        </PageHeader>
      }
    >
      {loadError && (
        <p role="alert" className="rounded-md border border-warn/50 bg-warn-bg px-3 py-2 text-ui leading-6 text-warn">
          AI 호출 기록을 읽지 못해 아래 숫자가 비어 있습니다({loadError}). 운영 DB에 마이그레이션 20261010100000(AI 호출 진행 중 기록)이 적용됐는지 확인해 주세요.
        </p>
      )}
      <StatPanel
        metrics={[
          { label: "요청", value: fmtInt(list.length), sub: `사용자 ${byUser.length}명` },
          { label: "입력 토큰", value: fmtInt(sum("input_tokens")), sub: "근거 자료 포함" },
          { label: "캐시 읽기 토큰", value: fmtInt(sum("cache_read_tokens")), sub: "캐시 재사용" },
          { label: "캐시 쓰기 토큰", value: fmtInt(sum("cache_write_tokens")), sub: "캐시 처음 저장" },
          { label: "출력 토큰", value: fmtInt(sum("output_tokens")), sub: "결과 글" },
          { label: "오류", value: errors, sub: errors ? "호출 탭에서 확인" : "없음", href: errors ? href({ view: "recent", status: "error", n: 0 }) : undefined, tone: errors ? "warn" : undefined },
        ]}
      />
      <StatPanel
        metrics={[
          { label: "추정 금액(USD)", value: fmtUsd(totalUsd), sub: fmtKrw(totalUsd), title: `${fmtKrw(totalUsd)} · 1달러 1,400원 가정 · 부가세 별도` },
          { label: "비용 모름", value: fmtInt(unknownModelCount), sub: unknownModelCount ? "단가표에 없는 모델" : "모두 계산됨", tone: unknownModelCount ? "warn" : undefined, title: unknownModelCount ? "단가표에 없는 모델(합계에서 0으로 셈)" : "모두 계산됨" },
          { label: "진행 중", value: fmtInt(running), sub: stalled ? `끊긴 것 ${stalled}` : "끊긴 것 없음", tone: stalled ? "warn" : undefined, title: "진행 중 = 끝나지 않은 호출(1분 5회·동시 2건 제한에 셈), 끊긴 것 = 20분 넘게 끝맺지 못한 호출(함수가 시간 제한에서 끊김 추정 — 쓴 토큰을 모름)" },
        ]}
      />
      <Toolbar>
        <LinkTabs
          label="사용량 목록"
          tabs={[
            { href: href({ view: "feature" }), label: "기능별", n: byMode.length, on: view === "feature" },
            { href: href({ view: "user" }), label: "사용자별", n: byUser.length, on: view === "user" },
            { href: href({ view: "recent" }), label: "최근 AI 호출", on: view === "recent" },
          ]}
        />
      </Toolbar>
      {view === "feature" &&
        small("기능별", byMode, (k) => {
          // 지표 요청의 열쇠는 「기능|unit:<지표 id>|mode」 — 묶음은 그대로 두고 글만 「지표 id · mode」로
          const [f, ...rest] = k.split("|");
          const { unitId, mode } = usageMode(rest.join("|"));
          const m = mode ?? "";
          const unit = unitId ? `${unitId} · ` : "";
          if (f === "report_block") return { name: FEATURE_LABEL[f] ?? f, sub: `${unit}${m === "ask" ? "질문" : "고치기"} · ${tierOf(f)}` };
          return { name: FEATURE_LABEL[f] ?? f, sub: `${unit}${m ? `${MODE_LABEL[m] ?? m} · ` : ""}${tierOf(f)}` };
        }, (k) => href({ view: "recent", feature: k.split("|")[0], n: 0 }))}
      {view === "user" && small("사용자별", byUser, (k) => ({ name: nameOf(k === BG ? null : k) }), (k) => href({ view: "recent", user: k, n: 0 }))}
      {view === "recent" && (
        <Panel
          title="최근 AI 호출"
          aside={
            <>
              <span title="AI 호출 기록입니다. 사람이 화면에 접속·로그인한 기록은 관리 › 접속 기록에서 봅니다.">
                AI 호출 기록(접속 기록 아님)
                {list.length >= LIST_READ ? " · 앞 2,000건만 집계" : ""}
                {` · ${fmtInt(visible.length)}${matched.length > visible.length ? `/${fmtInt(matched.length)}` : ""}건`}
              </span>
              {filtering && (
                <>
                  <span>
                    {[fUser ? nameOf(fUser === BG ? null : fUser) : "", fFeature ? FEATURE_LABEL[fFeature] : "", fStatus ? STATUS_FILTER[fStatus] : ""].filter(Boolean).join(" · ")}
                  </span>
                  <Link href={href({ user: "", feature: "", status: "", n: 0 })} className="text-link no-underline hover:underline">
                    거르기 해제
                  </Link>
                </>
              )}
            </>
          }
        >
          <form method="get" action="/admin/usage" className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-5 py-2">
            <input type="hidden" name="period" value={period} />
            <input type="hidden" name="view" value="recent" />
            <select name="user" defaultValue={fUser} aria-label="사용자" className="h-8 max-w-[200px] min-w-0 rounded-md border border-field-line bg-paper px-2 text-sm text-ink">
              <option value="">모든 사용자</option>
              <option value={BG}>{BG_NAME}</option>
              {(people ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name || p.email || "—"}
                </option>
              ))}
            </select>
            <select name="feature" defaultValue={fFeature} aria-label="기능" className="h-8 max-w-[220px] min-w-0 rounded-md border border-field-line bg-paper px-2 text-sm text-ink">
              <option value="">모든 기능</option>
              {Object.entries(FEATURE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select name="status" defaultValue={fStatus} aria-label="상태" className="h-8 min-w-0 rounded-md border border-field-line bg-paper px-2 text-sm text-ink">
              <option value="">모든 상태</option>
              {Object.entries(STATUS_FILTER).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button type="submit" className={T.btn}>
              거르기
            </button>
          </form>
          {list.length === 0 || matched.length === 0 ? (
            <Empty title={loadError ? "AI 호출 기록을 읽지 못했습니다." : list.length === 0 ? `${periodLabel(period)} AI 호출이 없습니다.` : "조건에 맞는 AI 호출이 없습니다."} />
          ) : (
            <div className="min-w-0 overflow-x-auto">
              <table className={`${T.table} min-w-[1110px]`}>
                <colgroup>
                  <col className="w-[104px]" />
                  <col className="w-[104px]" />
                  <col />
                  <col className="w-[140px]" />
                  <col className="w-[150px]" />
                  <col className="w-[230px]" />
                  <col className="w-[84px]" />
                  <col className="w-[80px]" />
                </colgroup>
                <thead>
                  <tr className={T.headRow}>
                    {["시각", "사용자", "과제", "기능", "모델", "토큰(입력/출력/캐시쓰기)", "걸린 시간", "금액"].map((h, i) => (
                      <th key={h} scope="col" className={`${T.th} bg-thead ${i >= 5 ? "text-right" : ""}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => {
                    const c = r.card_id ? card.get(r.card_id) : undefined;
                    const unitId = c ? null : usageMode(r.mode).unitId;
                    const unitText = unitId ? (units.get(unitId) ?? unitId) : "";
                    const usd = usdOf(r);
                    return (
                      <tr key={r.id} className={T.row}>
                        <td className={`${T.td} font-mono text-xs text-muted`}>{fmtDateTime(r.created_at)}</td>
                        <td className={`${T.td} truncate`}>{nameOf(r.user_id)}</td>
                        <td className={`${T.td} truncate`}>
                          {c ? (
                            <Link href={withReturn(`/cards/${c.uid}`, href({ n: 0 }))} className="text-navy no-underline hover:underline" title={c.title}>
                              {c.task_no} {c.title}
                            </Link>
                          ) : unitId ? (
                            <Link href={withReturn(`/evals/${unitId}`, href({ n: 0 }))} className="text-navy no-underline hover:underline" title={unitText}>
                              {unitText}
                            </Link>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className={`${T.td} truncate`}>{modeText(r)}</td>
                        <td className={`${T.td} truncate font-mono text-xs text-muted-2`} title={r.model ?? ""}>
                          {r.model ? r.model.replace(/^claude-/, "") : "—"}
                          <span className="ml-1 font-sans" title={`등급 ${tierOf(r.feature)} — lib/ai/models.ts의 기능 → 등급 표`}>
                            <Tag tone="muted">{tierOf(r.feature)}</Tag>
                          </span>
                          {isCliModel(r.model) && (
                            <span className="ml-1">
                              <Tag tone="muted">API 환산</Tag>
                            </span>
                          )}
                        </td>
                        <td className={`${T.td} truncate text-right`}>
                          {requestState(r, now) === "running" ? (
                            <Tag tone="link">진행 중</Tag>
                          ) : requestState(r, now) === "stalled" ? (
                            <span title="20분 넘게 끝맺지 못한 호출(시간 제한에서 끊김 추정) — 이 사용자의 다음 호출 때 오류로 닫힘">
                              <Tag tone="warn">끊김</Tag>
                            </span>
                          ) : r.status === "error" ? (
                            <span title={r.error ?? ""}>
                              <Tag tone="warn">오류</Tag>
                            </span>
                          ) : (
                            <span className="inline-grid grid-cols-3 gap-x-3 font-mono text-xs tabular-nums text-muted-2" title={`입력 ${fmtInt(r.input_tokens)} / 출력 ${fmtInt(r.output_tokens)} / 캐시 쓰기 ${fmtInt(r.cache_write_tokens)}`}>
                              <span>{fmtInt(r.input_tokens)}</span>
                              <span>{fmtInt(r.output_tokens)}</span>
                              <span>{fmtInt(r.cache_write_tokens)}</span>
                            </span>
                          )}
                        </td>
                        <td className={`${T.td} text-right font-mono text-xs tabular-nums text-muted-2`}>{fmtDur(r.duration_ms)}</td>
                        <td className={`${T.td} text-right font-mono text-xs tabular-nums text-muted-2`}>{r.status !== "ok" ? "—" : usd == null ? "모름" : fmtUsd(usd)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {matched.length > visible.length && (
                <div className="px-5 py-3 text-center">
                  {shownMax < LIST_READ ? (
                    <Link href={href({ n: shownMax + LIST_PAGE })} className={T.btn}>
                      더 보기
                    </Link>
                  ) : (
                    <span className="text-xs text-muted">읽어 온 앞 2,000건까지만 보입니다.</span>
                  )}
                </div>
              )}
            </div>
          )}
        </Panel>
      )}
    </Screen>
  );
}
