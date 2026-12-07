import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadKordocChunks } from "../knowledge/source.ts";
import { type DbEvalState, type EvalLoad, EvalLoadSchema, type LoadPlan, REPLY_CARD_BASIS, checkLoad, criteriaOf, emitActuals, mergeOverrides, planLoad, spreadProjectPoints, withoutFindings } from "./load.ts";
import { replyToLoad } from "./reply-xlsx.ts";

const FIXTURE = loadKordocChunks(JSON.parse(readFileSync(new URL("./fixtures/reply-dummy.chunks.json", import.meta.url), "utf8")));
/** 더미 회신(동반성장만) → 적재 JSON */
const base = (): EvalLoad => EvalLoadSchema.parse(replyToLoad(FIXTURE, { kind: "동반성장" }).json);
const emptyDb = (activeCards: string[] = ["경영관리7/7-1"]): DbEvalState => ({ units: [], kindSettings: [], unitSettings: [], unitCards: [], activeCards });

/** 계획을 DB 상태에 반영(시험용 — 스크립트의 upsert·insert와 같은 열쇠) */
function apply(db: DbEvalState, plan: LoadPlan): DbEvalState {
  const up = <T>(rows: T[], next: T[], key: (r: T) => string) => {
    const m = new Map(rows.map((r) => [key(r), r]));
    for (const r of next) m.set(key(r), r);
    return [...m.values()];
  };
  return {
    units: up(db.units, plan.units, (r) => r.id),
    kindSettings: up(db.kindSettings, plan.kindSettings, (r) => `${r.kind}|${r.year}`),
    unitSettings: up(db.unitSettings, plan.unitSettings, (r) => `${r.eval_unit_id}|${r.year}`),
    unitCards: [...db.unitCards, ...plan.unitCards],
    activeCards: db.activeCards,
  };
}

test("checkLoad: 더미 회신은 문제 없음 · 연도·id·평가내용 번호·쪽 합이 틀리면 오류", () => {
  const j = base();
  assert.deepEqual(checkLoad(j), []);
  assert.match(checkLoad({ ...j, year: 2025 })[0].message, /EVAL_YEAR/);
  const badId = { ...j, units: j.units.map((u, i) => (i === 0 ? { ...u, id: "SG-9" } : u)) };
  assert.ok(checkLoad(badId).some((x) => x.level === "error" && /평가구분·순번/.test(x.message)));
  const gap = { ...j, units: j.units.map((u) => (u.id === "SG-4" ? { ...u, evals: [u.evals[0], { ...u.evals[1], no: 3 }] } : u)) };
  assert.ok(checkLoad(gap).some((x) => x.where === "SG-4" && /이어지지 않습니다/.test(x.message)));
  const noPages = { ...j, units: j.units.map((u) => (u.id === "SG-4" ? { ...u, evals: [u.evals[0], { ...u.evals[1], pages: null }] } : u)) };
  assert.deepEqual(checkLoad(noPages).map((x) => x.level), ["warn"]);
  const dup = { ...j, units: [...j.units, j.units[0]] };
  assert.ok(checkLoad(dup).some((x) => /id가 겹칩니다/.test(x.message)));
});

test("덮어쓰기: itemMode·planSubject·pageFormat(칸 단위로 얹음), 입력은 그대로", () => {
  const j = base();
  const before = JSON.stringify(j);
  const m = mergeOverrides(j, {
    kinds: { 동반성장: { pageFormat: { margins: { top: 15, bottom: 15, left: 20, right: 20 }, body: { pt: 15, lineSpacingPct: 160 }, source: "더미 작성지침" } } },
    units: { "SG-2": { itemMode: "project" }, "SG-1": { planSubject: true } },
  });
  assert.equal(JSON.stringify(j), before);
  const pf = m.kinds[0].pageFormat;
  assert.deepEqual(pf.paper, { name: "A4", widthMm: 210, heightMm: 297 }, "회신에서 읽은 용지는 남음");
  assert.equal(pf.body?.pt, 15);
  assert.deepEqual(m.units.map((u) => [u.id, u.itemMode, u.planSubject]), [["SG-1", "criteria", true], ["SG-2", "project", false], ["SG-4", "criteria", false]]);
  EvalLoadSchema.parse(m);
  assert.deepEqual(mergeOverrides(j, {}), j);
});

