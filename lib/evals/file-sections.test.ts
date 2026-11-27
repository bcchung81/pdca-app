// 요청 때 절 나누기(lib/evals/file-sections.ts) — 더미 문서·더미 지표(공개 저장소: 실제 지표 이름·문서 글 아님)
import assert from "node:assert/strict";
import { test } from "node:test";
import { reportDraftPromptsEv } from "../prompts/sets.ts";
import { type EvSibling, evFileView, evFileViews, evTargets, evViewFiles, fileHeads, nameKey } from "./file-sections.ts";
import { UNIT_P, file } from "./fixtures/ev-dummy.ts";
import { evMaterialsPrompt, evOrderFiles, evVolumeItems } from "./materials.ts";
import { evActuals, evCardJson, evContext } from "./unit-card.ts";

const A: EvSibling = { id: "SG-91", name: "가나다 협력 체계 구축", evals: [{ no: 1, title: "라마바 지원 노력 강화" }] };
const B: EvSibling = { id: "SG-93", name: "사아자 공정 문화 확산", evals: [{ no: 1, title: "차카타 원가 반영 노력" }, { no: 2, title: "파하가 거래 차단 노력" }] };
const P: EvSibling = { id: "SG-92", name: "더미 선도 생태계 조성", evals: [{ no: 1, title: "선도 활동 노력(1)" }, { no: 2, title: "선도 활동 노력(2)" }, { no: 3, title: "선도 활동 노력(3)" }], itemNotes: { "1": { title: "첫째 더미 사업 운영" }, "2": { title: "둘째 더미 사업 지원" } } };
const SIBS = [A, B, P];
const T = evTargets(SIBS);
const crit = { id: "SG-91", itemMode: "criteria" as const };
const proj = { id: "SG-92", itemMode: "project" as const };

test("절 머리 찾기: 마크다운 머리·내용 행 하나인 표(제목 상자)·짧은 번호 줄·꺾쇠·대괄호 — HTML 표 안·목차 점선·문장 끝·긴 줄·여러 행 표는 아님", () => {
  const text = [
    "# 문서 제목",
    "| 1 |  | [표지] 상자 제목 |",
    "| --- | --- | --- |",
    "",
    "| 가 | 나 |",
    "| --- | --- |",
    "| 1 | 2 |",
    "1. 번호 머리",
    "가. 한글 번호 머리",
    "① 동그라미 머리",
    "[표지] 대괄호 머리",
    "< 꺾쇠 머리 >",
    "<table>",
    "<tr><td>1. 표 안 번호</td></tr>",
    "</table>",
    "2. 목차 줄 ···················· 12",
    "3. 이 줄은 문장으로 끝납니다.",
    `4. ${"긴 줄".repeat(30)}`,
  ].join("\n");
  const hs = fileHeads(text);
  assert.deepEqual(hs.map((h) => [h.line, h.sig, h.structural]), [
    [0, "md1", true],
    [1, "box:digit", true],
    [7, "num:digit-dot", true],
    [8, "num:hangul-dot", true],
    [9, "num:circled", true],
    [10, "bracket", false],
    [11, "angle", false],
  ]);
  assert.equal(hs[1].text, "1 [표지] 상자 제목");
});

test("이름 열쇠: 공백·기호·괄호 속 글·숫자·로마 숫자·앞 한글 번호 표지를 빼고 한글 음절·로마자만", () => {
  assert.equal(nameKey("① 가나 다라(10.0점(가점)) [표지] 마바·사 1-A Ⅱ"), "가나다라마바사a");
  assert.equal(nameKey("가. 라마바 지원"), "라마바지원");
  // 두 지표에 같은 열쇠가 있으면 대조에 쓰지 않음(구별이 안 됨)
  const dup = evTargets([{ id: "SG-1", name: "같은 이름 지표", evals: [] }, { id: "SG-2", name: "같은 이름 지표", evals: [] }]);
  assert.equal(dup.length, 0);
  // 숫자가 든 낱말(번호)에서 나눈 조각 열쇠: 「계량 지표 1-A 가나다라 마바사」 → 「가나다라마바사」도 열쇠(갈래 낱말 「계량지표」처럼 8자 미만 조각은 아님)
  const keys = evTargets([{ id: "SG-5", name: "더미", evals: [{ no: 1, title: "계량 지표 1-A 가나다라 마바사 — 목표 달성" }] }]).map((t) => t.key);
  assert.ok(!keys.includes("가나다라마바사") && keys.includes("계량지표a가나다라마바사"), keys.join(","));
  const keys2 = evTargets([{ id: "SG-5", name: "더미", evals: [{ no: 1, title: "계량 지표 1-A 가나다라 마바사아자 — 목표 달성" }] }]).map((t) => t.key);
  assert.ok(keys2.includes("가나다라마바사아자") && !keys2.includes("계량지표"), keys2.join(","));
});

