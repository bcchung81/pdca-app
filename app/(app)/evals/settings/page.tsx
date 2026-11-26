import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { FileArea } from "../../../../components/evals/file-area";
import { GuideView } from "../../../../components/evals/guide-view";
import { MatchTable, type MatchRowView } from "../../../../components/evals/match-table";
import { KindGuideForm, UnitGuideForm, UnitSettingsForm } from "../../../../components/evals/settings-forms";
import { SizeMeter } from "../../../../components/evals/size-meter";
import { SlotList } from "../../../../components/evals/slot-list";
import type { EvalMaterialItem } from "../../../../components/evals/file-row";
import { CardSplit } from "../../../../components/workspace/card-split";
import { Empty, LinkTabs, PageHeader, Panel, Peek, Screen, T, Tag, Toolbar } from "../../../../components/ui/kit";
import { requireUser } from "../../../../lib/auth/dal.ts";
import { requireEvalManager, requireEvalReader } from "../../../../lib/evals/access.ts";
import { KIND_GUIDE, UNIT_GUIDE } from "../../../../lib/evals/guide-view.ts";
import { EVAL_KINDS, EVAL_YEAR, isEvalKind } from "../../../../lib/evals/kinds.ts";
import { GUIDE_MAX, PAGES_MAX, TITLE_MAX, type UnitSettingsView, loadKindSettings, loadUnitSettings } from "../../../../lib/evals/settings.ts";
import { getView, visibleEvalKinds } from "../../../../lib/tracks/current.ts";
import { materialSizes } from "../../../../lib/evals/files.ts";
import { currentPeriod } from "../../../../lib/cards/view.ts";
import { fmtDateTime, monthLabel } from "../../../../lib/format.ts";
import { safeReturn } from "../../../../lib/nav/return-to.ts";
import { ledgerInfo, loadCardView, loadEvalMaterialItems, loadLedgers, loadStoredMatches, searchCardsOf } from "./data.ts";
import { buildSlots, confirmedCardIds, matchCardHref, materialMeter } from "./match-model.ts";
import { recommendFor } from "./match-recs.ts";

