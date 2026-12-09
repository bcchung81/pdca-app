import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FilesPeek } from "../../../../components/evals/files-peek";
import { GuideView } from "../../../../components/evals/guide-view";
import { MatchPeek } from "../../../../components/evals/match-peek";
import { UnitGuideForm } from "../../../../components/evals/settings-forms";
import { UnitConfirm } from "../../../../components/evals/unit-confirm";
import { PeekChip, UnitHeadLinks } from "../../../../components/evals/unit-head";
import { UnitPeek } from "../../../../components/evals/unit-peek";
import { DraftWorkspace } from "../../../../components/reports/draft-workspace";
import { ReportFontNotice } from "../../../../components/reports/report-font-status";
import { Empty, PageHeader, Peek, Screen, Tag } from "../../../../components/ui/kit";
import { requireUser } from "../../../../lib/auth/dal.ts";
import { requireEvalManager, requireEvalReader } from "../../../../lib/evals/access.ts";
import { UNIT_GUIDE } from "../../../../lib/evals/guide-view.ts";
import { guideHash } from "../../../../lib/evals/guide.ts";
import { EVAL_YEAR, evalKindOfUnit, isEvalUnitId } from "../../../../lib/evals/kinds.ts";
import { loadEvalMaterialItems, loadStoredMatches } from "../settings/data.ts";
import { loadKindEstimates } from "../estimate-load.ts";
import { inScope } from "../../../../lib/evals/scope.ts";
import { confirmedLedgers, evCardJson } from "../../../../lib/evals/unit-card.ts";
import { GUIDE_MAX, PAGES_MAX, TITLE_MAX, loadKindSettings, loadUnitSettings } from "../../../../lib/evals/settings.ts";
import { unitKey } from "../../../../lib/evals/subject.ts";
import { fmtDateTime } from "../../../../lib/format.ts";
import { pageTimer } from "../../../../lib/ops/page-timing.ts";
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
import { fillAgainVisible } from "../../../../lib/reports/mg-fill-again.ts";
import { CONFIRMED_NOTE, fileAreaUnitOf, sourceFilesOfUnit, unitHeadButtons, unitMenuOf, unitPeekHrefs, unitPeekOf, unitUiState, usedOfUnit, volumeLine } from "./derive.ts";
import { loadUnitChanges } from "../prepare-unit.ts";
import { loadMatchedLedgers, loadUnitDraft, loadUnitEdits, loadUnitBuild, loadUnitLens } from "./load.ts";
import { needAnchor, readNeedPreset, unitNeedsOf, uploadNeeds } from "../../../../lib/evals/upload-needs.ts";
import { unitTodos } from "../../../../lib/evals/overview.ts";
import { evSourceIds } from "../../../../lib/reports/draft-recount.ts";
import { imageCheckTodos, loadImagePending } from "../../materials/image-pending-load.ts";

export const metadata: Metadata = { title: "지표 초안 · 경평AI비서" };
// 구성안·집필·고치기 AI 요청이 이 라우트의 서버 액션으로 돌므로 카드 초안 화면과 같은 한도(Vercel Pro 최대 800초)
export const maxDuration = 800;

