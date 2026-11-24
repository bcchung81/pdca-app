import assert from "node:assert/strict";
import { test } from "node:test";
import { cardOutline } from "../ai/writer.ts";
import { isMgmtCard } from "../cards/mgmt-card.ts";
import { ledgerOutcomeItems } from "../reports/mg-close.ts";
import { mgPdcaSkeleton } from "../reports/mg-pdca.ts";
import { mgCloseRule } from "../reports/mg-outline.ts";
import { cleanLine } from "../reports/section.ts";
import { BIZ_ROW, MG_ROW, UNIT_C, UNIT_P } from "./fixtures/ev-dummy.ts";
import { confirmedLedgers, evActuals, evCardJson, evContext, evItemPages, evItems, evLedger, evLedgerEvidence, evPrior, evThemeCount, ledgerTag, missingLedgers, splitOutcomeTargets, tagLine } from "./unit-card.ts";

const MATCHES = [
  { card_id: "card-m1", eval_no: 0, status: "confirmed" },
  { card_id: "card-b1", eval_no: 0, status: "confirmed" },
  { card_id: "card-x", eval_no: 0, status: "auto" },
  { card_id: "card-y", eval_no: 0, status: "rejected" },
  { card_id: "card-gone", eval_no: 0, status: "confirmed" },
];
const ROWS = [BIZ_ROW, MG_ROW, { ...BIZ_ROW, id: "card-x", task_no: "9-가" }, { ...BIZ_ROW, id: "card-y", task_no: "9-나" }];

test("확정 매칭만: auto·rejected는 빠지고, rpc가 안 준 확정 과제는 missingLedgers, 순서는 평가내용 → 과제번호", () => {
  const ls = confirmedLedgers(MATCHES, ROWS);
  assert.deepEqual(ls.map((l) => l.id), ["card-b1", "card-m1"]);
  assert.deepEqual(missingLedgers(MATCHES, ROWS), ["card-gone"]);
  const multi = confirmedLedgers([{ card_id: "card-b1", eval_no: 2, status: "confirmed" }, { card_id: "card-b1", eval_no: 1, status: "confirmed" }, { card_id: "card-m1", eval_no: 1, status: "confirmed" }], ROWS);
  assert.deepEqual(multi.map((l) => [l.id, l.evalNos]), [["card-b1", [1, 2]], ["card-m1", [1]]]);
});

test("출처 표지: 평가 기준 방식은 과제번호, 사업 방식은 평가내용·과제번호, 글머리 뒤에 붙음", () => {
  assert.equal(ledgerTag({ taskNo: "1-가", evalNos: [0] }, "criteria"), "[1-가]");
  assert.equal(ledgerTag({ taskNo: "1-가", evalNos: [1, 2] }, "project"), "[평가내용 1·2 · 1-가]");
  assert.equal(ledgerTag({ taskNo: "1-가", evalNos: [0, 2] }, "project"), "[지표 공통 · 1-가]");
  assert.equal(tagLine("∙ 성과 줄", "[1-가]"), "∙ [1-가] 성과 줄");
  assert.equal(tagLine("(이어지는 줄)", "[1-가]"), "[1-가] (이어지는 줄)");
});

test("지표 재료 카드: 두 트랙 원장의 PDCA·성과·실적 줄이 출처 표지와 함께 모이고 경영관리 카드 양식으로 읽힘(엔진 함수가 원장 줄을 찾음)", () => {
  const ls = confirmedLedgers(MATCHES, ROWS);
  const card = evCardJson(UNIT_C, ls);
  assert.ok(isMgmtCard(card));
  assert.equal(card.title, "더미 지표");
  const text = cardOutline(card);
  for (const s of ["[1-가] 상담회 운영 37회", "[1-가] 분기 점검 실시", "[1-가] 더미 지표 건수", "[3-1] 협력사 간담회 운영", "[3-1] 결제 기간 4.2일 단축", "[1-가] 더미 지적 하나", "[3-1] 개선방안 둘"]) assert.ok(text.includes(s), s);
  assert.ok(!text.includes("지적사항 없음"), "「지적사항 없음」 줄은 뺌");
  assert.ok(!text.includes("더미 평가내용"), "지표정의·평가내용은 카드 글에 넣지 않음(숫자 근거 아님)");
  // 엔진 함수가 원장 줄을 찾음: 성과 재료·PDCA 뼈대
  const outs = ledgerOutcomeItems(card, cleanLine).map((x) => x.text);
  assert.ok(outs.some((x) => x.includes("[1-가]") && x.includes("58억원")));
  assert.ok(outs.some((x) => x.includes("[3-1]") && x.includes("4.2일")));
  const sk = mgPdcaSkeleton(card);
  assert.ok(sk.P.some((x) => x.text.includes("[1-가] 더미 지적 하나")));
  assert.ok(sk.C.some((x) => x.text.includes("[1-가] 분기 점검 실시")), "점검 낱말 줄은 C");
  assert.ok(sk.D.some((x) => x.text.includes("[3-1] 간담회 참석 86명")));
  // 확정 아닌 매칭의 원장은 카드에 없음
  assert.ok(!text.includes("9-가"));
});

