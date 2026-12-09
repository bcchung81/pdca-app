import assert from "node:assert/strict";
import { test } from "node:test";
import { cardOutline } from "../ai/writer.ts";
import { isMgmtCard } from "../cards/mgmt-card.ts";
import { ledgerOutcomeItems } from "../reports/mg-close.ts";
import { mgPdcaSkeleton } from "../reports/mg-pdca.ts";
import { mgCloseRule } from "../reports/mg-outline.ts";
import { cleanLine } from "../reports/section.ts";
import type { BlockOutput } from "../reports/blocks.ts";
import type { Composition } from "../reports/composition.ts";
import { type MgDraftContext, verifyMgDraft } from "../reports/mg-draft.ts";
import type { MgPart } from "../reports/mg-types.ts";
import { BIZ_ROW, MG_ROW, UNIT_C, UNIT_P } from "./fixtures/ev-dummy.ts";
import { EV_TARGET_MARK, confirmedLedgers, evActuals, evCardJson, evContext, evItemPages, evItems, evLedger, evLedgerEvidence, evPrior, evThemeCount, ledgerTag, missingLedgers, readLedgerTag, splitOutcomeTargets, tagLine } from "./unit-card.ts";
import { missingBlocks } from "../reports/mg-fill.ts";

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

test("출처 표지 읽기(readLedgerTag): 사업 방식은 평가내용 번호, 지표 공통·평가 기준 방식·표지 없음은 null — 표지만 걷고 글머리는 지킴", () => {
  assert.deepEqual(readLedgerTag(tagLine("∙ 상담 37회", ledgerTag({ taskNo: "1-가", evalNos: [1, 2] }, "project"))), { evalNos: [1, 2], text: "∙ 상담 37회" });
  assert.deepEqual(readLedgerTag(`${ledgerTag({ taskNo: "6-3", evalNos: [2] }, "project")} 계약 12건`), { evalNos: [2], text: "계약 12건" });
  assert.deepEqual(readLedgerTag(`${ledgerTag({ taskNo: "1-가", evalNos: [0] }, "project")} 만족도 4.6점`), { evalNos: null, text: "만족도 4.6점" });
  assert.deepEqual(readLedgerTag(`${ledgerTag({ taskNo: "1-가", evalNos: [0] }, "criteria")} 만족도 4.6점`), { evalNos: null, text: "만족도 4.6점" });
  assert.deepEqual(readLedgerTag("만족도 4.6점"), { evalNos: null, text: "만족도 4.6점" });
  // 글 정리(cleanLine)를 거친 줄 — 가운뎃점 ･, 빈칸 빠짐(마지막 조각이 과제번호)
  assert.deepEqual(readLedgerTag(cleanLine(`${ledgerTag({ taskNo: "1-가", evalNos: [1, 2] }, "project")} 상담 37회`)), { evalNos: [1, 2], text: "상담 37회" });
  assert.deepEqual(readLedgerTag(cleanLine(`${ledgerTag({ taskNo: "6-3", evalNos: [2] }, "project")} 계약 12건`)), { evalNos: [2], text: "계약 12건" });
  assert.deepEqual(readLedgerTag(cleanLine(`${ledgerTag({ taskNo: "1-가", evalNos: [0] }, "project")} 만족도 4.6점`)), { evalNos: null, text: "만족도 4.6점" });
});