/**
 * 평가구분 지표 초안(기관장평가·동반성장) — 경평 초안 과제별 초안과 같은 틀(전체 보기 — lib/full-view.ts): 보고서 미리보기 + 오른쪽 「AI 초안」 대화는
 * 카드 초안 작업 공간(components/reports/draft-workspace.tsx)을 그대로 쓰고 주체 열쇠만 `unit:<지표 id>`로 넘깁니다(lib/evals/subject.ts — 서버 액션이 지표 갈래로 처리).
 * 지표 몫은 작업 공간의 자리에만: 머리 단추 자리(actions)에 지침·과제 매칭 N·자료 N(unitHeadButtons), 도구줄에 「집필 뒤 재료가 바뀜」·재료 크기(80% 넘을 때만) 경고 칩,
 * 도구줄 끝(toolbarEnd)에 이 지표 확정·확정 풀기.
 * 게이트: 보기 requireEvalReader(평가담당·성과관리팀·관리자), 쓰기 도구는 평가담당·관리자이고 확정 전일 때만(unitUiState — 서버 액션이 다시 막음).
 * 옆 창 넷은 같은 화면 위에 겹침(한 번에 하나 — unitPeekOf, 주소 unitPeekHrefs): 지표 작성 지침(?guide=1 — 평가담당·관리자는 바로 고침),
 * 지표 설정(?unit=1 — 쪽수·사업명·평가 기준, 더보기 메뉴), 과제 매칭(?match=1[&card=<uid>] — 열 때만 원장을 읽음), 자료(?files=1 — 자료 파일 관리·재료 크기).
 * 근거 고르기는 작업 공간의 「근거 자료」 창(경평 초안과 같음). 화면을 떠나지 않아 적던 요청·고른 근거가 남음.
 * 지표에 없는 기능(카드 보기·보고서·사업 조판·주요사업 초안 참고·전년 절·부서 화면 보기)의 단추는 그리지 않음.
 */
