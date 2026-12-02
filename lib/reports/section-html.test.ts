// section-html.ts 직접 시험(바이트 동일 시험은 section.test.ts·split-axes.test.ts가 봄 — 여기는 겹치지 않는 분기):
// 옛 v1·v2 모양(사다리·인용 상자·메시지 띠·우수사례·3칸 성과)·막대(miniChartHtml)·markRoots·머리 생략·경영관리 평가내용/대주제 이어쓰기와 지적개선 표지·내려받기 문서.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { BLOCK_KINDS, type Block, VARIANTS } from "./blocks.ts";
import type { MgPart } from "./mg-types.ts";
import { type Diagram, type LadderRow, type ReportSectionSpec, readSection } from "./section.ts";
import { REPORT_CSS } from "./section-css.ts";
import { REPORT_DOC_CSP, REPORT_DOC_CSP_META } from "./doc-csp.ts";
import { REPORT_DOC_SCRIPT, blockHtml, blocksSampleHtml, markRoots, miniChartHtml, sectionBodyHtml, sectionDocument, sectionHtml } from "./section-html.ts";

const B = (kind: Block["kind"], label: string, over: Partial<Block> = {}): Block => ({ kind, label, title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", ...over });
const none: Diagram = { type: "none", title: "", rows: [], steps: [], actions: [] };
const row = (label: LadderRow["label"], bullets: string[], over: Partial<LadderRow> = {}): LadderRow => ({ label, bullets, diagram: none, ...over });
const base = (over: Partial<ReportSectionSpec> = {}): ReportSectionSpec => ({ version: 1, card: { id: "주요사업1/1-가", taskNo: "1-가", title: "과제 <제목>" }, business: { no: 1, name: "전파&진흥" }, task: { no: "1-1", title: "실행과제", bp: false }, sub: { mark: "가", title: "소항목", markers: [] }, rows: [], results: [], caption: "", module: 1, ...over });

test("markRoots: 맨 위 요소마다 속성을 더하고, 짝 없는 태그·스스로 닫는 태그는 깊이를 바꾸지 않음", () => {
  assert.equal(markRoots("<p>a</p><div><p>b</p></div>", 'data-x="1"'), '<p data-x="1">a</p><div data-x="1"><p>b</p></div>');
  assert.equal(markRoots("<br><p>a</p>", "d"), "<br d><p d>a</p>");
  assert.equal(markRoots('<svg><path d="M0"/></svg><p>x</p>', "d"), '<svg d><path d="M0"/></svg><p d>x</p>');
  assert.equal(markRoots("", "d"), "");
  assert.equal(markRoots("글만", "d"), "글만");
  // 짝이 안 맞는 닫는 태그가 깊이를 음수로 만들지 않음
  assert.equal(markRoots("</p><p>a</p>", "d"), "</p><p d>a</p>");
});

test("miniChartHtml: 마지막 막대만 진하게, 자리표시 값은 점선 빈 막대+확인, 한글 단위 값은 앞 숫자로 높이, 배지·제목", () => {
  const html = miniChartHtml({ title: "제목 <A>", series: [{ label: "’24", value: "10" }, { label: "’25", value: "20" }], badge: "+100%" });
  assert.match(html, /<figcaption>제목 &lt;A&gt;<span class="k-chart__badge" aria-hidden="true">\+100%<\/span><\/figcaption>/);
  assert.equal(html.match(/fill="#d7d8d7"/g)?.length, 1);
  assert.equal(html.match(/fill="#7e7f7e"/g)?.length, 1);
  assert.match(html, /aria-label="제목 &lt;A&gt;: ’24 10, ’25 20 \(\+100%\)"/);
  const hole = miniChartHtml({ title: "", series: [{ label: "’24", value: "5" }, { label: "’25", value: "【확인: 올해 값】" }], badge: "" });
  assert.match(hole, /stroke-dasharray="2 1\.5"/);
  assert.match(hole, />확인</);
  assert.ok(!hole.includes("<figcaption>"), "제목·배지 없으면 캡션 없음");
  // 3천만원처럼 단위가 붙은 값, 값이 모두 0이어도 최소 높이로 그려짐
  const unit = miniChartHtml({ title: "", series: [{ label: "a", value: "3천만원" }, { label: "b", value: "없음" }], badge: "" });
  assert.equal(unit.match(/<rect/g)?.length, 2);
  assert.match(unit, />3천만원</);
});

test("v1 모양: 대상사업·실행과제·소항목 머리, 사다리 행(막대가 있으면 두 칸), 추진성과 불릿, 모든 글 이스케이프", () => {
  const spec = base({ rows: [row("추진배경", ["배경 <b>"]), row("추진실적", ["실적"], { chart: { title: "", series: [{ label: "a", value: "1" }], badge: "" } })], results: ["성과 & 결과"], caption: "표 이름" });
  const html = sectionBodyHtml(spec);
  assert.match(html, /<p class="k-biz"><span class="k-biz__no">대상사업1<\/span><span>전파&amp;진흥<\/span><\/p>/);
  assert.match(html, /<span class="k-task__no">1-1<\/span><span class="k-task__t">실행과제<\/span>/);
  assert.match(html, /<h5 class="k-sub">가\. 소항목<\/h5>/);
  assert.match(html, /<caption class="sr">표 이름<\/caption>/);
  assert.match(html, /<th scope="row">추진배경<\/th>/);
  assert.ok(html.includes("배경 &lt;b&gt;") && !html.includes("<b>"));
  assert.match(html, /<div class="k-row2"><div>[\s\S]*<\/div><figure class="k-chart">/);
  assert.ok(html.includes("성과 &amp; 결과"));
  // 사다리 캡션 기본값
  assert.match(sectionBodyHtml(base({ rows: [row("추진배경", ["a"])] })), /<caption class="sr">소항목 추진 내용<\/caption>/);
});

test("v1 모양: BP·지적개선 마커, 도식 5종(전후 비교·단계·시기·카드·행동표)이 행 안에 그려지고 카드는 현황·배경에서 ✚로 잇고 4장까지", () => {
  const dg = (over: Partial<Diagram>): Diagram => ({ ...none, ...over });
  const steps = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `단계${i + 1}`, bullets: [`항목${i + 1}`], note: i === 0 ? "비고" : "" }));
  const spec = base({
    task: { no: "1-1", title: "실행과제", bp: true },
    sub: { mark: "가", title: "소항목", markers: ["지적개선", "신규"] },
    rows: [
      row("현황 및 문제점", [], { diagram: dg({ type: "card_grid", steps: steps(5) }) }),
      row("추진방향", [], { diagram: dg({ type: "card_grid", steps: steps(2) }) }),
      row("추진내용", ["a"], { diagram: dg({ type: "before_after", title: "전후", rows: [{ key: "구분1", before: ["전"], after: ["후"] }, { key: "구분2", before: ["전2"], after: ["후2"] }] }) }),
      row("추진노력", [], { diagram: dg({ type: "process_flow", steps: steps(3) }) }),
      row("추진실적", [], { diagram: dg({ type: "timeline", steps: steps(2) }) }),
      row("추진배경", [], { diagram: dg({ type: "action_table", actions: [{ effort: "노력", result: "성과" }] }) }),
    ],
  });
  const html = sectionBodyHtml(spec);
  assert.match(html, /mk--bp/);
  assert.match(html, /mk--dark">지적개선/);
  assert.match(html, /mk--new">신규/);
  assert.equal(html.match(/class="k-card"/g)?.length, 4 + 2, "카드 격자는 4장까지");
  assert.equal(html.match(/k-join/g)?.length, 3 + 0, "현황 행만 ✚(3개)");
  assert.equal(html.match(/<td class="k-ba__arrow" rowspan="2">/g)?.length, 1);
  assert.match(html, /class="k-proc" style="grid-template-columns:repeat\(3,1fr\)"/);
  assert.match(html, /aria-current="step"/);
  assert.match(html, /\(당해연도\)/);
  assert.match(html, /<td>노력<\/td><td>성과<\/td>/);
});

test("v2 모양: 인용 상자(하나면 --one·출처 괄호 정리), 메시지 띠는 추진배경 다음, 우수사례, 3칸 추진성과", () => {
  const spec = base({
    version: 2,
    context: [{ chip: "정부", title: "정책 <A>", quote: "인용문", cite: "(출처 2025)" }],
    banner: "메시지 띠",
    rows: [row("추진배경", ["배경"]), row("추진내용", ["내용"])],
    cases: [{ tab: "", title: "사례", items: ["사례 내용"] }],
    resultCards: [{ tag: "정량", headline: "머리", figure: "10%" }, { tag: "", headline: "머리2", figure: "20%" }],
    results: ["성과"],
  });
  const html = sectionBodyHtml(spec);
  assert.match(html, /class="k-ctx k-ctx--one"/);
  assert.match(html, /<span class="k-tag">정부<\/span>정책 &lt;A&gt;/);
  assert.match(html, /<li>“인용문”<span class="k-small">\(출처 2025\)<\/span><\/li>/);
  assert.ok(html.indexOf("추진배경") < html.indexOf("k-banner") && html.indexOf("k-banner") < html.indexOf("추진내용"));
  assert.match(html, /k-case__tab">우수사례</, "탭 이름이 비면 우수사례");
  assert.match(html, /repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(html, /\[정량\] 머리/);
  assert.match(html, /k-result__body k-result__body--cards/);
  // 두 상자면 연결선으로 잇고 --one 아님, 추진배경 행이 없으면 띠가 맨 앞
  const two = sectionBodyHtml({ ...spec, context: [spec.context![0], { chip: "", title: "둘째", quote: "q", cite: "" }], rows: [row("추진내용", ["내용"])] });
  assert.ok(!two.includes("k-ctx--one") && two.includes("k-ctx__link"));
  assert.ok(two.indexOf("k-banner") < two.indexOf("k-ladder") + 400);
});

test("v1/v2: 빈 spec은 머리만 그리고 사다리·성과·인용은 만들지 않음", () => {
  const html = sectionBodyHtml(base());
  assert.ok(!html.includes("k-ladder") && !html.includes("k-result") && !html.includes("k-ctx"));
  assert.ok(html.includes("k-biz") && html.includes("k-task") && html.includes("k-sub"));
});

test("머리 생략: task는 대상사업 상자만 빼고, sub는 대상사업·실행과제 띠를 모두 뺌, 대상사업 머리 지도는 all일 때만", () => {
  const spec = base({ rows: [row("추진배경", ["a"])] });
  const task = sectionBodyHtml(spec, [], { head: "task" });
  assert.ok(!task.includes("k-biz") && task.includes("k-task"));
  const sub = sectionBodyHtml(spec, [], { head: "sub" });
  assert.ok(!sub.includes("k-biz") && !sub.includes("k-task") && sub.includes("k-sub"));
  assert.match(sectionBodyHtml(spec, [], { bizMap: "<div class='map'></div>" }), /<\/p>\n<div class='map'><\/div>/);
  assert.ok(!sectionBodyHtml(spec, [], { head: "task", bizMap: "<div class='map'></div>" }).includes("class='map'"));
});

test("v3 블록 목록: 블록 순번 표지(blockMarks)·고치기 표지(editMarks)는 v3일 때만, 추진성과 표지는 resultMark일 때만", () => {
  const spec = base({ version: 3, blocks: [B("bullets", "추진내용", { items: ["한 줄"] })], results: ["성과"] });
  const plain = sectionHtml(spec);
  assert.ok(!plain.includes("data-block") && !plain.includes("data-t=") && !plain.includes("data-result"));
  const marked = sectionHtml(spec, [], { blockMarks: true, editMarks: true, resultMark: true });
  assert.match(marked, /data-block="0"/);
  assert.match(marked, /data-t="/);
  assert.match(marked, /data-result/);
  // v1 spec에 editMarks를 줘도 표지 없음(출력 동일)
  const v1 = base({ rows: [row("추진배경", ["a"])] });
  assert.equal(sectionHtml(v1, [], { editMarks: true }), sectionHtml(v1));
  // 부르고 나면 고치기 상태가 남지 않음
  assert.equal(sectionHtml(spec), plain);
});

const part = (evalNo: number, themeNo: number, mark: string, over: Partial<MgPart> = {}): MgPart => ({ key: `${evalNo}.${themeNo}.${mark || "0"}`, evalNo, evalTitle: `평가${evalNo}`, themeNo, themeTitle: `대주제${themeNo}`, mark, title: mark ? `절${mark}` : "", story: "", why: "", ...over });
const mgSpec = (parts: MgPart[], over: Partial<ReportSectionSpec> = {}, mgOver: Partial<NonNullable<ReportSectionSpec["mg"]>> = {}): ReportSectionSpec =>
  base({ version: 3, task: { no: "9-1", title: "과제", bp: false }, sub: { mark: "", title: "과제", markers: [] }, blocks: parts.map((p) => B("bullets", "추진내용", { items: [`내용${p.key}`] })), results: [], mg: { indicator: "지표", parts, at: parts.map((p) => p.key), ...mgOver }, ...over });

test("경영관리: 평가내용 상자 → 대주제 띠 → 절 제목 순으로, 바뀔 때만 다시 그리고 표지 없는 절은 절 제목 없이 본문", () => {
  const html = sectionBodyHtml(mgSpec([part(1, 1, "가"), part(1, 1, "나"), part(1, 2, ""), part(2, 1, "가")]));
  assert.equal(html.match(/class="k-biz__no">평가내용/g)?.length, 2);
  assert.equal(html.match(/<h4 class="k-task">/g)?.length, 3);
  assert.equal(html.match(/<h5 class="k-sub">/g)?.length, 3, "표지 없는 절은 절 제목 없음");
  assert.ok(html.includes("내용1.2.0"));
});

test("경영관리: 마커(BP·지적개선·신규)는 첫 대주제 띠에, 지적개선은 finding 절의 대주제 띠로 옮겨 한 번만", () => {
  const parts = [part(1, 1, "가"), part(1, 2, "가"), part(1, 2, "나")];
  const spec = mgSpec(parts, { task: { no: "9-1", title: "과제", bp: true }, sub: { mark: "", title: "과제", markers: ["지적개선", "신규"] } });
  const first = sectionBodyHtml(spec);
  const themes = first.split(/(?=<h4 class="k-task">)/).slice(1);
  assert.ok(themes[0].includes("mk--bp") && themes[0].includes("지적개선") && themes[0].includes("신규"), "필드가 없으면 첫 띠에 모두");
  assert.ok(!themes[1].includes("mk--"));
  const moved = sectionBodyHtml({ ...spec, mg: { ...spec.mg!, finding: ["1.2.나"] } });
  const mt = moved.split(/(?=<h4 class="k-task">)/).slice(1);
  assert.ok(mt[0].includes("mk--bp") && mt[0].includes("신규") && !mt[0].includes("지적개선"));
  assert.equal((moved.match(/지적개선/g) ?? []).length, 1);
  assert.ok(mt[1].includes("지적개선"), "finding 절의 대주제 띠에");
  // 지적개선 마커가 없으면 finding이 있어도 표지 없음
  assert.ok(!sectionBodyHtml(mgSpec(parts, {}, { finding: ["1.2.나"] })).includes("지적개선"));
});

test("경영관리 이어쓰기(mgCont): 앞 과제와 같은 평가내용이면 상자를, 같은 대주제면 띠도 안 그리고 마커는 다음 띠·절 제목에", () => {
  const parts = [part(1, 1, "가"), part(1, 1, "나"), part(1, 2, "가")];
  const spec = mgSpec(parts, { sub: { mark: "", title: "과제", markers: ["신규"] } });
  const evalOnly = sectionBodyHtml(spec, [], { mgCont: { eval: true, theme: false } });
  assert.ok(!evalOnly.includes("평가내용1") && evalOnly.includes("대주제1") && evalOnly.includes("대주제2"));
  const both = sectionBodyHtml(spec, [], { mgCont: { eval: true, theme: true } });
  assert.ok(!both.includes("평가내용1") && !both.includes("대주제1"));
  assert.ok(both.includes("대주제2"));
  const mark = both.match(/mk--new/g)?.length;
  assert.equal(mark, 1, "마커는 한 번");
  assert.ok(both.indexOf("mk--new") < both.indexOf("대주제2"), "첫 절 제목에 붙음");
});

test("경영관리: 절에 블록이 없거나 at이 어긋나도 깨지지 않음", () => {
  const spec = mgSpec([part(1, 1, "가"), part(1, 1, "나")]);
  const html = sectionBodyHtml({ ...spec, mg: { ...spec.mg!, at: ["1.1.가", "없는 절"] } });
  assert.ok(html.includes("절가") && html.includes("절나"));
  assert.ok(html.includes("내용1.1.가") && !html.includes("내용1.1.나"));
});

test("blockHtml·blocksSampleHtml: 블록 하나와 견본 문서(제목·성과 없이 블록만)", () => {
  const b = B("bullets", "추진내용", { items: ["견본 글"] });
  const marks = (unknown: string[], weak: string[] = []) => Object.assign(new Set(unknown), { weak: new Set(weak) });
  assert.ok(blockHtml(b, marks([])).includes("견본 글"));
  assert.ok(blockHtml(b, marks([], ["견본 글"])).includes("k-weak"), "근거 약한 문장은 옅은 점선");
  assert.ok(!blockHtml(b, marks([])).includes("k-weak"));
  assert.ok(blockHtml(B("bullets", "x", { items: ["수치 12.5% 기록"] }), marks(["12.5%"])).includes("k-unv"), "모르는 숫자는 붉은 점선");
  const sample = blocksSampleHtml([b]);
  assert.match(sample, /^<div class="kca-dg-doc"><div class="k-paper"><div class="k-frame">/);
  assert.ok(sample.includes("견본 글") && !sample.includes("k-sub") && !sample.includes("k-result"));
  assert.ok(blocksSampleHtml([]).endsWith("</div></div></div>"));
});

test("sectionDocument: 제목·머리말(주요사업/경영관리 구분·모델·시각·없는 숫자 안내)이 이스케이프되고 외부 링크 없는 한 파일", () => {
  const biz = sectionDocument(base({ rows: [row("추진배경", ["a"])] }), ["12.5"], { year: 2026, generatedAt: "2026-10-17", model: "claude <x>" });
  assert.match(biz, /^<!doctype html>/);
  assert.match(biz, /<title>2026년도 경영실적보고서 초안 — 1-가 과제 &lt;제목&gt;<\/title>/);
  assert.match(biz, /\(주요사업\) 평가내용2 소항목 초안 · 과제관리카드 1-가 · AI 초안\(claude &lt;x&gt;\) · 2026-10-17 · 붉은 점선/);
  assert.ok(!/<link |src="http/.test(biz));
  const mg = sectionDocument(mgSpec([part(1, 1, "가")]));
  assert.match(mg, /\(경영관리\) 지표 초안 · 과제관리카드 1-가 · 초안<\/p>/);
  assert.ok(!mg.includes("붉은 점선"));
});

test("괄호 + 조사 묶음(2026-10-28): 「(…)」 바로 뒤 조사 1~2자는 .k-nb 한 덩어리 — 괄호 안 빈칸·긴 괄호·조사가 아닌 긴 말·괄호만은 그대로", () => {
  const html = blockHtml(B("bullets", "", { items: ["통합(’26.9.)에 맞춰 운영", "체계(AI)로, 정비", "기준(사후 검증)에 맞춤", "방안(가나다라마바사아자차카타파)에 따라", "통합(’26.9.)부터는 확대", "통합(’26.9.) 완료"] }), new Set());
  assert.match(html, /통합<span class="k-nb">\(’26\.9\.\)에<\/span> 맞춰/);
  assert.match(html, /체계<span class="k-nb">\(AI\)로<\/span>, 정비/);
  assert.equal(html.match(/k-nb/g)?.length, 2, "빈칸 든 괄호·12자 넘는 괄호·조사 셋 이상·괄호만은 묶지 않음");
  // 화면 글(태그를 걷은 글)은 그대로
  assert.ok(html.replace(/<[^>]+>/g, "").includes("통합(’26.9.)에 맞춰 운영"));
});

// 2026-10-28: 수치 띠(stats) = 2025 추진성과 행(굵은 테두리 상자 .k-result + 진회색 라벨 칸 + 굵은 불릿) — 큰 수치 칸 띠(.k-stat)는 버림
const statCell = (head: string, text: string, note = "", tag = "") => ({ head, tag, bullets: text ? [text] : [], note });
const statsB = (label: string, over: Partial<Block> = {}) => B("stats", label, { cells: [statCell("23.2%", "인명피해 감소", "’25년 기준"), statCell("【확인: ’26년 건수】", "검사 완료", "’26.12 확정 예정", "검사")], ...over });

test("수치 띠: 수치 띠만 있는 사다리 행은 표를 닫고 추진성과 상자(라벨 = 행 라벨), 칸마다 「문장(^시점 수치, 덧글)」 한 불릿", () => {
  const spec = base({ version: 3, blocks: [B("bullets", "추진내용", { items: ["내용"] }), statsB("추진성과")], results: [] });
  const html = sectionBodyHtml(spec);
  assert.match(html, /<\/table>\n<div class="k-result"><div class="k-result__label">추진성과<\/div><div class="k-result__body"><ul>/);
  assert.match(html, /<li>인명피해 감소\(<sup class="k-sup">’25년<\/sup><span class="k-nb">23\.2%<\/span>\)<\/li>/, "시점뿐인 덧글은 위첨자(「기준」 뺌)");
  assert.match(html, /<li><span class="k-tag">검사<\/span>검사 완료\(<span class="k-need"[^>]*>’26년 건수<\/span>, ’26\.12 확정 예정\)<\/li>/, "시점이 아닌 덧글은 수치 뒤");
  assert.ok(!html.includes("k-stat"), "큰 수치 칸 없음");
  assert.equal(html.match(/<th scope="row">/g)?.length, 1, "수치 띠 행은 사다리에 없음");
});

test("옆 막대(2026-10-29): 추진성과 상자 안 막대만 머리(figcaption)가 왼쪽 칸(k-chart--side) — 소항목 추진성과 막대·수치 띠 상자, 사다리 행 끝 막대와 홀로 놓인 막대(전폭·사다리 칸 단독)는 위 머리 그대로", () => {
  const head = { title: "지표", series: [{ label: "’25", value: "1" }, { label: "’26", value: "2" }], badge: "2배" };
  assert.match(miniChartHtml(head, true), /^<figure class="k-chart k-chart--side"><figcaption>지표<span class="k-chart__badge"/);
  assert.match(miniChartHtml(head), /^<figure class="k-chart"><figcaption>/);
  const sideOf = (html: string) => html.match(/<figure class="k-chart[^"]*">/g) ?? [];
  // 추진성과 막대(resultChart)
  assert.deepEqual(sideOf(sectionBodyHtml(base({ version: 3, blocks: [], results: ["성과"], resultChart: head }))), ['<figure class="k-chart k-chart--side">']);
  // 수치 띠 상자 안 막대 = 옆 배치, 사다리 행 끝 막대(도식·불릿 옆) = 위 머리
  const chart = B("chart", "추진성과", { title: "지표", series: head.series });
  assert.deepEqual(sideOf(sectionBodyHtml(base({ version: 3, blocks: [statsB("추진성과"), chart], results: [] }))), ['<figure class="k-chart k-chart--side">']);
  assert.deepEqual(sideOf(sectionBodyHtml(base({ version: 3, blocks: [B("bullets", "추진성과", { items: ["앞 글"] }), chart], results: [] }))), ['<figure class="k-chart">']);
  // 홀로 놓인 막대: 전폭 · 사다리 칸 단독
  assert.deepEqual(sideOf(sectionBodyHtml(base({ version: 3, blocks: [{ ...chart, label: "" }], results: [] }))), ['<figure class="k-chart">']);
  assert.deepEqual(sideOf(sectionBodyHtml(base({ version: 3, blocks: [chart], results: [] }))), ['<figure class="k-chart">']);
});

test("수치 띠: 끝 막대는 상자 안 오른쪽, 다른 블록과 같은 행이면 그 행 안 불릿 목록, 사다리 밖이면 「추진성과」 상자", () => {
  const chart = B("chart", "추진성과", { series: [{ label: "’24", value: "164명" }, { label: "’25", value: "126명" }] });
  const withChart = sectionBodyHtml(base({ version: 3, blocks: [statsB("추진성과"), chart], results: [] }));
  assert.match(withChart, /<div class="k-result__body k-result__body--chart"><div class="k-row2"><div><ul>.*<\/ul><\/div><figure class="k-chart k-chart--side">/);
  const mixed = sectionBodyHtml(base({ version: 3, blocks: [B("bullets", "추진성과", { items: ["앞 불릿"] }), statsB("추진성과")], results: [] }));
  assert.ok(!mixed.includes("k-result") && mixed.includes("<th scope=\"row\">추진성과</th>") && mixed.includes("인명피해 감소("), "같은 행의 다른 블록과 함께면 사다리 행 그대로");
  const full = sectionBodyHtml(base({ version: 3, blocks: [statsB("")], results: [] }));
  assert.match(full, /<div class="k-result"><div class="k-result__label">추진성과<\/div>/);
  const titled = sectionBodyHtml(base({ version: 3, blocks: [statsB("", { title: "올해 실적" })], results: [] }));
  assert.match(titled, /k-result__body k-result__body--cards"><p class="k-dg-title">올해 실적<\/p><ul>/, "제목이 있으면 세로로");
});

test("수치 띠: 소항목 추진성과 상자가 따로 있으면 상자를 두 번 그리지 않음 — 전폭 수치 띠는 「추진실적」 사다리 행, 라벨 행은 그대로", () => {
  const html = sectionBodyHtml(base({ version: 3, blocks: [B("bullets", "추진내용", { items: ["내용"] }), statsB("")], results: ["성과"] }));
  assert.equal(html.match(/k-result__label/g)?.length, 1);
  assert.match(html, /<th scope="row">추진내용<\/th><td><ul><li>내용<\/li><\/ul><\/td><\/tr><tr><th scope="row">추진실적<\/th><td><ul><li>인명피해 감소/, "앞 사다리 표에 이어 붙음");
  const labeled = sectionBodyHtml(base({ version: 3, blocks: [statsB("추진성과")], results: ["성과"] }));
  assert.equal(labeled.match(/k-result__label/g)?.length, 1);
  assert.ok(labeled.includes('<th scope="row">추진성과</th>'));
});

test("수치 띠 표지: 상자 하나가 블록 하나면 상자에 data-block, 고치기 표지는 칸 경로(덧글 위첨자는 원래 덧글), data-fit-row는 어림 행 수만큼", () => {
  const spec = base({ version: 3, blocks: [B("bullets", "추진내용", { items: ["내용"] }), statsB("추진성과")], results: [] });
  const html = sectionHtml(spec, [], { blockMarks: true, editMarks: true });
  assert.match(html, /<div data-block="1" class="k-result">/);
  assert.match(html, /<sup class="k-sup"><span class="k-t" data-t="blocks\.1\.cells\.0\.note" data-raw="’25년 기준">’25년<\/span><\/sup>/);
  assert.match(html, /data-t="blocks\.1\.cells\.0\.bullets\.0" data-raw="인명피해 감소"/);
  assert.match(html, /data-t="blocks\.1\.cells\.1\.head"/);
  const fit = sectionHtml(spec, [], { marks: true });
  assert.deepEqual([...fit.matchAll(/data-fit-row="(\d+)"/g)].map((m) => m[1]), ["0", "1"]);
});

// ───────────────────────── 되풀이 표시(2026-10-29 — repeat-figures.ts, k-rep)

const v3 = (blocks: Block[], over: Partial<ReportSectionSpec> = {}) => base({ version: 3, blocks, ...over });
// 값 + 단위는 k-rep 안에서 .k-nb 한 덩어리(2026-10-29 section-html numUnit — 좁은 칸에서 「340 / 건」으로 갈라지지 않게)
const REP_FIG = /<span class="k-rep" title="같은 수치 (\d+)곳 반복 — 한 곳만 남기고 다른 실적으로">(?:<span class="k-nb">)?([^<]*)(?:<\/span>)?<\/span>/g;

test("반복 수치: repeats일 때만 모든 자리를 k-rep으로 감쌈(강조 안·추진성과 상자 포함), 흔한 값·두 블록뿐인 값은 안 감쌈", () => {
  const spec = v3([B("bullets", "추진내용", { items: ["취약시설 **1,922곳** 관리, 무재해 0건·준수율 100%·3명"] }), B("bullets", "추진실적", { items: ["1,922곳 점검 · 0건 · 100% · 3명 · 45건"] })], { results: ["1,922곳 관리 · 0건 · 100% · 3명 · 45건"] });
  const off = sectionBodyHtml(spec);
  assert.doesNotMatch(off, /k-rep/, "옵션이 없으면 예전 출력");
  const on = sectionBodyHtml(spec, [], { repeats: true });
  const hits = [...on.matchAll(REP_FIG)].map((m) => [m[1], m[2]]);
  assert.deepEqual(hits, [["3", "1,922곳"], ["3", "1,922곳"], ["3", "1,922곳"]]);
  assert.match(on, /<b><span class="k-rep"[^>]*><span class="k-nb">1,922곳<\/span><\/span><\/b>/, "강조 안");
  // 반복이 없으면 repeats를 켜도 바이트까지 같음
  const plain = v3([B("bullets", "추진내용", { items: ["1,922곳 관리"] })], { results: ["12건"] });
  assert.equal(sectionBodyHtml(plain, ["12"], { repeats: true }), sectionBodyHtml(plain, ["12"]));
});

test("반복 문장: 불릿 전체를 옅은 k-rep--line으로, title에 다른 블록 이름 — 그 안 반복 수치·없는 숫자 표시도 함께 보임(k-rep 바깥, k-unv 안)", () => {
  const long = "지역 방송사 협업으로 재난방송 송출 체계를 1,922곳에 고도화";
  const spec = v3([B("bullets", "추진내용", { items: [long] }), B("bullets", "추진실적", { items: [long] })], { results: [`${long} 완료`] });
  const html = sectionBodyHtml(spec, ["1,922"], { repeats: true });
  assert.match(html, /<span class="k-rep k-rep--line" title="비슷한 문장이 추진실적·추진성과에도 있음">/);
  assert.match(html, /<span class="k-rep k-rep--line" title="비슷한 문장이 추진내용·추진실적에도 있음">/, "추진성과 상자 줄");
  // 겹침: 반복 수치(k-rep)가 바깥, 없는 숫자(k-unv)가 안 — 둘 다 남음
  assert.equal(html.match(/<span class="k-rep" title="같은 수치 3곳 반복[^"]*"><span class="k-nb"><span class="k-unv" title="카드에 없는 숫자 — 원자료로 확인">1,922<\/span>곳<\/span><\/span>/g)?.length, 3);
});

test("경영관리도 같은 렌더러: 두 절의 같은 수치(절 2개)를 감싸고, 내려받기 문서는 기본으로 켜 범례를 달고 한글 사본({ repeats: false })은 표시가 없음", () => {
  const p = (evalNo: number, themeNo: number, mark: string, key: string): MgPart => ({ key, evalNo, evalTitle: "평가", themeNo, themeTitle: "대주제", mark, title: `절${mark}`, story: "", why: "" });
  const spec = v3([B("bullets", "추진내용", { items: ["포상 22명 확대"] }), B("bullets", "추진내용", { items: ["포상 인원 22명"] })], { mg: { indicator: "지표", parts: [p(1, 1, "가", "1.1.가"), p(1, 1, "나", "1.1.나")], at: ["1.1.가", "1.1.나"] } as ReportSectionSpec["mg"] });
  assert.equal([...sectionBodyHtml(spec, [], { repeats: true }).matchAll(REP_FIG)].length, 2);
  const doc = sectionDocument(spec);
  assert.equal([...doc.matchAll(REP_FIG)].length, 2);
  assert.match(doc, /노란 바탕 = 되풀이한 수치·문장/);
  const copy = sectionDocument(spec, [], undefined, { repeats: false });
  assert.doesNotMatch(copy.replace(/<style>[\s\S]*?<\/style>/, ""), /k-rep|노란 바탕/);
});

test("반복 문장: 번호를 떼고 줄을 「 / 」로 이어 그리는 전후 비교 패널도 그 줄을 감쌈", () => {
  const long = "미정제 형태 개방이라 AI 학습용 즉시 활용 곤란";
  const spec = v3([B("bullets", "현황", { items: [long] }), B("compare", "", { variant: "panels", items: ["기존", "개선"], rows: [{ key: "", before: [`① ${long}`, "다른 줄"], after: ["새 방식으로 개방"] }] })]);
  const html = sectionBodyHtml(spec, [], { repeats: true });
  assert.match(html, /<li><span class="k-panel__no"[^>]*>[^<]*<\/span><span class="k-rep k-rep--line" title="비슷한 문장이 현황에도 있음">/);
  assert.match(html, /<span class="k-rep k-rep--line" title="비슷한 문장이 블록 2에도 있음">/, "라벨·제목 없는 블록은 순번 이름");
});

// ───────────────────────── 블록 제목 띠·값 + 단위 묶음(2026-10-29)

test("블록 제목 띠: 제목은 p.k-dg-title 한 줄(칸 폭 전체 연회색 띠 — CSS 바탕 g2·왼쪽 정렬·안 여백), 제목이 없으면 그 문단만 빠지고 나머지는 바이트까지 같음", () => {
  assert.match(REPORT_CSS, /\.kca-dg-doc \.k-dg-title\{[^}]*margin:0;\n  padding:1px 5px;background:var\(--k-g2\);text-align:left\}/);
  for (const b of [B("bullets", "추진내용", { items: ["글"] }), B("table", "", { items: ["구분", "값"], cells: [{ head: "가", tag: "", bullets: ["1"], note: "" }] }), B("cards", "", { cells: [{ head: "칸", tag: "", bullets: ["글"], note: "" }] })]) {
    const titled = blockHtml({ ...b, title: "성과 주장 <한 줄>" }, new Set());
    assert.ok(titled.startsWith('<p class="k-dg-title">성과 주장 &lt;한 줄&gt;</p>'), b.kind);
    assert.equal(titled.replace('<p class="k-dg-title">성과 주장 &lt;한 줄&gt;</p>', ""), blockHtml(b, new Set()), `${b.kind}: 제목 없는 출력 불변`);
    assert.doesNotMatch(blockHtml(b, new Set()), /k-dg-title/);
  }
});

// 2026-11-03 경영관리 블록 위 제목 = 프레임워크 「□ 소제목」 줄(REPORT_STYLE.titleMark): 띠 대신 표지 글 + 제목, 표지는 편집 칸 밖. 상자 안 제목·주요사업은 띠 그대로
test("경영관리 블록 위 제목: 「□ 」 표지(편집 칸 밖 실제 글) + 제목 — CSS는 띠 없음·소제목 글꼴·내어쓰기, 블록 고르기·직접 고침 경로는 제목 글만", () => {
  assert.match(REPORT_CSS, /\.kca-dg-doc \.k-frame \.k-dg-title--mg\{font:700 12pt\/1\.4 var\(--k-f-dotum\);[^}]*margin:6px 0 0px;\n  padding:0 0 0 1\.2em;text-indent:-1\.2em;background:none\}/);
  const titled = (b: Block) => mgSpec([part(1, 1, "가")], { blocks: [b] });
  for (const b of [B("bullets", "", { title: "성과 주장 <한 줄>", items: ["글"] }), B("table", "추진내용", { title: "성과 주장 <한 줄>", items: ["구분", "값"], cells: [{ head: "가", tag: "", bullets: ["1"], note: "" }] }), B("steps", "", { title: "성과 주장 <한 줄>", cells: [{ head: "칸", tag: "", bullets: ["글"], note: "" }] })]) {
    const html = sectionBodyHtml(titled(b), [], { editMarks: true, blockMarks: true });
    assert.match(html, /<p data-block="0" class="k-dg-title k-dg-title--mg">□ <span class="k-t" data-t="blocks\.0\.title" data-raw="성과 주장 &lt;한 줄&gt;">성과 주장 &lt;한 줄&gt;<\/span><\/p>/, b.kind);
    const plain = sectionBodyHtml(titled(b));
    assert.doesNotMatch(plain.replace(/<p class="k-dg-title k-dg-title--mg">□ [^<]*<\/p>/, ""), /k-dg-title|□/, `${b.kind}: 제목 하나뿐`);
  }
  // 제목 없는 블록은 표지도 없음
  assert.doesNotMatch(sectionBodyHtml(titled(B("bullets", "", { items: ["글"] }))), /k-dg-title|□/);
});

test("경영관리 상자 안 제목은 띠 그대로: 수치 띠 상자(추진성과) 안 블록 제목은 □ 없이 p.k-dg-title — 같은 초안의 상자 밖 제목만 「□」", () => {
  const spec = mgSpec([part(1, 1, "가")], { blocks: [statsB("", { title: "올해 실적" }), B("bullets", "", { title: "상자 밖 제목", items: ["글"] })] });
  spec.mg!.at = ["1.1.가", "1.1.가"];
  const html = sectionBodyHtml(spec);
  assert.match(html, /k-result__body k-result__body--cards"><p class="k-dg-title">올해 실적<\/p><ul>/);
  assert.match(html, /<p class="k-dg-title k-dg-title--mg">□ 상자 밖 제목<\/p><ul>/);
  assert.equal((html.match(/□/g) ?? []).length, 1);
});

test("주요사업 블록 위 제목은 예전 띠 그대로: 같은 블록 목록을 주요사업 초안으로 그리면 □·--mg가 없음(경영관리 초안을 그린 뒤에도 켜진 채 남지 않음)", () => {
  const blocks = [B("bullets", "추진내용", { title: "띠 제목", items: ["글"] }), B("cards", "", { title: "띠 제목 2", cells: [{ head: "칸", tag: "", bullets: ["글"], note: "" }] })];
  const before = sectionBodyHtml(v3(blocks), [], { editMarks: true, blockMarks: true });
  sectionBodyHtml(mgSpec([part(1, 1, "가")], { blocks: blocks.slice(0, 1) }));
  const after = sectionBodyHtml(v3(blocks), [], { editMarks: true, blockMarks: true });
  assert.equal(after, before);
  // 바꾸기 전(HEAD e8a2750) 렌더러로 그린 같은 출력의 sha256 — 주요사업 블록 위 제목 출력이 바이트까지 그대로
  assert.equal(createHash("sha256").update(after).digest("hex"), "14357ef1f9b5ef12756fcac782cf4497de4fc530329cbad2abdd06b5414d575b");
  assert.doesNotMatch(after, /k-dg-title--mg|□/);
  assert.match(after, /<p data-block="0" class="k-dg-title"><span class="k-t" data-t="blocks\.0\.title"/);
  assert.doesNotMatch(blocksSampleHtml(blocks), /k-dg-title--mg/, "견본 그림도 띠");
});

test("값 + 단위 묶음: 「340건」·「18.4초」·「1,922곳」은 .k-nb 한 덩어리(강조·없는 숫자 표시째) — 날짜·단위 없는 숫자·태그 속성 글은 그대로", () => {
  const b = B("bullets", "추진실적", { items: ["검토 통과 340건, 중앙값 18.4초", "**12**명 · 1,922곳을 ’26.3.14 기준 2026년 3회"] });
  const html = blockHtml(b, new Set(["12"]));
  assert.match(html, /통과 <span class="k-nb">340건<\/span>, 중앙값 <span class="k-nb">18\.4초<\/span>/);
  assert.match(html, /<span class="k-nb"><b><span class="k-unv"[^>]*>12<\/span><\/b>명<\/span>/, "강조 + 없는 숫자 표시째");
  assert.match(html, /<span class="k-nb">1,922곳<\/span>을 ’26\.3\.14 기준 2026년 <span class="k-nb">3회<\/span>/, "날짜·단위 없는 연도는 묶지 않음");
  // 반복 수치 표시의 title 속성(「같은 수치 3곳 반복」) 안은 건드리지 않음
  const rep = sectionBodyHtml(base({ version: 3, blocks: [B("bullets", "가", { items: ["45건 처리"] }), B("bullets", "나", { items: ["45건 점검"] }), B("bullets", "다", { items: ["45건 완료"] })], rows: [], results: [] }), [], { repeats: true });
  assert.match(rep, /<span class="k-rep" title="같은 수치 3곳 반복[^"]*"><span class="k-nb">45건<\/span><\/span>/);
  assert.doesNotMatch(rep, /title="[^"]*k-nb/);
});

// 2026-11-16 저장형 XSS: 부서 담당자는 card_report_drafts.spec을 REST로 직접 고칠 수 있고 readSection은 형 변환만 함 —
// 숫자로 여겨 그대로 끼우던 칸(대상사업 번호·평가내용·대주제 번호)과 진행 상태 표지에 태그를 넣어도 글로만 나와야 함
const XSS = "1</span><img src=x onerror=alert(1)>";
const XSS_ESC = "1&lt;/span&gt;&lt;img src=x onerror=alert(1)&gt;";
const noTag = (html: string, what: string) => {
  assert.ok(!html.includes("<img"), `${what}: <img 태그가 그대로 나옴`);
  assert.doesNotMatch(html, /<[^>]*onerror=/, `${what}: onerror 속성이 태그 안에 나옴`);
};

test("저장형 XSS: 대상사업 번호(spec.business.no)는 이스케이프", () => {
  const html = sectionBodyHtml(base({ business: { no: XSS as unknown as number, name: "사업" }, rows: [row("추진배경", ["a"])] }));
  noTag(html, "대상사업 번호");
  assert.ok(html.includes(`<span class="k-biz__no">대상사업${XSS_ESC}</span>`));
});

test("저장형 XSS: 경영관리 평가내용 번호(evalNo)·대주제 번호(themeNo)는 이스케이프", () => {
  const html = sectionBodyHtml(mgSpec([part(XSS as unknown as number, XSS as unknown as number, "가")]));
  noTag(html, "평가내용·대주제 번호");
  assert.ok(html.includes(`<span class="k-biz__no">평가내용${XSS_ESC}</span>`));
  assert.ok(html.includes(`<span class="k-task__no">${XSS_ESC}</span>`));
});

test("저장형 XSS: 진행 상태 흐름(timeline:status)의 칸 표지(tag)는 이스케이프", () => {
  const b = B("timeline", "", { variant: "status", cells: [{ head: "’25", tag: XSS, bullets: ["a"], note: "" }, { head: "’26", tag: "진행", bullets: ["b"], note: "" }] });
  const html = blockHtml(b, new Set());
  noTag(html, "상태 표지");
  assert.ok(html.includes(`<span class="k-st">${XSS_ESC}</span>`));
  assert.ok(html.includes('<span class="k-st">진행</span>'), "정상 표지는 그대로");
});

test("저장형 XSS: 내려받기 문서에는 스크립트가 하나뿐(넣은 태그는 글로) — CSP 해시 = 문서 안 스크립트의 sha256", () => {
  const spec = mgSpec([part(XSS as unknown as number, XSS as unknown as number, "가")], { business: { no: XSS as unknown as number, name: "사업" } });
  const doc = sectionDocument(spec);
  noTag(doc, "내려받기 문서");
  const scripts = [...doc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  assert.equal((doc.match(/<script/g) ?? []).length, 1);
  assert.equal(scripts[0], REPORT_DOC_SCRIPT);
  const hash = createHash("sha256").update(scripts[0], "utf8").digest("base64");
  assert.equal(REPORT_DOC_CSP, `script-src 'sha256-${hash}'; object-src 'none'; base-uri 'none'`);
  assert.doesNotMatch(REPORT_DOC_CSP, /default-src/, "글꼴·그림·스타일을 깨지 않게 default-src는 두지 않음");
  assert.equal(REPORT_DOC_CSP_META, `<meta http-equiv="Content-Security-Policy" content="${REPORT_DOC_CSP}">`);
  assert.ok(!REPORT_DOC_CSP.includes('"'), "meta content 속성 안에 들어감");
});

// 저장형 XSS 전수(2026-11-22 완성도 점검 Q3-02): 위 시험은 칸 몇 개만 봐서, 다른 칸(실행과제명 — 카드 원장 글, 블록 라벨 등)의 이스케이프를 빼도 아무 시험도 실패하지 않았음.
// 모든 블록 종류 × 모양의 글 칸 + 소항목·추진성과·경영관리 절 머리의 글에 태그를 넣고, 어떤 그리기 경로(편집 표지·블록 표지·되풀이 표시·추진성과 표지 켬/끔,
// 저장값 읽기 readSection, 내려받기 문서, 견본)에도 그 태그가 살아 나오지 않는지 봄. 글은 이스케이프된 모양으로는 남아야 함(빈 시험이 아님)
const FZ_TAG = '<i data-fz="1">X&Y</i>';
const FZ_ATTR = '"><i data-fz-q>';
const fz = (k: string) => k + FZ_TAG;
const fzCell = (i: number) => ({ head: fz(`h${i}`), tag: fz(`t${i}`), note: fz(`n${i}`), bullets: [fz(`b${i}a`), fz(`b${i}b`)] });
const fzBlock = (kind: Block["kind"], variant: string): Block => ({
  kind,
  label: fz("L"),
  title: fz("T"),
  variant,
  text: fz("x"),
  items: [`${fz("i0")} | ${fz("i0b")}`, fz("i1"), fz("i2"), fz("i3")],
  cells: [fzCell(0), fzCell(1), fzCell(2), fzCell(3)],
  rows: [
    { key: fz("k0"), before: [fz("bf0")], after: [fz("af0")] },
    { key: fz("k1"), before: [fz("bf1")], after: [fz("af1")] },
  ],
  series: [
    { label: fz("s0"), value: `10${FZ_ATTR}` },
    { label: fz("s1"), value: "20" },
  ],
  badge: fz("bd"),
  figures: [{ kind: "photo", desc: fz("fd"), pos: "left", size: "M" }],
});
const fzBlocks: Block[] = BLOCK_KINDS.flatMap((k) => (VARIANTS[k] ?? [""]).map((va) => fzBlock(k, va)));
const fzBiz = {
  version: 3,
  card: { id: fz("cid"), taskNo: fz("tn"), title: fz("ct") },
  business: { no: fz("bno"), name: fz("bn") },
  task: { no: fz("tkno"), title: fz("tkt"), bp: true },
  sub: { mark: fz("m"), title: fz("st"), markers: ["AI", fz("mk")], chip: fz("chip") },
  rows: [],
  results: [fz("r0"), fz("r1")],
  caption: fz("cap"),
  resultCards: [
    { tag: fz("rt0"), headline: fz("rh0"), figure: fz("rf0") },
    { tag: fz("rt1"), headline: fz("rh1"), figure: fz("rf1") },
  ],
  resultChart: { title: fz("ctit"), series: [{ label: fz("cl"), value: `1${FZ_ATTR}` }], badge: fz("cb") },
  resultBand: fz("band"),
  blocks: fzBlocks,
  story: fz("story"),
  module: 1,
  ground: { weak: [fz("w")], checked: 1 },
} as unknown as ReportSectionSpec;
const fzMg = {
  ...fzBiz,
  mg: {
    indicator: fz("ind"),
    parts: [{ key: "1.1.가", evalNo: fz("en"), evalTitle: fz("et"), themeNo: fz("thn"), themeTitle: fz("tt"), mark: fz("pm"), title: fz("pt"), story: "", why: fz("why"), chip: fz("pc") }],
    at: fzBlocks.map(() => "1.1.가"),
    finding: ["1.1.가"],
  },
} as unknown as ReportSectionSpec;
/** 살아 나온 태그 수와 앞뒤 글(실패 메시지 — 어느 칸인지 보이게) */
const fzLeaks = (html: string) => {
  const at = [...html.matchAll(/<i data-fz/g)].map((m) => html.slice(Math.max(0, m.index - 120), m.index + 30));
  return { n: at.length, where: at.slice(0, 3).join("\n---\n") };
};
const fzNoLeak = (html: string, what: string) => {
  const l = fzLeaks(html);
  assert.equal(l.n, 0, `${what}: 태그가 그대로 나옴\n${l.where}`);
  assert.ok((html.match(/&lt;i data-fz/g) ?? []).length > fzBlocks.length, `${what}: 넣은 글이 (이스케이프된 모양으로) 그려지지 않음`);
};

test("저장형 XSS 전수: 모든 블록 종류·모양의 글 칸과 소항목·추진성과·경영관리 절 머리의 글은 어느 그리기 경로에서도 태그로 살아나지 않음", () => {
  for (const [name, spec] of [["주요사업", fzBiz], ["경영관리", fzMg]] as const) {
    for (const opts of [{}, { editMarks: true, blockMarks: true, repeats: true, resultMark: true }]) {
      fzNoLeak(sectionBodyHtml(spec, ["10", "1"], opts), `${name} ${JSON.stringify(opts)}`);
    }
    const read = readSection(JSON.parse(JSON.stringify(spec)));
    assert.ok(read, `${name}: readSection`);
    fzNoLeak(sectionBodyHtml(read, [], { editMarks: true, blockMarks: true }), `${name} 저장값 읽기`);
    fzNoLeak(sectionDocument(spec, ["10"], { year: 2026, generatedAt: fz("ga"), model: fz("model") }), `${name} 내려받기 문서`);
  }
  fzNoLeak(blocksSampleHtml(fzBlocks), "견본(모양 바꾸기 미리보기)");
  // 주요사업 머리의 실행과제명·대상사업명은 이스케이프된 글로 남음(카드 원장 글)
  const html = sectionBodyHtml(fzBiz);
  assert.ok(html.includes("tkt&lt;i data-fz") && html.includes("bn&lt;i data-fz"));
});

test("이미 저장된 초안의 대상사업·실행과제 이름에 붙은 원장 목차 메모(「(N개)」·「[Np]」)는 그릴 때 뗌(2026-12-02) — 메모 없는 이름은 그대로", () => {
  const html = sectionBodyHtml(base({ business: { no: 1, name: "가상 사업 (11개) [8p]" }, task: { no: "1-1", title: "가상 실행 [2p]", bp: false }, rows: [row("추진배경", ["a"])] }));
  assert.ok(html.includes('<span class="k-biz__no">대상사업1</span><span>가상 사업</span>'));
  assert.ok(html.includes('<span class="k-task__t">가상 실행</span>'));
  assert.ok(!html.includes("[8p]") && !html.includes("(11개)") && !html.includes("[2p]"));
  assert.ok(sectionBodyHtml(base({ rows: [row("추진배경", ["a"])] })).includes("<span>전파&amp;진흥</span>"));
});
