import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { z } from "zod";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { editTargets } from "../cards/patch.ts";
import { chatPrompt } from "../ai/chat.ts";
import { commentPrompt } from "../ai/comments.ts";
import { inspectSystemText, inspectionCardText, inspectionPrompt } from "../ai/inspect.ts";
import { type KnowledgeRef, knowledgeBlock, userPrompt } from "../ai/writer.ts";
import { BLOCK_KINDS, STORIES } from "../reports/blocks.ts";
import { type Composition, compositionOutSchema, planBlockCap, planPrompt } from "../reports/composition.ts";
import { FRAMEWORKS } from "../reports/frameworks.ts";
import { diagramHints } from "../reports/diagram-hints.ts";
import { storyHints, storyHintsPrompt } from "../reports/story-hints.ts";
import { HARNESS_DIR } from "../harness/files.ts";
import { OUTLINE_SKELETON, pickHeadings } from "../harness/rules.ts";
import { blockAreaMm } from "../reports/fit.ts";
import { SectionOutputSchema, moduleGuide, sectionContext, sectionPrompt } from "../reports/section.ts";
import { PROMPT_FILES, PROMPT_ROOT } from "./load.ts";
import { PROMPT_FEATURES, assistPrompts, assistPromptsMg, chatPrompts, chatPromptsMg, commentPrompts, commentPromptsMg, describePrompts, inspectPrompts, inspectPromptsMg, matchPrompts, reportBlockPrompts, reportBlockPromptsEv, reportBlockPromptsMg, reportDraftPrompts, reportDraftPromptsEv, reportDraftPromptsMg, reportOutlinePrompts, reportOutlinePromptsEv, reportOutlinePromptsMg, reportUnitPromptsMg, rulesDigestPrompts } from "./sets.ts";
import { EV_OUTLINE_SECTIONS, EV_REQUEST_SECTIONS } from "../evals/prompt-spec.ts";
import { type PromptSet, fill, fillFrom, parseSections, requireSections } from "./template.ts";
import { NO_SEED_CARDS, seedCards } from "../testing/originals.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const seed = { cards: seedCards<Record<string, any>>() };
const group = (g: string) => seed.cards.filter((c) => c.group === g).map((c) => ({ id: c.id, taskNo: c.taskNo, targetBusiness: c.targetBusiness, executionTaskNo: c.executionTaskNo, executionTask: c.executionTask }));
const card = seed.cards.find((c) => c.id === "주요사업1/1-가")!;
const raw = (feature: string, f: string) => readFileSync(join(ROOT, PROMPT_ROOT, feature, `${f}.md`), "utf8");
const SETS: Record<string, () => { prompts: PromptSet }> = { "card-assist": assistPrompts, "card-chat": chatPrompts, "card-comment": commentPrompts, "card-assist-mg": assistPromptsMg, "card-chat-mg": chatPromptsMg, "card-comment-mg": commentPromptsMg, inspection: inspectPrompts, "inspection-mg": inspectPromptsMg, "report-draft": reportDraftPrompts, "report-outline": reportOutlinePrompts, "report-draft-mg": reportDraftPromptsMg, "report-outline-mg": reportOutlinePromptsMg, "report-unit-mg": reportUnitPromptsMg, "match-knowledge": matchPrompts, "describe-image": describePrompts, "rules-digest": rulesDigestPrompts, "report-draft-ev": reportDraftPromptsEv, "report-outline-ev": reportOutlinePromptsEv };
// report-block은 답 스키마가 edit·ask·shapes 셋(단일 ZodType이 아님)이라 SETS(모델용 답 스키마 설명 대조 테스트)에는 안 넣고, 절 목록·판 해시 테스트에만 더함(PROMPTS_ONLY)
const PROMPTS_ONLY: Record<string, () => { prompts: PromptSet }> = { ...SETS, "report-block": reportBlockPrompts, "report-block-mg": reportBlockPromptsMg, "report-block-ev": reportBlockPromptsEv };
const placeholders = (s: string) => [...new Set([...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))];
const refs: KnowledgeRef[] = [
  { key: "k1", title: "관리계획 '25 평가보고서", unitType: "evaluator_comment", text: "원문", where: "위치" },
  { key: "p1", title: "붙임2 · 기관 — 사업(B+)", unitType: "peer_case", text: "잘한 점", meta: { org: "기관", grade: "B+" } },
];
const files = [
  { name: "a.hwp", text: "글" },
  { name: "b.pdf", text: "PDF 글" },
  { name: "c.xlsx", text: "표" },
];

test("절 풀이: 첫 표지 위 메모는 버림, 절 끝 빈 줄은 걷고 줄 끝 빈칸은 둠, CRLF, 같은 절 두 번은 오류", () => {
  const s = parseSections("메모 — AI에 안 감\n<!-- @a -->\n첫 줄\n둘째 줄  \n\n\n<!-- @b.c -->\n{{x}}\r\n", "t.md");
  assert.deepEqual(s, { a: "첫 줄\n둘째 줄  ", "b.c": "{{x}}" });
  assert.deepEqual(parseSections("글 안의 <!-- @a --> 는 표지가 아님\n<!-- @a -->\nx", "t.md"), { a: "x" }, "한 줄 전체가 표지일 때만");
  assert.throws(() => parseSections("<!-- @a -->\n1\n<!-- @a -->\n2", "t.md"), /절 「a」이 두 번/);
  assert.throws(() => requireSections({ a: "" }, ["a", "b", "c"], "t.md"), /t\.md: 절이 없습니다 — b, c/);
});

test("자리표시 채우기: 한 번에 바꿔 넣은 값은 다시 훑지 않음, 값이 없는 이름은 오류", () => {
  assert.equal(fill("{{a}}·{{b}}·{{a}}", { a: "{{b}}", b: 2 }, "t"), "{{b}}·2·{{b}}");
  assert.throws(() => fill("{{a}} {{nope}}", { a: 1 }, "t.md @x"), /t\.md @x: \{\{nope\}\}에 넣을 값이 없습니다/);
  assert.throws(() => fill("{{toString}}", {}, "t"), /\{\{toString\}\}/, "객체 기본 속성 이름도 값이 아님");
});

test("기능 폴더마다 필요한 절이 모두 있고 쓰지 않는 절은 없음, 판 해시", () => {
  for (const [feature, spec] of Object.entries(PROMPT_FEATURES)) {
    const p = PROMPTS_ONLY[feature]().prompts;
    for (const f of PROMPT_FILES) assert.deepEqual(Object.keys(parseSections(raw(feature, f), `${feature}/${f}.md`)).sort(), [...spec[f]].sort(), `${feature}/${f}.md`);
    assert.match(p.version, new RegExp(`^${feature}@[0-9a-f]{8}$`));
    assert.equal(PROMPTS_ONLY[feature]().prompts.version, p.version, "같은 파일이면 같은 판");
  }
});

test("시스템 프롬프트 자리표시는 코드가 채우는 것뿐(지침·문체 사본, 점검의 붙임2 두 벌)", () => {
  for (const f of ["card-assist", "card-chat", "card-comment", "card-assist-mg", "card-chat-mg", "card-comment-mg"]) assert.deepEqual(placeholders(SETS[f]().prompts.system.system), ["guideline", "style"], f);
  assert.deepEqual(placeholders(reportDraftPrompts().prompts.system.system), ["style", "rules"]);
  // 경영관리 지표 단위 부분 문장 채우기(R5c) — 경평 초안과 같은 report-harness 문체·규칙 자리만
  assert.deepEqual(placeholders(reportUnitPromptsMg().prompts.system.system), ["style", "rules"]);
  const ip = inspectPrompts().prompts;
  assert.deepEqual(placeholders(ip.system.system).sort(), ["guideline", "peer", "peerNotice", "preMonthNote"]);
  for (const peer of [false, true]) {
    const sys = inspectSystemText(ip, peer, "(지침 14)");
    assert.doesNotMatch(sys, /\{\{\w+\}\}/);
    assert.match(sys, peer ? /「붙임2 사례」로 줍니다/ : /붙임2\(유관기관 평가보고서 정리\)는 아직 없습니다/);
  }
});

test("요청 글: 모든 갈래를 채워도 자리표시가 남지 않음(작성지원·질문·코멘트·점검)", { skip: NO_SEED_CARDS }, () => {
  const ap = assistPrompts().prompts;
  for (const mode of ["improve", "discover", "reflect"] as const)
    for (const [note, paste] of [["요청", null], ["", "실적 글"], ["", null]] as const)
      assert.doesNotMatch(userPrompt(ap, card, knowledgeBlock(refs), { mode, note, periodLabel: "2026년 9월", attachmentText: paste, files }), /\{\{\w+\}\}/, `${mode}`);
  const cp = chatPrompts().prompts;
  const chat = chatPrompt(cp, card, knowledgeBlock(refs), { question: "질문", history: [{ role: "user", text: "앞" }, { role: "assistant", text: "답" }], periodLabel: "2026년 9월", inspection: "점검", files });
  assert.doesNotMatch(chat, /\{\{\w+\}\}/);
  assert.match(chat, /「이전 대화」\n담당자: 앞\nAI: 답\n\n「이번 질문」\n질문$/);
  const mp = commentPrompts().prompts;
  const comments = [
    { id: "c1", kind: "edit" as const, path: "plan.lines.1", paths: ["plan.lines.1", "plan.lines.2"], quote: "고른 글", text: "" },
    { id: "c2", kind: "ask" as const, path: null, paths: [], quote: "", text: "" },
  ];
  const cm = commentPrompt(mp, card, editTargets(card), knowledgeBlock(refs), { periodLabel: "2026년 9월", comments, keeps: [{ path: "plan.lines.0", quote: "유지" }] });
  assert.doesNotMatch(cm, /\{\{\w+\}\}/);
  for (const phrase of ["고른 글이 걸친 칸: plan.lines.1, plan.lines.2", "(내용 없음 — 고른 글을", 'at="카드 전체"', "요청: (내용 없음)", "- plan.lines.0 | 「유지」"]) assert.ok(cm.includes(phrase), phrase);
  const ip = inspectPrompts().prompts;
  const ctx = { period: "2026-09", today: "2026-09-26", preMonth: true, business: null, subBusinesses: [], hasPeerCases: true };
  const ins = inspectionPrompt(ip, card, refs, ctx);
  assert.doesNotMatch(ins, /\{\{\w+\}\}/);
  for (const phrase of ["사전점검(점검월 미도래)", "붙임2 사례 1행", "「붙임2 사례」"]) assert.ok(ins.includes(phrase), phrase);
});

test("모델용 답 스키마 = 구조 + schema.md 설명(모든 기능), 타입·검증용 스키마에는 지시문 없음", () => {
  const descs = (o: any, out: string[] = []): string[] => {
    if (Array.isArray(o)) o.forEach((x) => descs(x, out));
    else if (o && typeof o === "object")
      for (const [k, v] of Object.entries(o)) {
        if (k === "description" && typeof v === "string") out.push(v);
        else descs(v, out);
      }
    return out;
  };
  for (const [feature, get] of Object.entries(SETS)) {
    const { prompts, schema } = get() as { prompts: PromptSet; schema: z.ZodType };
    const used = new Set(descs(z.toJSONSchema(schema)));
    for (const [k, v] of Object.entries(prompts.schema)) assert.ok(used.has(v), `${feature} schema.md @${k}가 스키마에 붙지 않음`);
  }
  assert.equal(JSON.stringify(z.toJSONSchema(SectionOutputSchema)).includes("description"), false);
});

