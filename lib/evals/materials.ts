// 평가구분 지표 초안의 요청 재료 조립(순수) — 경영관리 엔진의 자료 블록 자리(MgEngineInput.materials, lib/ai/run.ts)에 넣는 글을 고정 순서로 만듦(핸드오프 §4.3, 계획 §4.3).
// 순서(재료 먼저 공통 → 개별, 지침은 재료 뒤): ① 평가구분 공통 파일(+ 지표 방식 줄) ② 지표 파일 ③ 확정 매칭 과제 원장(지표 재료 카드) ④ 평가 관점·올해 실적 ⑤ 평가구분 공통 지침 ⑥ 지표 작성 지침.
// 지침 두 자리를 재료 뒤·작업 요청(구성안 task·집필 승인된 구성안) 앞에 둠(2026-11-25 — 긴 문맥은 지시를 자료 뒤에 둘 때 더 잘 따름, 예전엔 맨 앞·공통 파일 뒤라 작업 요청과 17만 자 떨어짐).
// 요청 글에는 캐시 표지가 없어(시스템 글만 — 지표는 공통 지식 덩이 없음) 이 순서는 캐시에 영향이 없음.
// 사업 방식 지표(itemMode project)는 ④·⑤를 평가내용 묶음으로 나눔 — 묶음 0(지표 공통) → 평가내용 1·2…, 묶음마다 머리(items.group*) 아래 그 묶음의 파일과 원장 목록.
// ⑤의 원장 글은 지표 재료 카드(lib/evals/unit-card.ts evCardJson — 줄마다 출처 표지) 한 벌이고, ⑤ 카드 뒤 PDCA 뼈대·골격·⑥은 경영관리 자료 블록 함수(mgMaterialsPrompt)를 그대로 부름(엔진 함수 무변경).
// 자르지 않음 — 넘치면 부르는 쪽(AI 호출)이 BudgetError로 멈춤. 문구는 resources/prompts/report-draft-ev/request.md(조건·반복·셈만 여기).
// 파일 글은 모델이 읽는 모양으로만 정리(2026-11-26 — 숫자·인용 대조는 원문 그대로, known.ts·section.ts evidenceKey): ① HTML 표 평탄화(flattenHtmlTables — 공통 지식·작성지원 첨부와 같은 함수)
// ② 요청 때 절 나누기(views — lib/evals/file-sections.ts: 다른 지표 절을 빼고, 사업 방식 지표 파일은 평가내용 몫으로 나눠 그 묶음 아래에 같은 첨부 번호로 둠). 보기가 없으면 통째.

import { dataEnvelope, dataText } from "../ai/envelope.ts";
import { flattenHtmlTables } from "../knowledge/rich-text.ts";
import type { LooseJson } from "../loose-json.ts";
import { type PromptSet, fillFrom } from "../prompts/template.ts";
import type { YearActuals } from "../reports/actuals.ts";
import type { LensRef } from "../reports/lens.ts";
import { type MgDraftContext, mgMaterialsPrompt } from "../reports/mg-draft.ts";
import type { MgPart } from "../reports/mg-types.ts";
import { hasImageReadSpans } from "../reports/image-read-text.ts";
import type { ReportFile, ReportSource } from "../reports/section.ts";
import type { EvFileView } from "./file-sections.ts";
import { fileNoteOf, isEvalDocType } from "./files.ts";
import { type EvalGuides, guideBlocks } from "./guide.ts";
import { type EvFile, evNumberEvidence, evPlanTarget } from "./known.ts";
import type { MgItemPages } from "../reports/mg-draft.ts";
import { type EvLedger, type EvUnit, evBusiness, evItemPages, ledgerTag } from "./unit-card.ts";