test("추진성과 원장 보강(평가구분 지표 — 2026-11-24 SG-3): 절마다 그 평가내용·지표 공통 줄만, 본문엔 표지를 걷고, 남은 줄이 없으면 채우지 않음(2026-11-25 C2 r3 — 【확인】 자리표시 블록을 끼우지 않고 분량 보강의 빠진 블록 되살리기에 맡김) — 표지 읽기가 없으면(카드 경로) 지금 고르기", () => {
  const t = (no: number, taskNo: string, s: string) => tagLine(`∙ ${s}`, ledgerTag({ taskNo, evalNos: [no] }, "project"));
  const card = {
    id: "SG-9", group: "경영관리0", taskNo: "SG-9", title: "더미 지표", overview: { cells: [] }, feedback: { rows: [] }, findings: { rows: [] }, do: { lines: [], monthly: [] }, kpi: { rows: [] },
    outcome: { quantitative: [], qualitative: [t(1, "1-가", "상담회 37회 운영"), t(2, "2-가", "납품 계약 12건 체결"), t(2, "2-가", "판로 상담 45개사 참여"), t(0, "3-가", "협력기업 만족도 4.6점")] },
  };
  const part = (no: number): MgPart => ({ key: `${no}.1.0`, evalNo: no, evalTitle: `평가내용 ${no}`, themeNo: 1, themeTitle: "대주제", mark: "", title: "", story: "", why: "" });
  const parts = [1, 2, 3, 4].map(part);
  const pb = (label: string, at: string) => ({ kind: "bullets" as const, variant: "", label, purpose: "목적", cells: 1, materials: [], figures: [], at });
  const plan: Composition = { version: 1, message: "", points: [], story: "", storyWhy: "", alternative: "", results: "", materials: [], memo: "", blocks: parts.flatMap((p) => [pb("추진내용", p.key), pb("추진성과", p.key)]), mg: { indicator: "더미 지표", parts } };
  const blk = (s: string): BlockOutput => ({ kind: "bullets", label: "추진내용", title: "", variant: "", text: "", items: [s], cells: [], rows: [], series: [], badge: "", evidence: "", figures: [] });
  const out = { caption: "", parts: parts.map((p) => ({ key: p.key, title: "", blocks: [blk(`평가내용 ${p.evalNo}의 사업을 운영함`)] })) };
  const ctx: MgDraftContext = { unit: "SG-9", indicator: "더미 지표", taskNo: "SG-9", markers: [], prior: [], evals: [1, 2, 3, 4] };
  const closeAt = (v: ReturnType<typeof verifyMgDraft>, key: string) => (v.spec.blocks ?? []).filter((b, i) => v.spec.mg?.at[i] === key && b.label === "추진성과").flatMap((b) => b.items);
  const v = verifyMgDraft(out, card, plan, { ...ctx, ledgerTag: readLedgerTag }, "", "", 2026);
  assert.deepEqual(closeAt(v, "1.1.0"), ["상담회 37회 운영"], "평가내용 1은 그 줄만(평가내용 2 줄 안 씀), 표지 걷음");
  assert.deepEqual(closeAt(v, "2.1.0"), ["납품 계약 12건 체결", "판로 상담 45개사 참여"]);
  assert.deepEqual(closeAt(v, "3.1.0"), ["협력기업 만족도 4.6점"], "지표 공통 줄은 어느 평가내용에도");
  assert.deepEqual(closeAt(v, "4.1.0"), [], "남은 줄이 없으면 지어내지 않고 자리표시도 끼우지 않음");
  assert.ok(!(v.spec.blocks ?? []).some((b) => b.items.some((x) => x.startsWith("【확인: 평가내용"))), "추진성과 자리표시 블록 없음");
  assert.ok(!(v.spec.blocks ?? []).some((b) => b.items.some((x) => x.includes("[평가내용") || x.includes("[지표 공통"))), "본문에 출처 표지가 남지 않음");
  assert.ok(!v.closed.includes("4.1.0"), "채우지 않은 절은 닫힘 목록에 없음 — 분량 보강이 구성안의 추진성과 블록을 빠진 블록으로 되살림");
  assert.ok(missingBlocks(v.spec, plan, v.droppedShapes, v.closed).some((m) => m.at === "4.1.0" && m.label === "추진성과"), "분량 보강의 빠진 블록 목록에 그 절 추진성과가 듦");
  assert.ok(v.warnings.some((w) => /^추진성과 보강: 절 1개\(평가내용 4 · 대주제 1\)는 그 평가내용의 확정 매칭 과제 원장에 성과 줄이 없거나 다른 절에 이미 쓰여 원장 줄로 추진성과를 채우지 않았습니다/.test(w)), v.warnings.join("\n"));
  assert.ok(v.warnings.some((w) => w.startsWith("추진성과 보강: 집필 때 비어 있던 추진성과를 확정 매칭 과제 원장의 성과 줄 4개로 채웠습니다")), "자리표시는 줄 수에 안 셈(지표 말 — 2026-11-24 W2b)");
  assert.equal(v.unknownNumbers.length, 0, v.unknownNumbers.join());
  // 표지 읽기가 없으면 지금 고르기(평가내용을 가리지 않고 원장 순 — 경영관리 카드 줄에는 표지가 없음)
  const old = verifyMgDraft(out, card, plan, ctx, "", "", 2026);
  assert.ok(closeAt(old, "3.1.0").every((x) => x.startsWith("[평가내용 2")), closeAt(old, "3.1.0").join());
  assert.ok(!closeAt(old, "4.1.0").some((x) => x.startsWith("【확인")));
});

