import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GuideView } from "../../../../components/evals/guide-view";
import { MatchPeek } from "../../../../components/evals/match-peek";
import { UnitGuideForm } from "../../../../components/evals/settings-forms";
import { UnitConfirm } from "../../../../components/evals/unit-confirm";
import { UnitPeek } from "../../../../components/evals/unit-peek";
import { UnitSide } from "../../../../components/evals/unit-side";
import { DraftWorkspace } from "../../../../components/reports/draft-workspace";
import { ReportFontNotice } from "../../../../components/reports/report-font-status";
import { Empty, PageHeader, Peek, Screen, Tag } from "../../../../components/ui/kit";
import { requireUser } from "../../../../lib/auth/dal.ts";
import { requireEvalManager, requireEvalReader } from "../../../../lib/evals/access.ts";
import { UNIT_GUIDE } from "../../../../lib/evals/guide-view.ts";
import { EVAL_YEAR, evalKindOfUnit, isEvalUnitId } from "../../../../lib/evals/kinds.ts";
import { loadEvalMaterialItems, loadStoredMatches } from "../settings/data.ts";
import { ledgerChars, materialMeter } from "../settings/match-model.ts";
import { materialSizes } from "../../../../lib/evals/files.ts";
import { confirmedLedgers, evCardJson, missingLedgers } from "../../../../lib/evals/unit-card.ts";
import { GUIDE_MAX, PAGES_MAX, TITLE_MAX, loadKindSettings, loadUnitSettings } from "../../../../lib/evals/settings.ts";
import { unitKey } from "../../../../lib/evals/subject.ts";
import { returnTarget, safeReturn, withReturn } from "../../../../lib/nav/return-to.ts";
import { blockShapeCode, shapeMenu, shapeRules } from "../../../../lib/reports/block-shape.ts";
import { planMatch, readComposition } from "../../../../lib/reports/composition.ts";
import { readDraftSpec, recountFailed } from "../../../../lib/reports/draft-recount.ts";
import { recountUnitStored } from "../../../../lib/reports/draft-recount-queries.ts";
import { LENS_LABEL } from "../../../../lib/reports/lens.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { checkNeedsOf, outlineDataOf, threadOf } from "../../reports/cards/[uid]/derive.ts";
import { ReportCardPreview } from "../../reports/cards/[uid]/report-card-preview";
import { ReportToolbar } from "../../reports/cards/[uid]/report-card-toolbar";
import { CONFIRMED_NOTE, sourceFilesOfUnit, unitMenuOf, unitPeekHrefs, unitPeekOf, unitUiState, usedOfUnit, volumeLine } from "./derive.ts";
import { loadUnitChanges } from "../prepare-unit.ts";
import { loadMatchedLedgers, loadSentChars, loadUnitDraft, loadUnitEdits, loadUnitBuild, loadUnitLens } from "./load.ts";

export const metadata: Metadata = { title: "지표 초안 · 경평AI비서" };
// 구성안·집필·고치기 AI 요청이 이 라우트의 서버 액션으로 돌므로 카드 초안 화면과 같은 한도(Vercel Pro 최대 800초)
export const maxDuration = 800;

/**
 * 평가구분 지표 초안(기관장평가·동반성장). 왼쪽 재료 열(확정 매칭 과제·재료 크기·자료 파일) + 가운데 보고서 미리보기 + 오른쪽 「AI 초안」 대화는
 * 카드 초안 작업 공간(components/reports/draft-workspace.tsx)을 그대로 쓰고 주체 열쇠만 `unit:<지표 id>`로 넘깁니다(lib/evals/subject.ts — 서버 액션이 지표 갈래로 처리).
 * 게이트: 보기 requireEvalReader(평가담당·성과관리팀·관리자), 쓰기 도구는 평가담당·관리자이고 확정 전일 때만(unitUiState — 서버 액션이 다시 막음).
 * 옆 창 셋은 같은 화면 위에 겹침(한 번에 하나 — unitPeekOf, 주소 unitPeekHrefs): 지표 작성 지침(?guide=1 — 평가담당·관리자는 바로 고침),
 * 지표 설정(?unit=1 — 쪽수·사업명·평가 기준), 과제 매칭(?match=1[&card=<uid>] — 열 때만 원장을 읽음). 화면을 떠나지 않아 적던 요청·고른 근거가 남음.
 * 지표에 없는 기능(카드 보기·보고서·사업 조판·주요사업 초안 참고·전년 절·부서 화면 보기)의 단추는 그리지 않음.
 */