/** 재료 조립 입력 — 파일은 이 지표 것 + 평가구분 공통 것만(다른 지표 파일이면 던짐), 원장은 확정 매칭만(confirmedLedgers) */
export interface EvMaterialsInput {
  unit: Pick<EvUnit, "id" | "name" | "evals" | "itemMode" | "planSubject" | "itemNotes">;
  guides: EvalGuides;
  files: readonly EvFile[];
  ledgers: readonly EvLedger[];
  /** 지표 재료 카드(evCardJson) */
  card: LooseJson;
  ctx: MgDraftContext;
  year: number;
  lens: LensRef[];
  actuals: YearActuals;
  /** 요청 때 절 나누기(파일 id → 보기, evFileViews). 없거나 그 파일이 없으면 통째 */
  views?: ReadonlyMap<string, EvFileView>;
  /**
   * 어느 요청의 자료 블록인가(구성안 outline · 집필 draft). 없으면 outline = 지금 글. draft면 ⑦ 타 기관 사례 파일은 첨부 줄(번호·이름·표지 files.note.peer.draft)만 남기고 본문을 뺌
   * (2026-11-27 XFILE C — ⑦은 숫자 근거가 아니고 구성안이 뽑은 재료 한 줄이 집필로 넘어감. 번호는 엔진 첨부 목록과 같아야 해 지킴)
   */
  stage?: "outline" | "draft";
}

/**
 * 요청 순서의 파일 목록(엔진 files 자리도 이 순서로 넘겨야 「[첨부 N]」 번호가 맞음): 평가구분 공통 파일(들어온 순) → 지표 파일(평가내용 번호 작은 순, 같으면 들어온 순).
 * 다른 지표 파일이 섞이면 던짐(지표 준비 함수가 거른 뒤 부름 — 금기 4와 같은 경계)
 */
export function evOrderFiles(files: readonly EvFile[], unitId: string): EvFile[] {
  for (const f of files) if (f.unitId !== null && f.unitId !== unitId) throw new Error(`다른 지표(${f.unitId})의 자료 파일입니다: ${f.name}`);
  const common = files.filter((f) => f.unitId === null);
  const own = files.map((f, i) => ({ f, i })).filter((x) => x.f.unitId === unitId);
  own.sort((a, b) => (a.f.evalNo ?? 0) - (b.f.evalNo ?? 0) || a.i - b.i);
  return [...common, ...own.map((x) => x.f)];
}

/**
 * 엔진 files 자리(DraftFile 모양 — 요청 순서 그대로). 숫자 근거 여부는 evNumberEvidence, 관계는 「이 지표 자료」 하나(표지는 재료 글이 따로 붙임).
 * 숫자 근거가 아닌 파일엔 근거 갈래(evRole — 구성안 정리 lib/reports/composition.ts unlinkedToNeed가 읽음): 계획 평가 지표(planSubject)의 계획 파일은 target(목표 근거 — 「자료 필요」로 가리지 않음),
 * 나머지는 reference(「연결하면 근거로 씀」이 아니라 「숫자 근거가 아닌 자료」 안내). 근거 파일엔 열쇠가 없음
 */
export function evDraftFiles(ordered: readonly EvFile[], planSubject = false): Array<{ id: string; kind: "eval"; name: string; text: string; relation: "card"; numberEvidence: boolean; evRole?: "target" | "reference" }> {
  return ordered.map((f) => {
    const numberEvidence = evNumberEvidence(f);
    const base = { id: f.id, kind: "eval" as const, name: f.name, text: f.text, relation: "card" as const, numberEvidence };
    return numberEvidence ? base : { ...base, evRole: evPlanTarget(f, planSubject) ? "target" : "reference" };
  });
}

/** 초안 근거 목록(spec.sources — 확정본이면 DB가 이 파일 지우기를 막음, M5 eval_material_locked). 요청에 넣은 파일 전부 */
export function evSources(ordered: readonly EvFile[]): ReportSource[] {
  return ordered.map((f) => ({ kind: "eval", id: f.id, name: f.name }));
}

/** 구성안 근거 자리(Composition.sources.eval) — evSources와 같은 파일 id */
export const evSourceIds = (ordered: readonly EvFile[]) => ordered.map((f) => f.id);

/**
 * 파일 하나의 표지 글(files.note.* — 없으면 「이 지표 자료(수치를 근거로 씀)」). 숫자 근거 파일에 확인 전 그림 판독 구간이 남았으면 「구간 수치는 AI가 그림을 보고 읽은 값 —
 * 써도 되며 확인 전으로 표시」(files.relation.imageRead — 카드 갈래 section.ts fileRelationText와 같은 절, 2026-12-07)
 */
