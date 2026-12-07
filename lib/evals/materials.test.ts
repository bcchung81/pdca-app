import assert from "node:assert/strict";
import { test } from "node:test";
import { dataEnvelope } from "../ai/envelope.ts";
import { reportDraftPromptsEv } from "../prompts/sets.ts";
import { cleanMaterials } from "../reports/composition.ts";
import { knownNumbers } from "../reports/section.ts";
import { warningLevel } from "../reports/warning-levels.ts";
import { BIZ_ROW, MG_ROW, UNIT_C, UNIT_P, file } from "./fixtures/ev-dummy.ts";
import { evBuild, evKnown } from "./known.ts";
import { type EvMaterialsInput, evDraftFiles, evEmptyItemWarnings, evItemHasMaterial, evMaterialChars, evMaterials, evMaterialsPrompt, evOrderFiles, evSourceIds, evSources, evVolumeItems } from "./materials.ts";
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

test("재료 순서 고정(2026-11-25 지침은 재료 뒤): ① 공통 파일 ② 지표 파일 ③ 확정 원장(지표 재료 카드) ④ 올해 실적·평가 관점 ⑤ 평가구분 공통 지침 ⑥ 지표 작성 지침(맨 끝 — 바로 다음이 작업 요청)", () => {
  const text = evMaterialsPrompt(p, input());
  const order = ["「평가구분 공통 파일」 1건", "공통 지침 파일 글", "「지표 파일」 1건", "지표 실적 글", "「확정 매칭 과제 원장」 1건", "- [1-가] 더미 주요사업 과제 · 가나기획팀", "「지표 재료」", "[1-가] 상담회 운영 37회", "「올해(2026년) 실적 재료」", "「평가 기준·평가위원 관점」", "평가 기준 글", "「평가구분 공통 지침」", "\n공통 지침 글", "「지표 작성 지침」 —", "\n지표 지침 글"].map((s) => at(text, s));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  // 확정 아닌 매칭(auto)의 원장은 없음 · 지침 자리가 비면 그 절이 없음 · 전년 절 글 자리 없음
  assert.ok(!text.includes("더미 경영관리 과제"));
  assert.ok(!text.includes("「전년도(2025) 보고서 — 고른 평가내용의 절」"));
  const bare = evMaterialsPrompt(p, { ...input(), guides: {} });
  assert.ok(!bare.includes("「평가구분 공통 지침」") && !bare.includes("「지표 작성 지침」"));
  // 지침 글이 자료 블록의 맨 끝(재료가 모두 지침 앞) — 지침을 빼면 재료 글은 지침 있는 글의 앞부분과 같음
  assert.ok(text.endsWith("지표 지침 글"), "지표 작성 지침이 맨 끝");
  assert.ok(text.startsWith(`${bare}\n\n「평가구분 공통 지침」`), "지침 앞까지는 지침 없는 글과 같음(재료 순서·글 불변)");
  const onlyKind = evMaterialsPrompt(p, { ...input(), guides: { kindGuide: "공통 지침 글" } });
  assert.ok(onlyKind.endsWith("공통 지침 글") && !onlyKind.includes("「지표 작성 지침」 —"), "지표 지침이 비면 그 절 없음");
  const onlyUnit = evMaterialsPrompt(p, { ...input(), guides: { indicatorGuide: "지표 지침 글" } });
  assert.ok(onlyUnit.startsWith(`${bare}\n\n「지표 작성 지침」`) && !onlyUnit.includes("「평가구분 공통 지침」"), "공통 지침이 비면 그 절 없음");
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

test("표지(2026-12-07 그림 판독): 숫자 근거 파일에 확인 전 판독 구간이 남았으면 표지 뒤에 「구간 수치는 확인 전」 안내, 구간 없는·근거 아닌 파일은 그대로 — 판독 구간 숫자는 숫자 근거에서 빠짐", () => {
  const seg = "[그림 판독 0123456789abcdef · 그림 파일 — AI가 그림을 보고 적은 글입니다. 사람이 확인하기 전 수치는 「확인 전」입니다]\n가상 현황판 1,900명\n[/그림 판독 0123456789abcdef]";
  const files = [file({ id: "a", text: `결과 120건\n${seg}`, scanned: true }), file({ id: "b", isEvidence: false, text: seg }), file({ id: "c", text: "결과 7건" })];
  const text = evMaterialsPrompt(p, input(UNIT_C, files));
  const note = p.request["files.relation.imageRead"].trim();
  assert.ok(text.includes(`[첨부 1] a.pdf — 이 지표 자료(수치를 근거로 씀) — ${note}`), "스캔본도 근거 파일");
  const line = (n: number) => text.split("\n").find((l) => l.startsWith(`[첨부 ${n}]`)) ?? "";
  assert.ok(line(2).startsWith("[첨부 2] b.pdf — 참고 — 숫자 근거 아님") && !line(2).includes(note), "근거 아닌 파일은 안내 없음");
  assert.equal(line(3), "[첨부 3] c.pdf — 이 지표 자료(수치를 근거로 씀)", "구간 없는 파일은 그대로");
  const k = evKnown({ files, ledgers: [], planSubject: false });
  assert.ok(k.known.includes(seg), "근거 글에는 구간째 들어가고(숫자 셈이 확인 전으로 가름)");
  const nums = knownNumbers({}, k.known);
  assert.ok(nums.has("120") && !nums.has("1900"), "구간 숫자는 숫자 근거가 아님");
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

test("근거 아닌 지표 파일(결함 3): 첨부 근거 갈래 — 근거 파일은 열쇠 없음, 계획 평가 지표의 계획 파일은 target, 나머지 근거 아닌 파일은 reference", () => {
  const files = evOrderFiles([file({ id: "act", text: "실적 412개사" }), file({ id: "plan", docType: 3, isEvidence: false, text: "추진계획 목표 777억원" }), file({ id: "guide", unitId: null, docType: 2, isEvidence: false, text: "지침 배점 15점" })], UNIT_C.id);
  assert.deepEqual(evDraftFiles(files).map((d) => [d.id, d.numberEvidence, d.evRole ?? null]), [["guide", false, "reference"], ["act", true, null], ["plan", false, "reference"]]);
  assert.ok(!("evRole" in evDraftFiles(files)[1]), "근거 파일엔 열쇠 자체가 없음");
  assert.deepEqual(evDraftFiles(files, true).map((d) => d.evRole ?? null), ["reference", null, "target"]);
});

test("근거 아닌 지표 파일(결함 3): 구성안 재료 — reference 출처 수치는 「숫자 근거가 아닌 자료」 안내로 자료 필요(연결 안내 없음), 계획 평가 지표의 계획 파일 출처는 그대로, 카드 경로(같은 보고서 자료)는 예전 문구", () => {
  const files = evOrderFiles([file({ id: "act", text: "실적 412개사" }), file({ id: "plan", docType: 3, isEvidence: false, text: "추진계획 목표 777억원" }), file({ id: "guide", unitId: null, docType: 2, isEvidence: false, text: "지침 배점 15점" })], UNIT_C.id);
  const raw: Parameters<typeof cleanMaterials>[0] = [
    { id: "m1", kind: "figure", text: "공동구매 777억원 목표", when: "", source: "첨부 3", quote: "" },
    { id: "m2", kind: "figure", text: "배점 15점", when: "", source: "첨부 1", quote: "" },
    { id: "m3", kind: "figure", text: "참여 412개사", when: "", source: "첨부 2", quote: "" },
  ];
  const plain = cleanMaterials(raw, "", new Set(), 20, evDraftFiles(files));
  assert.deepEqual(plain.materials.map((m) => [m.id, m.kind]), [["m1", "need"], ["m2", "need"], ["m3", "figure"]]);
  assert.equal(plain.materials[0].text, "「plan」 — 숫자 근거가 아닌 자료라 이 값을 실적으로 쓰지 않음(실적은 근거 자료로 확인): 공동구매 □억원 목표");
  const w = plain.warnings.filter((x) => x.includes("「자료 필요」로 바꿨습니다"));
  assert.equal(w.length, 1);
  assert.match(w[0], /^재료: 숫자 근거가 아닌 자료\(「plan」·「guide」 — 지침·계획·전년 평가 결과·참고\)를 출처로 든 수치 재료 2개\(m1·m2\)/);
  assert.ok(!plain.materials.some((m) => m.text.includes("연결")) && !w[0].includes("연결"), "근거 아닌 지표 파일엔 「연결하면 근거로 씀」이 없음");
  // 계획 평가 지표: 계획 파일(목표 근거)을 출처로 든 수치 재료는 그대로
  const ps = cleanMaterials(raw, "", new Set(), 20, evDraftFiles(files, true));
  assert.deepEqual(ps.materials.map((m) => [m.id, m.kind]), [["m1", "figure"], ["m2", "need"], ["m3", "figure"]]);
  // 카드 경로(evRole 없음 — 연결하지 않은 같은 보고서 자료)는 예전 문구 그대로
  const card = cleanMaterials(raw, "", new Set(), 20, [{ name: "guide.pdf", text: "", relation: "card", numberEvidence: true }, { name: "act.pdf", text: "", relation: "card", numberEvidence: true }, { name: "plan.pdf", text: "", relation: "same-report", numberEvidence: false }]);
  assert.equal(card.materials[0].text, "「plan」 — 이 과제에 연결하면 근거로 씀(연결 전에는 이 값을 이 과제 실적으로 쓰지 않음): 공동구매 □억원 목표");
  assert.ok(card.warnings.some((x) => x === "재료: 이 과제에 연결하지 않은 같은 보고서 자료(「plan」)를 출처로 든 수치 재료 1개(m1)를 「자료 필요」로 바꿨습니다 — 그 자료를 이 과제에 연결하면 근거로 씁니다."));
});

test("분량 안내 평가내용 표지(2026-11-24 표본 SG-3): 「재료 없음」 묶음 머리와 같은 판정으로 need — 사업 방식은 사업명 + 그 번호 파일·원장, 평가 기준 방식은 그 번호·지표 전체 재료, 재료 있는 평가내용이 없으면 표지 없음", () => {
  // 사업 방식: 1 = 파일, 2 = 원장, 3 = 사업명 없음(공통 파일·지표 공통 원장은 안 셈)
  const files = [file({ id: "s1", unitId: "SG-92", evalNo: 1, text: "사업 하나 파일" }), file({ id: "c3", unitId: null, evalNo: 3, docType: 2, isEvidence: false, text: "공통" })];
  const inp = input(UNIT_P, files, [{ card_id: "card-b1", eval_no: 2, status: "confirmed" }, { card_id: "card-m1", eval_no: 0, status: "confirmed" }]);
  const v = evVolumeItems(UNIT_P, inp.files, inp.ledgers);
  assert.deepEqual(v.map((x) => [x.no, x.need ?? false]), [[1, false], [2, false], [3, true]]);
  const text = evMaterialsPrompt(p, inp);
  assert.ok(text.includes("「평가내용 1 — 더미 사업 하나」") && text.includes("「평가내용 2 — 더미 사업 둘」") && text.includes("「평가내용 3 — 과제 3」 재료 없음"), "자료 블록 머리와 같은 판정");
  // 사업명이 있어도 그 번호 재료가 없으면 need
  const noLedger = input(UNIT_P, files, []);
  assert.deepEqual(evVolumeItems(UNIT_P, noLedger.files, noLedger.ledgers).map((x) => x.need ?? false), [false, true, true]);
  // 재료 있는 평가내용이 없으면 표지 없음(배정 쪽 전체 — 지금 셈)
  const none = input(UNIT_P, [], []);
  assert.ok(evVolumeItems(UNIT_P, none.files, none.ledgers).every((x) => !("need" in x)));
  // 평가 기준 방식: 지표 전체(0) 원장이면 모든 평가내용 몫, 평가내용 1 파일만 있으면 2는 need
  const all = input(UNIT_C);
  assert.ok(evVolumeItems(UNIT_C, all.files, all.ledgers).every((x) => !x.need));
  const one = input(UNIT_C, [file({ id: "u1", evalNo: 1, text: "평가내용 1 실적" })], []);
  assert.deepEqual(evVolumeItems(UNIT_C, one.files, one.ledgers).map((x) => [x.no, x.need ?? false]), [[1, false], [2, true]]);
});

test("사업 방식 + 지표 공통 파일(2026-11-25 3차 — 기관장평가 CE-10·11): 사업명 칸을 쓰지 않는 지표는 공통 파일만 있어도 평가내용마다 재료 있음(공통 재료에서 그 몫을 찾아 씀), 「자료 필요」 없음", () => {
  const unit = { ...UNIT_P, itemNotes: {} };
  const files = [file({ id: "plan", unitId: "SG-92", evalNo: 0, text: "성과지표 여럿을 함께 담은 계획서" })];
  const inp = input(unit, files, []);
  for (const e of unit.evals) assert.ok(evItemHasMaterial(unit, e.no, inp.files, []), `평가내용 ${e.no}`);
  const text = evMaterialsPrompt(p, inp);
  assert.doesNotMatch(text, /」 재료 없음 — /, "「재료 없음 — 자료 필요」 머리가 없음");
  for (const e of unit.evals) assert.ok(text.includes(`「평가내용 ${e.no} — ${e.title}」 이 평가내용 전용 파일·원장은 없습니다 — 위 「지표 공통」 재료에서 이 평가내용(사업·성과지표) 몫을 찾아 씁니다`), `평가내용 ${e.no} 머리`);
  assert.ok(text.indexOf("「지표 공통」 모든 평가내용에 걸친 재료입니다") < text.indexOf("「평가내용 1 —"), "공통 묶음이 먼저(머리의 「위」)");
  assert.ok(evVolumeItems(unit, inp.files, []).every((it) => !it.need), "분량 안내도 같은 판정 — 자료 필요 표지 없음");
});

test("사업 방식 + 재료 없음: 공통 파일도 평가내용 파일·원장도 없으면 예전처럼 모든 평가내용 「자료 필요」(사업명 칸을 쓰든 안 쓰든)", () => {
  for (const unit of [UNIT_P, { ...UNIT_P, itemNotes: {} }]) {
    const inp = input(unit, [], []);
    const text = evMaterialsPrompt(p, inp);
    for (const e of unit.evals) {
      assert.ok(!evItemHasMaterial(unit, e.no, [], []));
      assert.match(text, new RegExp(`「평가내용 ${e.no} — [^」]+」 재료 없음`));
    }
    assert.ok(!text.includes("이 평가내용 전용 파일·원장은 없습니다"));
  }
});

test("사업 방식 + 평가내용별 파일(예전 판정 그대로): 자기 파일·원장이 있는 평가내용 머리는 예전 글, 사업명 칸을 쓰는 지표의 사업명 없는 평가내용은 공통 파일이 있어도 「자료 필요」, 사업명 있는 평가내용은 공통 파일 몫", () => {
  const files = [file({ id: "s0", unitId: "SG-92", evalNo: 0, text: "공통 파일" }), file({ id: "s1", unitId: "SG-92", evalNo: 1, text: "사업 하나 파일" })];
  const inp = input(UNIT_P, files, []);
  const text = evMaterialsPrompt(p, inp);
  assert.ok(text.includes("「평가내용 1 — 더미 사업 하나」 이 평가내용의 재료입니다(아래 파일·원장은 이 평가내용에만 씀)."), "자기 파일 — 예전 머리");
  assert.ok(text.includes("「평가내용 2 — 더미 사업 둘」 이 평가내용 전용 파일·원장은 없습니다"), "사업명 있음 + 공통 파일만 — 공통 몫");
  assert.match(text, /「평가내용 3 — 과제 3」 재료 없음/, "사업명 칸을 쓰는 지표에서 사업명이 없으면 공통 파일이 있어도 자료 필요(AI가 사업을 고르지 않음)");
  assert.deepEqual(evVolumeItems(UNIT_P, inp.files, []).map((it) => [it.no, Boolean(it.need)]), [[1, false], [2, false], [3, true]]);
});

test("재료 있는 평가내용을 비우지 않음(2026-11-25 사용자 결정): 구성안에 절이 0개인 평가내용은 재료가 있으면 막힘 경고, 재료가 없으면(사업명 없음·그 번호 재료 없음) 경고 없음 — 절이 있으면 없음, 공통 파일은 안 셈", () => {
  const parts = (...nos: number[]) => nos.map((evalNo) => ({ evalNo }));
  // 평가 기준 방식: 지표 전체(0) 파일이면 모든 평가내용 몫 — 2에 절이 없으면 경고(a5 CE-5 모양)
  const whole = [file({ id: "u0", text: "지표 전체 전년 진단 글" })];
  const w = evEmptyItemWarnings(parts(1), UNIT_C, whole, []);
  assert.deepEqual(w, ["재료: 평가내용 2에 재료(지표 파일·확정 매칭 원장)가 있는데 구성안에 절이 없습니다 — 구성안을 다시 만들어 주세요."]);
  assert.equal(warningLevel(w[0]), "block");
  assert.equal(warningLevel("재료: 근거에 없는 숫자가 든 수치 재료 1개(m1)."), "info", "다른 「재료:」 경고는 참고 그대로");
  assert.deepEqual(evEmptyItemWarnings(parts(1, 1, 2), UNIT_C, whole, []), []);
  // 확정 원장만 있어도 재료 있음
  assert.equal(evEmptyItemWarnings(parts(1), UNIT_C, [], input(UNIT_C).ledgers).length, 1);
  // 평가내용 1 파일만: 2는 재료 없음 → 경고 없음. 평가구분 공통 파일만: 재료 없음
  assert.deepEqual(evEmptyItemWarnings(parts(1), UNIT_C, [file({ id: "u1", evalNo: 1, text: "글" })], []), []);
  assert.deepEqual(evEmptyItemWarnings([], UNIT_C, [file({ id: "c", unitId: null, text: "공통" })], []), []);
  // 사업 방식: 3은 사업명이 없어 공통 몫 파일이 있어도 재료 없음 → 2만 경고
  const p0 = [file({ id: "s0", unitId: "SG-92", evalNo: 0, text: "공통 몫" })];
  assert.deepEqual(evEmptyItemWarnings(parts(1), UNIT_P, p0, []).map((x) => x.slice(0, 11)), ["재료: 평가내용 2에"]);
});

test("평가 기준 방식 재료 없음 표지(2026-11-25): 재료 있는 평가내용과 없는 평가내용이 섞이면 없는 것에만 「재료 없음」, 모두 있거나 모두 없으면(공통 파일만) 표지 없음, 계획 평가 지표는 표지 없음", () => {
  const one = [file({ id: "u1", evalNo: 1, text: "평가내용 1 실적" })];
  const text = evMaterialsPrompt(p, input(UNIT_C, one, []));
  assert.match(text, /「평가내용 2 — 더미 평가내용 나」 재료 없음 — 이 평가내용은 절을 세우지 않고/);
  assert.ok(!text.includes("「평가내용 1 — 더미 평가내용 가」 재료 없음"));
  assert.ok(!evMaterialsPrompt(p, input()).includes("」 재료 없음 — "));
  assert.ok(!evMaterialsPrompt(p, input(UNIT_C, [file({ id: "c", unitId: null, docType: 2, isEvidence: false, text: "공통" })], [])).includes("」 재료 없음 — "));
  assert.ok(!evMaterialsPrompt(p, input({ ...UNIT_C, planSubject: true }, one, [])).includes("」 재료 없음 — "));
});

test("⑦ 타 기관 사례는 구성안에만(2026-11-27 XFILE C): stage 없음 = outline = 지금 글(바이트), draft = ⑦ 본문 없이 첨부 줄만 — 번호·첨부 수·다른 파일 글 그대로, 엔진 첨부 목록과 순서 맞음", () => {
  const files = [file({ id: "c1", unitId: null, docType: 2, isEvidence: false, text: "공통 지침 파일 글" }), file({ id: "u1", text: "지표 실적 글" }), file({ id: "peer", docType: 7, isEvidence: false, text: "타 기관 사례 본문 77억원" })];
  const inp = input(UNIT_C, files);
  const outline = evMaterialsPrompt(p, inp);
  assert.equal(evMaterialsPrompt(p, { ...inp, stage: "outline" }), outline);
  const draft = evMaterialsPrompt(p, { ...inp, stage: "draft" });
  const peerOutline = `[첨부 3] peer.pdf — 타 기관 사례 — 짜임 참고(사실·숫자 근거 아님, 그 기관의 문장을 쓰지 않음)\n${dataEnvelope("attachment", "타 기관 사례 본문 77억원")}`;
  const peerDraft = "[첨부 3] peer.pdf — 타 기관 사례 — 구성안을 만들 때만 읽은 자료입니다(본문 생략, 사실·숫자 근거 아님)";
  assert.ok(outline.includes(peerOutline), "구성안: 표지 + 본문");
  assert.equal(draft, outline.replace(peerOutline, peerDraft), "집필: ⑦ 본문만 첨부 줄로 바뀌고 나머지(첨부 수·번호·다른 파일 글)는 같음");
  assert.ok(draft.includes("「첨부 자료」 3건") && draft.includes("「지표 파일」 2건"));
  // ⑦이 없으면 stage가 글을 바꾸지 않음 · 엔진이 넘긴 첨부(evDraftFiles — ⑦ 포함)와 순서가 맞아 던지지 않음
  assert.equal(evMaterialsPrompt(p, { ...input(), stage: "draft" }), evMaterialsPrompt(p, input()));
  assert.equal(evMaterials(p, { ...inp, stage: "draft" })(evDraftFiles(inp.files), [1]), draft);
});

test("⑦ 블록 고치기·질문·모양 바꾸기·분량 보강엔 지금도 ⑦ 글이 없음: 그 요청의 근거(숫자 근거 글 evBuild known·지표 재료 카드)에 안 들어가고, 인용 대조 글(quoteOnly)에는 원문 그대로", () => {
  const files = evOrderFiles([file({ id: "u1", text: "지표 실적 412개사" }), file({ id: "peer", docType: 7, isEvidence: false, text: "타 기관 사례 77억원" })], UNIT_C.id);
  const made = evBuild({ unit: UNIT_C, files, ledgers: [] });
  assert.ok(made.known.includes("412개사") && !made.known.includes("77억원"), "블록·보강 요청의 근거 글(p.known)에 ⑦ 없음");
  assert.ok(!JSON.stringify(made.card).includes("77억원"), "지표 재료 카드(블록 요청의 카드 글)에 ⑦ 없음");
  assert.ok(evKnown({ files, ledgers: [], planSubject: false }).quoteOnly.includes("77억원"), "인용 대조는 원문 — 구성안이 ⑦에서 뽑은 구절이 집필 뒤에도 「원문 확인」");
  assert.equal(evDraftFiles(files).find((d) => d.id === "peer")?.numberEvidence, false);
});
