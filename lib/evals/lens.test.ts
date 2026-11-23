import assert from "node:assert/strict";
import { test } from "node:test";
import { EV_LENS_LIMITS, EV_LENS_PER_CHUNK, evalLens, evalLensDropped, readFindings, splitParagraphs } from "./lens.ts";
import { UNIT_C } from "./fixtures/ev-dummy.ts";

const base = { id: UNIT_C.id, name: UNIT_C.name, definition: "더미 지표정의 글", method: "더미 평가방법", scoreRaw: "10점(비계량 10)", evals: UNIT_C.evals };

test("평가 기준: 지표정의·평가방법·배점(머리말), 평가내용마다 착안사항 줄 — 착안사항·비고가 없으면 조각 없음", () => {
  const refs = evalLens({ ...base, findings: [] }, { findings: [] });
  assert.deepEqual(refs.map((r) => [r.group, r.title, r.where]), [["criteria", "지표정의", "더미 지표 · 배점 10점(비계량 10)"], ["criteria", "평가내용 1. 더미 평가내용 가", ""], ["criteria", "평가내용 2. 더미 평가내용 나", ""]]);
  assert.equal(refs[0].text, "더미 지표정의 글\n평가방법: 더미 평가방법");
  assert.equal(refs[1].text, "- 착안 하나\n- 착안 둘");
  assert.equal(refs[2].text, "비고");
});

test("전년 평가의견: 지표 줄 → 평가구분 공통 줄, 점수·등급 줄은 머리말, 조치 상태는 머리말 끝, 번호를 옮겨 읽지 않음", () => {
  const findings = [
    { no: null, type: "점수·등급", text: "더미 등급 B", state: null, evidenceFile: null },
    { no: 3, type: "평가위원 의견", text: "더미 의견 셋", state: "진행", evidenceFile: null },
    { no: null, type: "지적", text: "  ", state: null, evidenceFile: null },
  ];
  const refs = evalLens({ ...base, findings }, { findings: [{ no: 1, type: "지적", text: "공통 지적", state: null }] }).filter((r) => r.group === "critiques");
  assert.deepEqual(refs.map((r) => [r.title, r.where, r.text]), [
    ["평가위원 의견 3", "'25 평가의견 · 더미 지표 · 더미 등급 B · 2026 조치 진행", "더미 의견 셋"],
    ["지적 1", "'25 평가의견 · 평가구분 공통", "공통 지적"],
  ]);
  assert.equal(readFindings("x").length, 0);
});

test("긴 의견은 문단에서 나누고 자르지 않음, 상한 밖 조각은 순서대로 빠짐(빠진 수를 셈)", () => {
  const para = "가".repeat(EV_LENS_PER_CHUNK - 10);
  const long = [para, para, "나".repeat(EV_LENS_PER_CHUNK + 100)].join("\n\n");
  const parts = splitParagraphs(long);
  assert.equal(parts.length, 3);
  assert.equal(parts.join("\n\n"), long, "글자를 잃지 않음");
  const refs = evalLens({ ...base, findings: [{ no: 1, type: "평가위원 의견", text: long, state: null }] }, { findings: [] }).filter((r) => r.group === "critiques");
  assert.deepEqual(refs.map((r) => r.title), ["평가위원 의견 1 (1/3)", "평가위원 의견 1 (2/3)", "평가위원 의견 1 (3/3)"]);
  const many = Array.from({ length: EV_LENS_LIMITS.critiques.items + 4 }, (_, i) => ({ no: i + 1, type: "지적", text: `지적 ${i + 1}`, state: null }));
  const u = { ...base, findings: many };
  assert.equal(evalLens(u, { findings: [] }).filter((r) => r.group === "critiques").length, EV_LENS_LIMITS.critiques.items);
  assert.equal(evalLensDropped(u, { findings: [] }), 4);
  assert.deepEqual(evalLens(u, { findings: [] }), evalLens(u, { findings: [] }));
});
