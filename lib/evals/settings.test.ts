import assert from "node:assert/strict";
import { test } from "node:test";
import { GUIDE_MAX, PAGES_MAX, TITLE_MAX, checkGuide, checkPages, mergeItemTitles, pageFormatRows, readItemNotes, toKindView, toUnitView } from "./settings.ts";

test("쪽수: 0.5 단위·0 초과 30 이하, 빈 값·글자는 거절", () => {
  for (const ok of ["0.5", "1", "5.5", "30", 6, " 8 "]) assert.equal(checkPages(ok).ok, true, String(ok));
  for (const bad of ["", "  ", "abc", "0", "-1", "30.5", "31", "5.3", "0.25", null, undefined]) assert.equal(checkPages(bad).ok, false, String(bad));
  assert.deepEqual(checkPages("5.5"), { ok: true, value: 5.5 });
  assert.ok(PAGES_MAX === 30);
});

test("지침: 줄바꿈 정리·앞뒤 공백 제거·빈 글은 null·상한", () => {
  assert.deepEqual(checkGuide("  가나\r\n다라 \n"), { ok: true, value: "가나\n다라" });
  assert.deepEqual(checkGuide("   "), { ok: true, value: null });
  assert.deepEqual(checkGuide(null), { ok: true, value: null });
  assert.equal(checkGuide("가".repeat(GUIDE_MAX)).ok, true);
  assert.equal(checkGuide("가".repeat(GUIDE_MAX + 1)).ok, false);
  assert.equal(checkGuide(3).ok, false);
});

test("사업명: 그 지표의 평가내용 번호만, 보낸 번호만 바꾸고 다른 칸은 보존, 빈 값은 지움", () => {
  const cur = { "1": { title: "옛 사업", memo: "메모" }, "2": { title: "둘째" }, "9": { title: "옛 번호" } };
  const r = mergeItemTitles(cur, { "1": "  새  사업 ", "2": "" }, [1, 2, 3, 4]);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value, { "1": { title: "새 사업", memo: "메모" }, "9": { title: "옛 번호" } });
  assert.equal(mergeItemTitles({}, { "5": "x" }, [1, 2]).ok, false);
  assert.equal(mergeItemTitles({}, { "1": "가".repeat(TITLE_MAX + 1) }, [1]).ok, false);
  const fromNothing = mergeItemTitles(null, { "3": "셋째" }, [1, 2, 3]);
  assert.deepEqual(fromNothing, { ok: true, value: { "3": { title: "셋째" } } });
  // 입력을 바꾸지 않음
  assert.deepEqual(cur["1"], { title: "옛 사업", memo: "메모" });
});

test("item_notes 읽기: 모르는 모양은 건너뜀", () => {
  assert.deepEqual(readItemNotes({ "1": { title: "가", memo: "나" }, "2": "x", "3": null, "4": { title: 5 } }), { "1": { title: "가", memo: "나" }, "4": {} });
  assert.deepEqual(readItemNotes(null), {});
  assert.deepEqual(readItemNotes([1]), {});
});

test("지표 설정 읽기: 더미 값으로 화면 모양을 만듦(jsonb 모양이 틀려도 던지지 않음)", () => {
  const view = toUnitView({
    eval_unit_id: "SG-3",
    pages: "8",
    guide: null,
    evals: [{ no: 1, title: "더미 평가내용", pages: 2, pagesRaw: "2쪽", themes: ["가"], note: "", points: ["착안"] }, "이상한 값"],
    item_notes: { "1": { title: "더미 사업" } },
    meta: { officialNo: "3", type: "비계량", pagesAssigned: 8, pagesBasis: "규정", itemMode: "project", planSubject: false, definition: "정의", method: "방법", score: { raw: "10점" } },
    sort: 3,
    updated_by: null,
    updated_at: "2026-11-23T00:00:00Z",
    unit: [{ name: "더미 지표" }],
  });
  assert.equal(view.name, "더미 지표");
  assert.equal(view.pages, 8);
  assert.equal(view.itemMode, "project");
  assert.equal(view.evals.length, 1);
  assert.equal(view.itemNotes["1"].title, "더미 사업");
  assert.equal(view.scoreRaw, "10점");
  assert.equal(view.editedByScreen, false);
  const broken = toUnitView({ eval_unit_id: "SG-9", pages: null, guide: "g", evals: "x", item_notes: 3, meta: null, sort: null, updated_by: "u", updated_at: null, unit: null });
  assert.equal(broken.name, "SG-9");
  assert.equal(broken.itemMode, "criteria");
  assert.deepEqual(broken.evals, []);
  assert.equal(broken.editedByScreen, true);
});

test("평가구분 설정 읽기: 판형 값 줄·출처·원문 칸, 모양이 틀린 판형은 broken 표시", () => {
  const v = toKindView("동반성장", {
    guide: "공통",
    page_format: { paper: { name: "A4", widthMm: 210, heightMm: 297 }, margins: { top: 20, left: 15 }, body: { pt: 15 }, source: "더미 지침", asOf: "2026-11-23" },
    meta: { period: { raw: "1월~12월", from: null, to: null }, owner: "가나기획팀", submitDue: { raw: "12월 말", date: null }, held: "무시" },
    updated_by: null,
    updated_at: null,
  });
  assert.equal(v.source, "더미 지침");
  assert.ok(v.pageRows.some((r) => r.label === "용지" && r.value.includes("210 × 297")));
  assert.ok(v.pageRows.some((r) => r.label === "분량 환산"));
  assert.deepEqual(v.facts.map((f) => f.label), ["실적 기간", "제출 기한", "평가 주관"]);
  const bad = toKindView("기관장평가", { guide: null, page_format: { 모르는칸: 1 }, meta: {}, updated_by: null, updated_at: null });
  assert.equal(bad.pageFormatBroken, true);
  assert.deepEqual(bad.pageRows, []);
  // 값이 없는 판형 → 줄 없음(분량 환산도 안 보임)
  assert.deepEqual(pageFormatRows({}), []);
  assert.deepEqual(pageFormatRows({ source: "x" }), []);
});
