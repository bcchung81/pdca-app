// 평가구분 자료 범위(lib/evals/scope.ts — XFILE 계약 §3.1): 세 값 풀이 · 범위 밖 undefined · 정렬(compareUnitId) · 올린 자리 = 첫 지표 · 검사 문구 · 표지 글
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkScope, homeOf, inScope, scopeColumn, scopeLabel, scopeOfRow, unitIdFor } from "./scope.ts";

test("scopeOfRow: unit_ids null·없음 = 지금 뜻(올린 자리), [] = 공통, 배열 = 정렬·중복 없는 지표들", () => {
  assert.equal(scopeOfRow({ eval_unit_id: null }), null);
  assert.equal(scopeOfRow({ eval_unit_id: null, unit_ids: null }), null);
  assert.deepEqual(scopeOfRow({ eval_unit_id: "CE-3", unit_ids: null }), ["CE-3"]);
  assert.deepEqual(scopeOfRow({ eval_unit_id: "CE-3" }), ["CE-3"]);
  assert.equal(scopeOfRow({ eval_unit_id: "CE-3", unit_ids: [] }), null);
  assert.deepEqual(scopeOfRow({ eval_unit_id: "CE-10", unit_ids: ["CE-10", "CE-2", "CE-10", "CE-1"] }), ["CE-1", "CE-2", "CE-10"]);
});

test("inScope·unitIdFor: 공통은 모든 지표(null), 범위 안은 그 지표 id, 범위 밖은 undefined", () => {
  assert.equal(inScope(null, "CE-1"), true);
  assert.equal(inScope(["CE-1", "CE-8"], "CE-8"), true);
  assert.equal(inScope(["CE-1", "CE-8"], "CE-2"), false);
  assert.equal(unitIdFor(null, "CE-1"), null);
  assert.equal(unitIdFor(["CE-1", "CE-8"], "CE-8"), "CE-8");
  assert.equal(unitIdFor(["CE-1", "CE-8"], "CE-2"), undefined);
});

test("scopeColumn·homeOf: 공통 [] · null, 지표들은 정렬본 · 첫 지표(숫자 순 — CE-2가 CE-10보다 앞)", () => {
  assert.deepEqual(scopeColumn(null), []);
  assert.deepEqual(scopeColumn(["CE-10", "CE-2"]), ["CE-2", "CE-10"]);
  assert.equal(homeOf(null), null);
  assert.equal(homeOf(["CE-10", "CE-2"]), "CE-2");
  assert.equal(homeOf(["SG-9"]), "SG-9");
});

test("checkScope: 공통 null 통과 · 빈 목록·중복·다른 평가구분·쉬는 지표는 문구로 거절 · 통과 값은 정렬본", () => {
  const active = ["CE-1", "CE-2", "CE-10"];
  assert.deepEqual(checkScope("기관장평가", null, active), { ok: true, value: null });
  assert.deepEqual(checkScope("기관장평가", ["CE-10", "CE-1"], active), { ok: true, value: ["CE-1", "CE-10"] });
  assert.deepEqual(checkScope("기관장평가", [], active), { ok: false, message: "범위에 넣을 지표를 하나 이상 골라 주세요." });
  assert.deepEqual(checkScope("기관장평가", ["CE-1", "CE-1"], active), { ok: false, message: "같은 지표를 두 번 골랐습니다." });
  assert.deepEqual(checkScope("기관장평가", ["CE-1", "SG-1"], active), { ok: false, message: "이 평가구분(기관장평가)의 지표가 아닙니다: SG-1" });
  assert.deepEqual(checkScope("동반성장", ["CE-1"], ["SG-1"]), { ok: false, message: "이 평가구분(동반성장)의 지표가 아닙니다: CE-1" });
  assert.deepEqual(checkScope("기관장평가", ["CE-1", "CE-7"], active), { ok: false, message: "지금 쓰지 않는 지표입니다: CE-7" });
});

test("scopeLabel: 공통 · 지표 하나는 번호 · 여럿은 「지표 N개」(title에 번호·이름, 숫자 순)", () => {
  const nameOf = (id: string) => ({ "CE-1": "리더십", "CE-10": "소통" })[id] ?? "";
  assert.deepEqual(scopeLabel(null, nameOf), { text: "공통", title: "평가구분 공통 (모든 지표)" });
  assert.deepEqual(scopeLabel(["CE-1"], nameOf), { text: "CE-1", title: "CE-1 리더십" });
  assert.deepEqual(scopeLabel(["CE-10", "CE-2", "CE-1"], nameOf), { text: "지표 3개", title: "CE-1 리더십, CE-2, CE-10 소통" });
});