const COMMON = [
  "# 공통 문서",
  "총괄 글 100",
  "## 가나다 협력 체계 구축",
  "이 지표 글 11",
  "## 사아자 공정 문화 확산",
  "다른 지표 글 22",
  "## 평가 절차",
  "절차 글 33",
].join("\n");

test("공통 파일: 이 지표 절이 있으면 다른 지표 절만 뺌 — 어느 지표와도 안 맞는 절(총괄·절차)은 그대로", () => {
  const v = evFileView({ text: COMMON, unitId: null }, crit, T);
  assert.equal(v.whole, undefined);
  assert.deepEqual(v.own, [{ head: "가나다 협력 체계 구축", evalNos: [0] }]);
  assert.deepEqual(v.removed.map((r) => [r.unitId, r.head]), [["SG-93", "사아자 공정 문화 확산"]]);
  assert.deepEqual(v.parts, [{ evalNo: 0, text: ["# 공통 문서", "총괄 글 100", "## 가나다 협력 체계 구축", "이 지표 글 11", "## 평가 절차", "절차 글 33"].join("\n") }]);
  // 공백·기호를 무시하고 대조(머리 「사아자공정 · 문화확산」도 같은 절)
  const loose = evFileView({ text: COMMON.replace("## 사아자 공정 문화 확산", "## 사아자공정 · 문화확산 (5점)"), unitId: null }, crit, T);
  assert.deepEqual(loose.removed.map((r) => r.unitId), ["SG-93"]);
});

test("통째: 이 지표와 맞는 절이 없으면(다른 지표 절만 있어도) 통째, 맞는 절이 하나도 없으면 통째, 한 머리가 두 지표에 맞으면(모호) 통째", () => {
  const other = { id: "SG-92", itemMode: "criteria" as const };
  assert.equal(evFileView({ text: COMMON, unitId: null }, other, T).whole, "no-own");
  assert.equal(evFileView({ text: COMMON, unitId: null }, other, T).parts[0].text, COMMON);
  assert.equal(evFileView({ text: "# 제목\n## 개요\n글", unitId: null }, crit, T).whole, "none");
  const tAmb = evTargets([{ id: "SG-91", name: "공정 문화 확산 노력", evals: [] }, { id: "SG-93", name: "더미", evals: [{ no: 1, title: "공정 문화 확산 노력 강화" }] }]);
  const amb = evFileView({ text: "## 공정 문화 확산 노력\n글\n## 다른 절\n글", unitId: null }, crit, tAmb);
  assert.equal(amb.whole, "ambiguous");
  assert.equal(amb.parts[0].text, "## 공정 문화 확산 노력\n글\n## 다른 절\n글");
});

test("절 끝: 다음 같은 모양 머리 · 윗 단계 모양 머리(제목 상자 Ⅰ·Ⅱ) · 다음 맞은 머리. 목차(같은 이름 머리가 뒤에 다시 나옴)의 앞 줄은 절을 열지 않음", () => {
  const text = [
    "| Ⅰ |  | 개요 |",
    "개요 글",
    "1. 가나다 협력 체계 구축",
    "2. 사아자 공정 문화 확산",
    "| Ⅱ |  | 세부 내용 |",
    "",
    "| 1 |  | [표지] 가나다 협력 체계 구축 |",
    "이 지표 블록",
    "< 주요 목표 >",
    "이 지표 목표",
    "| 2 |  | [표지] 사아자 공정 문화 확산 |",
    "다른 지표 블록",
    "< 주요 목표 >",
    "다른 지표 목표",
    "",
    "| Ⅲ |  | 평가결과 반영 |",
    "반영 글",
  ].join("\n");
  const v = evFileView({ text, unitId: null }, crit, T);
  assert.deepEqual(v.own.map((o) => o.head), ["1 [표지] 가나다 협력 체계 구축"]);
  assert.deepEqual(v.removed.map((r) => r.head), ["2 [표지] 사아자 공정 문화 확산"]);
  const kept = v.parts[0].text;
  assert.ok(kept.includes("| Ⅲ |  | 평가결과 반영 |\n반영 글"), "윗 단계(Ⅲ)부터는 그대로");
  assert.ok(kept.includes("이 지표 블록\n< 주요 목표 >\n이 지표 목표"), "꺾쇠 표지는 절을 끝내지 않음");
  assert.ok(!kept.includes("다른 지표 블록") && !kept.includes("다른 지표 목표"));
  assert.ok(kept.includes("2. 사아자 공정 문화 확산"), "목차 줄은 그대로(절을 열지 않음)");
});

