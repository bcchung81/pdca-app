// 경영관리 경평 초안 구성안(lib/reports/mg-outline.ts) 시험 — 전년 골격 읽기·추천 평가내용·AI 답 정리·절 점검·사람 편집(2026-10-09 R3).

import assert from "node:assert/strict";
import { test } from "node:test";
import { type Composition, type OutlineFile, editOf } from "./composition.ts";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { MgPart } from "./mg-types.ts";
import { MgOutlineOut, type MgOutlineOutput, type MgPriorSection, unlinkedConflicts, applyMgCompositionEdit, cleanMgComposition, defaultEvals, isMgMainStory, isMgStory, mgCloseRule, mgClosePrompt, mgCompositionIssues, mgDiagramPrompt, isDataBlock, mgBundleIssues, mgBundlePrompt, mgFindingOpenIssue, mgOutcomeIssues, mgOutcomePrompt, mgOverlapIssues, mgPartPrompt, mgPartRedo, mgSiblingOf, mgSiblingsPrompt, replaceMgPart, skeletonLines, toMgPriorSection, unclosedPartKeys } from "./mg-outline.ts";
import { reportDraftPromptsMg, reportOutlinePromptsMg } from "../prompts/sets.ts";
import { fillFrom } from "../prompts/template.ts";
import { patternOf } from "./framework-patterns.ts";
import { evidenceOf, sourceKey } from "./section.ts";
import { mgPlanPrompt } from "./mg-draft.ts";
import { warningLevel } from "./warning-levels.ts";
import { describedText } from "../ai/describe.ts";
import { linkedBundles } from "./mg-bundles.ts";

const sec = (evalNo: number, themeNo: number, mark: string, title: string, text = "본문"): MgPriorSection => ({ key: `rpt25-mg-09/MG-9/${evalNo}/${themeNo}/${mark || "body"}`, evalNo, evalTitle: `평가내용 ${evalNo} 제목`, themeNo, themeTitle: `대주제 ${evalNo}-${themeNo}`, mark, title, markers: [], text, page: null });
const PRIOR = [sec(1, 1, "", ""), sec(1, 2, "가", "가 절"), sec(1, 2, "나", "나 절"), sec(3, 1, "가", "셋째 가"), sec(4, 1, "가", "넷째 가"), sec(5, 1, "가", "다섯째 가")];

test("전년 골격: 세부평가내용별 장의 절·절 없는 대주제 본문만 읽고(그 밖 장·번호 없는 조각은 null), 평가내용 → 대주제 → 절 줄로", () => {
  const detail = toMgPriorSection({ chunk_key: "k1", text: "글", meta: { chapter: "detail", eval_no: 1, eval_title: "가치", theme_no: 2, theme_title: "대주제", mark: "가", title: "절 제목", theme_markers: ["BP"], markers: ["신규"] }, report_page_2025: 12 });
  assert.deepEqual(detail, { key: "k1", evalNo: 1, evalTitle: "가치", themeNo: 2, themeTitle: "대주제", mark: "가", title: "절 제목", markers: ["BP", "신규"], text: "글", page: 12 });
  assert.equal(toMgPriorSection({ chunk_key: "k2", meta: { chapter: "detail_theme", eval_no: 1, theme_no: 1, theme_title: "전략" } })?.mark, "", "대주제 본문은 표지 없음");
  assert.equal(toMgPriorSection({ chunk_key: "k3", meta: { chapter: "outcome", theme_no: 1 } }), null, "성과분석 장은 골격 아님");
  assert.equal(toMgPriorSection({ chunk_key: "k4", meta: { chapter: "detail", eval_no: null, theme_no: 1 } }), null);
  assert.deepEqual(skeletonLines([PRIOR[2], PRIOR[0], PRIOR[1]]), ["평가내용 1. 평가내용 1 제목", "  대주제 1. 대주제 1-1 — 절 없이 대주제 본문", "  대주제 2. 대주제 1-2", "    가. 가 절", "    나. 나 절"]);
});

test("추천 평가내용: 대응(9-3 → 3 — 2026-12-08 연계표, 예전 분석 §5는 3·4) 중 전년 골격에 있는 번호만, 대응이 없거나 골격에 없으면 그 지표의 평가내용 모두", () => {
  assert.deepEqual(defaultEvals("9-3", PRIOR), [3]);
  assert.deepEqual(defaultEvals("9-1", PRIOR), [1]);
  assert.deepEqual(defaultEvals("12-1", PRIOR), [1, 3, 4, 5], "가점은 대응 없음 → 모두");
  assert.deepEqual(defaultEvals("9-2", PRIOR), [1, 3, 4, 5], "평가내용 2가 골격에 없으면 모두");
  assert.deepEqual(defaultEvals("1-1", []), []);
});

test("추천 평가내용: 2026-11-05 새 판 카드(261103판) 대응 — 7장 과제분리·번호 이동, 3-4 신규, 14는 평가내용별, 12·13은 키 없음 (2026-11-19 '26 편람 번호)", () => {
  const evals = (unit: number[]) => unit.map((n) => sec(n, 1, "가", "절"));
  // 2026-11-19 D1 안 2: 상생 번호가 '26 편람 번호(옛 2 → 3, 옛 3 → 4, ② 지역업체 신설 — 담당 미정)
  const mg7 = evals([1, 3, 4]);
  assert.deepEqual(["7-1", "7-2", "7-3", "7-4", "7-5"].map((t) => defaultEvals(t, mg7)), [[1], [1], [1], [3], [4]], "상생·공정계약·소상공인 → 1, 지역공부방 → 3, 시설·장비 → 4");
  assert.deepEqual(defaultEvals("3-4", evals([1, 2, 3, 4])), [4], "여성 임원 → 여성 대표성");
  const mg14 = evals([1, 2, 3, 4]);
  assert.deepEqual([defaultEvals("14-1", mg14), defaultEvals("14-2", mg14)], [[1], [3]], "국정과제 이행관리 → 1, 청년인턴 → 3");
  assert.deepEqual(defaultEvals("13-5", evals([1])), [1], "평가내용 하나뿐인 혁신가점은 대응 없이 그것");
});

const out = (): MgOutlineOutput => ({
  message: "핵심",
  points: ["논점 1", "논점 2"],
  parts: [
    { evalNo: 1, themeNo: 2, themeTitle: "", mark: "나.", title: "둘째 절", story: "기존·개선형", why: "이어짐" },
    { evalNo: 1, themeNo: 2, themeTitle: "", mark: "가", title: "첫 절", story: "배경·내용·성과형", why: "" },
    { evalNo: 0, themeNo: 1, themeTitle: "", mark: "", title: "", story: "구분표 중심형", why: "" },
    { evalNo: 1, themeNo: 3, themeTitle: "새 대주제", mark: "가", title: "블록 없는 절", story: "구분표 중심형", why: "" },
  ],
  materials: [
    { id: "m1", kind: "fact", text: "사실", when: "", source: "카드", quote: "원문 구절 하나 둘 셋" },
    { id: "m2", kind: "need", text: "올해 실적", when: "", source: "", quote: "" },
  ],
  blocks: [
    { part: 1, kind: "bullets", variant: "", label: "추진배경", purpose: "왜", cells: 2, materials: ["m1", "m9"], figures: [], alts: [] },
    { part: 1, kind: "stats", variant: "", label: "추진성과", purpose: "결과", cells: 3, materials: ["m2"], figures: [], alts: [] },
    { part: 2, kind: "cards", variant: "plain", label: "추진내용", purpose: "무엇", cells: 3, materials: ["m1"], figures: [], alts: [] },
    { part: 3, kind: "bullets", variant: "", label: "x", purpose: "버림", cells: 1, materials: [], figures: [], alts: [] },
    { part: 9, kind: "bullets", variant: "", label: "x", purpose: "버림", cells: 1, materials: [], figures: [], alts: [] },
  ],
});

test("AI 답 정리: 절은 번호·표지를 정리해 평가내용 → 대주제 → 절 순, 대주제 이름은 전년 골격, 블록은 가리킨 절로 놓여 절 순서대로, 갈 곳 없는 블록·블록 없는 절은 빼고 경고", () => {
  const { composition: c, warnings } = cleanMgComposition(out(), sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "조직 및 인적자원관리", prior: PRIOR });
  assert.equal(c.mg?.indicator, "조직 및 인적자원관리");
  assert.deepEqual(
    c.mg?.parts.map((p) => [p.key, p.themeTitle, p.title, p.story]),
    [
      ["1.2.가", "대주제 1-2", "첫 절", "배경·내용·성과형"],
      ["1.2.나", "대주제 1-2", "둘째 절", "기존·개선형"],
    ],
  );
  assert.equal(c.mg?.parts[0].evalTitle, "평가내용 1 제목");
  // 블록: 1번 절(나.)의 두 블록이 2번 절(가.)의 블록 뒤로 — 절 순서
  assert.deepEqual(
    c.blocks.map((b) => [b.at, b.label]),
    [
      ["1.2.가", "추진내용"],
      ["1.2.나", "추진배경"],
      ["1.2.나", "추진성과"],
    ],
  );
  assert.deepEqual(c.blocks[1].materials, ["m1"], "재료표에 없는 번호는 뗌");
  assert.equal(c.materials.find((m) => m.id === "m1")?.found, true);
  assert.equal(c.story, "");
  assert.ok(warnings.some((w) => w.includes("놓일 절을 알 수 없는 블록 2개")));
  assert.ok(warnings.some((w) => w.includes("블록이 없는 절 1개")));
});

test("추진실적 열 표(table:result) 옆 그림 자리는 뺌(2026-10-29 — 2025 원본은 옆 그림 없이 폭을 다 씀): AI 답·사람 편집 모두, 참고 경고 「그림 자리:」, 다른 블록 그림은 그대로", () => {
  const fig = { kind: "screen" as const, desc: "시스템 화면", pos: "right" as const, size: "S" as const };
  const o = out();
  o.blocks = [
    { part: 2, kind: "table", variant: "result", label: "추진내용", purpose: "결과", cells: 2, materials: ["m1"], figures: [fig], alts: [] },
    { part: 2, kind: "cards", variant: "plain", label: "추진배경", purpose: "왜", cells: 3, materials: ["m1"], figures: [fig], alts: [] },
  ];
  const { composition: c, warnings } = cleanMgComposition(o, "", new Set(), { indicator: "지표", prior: PRIOR });
  const res = c.blocks.find((b) => b.kind === "table")!;
  assert.deepEqual(res.figures, []);
  assert.equal(c.blocks.find((b) => b.kind === "cards")!.figures.length, 1, "다른 블록 그림은 그대로");
  const w = warnings.filter((x) => x.startsWith("그림 자리:"));
  assert.equal(w.length, 1);
  assert.match(w[0], /추진실적 열 표 옆 그림 자리 1개를 뺐습니다/);
  assert.equal(warningLevel(w[0]), "info", "참고 경고");
  assert.ok(!cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR }).warnings.some((x) => x.startsWith("그림 자리:")), "뺄 것이 없으면 경고 없음");
  // 사람 편집: 그림이 붙은 칸 블록을 추진실적 열 표로 바꾸면 그림 자리를 뺌
  const e = editOf(c);
  const cardsAt = e.blocks.findIndex((b) => b.kind === "cards");
  const edited = applyMgCompositionEdit(c, { ...e, blocks: e.blocks.map((b, i) => (i === cardsAt ? { ...b, kind: "table", variant: "result", cells: 2 } : b)) });
  assert.ok(edited.composition.blocks.every((b) => !(b.kind === "table" && b.variant === "result") || !b.figures.length));
  assert.ok(edited.notes.some((x) => /^그림 자리: 추진실적 열 표 옆 그림 자리 1개/.test(x)), edited.notes.join(" | "));
});

test("구성안 점검: 「추진성과」로 닫지 않은 절(대주제 본문은 예외)·자료 필요·재료 없는 블록, 판면 경고는 없음", () => {
  const { composition: c } = cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR });
  const issues = mgCompositionIssues(c);
  // 가. 절은 추진성과 블록이 없지만 같은 대주제의 마지막 절(나.)이 추진성과로 닫아 공용으로 덮임(분석 §8.8 — 공용 추진성과 18단위)
  assert.ok(!issues.some((w) => w.includes("가. 첫 절") && w.includes("닫히지")), "가. 절은 대주제 공용 추진성과로 덮임");
  assert.ok(!issues.some((w) => w.includes("나. 둘째 절") && w.includes("닫히지")));
  assert.ok(issues.some((w) => w.startsWith("자료 필요 1건")));
  assert.ok(!issues.some((w) => w.startsWith("판면")));
  const body = { ...c, mg: { ...c.mg!, parts: [{ ...c.mg!.parts[0], key: "1.1.0", mark: "", title: "" }] }, blocks: [{ ...c.blocks[0], at: "1.1.0" }] };
  assert.ok(!mgCompositionIssues(body).some((w) => w.includes("추진성과")), "대주제 본문은 추진성과로 닫지 않아도 됨");
});

