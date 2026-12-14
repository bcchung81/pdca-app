import "server-only";

import { callReportBlock, callReportDraftMg, callReportSectionFitted, modelLabel } from "../../../../lib/ai/run.ts";
import { type Composition, applyPlanLayout, extraBlocks, planAdherence } from "../../../../lib/reports/composition.ts";
import { LENS_LABEL } from "../../../../lib/reports/lens.ts";
import { priorLabel } from "../../../../lib/reports/prior.ts";
import { type ReportSectionSpec, type ReportSource, verifySection } from "../../../../lib/reports/section.ts";
import { draftTimings, fixDeadlineMs } from "../../../../lib/ai/fix-policy.ts";
import { saveDraftRow } from "../../../../lib/reports/draft-store.ts";
import { FINAL_DRAFT_LOCKED_MSG, isFinalLockError } from "../../../../lib/reports/final-rules.ts";
import { type MgDraftContext, verifyMgDraft } from "../../../../lib/reports/mg-draft.ts";
import { type MgFillDeps, type MgFillInput, type MgFillRun, fillMessage, mgAdherenceWarning, mgFillPatch, runMgFill, saveFirstThenFill } from "../../../../lib/reports/mg-fill.ts";
import { reportBlockPromptsMg } from "../../../../lib/prompts/sets.ts";
import { relevantRefs } from "../../../../lib/knowledge/bundle.ts";
import { mgPartLabel } from "../../../../lib/reports/mg-outline.ts";
import type { PlanRevise } from "../../../../lib/reports/draft-sources.ts";
import type { JobKind } from "../../../../lib/ai/jobs.ts";
import { markAiPhase } from "../../../../lib/ai/request-phase.ts";
import { type AiReq, type Prepared, type ReportDraftState, type ReportJob, beginAi, beginJob, launchReportJob, logAiError, mgAiFiles } from "./draft-prepare.ts";
import type { DraftSaveResult } from "../../../../lib/reports/draft-store.ts";
import { FILL_AGAIN_FIRST_MS, FILL_AGAIN_MSG, type FillAgainDraft, closedPartsOf, withoutFillWarnings } from "../../../../lib/reports/mg-fill-again.ts";
import { evFillVolume } from "../../../../lib/evals/engine.ts";
import { evItemPages } from "../../../../lib/evals/unit-card.ts";
import { type UnitJob, type UnitPrepared, beginUnitAi, beginUnitJob, launchUnitJob, saveUnitDraft, saveUnitFirstThenFill, unitSpecSources, unitWarnings } from "../../evals/prepare-unit.ts";

/** 호출 기록 mode 꼬리(구성안 뒤 추가된 자료 수·담당자 요청 있음) */
const reviseTag = (r?: PlanRevise | null) => `${r?.added.length ? `+${r.added.length}new` : ""}${r?.request.trim() ? "+req" : ""}`;
/** 결과 알림의 앞머리(새 자료·요청을 반영했는지) */
const reviseNote = (r?: PlanRevise | null) => [r?.added.length ? `구성안 뒤 추가된 자료 ${r.added.length}건` : "", r?.request.trim() ? "담당자 요청" : ""].filter(Boolean).join("·");

/**
 * 분량 채움 보강의 블록 하나 AI 호출(lib/reports/mg-fill.ts runMgFill이 차례로 부름): 호출 기록 → callReportBlock(edit·경영관리) → 기록 끝맺기.
 * 기록 키는 report_block, mode `fill+b{번호}` — 보강은 블록 고치기 호출(모델 기능 키 report_block — 등급·effort·출력 상한이 같음)을 그대로 쓰므로 키도 같게 두고
 * 사람 요청(`edit+b{번호}`)과는 mode 앞머리로 가름. 주요사업 자동 고치기는 모델 키 report_fix를 따로 두고 기록은 집필 한 행에 합치지만, 보강은 블록마다 따로 부르고
 * 호출 한도(1분 5회·동시 2건 — startAiRequest)를 블록마다 거치므로 블록마다 한 행(토큰·오류·소요 시간이 따로 남음 — 여러 안 기록과 같음). 한도에 걸리면 남은 블록은 멈춤(stop)
 */
const fillCall =
  (p: Prepared): MgFillDeps["call"] =>
  async (prompt, t) => {
    const ai = await beginAi(p, "report_block", `fill+b${t.index + 1}${p.files.length ? `+${p.files.length}f` : ""}`);
    if (!ai.ok) return { ok: false, stop: true, message: ai.message };
    const t0 = Date.now();
    try {
      const call = await callReportBlock({ kind: "edit", prompt, kb: p.kb, mg: true, entryAt: p.entryAt });
      await ai.finish({ status: "ok", model: modelLabel(call), usage: call.usage, timings: { call: Date.now() - t0 } });
      return { ok: true, output: call.output, usage: call.usage, model: modelLabel(call) };
    } catch (e) {
      return { ok: false, stop: false, message: await logAiError(ai, "report_block", e) };
    }
  };

