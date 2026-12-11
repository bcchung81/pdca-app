// 경평 초안 「올해 실적」(lib/reports/actuals.ts) 단위 시험 — 자리표시·수치 판별·시점 가르기·초안 경고를 모두 다룹니다.

import assert from "node:assert/strict";
import { test } from "node:test";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { type KpiActual, NEED_RE, NEEDS_MAX, TIMING_LABEL, dedupeNeedYear, hasFigure, kpiGaps, ledgerFigure, needsIn, outcomeActualItems, outcomeActuals, pastTitleIssues, periodLabel, periodOf, planOnly, stripNeeds, timingOf, UNDATED_NOTE, undatedOutcomeLines, yearActuals, yearIssues } from "./actuals.ts";
import { reportBlockPromptsEv, reportDraftPromptsEv } from "../prompts/sets.ts";
import { warningLevel } from "./warning-levels.ts";
import { reportDraftPrompts, reportDraftPromptsMg } from "../prompts/sets.ts";
import { cleanLine, sectionContext, sectionPrompt } from "./section.ts";
import { mgMaterialsPrompt } from "./mg-draft.ts";
import { NO_SEED_CARDS, seedCards } from "../testing/originals.ts";

const seed = { cards: seedCards<Record<string, any>>() };
const card1 = seed.cards.find((c) => c.id === "주요사업1/1-가")!;
const card2 = seed.cards.find((c) => c.id === "주요사업3/7-나")!;

// ---------------------------------------------------------------------------
// 자리표시: NEED_RE·needsIn·stripNeeds

test("NEED_RE: 【확인: …】 패턴만 찾음(대괄호 밖은 매치 안 됨)", () => {
  assert.deepEqual([...`가 【확인: A】 나 【확인: B】`.matchAll(NEED_RE)].map((m) => m[1]), ["A", "B"]);
  assert.deepEqual([...`괄호 없음`.matchAll(NEED_RE)], []);
});

test("needsIn·stripNeeds: 자리표시 안 글을 나온 순·중복 없이 뽑고, 걷은 글에는 남지 않음", () => {
  const text = "실적 【확인: ’26년 누적 건수】 달성, 또 【확인: ’26년 누적 건수】, 【확인: ’26년 목표 대비】";
  assert.deepEqual(needsIn(text), ["’26년 누적 건수", "’26년 목표 대비"]);
  assert.equal(stripNeeds(text), "실적  달성, 또 , ");
  assert.deepEqual(needsIn("자리표시가 없는 글"), []);
  assert.deepEqual(needsIn("  【확인:   앞뒤 빈칸  】  "), ["앞뒤 빈칸"], "안쪽 글은 다듬음");
});

// ---------------------------------------------------------------------------
// hasFigure: 날짜·시점은 걷고, 단위 붙은 수치만

test("hasFigure: 날짜(7.6.)·시점(’26.7)은 수치가 아니고, 단위 붙은 수는 참", () => {
  assert.equal(hasFigure("협력회의 개최(7.6.)"), false);
  assert.equal(hasFigure("’26.7월 오픈"), false);
  assert.equal(hasFigure("659건 응답"), true);
  assert.equal(hasFigure("3사 공동 검토"), false, "단위 목록에 없는 '사'는 수치로 안 침");
  assert.equal(hasFigure(""), false);
  assert.equal(hasFigure("고위험 작업 대체 45,000건 달성"), true);
});

// ---------------------------------------------------------------------------
// timingOf: note 우선 → 칸 전체, 자리표시는 need, 시점 뒤 12자 안 목표어면 target

test("timingOf: 실측 표본(핵심 수치 띠 칸) — none·now·past·target·need", () => {
  assert.equal(timingOf({ note: "", text: "659건" }, 2026), "none", "시점 없는 머리·빈 note");
  assert.equal(timingOf({ note: "’26.8 기준(’25년 130명)", text: "200명" }, 2026), "now", "note의 첫 시점이 올해면 now");
  assert.equal(timingOf({ note: "’25년 130명", text: "200명" }, 2026), "past", "note의 시점이 작년이면 past");
  assert.equal(timingOf({ note: "’26년 목표", text: "200명" }, 2026), "target", "시점 뒤 12자 안에 목표가 있으면 target");
  assert.equal(timingOf({ text: "【확인: ’26년 누적 건수】" }, 2026), "need", "자리표시는 note 유무와 무관하게 need");
  assert.equal(TIMING_LABEL.now, "올해 실적");
});

