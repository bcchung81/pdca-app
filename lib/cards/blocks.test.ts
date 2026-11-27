// 카드 구역 되살리기의 순수 로직(lib/cards/blocks.ts): 구역 조각·바뀐 구역·옮기기·되살리기 판정, 계약 파일 정적 검사.
// 원본 카드(seed 59장·경영관리 9.04판 43장 — git 밖)가 있으면 왕복 시험을 실제 카드로도 돌리고, 없으면 이유를 적고 건너뜀.

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "kordoc";
import { NO_SEED_CARDS, seedCards } from "../testing/originals.ts";
import { applyBlocks, blockFields, blockSlice, monthlyBoxes, planBlockRestore, touchedBlocks } from "./blocks.ts";
import { diffCards } from "./diff.ts";
import { recomputeDerived } from "./edit.ts";
import { canonicalJson } from "./fixed.ts";
import { MGMT_SYNC_BLOCKS, SYNC_BLOCKS, pairMonthly, syncBlocksOf } from "./hwp/sync.ts";
import { parseMgmtMarkdown } from "./hwp/parse-mgmt.ts";
import { mergeDraft } from "./merge.ts";
import { editTargets } from "./patch.ts";
import type { BlockTouch, RestorePick } from "./restore-types.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROOT = resolve(import.meta.dirname, "../..");
const MG904 = join(ROOT, "data/cards/260904/cards-260904-mg.hwp");

const box = (period: string, ...items: string[]) => ({ period, items });
/** checkEditable을 통과하는 주요사업 카드(모든 구역에 글) */
const biz = (over: Record<string, unknown> = {}): any =>
  recomputeDerived({
    id: "주요사업1/1-가",
    group: "주요사업1",
    taskNo: "1-가",
    title: "시험 과제",
    deptText: "시험본부(시험팀)",
    department: "시험본부",
    team: "시험팀",
    manager: "담당 가",
    writer: "작성 나",
    overview: { cells: ["☑ 고도화과제(기존)", "□ 26년 신규과제"] },
    indexTitle: "목차 과제명",
    tags: { labels: ["고도화"] },
    targetBusiness: "대상사업 1",
    executionTask: "실행과제",
    executionTaskNo: "1",
    indexDepartment: "시험본부",
    kpi: { rows: [{ name: "지표", target: "10" }] },
    strategy: { esgText: "□ 환경" },
    act: { findings: ["지적"], selfAssessment: [] },
    plan: { lines: ["계획"] },
    do: { lines: ["추진"], monthly: [box("1월", "1월 실적"), box("2월", "2월 실적")] },
    check: { items: ["점검"] },
    outcome: { quantitative: ["정량"], qualitative: [] },
    axAttachments: [{ title: "AX 1", lines: ["내용"] }],
    axAttachment: { title: "AX 1", lines: ["내용"] },
    source: { file: "a.hwp" },
    raw: "원문",
    parseWarnings: [],
    ...over,
  });
/** 경영관리 카드 */
const mg = (over: Record<string, unknown> = {}): any =>
  recomputeDerived({
    id: "경영관리3/3-2",
    group: "경영관리3",
    taskNo: "3-2",
    title: "시험 경영 과제",
    indicatorName: "시험 지표",
    deptText: "시험본부(시험팀)",
    manager: "담당 가",
    writer: "작성 나",
    partners: [],
    overview: { cells: ["☑ 고도화과제(기존)"] },
    feedback: { rows: [{ self: ["자체평가"], plan: ["개선방안"] }] },
    findings: { rows: [{ finding: ["지적"], plan: ["개선"] }] },
    do: { lines: ["추진"], monthly: [box("1월~8월", "실적")] },
    kpi: { rows: [{ name: "지표", prev: "1", target: "2" }] },
    outcome: { quantitative: ["정량"], qualitative: [] },
    ...over,
  });
const withDo = (c: any, lines: string[], monthly = c.do.monthly) => ({ ...c, do: { ...c.do, lines, monthly } });
const none: RestorePick = { blocks: [], boxes: [] };
const keysOf = (t: BlockTouch[]) => t.map((x) => x.key);

// ---------------------------------------------------------------------------
// 정적 검사

