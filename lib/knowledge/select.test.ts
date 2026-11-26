// 공통 지식 선별 방식(실험, 기본 꺼짐) — 통째로 넣기 출력 바이트 불변 + 선별 묶음 규칙. 합성 조각만 씀(fixtures/bundle-synthetic.ts)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assistPrompts, assistPromptsMg, chatPrompts, chatPromptsMg, commentPromptsMg, reportDraftPrompts, reportDraftPromptsMg } from "../prompts/sets.ts";
import { type BundleChunk, type KnowledgeBundle, RULES_DIGEST_UNIT, buildBundle, bundleRefs, layerOf, listText, relevantRefs, sharedTexts } from "./bundle.ts";
import { SELECTABLE_ROLES, chunkRole } from "./chunk-role.ts";
import { SYN_BIZ_CARD, SYN_BIZ_LINKED, SYN_CHUNKS, SYN_MG_CARD, SYN_MG_LINKED, SYN_PROMPTS } from "./fixtures/bundle-synthetic.ts";
import { chunkHash } from "./rules-digest.ts";
import { type CardSelection, SELECT_FEATURES, SELECT_MIN_KEYS, applySelection, digestCovers, digestFresh, digestScopeFresh, fillSelectionKeys, rawRules, rolesOf, selectFeatures, selectNoteOf, splitSelectTag, selectOn, selectPurposes, selectTag, selectTrackOn, selectTracks } from "./select.ts";

const BASELINE = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/bundle-baseline.json"), "utf8")) as Record<string, unknown>;
const cases = (chunks: BundleChunk[]): Record<string, KnowledgeBundle> => ({
  "biz-card": buildBundle(chunks, SYN_BIZ_CARD, SYN_BIZ_LINKED, "plan/task/1-1", "card"),
  "biz-report": buildBundle(chunks, SYN_BIZ_CARD, SYN_BIZ_LINKED, null, "report"),
  "mg-card": buildBundle(chunks, SYN_MG_CARD, SYN_MG_LINKED, null, "card"),
});
const outputs = (b: KnowledgeBundle) => JSON.parse(JSON.stringify({ sharedTexts: sharedTexts(SYN_PROMPTS, b), listText: listText(SYN_PROMPTS, b), bundleRefs: bundleRefs(b), relevantRefs: relevantRefs(b) }));

const digestChunk = (key: string, track: string, business: string | null, text: string): BundleChunk => ({ chunk_key: key, doc_id: "digest", seq: 0, unit_type: RULES_DIGEST_UNIT, track, business, title: key, text, context_prefix: null, meta: null });
const DIGESTS = [digestChunk("digest/biz", "주요사업", null, "규칙 문서 트랙 공통 [plan-2607/narr/I/1]"), digestChunk("digest/BZ-1", "주요사업", "BZ-1", "규칙 문서 BZ-1 [plan-2607/handbook26/BZ-1/k1]")];

test("바이트 불변: 선별 없는 묶음의 sharedTexts·listText·bundleRefs·relevantRefs가 선별 방식을 더하기 전 출력(fixtures/bundle-baseline.json)과 같음", () => {
  for (const [name, b] of Object.entries(cases(SYN_CHUNKS))) assert.deepEqual(outputs(b), BASELINE[name], name);
});

test("규칙 문서 조각(rules_digest)은 통째로 넣기 층에 안 들어감 — 적재돼 있어도 출력이 그대로", () => {
  for (const d of DIGESTS) {
    assert.equal(layerOf(d, "BZ-1"), null);
    assert.equal(layerOf(d, "BZ-1", "report"), null);
  }
  for (const [name, b] of Object.entries(cases([...SYN_CHUNKS, ...DIGESTS]))) assert.deepEqual(outputs(b), BASELINE[name], name);
});

test("selectPurposes: 쉼표 목록에서 card·report만, 비거나 모르는 값은 무시", () => {
  assert.deepEqual([...selectPurposes(undefined)], []);
  assert.deepEqual([...selectPurposes("")], []);
  assert.deepEqual([...selectPurposes("card")], ["card"]);
  assert.deepEqual([...selectPurposes(" Card , report ,writer,,")].sort(), ["card", "report"]);
  assert.deepEqual([...selectPurposes("on")], []);
});

