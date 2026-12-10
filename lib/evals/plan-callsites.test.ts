// 지표 구성안의 호출부(2026-12-10 오픈 점검 OP3-05) — 순수 함수 시험(engine.test·plan-volume.test)이 못 잡는 인자 넘기기를 지킴
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { planBlockCap } from "../reports/composition.ts";
import { evAssemble } from "./assemble.ts";
import { evEqPages } from "./engine.ts";
import { toUnitView } from "./settings.ts";

test("evAssemble: 블록 상한이 같은 요청의 분량 안내(환산 쪽 planBlockCap)보다 작지 않음 — 구성안·보강 엔진 둘 다", () => {
  const view = toUnitView({ eval_unit_id: "SG-91", pages: 12, guide: "", evals: [{ no: 1, title: "더미 평가내용", pages: 12, pagesRaw: "12쪽", themes: ["대주제"], note: "", points: [] }], item_notes: {}, meta: {}, sort: null, updated_by: null, updated_at: null, unit: { name: "더미 지표" } });
  const a = evAssemble({ view, kindView: null, findings: { unit: null, kind: null }, files: [], ledgers: [], sibs: [], today: "2026-12-10", year: 2026 });
  const cap = planBlockCap(evEqPages(12, a.mg.pageMm));
  for (const e of [a.engine, a.engineDraft]) assert.ok(e.limits.blocks >= cap, `블록 상한 ${e.limits.blocks} < ${cap}`);
});

const actions = readFileSync(new URL("../../app/(app)/reports/cards/outline-actions.ts", import.meta.url), "utf8");
/** 함수 하나의 글(다음 최상위 함수 앞까지) */
const fnOf = (name: string) => {
  const at = actions.indexOf(`function ${name}(`);
  assert.ok(at >= 0, name);
  const end = actions.slice(at + 1).search(/\n(export )?(async )?function /);
  return actions.slice(at, end < 0 ? undefined : at + 1 + end);
};

test("지표 절 다시 짜기: 평가내용별 분량 묶음에 이전 구성안(prev)을 넘김 — 고른 짜임을 다시 깎지 않음", () => {
  assert.match(fnOf("unitPartMerge"), /evPlanTrim\([^\n]*only: key, prev: o\.outline \}/);
});

test("지표 구성안 다시 쓰기: 근거 자료가 지워졌으면 「구성안을 다시 만들라」는 문구로 바꿔 알림 — prepareUnitDraft 호출 전부", () => {
  // 구성안 만들기(runUnitReportOutline)는 고른 자료를 새로 받으므로 대상이 아님
  const reuse = actions.match(/await prepareUnitDraft\(unitId, (?!sources\))[^\n]*\n[^\n]*/g) ?? [];
  assert.ok(reuse.length >= 4, `저장된 근거로 부르는 곳 ${reuse.length}`);
  for (const call of reuse) assert.match(call, /p\.message === MISSING_MATERIAL_MSG \? \{ ok: false, message: OUTLINE_MATERIAL_GONE_MSG \}/, call);
});
