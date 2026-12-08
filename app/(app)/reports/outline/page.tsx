import type { Metadata } from "next";
import Link from "next/link";
import { BuildOutlineButton, OutlineCell } from "../../../../components/reports/outline-controls";
import { Empty, NoAccess, PageHeader, Panel, Screen, T, Tag } from "../../../../components/ui/kit";
import { requireAtLeast } from "../../../../lib/auth/dal.ts";
import { currentPeriod } from "../../../../lib/cards/view.ts";
import { withReturn } from "../../../../lib/nav/return-to.ts";
import { PAGE_BUDGET, budgetState, halfPageTasks, ledgerGaps, outlineMemo, outlineName } from "../../../../lib/reports/outline.ts";
import { type MgEvalPages, type MgPageRef, buildMgOutline, evalNoOf, halfPage, mgBudgetState, mgCardPages, mgEvalShortfalls, orphanNote } from "../../../../lib/reports/mg-page-plan.ts";
import { loadMgPageRefs } from "../../../../lib/reports/mg-queries.ts";
import { MG_VOLUME, mgVolumeLabel } from "../../../../lib/reports/mg-volume.ts";
import { compareUnitId } from "../../../../lib/cards/view.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { DEFAULT_TRACK } from "../../../../lib/tracks/index.ts";
import { getCardTrack, getTrack } from "../../../../lib/tracks/current.ts";
import { CardTrackOnly } from "../../../../components/shell/track-gate";

export const metadata: Metadata = { title: "목차·쪽 배정 · 경평AI비서" };

/** report_outline select 한 행(card·team 조인은 객체로도 배열로도 옴) */
interface OutlineDbRow {
  card_id: string;
  eval_unit_id: string;
  section: string;
  subsection: string | null;
  sort: number;
  pages: number | string;
  included: boolean;
  card: OutlineCardJoin | OutlineCardJoin[] | null;
}
interface OutlineCardJoin {
  uid: string;
  task_no: string;
  title: string;
  team: { name: string } | Array<{ name: string }> | null;
}

const first = <X,>(v: X | X[] | null): X | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const STATE = { under: ["모자람", "warn"], ok: ["예산 안", "link"], over: ["넘침", "warnSolid"] } as const;
// 경영관리: 카드가 맡은 본문 예산(작성분량 − 본문 아닌 내용 장 — lib/reports/mg-page-plan.ts)과 비교
const MG_STATE = { under: ["예산보다 적음", "warn"], ok: ["예산 수준", "link"], over: ["예산보다 많음", "warn"] } as const;

/**
 * 성과관리팀 · 경평 초안 목차·쪽 배정(6월 셋업, 카드↔목차 연결) — 머리띠에서 고른 트랙. 주요사업: 평가내용2 = 대상사업 → 실행과제 → 과제, 사업마다 15±1쪽.
 * 경영관리: 지표마다 평가내용 → 과제, 지표 총량은 작성분량(규정 — mg-volume.ts, 2026-10-12), 평가내용·과제 몫은 2025 지표별 보고서 쪽 비율로 어림한 배정안(2026-10-10 사용자 결정)
 */