test("selectFeatures·selectOn: 기능 단위 설정 — report,chat이면 경평·질문만, card는 card 용도 기능 전부, 기능을 안 넘기면 용도로만", () => {
  assert.deepEqual([...selectFeatures(" Chat ,report,writer, x")].sort(), ["chat", "writer"]);
  assert.deepEqual([...selectFeatures("card")], []);
  const env = "report,chat";
  assert.equal(selectOn(env, "report"), true);
  assert.equal(selectOn(env, "card", "chat"), true);
  assert.equal(selectOn(env, "card", "writer"), false, "작성지원은 통째로 넣기");
  assert.equal(selectOn(env, "card", "comment"), false, "코멘트는 통째로 넣기");
  assert.equal(selectOn(env, "card"), false, "기능을 모르면 용도(card)로만 — 꺼짐");
  for (const f of ["writer", "chat", "comment"] as const) assert.equal(selectOn("card", "card", f), true, `card는 ${f}도`);
  assert.equal(selectOn("card", "card"), true);
  assert.equal(selectOn("card", "report"), false);
  assert.equal(selectOn("chat", "report", "chat"), false, "기능은 card 용도 안에서만");
  assert.equal(selectOn(undefined, "card", "chat"), false);
});

const roles = rolesOf(SYN_CHUNKS);
const keysOf = (b: KnowledgeBundle) => b.layers.map((l) => [l.id, l.refs.map((r) => r.key)]);
const sel = (keys: string[], digest = { track: "규칙 문서 트랙 공통", unit: "규칙 문서 BZ-1" }): CardSelection => ({ keys, digest });

test("applySelection: 층에서 기준류·사례류가 빠지고 method·evidence·other는 원래 층에, 고른 키 순서 → 과제 연결 나머지 순으로 picked, 나머지 사례류는 unpicked", () => {
  const base = cases(SYN_CHUNKS)["biz-report"];
  const s = applySelection(base, sel(["rpt25-biz/BZ-1/b", "peer25-biz/b0-radio", "plan-2607/eval25/BZ-1/e1/p02", "plan-2607/handbook26/BZ-1/k1", "att3-2604/qa/BZ-2/1", "없는/키"]), roles);
  assert.deepEqual(keysOf(s), [["institution", ["up-m/1", "up-x/1"]], ["common", []], ["business", []]], "method(up-m)·other(up-x)만 남음");
  for (const r of s.layers.flatMap((l) => l.refs)) assert.ok(["method", "other", "evidence"].includes(chunkRole(SYN_CHUNKS.find((c) => c.chunk_key === r.key)!)));
  assert.deepEqual(
    s.select!.picked.map((r) => r.key),
    ["rpt25-biz/BZ-1/b", "peer25-biz/b0-radio", "plan-2607/eval25/BZ-1/e1/p02", "att3-2604/qa/BZ-1/1"],
    "기준류(편람)·범위 밖(다른 사업)·없는 키는 안 고름, 과제 연결(qa/BZ-1/1)은 고르지 않았어도 늘 넣음",
  );
  const unpicked = s.select!.unpicked.map((x) => x.key);
  const selectable = bundleRefs(base).filter((r) => ["critique", "survey", "prior", "case"].includes(roles.get(r.key)!)).map((r) => r.key);
  assert.deepEqual([...unpicked, ...s.select!.picked.map((r) => r.key)].sort(), selectable.sort(), "사례류는 picked·unpicked로 빠짐없이 갈림");
  assert.ok(unpicked.includes("plan-2607/eval25/BZ-1/e1/p01") && unpicked.includes("att3-2604/qa/bonus/1") && unpicked.includes("att3-2604/BZ-4/Q1"));
  assert.deepEqual(s.select!.unpicked.find((x) => x.key === "rpt25-biz/BZ-1/a"), { key: "rpt25-biz/BZ-1/a", title: "2025 보고서 1-1 가. 안테나 판독", unitType: "report_section" });
  assert.equal(s.select!.picked[0].text, "도서 지역 통신품질 측정 35곳", "고른 조각은 원문 그대로");
});

