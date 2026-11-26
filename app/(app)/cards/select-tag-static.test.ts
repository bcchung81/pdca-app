// 과제원장 AI 세 요청(작성지원·질문·코멘트)의 호출 기록 mode 끝 표지(2026-11-26): 시작 행(startAiJob)의 mode가 selectTag(kb)로 끝나는지 원문으로 확인.
// selectTag는 채움·통째로 넣은 사유가 없으면 빈 글이라 다른 카드의 mode는 예전 그대로(lib/knowledge/select.test.ts). kb를 읽은 뒤에 시작 행을 쓰는지도 봄
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = readFileSync(join(import.meta.dirname, "actions.ts"), "utf8");

test("작성지원·질문·코멘트 시작 행의 mode 끝 = selectTag(kb), 그 kb는 시작 행보다 앞에서 읽음", () => {
  const calls = [...src.matchAll(/startAiJob\(\{[^\n]*kind: "(assist|chat|comment)"[^\n]*\}\)/g)];
  assert.deepEqual(calls.map((m) => m[1]), ["assist", "chat", "comment"]);
  for (const m of calls) {
    assert.match(m[0], /mode: `[^\n]*\$\{selectTag\(kb\)\}`/, m[1]);
    const before = src.slice(0, m.index);
    const fn = before.lastIndexOf("export async function ");
    assert.ok(/const (\{ kb[,}]|\[kb,)/.test(before.slice(fn)), `${m[1]}: kb를 시작 행보다 먼저 읽음`);
  }
});