test("경평 초안 시스템 프롬프트(규칙 정리 ④): 「기준이 부딪힐 때(앞이 먼저)」 사다리 7항목이 순서대로 있고, report-craft(「보고서 설계」)는 더 이상 안 씀", () => {
  const sys = reportDraftPrompts().prompts.system.system;
  assert.ok(sys.includes("기준이 부딪힐 때(앞이 먼저)"));
  const ladder = ["1. 근거", "2. 판면", "3. 읽히는 문장", "4. 올해 실적", "5. 평가 논점", "6. 이 과제만의 요소", "7. 문체"];
  const idx = ladder.map((item) => sys.indexOf(item));
  for (const [i, at] of idx.entries()) assert.ok(at > 0, `「${ladder[i]}」이 시스템 프롬프트에 없음`);
  for (let i = 1; i < idx.length; i++) assert.ok(idx[i] > idx[i - 1], `사다리 순서가 어긋남: ${ladder[i - 1]} → ${ladder[i]}`);
  assert.doesNotMatch(sys, /「보고서 설계」/, "REPORT_HARNESS(section.ts)가 report-craft를 뺐으므로 「보고서 설계」 절 표시는 더 이상 없어야 함");
});

test("경평 초안: 적응문의 이야기 틀·블록 사전 이름 = 코드 목록, 요청 글 모든 갈래·고친 문구의 없는 자리표시는 절 이름과 오류", { skip: NO_SEED_CARDS }, () => {
  const p = reportDraftPrompts().prompts;
  for (const s of STORIES.filter((x) => x !== "섞음")) assert.ok(p.system.system.includes(` ${s} — `), `이야기 틀 ${s}`);
  for (const k of BLOCK_KINDS) assert.ok(p.system.system.includes(`\n- ${k}(`), `블록 사전 ${k}`);
  const ctx = { ...sectionContext(card, group("주요사업1")), markers: [] };
  const sec = { key: "k", business: "BZ-1", taskNo: "1-1", mark: "가", title: "t", taskTitle: "과제", targetName: "전파품질 향상", page: 119, text: "’24년 연구 | ’25년 개발" };
  const lens = (["criteria", "critiques", "survey", "peers"] as const).map((group, i) => ({ group, key: `l${i}`, title: `근거 ${i}`, where: i % 2 ? "" : "위치", text: "글" }));
  const text = sectionPrompt(p, card, ctx, 2026, files, [{ section: sec, score: 0.5 }, { section: { ...sec, key: "k2", taskTitle: "", text: "평범" }, score: 0.2 }], [{ label: "1-2 가. x", story: "", signature: "a → b" }], lens);
  assert.doesNotMatch(text, /\{\{\w+\}\}/);
  for (const phrase of ["앱이 붙일 마커: 없음", "같은 과제로 보임", "비슷한 과제 —", "(전년 절 짜임 — 앱이 글에서 뽑은 근사: 연도 흐름)", "[틀 없음]", "[첨부 2] b.pdf — ", "PDF 글", "[첨부 3] c.xlsx — ", "\n표"]) assert.ok(text.includes(phrase), phrase);
  const broken = { ...p, request: { ...p.request, "files.head": "「첨부」 {{nope}}" } };
  assert.throws(() => sectionPrompt(broken, card, ctx, 2026, [files[0]]), /report-draft\/request\.md @files\.head: \{\{nope\}\}/);
});

test("경평 초안 구성안(report-outline): resultShape(추진성과 모양)·block.alts 설명이 답 스키마에 붙음(표현 보강 — 2026-09-27·09-28)", () => {
  const op = reportOutlinePrompts().prompts;
  const schema = compositionOutSchema(op.schema);
  const json = z.toJSONSchema(schema) as any;
  assert.equal(json.properties.resultShape.description, op.schema.resultShape);
  assert.equal(json.properties.blocks.items.properties.alts.description, op.schema["block.alts"]);
});

test("경평 초안 구성안(report-outline): 시스템 프롬프트는 끼움을 푼 뒤 자리표시가 없고, 요청 절(task·memo·story)은 코드가 주는 값으로 채우면 자리표시가 남지 않음", { skip: NO_SEED_CARDS }, () => {
  const op = reportOutlinePrompts().prompts;
  assert.deepEqual(placeholders(op.system.system), ["skeleton"], "report-outline/system.md의 자리표시는 골격 판정(도식 Pool 사본 발췌)뿐");
  const skeleton = pickHeadings(readFileSync(join(ROOT, HARNESS_DIR, OUTLINE_SKELETON.file), "utf8"), OUTLINE_SKELETON.headings);
  const system = fillFrom(op, "system", "system", { skeleton });
  assert.doesNotMatch(system, /\{\{\w+\}\}/);
  assert.match(system, /3단-7/);
  const ctx = { ...sectionContext(card, group("주요사업1")), markers: [] };
  const task = fillFrom(op, "request", "task", { module: ctx.module, moduleGuide: moduleGuide(reportDraftPrompts().prompts, ctx.module), area: blockAreaMm(ctx.module), maxBlocks: planBlockCap(ctx.module) });
  assert.doesNotMatch(task, /\{\{\w+\}\}/);
  const memo = fillFrom(op, "request", "memo", { memo: "담당자 메모" });
  assert.doesNotMatch(memo, /\{\{\w+\}\}/);
  assert.ok(memo.includes("담당자 메모"));
  const fw = FRAMEWORKS.find((f) => f.story === "원스톱 통합형")!;
  const story = fillFrom(op, "request", "story", { story: fw.story, fit: fw.fit, blocks: fw.blocks.map((b) => (b.label ? `[${b.label}] ${b.kind}` : b.kind)).join(" → ") });
  assert.doesNotMatch(story, /\{\{\w+\}\}/);
  assert.ok(story.includes(fw.story));
  // 담당자가 「섞음」을 고르면 주 틀 + 보조 틀을 고르라는 절
  assert.doesNotMatch(fillFrom(op, "request", "story.mix"), /\{\{\w+\}\}/);
  // 틀 고르기(코드가 뽑은 후보) — 후보가 있을 때·없을 때 모두 자리표시가 남지 않음
  const text = inspectionCardText(card);
  const hints = storyHints(diagramHints(text), text, ["한계 극복·다자협업형"]);
  assert.ok(hints.length > 0);
  const withHints = storyHintsPrompt(op, hints);
  assert.doesNotMatch(withHints, /\{\{\w+\}\}/);
  assert.ok(withHints.includes(hints[0].story));
  assert.doesNotMatch(storyHintsPrompt(op, []), /\{\{\w+\}\}/);
});

test("경평 초안 집필 요청의 「승인된 구성안」(report-draft plan.*)도 planPrompt로 채우면 자리표시가 남지 않음", () => {
  const p = reportDraftPrompts().prompts;
  const composition: Composition = {
    version: 1,
    message: "메시지",
    points: ["논점"],
    story: "단계 전개형",
    storyWhy: "이유",
    alternative: "차선",
    blocks: [{ kind: "bullets", variant: "", label: "", purpose: "목적", cells: 2, materials: ["m1"], figures: [] }],
    results: "결과",
    materials: [{ id: "m1", kind: "fact", text: "재료", when: "’25년", source: "카드", quote: "인용", found: true }],
    memo: "메모",
  };
  const text = planPrompt(p, composition, 1);
  assert.doesNotMatch(text, /\{\{\w+\}\}/);
});

test("경평 초안 집필 요청의 「담당자가 고른 블록」(report-draft plan.human)을 memo로 채우면 자리표시가 안 남음", () => {
  const p = reportDraftPrompts().prompts;
  const human = fillFrom(p, "request", "plan.human", { memo: "담당자 메모" });
  assert.doesNotMatch(human, /\{\{\w+\}\}/);
  assert.ok(human.includes("담당자 메모"));
});

test("경평 초안 블록 고치기(report-block): 시스템 프롬프트는 끼움을 푼 뒤 자리표시가 없음", () => {
  const bp = reportBlockPrompts().prompts;
  assert.deepEqual(placeholders(fillFrom(bp, "system", "system", {})), [], "report-block/system.md는 끼움만 쓰고 자리표시는 없음");
});

test("경평 초안 블록 고치기(report-block): 모델용 답 스키마 = 구조 + schema.md 설명(고치기 block·reply, 질문 answer, 다른 모양으로 options·why·block·reply — 두 트랙)", () => {
  for (const get of [reportBlockPrompts, reportBlockPromptsMg]) {
    const { prompts, schema } = get();
    const editJson = z.toJSONSchema(schema.edit) as any;
    const askJson = z.toJSONSchema(schema.ask) as any;
    const shapesJson = z.toJSONSchema(schema.shapes) as any;
    assert.equal(editJson.properties.block.description, prompts.schema.block);
    assert.equal(editJson.properties.reply.description, prompts.schema.reply);
    assert.equal(askJson.properties.answer.description, prompts.schema.answer);
    assert.equal(shapesJson.properties.options.description, prompts.schema.options);
    assert.equal(shapesJson.properties.options.items.properties.why.description, prompts.schema.why);
    assert.equal(shapesJson.properties.options.items.properties.block.description, prompts.schema.block);
    assert.equal(shapesJson.properties.reply.description, prompts.schema.reply);
  }
});