test("올해 실적: 원장마다 뽑아 출처 표지, 없는 값은 비워 둠(전년·목표로 채우지 않음)", () => {
  const a = evActuals(confirmedLedgers(MATCHES, ROWS), "2026-11-23", "criteria");
  assert.deepEqual(a.kpi.map((k) => k.name), ["[1-가] 더미 지표 건수"]);
  assert.equal(a.kpi[0].outcome, undefined);
  assert.equal(a.kpi[0].expected, "");
  assert.ok(a.monthly.some((m) => m.line.includes("[1-가]") && m.line.includes("412개사")));
  assert.ok(a.monthly.some((m) => m.line.includes("[3-1]") && m.line.includes("86명")));
  assert.ok(a.outcome?.some((x) => x.includes("[1-가]") && x.includes("58억원")));
  assert.deepEqual(evActuals([], "2026-11-23", "criteria"), { today: "2026-11-23", kpi: [], monthly: [], outcome: [] });
});

test("골격: 항목표는 평가내용·착안사항·종류 같음(신설 규칙 없음), 전년 골격은 대주제 제목만·글 없음(닫기 관례 없음), 대주제가 없으면 줄 없음", () => {
  const items = evItems(UNIT_C);
  assert.deepEqual(items.map((i) => [i.no, i.title, i.kind, i.points]), [[1, "더미 평가내용 가", "같음", ["착안 하나", "착안 둘"]], [2, "더미 평가내용 나", "같음", []]]);
  const prior = evPrior(UNIT_C);
  assert.deepEqual(prior.map((s) => [s.evalNo, s.themeNo, s.themeTitle, s.mark, s.text]), [[1, 1, "대주제 하나", "", ""], [1, 2, "대주제 둘", "", ""]]);
  assert.deepEqual(mgCloseRule(prior), { strict: false, majority: false, closed: 0, total: 0 }); // 전년 절 글이 없어 close.none
  assert.equal(evThemeCount(UNIT_C), 2);
  // 사업 방식: 제목에 사업명
  assert.deepEqual(evItems(UNIT_P).map((i) => i.title), ["과제 1 — 더미 사업 하나", "과제 2 — 더미 사업 둘", "과제 3"]);
  assert.deepEqual(evItemPages(UNIT_P).map((x) => [x.no, x.pages]), [[1, 2], [2, 2], [3, 2]]);
});

test("맥락: 쪽 = 설정 쪽수 그대로, 마커 없음, 평가내용 전부, 판형 환산 1이면 pageMm 열쇠 없음", () => {
  const ls = confirmedLedgers(MATCHES, ROWS);
  const ctx = evContext({ unit: UNIT_C, ledgers: ls, format: {} });
  assert.equal(ctx.pages, 4);
  assert.deepEqual(ctx.markers, []);
  assert.deepEqual(ctx.evals, [1, 2]);
  assert.ok(!("pageMm" in ctx));
  assert.match(ctx.cardAsOf ?? "", /^확정 매칭 원장 2건 — 1-가 원장 수정 3회\(마지막 ’26\.10\.1\.\) · 3-1 원장 수정 0회$/);
  const a4 = evContext({ unit: UNIT_C, ledgers: [], format: { volumeScale: 0.5 } });
  assert.equal(a4.pageMm, 128);
  assert.equal(a4.cardAsOf, "확정 매칭 원장 없음");
});

