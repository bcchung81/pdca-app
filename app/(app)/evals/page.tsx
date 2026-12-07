import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { KindHwpxDownload } from "../../../components/evals/kind-hwpx-download";
import { MatchPeek } from "../../../components/evals/match-peek";
import { DraftCell, DraftPagesSub, DraftPagesValue, PageNote, TodoCount, TodoPeek } from "../../../components/evals/overview";
import { Empty, PageHeader, Screen, StatPanel, T, Tag, Toolbar } from "../../../components/ui/kit";
import { requireUser } from "../../../lib/auth/dal.ts";
import { requireEvalManager, requireEvalReader } from "../../../lib/evals/access.ts";
import { EVAL_YEAR, isEvalKind } from "../../../lib/evals/kinds.ts";
import { readReportUnit } from "../../../lib/evals/kind-volume.ts";
import { pageTotals } from "../../../lib/evals/overview.ts";
import { inScope } from "../../../lib/evals/scope.ts";
import { loadUnitSettings } from "../../../lib/evals/settings.ts";
import { withReturn } from "../../../lib/nav/return-to.ts";
import { pageTimer } from "../../../lib/ops/page-timing.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { getView, visibleEvalKinds } from "../../../lib/tracks/current.ts";
import { type DraftState, DRAFT_STATE_LABEL, draftStateOf } from "./[unit]/derive.ts";
import { loadEvalMaterialItems, loadStoredMatches } from "./settings/data.ts";
import { confirmedCardIds } from "./settings/match-model.ts";
import { loadEstimatesOnce, SizeCell } from "./size-cell.tsx";

export const metadata: Metadata = { title: "지표 초안 · 경평AI비서" };

/** 초안 상태 → 표지 색 */
const STATE_TONE: Record<DraftState, "muted" | "link" | "navy" | "solid"> = { none: "muted", outline: "link", draft: "navy", confirmed: "solid" };

/**
 * 평가구분(기관장평가·동반성장) 지표 목록 · 진행. 머리띠에서 고른 평가구분의 지표(그 해 쓰는 것)를 줄로 보이고, 줄을 누르면 지표 초안(/evals/<지표 id>).
 * 「확정 매칭」 칸을 누르면(?match=<지표>) 같은 화면 옆 창에서 그 지표의 과제 매칭(작업대와 같은 MatchPeek) — 여러 지표를 연달아 매칭하는 흐름.
 * 통계 막대: 전체 쪽수(배정 합·초안 어림 합·한도)와 「【확인】」 수 — 누르면(?todo=1) 지표별 자리표시 옆 창. 초안을 읽는 값은 Suspense로 늦게 그림.
 * 보기 게이트는 requireEvalReader(평가담당·성과관리팀·관리자) — 성과관리팀은 보기만. 읽기는 모두 사용자 권한(RLS).
 */