test("경평 초안 추진성과 고치기(2026-10-13): 주요사업 report-block에만 result·resultAsk 절과 results·band 설명, 경영관리 report-block-mg는 절·판 그대로", () => {
  const bp = reportBlockPrompts().prompts;
  for (const k of ["result", "resultAsk"]) assert.ok(bp.request[k], `report-block/request.md @${k}`);
  for (const k of ["results", "band"]) assert.ok(bp.schema[k], `report-block/schema.md @${k}`);
  const mg = reportBlockPromptsMg();
  assert.equal(mg.prompts.request.result, undefined);
  assert.equal(mg.prompts.schema.results, undefined);
  assert.equal("result" in mg.schema, false, "경영관리 답 스키마에 추진성과 고치기 없음");
  // 경영관리 블록 고치기 프롬프트 판(추진성과 고치기를 더할 때 바뀌지 않아야 했던 값 — report-block-mg 글을 일부러 고치면 이 값도 함께 고침)
  // 2026-10-14 경영관리 근거 규칙 추가로 판 바뀜(@59b58f23 → @79786ba1)
  // 2026-10-14 보정(과잉 교정 완화)으로 판 바뀜(@79786ba1 → @3a68f193)
  // 2026-10-15 후속 5 상자 채움(공용 문체 report-draft/style.md 「판면」 — 나란한 칸 줄 수 맞춤)으로 판 바뀜(@3a68f193 → @db2b1b11)
  // 2026-10-28 공용 조각(style.md 제목 한 줄·화살표 규칙, blocks.md#blocks 수치 띠는 경영관리 추진성과 행에서만, schema.md#block.title 블록 제목 규칙)으로 판 바뀜(@db2b1b11 → @726705b8)
  // 2026-10-28 수치 띠를 2025 추진성과 행 모양으로(공용 blocks.md#blocks stats·chart 설명, report-draft-mg/blocks.md#choose)으로 판 바뀜(@726705b8 → @387737ef)
  // 2026-10-28 report-draft-mg/blocks.md#choose 막대 문구(실적 값 둘 이상일 때만)로 판 바뀜(@387737ef → @a73d9a16)
  // 2026-10-28 문단 품질 루프 1회차(report-draft-mg/inputs.md — 절 안 사실·숫자 되풀이 금지·전후 비교 「후」는 올해 결과 먼저)로 판 바뀜(@a73d9a16 → @b76bfb01)
  // 2026-10-29 원장 채움(P2 — report-draft-mg inputs·blocks#choose: 원장 성과 인정·계획은 진행형·본문 자리표시 대신 다른 성과·칸 문법·주제 라벨·계산값 두 원값 병기)로 판 바뀜(@b76bfb01 → @89724d27)
  // 2026-10-29 P4 1회차(report-draft-mg/blocks.md#choose 나란한 칸 — 칸마다 불릿 수 같게·같은 순번 길이 맞춤·결과 줄은 다 두거나 다 비움)로 판 바뀜(@89724d27 → @7f85c03f)
  // 2026-10-29 칸 글 한도 = 2025 경영관리 불릿 기준(report-block-mg/system.md 글 한도 문장, report-draft-mg/blocks.md#choose 「불릿 하나 약 T자」)으로 판 바뀜(@7f85c03f → @fdd353fa)
  // 2026-10-29 막대는 같은 라벨 글 블록 오른쪽에만(report-draft-mg/blocks.md#choose — 글 블록을 빼고 막대만 남기지 않음)으로 판 바뀜(@fdd353fa → @06da706f)
  // 2026-10-29 절 성과 배정·집필 지침(report-draft-mg/inputs.md — 작성일 뒤 일은 완료형 금지·계획은 추진내용 끝 한 줄 「예정」·같은 주장은 한 블록)으로 판 바뀜(@06da706f → @61724437)
  // 2026-10-29 분량 채움 보강(report-block-mg/request.md fill·fill.hollow·fill.short·fill.room·fill.keep·fill.none — 집필 뒤 앱이 보내는 요청 글 조각, lib/reports/mg-fill.ts)으로 판 바뀜(@61724437 → @63f470c1 — 주요사업 report-block@afffeff8 그대로)
  // 2026-10-29 주요사업 칸 글 한도 = 2025 주요사업 불릿 기준(공용 문체 report-draft/style.md 불릿 길이 — 「도식 칸 안은 글 한도의 불릿 하나 글자 수대로」)으로 판 바뀜(@63f470c1 → @b7065808)
  // 2026-10-29 분량 보강 키우기·반복 수치(report-block-mg/request.md fill.room 줄·불릿 수 + fill.room.cell·fill.room.bullet·fill.room.line·fill.repeat·fill.repeat.item, fill 「줄을 줄이지 않음」)로 판 바뀜(@b7065808 → @e0653ee9 — 주요사업 report-block@d2197db2 그대로)
  // 2026-10-29 반복 문장을 분량 보강 사유로(report-block-mg/request.md fill.sentence·fill.sentence.item, fill 「「비슷한 문장 되풀이」를 고치는 것 말고는」 — lib/reports/mg-fill.ts sentencesOf)로 판 바뀜(@e0653ee9 → @8302d6f6 — 주요사업 report-block@d2197db2 그대로)
  // 2026-10-29 빠진 구성안 블록 되살리기(report-block-mg/request.md fill.missing·fill.missing.item·fill.missing.quote·fill.missing.none, 머리 설명 — lib/reports/mg-fill.ts missingBlocks)로 판 바뀜(@8302d6f6 → @0c7d879b — 주요사업 report-block@d2197db2 그대로)
  // 2026-10-29 저녁 보강 재료·되풀이 금지(report-block-mg/request.md fill.refs·fill.refs.item — 연결 근거 조각의 안 쓴 사실·시점 표지, fill.avoid — 다른 블록에 이미 있는 수치·문장,
  // fill의 {{refs}}{{avoid}} 자리, 머리 설명 — lib/reports/mg-fill.ts linkedFacts·avoidList)로 판 바뀜(@0c7d879b → @c9d8bf92 — 주요사업 report-block@d2197db2 그대로)
  // 2026-10-29 추진실적 열 표를 2025 경영관리 원본 모양으로(report-draft-mg/blocks.md#choose result 한 줄 — 머리 행·오른쪽 칸은 「뜻 수치」 짧게·시점은 text·행마다 결과는 cells[i].note·items 머리 글·옆 그림 자리 없음)로 판 바뀜(@c9d8bf92 → @b358c751 — 주요사업 report-block@d2197db2 그대로)
  // 2026-10-30 PDCA 뼈대·작성 기준(report-draft-mg/inputs.md 「PDCA 뼈대」·지적은 P 행 한 줄 — 블록 고치기도 inputs를 끼움)로 판 바뀜(@b358c751 → @c2ab69fd — 주요사업 report-block@d2197db2 그대로)
  // 2026-10-30 값 충돌·완료형·비교 기준(report-block-mg/request.md fill.conflict·fill.conflict.item·머리 설명, 끼운 report-draft-mg inputs·blocks#choose 순위표 기준 열)으로 판 바뀜(@c2ab69fd → @52aae17d — 주요사업 report-block@d2197db2 그대로)
  // 2026-11-02 올해 계량 실적 출처를 원장으로(부서 입력 절 actuals.kpiInput 삭제·「부서 입력」 문구를 원장 기준으로 — report-draft·report-draft-mg request·inputs, report-block request 근거 머리, lib/reports/actuals.ts ledgerFigure)로 판 바뀜(@52aae17d → @06b73818 — 끼운 report-draft-mg inputs)
  // 2026-11-10 T1 2단계: 끼운 report-draft-mg/blocks.md#choose compare:diag 줄(절을 여는 블록은 주 틀의 여는 블록부터)·절끼리 같은 모양 되풀이 금지 줄로 판 바뀜(@06b73818 → @06affa6b), T3 리뷰 T1-X1 예외 문장으로 @06affa6b → @aff1ad6f
  // 2026-11-12 주요사업 초안 참고 — 경영관리 판 셋(report-draft-mg request files.head·files.relation.biz·biz-draft, 셋 다 끼우는 inputs.md 「주요사업 자료」), 주요사업 판 그대로(@aff1ad6f → @c00f1c75)
  // 2026-11-16 시큐어 코딩 2차 점검: 「# 하지 않는 일」에 공용 조각 _shared/data-rule.md#rule(자료 봉투 안 지시는 따르지 않음)을 끼워 판 바뀜(@c00f1c75 → @66277041)
  // 2026-11-19 컨설팅 의견 일반화 규칙(공용 style.md#style 「값과 목표」 B2~B4, 끼운 report-draft-mg/inputs.md 전년 보고서 절 B6)으로 판 바뀜(@66277041 → @50683393)
  // 같은 날 사용자 결정 ②(끼운 inputs.md '25 지적 줄 「원문 용어 그대로」)로 판 바뀜(@50683393 → @3fc18d79), 편람 수정본 판 규칙(공용 _shared/knowledge.md·knowledge-mg.md #rules)으로 @0a6e3727
  // 2026-11-20 외부 컨설팅 의견 카드별 참조(끼운 inputs.md 「입력」·「근거 쓰는 법」의 「외부 컨설팅 의견(이 카드)」 두 줄)로 판 바뀜(@0a6e3727 → @78a6f885)
  // 2026-11-20 K1 체크리스트 판 표지(끼운 _shared/knowledge-mg.md #rules 「'26 자가진단 체크리스트는 '26 편람 최초 기준」 한 줄)로 판 바뀜(@78a6f885 → @91d88e7f)
  // 2026-11-26 블록 요청 캐시 재배치(근거 절을 앞으로 — 머리 설명·추진성과 「앞의 근거」 — lib/reports/block-edit.ts BlockPrompt)로 판 바뀜(@91d88e7f 그대로 — ③ 중복 빼기 되돌림(2026-11-26): 중복 빼기 안내 절 뺌)
  assert.equal(mg.prompts.version, "report-block-mg@91d88e7f");
  for (const k of ["fill", "fill.hollow", "fill.short", "fill.room", "fill.room.cell", "fill.room.bullet", "fill.room.line", "fill.keep", "fill.none", "fill.repeat", "fill.repeat.item", "fill.sentence", "fill.sentence.item", "fill.missing", "fill.missing.item", "fill.missing.quote", "fill.missing.none", "fill.refs", "fill.refs.item", "fill.avoid", "fill.conflict", "fill.conflict.item"]) {
    assert.ok(mg.prompts.request[k], `report-block-mg/request.md @${k}`);
    assert.equal(bp.request[k], undefined, `주요사업 report-block에는 @${k} 없음`);
  }
  // 2026-10-29 공용 문체 report-draft/style.md 불릿 길이 문장(주요사업 칸 글 한도 = 2025 불릿 기준)으로 판 바뀜(@afffeff8 → @d2197db2 — 분량 채움 보강 때문이 아님)
  // 2026-11-02 올해 계량 실적 출처를 원장으로(부서 입력 절 actuals.kpiInput 삭제·「부서 입력」 문구를 원장 기준으로 — report-draft·report-draft-mg request·inputs, report-block request 근거 머리, lib/reports/actuals.ts ledgerFigure)로 판 바뀜(@d2197db2 → @adad9d19 — 근거 머리 「계량 실적 입력」 뺌, 분량 채움 보강 때문이 아님)
  // 2026-11-09 표 모양 4종 개방(choose 절 「표 모양」·schema.md block.variant·block.cells.focus)으로 report-block@adad9d19 → d2171506 (report-draft@4d0202b7 → 016145c9, report-outline@e1c2c23f → c9f41da2). 경영관리 판은 그대로
  // 2026-11-09 로드맵 표(choose 절 「표 모양」 roadmap 줄·schema.md block.variant roadmap — 경평 초안 프레임워크 확장 계획 P1)로 report-block@d2171506 → 93dd1e7e (report-draft@016145c9 → 2b837142, report-outline@c9f41da2 → 2aeb0f83). 경영관리 판은 그대로
  // 2026-11-09 P3·P6 프롬프트(style.md 「문체 보강」 절·stories.md ⑫⑨③⑮ 보강·blocks.md choose·inputs.md·process.md)로 report-block@93dd1e7e → a0c5a31b. 경영관리 판은 그대로 불변
  // 2026-11-09 판면 채움 규칙을 문체 보강 절(블록 고치기와 공유)에서 빼 report-draft 전용 process.md로 옮김(재실호출에서 「빌 때는 블록 추가 전 보강 먼저」가 빈 판면 2→5장 — 95% 이상 채움으로 고침)으로 report-block@a0c5a31b → f69220ba. 이 뒤로 채움 규칙은 블록 고치기 판을 바꾸지 않음
  // 2026-11-09 단계·시기 모양 4종(경평 초안 프레임워크 확장 계획 P4 — blocks.md choose 「단계·시기 모양」 절·schema.md block.variant·block.cells.focus 한 문장, stories.md ⑮ 예방 조치 steps:layers)으로
  // report-block@f69220ba → 54a1569d (report-draft@1c6d6412 → 7abe1602, report-outline@a41ef526 → 936b980a). 경영관리 판은 그대로
  // 2026-11-09 모양 변형 뒤 절반(경평 초안 프레임워크 확장 계획 P4 — blocks.md choose 「사례·협업·순환 모양」 절·머리 설명, schema.md block.variant case·hub·cascade)으로
  // report-block@54a1569d → 2827a7a0 (report-draft@7abe1602 → 1a8f7c57, report-outline@936b980a → 6ede8df9). 경영관리 판은 그대로(report-draft-mg@de6df39a·report-outline-mg@c2c704f7·report-block-mg@06b73818)
  // 2026-11-10 새 도식 종류 2개(경평 초안 프레임워크 확장 계획 P5 — blocks.md choose 「matrix·remap」 두 줄·머리 설명, report-draft/schema.md·report-outline/schema.md block.variant 한 구절 —
  // 경영관리가 끼우는 block.kind·items·cells·rows 절은 그대로)으로 report-block@2827a7a0 → 7a0c8bda (report-draft@1a8f7c57 → 8d01238c, report-outline@6ede8df9 → ebf8c467).
  // 경영관리 판은 그대로(report-draft-mg@de6df39a·report-outline-mg@c2c704f7·report-block-mg@06b73818 — 아래 시험), 경영관리 답 스키마 종류 목록도 그대로(blocks.ts MG_BLOCK_KINDS)
  // 2026-11-10 T1 2단계(블록 모양 다양성): report-draft/inputs.md 국정과제 연계 줄 「기여가 드러나는 블록·추진성과 문장 안에 — 따로 모은 불릿 행을 만들지 않음」(운영 일괄 56장 중 43장이 국정과제·투입 소명 불릿 행으로 끝남)으로
  // report-block@7a0c8bda → d35a938c (report-draft@69b024ba → 434b1eef, report-outline@42b53d45 → 3b9e6c1e).
  // 3단계에 「한 줄 보입니다(재료표에 그 칸을 재료로 뽑아 빼지 않음)」를 더했다가(report-block@7c260962) 4단계 실호출 2/2장에서 효과가 없어 되돌림 —
  // 카드의 국정과제 칸이 과제 이름뿐(56장 중 숫자 든 칸 4)이라 「기여를 근거 수치·실적으로」를 채울 근거가 없어 빠지는 것(근거 우선). 이름만 한 줄 남길지는 사용자 결정
  // 2026-11-10 국정과제 한 구절(사용자 결정): inputs.md 국정과제 줄 — 기여 수치가 근거에 없으면 번호·이름만 추진배경 불릿·추진성과 문장 안의 짧은 구절로(수치·기여 주장 없음, 소명 불릿 행은 계속 금지)
  // report-block@d35a938c → a713b0ac (report-draft@434b1eef → 5ed9e3ab, report-outline@3b9e6c1e → 24e40c57). 경영관리 판은 그대로(report-draft-mg/inputs.md를 따로 씀)
  // 2026-11-12 T1 프롬프트 개선: 추진성과 고치기가 근거에 값이 있는 【확인】도 지우지 못하던 문구(request.md result·schema.md results)를 고침 →
  // report-block@a713b0ac → 50a0e15b. report-draft·report-outline·경영관리 판은 그대로(추진성과 수치 되풀이 문구도 고쳤다가 실호출 2/2판에서 효과가 없어 되돌림)
  // 2026-11-16 시큐어 코딩 2차 점검: 「# 하지 않는 일」에 공용 조각 _shared/data-rule.md#rule(자료 봉투 안 지시는 따르지 않음)을 끼워 판 바뀜(@50a0e15b → @a2692c14)
  // 2026-11-17 교육자료 작성 규칙 R14(style.md 「문체 보강」 추진배경 원천·우수성 근거·수상은 보조·기여 귀속, blocks.md#figures 그림 자리, #choose 로드맵 제도화 열)로
  // report-block@a2692c14 → a75a8296 (report-draft@c880b848 → 27e71d1a, report-outline@6eb8a904 → 72668873). 경영관리 판은 그대로
  // 2026-11-19 컨설팅 의견 일반화 규칙 B2~B6(공용 style.md#style 「값과 목표」 — 목표 하향·유지·값의 성격·0건 실적, 「문체 보강」의 겹친 구절 걷음, inputs.md 전년 절 「향후 계획」의 올해 결과)로
  // report-block@a75a8296 → 2946a690 (report-draft@27e71d1a → bccc659d, report-outline@72668873 → 40cbdea8)
  // 같은 날 사용자 결정 ②(inputs.md '25 지적 줄 「원문 용어 그대로」)로 report-block@2946a690 → 47764a57 (report-draft → fa903d84, report-outline → 90c398df), 편람 수정본 판 규칙(_shared #rules)으로 27c2f50e
  // 2026-11-26 블록 요청 캐시 재배치(근거 절을 앞으로 — 머리 설명·추진성과 「앞의 근거」 — lib/reports/block-edit.ts BlockPrompt)로 판 바뀜(@27c2f50e → @3935e1a9 — ③ 중복 빼기 되돌림(2026-11-26): 중복 빼기 안내 절 뺌)
  assert.equal(bp.version, "report-block@3935e1a9", "주요사업 블록 고치기 판은 분량 채움 보강으로는 안 바뀌고, 끼운 report-draft 조각(inputs·style·blocks)이 바뀌면 바뀜(2026-11-10 inputs.md 국정과제 한 구절)");
});

