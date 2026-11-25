// 평가구분 지표 초안 틀 결함(2026-11-25 C2 r3·점검기 data/evals/cmp/check-frame.py — git 밖): 절 표지가 대주제마다 가부터, 괄호 짝이 맞는 줄 — 표본 a3의 결함 모양을 더미 글로 재현해 0을 고정.
// 경영관리(평가구분 표지 없음)는 예전 출력 그대로인지도 함께 봄
import assert from "node:assert/strict";
import { test } from "node:test";
import { type BlockOutput, cleanBlocks } from "../reports/blocks.ts";
import type { Composition, PlanBlock } from "../reports/composition.ts";
import { cleanMgComposition, renumberMgMarks } from "../reports/mg-outline.ts";
import type { MgPart } from "../reports/mg-types.ts";
import { sectionMarkdown } from "../reports/section-md.ts";
import { type ReportSectionSpec, cleanLine } from "../reports/section.ts";

const MARKS = "가나다라마바사아자차카타파하";
/** check-frame.py ①과 같은 셈: 대주제마다 가부터가 아닌 절 열쇠 */
const markBad = (parts: readonly MgPart[]) => {
  const seen = new Map<string, number>();
  return parts.flatMap((p) => {
    if (!p.mark) return [];
    const t = `${p.evalNo}.${p.themeNo}`;
    const i = seen.get(t) ?? 0;
    seen.set(t, i + 1);
    return p.mark === MARKS[i] ? [] : [p.key];
  });
};
/** check-frame.py ②와 같은 셈: ( ) · 「 」 · 【 】 짝이 안 맞는 줄 */
const unbalanced = (md: string) => md.split("\n").filter((ln) => [["(", ")"], ["「", "」"], ["【", "】"]].some(([a, b]) => ln.split(a).length !== ln.split(b).length));