test("timingOf: note가 없으면 칸 전체(text)의 시점을 보고, '올해'·'금년' 같은 연도 없는 표현도 now", () => {
  assert.equal(timingOf({ text: "’25년 130명" }, 2026), "past", "note 없으면 text로 대체");
  assert.equal(timingOf({ note: "올해 실적", text: "200명" }, 2026), "now");
  assert.equal(timingOf({ note: "금년 목표", text: "200명" }, 2026), "target");
  assert.equal(timingOf({ text: "지난해 감사 지적" }, 2026), "none", "연도 표현이 없으면 목표·예상 낱말도 없어 none");
  assert.equal(timingOf({ text: "예상 실적" }, 2026), "target", "시점 표현이 없어도 칸 전체에 예상·목표가 있으면 target");
});

// ---------------------------------------------------------------------------
// planOnly: 예상·목표·계획·전망 낱말이 있고, 자리표시·올해 실제 언급이 없을 때만

test("planOnly: 목표·예상 낱말 + 올해 실제 언급 없음일 때만 참", () => {
  assert.equal(planOnly("’26년 목표 200건 달성 예상", 2026), true, "시점 바로 뒤가 목표면 올해 언급으로 안 침");
  assert.equal(planOnly("’26년 200건 달성, 목표 대비 초과", 2026), false, "시점 바로 뒤에 목표가 없으면 올해 실제 언급 — planOnly 아님");
  assert.equal(planOnly("현장 검사 완료", 2026), false, "목표·예상 낱말 자체가 없음");
  assert.equal(planOnly("【확인: ’26년 목표 대비】 달성 예상", 2026), false, "자리표시가 있으면 planOnly 아님(확인 필요로 다룸)");
});

// ---------------------------------------------------------------------------
// yearActuals·kpiGaps: 실제 시드 카드로

test("yearActuals: 카드 계량지표 + 올해 수치 든 월별 실적만 — 주요사업1/1-가(월별 수치 없음)", { skip: NO_SEED_CARDS }, () => {
  const a = yearActuals(card1, "2026-09-27");
  assert.equal(a.today, "2026-09-27");
  assert.deepEqual(a.kpi, [{ name: "AI 활용 고위험 작업 대체 건수", unit: "건", prev: "30,706건", target: "45,000건", expected: "" }]);
  assert.deepEqual(a.monthly, [], "1월~8월 월별 실적은 날짜·건수 이하 단위뿐이라 수치 든 줄 없음");
  assert.deepEqual(kpiGaps(a), a.kpi, "원장 정량 성과 줄도 카드 예상 칸도 없으면 채울 자료");
});

test("yearActuals: 주요사업3/7-나(계량지표 2행·월별 수치 659건)", { skip: NO_SEED_CARDS }, () => {
  const a = yearActuals(card2, "2026-09-27");
  assert.equal(a.kpi.length, 2);
  assert.equal(a.kpi[0].name, "전담기관 만족도");
  assert.equal(a.monthly.length, 2, "수치가 든 줄만(테이블·날짜만 있는 줄 제외)");
  assert.ok(a.monthly.every((m) => m.period === "1월~9월"));
  assert.ok(a.monthly.some((m) => m.line.includes("659건")));
});

test("yearActuals: kpi.rows의 예상 칸(expected)도 담고, 빈 자리표시(-) 행은 model.ts kpiRowsOf와 같이 뺌", () => {
  const synthetic = { id: "X", kpi: { rows: [{ name: "지표A", unit: "건", prev: "10건", target: "20건", expected: "15건" }, { name: "-", unit: "", prev: "-", target: "-" }] }, do: { monthly: [] } };
  const a = yearActuals(synthetic, "");
  assert.deepEqual(a.kpi, [{ name: "지표A", unit: "건", prev: "10건", target: "20건", expected: "15건" }]);
});

// ---------------------------------------------------------------------------
// yearIssues: 초안 경고(수치 띠 시점·올해 실적 칸·추진성과·자리표시 상한)

const statsCell = (head: string, note = "", bullets: string[] = []) => ({ head, tag: "", bullets, note });
const statsBlock = (cells: Array<ReturnType<typeof statsCell>>) => ({ kind: "stats", cells });

test("yearIssues: 핵심 수치 띠 칸에 시점이 없으면 칸별 경고, 올해·확인 칸이 하나도 없으면 별도 경고", () => {
  const bare = [statsBlock([statsCell("40,000건"), statsCell("97%")])];
  const out = yearIssues(bare, [], "", 2026);
  assert.equal(out.length, 2);
  assert.match(out[0], /핵심 수치 띠: 시점이 없는 칸 2개\(40,000건·97%\)/);
  assert.match(out[1], /핵심 수치 띠에 올해\(’26년\) 실적 칸이 없습니다\(40,000건 시점 없음·97% 시점 없음\)/);
  assert.ok(out[1].includes("「올해 실적 재료」나 수치를 근거로 쓰는 첨부(이 과제 카드 전용 자료·연결 확정한 보고서 추가자료)의 올해 값으로, 둘 다 없으면 【확인: …】"), "교정 문구: 원장 재료 다음 근거 첨부(2026-11-03)");
});

