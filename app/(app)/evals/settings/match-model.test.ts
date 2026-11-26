import assert from "node:assert/strict";
import test from "node:test";
import { INPUT_BUDGET } from "../../../../lib/ai/budget.ts";
import type { UnitSettingsView } from "../../../../lib/evals/settings.ts";
import { recommendFor } from "./match-recs.ts";
import { SIDE_WIDE_PX, readSideFold, sideFoldOpen } from "../../../../components/evals/side-fold-state.ts";
import { type LedgerCardInfo, type Recommendation, type StoredMatch, buildSlots, candidatesOf, confirmedCardIds, isCardUid, ledgerChars, matchCardHref, materialMeter, searchCards, type SearchCard, shownTerms } from "./match-model.ts";

const card = (id: string, taskNo: string, chars = 1000): [string, LedgerCardInfo] => [id, { id, uid: `u-${id}`, taskNo, title: `더미 과제 ${taskNo}`, team: "가나기획팀", chars }];
const cards = new Map([card("c1", "1-가"), card("c2", "2-나"), card("c3", "10-다"), card("c4", "3-라")]);
const st = (cardId: string, evalNo: number, status: StoredMatch["status"], method: StoredMatch["method"] = "rule"): StoredMatch => ({ cardId, evalNo, status, method, basis: null, rank: null });
const rec = (cardId: string, evalNo: number, rank: number): Recommendation => ({ cardId, evalNo, rank, terms: ["더미"], basis: "겹친 낱말 더미" });

test("후보: 저장된 행이 추천보다 먼저이고 추천 중복은 저장 행 상태를 따른다", () => {
  const list = candidatesOf(1, [st("c1", 1, "confirmed", "human"), st("c2", 1, "rejected")], [rec("c1", 1, 1), rec("c3", 1, 2), rec("c2", 1, 3)], cards);
  assert.deepEqual(list.map((c) => [c.cardId, c.status, c.origin]), [["c1", "confirmed", "stored"], ["c3", "recommended", "recommended"], ["c2", "rejected", "stored"]]);
  assert.equal(list[0].terms[0], "더미", "저장 행에 추천의 낱말·순위가 붙는다");
  assert.equal(list[0].rank, 1);
});

test("후보: 같은 입력이면 같은 순서(순위 → 과제번호 숫자 순)", () => {
  const recs = [rec("c3", 0, 2), rec("c1", 0, 2), rec("c2", 0, 1)];
  const a = candidatesOf(0, [], recs, cards).map((c) => c.cardId);
  const b = candidatesOf(0, [], [...recs].reverse(), cards).map((c) => c.cardId);
  assert.deepEqual(a, ["c2", "c1", "c3"]);
  assert.deepEqual(a, b);
});

test("후보: 원장 목록에 없는 과제(보관·삭제)는 저장 행도 건너뛴다", () => {
  assert.deepEqual(candidatesOf(0, [st("gone", 0, "confirmed")], [rec("gone", 0, 1)], cards), []);
});

test("후보: 회신에서 온 초기 후보(rule·auto)는 fromAuto 표지", () => {
  const [a, b] = candidatesOf(0, [st("c1", 0, "auto", "rule"), st("c2", 0, "auto", "human")], [], cards);
  assert.equal(a.fromAuto, true);
  assert.equal(b.fromAuto, false);
});

test("슬롯: 평가 기준 방식 지표는 슬롯 하나(지표 전체)", () => {
  const slots = buildSlots({ itemMode: "criteria", evals: [{ no: 1, title: "가" }, { no: 2, title: "나" }], itemTitles: {} }, [st("c1", 0, "confirmed")], [], cards);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].evalNo, 0);
  assert.equal(slots[0].confirmed.length, 1);
});

test("슬롯: 사업 방식은 0번 + 평가내용마다, 사업명이 비면 needsTitle, 슬롯끼리 후보가 섞이지 않는다", () => {
  const slots = buildSlots(
    { itemMode: "project", evals: [{ no: 1, title: "사업 가" }, { no: 2, title: "사업 나" }], itemTitles: { "1": "더미 사업", "2": "  " } },
    [st("c1", 0, "confirmed", "human"), st("c2", 1, "confirmed", "human"), st("c4", 2, "rejected", "human")],
    [rec("c3", 1, 1), rec("c3", 2, 1)],
    cards,
  );
  assert.deepEqual(slots.map((s) => s.evalNo), [0, 1, 2]);
  assert.deepEqual(slots.map((s) => s.needsTitle), [false, false, true]);
  assert.equal(slots[1].projectTitle, "더미 사업");
  assert.deepEqual(slots[0].confirmed.map((c) => c.cardId), ["c1"]);
  assert.deepEqual(slots[1].confirmed.map((c) => c.cardId), ["c2"]);
  assert.deepEqual(slots[1].pending.map((c) => c.cardId), ["c3"]);
  assert.deepEqual(slots[2].rejected.map((c) => c.cardId), ["c4"]);
});