test("applySelection(경영관리 — 기준류 원문 그대로, raw): 서술·편람(기준류)과 핵심공통항목은 층에 그대로, 사례류만 고르고 규칙 문서 글은 비움", () => {
  assert.equal(rawRules("MG-3"), true);
  assert.equal(rawRules("BZ-1"), false);
  const s = applySelection(cases(SYN_CHUNKS)["mg-card"], sel([], { track: "꽂은 규칙 문서", unit: "꽂은 지표 규칙 문서" }), roles);
  assert.deepEqual(keysOf(s), [["institution", ["mg/plan/inst"]], ["common", []], ["business", ["mg/handbook/MG-3", "mg/core/MG-3"]]]);
  assert.deepEqual(s.select!.picked.map((r) => r.key), ["mg/eval/MG-3/1"], "과제 연결만");
  assert.deepEqual(s.select!.unpicked.map((x) => x.key), ["rpt25-mg-03/1"]);
  assert.deepEqual(s.select!.digest, { track: "", unit: "" }, "출처가 규칙 문서 글을 줘도 경영관리는 안 씀");
});

test("applySelection: 목록표 키는 요청에 원문이 든 조각만, 인용·숫자 대조(bundleRefs·relevantRefs)는 선별 전 원문 전부", () => {
  const base = cases(SYN_CHUNKS)["biz-card"];
  const s = applySelection(base, sel(["rpt25-biz/BZ-1/b"]), roles);
  const inRequest = new Set([...s.layers.flatMap((l) => l.refs.map((r) => r.key)), ...s.select!.picked.map((r) => r.key)]);
  for (const k of [...s.list.relevant, ...s.list.peers, ...s.list.prior, ...s.list.similar]) assert.ok(inRequest.has(k), k);
  assert.deepEqual(s.list.prior, ["rpt25-biz/BZ-1/b"]);
  assert.deepEqual(s.list.peers, []);
  assert.deepEqual(s.list.relevant, ["att3-2604/qa/BZ-1/1", "plan-2607/eval25/BZ-1/e1/p02"]);
  assert.equal(s.list.taskRow?.key, "plan/task/1-1");
  assert.deepEqual(bundleRefs(s), bundleRefs(base), "인용 대조는 원문 전부 + 과제 목록 행");
  assert.deepEqual(relevantRefs(s), relevantRefs(base));
});

test("sharedTexts(선별): 세 덩이 — 앞 둘(규칙 문서 + 남은 원문)은 카드·고른 키가 달라도 같고, 셋째(고른 원문)만 카드별", () => {
  for (const p of [assistPrompts().prompts, chatPrompts().prompts, reportDraftPrompts().prompts]) {
    const a = applySelection(buildBundle(SYN_CHUNKS, SYN_BIZ_CARD, SYN_BIZ_LINKED, "plan/task/1-1", "card"), sel(["rpt25-biz/BZ-1/b"]), roles);
    const b = applySelection(buildBundle([...SYN_CHUNKS].reverse(), { ...SYN_BIZ_CARD, data: { title: "선박 탑승 예측", executionTask: "" } }, [], null, "card"), sel(["peer25-biz/bplus-ship", "att3-2604/qa/BZ-1/2"]), roles);
    const [ta, tb] = [sharedTexts(p, a), sharedTexts(p, b)];
    assert.equal(ta.length, 3, p.feature);
    assert.equal(ta[0], tb[0], `${p.feature} 덩이 1`);
    assert.equal(ta[1], tb[1], `${p.feature} 덩이 2`);
    assert.notEqual(ta[2], tb[2]);
    assert.match(ta[0], /「공통 규칙 문서 — 기관 공통」[^\n]*사실·숫자의 근거가 아닙니다[^\n]*\n규칙 문서 트랙 공통/);
    assert.match(ta[0], /「근거 자료 ① 기관 공통 — 원문 그대로」 1건/);
    assert.ok(!ta[0].includes("관리계획 서술 하나") && !ta[1].includes("편람 지표 정의와 배점"), "기준류 원문은 안 들어감");
    assert.match(ta[1], /^「공통 규칙 문서 — 주요사업1 [^」]+」[^\n]*\n규칙 문서 BZ-1$/, "③에 남은 원문이 없으면 규칙 문서만");
    assert.match(ta[2], /^「이 과제에 고른 원문」 3건[^\n]*\n<source key="rpt25-biz\/BZ-1\/b"/);
    assert.ok(ta[2].includes('<source key="att3-2604/qa/BZ-1/1"') && !ta[2].includes("plan-2607/eval25/BZ-1/e1/p01"));
  }
});