/**
 * 경영관리 집필(승인된 구성안대로 한 번 — 판면 맞추기 없음): 검증 → 1차 저장(구성안도 승인으로) → 분량 채움 보강(lib/reports/mg-fill.ts — 2026-10-29 사용자 승인,
 * 집필이 빠뜨린 구성안 블록을 먼저 되살리고, 분량 부족·빈 칸·안 쓴 원장 성과·반복 수치가 있을 때만 고른 블록을 하나씩 다시 씀 — 최대 2회, Vercel에서는 fixDeadlineMs·로컬은 MG_FILL.maxSec 안에서만) → 1차 저장 버전 조건으로 갱신(그 사이 사람이 고쳤으면 건너뜀)
 */
async function writeMgDraft(p0: Prepared & { mg: MgDraftContext }, plan: Composition | undefined, revise: PlanRevise | null | undefined, kind: JobKind): Promise<ReportDraftState> {
  if (!plan?.mg) return { ok: false, message: "경영관리 초안은 「구성안 만들기」로 평가내용·대주제·절을 정하고 승인한 뒤 씁니다." };
  const mgPlan = { ...plan, mg: plan.mg };
  const b = await beginJob(p0, kind, `${p0.mode}+plan${reviseTag(revise)}`);
  if (!b.ok) return b;
  return launchReportJob(b, "집필을 시작했습니다 — 다른 화면으로 가도 서버에서 끝까지 씁니다.", (r) => writeMgDraftWork({ ...r.p, mg: p0.mg }, r, mgPlan, revise));
}