export const metadata: Metadata = { title: "평가구분 설정 · 경평AI비서" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const LIMITS = { pagesMax: PAGES_MAX, guideMax: GUIDE_MAX, titleMax: TITLE_MAX };
/** 과제원장을 펼친 매칭 옆 창의 오른쪽(매칭 목록) 기본 폭 — 1512px에서 카드 쪽이 0.6~1.1배 안에 들게. 휴대폰 폭은 매칭 목록만(과제원장 숨김) */
const MATCH_PANE = "w-[clamp(520px,46vw,760px)] shrink-0 max-md:w-full";

/** 라벨 · 값 줄(읽기 전용) */
function Facts({ rows }: { rows: Array<{ label: string; value: ReactNode }> }) {
  return (
    <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm max-md:grid-cols-1 max-md:gap-y-0.5">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-xs font-medium text-muted max-md:mt-2">{r.label}</dt>
          <dd className="min-w-0 break-keep whitespace-pre-wrap text-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function UnitPeek({ unit, kindName, canManage, closeHref, materials }: { unit: UnitSettingsView; kindName: string; canManage: boolean; closeHref: string; materials: EvalMaterialItem[] }) {
  const project = unit.itemMode === "project";
  return (
    <Peek label="지표 설정" title={unit.name} eyebrow={`${kindName} · ${unit.officialNo ?? unit.id}`} closeHref={closeHref} width={760}>
      <div className="flex flex-col gap-5 p-6 max-md:p-4">
        <Facts
          rows={[
            { label: "지표정의", value: unit.definition || "—" },
            { label: "평가방법", value: unit.method || "—" },
            { label: "배점", value: unit.scoreRaw || "—" },
            { label: "쪽 근거", value: [unit.pagesBasis, unit.pagesAssigned !== null ? `할당 ${unit.pagesAssigned}쪽` : ""].filter(Boolean).join(" · ") || "—" },
          ]}
        />
        {canManage ? (
          <UnitSettingsForm
            key={`${unit.id}:${unit.updatedAt}`}
            unitId={unit.id}
            pages={unit.pages}
            guide={unit.guide}
            items={project ? unit.evals.map((e) => ({ no: e.no, label: e.title, title: unit.itemNotes[String(e.no)]?.title ?? "" })) : null}
            limits={LIMITS}
          />
        ) : (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <Facts rows={[{ label: "쪽수", value: unit.pages !== null ? `${unit.pages}쪽` : "—" }]} />
            <h3 className="text-xs font-semibold text-muted">{UNIT_GUIDE.label}</h3>
            <GuideView help={UNIT_GUIDE.help} text={unit.guide} />
            <p className="text-xs text-muted">이 평가구분의 설정은 평가담당·관리자만 고칩니다(성과관리팀은 보기만).</p>
          </div>
        )}
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="text-xs font-semibold text-muted">자료 파일 (이 지표 + 평가구분 공통)</h3>
          <FileArea
            kind={kindName}
            unit={{
              id: unit.id,
              name: unit.name,
              itemMode: unit.itemMode,
              evalNos: unit.evals.map((e) => ({ no: e.no, label: `평가내용 ${e.no} · ${unit.itemNotes[String(e.no)]?.title || e.title}` })),
            }}
            items={materials}
            canEdit={canManage}
          />
        </div>
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="text-xs font-semibold text-muted">평가내용 {unit.evals.length}개</h3>
          <ol className="flex flex-col gap-3">
            {unit.evals.map((e) => (
              <li key={e.no} className="flex min-w-0 flex-col gap-1 text-sm">
                <span className="break-keep text-ink">
                  <span className="mr-1.5 font-mono text-xs text-muted-2">{e.no}</span>
                  {e.title}
                  {e.pages !== null && <span className="ml-1.5 font-mono text-xs text-muted">{e.pages}쪽</span>}
                  {project && unit.itemNotes[String(e.no)]?.title && <span className="ml-1.5 text-xs text-link">사업: {unit.itemNotes[String(e.no)].title}</span>}
                </span>
                {e.points.length > 0 && (
                  <ul className="ml-4 list-disc text-xs leading-5 break-keep text-muted-2">
                    {e.points.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Peek>
  );
}

export default async function EvalSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser("/evals/settings");
  const [view, visible] = await Promise.all([getView(), visibleEvalKinds()]);
  const kind = isEvalKind(view) ? view : EVAL_KINDS.find((k) => visible.has(k));
  if (!kind) {
    return (
      <Screen header={<PageHeader title="평가구분 설정" />}>
        <Empty title="볼 수 있는 평가구분이 없습니다">지표를 적재한 평가구분만 보입니다. 평가담당·성과관리팀·관리자만 볼 수 있습니다.</Empty>
      </Screen>
    );
  }
  if (!(await requireEvalReader(kind))) {
    return (
      <Screen header={<PageHeader title={`${kind} 설정`} />}>
        <Empty title="볼 수 없는 평가구분입니다">이 평가구분은 평가담당·성과관리팀·관리자만 볼 수 있습니다.</Empty>
      </Screen>
    );
  }
  const canManage = (await requireEvalManager(kind)) !== null;

  const sp = await searchParams;
  const tab = one(sp.tab) === "kind" ? "kind" : one(sp.tab) === "match" ? "match" : "unit";
  const [units, kindView, materials] = await Promise.all([loadUnitSettings(kind), loadKindSettings(kind), loadEvalMaterialItems(kind)]);
  const open = tab !== "kind" ? units.find((u) => u.id === one(sp.open)) : undefined;
  const base = "/evals/settings";

  // 과제 매칭 탭: 원장은 rpc로만 읽고(전문은 안 그림), 지표마다 재료 크기 어림과 슬롯별 후보를 만든다
  let matchRows: MatchRowView[] = [];
  let matchPeek: ReactNode = undefined;
  if (tab === "match") {
    const unitIds = units.map((u) => u.id);
    const [ledgers, stored] = await Promise.all([loadLedgers(), loadStoredMatches(unitIds)]);
    const cards = ledgerInfo(ledgers);
    const sizes = materialSizes(materials.sizeRows, unitIds);
    const meterOf = (id: string) => materialMeter(sizes[id], confirmedCardIds(stored[id] ?? []).reduce((n, cid) => n + (cards.get(cid)?.chars ?? 0), 0));
    matchRows = units.map((u) => ({
      id: u.id,
      officialNo: u.officialNo,
      name: u.name,
      project: u.itemMode === "project",
      confirmed: confirmedCardIds(stored[u.id] ?? []).filter((cid) => cards.has(cid)).length,
      auto: (stored[u.id] ?? []).filter((s) => s.status === "auto").length,
      meter: meterOf(u.id),
    }));
    if (open) {
      // 과제명을 누르면(card=<uid>) 옆 창을 나눠 왼쪽에 그 과제원장(원본 배치 그대로, 읽기 전용 — rpc eval_card_view, 보기 전용·AI 재료 아님)
      const view = one(sp.card) ? await loadCardView(one(sp.card)) : null;
      const slots = buildSlots(
        { itemMode: open.itemMode, evals: open.evals.map((e) => ({ no: e.no, title: e.title })), itemTitles: Object.fromEntries(Object.entries(open.itemNotes).map(([k, v]) => [k, v.title])) },
        stored[open.id] ?? [],
        recommendFor(open, ledgers),
        cards,
      );
      const body = (
        <div className="flex flex-col gap-5 p-6 max-md:p-4">
          <SizeMeter meter={meterOf(open.id)} />
          {!canManage && <p className="text-xs text-muted">이 평가구분의 매칭은 평가담당·관리자만 고칩니다(성과관리팀은 보기만).</p>}
          {ledgers.length === 0 && <p className="text-xs text-warn">과제 원장을 읽지 못했습니다(평가담당·성과관리팀만 읽을 수 있습니다).</p>}
          {one(sp.card) && !view && <p className="text-xs text-warn">과제원장을 열지 못했습니다(보관됐거나 없는 과제).</p>}
          <SlotList unitId={open.id} slots={slots} searchable={canManage ? searchCardsOf(ledgers) : []} project={open.itemMode === "project"} canEdit={canManage} settingsHref={`${base}?tab=unit&open=${encodeURIComponent(open.id)}`} openUid={view?.uid ?? null} />
        </div>
      );
      matchPeek = (
        <Peek label="과제 매칭" title={open.name} eyebrow={`${kind} · ${open.officialNo ?? open.id}`} closeHref={`${base}?tab=match`} width={view ? 1720 : 760} fill={Boolean(view)}>
          {view ? (
            <CardSplit
              card={{ uid: view.uid, data: view.data, imageUrls: view.imageUrls, layout: view.layout }}
              defaultPeriod={monthLabel(currentPeriod())}
              storageKey="eval-match-pane-w"
              paneClass={MATCH_PANE}
              cardLabel="과제원장"
              paneLabel="과제 매칭 목록"
              resizerLabel="매칭 목록 폭 조절"
              cardClass="max-md:hidden"
              strip={
                <div className="flex shrink-0 items-center gap-2 border-b border-line px-6 py-2.5 text-xs text-muted-2 max-md:px-4">
                  <span className="shrink-0">과제원장</span>
                  <span className="min-w-0 truncate font-medium text-ink" title={[view.taskNo, view.title, view.team].filter(Boolean).join(" · ")}>
                    {view.taskNo} {view.title}
                  </span>
                  <Tag title="원본 배치 그대로 보기만 합니다 — 지표 초안의 재료는 확정한 과제의 원장 글(JSON)뿐입니다">보기 전용</Tag>
                  <Link href={matchCardHref(open.id, null)} scroll={false} className="ml-auto shrink-0 text-xs font-medium text-link no-underline hover:underline">
                    과제원장 닫기
                  </Link>
                </div>
              }
            >
              {body}
            </CardSplit>
          ) : (
            body
          )}
        </Peek>
      );
    }
  }

  return (
    <Screen
      peek={tab === "unit" && open ? <UnitPeek unit={open} kindName={kind} canManage={canManage} closeHref={safeReturn(sp.from) ?? `${base}?tab=unit`} materials={materials.items} /> : tab === "match" ? matchPeek : undefined}
      header={<PageHeader title={`${kind} 설정`} />}
    >
      <Toolbar>
        <LinkTabs
          label="설정"
          tabs={[
            { href: `${base}?tab=unit`, label: "지표", n: units.length, on: tab === "unit" },
            { href: `${base}?tab=kind`, label: "평가구분", on: tab === "kind" },
            { href: `${base}?tab=match`, label: "과제 매칭", on: tab === "match" },
          ]}
        />
        {!canManage && <Tag title="평가담당·관리자만 고칠 수 있습니다">보기 전용</Tag>}
      </Toolbar>

      {tab === "match" ? (
        <MatchTable rows={matchRows} openId={open?.id} base={base} />
      ) : tab === "unit" ? (
        <section aria-label="지표 목록" className={T.wrap}>
          <div className="overflow-x-auto">
            <table className={`${T.table} min-w-[820px]`}>
              <colgroup>
                <col className="w-[72px]" />
                <col />
                <col className="w-[84px]" />
                <col className="w-[84px]" />
                <col className="w-[96px]" />
                <col className="w-[110px]" />
                <col className="w-[72px]" />
              </colgroup>
              <thead>
                <tr className={T.headRow}>
                  {["번호", "지표", "종류", "평가내용", "쪽수", "쪽 근거", "지침"].map((h, i) => (
                    <th key={h} scope="col" className={`${T.th} ${i === 0 ? T.stickTh : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {units.map((u) => (
                  <tr key={u.id} className={u.id === open?.id ? T.rowOn : T.row}>
                    <td className={`${T.td} font-mono text-xs text-muted-2 ${T.stickTd}`}>{u.officialNo ?? u.id}</td>
                    <td className={T.td}>
                      <Link href={`${base}?tab=unit&open=${encodeURIComponent(u.id)}`} scroll={false} title="눌러서 열기" className="flex min-w-0 items-center gap-1.5 no-underline hover:underline">
                        <span className="truncate font-semibold text-navy">{u.name}</span>
                        {u.itemMode === "project" && <Tag title="평가내용 하나가 사업 한 건">평가내용=사업</Tag>}
                        {u.planSubject && <Tag title="계획서 자체가 평가 대상">계획 평가</Tag>}
                        {u.editedByScreen && <Tag title="화면에서 고친 값이 있습니다(다시 적재해도 덮지 않음)">고침</Tag>}
                      </Link>
                    </td>
                    <td className={`${T.td} text-muted-2`}>{u.type || "—"}</td>
                    <td className={`${T.td} font-mono text-ui text-muted-2`}>{u.evals.length}개</td>
                    <td className={`${T.td} font-mono text-ui text-muted-2`} title={u.pagesAssigned !== null ? `할당 ${u.pagesAssigned}쪽` : undefined}>
                      {u.pages !== null ? `${u.pages}쪽` : "—"}
                    </td>
                    <td className={`${T.td} truncate text-muted-2`}>{u.pagesBasis || "—"}</td>
                    <td className={T.td}>{u.guide ? <Tag tone="link">있음</Tag> : <span className="text-muted">—</span>}</td>
                  </tr>
                ))}
                {units.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-sm text-muted">
                      {EVAL_YEAR}년에 쓰는 지표가 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : kindView ? (
        <div className="flex min-w-0 flex-col gap-3">
          <Panel title={KIND_GUIDE.label} aside={kindView.updatedAt && kindView.editedByScreen ? `화면에서 고침 ${fmtDateTime(kindView.updatedAt)}` : undefined}>
            {canManage ? (
              <KindGuideForm key={`${kindView.kind}:${kindView.updatedAt}`} kind={kindView.kind} guide={kindView.guide} limits={LIMITS} />
            ) : (
              <div className="p-5 max-md:p-4">
                <GuideView help={KIND_GUIDE.help} text={kindView.guide} />
              </div>
            )}
          </Panel>
          <Panel title={UNIT_GUIDE.label} aside={`지표 ${units.length}개 · 지표마다 따로 적용`}>
            <div className="flex flex-col">
              <p className="px-5 pt-4 pb-2 text-xs leading-5 break-keep text-muted max-md:px-4">
                지표 하나의 보고서를 쓰는 주 작성 지시입니다. 위 공통 지침은 여기에 없는 것만 채웁니다. 줄을 누르면 펼쳐 바로 고칩니다.
                {!canManage && " 평가담당·관리자만 고칩니다(성과관리팀은 보기만)."}
              </p>
              {units.length === 0 ? (
                <p className="px-5 pb-4 text-sm text-muted max-md:px-4">{EVAL_YEAR}년에 쓰는 지표가 없습니다.</p>
              ) : (
                units.map((u) => (
                  <details key={u.id} className="group border-t border-line">
                    <summary className="flex min-w-0 cursor-pointer items-center gap-2 px-5 py-2.5 text-sm hover:bg-paper max-md:px-4">
                      <span aria-hidden className="shrink-0 text-xs text-muted group-open:rotate-90">▸</span>
                      <span className="w-10 shrink-0 font-mono text-xs text-muted-2">{u.officialNo ?? u.id}</span>
                      <span className="min-w-0 grow truncate font-medium text-ink" title={u.name}>
                        {u.name}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-muted max-md:flex-col max-md:items-end max-md:gap-0">
                        <span className="font-mono">{u.guide ? `${u.guide.length.toLocaleString("ko-KR")}자` : "없음"}</span>
                        {u.editedByScreen && u.updatedAt && <span className="max-md:hidden">화면에서 고침 {fmtDateTime(u.updatedAt)}</span>}
                      </span>
                    </summary>
                    {canManage ? (
                      <UnitGuideForm key={`${u.id}:${u.updatedAt}`} unitId={u.id} label={u.name} guide={u.guide} limits={LIMITS} />
                    ) : (
                      <div className="px-5 pb-4 max-md:px-4">
                        <GuideView help={UNIT_GUIDE.help} text={u.guide} />
                      </div>
                    )}
                  </details>
                ))
              )}
            </div>
          </Panel>
          <Panel title="판형·분량">
            <div className="p-5 max-md:p-4">
              {kindView.pageFormatBroken ? (
                <p className="text-sm text-error">판형 값의 모양이 틀립니다. 다시 적재해 주세요(화면에서는 고치지 않습니다).</p>
              ) : kindView.pageRows.length ? (
                <Facts rows={[...kindView.pageRows, { label: "출처", value: kindView.source }, { label: "확인", value: kindView.asOf }].filter((r) => r.value)} />
              ) : (
                <p className="text-sm text-muted">판형 값이 없습니다(지금 판면 그대로 씀).</p>
              )}
            </div>
          </Panel>
          <Panel title="공통 자료 파일" aside="이 평가구분의 모든 지표에 쓰입니다">
            <div className="p-5 max-md:p-4">
              <FileArea kind={kind} unit={null} items={materials.items} canEdit={canManage} />
            </div>
          </Panel>
          <Panel title="실적 기간·기한 등" aside="적재 원문">
            <div className="p-5 max-md:p-4">{kindView.facts.length ? <Facts rows={kindView.facts} /> : <p className="text-sm text-muted">적재된 값이 없습니다.</p>}</div>
          </Panel>
        </div>
      ) : (
        <Empty title="평가구분 설정이 없습니다">지표를 적재하면 생깁니다(evals:load).</Empty>
      )}
    </Screen>
  );
}