test("sharedTexts(선별): 고른 조각이 없고 규칙 문서·남은 원문도 없으면 빈 덩이는 뺌", () => {
  const s = applySelection(cases(SYN_CHUNKS.filter((c) => chunkRole(c) !== "rule"))["mg-card"], { keys: [], digest: { track: "", unit: "" } }, roles);
  const t = sharedTexts(assistPromptsMg().prompts, { ...s, list: { ...s.list, relevant: [] }, select: { ...s.select!, picked: [] } });
  assert.equal(t.length, 1);
  assert.match(t[0], /^「근거 자료 ③ 경영관리 지표3 [^」]+ 지표 공통 — 원문 그대로」 1건/);
});

test("listText(선별): 목록 머리가 선별 방식 설명이고 끝에 고르지 않은 조각을 문서별 「key · 제목」으로, 「자료 확인 필요」 안내", () => {
  for (const p of [assistPrompts().prompts, reportDraftPrompts().prompts]) {
    const s = applySelection(cases(SYN_CHUNKS)["biz-card"], sel(["rpt25-biz/BZ-1/b"]), roles);
    const t = listText(p, s);
    assert.match(t, /^이 요청의 공통 지식은 선별 방식입니다/);
    assert.match(t, /관리계획 과제 목록의 이 과제 행:\n<source key="plan\/task\/1-1"/);
    assert.match(t, /「고르지 않은 조각」 10건 — [^\n]*「자료 확인 필요: <key>」/);
    assert.match(t, /\n- plan-2607\(3건\): plan-2607\/eval25\/BZ-1\/e1\/p01 · 제목 plan-2607\/eval25\/BZ-1\/e1\/p01 \| /);
    assert.match(t, /\n- rpt25-biz\(1건\): rpt25-biz\/BZ-1\/a · 2025 보고서 1-1 가\. 안테나 판독$/m);
  }
  // 경영관리 합성 카드는 지표 13이 아니고 가점 실사 연결도 없어 가점 실사(②)가 묶음에서 빠짐(bonus-scope.ts, 2026-11-21) — 남은 사례류는 전년 보고서 장 하나
  const mg = applySelection(cases(SYN_CHUNKS)["mg-card"], sel([]), roles);
  for (const p of [commentPromptsMg().prompts, reportDraftPromptsMg().prompts]) {
    assert.match(listText(p, mg), /「고르지 않은 조각」 1건[^\n]*\n- rpt25-mg-03\(1건\): rpt25-mg-03\/1 · /);
    assert.equal(sharedTexts(p, mg).length, 3);
  }
});

test("sharedTexts(선별, 경영관리 raw): 규칙 문서 덩이 없이 [① 원문 그대로(기준류 포함), ③ 원문 그대로(편람 포함), 고른 원문] — 목록 머리는 「기준 자료는 원문 그대로」", () => {
  for (const p of [assistPromptsMg().prompts, chatPromptsMg().prompts, commentPromptsMg().prompts]) {
    const s = applySelection(cases(SYN_CHUNKS)["mg-card"], sel(["rpt25-mg-03/1"], { track: "꽂은 규칙 문서", unit: "꽂은 지표 규칙 문서" }), roles);
    const t = sharedTexts(p, s);
    assert.equal(t.length, 3, p.feature);
    assert.ok(!t.some((x) => x.includes("공통 규칙 문서") || x.includes("꽂은")), "규칙 문서 덩이·글 없음");
    assert.match(t[0], /^「근거 자료 ① 경영관리 공통 — 원문 그대로」 1건[^\n]*기준 자료[^\n]*\n[\s\S]*경영관리 공통 서술/);
    assert.match(t[1], /^「근거 자료 ③ 경영관리 지표3 [^」]+ 지표 공통 — 원문 그대로」 2건[^\n]*\n[\s\S]*지표3 편람[\s\S]*지표3 핵심공통항목/);
    assert.match(t[2], /^「이 과제에 고른 원문」 2건[^\n]*\n<source key="rpt25-mg-03\/1"/);
    assert.match(listText(p, s), /^이 요청의 공통 지식은 선별 방식입니다: 기준 자료[^\n]*원문 그대로/);
  }
});

