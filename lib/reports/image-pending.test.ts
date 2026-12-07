// 숫자 세 상태(2026-12-07 그림 판독 — 근거 있음 / 그림 판독·확인 전 / 근거 없음) 시험: 숫자 근거 셈(section.ts knownNumbers·numberStates)·집필 다시 점검(두 트랙)·
// 화면 다시 세기(draft-recount.ts — 확인 전 → 확인 → 근거, 고친 글)·경고 등급·미리보기 주황 점선(k-img)·요청 글의 관계 문구.

import assert from "node:assert/strict";
import { test } from "node:test";
import { imageReadBlock, readImageChecks, readTextHash } from "../ai/image-reads.ts";
import { withImageChecks } from "../ai/material-text.ts";
import { reportDraftPrompts, reportDraftPromptsMg } from "../prompts/sets.ts";
import { fillFrom } from "../prompts/template.ts";
import type { Block } from "./blocks.ts";
import { recountDraft } from "./draft-recount.ts";
import { recheckMgSection } from "./mg-draft.ts";
import type { MgPart } from "./mg-types.ts";
import { sectionHtml } from "./section-html.ts";
import { IMAGE_PENDING_HEAD, type ReportSectionSpec, fileRelationText, knownNumbers, numberStates, recheckSection } from "./section.ts";
import { warningLevel } from "./warning-levels.ts";

