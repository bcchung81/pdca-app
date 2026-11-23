// 주체 열쇠(lib/evals/subject.ts) — 카드 uuid·지표 「unit:<id>」 풀이, mode 앞머리(회차 3 창 D)
import assert from "node:assert/strict";
import { test } from "node:test";
import { subjectOf, unitKey, unitMode, unitModePattern, unitOfMode } from "./subject.ts";

const UID = "3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b";

test("subjectOf: uuid는 카드(대소문자 그대로), unit:SG-3·unit:CE-12는 지표와 평가구분", () => {
  assert.deepEqual(subjectOf(UID), { kind: "card", uid: UID });
  assert.deepEqual(subjectOf(UID.toUpperCase()), { kind: "card", uid: UID.toUpperCase() });
  assert.deepEqual(subjectOf("unit:SG-3"), { kind: "unit", unitId: "SG-3", evalKind: "동반성장" });
  assert.deepEqual(subjectOf("unit:CE-12"), { kind: "unit", unitId: "CE-12", evalKind: "기관장평가" });
});

test("subjectOf: 평가구분이 아닌 지표·빈 글·쓰레기 값은 null", () => {
  for (const bad of ["unit:XX-1", "unit:MG-3", "unit:BZ-1", "unit:SG-", "unit:SG-3 ", "unit:sg-3", "unit:SG-3|x", "unit:", "SG-3", "", " ", "주요사업1/1-가", `${UID}x`, UID.slice(1), `unit:${UID}`]) {
    assert.equal(subjectOf(bad), null, JSON.stringify(bad));
  }
  for (const bad of [null, undefined, 3, {}, ["unit:SG-3"]]) assert.equal(subjectOf(bad), null);
});

test("unitKey·unitMode·unitOfMode: 열쇠·mode 앞머리 왕복, 앞머리가 없거나 꼴이 다르면 null", () => {
  assert.equal(unitKey("SG-3"), "unit:SG-3");
  assert.deepEqual(subjectOf(unitKey("SG-3")), { kind: "unit", unitId: "SG-3", evalKind: "동반성장" });
  assert.equal(unitMode("SG-3", "mg+2f+1lens"), "unit:SG-3|mg+2f+1lens");
  assert.equal(unitMode("SG-3"), "unit:SG-3|");
  assert.equal(unitOfMode("unit:SG-3|mg+2f"), "SG-3");
  assert.equal(unitOfMode("unit:CE-10|"), "CE-10");
  assert.equal(unitOfMode(unitMode("SG-7", "x".repeat(80)).slice(0, 60)), "SG-7", "DB가 60자에서 잘라도 앞머리는 남음");
  for (const m of [null, undefined, "", "1p+2f", "mg+1prior", "unit:SG-3", "unit:XX-1|a", "unit:MG-1|a", " unit:SG-3|a"]) assert.equal(unitOfMode(m), null, String(m));
});

test("unitModePattern: 지표 행 like 꼴, 평가구분 지표가 아니면 던짐(질의에 남의 꼴이 섞이지 않게)", () => {
  assert.equal(unitModePattern("SG-3"), "unit:SG-3|%");
  assert.throws(() => unitModePattern("SG_3"));
  assert.throws(() => unitModePattern("MG-1"));
  assert.throws(() => unitModePattern("SG-3%"));
});
