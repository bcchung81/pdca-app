import assert from "node:assert/strict";
import { test } from "node:test";
import { unitMode } from "../evals/subject.ts";
import { usageMode } from "./usage-unit.ts";

test("AI 사용량 mode 풀이: 지표 요청은 지표 id와 앞머리를 뗀 나머지, 나머지가 비면 null, 카드 요청은 그대로", () => {
  assert.deepEqual(usageMode(unitMode("SG-3", "edit+b3+1f")), { unitId: "SG-3", mode: "edit+b3+1f" });
  assert.deepEqual(usageMode(unitMode("CE-10")), { unitId: "CE-10", mode: null });
  for (const mode of [null, "", "1p", "edit+b2", "unit:MG-1|x"]) assert.deepEqual(usageMode(mode), { unitId: null, mode });
});