test("사람 편집: 절 제목·이야기 틀 고치기, 블록을 다른 절로 옮기면 절 순서로 다시 섬, 빠진 절의 블록·모르는 절 블록은 첫 절로, 블록 10개 넘어도 받음(경영관리 상한 32)", () => {
  const { composition: c } = cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR });
  const e = editOf(c);
  assert.deepEqual(
    e.parts?.map((p) => p.key),
    ["1.2.가", "1.2.나"],
  );
  assert.deepEqual(
    e.blocks.map((b) => b.at),
    ["1.2.가", "1.2.나", "1.2.나"],
  );
  // 나. 절 블록 하나를 가. 절로 옮기고 절 제목·틀을 고침
  const moved = applyMgCompositionEdit(c, { ...e, blocks: [e.blocks[1], e.blocks[0], { ...e.blocks[2], at: "1.2.가" }], parts: [{ key: "1.2.가", title: "고친 제목", story: "문제·해결형" }, { key: "1.2.나", title: "둘째 절", story: "없는 틀" }] }).composition;
  assert.deepEqual(
    moved.blocks.map((b) => [b.at, b.label]),
    [
      ["1.2.가", "추진내용"],
      ["1.2.가", "추진성과"],
      ["1.2.나", "추진배경"],
    ],
  );
  assert.equal(moved.mg?.parts[0].title, "고친 제목");
  assert.equal(moved.mg?.parts[0].story, "문제·해결형");
  assert.equal(moved.mg?.parts[1].story, "기존·개선형", "모르는 틀이면 그대로");
  assert.equal(moved.blocks[1].by, "human", "절을 옮긴 블록은 사람이 고친 블록");
  // 나. 절을 빼면 그 블록은 첫 절로
  const dropped = applyMgCompositionEdit(c, { ...e, parts: [{ key: "1.2.가", title: "첫 절", story: "배경·내용·성과형" }] });
  assert.deepEqual(dropped.composition.mg?.parts.map((p) => p.key), ["1.2.가"]);
  assert.ok(dropped.composition.blocks.every((b) => b.at === "1.2.가"));
  assert.ok(dropped.notes.some((n) => n.includes("첫 절로 옮겼습니다")));
  // 블록 12개(주요사업 상한 10을 넘음)
  const many = applyMgCompositionEdit(c, { ...e, blocks: Array.from({ length: 12 }, () => ({ ...e.blocks[0] })) });
  assert.equal(many.composition.blocks.length, 12);
});

// ---------------------------------------------------------------------------
// 같은 지표 다른 카드의 짜임(형제) — 대주제·절 겹침 점검과 구성안 요청(2026-10-09)

const plan = (parts: Array<[number, number, string, string]>, story = "배경·내용·성과형") => {
  const { composition } = cleanMgComposition(
    {
      ...out(),
      parts: parts.map(([evalNo, themeNo, mark, title]) => ({ evalNo, themeNo, themeTitle: "", mark, title, story, why: "" })),
      blocks: parts.flatMap((_, i) => [
        { part: i + 1, kind: "cards", variant: "plain", label: "추진내용", purpose: "무엇", cells: 3, materials: ["m1"], figures: [], alts: [] },
        { part: i + 1, kind: "stats", variant: "", label: "추진성과", purpose: "결과", cells: 2, materials: ["m2"], figures: [], alts: [] },
      ]),
    } as MgOutlineOutput,
    sourceKey("원문 구절 하나 둘 셋"),
    new Set(),
    { indicator: "조직 및 인적자원관리", prior: PRIOR },
  );
  return composition;
};

test("mgSiblingOf: 구성안의 절마다 열쇠·이름·틀·블록 서명, 구성안이 없거나 경영관리 골격이 없으면 null", () => {
  const sib = mgSiblingOf("9-1", plan([[1, 2, "가", "첫 절"]]))!;
  assert.equal(sib.taskNo, "9-1");
  assert.deepEqual(sib.parts.map((p) => [p.key, p.story, p.signature]), [["1.2.가", "배경·내용·성과형", "cards:plain → stats"]]);
  assert.match(sib.parts[0].label, /평가내용 1 · 대주제 2 · 가\. 첫 절/);
  assert.equal(mgSiblingOf("9-1", null), null);
  assert.equal(mgSiblingOf("9-1", { ...plan([[1, 2, "가", "첫 절"]]), mg: undefined }), null);
});

test("mgOverlapIssues: 같은 절 열쇠·같은 대주제 본문·같은 대주제 안 같은 절 제목이면 겹침 경고, 다른 절이면 없음", () => {
  const sib = mgSiblingOf("9-1", plan([[1, 2, "가", "첫 절"]]))!;
  const same = mgOverlapIssues(plan([[1, 2, "가", "다른 제목"]]), [sib]);
  assert.equal(same.length, 1);
  assert.match(same[0], /^겹침: 평가내용 1 · 대주제 2 · 가\. 다른 제목 — 9-1 카드 구성안도 같은 절\(1\.2\.가\)/);
  assert.match(mgOverlapIssues(plan([[1, 2, "나", "첫 절"]]), [sib])[0] ?? "", /같은 제목/);
  assert.deepEqual(mgOverlapIssues(plan([[1, 2, "나", "둘째 절"]]), [sib]), [], "같은 대주제의 다른 절은 겹침 아님");
  assert.deepEqual(mgOverlapIssues(plan([[1, 2, "가", "첫 절"]]), []), []);
});

test("구성안 요청: 형제 짜임·도식 후보 절을 채우면 자리표시가 남지 않고, 없으면 빈 글", () => {
  const op = reportOutlinePromptsMg().prompts;
  const sib = mgSiblingOf("9-1", plan([[1, 2, "가", "첫 절"]]))!;
  const text = mgSiblingsPrompt(op, [sib]);
  assert.doesNotMatch(text, /\{\{\w+\}\}/);
  assert.match(text, /9-1/);
  assert.match(text, /1\.2\.가/);
  assert.equal(mgSiblingsPrompt(op, []), "");
  const d = mgDiagramPrompt(op, [{ kind: "hub", why: "기관 3곳", own: true }, { kind: "table", why: "수치 줄", own: false }]);
  assert.doesNotMatch(d, /\{\{\w+\}\}/);
  assert.match(d, /hub — 기관 3곳/);
  assert.match(d, /table — 수치 줄/);
  assert.equal(mgDiagramPrompt(op, []), "");
});

test("구성안 점검 — 성과로 닫기(14개 지표 육안 §8.8: 추진성과 행 없이 끝나는 절 46%, 「추진실적」 열·대주제 공용 추진성과를 인정하면 22%): 「추진실적」·「성과」 라벨도 닫음, 같은 대주제 마지막 절의 추진성과는 앞 절도 덮음", () => {
  const base = cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR }).composition;
  const parts = [
    { ...base.mg!.parts[0], key: "1.2.가", themeNo: 2, mark: "가", title: "첫 절" },
    { ...base.mg!.parts[0], key: "1.2.나", themeNo: 2, mark: "나", title: "둘째 절" },
    { ...base.mg!.parts[0], key: "1.3.가", themeNo: 3, mark: "가", title: "셋째 절" },
  ];
  const blk = (at: string, label: string, kind = "cards") => ({ ...base.blocks[0], at, label, kind: kind as never, materials: ["m1"], purpose: "목적" });
  const c = (blocks: ReturnType<typeof blk>[]) => ({ ...base, mg: { ...base.mg!, parts }, blocks });
  // 가: 추진내용만이지만 같은 대주제 마지막 절(나)이 추진성과로 닫음 → 덮임. 3.가: 구분표 「구분·주요활동·추진실적」으로 닫음
  const ok = mgCompositionIssues(c([blk("1.2.가", "추진내용"), blk("1.2.나", "추진성과", "stats"), blk("1.3.가", "구분·주요활동·추진실적", "table")]));
  assert.ok(!ok.some((w) => w.includes("닫히지")), ok.join("\n"));
  // 나가 닫지 않으면 가·나 모두 알림, 문구는 「대부분」이라 단정하지 않음
  const bad = mgCompositionIssues(c([blk("1.2.가", "추진내용"), blk("1.2.나", "추진내용"), blk("1.3.가", "추진실적", "table")]));
  const w = bad.filter((x) => x.includes("닫히지"));
  assert.equal(w.length, 2, bad.join("\n"));
  assert.doesNotMatch(w[0], /대부분/);
  assert.match(w[0], /추진실적/);
});

test("구성안 점검 — 여는 블록이 '25 지적 대응(2026-10-17 서사 순서 S): 핵심 메시지·절마다 첫 블록 목적·라벨에 지적어면 참고 경고 한 줄, 첫 블록이 아닌 지적 해소 블록은 통과", () => {
  const base = cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR }).composition;
  const parts = [
    { ...base.mg!.parts[0], key: "1.2.가", themeNo: 2, mark: "가", title: "첫 절" },
    { ...base.mg!.parts[0], key: "1.2.나", themeNo: 2, mark: "나", title: "둘째 절" },
  ];
  const blk = (at: string, label: string, purpose: string) => ({ ...base.blocks[0], at, label, kind: "cards" as never, materials: ["m1"], purpose });
  const c = (message: string, blocks: ReturnType<typeof blk>[]) => ({ ...base, message, mg: { ...base.mg!, parts }, blocks });
  const ok = c("현장 민원 처리 시간을 줄여 이용자 불편 해소", [blk("1.2.가", "추진배경", "현장 민원 지연 문제"), blk("1.2.가", "추진내용", "'25 평가위원 지적을 해소한 전후 비교"), blk("1.2.나", "추진배경", "정부 지침 요구")]);
  assert.equal(mgFindingOpenIssue(ok), "");
  assert.ok(!mgCompositionIssues(ok).some((w) => w.includes("지적 대응에서 시작")));
  const bad = c("'25 지적 해소로 체계 고도화", [blk("1.2.가", "지적개선", "평가 의견 반영"), blk("1.2.나", "추진배경", "개선 요구에 대응"), blk("1.2.나", "추진성과", "성과")]);
  const w = mgFindingOpenIssue(bad);
  assert.match(w, /^구성안: 여는 블록이 '25 지적 대응에서 시작 — 이 과제의 가치\(왜\)에서 시작하고 지적 대응은 그것을 해소하는 블록 하나로/);
  assert.match(w, /핵심 메시지 · .*첫 절 첫 블록 · .*둘째 절 첫 블록/);
  assert.equal(mgCompositionIssues(bad).filter((x) => x === w).length, 1);
  assert.equal(warningLevel(w), "info", "참고 등급 — 자동 고치기·막힘 아님");
});

test("구성안 점검 — 여는 블록 문제 칸 한 줄 허용(2026-10-30 사용자 결정): 첫 항목·라벨이 지적일 때만 경고", () => {
  const base = cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR }).composition;
  const parts = [
    { ...base.mg!.parts[0], key: "1.2.가", themeNo: 2, mark: "가", title: "첫 절" },
    { ...base.mg!.parts[0], key: "1.2.나", themeNo: 2, mark: "나", title: "둘째 절" },
  ];
  const blk = (at: string, label: string, purpose: string, materials: string[]) => ({ ...base.blocks[0], at, label, kind: "cards" as never, materials, purpose });
  const mat = (id: string, kind: "fact" | "quote", text: string) => ({ id, kind, text, when: "", source: "", quote: "", found: false });
  const mats = [mat("m1", "fact", "전년 자체평가 보완점 글"), mat("m2", "quote", "평가위원 지적 글")];
  const c = (blocks: ReturnType<typeof blk>[]) => ({ ...base, message: "현장 민원 처리 시간을 줄여 이용자 불편 해소", materials: mats, mg: { ...base.mg!, parts }, blocks });
  // (a) 목적이 자체평가로 시작하고 첫 재료가 자체평가 글이면 둘째 재료가 지적이어도 경고 없음
  const a = c([blk("1.2.가", "추진배경", "전년 자체평가 보완점과 지적을 함께 풀어 보인다", ["m1", "m2"]), blk("1.2.나", "추진배경", "정부 지침 요구", ["m1"])]);
  assert.equal(mgFindingOpenIssue(a), "");
  // (b) 첫 재료가 지적 글이면 목적이 지적으로 시작하지 않아도 경고
  const b = c([blk("1.2.가", "추진배경", "현장 민원 지연 문제", ["m2"]), blk("1.2.나", "추진배경", "정부 지침 요구", ["m1"])]);
  const w = mgFindingOpenIssue(b);
  assert.match(w, /첫 절 첫 블록/);
  assert.doesNotMatch(w, /둘째 절/);
  // 목적이 연도 머리 뒤 지적 어휘로 시작하면 경고(첫 재료는 지적 아님)
  const d = c([blk("1.2.가", "추진배경", "'25 지적을 풀어 보인다", ["m1"]), blk("1.2.나", "추진배경", "정부 지침 요구", ["m1"])]);
  assert.match(mgFindingOpenIssue(d), /첫 절 첫 블록/);
});

// 절별 「이 틀로 다시 짜기」(2026-10-10 사용자 결정): 그 절 블록만 바꾸고 다른 절은 그대로
const current = () => {
  const { composition } = cleanMgComposition(out(), sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "조직 및 인적자원관리", prior: PRIOR });
  // 둘째 절(1.2.나)의 블록은 사람이 고른 블록으로 둠(다른 절의 사람 편집이 남는지 보려고)
  return { ...composition, blocks: composition.blocks.map((b) => (b.at === "1.2.나" ? { ...b, by: "human" as const, purpose: "사람이 고친 목적" } : b)) };
};
const redoOut = (): MgOutlineOutput => ({
  message: "새 핵심",
  points: ["새 논점"],
  // AI가 표지를 바꿔 내도 앱은 고른 절 열쇠로 둠
  parts: [{ evalNo: 1, themeNo: 2, themeTitle: "", mark: "다", title: "다시 짠 절", story: "문제·해결형", why: "문제에서 해결로" }],
  materials: [
    { id: "m1", kind: "fact", text: "사실", when: "", source: "카드", quote: "원문 구절 하나 둘 셋" },
    { id: "m2", kind: "fact", text: "새 사실", when: "", source: "카드", quote: "원문 구절 하나 둘 셋" },
    { id: "m3", kind: "fact", text: "안 쓰는 재료", when: "", source: "카드", quote: "원문 구절 하나 둘 셋" },
  ],
  blocks: [
    { part: 1, kind: "bullets", variant: "", label: "문제", purpose: "무엇이 문제", cells: 2, materials: ["m1"], figures: [], alts: [] },
    { part: 1, kind: "compare", variant: "panels", label: "해결", purpose: "어떻게", cells: 2, materials: ["m2"], figures: [], alts: [] },
    { part: 1, kind: "stats", variant: "", label: "추진성과", purpose: "결과", cells: 2, materials: ["m2"], figures: [], alts: [] },
  ],
});

