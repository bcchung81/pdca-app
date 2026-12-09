import assert from "node:assert/strict";
import { test } from "node:test";
import { type ReportSectionSpec, numberTokens } from "../reports/section.ts";
import { headOnly } from "../reports/mg-draft.ts";
import type { MgPart } from "../reports/mg-types.ts";
import { warningLevel } from "../reports/warning-levels.ts";
import { BIZ_ROW, MG_ROW, UNIT_C, UNIT_P, file } from "./fixtures/ev-dummy.ts";
import { evFileViews, evViewFiles } from "./file-sections.ts";
import { evKnown } from "./known.ts";
import { endsDone, ledgerTargetDoneWarnings, otherItemNumberWarnings, planDoneWarnings, planTargetText } from "./plan-check.ts";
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

test("다른 사업의 숫자(2026-11-26 요청 때 절 나누기): 번호 0 지표 파일 하나에 사업 둘의 절이 함께 있으면 원본으로는 못 잡고, 평가내용 몫으로 나눈 가상 파일로는 잡음", () => {
  const unit = { ...UNIT_P, itemNotes: { "1": { title: "가나다 사업 하나 운영" }, "2": { title: "라마바 사업 둘 지원" } } };
  const text = ["# 지표 계획서", "공통 50회", "## 가나다 사업 하나 운영", "실적 120건", "## 라마바 사업 둘 지원", "실적 980건"].join("\n");
  const files = [file({ id: "p0", unitId: unit.id, evalNo: 0, text })];
  const bad = spec([[part(1, "가", "사업 하나 절"), ["실적 980건"]], [part(2, "가", "사업 둘 절"), ["실적 980건", "공통 50회"]]]);
  assert.deepEqual(otherItemNumberWarnings(bad, unit, files, []), [], "원본(번호 0 한 벌)은 모두 지표 공통 묶음");
  const views = evFileViews(files, unit, [unit]);
  assert.equal(views.get("p0")?.split, true);
  const w = otherItemNumberWarnings(bad, unit, evViewFiles(files, views), []);
  assert.equal(w.length, 1);
  assert.match(w[0], /^다른 사업의 숫자: 평가내용 1 「가\. 사업 하나 절」의 980\(평가내용 2 묶음에만 있음\) — /);
});

/** 계획서 더미(공개 저장소 — 실제 계획서 글 아님): 지난 실적 → 올해 목표 줄, 의견 수렴 칸(지난 실적)과 반영 칸(계획), 사업참여 실적 줄 */
const PLAN_DUMMY = [
  "· 더미 계약 체결 : ‘25년 83건 → ’26년 92건(전년 대비 10.84% ↑)",
  "<table><tr><td>협력기업 의견</td><td>◦ 수렴 방법<br>① (간담회) 총 11회 개최(총 81개사)<br>- 입주기업 2회(가 지역 13개사)<br>◦ 주요 의견<br>- 판로 지원 요청</td><td>◦ 반영 내용<br>- 1:1 구매상담회(연 16회) 운영</td></tr></table>",
  "(사업참여 실적) ’25년 매출액 886억원, 인증 ’24년 17개사 → ‘25년 12개사 → 26개",
  "- 상담회 64회 운영으로 판로 지원",
  "· 결제 이용 증가율 : ‘25년 대비 거래기업 30% 이상 증가율 달성",
].join("\n");

test("계획서 안 지난 실적(결함 4): 전년·’25 실적·수렴 방법 칸의 숫자는 계획 목표에서 빠지고, 올해·목표 조각과 표시 없는 계획 줄은 남음", () => {
  const nums = new Set(numberTokens(planTargetText(PLAN_DUMMY)));
  for (const n of ["92", "10.84%", "16", "64", "30%"]) assert.ok(nums.has(n), `계획 목표: ${n}`);
  for (const n of ["83", "11", "81", "13", "886", "17", "12", "26"]) assert.ok(!nums.has(n), `지난 실적: ${n}`);
});