test("덮어쓰기: 모르는 열쇠·없는 평가구분·없는(건너뛴) 지표는 던짐", () => {
  const j = base();
  assert.throws(() => mergeOverrides(j, { units: { "SG-1": { pages: 3 } } }));
  assert.throws(() => mergeOverrides(j, { kinds: { 동반성장: { guide: "x" } } }));
  assert.throws(() => mergeOverrides(j, { notes: {} }));
  assert.throws(() => mergeOverrides(j, { kinds: { 기관장평가: { pageFormat: {} } } }), /평가구분 「기관장평가」/);
  assert.throws(() => mergeOverrides(j, { units: { "SG-3": { planSubject: true } } }), /SG-3/);
  assert.throws(() => mergeOverrides(j, { kinds: { 동반성장: { pageFormat: { paper: { name: "A4" } } } } }));
});

test("사업 방식 착안사항: ◇ 한 줄 + 평가내용 여럿 + itemMode project면 덮어쓰기 뒤에 평가내용마다 넣음, 그 밖은 그대로", () => {
  const j = base();
  // SG-2(평가내용 2개, 착안사항 비어 있음)를 ◇ 한 줄 지표로 바꿈
  const one = { ...j, units: j.units.map((u) => (u.id === "SG-2" ? { ...u, definition: "◇ 더미 공통 기준 (5점)\n- 더미 세부" } : u)) };
  assert.deepEqual(criteriaOf(one.units.find((u) => u.id === "SG-2")!.definition), ["더미 공통 기준 (5점)"]);
  const before = JSON.stringify(one);
  // 덮어쓰기 전(criteria)에는 나누지 않음
  assert.deepEqual(spreadProjectPoints(one), { json: one, spread: [] });
  const merged = mergeOverrides(one, { units: { "SG-2": { itemMode: "project" } } });
  const { json, spread } = spreadProjectPoints(merged);
  assert.deepEqual(spread, ["SG-2"]);
  assert.deepEqual(json.units.find((u) => u.id === "SG-2")!.evals.map((e) => e.points), [["더미 공통 기준 (5점)"], ["더미 공통 기준 (5점)"]]);
  assert.equal(JSON.stringify(one), before, "입력은 그대로");
  EvalLoadSchema.parse(json);
  // 다른 지표는 그대로
  assert.deepEqual(json.units.filter((u) => u.id !== "SG-2"), merged.units.filter((u) => u.id !== "SG-2"));
  // ◇가 두 줄이거나 착안사항이 이미 있으면 그대로
  const two = mergeOverrides({ ...one, units: one.units.map((u) => (u.id === "SG-2" ? { ...u, definition: "◇ 가\n◇ 나\n◇ 다" } : u)) }, { units: { "SG-2": { itemMode: "project" } } });
  assert.deepEqual(spreadProjectPoints(two).spread, []);
  const filled = { ...merged, units: merged.units.map((u) => (u.id === "SG-2" ? { ...u, evals: u.evals.map((e, i) => ({ ...e, points: i === 0 ? ["사람이 적은 것"] : [] })) } : u)) };
  assert.deepEqual(spreadProjectPoints(filled).spread, []);
});

test("--no-findings: 지표 설정 findings·평가구분 meta.findings가 빈 배열, 기본은 실음", () => {
  const j = base();
  assert.ok(j.findings.length > 0);
  const plan = planLoad(withoutFindings(j), emptyDb());
  assert.ok(plan.unitSettings.every((r) => Array.isArray(r.findings) && r.findings.length === 0));
  assert.deepEqual((plan.kindSettings[0].meta as { findings: unknown[] }).findings, []);
  // 이미 실린 평가의견도 빈 배열로 바뀜(바뀜으로 보고)
  const loaded = apply(emptyDb(), planLoad(j, emptyDb()));
  const again = planLoad(withoutFindings(j), loaded);
  assert.ok(again.lines.some((l) => /findings/.test(l)));
  assert.equal(withoutFindings(j).units, j.units);
});