const blk = (b: Partial<BlockOutput> & { kind: string }): BlockOutput => ({ label: "", title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", evidence: "", figures: [], ...b }) as BlockOutput;
const cell = (head: string, bullets: string[], tag = "", note = "") => ({ head, tag, bullets, note });

test("절 표지 다시 매기기(renumberMgMarks — a3 CE-2·CE-6 모양): 대주제마다 가부터, 블록 at·coverage.part도 새 열쇠로, 이미 맞으면 같은 구성안", () => {
  // 구성안 AI 답: CE-2형(1.1가 1.2나 2.1가 2.2나 2.3다 2.4라) + CE-6형(같은 대주제 1.1가·나·다 다음 2.1라 2.2마)
  const raw = (evalNo: number, themeNo: number, mark: string) => ({ evalNo, themeNo, mark, themeTitle: `대주제 ${themeNo}`, title: `${mark} 절`, story: "", why: "", chip: "" });
  const parts = [raw(1, 1, "가"), raw(1, 2, "나"), raw(2, 1, "가"), raw(2, 2, "나"), raw(2, 3, "다"), raw(3, 1, "가"), raw(3, 1, "나"), raw(3, 1, "다"), raw(4, 1, "라"), raw(4, 2, "마")];
  const out = { message: "", points: [], parts, materials: [], blocks: parts.map((_, i) => ({ part: i + 1, kind: "bullets", variant: "", label: "추진내용", purpose: "목적", cells: 1, materials: [], figures: [] })), conflicts: [], splitAxis: "", coverage: [] };
  const old = cleanMgComposition(out as never, "", new Set(), { indicator: "지표", prior: [] }, { parts: 16, blocks: 48 }).composition;
  assert.deepEqual(markBad(old.mg!.parts), ["1.2.나", "2.2.나", "2.3.다", "4.1.라", "4.2.마"], "예전(경영관리·절 다시 짜기): AI 표지 그대로");
  const now = cleanMgComposition(out as never, "", new Set(), { indicator: "지표", prior: [], renumberMarks: true }, { parts: 16, blocks: 48 }).composition;
  assert.deepEqual(markBad(now.mg!.parts), [], "평가구분 전체 구성안: 0");
  assert.deepEqual(now.mg!.parts.map((p) => p.key), ["1.1.가", "1.2.가", "2.1.가", "2.2.가", "2.3.가", "3.1.가", "3.1.나", "3.1.다", "4.1.가", "4.2.가"]);
  assert.deepEqual(now.blocks.map((b) => b.at), now.mg!.parts.map((p) => p.key), "블록이 새 열쇠를 따라감");
  assert.deepEqual(now.mg!.parts.map((p) => p.title), old.mg!.parts.map((p) => p.title), "절 제목·순서는 그대로");
  // coverage.part 열쇠도 바뀜, 이미 맞는 구성안은 같은 객체
  const c = { ...old, mg: { ...old.mg!, coverage: [{ item: 4, state: "씀" as const, part: "4.2.마", why: "" }] } } as Composition;
  assert.equal(renumberMgMarks(c).mg!.coverage![0].part, "4.2.가");
  assert.equal(renumberMgMarks(now), now);
  const body = { ...now, mg: { ...now.mg!, parts: now.mg!.parts.map((p) => ({ ...p, mark: "" })) }, blocks: [] as PlanBlock[] } as Composition;
  assert.equal(renumberMgMarks(body), body, "표지 없는 대주제 본문은 그대로");
});

test("괄호 짝(a3 SG-1·CE-6·CE-2 모양): 2단 라벨 표 하위 라벨·수치 표 열 머리·인용 출처가 평가구분에서는 잘리거나 괄호를 잃지 않음 — 개조식 원고 줄 0, 경영관리는 표 칸만 예전 그대로(인용 출처는 2026-11-25부터 같은 규칙)", () => {
  const ladder = blk({ kind: "table", variant: "ladder", cells: [cell("② 공정거래·판로 기반 강화", ["담당 판로팀(시범구매 부서KPI 반영)"], "②-1 공공·해외 판로개척(중소기업 판로지원)"), cell("② 공정거래·판로 기반 강화", ["담당 회계팀"], "②-2 신속·안전한 대금지급(결제환경 개선)")] });
  const grid = blk({ kind: "table", variant: "", items: ["성과목표", "실행과제(계획)", "연계 전략과제·수행부서(’27~’31 중장기 계획 기준)"], cells: [cell("1", ["과제 A", "전략과제 1"]), cell("2", ["과제 B", "전략과제 2"])] });
  const quote = blk({ kind: "quotes", cells: [cell("기관장", ["지속가능성이 중요하다"], "", "’25년, 이사회 발언(2025년도 체크리스트 답변서)"), cell("이사", ["현장 의견을 듣는다"], "", "(’25년 제3차 이사회)")] });
  const md = (unit: boolean) => {
    const blocks = cleanBlocks([ladder, grid, quote], cleanLine, () => true, { mg: true, ...(unit ? { unit: true } : {}) }).blocks;
    const part: MgPart = { key: "1.1.가", evalNo: 1, evalTitle: "평가내용", themeNo: 1, themeTitle: "대주제", mark: "가", title: "절", story: "", why: "" };
    const spec: ReportSectionSpec = { version: 3, card: { id: "SG-91", taskNo: "SG-91", title: "더미" }, business: { no: 0, name: "더미" }, task: { no: "SG-91", title: "더미", bp: false }, sub: { mark: "", title: "더미", markers: [] }, rows: [], blocks, story: "", results: [], caption: "", module: 1, mg: { indicator: "더미", parts: [part], at: blocks.map(() => part.key) }, ...(unit ? { ev: { cards: [] } } : {}) } as ReportSectionSpec;
    return sectionMarkdown(spec).md;
  };
  const old = unbalanced(md(false));
  assert.ok(old.some((l) => l.includes("판로개척(중소기업")) && old.some((l) => l.includes("중장기 계획 기준 |")), `경영관리 표 칸 자르기는 예전 그대로 — ${old.length}줄`);
  assert.ok(!old.some((l) => l.includes("답변서")) && md(false).includes("(’25년, 이사회 발언(2025년도 체크리스트 답변서))"), "경영관리 인용 출처도 안쪽 괄호 짝을 지키고 겉 괄호를 씌움");
  const now = md(true);
  assert.deepEqual(unbalanced(now), [], now);
  assert.ok(now.includes("(’25년 제3차 이사회)") && !now.includes("((’25년"), "겉 괄호가 짝인 출처는 예전처럼 한 겹만");
});

test("인용 출처 괄호(경영관리·주요사업·평가구분 같은 규칙 — 2026-11-25): 「…(…)」로 끝나는 출처만 예전과 달라지고 나머지는 예전 글 그대로", () => {
  const quote = (note: string) => blk({ kind: "quotes", cells: [cell("기관장", ["지속가능성이 중요하다"], "", note)] });
  const mgMd = (note: string) => {
    const blocks = cleanBlocks([quote(note)], cleanLine, () => true, { mg: true }).blocks;
    const part: MgPart = { key: "1.1.가", evalNo: 1, evalTitle: "평가내용", themeNo: 1, themeTitle: "대주제", mark: "가", title: "절", story: "", why: "" };
    return sectionMarkdown({ version: 3, card: { id: "MG-91", taskNo: "경영관리1/1-가", title: "더미" }, business: { no: 0, name: "더미" }, task: { no: "1-가", title: "더미", bp: false }, sub: { mark: "", title: "더미", markers: [] }, rows: [], blocks, story: "", results: [], caption: "", module: 1, mg: { indicator: "더미", parts: [part], at: blocks.map(() => part.key) } } as ReportSectionSpec).md;
  };
  const bizMd = (note: string) => {
    const blocks = cleanBlocks([quote(note)], cleanLine, () => true).blocks;
    return sectionMarkdown({ version: 3, card: { id: "B-91", taskNo: "주요사업1/1-가", title: "더미" }, business: { no: 1, name: "더미" }, task: { no: "1-가", title: "더미", bp: false }, sub: { mark: "", title: "더미", markers: [] }, rows: [], blocks, story: "", results: [], caption: "", module: 1 } as ReportSectionSpec).md;
  };
  for (const md of [mgMd, bizMd]) {
    // 바뀌는 것: 끝 「)」가 안쪽 괄호 짝(예전에는 지워 「(…발언(…답변서)」로 짝이 어긋남)
    assert.ok(md("’25년, 이사회 발언(체크리스트 답변서)").includes("(’25년, 이사회 발언(체크리스트 답변서))"));
    // 예전 그대로: 겉 괄호가 짝인 출처·괄호 없는 출처·짝 없는 앞 「(」·끝 「)」
    assert.ok(md("(’25년 제3차 이사회)").includes("(’25년 제3차 이사회)") && !md("(’25년 제3차 이사회)").includes("((’25년"));
    assert.ok(md("’25년 제3차 이사회").includes("(’25년 제3차 이사회)"));
    assert.ok(md("(’25년 제3차 이사회").includes("(’25년 제3차 이사회)") && !md("(’25년 제3차 이사회").includes("((’25년"));
    assert.ok(md("’25년 제3차 이사회)").includes("(’25년 제3차 이사회)") && !md("’25년 제3차 이사회)").includes("이사회))"));
  }
});