export default async function OutlinePage() {
  const me = await requireAtLeast("pmo", "/reports/outline");
  if (!me) return <NoAccess title="목차·쪽 배정" need="성과관리팀" />;
  if (!(await getCardTrack())) return <CardTrackOnly title="목차·쪽 배정" />;
  const track = await getTrack();
  const mg = track !== DEFAULT_TRACK.id;
  const year = Number(currentPeriod().slice(0, 4));
  const supabase = await createClient();
  const [{ data: rows }, { data: unitRows }, { count: cardCount }, refs] = await Promise.all([
    supabase.from("report_outline").select("card_id, eval_unit_id, section, subsection, sort, pages, included, unit:eval_units!inner(track), card:cards!inner(uid, task_no, title, team:teams(name))").eq("year", year).eq("unit.track", track).eq("card.status", "active").order("eval_unit_id").order("sort"),
    supabase.from("eval_units").select("id, name, card_group").eq("track", track).not("card_group", "is", null),
    supabase.from("cards").select("id, unit:eval_units!inner(track)", { count: "exact", head: true }).eq("status", "active").eq("unit.track", track),
    mg ? loadMgPageRefs(supabase) : Promise.resolve(new Map<string, MgPageRef>()),
  ]);
  const units = [...(unitRows ?? [])].sort((a, b) => compareUnitId(a.id, b.id));
  const list = (rows ?? []) as OutlineDbRow[];
  const missing = (cardCount ?? 0) - list.length;

  return (
    <Screen
      header={
        <PageHeader title="경평 초안">
          {list.length === 0 ? (
            <BuildOutlineButton year={year} refresh={false} label="카드로 목차 만들기" />
          ) : (
            <>
              {missing > 0 && <BuildOutlineButton year={year} refresh={false} label={`빠진 과제 ${missing}개 넣기`} />}
              <BuildOutlineButton year={year} refresh label="카드에 다시 맞추기(쪽 배정 유지)" />
            </>
          )}
        </PageHeader>
      }
    >
      {list.length === 0 ? (
        <Panel>
          <Empty title="아직 목차가 없습니다.">
            {mg ? "「카드로 목차 만들기」를 누르면 지표마다 평가내용 → 과제 순서로, '26 작성분량 연계표의 평가내용 쪽을 기본 카드 수로 나눈 배정안이 만들어집니다." : "「카드로 목차 만들기」를 누르면 대상사업 → 실행과제 → 과제 순서로 만들어집니다."}
          </Empty>
        </Panel>
      ) : (
        <>
          {mg && (
            <p className="text-ui text-muted">
              경영관리 지표 총 쪽수·평가내용별 쪽은 ’26 작성분량 연계표 값이고, 평가내용 쪽을 그 평가내용의 기본 카드 수로 똑같이 나눠 0.5쪽 단위로 맞춘 값이 기본 배정입니다(성과관리팀이 고침). 카드 ↔ 평가내용 대응은 추천 기본값이고, 경영관리 초안은 이 쪽수를 집필의 분량 목표로 알리고 벗어나면 경고합니다(자동으로 맞추지는 않음).
            </p>
          )}
          {units.map((u) => {
          const items = list.filter((r) => r.eval_unit_id === u.id);
          if (!items.length) return null;
          const sum = items.filter((r) => r.included).reduce((n, r) => n + Number(r.pages), 0);
          const ref = refs.get(u.id);
          // 경영관리: 카드가 대응하지 않는 평가내용(2025에 있던 자리 — 성과관리팀이 쓰는 부분)은 참고 줄로
          // 옮겨 온 카드(MG_REPORT_MOVES)만 맡은 평가내용의 남는 쪽(open)은 배정 없음 — 본문 예산에서 뺌
          const plan = mg && ref ? buildMgOutline(u.id, ref, items.map((r) => ({ id: r.card_id, taskNo: first(r.card)?.task_no ?? "" }))) : null;
          const orphan: MgEvalPages[] = plan?.orphan ?? [];
          const open = plan?.open ?? 0;
          const st = mg && ref ? mgBudgetState(sum, ref, orphan, open) : budgetState(sum);
          const sections = [...new Set(items.map((r) => r.section))];
          // 실행과제는 새 쪽에서 시작(2025 관행) — 배정 합이 X.5쪽이면 반쪽이 빔(주요사업만 — 경영관리 절은 쪽당 2~3개)
          const halves = mg ? [] : halfPageTasks(items);
          // 주요사업: 원장 목차 쪽 수(대상사업·실행과제 글 끝 「[Np]」)와 배정 합이 다른 단(2026-12-02) — 패널 머리는 실행과제만 셈
          const gaps = mg ? [] : ledgerGaps(items);
          const taskGaps = gaps.filter((g) => g.subsection !== null);
          // 경영관리: 평가내용별 배정(둘 이상 걸친 카드는 평가내용 예산 비율 몫 — 2026-12-02)과 예산
          const evalAssign = mg && ref ? mgEvalShortfalls(ref, items.map((r) => ({ taskNo: first(r.card)?.task_no ?? "", pages: Number(r.pages), included: r.included }))) : [];
          const shorts = evalAssign.filter((e) => e.short);
          return (
            <Panel
              key={u.id}
              title={mg ? u.name : `${u.card_group} · ${u.name}`}
              aside={
                <>
                  {mg ? (
                    <span
                      className="font-mono text-ui text-navy"
                      title={
                        ref
                          ? `${MG_VOLUME[u.id] ? `작성분량 ${mgVolumeLabel(MG_VOLUME[u.id])} − 내용 장(지표관리 방향·지적사항 조치실적·성과분석 및 환류) ${ref.content}쪽 → ` : ""}평가내용 합 ${ref.body}쪽('26 작성분량 연계표 · 2025 ${ref.body2025 ?? ref.body}쪽)${orphan.length ? ` · 카드 없는 평가내용 ${orphan.map((e) => e.no).join("·")}` : ""}${open ? ` · 배정 없는 쪽 ${open}` : ""}${orphan.length || open ? ` 빼면 ${mgCardPages(ref, orphan, open)}쪽` : ""}`
                          : "2025 보고서 쪽 정보 없음"
                      }
                    >
                      {sum}쪽 / {ref?.volume !== undefined ? `작성분량 ${ref.volume}쪽(본문 예산 ${mgCardPages(ref, orphan, open)}쪽)` : `2025 ${ref ? mgCardPages(ref, orphan, open) : "—"}쪽`}
                    </span>
                  ) : (
                    <span className="font-mono text-ui text-navy">
                      {sum}쪽 / {PAGE_BUDGET.target}±{PAGE_BUDGET.tolerance}쪽
                    </span>
                  )}
                  {mg ? ref && <Tag tone={MG_STATE[st][1]}>{MG_STATE[st][0]}</Tag> : <Tag tone={STATE[st][1]}>{STATE[st][0]}</Tag>}
                  {halves.length > 0 && (
                    <Tag tone="warn" title={`실행과제는 새 쪽에서 시작합니다(2025 최종본 관행) — 배정 합이 반쪽으로 끝나면 그 쪽 반이 비어 조판 쪽 수가 늘어납니다: ${halves.map((h) => `${outlineName(h.subsection || h.section)} ${h.sum}쪽`).join(" · ")}`}>
                      실행과제 {halves.length}곳 반쪽 빔
                    </Tag>
                  )}
                  {taskGaps.length > 0 && (
                    <Tag tone="warn" title={`원장 목차의 실행과제 쪽 수와 배정 합이 다름: ${taskGaps.map((g) => `${outlineName(g.subsection ?? "")} 원장 ${g.ledger}쪽 / 배정 ${g.sum}쪽`).join(" · ")}`}>
                      원장과 다른 실행과제 {taskGaps.length}곳
                    </Tag>
                  )}
                  {shorts.length > 0 && (
                    <Tag tone="warn" title={`평가내용 예산보다 배정이 1쪽 넘게 적음(둘 이상 걸친 카드는 평가내용 예산 비율 몫만 셈): ${shorts.map((e) => `평가내용 ${e.no} 배정 ${e.assigned}쪽 / 예산 ${e.budget}쪽`).join(" · ")}`}>
                      평가내용 {shorts.length}곳 예산보다 적음
                    </Tag>
                  )}
                </>
              }
            >
              <div className="overflow-x-auto">
                <table className={`${T.table} min-w-[820px]`}>
                  <colgroup>
                    <col className="w-[72px]" />
                    <col />
                    <col className="w-[150px]" />
                    <col className="w-[190px]" />
                  </colgroup>
                  <thead>
                    <tr className={T.headRow}>
                      {["번호", "과제(소항목)", "부서", "쪽 배정"].map((h) => (
                        <th key={h} scope="col" className={T.th}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  {sections.map((sec, si) => {
                    const inSec = items.filter((r) => r.section === sec);
                    const subs = [...new Set(inSec.map((r) => r.subsection ?? ""))];
                    const secSum = inSec.filter((r) => r.included).reduce((n, r) => n + Number(r.pages), 0);
                    const evalRef = mg ? ref?.evals.find((e) => e.no === evalNoOf(sec)) : undefined;
                    const assign = evalRef ? evalAssign.find((e) => e.no === evalRef.no) : undefined;
                    const secLedger = mg ? null : outlineMemo(sec).pages;
                    const secGap = gaps.find((g) => g.section === sec && g.subsection === null);
                    return (
                      <tbody key={sec}>
                        <tr className="h-9 bg-desk/60">
                          <th colSpan={3} scope="rowgroup" className="min-w-0 truncate border-b border-line px-3 text-left text-xs font-bold text-navy" title={sec}>
                            {mg ? sec : `대상사업 ${si + 1}. ${outlineName(sec)}`}
                          </th>
                          <td className="border-b border-line px-3 font-mono text-xs text-muted-2">
                            {assign ? (
                              <span title={`이 평가내용을 맡은 카드(${assign.cards.join("·")})의 쪽 배정 합 — 평가내용 둘 이상에 걸친 카드는 그 카드 쪽을 맡은 평가내용 예산 비율로 나눈 몫만(목차에서 뺀 과제는 안 셈)`}>{assign.assigned}쪽</span>
                            ) : (
                              <>{secSum}쪽</>
                            )}
                            {secLedger !== null && <span title="원장 목차의 대상사업 쪽 수"> · 원장 {secLedger}쪽</span>}
                            {secGap && (
                              <>
                                {" "}
                                <Tag tone="warn" title={`원장 ${secGap.ledger}쪽 vs 배정 ${secGap.sum}쪽`}>
                                  원장과 다름
                                </Tag>
                              </>
                            )}
                            {evalRef && (
                              <span title={`이 평가내용 쪽('26 작성분량 연계표)${evalRef.pages2025 !== undefined ? ` — 2025 보고서 ${halfPage(evalRef.pages2025)}쪽` : ""}`}> · 예산 {halfPage(evalRef.pages)}쪽</span>
                            )}
                          </td>
                        </tr>
                        {subs.map((sub) => (
                          <SubRows key={sub || "-"} sub={sub} rows={inSec.filter((r) => (r.subsection ?? "") === sub)} year={year} half={halves.some((h) => h.section === sec && h.subsection === sub)} maxPages={mg ? 10 : 3} gap={gaps.find((g) => g.section === sec && g.subsection === sub)} />
                        ))}
                      </tbody>
                    );
                  })}
                  {orphan.length > 0 && (
                    <tbody>
                      {orphan.map((e) => (
                        <tr key={e.no} className="h-9 opacity-70">
                          <th colSpan={3} scope="row" className="min-w-0 truncate border-b border-line px-3 text-left text-xs font-semibold text-muted-2" title={`평가내용 ${e.no}. ${e.title} — 대응하는 카드가 없음(카드 ↔ 평가내용 대응은 구성안에서 고름)`}>
                            평가내용 {e.no}. {e.title} — {orphanNote(e) || "대응 카드 없음"}
                          </th>
                          <td className="border-b border-line px-3 font-mono text-xs text-muted-2" title={`이 평가내용 쪽('26 작성분량 연계표)${e.pages2025 !== undefined ? ` — 2025 보고서 ${halfPage(e.pages2025)}쪽` : ""}`}>예산 {halfPage(e.pages)}쪽</td>
                        </tr>
                      ))}
                    </tbody>
                  )}
                </table>
              </div>
            </Panel>
          );
          })}
        </>
      )}
      {list.length > 0 && (
        <p className="text-ui text-muted">
          <Link href="/reports" className={`${T.btn} w-fit`}>보고서 현황으로</Link>
        </p>
      )}
    </Screen>
  );
}

function SubRows({ sub, rows, year, half, maxPages, gap }: { sub: string; rows: OutlineDbRow[]; year: number; half: boolean; maxPages: number; gap?: { ledger: number; sum: number } }) {
  const subSum = rows.filter((r) => r.included).reduce((n, r) => n + Number(r.pages), 0);
  // 실행과제 글 끝 원장 메모(「(N개)」·「[Np]」)는 떼어 보이고 원장 쪽은 따로(2026-12-02) — 메모가 없으면 글 그대로
  const memo = outlineMemo(sub);
  return (
    <>
      {sub && (
        <tr className="h-8">
          <td colSpan={3} className="min-w-0 truncate border-b border-row-line px-3 pl-6 text-xs font-semibold text-muted-2" title={sub}>
            {memo.name}
          </td>
          <td className="border-b border-row-line px-3 font-mono text-xs text-muted-2">
            {subSum}쪽{memo.pages !== null && <span title="원장 목차의 실행과제 쪽 수"> · 원장 {memo.pages}쪽</span>}{" "}
            {gap && (
              <Tag tone="warn" title={`원장 ${gap.ledger}쪽 vs 배정 ${gap.sum}쪽`}>
                원장과 다름
              </Tag>
            )}{" "}
            {half && (
              <Tag tone="warn" title="실행과제는 새 쪽에서 시작 — 배정 합이 반쪽으로 끝나면 그 쪽 반이 빔. 이 실행과제 안에서 0.5쪽을 더하거나 빼 정수 쪽으로 맞춥니다">
                반쪽 빔
              </Tag>
            )}
          </td>
        </tr>
      )}
      {rows.map((r) => {
        const c = first(r.card);
        return (
          <tr key={r.card_id} className={`${T.row} ${r.included ? "" : "opacity-60"}`}>
            <td className={`${T.td} pl-6 font-mono text-ui text-navy`}>{c?.task_no}</td>
            <td className={`${T.td} truncate`}>
              <Link prefetch={false} href={withReturn(`/cards/${c?.uid}`, "/reports/outline")} className="font-semibold text-navy no-underline hover:underline" title={c?.title}>
                {c?.title}
              </Link>
            </td>
            <td className={`${T.td} truncate text-muted-2`}>{first(c?.team)?.name ?? "—"}</td>
            <td className={T.td}>
              <OutlineCell cardId={r.card_id} year={year} pages={Number(r.pages)} included={r.included} title={c?.title ?? r.card_id} max={maxPages} />
            </td>
          </tr>
        );
      })}
    </>
  );
}