test("절 다시 짜기 합치기(replaceMgPart): 고른 절 블록만 새 블록(AI가 표지를 바꿔도 그 절 열쇠), 다른 절의 블록·사람 편집은 그대로, 절 순서 유지, 틀·둔 이유는 바뀜", () => {
  const cur = current();
  const next = cleanMgComposition(redoOut(), sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "조직 및 인적자원관리", prior: PRIOR }).composition;
  const r = replaceMgPart(cur, next, "1.2.가", "문제·해결형");
  assert.equal(r.changed, true);
  const c = r.composition;
  // 지금 구성안: 1.2.가 = 추진내용 1개, 1.2.나 = 추진배경·추진성과(사람이 고른 블록)
  assert.deepEqual(c.blocks.map((b) => [b.at, b.label]), [["1.2.가", "문제"], ["1.2.가", "해결"], ["1.2.가", "추진성과"], ["1.2.나", "추진배경"], ["1.2.나", "추진성과"]], "절 순서대로 — 다시 짠 절의 옛 블록(추진내용)은 빠짐");
  assert.ok(c.blocks.filter((b) => b.at === "1.2.나").every((b) => b.by === "human" && b.purpose === "사람이 고친 목적"), "다른 절의 사람 편집은 그대로");
  const part = c.mg!.parts.find((p) => p.key === "1.2.가")!;
  assert.deepEqual([part.story, part.why, part.title], ["문제·해결형", "문제에서 해결로", "첫 절"], "틀·둔 이유는 바뀌고 제목은 지금 것");
  assert.deepEqual(c.mg!.parts.map((p) => p.key), ["1.2.가", "1.2.나"], "절 목록은 그대로");
  assert.equal(c.message, cur.message, "핵심 메시지·논점은 지금 구성안 것");
});

test("절 다시 짜기 합치기: 새 재료는 같은 글·구절이면 지금 번호를, 아니면 겹치지 않는 새 번호로(쓰지 않는 새 재료는 안 넣음), 옛 블록만 쓰던 재료는 빼고 자료 필요는 남김", () => {
  const cur = current();
  const next = cleanMgComposition(redoOut(), sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "조직 및 인적자원관리", prior: PRIOR }).composition;
  const c = replaceMgPart(cur, next, "1.2.가", "문제·해결형").composition;
  const ids = c.materials.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, "재료 번호가 겹치지 않음");
  const mat = (id: string) => c.materials.find((m) => m.id === id)!;
  const redo = c.blocks.filter((b) => b.at === "1.2.가");
  assert.equal(mat(redo[0].materials[0]).text, "사실");
  assert.equal(redo[0].materials[0], "m1", "같은 재료는 지금 번호(m1)");
  assert.equal(mat(redo[1].materials[0]).text, "새 사실");
  assert.notEqual(redo[1].materials[0], "m2", "새 재료는 새 번호(지금 m2 = 자료 필요와 안 겹침)");
  assert.ok(!c.materials.some((m) => m.text === "안 쓰는 재료"), "새 블록이 안 쓰는 새 재료는 넣지 않음");
  assert.ok(c.materials.some((m) => m.id === "m2" && m.kind === "need"), "다른 절(1.2.나 추진성과)이 쓰는 자료 필요 m2는 그대로");
  // 옛 블록만 쓰던 재료는 빠짐: 1.2.가의 옛 블록(추진내용)만 쓰던 재료가 있으면 — 여기서는 m1을 1.2.나도 써서 남음
  assert.ok(c.materials.some((m) => m.id === "m1"));
  const solo = { ...cur, materials: [...cur.materials, { ...cur.materials[0], id: "m7", text: "옛 절만 쓰던 재료" }], blocks: cur.blocks.map((b) => (b.at === "1.2.가" ? { ...b, materials: ["m7"] } : b)) };
  assert.ok(!replaceMgPart(solo, next, "1.2.가", "문제·해결형").composition.materials.some((m) => m.id === "m7"), "옛 블록만 쓰던 재료는 뺌");
});

test("절 다시 짜기 합치기: AI가 블록을 못 내면 그대로(changed false), 없는 절이면 그대로, 블록 상한을 넘는 새 블록은 버림", () => {
  const cur = current();
  const empty = { ...cur, blocks: [], materials: [] };
  assert.equal(replaceMgPart(cur, empty, "1.2.가", "문제·해결형").changed, false);
  assert.equal(replaceMgPart(cur, cur, "9.9.가", "문제·해결형").changed, false);
  const many = { ...cur, blocks: Array.from({ length: 40 }, (_, i) => ({ ...cur.blocks[0], label: `b${i}` })) };
  const r = replaceMgPart(cur, many, "1.2.가", "문제·해결형");
  assert.ok(r.composition.blocks.length <= 32);
  assert.ok(r.notes.some((n) => n.includes("블록 상한")));
});

test("절 다시 짜기 요청 글: 고른 절 열쇠·이름·틀과 다른 절 요약을 채우면 자리표시가 남지 않고, 없는 절이면 null", () => {
  const op = reportOutlinePromptsMg().prompts;
  const cur = current();
  const redo = mgPartRedo(cur, "1.2.가", "문제·해결형")!;
  assert.deepEqual(redo.others.map((o) => o.key), ["1.2.나"]);
  const text = mgPartPrompt(op, redo);
  assert.doesNotMatch(text, /\{\{\w+\}\}/);
  assert.match(text, /이 절만 다시 짜기/);
  assert.match(text, /\[1\.2\.가\]/);
  assert.match(text, /「문제·해결형」/);
  assert.match(text, /다른 절 \[1\.2\.나\]/);
  assert.equal(mgPartRedo(cur, "9.9.가", "문제·해결형"), null);
});

test("절 다시 짜기(짜임 고르기 — 2026-10-12): 틀 없이 구성 패턴·예시 절로 다시 짜면 AI가 그 절의 틀을 고르게 하고(요청 글), 고른 짜임 글을 다른 절 목록 뒤에 붙임", () => {
  const op = reportOutlinePromptsMg().prompts;
  const cur = current();
  const redo = mgPartRedo(cur, "1.2.가", undefined, { pattern: patternOf("pool-3-2"), example: { key: "rpt25-mg-01/MG-1/1/1/가", title: "2025 보고서 예시", where: "평가내용 1", text: "추진배경 | 예시 글", images: 0 } })!;
  assert.equal(redo.story, undefined);
  const text = mgPartPrompt(op, redo);
  assert.doesNotMatch(text, /\{\{[^}]+\}\}/);
  assert.match(text, /아래 담당자가 고른 짜임·요청대로 다시 짜/);
  assert.match(text, /story\(주 틀\)·subStory\(보조 틀\)는 이 절의 성격과/);
  assert.doesNotMatch(text, /subStory는 빈 글입니다/);
  assert.match(text, /다른 절 \[1\.2\.나\][\s\S]*담당자가 고른 짜임[\s\S]*3단-2[\s\S]*2025 예시 절 — 2025 보고서 예시/, "다른 절 목록 뒤에 짜임");
  assert.match(text, /절 끝 라벨 「추진성과」 블록/);
  // 틀을 고르면 예전 글 그대로(그 틀 하나로)
  assert.match(mgPartPrompt(op, mgPartRedo(cur, "1.2.가", "문제·해결형")!), /story는 「문제·해결형」, subStory는 빈 글입니다/);
});

test("절 다시 짜기 합치기(짜임 고르기): 틀을 고르지 않았으면 AI가 적은 주 틀·보조 틀(정리된 12종)을, 고른 짜임은 그 절에 남기고 다시 짜면 바뀜", () => {
  const cur = current();
  const out = { ...redoOut(), parts: [{ ...redoOut().parts[0], story: "문제ㆍ해결형", subStory: "계량 모니터링형" }] };
  const next = cleanMgComposition(out, sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "조직 및 인적자원관리", prior: PRIOR }).composition;
  const frame = { pattern: "pool-3-2", request: "배경을 셋으로" };
  const r = replaceMgPart(cur, next, "1.2.가", { frame });
  const part = r.composition.mg!.parts.find((p) => p.key === "1.2.가")!;
  assert.deepEqual([part.story, part.subStory, part.frame], ["문제·해결형", "계량 모니터링형", frame], "AI가 고른 틀(가운뎃점 정리)·보조 틀·고른 짜임");
  assert.equal(r.composition.mg!.parts.find((p) => p.key === "1.2.나")!.frame, undefined, "다른 절은 그대로");
  // 틀을 고르면 그 틀(보조 틀은 지움), 짜임 기록 없이 다시 짜면 옛 기록은 지움
  const again = replaceMgPart(r.composition, next, "1.2.가", "기존·개선형").composition.mg!.parts.find((p) => p.key === "1.2.가")!;
  assert.deepEqual([again.story, again.subStory, again.frame], ["기존·개선형", undefined, undefined]);
  // AI가 틀을 못 적었으면 지금 틀 그대로
  const blank = cleanMgComposition({ ...redoOut(), parts: [{ ...redoOut().parts[0], story: "모르는 틀" }] }, sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "x", prior: PRIOR }).composition;
  assert.equal(replaceMgPart(cur, blank, "1.2.가", {}).composition.mg!.parts.find((p) => p.key === "1.2.가")!.story, cur.mg!.parts.find((p) => p.key === "1.2.가")!.story);
});

// ---------------------------------------------------------------------------
// 닫기 관례(2026-10-12 사용자 결정 D2): 그 지표 2025 절이 모두 「추진성과」 행으로 닫혔으면 엄격 — 절마다 마지막 블록 라벨 「추진성과」

test("닫기 관례: 2025 절(표지 있는 것) 글이 모두 「추진성과 |」 줄을 가지면 엄격, 하나라도 없으면 기본, 대주제 본문은 셈에서 뺌, 절이 없으면 기본(total 0)", () => {
  const closed = (mark: string) => sec(1, 2, mark, `${mark} 절`, `추진배경 | 배경\n\n추진성과 | ∙ 7분 → 1분`);
  assert.deepEqual(mgCloseRule([sec(1, 1, "", ""), closed("가"), closed("나")]), { strict: true, majority: false, closed: 2, total: 2 });
  assert.deepEqual(mgCloseRule([closed("가"), sec(1, 2, "나", "나 절", "구분 | 주요활동 | 추진실적")]), { strict: false, majority: true, closed: 1, total: 2 }, "절반(1/2)은 과반 단계");
  assert.deepEqual(mgCloseRule([closed("가"), sec(1, 2, "나", "나 절", "추진내용 | ∙ 추진성과 점검 체계 마련")]).strict, false, "줄머리가 아닌 「추진성과」 낱말은 안 셈");
  assert.deepEqual(mgCloseRule(PRIOR.filter((x) => !x.mark)), { strict: false, majority: false, closed: 0, total: 0 });
  const open = (mark: string) => sec(1, 2, mark, `${mark} 절`, "구분 | 주요활동 | 추진실적");
  assert.deepEqual(mgCloseRule([closed("가"), closed("나"), closed("다"), open("라"), open("마")]), { strict: false, majority: true, closed: 3, total: 5 }, "과반(3/5)");
  assert.deepEqual(mgCloseRule([closed("가"), open("나"), open("다")]), { strict: false, majority: false, closed: 1, total: 3 }, "미만(1/3)은 loose");
  const op = reportOutlinePromptsMg().prompts;
  for (const set of [op, reportDraftPromptsMg().prompts]) {
    const t = mgClosePrompt(set, [closed("가"), closed("나"), closed("다"), open("라"), open("마")], "지표");
    assert.match(t, /절 5개 중 3개가 「추진성과」 행으로 닫혔습니다/, set.feature);
    assert.match(t, /성과가 없는 절만 추진내용으로 끝납니다/, set.feature);
    assert.doesNotMatch(t, /\{\{\w+\}\}/);
    assert.doesNotMatch(mgClosePrompt(set, [closed("가"), open("나"), open("다")], "지표"), /성과가 없는 절만/, "과반 미만은 loose 문구");
  }
  assert.match(mgClosePrompt(op, [closed("가"), closed("나")], "AI 활용 혁신"), /^「닫기 관례」 이 지표\(「AI 활용 혁신」\)의 2025 보고서는 절 2개가 모두 라벨 「추진성과」 행으로 닫혔습니다/);
  assert.match(mgClosePrompt(op, PRIOR, "지표"), /절마다 닫는 모양이 다릅니다/);
  assert.match(mgClosePrompt(op, [], "지표"), /절 글이 없어 기본 규칙대로/);
  for (const t of [mgClosePrompt(op, [closed("가")], "x"), mgClosePrompt(op, PRIOR, "x"), mgClosePrompt(op, [], "x")]) assert.doesNotMatch(t, /\{\{\w+\}\}/);
});

