import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Facts } from "../../../../components/evals/facts";
import { FileArea } from "../../../../components/evals/file-area";
import { GuideView } from "../../../../components/evals/guide-view";
import { KindFactsForm, KindGuideForm, KindPageFormatForm, UnitGuideForm } from "../../../../components/evals/settings-forms";
import { Empty, PageHeader, Panel, Screen, Tag, Toolbar } from "../../../../components/ui/kit";
import { requireUser } from "../../../../lib/auth/dal.ts";
import { requireEvalManager, requireEvalReader } from "../../../../lib/evals/access.ts";
import { KIND_GUIDE, UNIT_GUIDE } from "../../../../lib/evals/guide-view.ts";
import { guideHash } from "../../../../lib/evals/guide.ts";
import { EVAL_KINDS, EVAL_YEAR, isEvalKind } from "../../../../lib/evals/kinds.ts";
import { GUIDE_MAX, PAGES_MAX, TITLE_MAX, kindFactInputs, loadKindSettings, loadUnitSettings, pageFormatInputs } from "../../../../lib/evals/settings.ts";
import { getView, visibleEvalKinds } from "../../../../lib/tracks/current.ts";
import { fmtDateTime } from "../../../../lib/format.ts";
import { fileAreaUnitOf } from "../[unit]/derive.ts";
import { loadEvalMaterialItems } from "./data.ts";
import { legacySettingsTarget } from "./legacy.ts";

export const metadata: Metadata = { title: "평가구분 설정 · 경평AI비서" };

const LIMITS = { pagesMax: PAGES_MAX, guideMax: GUIDE_MAX, titleMax: TITLE_MAX };

/**
 * 평가구분 설정 — 평가구분 공통만(공통 지침·지표 작성 지침 목록·판형·공통·여러 지표 자료 파일·실적 기간 등 원문 칸 — 평가담당·관리자는 판형·원문 칸도 여기서 고침). 지표 하나의 일(지표 설정·과제 매칭)은
 * 지표 초안 작업대(/evals/<지표>)의 옆 창, 지표 목록은 /evals 하나(2026-11-26). 옛 탭 주소는 legacySettingsTarget이 새 자리로 넘김
 */
export default async function EvalSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser("/evals/settings");
  const moved = legacySettingsTarget(await searchParams);
  if (moved) redirect(moved);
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
  const [units, kindView, materials] = await Promise.all([loadUnitSettings(kind), loadKindSettings(kind), loadEvalMaterialItems(kind)]);

  return (
    <Screen header={<PageHeader title={`${kind} 설정`} />}>
      {!canManage && (
        <Toolbar>
          <Tag title="평가담당·관리자만 고칠 수 있습니다">보기 전용</Tag>
        </Toolbar>
      )}

      {kindView ? (
        <div className="flex min-w-0 flex-col gap-3">
          <Panel title={KIND_GUIDE.label} aside={kindView.updatedAt && kindView.editedByScreen ? `화면에서 고침 ${fmtDateTime(kindView.updatedAt)}` : undefined}>
            {canManage ? (
              <KindGuideForm version={`${kindView.kind}:${kindView.updatedAt}`} base={guideHash(kindView.guide)} kind={kindView.kind} guide={kindView.guide} limits={LIMITS} />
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
                      <UnitGuideForm version={`${u.id}:${u.updatedAt}`} base={guideHash(u.guide)} unitId={u.id} label={u.name} guide={u.guide} limits={LIMITS} />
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
          <Panel title="판형·분량" aside={canManage ? "비운 칸은 값 없음 — 다 비우면 지금 판면 그대로" : undefined}>
            {canManage ? (
              <>
                {kindView.pageFormatBroken && <p className="px-5 pt-4 text-sm text-error max-md:px-4">판형 값의 모양이 틀려 빈 칸으로 보입니다. 다시 적어 저장하면 바로잡힙니다.</p>}
                <KindPageFormatForm version={`pf:${kindView.kind}:${kindView.updatedAt}`} kind={kindView.kind} groups={pageFormatInputs(kindView.pageFormat)} />
              </>
            ) : (
            <div className="p-5 max-md:p-4">
              {kindView.pageFormatBroken ? (
                <p className="text-sm text-error">판형 값의 모양이 틀립니다. 평가담당·관리자가 이 화면에서 다시 적으면 바로잡힙니다.</p>
              ) : kindView.pageRows.length ? (
                <Facts rows={[...kindView.pageRows, { label: "출처", value: kindView.source }, { label: "확인", value: kindView.asOf }].filter((r) => r.value)} />
              ) : (
                <p className="text-sm text-muted">판형 값이 없습니다(지금 판면 그대로 씀).</p>
              )}
            </div>
            )}
          </Panel>
          <Panel title="공통·여러 지표 자료 파일" aside="공통은 모든 지표에, 지표 지정은 고른 지표에만 쓰입니다">
            <div className="p-5 max-md:p-4">
              <FileArea kind={kind} unit={null} units={units.map(fileAreaUnitOf)} items={materials.items} canEdit={canManage} />
            </div>
          </Panel>
          <Panel title="실적 기간·기한 등" aside={canManage ? "원문과 날짜·값을 함께 고침" : "원문"}>
            {canManage ? (
              <KindFactsForm version={`facts:${kindView.kind}:${kindView.updatedAt}`} kind={kindView.kind} groups={kindFactInputs(kindView.fields)} />
            ) : (
              <div className="p-5 max-md:p-4">{kindView.facts.length ? <Facts rows={kindView.facts} /> : <p className="text-sm text-muted">적재된 값이 없습니다.</p>}</div>
            )}
          </Panel>
        </div>
      ) : (
        <Empty title="평가구분 설정이 없습니다">지표를 적재하면 생깁니다(evals:load).</Empty>
      )}
    </Screen>
  );
}