test("digestCovers: 기준류를 원문 그대로 두는 경영관리(raw)는 규칙 문서가 없어도 true", () => {
  assert.equal(digestCovers(SYN_CHUNKS, "MG-3", "card", sel([], { track: "", unit: "" })), true);
  assert.equal(digestCovers(SYN_CHUNKS, "MG-3", "report", sel([], { track: "", unit: "" })), true);
});

test("digestCovers: 이 평가단위 층에 기준류가 있는데 그 자리 규칙 문서가 비면 false(반쪽 선별 안 함)", () => {
  assert.equal(digestCovers(SYN_CHUNKS, "BZ-1", "card", sel([])), true);
  assert.equal(digestCovers(SYN_CHUNKS, "BZ-1", "card", sel([], { track: "있음", unit: " " })), false, "③ 편람·Pool 자리가 빔");
  assert.equal(digestCovers(SYN_CHUNKS, "BZ-1", "card", sel([], { track: "", unit: "있음" })), false, "①② 서술·편람 자리가 빔");
  const noOwnRules = SYN_CHUNKS.filter((c) => !(c.business === "BZ-1" && chunkRole(c) === "rule"));
  assert.equal(digestCovers(noOwnRules, "BZ-1", "card", sel([], { track: "있음", unit: "" })), true, "③에 기준류가 없으면 평가단위 규칙 문서는 없어도 됨");
});

test("selectTrackOn: 쉼표 목록(앞뒤 공백 무시)에 든 트랙만, 비면 모든 트랙 — 트랙만 적으면 용도·기능 전부", () => {
  for (const env of [undefined, "", " , "]) {
    assert.ok(selectTrackOn(env, "경영관리", "report"), String(env));
    for (const f of SELECT_FEATURES) assert.ok(selectTrackOn(env, "경영관리", "card", f), `${String(env)} ${f}`);
  }
  assert.ok(selectTrackOn("주요사업", "주요사업", "report"));
  assert.ok(selectTrackOn("주요사업", "주요사업", "card", "writer"));
  assert.ok(selectTrackOn("주요사업", "주요사업", "card"));
  assert.ok(!selectTrackOn("주요사업", "경영관리", "card", "chat"));
  assert.ok(selectTrackOn(" 경영관리 ,주요사업", "주요사업", "report"));
});

test("selectTrackOn: <트랙>:<값>|<값> — KNOWLEDGE_SELECT와 교집합, card는 card 용도 기능 셋 전부, 모르는 값은 무시(다 모르면 아무것도 안 켬)", () => {
  const env = "주요사업,경영관리:card";
  assert.ok(selectTrackOn(env, "주요사업", "report"));
  for (const f of SELECT_FEATURES) assert.ok(selectTrackOn(env, "경영관리", "card", f), f);
  assert.ok(selectTrackOn(env, "경영관리", "card"), "기능을 모르면 card가 있어야(있음)");
  assert.ok(!selectTrackOn(env, "경영관리", "report"), "경영관리 경평은 통째로 넣기");
  const chat = " 경영관리 : Chat | report ";
  assert.ok(selectTrackOn(chat, "경영관리", "card", "chat"));
  assert.ok(selectTrackOn(chat, "경영관리", "report"));
  assert.ok(!selectTrackOn(chat, "경영관리", "card", "writer"));
  assert.ok(!selectTrackOn(chat, "경영관리", "card"), "기능을 모르면 card가 있어야(없음)");
  assert.ok(!selectTrackOn(chat, "주요사업", "report"), "목록에 없는 트랙");
  assert.ok(selectTrackOn("경영관리:card|foo", "경영관리", "card", "writer"), "모르는 값만 무시");
  for (const bad of ["경영관리:foo", "경영관리:", "경영관리:on"]) {
    assert.ok(!selectTrackOn(bad, "경영관리", "card", "chat"), bad);
    assert.ok(!selectTrackOn(bad, "경영관리", "report"), bad);
  }
  assert.ok(selectTrackOn("경영관리:chat,경영관리", "경영관리", "report"), "같은 트랙을 두 번 — 트랙만 적은 것이 있으면 전부");
  assert.ok(selectTrackOn("경영관리:chat,경영관리:report", "경영관리", "report"), "값은 합침");
  assert.deepEqual([...selectTracks("주요사업, 경영관리:chat|card ,:report")].map(([t, v]) => [t, v && [...v].sort()]), [["주요사업", null], ["경영관리", ["card", "chat"]]], "트랙 이름이 빈 항목은 무시");
});