export default async function EvalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // 단계 시간 한 줄 로그(lib/ops/page-timing.ts — 2026-12-07 속도 P0): gate·data, 늦게 그리는 재료 크기는 estimate(late 줄)
  const timer = pageTimer("/evals");
  await requireUser("/evals");
  const [view, visible] = await Promise.all([getView(), visibleEvalKinds()]);
  if (!isEvalKind(view)) {
    return (
      <Screen header={<PageHeader title="지표 초안" />}>
        <Empty title="평가구분 보기가 아닙니다">
          {visible.size ? "머리띠의 보기 스위치에서 기관장평가나 동반성장을 고르면 그 평가구분의 지표 초안이 보입니다." : "지표를 적재한 평가구분이 없습니다. 평가담당·성과관리팀·관리자에게만 보입니다."}
        </Empty>
      </Screen>
    );
  }
  const kind = view;
  if (!(await requireEvalReader(kind))) {
    return (
      <Screen header={<PageHeader title={`${kind} 지표 초안`} />}>
        <Empty title="볼 수 없는 평가구분입니다">이 평가구분은 평가담당·성과관리팀·관리자만 볼 수 있습니다.</Empty>
      </Screen>
    );
  }
  const canManage = (await requireEvalManager(kind)) !== null;
  timer.mark("gate");
  const supabase = await createClient();
  const units = await loadUnitSettings(kind);
  const ids = units.map((u) => u.id);
  // 재료 크기(「재료 크기」 칸이 Suspense로 기다리는 같은 cache 약속)를 표 읽기와 겹쳐 시작하고 시간만 잼 — 값·그리기는 그대로
  if (ids.length) void timer.wrap("estimate", loadEstimatesOnce(kind));
  const [{ data: drafts }, materials, stored, { data: metas }, { data: kindRow }] = await Promise.all([
    ids.length
      ? supabase.from("eval_unit_drafts").select("eval_unit_id, confirmed_at, outline_status, ver:spec->>version").eq("year", EVAL_YEAR).in("eval_unit_id", ids)
      : Promise.resolve({ data: [] as Array<{ eval_unit_id: string; confirmed_at: string | null; outline_status: string | null; ver: string | null }> }),
    // 목록은 파일 개수만 씀 — 내려받기 서명 주소는 만들지 않음(2026-12-07 속도 P4)
    loadEvalMaterialItems(kind, false),
    loadStoredMatches(ids),
    ids.length ? supabase.from("eval_unit_settings").select("eval_unit_id, meta").eq("year", EVAL_YEAR).in("eval_unit_id", ids) : Promise.resolve({ data: [] as Array<{ eval_unit_id: string; meta: unknown }> }),
    supabase.from("eval_kind_settings").select("meta").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle(),
  ]);
  timer.mark("data");
  const stateOf = new Map<string, DraftState>((drafts ?? []).map((d) => [d.eval_unit_id, draftStateOf({ confirmed_at: d.confirmed_at, has_spec: d.ver !== null, outline_status: d.outline_status })]));
  const priority = new Set((metas ?? []).filter((m) => typeof m.meta === "object" && m.meta !== null && (m.meta as { priority?: unknown }).priority === true).map((m) => m.eval_unit_id));
  const common = materials.items.filter((m) => m.scope === null).length;
  const rows = units.map((u) => ({
    u,
    state: stateOf.get(u.id) ?? ("none" as DraftState),
    // 범위에 이 지표가 든 지표 지정 파일(평가구분 공통은 따로 셈)
    files: materials.items.filter((m) => m.scope !== null && inScope(m.scope, u.id)).length,
    matched: confirmedCardIds(stored[u.id] ?? []).length,
    priority: priority.has(u.id),
  }));
  const count = (s: DraftState) => rows.filter((r) => r.state === s).length;
  const here = "/evals";
  // 매칭 옆 창: 지금 보기 평가구분의 지표 id일 때만(아니면 무시)
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const open = units.find((u) => u.id === one(sp.match));
  // 재료 크기: 작업대 「자료」 창과 같은 값. 목록은 기다리지 않고(「재료 크기」 칸만 Suspense로 늦게 그림) 매칭 옆 창이 열렸을 때만 그 지표 값을 기다림(같은 cache 약속 — 읽기는 한 번)
  const openEstimate = open ? ((await loadEstimatesOnce(kind)).get(open.id) ?? null) : null;
  const todoOpen = !open && one(sp.todo) === "1";
  // 쪽 배정 합·한도는 초안 없이 앎 — 초안 어림과 【확인】만 늦게
  const pageSum = pageTotals(units.map((u) => u.pages), [], kindRow?.meta);
  const matchBase = (id: string) => `${here}?match=${encodeURIComponent(id)}`;
  timer.done();

  return (
    <Screen
      header={
        <PageHeader title={`${kind} 지표 초안`}>
          {/* 보고서가 「한 권」인 평가구분만(데이터로 — kind-volume.ts isSingleVolume), 초안이 하나라도 있을 때 */}
          {count("draft") + count("confirmed") > 0 && <KindHwpxDownload kind={kind} reportUnit={readReportUnit(kindRow?.meta)} />}
        </PageHeader>
      }
      peek={
        open ? (
          <MatchPeek
            unit={open}
            kind={kind}
            canManage={canManage}
            closeHref={here}
            base={matchBase(open.id)}
            cardUid={one(sp.card)}
            unitHref={withReturn(`/evals/${encodeURIComponent(open.id)}?unit=1`, here)}
            estimate={openEstimate}
          />
        ) : todoOpen ? (
          <TodoPeek kind={kind} closeHref={here} from={`${here}?todo=1`} />
        ) : undefined
      }
    >
      <StatPanel
        title={`${EVAL_YEAR}년 지표`}
        total={rows.length}
        unit="개"
        segments={[
          { label: "확정", n: count("confirmed"), tone: "navy" },
          { label: "집필", n: count("draft"), tone: "accent" },
          { label: "구성안", n: count("outline"), tone: "handoff" },
          { label: "없음", n: count("none"), tone: "line" },
        ]}
        metrics={[
          {
            label: "쪽 배정 합",
            value: pageSum.assigned,
            sub: pageSum.limit !== null ? `/ 한도 ${pageSum.limit}쪽` : "쪽",
            ...(pageSum.overAssigned ? { tone: "warn" as const } : {}),
            title: pageSum.limitRaw || undefined,
          },
          {
            label: "초안 어림 합",
            value: (
              <Suspense fallback="…">
                <DraftPagesValue kind={kind} />
              </Suspense>
            ),
            sub: (
              <Suspense fallback="쪽">
                <DraftPagesSub kind={kind} />
              </Suspense>
            ),
            title: "지표 작업대 분량 칩과 같은 어림의 합",
          },
          {
            label: "【확인】",
            value: (
              <Suspense fallback="…">
                <TodoCount kind={kind} />
              </Suspense>
            ),
            sub: "곳",
            href: `${here}?todo=1`,
          },
          { label: "공통 자료 파일", value: common, sub: "개", href: "/evals/settings" },
        ]}
      />
      <Suspense fallback={null}>
        <PageNote kind={kind} />
      </Suspense>
      {!canManage && (
        <Toolbar>
          <Tag title="평가담당·관리자만 고칠 수 있습니다">보기 전용</Tag>
        </Toolbar>
      )}
      <section aria-label="지표 목록" className={T.wrap}>
        <div className="overflow-x-auto">
          <table className={`${T.table} min-w-[1060px]`}>
            <colgroup>
              <col className="w-[72px]" />
              <col />
              <col className="w-[72px]" />
              <col className="w-[84px]" />
              <col className="w-[84px]" />
              <col className="w-[116px]" />
              <col className="w-[96px]" />
              <col className="w-[184px]" />
            </colgroup>
            <thead>
              <tr className={T.headRow}>
                {["번호", "지표", "쪽수", "평가내용", "자료 파일", "재료 크기", "확정 매칭", "초안"].map((h, i) => (
                  <th key={h} scope="col" className={`${T.th} ${i === 0 ? T.stickTh : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.u.id} className={r.u.id === open?.id ? T.rowOn : T.row}>
                  <td className={`${T.td} font-mono text-xs text-muted-2 ${T.stickTd}`}>{r.u.officialNo ?? r.u.id}</td>
                  <td className={T.td}>
                    <Link prefetch={false} href={withReturn(`/evals/${encodeURIComponent(r.u.id)}`, here)} title="눌러서 지표 초안 열기" className="flex min-w-0 items-center gap-1.5 no-underline hover:underline">
                      <span className="truncate font-semibold text-navy">{r.u.name}</span>
                      {r.priority && <Tag tone="warn" title="우선 작성 지표">우선</Tag>}
                      {r.u.itemMode === "project" && <Tag title="평가내용 하나가 사업 한 건">평가내용=사업</Tag>}
                    </Link>
                  </td>
                  <td className={`${T.td} font-mono text-ui text-muted-2`}>{r.u.pages !== null ? `${r.u.pages}쪽` : "—"}</td>
                  <td className={`${T.td} font-mono text-ui text-muted-2`}>{r.u.evals.length}개</td>
                  <td className={`${T.td} font-mono text-ui text-muted-2`} title={`범위에 이 지표가 든 지표 지정 파일 ${r.files}개 (평가구분 공통 ${common}개는 따로)`}>
                    {r.files}개
                  </td>
                  <td className={`${T.td} font-mono text-ui`}>
                    <Suspense fallback={<span className="text-muted-2">…</span>}>
                      <SizeCell kind={kind} unitId={r.u.id} />
                    </Suspense>
                  </td>
                  <td className={`${T.td} font-mono text-ui`}>
                    <Link prefetch={false} href={matchBase(r.u.id)} scroll={false} title="눌러서 과제 매칭 열기" className="text-link no-underline hover:underline">
                      {r.matched}건
                    </Link>
                  </td>
                  <td className={T.td}>
                    {/* 초안이 있으면 지표별 어림/배정쪽 + 【확인】 N(초안 읽기라 늦게), 구성안·없음은 상태 표지 */}
                    <Suspense fallback={<Tag tone={STATE_TONE[r.state]}>{DRAFT_STATE_LABEL[r.state]}</Tag>}>
                      <DraftCell kind={kind} unitId={r.u.id} state={r.state} tag={<Tag tone={STATE_TONE[r.state]}>{DRAFT_STATE_LABEL[r.state]}</Tag>} />
                    </Suspense>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-sm text-muted">
                    {EVAL_YEAR}년에 쓰는 지표가 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </Screen>
  );
}
