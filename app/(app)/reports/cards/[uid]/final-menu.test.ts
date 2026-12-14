// withFinalMenu(과제별 초안 더보기의 최종본 항목 — final-menu.ts) 시험: 보이기 조건(권한·초안·활성 판·이력)·자리·막힌 까닭.
import assert from "node:assert/strict";
import { test } from "node:test";
import { menuOf } from "./derive.ts";
import { withFinalMenu } from "./final-menu.ts";

const base = { uid: "u1", teamQs: "", selfHref: "/reports/cards/u1", reportId: null, staffView: false, mg: false, evalUnitId: "1", hasSpec: true, version: "v1", module: 1 };
const off = { uid: "u1", hasSpec: true, final: null, versions: 0, write: false, blocked: null };
const labels = (items: ReturnType<typeof menuOf>) => items.map((i) => i.label);

test("withFinalMenu: 최종본·권한이 없으면 「HWPX 내려받기」 뒤에 작업용 내려받기만 더함(사본 slot·대체 없음), 나머지는 그대로", () => {
  const menu = menuOf(base);
  const out = withFinalMenu(menu, off);
  assert.deepEqual(labels(out), [...labels(menu).slice(0, -1), "최종본 작업용 HWPX 내려받기", "글꼴 안내"]);
  const copy = out.find((i) => i.slot)!;
  assert.equal(copy.dom?.version, "v1");
  assert.equal(copy.dom?.fallback, null);
  assert.ok(out.find((i) => i.label === "HWPX 내려받기")?.dom?.fallback, "기존 항목은 그대로(주요사업 대체 있음)");
});

test("withFinalMenu: 쓸 수 있으면 올리기 — 초안이 없으면(D5) 올리기·작업용 내려받기 없음", () => {
  assert.deepEqual(labels(withFinalMenu(menuOf(base), { ...off, write: true })).slice(-4), ["HWPX 내려받기", "최종본 작업용 HWPX 내려받기", "최종본 올리기", "글꼴 안내"]);
  const empty = menuOf({ ...base, hasSpec: false, version: null });
  assert.deepEqual(withFinalMenu(empty, { ...off, hasSpec: false, write: true }), empty);
});

test("withFinalMenu: 활성 최종본이면 「HWPX 내려받기」가 원본(/final) 내려받기로, 내리기·이력(쓰기 권한 없으면 이력만)", () => {
  const menu = menuOf(base);
  const out = withFinalMenu(menu, { ...off, final: { fileName: "최종.hwpx" }, versions: 2, write: true });
  const dl = out.find((i) => i.label === "HWPX 내려받기")!;
  assert.equal(dl.href, "/reports/cards/u1/final");
  assert.equal(dl.download, true);
  assert.equal(dl.dom, undefined);
  assert.ok(dl.hint?.includes("최종.hwpx"));
  assert.deepEqual(out.filter((i) => i.act).map((i) => i.act), ["final-upload", "final-withdraw", "final-history"]);
  const read = withFinalMenu(menu, { ...off, final: { fileName: "최종.hwpx" }, versions: 2 });
  assert.deepEqual(read.filter((i) => i.act).map((i) => i.act), ["final-history"], "부서 화면 보기·열람 전용: 보기·내려받기만");
});

test("withFinalMenu: 내린 판만 있어도 이력은 보임, 막힌 까닭은 올리기·내리기에만", () => {
  const out = withFinalMenu(menuOf(base), { ...off, versions: 1, write: true, blocked: "제출 중" });
  assert.deepEqual(out.filter((i) => i.act).map((i) => [i.act, i.blocked]), [["final-upload", "제출 중"], ["final-history", undefined]]);
  const lone = withFinalMenu(menuOf({ ...base, hasSpec: false, version: null }), { ...off, hasSpec: false, versions: 1 });
  assert.deepEqual(labels(lone).slice(-2), ["최종본 이력", "글꼴 안내"], "「HWPX 내려받기」가 없으면 글꼴 안내 앞");
});
