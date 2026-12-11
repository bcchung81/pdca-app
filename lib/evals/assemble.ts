// 평가구분 지표 초안의 재료 순수 조립(2026-11-27 XFILE 0단계 — app/(app)/evals/prepare-unit.ts prepareUnitDraft에서 바이트 불변으로 뽑아냄).
// DB에서 읽은 값(지표·평가구분 설정·읽은 자료 파일·확정 매칭 원장·같은 평가구분 지표)을 받아 요청 재료 전부를 만듦: 요청 순서 파일·절 나누기 보기·몫 파일·지표 재료 카드·숫자 근거·
// 맥락·올해 실적·평가 관점·엔진 값(묶음·자료 블록 함수·상한·분량)·초안 근거 목록. 준비 함수(서버)와 요청 크기 어림(lib/evals/estimate.ts)이 같은 함수를 써야 어림 = 실제 요청.
// 입출력 없음(프롬프트 묶음 읽기만 — lib/prompts/sets.ts). 고른 자료의 거르기·「AI에 보내지 않음」 빼기·글 읽기는 부르는 쪽이 함(파일의 unitId = 이 지표 관점 값 — null 공통·이 지표 id).

import { isDescribedText } from "../ai/describe.ts";
import { PARSER_VERSION } from "../ai/material-text.ts";
import type { MgEngineInput, MgEngineSets } from "../ai/run.ts";
import { reportBlockPromptsEv, reportDraftPromptsEv, reportOutlinePromptsEv } from "../prompts/sets.ts";
import type { YearActuals } from "../reports/actuals.ts";
import type { EvDraftMeta } from "../reports/draft-recount.ts";
import type { LensRef } from "../reports/lens.ts";
import type { MgDraftContext } from "../reports/mg-draft.ts";
import type { MgLimits } from "../reports/mg-outline.ts";
import type { ReportSource } from "../reports/section.ts";
import type { LooseJson } from "../loose-json.ts";
import { type EvMinShape, evFillVolume, evEqPages, evLimits, evMinShape } from "./engine.ts";
import { type EvFileView, type EvSibling, evFileViews, evViewFiles } from "./file-sections.ts";
import { evItemsMeta } from "./changed.ts";
import { guideFillLead, guideHash } from "./guide.ts";
import { type EvFile, type EvKnown, evBuild, evKnown, evNumberEvidence } from "./known.ts";
import { evalLens } from "./lens.ts";
import { evDraftFiles, evMaterials, evOrderFiles, evVolumeItems } from "./materials.ts";
import type { PageFormat } from "./page-format.ts";
import type { KindSettingsView, UnitSettingsView } from "./settings.ts";
import { type EvLedger, evActuals, evContext, evItemPages, evThemeCount, readLedgerTag } from "./unit-card.ts";

/** 자료 파일의 읽은 판(spec.sources stamp — 판 + 읽은 글자 수, 「집필 뒤 재료가 바뀜」이 지금 행과 대조) */
export const fileStamp = (parserVersion: string | null, chars: number | null) => `${parserVersion ?? ""}#${chars ?? ""}`;

/** 조립 입력(DB에서 읽은 값) */
export interface EvAssembleInput {
  view: UnitSettingsView;
  /** 평가구분 설정(없으면 null — 판형 없음·공통 지침 없음) */
  kindView: KindSettingsView | null;
  /** 평가 관점의 지적 재료 — unit = 지표 행 findings, kind = 평가구분 meta.findings(원문 값 그대로) */
  findings: { unit: unknown; kind: unknown };
  /** 읽은 자료 파일(이 지표 관점 unitId — 순서는 상관없음, evOrderFiles로 줄 세움) */
  files: readonly EvFile[];
  /** 확정 매칭 원장만 */
  ledgers: EvLedger[];
  /** 같은 평가구분·같은 해 활성 지표(절 나누기 대조 — 못 읽었으면 빈 목록) */
  sibs: EvSibling[];
  /** 올해 실적 기준일(YYYY-MM-DD — lib/format.ts isoDay) */
  today: string;
  year: number;
}

/** 조립 결과 — 준비 함수가 UnitPrepared·UnitCtx 칸에 그대로 옮김 */
export interface EvAssembled {
  /** 지표 id(view.id) */
  unitId: string;
  format: PageFormat;
  /** 판형 값을 못 읽은 알림(집필 경고 notes 앞자리) */
  notes: string[];
  /** 요청 순서 파일(공통 → 지표) */
  files: EvFile[];
  views: Map<string, EvFileView>;
  itemFiles: EvFile[];
  /** 지표 재료 카드(evCardJson) */
  card: LooseJson;
  /** 숫자 근거 글(evBuild known) */
  known: string;
  k: EvKnown;
  mg: MgDraftContext;
  actuals: YearActuals;
  lens: LensRef[];
  /** 구성안·블록·보강 엔진 값(자료 블록 stage 없음 = outline) */
  engine: MgEngineInput & { sets: Required<MgEngineSets>; limits: MgLimits };
  /** 집필 엔진 값(자료 블록 stage draft — ⑦ 타 기관 사례 본문을 뺀 글) */
  engineDraft: MgEngineInput & { sets: Required<MgEngineSets>; limits: MgLimits };
  min: EvMinShape | null;
  fillLead?: string;
  meta: EvDraftMeta;
  /** 엔진 첨부(요청 「[첨부 N]」 순서 = 재료 글 순서) */
  draftFiles: Array<Omit<ReturnType<typeof evDraftFiles>[number], "kind"> & { kind: "card" }>;
  /** 호출 기록 mode */
  mode: string;
  /** 초안 spec.sources의 자료 파일 줄(eval — 읽은 판 stamp·숫자 근거 여부 evidence) */
  sources: ReportSource[];
}