test("상자 채움(2026-10-15 후속 5): 두 트랙 문체 「판면」에 나란한 칸 줄 수 맞춤(±1줄)·불릿 1~3개 + 근거 없으면 긴 칸을 줄여 맞춤 짝, 주요사업 집필 판면 예산·고치기 요청 절", () => {
  const rule = /나란한 칸\(카드·단계·연도 흐름·전후 패널·PDCA\)은 줄 수를 같게\(±1줄\) 맞춥니다[^\n]*더 쓸 사실이 없으면 긴 칸을 줄여 맞춥니다\(근거 없는 말로 채우지 않음\)/;
  for (const sys of [reportDraftPrompts().prompts.system.system, reportDraftPromptsMg().prompts.system.system]) {
    assert.match(sys, rule);
    assert.match(sys, /한 칸의 불릿은 1~3개입니다/);
    assert.doesNotMatch(sys, /칸마다 1~2개/);
  }
  const req = reportDraftPrompts().prompts.request;
  assert.doesNotMatch(req["fit.guide"], /칸 불릿은 칸마다 1~2개/);
  assert.match(req["fit.guide"], /나란한 칸[^\n]*줄 수를 같게\(±1줄\)[^\n]*불릿 1~3개[^\n]*2025 보고서\(전년 절\)의 글·수치·사례로 칸이나 배경을 채우지 않습니다[^\n]*올해 사실로 더 쓸 것이 없으면 긴 칸을 줄이거나 칸 수를 줄여 맞추고, 근거 없는 말로 채우지 않습니다\. 판면 예산은 그대로 지킵니다/);
  assert.match(req["fit.hollowHead"], /짧은 칸을 채워도 판면은 늘지 않음[^\n]*카드·첨부의 올해 사실로만 보강하고\(2025 보고서 글·수치로 채우지 않음\), 성과 칸을 비우거나 블록을 빼서 맞추지 않음/);
  assert.match(req["fit.hollowItem"], /카드·첨부의 올해 사실로 약 \{\{add\}\}자 보강[^\n]*올해 사실로 더 쓸 것이 없으면 긴 칸을 줄여 맞춤/);
  assert.match(reportDraftPromptsMg().prompts.request["volume.plan"], /칸 불릿은 칸마다 2~3개, 나란한 칸은 줄 수를 같게/);
});

test("경영관리 구성안 절 정하기(2026-10-15): 올해 한 일 없이 계획·목표만 있는 묶음은 따로 절을 세우지 않고 실적 있는 절의 「향후 계획」 줄로 — 절 수 규칙(분량 목표)은 그대로", () => {
  const sys = reportOutlinePromptsMg().prompts.system.system;
  assert.match(sys, /계획·목표만 있는 추진내용 묶음은 따로 절을 세우지 않고, 실적이 있는 절 안에서 「향후 계획」 줄로 다룹니다\. 절 수는 요청의 「분량 목표」 쪽수에 맞춥니다/);
});

test("구성안 틀 고르기 절: 여는 블록 재료가 없다는 이유로 후보를 버리지 않음(평가 라운드 Q)", () => {
  const op = reportOutlinePrompts().prompts;
  assert.match(op.request.storyHints, /여는 블록[^\n]*재료[^\n]*버리지 않/);
});

