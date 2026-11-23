// 평가구분 계약(lib/evals/kinds.ts) 시험 — 막는 회귀: 창 사이에 약속한 이름·값이 바뀌어 다른 창의 import·저장 경로·id 검사가 어긋나는 것.

import assert from "node:assert/strict";
import { test } from "node:test";
import { EVAL_KINDS, EVAL_KIND_PREFIX, EVAL_KIND_SLUG, EVAL_UNIT_ID, EVAL_YEAR, evalKindOfUnit, isEvalKind, isEvalUnitId } from "./kinds.ts";

test("평가구분 계약 값: 두 평가구분·연도·앞머리·영문 이름", () => {
  assert.deepEqual(EVAL_KINDS, ["기관장평가", "동반성장"]);
  assert.equal(EVAL_YEAR, 2026);
  assert.deepEqual(EVAL_KIND_PREFIX, { 기관장평가: "CE", 동반성장: "SG" });
  assert.deepEqual(EVAL_KIND_SLUG, { 기관장평가: "ce", 동반성장: "sg" });
  for (const slug of Object.values(EVAL_KIND_SLUG)) assert.match(slug, /^[a-z]+$/, "저장 경로용 이름은 영문 소문자만");
});

test("평가구분 판정: 두 값만, 카드 트랙·가점·모르는 값은 아님", () => {
  for (const k of EVAL_KINDS) assert.equal(isEvalKind(k), true);
  for (const v of ["주요사업", "경영관리", "가점", "", "동반 성장", undefined, null, 1]) assert.equal(isEvalKind(v), false, String(v));
});

test("지표 id: CE-n·SG-n만, 평가구분은 앞머리로", () => {
  assert.equal(EVAL_UNIT_ID.source, "^(CE|SG)-[0-9]+$");
  for (const id of ["CE-1", "SG-1", "SG-12"]) assert.equal(isEvalUnitId(id), true, id);
  for (const id of ["BZ-1", "MG-1", "MG-G1", "GA-1", "SG-", "sg-1", "SG-1a", " SG-1", "XSG-1", "", null, undefined]) assert.equal(isEvalUnitId(id), false, String(id));
  assert.equal(evalKindOfUnit("CE-3"), "기관장평가");
  assert.equal(evalKindOfUnit("SG-9"), "동반성장");
  for (const id of ["BZ-1", "MG-14", "SG-x", "", null, undefined]) assert.equal(evalKindOfUnit(id), null, String(id));
});
