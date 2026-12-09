import assert from "node:assert/strict";
import { test } from "node:test";
import { knownNumbers } from "../reports/section.ts";
import { headOnly, recheckMgSection } from "../reports/mg-draft.ts";
import type { UnitKnownBuild } from "../reports/draft-recount-queries.ts";
import { BIZ_ROW, UNIT_C, file } from "./fixtures/ev-dummy.ts";
import { EV_PRIOR_DOC_TYPES, evBuild, evBuildWithout, evEngineKnown, evKnown, evNumberEvidence, evPlanTarget, evYearSources } from "./known.ts";
import { confirmedLedgers, evCardJson } from "./unit-card.ts";

const FILES = [
  file({ id: "f-act", text: "실적 집계 1,234건" }),
  file({ id: "f-guide", docType: 2, isEvidence: false, text: "지침 배점 15점" }),
  file({ id: "f-plan", docType: 3, isEvidence: false, unitId: null, text: "추진계획 목표 777억원" }),
  file({ id: "f-off", docType: 1, isEvidence: false, text: "근거 끈 실적 555건" }),
  file({ id: "f-scan", docType: 4, isEvidence: true, scanned: true, text: "[그림 설명] 스캔 909건" }),
  file({ id: "f-review", docType: 5, isEvidence: false, text: "평가의견 점수 88.5점" }),
];
const LEDGERS = confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [BIZ_ROW]);
const nums = (t: string) => knownNumbers({}, t);

test("숫자 근거: 근거 파일 + 확정 원장 글만 known, 근거 아닌 파일·평가 관점은 quoteOnly", () => {
  const lens = [{ group: "critiques" as const, key: "k", title: "의견", where: "", text: "의견 속 수치 66건" }];
  const k = evKnown({ files: FILES, ledgers: LEDGERS, lens, planSubject: false });
  const known = nums(k.known);
  for (const n of ["1234", "412"]) assert.ok(known.has(n), n);
  // 추진성과 정량 칸(58억원)·계량지표 목표 칸(150)은 칸 전체가 기대성과(목표 — 2026-11-24 사용자 결정): 실적 근거 아님, 원장 목표 근거
  for (const n of ["15", "777", "555", "909", "88.5", "66", "58", "150"]) assert.ok(!known.has(n), n);
  for (const n of ["58", "150"]) assert.ok(nums(k.ledgerTargets).has(n), `원장 목표 근거: ${n}`);
  for (const s of ["지침 배점", "추진계획 목표", "근거 끈 실적", "스캔 909", "평가의견 점수", "의견 속 수치"]) assert.ok(k.quoteOnly.includes(s), s);
  assert.equal(k.planKnown, "", "planSubject가 꺼지면 목표 근거가 빔");
  assert.equal(evEngineKnown(k), k.known);
  assert.equal(evNumberEvidence(FILES[4]), false, "스캔본은 근거 아님");
});

test("계획 평가 지표(planSubject): 계획 파일 글만 planKnown(근거 known에는 없음), 엔진 대조 글에는 둘 다", () => {
  const k = evKnown({ files: FILES, ledgers: LEDGERS, planSubject: true });
  assert.ok(nums(k.planKnown).has("777"));
  assert.ok(!nums(k.known).has("777"));
  assert.ok(!k.quoteOnly.includes("추진계획"));
  assert.ok(nums(evEngineKnown(k)).has("777") && nums(evEngineKnown(k)).has("1234"));
  assert.equal(evPlanTarget({ docType: 3, scanned: true, text: "x" }, true), false);
  assert.equal(evPlanTarget({ docType: 3, scanned: false, text: "x" }, false), false);
});

test("같은 입력이면 같은 값 · 만들 때 = 다시 셀 때(evBuild가 다시 세기 재료 모양을 그대로 받음)", () => {
  assert.deepEqual(evKnown({ files: FILES, ledgers: LEDGERS, planSubject: true }), evKnown({ files: FILES, ledgers: LEDGERS, planSubject: true }));
  const build: UnitKnownBuild = evBuild; // 창 D 다시 세기의 build 자리에 그대로 들어감(타입 검사)
  const unit = { ...UNIT_C, sort: 0, officialNo: null, type: "", pagesAssigned: 4, pagesBasis: "", guide: null, definition: "", method: "", scoreRaw: "", editedByScreen: false, updatedAt: null };
  const recount = build({
    unitId: UNIT_C.id,
    evalKind: "동반성장",
    year: 2026,
    unit,
    kind: null,
    files: FILES,
    ledgers: [{ id: "card-b1", uid: BIZ_ROW.uid, taskNo: "1-가", title: BIZ_ROW.title, teamName: "가나기획팀", evalUnitId: "BZ-1", data: BIZ_ROW.data, dataRev: 3, savedRev: 3, evalNo: 0 }],
  });
  const made = evBuild({ unit: UNIT_C, files: FILES, ledgers: LEDGERS });
  assert.equal(recount.known, made.known);
  assert.deepEqual(recount.card, made.card);
  assert.throws(() => evBuild({ unit: null, files: [], ledgers: [] }));
});