test("적재 계획: 빈 DB → 지표·설정 새로, 참고 과제는 활성 카드만 후보(auto)·없는 카드는 빼고 보고", () => {
  const plan = planLoad(base(), emptyDb());
  assert.deepEqual(plan.units.map((u) => [u.id, u.track, u.sort, u.card_group]), [["SG-1", "동반성장", 1, null], ["SG-2", "동반성장", 2, null], ["SG-4", "동반성장", 4, null]]);
  assert.deepEqual(plan.kindSettings.map((k) => k.kind), ["동반성장"]);
  assert.deepEqual(plan.unitSettings.map((r) => [r.eval_unit_id, r.pages, r.active, r.item_notes]), [["SG-1", 3.5, true, {}], ["SG-2", 3.5, true, {}], ["SG-4", 1.5, true, {}]]);
  assert.deepEqual(plan.unitCards, [{ eval_unit_id: "SG-1", year: 2026, card_id: "경영관리7/7-1", eval_no: 0, status: "auto", method: "human", basis: REPLY_CARD_BASIS, rank: 1 }]);
  assert.deepEqual(plan.droppedCards, [{ unit: "SG-1", card: "주요사업9/9-9" }]);
  assert.ok(plan.lines.some((l) => l.includes("주요사업9/9-9") && l.includes("뺌")));
  // 지표 설정에 평가의견(지표 줄)·평가구분 설정에 공통 평가의견
  assert.equal(plan.unitSettings[0].findings.length, 2);
  assert.equal(plan.kindSettings[0].meta.findings.length, 1);
  assert.deepEqual(plan.kindSettings[0].page_format, { paper: { name: "A4", widthMm: 210, heightMm: 297 } });
  assert.deepEqual(plan.deactivate, []);
});

test("적재 계획: 화면에서 고친 pages·guide·item_notes는 지킴, --force면 pages·guide만 파일 값", () => {
  const first = apply(emptyDb(), planLoad(base(), emptyDb()));
  const edited: DbEvalState = {
    ...first,
    unitSettings: first.unitSettings.map((r) => (r.eval_unit_id === "SG-1" ? { ...r, pages: 5, guide: "화면 지침", item_notes: { 1: { title: "더미 사업명" } } } : r)),
    kindSettings: first.kindSettings.map((k) => ({ ...k, guide: "화면 공통 지침" })),
  };
  const keep = planLoad(base(), edited);
  assert.deepEqual(keep.unitSettings, [], "화면 값만 다르면 쓸 행이 없음");
  assert.deepEqual(keep.kindSettings, []);
  assert.deepEqual(keep.kept, [{ id: "동반성장", field: "guide" }, { id: "SG-1", field: "pages" }, { id: "SG-1", field: "guide" }]);
  assert.ok(keep.lines.some((l) => l.includes("SG-1 pages") && l.includes("--force")));

  const forced = planLoad(base(), edited, { force: true });
  const sg1 = forced.unitSettings.find((r) => r.eval_unit_id === "SG-1")!;
  assert.deepEqual([sg1.pages, sg1.guide, sg1.item_notes], [3.5, "강조할 내용: 더미 강조 하나\n꼭 넣을 내용: 더미 꼭 넣을 것", { 1: { title: "더미 사업명" } }]);
  assert.equal(forced.kindSettings[0].guide, "평가 관점: 더미 관점\n강조할 내용: 더미 강조");
  assert.deepEqual(forced.kept, []);
});

test("적재 계획: 자료에서 빠진 지표는 지우지 않고 active = false(같은 평가구분만)", () => {
  const first = apply(emptyDb(), planLoad(base(), emptyDb()));
  const sg9 = { ...first.unitSettings[0], eval_unit_id: "SG-9", sort: 9 };
  const ce1 = { ...first.unitSettings[0], eval_unit_id: "CE-1", sort: 1 };
  const off = { ...first.unitSettings[0], eval_unit_id: "SG-10", active: false };
  const plan = planLoad(base(), { ...first, unitSettings: [...first.unitSettings, sg9, ce1, off] });
  assert.deepEqual(plan.deactivate, ["SG-9"]);
  assert.deepEqual(plan.unitSettings.map((r) => [r.eval_unit_id, r.active]), [["SG-9", false]]);
  assert.deepEqual(plan.unitSettings[0].pages, sg9.pages, "끄는 행은 다른 칸을 그대로 실음");
  assert.ok(plan.lines.some((l) => l.startsWith("지표 SG-9 끔")));
});