/** 경영관리 집필 본문(after 안 — 호출 기록은 시작에서 넣음) */
async function writeMgDraftWork(p: Prepared & { mg: MgDraftContext }, r: ReportJob, plan: Composition & { mg: NonNullable<Composition["mg"]> }, revise?: PlanRevise | null): Promise<ReportDraftState> {
  const { me, supabase, card, year, files, skipped, lens, actuals, known, quoteOnly } = p;
  const ai = r.ai;
  const t0 = Date.now();
  try {
    const call = await callReportDraftMg({ card: card.data, ctx: p.mg, year, files: mgAiFiles(p), lens, actuals, kb: p.kb, plan, revise, entryAt: p.entryAt });
    const firstMs = Date.now() - t0;
    // 토큰은 검증 전에 기록(검증이 예외를 던져도 쓴 토큰이 남음)
    await ai.finish({ status: "ok", model: call.provider === "cli" ? `cli/${call.model}` : call.model, usage: call.usage, timings: { call: firstMs } });
    const v = verifyMgDraft(call.output, card.data, plan, p.mg, known, quoteOnly, year, actuals.today);
    const adherence = planAdherence(plan, v.spec.blocks ?? [], v.droppedShapes);
    const warnings = [...v.warnings, ...(skipped.length ? [`첨부: AI가 읽지 못해 빼고 썼습니다 — ${skipped.join(", ")}`] : [])];
    const planWarning = mgAdherenceWarning(adherence);
    if (planWarning) warnings.push(planWarning);
    const evals = new Set(plan.mg.parts.map((x) => x.evalNo));
    const spec: ReportSectionSpec = {
      ...v.spec,
      plan: { story: "", matched: adherence.matched, total: adherence.total, ...(r.job.kind === "revise" ? { revise: true as const } : {}) },
      sources: [
        ...files.map((x): ReportSource => ({ kind: x.kind, id: x.id, name: x.name })),
        // 고른 주요사업 초안 — 하나당 한 줄(그때 지문·갱신 시각, 붙임은 따로 적지 않음 — lib/reports/mg-biz.ts)
        ...(p.biz?.sources ?? []),
        // 출처 이름은 2025 보고서 번호(evalNo2025 — 평가내용 번호는 '26 편람 번호로 옮겨 읽음, 2026-11-19)
        ...p.mg.prior.filter((s) => evals.has(s.evalNo)).map((s): ReportSource => ({ kind: "prior", id: s.key, name: `2025 보고서 ${mgPartLabel({ ...s, evalNo: s.evalNo2025 ?? s.evalNo })}` })),
        ...lens.map((x): ReportSource => ({ kind: "lens", id: x.key, name: `${LENS_LABEL[x.group]} · ${x.title}` })),
      ],
      priorKeys: [],
      promptVersion: call.promptVersion,
    };
    const row: Record<string, unknown> = { card_id: card.id, year, spec, warnings, unknown_numbers: v.unknownNumbers, model: modelLabel(call), source_rev: card.data_rev, created_by: me.id, outline: plan, outline_status: "approved", outline_approved_by: me.id, outline_approved_at: new Date().toISOString() };
    // 1차 초안을 먼저 저장한 뒤 분량 채움 보강(사유가 없으면 보강 없이 1차만) — 보강 판은 1차 저장 버전 조건으로만 씀(자료 반영 고치기도 이 경로)
    // 빠진 구성안 블록 되살리기는 앱이 뺀 블록(droppedShapes)을 빼고 셈(구성안 지킴 셈과 같음), 보탤 재료는 숫자 근거(known)와 같은 연결 조각(relevantRefs)
    const fillIn: MgFillInput = { card: card.data, known, quoteOnly, year, today: actuals.today, closed: v.closed, plan, dropped: v.droppedShapes, refs: relevantRefs(p.kb), ...(p.promptKnown ? { promptKnown: p.promptKnown } : {}) };
    // 1차 저장이 성공하면 곧바로 단계 「1차 초안 저장됨」(화면이 보강을 기다리지 않고 1차 초안을 그림 — lib/ai/request-phase.ts)
    const saved = await saveFirstThenFill<MgFillRun>(
      supabase,
      { cardId: card.id, year },
      row,
      p.base,
      async () => {
        // 기한은 서버 액션 진입부터(t0 = p.entryAt — 준비·1차 집필 시간까지 함수 800초 안, X-01). 첫 블록 어림(firstMs)은 1차 집필 호출 시간 그대로
        const run = await runMgFill(spec, fillIn, { prompts: reportBlockPromptsMg().prompts, call: fillCall(p), t0: p.entryAt, firstMs, deadlineMs: fixDeadlineMs() });
        if (!run) return null;
        const patch = mgFillPatch({ spec, warnings }, run, fillIn);
        return { patch: { spec: patch.spec, warnings: patch.warnings, unknown_numbers: patch.unknownNumbers }, value: run };
      },
      () => markAiPhase(supabase, ai.id, "first_saved"),
    );
    if (!saved.ok) {
      if (!saved.conflict) console.error("writeMgDraft save", saved.message);
      return { ok: false, message: saved.conflict ? saved.message : "초안을 저장하지 못했습니다(권한을 확인해 주세요)." };
    }
    if (saved.second === "error") console.error("writeMgDraft fill", saved.message);
    const note = reviseNote(revise);
    return { ok: true, message: `승인한 구성안대로 초안을 만들었습니다(${note ? `${note} 반영 · ` : ""}절 ${spec.mg?.parts.length ?? 0}개 · 블록 ${spec.blocks?.length ?? 0}개)${v.unknownNumbers.length ? ` — 근거에 없는 숫자 ${v.unknownNumbers.length}개(붉은 점선)를 원자료로 확인해 주세요` : ""}.${fillMessage(saved.value, saved.second, saved.message)}` };
  } catch (e) {
    return { ok: false, message: await logAiError(ai, "report_section", e) };
  }
}

/**
 * 초안 쓰기(바로 만들기·승인된 구성안으로 집필 공용): 시작(백그라운드 작업 — lib/ai/background.ts)만 하고 곧바로 돌려줌. 응답 뒤 after 안에서 초안 → 검증 → 판면 고치기 → 저장.
 * revise = 구성안 뒤 추가된 자료·담당자 요청(구성안대로 집필·자료 반영 고치기 — 「승인된 구성안」 끝에 붙음, 짜임은 그대로), kind = 작업 종류(plan·revise·draft — 진행 표시 이름)
 */
export async function writeDraft(p: Prepared, plan?: Composition, revise?: PlanRevise | null, kind: JobKind = plan ? "plan" : "draft"): Promise<ReportDraftState> {
  if (isUnitPrepared(p)) return writeUnitDraft(p, plan, revise, kind);
  if (p.mg) return writeMgDraft({ ...p, mg: p.mg }, plan, revise, kind);
  const b = await beginJob(p, kind, `${p.mode}${plan ? `+plan${reviseTag(revise)}` : ""}`);
  if (!b.ok) return b;
  return launchReportJob(b, plan ? "집필을 시작했습니다 — 다른 화면으로 가도 서버에서 끝까지 씁니다." : "초안을 쓰기 시작했습니다 — 다른 화면으로 가도 서버에서 끝까지 씁니다.", (r) => writeDraftWork(r, plan, revise));
}