const UNIT_FILE = [
  "# 지표 계획서",
  "총괄 글",
  "### 첫째 더미 사업 운영",
  "사업 하나 글 12",
  "### 둘째 더미 사업 지원",
  "사업 둘 글 34",
  "### 차카타 원가 반영 노력",
  "다른 지표 글 56",
].join("\n");

test("평가내용 몫 나누기: 사업 방식 지표의 번호 0 지표 파일은 이 지표 평가내용 절이 둘 이상이면 몫(가상 번호)으로 — 다른 지표 절은 빼고, 나머지는 번호 0", () => {
  const v = evFileView({ text: UNIT_FILE, unitId: "SG-92", evalNo: 0 }, proj, T);
  assert.equal(v.split, true);
  assert.deepEqual(v.parts, [
    { evalNo: 0, text: "# 지표 계획서\n총괄 글" },
    { evalNo: 1, text: "### 첫째 더미 사업 운영\n사업 하나 글 12" },
    { evalNo: 2, text: "### 둘째 더미 사업 지원\n사업 둘 글 34" },
  ]);
  assert.deepEqual(v.removed.map((r) => r.unitId), ["SG-93"]);
  // 가상 파일: 같은 id, 몫 글, 몫 번호
  const f = file({ id: "p1", unitId: "SG-92", text: UNIT_FILE });
  assert.deepEqual(evViewFiles([f], new Map([["p1", v]])).map((x) => [x.id, x.evalNo, x.text]), v.parts.map((x) => ["p1", x.evalNo, x.text]));
  // 나누지 않음: 평가내용 절이 하나뿐 · 평가 기준 방식 · 공통 파일 · 번호가 정해진 파일
  const one = UNIT_FILE.replace("### 둘째 더미 사업 지원", "### 그 밖");
  assert.equal(evFileView({ text: one, unitId: "SG-92", evalNo: 0 }, proj, T).split, false);
  assert.equal(evFileView({ text: UNIT_FILE, unitId: "SG-92", evalNo: 0 }, { id: "SG-92", itemMode: "criteria" }, T).split, false);
  assert.equal(evFileView({ text: UNIT_FILE, unitId: null }, proj, T).split, false);
  assert.equal(evFileView({ text: UNIT_FILE, unitId: "SG-92", evalNo: 2 }, proj, T).split, false);
});

test("대조 지표 목록에 이 지표가 없으면(같은 평가구분 지표를 못 읽음) 보기 없음 = 통째", () => {
  assert.equal(evFileViews([{ id: "x", text: COMMON, unitId: null }], crit, []).size, 0);
  assert.equal(evFileViews([{ id: "x", text: COMMON, unitId: null }], crit, [B]).size, 0);
  assert.equal(evFileViews([{ id: "x", text: COMMON, unitId: null }], crit, SIBS).get("x")?.removed.length, 1);
});