test("계약 파일(restore-types.ts)은 타입만 가져옴 — 화면 묶음에 렌더러(sync.ts → render.ts)가 들어가지 않게", () => {
  const src = readFileSync(join(import.meta.dirname, "restore-types.ts"), "utf8");
  const imports = [...src.matchAll(/^import\b[^;]*;/gm)].map((m) => m[0]);
  assert.ok(imports.length >= 3, "import를 못 찾음");
  for (const line of imports) assert.match(line, /^import type /, line);
});

test("components/**가 sync.ts·blocks.ts를 값으로 가져오지 않음(import type만 — { type X } 꼴도 모듈을 실행하므로 안 됨)", () => {
  const dir = join(ROOT, "components");
  const bad: string[] = [];
  for (const rel of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(rel) || /\.test\.tsx?$/.test(rel)) continue;
    const src = readFileSync(join(dir, rel), "utf8");
    for (const m of src.matchAll(/^import\b([^;]*?)from\s+["']([^"']+)["']/gm)) {
      if (/(\/hwp\/sync|\/cards\/blocks)(\.ts)?$/.test(m[2]) && !/^\s+type\s/.test(m[1])) bad.push(`${rel}: ${m[0].slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("restoreCardBlocks는 사용자 확인 바로 다음 맨 앞에서 previewWriteBlocked()를 부름(부서 화면 보기 쓰기 막기)", () => {
  const src = readFileSync(join(ROOT, "app/(app)/my/actions.ts"), "utf8");
  const at = src.indexOf("export async function restoreCardBlocks(");
  assert.ok(at > 0, "restoreCardBlocks 없음");
  const [first, second] = src.slice(at).split("\n").slice(1, 3).map((s) => s.trim());
  assert.match(first, /^const me = await requireUser\(/);
  assert.match(second, /^if \(await previewWriteBlocked\(\)\) return/);
});

test("옛 「작성본 통째 되돌리기」 이름이 앱 코드에 남지 않음(구역 되살리기로 대체 — app·lib·components)", () => {
  const old = ["restoreDraft" + "Edit", "planDraft" + "Restore", "draftRestore" + "Note", "DraftRestore" + "Mark", "DraftRestore" + "Result", "DraftEdit" + "Point"];
  const left: string[] = [];
  for (const top of ["app", "lib", "components"]) {
    for (const rel of readdirSync(join(ROOT, top), { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(rel)) continue;
      const src = readFileSync(join(ROOT, top, rel), "utf8");
      for (const name of old) if (src.includes(name)) left.push(`${top}/${rel}: ${name}`);
    }
  }
  assert.deepEqual(left, []);
});

// ---------------------------------------------------------------------------
// 구역 조각

test("구역 조각: 두 트랙 모두 같은 맨 위 키를 두 구역이 갖지 않음(do만 추진내용·월별 실적이 나눠 가짐), 경영관리 기본정보에 partners", () => {
  for (const [card, list] of [[biz(), SYNC_BLOCKS], [mg(), MGMT_SYNC_BLOCKS]] as const) {
    assert.deepEqual(syncBlocksOf(card), list);
    const owner = new Map<string, string>();
    for (const { key } of list) {
      for (const f of blockFields(card, key)) {
        const prev = owner.get(f);
        if (prev) assert.ok(f === "do" && [prev, key].sort().join() === "do,monthly", `${f}: ${prev}·${key}`);
        owner.set(f, key);
      }
    }
  }
  assert.ok(blockFields(mg(), "basic").includes("partners"));
  assert.ok(!blockFields(biz(), "basic").includes("partners"));
  assert.deepEqual(blockSlice(biz(), "do"), { lines: ["추진"] }, "do 조각에 월별 실적 없음");
  assert.deepEqual(blockSlice(biz(), "monthly"), biz().do.monthly);
  assert.deepEqual(Object.keys(blockSlice(biz(), "ax")).sort(), ["axAttachment", "axAttachments"]);
  assert.deepEqual(blockSlice({}, "monthly"), []);
});

test("월별 상자 열쇠: 기간 정규화 + 같은 기간 안 차례 — pairMonthly(현행화)와 같은 짝", () => {
  const L = [box("1월"), box("3 월"), box("3월"), box("1월 ~ 8월")];
  const P = [box("3월"), box("1월∼8월"), box("3월"), box("3월"), box("5월")];
  assert.deepEqual(monthlyBoxes({ do: { monthly: L } }).map((b) => b.id), ["1월#0", "3월#0", "3월#1", "1월~8월#0"]);
  const lid = monthlyBoxes({ do: { monthly: L } }).map((b) => b.id);
  const byId = monthlyBoxes({ do: { monthly: P } }).map((b) => (lid.includes(b.id) ? lid.indexOf(b.id) : null));
  assert.deepEqual(byId, pairMonthly(L, P));
  assert.equal(monthlyBoxes({ do: { monthly: [box("")] } })[0].period, "기간 없음");
});

// ---------------------------------------------------------------------------
// 바뀐 구역(이력 칩)

test("바뀐 구역: 한 구역만 고치면 그 구역만, 카드 양식 순서·트랙별 이름", () => {
  const a = biz();
  assert.deepEqual(touchedBlocks(a, { ...a, check: { items: ["점검 고침"] } }), [{ key: "check", label: "[Check] 성과점검" }]);
  assert.deepEqual(keysOf(touchedBlocks(a, { ...withDo(a, ["추진 고침"]), title: "새 과제명", axAttachment: null })), ["basic", "do", "ax"]);
  const m = mg();
  assert.deepEqual(touchedBlocks(m, { ...m, partners: ["협업 부서"] }), [{ key: "basic", label: "과제 기본정보·개요" }]);
});

test("바뀐 구역: 월별 상자 고침·추가·삭제는 월별 실적 + 기간 글(추진내용은 안 바뀜)", () => {
  const a = biz();
  const changed = withDo(a, a.do.lines, [box("1월", "1월 고침"), box("2월", "2월 실적"), box("3월", "새 상자")]);
  assert.deepEqual(touchedBlocks(a, changed), [{ key: "monthly", label: "▣ 월별 실적", boxes: ["1월", "3월"] }]);
  assert.deepEqual(touchedBlocks(a, withDo(a, a.do.lines, [box("2월", "2월 실적")])), [{ key: "monthly", label: "▣ 월별 실적", boxes: ["1월"] }]);
});

test("바뀐 구역: 구역 밖 키(source·raw·parseWarnings)만 다르거나 jsonb 키 순서만 다르면 빈 목록", () => {
  const a = biz();
  assert.deepEqual(touchedBlocks(a, { ...a, source: { file: "b.hwp" }, raw: "다른 원문", parseWarnings: ["경고"] }), []);
  const reordered = Object.fromEntries(Object.entries(a).reverse().map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as object).reverse()) : v]));
  assert.deepEqual(touchedBlocks(a, reordered), []);
});

// ---------------------------------------------------------------------------
// 옮기기

test("옮기기: 고른 구역만 그때 값, 나머지는 target 그대로, 추진내용을 옮겨도 target의 월별 실적은 그대로, 입력은 고치지 않음", () => {
  const target = biz();
  const source = { ...withDo(biz(), ["그때 추진"], [box("1월", "그때 1월")]), check: { items: ["그때 점검"] }, plan: { lines: ["그때 계획"] } };
  const t0 = structuredClone(target);
  const s0 = structuredClone(source);
  const out = applyBlocks(target, source, { blocks: ["do", "check"], boxes: [] });
  assert.deepEqual(out.do, { lines: ["그때 추진"], monthly: target.do.monthly });
  assert.deepEqual(out.check, source.check);
  assert.deepEqual({ ...out, do: null, check: null }, { ...target, do: null, check: null });
  assert.deepEqual(target, t0, "target 불변");
  assert.deepEqual(source, s0, "source 불변");
  // 모르는 구역·이 카드 종류에 없는 구역(주요사업에 feedback)·monthly 키는 무시
  assert.deepEqual(applyBlocks(target, { ...source, feedback: { rows: [] } }, { blocks: ["feedback", "monthly", "zzz" as any], boxes: [] }), target);
});

test("옮기기: 기본정보는 BASIC_KEYS(경영관리 + partners), 그때 없던 키는 지움, AX는 axAttachment도 맞춤", () => {
  const m = applyBlocks(mg(), { ...mg(), partners: ["협업"], manager: "그때 담당", writer: undefined }, { blocks: ["basic"], boxes: [] });
  assert.deepEqual([m.partners, m.manager, "writer" in m], [["협업"], "그때 담당", false]);
  const a = applyBlocks(biz(), { ...biz(), axAttachments: [], axAttachment: null }, { blocks: ["ax"], boxes: [] });
  assert.deepEqual([a.axAttachments, a.axAttachment], [[], null]);
});

test("옮기기 월별: 고른 상자만 교체·추가, target에만 있는 상자는 그대로, 같은 기간 두 상자는 차례끼리, 추가가 있으면 달 순서", () => {
  const target = withDo(biz(), ["추진"], [box("1월", "지금 1월"), box("3월", "지금 3월 ①"), box("5월", "지금 5월")]);
  const source = withDo(biz(), ["추진"], [box("1월", "그때 1월"), box("2월", "그때 2월"), box("3월", "그때 3월 ①"), box("3월", "그때 3월 ②")]);
  const out = applyBlocks(target, source, { blocks: [], boxes: ["2월#0", "3월#1", "1월#0", "9월#0"] });
  assert.deepEqual(out.do.monthly.map((b: any) => b.items[0]), ["그때 1월", "그때 2월", "지금 3월 ①", "그때 3월 ②", "지금 5월"]);
  assert.equal(out.do.lines[0], "추진", "추진내용은 그대로");
  // 교체만 하면 자리 그대로(정렬 안 함)
  const unsorted = withDo(biz(), ["추진"], [box("5월", "지금 5월"), box("1월", "지금 1월")]);
  assert.deepEqual(applyBlocks(unsorted, source, { blocks: [], boxes: ["1월#0"] }).do.monthly.map((b: any) => b.items[0]), ["지금 5월", "그때 1월"]);
});

/** 구역 밖 키(편집 화면에 고칠 칸이 없음 — 식별 값·파서 보관 값·경영관리 지표 머리) */
const NON_BLOCK = new Set(["id", "group", "taskNo", "source", "raw", "parseWarnings", "sectionOrder", "extra", "indicatorNo", "indicatorName", "bundle"]);
const strip = (c: any) => {
  const out = Object.fromEntries(Object.entries(c).filter(([k]) => !NON_BLOCK.has(k) && !(k === "indexTitle" && !syncBlocksOf(c).some((b) => b.key === "index"))));
  return { ...out, do: { ...(c.do ?? {}), monthly: [] } };
};

/** 왕복: point의 전 구역 + 전 상자를 target에 옮기면 구역 밖 키를 빼고 point와 같고(diffCards 0칸), target에만 있던 상자는 남음 */
function assertRoundTrip(point: any, target: any, label: string) {
  const pick: RestorePick = { blocks: syncBlocksOf(point).map((b) => b.key).filter((k) => k !== "monthly"), boxes: monthlyBoxes(point).map((b) => b.id) };
  const out = applyBlocks(target, point, pick);
  assert.deepEqual(diffCards(strip(point), strip(out)), [], `${label}: 구역 밖에 남은 칸`);
  assert.equal(canonicalJson(strip(out)), canonicalJson(strip(point)), `${label}: 구역 밖에 남은 값`);
  const got = new Map(monthlyBoxes(out).map((b) => [b.id, canonicalJson(b.box)]));
  for (const b of monthlyBoxes(point)) assert.equal(got.get(b.id), canonicalJson(b.box), `${label}: 상자 ${b.id}`);
  const pointIds = new Set(monthlyBoxes(point).map((b) => b.id));
  const kept = monthlyBoxes(target).filter((b) => !pointIds.has(b.id));
  assert.equal(monthlyBoxes(out).length, pointIds.size + kept.length, `${label}: target에만 있던 상자 수`);
}

/** 편집 화면의 고칠 수 있는 칸(data-p)은 모두 어느 구역의 맨 위 키 안 */
function assertEditableCovered(card: any, label: string) {
  const owned = new Set(syncBlocksOf(card).flatMap((b) => blockFields(card, b.key)));
  const missing = [...editTargets(card).keys()].map((p) => (p === "@person" ? "manager" : p.split(".")[0])).filter((k) => !owned.has(k));
  assert.deepEqual([...new Set(missing)], [], `${label}: 구역 밖 편집 칸`);
}

test("왕복(시험 카드): 두 트랙 — 전 구역 + 전 상자를 고르면 구역 밖 키를 빼고 그때 내용과 같음", () => {
  const point = { ...withDo(biz({ title: "그때 과제명", indexTitle: "그때 목차" }), ["그때 추진"], [box("1월", "그때 1월"), box("4월", "그때 4월")]), kpi: { rows: [] }, act: { findings: null } };
  const target = { ...biz({ extra: [{ t: "파서 남은 칸" }] }), check: { items: [] } };
  assertRoundTrip(point, target, "주요사업");
  assertRoundTrip(mg({ partners: ["협업"], feedback: { rows: [] } }), mg({ do: { lines: [], monthly: [box("9월", "지금만")] } }), "경영관리");
  assertEditableCovered(biz(), "주요사업");
  assertEditableCovered(mg(), "경영관리");
});

test("왕복(seed 59장): 다른 카드에 식별 값만 바꿔 전 구역을 옮기면 그때 카드와 같고, 편집 칸은 모두 구역 안", { skip: NO_SEED_CARDS }, () => {
  const cards = seedCards();
  assert.equal(cards.length, 59);
  cards.forEach((c, i) => {
    const other = cards[(i + 1) % cards.length];
    assertRoundTrip(c, { ...other, id: c.id, group: c.group, taskNo: c.taskNo }, c.id);
    assertEditableCovered(c, c.id);
  });
});

test("왕복(경영관리 9.04판 43장): 같은 검사", { skip: !existsSync(MG904) && "경영관리 9.04판 원본(data/cards/260904/cards-260904-mg.hwp — git 밖)이 없음" }, async () => {
  const md = ((await parse(Buffer.from(readFileSync(MG904)), { images: false })) as any).markdown as string;
  const cards: any[] = parseMgmtMarkdown(md, { sourceName: "mg.hwp", fileType: "hwp" }).cards;
  assert.equal(cards.length, 43);
  cards.forEach((c, i) => {
    const other = cards[(i + 1) % cards.length];
    assertRoundTrip(c, { ...other, id: c.id, group: c.group, taskNo: c.taskNo }, c.id);
    assertEditableCovered(c, c.id);
  });
});

// ---------------------------------------------------------------------------
// 되살리기 판정

const ledgerOf = (data: any, locked = false) => ({ data, locked });

test("되살리기 미리보기: 지금과 다른 구역만(양식 순서), 그 기록이 바꾼 구역은 touched, 칸 비교는 지금 → 그때", () => {
  const L = biz();
  const P = { ...withDo(L, ["다듬은 추진"]), check: { items: ["다듬은 점검"] } }; // 그 기록 전(다듬은 내용)
  const F = withDo(P, ["옛 추진"]); // 채우기가 덮음
  const current = { ...F, check: { items: ["그 뒤 고친 점검"] } };
  const plan = planBlockRestore({ point: P, touched: touchedBlocks(P, F), current, ledger: ledgerOf(L) });
  assert.ok(plan.ok);
  assert.deepEqual(plan.blocks.map((b) => [b.key, b.state, b.touched]), [["do", "ready", true], ["check", "ready", false]]);
  assert.deepEqual(plan.blocks[0].changes.map((c) => [c.path, c.before, c.after]), [["do.lines.0", "옛 추진", "다듬은 추진"]]);
  assert.equal(plan.data, undefined, "미리보기는 쓸 내용 없음");
});

test("되살리기 실행: 고른 구역만 그때 내용, 나머지는 지금 그대로 + 옮긴 구역 이름", () => {
  const L = biz();
  const P = { ...withDo(L, ["다듬은 추진"]), check: { items: ["다듬은 점검"] } };
  const current = { ...withDo(L, ["옛 추진"]), check: { items: ["그 뒤 고친 점검"] } };
  const plan = planBlockRestore({ point: P, touched: [], current, ledger: ledgerOf(L), pick: { blocks: ["do"], boxes: [] } });
  assert.ok(plan.ok && plan.data);
  assert.deepEqual(plan.data.do.lines, ["다듬은 추진"]);
  assert.deepEqual(plan.data.check, current.check);
  assert.deepEqual(plan.applied, ["[Do] 추진내용"]);
});

test("되살리기 월별: 그때 있던 상자 가운데 지금과 다른 것만(바뀜·지금 없음), 그 뒤 생긴 상자는 kept — 골라도 지우지 않음", () => {
  const L = biz();
  const P = withDo(L, L.do.lines, [box("1월", "그때 1월"), box("2월", "2월 실적"), box("3월", "그때 3월")]);
  const current = withDo(L, L.do.lines, [box("1월", "지금 1월"), box("2월", "2월 실적"), box("5월", "지금 5월")]);
  const touched = touchedBlocks(P, current);
  const preview = planBlockRestore({ point: P, touched, current, ledger: ledgerOf(L) });
  assert.ok(preview.ok);
  const m = preview.blocks.find((b) => b.key === "monthly")!;
  assert.deepEqual(m.boxes!.map((b) => [b.id, b.state, b.touched]), [["1월#0", "changed", true], ["3월#0", "missing", true]]);
  assert.deepEqual(m.kept, ["5월"]);
  assert.deepEqual(m.changes, []);
  assert.deepEqual(m.boxes![1].changes.map((c) => [c.before, c.after]), [["", "3월"], ["", "그때 3월"]]);
  const run = planBlockRestore({ point: P, touched, current, ledger: ledgerOf(L), pick: { blocks: [], boxes: ["3월#0"] } });
  assert.ok(run.ok && run.data);
  assert.deepEqual(run.data.do.monthly.map((b: any) => b.items[0]), ["지금 1월", "2월 실적", "그때 3월", "지금 5월"]);
  assert.deepEqual(run.applied, ["▣ 월별 실적(3월)"]);
});

test("되살리기 막음: 빈 내용·식별 값 다름·다른 구역 없음·고른 결과가 지금과 같음·구조 깨짐", () => {
  const L = biz();
  const empty = planBlockRestore({ point: {}, touched: [], current: L, ledger: ledgerOf(L) });
  assert.ok(!empty.ok && empty.code === "empty");
  const ident = planBlockRestore({ point: { ...L, taskNo: "1-나" }, touched: [], current: L, ledger: ledgerOf(L) });
  assert.ok(!ident.ok && ident.code === "identity");
  const same = planBlockRestore({ point: structuredClone(L), touched: [], current: L, ledger: ledgerOf(L) });
  assert.ok(!same.ok && same.code === "same");
  // 파생 값(체크 상자)만 다른 기본정보: 고르면 다시 셈해 지금과 같아짐 → same
  const derived = { ...L, overview: { ...L.overview, checks: { ...L.overview.checks, advanced: false } } };
  const preview = planBlockRestore({ point: derived, touched: [], current: L, ledger: ledgerOf(L) });
  assert.ok(preview.ok && preview.blocks[0].key === "basic");
  const run = planBlockRestore({ point: derived, touched: [], current: L, ledger: ledgerOf(L), pick: { blocks: ["basic"], boxes: [] } });
  assert.ok(!run.ok && run.code === "same");
  for (const [point, pick] of [[{ ...L, kpi: "글" }, "kpi"], [{ ...L, title: " " }, "basic"]] as const) {
    const bad = planBlockRestore({ point, touched: [], current: L, ledger: ledgerOf(L), pick: { blocks: [pick], boxes: [] } });
    assert.ok(!bad.ok && bad.code === "invalid", pick);
    assert.match(bad.reason, /^그 내용을 작성본에 쓸 수 없습니다\(.+\)\.$/);
  }
});

test("되살리기 고르기: 모르는 키·다르지 않은 구역·없는 상자 열쇠는 무시, 남는 게 없으면(빈 고르기 포함) same이 아니라 거절", () => {
  const L = biz();
  const P = withDo(L, ["그때 추진"]);
  const run = planBlockRestore({ point: P, touched: [], current: L, ledger: ledgerOf(L), pick: { blocks: ["do", "act", "zzz" as any, "monthly"], boxes: ["9월#0"] } });
  assert.ok(run.ok && run.data);
  assert.deepEqual(run.applied, ["[Do] 추진내용"]);
  for (const pick of [none, { blocks: ["act" as const], boxes: ["9월#0"] }]) {
    const r = planBlockRestore({ point: P, touched: [], current: L, ledger: ledgerOf(L), pick });
    assert.ok(!r.ok && r.code === "invalid" && /하나 이상/.test(r.reason));
  }
});

test("되살리기 잠긴 카드: 고정 영역은 다르면 locked(못 고름 — 골라도 원장 값), 고정 영역만 다르면 same + 까닭 — 경영관리는 환류·지적·계량지표", () => {
  const L = biz();
  const P = { ...withDo(L, ["그때 추진"]), plan: { lines: ["옛 계획"] }, kpi: { rows: [] } };
  const preview = planBlockRestore({ point: P, touched: [], current: L, ledger: ledgerOf(L, true) });
  assert.ok(preview.ok);
  assert.deepEqual(preview.blocks.map((b) => [b.key, b.state]), [["kpi", "locked"], ["plan", "locked"], ["do", "ready"]]);
  const run = planBlockRestore({ point: P, touched: [], current: L, ledger: ledgerOf(L, true), pick: { blocks: ["plan", "kpi", "do"], boxes: [] } });
  assert.ok(run.ok && run.data);
  assert.deepEqual([run.data.plan, run.data.kpi, run.data.do.lines], [L.plan, L.kpi, ["그때 추진"]]);
  assert.deepEqual(run.applied, ["[Do] 추진내용"]);
  const onlyFixed = planBlockRestore({ point: { ...L, plan: { lines: ["옛 계획"] } }, touched: [], current: L, ledger: ledgerOf(L, true) });
  assert.ok(!onlyFixed.ok && onlyFixed.code === "same" && /고정 영역/.test(onlyFixed.reason));
  // 잠기지 않으면 고정 영역도 고름
  const open = planBlockRestore({ point: P, touched: [], current: L, ledger: ledgerOf(L) });
  assert.ok(open.ok && open.blocks.every((b) => b.state === "ready"));
  const M = mg();
  const MP = { ...M, feedback: { rows: [] }, findings: { rows: [] }, kpi: { rows: [] }, outcome: { quantitative: ["그때 정량"], qualitative: [] } };
  const mPlan = planBlockRestore({ point: MP, touched: [], current: M, ledger: ledgerOf(M, true) });
  assert.ok(mPlan.ok);
  assert.deepEqual(mPlan.blocks.map((b) => [b.key, b.state]), [["feedback", "locked"], ["findings", "locked"], ["kpi", "locked"], ["outcome", "ready"]]);
});

test("사고 재현(6-나): 다듬은 [Do]를 채우기가 옛 내용으로 덮고 확정 → base가 옛 원장이면 확정이 [Do]를 안 옮김. 되살리기(base = 지금 원장)는 다듬은 [Do]를 원장까지 옮김", () => {
  const L = biz({ do: { lines: ["옛 추진"], monthly: [box("1월", "1월 실적")] } }); // 원장(채우기 파일과 같은 옛 내용)
  const P = withDo(L, ["다듬은 추진"]); // AI 작성지원·코멘트로 다듬은 작성본
  const F = withDo(P, L.do.lines); // 「한글 파일로 작성본 채우기」가 [Do]를 옛 내용으로 덮음
  // 사고의 원인: 작성본(F)의 [Do]가 base(옛 원장)와 같아져 확정이 그 구역을 「부서가 안 바꾼 것」으로 봄
  assert.ok(!mergeDraft(L, L, F).changed.includes("do"));
  // 복구: 채우기 기록의 「전」 내용에서 [Do]를 골라 새 작성본(base = 지금 원장)을 시작 → 확정
  const touched = touchedBlocks(P, F);
  assert.deepEqual(keysOf(touched), ["do"]);
  const preview = planBlockRestore({ point: P, touched, current: L, ledger: ledgerOf(L) });
  assert.ok(preview.ok && preview.blocks.length === 1 && preview.blocks[0].touched);
  const run = planBlockRestore({ point: P, touched, current: L, ledger: ledgerOf(L), pick: { blocks: ["do"], boxes: [] } });
  assert.ok(run.ok && run.data);
  const merged = mergeDraft(L, L, run.data);
  assert.ok(merged.changed.includes("do"));
  assert.deepEqual(merged.merged.do, P.do);
});