/** 주요사업 초안 본문(after 안 — 호출 기록은 시작에서 넣음, 저장은 작업 클라이언트로) */
async function writeDraftWork(r: ReportJob, plan?: Composition, revise?: PlanRevise | null): Promise<ReportDraftState> {
  const p = r.p;
  const { me, supabase, card, year, files, skipped, ctx, prior, siblingsLayout, lens, actuals, known, quoteOnly, own, years } = p;
  const ai = r.ai;
  const t0 = Date.now();
  // 저장할 행(1차 초안 먼저 저장·최종 저장 공용) — 경고·구성안 지킴·출처·판
  const rowOf = (call: Awaited<ReturnType<typeof callReportSectionFitted>>["call"], v: Awaited<ReturnType<typeof callReportSectionFitted>>["check"], trace: Awaited<ReturnType<typeof callReportSectionFitted>>["trace"] | null) => {
    const failedFit = trace?.drafts.find((d) => d.failed);
    const warnings = [
      ...v.warnings,
      ...(skipped.length ? [`첨부: AI가 읽지 못해 빼고 썼습니다 — ${skipped.join(", ")}`] : []),
      // 자동 고치기(판면·올해 실적·짜임)가 실패하면 첫 초안을 그대로 저장 — 조용히 넘어가지 않고 알림(참고자료 설계 R1)
      ...(failedFit ? [`자동 고치기: 다시 쓰기 요청이 실패해 고치기 전 초안을 저장했습니다(${failedFit.error ?? "원인 모름"}) — 판면·경고를 확인해 주세요.`] : []),
      // 시간이 모자라 고치기를 건너뜀(함수 시간 제한 — lib/ai/fix-policy.ts)
      ...(trace?.skipped === "time" ? ["자동 고치기: 시간이 모자라 자동 고치기를 하지 않았습니다 — 「다시 만들기」나 블록 고치기로 판면·경고를 고쳐 주세요."] : []),
    ];
    const adherence = plan ? planAdherence(plan, v.spec.blocks ?? [], v.droppedShapes) : null;
    if (plan && adherence && !adherence.same) {
      const extra = extraBlocks(plan, v.spec.blocks ?? []);
      warnings.push(
        adherence.matched === adherence.total && extra.length
          ? `구성안: 구성안 블록 ${adherence.total}개는 모두 그대로 썼지만 구성안에 없는 블록 ${extra.length}개(${extra.map((b) => b.label || b.kind).join(", ")})를 더 넣었습니다 — 판면이 넘치면 그 블록을 빼 주세요.`
          : `구성안: 승인한 짜임 ${adherence.total}블록 중 ${adherence.matched}블록만 같은 순서로 썼습니다 — 다시 만들거나 구성안을 고쳐 주세요.`,
      );
    }
    const spec = {
      ...v.spec,
      // 구성안대로 쓴 초안 표시(없으면 바로 만들기) — 화면 도구줄 칩
      ...(plan && adherence ? { plan: { story: plan.story, ...(plan.subStory ? { subStory: plan.subStory } : {}), matched: adherence.matched, total: adherence.total, ...(r.job.kind === "revise" ? { revise: true as const } : {}) } } : {}),
      sources: [
        ...files.map((x): ReportSource => ({ kind: x.kind, id: x.id, name: x.name })),
        ...prior.map((x): ReportSource => ({ kind: "prior", id: x.section.key, name: priorLabel(x.section) })),
        ...lens.map((x): ReportSource => ({ kind: "lens", id: x.key, name: `${LENS_LABEL[x.group]} · ${x.title}` })),
      ],
      priorKeys: prior.map((x) => x.section.key),
      promptVersion: call.promptVersion,
    };
    // 승인된 구성안으로 쓴 초안은 구성안도 승인(approved)으로 함께 저장 — 구성안 글(outline)도 같은 행에 넣음: upsert는 넣으려는 행에 CHECK를 먼저 걸어
    // outline 없이 outline_status만 주면 card_report_drafts_outline_status 제약에 걸림(2026-09-27 화면 확인에서 찾음)
    const row: Record<string, unknown> = { card_id: card.id, year, spec, warnings, unknown_numbers: v.unknownNumbers, model: modelLabel(call), source_rev: card.data_rev, created_by: me.id };
    if (plan) Object.assign(row, { outline: plan, outline_status: "approved", outline_approved_by: me.id, outline_approved_at: new Date().toISOString() });
    return row;
  };
  // 버전: 시작할 때 읽은 것 → 1차 초안을 먼저 저장하면 그 저장의 버전(고친 판은 그 위에 씀)
  let base = p.base;
  let conflict: string | null = null;
  try {
    const { call, check: v, passes, usage, trace } = await callReportSectionFitted(
      // entryAt: 자동 고치기 기한·API 호출 마감을 서버 액션 진입부터 셈(X-01)
      { card: card.data, ctx, year, files, prior, siblings: siblingsLayout, lens, actuals, plan, revise: plan ? revise : undefined, kb: p.kb, entryAt: p.entryAt },
      // 승인된 구성안의 배치(전폭·단 띠·가로 반씩)는 AI가 아니라 구성안이 정함 — 판면 어림 전에 입힘
      // 갈래 칩도 승인된 구성안에서 코드가 옮김(spec.sub.chip — 판면 어림이 칩을 붙인 제목으로 셈)
      (out) => verifySection(out, card.data, plan?.split?.chip ? { ...ctx, chip: plan.split.chip } : ctx, known, siblingsLayout, quoteOnly, year, own, plan ? (blocks) => applyPlanLayout(plan, blocks) : undefined, years, actuals.today),
      {
        // 자동 고치기 전에 1차 초안을 먼저 저장 — 고치기 도중 함수가 끊겨도 1차 초안이 남음(2026-10-10 B2a). 저장 충돌이면 고치지 않고 멈춤
        onFirst: async (first) => {
          const saved = await saveDraftRow(supabase, { cardId: card.id, year }, rowOf(first.call, first.check, null), base);
          if (saved.ok) {
            base = saved.version;
            // 1차 저장 성공 직후 단계 표시(화면이 고치기를 기다리지 않고 1차 초안을 그림 — lib/ai/request-phase.ts). 실패해도 고치기는 이어감
            await markAiPhase(supabase, ai.id, "first_saved");
          } else if (saved.conflict) conflict = saved.message;
          else console.error("writeDraft first save", saved.message);
          return !(!saved.ok && saved.conflict);
        },
      },
    );
    const model = call.provider === "cli" ? `cli/${call.model}` : call.model;
    // 자동 고치기 횟수·1차·고치기 시간·건너뛴 이유(none·prose-only·time·stopped — 계획서 §10 E5)는 timings(mode는 시작할 때 정한 식별 값 — 고칠 수 없음)
    await ai.finish({ status: "ok", model, usage, timings: draftTimings(Date.now() - t0, passes, trace) });
    if (conflict) return { ok: false, message: conflict };
    const saved = await saveDraftRow(supabase, { cardId: card.id, year }, rowOf(call, v, trace), base);
    if (!saved.ok) {
      if (!saved.conflict) console.error("writeDraft save", saved.message);
      return { ok: false, message: saved.conflict ? saved.message : "초안을 저장하지 못했습니다(권한을 확인해 주세요)." };
    }
    const where = files.length ? "카드·첨부 자료" : "카드";
    const note = plan ? reviseNote(revise) : "";
    return {
      ok: true,
      message: `${plan ? "승인한 구성안대로 " : ""}초안을 만들었습니다${note ? `(${note} 반영)` : ""}${files.length || prior.length || lens.length ? `(${[files.length ? `첨부 ${files.length}건` : "", prior.length ? `전년 보고서 절 ${prior.length}개` : "", lens.length ? `평가 근거 ${lens.length}건` : ""].filter(Boolean).join(" · ")} 반영)` : ""}${v.unknownNumbers.length ? ` — ${where}에 없는 숫자 ${v.unknownNumbers.length}개(붉은 점선)를 원자료로 확인해 주세요` : ""}.`,
    };
  } catch (e) {
    return { ok: false, message: await logAiError(ai, "report_section", e) };
  }
}