test("원장 목표·기대 칸(결함 5 → 2026-11-24 결정): 계량지표 목표·예상 칸·추진성과 정량 칸 전체의 숫자는 실적 근거 아님(원장 목표 근거·인용 대조), 엔진 대조에는 카드 표지 줄로 들어감, 실적 칸은 근거 — 만들 때 = 다시 셀 때", () => {
  const data = { ...(BIZ_ROW.data as Record<string, unknown>), kpi: { rows: [{ name: "더미 상담액", nameRaw: "더미 상담액", unit: "만불", prev: "10만불", target: "200만불", expected: "190만불" }] }, outcome: { quantitative: ["∙ ’26년 성과 공동구매 58억원 달성", "∙ 홍보 확대(’25년 13회 → ’26년 16회 목표)"], qualitative: [] } };
  const row = { ...BIZ_ROW, data };
  const ledgers = confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [row]);
  const k = evKnown({ files: [], ledgers, planSubject: false });
  const engine = knownNumbers(evCardJson(UNIT_C, ledgers), evEngineKnown(k)); // 엔진 숫자 대조와 같은 모음(카드 숫자 + 근거 글)
  // 숫자 대조 열쇠는 단위를 뗀 숫자(numberTokens — 한 자리 수는 원래 대조하지 않음)
  for (const n of ["10", "412"]) assert.ok(nums(k.known).has(n), `실적 근거: ${n}`);
  for (const n of ["200", "190", "58", "13", "16"]) assert.ok(!nums(k.known).has(n) && nums(k.ledgerTargets).has(n), `목표 근거(실적 아님): ${n}`);
  // 목표 자리에 쓴 목표값은 「없는 숫자」가 아님 — 지표 재료 카드의 「목표(근거 아님)」 표지 줄이 카드 숫자
  for (const n of ["10", "58", "13", "412", "200", "190", "16"]) assert.ok(engine.has(n), n);
  for (const s of ["더미 상담액 200만불 190만불", "’26년 16회 목표"]) assert.ok(k.quoteOnly.includes(s), s);
  const made = evBuild({ unit: UNIT_C, files: [], ledgers });
  const again = evBuild({ unit: UNIT_C, files: [], ledgers: [{ id: "card-b1", uid: row.uid, taskNo: "1-가", title: row.title, teamName: "가나기획팀", data, dataRev: 3, evalNo: 0 }] });
  assert.equal(again.known, made.known);
  assert.deepEqual(again.card, made.card);
  assert.ok(knownNumbers(made.card, made.known).has("200"));
});

test("원장 계획·지적 칸(2026-12-09 결정): Plan 칸 숫자는 known에 없고 ledgerTargets에, '25 지적 칸 숫자는 known·ledgerTargets에 없고 인용 대조(quoteOnly)에, Do 칸 숫자는 그대로 known — 만들 때 = 다시 셀 때", () => {
  const data = { ...(BIZ_ROW.data as Record<string, unknown>), act: { findings: ["∙ 참여기업 30개사에 그침"], selfAssessment: [] }, plan: { lines: ["∙ ’26년 참여기업 50개사로 확대"] } };
  const ledgers = confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [{ ...BIZ_ROW, data }]);
  const k = evKnown({ files: [], ledgers, planSubject: false });
  assert.ok(!nums(k.known).has("50") && nums(k.ledgerTargets).has("50"), "Plan 칸 → 목표 근거");
  assert.ok(!nums(k.known).has("30") && !nums(k.ledgerTargets).has("30") && k.quoteOnly.includes("참여기업 30개사에 그침"), "지적 칸 → 인용 대조만");
  assert.ok(nums(k.known).has("37") && nums(k.known).has("412"), "Do·월별 실적은 그대로 실적 근거");
  const made = evBuild({ unit: UNIT_C, files: [], ledgers });
  assert.equal(made.known, evEngineKnown(k));
  assert.deepEqual(evBuild({ unit: UNIT_C, files: [], ledgers: [{ ...BIZ_ROW, taskNo: "1-가", teamName: "가나기획팀", data, dataRev: 3, evalNo: 0 }] }), made, "다시 세기 재료 모양으로도 같은 값");
});

