// 오른쪽 「AI 초안」 대화 재료(derive.ts threadOf): 구성안의 자료 필요는 집필 뒤에도 할 일에 남음(2026-12-07 — 두 트랙 같은 규칙)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Composition } from "../../../../../lib/reports/composition.ts";
import type { ReportSectionSpec } from "../../../../../lib/reports/section.ts";
import { threadOf } from "./derive.ts";

const composition = { story: "", blocks: [{}, {}], materials: [{ id: "m1", kind: "need", text: "’26 결과보고" }, { id: "m2", kind: "fact", text: "사실" }], message: "", module: 1 } as unknown as Composition;
const outline = { status: "approved", view: { fit: null }, text: { points: [], frame: "" } } as unknown as Parameters<typeof threadOf>[0]["outline"];
const needs = { weakSentences: [], draftNeeds: [], figureNeeds: [], kpiNeeds: [], lensNote: "" } as unknown as Parameters<typeof threadOf>[0]["needs"];
const args = (spec: ReportSectionSpec | null) =>
  ({
    uid: "u1",
    composition,
    outline,
    draft: { outline_at: "2026-11-01T00:00:00Z", outline_approved_at: "2026-11-02T00:00:00Z", updated_at: "2026-11-02T00:00:00Z", outline_status: "approved" },
    spec,
    stale: false,
    edits: [],
    needs,
    warnings: [],
    comments: [],
    year: 2026,
    locked: false,
    staff: true,
    deptView: false,
    teamQs: "",
    report: null,
  }) as unknown as Parameters<typeof threadOf>[0];

test("threadOf: 구성안 「자료 필요」는 집필 전·뒤 모두 「자료 올리기」에(예전에는 집필 뒤 사라짐)", () => {
  const upload = (spec: ReportSectionSpec | null) => threadOf(args(spec)).todo.groups.find((g) => g.key === "upload")?.items.map((x) => x.text);
  assert.deepEqual(upload(null), ["’26 결과보고"]);
  assert.deepEqual(upload({ version: 3, module: 1, plan: {}, blocks: [] } as unknown as ReportSectionSpec), ["’26 결과보고"]);
});
