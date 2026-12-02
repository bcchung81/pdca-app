import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetState, buildOutline, halfPageTasks, isPageStep, ledgerGaps, outlineMemo, outlineName, pageSteps, splitBudget, splitHalves } from "./outline.ts";

test("카드 → 목차: 사업별 과제번호 순, 대상사업·실행과제 단, 기본 쪽수", () => {
  const card = (id: string, unit: string, taskNo: string, tb: string, et = "실행", no = "1") => ({ id, evalUnitId: unit, taskNo, targetBusiness: tb, executionTask: et, executionTaskNo: no });
  const rows = buildOutline([card("c3", "BZ-1", "10-가", "나"), card("c1", "BZ-1", "2-나", "가"), card("c2", "BZ-1", "2-가", "가"), card("d1", "BZ-2", "1-가", " ", "", "")]);
  assert.deepEqual(
    rows.map((r) => [r.card_id, r.sort, r.section, r.subsection]),
    [
      ["c2", 0, "가", "1. 실행"],
      ["c1", 1, "가", "1. 실행"],
      ["c3", 2, "나", "1. 실행"],
      ["d1", 0, "대상사업 미지정", null],
    ],
  );
  assert.equal(rows[0].pages, 3, "과제 3개 → 15/3=5 → 최대 3쪽");
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  assert.equal(sum(splitBudget(19)), 15, "19개도 합이 15쪽");
  assert.deepEqual(splitBudget(19).slice(0, 12), Array(11).fill(1).concat([0.5]), "앞 11개 1쪽, 나머지 0.5쪽");
  assert.equal(sum(splitBudget(7)), 15);
  assert.ok(splitBudget(7).every((p) => p * 2 === Math.round(p * 2)));
  assert.deepEqual(splitBudget(40), Array(40).fill(0.5), "과제가 많으면 모두 0.5쪽(예산 넘침은 화면이 알림)");
});

test("쪽 예산 15±1과 0.5쪽 단위", () => {
  assert.equal(budgetState(13.5), "under");
  assert.equal(budgetState(14), "ok");
  assert.equal(budgetState(16), "ok");
  assert.equal(budgetState(16.5), "over");
  assert.ok(isPageStep(1.5));
  assert.ok(!isPageStep(1.25));
  assert.ok(!isPageStep(-1));
});

test("halfPageTasks: 실행과제 쪽 배정 합이 반쪽(X.5쪽)이면 목록에 남고, 정수 쪽이면 빠짐", () => {
  const row = (section: string, subsection: string | null, pages: number, included = true) => ({ section, subsection, pages, included });
  const rows = [
    row("가", "1. 실행", 1),
    row("가", "1. 실행", 0.5), // 합 1.5쪽 — 반쪽이 빔
    row("가", "2. 실행", 1), // 합 1쪽 — 안 나옴
    row("나", "1. 실행", 1),
    row("나", "1. 실행", 1), // 합 2쪽 — 안 나옴
  ];
  const half = halfPageTasks(rows);
  assert.deepEqual(half, [{ section: "가", subsection: "1. 실행", sum: 1.5 }]);
});

test("halfPageTasks: included가 false인 과제는 셈에서 빠짐, subsection이 null이면 대상사업 단위로 묶음", () => {
  const row = (section: string, subsection: string | null, pages: number, included = true) => ({ section, subsection, pages, included });
  const rows = [row("다", null, 1), row("다", null, 0.5), row("라", "1. 실행", 1), row("라", "1. 실행", 0.5, false)];
  const half = halfPageTasks(rows);
  assert.deepEqual(half, [{ section: "다", subsection: "", sum: 1.5 }], "라는 included=false 과제를 빼면 1쪽이라 안 나옴");
});

test("halfPageTasks: 넣은 과제가 없으면(합 0) 목록에 안 나옴", () => {
  const row = (section: string, subsection: string | null, pages: number, included = true) => ({ section, subsection, pages, included });
  assert.deepEqual(halfPageTasks([row("마", "1. 실행", 0.5, false)]), []);
});

test("pageSteps: 주요사업 3쪽까지(예전 선택지 그대로)·경영관리 10쪽까지, 목록 밖 지금 값은 더함 — 없으면 선택 상자가 0쪽으로 보임(경영관리 1-1 6쪽)", () => {
  assert.deepEqual(pageSteps(3), [0, 0.5, 1, 1.5, 2, 2.5, 3]);
  assert.equal(pageSteps(10).length, 21);
  assert.equal(pageSteps(10).at(-1), 10);
  assert.deepEqual(pageSteps(3, 6), [0, 0.5, 1, 1.5, 2, 2.5, 3, 6]);
  assert.deepEqual(pageSteps(3, 2), pageSteps(3), "목록 안 값은 그대로");
  assert.equal(pageSteps(99).at(-1), 10, "report_outline 한도 10쪽");
});