test("확정 과제 id는 중복 없이, 확정만", () => {
  assert.deepEqual(confirmedCardIds([st("c1", 0, "confirmed"), st("c1", 2, "confirmed"), st("c2", 0, "auto"), st("c3", 1, "rejected")]), ["c1"]);
});

test("재료 크기: 공통 + 지표 + 확정 원장, 80% 이상 near · 넘으면 over", () => {
  const size = { common: 100, unit: 200, total: 300, unread: 1 };
  assert.deepEqual(materialMeter(size, 50), { common: 100, unit: 200, ledgers: 50, total: 350, ratio: 350 / INPUT_BUDGET, level: "ok", unread: 1 });
  assert.equal(materialMeter(size, INPUT_BUDGET * 0.8).level, "near");
  assert.equal(materialMeter(size, INPUT_BUDGET).level, "over");
});

test("원장 글자 수: JSON 길이, 깨진 값은 0", () => {
  assert.equal(ledgerChars({ a: "가" }), JSON.stringify({ a: "가" }).length);
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  assert.equal(ledgerChars(loop), 0);
});

test("추천 연결: recommendCards 결과가 슬롯·순위·겹친 낱말로 옮겨지고, 사업 방식에서 사업명이 빈 슬롯은 추천이 없다", () => {
  const ledger = (id: string, taskNo: string, title: string, body: string) => ({ id, uid: `u-${id}`, task_no: taskNo, title, team_name: "가나기획팀", eval_unit_id: "SG-3", data: { 추진내용: body } });
  const ledgers = [ledger("c1", "1-가", "더미 협력 지원", "더미 협력 지원 사업 운영"), ledger("c2", "2-나", "더미 교육", "교육 운영")];
  const unit = (itemMode: "criteria" | "project", titles: Record<string, { title?: string }>) =>
    ({ name: "더미 협력 지표", definition: "더미 협력 지원", evals: [{ no: 1, title: "더미 협력 지원 사업", pages: null, pagesRaw: "", themes: [], note: "", points: [] }], itemMode, itemNotes: titles }) as unknown as UnitSettingsView;
  const flat = recommendFor(unit("criteria", {}), ledgers);
  assert.ok(flat.length >= 1 && flat.every((r) => r.evalNo === 0));
  assert.equal(flat[0].cardId, "c1");
  assert.equal(flat[0].rank, 1);
  assert.ok(flat[0].terms.length > 0 && flat[0].basis);
  assert.deepEqual(recommendFor(unit("project", {}), ledgers), [], "사업명이 빈 슬롯은 추천 없음");
  assert.ok(recommendFor(unit("project", { "1": { title: "더미 협력 지원" } }), ledgers).every((r) => r.evalNo === 1));
});

const sc = (id: string, taskNo: string, title: string, team = "가나기획팀", track = "주요사업"): SearchCard => ({ id, uid: `u-${id}`, taskNo, title, team, track });
const pool = [sc("a", "10-다", "더미 사업"), sc("b", "2-나", "다른 과제", "라마지원팀"), sc("c", "경영관리7/7-1", "경영 더미", "가나기획팀", "경영관리"), sc("d", "7-가", "Alpha Plan")];

test("검색: 과제번호·이름·팀·번호 일부로 찾고 번호 숫자 순", () => {
  assert.deepEqual(searchCards(pool, "7-가", 20).rows.map((c) => c.id), ["d"]);
  assert.deepEqual(searchCards(pool, "경영관리7", 20).rows.map((c) => c.id), ["c"]);
  assert.deepEqual(searchCards(pool, "더미", 20).rows.map((c) => c.id), ["a", "c"]);
  assert.deepEqual(searchCards(pool, "라마지원", 20).rows.map((c) => c.id), ["b"]);
  assert.deepEqual(searchCards(pool, "가나기획팀", 20).rows.map((c) => c.id), ["d", "a", "c"]);
});

test("검색: 공백·NFC·대소문자 무시", () => {
  assert.deepEqual(searchCards(pool, " alpha   PLAN ", 20).rows.map((c) => c.id), ["d"]);
  assert.deepEqual(searchCards(pool, "다른 과제".normalize("NFD"), 20).rows.map((c) => c.id), ["b"]);
});

test("검색: 빈 검색어는 빈 결과, 상한을 넘으면 남은 수", () => {
  assert.deepEqual(searchCards(pool, "  ", 20), { rows: [], more: 0 });
  const r = searchCards(pool, "가나기획팀", 2);
  assert.equal(r.rows.length, 2);
  assert.equal(r.more, 1);
});