// ---------------------------------------------------------------------------
// 평가구분 지표 초안(주체 열쇠 unit:<지표 id> — app/(app)/evals/prepare-unit.ts): writeMgDraft와 같은 흐름(승인된 구성안대로 한 번 → 1차 저장 → 분량 채움 보강)에
// -ev 묶음·지표 재료 글·상한·평가내용별 쪽(p.unit.engine — 집필은 자료 블록 stage draft인 p.unit.engineDraft)을 넘기고, 저장은 eval_unit_drafts·호출 기록은 card_id null + mode 앞머리. 공통 지식은 넘기지 않음(D8)

/** prepareDraft가 지표 열쇠로 부르면 unit 칸이 있음 */
const isUnitPrepared = (p: Prepared): p is UnitPrepared => "unit" in p;

/** 지표 분량 채움 보강의 블록 하나 AI 호출(fillCall의 지표판 — -ev 블록 묶음) */
const unitFillCall =
  (p: UnitPrepared): MgFillDeps["call"] =>
  async (prompt, t) => {
    const ai = await beginUnitAi(p, "report_block", `fill+b${t.index + 1}${p.files.length ? `+${p.files.length}f` : ""}`);
    if (!ai.ok) return { ok: false, stop: true, message: ai.message };
    const t0 = Date.now();
    try {
      const call = await callReportBlock({ kind: "edit", prompt, mg: true, sets: p.unit.engine.sets, entryAt: p.entryAt });
      await ai.finish({ status: "ok", model: modelLabel(call), usage: call.usage, timings: { call: Date.now() - t0 } });
      return { ok: true, output: call.output, usage: call.usage, model: modelLabel(call) };
    } catch (e) {
      return { ok: false, stop: false, message: await logAiError(ai, "report_block", e) };
    }
  };

