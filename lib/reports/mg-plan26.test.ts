// 경영관리 '26 작성분량 연계표(lib/reports/mg-plan26.ts)·쪽 기준 얹기(mg-page-plan.ts withMgPlan26) 시험 — 2026-12-08 사용자 결정:
// 참고 카드 제외, 기본 카드만 — 평가내용 쪽을 기본 카드 수로 똑같이 나눠 0.5쪽 단위(buildMgOutline 그대로). 지키는 것: 지표마다 내용 장 + 평가내용 = 총량 = 작성분량 ·
// 평가내용 번호 = 편람 항목표 · withMgPlan26 · MG-3·MG-11 배정 · 기대값 파일(git 밖 — 없으면 건너뜀)과 카드 대응·쪽이 같음

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { MGMT_INDICATORS } from "../tracks/mgmt-units.ts";
import { MG_CARD_EVALS, MG_ITEM_PLAN, MG_OUTSIDE_REPORT, MG_REPORT_MOVES, mgItems, reportUnitOf } from "./mg-items.ts";
import { buildMgOutline, mgBudgetState, mgCardPages, mgEvalShortfalls, mgPageRef, orphanNote, withMgItems, withMgPlan26 } from "./mg-page-plan.ts";
import { MG_PLAN26 } from "./mg-plan26.ts";
import { MG_VOLUME } from "./mg-volume.ts";

const sum = (xs: number[]) => xs.reduce((n, v) => n + v, 0);
/** 2025 조각 없이 항목표 + 연계표만으로 만든 쪽 기준 */
const planRef = (unit: string) => withMgPlan26(withMgItems(mgPageRef([]), mgItems(unit, []).items), MG_PLAN26[unit]);
const cards = (...tasks: string[]) => tasks.map((t) => ({ id: t, taskNo: t }));

test("연계표: 14지표 · 내용 장 + 평가내용 쪽 = 총량 = 작성분량(MG_VOLUME) · 평가내용 번호 = 편람 항목표 번호", () => {
  assert.deepEqual(Object.keys(MG_PLAN26), MGMT_INDICATORS.map((x) => x.id));
  for (const [unit, p] of Object.entries(MG_PLAN26)) {
    assert.equal(p.content + sum(Object.values(p.evals)), p.total, unit);
    assert.equal(p.total, MG_VOLUME[unit].pages, unit);
    assert.deepEqual(Object.keys(p.evals).map(Number), MG_ITEM_PLAN[unit].map((x) => x.no), unit);
  }
});

test("withMgPlan26: 표 쪽으로 덮고 2025 쪽은 pages2025(2025에 없던 항목은 없음), 표에만 있는 평가내용은 더함, 본문 = 표 합 · 내용 장·총량은 표 값", () => {
  const ref = mgPageRef([
    { chapter: "detail", evalNo: 1, evalTitle: "가", start: 1, end: 3 },
    { chapter: "detail", evalNo: 2, evalTitle: "나", start: 4, end: 4 },
    { chapter: "outcome", evalNo: null, evalTitle: "", start: 5, end: 5 },
  ]);
  const withNew = { ...ref, evals: [...ref.evals, { no: 3, title: "다", pages: 0, added: true as const }] };
  const r = withMgPlan26(withNew, { total: 9, content: 2, evals: { 1: 4, 2: 1, 3: 1.5, 4: 0.5 } });
  assert.deepEqual(
    r.evals.map((e) => [e.no, e.title, e.pages, e.pages2025, e.added]),
    [
      [1, "가", 4, 3, undefined],
      [2, "나", 1, 1, undefined],
      [3, "다", 1.5, undefined, true],
      [4, "", 0.5, undefined, true],
    ],
  );
  assert.deepEqual([r.body, r.body2025, r.content, r.volume, r.total], [7, 4, 2, 9, ref.total]);
});

