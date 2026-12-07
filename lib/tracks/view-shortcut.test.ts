// getView()의 지름길(current.ts) 고정: 두 카드 트랙이 다 보이는 사용자가 평가구분이 아닌 값을 골랐으면, 보이는 평가구분이 무엇이든 답은 parseTrack(값)
import assert from "node:assert/strict";
import { test } from "node:test";
import { EVAL_KINDS } from "../evals/kinds.ts";
import { parseTrack } from "./index.ts";
import { resolveView, visibleViews } from "./views.ts";

test("성과관리팀·관리자 + 평가구분이 아닌 값: resolveView = parseTrack", () => {
  const kindSets = [[], [EVAL_KINDS[0]], [EVAL_KINDS[1]], [...EVAL_KINDS]];
  for (const value of ["경영관리", "주요사업", "모르는 값", "", undefined, null])
    for (const kinds of kindSets)
      assert.equal(resolveView(value, visibleViews({ cardTracks: "all", evalKinds: new Set(kinds) })), parseTrack(value), `${value} / ${kinds}`);
});