test("적재 계획: 이미 있는 매칭 행(확정·제외 포함)은 다시 넣지 않음", () => {
  const db: DbEvalState = { ...emptyDb(), unitCards: [{ eval_unit_id: "SG-1", year: 2026, card_id: "경영관리7/7-1", eval_no: 0 }] };
  assert.deepEqual(planLoad(base(), db).unitCards, []);
  // 평가내용 슬롯(eval_no ≠ 0)에만 있는 행은 지표 전체(0) 후보와 다른 행
  const slot: DbEvalState = { ...emptyDb(), unitCards: [{ eval_unit_id: "SG-1", year: 2026, card_id: "경영관리7/7-1", eval_no: 2 }] };
  assert.equal(planLoad(base(), slot).unitCards.length, 1);
});

test("적재 계획: 두 번 세워도 같고, 계획대로 쓴 뒤 다시 세우면 빈 계획", () => {
  const j = base();
  const db = emptyDb();
  const a = planLoad(j, db);
  assert.deepEqual(planLoad(j, db), a);
  const after = apply(db, a);
  const again = planLoad(j, after);
  assert.deepEqual([again.units, again.kindSettings, again.unitSettings, again.unitCards, again.deactivate, again.kept], [[], [], [], [], [], []]);
  // 지킨 값만 있는 줄 말고는 차이 줄도 없음(빠진 카드 보고는 늘 나옴)
  assert.deepEqual(again.lines.filter((l) => !l.includes("뺌")), []);
});

test("적재 계획: 파일 값이 바뀌면 그 칸만 바뀜으로 보고", () => {
  const j = base();
  const after = apply(emptyDb(), planLoad(j, emptyDb()));
  const renamed = { ...j, units: j.units.map((u) => (u.id === "SG-2" ? { ...u, name: "더미 지표 나(새 이름)", evals: u.evals.map((e) => ({ ...e, note: "새 비고" })) } : u)) };
  const plan = planLoad(renamed, after);
  assert.deepEqual(plan.units.map((u) => u.id), ["SG-2"]);
  assert.deepEqual(plan.unitSettings.map((r) => r.eval_unit_id), ["SG-2"]);
  assert.ok(plan.lines.includes("지표 SG-2 바뀜: name"));
  assert.ok(plan.lines.includes("지표 SG-2 설정 바뀜: evals"));
});