function relationOf(p: PromptSet, f: EvFile, planSubject: boolean): string {
  const note = isEvalDocType(f.docType) ? fileNoteOf(f.docType, { planSubject, evidence: evNumberEvidence(f) }) : null;
  const base = fillFrom(p, "request", note ? `files.note.${note}` : "files.relation.card");
  return evNumberEvidence(f) && hasImageReadSpans(f.text) ? `${base} — ${fillFrom(p, "request", "files.relation.imageRead")}` : base;
}

/**
 * 평가내용 하나에 재료가 있는가 — 「자료 필요」 판정 하나(자료 블록 묶음 머리 evMaterialsPrompt·구성안 분량 안내 evVolumeItems 공용, 2026-11-24 표본 SG-3).
 * own = 이 지표 파일(평가구분 공통 파일은 안 셈). 사업 방식: 그 평가내용 번호의 파일이나 그 번호로만 확정한 원장(지표 공통 0 제외 — 묶음 0 몫), 또는 지표 공통 파일(eval_no 0 — 한 파일에
 * 여러 평가내용 몫이 함께 든 계획서 등, 2026-11-25 M-CE 보고 CE-10·11: 지표 파일 19건이 모두 0이라 평가내용 전부 「자료 필요」였음 — 공통 파일에서 그 평가내용 몫을 찾아 씀)이 있음.
 * 단 사업명 칸을 쓰는 지표(usesBusinessNames — SG-3 창의·선도처럼 평가담당이 사업을 지정)는 사업명이 없는 평가내용을 늘 「자료 필요」로(공통 파일이 있어도 AI가 사업을 고르지 않게).
 * 평가 기준 방식: 그 평가내용 번호나 지표 전체(0) 파일, 또는 그 번호나 지표 전체로 확정한 원장이 있음(평가 기준 방식은 자료 블록을 평가내용별로 나누지 않아 지표 전체 재료가 모든 평가내용 몫)
 */
export function evItemHasMaterial(unit: Pick<EvUnit, "itemMode" | "itemNotes" | "evals">, no: number, own: readonly EvFile[], ledgers: readonly EvLedger[]): boolean {
  if (unit.itemMode === "project") {
    if (!unit.evals.some((e) => e.no === no) || (usesBusinessNames(unit) && !evBusiness(unit, no))) return false;
    return evItemOwnMaterial(no, own, ledgers) || own.some((f) => (f.evalNo ?? 0) === 0);
  }
  return own.some((f) => [0, no].includes(f.evalNo ?? 0)) || ledgers.some((l) => !l.evalNos.length || l.evalNos.includes(0) || l.evalNos.includes(no));
}

/** 사업 방식에서 그 평가내용 번호로 올린 파일이나 그 번호로만 확정한 원장이 있는가(지표 공통 0은 안 셈 — 묶음 머리 items.group·items.group.shared 가르기) */
const evItemOwnMaterial = (no: number, own: readonly EvFile[], ledgers: readonly EvLedger[]) => own.some((f) => (f.evalNo ?? 0) === no) || ledgers.some((l) => l.evalNos.includes(no) && !l.evalNos.includes(0));

/** 사업명 칸을 쓰는 사업 방식 지표인가(설정 item_notes에 사업명이 하나라도 있음 — SG-3). 하나도 없으면(CE-10·11) 평가내용 제목이 곧 대상(성과지표)이라 사업명을 요구하지 않음 */
const usesBusinessNames = (unit: Pick<EvUnit, "itemNotes">) => Object.values(unit.itemNotes ?? {}).some((n) => Boolean(n?.title?.trim()));

/**
 * 구성안 분량 안내의 평가내용별 쪽(엔진 engine.volume.items — evItemPages에 재료 없는 평가내용 표지 need, mg-draft.ts mgVolumePrompt가 그 쪽을 뺌).
 * 재료 있는 평가내용이 하나도 없으면 표지를 달지 않음(지금 셈 — 배정 쪽 전체). files는 이 지표·공통 파일 모두 받아 이 지표 것만 셈
 */