export default async function EvalUnitPage({ params, searchParams }: { params: Promise<{ unit: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { unit: unitId } = await params;
  const sp = await searchParams;
  if (!isEvalUnitId(unitId)) notFound();
  const kind = evalKindOfUnit(unitId);
  if (!kind) notFound();
  const from = safeReturn(sp.from);
  // 단계 시간 한 줄 로그(lib/ops/page-timing.ts — 2026-12-07 속도 P0): gate·data는 앞 표지부터, ledgers·recount·lens·changed·image는 data 시작부터 끝날 때까지(wrap — 앞 일을 기다린 시간 포함, 2026-12-08 T2),
  // 재료 크기는 estimate(늦으면 late 줄)
  const timer = pageTimer("/evals/[unit]");
  const me = await requireUser(`/evals/${unitId}`);
  // 보기·쓰기 판정은 같이 읽고(평가담당 조회는 요청마다 한 번 — myEvalKinds cache) 보기부터 판정 — 판정 순서·결과는 예전 그대로(2026-12-08 속도 T2)
  const [reader, manager] = await Promise.all([requireEvalReader(kind), requireEvalManager(kind)]);
  if (!reader) {
    return (
      <Screen header={<PageHeader title="지표 초안" />}>
        <Empty title="볼 수 없는 평가구분입니다">이 평가구분은 평가담당·성과관리팀·관리자만 볼 수 있습니다.</Empty>
      </Screen>
    );
  }
  const canManage = manager !== null;
  timer.mark("gate");
  const supabase = await createClient();
  const peek = unitPeekOf(sp);
  // 재료 크기·재료 목록의 글자 수 = 실제 요청을 만드는 함수로 센 값(확정 과제 원장·절 나누기·표 평탄화 포함). 못 읽으면 estimate null(저장된 글자 수)
  // 첫 그림은 기다리지 않음(2026-12-07 속도 P5): 처음부터 겹쳐 시작하고, 이 값을 그리는 옆 창(자료·과제 매칭)이 열렸을 때만 기다림 — 도구줄 「재료 크기」 칩은 Suspense로 늦게
  const estimates = timer.wrap("estimate", loadKindEstimates(supabase, kind, EVAL_YEAR, undefined, [unitId]));
  // 각 일은 입력이 준비되는 즉시 시작(2026-12-08 속도 T2 — 예전에는 아래 여섯 묶음을 다 기다린 뒤 시작): 초안 → 다시 세기·그림 확인, 지표 설정 → 평가 관점, 자료 목록 + 초안 → 재료 바뀜, 저장 매칭 → 원장.
  // 먼저 시작한 일이 notFound 등으로 버려져도 처리 안 된 거절이 남지 않게 early로 거절 처리기를 붙임(기다리는 쪽은 예전처럼 거절을 받음)
  const early = <T,>(p: Promise<T>): Promise<T> => {
    p.catch(() => {});
    return p;
  };
  const unitsP = loadUnitSettings(kind);
  // 서명 주소(내려받기 링크)는 근거 자료 창이 쓰는 이 지표 범위·공통 파일만 — 자료 창(모든 지표 파일 목록)이 열렸을 때만 전부(2026-12-07 속도 P4)
  const materialsP = loadEvalMaterialItems(kind, peek === "files" ? true : (s) => inScope(s, unitId));
  const draftP = loadUnitDraft(supabase, unitId, EVAL_YEAR);
  const storedP = loadStoredMatches([unitId]);
  const specP = draftP.then((d) => readDraftSpec(d?.spec));
  const storedOf = (d: Awaited<typeof draftP>) => ({ unknown: d?.unknown_numbers, warnings: Array.isArray(d?.warnings) ? d.warnings.map(String) : [] });
  // 초안 시각(「집필 뒤 올린 파일」·「올림」 판정): 구성안대로 쓴 초안은 승인 시각 — 블록을 고쳐 updated_at이 늦어져도 앞서 올린 파일을 빼지 않게
  const draftAtOf = (d: Awaited<typeof draftP>, s: Awaited<typeof specP>["spec"]) => (s?.plan && d?.outline_approved_at ? String(d.outline_approved_at) : d?.updated_at ? String(d.updated_at) : null);
  const inScopeOf = (m: Awaited<typeof materialsP>) => m.items.filter((x) => inScope(x.scope, unitId));
  // 확정 매칭 원장(금기 4 — 원장 JSON만): 머리 「과제 매칭 N」·재료 크기·PDCA 뼈대·올해 실적 결손에 씀
  const ledgersP = early(timer.wrap("ledgers", storedP.then((all) => loadMatchedLedgers(supabase, all[unitId] ?? []))));
  // 없는 숫자 다시 세기: 저장 경로와 같은 근거(근거 목록이 가리키는 자료·원장 + 만들 때와 같은 조립) — 던지지 않고 실패하면 막힘
  const recountP = early(
    timer.wrap(
      "recount",
      Promise.all([draftP, specP]).then(([d, { spec: s, issue }]) =>
        s ? loadUnitBuild(supabase, s).then((build) => recountUnitStored(supabase, unitId, s, EVAL_YEAR, storedOf(d), build)) : issue ? recountFailed(storedOf(d), issue) : null,
      ),
    ),
  );
  const lensP = early(timer.wrap("lens", unitsP.then((us) => us.find((u) => u.id === unitId)).then((u) => (u ? loadUnitLens(supabase, u, kind, EVAL_YEAR) : []))));
  // 집필 뒤 재료가 바뀜 알림은 lib/evals/changed.ts(참고 등급 — 글은 안 바꿈, 못 읽으면 빈 목록)
  const changedP = early(
    timer.wrap(
      "changed",
      Promise.all([materialsP, draftP, specP]).then(([m, d, { spec: s }]) =>
        loadUnitChanges(supabase, unitId, s, EVAL_YEAR, { uploads: inScopeOf(m).map((x) => ({ id: x.id, name: x.fileName, createdAt: x.createdAt, evidence: x.evidenceEffective })), draftAt: draftAtOf(d, s) }),
      ),
    ),
  );
  // 그림 수치 확인(2026-12-07 그림 판독): 이 초안 근거 자료 중 판독 확인 전이 있는 파일 — spec만 있으면 됨
  const imageP = early(timer.wrap("image", specP.then(({ spec: s }) => (s ? loadImagePending(supabase, [{ table: "eval_materials", ids: evSourceIds(s).files }]) : []))));
  const [units, kindView, materials, draft, edits, storedAll] = await Promise.all([unitsP, loadKindSettings(kind), materialsP, draftP, loadUnitEdits(supabase, unitId, EVAL_YEAR), storedP]);
  const unit = units.find((u) => u.id === unitId);
  if (!unit) notFound();
  const fmt = kindView?.pageFormat ?? null;
  timer.mark("data");

  const matches = storedAll[unitId] ?? [];
  const matchRows = matches.map((m) => ({ card_id: m.cardId, eval_no: m.evalNo, status: m.status }));
  const ledgerRows = await ledgersP;
  const ledgers = confirmedLedgers(matchRows, ledgerRows);
  const cardJson = evCardJson(unit, ledgers);

  const { spec, issue: brokenSpec } = await specP;
  const confirmed = Boolean(draft?.confirmed_at);
  const ui = unitUiState({ canManage, confirmed, hasSpec: Boolean(spec) });
  const stored = storedOf(draft);
  const draftAt = draftAtOf(draft, spec);
  const inScopeItems = inScopeOf(materials);
  const [recount, lens, changed, imageFiles] = await Promise.all([recountP, lensP, changedP, imageP]);
  // 재료 크기를 그리는 옆 창이 열렸을 때만 기다림(닫혀 있으면 근거 자료 글자 수는 저장된 글자 수 — sourceFilesOfUnit의 est null 대체)
  const est = peek === "files" || peek === "match" ? ((await estimates).before.find((e) => e.unitId === unitId) ?? null) : null;
  const warnings: string[] = recount?.warnings ?? stored.warnings;
  const unknown: string[] = recount?.unknown ?? [];

  const composition = readComposition(draft?.outline);
  const outlineModule = composition?.module ?? spec?.module ?? 1;
  const needs = checkNeedsOf(spec, cardJson);
  const outline = outlineDataOf(composition, draft, spec, outlineModule, cardJson);
  const key = unitKey(unitId);
  const hrefs = unitPeekHrefs(unitId, from);
  // 올릴 자료(2026-12-07 결정 3 — lib/evals/upload-needs.ts): 구성안 자료 필요(coverage·구성안 경고 원문)·【확인】·범위 안 파일·실적 기간·확정 매칭
  const period = kindView?.fields.find((f) => f.key === "period");
  const need = uploadNeeds({
    unitId,
    year: EVAL_YEAR,
    evals: unit.evals.map((e) => ({ no: e.no, title: e.title })),
    coverage: composition?.mg?.coverage ?? [],
    outlineWarnings: Array.isArray(draft?.outline_warnings) ? draft.outline_warnings.map(String) : [],
    todos: spec ? unitTodos(spec).groups : [],
    files: inScopeItems.map((m) => ({ id: m.id, name: m.fileName, docType: m.docType, evidence: m.evidenceEffective, asOf: m.asOf, createdAt: m.createdAt, evalNo: m.evalNo, scope: m.scope })),
    period: period ? { from: period.from || null, to: period.to || null } : null,
    matched: ledgers.length,
    draftAt,
  });
  const imageChecks = imageCheckTodos(imageFiles, withReturn(`/evals/${encodeURIComponent(unitId)}`, from));
  const baseThread = threadOf({
    uid: key, composition, outline, draft, spec, stale: false, edits, needs, warnings, comments: [], year: EVAL_YEAR, locked: false, staff: true, deptView: false, teamQs: "", report: null,
    unitNeeds: unitNeedsOf(need, (n) => `${hrefs.files}#${needAnchor(n)}`),
    imageChecks,
  });
  const thread = confirmed ? { ...baseThread, status: CONFIRMED_NOTE } : baseThread;

  const files = sourceFilesOfUnit(materials.items, unitId, est?.files ?? null);
  const volume = volumeLine(spec, unit.pages, fmt);
  const label = unit.officialNo ?? unit.id;
  const fileUnits = units.map(fileAreaUnitOf);
  const fileUnit = fileAreaUnitOf(unit);
  const heads = unitHeadButtons({ hrefs, peek, matched: ledgers.length, files: inScopeItems.length });

  // 앞뒤 지표(‹ ›): 같은 평가구분 안 설정 순서
  const at = units.findIndex((u) => u.id === unitId);
  const sib = (u: (typeof units)[number] | undefined) => (u ? { href: withReturn(`/evals/${encodeURIComponent(u.id)}`, from), taskNo: u.officialNo ?? u.id, title: u.name } : null);
  const back = returnTarget(sp.from, "/evals");
  const version = spec && spec.version === 3 && spec.blocks?.length && draft?.updated_at ? String(draft.updated_at) : null;
  timer.done();

  return (
    <div className="flex min-h-0 min-w-0 grow">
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
        menu={unitMenuOf({ unitId, hasSpec: Boolean(spec), version, hrefs, fill: fillAgainVisible({ mg: true, hasSpec: Boolean(version), outlineApproved: draft?.outline_status === "approved" && Boolean(composition?.mg), canWrite: ui.canWrite, locked: confirmed }) })}
        actions={<UnitHeadLinks buttons={heads} />}
        canWrite={ui.canWrite}
        locked={false}
        hasSpec={Boolean(spec)}
        thread={thread}
        cardHref={hrefs.match}
        admin={me.role === "admin"}
        toolbar={
          <>
            <ReportFontNotice />
            <ReportToolbar spec={spec} draft={draft} composition={composition} stale={false} unknown={unknown} bizStale={null} recountFail={recount?.failed ?? null} imagePending={{ count: recount?.imagePending?.length ?? 0, href: imageChecks[0]?.href ?? null }} broken={Boolean(brokenSpec)} unit={label} />
            {volume && (
              <Tag tone={volume.off ? "warn" : "muted"} title={volume.title}>
                {volume.text}
              </Tag>
            )}
            {changed.length > 0 && (
              <PeekChip href={hrefs.files} title={`${changed.join("\n")}\n— 눌러서 자료 창 열기`}>
                집필 뒤 재료가 바뀜 {changed.length}
              </PeekChip>
            )}
            <Suspense fallback={null}>
              <SizeChip estimates={estimates} unitId={unitId} href={hrefs.files} />
            </Suspense>
            {confirmed && (
              <Tag tone="solid" title={draft?.confirmed_at ? `확정 ${fmtDateTime(draft.confirmed_at)}` : undefined}>
                확정
              </Tag>
            )}
            {!canManage && <Tag title="평가담당·관리자만 고칠 수 있습니다">보기 전용</Tag>}
          </>
        }
        toolbarEnd={ui.canConfirm ? <UnitConfirm unitId={unitId} mode="confirm" imagePending={recount?.imagePending?.length ?? 0} /> : ui.canUnlock ? <UnitConfirm unitId={unitId} mode="unlock" /> : null}
        preview={<ReportCardPreview spec={spec} unknown={unknown} imagePending={recount?.imagePending ?? []} weak={needs.weakSentences} canWrite={ui.canWrite} hasOutline={Boolean(composition)} broken={brokenSpec} unit />}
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
            <UnitGuideForm version={`${unit.id}:${unit.updatedAt}`} base={guideHash(unit.guide)} unitId={unit.id} label={unit.name} guide={unit.guide} limits={{ pagesMax: PAGES_MAX, guideMax: GUIDE_MAX, titleMax: TITLE_MAX }} className="p-6 max-md:p-4" />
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
          estimate={est}
        />
      )}
      {peek === "files" && <FilesPeek kind={kind} label={label} unit={fileUnit} units={fileUnits} items={materials.items} estimate={est} changed={changed} canEdit={ui.canWrite} note={ui.note} closeHref={hrefs.close} needs={need} filesHref={hrefs.files} preset={readNeedPreset(sp.need)} />}
    </div>
  );
}

/** 도구줄 「재료 크기 N%」 칩(80% 넘을 때만) — 재료 크기 약속을 Suspense 안에서 기다려 늦게 그림(2026-12-07 속도 P5, 문구·값은 예전 그대로) */
async function SizeChip({ estimates, unitId, href }: { estimates: ReturnType<typeof loadKindEstimates>; unitId: string; href: string }) {
  const est = (await estimates).before.find((e) => e.unitId === unitId) ?? null;
  if (!est || est.level === "ok") return null;
  return (
    <PeekChip href={href} title={est.level === "over" ? "재료가 요청 입력 상한을 넘어 이대로는 구성안·집필을 멈춥니다 — 눌러서 자료 창에서 범위를 줄이거나 큰 파일을 빼고, 확정 과제를 줄여 주세요" : "재료 크기가 상한의 80%를 넘었습니다 — 눌러서 자료 창 열기"}>
      재료 크기 {Math.round(est.ratio * 100)}%
    </PeekChip>
  );
}