test("자료 블록: 파일 글은 표 평탄화(HTML 표 → 「칸 | 칸」), 뺀 절 표지, 나눈 파일은 평가내용 묶음 아래 같은 첨부 번호로 — 보기가 없으면 평탄화만", () => {
  const p = reportDraftPromptsEv().prompts;
  const html = "<table><tr><td>구분</td><td>실적</td></tr><tr><td>가</td><td>12</td></tr></table>";
  const files = evOrderFiles([file({ id: "c1", unitId: null, docType: 2, isEvidence: false, text: `${COMMON}\n${html}` }), file({ id: "p1", unitId: "SG-92", text: UNIT_FILE })], "SG-92");
  const unit = UNIT_P;
  const base = { unit, guides: {}, files, ledgers: [], card: evCardJson(unit, []), ctx: evContext({ unit, ledgers: [], format: {} }), year: 2026, lens: [], actuals: evActuals([], "2026-11-26", unit.itemMode) };
  const flat = evMaterialsPrompt(p, base);
  assert.ok(!flat.includes("<td>") && flat.includes("구분 | 실적") && flat.includes("가 | 12"), "평탄화");
  const sib = [A, B, { ...P, id: "SG-92" }];
  const views = evFileViews(files, unit, sib);
  const text = evMaterialsPrompt(p, { ...base, views });
  // 공통 파일: SG-92 절이 없어 통째(뺀 절 표지 없음)
  assert.ok(text.includes("다른 지표 글 22"), "공통 파일은 이 지표 절이 없어 통째");
  // 지표 파일: 다른 지표 절 빼고 몫으로 — 첨부 번호 2가 묶음 0·1·2에 되풀이
  assert.ok(!text.includes("다른 지표 글 56"));
  assert.match(text, /「지표 공통」[\s\S]*\[첨부 2\] p1\.pdf — [^\n]*· 이 파일에서 평가내용별 절을 뺀 나머지\(지표 공통\)\n\(앱이 이 파일에서 다른 지표를 다룬 절 1개를 빼고/);
  assert.match(text, /「평가내용 1 — 더미 사업 하나」 이 평가내용의 재료[\s\S]*\[첨부 2\] p1\.pdf — [^\n]*· 이 파일에서 평가내용 1을 다룬 절[\s\S]*사업 하나 글 12/);
  assert.match(text, /「평가내용 2 — 더미 사업 둘」 이 평가내용의 재료[\s\S]*사업 둘 글 34/);
  assert.match(text, /「평가내용 3 — 과제 3」 재료 없음/, "사업명 없는 평가내용은 그대로 「재료 없음」");
  // 「자료 필요」 판정은 나눠도 같음(나눈 파일의 번호 0 몫이 남음)
  assert.deepEqual(evVolumeItems(unit, evViewFiles(files, views), []), evVolumeItems(unit, files, []));
});

test("집필 자료 블록(stage draft)의 ⑦ 타 기관 사례: 평가내용 몫으로 나뉜 파일도 처음 나오는 묶음에 첨부 줄 하나만(몫 줄·뺀 절 표지·본문 없음), 묶음 머리(「자료 필요」 판정)는 구성안과 같음", () => {
  const p = reportDraftPromptsEv().prompts;
  const unit = UNIT_P;
  const files = evOrderFiles([file({ id: "p1", unitId: "SG-92", docType: 7, isEvidence: false, text: UNIT_FILE })], "SG-92");
  const base = { unit, guides: {}, files, ledgers: [], card: evCardJson(unit, []), ctx: evContext({ unit, ledgers: [], format: {} }), year: 2026, lens: [], actuals: evActuals([], "2026-11-26", unit.itemMode) };
  const views = evFileViews(files, unit, [A, B, { ...P, id: "SG-92" }]);
  assert.equal(views.get("p1")?.split, true);
  const outline = evMaterialsPrompt(p, { ...base, views });
  const draft = evMaterialsPrompt(p, { ...base, views, stage: "draft" });
  assert.equal((outline.match(/\[첨부 1\] p1\.pdf/g) ?? []).length, 3, "구성안은 몫마다(묶음 0·1·2)");
  assert.equal((draft.match(/\[첨부 1\] p1\.pdf/g) ?? []).length, 1, "집필은 한 줄");
  assert.match(draft, /「지표 공통」[^\n]*\n\[첨부 1\] p1\.pdf — 타 기관 사례 — 구성안을 만들 때만 읽은 자료입니다\(본문 생략, 사실·숫자 근거 아님\)\n/);
  assert.ok(!draft.includes("사업 하나 글 12") && !draft.includes("앱이 이 파일에서 다른 지표를 다룬 절"));
  const heads = (t: string) => t.split("\n").filter((l) => l.startsWith("「평가내용 ") || l.startsWith("「지표 공통」"));
  assert.deepEqual(heads(draft), heads(outline));
});