test("수치 띠(2026-10-15 후속 6 → 2026-10-28): 주요사업 집필 요청 「도식 고르기」에만 「따로 떨어진 수치 띠를 쓰지 않음 — 수치 자리로」, 경영관리 경평 판 셋은 공용 조각 변경만", () => {
  const rule = /따로 떨어진 핵심 수치 띠\(stats\)는 쓰지 않습니다\(2025 주요사업 최종본에 없음 — 앱이 뺍니다\)\. 수치는 「블록 사전 › 도식 고르기」의 수치 자리/;
  assert.match(reportDraftPrompts().prompts.request["diagram.guide"], rule);
  assert.doesNotMatch(reportDraftPrompts().prompts.request["diagram.guide"], /올해 실적 값이 2개 이상일 때만/);
  assert.doesNotMatch(JSON.stringify(reportDraftPromptsMg().prompts), /따로 떨어진 핵심 수치 띠\(stats\)는 쓰지 않습니다/);
  // 2026-10-17 서사 순서(S — 여는 블록·핵심 메시지는 이 과제의 가치에서, 지적은 해소 블록 하나로)로 앞 둘의 판 바뀜(@309828eb → @845bc269, @913804d5 → @b1183426)
  // 2026-10-26 공통 지식 선별 방식(실험) 절 kb.select.*를 request.md에 더해 집필 판만 바뀜(@845bc269 → @02ce64ac) — 통째로 넣기 절 글은 그대로
  // 2026-10-27 카드 「정량 성과」 칸의 올해 실적 절 actuals.kpiOutcome·outcomeHead·outcomeItem을 더해 집필 판만 바뀜(@02ce64ac → @130db7d3)
  // 2026-10-28 공용 조각(report-draft/style.md·blocks.md#blocks·schema.md#block.title — 제목·화살표·수치 띠 규칙)으로 셋 다 바뀜(@130db7d3 → @98767749, @b1183426 → @2defbb8a, @db2b1b11 → @726705b8)
  // 2026-10-28 공용 조각 schema.md#block.label(맨 상자 금지 — 상자형 도식은 라벨·머리 중 하나)로 집필 판만 바뀜(@98767749 → @d1beb140)
  // 2026-10-28 수치 띠 = 2025 추진성과 행(성과 문장 + 수치 + 시점 불릿, 같은 라벨 막대 — 공용 blocks.md#blocks·schema.md#block.label·block.cells, 경영관리 stories·blocks#choose·process)으로 셋 다 바뀜
  // (@d1beb140 → @7433abde, @2defbb8a → @52cd2237, @726705b8 → @387737ef)
  // 2026-10-28 경영관리 칸 불릿 구체어·계획/실적 가름·막대는 실적 값 둘 이상·추진성과 head는 수치만(report-draft-mg process·stories, report-outline-mg system)으로 앞 둘만 바뀜
  // (@7433abde → @2fa26b75, @52cd2237 → @645c3ba5 — report-block-mg는 stories·process를 안 끼워 그대로)
  // 같은 날 blocks.md#choose의 막대 문구(실적 값 둘 이상)를 맞춰 셋 다 바뀜(@2fa26b75 → @c9cf4d04, @645c3ba5 → @6abcffde, @387737ef → @a73d9a16)
  // 2026-10-28 문단 품질 루프 1회차(재료 하나는 블록 하나·블록 몫(왜/어떻게/결과)·제목 받치는 블록만·제목 결과 쪽에 달라진 대상·「후」는 올해 결과 먼저·연도 + 낱말 불릿 금지·나란한 칸 글 양 — report-outline-mg system·schema, report-draft-mg inputs·process·request)로 셋 다 바뀜
  // (@c9cf4d04 → @73bff3e1, @6abcffde → @b8b4dad9, @a73d9a16 → @b76bfb01 — 주요사업 판 그대로)
  // 2026-10-29 원장 채움(P2 — 원장 추진성과 칸 = 부서가 적은 성과·끝나지 않은 일은 진행형·본문 【확인】 대신 원장의 다른 성과·칸 문법(칩 + 사실 + 수치, 결과 줄)·주제 라벨·계산값은 두 원값 병기·분량은 블록 밀도로 — report-draft-mg inputs·blocks·stories·process·role·output·request·schema, report-outline-mg system·schema)로 셋 다 바뀜
  // (@73bff3e1 → @e388fd7d, @b8b4dad9 → @2c750492, @b76bfb01 → @89724d27 — 주요사업 판 그대로)
  // 2026-10-29 P4 1회차(report-draft-mg/blocks.md#choose 나란한 칸을 셀 수 있는 규칙으로 — 불릿 수 같게·같은 순번 길이·결과 줄 전부 또는 없음)로 셋 다 바뀜
  // (@e388fd7d → @f99832da, @2c750492 → @0abd0921, @89724d27 → @7f85c03f — 주요사업 판 그대로)
  // 2026-10-29 닫기 관례 「과반」 단계(close.majority — 2025 절이 절반 이상 추진성과로 닫힌 지표는 성과 있는 절을 모두 닫음, report-outline-mg·report-draft-mg request)로 outline·draft만 바뀜(draft @f99832da → @540c454f, outline @0abd0921 → @52a70fff)
  // 2026-10-29 「초안 뒤 첨부한 파일로 고치기」(자료 반영 고치기 — report-draft-mg request plan.added 「구성안 뒤 추가된 자료」·plan.request 「담당자 요청」, 각각 있을 때만 붙음)로 draft만 바뀜(@540c454f → @4bd0e241 — 주요사업 report-draft도 같은 두 절로 @8403980c → @b0c5f746, 판 고정 시험은 없음)
  // 2026-10-29 칸 글 한도 = 2025 경영관리 불릿 기준(「칸마다 불릿 하나 약 T자」 — report-draft-mg request plan.head·blocks#choose·process, report-block-mg system)으로 셋 다 바뀜
  // (@4bd0e241 → @8dbca883, @52a70fff → @b2e02ed0, @7f85c03f → @fdd353fa — 주요사업 판 report-draft@b0c5f746·report-outline@3486fee5·report-block@afffeff8 그대로)
  // 2026-10-29 막대는 같은 라벨 글 블록 오른쪽에만 — 글 블록 없이 막대만 한 행에 두지 않음(report-outline-mg system 막대 문장, report-draft-mg/blocks.md#choose)으로 셋 다 바뀜
  // (@8dbca883 → @553d67c8, @b2e02ed0 → @0ad4f443, @fdd353fa → @06da706f — 주요사업 판 그대로)
  // 2026-10-29 절 성과 배정(report-outline-mg request outcomes.* 「절 성과 재료」·system 2·5번 배정·합치기·계획만 담은 블록 금지·제목 「수단 + 결과」·schema part.title,
  // report-draft-mg inputs 작성일 뒤 일 완료형 금지·계획은 추진내용 끝 한 줄·같은 주장은 한 블록, process 제목 「수단 + 결과」)로 셋 다 바뀜
  // (@553d67c8 → @0435f085, @0ad4f443 → @08f8ada7, @06da706f → @61724437 — 주요사업 판 report-draft@b0c5f746·report-outline@3486fee5·report-block@afffeff8 그대로)
  // 2026-10-29 분량 채움 보강 요청 조각(report-block-mg/request.md fill.*)으로 블록 고치기 판만 바뀜(@61724437 → @63f470c1 — 집필·구성안·주요사업 판 그대로)
  // 2026-10-29 주요사업 칸 글 한도 = 2025 주요사업 불릿 기준(공용 문체 report-draft/style.md 불릿 길이 — 「도식 칸 안은 글 한도의 불릿 하나 글자 수대로」)으로 draft·block이 바뀜
  // (@0435f085 → @713be917, @63f470c1 → @b7065808 — 주요사업 report-draft@b0c5f746 → @c3a401a3(style.md + request fit.guide·plan.head)·report-block@afffeff8 → @d2197db2, report-unit-mg@90b1a4e1 → @3d5e76b7도 style.md를 끼워 바뀜)
  // 2026-10-29 구성안 「둔 이유」 안내(report-outline-mg/schema.md part.why 「한 줄」 → 「두세 문장(400자 안)」 — mg-outline.ts WHY_MAX와 맞춤)로 outline만 바뀜(@08f8ada7 → @2329565b)
  // 2026-10-29 집필 지침 process.md 3번의 불릿 예시를 중립 예시로 바꿈(공개 저장소라 실제 카드 값 제거 — 집필 판만 바뀜 @713be917 → @5928aee4)
  // 2026-10-29 분량 목표를 블록 영역의 90~100% → 100~110%로(집필이 어림보다 짧게 끝남 — 6-2 일곱 번 첫 초안 배정의 60~83%), 칸 불릿 1~3개 → 2~3개 — 집필 판만 바뀜 @5928aee4 → @d2b75d91
  // 2026-10-29 추진실적 열 표를 2025 경영관리 원본 모양으로(report-draft-mg/blocks.md#choose result 한 줄 — 머리 행·오른쪽 칸은 「뜻 수치」 짧게·시점은 text·행마다 결과는 cells[i].note·items 머리 글·옆 그림 자리 없음)로 셋 다 바뀜(draft @d2b75d91 → @a2d03082, outline @12d3277a → @7ed0f810, block @c9d8bf92 → @b358c751 — 주요사업 판 그대로)
  // 2026-10-29 블록 제목을 2025 경영관리 도식 위 제목 띠의 뜻으로(report-draft-mg/schema.md block.title — 공용 조각 끼움 대신 경영관리 글: 표·도식 설명 이름이 아니라 성과·주장 한 줄,
  // 근거 수치 포함, 표는 머리 행·라벨로 충분하면 빈 글)로 집필 판만 바뀜(@a2d03082 → @f54c1e78 — 구성안 판 그대로, 블록 고치기 판은 집필 schema 설명을 끼워 쓰지만 판 해시에 안 들어가 @b358c751 그대로, 주요사업 판 그대로)
  // 2026-10-30 PDCA 작성 기준(새 조각 report-draft-mg/pdca.md를 작업 절차 앞에 끼움 · role 기준·우선순위 · process 절 사다리 · stories 골격 · inputs 「PDCA 뼈대」 · request pdca.*)으로 판 바뀜(@f54c1e78 → @56a8287e — 주요사업 판 그대로)
  // 2026-10-30 집필 요청 블록 줄에 PDCA 단계 「 · 단계 P」(request plan.block {{stage}} — 구성안 블록에 stage가 있을 때만, 없으면 빈 글)으로 request만 바뀜(@56a8287e → @3a4136db)
  // 2026-10-30 PDCA 보정(pdca.md·process.md — 절 안 P → D → C 순서·첫 절 밖 P 하나까지·지적은 첫 절 P 행에서만·점검 행을 더하면 D를 줄여 분량 안에)으로 집필 판만 바뀜(@3a4136db → @ee277e50)
  // 2026-10-30 사용자 결정: 첫 절 여는 블록 문제 칸의 지적 한 줄 문장(report-draft-mg/pdca.md 지적 줄 뒤)으로 집필·구성안 판 바뀜(@ee277e50 → @72845df1 — 주요사업 판 그대로)
  // 2026-10-30 값 충돌·완료형·비교 기준(request plan.conflict.* — 구성안 conflicts가 있을 때만, inputs 효과 비교 기준·완료형·직접 비교 제외 표시, process 5번 제목 결과 쪽, blocks#choose 순위표 기준 열)으로 판 바뀜(@72845df1 → @99701910 — 주요사업 판 그대로)
  // 2026-11-02 올해 계량 실적 출처를 원장으로(부서 입력 절 actuals.kpiInput 삭제·「부서 입력」 문구를 원장 기준으로 — report-draft·report-draft-mg request·inputs, report-block request 근거 머리, lib/reports/actuals.ts ledgerFigure)로 판 바뀜(@99701910 → @20527615)
  // 2026-11-03 올해 실적: 원장에 없으면 이 과제 근거 첨부 값(request actuals.head·kpiNone·monthlyNone, files.relation.same 「계량지표와 이름이 같은 수치라도 재료·실적에 안 씀」 — 연결 안 한 같은 보고서 자료·공통 지식 수치는 실적으로 안 씀)으로 판 바뀜(@20527615 → @d836132b — 주요사업 report-draft도 같은 네 절로 바뀜, 판 고정 시험은 없음)
  // 2026-11-03 actuals.kpiNone에서 「자료 이름」을 뺌(보고서 본문에 파일 이름을 쓰지 않음 — report-draft도 같은 문구)으로 판 바뀜(@d836132b → @cdf529e2)
  // 2026-11-04 이야기 틀 ⑬~⑮(report-draft-mg/stories.md — 시범→확산형·위험관리·안전형·데이터 기반 의사결정형, 사용자 승인)로 판 바뀜(@cdf529e2 → @de6df39a — 주요사업 report-draft도 stories.md ⑬~⑯로 바뀜, 판 고정 시험은 없음)
  // 2026-11-10 T1 틀 다양성: ④ 기존·개선형에 「바꾼 전후가 근거에 있을 때만 — 실적 수치만 늘었으면 ②」(report-draft-mg/stories.md — 운영 일괄에서 ④가 주 틀 23절, 2025 보고서 6%)로 판 바뀜
  // (@de6df39a → @41d95d8b — 블록 고치기 판 그대로, 주요사업 report-draft도 stories.md 「후보부터」 문장으로 바뀜 — 판 고정 시험은 없음)
  // 2026-11-10 T1 2단계: report-draft-mg/blocks.md compare:diag 줄 「절을 여는 블록은 주 틀의 여는 블록부터, 문제와 방향이 둘 이상 1:1일 때만 diag」(운영 일괄 47장 중 35장이 diag로 엶)·pdca.md 「문제 칸」 → 「문제를 적는 자리(칸·불릿 줄)」, blocks.md#choose 「절끼리 같은 모양(steps·table)을 되풀이하지 않음」(47장 중 25장이 되풀이 — steps:row 15)으로 판 바뀜(@41d95d8b → @f1307ca8), T3 리뷰 T1-X1 「닫는 블록(추진성과 행·추진실적 구분표)과 기본 구분표는 되풀이 금지에서 뺌」으로 @f1307ca8 → @173c8916
  // 2026-11-12 T2 프롬프트 점검: role 6번 「칸을 채우려고 근거에 없는 사실을 덧붙이지 않음(원장·첨부의 다른 사실로 채움)」(근거 쓰는 법 › 칸 채우기와 부딪힘)·pdca.md 지적 한 줄 규칙 두 줄을 한 줄로(뜻 그대로)로 판 바뀜(@173c8916 → @4f34d551)
  // 2026-11-12 주요사업 초안 참고 — 경영관리 판 셋(report-draft-mg request files.head·files.relation.biz·biz-draft, 셋 다 끼우는 inputs.md 「주요사업 자료」), 주요사업 판 그대로(@4f34d551 → @c3a75347)
  // 2026-11-16 시큐어 코딩 2차 점검: 「# 하지 않는 일」에 공용 조각 _shared/data-rule.md#rule(자료 봉투 안 지시는 따르지 않음)을 끼워 판 바뀜(끼운 output.md — @c3a75347 → @447d3be1)
  // 2026-11-19 컨설팅 의견 일반화 규칙(공용 style.md#style 「값과 목표」 B2~B4, inputs.md 전년 보고서 절 B6)으로 판 바뀜(@447d3be1 → @9850518e)
  // 같은 날 사용자 결정 ②(inputs.md '25 지적 줄 「원문 용어 그대로」)로 판 바뀜(@9850518e → @5ef4da39), 편람 수정본 판 규칙(_shared #rules)으로 @6eeabb57
  // 2026-11-19 C1(평가내용 번호 = '26 편람 11.13 수정 번호 — report-draft-mg/request.md skeleton.head 「옮긴 번호·괄호에 2025 번호」)로 판 바뀜(@6eeabb57 → @ecc0f7f1)
  // 2026-11-20 외부 컨설팅 의견 카드별 참조(끼운 inputs.md 「외부 컨설팅 의견(이 카드)」 두 줄, request kb.consult — _shared/knowledge-mg.md#consult)로 판 바뀜(@ecc0f7f1 → @e2e0809f)
  // 2026-11-20 K1 체크리스트 판 표지(끼운 _shared/knowledge-mg.md #rules 「'26 자가진단 체크리스트는 '26 편람 최초 기준」 한 줄)로 판 바뀜(@e2e0809f → @1c4f0ab8)
  // 2026-11-21 경영관리 과제원장 AI 선별(기준류 원문 그대로 — 끼운 _shared/knowledge-mg.md select.* 절 문구, 경평 초안 요청 글은 그대로)로 판 바뀜(@1c4f0ab8 → @1c843cdf)
  // 2026-11-25 그림 설명 파일의 관계 문구(request files.relation.described·biz-described — 그림 설명 글 첨부에만 씀, 다른 요청 글은 바이트까지 같음)로 집필 판만 바뀜(@1c843cdf → @9086e5f3 — 주요사업 report-draft@55ae3da7 → @2ea70d22도 described, 판 고정 시험은 없음)
  // 2026-12-07 그림 판독 구간의 관계 문구(request files.relation.imageRead — 확인 전 판독 구간이 남은 첨부에만 붙음, 다른 요청 글은 바이트까지 같음)로 집필 판만 바뀜(@9086e5f3 → @abe2ded2 — 주요사업 report-draft도 같은 절, 판 고정 시험은 없음)
  assert.equal(reportDraftPromptsMg().prompts.version, "report-draft-mg@abe2ded2");
  // 2026-10-29 스타일 규칙 S2 데이터 블록(report-outline-mg system 5번 「절 제목을 받치는 블록만」 문장에 수치 묶음 → 데이터 블록 하나, request bundles.* 「수치 묶음 재료」)으로 outline만 바뀜
  // (@2329565b → @e5deeb90 — 집필·블록 고치기·주요사업 판 그대로)
  // 2026-10-29 S2 보강 — 수치 묶음 재료에 이 카드에 연결된 근거 조각의 표 묶음(report-outline-mg request bundles.head 문구·bundles.from.linked·bundles.cut, mg-bundles.ts linkedBundles)으로 outline만 바뀜
  // (@e5deeb90 → @12d3277a — 집필·블록 고치기·주요사업 판 그대로)
  // 2026-10-29 추진실적 열 표 원본 모양(report-draft-mg/blocks.md#choose)으로 outline도 바뀜(@12d3277a → @7ed0f810 — 위 집필 판 줄과 같은 변경)
  // 2026-10-30 PDCA 작성 기준(pdca.md 끼움 · 블록 stage · 작업 절차 8번 · 블록 몫 · task 줄 · schema block.stage)으로 판 바뀜(@7ed0f810 → @c07133e6 — 주요사업 판 그대로)
  // 2026-10-30 PDCA 보정(pdca.md 끼움 · 작업 절차 8번)으로 outline도 바뀜(@c07133e6 → @4683ed14 — 위 집필 판 줄과 같은 변경)
  // 2026-10-30 사용자 결정(위 집필 판 줄과 같은 pdca.md 문장)으로 outline도 바뀜(@4683ed14 → @2b42964c — 주요사업 판 그대로)
  // 2026-10-30 값 충돌(schema conflicts·conflict.* · system 3번·출력 규칙 · task 줄) · 제목 완료형(system 2번) · 비교 시점 need(system 3번) · 끼운 inputs·blocks#choose로 판 바뀜(@2b42964c → @b57ceb9e — 주요사업 판 그대로)
  // 2026-11-02 올해 계량 실적 출처를 원장으로(부서 입력 절 actuals.kpiInput 삭제·「부서 입력」 문구를 원장 기준으로 — report-draft·report-draft-mg request·inputs, report-block request 근거 머리, lib/reports/actuals.ts ledgerFigure)로 outline도 바뀜(@b57ceb9e → @e5d3dd3b — 끼운 report-draft-mg inputs)
  // 2026-11-03 올해 실적: 원장에 없으면 이 과제 근거 첨부 값 — 구성안 재료표(system 3번)에 「연결하지 않은 같은 보고서 자료의 수치는 이름이 같아도 수치 재료로 안 뽑음」으로 판 바뀜(@e5d3dd3b → @a667ef6b)
  // 2026-11-03 system 3번 같은 보고서 자료 문장을 코드(composition.ts unlinkedToNeed — 출처가 그 자료인 수치 재료를 need로 바꿈)와 맞춤(재료 출처에 첨부 번호·이름)으로 판 바뀜(@a667ef6b → @4915aa81)
  // 2026-11-04 이야기 틀 ⑬~⑮(끼운 report-draft-mg/stories.md, system 5번·request·schema story 「15종」)로 판 바뀜(@4915aa81 → @c2c704f7 — 주요사업 report-outline도 stories.md ⑬~⑯·「16종」으로 바뀜, 판 고정 시험은 없음)
  // 2026-11-10 T1 틀 다양성: 끼운 stories.md ④ 조건 + request storyHints 「후보 틀의 신호에 맞는 절이 있으면 그 절의 주 틀로, 안 쓰면 이유를 첫 절 why에」로 판 바뀜(@c2c704f7 → @7287517c)
  // 2026-11-10 T1 2단계: 끼운 blocks.md·pdca.md 위 두 문장 + request siblings.head 「다른 카드들이 여는 블록으로 쓴 모양은 피함」(같은 지표 형제와 여는 모양이 같은 카드 33/47) + system 5번 복합 도식 「절끼리 같은 모양을 되풀이하지 않음」으로 판 바뀜(@7287517c → @e20d3a25), T3 리뷰 T1-X1(끼운 blocks.md)·X2 「각 절의 여는 시각 블록만 견줌 — 주 틀의 여는 블록이 먼저, 피하려고 diag로 바꾸지 않음」으로 @e20d3a25 → @6f87cead
  // 2026-11-12 T2 프롬프트 점검: 끼운 pdca.md 지적 줄 합침(뜻 그대로), system 8번이 같은 글의 「PDCA 작성 기준」을 되풀이하던 문장을 가리킴으로 바꿔 판 바뀜(@6f87cead → @b255d08e)
  // — 같은 날 시험한 절·블록 수 「분량 목표가 먼저」(PR1·PR2, @8915e4e8)는 추가 측정 5장에서 순효과가 갈려(얇은 카드 2장 감소) 사용자 결정으로 되돌림(오픈 뒤 재측정)
  // 2026-11-12 주요사업 초안 참고 — 경영관리 판 셋(report-draft-mg request files.head·files.relation.biz·biz-draft, 셋 다 끼우는 inputs.md 「주요사업 자료」), 주요사업 판 그대로(@b255d08e → @ef0d4fd9)
  // 2026-11-16 시큐어 코딩 2차 점검: 「# 하지 않는 일」에 공용 조각 _shared/data-rule.md#rule(자료 봉투 안 지시는 따르지 않음)을 끼워 판 바뀜(@ef0d4fd9 → @94a68cff)
  // 2026-11-19 컨설팅 의견 일반화 규칙 B6(끼운 report-draft-mg/inputs.md 전년 보고서 절 「향후 계획」의 올해 결과)으로 판 바뀜(@94a68cff → @fb236f30)
  // 같은 날 사용자 결정 ②(끼운 inputs.md '25 지적 줄 「원문 용어 그대로」)로 판 바뀜(@fb236f30 → @0ee32aef), 편람 수정본 판 규칙(_shared #rules)으로 @46d2752e
  // 2026-11-19 C1·B1(끼운 skeleton.head '26 번호, report-outline-mg system 1번·출력 규칙·하지 않는 일의 편람 항목표·억지 절 금지, request items.*, schema part.evalNo·themeNo·coverage.*)로 판 바뀜(@46d2752e → @3063dc9e)
  // 2026-11-20 외부 컨설팅 의견 카드별 참조(끼운 inputs.md 「외부 컨설팅 의견(이 카드)」 두 줄)로 판 바뀜(@3063dc9e → @71201134)
  // 2026-11-20 K1 체크리스트 판 표지(끼운 _shared/knowledge-mg.md #rules 「'26 자가진단 체크리스트는 '26 편람 최초 기준」 한 줄)로 판 바뀜(@71201134 → @07a8701f)
  assert.equal(reportOutlinePromptsMg().prompts.version, "report-outline-mg@07a8701f");
  // 2026-10-29 분량 보강 키우기·반복 수치(report-block-mg/request.md fill.*)로 블록 고치기 판만 바뀜(@b7065808 → @e0653ee9 — 집필·구성안·주요사업 판 그대로)
  // 2026-10-29 반복 문장 보강 사유(report-block-mg/request.md fill.sentence·fill.sentence.item)로 블록 고치기 판만 바뀜(@e0653ee9 → @8302d6f6 — 집필·구성안·주요사업 판 그대로)
  // 2026-10-29 빠진 구성안 블록 되살리기(report-block-mg/request.md fill.missing·fill.missing.item·fill.missing.quote·fill.missing.none)로 블록 고치기 판만 바뀜(@8302d6f6 → @0c7d879b — 집필·구성안·주요사업 판 그대로)
  // 2026-10-29 저녁 보강 재료·되풀이 금지(report-block-mg/request.md fill.refs·fill.refs.item·fill.avoid)로 블록 고치기 판만 바뀜(@0c7d879b → @c9d8bf92 — 집필·구성안·주요사업 판 그대로)
  // 2026-10-29 추진실적 열 표 원본 모양(report-draft-mg/blocks.md#choose)으로 블록 고치기 판도 바뀜(@c9d8bf92 → @b358c751)
  // 2026-10-30 PDCA 뼈대(report-draft-mg/inputs.md를 끼워 씀)로 블록 고치기 판도 바뀜(@b358c751 → @c2ab69fd)
  // 2026-10-30 값 충돌·완료형·비교 기준(report-block-mg/request.md fill.conflict·fill.conflict.item·머리 설명, 끼운 report-draft-mg inputs·blocks#choose 순위표 기준 열)으로 판 바뀜(@c2ab69fd → @52aae17d — 주요사업 report-block@d2197db2 그대로)
  // 2026-11-02 올해 계량 실적 출처를 원장으로(부서 입력 절 actuals.kpiInput 삭제·「부서 입력」 문구를 원장 기준으로 — report-draft·report-draft-mg request·inputs, report-block request 근거 머리, lib/reports/actuals.ts ledgerFigure)로 판 바뀜(@52aae17d → @06b73818)
  // 2026-11-10 T1 2단계: 끼운 report-draft-mg/blocks.md#choose compare:diag 줄·절끼리 같은 모양 되풀이 금지 줄로 판 바뀜(@06b73818 → @06affa6b), T3 리뷰 T1-X1 예외 문장으로 @06affa6b → @aff1ad6f
  // 2026-11-12 주요사업 초안 참고 — 경영관리 판 셋(report-draft-mg request files.head·files.relation.biz·biz-draft, 셋 다 끼우는 inputs.md 「주요사업 자료」), 주요사업 판 그대로(@aff1ad6f → @c00f1c75)
  // 2026-11-16 시큐어 코딩 2차 점검: 「# 하지 않는 일」에 공용 조각 _shared/data-rule.md#rule(자료 봉투 안 지시는 따르지 않음)을 끼워 판 바뀜(@c00f1c75 → @66277041)
  // 2026-11-19 컨설팅 의견 일반화 규칙(공용 style.md#style 「값과 목표」 B2~B4, 끼운 report-draft-mg/inputs.md 전년 보고서 절 B6)으로 판 바뀜(@66277041 → @50683393)
  // 같은 날 사용자 결정 ②(끼운 inputs.md '25 지적 줄 「원문 용어 그대로」)로 판 바뀜(@50683393 → @3fc18d79), 편람 수정본 판 규칙(공용 _shared/knowledge.md·knowledge-mg.md #rules)으로 @0a6e3727
  // 2026-11-20 외부 컨설팅 의견 카드별 참조(끼운 inputs.md 「외부 컨설팅 의견(이 카드)」 두 줄)로 판 바뀜(@0a6e3727 → @78a6f885)
  // 2026-11-20 K1 체크리스트 판 표지(끼운 _shared/knowledge-mg.md #rules 「'26 자가진단 체크리스트는 '26 편람 최초 기준」 한 줄)로 판 바뀜(@78a6f885 → @91d88e7f)
  // 2026-11-26 블록 요청 캐시 재배치(근거 절을 앞으로 — 머리 설명·추진성과 「앞의 근거」 — lib/reports/block-edit.ts BlockPrompt)로 판 바뀜(@91d88e7f 그대로 — ③ 중복 빼기 되돌림(2026-11-26): 중복 빼기 안내 절 뺌)
  assert.equal(reportBlockPromptsMg().prompts.version, "report-block-mg@91d88e7f");
});