// ── 원장 목차 메모·원장 쪽 배정(2026-12-02 사용자 결정) — 이름은 지어낸 것
test("outlineMemo: 이름 끝 「(N개)」·「[Np]」만 뗌(공백·순서·소수 허용), 이름 중간 괄호는 그대로, 메모가 없으면 받은 글 그대로", () => {
  assert.deepEqual(outlineMemo("가상 품질 향상 (11개) [8p]"), { name: "가상 품질 향상", count: 11, pages: 8 });
  assert.deepEqual(outlineMemo("가상 전환[2p]"), { name: "가상 전환", count: null, pages: 2 });
  assert.deepEqual(outlineMemo("가상 전환 [3p]"), { name: "가상 전환", count: null, pages: 3 });
  assert.deepEqual(outlineMemo("가상 전환 [1.5p]"), { name: "가상 전환", count: null, pages: 1.5 });
  assert.deepEqual(outlineMemo("가상 사업 [4p] (3개)"), { name: "가상 사업", count: 3, pages: 4 }, "순서가 바뀌어도");
  assert.deepEqual(outlineMemo("가상 사업(2개)"), { name: "가상 사업", count: 2, pages: null });
  assert.deepEqual(outlineMemo("가상(AI) [2p] 고도화"), { name: "가상(AI) [2p] 고도화", count: null, pages: null }, "끝에 붙은 것만");
  assert.equal(outlineName("  가상 이름 "), "  가상 이름 ", "메모 없으면 바이트까지 같음");
  assert.equal(outlineName(""), "");
});

test("buildOutline: 사업의 모든 실행과제 글에 원장 [Np]가 있으면 실행과제마다 그 쪽을 과제(번호 순)에 0.5쪽 단위로 — 과제마다 0.5~3쪽, 목차 글은 카드 글 그대로", () => {
  const card = (id: string, taskNo: string, et: string, no: string, tb = "가상 사업 (6개) [5p]") => ({ id, evalUnitId: "BZ-1", taskNo, targetBusiness: tb, executionTask: et, executionTaskNo: no });
  const rows = buildOutline([
    card("a1", "1-가", "가상 실행 하나[1p]", "1"),
    card("a2", "1-나", "가상 실행 하나[1p]", "1"),
    card("a3", "1-다", "가상 실행 하나[1p]", "1"),
    card("b3", "2-다", "가상 실행 둘 [2p]", "2"),
    card("b1", "2-가", "가상 실행 둘 [2p]", "2"),
    card("b2", "2-나", "가상 실행 둘 [2p]", "2"),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.card_id, r.pages]),
    [["a1", 0.5], ["a2", 0.5], ["a3", 0.5], ["b1", 1], ["b2", 0.5], ["b3", 0.5]],
    "[1p]에 과제 3개 → 0.5씩(원장보다 0.5쪽 많음), [2p]에 3개 → 1·0.5·0.5",
  );
  assert.equal(rows[0].section, "가상 사업 (6개) [5p]", "목차 글은 원장 메모 포함(화면이 원장 쪽을 읽음)");
  assert.equal(rows[0].subsection, "1. 가상 실행 하나[1p]");
  assert.deepEqual(splitHalves(16, 3), [3, 2.5, 2.5]);
  assert.deepEqual(splitHalves(20, 2), [3, 3], "과제마다 3쪽까지");
  // 하나라도 [Np]가 없으면 그 사업은 예전 기본값(splitBudget) — 다른 사업은 따로 판정
  const mixed = buildOutline([card("a1", "1-가", "가상 실행 하나[1p]", "1"), card("a2", "1-나", "메모 없는 실행", "2"), { ...card("c1", "1-가", "가상 실행[2p]", "1"), evalUnitId: "BZ-2" }]);
  assert.deepEqual(mixed.filter((r) => r.eval_unit_id === "BZ-1").map((r) => r.pages), splitBudget(2));
  assert.deepEqual(mixed.filter((r) => r.eval_unit_id === "BZ-2").map((r) => r.pages), [2]);
  assert.ok(rows.every((r) => r.included === undefined), "주요사업 행은 included를 안 둠(예전과 같음)");
});

test("ledgerGaps: 원장 [Np]가 있는 대상사업·실행과제마다 넣은 과제 배정 합과 다르면 나옴(뺀 과제는 안 셈), 메모 없는 단은 안 나옴", () => {
  const row = (section: string, subsection: string | null, pages: number, included = true) => ({ section, subsection, pages, included });
  const gaps = ledgerGaps([
    row("가상 사업 [3p]", "1. 하나[2p]", 1),
    row("가상 사업 [3p]", "1. 하나[2p]", 1),
    row("가상 사업 [3p]", "2. 둘[1p]", 1.5),
    row("가상 사업 [3p]", "2. 둘[1p]", 1, false),
    row("메모 없는 사업", "1. 메모 없음", 9),
  ]);
  assert.deepEqual(gaps, [
    { section: "가상 사업 [3p]", subsection: null, ledger: 3, sum: 3.5 },
    { section: "가상 사업 [3p]", subsection: "2. 둘[1p]", ledger: 1, sum: 1.5 },
  ]);
});