/** 지표 집필 시작(승인된 구성안이 있어야 — 바로 만들기 없음). 시작만 하고 돌려줌 */
export async function writeUnitDraft(p0: UnitPrepared, plan: Composition | undefined, revise: PlanRevise | null | undefined, kind: JobKind): Promise<ReportDraftState> {
  if (!plan?.mg) return { ok: false, message: "지표 초안은 「구성안 만들기」로 평가내용·대주제·절을 정하고 승인한 뒤 씁니다." };
  const mgPlan = { ...plan, mg: plan.mg };
  const b = await beginUnitJob(p0, kind, `${p0.mode}+plan${reviseTag(revise)}`);
  if (!b.ok) return b;
  return launchUnitJob(b, "집필을 시작했습니다 — 다른 화면으로 가도 서버에서 끝까지 씁니다.", (r) => writeUnitDraftWork(r, mgPlan, revise));
}

/** 지표 집필 본문(after 안): 집필 → 점검(+ 지표 경고) → 1차 저장(구성안도 승인으로) → 분량 채움 보강 → 1차 버전 조건으로 갱신 */
async function writeUnitDraftWork(r: UnitJob, plan: Composition & { mg: NonNullable<Composition["mg"]> }, revise?: PlanRevise | null): Promise<ReportDraftState> {
  const p = r.p;
  const { me, supabase, card, year, files, skipped, lens, actuals, known, quoteOnly } = p;
  const ai = r.ai;
  const t0 = Date.now();
  try {
    const call = await callReportDraftMg({ card: card.data, ctx: p.mg, year, files, lens, actuals, plan, revise, engine: p.unit.engineDraft, entryAt: p.entryAt });
    const firstMs = Date.now() - t0;
    await ai.finish({ status: "ok", model: call.provider === "cli" ? `cli/${call.model}` : call.model, usage: call.usage, timings: { call: firstMs } });
    const v = verifyMgDraft(call.output, card.data, plan, p.mg, known, quoteOnly, year, actuals.today);
    const adherence = planAdherence(plan, v.spec.blocks ?? [], v.droppedShapes);
    // 지표 경고(평가내용별 분량·계획 수치 완료형·다른 사업의 숫자 — 보강 뒤 다시 셈) + 재료 알림(읽지 못한 첨부·매칭 원장·판형)
    const extra = unitWarnings(v.spec, p);
    const warnings = [...v.warnings, ...extra, ...(skipped.length ? [`첨부: AI가 읽지 못해 빼고 썼습니다 — ${skipped.join(", ")}`] : []), ...p.unit.notes];
    const planWarning = mgAdherenceWarning(adherence);
    if (planWarning) warnings.push(planWarning);
    // 근거 목록: 자료 파일(eval — 확정본이면 DB가 지우기를 막음)·평가 관점, spec.ev = 매칭 카드별 data_rev·설정 쪽수·지침 해시(다시 세기·「재료 바뀜」 알림이 읽음)
    const spec: ReportSectionSpec = {
      ...v.spec,
      plan: { story: "", matched: adherence.matched, total: adherence.total, ...(r.job.kind === "revise" ? { revise: true as const } : {}) },
      sources: unitSpecSources(p),
      priorKeys: [],
      promptVersion: call.promptVersion,
      ev: p.unit.meta,
    };
    const row: Record<string, unknown> = { spec, warnings, unknown_numbers: v.unknownNumbers, model: modelLabel(call), created_by: me.id, outline: plan, outline_status: "approved", outline_approved_by: me.id, outline_approved_at: new Date().toISOString() };
    // 보탤 재료는 원장 사실만(공통 지식 조각 없음), 목표는 절이 선 평가내용 쪽만·규정을 넘은 평가내용은 안 보탬(evFillVolume), 1쪽 이하 지표는 보강 라운드 상한(evMinShape)
    const fillIn: MgFillInput = { card: card.data, known, quoteOnly, year, today: actuals.today, closed: v.closed, plan, dropped: v.droppedShapes, refs: [], volume: evFillVolume(evItemPages(p.unit.view), p.unit.view.pagesBasis), ...(p.unit.min ? { rounds: p.unit.min.fillRounds } : {}), subject: "unit" };
    const saved = await saveUnitFirstThenFill<MgFillRun>(
      supabase,
      p.unit.id,
      year,
      row,
      p.base,
      async () => {
        // 지표 작성 지침을 블록 요청 맨 앞에(2026-11-25 — 보강도 지표 지침을 따름). 경영관리 보강(writeMgDraftWork)은 lead 없이 그대로
        const run = await runMgFill(spec, fillIn, { prompts: p.unit.engine.sets.block.prompts, call: unitFillCall(p), t0: p.entryAt, firstMs, deadlineMs: fixDeadlineMs(), lead: p.unit.fillLead });
        if (!run) return null;
        const patch = mgFillPatch({ spec, warnings }, run, fillIn);
        return { patch: { spec: patch.spec, warnings: [...patch.warnings.filter((w) => !extra.includes(w)), ...unitWarnings(patch.spec, p)], unknown_numbers: patch.unknownNumbers }, value: run };
      },
      // 1차 저장 성공 직후 단계 「1차 초안 저장됨」(writeMgDraftWork와 같음)
      () => markAiPhase(supabase, ai.id, "first_saved"),
    );
    if (!saved.ok) {
      if (!saved.conflict) console.error("writeUnitDraft save", saved.message);
      return { ok: false, message: saved.conflict ? saved.message : "초안을 저장하지 못했습니다(권한을 확인해 주세요)." };
    }
    if (saved.second === "error") console.error("writeUnitDraft fill", saved.message);
    const note = reviseNote(revise);
    return { ok: true, message: `승인한 구성안대로 초안을 만들었습니다(${note ? `${note} 반영 · ` : ""}절 ${spec.mg?.parts.length ?? 0}개 · 블록 ${spec.blocks?.length ?? 0}개)${v.unknownNumbers.length ? ` — 근거에 없는 숫자 ${v.unknownNumbers.length}개(붉은 점선)를 원자료로 확인해 주세요` : ""}.${fillMessage(saved.value, saved.second, saved.message)}` };
  } catch (e) {
    return { ok: false, message: await logAiError(ai, "report_section", e) };
  }
}