test("buildMgOutline + 연계표 MG-3: 3-1(1·3·5) 3.5 · 3-5(1·6) 1.5 · 3-3·3-4(4) 0.5씩 · 3-2 2, 카드 없는 평가내용 없음", () => {
  const ref = planRef("MG-3");
  const plan = buildMgOutline("MG-3", ref, cards("3-1", "3-2", "3-3", "3-4", "3-5"));
  assert.deepEqual(
    plan.rows.map((r) => [r.card_id, r.pages, r.subsection]),
    [
      ["3-1", 3.5, "평가내용 1·3·5에 걸침"],
      ["3-5", 1.5, "평가내용 1·6에 걸침"],
      ["3-2", 2, null],
      ["3-3", 0.5, null],
      ["3-4", 0.5, null],
    ],
  );
  assert.deepEqual(plan.orphan, []);
  assert.equal(sum(plan.rows.map((r) => r.pages)), 8);
});

test("buildMgOutline + 연계표 MG-11: 11-1(직무 ①) 3 · 11-2(②) 1 · 11-4(③) 1.5, 11-3은 MG-9로 옮겨 목차에 없음 · ④ 통상임금은 카드 없음(후보 11-2)", () => {
  const ref = planRef("MG-11");
  assert.equal(ref.evals[0].title, "직무중심 합리적 보수체계", "편람 글이 없으면 짧은 이름");
  const plan = buildMgOutline("MG-11", ref, cards("11-1", "11-2", "11-4"));
  assert.deepEqual(
    plan.rows.map((r) => [r.card_id, r.section, r.pages, r.included]),
    [
      ["11-1", "평가내용 1. 직무중심 합리적 보수체계", 3, undefined],
      ["11-2", "평가내용 2. 규정 준수", 1, undefined],
      ["11-4", "평가내용 3. 인건비·복리후생 적정", 1.5, undefined],
    ],
  );
  assert.deepEqual(plan.orphan.map((e) => [e.no, e.pages, orphanNote(e)]), [[4, 0.5, "자료 필요 — 담당 카드 없음(후보 11-2)"]]);
  assert.equal(mgCardPages(ref, plan.orphan), 5.5, "평가내용 6쪽 − 카드 없는 ④ 0.5쪽");
});

test("buildMgOutline + 연계표 MG-9: 옮겨 온 11-3은 ④ 1쪽 중 고정 0.5쪽(남는 0.5쪽은 배정 없음 — open, ④는 카드 없는 평가내용 아님), 나머지는 예전과 같음", () => {
  const ref = planRef("MG-9");
  const before = buildMgOutline("MG-9", ref, cards("9-1", "9-2", "9-3", "9-4"));
  const plan = buildMgOutline("MG-9", ref, cards("9-1", "9-2", "9-3", "9-4", "11-3"));
  assert.deepEqual(
    plan.rows.map((r) => [r.card_id, r.section.split(".")[0], r.subsection, r.pages, r.sort]),
    [
      ["9-1", "평가내용 1", null, 3, 0],
      ["9-2", "평가내용 2", null, 2, 1],
      ["9-3", "평가내용 3", null, 3, 2],
      ["11-3", "평가내용 4", null, 0.5, 3],
      ["9-4", "평가내용 5", null, 2, 4],
    ],
  );
  assert.deepEqual([plan.orphan, plan.open], [[], 0.5]);
  assert.deepEqual([before.orphan.map((e) => e.no), before.open], [[4], 0], "옮겨 온 카드가 없으면 ④는 카드 없는 평가내용(예전과 같음)");
  assert.deepEqual(before.rows.map((r) => r.pages), [3, 2, 3, 2]);
  assert.equal(mgCardPages(ref, plan.orphan, plan.open), 10.5, "평가내용 11쪽 − 배정 없는 0.5쪽 = 카드 합");
  assert.equal(mgBudgetState(10.5, ref, plan.orphan, plan.open), "ok");
  const four = mgEvalShortfalls(ref, plan.rows.map((r) => ({ taskNo: r.card_id, pages: r.pages, included: true }))).find((e) => e.no === 4);
  assert.deepEqual([four?.budget, four?.assigned, four?.cards, four?.short], [1, 0.5, ["11-3"], false]);
  // 기본 카드가 있는 평가내용이면 고정 쪽을 먼저 빼고 나머지를 기본 카드가 나눔(가상: ④만 2쪽, 대응표에 없어 평가내용 모두를 맡는 9-9 → 2 − 0.5)
  const only4 = { ...ref, evals: ref.evals.filter((e) => e.no === 4).map((e) => ({ ...e, pages: 2 })) };
  const shared = buildMgOutline("MG-9", only4, cards("9-9", "11-3"));
  assert.deepEqual([shared.rows.map((r) => [r.card_id, r.pages]), shared.open], [[["9-9", 1.5], ["11-3", 0.5]], 0]);
});