export function evVolumeItems(unit: EvUnit, files: readonly EvFile[], ledgers: readonly EvLedger[]): MgItemPages[] {
  const items = evItemPages(unit);
  const own = files.filter((f) => f.unitId !== null);
  const has = new Set(items.filter((it) => evItemHasMaterial(unit, it.no, own, ledgers)).map((it) => it.no));
  return has.size ? items.map((it) => (has.has(it.no) ? it : { ...it, need: true })) : items;
}

/**
 * 재료가 있는데(evItemHasMaterial) 구성안에 절이 하나도 없는 평가내용(막힘 — warning-levels.ts 규칙, 2026-11-25 사용자 결정: 재료 있는 평가내용을 「자료 필요」로 비우지 않음 —
 * 표본 a5 CE-5: 올해 실적이 없다고 평가내용 2(2쪽)를 비워 5쪽 중 2.8쪽). 경고만 냄(다시 만들기는 사람이 — AI 호출을 늘리지 않음).
 * 앞머리 「재료:」는 저장된 구성안 경고에서 화면·절 다시 짜기·사람 편집이 이어받는 앞머리(편집은 절을 더하지 못해 이어받아도 맞음). files는 이 지표·공통 파일 모두 받아 이 지표 것만 셈
 */
export function evEmptyItemWarnings(parts: readonly Pick<MgPart, "evalNo">[], unit: Pick<EvUnit, "itemMode" | "itemNotes" | "evals">, files: readonly EvFile[], ledgers: readonly EvLedger[]): string[] {
  const own = files.filter((f) => f.unitId !== null);
  return unit.evals
    .filter((e) => evItemHasMaterial(unit, e.no, own, ledgers) && !parts.some((p) => p.evalNo === e.no))
    .map((e) => `재료: 평가내용 ${e.no}에 재료(지표 파일·확정 매칭 원장)가 있는데 구성안에 절이 없습니다 — 구성안을 다시 만들어 주세요.`);
}

/** ⑦ 타 기관 사례(자료 종류 — lib/evals/files.ts EVAL_DOC_TYPES). 집필 자료 블록에서 본문을 뺌(stage draft — 요청 크기 어림 lib/evals/estimate.ts도 같은 판정) */
export const PEER_DOC_TYPE = 7;

/** 원장 목록 한 줄(코드가 만드는 자료 줄 — 출처 표지·과제명·부서) */
const ledgerLine = (l: EvLedger, itemMode: EvUnit["itemMode"]) => `- ${ledgerTag(l, itemMode)} ${dataText(l.title)}${l.team ? ` · ${dataText(l.team)}` : ""}`;

/**
 * 자료 블록 글(구성안·집필 공용). files를 주면(엔진이 넘긴 요청 순 첨부) 개수·이름이 input.files(evOrderFiles 순)와 같은지 확인 — 다르면 번호가 어긋나므로 던짐.
 * 사업 방식 묶음 머리(evItemHasMaterial): 그 묶음에 파일·원장이 있으면 「평가내용 N — 사업명(없으면 평가내용 제목)」, 그 묶음은 비었지만 지표 공통 파일이 있으면 「지표 공통 재료에서 이 평가내용 몫」(items.group.shared),
 * 아니면 「재료 없음 — 자료 필요」(그 묶음 파일은 번호를 지키려고 그대로 적음).
 * 묶음 0(지표 공통)은 재료가 있을 때만
 */