// ---------------------------------------------------------------------------
// 분량 보강 다시(2026-12-07 — lib/reports/mg-fill-again.ts): 저장된 경영관리 카드·평가구분 지표 초안에 집필 뒤와 같은 분량 채움 보강(runMgFill)을 한 번 더.
// 서버 액션 actions.ts fillReportDraftAgain이 권한·잠금·초안·승인한 구성안을 보고 근거를 모은 뒤 부름. 작업 행(job fill, 기능 report_block)은 보강 내내 running —
// 동시 2건 한도에서 작업 행 + 블록 호출 한 건(runMgFill은 블록을 하나씩 부름). 저장은 시작할 때 읽은 updated_at 조건으로만(그 사이 사람이 고쳤으면 저장하지 않음)

/** 호출 기록 mode(작업 행 — 블록 호출은 fill+b{번호}) */
const fillAgainMode = (files: number) => `fill+again${files ? `+${files}f` : ""}`;

/**
 * 끝맺음(카드·지표 공용): 보탤 것 없음·저장·충돌·저장 실패 모두 작업 행을 ok로 끝맺음(AI 호출은 블록마다 따로 기록 — 작업 행에는 토큰을 적지 않아 사용량을 두 번 세지 않음, 걸린 시간만).
 * 예외는 부르는 쪽이 logAiError로 error 끝맺음. 결과 글은 집필 뒤 보강과 같은 fillMessage(저장했을 때)
 */
async function finishFillAgain(ai: AiReq, t0: number, run: MgFillRun | null, save: (run: MgFillRun) => Promise<{ saved: DraftSaveResult; unknown: number }>): Promise<ReportDraftState> {
  if (!run) {
    await ai.finish({ status: "ok", timings: { call: Date.now() - t0 } });
    return { ok: true, message: FILL_AGAIN_MSG.none };
  }
  const { saved, unknown } = await save(run);
  await ai.finish({ status: "ok", timings: { call: Date.now() - t0 } });
  if (!saved.ok) {
    if (!saved.conflict) console.error("fillDraftAgain save", saved.message);
    return { ok: false, message: isFinalLockError(saved.message) ? FINAL_DRAFT_LOCKED_MSG : saved.conflict ? FILL_AGAIN_MSG.conflict : FILL_AGAIN_MSG.saveError };
  }
  return { ok: true, message: `분량 보강을 다시 돌렸습니다.${fillMessage(run, "saved")}${unknown ? ` 근거에 없는 숫자 ${unknown}개(붉은 점선)를 원자료로 확인해 주세요.` : ""}` };
}

/**
 * 보강 입력의 집필 때 값 중 저장본에 없는 것: closed(코드가 원장 줄로 채운 절 — verifyMgDraft)는 「추진성과」 블록이 있는 절로 갈음(closedPartsOf — 까닭은 거기).
 * dropped(앱이 정리하며 뺀 블록 모양 — verifyMgDraft droppedShapes)는 저장본에서 알 수 없어 생략 — 그 블록도 빠진 블록 되살리기 후보가 되지만 받기 검사(원문 대조·근거 밖 숫자·모양)를 거침
 */
