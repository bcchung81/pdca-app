// 평가구분 지표 초안의 숫자 근거(순수) — 만들 때(지표 준비 함수)와 저장 초안 다시 셀 때(draft-recount)가 같은 함수 하나로 근거 글을 만듭니다(핸드오프 §4.3).
// 근거로 인정: 숫자 근거인 자료 파일(lib/evals/files.ts materialIsEvidence — 칸·종류·스캔·그림 설명 글) + 확정 매칭 원장 글(계량지표 목표·예상 칸, 추진성과 정량 칸 전체, 정성 칸 기대 수치 줄,
// 계획 칸(주요사업 [Plan] 조치 및 개선방향·경영관리 '26년 개선방안), '25 지적 칸을 뺀 글 — unit-card.ts evLedgerEvidence). 지적 칸 글은 인용 대조에만(2026-12-09).
// 원장 목표 근거(모든 지표 — 2026-11-24 사용자 결정): 원장에서 뺀 목표·기대성과 글(ledgerTargets)은 지표 재료 카드에 「목표(근거 아님)」 표지로 남아 목표 자리에 쓰면 없는 숫자가 아니고, 완료형 문장에 쓰면 plan-check.ts가 경고.
// 인용 대조에만: 근거가 아닌 파일(지침·계획·전년 평가 결과·타 기관 사례·근거를 끈 파일)과 평가 관점(지표정의·평가기준·전년 평가의견 — 의견 속 수치는 근거 아님).
// 계획 평가 지표(planSubject — 결정 Q9)만: 계획 자료(종류 ③) 글은 「목표 근거」(planKnown) — 없는 숫자로 칠하지 않되, 완료형 문장에 쓰면 plan-check.ts가 경고.
// 지침(평가구분 공통·지표)은 근거가 아니고 인용 대조에도 넣지 않음(lib/evals/guide.ts).

import { inspectionCardText } from "../ai/inspect.ts";
import { isDescribedText } from "../ai/describe.ts";
import type { LooseJson } from "../loose-json.ts";
import type { LensRef } from "../reports/lens.ts";
import { materialIsEvidence } from "./files.ts";
import { type EvUnit, evCardJson, evLedger, evLedgerEvidence } from "./unit-card.ts";

/** 자료 파일 한 건(eval_materials 행 + 요청 때 읽은 전체 글) */
export interface EvFile {
  /** eval_materials.id */
  id: string;
  name: string;
  text: string;
  docType: number;
  isEvidence: boolean;
  scanned: boolean;
  /** null = 평가구분 공통 파일 */
  unitId: string | null;
  /** 0 = 지표 전체(또는 공통), 1~ = 평가내용 번호(사업 방식 지표 파일). 없으면 0(다시 세기 재료 UnitRecountFile에는 없음 — 숫자 근거에는 안 씀) */
  evalNo?: number;
}

/** 요청 때 숫자 근거인 파일인가(materialIsEvidence와 같은 판정 — 읽은 글이 그림 설명이면 아님) */
export const evNumberEvidence = (f: Pick<EvFile, "docType" | "isEvidence" | "scanned" | "text">) => materialIsEvidence({ doc_type: f.docType, is_evidence: f.isEvidence, scanned: f.scanned, parsed_text: f.text });

/** 계획 평가 지표에서 목표 근거로 쓰는 계획 파일인가(종류 ③ · 스캔 아님 · 그림 설명 글 아님). planSubject가 아니면 늘 거짓 */
export const evPlanTarget = (f: Pick<EvFile, "docType" | "scanned" | "text">, planSubject: boolean) => planSubject && f.docType === 3 && !f.scanned && !isDescribedText(f.text);

export interface EvKnown {
  /** 숫자 대조 근거 글(근거 파일 + 확정 매칭 원장 글) */
  known: string;
  /** 목표 근거 글(planSubject 지표의 계획 파일만 — 아니면 빈 글) */
  planKnown: string;
  /** 원장 목표 근거 글(확정 매칭 원장의 계량지표 목표·예상 칸·추진성과 정량 칸 전체·정성 칸 기대 수치 줄·계획 칸 — 모든 지표. 엔진 숫자 대조에는 지표 재료 카드의 줄로 들어감) */
  ledgerTargets: string;
  /** 인용 대조에만 쓰는 글(근거 아닌 파일 + 평가 관점 + 원장의 목표·기대 수치 글 + 원장의 '25 지적 칸 글) */
  quoteOnly: string;
}

/**
 * 숫자 근거 세 벌. ledgers는 확정 매칭 원장만 넘김(lib/evals/unit-card.ts confirmedLedgers) — 원장 글은 월간 점검이 카드를 푸는 글(inspectionCardText, 칸 전부)이라
 * 지표 재료 카드(evCardJson — 일부 칸만)보다 넓음. 단 원장의 목표·기대성과(evLedgerEvidence targets)는 실적 근거가 아니라 목표 근거(ledgerTargets)·인용 대조에 둠.
 * 평가 관점 중 실사 묶음(survey)은 경평 초안 규칙(draftEvidence)처럼 숫자 근거, 나머지는 인용 대조만
 */