const block = (over: Partial<Block>): Block => ({ kind: "bullets", label: "", title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", ...over });
const spec = (items: string[]): ReportSectionSpec => ({
  version: 3,
  card: { id: "주요사업3/3-나", taskNo: "3-나", title: "가짜 지원사업" },
  business: { no: 3, name: "가짜 대상사업" },
  task: { no: "3-1", title: "가짜 실행과제", bp: false },
  sub: { mark: "나", title: "현장 지원 확대", markers: [] },
  rows: [],
  blocks: [block({ label: "추진성과", items })],
  results: [],
  caption: "",
  module: 1,
});
const card = { taskNo: "3-나", title: "가짜 지원사업", outcome: { quantitative: ["현장 컨설팅 1,234건"] } };
const draft = spec(["현장 컨설팅 1,234건 지원", "만족도 87.5% 달성", "참여 기관 345곳"]);
const KEY = "0123456789abcdef";
const READ = "가상 만족도 조사표: 만족도 87.5%, 응답 200명";
/** 첨부 글: 본문(345곳) + 판독 구간(87.5% — 확인 전) */
const fileText = `결과보고: 참여 기관 345곳\n${imageReadBlock({ key: KEY, label: "문서 속 그림 1(image_001.png)", text: READ })}`;

test("숫자 근거: 근거 글에 남은 판독 구간(확인 전) 숫자는 넣지 않고, 확인한 구간(표지를 걷은 글)은 넣음", () => {
  assert.ok(knownNumbers({}, fileText).has("345"));
  assert.ok(!knownNumbers({}, fileText).has("87.5%"), "확인 전");
  const ok = withImageChecks(fileText, readImageChecks({ [KEY]: { status: "confirmed", textHash: readTextHash(READ), by: "u", at: "t" } }));
  assert.ok(knownNumbers({}, ok).has("87.5%"), "확인 뒤 근거");
});

test("numberStates: 근거 없는 숫자 중 확인 전 구간에 있는 것은 imagePending(그 값으로 셈이 맞는 계산값도), 나머지만 unknown — 구간이 없으면 예전과 같음", () => {
  const known = knownNumbers(card, fileText);
  const isKnown = (t: string) => known.has(t.replace(/,/g, "")) || known.has(t.replace(/,/g, "").replace(/(%|배)$/, ""));
  assert.deepEqual(numberStates("만족도 87.5% · 신규 9,999건", isKnown, fileText), { unknown: ["9,999"], imagePending: ["87.5%"] });
  const half = imageReadBlock({ key: KEY, label: "문서 속 그림 1", text: "상반기 120건, 하반기 85건" });
  const sum = numberStates("연간 205건(상반기 120건·하반기 85건)", isKnown, half);
  assert.deepEqual([sum.unknown, [...sum.imagePending].sort()], [[], ["120", "205", "85"]], "구간 수 두 개로 셈이 맞는 값(205 = 120 + 85)도 확인 전");
  assert.deepEqual(numberStates("만족도 87.5%", isKnown, "결과보고: 참여 기관 345곳"), { unknown: ["87.5%"], imagePending: [] });
});

test("다시 점검(주요사업·경영관리): 확인 전 수치는 unknownNumbers(저장·자동 고치기 사유)가 아니라 imagePending + 막힘 경고 「그림 판독 수치」", () => {
  const r = recheckSection(draft, card, fileText);
  assert.deepEqual([r.unknownNumbers, r.imagePending], [[], ["87.5%"]]);
  const line = r.warnings.find((w) => w.startsWith(`${IMAGE_PENDING_HEAD}:`));
  assert.match(line ?? "", /^그림 판독 수치: 1개\(확인 전\) — 원본 그림과 대조해 맞음·고침을 해 주세요: 87\.5%$/);
  assert.equal(warningLevel(line!), "block");
  assert.ok(!r.warnings.some((w) => /에 없는 숫자/.test(w)), "붉은 점선 줄 없음");
  const part: MgPart = { key: "1.1.가", evalNo: 1, evalTitle: "가짜 평가내용", themeNo: 1, themeTitle: "가짜 대주제", mark: "가", title: "만족도 향상", story: "", why: "" };
  const mg: ReportSectionSpec = { ...draft, mg: { indicator: "가짜 지표", parts: [part], at: ["1.1.가"] } };
  const m = recheckMgSection(mg, card, fileText);
  assert.deepEqual([m.unknownNumbers, m.imagePending], [[], ["87.5%"]]);
  assert.ok(m.warnings.some((w) => w.startsWith("그림 판독 수치: 1개")));
});

test("화면 다시 세기: 확인 전 → 맞음(근거) → 고침(고친 글이 근거, 판독 값은 붉은 점선) — 저장된 그림 판독 수치 줄은 지금 값으로 바뀜", () => {
  // 확인 전
  const saved = recheckSection(draft, card, fileText);
  const r0 = recountDraft(draft, card, fileText, { unknown: saved.unknownNumbers, warnings: saved.warnings });
  assert.deepEqual([r0.unknown, r0.imagePending, r0.added], [[], ["87.5%"], []]);
  assert.deepEqual(r0.warnings, saved.warnings, "저장값 = 다시 센 값이면 경고 그대로");
  // 맞음
  const ok = withImageChecks(fileText, readImageChecks({ [KEY]: { status: "confirmed", textHash: readTextHash(READ), by: "u", at: "t" } }));
  const r1 = recountDraft(draft, card, ok, { unknown: saved.unknownNumbers, warnings: saved.warnings });
  assert.deepEqual([r1.unknown, r1.imagePending], [[], []]);
  assert.ok(!r1.warnings.some((w) => w.startsWith("그림 판독 수치")), "확인했으면 그림 판독 수치 줄이 사라짐");
  // 고침(사람이 88.0%로)
  const fixed = withImageChecks(fileText, readImageChecks({ [KEY]: { status: "edited", textHash: readTextHash(READ), text: "가상 만족도 조사표: 만족도 88.0%", by: "u", at: "t" } }));
  const r2 = recountDraft(draft, card, fixed, { unknown: saved.unknownNumbers, warnings: saved.warnings });
  assert.deepEqual([r2.unknown, r2.imagePending], [["87.5%"], []]);
  assert.ok(r2.warnings.some((w) => /에 없는 숫자 1개/.test(w)));
  assert.ok(!r2.warnings.some((w) => w.startsWith("그림 판독 수치")));
});

test("화면 다시 세기: 옛 초안의 저장된 없는 숫자가 지금은 확인 전 판독 수치면 붉은 점선에서 빼고 없는 숫자 줄을 보이는 수로(0이면 뺌), 그림 판독 수치 줄을 더함", () => {
  const old = { unknown: ["87.5%"], warnings: ["판면: 어림 300mm", "카드·첨부 자료에 없는 숫자 1개 — 원자료로 확인하거나 지워 주세요: 87.5%"] };
  const r = recountDraft(draft, card, fileText, old);
  assert.deepEqual([r.unknown, r.imagePending], [[], ["87.5%"]]);
  assert.deepEqual(r.warnings, ["판면: 어림 300mm", "그림 판독 수치: 1개(확인 전) — 원본 그림과 대조해 맞음·고침을 해 주세요: 87.5%"]);
  const two = recountDraft(draft, card, fileText, { unknown: ["87.5%", "9,999"], warnings: ["카드·첨부 자료에 없는 숫자 2개 — 원자료로 확인하거나 지워 주세요: 87.5%, 9,999"] });
  assert.deepEqual(two.unknown, ["9,999"]);
  assert.deepEqual(two.warnings, ["카드·첨부 자료에 없는 숫자 1개 — 원자료로 확인하거나 지워 주세요: 9,999", "그림 판독 수치: 1개(확인 전) — 원본 그림과 대조해 맞음·고침을 해 주세요: 87.5%"]);
});

test("미리보기: 확인 전 수치는 주황 점선(k-img, title 「그림에서 읽은 수치 — 확인 전」), 근거 없는 숫자는 붉은 점선 그대로 — 판독 수치를 안 주면 예전 출력과 바이트까지 같음", () => {
  const html = sectionHtml(draft, ["9,999"], { imagePending: ["87.5%"] });
  assert.match(html, /<span class="k-img" title="그림에서 읽은 수치 — 확인 전">(<span class="k-nb">)?87\.5%/);
  assert.doesNotMatch(html, /k-unv[^>]*>(<span class="k-nb">)?87\.5%/);
  assert.equal(sectionHtml(draft, []), sectionHtml(draft, [], { imagePending: [] }));
  assert.doesNotMatch(sectionHtml(draft, []), /k-img/);
  const both = sectionHtml(draft, ["87.5%"], { imagePending: ["87.5%"] });
  assert.match(both, /k-unv[^>]*>(<span class="k-nb">)?87\.5%/, "둘 다면 근거 없음이 앞섬");
});

test("요청 글 관계 문구: 확인 전 판독 구간이 남은 첨부만 「구간 수치는 AI가 그림을 보고 읽은 값 — 써도 되며 확인 전 표시」를 붙임(두 트랙, 연결 안 한 자료·주요사업 초안 글은 안 붙임)", () => {
  for (const p of [reportDraftPrompts().prompts, reportDraftPromptsMg().prompts]) {
    const r = (k: string) => fillFrom(p, "request", k);
    const note = r("files.relation.imageRead");
    assert.match(note, /AI가 그림.*수치도 근거로 써도 되며.*「확인 전」/);
    assert.equal(fileRelationText(r, { relation: "card", text: fileText }), `${r("files.relation.card")} — ${note}`);
    assert.equal(fileRelationText(r, { relation: "card", text: "본문 345곳" }), r("files.relation.card"));
    assert.equal(fileRelationText(r, { relation: "same-report", text: fileText }), r("files.relation.same"));
  }
});