test("목표 자리에 쓴 원장 목표값은 없는 숫자 아님(2026-11-24 결정) · 원장에 없는 숫자는 그대로 없는 숫자 · 만들 때 = 다시 셀 때", () => {
  const data = { ...(BIZ_ROW.data as Record<string, unknown>), kpi: { rows: [{ name: "더미 매출", nameRaw: "더미 매출", unit: "억원", prev: "1.21억원", target: "1.59억원" }] }, outcome: { quantitative: ["∙ 더미 참여기업 29개사"], qualitative: [] } };
  const row = { ...BIZ_ROW, data };
  const spec = headOnly([{ key: "1.1.가", evalNo: 1, evalTitle: "", themeNo: 1, themeTitle: "대주제", mark: "가", title: "더미 절", story: "", why: "" }]);
  spec.blocks = [{ kind: "bullets", label: "", title: "", variant: "", text: "", items: ["’26년 목표 1.59억원·참여기업 29개사", "새 수치 777억원"], cells: [], rows: [], series: [], badge: "" }];
  spec.mg!.at = ["1.1.가"];
  const made = evBuild({ unit: UNIT_C, files: [], ledgers: confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [row]) });
  const again = evBuild({ unit: UNIT_C, files: [], ledgers: [{ id: "card-b1", uid: row.uid, taskNo: "1-가", title: row.title, teamName: "가나기획팀", data, dataRev: 3, evalNo: 0 }] });
  const unknown = recheckMgSection(spec, made.card, made.known).unknownNumbers;
  assert.deepEqual(unknown, ["777"]);
  assert.deepEqual(recheckMgSection(spec, again.card, again.known).unknownNumbers, unknown);
});

test("다시 세기 조립(evBuildWithout): 「AI에 보내지 않음」으로 바꾼 파일의 숫자는 근거에서 빠지고, 켠 파일이 없으면 evBuild와 같음, 그 칸을 못 읽으면 던짐(막힘)", () => {
  const x = { unit: UNIT_C, files: FILES, ledgers: LEDGERS };
  assert.deepEqual(evBuildWithout(new Set())(x), evBuild(x));
  const cut = evBuildWithout(new Set(["f-act"]))(x);
  assert.ok(!nums(cut.known).has("1234") && nums(cut.known).has("412"));
  assert.deepEqual(cut, evBuild({ ...x, files: FILES.filter((f) => f.id !== "f-act") }));
  // 계획 평가 지표의 목표 근거(planKnown)도 빠짐
  const plan = { ...x, unit: { ...UNIT_C, planSubject: true } };
  assert.ok(nums(evBuildWithout(new Set())(plan).known).has("777"));
  assert.ok(!nums(evBuildWithout(new Set(["f-plan"]))(plan).known).has("777"));
  assert.throws(() => evBuildWithout(null)(x), /AI에 보내지 않음/);
});

test("숫자 시점 출처(evYearSources — 제목 수치 시점 경고, 2026-11-24): ④ 전년 보고서·⑤ 전년 평가 결과·⑥ 실사 질의응답은 근거 칸과 관계없이 전년, 나머지 파일·원장 글 전부는 그 밖", () => {
  assert.deepEqual(EV_PRIOR_DOC_TYPES, [4, 5, 6]);
  const f = (docType: number, text: string, isEvidence = true) => ({ id: `f${docType}`, name: "더미", text, docType, isEvidence, scanned: false, unitId: null });
  const s = evYearSources({ files: [f(1, "실적 11"), f(2, "지침 22", false), f(3, "계획 33", false), f(4, "전년 44"), f(5, "평가 55", false), f(6, "실사 66", false), f(7, "타 기관 77", false)], ledgers: [{ data: { title: "원장 88" } }] });
  for (const t of ["전년 44", "평가 55", "실사 66"]) assert.ok(s.prior.includes(t), t);
  for (const t of ["실적 11", "지침 22", "계획 33", "타 기관 77", "원장 88"]) assert.ok(s.other.includes(t) && !s.prior.includes(t), t);
});