test("닫기 관례(F2, 2026-10-17): 엄격이 아니면 기본은 대주제 마지막 절 하나의 공용 추진성과 — 중간 절은 추진성과 행 없이 끝나도 되고, 절이 하나뿐인 대주제는 그 절이 닫음(구성안·집필 요청 둘 다)", () => {
  const dp = reportDraftPromptsMg().prompts;
  for (const set of [reportOutlinePromptsMg().prompts, dp]) {
    for (const prior of [PRIOR, []]) {
      const t = mgClosePrompt(set, prior, "지표");
      assert.match(t, /대주제에 절이 둘 이상이면 기본은 그 대주제 마지막 절 하나가 공용 「추진성과」로 닫고/, set.feature);
      assert.match(t, /중간 절은 추진성과 행 없이 .*실행 내용.*끝나도/, set.feature);
      assert.match(t, /절이 하나뿐인 대주제는 그 절이/, set.feature);
      assert.doesNotMatch(t, /\{\{\w+\}\}/);
    }
    assert.doesNotMatch(mgClosePrompt(set, [sec(1, 2, "가", "가 절", "추진성과 | 결과"), sec(1, 2, "나", "나 절", "추진성과 | 결과")], "지표"), /중간 절은/, "엄격 지표는 절마다 닫음 — 중간 절 면제 문구 없음");
  }
});

test("성과로 닫기(기본): 같은 대주제의 중간 절은 추진성과 없이도 경고하지 않고 마지막 절이 닫지 않으면 둘 다 경고, 절이 하나뿐인 대주제는 그 절이 닫아야 함", () => {
  const part = (themeNo: number, mark: string) => ({ key: `1.${themeNo}.${mark}`, evalNo: 1, evalTitle: "", themeNo, themeTitle: "", mark, title: `${mark} 절`, story: "" as const, why: "" });
  const parts = [part(1, "가"), part(1, "나"), part(1, "다"), part(2, "가")];
  const blocks = [
    { at: "1.1.가", label: "추진내용" },
    { at: "1.1.나", label: "추진내용", kind: "table", variant: "" },
    { at: "1.1.다", label: "추진성과" },
    { at: "1.2.가", label: "추진내용" },
  ];
  assert.deepEqual(unclosedPartKeys(parts, blocks), ["1.2.가"], "1.1은 마지막 절(다)이 닫아 중간 절(가·나)은 통과, 하나뿐인 1.2의 가는 경고");
  assert.deepEqual(unclosedPartKeys(parts, blocks.map((b) => (b.at === "1.1.다" ? { ...b, label: "추진내용" } : b))), ["1.1.가", "1.1.나", "1.1.다", "1.2.가"], "마지막 절이 안 닫으면 그 대주제 모든 절 경고");
});

test("성과로 닫기(엄격): 마지막 블록 라벨이 「추진성과」여야 함 — 「추진실적」 표·대주제 공용 추진성과는 인정하지 않음, 대주제 본문은 예외", () => {
  const parts = [
    { key: "1.2.가", evalNo: 1, evalTitle: "", themeNo: 2, themeTitle: "", mark: "가", title: "첫 절", story: "" as const, why: "" },
    { key: "1.2.나", evalNo: 1, evalTitle: "", themeNo: 2, themeTitle: "", mark: "나", title: "둘째 절", story: "" as const, why: "" },
    { key: "1.3.0", evalNo: 1, evalTitle: "", themeNo: 3, themeTitle: "본문", mark: "", title: "", story: "" as const, why: "" },
  ];
  const blocks = [
    { at: "1.2.가", label: "추진성과" },
    { at: "1.2.가", label: "추진실적" },
    { at: "1.2.나", label: "추진 성과" },
    { at: "1.3.0", label: "추진내용" },
  ];
  assert.deepEqual(unclosedPartKeys(parts, blocks, true), ["1.2.가"], "가는 「추진성과」 뒤에 「추진실적」 표로 끝남, 나는 띄어쓰기 무시");
  assert.deepEqual(unclosedPartKeys(parts, blocks), [], "기본 규칙은 그대로(「추진실적」·「성과」 라벨 인정)");
  // 공용 추진성과: 가는 추진내용뿐, 같은 대주제 마지막 절(나)이 추진성과 — 기본은 덮이고 엄격은 아님
  const shared = [{ at: "1.2.가", label: "추진내용" }, { at: "1.2.나", label: "추진성과" }];
  assert.deepEqual(unclosedPartKeys(parts, shared), []);
  assert.deepEqual(unclosedPartKeys(parts, shared, true), ["1.2.가"]);
});

test("구성안(엄격 지표): 정리할 때 전년 골격으로 strictClose를 남기고, 점검이 같은 규칙으로 「마지막 블록 추진성과」 경고 — 사람 편집·절 다시 짜기에도 남음", () => {
  const strictPrior = [sec(1, 2, "가", "가 절", "추진성과 | 결과"), sec(1, 2, "나", "나 절", "추진성과 | 결과")];
  const { composition: c } = cleanMgComposition(out(), "", new Set(), { indicator: "AI 활용 혁신", prior: strictPrior });
  assert.equal(c.mg?.strictClose, true);
  assert.equal(cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR }).composition.mg?.strictClose, undefined, "기본 지표는 남기지 않음");
  // out(): 가 절은 추진내용(cards)뿐, 나 절은 추진배경 → 추진성과 — 기본이면 공용으로 덮였지만 엄격이면 가 절 경고
  const issues = mgCompositionIssues(c);
  const w = issues.filter((x) => x.startsWith("절:"));
  assert.equal(w.length, 1, issues.join("\n"));
  assert.match(w[0], /가\. 첫 절의 마지막 블록이 라벨 「추진성과」가 아닙니다/);
  assert.equal(applyMgCompositionEdit(c, editOf(c)).composition.mg?.strictClose, true, "사람 편집 뒤에도 남음");
});