const againFixed = (d: FillAgainDraft) => ({ closed: closedPartsOf(d.spec), plan: d.plan });

/** 경영관리 카드 초안 분량 보강 다시 — 시작만 하고 돌려줌(근거·권한·잠금은 부르는 쪽이 prepareDraft로) */
export async function fillMgDraftAgain(p: Prepared, d: FillAgainDraft): Promise<ReportDraftState> {
  const b = await beginJob(p, "fill", fillAgainMode(p.files.length));
  if (!b.ok) return b;
  return launchReportJob(b, FILL_AGAIN_MSG.started, (r) => fillMgAgainWork(r, d));
}

/** 경영관리 카드 보강 다시 본문(after 안): 입력은 writeMgDraftWork의 fillIn과 같고(집필 결과 대신 저장본), 저장은 그 두 번째 저장과 같은 patch */
async function fillMgAgainWork(r: ReportJob, d: FillAgainDraft): Promise<ReportDraftState> {
  const p = r.p;
  const ai = r.ai;
  const t0 = Date.now();
  try {
    const fillIn: MgFillInput = { card: p.card.data, known: p.known, quoteOnly: p.quoteOnly, year: p.year, today: p.actuals.today, ...againFixed(d), refs: relevantRefs(p.kb), ...(p.promptKnown ? { promptKnown: p.promptKnown } : {}) };
    const run = await runMgFill(d.spec, fillIn, { prompts: reportBlockPromptsMg().prompts, call: fillCall(p), t0: p.entryAt, firstMs: FILL_AGAIN_FIRST_MS, deadlineMs: fixDeadlineMs() });
    return await finishFillAgain(ai, t0, run, async (got) => {
      const patch = mgFillPatch({ spec: d.spec, warnings: withoutFillWarnings(d.warnings) }, got, fillIn);
      const saved = await saveDraftRow(p.supabase, { cardId: p.card.id, year: p.year }, { spec: patch.spec, warnings: patch.warnings, unknown_numbers: patch.unknownNumbers }, d.version);
      return { saved, unknown: patch.unknownNumbers.length };
    });
  } catch (e) {
    return { ok: false, message: await logAiError(ai, "report_block", e) };
  }
}

/** 평가구분 지표 초안 분량 보강 다시 — 시작만 하고 돌려줌(근거·권한·확정 여부는 부르는 쪽이 prepareUnitDraft로) */
export async function fillUnitDraftAgain(p: UnitPrepared, d: FillAgainDraft): Promise<ReportDraftState> {
  const b = await beginUnitJob(p, "fill", fillAgainMode(p.files.length));
  if (!b.ok) return b;
  return launchUnitJob(b, FILL_AGAIN_MSG.started, (r) => fillUnitAgainWork(r, d));
}

/** 지표 보강 다시 본문(after 안): 입력·블록 요청 맨 앞 지표 작성 지침(lead)은 writeUnitDraftWork와 같고, 지표 경고는 지금 재료로 다시 셈(보강 전 초안의 지표 경고를 빼고 보강한 초안의 것으로) */
async function fillUnitAgainWork(r: UnitJob, d: FillAgainDraft): Promise<ReportDraftState> {
  const p = r.p;
  const ai = r.ai;
  const t0 = Date.now();
  try {
    const fillIn: MgFillInput = { card: p.card.data, known: p.known, quoteOnly: p.quoteOnly, year: p.year, today: p.actuals.today, ...againFixed(d), refs: [], volume: evFillVolume(evItemPages(p.unit.view), p.unit.view.pagesBasis), ...(p.unit.min ? { rounds: p.unit.min.fillRounds } : {}), subject: "unit" };
    const run = await runMgFill(d.spec, fillIn, { prompts: p.unit.engine.sets.block.prompts, call: unitFillCall(p), t0: p.entryAt, firstMs: FILL_AGAIN_FIRST_MS, deadlineMs: fixDeadlineMs(), lead: p.unit.fillLead });
    return await finishFillAgain(ai, t0, run, async (got) => {
      const extra = new Set(unitWarnings(d.spec, p));
      const patch = mgFillPatch({ spec: d.spec, warnings: withoutFillWarnings(d.warnings) }, got, fillIn);
      const warnings = [...patch.warnings.filter((w) => !extra.has(w)), ...unitWarnings(patch.spec, p)];
      const saved = await saveUnitDraft(p.supabase, p.unit.id, p.year, { spec: patch.spec, warnings, unknown_numbers: patch.unknownNumbers }, d.version);
      return { saved, unknown: patch.unknownNumbers.length };
    });
  } catch (e) {
    return { ok: false, message: await logAiError(ai, "report_block", e) };
  }
}
