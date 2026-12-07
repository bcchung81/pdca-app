// 큰 화면 단계 시간 로그(lib/ops/page-timing.ts) 시험 — 2026-12-07 속도 P0: 한 줄 JSON 모양, 식별자는 경로 틀로 지움.

import assert from "node:assert/strict";
import { test } from "node:test";
import { pageTimer, routeOf } from "./page-timing.ts";

test("routeOf: 쿼리를 떼고 uid·지표 id·한글·숫자 칸은 [id], 소문자 이름 칸과 [틀] 칸은 그대로", () => {
  assert.equal(routeOf("/reports/cards/[uid]"), "/reports/cards/[uid]");
  assert.equal(routeOf("/reports/cards/a1b2c3d4?from=/my%3Fteam%3D5&team=5"), "/reports/cards/[id]");
  assert.equal(routeOf("/evals/CE-10?files=1"), "/evals/[id]");
  assert.equal(routeOf("/evals/주요사업3"), "/evals/[id]");
  assert.equal(routeOf("/reports/123"), "/reports/[id]");
  assert.equal(routeOf("/evals"), "/evals");
  assert.equal(routeOf("/evals/settings#x"), "/evals/settings");
});

test("pageTimer: 단계 ms·합계를 한 줄 JSON(kind page_timing)으로 한 번만, 식별자·쿼리 없음", async () => {
  let t = 0;
  const lines: string[] = [];
  const timer = pageTimer("/evals/CE-10?team=5", { now: () => t, log: (l) => lines.push(l) });
  t = 12;
  timer.mark("gate");
  t = 40;
  timer.mark("data");
  let resolve!: (v: number) => void;
  const p = timer.wrap("recount", new Promise<number>((r) => (resolve = r)));
  t = 95;
  resolve(7);
  assert.equal(await p, 7, "약속 값은 그대로");
  t = 100;
  timer.done();
  timer.done();
  assert.equal(lines.length, 1, "한 번만");
  assert.ok(!lines[0].includes("\n"), "한 줄");
  const o = JSON.parse(lines[0]);
  assert.equal(o.kind, "page_timing");
  assert.equal(o.route, "/evals/[id]");
  assert.deepEqual(o.steps, { gate: 12, data: 28, recount: 55 });
  assert.equal(o.total, 100);
  assert.equal(o.late, undefined);
  assert.ok(!lines[0].includes("CE-10") && !lines[0].includes("team"), "식별자·쿼리 없음");
});

test("pageTimer.wrap: done() 뒤에 끝난 단계(늦게 그리는 칸)는 그 단계만 late 줄로, 실패해도 남기고 실패는 그대로 던짐", async () => {
  let t = 0;
  const lines: string[] = [];
  const timer = pageTimer("/evals/[unit]", { now: () => t, log: (l) => lines.push(l) });
  let reject!: (e: Error) => void;
  const p = timer.wrap("estimate", new Promise<number>((_, r) => (reject = r)));
  t = 30;
  timer.done();
  t = 530;
  reject(new Error("x"));
  await assert.rejects(p, /x/);
  assert.equal(lines.length, 2);
  assert.deepEqual(JSON.parse(lines[0]).steps, {});
  const late = JSON.parse(lines[1]);
  assert.deepEqual(late.steps, { estimate: 530 });
  assert.equal(late.total, 530);
  assert.equal(late.late, true);
  assert.equal(late.route, "/evals/[unit]");
});

test("pageTimer: 콜드 표지 — inst는 인스턴스 안에서 같고 seq는 화면마다 1씩, up은 지난 초, late 줄은 그 화면 값 그대로", async () => {
  const lines: string[] = [];
  const log = (l: string) => void lines.push(l);
  const a = pageTimer("/my", { log });
  const b = pageTimer("/reports", { log });
  let resolve!: () => void;
  const p = a.wrap("x", new Promise<void>((r) => (resolve = r)));
  a.done();
  b.done();
  resolve();
  await p;
  const [first, second, late] = lines.map((l) => JSON.parse(l));
  assert.match(first.inst, /^[a-z0-9]{1,6}$/);
  assert.equal(second.inst, first.inst);
  assert.equal(second.seq, first.seq + 1);
  assert.ok(Number.isInteger(first.up) && first.up >= 0);
  assert.deepEqual([late.late, late.inst, late.seq, late.up], [true, first.inst, first.seq, first.up]);
});
