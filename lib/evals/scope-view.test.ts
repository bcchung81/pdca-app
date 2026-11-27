// 평가구분 자료 범위·요청 크기 화면의 순수 도우미(scope-view.ts) — 올리기·고치기 범위 고르기, 미리보기 표·거절·알림 문구, 목록 표지.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { INPUT_BUDGET } from "../ai/budget.ts";
import type { SizeRow } from "./estimate.ts";
import { blockedRows } from "./size-rows.ts";
import { PEER_NOTE, alreadyOverLine, blockedLine, blockedOf, editChange, isPeerDoc, man, narrows, nearLine, nearNotice, overMessage, pctOf, rangeProblem, roomLabel, rowLine, sameScope, scopeOfPick, sortByRoom } from "./scope-view.ts";

const row = (unitId: string, before: number, after: number, level: SizeRow["level"] = "ok"): SizeRow => ({ unitId, label: unitId, before, after, ratio: after / INPUT_BUDGET, level });

test("글자 수 표기: 1만 미만은 쉼표 수, 1만 이상은 「n.n만」", () => {
  assert.equal(man(9_999), "9,999");
  assert.equal(man(10_000), "1.0만");
  assert.equal(man(267_000), "26.7만");
  assert.equal(man(INPUT_BUDGET), "50.0만");
});

test("범위 고르기: 지금 이 지표만 = 그 지표 하나, 지표 지정 = 고른 지표(정렬·중복 없음), 공통 = null — 지표 지정에 하나도 안 고르면 막음", () => {
  assert.deepEqual(scopeOfPick("home", [], "CE-3"), ["CE-3"]);
  assert.deepEqual(scopeOfPick("pick", ["CE-10", "CE-2", "CE-2"], "CE-3"), ["CE-2", "CE-10"]);
  assert.equal(scopeOfPick("common", ["CE-1"], "CE-3"), null);
  assert.equal(rangeProblem("pick", []), "범위에 넣을 지표를 하나 이상 골라 주세요.");
  assert.equal(rangeProblem("pick", ["CE-1"]), null);
  assert.equal(rangeProblem("common", []), null);
  assert.equal(rangeProblem("home", []), null);
});

test("같은 범위·좁히는 변경: 순서·중복 무시, 공통 → 지표 지정과 지표를 뺌은 좁힘, 넓힘·그대로는 아님", () => {
  assert.equal(sameScope(["CE-2", "CE-1"], ["CE-1", "CE-2"]), true);
  assert.equal(sameScope(null, null), true);
  assert.equal(sameScope(null, ["CE-1"]), false);
  assert.equal(sameScope(["CE-1"], null), false);
  assert.equal(narrows(null, ["CE-1"]), true);
  assert.equal(narrows(["CE-1", "CE-2"], ["CE-1"]), true);
  assert.equal(narrows(["CE-1"], ["CE-1", "CE-2"]), false);
  assert.equal(narrows(["CE-1"], null), false);
  assert.equal(narrows(["CE-1"], ["CE-1"]), false);
});

test("타 기관 사례(⑦)만 구성안에만 들어감 표지", () => {
  assert.equal(isPeerDoc(7), true);
  for (const t of [1, 2, 3, 4, 5, 6, 0, 8]) assert.equal(isPeerDoc(t), false, String(t));
  assert.match(PEER_NOTE, /구성안을 만들 때만/);
});

test("고치기 미리보기 변경: 바뀐 칸만 담고, 크기에 닿는 칸이 안 바뀌면 미리보기 없음", () => {
  const before = { scope: ["CE-1"], docType: 1, aiExcluded: false };
  assert.equal(editChange("f1", before, { ...before }), null);
  assert.deepEqual(editChange("f1", before, { ...before, scope: ["CE-1", "CE-2"] }), { set: { id: "f1", scope: ["CE-1", "CE-2"] } });
  assert.deepEqual(editChange("f1", before, { ...before, scope: null }), { set: { id: "f1", scope: null } }, "공통으로");
  assert.deepEqual(editChange("f1", before, { ...before, aiExcluded: true }), { set: { id: "f1", aiExcluded: true } });
  assert.deepEqual(editChange("f1", before, { ...before, docType: 7 }), { set: { id: "f1", docType: 7 } });
  assert.deepEqual(editChange("f1", before, { scope: ["CE-2"], docType: 7, aiExcluded: true }), { set: { id: "f1", scope: ["CE-2"], aiExcluded: true, docType: 7 } });
  assert.equal(editChange("f1", { ...before, scope: ["CE-2", "CE-1"] }, { ...before, scope: ["CE-1", "CE-2"] }), null, "순서만 다르면 같은 범위");
});

