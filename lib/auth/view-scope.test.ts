import assert from "node:assert/strict";
import { test } from "node:test";
import { parseViewScopeInput, scopeFromRows, scopeTeams, viewScopeOf } from "./view-scope.ts";

const viewer = { role: "dept_user" as const, active: true, team: null };

test("scopeFromRows: 행 없음 → null, team_id null이 하나라도 있으면 전체, 아니면 팀 id 정렬·중복 제거", () => {
  assert.equal(scopeFromRows(null), null);
  assert.equal(scopeFromRows([]), null);
  assert.deepEqual(scopeFromRows([{ team_id: 7 }, { team_id: null }]), { all: true, teamIds: [] });
  assert.deepEqual(scopeFromRows([{ team_id: 9 }, { team_id: 3 }, { team_id: 9 }]), { all: false, teamIds: [3, 9] });
});

test("viewScopeOf: 활성·부서 담당자·팀 없음일 때만 열람자 — 성과관리팀·관리자·팀 있는 담당자·중지 계정은 행이 있어도 null(DB 지정 조건과 같음)", () => {
  const rows = [{ team_id: 3 }];
  assert.deepEqual(viewScopeOf(viewer, rows), { all: false, teamIds: [3] });
  assert.equal(viewScopeOf(viewer, []), null, "행이 없으면 부서 미지정 담당자 그대로");
  assert.equal(viewScopeOf(viewer, null), null, "표가 없거나(db:push 전) 오류");
  assert.equal(viewScopeOf({ ...viewer, team: { id: 3 } }, rows), null);
  assert.equal(viewScopeOf({ ...viewer, active: false }, rows), null);
  for (const role of ["pmo", "admin"] as const) assert.equal(viewScopeOf({ ...viewer, role }, rows), null, role);
});

test("scopeTeams: 열람 범위 팀만 — 범위가 없거나(성과관리팀·관리자) 전체면 목록 그대로(같은 배열)", () => {
  const list = [{ id: 1 }, { id: 3 }, { id: 5 }];
  assert.equal(scopeTeams(list, null), list);
  assert.equal(scopeTeams(list, { all: true, teamIds: [] }), list);
  assert.deepEqual(scopeTeams(list, { all: false, teamIds: [3, 5, 8] }), [{ id: 3 }, { id: 5 }]);
  assert.deepEqual(scopeTeams(list, { all: false, teamIds: [] }), []);
});

test("parseViewScopeInput: 모양이 틀리면 null, 전체면 팀 목록을 비움, 팀은 양의 정수 200개까지", () => {
  assert.deepEqual(parseViewScopeInput({ all: false, teamIds: [4, 2, 4] }), { all: false, teamIds: [2, 4] });
  assert.deepEqual(parseViewScopeInput({ all: true, teamIds: [4] }), { all: true, teamIds: [] });
  assert.deepEqual(parseViewScopeInput({ all: false, teamIds: [] }), { all: false, teamIds: [] });
  for (const bad of [null, "x", {}, { all: "true", teamIds: [] }, { all: false, teamIds: "1" }, { all: false, teamIds: [0] }, { all: false, teamIds: [1.5] }, { all: false, teamIds: ["1"] }, { all: false, teamIds: Array.from({ length: 201 }, (_, i) => i + 1) }])
    assert.equal(parseViewScopeInput(bad), null, JSON.stringify(bad)?.slice(0, 40));
});