export function evMaterialsPrompt(p: PromptSet, input: EvMaterialsInput, files?: readonly ReportFile[]): string {
  const ordered = evOrderFiles(input.files, input.unit.id);
  if (files && (files.length !== ordered.length || files.some((f, i) => f.name !== ordered[i].name))) throw new Error("재료 파일 순서가 요청 첨부 순서와 다릅니다");
  const r = (key: string, vars: Record<string, string | number> = {}) => fillFrom(p, "request", key, vars);
  const { unit } = input;
  const project = unit.itemMode === "project";
  const out: string[] = [];
  const section = (...lines: Array<string | null | undefined | false>) => {
    const xs = lines.filter((x): x is string => Boolean(x));
    if (!xs.length) return;
    if (out.length) out.push("");
    out.push(...xs);
  };
  const num = new Map(ordered.map((f, i) => [f.id, i + 1]));
  const views = input.views ?? new Map<string, EvFileView>();
  const body = (text: string) => dataEnvelope("attachment", flattenHtmlTables(text));
  const trimmed = (f: EvFile) => {
    const n = views.get(f.id)?.removed.length ?? 0;
    return n ? r("files.trimmed", { count: n }) : null;
  };
  // 집필 요청의 ⑦ 타 기관 사례(stage draft): 첨부 줄 하나만(본문·뺀 절 표지 없음 — 사업 방식 몫으로 나뉜 파일도 처음 나오는 묶음에 한 줄)
  const peerOnly = (f: EvFile) => input.stage === "draft" && f.docType === PEER_DOC_TYPE;
  const item = (f: EvFile) => r("files.item", { n: num.get(f.id)!, name: dataText(f.name), relation: peerOnly(f) ? r("files.note.peer.draft") : relationOf(p, f, unit.planSubject) });
  // 나누지 않은 파일 한 벌(다른 지표 절을 뺀 글이면 그 글)
  const wholeText = (f: EvFile) => viewText(f, views.get(f.id));
  const fileLines = (fs: readonly EvFile[]) => fs.flatMap((f) => (peerOnly(f) ? [item(f)] : [item(f), trimmed(f), body(wholeText(f))].filter((x): x is string => x !== null)));
  // 평가내용 몫으로 나눈 파일의 몫 한 벌(같은 첨부 번호 — 번호 0 몫에만 뺀 절 표지)
  const partLines = (x: { f: EvFile; evalNo: number; text: string }) => [
    r("files.item.part", { n: num.get(x.f.id)!, name: dataText(x.f.name), relation: relationOf(p, x.f, unit.planSubject), part: x.evalNo ? r("files.part.item", { no: x.evalNo }) : r("files.part.rest") }),
    ...(x.evalNo === 0 && trimmed(x.f) ? [trimmed(x.f)!] : []),
    body(x.text),
  ];
  const guides = guideBlocks(p, input.guides);
  const common = ordered.filter((f) => f.unitId === null);
  const own = ordered.filter((f) => f.unitId !== null);

  // ① 평가구분 공통 파일(첨부 머리는 파일이 있을 때 한 번)
  if (ordered.length) section(r("files.head", { count: ordered.length }));
  if (common.length) section(r("files.common.head", { count: common.length }), ...fileLines(common));
  // 지표 방식
  section(project ? r("mode.project") : null, unit.planSubject ? r("mode.planSubject") : null);
  // ②·③ 지표 파일 · 확정 매칭 과제 원장
  if (!project) {
    if (own.length) section(r("files.unit.head", { count: own.length }), ...fileLines(own));
    if (input.ledgers.length) section(r("ledgers.head", { count: input.ledgers.length }), ...input.ledgers.map((l) => ledgerLine(l, unit.itemMode)));
    // 재료 없는 평가내용 표지(2026-11-25 사용자 결정 — 구성안이 절 없이 「자료 필요」로 둘 수 있는 평가내용을 AI가 알게). 재료 있는 평가내용이 하나도 없거나(공통 파일만) 계획 평가 지표(계획이 공통 파일)면 달지 않음
    const bare = unit.planSubject ? [] : unit.evals.filter((e) => !evItemHasMaterial(unit, e.no, own, input.ledgers));
    if (bare.length < unit.evals.length) section(...bare.map((e) => r("items.group.none", { no: e.no, title: dataText(e.title) })));
  } else {
    if (own.length) section(r("files.unit.head", { count: own.length }));
    if (input.ledgers.length) section(r("ledgers.head", { count: input.ledgers.length }));
    const titles = new Map(unit.evals.map((e) => [e.no, e.title]));
    // 몫 단위 지표 파일: 나눈 파일은 몫마다(가상 평가내용 번호), 아니면 한 벌. 「자료 필요」 판정도 이 몫으로(나눈 파일의 번호 0 몫은 빈 글이어도 남아 공통 재료 판정이 예전과 같음)
    const slices = own.flatMap((f) => {
      const v = views.get(f.id);
      return v?.split ? v.parts.map((x) => ({ f, evalNo: x.evalNo, text: x.text, split: true })) : [{ f, evalNo: f.evalNo ?? 0, text: wholeText(f), split: false }];
    });
    const ownItems = slices.map((x) => ({ ...x.f, evalNo: x.evalNo, text: x.text }));
    const peerShown = new Set<string>();
    const peerLine = (f: EvFile) => {
      if (peerShown.has(f.id)) return [];
      peerShown.add(f.id);
      return [item(f)];
    };
    const sliceLines = (no: number) =>
      slices.filter((x) => x.evalNo === no && (!x.split || x.text.trim())).flatMap((x) => (peerOnly(x.f) ? peerLine(x.f) : x.split ? partLines(x) : [item(x.f), trimmed(x.f), body(x.text)].filter((y): y is string => y !== null)));
    const slots = [...new Set([0, ...unit.evals.map((e) => e.no), ...slices.map((x) => x.evalNo)])].sort((a, b) => a - b);
    for (const no of slots) {
      const fl = sliceLines(no);
      const ls = input.ledgers.filter((l) => (no === 0 ? !l.evalNos.length || l.evalNos.includes(0) : l.evalNos.includes(no) && !l.evalNos.includes(0)));
      if (no === 0) {
        if (fl.length > 0 || ls.length > 0) section(r("items.group.common"), ...fl, ...ls.map((l) => ledgerLine(l, unit.itemMode)));
        continue;
      }
      const business = evBusiness(unit, no);
      const title = dataText(business ?? titles.get(no) ?? "평가내용 없음");
      // 재료 있음 + 이 평가내용 전용 파일(몫)·원장이 없음 = 지표 공통 파일 몫만(items.group.shared — 공통 재료에서 이 평가내용 몫을 찾아 씀)
      const head = !evItemHasMaterial(unit, no, ownItems, input.ledgers) ? "items.group.none" : evItemOwnMaterial(no, ownItems, input.ledgers) ? "items.group" : "items.group.shared";
      section(r(head, { no, title }), ...fl, ...ls.map((l) => ledgerLine(l, unit.itemMode)));
    }
  }
  // ③ 지표 재료 카드(원장 줄) → PDCA 뼈대 → 전년 골격 → ④ 올해 실적 → 평가 관점(경영관리 자료 블록 그대로 — 전년 절 글·첨부는 위에서 넣어 빈 목록)
  section(mgMaterialsPrompt(p, input.card, input.ctx, input.year, [], [], input.lens, input.actuals));
  // ⑤ 평가구분 공통 지침 → ⑥ 지표 작성 지침(재료 뒤 — 바로 다음이 작업 요청)
  section(guides.kind);
  section(guides.indicator);
  return out.join("\n");
}

/** 엔진 자료 블록 함수(MgEngineInput.materials) — 엔진이 넘긴 첨부(요청 순)와 평가내용을 받음(평가내용은 쓰지 않음 — 전년 절 글이 없고 재료는 묶음으로 다 넣음) */
export function evMaterials(p: PromptSet, input: EvMaterialsInput): (files: ReportFile[], evals: number[]) => string {
  return (files) => evMaterialsPrompt(p, input, files);
}

/** 보기를 적용한 파일 글(몫을 이음 — 보기가 없으면 원문) */
const viewText = (f: Pick<EvFile, "text">, v?: EvFileView) => v?.parts.map((x) => x.text).join("\n") ?? f.text;

/** 모델이 읽는 파일 글(절 나누기 + 표 평탄화 — 자료 블록 봉투 안 글과 같은 정리). 화면 재료 목록 글자 수·재료 크기가 씀 */
export const evModelText = (f: Pick<EvFile, "text">, v?: EvFileView) => flattenHtmlTables(viewText(f, v));

/** 재료 크기 어림(자료 블록 글자 수 — 화면 막대·요청 전 안내용. 자르지 않음) */
export const evMaterialChars = (p: PromptSet, input: EvMaterialsInput) => evMaterialsPrompt(p, input).length;
