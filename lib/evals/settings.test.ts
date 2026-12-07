import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FACT_MAX,
  GUIDE_MAX,
  KIND_FIELDS,
  PAGES_MAX,
  POINTS_MAX,
  POINT_MAX,
  THEMES_MAX,
  TITLE_MAX,
  checkEvalEdits,
  checkGuide,
  checkPageFormatForm,
  checkPages,
  kindFactInputs,
  mergeEvalItems,
  mergeItemTitles,
  mergeKindMeta,
  pageFormatInputs,
  pageFormatRows,
  readEvalItems,
  readItemNotes,
  toKindView,
  toUnitView,
} from "./settings.ts";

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

test("평가내용 편집 검증: 쪽은 비우면 null·0.5쪽 단위, 대주제는 한 줄 정리·빈 칸 뺌·개수·길이·중복, 착안사항은 줄마다·빈 줄 뺌, 없는 번호는 거절", () => {
  const ok = checkEvalEdits(
    [
      { no: 1, pages: " 2.5 ", themes: ["  추진   배경 ", "", "추진성과"], points: "첫째 착안\r\n\n  둘째 착안  \n" },
      { no: 2, pages: "", themes: [], points: "" },
    ],
    [1, 2, 3],
  );
  assert.deepEqual(ok, {
    ok: true,
    value: [
      { no: 1, pages: 2.5, themes: ["추진 배경", "추진성과"], points: ["첫째 착안", "둘째 착안"] },
      { no: 2, pages: null, themes: [], points: [] },
    ],
  });
  const bad = (over: Partial<{ no: number; pages: string; themes: string[]; points: string }>) => checkEvalEdits([{ no: 1, pages: "", themes: [], points: "", ...over }], [1]);
  assert.equal(bad({ no: 9 }).ok, false, "없는 번호");
  for (const p of ["0", "2.3", "31", "가"]) assert.equal(bad({ pages: p }).ok, false, p);
  assert.equal(bad({ themes: Array.from({ length: THEMES_MAX + 1 }, (_, i) => `대주제 ${i}`) }).ok, false, "대주제 개수");
  assert.equal(bad({ themes: ["가".repeat(TITLE_MAX + 1)] }).ok, false, "대주제 길이");
  assert.equal(bad({ themes: ["같은 이름", " 같은  이름 "] }).ok, false, "정리 뒤 같은 이름");
  assert.equal(bad({ points: Array.from({ length: POINTS_MAX + 1 }, (_, i) => `줄 ${i}`).join("\n") }).ok, false, "착안사항 줄 수");
  assert.equal(bad({ points: "가".repeat(POINT_MAX + 1) }).ok, false, "착안사항 한 줄 길이");
  assert.equal(bad({ themes: Array.from({ length: THEMES_MAX }, (_, i) => `대주제 ${i}`) }).ok, true);
});

test("평가내용 합치기: 번호가 같은 항목의 대주제·착안사항·쪽만 바꾸고 번호·제목·비고·쪽 원문·순서·개수는 그대로, evals에 없는 번호는 거절, 입력은 그대로", () => {
  const cur = [
    { no: 1, title: "더미 평가내용 가", pages: 3, pagesRaw: "3쪽", themes: ["옛 대주제"], note: "비고", points: ["옛 착안"] },
    { no: 2, title: "더미 평가내용 나", pages: 2, pagesRaw: "2쪽", themes: [], note: "", points: [] },
    "이상한 값",
  ];
  const r = mergeEvalItems(cur, [{ no: 2, pages: null, themes: ["새 대주제 하나", "새 대주제 둘"], points: ["새 착안"] }]);
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.value[0], cur[0], "보내지 않은 평가내용은 그대로");
    assert.deepEqual(r.value[1], { no: 2, title: "더미 평가내용 나", pages: null, pagesRaw: "2쪽", themes: ["새 대주제 하나", "새 대주제 둘"], note: "", points: ["새 착안"] });
    assert.equal(r.value.length, 3);
  }
  assert.deepEqual((cur[1] as { themes: string[] }).themes, [], "입력을 바꾸지 않음");
  assert.equal(mergeEvalItems(cur, [{ no: 5, pages: null, themes: [], points: [] }]).ok, false);
  assert.equal(mergeEvalItems(null, [{ no: 1, pages: null, themes: [], points: [] }]).ok, false);
  assert.deepEqual(readEvalItems(cur).map((e) => e.no), [1, 2], "읽기는 객체 항목만");
});

