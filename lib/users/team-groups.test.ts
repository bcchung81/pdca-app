import assert from "node:assert/strict";
import { test } from "node:test";
import { groupByHq, scopeSummary } from "./team-groups.ts";

const T = (id: number, name: string, hq: string | null) => ({ id, name, hq });
const TEAMS = [T(1, "가팀", "B본부"), T(2, "나팀", "A본부"), T(3, "다팀", "B본부"), T(4, "라팀", null), T(5, "마팀", "C본부"), T(6, "바팀", "D본부")];

test("groupByHq: 본부 이름순·본부 없음·입력 순서", () => {
  const g = groupByHq(TEAMS);
  assert.deepEqual(g.map(([h]) => h), ["본부 없음", "A본부", "B본부", "C본부", "D본부"]);
  assert.deepEqual(g[2][1].map((t) => t.id), [1, 3]);
});

test("scopeSummary: 전체", () => {
  assert.equal(scopeSummary({ all: true, teamIds: [] }, TEAMS).text, "전체");
});

test("scopeSummary: 본부 통째·둘·셋 이상", () => {
  assert.equal(scopeSummary({ all: false, teamIds: [1, 3] }, TEAMS).text, "B본부");
  assert.equal(scopeSummary({ all: false, teamIds: [1, 3, 2] }, TEAMS).text, "A본부·B본부");
  assert.equal(scopeSummary({ all: false, teamIds: [1, 2, 3, 5] }, TEAMS).text, "본부 3");
});

test("scopeSummary: 본부 + 낱팀, 낱팀만, 본부 없음은 접지 않음, 모르는 id", () => {
  assert.equal(scopeSummary({ all: false, teamIds: [1, 3, 5, 6] }, TEAMS).text, "본부 3");
  assert.equal(scopeSummary({ all: false, teamIds: [2, 1] }, TEAMS).text, "A본부 · 팀 1");
  assert.equal(scopeSummary({ all: false, teamIds: [1] }, TEAMS).text, "팀 1");
  assert.equal(scopeSummary({ all: false, teamIds: [4] }, TEAMS).text, "팀 1");
  assert.equal(scopeSummary({ all: false, teamIds: [99] }, TEAMS).text, "팀 1");
  assert.equal(scopeSummary({ all: false, teamIds: [1, 3] }, TEAMS).title, "B본부: 가팀, 다팀");
});