test("yearIssues: head가 빈 수치 띠 칸은 칸 글 앞부분으로 이름을 대신함(경영관리 — 빈 괄호 「1개()」 방지), 주요사업은 예전 그대로", () => {
  const noHead = [statsBlock([statsCell("", "", ["**정답셋 정확도** ^{측정}92.5% 향상"]), statsCell("", "", [""]), statsCell("97%")])];
  const out = yearIssues(noHead, [], "", 2026);
  assert.match(out[0], /시점이 없는 칸 3개\(정답셋 정확도 측정92…·2번째 칸·97%\)/, "강조·위첨자 표기를 걷고 12자 + …, 글이 없으면 칸 번호");
  assert.match(out[1], /실적 칸이 없습니다\(정답셋 정확도 측정92… 시점 없음·2번째 칸 시점 없음·97% 시점 없음\)/);
  assert.ok(!out.some((w) => /\(\)|\( /.test(w)), "빈 괄호 없음");
  const biz = yearIssues(noHead, [], "", 2026, NEEDS_MAX, { biz: true });
  assert.match(biz[0], /시점이 없는 칸 3개\(··97%\)/, "주요사업 출력은 그대로(head)");
});

test("yearIssues: 시점이 있고 올해·확인 칸이 하나라도 있으면 수치 띠 경고 없음", () => {
  const ok = [statsBlock([statsCell("40,000건", "’26.8 기준"), statsCell("97%", "’25년")])];
  assert.deepEqual(yearIssues(ok, [], "", 2026), []);
  const withNeed = [statsBlock([statsCell("【확인: ’26년 누적 건수】"), statsCell("97%", "’25년")])];
  assert.deepEqual(yearIssues(withNeed, [], "", 2026), [], "자리표시 칸도 올해 실적 칸으로 침(시점 경고도 없음 — need는 bare에서 빠짐)");
});

test("yearIssues: 추진성과가 예상·목표·전년 값뿐이면 경고, 올해 실적·자리표시가 하나라도 있으면 경고 없음 — 1-가 평가 세트 기준선 표본", () => {
  const planAndPast = [
    "AI 판독 전국 확산으로 현장 검사 소요시간 **약 1.5만 시간 절감** 예상",
    "’25년 대비 150% 상향된 고소 현장위험 약 4.5만회 원천 해소 예상",
    "표준 운영절차･RIMS 연계로 판정 편차 최소화, 검사 품질 신뢰도 확보",
  ];
  const out = yearIssues([], planAndPast, "", 2026);
  assert.equal(out.length, 1);
  assert.match(out[0], /추진성과에 올해\(’26년\) 실적이 없습니다\(예상·목표·전년 값뿐이거나 시점이 없음\)/);

  assert.deepEqual(yearIssues([], [...planAndPast, "(’25년 130명 → ’26년 200명) 달성"], "", 2026), [], "올해 실제 값이 섞이면 경고 없음");
  assert.deepEqual(yearIssues([], ["【확인: ’26년 누적 판독 건수】 달성(목표 45,000건)"], "", 2026), [], "자리표시로 남긴 것도 경고 없음");
  assert.deepEqual(yearIssues([], [], "", 2026), [], "추진성과 문장이 없으면 판단하지 않음");
});

test("yearIssues: (’25년 130명 → ’26년 200명)처럼 올해 값을 괄호로 함께 쓰면 단독으로도 경고 없음", () => {
  assert.deepEqual(yearIssues([], ["(’25년 130명 → ’26년 200명) 달성"], "", 2026), []);
});

test("yearIssues: 자리표시가 NEEDS_MAX(4)개를 넘으면 경고 — 스택 칸·추진성과와 별개로 전체 글(allText)에서 셈", () => {
  const okStats = [statsBlock([statsCell("40,000건", "’26.8 기준"), statsCell("97%", "’26.9 기준")])];
  const needs5 = Array.from({ length: 5 }, (_, i) => `【확인: 항목${i}】`).join(" ");
  const out = yearIssues(okStats, [], needs5, 2026);
  assert.deepEqual(out, [`자리표시가 5개입니다 — 평가 논점에 꼭 필요한 수치 ${NEEDS_MAX}개까지만 남깁니다.`]);
  assert.deepEqual(yearIssues(okStats, [], "【확인: 항목1】 【확인: 항목2】", 2026), [], "상한 이하면 경고 없음");
});

// ---------------------------------------------------------------------------
// 카드 정량 성과 칸의 올해 실적(2026-10-27 — 주요사업1/7-가: 칸에 「’26년 성과 2.000일」이 있는데 계량지표가 「없음 → 【확인】」으로 안내됐음)

const OUTCOME_CARD = {
  id: "주요사업9/7-가",
  kpi: { rows: [{ name: "공공용 주파수 신속 공급 성과", unit: null, prev: "2.833", target: "2.267" }, { name: "이용기관 만족도", unit: "점", prev: "80", target: "85" }] },
  outcome: {
    quantitative: [
      "∙ 공공용 주파수 신속 공급 성과 달성(‘26.8)",
      "(‘26년 목표 2.267일 → ‘26년 성과 2.000일)",
      "∙ ’26년 운용수익률 목표 100% 초과 달성",
      "∙ 교육 운영실적 00% 증가(’26.12 예정)",
      "∙ ’25년 대비 150% 상향된 약 4.5만회 위험 해소 예상",
      "∙ ’26년 상반기 현장 점검 실적 120건",
    ],
  },
};

test("outcomeActuals: 글머리 없는 줄은 앞 항목에 붙이고, 올해 시점·목표가 아닌 수치·성과/실적/달성이 있고 예정·예상이 아닌 줄만(‘26 → ’26)", () => {
  assert.deepEqual(outcomeActuals(OUTCOME_CARD, 2026), ["공공용 주파수 신속 공급 성과 달성(’26.8) (’26년 목표 2.267일 → ’26년 성과 2.000일)", "’26년 상반기 현장 점검 실적 120건"]);
  assert.deepEqual(outcomeActuals(OUTCOME_CARD, 2027), [], "다른 해");
  assert.deepEqual(outcomeActuals({ outcome: { quantitative: ["(’26년 목표 2.267일)"] } }, 2026), [], "목표 값뿐");
});

test("yearActuals: 정량 성과 줄은 이름 낱말이 맞는 계량지표에 붙고(kpi.outcome), 남은 줄은 outcome — today가 없으면 보지 않음", () => {
  const a = yearActuals(OUTCOME_CARD, "2026-10-27");
  assert.equal(a.kpi[0].outcome, "공공용 주파수 신속 공급 성과 달성(’26.8) (’26년 목표 2.267일 → ’26년 성과 2.000일)");
  assert.equal(a.kpi[1].outcome, undefined);
  assert.deepEqual(a.outcome, ["’26년 상반기 현장 점검 실적 120건"]);
  assert.equal(yearActuals(OUTCOME_CARD).outcome, undefined);
  assert.equal(yearActuals(OUTCOME_CARD).kpi[0].outcome, undefined);
  assert.deepEqual(kpiGaps(a).map((k) => k.name), ["이용기관 만족도"], "원장 정량 성과 줄이 붙은 지표는 채울 자료가 아님");
});

test("요청 글: 정량 성과 칸 실적이 붙은 계량지표는 「없음 → 【확인】」 대신 그 줄로, 남은 줄은 따로 — 두 트랙", () => {
  const a = yearActuals(OUTCOME_CARD, "2026-10-27");
  const biz = sectionPrompt(reportDraftPrompts().prompts, OUTCOME_CARD, sectionContext(OUTCOME_CARD, []), 2026, [], [], [], [], a);
  assert.match(biz, /계량지표 공공용 주파수 신속 공급 성과\(—\): .*’26년 실적 공공용 주파수 신속 공급 성과 달성\(’26\.8\) \(’26년 목표 2\.267일 → ’26년 성과 2\.000일\)\(카드 정량 성과 칸/);
  assert.doesNotMatch(biz, /【확인: ’26년 공공용 주파수 신속 공급 성과】/);
  assert.match(biz, /【확인: ’26년 이용기관 만족도】/, "붙은 줄이 없는 지표는 그대로");
  assert.match(biz, /카드 정량 성과 칸 중 올해 실적이 든 줄[^\n]*\n {2}- ’26년 상반기 현장 점검 실적 120건/);
  const ctx = { indicator: "지표", taskNo: "9-1", markers: [], prior: [], evals: [], cardAsOf: "" };
  const mg = mgMaterialsPrompt(reportDraftPromptsMg().prompts, OUTCOME_CARD, ctx as never, 2026, [], [], [], a);
  assert.match(mg, /’26년 실적 공공용 주파수 신속 공급 성과 달성.*\(카드 정량 성과 칸/);
  assert.match(mg, /- ’26년 상반기 현장 점검 실적 120건/);
  // 정량 성과 실적이 없으면 예전 글 그대로(새 절이 안 나옴)
  assert.doesNotMatch(sectionPrompt(reportDraftPrompts().prompts, { id: "x" }, sectionContext({ id: "x" }, []), 2026, [], [], [], [], yearActuals({ id: "x" }, "2026-10-27")), /카드 정량 성과 칸/);
});

// ---------------------------------------------------------------------------
// 윗첨자 연도 뒤 자리표시의 같은 연도(2026-10-27 — 화면 「’26년’26년 …」)

test("dedupeNeedYear·cleanLine: ^{’26년}【확인: ’26년 …】의 안쪽 같은 연도만 뺌 — 다른 연도·월 시점·연도뿐인 자리표시·윗첨자 없는 글은 그대로", () => {
  assert.equal(dedupeNeedYear("^{’25년}30,706건 → ^{’26년}【확인: ’26년 AI 활용 고위험 작업 대체 건수】 (목표 45,000건)"), "^{’25년}30,706건 → ^{’26년}【확인: AI 활용 고위험 작업 대체 건수】 (목표 45,000건)");
  assert.equal(dedupeNeedYear("^{’26}【확인: ’26년 소요기간(일)】"), "^{’26}【확인: 소요기간(일)】");
  assert.equal(dedupeNeedYear("^{’26년}【확인: ’25년 실적】"), "^{’26년}【확인: ’25년 실적】");
  assert.equal(dedupeNeedYear("^{’26년}【확인: ’26.4 전환 인원】"), "^{’26년}【확인: ’26.4 전환 인원】");
  assert.equal(dedupeNeedYear("^{’26년}【확인: ’26년】"), "^{’26년}【확인: ’26년】");
  assert.equal(dedupeNeedYear("’26년 건수는 【확인: ’26년 건수】"), "’26년 건수는 【확인: ’26년 건수】");
  assert.equal(cleanLine("- 인식도 ^{’25년}89% → ^{‘26년}【확인: ‘26년 위험성평가 인식도(%)】"), "인식도 ^{’25년}89% → ^{’26년}【확인: 위험성평가 인식도(%)】", "AI 답 정리 단계에서(두 트랙 공용)");
});

// 원장 줄의 올해 값 하나(ledgerFigure — 2026-11-02, 카드 밖 성과분석 표 ’26 실적 칸·전후 비교 막대): 가상 지표
const kpiOf = (unit: string, outcome?: string, expected = ""): KpiActual => ({ name: "가상 처리 지표", unit, prev: "", target: "", expected, ...(outcome === undefined ? {} : { outcome }) });

test("ledgerFigure: 목표·날짜·시점을 뺀 실적 수치가 단위가 맞는 것 하나면 그 값(원문 표기·단위 포함)", () => {
  assert.equal(ledgerFigure(kpiOf("일", "가상 처리 성과 달성(’26.8) (’26년 목표 2.267일 → ’26년 성과 2.000일)")), "2.000일");
  assert.equal(ledgerFigure(kpiOf("", "가상 처리 성과 달성(’26.8) (’26년 목표 2.267일 → ’26년 성과 2.000일)")), "2.000일", "단위가 비면 실적 수치 전부를 봄");
  assert.equal(ledgerFigure(kpiOf("억원", "’26년 가상 사업 수주 실적 30억원 달성")), "30억원", "「30억원」 — FIGURE_RE는 「30억」까지 잡지만 숫자 뒤 원문이 지표 단위로 시작하는지로 맞춤");
  assert.equal(ledgerFigure(kpiOf("건", "’26년 가상 처리 실적 1,240 건(목표 1,000건)")), "1,240건", "숫자와 단위 사이 빈칸은 붙임");
  assert.equal(ledgerFigure(kpiOf("건/편", "’26년 가상 게재 실적 12건 달성")), "12건", "지표 단위는 「/」 앞까지");
  assert.equal(ledgerFigure(kpiOf("점", "’26년 가상 만족도 실적 91점, 전년 91점 유지")), "91점", "같은 값은 하나로 셈");
});

test("ledgerFigure: 값이 둘 이상·없음·단위가 다름·시점 미기재·줄 없음이면 빈 글(사람이 원장 줄을 봄) — 예상 칸은 보지 않음", () => {
  assert.equal(ledgerFigure(kpiOf("건", "’26년 가상 점검 실적 120건, 누적 340건")), "", "값 둘");
  assert.equal(ledgerFigure(kpiOf("%", "’26년 가상 정확도 실적 3.2%p 향상")), "", "「%」 지표에 「%p」 값은 맞지 않음");
  assert.equal(ledgerFigure(kpiOf("%p", "’26년 가상 정확도 실적 3.2%p 향상")), "3.2%p");
  assert.equal(ledgerFigure(kpiOf("명", "’26년 가상 교육 실적 40회 달성")), "", "단위 다른 수치만");
  assert.equal(ledgerFigure(kpiOf("건", `가상 민원 접수 건수 증가 120건 ${UNDATED_NOTE}`)), "", "시점 미기재 줄");
  assert.equal(ledgerFigure(kpiOf("건", undefined, "150건")), "", "원장 줄이 없으면 예상 칸 값이 있어도 빈 글");
  assert.equal(ledgerFigure(kpiOf("일", "(’26년 목표 2.267일)")), "", "목표 값뿐");
});

test("ledgerFigure·kpiGaps: yearActuals가 붙인 원장 줄에서 바로 — 붙은 지표는 채울 자료가 아님", () => {
  const card = { id: "가상/1-가", kpi: { rows: [{ name: "가상 처리 소요일", unit: "일", prev: "2.5일", target: "2.267일" }, { name: "가상 이용 만족도", unit: "점" }] }, outcome: { quantitative: ["∙ 가상 처리 소요일 단축(’26.8) (’26년 목표 2.267일 → ’26년 성과 2.000일)"] } };
  const a = yearActuals(card, "2026-11-02");
  assert.equal(ledgerFigure(a.kpi[0]), "2.000일");
  assert.equal(ledgerFigure(a.kpi[1]), "");
  assert.deepEqual(kpiGaps(a).map((k) => k.name), ["가상 이용 만족도"]);
});

// ---------------------------------------------------------------------------
// 시점 미기재 성과 줄(경영관리 wide — 2026-10-29): 증감 낱말·「A → B」와 수치가 있고 연도·예정·예상·목표가 없는 줄

const UNDATED_CARD = {
  outcome: {
    quantitative: [
      "∙ 처리 속도 3배 상승(20분 → 6분)",
      "∙ 민원 접수 건수 증가 120건",
      "∙ 처리 건수 80건 예정 증가",
      "∙ 목표 대비 150% 달성",
      "∙ ’25년 대비 확대 90건",
      "∙ 배포 교육 40회",
      "∙ 전문 인력 12명",
    ],
  },
};

test("outcomeActualItems(wide): 연도 없는 증감·「A → B」 성과 줄을 시점 미기재로 받고, 예정·목표·전년 시점·증감 낱말 없는 줄은 뺌", () => {
  assert.deepEqual(outcomeActualItems(UNDATED_CARD, 2026, true), [
    { line: "처리 속도 3배 상승(20분 → 6분)", undated: true },
    { line: "민원 접수 건수 증가 120건", undated: true },
  ]);
  assert.deepEqual(outcomeActualItems(UNDATED_CARD, 2026, false), [], "wide가 아니면(주요사업) 예전 그대로");
  assert.deepEqual(undatedOutcomeLines(UNDATED_CARD, 2026), ["처리 속도 3배 상승(20분 → 6분)", "민원 접수 건수 증가 120건"]);
  // 올해 시점이 있는 줄은 시점 미기재가 아님
  assert.deepEqual(outcomeActualItems(OUTCOME_CARD, 2026, true).filter((x) => x.undated), []);
});

test("yearActuals(wide): 시점 미기재 줄에는 표지가 붙고, wide가 아니면 들어오지 않음", () => {
  const a = yearActuals(UNDATED_CARD, "2026-10-29", { wide: true });
  assert.deepEqual(a.outcome, [`처리 속도 3배 상승(20분 → 6분) ${UNDATED_NOTE}`, `민원 접수 건수 증가 120건 ${UNDATED_NOTE}`]);
  assert.deepEqual(yearActuals(UNDATED_CARD, "2026-10-29").outcome, []);
});

// 월별 실적 표 항목(경영관리 wide) — 가짜 글
const th = (t: string, colspan = 1) => ({ th: true, lines: [t], colspan, rowspan: 1 });
const td = (t: string, colspan = 1) => ({ lines: [t], colspan, rowspan: 1 });
const tableCard = (rows: unknown[][]) => ({ id: "경영관리9/9-9", kpi: { rows: [] }, do: { monthly: [{ period: "26", items: ["가짜 문자열 120건 처리", { table: { rows } }] }] } });

test("yearActuals: wide이면 월별 표 항목에서 「예정」 열을 빼고 수치 칸만 「머리 + 칸」 줄로 냄", () => {
  const card = tableCard([[th("~’26.7월"), th("’26.8월(진행중)"), th("’26.9월(예정)")], [td("가짜 처리 30건"), td("설명만 있는 칸"), td("가짜 계획 50건")]]);
  const a = yearActuals(card, "2026-09-27", { wide: true });
  assert.deepEqual(a.monthly.map((m) => m.line), ["가짜 문자열 120건 처리", "가짜 처리 30건(~’26.7 기준)"]);
});

test("yearActuals: wide가 꺼지면 문자열 항목만 읽음", () => {
  const card = tableCard([[th("’26.8월")], [td("가짜 처리 30건")]]);
  assert.deepEqual(yearActuals(card, "2026-09-27").monthly.map((m) => m.line), ["가짜 문자열 120건 처리"]);
  assert.deepEqual(yearActuals(card, "2026-09-27", { wide: false }).monthly.map((m) => m.line), ["가짜 문자열 120건 처리"]);
});

test("yearActuals: wide 표는 colspan을 따라 열을 맞춤(머리 colspan 2가 아래 두 칸의 머리)", () => {
  const card = tableCard([[th("’26.6월", 2), th("’26.7월(예정)")], [td("가짜 10건"), td("가짜 20건"), td("가짜 30건")]]);
  const a = yearActuals(card, "", { wide: true });
  assert.deepEqual(a.monthly.map((m) => m.line), ["가짜 문자열 120건 처리", "가짜 10건(’26.6 기준)", "가짜 20건(’26.6 기준)"]);
});

test("yearActuals(wide): 데이터 칸 줄 앞에 그 행의 이름(수치 없는 첫 칸 글 또는 행 머리 th)을 붙임", () => {
  const card = tableCard([[th("구분"), th("’26.8월"), th("’26.9월")], [td("가짜 유형"), td("대상 9건"), td("대상 1건")], [th("가짜 행 머리"), td("대상 4건"), td("설명만")]]);
  const lines = yearActuals(card, "", { wide: true }).monthly.map((m) => m.line);
  assert.deepEqual(lines.slice(1), ["가짜 유형 · 대상 9건(’26.8 기준)", "가짜 유형 · 대상 1건(’26.9 기준)", "가짜 행 머리 · 대상 4건(’26.8 기준)"]);
});

test("yearActuals(wide): 행 이름이 없는 표(첫 칸부터 수치)는 예전 줄 그대로", () => {
  const card = tableCard([[th("’26.8월"), th("’26.9월")], [td("대상 9건"), td("대상 1건")]]);
  assert.deepEqual(yearActuals(card, "", { wide: true }).monthly.map((m) => m.line).slice(1), ["대상 9건(’26.8 기준)", "대상 1건(’26.9 기준)"]);
});

// periodLabel(머리 칸 시점 정리 — 2026-10-29): 「’YY.M」로 줄이고 대괄호·백틱·「월」 꼬리·진행 표지를 뺌
test("periodLabel: 원문 머리 형식을 ’YY.M으로(따옴표는 ’·`·'·‘ 무엇이든, 「~」는 유지)", () => {
  assert.equal(periodLabel("[`26.8.월](진행중)"), "’26.8", "운영에서 본 원문 형식");
  assert.equal(periodLabel("~’26.7.월"), "~’26.7");
  assert.equal(periodLabel("’26.8월"), "’26.8");
  assert.equal(periodLabel("'26.3월"), "’26.3", "작은따옴표");
  assert.equal(periodLabel("‘26.10월"), "’26.10", "여는 작은따옴표(‘)·두 자리 월은 그대로 둠");
  assert.equal(periodLabel("[’26.12.월]"), "’26.12");
  assert.equal(periodLabel("26.08.월"), "’26.8", "01~09월은 한 자리 월로");
  assert.equal(periodOf("~ ’26.7월"), "~’26.7", "~와 따옴표 사이 빈칸은 붙여 씀");
});

test("periodLabel: 시점이 없으면 대괄호·백틱만 걷은 머리 글 — 날짜처럼 보여도 연도 두 자리·월 1~12가 아니면 시점 아님", () => {
  assert.equal(periodLabel("[공공데이터 개방]"), "공공데이터 개방");
  assert.equal(periodLabel("`전반기`"), "전반기");
  assert.equal(periodOf("2026.8월"), null, "연도 네 자리는 시점으로 안 봄");
  assert.equal(periodOf("7.6."), null, "월·일 날짜는 시점 아님");
  assert.equal(periodOf("’26.13월"), null, "13월은 시점 아님");
  assert.equal(periodLabel("2026.8월"), "2026.8월", "시점 없음 → 머리 글 그대로(대괄호만 걷음)");
});

test("yearActuals(wide): 칸 글 끝에 괄호 시점이 있으면 머리 시점을 겹쳐 붙이지 않음", () => {
  const card = tableCard([[th("’26.8월")], [td("가짜 처리 30건(’26.8 기준)")]]);
  assert.deepEqual(yearActuals(card, "", { wide: true }).monthly.map((m) => m.line), ["가짜 문자열 120건 처리", "가짜 처리 30건(’26.8 기준)"]);
});

// ---------------------------------------------------------------------------
// 평가구분 올해 실적 규칙 하나로(2026-12-11 — .team/ev11 EA#1·#3②, EB#2)

test("yearIssues(unit): 성과 대주제 절(outcomeAt)의 수치 띠가 전년 이전 칸 과반(’25 값 3칸 + 【확인】 1칸)이면 참고 경고 — 일반 절 띠(CE-1 모양)·outcomeAt 없음·경영관리·주요사업은 그대로", () => {
  const cells = [statsCell("421건 → 552건", "’24→’25년"), statsCell("72건", "’25년"), statsCell("7개소", "’25년"), statsCell("【확인: ’26년 발굴 건수】")];
  const blocks = [{ kind: "bullets", cells: [] }, statsBlock(cells), statsBlock(cells)];
  const unit = yearIssues(blocks, [], "", 2026, NEEDS_MAX, { unit: true, outcomeAt: (i) => i === 2 });
  assert.equal(unit.length, 1, "블록 순번(i)은 blocks 전체 기준 — 성과 절의 2번만");
  assert.match(unit[0], /^성과 수치 띠 칸 중 3개가 전년 이전 값입니다\(칸 4개 중 — 421건 → 552건·72건·7개소\)/);
  assert.deepEqual(yearIssues(blocks, [], "", 2026, NEEDS_MAX, { unit: true, outcomeAt: () => false }), [], "일반 절 띠는 지침 §6이 허용(CE-1)");
  assert.deepEqual(yearIssues(blocks, [], "", 2026, NEEDS_MAX, { unit: true }), [], "outcomeAt이 없으면 보지 않음");
  assert.deepEqual(yearIssues(blocks, [], "", 2026, NEEDS_MAX, { outcomeAt: () => true }), [], "경영관리(unit 아님)는 그대로");
  assert.deepEqual(yearIssues(blocks, [], "", 2026, NEEDS_MAX, { biz: true, outcomeAt: () => true }).filter((w) => w.includes("전년 이전 값입니다")), [], "주요사업 가지는 그대로");
  const half = [statsBlock([statsCell("72건", "’25년"), statsCell("90건", "’26.8 기준")])];
  assert.deepEqual(yearIssues(half, [], "", 2026, NEEDS_MAX, { unit: true, outcomeAt: () => true }), [], "전년 칸이 절반이면 과반 아님");
});

test("yearIssues: 올해 칸이 없는 띠의 교정 문구 — 평가구분은 「그 띠의 한 칸만」, 경영관리는 예전 글 그대로", () => {
  const bare = [statsBlock([statsCell("72건", "’25년"), statsCell("7개소", "’25년")])];
  assert.ok(yearIssues(bare, [], "", 2026, NEEDS_MAX, { unit: true })[0].endsWith("지표 파일(수치를 근거로 쓰는 것)의 올해 값으로, 둘 다 없으면 그 띠의 한 칸만 【확인: …】 자리표시로 바꿉니다."));
  assert.ok(yearIssues(bare, [], "", 2026)[0].endsWith("연결 확정한 보고서 추가자료)의 올해 값으로, 둘 다 없으면 【확인: …】 자리표시로 바꿉니다."));
});

test("pastTitleIssues: 절 제목이 전년 이전 수치·시점으로 끝나면 참고 경고 한 줄(실행 기록 CE-5 제목), 올해 시점·목표·앞머리 시점은 뺌", () => {
  const titles = [
    "검사 방식 전환과 위험성평가로 위험요인 발굴 421건→552건(’24→’25년)",
    "안전관리실 격상과 Control Tower로 도･수급 안전관리 일원화(’25.11)",
    "유형별 실전훈련 확대로 수혜 3,600만명(2025년)",
    "’25년 대비 ’26년 위험요인 발굴 20% 확대",
    "현장 위험요인 발굴 600건 목표(’25 대비)",
    "’25 지적을 반영한 위험성평가 3단계 고도화와 현장 확산",
    "재난 대응 훈련 체계 고도화",
  ];
  const out = pastTitleIssues(titles, 2026);
  assert.equal(out.length, 1);
  assert.match(out[0], /^제목 수치 시점: 절 제목 3개가 전년 이전 수치·시점으로 끝납니다/);
  assert.equal(warningLevel(out[0]), "info", "기존 앞머리 「제목 수치 시점」 — 참고");
  assert.deepEqual(pastTitleIssues(titles.slice(3), 2026), []);
});

test("평가구분 프롬프트: 【확인】 자리 규칙이 하나 — 표 칸·수치 띠 칸(띠는 한 칸만), 문장 줄에는 안 씀(경영관리 재료표 머리 「본문 추진성과·결과 줄에 쓰지 않고 표 칸 일부의 빈 값에만」은 평가구분 요청에 안 나감)", () => {
  const draft = reportDraftPromptsEv().prompts;
  const head = draft.request["plan.materialsHead"];
  assert.ok(head.includes("표 칸·수치 띠 칸의 빈 값에만") && head.includes("그 띠의 한 칸만"), head);
  assert.ok(!head.includes("표 칸 일부의 빈 값에만"));
  const sys = Object.values(draft.system).join("\n");
  assert.ok(sys.includes("【확인: ’26년 ○○ 실적】처럼 채울 자료(지표·단위·기간)를 적은 자리표시는 표 칸과 수치 띠 칸에만 둡니다"));
  assert.ok(!/표 칸 일부만 【확인: …】/.test(sys), "옛 「표 칸 일부만」(띠를 빠뜨린 글)이 남지 않음");
  assert.ok(Object.values(reportBlockPromptsEv().prompts.system).join("\n").includes("표 칸·수치 띠 칸에만 【확인: …】"));
});