test("미리보기 줄: 여유가 가장 적은 지표(바꾼 뒤 큰 것)가 맨 위, 같으면 지표 번호 순(자연수 순)", () => {
  const rows = [row("CE-10", 100_000, 100_000), row("CE-2", 100_000, 100_000), row("CE-5", 200_000, 410_000, "ok"), row("CE-1", 300_000, 520_000, "over")];
  assert.deepEqual(sortByRoom(rows).map((r) => r.unitId), ["CE-1", "CE-5", "CE-2", "CE-10"]);
  assert.deepEqual(rows.map((r) => r.unitId), ["CE-10", "CE-2", "CE-5", "CE-1"], "원본은 그대로");
});

test("남은 여유·퍼센트: 상한 안이면 남은 글자, 넘으면 「n만 넘음」", () => {
  assert.equal(roomLabel(267_000), "23.3만");
  assert.equal(roomLabel(INPUT_BUDGET), "0");
  assert.equal(roomLabel(INPUT_BUDGET + 20_000), "2.0만 넘음");
  assert.equal(pctOf(0.534), 53);
  assert.equal(pctOf(1.0001), 100);
});

test("막는 줄: 바꾼 뒤 상한을 넘고 바꾸기 전보다 커진 것만 — 이미 넘던 지표를 줄이거나 그대로 두는 변경, 상한 안의 증가는 안 막음", () => {
  const rows = [row("CE-1", 267_000, 1_777_000, "over"), row("CE-2", 600_000, 550_000, "over"), row("CE-3", 600_000, 600_000, "over"), row("CE-4", 100_000, 450_000, "near"), row("CE-5", 100_000, 120_000, "ok")];
  assert.deepEqual(blockedOf(rows).map((r) => r.unitId), ["CE-1"]);
  assert.equal(alreadyOverLine(rows), "이미 상한을 넘은 지표: CE-2 · CE-3 — 구성안·집필이 지금도 멈춥니다.");
  assert.equal(alreadyOverLine([row("CE-5", 1, 2)]), null);
});

test("막는 줄 판정은 서버 저장 검사와 같은 함수(size-rows.ts blockedRows) — 복제 없음", () => {
  assert.equal(blockedOf, blockedRows);
  const server = readFileSync(new URL("../../app/(app)/evals/file-actions.ts", import.meta.url), "utf8");
  assert.match(server, /import \{ overMessage \} from "..\/..\/..\/lib\/evals\/scope-view\.ts"/, "서버 거절 문구도 화면과 같은 함수");
});

test("문구: 한 줄 표기·거절(올리기·고치기)·80% 알림 — 계획서 문구 그대로", () => {
  const r = row("CE-1", 267_000, 1_777_000, "over");
  assert.equal(rowLine(r), "CE-1 26.7만 → 177.7만");
  assert.equal(blockedLine(r), "CE-1 26.7만 → 177.7만 — 상한을 넘어 이 지표의 구성안·집필이 멈춥니다");
  const two = [row("CE-1", 0, 600_000, "over"), row("CE-5", 0, 700_000, "over")];
  assert.equal(overMessage(two, "upload"), "이 범위로는 저장할 수 없습니다 — 지표 2개(CE-1 · CE-5)가 요청 입력 상한(50.0만)을 넘습니다. 쓸 지표만 고르거나(지표 지정), 「AI에 보내지 않음」으로 올려 주세요.");
  assert.equal(overMessage(two, "edit"), "이 범위로는 저장할 수 없습니다 — 지표 2개(CE-1 · CE-5)가 요청 입력 상한(50.0만)을 넘습니다. 쓸 지표만 고르거나, 「AI에 보내지 않음」을 켜 주세요.");
  const near = [row("CE-1", 0, 420_000, "near"), row("CE-2", 0, 100_000, "ok"), row("CE-5", 0, 455_000, "near")];
  assert.equal(nearLine(near), "상한의 80%를 넘는 지표: CE-1(84%) · CE-5(91%)");
  assert.equal(nearNotice(near), "저장했습니다 — 상한의 80%를 넘는 지표: CE-1(84%) · CE-5(91%)");
  assert.equal(nearNotice([row("CE-2", 0, 100_000, "ok")]), null);
  assert.equal(nearLine([]), null);
});

test("화면 부품은 범위 판정에 scope(inScope)만 씀 — 올린 자리(unitId) 비교가 남아 있지 않음", () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
  for (const p of ["components/evals/file-area.tsx", "components/evals/file-row.tsx", "components/evals/files-peek.tsx", "app/(app)/evals/page.tsx", "app/(app)/evals/[unit]/page.tsx", "app/(app)/evals/[unit]/derive.ts", "app/(app)/evals/settings/page.tsx"]) {
    const src = read(p);
    assert.ok(!/\b(?:m|item|f)\.unitId\s*[!=]==/.test(src), `${p}: 올린 자리 비교`);
    assert.ok(!/\.unitId\s*===\s*null/.test(src), `${p}: unitId === null`);
  }
});