const CHUNK_DIR = resolve(import.meta.dirname, "../../resources/knowledge/_chunks");
const chunkFiles = existsSync(CHUNK_DIR) ? readdirSync(CHUNK_DIR).filter((f) => /^rpt25-mg-\d+\.jsonl$/.test(f)) : [];
test("실제 2025 조각: 14개 지표 중 엄격 닫기는 MG-12(안전한 일터 조성)·MG-13(AI 활용 혁신)뿐 — 육안 판정(분석 §8.7·§8.8)과 같음", { skip: chunkFiles.length !== 14 && "2025 경영관리 보고서 조각(resources/knowledge/_chunks/rpt25-mg-*.jsonl — git 밖) 14개가 없음" }, () => {
  const strict: string[] = [];
  for (const f of chunkFiles) {
    const rows = readFileSync(resolve(CHUNK_DIR, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const prior = rows.flatMap((r) => {
      const x = toMgPriorSection(r);
      return x ? [x] : [];
    });
    if (mgCloseRule(prior).strict) strict.push(String(rows[0]?.business));
  }
  assert.deepEqual(strict.sort(), ["MG-12", "MG-13"]);
});

// ---------------------------------------------------------------------------
// 주 틀 + 보조 틀(2026-10-12 C5 — 섞음 대신, 주요사업과 같게)·재료 상한(C6)·평가내용 번호 확인(C11)

test("이야기 틀(경영관리): 스키마는 문자열로 받아 파싱이 실패하지 않고(2026-10-12 — 가운뎃점 변형 하나로 답 전체가 실패하던 enum 대신), 정리가 12종으로 맞춤 — 섞음·모르는 틀은 빈 글, 보조 틀은 주 틀과 다를 때만 남김", () => {
  const ok = out();
  assert.equal(MgOutlineOut.safeParse(ok).success, true);
  const mixed = { ...ok, parts: ok.parts.map((x, i) => (i === 0 ? { ...x, story: "섞음" } : x)) };
  assert.equal(MgOutlineOut.safeParse(mixed).success, true, "섞음도 파싱은 통과(정리에서 버림)");
  const withSub = { ...ok, parts: ok.parts.map((x, i) => (i === 0 ? { ...x, subStory: "단계·연도 로드맵형" } : i === 1 ? { ...x, subStory: "" } : x)) };
  assert.equal(MgOutlineOut.safeParse(withSub).success, true, "보조 틀은 문자열");
  const c = cleanMgComposition(mixed as unknown as MgOutlineOutput, "", new Set(), { indicator: "지표", prior: PRIOR }).composition;
  assert.equal(c.mg?.parts.find((p) => p.key === "1.2.나")?.story, "", "섞음은 정리에서 빈 글");
  const variant = { ...ok, parts: ok.parts.map((x, i) => (i === 0 ? { ...x, story: "기존ㆍ개선형", subStory: "단계･연도 로드맵형" } : i === 1 ? { ...x, story: " 배경 · 내용 · 성과형 " } : x)) };
  const vc = cleanMgComposition(variant, "", new Set(), { indicator: "지표", prior: PRIOR }).composition;
  assert.deepEqual(vc.mg?.parts.map((p) => [p.key, p.story, p.subStory]), [["1.2.가", "배경·내용·성과형", undefined], ["1.2.나", "기존·개선형", "단계·연도 로드맵형"]], "가운뎃점 변형·띄어쓰기를 정식 이름으로");
  const same = { ...ok, parts: ok.parts.map((x, i) => (i === 0 ? { ...x, subStory: "기존·개선형" as const } : i === 1 ? { ...x, subStory: "문제·해결형" as const } : x)) };
  const sc = cleanMgComposition(same, "", new Set(), { indicator: "지표", prior: PRIOR }).composition;
  assert.equal(sc.mg?.parts.find((p) => p.key === "1.2.나")?.subStory, undefined, "보조 틀 = 주 틀이면 버림");
  assert.equal(sc.mg?.parts.find((p) => p.key === "1.2.가")?.subStory, "문제·해결형");
});

test("이야기 틀(경영관리) 사람 편집: 주 틀을 바꾸면 보조 틀은 지우고(옛 값을 그대로 보내도), 새로 고른 보조 틀은 받음, 빈 글은 지움, 보조 틀 = 주 틀이면 안 받음", () => {
  const base = cleanMgComposition({ ...out(), parts: out().parts.map((x, i) => (i === 1 ? { ...x, subStory: "단계·연도 로드맵형" as const } : x)) }, "", new Set(), { indicator: "지표", prior: PRIOR }).composition;
  const e = editOf(base);
  assert.deepEqual(e.parts?.map((p) => [p.key, p.story, p.subStory]), [["1.2.가", "배경·내용·성과형", "단계·연도 로드맵형"], ["1.2.나", "기존·개선형", ""]], "편집 시작 값에 보조 틀(없으면 빈 글)");
  const edited = (parts: NonNullable<typeof e.parts>) => applyMgCompositionEdit(base, { ...e, parts }).composition.mg!.parts[0];
  const [ga, na] = e.parts!;
  assert.equal(edited([ga, na]).subStory, "단계·연도 로드맵형", "그대로 두면 그대로");
  assert.equal(edited([{ ...ga, story: "문제·해결형" }, na]).subStory, undefined, "주 틀을 바꾸면 옛 보조 틀은 지움");
  assert.equal(edited([{ ...ga, story: "문제·해결형", subStory: "계량 모니터링형" }, na]).subStory, "계량 모니터링형", "주 틀을 바꾸며 새로 고른 보조 틀은 받음");
  assert.equal(edited([{ ...ga, subStory: "" }, na]).subStory, undefined, "빈 글이면 지움");
  assert.equal(edited([{ ...ga, subStory: "배경·내용·성과형" }, na]).subStory, undefined, "주 틀과 같으면 안 받음");
  assert.equal(edited([{ ...ga, story: "섞음" }, na]).story, "배경·내용·성과형", "새로 섞음을 고를 수는 없음");
  const noKey = { key: ga.key, title: ga.title, story: ga.story };
  assert.equal(edited([noKey, na]).subStory, "단계·연도 로드맵형", "보조 틀을 빠뜨린 옛 화면 값은 그대로");
});

test("이야기 틀(경영관리) 읽기 호환: 옛 구성안의 「섞음」 절은 편집·형제 짜임·집필 요청에서 그대로 읽히고, 다시 짜기는 섞음을 받지 않음", () => {
  const base = cleanMgComposition(out(), sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "지표", prior: PRIOR }).composition;
  const old = { ...base, mg: { ...base.mg!, parts: base.mg!.parts.map((p, i) => (i === 0 ? { ...p, story: "섞음" as const } : p)) } };
  const e = editOf(old);
  assert.equal(e.parts?.[0].story, "섞음");
  assert.equal(applyMgCompositionEdit(old, e).composition.mg?.parts[0].story, "섞음", "옛 섞음은 그대로 둠");
  assert.equal(applyMgCompositionEdit(old, { ...e, parts: e.parts!.map((p, i) => (i === 0 ? { ...p, subStory: "문제·해결형" } : p)) }).composition.mg?.parts[0].subStory, undefined, "섞음 절에는 보조 틀을 안 붙임");
  assert.equal(mgSiblingOf("9-1", old)?.parts[0].story, "섞음");
  assert.equal(isMgStory("섞음"), true, "읽기는 받음");
  assert.equal(isMgMainStory("섞음"), false, "절 다시 짜기(regenerateMgPart)·AI 답은 주 틀 12종만");
  const plan = mgPlanPrompt(reportDraftPromptsMg().prompts, old, { indicator: "지표", prior: PRIOR });
  assert.match(plan, /이야기 틀 섞음\(옛 구성안/);
  assert.doesNotMatch(plan, /\{\{\w+\}\}/);
  // 주 + 보조는 「주 + 보조」로
  const sub = { ...base, mg: { ...base.mg!, parts: base.mg!.parts.map((p, i) => (i === 0 ? { ...p, subStory: "문제·해결형" as const } : p)) } };
  assert.match(mgPlanPrompt(reportDraftPromptsMg().prompts, sub, { indicator: "지표", prior: PRIOR }), /이야기 틀 배경·내용·성과형 \+ 문제·해결형/);
  const op = reportOutlinePromptsMg().prompts;
  assert.match(mgSiblingsPrompt(op, [mgSiblingOf("9-1", sub)!]), /배경·내용·성과형 \+ 문제·해결형/);
  assert.match(mgPartPrompt(op, mgPartRedo(sub, "1.2.나", "문제·해결형")!), /다른 절 \[1\.2\.가\] [^\n]* · 배경·내용·성과형 \+ 문제·해결형/);
});

test("절 다시 짜기(경영관리): 고른 주 틀로 짜고 그 절의 보조 틀은 지움(다른 절의 보조 틀은 그대로)", () => {
  const cur = current();
  const both = { ...cur, mg: { ...cur.mg!, parts: cur.mg!.parts.map((p) => ({ ...p, subStory: "단계·연도 로드맵형" as const })) } };
  const next = cleanMgComposition(redoOut(), sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "조직 및 인적자원관리", prior: PRIOR }).composition;
  const c = replaceMgPart(both, next, "1.2.가", "문제·해결형").composition;
  const ga = c.mg!.parts.find((p) => p.key === "1.2.가")!;
  assert.equal(ga.story, "문제·해결형");
  assert.ok(!("subStory" in ga), "다시 짠 절의 보조 틀은 지움");
  assert.equal(c.mg!.parts.find((p) => p.key === "1.2.나")!.subStory, "단계·연도 로드맵형");
});

test("재료 상한(경영관리): 절 수 × 6개, 최소 20개(주요사업과 같음)·최대 40개 — 절 1개 20·4개 24·10개(절 상한 8) 40", () => {
  const mats = Array.from({ length: 60 }, (_, i) => ({ id: `m${i + 1}`, kind: "fact" as const, text: `사실 ${i + 1}`, when: "", source: "카드", quote: "" }));
  const withParts = (n: number): MgOutlineOutput => ({
    ...out(),
    parts: Array.from({ length: n }, (_, i) => ({ evalNo: 1, themeNo: 2, themeTitle: "", mark: "가나다라마바사아자차"[i], title: `절 ${i + 1}`, story: "배경·내용·성과형" as const, why: "" })),
    materials: mats,
    blocks: Array.from({ length: n }, (_, i) => ({ part: i + 1, kind: "stats" as const, variant: "", label: "추진성과", purpose: "결과", cells: 2, materials: ["m1"], figures: [], alts: [] })),
  });
  const count = (n: number) => cleanMgComposition(withParts(n), "", new Set(), { indicator: "지표", prior: PRIOR }).composition.materials.length;
  assert.equal(count(1), 20);
  assert.equal(count(4), 24);
  assert.equal(count(10), 40);
});

test("평가내용 번호 확인(경영관리): 2025 골격에 없는 평가내용 번호는 버리지 않고 경고, 골격에 있으면·골격이 없으면 경고 없음", () => {
  const ask = (evalNo: number, prior: MgPriorSection[]) =>
    cleanMgComposition({ ...out(), parts: [{ evalNo, themeNo: 1, themeTitle: "새 대주제", mark: "가", title: "새 절", story: "배경·내용·성과형", why: "" }], blocks: [{ part: 1, kind: "stats", variant: "", label: "추진성과", purpose: "결과", cells: 2, materials: ["m1"], figures: [], alts: [] }] }, "", new Set(), { indicator: "지표", prior });
  const r = ask(7, PRIOR);
  assert.deepEqual(r.composition.mg?.parts.map((p) => [p.key, p.evalTitle]), [["7.1.가", ""]], "절은 남김(조용히 버리지 않음)");
  const w = r.warnings.filter((x) => x.startsWith("평가내용:"));
  assert.equal(w.length, 1);
  assert.match(w[0], /7번은 2025 보고서에 없는 번호입니다\(2025: 1·3·4·5\)/);
  assert.ok(!ask(3, PRIOR).warnings.some((x) => x.startsWith("평가내용:")), "골격에 있는 번호");
  assert.ok(!ask(7, []).warnings.some((x) => x.startsWith("평가내용:")), "2025 골격이 없으면 판단하지 않음");
});

// ── 절 성과 배정(2026-10-29): 구성안 요청 「절 성과 재료」·구성안 점검 「성과 배정」
const OUTCOMES = [
  { text: "신규 등록 31건(계획대비 3배)", from: "quantitative" as const, figure: true },
  { text: "교육 과정 7건(’26.8 기준)", from: "monthly" as const, figure: true },
  { text: "활용 중심으로 개방 기준을 전환", from: "qualitative" as const, figure: false },
];
const om = (id: string, text: string, kind: "figure" | "fact" = "figure") => ({ id, kind, text, when: "", source: "카드", quote: text, found: true });
const ob = (at: string, label: string, materials: string[]) => ({ kind: "bullets" as const, variant: "", label, purpose: "목적", cells: 1, materials, figures: [], at });
const oparts = ["1.2.가", "1.2.나"].map((key, i) => ({ key, evalNo: 1, evalTitle: "", themeNo: 2, themeTitle: "대주제", mark: "가나"[i], title: `절${i}`, story: "", why: "" }));
const outcomePlan = (blocks: ReturnType<typeof ob>[]) =>
  ({ version: 1, message: "", points: [], story: "", storyWhy: "", alternative: "", results: "", resultShape: "bullets", memo: "", materials: [om("m1", OUTCOMES[0].text), om("m2", OUTCOMES[1].text), om("m3", OUTCOMES[2].text, "fact"), om("m4", "체계 개편", "fact")], blocks, mg: { indicator: "지표", parts: oparts, outcomes: OUTCOMES } }) as unknown as Parameters<typeof mgOutcomeIssues>[0];

test("성과 배정 점검: 두 절의 추진성과가 같은 성과 재료를 가리키면 참고 경고, 수치 없이 닫은 절이 있는데 수치 성과 재료가 남으면 참고 경고", () => {
  const same = mgOutcomeIssues(outcomePlan([ob("1.2.가", "추진성과", ["m1"]), ob("1.2.나", "추진성과", ["m1", "m2"])]));
  assert.equal(same.length, 1, same.join("\n"));
  assert.match(same[0], /^성과 배정: .*가\. 절0 \/ .*나\. 절1의 추진성과가 같은 성과 재료 「신규 등록 31건\(계획대비 3배\)」를 씁니다/);
  const bare = mgOutcomeIssues(outcomePlan([ob("1.2.가", "추진성과", ["m3"]), ob("1.2.나", "추진성과", ["m1"])]));
  assert.equal(bare.length, 1, bare.join("\n"));
  assert.match(bare[0], /^성과 배정: .*가\. 절0의 추진성과 재료에 수치가 없는데 어느 절 추진성과에도 배정되지 않은 수치 성과 재료 1개가 남았습니다\(「교육 과정 7건\(’26\.8 기준\)」\)/);
  assert.equal(warningLevel(bare[0]), "info");
  // 절마다 다른 수치 재료로 닫음 → 경고 없음. 추진성과가 아닌 블록이 쓰는 재료는 배정으로 안 셈
  assert.deepEqual(mgOutcomeIssues(outcomePlan([ob("1.2.가", "추진성과", ["m2", "m3"]), ob("1.2.나", "추진성과", ["m1"])])), []);
  assert.equal(mgOutcomeIssues(outcomePlan([ob("1.2.가", "추진내용", ["m1"]), ob("1.2.나", "추진성과", ["m1"])])).length, 0);
  // mg.outcomes가 없는 옛 구성안은 점검 안 함, mgCompositionIssues에 들어감
  const old = outcomePlan([ob("1.2.가", "추진성과", ["m3"]), ob("1.2.나", "추진성과", ["m1"])]);
  assert.deepEqual(mgOutcomeIssues({ ...old, mg: { ...old.mg!, outcomes: undefined } }), []);
  assert.ok(mgCompositionIssues(old).some((w) => w.startsWith("성과 배정:")));
});

test("성과 배정 점검(평가구분 지표 — 2026-11-24 SG-3): 성과 재료에 평가내용 표지가 있으면 그 절 평가내용·지표 공통 재료만 권하고 표지를 걷어 보임", () => {
  const E2a = { text: "[평가내용 2･2-가] 납품 계약 12건 체결", from: "qualitative" as const, figure: true };
  const E2b = { text: "[평가내용 2･2-가] 판로 상담 45개사 참여", from: "qualitative" as const, figure: true };
  const C = { text: "[지표 공통･3-가] 협력기업 만족도 4.6점", from: "qualitative" as const, figure: true };
  const parts = [
    { key: "1.1.0", evalNo: 1, evalTitle: "", themeNo: 1, themeTitle: "대주제", mark: "", title: "", story: "", why: "" },
    { key: "2.1.0", evalNo: 2, evalTitle: "", themeNo: 1, themeTitle: "대주제", mark: "", title: "", story: "", why: "" },
  ];
  const plan = (outcomes: (typeof E2a)[], close2: string) =>
    ({ version: 1, message: "", points: [], story: "", storyWhy: "", alternative: "", results: "", resultShape: "bullets", memo: "", materials: [om("a", E2a.text), om("b", E2b.text), om("c", C.text), om("f", "체계 개편", "fact")], blocks: [ob("1.1.0", "추진성과", ["f"]), ob("2.1.0", "추진성과", [close2])], mg: { indicator: "더미 지표", parts, outcomes } }) as unknown as Parameters<typeof mgOutcomeIssues>[0];
  assert.deepEqual(mgOutcomeIssues(plan([E2a, E2b], "a")), [], "평가내용 1 절에 평가내용 2 재료로 닫으라고 권하지 않음");
  const common = mgOutcomeIssues(plan([E2a, E2b, C], "a"));
  assert.equal(common.length, 1, common.join("\n"));
  assert.match(common[0], /^성과 배정: 평가내용 1 · 대주제 1 대주제의 추진성과 재료에 수치가 없는데 어느 절 추진성과에도 배정되지 않은 수치 성과 재료 1개가 남았습니다\(「협력기업 만족도 4\.6점」\)/, "지표 공통 재료만, 표지 걷음");
  const own = mgOutcomeIssues(plan([E2a, E2b], "f"));
  assert.match(own[0], /^성과 배정: 평가내용 2 · 대주제 1 대주제의 .*재료 2개가 남았습니다\(「납품 계약 12건 체결」 · 「판로 상담 45개사 참여」\)/, "그 평가내용 절에만 권함");
  assert.ok(!own[0].includes("평가내용 1 ·"), own[0]);
});

test("구성안 요청 「절 성과 재료」: 원장 성과 재료와 수치 유무, 절별 다시 짜기는 지금 재료 번호·그 재료로 닫는 다른 절, 재료가 없으면 빈 글 · 구성안에 남김", () => {
  const op = reportOutlinePromptsMg().prompts;
  const text = mgOutcomePrompt(op, OUTCOMES);
  assert.match(text, /^「절 성과 재료」 — 앱이 카드 원장에서 뽑은 성과 재료 3개\(수치 있음 2개\)/);
  assert.match(text, /\n {2}- \[정량 성과 · 수치 있음\] 신규 등록 31건\(계획대비 3배\)\n {2}- \[월별 실적 · 수치 있음\] 교육 과정 7건\(’26\.8 기준\)\n {2}- \[정성 성과 · 수치 없음\] 활용 중심으로 개방 기준을 전환$/);
  assert.equal(mgOutcomePrompt(op, []), "");
  const redo = mgPartRedo(outcomePlan([ob("1.2.가", "추진성과", ["m3"]), ob("1.2.나", "추진성과", ["m1"])]), "1.2.가")!;
  const lines = mgOutcomePrompt(op, redo.outcomes!).split("\n");
  assert.match(lines[1], /31건\(계획대비 3배\) — 지금 재료 m1, 다른 절 \[1\.2\.나\]의 추진성과가 씀\(이 절에 다시 배정하지 않음\)$/);
  assert.match(lines[2], /7건\(’26\.8 기준\) — 지금 재료 m2\(어느 다른 절 추진성과도 쓰지 않음\)$/);
  assert.match(lines[3], /기준을 전환 — 지금 재료 m3\(어느 다른 절 추진성과도 쓰지 않음\)$/, "이 절이 쓰는 재료는 다른 절 표시 없음");
  assert.deepEqual(cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR, outcomes: OUTCOMES }).composition.mg?.outcomes, OUTCOMES);
  assert.equal(cleanMgComposition(out(), "", new Set(), { indicator: "지표", prior: PRIOR }).composition.mg?.outcomes, undefined);
});