test("근거 줄 낱말: 낱말 목록이 있으면 앞 4개와 남은 수", () => {
  assert.deepEqual(shownTerms({ terms: ["가가", "나나", "다다", "라라", "마마", "바바"], basis: "겹친 낱말 6개(가가·나나)" }), { words: ["가가", "나나", "다다", "라라"], rest: 2 });
  assert.deepEqual(shownTerms({ terms: ["가가", "나나"], basis: null }), { words: ["가가", "나나"], rest: 0 });
});

test("근거 줄 낱말: 낱말 목록이 없으면 근거 글 괄호 안에서 앞 4개, 남은 수는 근거 글의 전체 수 기준", () => {
  assert.deepEqual(shownTerms({ terms: [], basis: "겹친 낱말 27개(가가·나나·다다·라라·마마·바바 외 21개) — 과제명에 3개" }), { words: ["가가", "나나", "다다", "라라"], rest: 23 });
  assert.deepEqual(shownTerms({ terms: [], basis: "겹친 낱말 2개(가가·나나)" }), { words: ["가가", "나나"], rest: 0 });
});

test("근거 줄 낱말: 겹친 낱말 꼴이 아닌 근거(직접 선택 등)·근거 없음은 빈 목록", () => {
  assert.deepEqual(shownTerms({ terms: [], basis: "직접 선택" }), { words: [], rest: 0 });
  assert.deepEqual(shownTerms({ terms: [], basis: null }), { words: [], rest: 0 });
});

test("재료 열 접힘: 고른 값이 없으면 폭 1680 미만 접힘·이상 펼침, 고른 값이 있으면 폭과 무관", () => {
  assert.equal(SIDE_WIDE_PX, 1680);
  assert.equal(sideFoldOpen("auto", 1512), false);
  assert.equal(sideFoldOpen("auto", 1679), false);
  assert.equal(sideFoldOpen("auto", 1680), true);
  assert.equal(sideFoldOpen("open", 1024), true);
  assert.equal(sideFoldOpen("closed", 2560), false);
});

test("재료 열 접힘: 저장 값은 open·closed만 받고 나머지는 auto", () => {
  assert.equal(readSideFold("open"), "open");
  assert.equal(readSideFold("closed"), "closed");
  for (const v of [null, undefined, "", "1", "OPEN"]) assert.equal(readSideFold(v), "auto", String(v));
});

test("후보·검색 줄에 cards.uid가 실린다(과제원장 보기 주소용)", () => {
  const list = candidatesOf(1, [st("c1", 1, "confirmed", "human")], [rec("c3", 1, 2)], cards);
  assert.deepEqual(list.map((c) => [c.cardId, c.uid]).sort(), [["c1", "u-c1"], ["c3", "u-c3"]]);
  assert.deepEqual(searchCards(pool, "7-가", 20).rows.map((c) => c.uid), ["u-d"]);
});

test("과제원장 보기 주소: 기준 주소(card 없는 매칭 창)에 card=<uid>만 넣고 뺌, uid가 없으면 매칭 목록만 — 다른 쿼리·경로 그대로", () => {
  const uid = "0b6f1c2e-1111-4a2b-9c3d-123456789abc";
  const other = "1a2b3c4d-2222-4a2b-9c3d-123456789abc";
  assert.equal(matchCardHref("/evals/SG-3?match=1", uid), `/evals/SG-3?match=1&card=${uid}`);
  assert.equal(matchCardHref("/evals/SG-3?match=1", null), "/evals/SG-3?match=1");
  assert.equal(matchCardHref("/evals?match=SG-3", uid), `/evals?match=SG-3&card=${uid}`, "목록 옆 창도 같은 함수");
  assert.equal(matchCardHref(`/evals?match=SG-3&card=${uid}`, other), `/evals?match=SG-3&card=${other}`, "이미 있으면 바꿈");
  assert.equal(matchCardHref(`/evals/SG-3?match=1&from=%2Fevals&card=${uid}`, null), "/evals/SG-3?match=1&from=%2Fevals", "빼도 from은 남음");
  assert.equal(matchCardHref("/evals/SG-3", uid), `/evals/SG-3?card=${uid}`);
  assert.equal(matchCardHref(`/evals/SG-3?card=${uid}`, null), "/evals/SG-3");
  assert.equal(isCardUid(uid), true);
  assert.equal(isCardUid(uid.toUpperCase()), true);
  for (const bad of ["", "u-c1", `${uid}/x`, `${uid} `, "1-가"]) assert.equal(isCardUid(bad), false, bad);
});