test("적재 계획: 화면에서 고친 평가내용 대주제·착안사항·쪽, 평가구분 판형·원문 칸은 지키고 「화면 수정이라 건너뜀」 줄, --force면 파일 값 · 비어 있던 칸·파일만 바뀐 칸은 파일 값", () => {
  const j = base();
  const first = apply(emptyDb(), planLoad(j, emptyDb()));
  const sg2 = first.unitSettings.find((r) => r.eval_unit_id === "SG-2")!;
  const items = sg2.evals as Array<Record<string, unknown>>;
  const editedEvals = items.map((e, i) => (i === 0 ? { ...e, themes: ["화면 대주제 가", "화면 대주제 나"], points: ["화면 착안"], pages: 1 } : e));
  const kind = first.kindSettings[0];
  const meta = kind.meta as Record<string, unknown>;
  const edited: DbEvalState = {
    ...first,
    unitSettings: first.unitSettings.map((r) => (r.eval_unit_id === "SG-2" ? { ...r, evals: editedEvals } : r)),
    kindSettings: [{ ...kind, page_format: { paper: { name: "A4", widthMm: 210, heightMm: 297 }, body: { pt: 13 } }, meta: { ...meta, draftDue: { raw: "화면 기한", date: "2026-12-18" } } }],
  };
  const keep = planLoad(j, edited);
  assert.deepEqual(keep.unitSettings, [], "화면 값만 다르면 쓸 행이 없음");
  assert.deepEqual(keep.kindSettings, []);
  assert.deepEqual(keep.kept, [
    { id: "동반성장", field: "page_format" },
    { id: "동반성장", field: "meta.draftDue" },
    { id: "SG-2", field: "evals.1.themes" },
    { id: "SG-2", field: "evals.1.points" },
    { id: "SG-2", field: "evals.1.pages" },
  ]);
  assert.ok(keep.lines.includes("SG-2 evals.1.themes: 화면 수정이라 건너뜀(DB 값을 지킴 — 파일 값과 다름, 덮으려면 --force)"));
  assert.ok(keep.lines.some((l) => l.startsWith("동반성장 meta.draftDue: 화면 수정이라 건너뜀")));

  // 파일에서 화면이 안 고치는 칸(제목·비고·평가의견)이 바뀌면 그 칸은 파일 값, 화면 칸은 그대로 지킴
  const renamed = { ...j, units: j.units.map((u) => (u.id === "SG-2" ? { ...u, evals: u.evals.map((e) => ({ ...e, note: "새 비고" })) } : u)) };
  const mixed = planLoad(renamed, edited).unitSettings.find((r) => r.eval_unit_id === "SG-2")!;
  const e1 = (mixed.evals as Array<Record<string, unknown>>)[0];
  assert.deepEqual([e1.note, e1.themes, e1.points, e1.pages], ["새 비고", ["화면 대주제 가", "화면 대주제 나"], ["화면 착안"], 1]);

  const forced = planLoad(j, edited, { force: true });
  assert.deepEqual(forced.kept, []);
  assert.deepEqual(forced.unitSettings.find((r) => r.eval_unit_id === "SG-2")!.evals, j.units.find((u) => u.id === "SG-2")!.evals);
  assert.deepEqual(forced.kindSettings[0].page_format, { paper: { name: "A4", widthMm: 210, heightMm: 297 } });
  assert.deepEqual((forced.kindSettings[0].meta as Record<string, unknown>).draftDue, meta.draftDue);

  // DB 판형이 비어 있었거나 원문 칸이 없던 행이면 파일 값을 실음(지킬 화면 값 없음)
  const bare: DbEvalState = { ...first, kindSettings: [{ ...kind, page_format: {}, meta: { findings: [] } }] };
  const fill = planLoad(j, bare);
  assert.deepEqual(fill.kept, []);
  assert.deepEqual(fill.kindSettings[0].page_format, j.kinds[0].pageFormat);
  assert.deepEqual((fill.kindSettings[0].meta as Record<string, unknown>).draftDue, meta.draftDue);
});

test("실적표 내보내기: 지표마다 '25 실적(①)·'26 목표(③) 두 파일, 값이 없는 쪽·작성 대상 아닌 지표는 안 만듦", () => {
  const files = emitActuals(base());
  assert.deepEqual(files.map((f) => [f.fileName, f.materialType]), [["SG-1-2025-actual.md", 1], ["SG-1-2026-target.md", 3], ["SG-2-2026-target.md", 3]]);
  const t = files[0].text;
  assert.ok(t.startsWith("# SG-1 더미 지표 가 — '25 실적(회신 붙임4)"));
  assert.ok(t.includes("| 더미 실적 항목 (1-①) | 건 | — | 높을수록 | 3 | 2026.10.31. | 잠정 | 더미 실적.xlsx |"));
  assert.ok(files[1].text.includes("계획 값, 실적 아님"));
  assert.ok(files.every((f) => /^[A-Za-z0-9-]+\.md$/.test(f.fileName)));
  // 칸 안 「|」는 표를 깨지 않게 탈출
  const j = base();
  const piped = { ...j, actuals: j.actuals.map((a) => (a.unit === "SG-1" ? { ...a, item: "가|나" } : a)) };
  assert.ok(emitActuals(piped)[0].text.includes("| 가\\|나 |"));
});