test("구성안 점검 「데이터 블록」(S2): 수치 묶음 재료(같은 단위 값 3개 이상)를 맡은 절에 수치 표·막대 표가 없으면 경고, 있으면 없음 — 참고 등급", () => {
  const bundle = om("m5", "만족도 평가 총점: 가 항목 85점, 나 항목 88점, 다 항목 82점");
  const plan = (blocks: Array<ReturnType<typeof ob> & { kind: string }>) => {
    const c = outcomePlan(blocks as ReturnType<typeof ob>[]);
    return { ...c, materials: [...c.materials, bundle] };
  };
  const tb = (at: string, variant: string, materials: string[]) => ({ ...ob(at, "평가 결과", materials), kind: "table" as never, variant });
  const none = mgBundleIssues(plan([ob("1.2.가", "추진내용", ["m5", "m4"]), ob("1.2.가", "추진성과", ["m1"]), ob("1.2.나", "추진성과", ["m2"])]));
  assert.equal(none.length, 1, none.join("\n"));
  assert.match(none[0], /^데이터 블록: 평가내용 1 · 대주제 2 · 가\. 절0에 수치 묶음 재료 m5\(점 값 3개\)가 있는데 수치 표·막대 표 같은 데이터 블록이 없습니다/);
  assert.equal(warningLevel(none[0]), "info");
  assert.ok(mgCompositionIssues(plan([ob("1.2.가", "추진내용", ["m5"]), ob("1.2.나", "추진성과", ["m2"])])).some((w) => w.startsWith("데이터 블록:")));
  for (const v of ["", "bars", "result"]) assert.deepEqual(mgBundleIssues(plan([tb("1.2.가", v, ["m5"]), ob("1.2.나", "추진성과", ["m2"])])), [], `table:${v || "기본"}이면 데이터 블록`);
  assert.deepEqual(mgBundleIssues(plan([ob("1.2.가", "추진내용", ["m5"]), { ...ob("1.2.가", "평가 결과", ["m4"]), kind: "chart" as never }])), [], "막대(chart)도 데이터 블록");
  assert.equal(mgBundleIssues(plan([tb("1.2.가", "chevron", ["m5"])])).length, 1, "쉐브론 머리 표는 글 표라 아님");
  assert.deepEqual(mgBundleIssues(plan([ob("1.2.가", "추진내용", ["m4"]), ob("1.2.나", "추진성과", ["m1", "m2"])])), [], "묶음 재료를 어느 블록도 쓰지 않으면 없음");
  assert.deepEqual(mgBundleIssues(outcomePlan([ob("1.2.가", "추진내용", ["m1", "m2", "m4"])])), [], "값이 흩어진 재료 여럿은 묶음이 아님(재료 하나 기준)");
  assert.ok(isDataBlock({ kind: "table", variant: "" }) && !isDataBlock({ kind: "table", variant: "ladder" }) && !isDataBlock({ kind: "stats", variant: "" }));
});

test("구성안 요청 「수치 묶음 재료」: 카드 원장의 묶음과 그 값·줄, 줄이 많으면 「외 N줄」, 없으면 빈 글", () => {
  const op = reportOutlinePromptsMg().prompts;
  const text = mgBundlePrompt(op, [
    { from: "kpi", unit: "점", values: ["71.4점", "85점", "85.3점"], lines: ["가 지표: 71.4점 · 85점", "나 지표: 85.3점"] },
    { from: "monthly", unit: "명", values: ["1명0", "2명0", "3명0"], lines: Array.from({ length: 8 }, (_, i) => `줄${i}`) },
  ]);
  const lines = text.split("\n");
  assert.match(lines[0], /같은 단위 값 3개 이상의 묶음 2개입니다\. 그 내용을 다루는 절에 이 묶음을 재료로 뽑아 데이터 블록 하나에 담습니다/);
  assert.equal(lines[1], "  - [계량지표 · 점 값 3개: 71.4점·85점·85.3점] 가 지표: 71.4점 · 85점 / 나 지표: 85.3점");
  assert.match(lines[2], /^ {2}- \[월별 실적 · 명 값 3개: [^\]]+\] 줄0 \/ 줄1 \/ 줄2 \/ 줄3 \/ 줄4 \/ 줄5 외 2줄$/);
  assert.equal(mgBundlePrompt(op, []), "");
  assert.match(lines[0], /^「수치 묶음 재료」 — 앱이 카드 원장과 이 과제에 연결된 근거 조각의 표에서 찾은/);
  assert.match(op.system.system, /근거에 같은 단위 값 3개 이상이 묶인 수치 묶음\(카드 계량지표 행·월별 실적 표·실사 답변 표·첨부 표 등, 요청의 「수치 묶음 재료」\)이 있으면 그 내용을 다루는 절에 그 묶음을 재료로 뽑아 데이터 블록\([^)]*table:bars[^)]*\) 하나를 두고, 근거에 없는 표는 만들지 않습니다/);
});