export default async function EvalUnitPage({ params, searchParams }: { params: Promise<{ unit: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { unit: unitId } = await params;
  const sp = await searchParams;
  if (!isEvalUnitId(unitId)) notFound();
  const kind = evalKindOfUnit(unitId);
  if (!kind) notFound();
  const from = safeReturn(sp.from);
  const me = await requireUser(`/evals/${unitId}`);
  if (!(await requireEvalReader(kind))) {
    return (
      <Screen header={<PageHeader title="지표 초안" />}>
        <Empty title="볼 수 없는 평가구분입니다">이 평가구분은 평가담당·성과관리팀·관리자만 볼 수 있습니다.</Empty>
      </Screen>
    );
  }
  const canManage = (await requireEvalManager(kind)) !== null;
  const supabase = await createClient();
  const [units, kindView, materials, draft, edits, storedAll] = await Promise.all([
    loadUnitSettings(kind),
    loadKindSettings(kind),
    loadEvalMaterialItems(kind),
    loadUnitDraft(supabase, unitId, EVAL_YEAR),
    loadUnitEdits(supabase, unitId, EVAL_YEAR),
    loadStoredMatches([unitId]),
  ]);
  const unit = units.find((u) => u.id === unitId);
  if (!unit) notFound();
  const fmt = kindView?.pageFormat ?? null;

  // 확정 매칭 원장(금기 4 — 원장 JSON만): 재료 열의 과제 목록·재료 크기·PDCA 뼈대·올해 실적 결손에 씀
  const matches = storedAll[unitId] ?? [];
  const matchRows = matches.map((m) => ({ card_id: m.cardId, eval_no: m.evalNo, status: m.status }));
  const ledgerRows = await loadMatchedLedgers(supabase, matches);
  const ledgers = confirmedLedgers(matchRows, ledgerRows);
  const cardJson = evCardJson(unit, ledgers);

  const { spec, issue: brokenSpec } = readDraftSpec(draft?.spec);
  const confirmed = Boolean(draft?.confirmed_at);
  const ui = unitUiState({ canManage, confirmed, hasSpec: Boolean(spec) });
  const stored = { unknown: draft?.unknown_numbers, warnings: Array.isArray(draft?.warnings) ? draft.warnings.map(String) : [] };
  // 없는 숫자 다시 세기: 저장 경로와 같은 근거(근거 목록이 가리키는 자료·원장 + 만들 때와 같은 조립) — 던지지 않고 실패하면 막힘
  // 집필 뒤 재료가 바뀜 알림은 lib/evals/changed.ts(참고 등급 — 글은 안 바꿈, 못 읽으면 빈 목록)
  const [recount, lens, changed, sent] = await Promise.all([
    spec ? loadUnitBuild(supabase, spec).then((build) => recountUnitStored(supabase, unitId, spec, EVAL_YEAR, stored, build)) : Promise.resolve(brokenSpec ? recountFailed(stored, brokenSpec) : null),
    loadUnitLens(supabase, unit, kind, EVAL_YEAR),
    loadUnitChanges(supabase, unitId, spec),
    // 재료 목록·재료 크기의 글자 수 = 요청 때 보내는 글(절 나누기 + 표 평탄화). 못 읽으면 null(저장된 글자 수)
    loadSentChars(supabase, unit, kind, EVAL_YEAR, materials.items),
  ]);
  const warnings: string[] = recount?.warnings ?? stored.warnings;
  const unknown: string[] = recount?.unknown ?? [];

  const composition = readComposition(draft?.outline);
  const outlineModule = composition?.module ?? spec?.module ?? 1;
  const needs = checkNeedsOf(spec, cardJson);
  const outline = outlineDataOf(composition, draft, spec, outlineModule, cardJson);
  const key = unitKey(unitId);
  const hrefs = unitPeekHrefs(unitId, from);
  const peek = unitPeekOf(sp);
  const baseThread = threadOf({ uid: key, composition, outline, draft, spec, stale: false, edits, needs, warnings, comments: [], year: EVAL_YEAR, locked: false, staff: true, deptView: false, teamQs: "", report: null });
  const thread = confirmed ? { ...baseThread, status: CONFIRMED_NOTE } : baseThread;

  const files = sourceFilesOfUnit(materials.items, unitId, sent);
  const sizes = materialSizes(sent ? materials.items.map((m) => ({ eval_unit_id: m.unitId, parsed_chars: sent.get(m.id) ?? m.chars, ai_excluded: m.aiExcluded })) : materials.sizeRows, [unitId]);
  const meter = materialMeter(sizes[unitId], ledgers.reduce((n, l) => n + ledgerChars(l.data), 0));
  const volume = volumeLine(spec, unit.pages, fmt);
  const label = unit.officialNo ?? unit.id;

  // 앞뒤 지표(‹ ›): 같은 평가구분 안 설정 순서
  const at = units.findIndex((u) => u.id === unitId);
  const sib = (u: (typeof units)[number] | undefined) => (u ? { href: withReturn(`/evals/${encodeURIComponent(u.id)}`, from), taskNo: u.officialNo ?? u.id, title: u.name } : null);
  const back = returnTarget(sp.from, "/evals");
  const version = spec && spec.version === 3 && spec.blocks?.length && draft?.updated_at ? String(draft.updated_at) : null;

  return (
    <div className="flex min-h-0 min-w-0 grow">
      <UnitSide
        kind={kind}
        unit={{ id: unit.id, name: unit.name, itemMode: unit.itemMode, evalNos: unit.evals.map((e) => ({ no: e.no, label: `평가내용 ${e.no} · ${unit.itemNotes[String(e.no)]?.title || e.title}` })) }}
        note={ui.note}
        confirmedAt={draft?.confirmed_at ?? null}
        volume={volume}
        changed={changed}
        guideHref={hrefs.guide}
        unitHref={hrefs.unit}
        matches={ledgers.map((l) => ({ id: l.id, uid: l.uid, taskNo: l.taskNo, title: l.title, team: l.team, evalNos: l.evalNos }))}
        missing={missingLedgers(matchRows, ledgerRows).length}
        matchHref={hrefs.match}
        meter={meter}
        items={materials.items}
        canEdit={ui.canWrite}
        canManage={canManage}
        action={ui.canConfirm ? <UnitConfirm unitId={unitId} mode="confirm" /> : ui.canUnlock ? <UnitConfirm unitId={unitId} mode="unlock" /> : null}
      />
      <DraftWorkspace
        key={key}
        uid={key}
        userId={me.id}
        title={unit.name}
        taskNo={label}
        group={kind}
        place={`${EVAL_YEAR}년 ${kind} 지표 초안 · ${unit.name}`}
        back={back}
        prev={sib(units[at - 1])}
        next={sib(units[at + 1])}
        menu={unitMenuOf({ unitId, hasSpec: Boolean(spec), version, hrefs })}
        canWrite={ui.canWrite}
        locked={false}
        hasSpec={Boolean(spec)}
        thread={thread}
        cardHref={hrefs.match}
        admin={me.role === "admin"}
        toolbar={
          <>
            <ReportFontNotice />
            <ReportToolbar spec={spec} draft={draft} composition={composition} stale={false} unknown={unknown} bizStale={null} recountFail={recount?.failed ?? null} broken={Boolean(brokenSpec)} unit />
            {volume && (
              <Tag tone={volume.off ? "warn" : "muted"} title={volume.title}>
                {volume.text}
              </Tag>
            )}
            {confirmed && <Tag tone="solid">확정</Tag>}
            {!canManage && <Tag title="평가담당·관리자만 고칠 수 있습니다">보기 전용</Tag>}
          </>
        }
        toolbarEnd={null}
        preview={<ReportCardPreview spec={spec} unknown={unknown} weak={needs.weakSentences} canWrite={ui.canWrite} hasOutline={Boolean(composition)} broken={brokenSpec} unit />}
        outline={outline}
        match={composition ? planMatch(composition, spec?.blocks ?? []) : []}
        defaultView={spec ? "draft" : composition ? "outline" : "draft"}
        version={version}
        humanEdits={spec?.humanEdits ?? []}
        mg
        shapeMenu={ui.canWrite && spec?.version === 3 && spec.blocks?.length ? shapeMenu(true, composition ? shapeRules(true, composition) : null) : undefined}
        blockCodes={spec?.blocks?.map(blockShapeCode)}
        cardFiles={files.cardFiles}
        reportFiles={files.reportFiles}
        used={usedOfUnit(spec, draft?.updated_at ? String(draft.updated_at) : null, files)}
        reportHref={null}
        prior={{ options: [], initial: [], auto: [] }}
        lens={lens.map((x) => ({ group: LENS_LABEL[x.group], title: x.title }))}
        inspection={null}
      />
      {peek === "guide" && (
        <Peek label={UNIT_GUIDE.label} title={UNIT_GUIDE.label} eyebrow={`${kind} · ${label} ${unit.name}`} closeHref={hrefs.close} width={760}>
          {canManage ? (
            <UnitGuideForm key={`${unit.id}:${unit.updatedAt}`} unitId={unit.id} label={unit.name} guide={unit.guide} limits={{ pagesMax: PAGES_MAX, guideMax: GUIDE_MAX, titleMax: TITLE_MAX }} className="p-6 max-md:p-4" />
          ) : (
            <div className="p-6 max-md:p-4">
              <GuideView help={UNIT_GUIDE.help} text={unit.guide} />
            </div>
          )}
        </Peek>
      )}
      {peek === "unit" && <UnitPeek unit={unit} kindName={kind} canManage={canManage} closeHref={hrefs.close} />}
      {peek === "match" && (
        <MatchPeek
          unit={unit}
          kind={kind}
          canManage={canManage}
          closeHref={hrefs.close}
          base={hrefs.match}
          cardUid={typeof sp.card === "string" ? sp.card : ""}
          unitHref={hrefs.unit}
          sizeRows={materials.sizeRows}
        />
      )}
    </div>
  );
}