test("원장 모양 맞춤: 다시 세기 재료(teamName·evalNo 하나)와 확정 매칭(team·evalNos)이 같은 EvLedger", () => {
  const [made] = confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], ROWS);
  const again = evLedger({ id: "card-b1", uid: BIZ_ROW.uid, taskNo: "1-가", title: BIZ_ROW.title, teamName: "가나기획팀", data: BIZ_ROW.data, dataRev: 3, updatedAt: "2026-10-01T09:00:00Z", evalNo: 0 });
  assert.deepEqual(again, made);
  assert.deepEqual(evLedger(made), made);
});

test("추진성과 칸 기대 수치 줄(결함 5): 목표·계획·예상·예정·기대 표시가 든 수치 줄은 빼고, 「A → B」 중 표시 없는 조각은 남김 — 머리 줄을 빼면 이어지는 줄도", () => {
  const s = splitOutcomeTargets([
    "∙ ’26년 성과 공동구매 58억원 달성",
    "∙ 수출상담액 200만불 달성 예상",
    "(전년 대비 크게 늘어날 전망)",
    "∙ 홍보 확대(’25년 3회 → ’26년 6회 목표)",
    "∙ (’26년 목표 2.2일 → ’26년 성과 2.0일)",
    "∙ 기관 목표 달성을 위한 협업 체계",
    { table: { rows: [] } },
  ]);
  assert.deepEqual(s.actual, ["∙ ’26년 성과 공동구매 58억원 달성", "∙ 홍보 확대(’25년 3회", "∙ ’26년 성과 2.0일", "∙ 기관 목표 달성을 위한 협업 체계", { table: { rows: [] } }]);
  assert.deepEqual(s.target, ["∙ 수출상담액 200만불 달성 예상", "(전년 대비 크게 늘어날 전망)", "∙ 홍보 확대(’25년 3회 → ’26년 6회 목표)", "∙ (’26년 목표 2.2일 → ’26년 성과 2.0일)"]);
  assert.deepEqual(splitOutcomeTargets(undefined), { actual: [], target: [] });
});

test("원장 숫자 근거 모양(결함 5): 계량지표 목표·예상 칸을 비우고 추진성과 기대 수치 줄을 뺀 사본 + 뺀 글, 원본은 그대로 · 지표 재료 카드도 같은 모양(전년 실적·실적 줄은 남음)", () => {
  const data = { ...(BIZ_ROW.data as Record<string, unknown>), kpi: { rows: [{ name: "더미 지표 건수", nameRaw: "더미 지표 건수", unit: "건", prev: "120", target: "150", expected: "160" }] }, outcome: { quantitative: ["∙ ’26년 성과 공동구매 58억원 달성", "∙ 수출상담액 200만불 달성 예상"], qualitative: ["∙ 정성 성과 줄"] } };
  const before = JSON.stringify(data);
  const e = evLedgerEvidence(data);
  assert.equal(JSON.stringify(data), before, "원본 원장은 바꾸지 않음");
  assert.deepEqual([e.data.kpi.rows[0].prev, e.data.kpi.rows[0].target, e.data.kpi.rows[0].expected], ["120", "", ""]);
  assert.deepEqual(e.data.outcome.quantitative, ["∙ ’26년 성과 공동구매 58억원 달성"]);
  assert.deepEqual(e.targets, ["더미 지표 건수 150 160", "∙ 수출상담액 200만불 달성 예상"]);
  const card = evCardJson(UNIT_C, confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [{ ...BIZ_ROW, data }]));
  const text = cardOutline(card);
  for (const s of ["120", "58억원", "[1-가] 더미 지표 건수"]) assert.ok(text.includes(s), s);
  for (const s of ["150", "160", "200만불"]) assert.ok(!text.includes(s), s);
  // 올해 실적 재료는 원장 그대로 — 목표·예상 값은 「목표」·「예상 칸」 표지로만 보임
  const a = evActuals(confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [{ ...BIZ_ROW, data }]), "2026-11-24", "criteria");
  assert.deepEqual([a.kpi[0].target, a.kpi[0].expected], ["150", "160"]);
});