/** 지표 재료 조립(prepareUnitDraft의 순수 부분 — 같은 입력이면 같은 요청 글) */
export function evAssemble(input: EvAssembleInput): EvAssembled {
  const { view, kindView, ledgers, sibs, today, year } = input;
  const notes: string[] = [];
  if (kindView?.pageFormatBroken) notes.push("판형: 평가구분 판형 값을 읽지 못해 화면 판면 기준으로 분량을 어림했습니다 — 지표 설정을 확인해 주세요.");
  const format: PageFormat = kindView?.pageFormat ?? {};
  const files = evOrderFiles(input.files, view.id);

  // 요청 때 절 나누기(모델이 읽는 글만 — 숫자 근거·인용 대조는 원문 files 그대로). 같은 평가구분 지표를 못 읽으면 통째
  const views = evFileViews(files, view, sibs);
  const itemFiles = evViewFiles(files, views);

  // 엔진 입력(lib/evals/unit-card.ts·lens.ts·materials.ts·engine.ts — 회차 3 창 C 순서)
  const made = evBuild({ unit: view, files, ledgers });
  const card = made.card;
  // 추진성과 원장 보강은 그 평가내용 줄만·표지 걷기(readLedgerTag), 전체 분량 경고는 보강 목표와 같은 셈(evFillVolume — 절이 선 평가내용만)
  const mg: MgDraftContext = { ...evContext({ unit: view, ledgers, format }), ledgerTag: readLedgerTag, volume: evFillVolume(evItemPages(view), view.pagesBasis), subject: "unit", ...(view.pagesBasis ? { basis: view.pagesBasis } : {}) };
  const actuals = evActuals(ledgers, today, view.itemMode);
  const lens = evalLens({ ...view, findings: input.findings.unit }, { findings: input.findings.kind });
  const k = evKnown({ files, ledgers, lens, planSubject: view.planSubject });
  const sets = { draft: reportDraftPromptsEv(), outline: reportOutlinePromptsEv(), block: reportBlockPromptsEv() };
  const themes = evThemeCount(view);
  const limits = evLimits(view.evals.length, themes, evEqPages(view.pages, mg.pageMm));
  const min = evMinShape(view.pages ?? 0, themes);
  const materialsInput = { unit: view, guides: { kindGuide: kindView?.guide ?? null, indicatorGuide: view.guide }, files, ledgers, card, ctx: mg, year, lens, actuals, views };
  const engine = {
    sets,
    materials: evMaterials(sets.draft.prompts, materialsInput),
    limits,
    // 평가내용별 쪽 — 재료 없는 평가내용(「자료 필요」 — 자료 블록 묶음 머리와 같은 판정)은 구성안 분량 안내의 쪽 합·줄에서 뺌(evVolumeItems need)
    volume: { items: evVolumeItems(view, itemFiles, ledgers), ...(min ? { min: { themes: min.themes, blocks: min.blocks } } : {}) },
  };
  const engineDraft = { ...engine, materials: evMaterials(sets.draft.prompts, { ...materialsInput, stage: "draft" }) };
  const meta: EvDraftMeta = {
    cards: ledgers.map((l) => ({ id: l.id, rev: Number(l.dataRev ?? 0), ...(l.evalNos[0] ? { evalNo: l.evalNos[0] } : {}) })),
    ...(view.pages !== null ? { pages: view.pages } : {}),
    guides: { kind: guideHash(kindView?.guide), unit: guideHash(view.guide) },
    items: evItemsMeta(view.evals),
  };
  // 엔진 첨부(요청 「[첨부 N]」 순서 = 재료 글 순서). kind는 AI 호출 글에 안 쓰여 card로 둠(draft-prepare.ts mgAiFiles와 같음) — 초안 근거 목록은 sources(eval)
  const draftFiles = evDraftFiles(files, view.planSubject).map((f) => ({ ...f, kind: "card" as const }));
  const mode = `ev${files.length ? `+${files.length}f` : ""}+${ledgers.length}led${lens.length ? `+${lens.length}lens` : ""}`;
  return {
    unitId: view.id,
    format,
    notes,
    files,
    views,
    itemFiles,
    card,
    known: made.known,
    k,
    mg,
    actuals,
    lens,
    engine,
    engineDraft,
    min,
    fillLead: guideFillLead(sets.draft.prompts, view.guide),
    meta,
    draftFiles,
    mode,
    // evidence = 쓸 때 숫자 근거 여부(「근거 여부 바뀜」 — changed.ts). 옛 그림 설명 글은 칸과 관계없이 근거가 아니라 지금 칸 판정과 견줄 수 없어 남기지 않음(다시 읽으면 「다시 읽음」 줄)
    sources: files.map((f) => ({ kind: "eval", id: f.id, name: f.name, stamp: fileStamp(PARSER_VERSION, f.text.length), ...(isDescribedText(f.text) ? {} : { evidence: evNumberEvidence(f) }) })),
  };
}