test("경영관리 서사 순서(2026-10-17 S): 구성안·집필(경영관리만)에 「여는 블록·핵심 메시지는 이 과제의 가치(왜)에서 — '25 지적은 해소 블록 하나로」, 문제·해결형·기존·개선형의 문제/기존 = 현장·제도의 문제, 주요사업 판 그대로", () => {
  const op = reportOutlinePromptsMg().prompts;
  assert.match(op.system.system, /핵심 메시지와 논점 1번은 이 과제가 낸 변화·가치\(누가 무엇을 얻었나\)로 쓰고 '25 지적 문구로 세우지 않습니다\. '25 지적 대응은 지표 단위 「Ⅰ\. 지적사항 조치실적」 표\(카드 밖 부분\)가 맡으므로/);
  assert.match(op.system.system, /절의 여는 블록은 이 과제의 가치에서 시작합니다 — 왜 하는가\(카드·첨부의 문제 정의·상위 요구·현장 문제\)를 보이고, '25 지적·평가위원 의견으로 열지 않습니다\. 외부 검증 재료가 있으면 블록 하나/);
  assert.match(op.system.system, /외부 검증\(수상·선정·인증·보도\)이 있으면 빠뜨리지 않고 재료로 뽑습니다/);
  assert.match(op.request.task, /절의 여는 블록과 핵심 메시지는 이 과제의 가치\(왜 — 문제 정의·상위 요구·현장 문제\)에서 시작합니다[^\n]*해소하는 블록 하나에서만 다룹니다\(앱이 지적 행과 가장 많이 겹치는 절에 지적개선 표지를 붙임\)/);
  assert.match(op.schema.message, /이 과제가 낸 변화·가치로 쓰고 '25 지적 문구로 세우지 않음/);
  assert.match(op.schema.points, /1번은 이 과제가 낸 변화·가치이고, '25 지적 해소는 넣더라도 1번이 아님/);
  const dp = reportDraftPromptsMg().prompts;
  assert.match(dp.system.system, /여는 블록은 이 과제를 왜 하는지\(카드·첨부의 문제 정의·상위 요구·현장 문제\)부터 쓰고 '25 지적으로 열지 않습니다/);
  assert.match(dp.request["lens.group.critiques"], /절을 지적으로 열지 않고 그 지적을 실제로 해소하는 블록 하나에서만 보입니다/);
  for (const sys of [op.system.system, dp.system.system]) {
    assert.match(sys, /③ 문제·해결형 — 현장·제도의 문제 먼저\(이용자·현장의 불편, 제도·환경의 한계 — '25 지적은 문제의 근거 중 하나일 수 있으나 지적으로 열지 않음\)/);
    assert.match(sys, /④ 기존·개선형 — As-Is → To-Be\(기존 = 현장·제도에서 드러난 한계 — '25 지적 문구가 아님\)/);
  }
  // 주요사업 경평 프롬프트·경영관리 블록 고치기에는 없음(판 그대로)
  for (const p of [reportOutlinePrompts().prompts, reportDraftPrompts().prompts, reportBlockPromptsMg().prompts]) assert.doesNotMatch(JSON.stringify(p), /지적사항 조치실적」 표/);
});

test("컨설팅 의견 일반화 규칙(2026-11-19 B2~B4): 공용 문체 「값과 목표」가 두 트랙 집필·블록 고치기·지표 단위 시스템 프롬프트에 들어가고, 「문체 보강」에는 겹친 구절이 없음", () => {
  const systems = {
    "report-draft": reportDraftPrompts().prompts.system.system,
    "report-draft-mg": reportDraftPromptsMg().prompts.system.system,
    "report-block": reportBlockPrompts().prompts.system.system,
    "report-block-mg": reportBlockPromptsMg().prompts.system.system,
    "report-unit-mg": reportUnitPromptsMg().prompts.system.system,
  };
  for (const [name, sys] of Object.entries(systems)) {
    // B2 목표 하향·유지형
    assert.match(sys, /목표 하향·유지: 올해 목표가 전년 실적보다 낮거나, 같거나\(만점 유지 포함\), 이미 넘긴 값이면 근거에 있는 사유[^\n]*【확인: 목표 하향·유지 사유】[^\n]*「현실성 고려」 같은 말로 메우지 않습니다\. 이런 목표의 달성\(달성률 100% 초과 포함\)을 개선 성과처럼 쓰지 않습니다/, `${name} B2`);
    // B3 값의 성격
    assert.match(sys, /값의 성격: 근거가 실측·추정·잠정·목표를 가려 적은 값은 그 성격을 칸이나 note에 함께 씁니다[^\n]*추정·잠정값과 실측값으로 증감을 셈하지 않습니다\. 도입 전 기준선이 추정이면 추정이라고 밝힙니다\. 정의·산식·조사 문항이 바뀐 지표는 신기준으로 다시 셈한 전년 값이 근거에 있을 때만 전년과 견주고/, `${name} B3`);
    // B4 0건 실적
    assert.match(sys, /0건 실적: 신고·접수·사고처럼 0이 좋은 결과인 실적이 근거에 「0건」으로 있으면 빼지 않고 그 체계\(채널·절차·예방 활동\)와 함께 「접수 0건」처럼 씁니다\. 근거에 0건이라는 말이 없으면 0으로 채우지 않습니다/, `${name} B4`);
  }
  // 지표 단위 표 칸 글은 「값과 목표」 규칙도 씀(블록·판면·강조 규칙은 계속 안 씀)
  assert.match(systems["report-unit-mg"], /표 칸 글에는 불릿\(개조식\)·읽히는 문장·값과 목표 규칙만 씁니다/);
  // 주요사업 「문체 보강」은 값의 성격을 되풀이하지 않음(공용 「값과 목표」로 옮김)
  for (const name of ["report-draft", "report-block"] as const) {
    assert.doesNotMatch(systems[name], /예상 절감·TO-BE 목표는 실적과 구분하며/);
    assert.doesNotMatch(systems[name], /예측 규모는 실적으로 쓰지 않습니다/);
    assert.match(systems[name], /계획과 실적: 「방안 마련」은 완료가 아니고, 후속 단계는 계획으로 적어 완료·진행·미착수를 나눕니다/);
  }
});

test("컨설팅 의견 일반화 규칙(2026-11-19 B5): 지표 단위 「지적사항 조치실적」은 지적 대상에 직접 답하는 조치를 먼저 — 다른 대상 조치는 보조, 원문 용어 그대로, 직접 대응이 없으면 【확인】", () => {
  const sys = reportUnitPromptsMg().prompts.system.system;
  assert.match(sys, /\[F\] 「조치 및 개선실적」\(field actions\): [^\n]*첫 줄은 지적이 가리킨 대상·문제에 직접 답하는 조치 요지[^\n]*대상이 다른 조치\(예: 처우개선 지적에 신규 채용\)는 보조 실적으로 그 뒤에 둡니다\. 지적 원문의 용어\(구분·대상 이름\)를 바꾸지 않습니다\. 직접 대응한 조치의 실행이 근거에 없으면[^\n]*첫 줄에 【확인: 지적 직접 대응 조치】를 둡니다/);
  assert.doesNotMatch(sys, /【확인: 조치 실적】/);
  // 경평 초안 본문(두 트랙)에는 【확인: 지적 직접 대응 조치】를 넣지 않고, '25 지적 줄에 「원문 용어 그대로」 한 구절만(사용자 결정 ②)
  for (const p of [reportDraftPrompts(), reportDraftPromptsMg(), reportOutlinePrompts(), reportOutlinePromptsMg(), reportBlockPrompts(), reportBlockPromptsMg()]) {
    assert.doesNotMatch(p.prompts.system.system, /지적 직접 대응 조치/, p.prompts.version);
    assert.match(p.prompts.system.system, /'25 평가위원 지적[^\n]*지적개선 마커[^\n]*지적을 옮길 때는 원문의 용어\(구분·대상 이름\)를 바꾸지 않습니다/, p.prompts.version);
  }
});

test("컨설팅 의견 일반화 규칙(2026-11-19 B6): 전년 보고서 절에 「향후 계획·추진 예정·착수」로 적은 일의 올해 결과 자리 — 두 트랙 집필·구성안·블록 고치기", () => {
  const mgRule = /전년 본문에 「향후 계획·추진 예정·착수」로 적은 일은 올해 결과의 자리를 둡니다 — 한 일은 결과를, 못 한 일은 근거에 있는 사유와 함께 사실대로 쓰고, 결과가 근거에 없으면 완료로 쓰지 않고 「올해 실적」 줄대로 채울 자료로 남깁니다\. '25 평가위원이 좋게 본 항목은 올해 근거에 실적이 있으면 빠뜨리지 않습니다/;
  for (const p of [reportDraftPromptsMg(), reportOutlinePromptsMg(), reportBlockPromptsMg()]) assert.match(p.prompts.system.system, mgRule, p.prompts.version);
  const bizRule = /이어지는 과제의 전년 절에 「향후 계획·추진 예정·착수」로 적은 일은 올해 결과의 자리를 둡니다 — 한 일은 결과를, 못 한 일은 근거에 있는 사유와 함께 사실대로 쓰고, 결과가 근거에 없으면 완료로 쓰지 않고 【확인: …】로 둡니다\(「올해 실적」의 자리표시 한도 안\)\. '25 평가위원이 좋게 본 항목은 올해 근거에 실적이 있으면 빠뜨리지 않습니다/;
  for (const p of [reportDraftPrompts(), reportOutlinePrompts(), reportBlockPrompts()]) assert.match(p.prompts.system.system, bizRule, p.prompts.version);
  // 지표 단위: 2025 같은 장 표의 「’26년 개선방안」 → 올해 [F]·[Q] 결과(사용자 결정 ②)
  assert.match(reportUnitPromptsMg().prompts.system.system, /2025 보고서의 같은 장:[^\n]*그 표의 「’26년 개선방안」에 적은 일은 올해 \[F\]·\[Q\] 칸에 결과 자리를 둡니다 — 한 일은 결과를, 못 한 일은 근거에 있는 사유와 함께 쓰고, 결과가 근거에 없으면 【확인: ’26년 개선방안 이행 결과】로 둡니다/);
});

test("편람 항목 대응(2026-11-19 B1): 경영관리 구성안 요청에 「'26 편람 평가 항목」 절(items.*)·답 스키마 coverage(문자열 — enum·literal 없음), 시스템은 편람 항목표 번호·신설 대주제·억지 절 금지, 집필 골격 머리는 '26 번호 — 주요사업 판에는 없음", () => {
  const o = reportOutlinePromptsMg();
  for (const k of ["items.head", "items.item", "items.point", "items.mine", "items.other", "items.candidates", "items.none", "items.taken", "items.ref", "items.tail"]) assert.ok(o.prompts.request[k], `report-outline-mg/request.md @${k}`);
  assert.match(o.prompts.request["items.tail"], /「이 카드 추천」 항목은 하나도 빠짐없이 coverage에 한 줄씩/);
  assert.match(o.prompts.request["items.tail"], /억지로 절을 세우지 않습니다/);
  for (const k of ["coverage", "coverage.item", "coverage.part", "coverage.state", "coverage.why"]) assert.ok(o.prompts.schema[k], `report-outline-mg/schema.md @${k}`);
  const sys = o.prompts.system.system;
  assert.match(sys, /신설 평가내용은 대주제 하나\(번호 1\)를 새로 세웁니다/);
  assert.match(sys, /편람 항목표\(「'26 편람 평가 항목」\)에 없는 평가내용 번호를 만들기/);
  assert.doesNotMatch(sys, /2025 보고서에 없는 평가내용 번호를 만들기/);
  assert.match(reportDraftPromptsMg().prompts.request["skeleton.head"], /'26 편람\(11\.13 수정\) 번호/);
  // 답 스키마의 coverage 칸은 모두 문자열·숫자(코드가 정리 — 한 값 enum·literal로 묶으면 구조화 출력 파싱이 통째로 실패)
  const cov = JSON.stringify(z.toJSONSchema(o.schema).properties?.coverage);
  assert.match(cov, /"item":\{[^}]*"type":"string"/);
  assert.match(cov, /"state":\{[^}]*"type":"string"/);
  assert.ok(!cov.includes('"enum"') && !cov.includes('"const"'), cov);
  for (const p of [reportOutlinePrompts().prompts, reportDraftPrompts().prompts]) assert.doesNotMatch(JSON.stringify(p), /'26 편람 평가 항목/);
});

test("평가구분 지표 초안(-ev, 2026-11-23): 경영관리 절 전부 + 평가구분 절, 자리표시는 경영관리 절의 것만(같은 코드가 채움), 지침 두 자리는 요청 글에만, 새 폴더 글에 기관·평가구분 이름 없음, 판 고정", () => {
  const pairs = [
    [reportDraftPromptsEv, reportDraftPromptsMg],
    [reportOutlinePromptsEv, reportOutlinePromptsMg],
    [reportBlockPromptsEv, reportBlockPromptsMg],
  ] as const;
  for (const [ev, mg] of pairs) {
    const e = ev().prompts;
    const g = mg().prompts;
    for (const f of ["system", "request", "schema"] as const)
      for (const k of Object.keys(g[f])) {
        assert.ok(k in e[f], `${e.feature}/${f}.md에 경영관리 절 「${k}」가 없음`);
        for (const x of placeholders(e[f][k])) assert.ok(placeholders(g[f][k]).includes(x), `${e.feature}/${f}.md @${k}: 경영관리 절에 없는 자리표시 {{${x}}}`);
      }
    assert.doesNotMatch(JSON.stringify(e.system), /kindGuide|indicatorGuide/, `${e.feature}: 기관 지침은 시스템 프롬프트에 넣지 않음`);
  }
  // 평가구분 절은 집필 묶음(구성안·집필 공용 자료 블록)에만
  const dr = reportDraftPromptsEv().prompts;
  assert.deepEqual(Object.keys(dr.request).filter((k) => !(k in reportDraftPromptsMg().prompts.request)).sort(), [...EV_REQUEST_SECTIONS].sort());
  assert.deepEqual(Object.keys(reportOutlinePromptsEv().prompts.request).sort(), [...Object.keys(reportOutlinePromptsMg().prompts.request), ...EV_OUTLINE_SECTIONS].sort());
  assert.deepEqual(Object.keys(reportBlockPromptsEv().prompts.request).sort(), Object.keys(reportBlockPromptsMg().prompts.request).sort());
  // 시스템 자리표시 = 경영관리와 같음(집필 style·rules, 구성안 골격 판정, 블록 고치기 없음)
  assert.deepEqual(placeholders(dr.system.system), ["style", "rules"]);
  assert.deepEqual(placeholders(reportOutlinePromptsEv().prompts.system.system), placeholders(reportOutlinePromptsMg().prompts.system.system));
  assert.deepEqual(placeholders(reportBlockPromptsEv().prompts.system.system), []);
  // 지침 두 자리와 평가구분 절 채우기
  assert.deepEqual(placeholders(dr.request["guide.kind"]), ["kindGuide"]);
  assert.deepEqual(placeholders(dr.request["guide.indicator"]), ["indicatorGuide"]);
  // 분량 채움 보강 앞 지표 작성 지침(2026-11-25 — lib/evals/guide.ts guideFillLead): 지표 지침만, 구성안·블록 모양·글 한도는 지킴
  assert.deepEqual(placeholders(dr.request["guide.fill"]), ["indicatorGuide"]);
  assert.match(dr.request["guide.indicator"], /^「지표 작성 지침」[^\n]*주 작성 지시[^\n]*평가구분 공통 지침과 다르면 이 지침이 앞섭니다/);
  assert.match(dr.request["guide.fill"], /^「지표 작성 지침」[^\n]*블록 모양·라벨·칸 수·글 한도와 승인된 구성안의 짜임은 그대로 지킵니다/);
  const vars = { kindGuide: "공통 지침", indicatorGuide: "지표 지침", count: 2, no: 1, title: "더미 사업", pages: 2, height: 400, themes: 4, indicator: "더미 지표", basis: "전년 기준", rest: "", evals: "2", n: 1, name: "더미 파일", relation: "더미 표지", part: "더미 몫" };
  for (const k of EV_REQUEST_SECTIONS) assert.doesNotMatch(fillFrom(dr, "request", k, vars), /\{\{\w+\}\}/, k);
  for (const phrase of ["근거 아님", "실적 아님", "평가 대상 계획", "올해 값으로 쓰지 않음", "사실·숫자 근거 아님"]) assert.ok(EV_REQUEST_SECTIONS.some((k) => k.startsWith("files.note.") && dr.request[k].includes(phrase)), `자료 표지 「${phrase}」`);
  // 새 폴더 글(편집자 메모 아래 절 글, 끼움 줄 제외)에 기관 이름·평가구분 이름·과제번호 없음 — 이름은 요청 머리·지침 자리로만
  for (const feature of ["report-draft-ev", "report-outline-ev", "report-block-ev"])
    for (const name of readdirSync(join(ROOT, PROMPT_ROOT, feature)).filter((n) => n.endsWith(".md"))) {
      const text = readFileSync(join(ROOT, PROMPT_ROOT, feature, name), "utf8");
      const own = text.slice(Math.max(0, text.search(/^<!-- @/m))).split("\n").filter((l) => !/^\{\{>[^}]*\}\}$/.test(l.trim())).join("\n");
      assert.doesNotMatch(own, /KCA|동반성장|기관장평가|과제번호/, `${feature}/${name}`);
    }
  // 새 판(평가구분 폴더 또는 끼운 경영관리·공용 조각을 고치면 바뀜 — 기존 판 고정 시험은 그대로). 2026-11-25 지표 작성 지침 문구·자리(guide.*·inputs·role·stories·구성안 system)·성과 대주제 닫기(close.themes)·공통 파일 몫(items.group.common·shared, mode.project)으로 바뀜
  // 2026-11-25 밤 재료 있는 평가내용을 비우지 않음(report-draft-ev/inputs.md 「올해 실적」·request.md items.group.shared, report-outline-ev items.tail·system·schema coverage.state)으로 세 판 바뀜(@974bcbf6 → @89cc3577, 구성안 @bf9f3d44 → @e65fba65, 블록 고치기 @083770a1 → @61f265e9 — 경영관리 판 그대로)
  // 같은 날 경영관리 절 files.relation.described·biz-described를 같이 둠(평가구분 요청 글은 이 절을 쓰지 않아 그대로 — 자료 표지는 files.note.*)으로 집필 판만 바뀜(@89cc3577 → @de99a4c8)
  // 2026-11-26 요청 때 절 나누기 표지(files.trimmed·files.item.part·files.part.* — lib/evals/file-sections.ts)로 집필 판 바뀜(@de99a4c8 → @51dedbc8)
  // 2026-11-27 집필 자료 블록의 타 기관 사례 첨부 줄(files.note.peer.draft — lib/evals/materials.ts stage draft, XFILE C)로 집필 판 바뀜(@51dedbc8 → @1233601a — 구성안·블록 고치기 판 그대로)
  // 2026-12-07 그림 판독 구간의 관계 문구(request files.relation.imageRead — 숫자 근거 파일에 확인 전 판독 구간이 남았을 때만 자료 표지 뒤에 붙음, lib/evals/materials.ts relationOf)로 집필 판 바뀜(@1233601a → @b1de2804 — 구성안·블록 고치기 판 그대로)
  // 2026-12-11 올해 실적 【확인】 자리 규칙 하나로(plan.materialsHead·inputs·role·output·actuals.monthlyNone, report-block-ev system — EA#1·EB#2) + 집필 분량 쪽 근거 절(volume.limit.*·volume.items.loose — mg-draft.ts mgPlanPrompt가 pagesBasis로 고름, EC#8)과 성과 대주제 절의 수치 띠만 전년 칸 절반 이하(inputs.md — actuals.ts yearIssues unit·outcomeAt과 같은 기준)로 세 판 바뀜(@b1de2804 → @b4ca9043, 구성안 @e65fba65 → @a98a88e5 — 평가내용별 블록 수 감·절 하한 대주제 수·쪽 근거 절 EV_OUTLINE_SECTIONS, EA#2, 블록 고치기 @61f265e9 → @dd184803 — 경영관리 판 그대로)
  assert.equal(dr.version, "report-draft-ev@b4ca9043");
  // 2026-11-25 저녁 구성안 평가내용별 분량 묶음(report-outline-ev/request.md#volume.tail — 영역·평가내용 쪽 목표의 약 80%, lib/evals/engine.ts evPlanTrim)으로 판 바뀜(@7dcacf7b → @bf9f3d44 — 경영관리 report-outline-mg 그대로)
  // 같은 날 비평 되돌림(FX R1·P3): 지침이 블록 수를 정하면 그 수를 따름(volume.items.rule·loose) + 「쪽 근거가 규정이면 그 쪽수」(system)로 구성안 판만 바뀜(@a98a88e5 → @ecda03f6 — 집필·블록 고치기 판 그대로)
  assert.equal(reportOutlinePromptsEv().prompts.version, "report-outline-ev@ecda03f6");
  // 2026-11-26 블록 요청 캐시 재배치(근거 절을 앞으로 — 머리 설명·추진성과 「앞의 근거」 — lib/reports/block-edit.ts BlockPrompt)로 판 바뀜(@61f265e9 그대로 — ③ 중복 빼기 되돌림(2026-11-26): 중복 빼기 안내 절 뺌)
  assert.equal(reportBlockPromptsEv().prompts.version, "report-block-ev@dd184803");
});