/** 이 트랙의 이 요청이 선별 방식 대상인지(설정만 — 출처·규칙 문서는 안 봄): KNOWLEDGE_SELECT 판정과 트랙 판정의 교집합 */
const settingOn = (select: string, tracks: string) => (track: string, purpose: "card" | "report", feature?: "writer" | "chat" | "comment") =>
  selectOn(select, purpose, feature) && selectTrackOn(tracks, track, purpose, feature);
const REQUESTS = [["report", undefined], ["card", "writer"], ["card", "chat"], ["card", "comment"]] as const;

test("운영 값 하위 호환: KNOWLEDGE_SELECT=report,chat + KNOWLEDGE_SELECT_TRACKS=주요사업 — 주요사업 경평·질문만 선별, 작성지원·코멘트와 경영관리 전부는 통째로 넣기(2026-11-07부터 운영과 같음)", () => {
  const on = settingOn("report,chat", "주요사업");
  assert.deepEqual(REQUESTS.map(([p, f]) => on("주요사업", p, f)), [true, false, true, false]);
  assert.deepEqual(REQUESTS.map(([p, f]) => on("경영관리", p, f)), [false, false, false, false]);
});

test("목표 설정: KNOWLEDGE_SELECT=report,card + KNOWLEDGE_SELECT_TRACKS=주요사업,경영관리:card — 주요사업은 넷 다, 경영관리는 과제원장 AI만(경평은 통째로 넣기)", () => {
  const on = settingOn("report,card", "주요사업,경영관리:card");
  assert.deepEqual(REQUESTS.map(([p, f]) => on("주요사업", p, f)), [true, true, true, true]);
  assert.deepEqual(REQUESTS.map(([p, f]) => on("경영관리", p, f)), [false, true, true, true]);
});

test("digestFresh: meta.sources의 key·해시(chunkHash)가 모두 지금 조각과 같아야 함 — 해시 다름·조각 사라짐·기록 없음은 낡음, 빈 목록은 그대로", () => {
  const src = SYN_CHUNKS[0];
  const withSources = (sources: unknown) => ({ ...DIGESTS[0], meta: { usage: "rules_digest", sources } });
  assert.ok(digestFresh([withSources([{ key: src.chunk_key, hash: chunkHash(src) }])], SYN_CHUNKS));
  assert.ok(!digestFresh([withSources([{ key: src.chunk_key, hash: chunkHash(src) }])], SYN_CHUNKS.map((c) => (c === src ? { ...c, title: "바뀐 제목" } : c))), "제목이 바뀌어도 해시가 다름");
  assert.ok(!digestFresh([withSources([{ key: src.chunk_key, hash: chunkHash(src) }])], SYN_CHUNKS.slice(1)), "원문 조각이 사라짐");
  assert.ok(!digestFresh([DIGESTS[0]], SYN_CHUNKS), "meta 없음");
  assert.ok(!digestFresh([withSources("x")], SYN_CHUNKS), "sources가 목록이 아님");
  assert.ok(digestFresh([withSources([])], SYN_CHUNKS), "확인할 원문이 없으면 그대로");
  assert.ok(digestFresh([], SYN_CHUNKS));
});

