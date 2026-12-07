// 지표 초안 화면이 카드 초안 작업대 부품을 그대로 쓸 때의 지표 갈래 글(components/reports/unit-words.ts)과 부품의 갈래 이음매.
// 지표면 지표 말(앞 지표·확정 매칭 과제 원장·📎 없음), 카드면 예전 글 그대로(부품 원문에 카드 글이 남아 있는지 대조 — 화면 부품은 JSX라 원문으로 봄).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { UNIT_WORDS, isUnitKey, unitExcludedLabel, unitFileKind, unitMenuTitle, unitOutlineHint, unitSelectionLine, unitSelectionTitle, unitSibName, unitUsedChip } from "../../../../components/reports/unit-words.ts";

const src = (p: string) => readFileSync(new URL(`../../../../${p}`, import.meta.url), "utf8");
/** 지표 글에 남으면 안 되는 카드·경영관리 말 */
const CARD_WORDS = ["카드", "경영관리", "주요사업", "부서", "성과관리팀", "보고서 추가자료", "전년 절", "전년 보고서"];

test("갈래 판정: 지표 열쇠만 지표, uuid(카드)·빈 값은 아님", () => {
  assert.equal(isUnitKey("unit:SG-3"), true);
  assert.equal(isUnitKey("unit:CE-1"), true);
  assert.equal(isUnitKey("00000000-0000-4000-8000-000000000000"), false);
  assert.equal(isUnitKey("unit:MG-3"), false);
  assert.equal(isUnitKey(""), false);
  assert.equal(isUnitKey(undefined), false);
});

test("지표 글에 카드·경영관리 말이 없음", () => {
  const all = [
    ...Object.values(UNIT_WORDS),
    unitSibName("prev", "SG-3", "이름"),
    unitMenuTitle(["HWPX(개조식)", "지표 설정"]),
    unitOutlineHint("1~3분"),
    unitSelectionLine(2),
    unitSelectionTitle("1~3분"),
    unitFileKind(true),
    unitFileKind(false),
    unitExcludedLabel(true),
    unitExcludedLabel(false),
    unitUsedChip([{ kind: "eval", name: "a.pdf" }, { kind: "lens", name: "평가 기준 · 지표정의" }]).text,
    unitUsedChip([]).title,
  ];
  for (const s of all) for (const w of CARD_WORDS) assert.ok(!s.includes(w), `「${s}」에 「${w}」`);
});

test("앞뒤 단추: 지표면 앞 지표·다음 지표", () => {
  assert.equal(UNIT_WORDS.prev, "앞 지표");
  assert.equal(UNIT_WORDS.next, "다음 지표");
  assert.equal(unitSibName("prev", "SG-3", "동반성장 추진계획"), "앞 지표 SG-3 동반성장 추진계획");
  assert.equal(unitSibName("next", "SG-4", "성과"), "다음 지표 SG-4 성과");
});

test("더보기 설명: 지표 메뉴에 있는 항목 이름만", () => {
  assert.equal(unitMenuTitle(["HWPX(개조식)", "지표 설정", "글꼴 안내"]), "더보기 — HWPX(개조식)·지표 설정·글꼴 안내");
  assert.equal(unitMenuTitle([]), "더보기");
});

test("반영 칩: 지표 파일(eval) 수·평가 기준, 없으면 과제 원장만", () => {
  const used = unitUsedChip([{ kind: "eval", name: "결과.hwpx" }, { kind: "eval", name: "공통.pdf" }, { kind: "lens", name: "평가 기준 · 지표정의" }]);
  assert.deepEqual(used, { text: "반영: 자료 2", title: "자료: 결과.hwpx, 공통.pdf\n평가 근거:\n평가 기준 · 지표정의", any: true });
  const none = unitUsedChip(undefined);
  assert.equal(none.text, "반영: 과제 원장만");
  assert.equal(none.any, false);
});

test("요청 칸 초안 근거 줄: 확정 매칭 과제 원장 + 자료 수(전년 절·주요사업 초안 없음)", () => {
  assert.equal(unitSelectionLine(3), "확정 매칭 과제 원장 · 자료 3건");
});

test("이음매: 작업대가 지표면 지표 글, 카드면 예전 글(원문 대조)", () => {
  const ws = src("components/reports/draft-workspace.tsx");
  assert.match(ws, /const isUnit = isUnitKey\(props\.uid\);/);
  for (const s of ['"앞 과제" : "다음 과제"', '"같은 보고서의 다른 과제"', '"과제별 초안 더보기"', '"더보기 — 카드 보기·보고서에서 보기·HWPX 내려받기"', '"근거 자료 — 전년 보고서 절·평가 기준·카드 전용 자료·보고서 추가자료 고르기"']) assert.ok(ws.includes(s), s);
  assert.match(ws, /<SibLink sib=\{props\.prev\} dir="prev" unit=\{isUnit\} \/>/);
  // 더보기는 지표 열쇠를 넘김(2026-12-07부터 「분량 보강 다시」 동작 인자가 더해져 여러 줄)
  assert.match(ws, /<MoreMenu\s+items=\{props\.menu\}\s+unit=\{isUnit\}/);
  // 여러 안 진행 줄도 지표 근거로
  assert.match(ws, /\}, isUnit\);/);
});

