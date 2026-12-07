// 지표 목록 모아 보기(lib/evals/overview.ts) — 전체 쪽수 합·한도 판정, 초안 어림 = 작업대 분량 칩, 【확인】 = 카드 경평 「채울 것」 규칙. 값은 모두 가상.
import assert from "node:assert/strict";
import { test } from "node:test";
import { volumeLine } from "../../app/(app)/evals/[unit]/derive.ts";
import { needsIn } from "../reports/actuals.ts";
import { type ReportSectionSpec, sectionText } from "../reports/section.ts";
import { draftPages, pageNote, pageTotals, unitTodos, unitVolume } from "./overview.ts";

const block = (title: string, items: string[]) => ({ kind: "bullets", label: "", title, variant: "", text: "", items, cells: [], rows: [], series: [], badge: "" });
const spec = (o: Partial<ReportSectionSpec> = {}): ReportSectionSpec =>
  ({
    version: 3,
    sub: { title: "가상 소항목", markers: [] },
    rows: [],
    results: ["추진 【확인: 블록 밖 값】", "다시 【확인: 갑 건수】"],
    blocks: [block("첫 블록", ["【확인: 갑 건수】 달성", "【확인: 갑 건수】 확대"]), block("둘째 블록", ["【확인: 갑 건수】", "【확인: 을 비율】"]), block("셋째", ["자리표시 없음"])],
    mg: { at: ["1.1.0", "2.1.0", "2.1.0"], parts: [1, 2].map((n) => ({ key: `${n}.1.0`, evalNo: n, evalTitle: `가상 평가내용 ${n}`, themeNo: 1, themeTitle: "대주제", mark: "", title: "", story: "", why: "" })) },
    ...o,
  }) as unknown as ReportSectionSpec;

test("초안 어림 쪽은 작업대 분량 칩과 같은 값(판형 있음·없음), 블록이 없으면 없음", () => {
  for (const fmt of [null, { volumeScale: 0.5 }]) {
    const n = draftPages(spec(), fmt)!;
    assert.ok(volumeLine(spec(), 3, fmt)!.text.includes(`어림 ${Math.round(n * 10) / 10}쪽`));
  }
  assert.equal(draftPages(spec({ blocks: [] }), null), null);
  assert.equal(draftPages(null, null), null);
});

test("전체 쪽수: 합·한도 넘음 판정 — 한도 숫자가 없으면 판정 안 함, 지표 쪽에 안 드는 장 수", () => {
  const meta = { totalPagesLimit: { raw: "10쪽 이내(가상)", value: 10 }, extraChapters: [{ counted: false }, { counted: null }, { counted: true }] };
  const t = pageTotals([4, 6.5, null], [3.25, null, 2], meta);
  assert.deepEqual(t, { assigned: 10.5, draft: 5.3, drafts: 2, limit: 10, limitRaw: "10쪽 이내(가상)", outside: 2, overAssigned: true, overDraft: false });
  assert.equal(pageTotals([10], [], meta).overAssigned, false, "한도와 같으면 넘음 아님");
  const none = pageTotals([99], [99], { totalPagesLimit: { raw: "미정", value: null } });
  assert.deepEqual([none.limit, none.overAssigned, none.overDraft, none.outside], [null, false, false, 0]);
  assert.equal(pageTotals([1], [], null).limit, null);
});

test("【확인】: 수는 카드 경평과 같은 셈(초안마다 같은 문구 한 번), 처음 나온 평가내용·블록에 묶고 블록 밖은 따로", () => {
  const r = unitTodos(spec());
  assert.equal(r.count, needsIn(sectionText(spec())).length);
  assert.equal(r.count, 3);
  assert.deepEqual(
    r.groups.map((g) => [g.evalNo, g.places.map((p) => [p.block, p.needs])]),
    [
      [1, [[1, ["갑 건수"]]]],
      [2, [[2, ["을 비율"]]]],
      [null, [[null, ["블록 밖 값"]]]],
    ],
  );
  assert.equal(r.groups.flatMap((g) => g.places.flatMap((p) => p.needs)).length, r.count);
  assert.deepEqual(unitTodos(spec({ blocks: [], results: [] })), { count: 0, groups: [] });
});

test("목록 지표별 분량 칸: 값은 통계 합에 더하는 어림 그대로, ±25% 판정은 작업대 분량 칩과 같음", () => {
  const n = draftPages(spec(), null)!;
  for (const assigned of [1, 2, n, n * 1.2, n * 1.3, 40]) {
    const a = Math.round(assigned * 10) / 10;
    const v = unitVolume(n, a)!;
    assert.equal(v.off, volumeLine(spec(), a, null)!.off, `배정 ${a}쪽`);
    assert.equal(v.text, `${Math.round(n * 10) / 10}/${a}쪽`);
  }
  assert.deepEqual(unitVolume(3.24, null), { text: "3.2쪽", title: "초안 어림 3.2쪽(쪽 배정 없음)", off: false });
  assert.equal(unitVolume(null, 4), null);
});

test("목록 쪽수 한 줄: 한도 안이면 「본문 배정/한도쪽 · 초안 어림 N쪽」 한 마디(원문은 title), 넘으면 경고, 보일 것 없으면 없음", () => {
  const meta = { totalPagesLimit: { raw: "60쪽 이내(가상 원문)", value: 60 }, extraChapters: [{ counted: false }] };
  const ok = pageNote(pageTotals([30, 29], [26, 27], meta))!;
  assert.deepEqual([ok.text, ok.over], ["본문 59/60쪽 · 초안 어림 53쪽", false]);
  assert.match(ok.title, /한도 원문: 60쪽 이내\(가상 원문\)/);
  const over = pageNote(pageTotals([40, 30], [20], meta))!;
  assert.deepEqual([over.text, over.over], ["쪽 배정 합 70쪽 — 한도 60쪽 넘음", true]);
  assert.match(over.title, /한도 원문/);
  assert.equal(pageNote(pageTotals([30], [], { totalPagesLimit: { raw: "60쪽", value: 60 } })), null, "세지 않는 장이 없고 안 넘으면 없음");
});
