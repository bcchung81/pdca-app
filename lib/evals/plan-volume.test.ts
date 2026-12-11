// 평가구분 구성안 평가내용별 분량 묶음(lib/evals/engine.ts evPlanTrim·evPlanVolumeWarnings — 2026-11-25 사용자 결정): 표본(a2·a3·a4 CE-2 평가내용 1 — 1쪽에 블록 8~9개, 집필 뒤 +34~45%) 모양을
// 더미 구성안으로 재현해 덜어 낸 뒤 평가내용별 어림(구성안 × 집필 늘어남)이 배정 ±25% 안에 드는지, 지키는 블록·재료 옮김·경고, 경영관리(쪽 없음)는 그대로인지 고정.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Composition, PlanBlock } from "../reports/composition.ts";
import { PAGE_MM } from "../reports/fit.ts";
import { planHeight } from "../reports/mg-data-blocks.ts";
import type { MgPart } from "../reports/mg-types.ts";
import { warningLevel } from "../reports/warning-levels.ts";
import { EV_PLAN_BLOCKS_PER_PAGE, EV_PLAN_GROWTH, type EvItemBudget, evPlanTrim, evPlanVolumeWarnings } from "./engine.ts";

const part = (evalNo: number, themeNo: number, mark: string): MgPart => ({ key: `${evalNo}.${themeNo}.${mark}`, evalNo, evalTitle: `평가내용 ${evalNo}`, themeNo, themeTitle: `대주제 ${themeNo}`, mark, title: `${mark} 절 제목`, story: "", why: "" });
let mid = 0;
const pb = (at: string, kind: string, variant = "", label = "추진내용", cells = 3, extra: Partial<PlanBlock> = {}): PlanBlock => ({ kind, variant, label, purpose: "목적", cells, materials: [`m${++mid}`], figures: [], at, ...extra }) as PlanBlock;
const comp = (parts: MgPart[], blocks: PlanBlock[]): Composition =>
  ({ version: 1, message: "", points: [], story: "", storyWhy: "", alternative: "", results: "", resultShape: "bullets", memo: "", materials: blocks.flatMap((b) => b.materials).map((id) => ({ id, kind: "fact", text: id, when: "", source: "", quote: "", found: true })), blocks, mg: { indicator: "더미 지표", parts } }) as unknown as Composition;
const items: EvItemBudget[] = [
  { no: 1, title: "이사회 활성화", pages: 1 },
  { no: 2, title: "전략적 자문", pages: 2 },
  { no: 3, title: "책임성 제고", pages: 1 },
];
/** 한 평가내용의 구성안 어림(mm)·블록 수 */
const itemOf = (c: Composition, no: number) => {
  const parts = c.mg!.parts.filter((p) => p.evalNo === no);
  const keys = new Set(parts.map((p) => p.key));
  const blocks = c.blocks.filter((b) => keys.has(b.at ?? ""));
  return { mm: planHeight({ ...c, blocks, mg: { ...c.mg!, parts } }), n: blocks.length };
};

/** a2 CE-2 모양: 평가내용 1(1쪽)에 절 2개·블록 9개, 2(2쪽)에 절 4개·블록 14개, 3(1쪽)에 절 2개·블록 5개 */
function ce2(): Composition {
  mid = 0;
  const p = [part(1, 1, "가"), part(1, 2, "가"), part(2, 1, "가"), part(2, 2, "가"), part(2, 3, "가"), part(2, 4, "가"), part(3, 1, "가"), part(3, 2, "가")];
  const blocks = [
    pb(p[0].key, "bullets", "", "배경", 3), pb(p[0].key, "cards", "", "운영 체계"), pb(p[0].key, "steps", "", "절차", 4), pb(p[0].key, "table", "bars", "추진내용"), pb(p[0].key, "stats", "", "추진성과"),
    pb(p[1].key, "bullets", "", "배경", 3), pb(p[1].key, "compare", "", "전후 비교", 3), pb(p[1].key, "timeline", "", "연혁"), pb(p[1].key, "stats", "", "추진성과"),
    ...p.slice(2, 6).flatMap((x, i) => [pb(x.key, "bullets", "", "배경", 2), pb(x.key, i % 2 ? "cards" : "quotes", "", "내용", 2), ...(i < 2 ? [pb(x.key, "bullets", "", "세부", 2)] : []), pb(x.key, "stats", "", "추진성과")]),
    pb(p[6].key, "bullets", "", "배경", 3), pb(p[6].key, "table", "result", "추진실적", 2), pb(p[7].key, "bullets", "", "배경", 3), pb(p[7].key, "cards", "", "내용"), pb(p[7].key, "stats", "", "추진성과"),
  ];
  return comp(p, blocks);
}

