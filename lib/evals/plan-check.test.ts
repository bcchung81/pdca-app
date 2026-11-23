import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReportSectionSpec } from "../reports/section.ts";
import { headOnly } from "../reports/mg-draft.ts";
import type { MgPart } from "../reports/mg-types.ts";
import { warningLevel } from "../reports/warning-levels.ts";
import { BIZ_ROW, MG_ROW, UNIT_C, UNIT_P, file } from "./fixtures/ev-dummy.ts";
import { evKnown } from "./known.ts";
import { endsDone, otherItemNumberWarnings, planDoneWarnings } from "./plan-check.ts";
import { confirmedLedgers, evCardJson } from "./unit-card.ts";

const part = (evalNo: number, mark: string, title: string): MgPart => ({ key: `${evalNo}.1.${mark}`, evalNo, evalTitle: "", themeNo: 1, themeTitle: "대주제", mark, title, story: "", why: "" });
/** 절마다 불릿 블록 하나인 더미 초안 */
function spec(parts: Array<[MgPart, string[]]>): ReportSectionSpec {
  const s = headOnly(parts.map(([p]) => p));
  s.blocks = parts.map(([, items]) => ({ kind: "bullets", label: "", title: "", variant: "", text: "", items, cells: [], rows: [], series: [], badge: "" }));
  s.mg!.at = parts.map(([p]) => p.key);
  return s;
}

test("완료형 끝: 달성·완료·구축(+함·했음), 괄호 덧말·마침표는 걷음, 목표·추진은 아님", () => {
  for (const s of ["매출 30억원 달성", "체계 구축함.", "교육 완료하였음 (’26.9)", "추진완료"]) assert.ok(endsDone(s), s);
  for (const s of ["매출 30억원 달성 목표", "교육 추진", "달성률 점검"]) assert.ok(!endsDone(s), s);
});

test("계획 수치 완료형: 계획 평가 지표에서 목표 근거에만 있는 숫자를 완료형으로 쓰면 참고 경고, 목표로 밝히거나 실적 근거에 있으면 없음", () => {
  const files = [file({ id: "plan", docType: 3, isEvidence: false, unitId: null, text: "추진계획 공동구매 777억원 · 협력사 345개사" })];
  const ledgers = confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [BIZ_ROW]);
  const card = evCardJson(UNIT_C, ledgers);
  const k = evKnown({ files, ledgers, planSubject: true });
  const good = spec([[part(1, "가", "더미 절"), ["공동구매 777억원을 목표로 설정", "공동구매 58억원 달성", "목표 777억원 대비 추진"]]]);
  assert.deepEqual(planDoneWarnings(good, card, k), []);
  const bad = spec([[part(1, "가", "더미 절"), ["공동구매 777억원 달성", "협력사 345개사 참여 완료함"]]]);
  const w = planDoneWarnings(bad, card, k);
  assert.equal(w.length, 1);
  assert.match(w[0], /^계획 수치 완료형: 「공동구매 777억원 달성」\(777\) \/ 「협력사 345개사 참여 완료함」\(345\) — /);
  assert.equal(warningLevel(w[0]), "info");
  // 계획 평가 지표가 아니면 목표 근거가 없어 보지 않음(그 숫자는 「없는 숫자」 쪽)
  assert.deepEqual(planDoneWarnings(bad, card, evKnown({ files, ledgers, planSubject: false })), []);
});

test("다른 사업의 숫자: 사업 방식에서 그 평가내용 재료엔 없고 다른 평가내용 재료에만 있는 숫자 — 공통 재료에 있거나 어디에도 없으면 아님", () => {
  const files = [
    file({ id: "a", unitId: "SG-92", evalNo: 1, text: "사업 하나 실적 120건" }),
    file({ id: "b", unitId: "SG-92", evalNo: 2, text: "사업 둘 실적 980건 · 공통 50회" }),
    file({ id: "c", unitId: null, text: "평가구분 공통 50회" }),
  ];
  const ledgers = confirmedLedgers([{ card_id: "card-m1", eval_no: 2, status: "confirmed" }], [MG_ROW]);
  const ok = spec([[part(1, "가", "사업 하나 절"), ["실적 120건", "공통 50회", "새 수치 777건"]], [part(2, "가", "사업 둘 절"), ["실적 980건", "간담회 86명"]]]);
  assert.deepEqual(otherItemNumberWarnings(ok, UNIT_P, files, ledgers), []);
  const bad = spec([[part(1, "가", "사업 하나 절"), ["실적 980건", "간담회 86명"]], [part(2, "가", "사업 둘 절"), ["실적 120건"]]]);
  const w = otherItemNumberWarnings(bad, UNIT_P, files, ledgers);
  assert.equal(w.length, 1);
  assert.match(w[0], /^다른 사업의 숫자: 평가내용 1 「가\. 사업 하나 절」의 980·86\(평가내용 2 묶음에만 있음\) \/ 평가내용 2 「가\. 사업 둘 절」의 120\(평가내용 1 묶음에만 있음\) — /);
  assert.equal(warningLevel(w[0]), "info");
  // 평가 기준 방식 지표는 보지 않음
  assert.deepEqual(otherItemNumberWarnings(bad, UNIT_C, files, ledgers), []);
});