export function evKnown(input: { files: readonly EvFile[]; ledgers: ReadonlyArray<{ data: LooseJson }>; lens?: readonly LensRef[]; planSubject: boolean }): EvKnown {
  const lens = input.lens ?? [];
  const evidence = input.files.filter(evNumberEvidence);
  const plan = input.files.filter((f) => evPlanTarget(f, input.planSubject));
  const rest = input.files.filter((f) => !evNumberEvidence(f) && !evPlanTarget(f, input.planSubject));
  const ledgers = input.ledgers.map((l) => evLedgerEvidence(l.data ?? {}));
  return {
    known: [...evidence.map((f) => f.text), ...ledgers.map((l) => inspectionCardText(l.data)), ...lens.filter((x) => x.group === "survey").map((x) => x.text)].join("\n"),
    planKnown: plan.map((f) => f.text).join("\n"),
    ledgerTargets: ledgers.flatMap((l) => l.targets).join("\n"),
    quoteOnly: [...rest.map((f) => f.text), ...lens.filter((x) => x.group !== "survey").map((x) => x.text), ...ledgers.flatMap((l) => l.targets), ...ledgers.flatMap((l) => l.quotes)].join("\n"),
  };
}

/**
 * 만들 때 = 다시 셀 때의 조립 하나(창 D lib/reports/draft-recount-queries.ts UnitKnownBuild 자리 — recountUnitStored(…, evBuild)).
 * 재료(UnitRecountInputs 모양: 지표 설정 보기·파일·원장)를 받아 엔진 숫자 대조 글(evEngineKnown)과 지표 재료 카드(evCardJson)를 냄. 지표 준비 함수도 같은 재료 모양으로 이것을 부름.
 * 원장은 확정 매칭만 넘김(만들 때 confirmedLedgers, 다시 셀 때 spec.ev.cards). 평가 관점은 인용 대조에만 들어가 숫자 근거에 영향이 없어 받지 않음. 지표 설정이 없으면 던짐(다시 세기는 「확인 불가」로 받음)
 */
export function evBuild(x: {
  unit: EvUnit | null;
  files: readonly EvFile[];
  ledgers: ReadonlyArray<Parameters<typeof evLedger>[0]>;
}): { known: string; card: LooseJson } {
  if (!x.unit) throw new Error("지표 설정을 읽지 못함");
  const ledgers = x.ledgers.map(evLedger);
  return { known: evEngineKnown(evKnown({ files: x.files, ledgers, planSubject: x.unit.planSubject })), card: evCardJson(x.unit, ledgers) };
}

/**
 * 다시 세기의 조립 — evBuild와 같되 「AI에 보내지 않음」으로 바꾼 근거 파일을 만들 때(prepareUnitDraft)처럼 뺌. excluded = 그 파일 id.
 * null이면(그 칸을 읽지 못함) 던짐 — 다시 세기가 「없는 숫자 확인 불가」(막힘)로 받음
 */
export const evBuildWithout =
  (excluded: ReadonlySet<string> | null) =>
  (x: Parameters<typeof evBuild>[0]): ReturnType<typeof evBuild> => {
    if (!excluded) throw new Error("「AI에 보내지 않음」 파일을 읽지 못함");
    return evBuild(excluded.size ? { unit: x.unit, files: x.files.filter((f) => !excluded.has(f.id)), ledgers: x.ledgers } : x);
  };

/** 전년 자료 종류(④ 전년 보고서 ⑤ 전년 평가 결과 ⑥ 실사 질의응답 — 실사는 지난 평가 때 답변이라 그 값은 전년 이전 시점). 근거 칸과 관계없이 시점만 가름 */
export const EV_PRIOR_DOC_TYPES: readonly number[] = [4, 5, 6];

/**
 * 숫자의 시점 출처 두 벌(제목 수치 시점 경고 — engine.ts evTitleTimingWarnings): prior = 전년 자료 종류(EV_PRIOR_DOC_TYPES) 파일 글,
 * other = 그 밖의 파일 글(실적·계획·지침·타 기관 — 근거 여부와 관계없이) + 확정 매칭 원장 글 전부(목표·기대성과 칸 포함 — inspectionCardText).
 * other에도 있는 숫자는 출처를 가를 수 없어 경고하지 않음(오탐 줄이기). 지표 재료 카드는 부르는 쪽이 따로 넘김
 */
export function evYearSources(x: { files: readonly EvFile[]; ledgers: ReadonlyArray<{ data: LooseJson }> }): { prior: string; other: string } {
  const prior = x.files.filter((f) => EV_PRIOR_DOC_TYPES.includes(f.docType));
  const other = x.files.filter((f) => !EV_PRIOR_DOC_TYPES.includes(f.docType));
  return { prior: prior.map((f) => f.text).join("\n"), other: [...other.map((f) => f.text), ...x.ledgers.map((l) => inspectionCardText(l.data ?? {}))].join("\n") };
}

/**
 * 엔진 숫자 대조에 넘기는 근거 글(Prepared.known 자리) = 근거 + 목표 근거 — 계획 평가 지표의 목표 숫자를 「없는 숫자」로 칠하지 않음(대신 plan-check.ts가 완료형을 봄).
 * 원장 목표 근거(ledgerTargets)는 넣지 않음 — 지표 재료 카드(evCardJson)에 표지 줄로 있어 엔진이 카드 숫자로 셈(만들 때·다시 셀 때 모두 evBuild의 card)
 */
export const evEngineKnown = (k: EvKnown) => [k.known, k.planKnown].filter(Boolean).join("\n");