test("평가내용별 분량 묶음(a2 CE-2 모양): 넘친 평가내용만 덜고, 덜어 낸 뒤 어림 × 집필 늘어남이 배정 ±25% 안 — 블록도 쪽당 상한 안", () => {
  const c = ce2();
  const before = itemOf(c, 1);
  assert.ok(before.mm * EV_PLAN_GROWTH > 255 * 1.25, `재현 전제: 평가내용 1이 집필 뒤 25% 넘게 넘칠 모양(${Math.round(before.mm)}mm)`);
  const r = evPlanTrim(c, items);
  for (const it of items) {
    const now = itemOf(r.composition, it.no);
    const budget = it.pages! * PAGE_MM.height;
    const ratio = (now.mm * EV_PLAN_GROWTH) / budget - 1;
    if (itemOf(c, it.no).mm > budget / EV_PLAN_GROWTH) {
      assert.ok(now.mm <= budget / EV_PLAN_GROWTH, `평가내용 ${it.no}: 예산 안(${Math.round(now.mm)}mm)`);
      assert.ok(ratio >= -0.25 && ratio <= 0.25, `평가내용 ${it.no}: 예상 ${Math.round(ratio * 100)}%`);
    } else assert.equal(now.n, itemOf(c, it.no).n, `평가내용 ${it.no}: 예산 안이면 그대로`);
    assert.ok(now.n <= Math.max(1, Math.ceil(it.pages! * EV_PLAN_BLOCKS_PER_PAGE)), `평가내용 ${it.no}: 블록 ${now.n}개`);
  }
  assert.ok(r.notes.length >= 1 && r.notes.every((n) => n.startsWith("분량 맞추기: 평가내용 ") && warningLevel(n) === "info"), r.notes.join("\n"));
  assert.deepEqual(evPlanVolumeWarnings(r.composition, items), [], "덜어 낸 뒤 남은 넘침 없음");
});

test("평가내용별 분량 묶음: 닫는 추진성과·추진실적·데이터 블록·사람 블록·절의 여는 블록은 지키고, 덜어 낸 블록의 재료는 같은 절 앞 블록으로 — 재료표는 그대로", () => {
  const c = ce2();
  const human = c.blocks.findIndex((b) => b.label === "절차");
  c.blocks[human] = { ...c.blocks[human], by: "human" } as PlanBlock;
  const r = evPlanTrim(c, items);
  const kept = new Set(r.composition.blocks);
  const gone = c.blocks.filter((b) => !kept.has(b) && !r.composition.blocks.some((x) => x.at === b.at && x.label === b.label && x.kind === b.kind));
  assert.ok(gone.length >= 1);
  for (const b of gone) {
    assert.ok(!/추진성과|추진실적|성과/.test(b.label) && b.kind !== "stats" && !(b.kind === "table" && ["bars", "result"].includes(b.variant)) && b.by !== "human", `지키는 블록을 덜지 않음: ${b.label}`);
    assert.notEqual(c.blocks.find((x) => x.at === b.at), b, "여는 블록은 지킴");
    const holder = r.composition.blocks.filter((x) => x.at === b.at).find((x) => b.materials.every((m) => x.materials.includes(m)));
    assert.ok(holder, `재료 ${b.materials.join("·")}가 같은 절 블록에 남음`);
  }
  assert.equal(r.composition.materials, c.materials, "재료표 그대로");
  for (const p of c.mg!.parts) assert.ok(r.composition.blocks.some((b) => b.at === p.key), `절 ${p.key}이 비지 않음`);
});