test("구성안 요청 「수치 묶음 재료」 연결 조각 표(2026-10-29 S2 보강): 조각 이름·키·표 머리를 붙이고, 값이 많은 4개까지(카드 묶음은 늘 앞) — 넘는 수는 한 줄로", () => {
  const op = reportOutlinePromptsMg().prompts;
  const linked = (n: number) => ({ from: "linked" as const, unit: "점", values: Array.from({ length: n }, (_, i) => `${50 + i}점`), lines: ["1 | 가 항목 | 50점"], ref: { key: `qa25-mg-99/q${n}`, name: `'25 실사 질문 · 9-(1) Q${n}`, head: "순위 | 항목명 | 총점" } });
  const one = mgBundlePrompt(op, [linked(3)]).split("\n");
  assert.equal(one[1], "  - [연결 근거 '25 실사 질문 · 9-(1) Q3(qa25-mg-99/q3) 표 「순위 | 항목명 | 총점」 · 점 값 3개: 50점·51점·52점] 1 | 가 항목 | 50점");
  const kpi = { from: "kpi" as const, unit: "건", values: ["12건", "15건", "18건"], lines: ["가 지표: 12건 · 15건 · 18건"] };
  const many = mgBundlePrompt(op, [linked(3), linked(7), linked(4), kpi, linked(9), linked(5), linked(6)]).split("\n");
  assert.match(many[0], /묶음 5개입니다/, "카드 1 + 연결 4");
  assert.match(many[1], /^ {2}- \[계량지표 /);
  assert.deepEqual(many.slice(2, 6).map((l) => /Q(\d+)\(/.exec(l)?.[1]), ["7", "9", "5", "6"], "값이 많은 4개를 나온 순서대로");
  assert.equal(many[6], "  - 연결 근거의 표 묶음 2개는 목록에서 뺐습니다(값이 많은 4개만 보임 — 그 표도 같게 다룸).");
  assert.equal(many.length, 7);
});

test("구성안 점검 「데이터 블록」: 연결 조각 표 묶음(linkedBundles)의 행을 재료로 뽑은 절에 데이터 블록이 없으면 경고 — 재료 글로 출처와 상관없이 봄", () => {
  const [b] = linkedBundles([{ key: "qa25-mg-99/q09", title: "'25 실사 질문 · 9-(1) Q9 · 가짜 질문", text: "<table><tr><th>순위</th><th>항목명</th><th>총점</th></tr><tr><td>1</td><td>가 항목</td><td>85</td></tr><tr><td>2</td><td>나 항목</td><td>78</td></tr><tr><td>3</td><td>다 항목</td><td>71</td></tr></table>" }]);
  const m = { ...om("m5", b.lines.join(" / ")), source: "'25 실사 질문 Q9(qa25-mg-99/q09)", quote: "1 | 가 항목 | 85" };
  const plan = (blocks: ReturnType<typeof ob>[]) => {
    const c = outcomePlan(blocks);
    return { ...c, materials: [...c.materials, m] };
  };
  const warned = mgBundleIssues(plan([ob("1.2.가", "추진내용", ["m5"]), ob("1.2.나", "추진성과", ["m2"])]));
  assert.equal(warned.length, 1, warned.join("\n"));
  assert.match(warned[0], /m5\(점 값 3개\)/);
  assert.deepEqual(mgBundleIssues(plan([{ ...ob("1.2.가", "평가 결과", ["m5"]), kind: "table" as never, variant: "bars" }, ob("1.2.나", "추진성과", ["m2"])])), []);
});

test("AI 답 정리: 절을 둔 이유(why)는 400자까지 그대로, 넘으면 문장 끝에서 자름(2026-10-29 — 160자에서 「값 어긋남 → 쓴 값」이 끊겼음)", () => {
  const long = `카드 추진내용 ‘수요 기반 개방’이 2025 대주제 2와 이어져 평가내용 1･대주제 2로 둠. ${"기존(일괄 개방) → 개선(수요 기반 개방) 한 블록에 담음. ".repeat(3)}값 어긋남: 카드 140건(’26 목표)･첨부 120건(’26.8 기준) → 첨부 120건을 씀.`;
  assert.ok(long.length > 160 && long.length <= 400, `시험 글 길이 ${long.length}`);
  const at = (why: string) => {
    const o = out();
    o.parts[0] = { ...o.parts[0], why };
    return cleanMgComposition(o, "", new Set(), { indicator: "지표", prior: PRIOR }).composition.mg?.parts.find((p) => p.key === "1.2.나")?.why;
  };
  assert.equal(at(long), long, "400자 안이면 자르지 않음");
  const over = `${long} ${"이어지는 설명 문장을 덧붙임. ".repeat(20)}끝나지 않는 꼬리`;
  const cut = at(over)!;
  assert.ok(cut.length <= 400 && cut.startsWith(long), `문장 끝까지: ${cut.length}자`);
  assert.ok(cut.endsWith("."), "문장 끝에서 자름");
});

test("cleanMgComposition: 연결하지 않은 같은 보고서 자료를 출처로 든 수치 재료는 「자료 필요」, 그 자료 구절을 쓸 값으로 고른 값 충돌은 뺌 — 카드 전용 자료·카드·공통 지식 출처는 그대로(2026-11-03)", () => {
  // 가상 첨부: 1 = 카드 전용 자료(지표 X), 2 = 연결하지 않은 같은 보고서 자료(지표 Y)
  const files: OutlineFile[] = [
    { name: "가상 점검표(10월 말 기준).hwpx", text: "- 가상 지표 X 절감률: ’26.10 기준 실적 15.37%", relation: "card", numberEvidence: true },
    { name: "가상 참여예산 참고자료.hwpx", text: "- 가상 지표 Y 편성규모: ’26.9 기준 4.17억원(반영분)", relation: "same-report", numberEvidence: false },
  ];
  // 같은 값(4.17)이 연결된 공통 지식 조각에도 있어 숫자 대조(known)로는 못 잡는 경우
  const { hayKey, known } = evidenceOf({}, `${files.map((f) => f.text).join("\n")}\n가상 조각 4.17억원 2.0억원 14.8%`);
  const o: MgOutlineOutput = {
    ...out(),
    materials: [
      { id: "m1", kind: "fact", text: "사실", when: "", source: "카드", quote: "원문 구절 하나 둘 셋" },
      { id: "m2", kind: "figure", text: "가상 지표 Y 편성규모 ’26.9 기준 4.17억원(반영분)", when: "’26.9", source: "첨부 2 가상 참여예산 참고자료", quote: "가상 지표 Y 편성규모: ’26.9 기준 4.17억원(반영분)" },
      { id: "m3", kind: "figure", text: "가상 지표 X 절감률 ’26.10 기준 15.37%", when: "’26.10", source: "첨부 1 가상 점검표(10월 말 기준)", quote: "가상 지표 X 절감률: ’26.10 기준 실적 15.37%" },
      { id: "m4", kind: "figure", text: "가상 지표 X ’25 실적 14.8%", when: "’25년", source: "카드 kpi.rows.2", quote: "" },
      { id: "m5", kind: "figure", text: "가상 조각 4.17억원", when: "", source: "공통 지식 가상 조각", quote: "" },
    ],
    conflicts: [
      { item: "가상 지표 Y 편성규모", drop: "’27년 목표 2.0억원", keep: "가상 지표 Y 편성규모: ’26.9 기준 4.17억원(반영분)", why: "첨부2가 더 최근" },
      { item: "가상 지표 X 절감률", drop: "’25 실적 14.8%", keep: "가상 지표 X 절감률: ’26.10 기준 실적 15.37%", why: "첨부1이 더 최근" },
    ],
  };
  const r = cleanMgComposition(o, hayKey, known, { indicator: "지표", prior: PRIOR, files });
  const kind = (id: string) => r.composition.materials.find((m) => m.id === id)?.kind;
  assert.equal(kind("m2"), "need", "같은 보고서 자료 출처 → 자료 필요");
  const m2 = r.composition.materials.find((m) => m.id === "m2")!;
  assert.ok(m2.text.startsWith("「가상 참여예산 참고자료」 — 이 과제에 연결하면 근거로 씀") && !m2.text.includes("4.17"), m2.text);
  assert.deepEqual(["m3", "m4", "m5"].map(kind), ["figure", "figure", "figure"], "카드 전용 자료·카드 칸·공통 지식 출처는 그대로");
  assert.deepEqual(r.composition.mg?.conflicts?.map((c) => c.item), ["가상 지표 X 절감률"], "그 자료 구절을 쓸 값으로 고른 충돌만 뺌");
  const w = r.warnings.filter((x) => x.includes("연결하지 않은 같은 보고서 자료"));
  assert.equal(w.length, 2, w.join("\n"));
  assert.ok(w.every((x) => x.startsWith("재료: ") && warningLevel(x) === "info"), "참고 등급 「재료:」");
  // 첨부 관계를 안 주면(옛 호출) 예전 그대로
  const old = cleanMgComposition(o, hayKey, known, { indicator: "지표", prior: PRIOR });
  assert.equal(old.composition.materials.find((m) => m.id === "m2")?.kind, "figure");
  assert.equal(old.composition.mg?.conflicts?.length, 2);
});

test("cleanMgComposition: 그림 설명 글의 값을 쓸 값으로 고른 충돌도 빼되 「연결하면 근거」가 아니라 「그림을 보고 적은 글」로 알림(2026-11-25)", () => {
  const files: OutlineFile[] = [
    { name: "가상 현황판.png", text: describedText("가상 지표 X 절감률: ’26.10 기준 실적 15.37%", "image"), relation: "card", numberEvidence: false },
    { name: "가상 참고자료.hwpx", text: "- 가상 지표 Y 편성규모: ’26.9 기준 4.17억원(반영분)", relation: "same-report", numberEvidence: false },
  ];
  const { hayKey, known } = evidenceOf({}, `${files.map((f) => f.text).join("\n")}\n가상 조각 2.0억원 14.8%`);
  const conflicts = [
    { item: "가상 지표 X 절감률", drop: "’25 실적 14.8%", keep: "가상 지표 X 절감률: ’26.10 기준 실적 15.37%", why: "첨부1이 더 최근" },
    { item: "가상 지표 Y 편성규모", drop: "’27년 목표 2.0억원", keep: "가상 지표 Y 편성규모: ’26.9 기준 4.17억원(반영분)", why: "첨부2가 더 최근" },
  ];
  const run = (cs: typeof conflicts) => cleanMgComposition({ ...out(), conflicts: cs }, hayKey, known, { indicator: "지표", prior: PRIOR, files }).warnings.filter((x) => x.includes("값 충돌"));
  assert.deepEqual(run(conflicts), [
    "재료: 이 과제에 연결하지 않은 같은 보고서 자료의 값을 쓸 값으로 고른 값 충돌 1건을 뺐습니다 — 그 자료를 이 과제에 연결하면 근거로 씁니다.",
    "재료: AI가 그림을 보고 적은 글의 값을 쓸 값으로 고른 값 충돌 1건을 뺐습니다 — 숫자 근거가 아니니 원본 글이 있는 파일로 올리거나 원자료로 확인해 주세요.",
  ]);
  assert.equal(run(conflicts.slice(0, 1)).length, 1, "그림 설명 것만 뺐으면 연결 안내 없음");
  assert.ok(run(conflicts).every((x) => warningLevel(x) === "info"));
});

// ── '26 편람 번호·편람 항목 대응(2026-11-19 C1·B1 — 설계 .team/H3-design.md §2·§3·§5)
import { type MgItem, mgItems } from "./mg-items.ts";
import { cleanCoverage, coverageNeeds, mgItemIssues, mgItemsPrompt, mgThemeIssues } from "./mg-outline.ts";

const OLD7 = { chunk_key: "plan-2607/handbook26/MG-7/k2", text: "세부평가내용: ① 상생 노력\n* 상생 착안\n② 옛 기부\n③ 시설 개방" };
const REV7 = { chunk_key: "hb26r-2611/handbook26/MG-7/k2", text: "세부평가내용: ① 상생 노력\n* 상생 착안\n② 지역업체 발주\n* 발주 비중\n* 협력사 육성\n③ 기부·봉사, 지역인재 양성\n* 지역공부방\n④ 시설 개방\n* 주차장", meta: { revision: "2026.11.13" } };
const mg7Row = (evalNo: number, themeNo: number, mark: string, title: string) => ({ chunk_key: `rpt25-mg-07/${evalNo}/${themeNo}/${mark || "b"}`, text: "본문", meta: { chapter: mark ? "detail" : "detail_theme", eval_no: evalNo, eval_title: `2025 평가내용 ${evalNo} 제목`, theme_no: themeNo, theme_title: `대주제 ${evalNo}-${themeNo}`, mark, title } });
const MG7_PRIOR = [mg7Row(1, 1, "", ""), mg7Row(2, 4, "가", "인재 성장"), mg7Row(2, 4, "나", "지역산업 성장 지원"), mg7Row(3, 1, "가", "시설 안내")].map((r) => toMgPriorSection(r, "MG-7")!);
const MG7_ITEMS: MgItem[] = mgItems("MG-7", [OLD7, REV7], { prior: MG7_PRIOR, siblings: [{ taskNo: "7-4", parts: [{ evalNo: 3 }] }] }).items;

test("2025 조각 '26 번호로(D1 안 2): 지표를 주면 상생 평가내용 2 → 3·3 → 4(evalNo2025에 2025 번호), 안 주면 예전 그대로", () => {
  assert.deepEqual(MG7_PRIOR.map((s) => [s.key.split("/").slice(1).join("."), s.evalNo, s.evalNo2025]), [["1.1.b", 1, 1], ["2.4.가", 3, 2], ["2.4.나", 3, 2], ["3.1.가", 4, 3]]);
  assert.equal(toMgPriorSection(mg7Row(2, 4, "가", "x"))!.evalNo, 2);
  assert.equal("evalNo2025" in toMgPriorSection(mg7Row(2, 4, "가", "x"))!, false);
  assert.deepEqual(defaultEvals("7-4", MG7_PRIOR, MG7_ITEMS), [3]);
  assert.deepEqual(defaultEvals("7-3", MG7_PRIOR, MG7_ITEMS), [1], "7-3은 ①만(2026-12-08 연계표 — 신설 ②는 7-1)");
  assert.deepEqual(defaultEvals("7-1", MG7_PRIOR, MG7_ITEMS), [1, 2], "신설 ② 담당도 추천 기본값에");
});

test("골격 줄(항목표): 평가내용 줄은 '26 번호·제목·[신설·수정]·(2025 평가내용 N), 2025에 없는 신설은 「대주제 하나를 새로」·2025 참고 절(옮긴 번호)", () => {
  const lines = skeletonLines(MG7_PRIOR, MG7_ITEMS);
  assert.deepEqual(lines, [
    "평가내용 1. 2025 평가내용 1 제목",
    "  대주제 1. 대주제 1-1 — 절 없이 대주제 본문",
    "평가내용 2. 지역업체 발주 [신설(11.13 수정)]",
    "  (2025 보고서에 없음 — 신설 평가내용: 대주제 하나를 새로(번호 1) · 2025 참고: 평가내용 3 · 대주제 4 · 나. 지역산업 성장 지원 — 짜임 참고일 뿐 근거 아님)",
    "평가내용 3. 기부·봉사, 지역인재 양성 [수정] (2025 평가내용 2)",
    "  대주제 4. 대주제 2-4",
    "    가. 인재 성장",
    "    나. 지역산업 성장 지원",
    "평가내용 4. 2025 평가내용 3 제목 (2025 평가내용 3)",
    "  대주제 1. 대주제 3-1",
    "    가. 시설 안내",
  ]);
  assert.deepEqual(skeletonLines(MG7_PRIOR), skeletonLines(MG7_PRIOR, []), "항목표가 없으면 예전 그대로");
});

const covOut = (coverage: MgOutlineOutput["coverage"], parts: MgOutlineOutput["parts"] = [{ evalNo: 3, themeNo: 4, themeTitle: "", mark: "가", title: "지역공부방 절", story: "배경·내용·성과형", why: "" }]): MgOutlineOutput => ({
  ...out(),
  parts,
  blocks: parts.map((_, i) => ({ part: i + 1, kind: "stats" as const, variant: "", label: "추진성과", purpose: "결과", cells: 2, materials: ["m1"], figures: [], alts: [] })),
  coverage,
});
const ask26 = (o: MgOutlineOutput) => cleanMgComposition(o, sourceKey("원문 구절 하나 둘 셋"), new Set(), { indicator: "상생·협력 및 지역발전", prior: MG7_PRIOR, items: MG7_ITEMS });

test("구성안 정리(항목표): 평가내용 제목은 항목표(수정 = 편람 문구), 신설 번호는 경고 없음·항목표 밖 번호는 「편람 항목표에 없는 번호」", () => {
  const r = ask26(covOut([], [{ evalNo: 3, themeNo: 4, themeTitle: "", mark: "가", title: "a", story: "", why: "" }, { evalNo: 2, themeNo: 1, themeTitle: "지역업체와 함께", mark: "", title: "", story: "", why: "" }, { evalNo: 9, themeNo: 1, themeTitle: "x", mark: "가", title: "b", story: "", why: "" }]));
  assert.deepEqual(r.composition.mg?.parts.map((p) => [p.key, p.evalTitle]), [["2.1.0", "지역업체 발주"], ["3.4.가", "기부·봉사, 지역인재 양성"], ["9.1.가", ""]]);
  const w = r.warnings.filter((x) => x.startsWith("평가내용:"));
  assert.equal(w.length, 1);
  assert.match(w[0], /9번은 편람 항목표에 없는 번호입니다\('26 편람: 1·2·3·4\)/);
  assert.deepEqual(r.composition.mg?.coverage, [], "항목표가 있으면 빈 대응도 남김(점검 대상)");
  assert.equal(cleanMgComposition(covOut(undefined), "", new Set(), { indicator: "x", prior: PRIOR }).composition.mg?.coverage, undefined, "항목표 없으면 대응 칸 없음");
});

test("대응 정리(cleanCoverage): 모르는 항목·상태는 버림 · 상태 글 맞춤 · 「씀」의 절이 빠지면 같은 평가내용 절 → 없으면 「자료 필요」 · 착안사항 번호는 「자료 필요」일 때만 · 같은 줄은 앞의 것", () => {
  const parts = [{ key: "3.4.가", evalNo: 3, themeNo: 4, mark: "가" }] as never;
  const keyAt = ["3.4.가", null, "9.9.가"];
  const r = cleanCoverage(
    [
      { item: "E9", part: 1, state: "씀", why: "항목표에 없음" },
      { item: "E3", part: 1, state: "모름", why: "상태 모름" },
      { item: "E3", part: 1, state: "씀 ", why: "공부방" },
      { item: "E4", part: 3, state: "씀", why: "절이 빠짐 → 같은 평가내용 절도 없음" },
      { item: "E2.2", part: 0, state: "자료필요", why: "협력사 육성 자료" },
      { item: "E1.1", part: 0, state: "씀", why: "착안사항 번호는 버림" },
      { item: "평가내용 3", part: 2, state: "다른 카드", why: "앞 줄이 먼저" },
      { item: "E2", part: 0, state: "다른카드가 맡음", why: "7-3" },
    ],
    MG7_ITEMS,
    keyAt,
    parts,
  );
  assert.deepEqual(
    r.map((x) => [x.item, x.point ?? 0, x.state, x.part ?? ""]),
    [
      [1, 1, "자료 필요", ""], // 「씀」인데 그 평가내용 절이 없음 → 자료 필요(그러면 착안사항 번호도 남김)
      [2, 0, "다른 카드", ""],
      [2, 2, "자료 필요", ""],
      [3, 0, "씀", "3.4.가"],
      [4, 0, "자료 필요", ""],
    ],
  );
  assert.deepEqual(cleanCoverage("아님", MG7_ITEMS, [], []), []);
});

test("자료 필요 need 재료(coverageNeeds): 그 항목을 가리키는 need가 없을 때만 다음 m 번호로 더함(착안사항 번호가 있으면 그 착안사항), 정리 경고 한 줄 · 블록에는 안 넣음", () => {
  const cov = [{ item: 2, point: 2, state: "자료 필요" as const, why: "" }, { item: 4, state: "자료 필요" as const, why: "" }];
  const mats = [{ id: "m1", kind: "fact" as const, text: "사실", when: "", source: "", quote: "", found: true }, { id: "m7", kind: "need" as const, text: "'26 편람 평가내용 4(시설·장비 개방) 이용실적", when: "", source: "", quote: "", found: false }];
  const added = coverageNeeds(cov, MG7_ITEMS, mats);
  assert.deepEqual(added.map((m) => [m.id, m.kind]), [["m8", "need"]], "평가내용 4는 가리키는 need(m7)가 있어 안 더함");
  assert.match(added[0].text, /^.26 편람 평가내용 2\(지역업체 발주.지역기업 육성\) 올해 실적 자료 — 착안사항: 협력사 육성$/, "글은 cleanLine 정리(따옴표·가운뎃점 표기)");
  const r = ask26(covOut([{ item: "E2", part: 0, state: "자료 필요", why: "실적 없음" }]));
  const need = r.composition.materials.filter((m) => m.kind === "need" && m.source === "편람 항목표");
  assert.equal(need.length, 1);
  assert.match(need[0].text, /평가내용 2\(지역업체 발주.지역기업 육성\) 올해 실적 자료 — 착안사항: 발주 비중/);
  assert.ok(!r.composition.blocks.some((b) => b.materials.includes(need[0].id)));
  assert.ok(r.warnings.some((w) => /^평가내용: 「자료 필요」로 둔 편람 항목 2에 필요한 자료\(need 재료\)가 없어 앱이 1건 더했습니다/.test(w)));
});

test("편람 항목 점검(mgItemIssues): ① 추천 항목인데 절도 대응도 없음 ② 신설 항목 절 재료가 모두 자료 필요·계획(억지 절) ③ 추천 카드가 따로 있는 항목에 절 + 그 카드 구성안도 절(나눔 확인) — 항목표가 없으면 없음", () => {
  const base = ask26(covOut([], [{ evalNo: 2, themeNo: 1, themeTitle: "지역업체", mark: "", title: "", story: "", why: "" }, { evalNo: 3, themeNo: 4, themeTitle: "", mark: "가", title: "a", story: "", why: "" }])).composition;
  const c = { ...base, materials: base.materials.map((m) => ({ ...m, kind: "need" as const })) };
  const w = mgItemIssues(c, MG7_ITEMS, { evals: [1, 3], taskNo: "7-3", siblings: [{ taskNo: "7-4", parts: [{ key: "3.4.나", evalNo: 3, themeNo: 4, mark: "나", title: "t", label: "l", story: "", signature: "" }] }] });
  assert.equal(w.length, 3);
  assert.match(w[0], /^평가내용: 편람 항목 1\(중소기업·소상공인 상생·공정\)은 이 카드 추천 항목인데 절도 대응도 없습니다/);
  assert.match(w[1], /^평가내용: 신설 편람 항목 2\(지역업체 발주·지역기업 육성\)의 절 재료가 모두 자료 필요·계획입니다\(억지 절\)/);
  assert.match(w[2], /^평가내용: 편람 항목 3\(기부·봉사·지역인재 양성\)은 7-4 카드 추천 항목이고 그 카드 구성안도 절을 두었습니다\(나눔 확인\)/);
  assert.deepEqual(mgItemIssues(c, MG7_ITEMS, { evals: [3], taskNo: "7-4", siblings: [] }).filter((x) => /나눔|추천 항목인데/.test(x)), [], "자기 추천 항목·형제 없음");
  assert.deepEqual(mgItemIssues(c, [], { evals: [1], taskNo: "7-3" }), []);
});

test("대주제 더함·빠짐(mgThemeIssues — 평가구분 지표만): 설정 골격과 평가내용마다 대주제 번호로 견줌 · 절 없는 평가내용·설정 대주제 없는 평가내용은 안 봄 · 경영관리 카드는 prior를 줘도 없음", () => {
  const part = (evalNo: number, themeNo: number, themeTitle = `더미 대주제 ${themeNo}`): MgPart => ({ key: `${evalNo}.${themeNo}.0`, evalNo, evalTitle: `더미 평가내용 ${evalNo}`, themeNo, themeTitle, mark: "", title: "", story: "", why: "" });
  const sec = (evalNo: number, themeNo: number, themeTitle: string): MgPriorSection => ({ key: `SG-9/${evalNo}/${themeNo}`, evalNo, evalTitle: `더미 평가내용 ${evalNo}`, themeNo, themeTitle, mark: "", title: "", markers: [], text: "", page: null });
  const prior = [
    ...[1, 2, 3, 4, 5].map((n) => sec(1, n, `더미 대주제 ${n}`)),
    ...[1, 2, 3].map((n) => sec(2, n, `더미 대주제 ${n}`)),
    sec(2, 4, "향후계획"),
    ...[1, 2, 3, 4].map((n) => sec(3, n, `더미 대주제 ${n}`)),
  ];
  // 평가내용 1: 설정 5 + 「전년도 평가결과·의견 반영」 = 6 · 2: 「향후계획」 빠짐 · 3: 절 없음(자료 필요) · 4: 설정 대주제 없음
  const parts = [...[1, 2, 3, 4, 5].map((n) => part(1, n)), part(1, 6, "전년도 평가결과·의견 반영"), part(1, 6, "전년도 평가결과·의견 반영"), ...[1, 2, 3].map((n) => part(2, n)), part(4, 1)];
  const w = mgThemeIssues(parts, prior);
  assert.deepEqual(w, [
    "대주제: 평가내용 1의 대주제가 설정(5개)과 다릅니다 — 더함 6(전년도 평가결과·의견 반영). 설정의 대주제대로 쓰거나, 바꿀 까닭이 있으면 지표 설정의 대주제를 먼저 고쳐 주세요.",
    "대주제: 평가내용 2의 대주제가 설정(4개)과 다릅니다 — 빠짐 4(향후계획). 설정의 대주제대로 쓰거나, 바꿀 까닭이 있으면 지표 설정의 대주제를 먼저 고쳐 주세요.",
  ]);
  assert.ok(w.every((x) => warningLevel(x) === "info"), "참고 등급");
  assert.deepEqual(mgThemeIssues(parts.filter((p) => p.evalNo !== 1 || p.themeNo <= 5).concat(part(2, 4)), prior), [], "설정과 같으면 없음");
  assert.deepEqual(mgThemeIssues(parts, []), [], "설정 골격이 없으면 없음");
  // mgItemIssues: 지표 id(SG-n)에 prior를 줄 때만, 카드 과제번호는 prior를 줘도 그대로
  const items: MgItem[] = [1, 2, 3, 4].map((no) => ({ no, title: `더미 평가내용 ${no}`, short: `더미 ${no}`, kind: "같음", points: [], cards: [], candidates: [], from2025: null, ref25: null, taken: [] }));
  const comp = { materials: [], blocks: [], mg: { indicator: "더미 지표", parts, coverage: [] } } as unknown as Composition;
  const themed = (taskNo: string, prior?: MgPriorSection[]) => mgItemIssues(comp, items, { evals: [1, 2, 3, 4], taskNo, ...(prior ? { prior } : {}) }).filter((x) => x.startsWith("대주제:"));
  assert.deepEqual(themed("SG-9", prior), w);
  assert.deepEqual(themed("SG-9"), [], "prior를 안 주면 지금과 같음");
  assert.deepEqual(themed("7-3", prior), [], "경영관리 카드는 보지 않음");
  assert.deepEqual(mgItemIssues(comp, items, { evals: [1, 2, 3, 4], taskNo: "7-3", prior }), mgItemIssues(comp, items, { evals: [1, 2, 3, 4], taskNo: "7-3" }), "카드 경로 출력 그대로");
});

test("구성안 요청 「'26 편람 평가 항목」: 항목 id·제목·표지·담당(이 카드 추천·추천 카드·후보)·다른 카드 절 수·2025 참고 절·착안사항 id, 항목표가 없으면 빈 글", () => {
  const p = reportOutlinePromptsMg().prompts;
  const text = mgItemsPrompt(p, MG7_ITEMS, { evals: [3], taskNo: "7-4" });
  const lines = text.split("\n");
  assert.match(lines[0], /^「'26 편람 평가 항목\(11\.13 수정 반영\)」 — .*평가내용 4개/);
  assert.ok(lines.includes("- [E2] 평가내용 2. 지역업체 발주 [신설(11.13 수정)] · 추천 카드 7-1 · 2025 참고 절: 평가내용 3 · 대주제 4 · 나. 지역산업 성장 지원(짜임 참고일 뿐 근거 아님)"), text);
  // 담당 미정 항목(후보만)의 표지 — 지금 항목표에는 없어 손으로 만든 항목으로 확인
  const orphan = MG7_ITEMS.map((x) => (x.no === 2 ? { ...x, cards: [], candidates: ["7-3"] } : x));
  assert.ok(mgItemsPrompt(p, orphan, { evals: [3], taskNo: "7-4" }).split("\n").includes("- [E2] 평가내용 2. 지역업체 발주 [신설(11.13 수정)] · 담당 미정(후보 7-3) · 2025 참고 절: 평가내용 3 · 대주제 4 · 나. 지역산업 성장 지원(짜임 참고일 뿐 근거 아님)"));
  assert.ok(lines.includes("- [E3] 평가내용 3. 기부·봉사, 지역인재 양성 [수정] · 이 카드 추천"), text);
  assert.ok(lines.includes("- [E1] 평가내용 1. 2025 평가내용 1 제목 · 추천 카드 7-1·7-2·7-3"), text);
  assert.ok(lines.includes("    - E2.2 협력사 육성"), text);
  assert.ok(text.includes("억지로 절을 세우지 않습니다") && text.includes("하나도 빠짐없이 coverage에 한 줄씩"), "꼬리 규칙(items.tail)");
  assert.ok(mgItemsPrompt(p, MG7_ITEMS, { evals: [1], taskNo: "7-3" }).includes(" · 다른 카드 구성안 절: 7-4 절 1"));
  assert.equal(mgItemsPrompt(p, [], { evals: [], taskNo: "" }), "");
});

test("집필·구성안 공용 자료 블록: 항목표가 있으면 골격 머리 「'26 편람(11.13 수정) 번호」 아래 '26 골격 줄", async () => {
  const { mgMaterialsPrompt } = await import("./mg-draft.ts");
  const p = reportDraftPromptsMg().prompts;
  const ctx = { unit: "MG-7", indicator: "상생·협력 및 지역발전", taskNo: "7-4", markers: [], prior: MG7_PRIOR, items: MG7_ITEMS, evals: [3] };
  const text = mgMaterialsPrompt(p, { title: "지역공부방" }, ctx, 2026, [3]);
  assert.match(text, /「전년도\(2025\) 보고서 구성」 — 이 지표의 평가내용 → 대주제 → 절\('26 편람\(11\.13 수정\) 번호/);
  assert.match(text, /평가내용 3\. 기부·봉사, 지역인재 양성 \[수정\] \(2025 평가내용 2\)/);
  assert.match(text, /이 카드의 추천 평가내용[^\n]*: 평가내용 3/);
});

// ---------------------------------------------------------------------------
// 평가구분 지표 인자(2026-11-23): 절·블록 상한 limits(lib/evals/engine.ts evLimits)·한 쪽 높이 pageMm, 전년 글 없는 골격의 닫기 관례

/** 평가내용 n개 × 대주제 4개, 대주제마다 절 표지 없는 본문 + 블록 1개(16절 지표) */
const grid = (evals: number): MgOutlineOutput => {
  const parts = Array.from({ length: evals * 4 }, (_, i) => ({ evalNo: Math.floor(i / 4) + 1, themeNo: (i % 4) + 1, themeTitle: `대주제 ${i + 1}`, mark: "", title: "", story: "", why: "" }));
  return { message: "m", points: [], parts, materials: [{ id: "m1", kind: "fact", text: "사실", when: "", source: "재료", quote: "" }], blocks: parts.map((_, i) => ({ part: i + 1, kind: "bullets", variant: "", label: "추진내용", purpose: "p", cells: 1, materials: ["m1"], figures: [], alts: [] })) } as MgOutlineOutput;
};

test("평가구분 상한(P3): 인자를 안 주면 MG_LIMITS(절 8개에서 자름), limits를 주면 그 상한까지 — 사람 편집·절 다시 짜기의 블록 상한도 같은 인자, 한 쪽 높이는 주면 mg.pageMm", () => {
  const ctx = { indicator: "더미 지표", prior: [] as MgPriorSection[] };
  const base = cleanMgComposition(grid(4), "", new Set(), ctx);
  assert.equal(base.composition.mg?.parts.length, 8, "카드 한 장 전제 상한");
  assert.deepEqual(cleanMgComposition(grid(4), "", new Set(), ctx, { parts: 8, blocks: 32 }), base, "기본값을 적어도 같음");
  assert.equal("pageMm" in (base.composition.mg ?? {}), false, "한 쪽 높이를 안 주면 열쇠 없음");
  const wide = cleanMgComposition(grid(4), "", new Set(), { ...ctx, pageMm: 117 }, { parts: 16, blocks: 48 });
  assert.equal(wide.composition.mg?.parts.length, 16);
  assert.equal(wide.composition.blocks.length, 16);
  assert.equal(wide.composition.mg?.pageMm, 117);
  const c = wide.composition;
  const e = editOf(c);
  const more = { ...e, blocks: [...e.blocks, ...e.blocks, ...e.blocks, ...e.blocks] };
  assert.equal(applyMgCompositionEdit(c, more).composition.blocks.length, 32, "사람 편집 블록 상한 기본 32");
  assert.equal(applyMgCompositionEdit(c, more, "", { parts: 16, blocks: 48 }).composition.blocks.length, 48, "넓힌 상한까지");
  assert.equal(applyMgCompositionEdit(c, more).composition.mg?.pageMm, 117, "사람 편집에도 한 쪽 높이 유지");
  const key = c.mg!.parts[0].key;
  const redo = { ...c, blocks: Array.from({ length: 20 }, () => ({ ...c.blocks[0] })) };
  assert.equal(replaceMgPart(c, redo, key, {}).composition.blocks.length, 32, "절 다시 짜기 기본 상한 32");
  assert.equal(replaceMgPart(c, redo, key, {}, { parts: 16, blocks: 48 }).composition.blocks.length, 15 + 20);
});

test("닫기 관례(평가구분 골격 — 계획 §4.7 ③): 전년 글 없이 대주제 제목만 든 골격은 「없음」(close.none), 절 표지가 있으면 글이 없어도 「제각각」", () => {
  const titles = [1, 2, 3, 4].map((n) => sec(1, n, "", "", ""));
  assert.deepEqual(mgCloseRule(titles), { strict: false, majority: false, closed: 0, total: 0 });
  assert.deepEqual(mgCloseRule([]), { strict: false, majority: false, closed: 0, total: 0 });
  const op = reportOutlinePromptsMg().prompts;
  assert.equal(mgClosePrompt(op, titles, "더미 지표"), fillFrom(op, "request", "close.none", { indicator: "더미 지표" }));
  const marked = [sec(1, 1, "가", "가 절", ""), sec(1, 1, "나", "나 절", "")];
  assert.deepEqual(mgCloseRule(marked), { strict: false, majority: false, closed: 0, total: 2 }, "절 표지가 있으면 none이 아님(loose)");
});

test("unlinkedConflicts(2026-11-26 첨부 편 글): 숫자 근거가 아닌 첨부의 표를 편 글로 옮긴 쓸 값도 그 첨부에서 찾아 뺌 — 숫자 근거 첨부에도 있으면 그대로", () => {
  const table = "<table><tr><td>직무교육 과정</td><td>연 85회 운영</td></tr></table>";
  const files: OutlineFile[] = [
    { name: "근거.hwp", text: "다른 글", relation: "card" },
    { name: "다른 과제.hwp", text: table, relation: "same-report" },
  ];
  const c = [{ keep: "직무교육 과정 | 연 85회 운영", note: "x" }];
  const r = unlinkedConflicts(c, files);
  assert.equal(r.dropped, 1, "편 글 구절도 숫자 근거가 아닌 첨부에서 찾음");
  const both = unlinkedConflicts(c, [{ ...files[0], text: table }, files[1]]);
  assert.equal(both.dropped, 0, "숫자 근거 첨부에도 있으면 그대로");
  assert.equal(unlinkedConflicts([{ keep: "어디에도 없는 구절", note: "" }], files).dropped, 0, "어느 첨부에도 없으면 그대로");
});