// 기대값(사용자 결정 표를 옮긴 정답 — git 밖, 있을 때만)
const EXPECTED = resolve(import.meta.dirname, "../../data/reports/261208/expected-outline-basic.json");
interface ExpUnit {
  total: number;
  contentPages: number;
  evals: Array<{ no: number; pages: number; basic: string[] }>;
  cards: Array<{ taskNo: string; evals: number[]; pages: number; movedFrom?: string }>;
  noBasic: string[];
  orphanEvals: number[];
  movedOut?: string[];
}
test("기대값 파일과 같음: 연계표(총량·내용 장·평가내용 쪽) · MG_CARD_EVALS(혁신가점 12·13은 키 없음) · 본보고서 밖 · 지표마다 카드별 쪽·평가내용 · 카드 없는 평가내용", { skip: !existsSync(EXPECTED) && "기대값(data/reports/261208/expected-outline-basic.json — git 밖)이 없음" }, () => {
  const exp = JSON.parse(readFileSync(EXPECTED, "utf8")).units as Record<string, ExpUnit>;
  assert.deepEqual(Object.keys(exp), Object.keys(MG_PLAN26));
  const want: Record<string, number[]> = {};
  for (const [unit, u] of Object.entries(exp)) {
    const p = MG_PLAN26[unit];
    assert.deepEqual([p.total, p.content, Object.fromEntries(Object.entries(p.evals))], [u.total, u.contentPages, Object.fromEntries(u.evals.map((e) => [String(e.no), e.pages]))], unit);
    if (!["MG-12", "MG-13"].includes(unit)) for (const c of u.cards) if (!c.movedFrom) want[c.taskNo] = c.evals;
    // 옮긴 카드: 원래 지표에서 이 지표로(reportUnitOf), 옮김 표의 평가내용·쪽과 같음 / 옮겨 간 카드는 이 지표 목차에 없음
    for (const c of u.cards.filter((x) => x.movedFrom)) {
      assert.equal(reportUnitOf({ eval_unit_id: c.movedFrom!, task_no: c.taskNo }), unit, `${c.taskNo} 옮김`);
      assert.deepEqual([MG_REPORT_MOVES[c.taskNo].evals, MG_REPORT_MOVES[c.taskNo].pages], [c.evals, c.pages]);
    }
    for (const t of u.movedOut ?? []) assert.notEqual(reportUnitOf({ eval_unit_id: unit, task_no: t }), unit, `${t} 옮겨 감`);
    const plan = buildMgOutline(unit, planRef(unit), cards(...u.cards.map((c) => c.taskNo), ...u.noBasic));
    const got = plan.rows.filter((r) => r.included !== false).map((r) => {
      const span = /^평가내용 ([\d·]+)에 걸침$/.exec(r.subsection ?? "");
      return { taskNo: r.card_id, evals: span ? span[1].split("·").map(Number) : [Number(/^평가내용 (\d+)\./.exec(r.section)?.[1])], pages: r.pages };
    });
    const byTask = (a: { taskNo: string }, b: { taskNo: string }) => a.taskNo.localeCompare(b.taskNo, "en", { numeric: true });
    assert.deepEqual(got.sort(byTask), u.cards.map(({ taskNo, evals, pages }) => ({ taskNo, evals, pages })).sort(byTask), `${unit} 카드별`);
    assert.deepEqual(plan.rows.filter((r) => r.included === false).map((r) => r.card_id), u.noBasic, `${unit} 본보고서 밖`);
    assert.deepEqual(plan.orphan.map((e) => e.no), u.orphanEvals, `${unit} 카드 없는 평가내용`);
  }
  assert.deepEqual(MG_CARD_EVALS, want);
  assert.deepEqual(Object.keys(MG_OUTSIDE_REPORT), Object.values(exp).flatMap((u) => u.noBasic));
  assert.deepEqual(Object.keys(MG_REPORT_MOVES), Object.values(exp).flatMap((u) => u.cards.filter((c) => c.movedFrom).map((c) => c.taskNo)));
});