test("평가내용별 분량 묶음: 예산 안·쪽 없는 평가내용·only(절 다시 짜기) 밖 절은 그대로(같은 구성안), 덜 블록이 없으면 막힘 경고 「구성안 분량」", () => {
  const c = ce2();
  // 쪽이 없으면(경영관리 카드처럼 평가내용별 쪽이 없는 구성안) 그대로
  const none = evPlanTrim(c, items.map((x) => ({ ...x, pages: null })));
  assert.equal(none.composition, c);
  assert.deepEqual(none.notes, []);
  assert.deepEqual(evPlanVolumeWarnings(c, []), []);
  // 넉넉한 쪽이면 그대로
  assert.equal(evPlanTrim(c, items.map((x) => ({ ...x, pages: 5 }))).composition, c);
  // only = 평가내용 3의 절(예산 안) → 평가내용 1이 넘쳐도 그대로, 없는 절도 그대로
  assert.equal(evPlanTrim(c, items, { only: "3.1.가" }).composition, c);
  assert.equal(evPlanTrim(c, items, { only: "9.9.가" }).composition, c);
  // only = 평가내용 1의 둘째 절 → 그 절 블록만 덜고 첫 절은 그대로
  const one2 = evPlanTrim(c, items, { only: "1.2.가" }).composition;
  assert.deepEqual(one2.blocks.filter((b) => b.at === "1.1.가"), c.blocks.filter((b) => b.at === "1.1.가"));
  assert.ok(one2.blocks.filter((b) => b.at === "1.2.가").length < c.blocks.filter((b) => b.at === "1.2.가").length);
  // prev(다시 짜기 전 구성안)가 이미 같은 만큼 넘쳤으면 새 절의 블록을 깎지 않음, 전보다 늘어난 몫만 덞, prev 없으면 예전과 같음
  const keepPrev = evPlanTrim(c, items, { only: "1.2.가", prev: c }).composition;
  assert.equal(keepPrev.blocks.length, c.blocks.length, "전부터 넘친 평가내용 — 고른 짜임 유지");
  const trimmedPrev = evPlanTrim(c, items).composition;
  const grown = evPlanTrim(c, items, { only: "1.2.가", prev: trimmedPrev }).composition;
  assert.ok(grown.blocks.length < c.blocks.length, "전보다 늘어난 몫은 덞");
  assert.ok(itemOf(grown, 1).n <= Math.max(itemOf(trimmedPrev, 1).n, itemOf(one2, 1).n));
  assert.deepEqual(evPlanTrim(c, items, { only: "1.2.가", prev: undefined }).composition.blocks, one2.blocks);
  // 덜 블록이 없는 모양(절마다 여는 블록 + 닫는 추진성과만): 그대로 두고 경고
  mid = 0;
  const p = [part(1, 1, "가"), part(1, 2, "가"), part(1, 3, "가")];
  const tight = comp(p, p.flatMap((x) => [pb(x.key, "bullets", "", "배경", 6), pb(x.key, "table", "bars", "추진내용", 4), pb(x.key, "stats", "", "추진성과")]));
  const one = [{ no: 1, title: "이사회 활성화", pages: 1 }];
  const r = evPlanTrim(tight, one);
  assert.equal(r.composition, tight, "덜 블록 없음");
  const w = evPlanVolumeWarnings(tight, one);
  assert.equal(w.length, 1, w.join("\n"));
  assert.match(w[0], /^구성안 분량: 평가내용 1\(이사회 활성화\) 구성안 어림 \d+mm\(블록 9개\)가 배정 1쪽\(약 255mm\)을 넘습니다/);
  assert.equal(warningLevel(w[0]), "block");
  // 판형 환산 쪽(pageMm 112 — 동반성장 판형): 같은 구성안도 예산이 작아짐
  assert.ok(evPlanVolumeWarnings(ce2(), items, 112).length >= 1);
});


test("구성안 모자람(2026-12-11 EC#7 — CE-5 구성안 배정의 39%·74%·48%): 구성안 어림 × 집필 늘어남이 배정의 75% 미만인 평가내용마다 「구성안 분량」 한 줄(참고 — 지침이 블록 수를 정할 수 있음, FX R1), 75% 이상이면 없음", () => {
  mid = 0;
  const p = [part(1, 1, "가"), part(2, 1, "가")];
  const c = comp(p, [pb(p[0].key, "bullets", "", "배경", 3), pb(p[1].key, "bullets", "", "배경", 3)]);
  const m1 = itemOf(c, 1).mm;
  const m2 = itemOf(c, 2).mm;
  const page = PAGE_MM.height;
  // 평가내용 1: 구성안 × 1.2가 배정의 약 47%, 2: 약 89%
  const it: EvItemBudget[] = [{ no: 1, title: "가", pages: (m1 / 0.39) / page }, { no: 2, title: "나", pages: (m2 / 0.74) / page }];
  const w = evPlanVolumeWarnings(c, it);
  assert.equal(w.length, 1, w.join("\n"));
  assert.match(w[0], new RegExp(`^구성안 분량: 평가내용 1\\(가\\) 구성안 어림 \\d+mm\\(블록 1개\\)는 집필 늘어남\\(×${EV_PLAN_GROWTH}\\)을 셈해도 배정 [\\d.]+쪽\\(약 \\d+mm\\)의 47%입니다 — .*평가내용 1에 근거 있는 블록을 더해 주세요\\.$`));
  assert.equal(warningLevel(w[0]), "info", "모자람은 참고 — 넘침만 막힘");
  // 75% 이상이면 없음
  assert.deepEqual(evPlanVolumeWarnings(c, [{ no: 1, title: "가", pages: (m1 * EV_PLAN_GROWTH) / 0.76 / page }]), []);
});