test("이음매: 지표면 요청 칸 📎·끌어 놓기 없음(카드 자료 올리기를 부르지 않음), 카드면 그대로", () => {
  const dc = src("components/reports/draft-compose.tsx");
  assert.match(dc, /const isUnit = isUnitKey\(props\.uid\);/);
  assert.match(dc, /attach=\{isUnit \? undefined : \{ accept: ATTACH_ACCEPT/);
  assert.ok(dc.includes("파일 첨부 — 카드 전용 자료로 올려 고른 근거에 넣음"));
  assert.ok(dc.includes('if (!props.canWrite || isUnit || !e.dataTransfer.types.includes("Files")) return;'));
  assert.ok(dc.includes("if (!props.canWrite || isUnit || !e.dataTransfer.files.length) return;"));
  assert.ok(dc.includes("if (!props.canWrite || isUnit) return;"));
  // 카드 글 그대로
  for (const s of ["경영관리는 구성안에서 이 카드가 맡을 평가내용·대주제·절을 먼저 정한 뒤 집필합니다.", "넣을 근거 — 원장 카드는 늘 넣음", '"이 과제를 맡은 부서나 성과관리팀이 초안을 만듭니다."', '"카드 자료"', '"카드 전용 자료"'])
    assert.ok(dc.includes(s), s);
  assert.match(dc, /selectionLine\(sel, isUnit\)/);
  assert.match(dc, /unit=\{isUnit\} \/>/);
  assert.match(dc, /isUnit,\n {4}\);/);
});

test("이음매: 근거 자료 창은 지표면 전년 절 칸을 감추고 원장 머리를 지표 말로", () => {
  const wb = src("components/reports/draft-workbench.tsx");
  assert.ok(wb.includes('head(isUnit ? UNIT_WORDS.ledgerHead : "과제관리카드(원장)", "늘 넣음")'));
  assert.ok(wb.includes("{!isUnit && ("));
  assert.ok(wb.includes("selectionLine = (sel: DraftSelection, unit = false) => unit ? unitSelectionLine(sel.count) : `카드 · 첨부"));
});

test("이음매: 자료 화면은 옛 재료 크기 식(materialSizes·materialMeter·ledgerChars·loadSentChars)을 쓰지 않고 지표별 요청 크기(UnitEstimate)를 씀", () => {
  const old = /materialSizes|materialMeter|MaterialMeter|ledgerChars|loadSentChars|sizeRows/;
  for (const p of [
    "components/evals/file-area.tsx",
    "components/evals/file-row.tsx",
    "components/evals/files-peek.tsx",
    "components/evals/size-meter.tsx",
    "components/evals/match-peek.tsx",
    "components/evals/size-preview.tsx",
    "components/evals/scope-pick.tsx",
    "app/(app)/evals/page.tsx",
    "app/(app)/evals/[unit]/page.tsx",
    "app/(app)/evals/settings/page.tsx",
  ])
    assert.ok(!old.test(src(p)), `${p}: 옛 재료 크기 식`);
  assert.match(src("app/(app)/evals/[unit]/page.tsx"), /loadKindEstimates\(supabase, kind, EVAL_YEAR, undefined, \[unitId\]\)/, "작업대는 그 지표 하나만 어림");
  assert.match(src("app/(app)/evals/size-cell.tsx"), /loadKindEstimates\(supabase, kind, EVAL_YEAR\)/, "목록은 평가구분 전체");
  assert.match(src("app/(app)/evals/page.tsx"), /<Suspense fallback=[\s\S]*?<SizeCell /, "재료 크기 칸만 늦게 그림");
  assert.doesNotMatch(src("app/(app)/evals/page.tsx"), /estimates\b/, "목록은 어림을 await하지 않음");
  assert.match(src("components/evals/files-peek.tsx"), /<SizeMeter est=\{estimate\} \/>/);
  assert.match(src("components/evals/match-peek.tsx"), /<SizeMeter est=\{estimate\} \/>/);
});

test("이음매: 도구줄·미리보기·할 일은 지표면 unit 인자로 지표 글, 카드 글은 그대로", () => {
  const page = src("app/(app)/evals/[unit]/page.tsx");
  assert.match(page, /<ReportToolbar [^\n]*broken=\{Boolean\(brokenSpec\)\} unit=\{label\} \/>/, "지표 화면 표지 + 범위 칩의 공식 번호(2026-12-07 — 칩 겹침)");
  assert.match(page, /<ReportCardPreview [^\n]*broken=\{brokenSpec\} unit \/>/);
  const tb = src("app/(app)/reports/cards/[uid]/report-card-toolbar.tsx");
  assert.ok(tb.includes('반영: {usedParts.length ? usedParts.join(" · ") : "카드만"}'));
  assert.ok(tb.includes("const unitChip = unit ? unitUsedChip(spec.sources) : null;"));
  const pv = src("app/(app)/reports/cards/[uid]/report-card-preview.tsx");
  assert.ok(pv.includes('unit ? UNIT_WORDS.previewEmpty : "이 과제를 맡은 부서나 성과관리팀이 만듭니다."'));
  assert.ok(pv.includes('unit ? UNIT_WORDS.previewBroken : "이 과제를 맡은 부서나 성과관리팀이 다시 만들어야 합니다."'));
  const turns = src("components/reports/draft-turns.tsx");
  assert.ok(turns.includes('{unit ? UNIT_WORDS.todoLink : "카드에서 실적 반영"}'));
});