test("digestScopeFresh: 규칙 문서 sources가 지금 입력 범위와 key 집합·해시 모두 같아야 최신 — 새 조각·삭제·해시 변경·빈 sources 처리", () => {
  const scope = SYN_CHUNKS.slice(0, 3);
  const rec = (cs: BundleChunk[]) => cs.map((c) => ({ key: c.chunk_key, hash: chunkHash(c) }));
  const doc = (sources: unknown) => [{ ...DIGESTS[0], meta: { usage: "rules_digest", sources } }];
  assert.ok(digestScopeFresh(doc(rec(scope)), scope), "같음");
  assert.ok(!digestScopeFresh(doc(rec(scope)), [...scope, SYN_CHUNKS[3]]), "범위에 새 조각");
  assert.ok(!digestScopeFresh(doc(rec(scope)), scope.slice(1)), "범위에서 조각이 빠짐");
  assert.ok(!digestScopeFresh(doc(rec(scope)), scope.map((c, i) => (i === 0 ? { ...c, title: "바뀜" } : c))), "해시 변경");
  assert.ok(digestScopeFresh(doc([]), []), "빈 sources + 빈 범위");
  assert.ok(!digestScopeFresh(doc([]), scope), "빈 sources + 범위 있음");
  assert.ok(!digestScopeFresh(doc(undefined), []), "sources 기록 없음");
  assert.ok(digestScopeFresh([], scope), "규칙 문서가 없으면 판단 안 함");
  const [a, b] = [DIGESTS[0], DIGESTS[1]].map((d, i) => ({ ...d, meta: { sources: rec(scope.slice(i * 2, i * 2 + 2 - i)) } }));
  assert.ok(digestScopeFresh([a, b], scope), "조각이 여러 개면 sources 합집합");
});

test("applySelection keepRaw: 술어가 참인 기준류만 원래 층에 원문으로 남고(규칙 문서 글·고른 원문·제목 목록은 그대로), 거짓·안 넘김은 바이트까지 같음, 경영관리(raw)는 영향 없음", () => {
  const base = cases(SYN_CHUNKS)["biz-card"];
  const s0 = applySelection(base, sel(["rpt25-biz/BZ-1/b"]), roles);
  const never = applySelection(base, sel(["rpt25-biz/BZ-1/b"]), roles, () => false);
  assert.deepEqual(never, s0);
  for (const p of [assistPrompts().prompts, chatPrompts().prompts]) {
    assert.deepEqual(sharedTexts(p, never), sharedTexts(p, s0), p.feature);
    assert.equal(listText(p, never), listText(p, s0), p.feature);
  }
  // ③의 편람·층 상관없이 Pool·중장기만 — ②(공통지표 편람)·서술은 규칙 문서로
  const keep = (r: { unitType: string }, layer: string) => ["pool_indicator", "goal_indicator"].includes(r.unitType) || (r.unitType === "handbook_indicator" && layer === "business");
  const s = applySelection(base, sel(["rpt25-biz/BZ-1/b"]), roles, keep);
  assert.deepEqual(keysOf(s), [["institution", ["goal30-2605/1", "up-x/1"]], ["common", []], ["business", ["plan-2607/handbook26/BZ-1/k1", "pool25-biz/BZ-1/1"]]], "원래 층·순서 그대로");
  assert.deepEqual(s.select, s0.select, "규칙 문서 글(겹침 허용)·고른 원문·제목 목록은 그대로");
  const t = sharedTexts(assistPrompts().prompts, s);
  assert.ok(t[0].includes("중장기 목표지표 하나") && t[1].includes("편람 지표 정의와 배점") && t[1].includes("성과지표 Pool 하나"));
  assert.ok(!t.join("\n").includes("공통지표 편람") && !t.join("\n").includes("관리계획 서술 하나"));
  const mg = cases(SYN_CHUNKS)["mg-card"];
  assert.deepEqual(applySelection(mg, sel([]), roles, () => true), applySelection(mg, sel([]), roles), "raw는 이미 기준류를 원문으로 둠");
});