test("계획 수치 완료형(결함 4): 계획서 안 지난 실적을 완료형으로 써도 경고 없음, 올해 목표 숫자는 그대로 경고", () => {
  const files = [file({ id: "plan", docType: 3, isEvidence: false, unitId: null, text: PLAN_DUMMY })];
  const ledgers = confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [BIZ_ROW]);
  const card = evCardJson(UNIT_C, ledgers);
  const k = evKnown({ files, ledgers, planSubject: true });
  const past = spec([[part(1, "가", "더미 절"), ["협력기업 간담회 11회·81개사 의견 수렴 완료함", "’25년 계약 83건 달성", "’25년 매출액 886억원 달성"]]]);
  assert.deepEqual(planDoneWarnings(past, card, k), []);
  const now = spec([[part(1, "가", "더미 절"), ["계약 92건 달성", "1:1 구매상담회 16회 운영 완료함"]]]);
  const w = planDoneWarnings(now, card, k);
  assert.equal(w.length, 1);
  assert.match(w[0], /^계획 수치 완료형: 「계약 92건 달성」\(92\) \/ 「1:1 구매상담회 16회 운영 완료함」\(16\) — /);
});

test("원장 목표 완료형(2026-11-24 결정): 모든 지표에서 원장 목표(추진성과 정량 칸·계량지표 목표 칸)에만 있는 숫자를 완료형으로 쓰면 「계획 수치 완료형」 참고 경고 — 목표로 밝히거나 실적 자료에 있으면 없음", () => {
  const data = { ...(BIZ_ROW.data as Record<string, unknown>), kpi: { rows: [{ name: "더미 신규고용", nameRaw: "더미 신규고용", unit: "명", prev: "210명", target: "229명" }] }, outcome: { quantitative: ["∙ 더미 평균 매출액 22억원(2%↑)", "∙ 더미 상담액 200만불"], qualitative: [] } };
  const ledgers = confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [{ ...BIZ_ROW, data }]);
  const card = evCardJson(UNIT_C, ledgers);
  const k = evKnown({ files: [file({ id: "act", text: "실적 집계 상담액 200만불" })], ledgers, planSubject: false });
  assert.equal(UNIT_C.planSubject, false, "계획 평가 지표가 아니어도 봄");
  const good = spec([[part(1, "가", "더미 절"), ["’26년 평균 매출액 22억원을 목표로 설정", "신규고용 목표 229명 대비 추진", "상담액 200만불 달성", "전년 신규고용 210명 달성"]]]);
  assert.deepEqual(ledgerTargetDoneWarnings(good, k), []);
  const bad = spec([[part(1, "가", "더미 절"), ["평균 매출액 22억원 달성", "신규고용 229명으로 증가"]]]);
  const w = ledgerTargetDoneWarnings(bad, k);
  assert.equal(w.length, 1);
  assert.match(w[0], /^계획 수치 완료형: 「평균 매출액 22억원 달성」\(22\) \/ 「신규고용 229명으로 증가」\(229\) — 과제 원장 추진성과/);
  assert.equal(warningLevel(w[0]), "info");
  // 계획 파일 점검은 그대로 planSubject만(원장 목표는 지표 재료 카드 숫자라 계획 파일 점검의 실적 모음에 들어 있음)
  assert.deepEqual(planDoneWarnings(bad, card, k), []);
  assert.deepEqual(ledgerTargetDoneWarnings(bad, { known: "", ledgerTargets: "" }), [], "원장 목표가 없으면 빈 목록");
});

test("원장 계획 칸 완료형(2026-12-09 결정): Plan 칸(조치 및 개선방향)의 숫자를 완료형으로 쓰면 「계획 수치 완료형」, 목표로 쓰면 없음 · 지적 칸 숫자는 목표 근거가 아니라 이 경고 밖", () => {
  const data = { ...(BIZ_ROW.data as Record<string, unknown>), act: { findings: ["∙ 참여기업 30개사에 그침"], selfAssessment: [] }, plan: { lines: ["∙ ’26년 참여기업 50개사로 확대"] } };
  const k = evKnown({ files: [], ledgers: confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [{ ...BIZ_ROW, data }]), planSubject: false });
  const w = ledgerTargetDoneWarnings(spec([[part(1, "가", "더미 절"), ["참여기업 50개사로 확대 완료", "참여기업 30개사 참여 달성"]]]), k);
  assert.equal(w.length, 1);
  assert.match(w[0], /^계획 수치 완료형: 「참여기업 50개사로 확대 완료」\(50\) — 과제 원장 추진성과\(기대성과\)·계량지표 목표·계획\(개선방안\) 칸에만/);
  assert.deepEqual(ledgerTargetDoneWarnings(spec([[part(1, "가", "더미 절"), ["’26년 참여기업 50개사 확대를 목표로 설정"]]]), k), []);
});