test("지표 재료 카드: 두 트랙 원장의 PDCA·성과·실적 줄이 출처 표지와 함께 모이고 경영관리 카드 양식으로 읽힘(엔진 함수가 원장 줄을 찾음)", () => {
  const ls = confirmedLedgers(MATCHES, ROWS);
  const card = evCardJson(UNIT_C, ls);
  assert.ok(isMgmtCard(card));
  assert.equal(card.title, "더미 지표");
  const text = cardOutline(card);
  for (const s of ["[1-가] 상담회 운영 37회", "[1-가] 분기 점검 실시", "[1-가] 더미 지표 건수", "[3-1] 협력사 간담회 운영", "[3-1] 목표(근거 아님) 결제 기간 4.2일 단축", "[1-가] 더미 지적 하나", "[3-1] 개선방안 둘"]) assert.ok(text.includes(s), s);
  assert.ok(!text.includes("지적사항 없음"), "「지적사항 없음」 줄은 뺌");
  assert.ok(!text.includes("더미 평가내용"), "지표정의·평가내용은 카드 글에 넣지 않음(숫자 근거 아님)");
  // 엔진 함수가 원장 줄을 찾음: PDCA 뼈대. 추진성과 정량 칸은 기대성과(목표 표지 줄 — 2026-11-24 결정)라 성과 재료에서 빠짐
  const outs = ledgerOutcomeItems(card, cleanLine).map((x) => x.text);
  assert.ok(!outs.some((x) => x.includes("58억원")));
  assert.ok(!outs.some((x) => x.includes("4.2일")));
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
  assert.deepEqual(a.outcome, [], "추진성과 정량 칸은 기대성과(목표)라 올해 실적 줄이 아님(2026-11-24 결정)");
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

test("원장 숫자 근거 모양(결함 5 → 2026-11-24 결정): 계량지표 목표·예상 칸을 비우고 추진성과 정량 칸 전체를 뺀 사본 + 뺀 글, 원본은 그대로 · 지표 재료 카드는 뺀 값을 「목표(근거 아님)」 표지로 남김", () => {
  const data = { ...(BIZ_ROW.data as Record<string, unknown>), kpi: { rows: [{ name: "더미 지표 건수", nameRaw: "더미 지표 건수", unit: "건", prev: "120", target: "150", expected: "160" }] }, outcome: { quantitative: ["∙ ’26년 성과 공동구매 58억원 달성", "∙ 수출상담액 200만불 달성 예상"], qualitative: ["∙ 정성 성과 줄"] } };
  const before = JSON.stringify(data);
  const e = evLedgerEvidence(data);
  assert.equal(JSON.stringify(data), before, "원본 원장은 바꾸지 않음");
  assert.deepEqual([e.data.kpi.rows[0].prev, e.data.kpi.rows[0].target, e.data.kpi.rows[0].expected], ["120", "", ""]);
  assert.deepEqual(e.data.outcome.quantitative, []);
  assert.deepEqual(e.data.outcome.qualitative, ["∙ 정성 성과 줄"]);
  assert.deepEqual(e.targets, ["∙ 개선 계획 줄", "더미 지표 건수 150 160", "∙ ’26년 성과 공동구매 58억원 달성", "∙ 수출상담액 200만불 달성 예상"]);
  const card = evCardJson(UNIT_C, confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [{ ...BIZ_ROW, data }]));
  const text = cardOutline(card);
  for (const s of ["kpi.rows.0.prev | 120", "[1-가] 더미 지표 건수", "kpi.rows.0.target | 목표(근거 아님) 150", "kpi.rows.0.expected | 예상(근거 아님) 160", "∙ [1-가] 목표(근거 아님) ’26년 성과 공동구매 58억원 달성", "∙ [1-가] 목표(근거 아님) 수출상담액 200만불 달성 예상", "∙ [1-가] 정성 성과 줄"]) assert.ok(text.includes(s), s);
  // 올해 실적 재료는 원장 그대로 — 목표·예상 값은 「목표」·「예상 칸」 표지로만 보임
  const a = evActuals(confirmedLedgers([{ card_id: "card-b1", eval_no: 0, status: "confirmed" }], [{ ...BIZ_ROW, data }]), "2026-11-24", "criteria");
  assert.deepEqual([a.kpi[0].target, a.kpi[0].expected], ["150", "160"]);
});

test("계획·지적 칸(2026-12-09 결정): 주요사업 [Plan] 조치 및 개선방향·경영관리 개선방안은 targets(목표 근거), '25 지적 칸은 quotes(인용 대조), Do·Check·자체평가·월별 실적은 그대로 — 지표 재료 카드 글은 원본 칸 그대로", () => {
  const biz = { ...(BIZ_ROW.data as Record<string, unknown>), act: { findings: ["∙ 참여기업 30개사에 그침"], selfAssessment: ["∙ 자체평가 만족도 81점"] }, plan: { lines: ["∙ ’26년 참여기업 50개사로 확대"] } };
  const b = evLedgerEvidence(biz);
  assert.deepEqual([b.data.plan.lines, b.data.act.findings, b.data.act.selfAssessment, b.data.do.lines, b.data.check.items], [[], [], ["∙ 자체평가 만족도 81점"], ["∙ 상담회 운영 37회"], ["∙ 분기 점검 실시"]]);
  assert.equal(b.targets[0], "∙ ’26년 참여기업 50개사로 확대");
  assert.deepEqual(b.quotes, ["∙ 참여기업 30개사에 그침"]);
  const mg = { ...(MG_ROW.data as Record<string, unknown>), findings: { rows: [{ finding: ["∙ 결제 지연 12건 지적"], plan: [{ table: { rows: [[{ lines: ["점검"] }, { lines: ["월 2회"] }]] } }] }] } };
  const m = evLedgerEvidence(mg);
  assert.deepEqual([m.data.feedback.rows[0], m.data.findings.rows[0]], [{ self: ["∙ 자체평가 둘"], plan: [] }, { finding: [], plan: [] }]);
  assert.deepEqual([m.targets.slice(0, 2), m.quotes], [["∙ 개선방안 둘", "점검 | 월 2회"], ["∙ 결제 지연 12건 지적"]]);
  assert.deepEqual(m.data.do, (MG_ROW.data as { do: unknown }).do, "추진내용·월별 실적은 그대로");
  // 모델이 읽는 지표 재료 카드는 원본 칸 글 그대로(계획·지적 줄 유지)
  const text = cardOutline(evCardJson(UNIT_C, confirmedLedgers(["card-b1", "card-m1"].map((card_id) => ({ card_id, eval_no: 0, status: "confirmed" })), [{ ...BIZ_ROW, data: biz }, { ...MG_ROW, data: mg }])));
  for (const s of ["∙ [1-가] ’26년 참여기업 50개사로 확대", "∙ [1-가] 참여기업 30개사에 그침", "∙ [3-1] 개선방안 둘", "∙ [3-1] 결제 지연 12건 지적", "월 2회"]) assert.ok(text.includes(s), s);
});

test("추진성과 정량 칸 전체 = 기대성과(2026-11-24 결정): 표시 낱말 없는 수치 줄·「A → B」·표도 근거 아님 — 지표 재료 카드엔 표지로 남고 성과 재료·올해 실적 줄에서 빠짐, 정성 칸 기대 수치 줄도 표지로 남음", () => {
  const quantitative = [
    "∙ 더미 평균 매출액 22억원(2%↑)",
    "∙ 더미 신규고용 229명",
    "(전년 대비 8% 늘어남)",
    "∙ 시설 홍보 확대(’25년 3회 → ’26년 6회)",
    { table: { rows: [[{ lines: ["상담액"] }, { lines: ["200만불"] }]] } },
  ];
  const data = { ...(MG_ROW.data as Record<string, unknown>), kpi: { rows: [{ name: "더미 고용", nameRaw: "더미 고용", unit: "명", prev: "210명", target: "229명" }] }, outcome: { quantitative, qualitative: ["∙ 인지도 강화", "∙ 만족도 90점 기대"] } };
  const e = evLedgerEvidence(data);
  assert.deepEqual(e.data.outcome.quantitative, []);
  assert.deepEqual(e.data.outcome.qualitative, ["∙ 인지도 강화"]);
  assert.deepEqual(e.targets, ["∙ 개선방안 둘", "더미 고용 229명", ...quantitative.slice(0, 4), "상담액 | 200만불", "∙ 만족도 90점 기대"]);
  const ledgers = confirmedLedgers([{ card_id: "card-m1", eval_no: 0, status: "confirmed" }], [{ ...MG_ROW, data }]);
  const card = evCardJson(UNIT_C, ledgers);
  const text = cardOutline(card);
  for (const s of ["kpi.rows.0.prev | 210명", "kpi.rows.0.target | 목표(근거 아님) 229명", "∙ [3-1] 목표(근거 아님) 더미 평균 매출액 22억원(2%↑)", "[3-1] 목표(근거 아님) (전년 대비 8% 늘어남)", "∙ [3-1] 목표(근거 아님) 시설 홍보 확대(’25년 3회 → ’26년 6회)", "200만불", "∙ [3-1] 인지도 강화", "∙ [3-1] 목표(근거 아님) 만족도 90점 기대"]) assert.ok(text.includes(s), s);
  assert.ok(EV_TARGET_MARK.includes("목표"), "표지에 「목표」 낱말 — 엔진 계획 줄 거르기(isPlanLine)가 성과 재료에서 뺌");
  const outs = ledgerOutcomeItems(card, cleanLine, Infinity).map((x) => x.text);
  for (const s of ["22억원", "229명", "6회", "90점"]) assert.ok(!outs.some((x) => x.includes(s)), `성과 재료 아님: ${s}`);
  assert.ok(outs.some((x) => x.includes("간담회 참석 86명")), "월별 실적(실적 칸)은 성과 재료");
  // 올해 실적 재료: 정량 칸 줄은 올해 실적(시점 미기재 포함)으로 읽지 않음, 계량지표 목표는 목표 칸 그대로
  const a = evActuals(ledgers, "2026-11-24", "criteria");
  assert.deepEqual(a.outcome, []);
  assert.deepEqual(a.kpi.map((k) => [k.target, k.outcome]), [["229명", undefined]]);
  assert.ok(a.monthly.some((m) => m.line.includes("86명")));
});
