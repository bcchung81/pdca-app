import assert from "node:assert/strict";
import test from "node:test";
import { pathLabel } from "./path-label.ts";

test("표 안 칸 경로는 행·칸·줄", () => {
  assert.equal(pathLabel("do.lines.0.table.rows.3.1.lines.2"), "[Do] 표 4행 2칸 · 3번째 줄");
});

test("칸 번호가 없는 행 경로는 「표 4행」만(NaN칸 아님)", () => {
  assert.equal(pathLabel("do.lines.0.table.rows.3"), "[Do] 표 4행");
});