test("판형 양식: 빈 칸은 열쇠 없음(다 비우면 {}), 용지는 폭·높이를 함께, 여백은 0 이상·나머지는 0 초과, 지금 값이 기본값", () => {
  const form = (vals: Record<string, string>) => (name: string) => vals[name] ?? "";
  assert.deepEqual(checkPageFormatForm(form({})), { ok: true, value: {} });
  const full = checkPageFormatForm(
    form({ pf_paper_name: " A4 ", pf_paper_w: "210", pf_paper_h: "297", pf_m_top: "20", pf_m_header: "0", pf_m_left: "15", pf_body_pt: "13", pf_body_line: "160", pf_ref_pt: "11", pf_scale: "0.95", pf_source: " 더미  작성지침 ", pf_as_of: "2026-12-07" }),
  );
  assert.deepEqual(full, {
    ok: true,
    value: { paper: { name: "A4", widthMm: 210, heightMm: 297 }, margins: { top: 20, left: 15, header: 0 }, body: { pt: 13, lineSpacingPct: 160 }, refPt: 11, volumeScale: 0.95, source: "더미 작성지침", asOf: "2026-12-07" },
  });
  assert.deepEqual(checkPageFormatForm(form({ pf_body_line: "150" })), { ok: true, value: { body: { lineSpacingPct: 150 } } });
  for (const vals of [{ pf_paper_name: "A4" }, { pf_paper_w: "210" }, { pf_m_top: "-1" }, { pf_body_pt: "0" }, { pf_scale: "가" }, { pf_source: "가".repeat(FACT_MAX + 1) }] as Array<Record<string, string>>) {
    assert.equal(checkPageFormatForm(form(vals)).ok, false, JSON.stringify(vals).slice(0, 40));
  }
  // 기본값: 지금 판형 → 칸 값, 못 읽은 판형(null)은 빈 칸. 양식 → 판형으로 돌리면 같은 값
  const fmt = full.ok ? full.value : {};
  const groups = pageFormatInputs(fmt);
  const vals = Object.fromEntries(groups.flatMap((g) => g.inputs.map((i) => [i.name, i.value])));
  assert.equal(vals.pf_paper_w, "210");
  assert.equal(vals.pf_m_bottom, "");
  assert.deepEqual(checkPageFormatForm(form(vals)), { ok: true, value: fmt }, "왕복 불변");
  assert.ok(pageFormatInputs(null).every((g) => g.inputs.every((i) => i.value === "")));
});

test("원문 칸 양식: KIND_FIELDS 칸만 적재 꼴로 바꾸고 다른 meta 칸(findings 등)은 그대로, 날짜·값 검사, 없던 칸을 비워 보내면 만들지 않음, 지금 값이 기본값", () => {
  const cur = {
    period: { raw: "1월~12월", from: "2026-01-01", to: "2026-12-31" },
    draftDue: { raw: "12월 11일", date: "2026-12-11" },
    totalPagesLimit: { raw: "본문 60쪽 이내", value: 60 },
    owner: "가나기획팀",
    findings: [{ no: 1, text: "더미 의견" }],
    extraChapters: [],
    held: "그대로",
  };
  const v = toKindView("동반성장", { guide: null, page_format: {}, meta: cur, updated_by: null, updated_at: null });
  assert.deepEqual(v.fields.map((f) => f.key), KIND_FIELDS.map((f) => f.key));
  const vals = Object.fromEntries(kindFactInputs(v.fields).flatMap((g) => g.inputs.map((i) => [i.name, i.value])));
  assert.deepEqual([vals.f_period, vals.f_period_from, vals.f_draftDue_date, vals.f_totalPagesLimit_value, vals.f_owner, vals.f_asOf], ["1월~12월", "2026-01-01", "2026-12-11", "60", "가나기획팀", ""]);
  const get = (over: Record<string, string>) => (name: string) => over[name] ?? vals[name] ?? "";
  assert.deepEqual(mergeKindMeta(cur, get({})), { ok: true, value: cur }, "그대로 보내면 그대로(없던 칸은 만들지 않음)");
  const r = mergeKindMeta(cur, get({ f_draftDue: " 12월 18일\r\n(변경) ", f_draftDue_date: "2026-12-18", f_totalPagesLimit_value: "", f_submitDue_date: "2026-12-30", f_owner: "" }));
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.value.draftDue, { raw: "12월 18일\n(변경)", date: "2026-12-18" });
    assert.deepEqual(r.value.totalPagesLimit, { raw: "본문 60쪽 이내", value: null });
    assert.deepEqual(r.value.submitDue, { raw: "", date: "2026-12-30" }, "없던 칸도 값이 있으면 만듦");
    assert.equal(r.value.owner, "", "있던 글 칸을 비우면 빈 글");
    assert.deepEqual([r.value.findings, r.value.extraChapters, r.value.held], [cur.findings, cur.extraChapters, cur.held], "다른 칸은 그대로");
  }
  assert.deepEqual(cur.draftDue, { raw: "12월 11일", date: "2026-12-11" }, "입력을 바꾸지 않음");
  for (const over of [{ f_draftDue_date: "12/18" }, { f_period_from: "2026-13" }, { f_period_from: "2026-12-31", f_period_to: "2026-01-01" }, { f_totalPagesLimit_value: "가" }, { f_owner: "가".repeat(FACT_MAX + 1) }] as Array<Record<string, string>>) {
    assert.equal(mergeKindMeta(cur, get(over)).ok, false, JSON.stringify(over).slice(0, 40));
  }
  assert.deepEqual(mergeKindMeta(null, () => ""), { ok: true, value: {} });
});
