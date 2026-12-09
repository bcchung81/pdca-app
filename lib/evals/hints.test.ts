// 평가구분 지표 도식·틀 후보 신호 재료(lib/evals/hints.ts evHintInput) — 더미 지표·더미 파일(공개 저장소: 실제 지표·문서 글 아님).
import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectionCardText } from "../ai/inspect.ts";
import { HINT_TEXT_MAX } from "../reports/diagram-hints.ts";
import { mgHintOptions } from "../reports/mg-outline.ts";
import { sectionHints } from "../reports/section.ts";
import { mgHintText } from "../reports/story-hints-mg.ts";
import { evAssemble } from "./assemble.ts";
import { BIZ_ROW } from "./fixtures/ev-dummy.ts";
import { evHintInput } from "./hints.ts";
import type { EvFile } from "./known.ts";
import { toUnitView } from "./settings.ts";
import { EV_TARGET_MARK, evLedger } from "./unit-card.ts";

const EVALS = [{ no: 1, title: "더미 평가내용 가", pages: 2, pagesRaw: "2쪽", themes: [], note: "", points: [] }];
const view = (id: string, name: string) => toUnitView({ eval_unit_id: id, pages: 4, guide: "", evals: EVALS, item_notes: {}, meta: {}, sort: null, updated_by: null, updated_at: null, unit: { name } });
const SIBS = [view("SG-91", "가나다 협력 체계 구축"), view("SG-93", "사아자 공정 문화 확산")];
const file = (o: Partial<EvFile> & Pick<EvFile, "id" | "text">): EvFile => ({ name: `${o.id}.pdf`, docType: 1, isEvidence: true, scanned: false, unitId: null, evalNo: 0, ...o });
const build = (unitId: string, files: EvFile[], ledgers = [] as ReturnType<typeof evLedger>[]) =>
  evAssemble({ view: SIBS.find((v) => v.id === unitId)!, kindView: null, findings: { unit: null, kind: null }, files, ledgers, sibs: SIBS, today: "2026-11-27", year: 2026 });
const kinds = (a: ReturnType<typeof build>, input = evHintInput(a)) => sectionHints(input.card, [], input.files, a.lens, a.actuals, 2026, mgHintOptions(a.mg)).map((h) => h.kind);
/** 예전 신호(엔진 첨부 원문 — 공통 파일 먼저·통째) */
const oldKinds = (a: ReturnType<typeof build>) => kinds(a, { card: a.card, files: a.draftFiles });

test("다른 지표 절의 질문 글은 신호에서 빠짐 — 자료 블록과 같은 지표 몫(절 나누기)만 봄", () => {
  const common = file({ id: "c", text: ["# 가나다 협력 체계 구축", "협력 실적 글", "# 사아자 공정 문화 확산", "왜 공정 문화를 넓혀야 하는가?"].join("\n") });
  const [a91, a93] = [build("SG-91", [common]), build("SG-93", [common])];
  assert.ok(oldKinds(a91).includes("qa") && oldKinds(a93).includes("qa"), "예전: 두 지표 모두 공통 파일의 질문 글로 Q&A");
  assert.ok(!kinds(a91).includes("qa"));
  assert.ok(kinds(a93).includes("qa"));
});

test("공통 파일만 질문 글을 가진 두 지표가 지표 파일에 따라 다른 후보 — 지표 파일 먼저, 카드 + 파일 글은 상한(HINT_TEXT_MAX)까지(틀 후보 글도)", () => {
  const common = file({ id: "c", text: "왜 평가단은 이것을 묻는가?\n공통 실적 글" });
  const a91 = build("SG-91", [common, file({ id: "u1", unitId: "SG-91", text: "실적 정리 ".repeat(15_000) })]);
  const a93 = build("SG-93", [common, file({ id: "u3", unitId: "SG-93", text: "장관상 수상 실적" })]);
  assert.ok(oldKinds(a91).includes("qa"), "예전: 공통 파일이 먼저라 긴 지표 파일이 있어도 Q&A");
  assert.ok(!kinds(a91).includes("qa"), "지표 파일이 먼저라 상한 안에 공통 파일이 안 들어옴");
  assert.ok(kinds(a93).includes("qa") && kinds(a93).includes("case"));
  const h = evHintInput(a91);
  assert.deepEqual(h.files.map((f) => f.name), ["u1.pdf"]);
  assert.ok([inspectionCardText(h.card), ...h.files.map((f) => f.text)].join("\n").length <= HINT_TEXT_MAX);
  assert.ok(mgHintText(h.card, h.files).length <= HINT_TEXT_MAX, "틀 후보 신호 글도 같은 상한");
  // 순서: 이 지표 평가내용 파일 → 지표 공통(0) → 평가구분 공통, 숫자 근거 아닌 파일은 뺌
  const a = build("SG-91", [common, file({ id: "z", unitId: "SG-91", text: "지표 공통" }), file({ id: "one", unitId: "SG-91", evalNo: 1, text: "평가내용 하나" }), file({ id: "x", isEvidence: false, docType: 2, text: "지침" })]);
  assert.deepEqual(evHintInput(a).files.map((f) => f.name), ["one.pdf", "z.pdf", "c.pdf"]);
});

test("원장 카드의 목표·기대성과 표지 글은 신호가 아님 — 목표 막대 표 후보가 안 켜짐", () => {
  const row = { ...BIZ_ROW, data: { ...(BIZ_ROW.data as object), kpi: { rows: [{ name: "더미 지표", nameRaw: "더미 지표", unit: "건", prev: "", target: "’25년 10건 → ’26년 20건", expected: "" }] } } };
  const a = build("SG-91", [], [evLedger({ id: row.id, uid: row.uid, taskNo: row.task_no, title: row.title, data: row.data, dataRev: 1, evalNos: [0] })]);
  assert.ok(inspectionCardText(a.card).includes(EV_TARGET_MARK));
  assert.ok(oldKinds(a).includes("table:bars"), "예전: 목표 표지 줄이 막대 표 신호");
  const h = evHintInput(a);
  assert.ok(!inspectionCardText(h.card).includes(EV_TARGET_MARK));
  assert.ok(!kinds(a).includes("table:bars"));
  assert.ok(inspectionCardText(h.card).includes("상담회 운영 37회"), "표지 없는 원장 줄은 그대로");
});