test("fillSelectionKeys: (고른 키 ∪ 과제 연결) 중 층에 든 사례류가 SELECT_MIN_KEYS개 미만이면 닮은 순(list.similar) 사례류로 그 수까지만 채움 — 이미 차면 빈 배열, 못 채우면 null", () => {
  const b = cases(SYN_CHUNKS)["biz-report"];
  const roles = rolesOf(SYN_CHUNKS);
  const selectable = new Set(b.layers.flatMap((l) => l.refs).filter((r) => (SELECTABLE_ROLES as readonly string[]).includes(chunkRole(SYN_CHUNKS.find((c) => c.chunk_key === r.key)!))).map((r) => r.key));
  const simSel = b.list.similar.filter((k) => selectable.has(k));
  const linked = b.list.relevant.filter((k) => selectable.has(k));
  assert.ok(simSel.length >= SELECT_MIN_KEYS, "합성 묶음은 닮은 순 사례류가 넉넉함");
  // 이미 min 이상
  const many = [...selectable].slice(0, SELECT_MIN_KEYS);
  assert.deepEqual(fillSelectionKeys(b, many, roles), []);
  // 0개: 과제 연결을 먼저 세고 모자란 만큼 닮은 순으로
  const fill = fillSelectionKeys(b, [], roles)!;
  assert.equal(fill.length, SELECT_MIN_KEYS - linked.length);
  assert.deepEqual(fill, simSel.filter((k) => !linked.includes(k)).slice(0, fill.length), "닮은 순 순서 그대로, 과제 연결은 다시 안 넣음");
  // 층에 없는 키·사례류가 아닌 키는 세지 않음
  assert.deepEqual(fillSelectionKeys(b, ["없는/조각", "plan-2607/handbook26/BZ-1/k1"], roles), fill, "층 밖·기준류 키는 셈에 안 들어감");
  // rejected는 채우지 않음
  const rej = new Set([fill[0]]);
  assert.ok(!fillSelectionKeys(b, [], roles, rej)!.includes(fill[0]));
  // 후보가 모자라면 null
  assert.equal(fillSelectionKeys(b, [], roles, new Set([...selectable].filter((k) => !linked.includes(k)))), null);
  assert.equal(fillSelectionKeys(b, [], roles, new Set(), selectable.size + 1), null, "층 전체로도 min 미만");
});

test("selectNoteOf·selectTag: 채움은 { filled }·`+selfill<N>`, 통째로 넣은 사유는 { miss }·`+whole:<사유>`, 둘 다 없으면 undefined·빈 글(예전 mode 그대로)", () => {
  const b = cases(SYN_CHUNKS)["biz-report"];
  assert.equal(selectNoteOf(b), undefined);
  assert.equal(selectTag(b), "");
  const s = applySelection(b, sel(["rpt25-biz/BZ-1/b"]), rolesOf(SYN_CHUNKS));
  assert.equal(selectTag(s), "", "선별만 됐으면 표지 없음");
  assert.deepEqual(selectNoteOf({ ...s, select: { ...s.select!, filled: ["a", "b"] } }), { filled: 2 });
  assert.equal(selectTag({ ...s, select: { ...s.select!, filled: ["a", "b"] } }), "+selfill2");
  assert.equal(selectTag({ ...s, select: { ...s.select!, filled: [] } }), "+selfill0", "채우기 길만 탔으면(과제 연결로 참) 0");
  assert.deepEqual(selectNoteOf({ ...b, selectMiss: "digest-stale" }), { miss: "digest-stale" });
  assert.equal(selectTag({ ...b, selectMiss: "few-keys" }), "+whole:few-keys");
});

test("splitSelectTag: selectTag를 붙인 mode를 앞 mode와 선별 표시로 되돌림 — 표지 없는 mode·모르는 사유는 그대로", () => {
  for (const base of ["improve", "turn:2", "edit:1,ask:2", "1p+3f+1prior+19lens", ""]) {
    assert.deepEqual(splitSelectTag(base), { base }, base);
    assert.deepEqual(splitSelectTag(`${base}+selfill3`), { base, note: { filled: 3 } });
    for (const miss of ["digest-missing", "digest-stale", "few-keys", "digest-gap"] as const) assert.deepEqual(splitSelectTag(`${base}+whole:${miss}`), { base, note: { miss } });
  }
  assert.deepEqual(splitSelectTag("improve+whole:other"), { base: "improve+whole:other" });
});
