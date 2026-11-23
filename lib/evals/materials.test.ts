import assert from "node:assert/strict";
import { test } from "node:test";
import { reportDraftPromptsEv } from "../prompts/sets.ts";
import { BIZ_ROW, MG_ROW, UNIT_C, UNIT_P, file } from "./fixtures/ev-dummy.ts";
import { type EvMaterialsInput, evDraftFiles, evMaterialChars, evMaterials, evMaterialsPrompt, evOrderFiles, evSourceIds, evSources } from "./materials.ts";
import { confirmedLedgers, evActuals, evCardJson, evContext } from "./unit-card.ts";

const p = reportDraftPromptsEv().prompts;
const ROWS = [BIZ_ROW, MG_ROW];

function input(unit = UNIT_C, files = [file({ id: "u1", text: "지표 실적 글" }), file({ id: "c1", unitId: null, docType: 2, isEvidence: false, text: "공통 지침 파일 글" })], matches = [{ card_id: "card-b1", eval_no: 0, status: "confirmed" }, { card_id: "card-m1", eval_no: 0, status: "auto" }]): EvMaterialsInput {
  const ledgers = confirmedLedgers(matches, ROWS);
  return {
    unit,
    guides: { kindGuide: "공통 지침 글", indicatorGuide: "지표 지침 글" },
    files: evOrderFiles(files, unit.id),
    ledgers,
    card: evCardJson(unit, ledgers),
    ctx: evContext({ unit, ledgers, format: {} }),
    year: 2026,
    lens: [{ group: "criteria", key: "k", title: "지표정의", where: "", text: "평가 기준 글" }],
    actuals: evActuals(ledgers, "2026-11-23", unit.itemMode),
  };
}
const at = (text: string, s: string) => {
  const i = text.indexOf(s);
  assert.ok(i >= 0, `없음: ${s}`);
  return i;
};

test("재료 순서 고정: ① 공통 지침 ② 공통 파일 ③ 지표 지침 ④ 지표 파일 ⑤ 확정 원장(지표 재료 카드) ⑥ 올해 실적·평가 관점", () => {
  const text = evMaterialsPrompt(p, input());
  const order = ["공통 지침 글", "「평가구분 공통 파일」 1건", "공통 지침 파일 글", "지표 지침 글", "「지표 파일」 1건", "지표 실적 글", "「확정 매칭 과제 원장」 1건", "- [1-가] 더미 주요사업 과제 · 가나기획팀", "「지표 재료」", "[1-가] 상담회 운영 37회", "「올해(2026년) 실적 재료」", "「평가 기준·평가위원 관점」", "평가 기준 글"].map((s) => at(text, s));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // 확정 아닌 매칭(auto)의 원장은 없음 · 지침 자리가 비면 그 절이 없음 · 전년 절 글 자리 없음
  assert.ok(!text.includes("더미 경영관리 과제"));
  assert.ok(!text.includes("「전년도(2025) 보고서 — 고른 평가내용의 절」"));
  const bare = evMaterialsPrompt(p, { ...input(), guides: {} });
  assert.ok(!bare.includes("「평가구분 공통 지침」") && !bare.includes("「지표 지침」"));
  assert.equal(evMaterialsPrompt(p, input()), text, "같은 입력이면 같은 글");
});

test("표지: 지침은 기준 문서, 근거 실적은 「수치를 근거로 씀」, 근거 끈 실적은 참고, 계획은 계획/평가 대상 계획", () => {
  const files = [file({ id: "a", text: "A" }), file({ id: "b", isEvidence: false, text: "B" }), file({ id: "c", docType: 3, isEvidence: false, text: "C" }), file({ id: "d", unitId: null, docType: 2, isEvidence: false, text: "D" })];
  const text = evMaterialsPrompt(p, input(UNIT_C, files));
  assert.match(text, /\[첨부 1\] d\.pdf — 기준 문서 — 근거 아님/);
  assert.match(text, /\[첨부 2\] a\.pdf — 이 지표 자료\(수치를 근거로 씀\)/);
  assert.match(text, /\[첨부 3\] b\.pdf — 참고 — 숫자 근거 아님/);
  assert.match(text, /\[첨부 4\] c\.pdf — 계획\(약속\) — 실적 아님/);
  const ps = evMaterialsPrompt(p, input({ ...UNIT_C, planSubject: true }, files));
  assert.match(ps, /\[첨부 4\] c\.pdf — 평가 대상 계획/);
  assert.ok(ps.includes("「계획 평가 지표」"));
});

test("사업 방식: 평가내용 묶음 머리(0 = 지표 공통 → 1·2…), 사업명·재료가 없는 묶음은 「재료 없음」, 묶음마다 그 파일·원장", () => {
  const files = [file({ id: "s2", unitId: "SG-92", evalNo: 2, text: "사업 둘 파일" }), file({ id: "s0", unitId: "SG-92", evalNo: 0, text: "공통 파일" }), file({ id: "s1", unitId: "SG-92", evalNo: 1, text: "사업 하나 파일" })];
  const inp = input(UNIT_P, files, [{ card_id: "card-b1", eval_no: 1, status: "confirmed" }, { card_id: "card-m1", eval_no: 0, status: "confirmed" }]);
  assert.deepEqual(inp.files.map((f) => f.id), ["s0", "s1", "s2"]);
  const text = evMaterialsPrompt(p, inp);
  assert.ok(text.includes("「사업 방식 지표」"));
  const seq = ["「지표 공통」", "공통 파일", "- [지표 공통 · 3-1]", "「평가내용 1 — 더미 사업 하나」", "사업 하나 파일", "- [평가내용 1 · 1-가]", "「평가내용 2 — 더미 사업 둘」", "사업 둘 파일", "「평가내용 3 — 과제 3」 재료 없음"].map((s) => at(text, s));
  assert.deepEqual(seq, [...seq].sort((a, b) => a - b));
  assert.match(text, /\[첨부 1\] s0\.pdf[\s\S]*\[첨부 2\] s1\.pdf[\s\S]*\[첨부 3\] s2\.pdf/);
});

test("엔진 자리: 파일 순서·근거 여부·근거 목록 id, 엔진이 넘긴 첨부와 순서가 다르면 던짐, 다른 지표 파일이면 던짐", () => {
  const inp = input();
  const docs = evDraftFiles(inp.files);
  assert.deepEqual(docs.map((d) => [d.id, d.numberEvidence]), [["c1", false], ["u1", true]]);
  assert.deepEqual(evSources(inp.files), [{ kind: "eval", id: "c1", name: "c1.pdf" }, { kind: "eval", id: "u1", name: "u1.pdf" }]);
  assert.deepEqual(evSourceIds(inp.files), ["c1", "u1"]);
  const fn = evMaterials(p, inp);
  assert.equal(fn(docs, [1]), evMaterialsPrompt(p, inp));
  assert.throws(() => fn([...docs].reverse(), [1]), /순서/);
  assert.throws(() => evOrderFiles([file({ id: "x", unitId: "SG-1", text: "x" })], "SG-91"), /다른 지표/);
  assert.equal(evMaterialChars(p, inp), evMaterialsPrompt(p, inp).length);
});
