import assert from "node:assert/strict";
import { test } from "node:test";
import { envelopeParts, measureRequest, spread } from "./ctx-size-core.ts";

const mark = { type: "ephemeral", ttl: "5m" };

test("envelopeParts: 봉투별로 셈하고 나머지는 rest", () => {
  const t = "머리\n<card>\n카드 글\n</card>\n<attachment>\n첨부\n</attachment>\n<source key=\"file:1\" title=\"a\">\n자료\n</source>\n<source key=\"k/1\" title=\"b\">\n조각\n</source>\n지침 글\n끝";
  const p = envelopeParts(t, ["지침 글"]);
  assert.equal(p.card, "<card>\n카드 글\n</card>".length);
  assert.equal(p.attachment, "<attachment>\n첨부\n</attachment>".length);
  assert.equal(p.file, "<source key=\"file:1\" title=\"a\">\n자료\n</source>".length);
  assert.equal(p.kbSource, "<source key=\"k/1\" title=\"b\">\n조각\n</source>".length);
  assert.equal(p.guide, 4);
  assert.equal(p.card + p.attachment + p.file + p.kbSource + p.guide + p.rest, t.length);
  // 블록 요청이면 첨부 봉투는 known(숫자 근거 글)
  const b = envelopeParts(t, [], true);
  assert.equal(b.attachment, 0);
  assert.equal(b.known, p.attachment);
});

test("measureRequest: 공유 덩이·요청 글·끝부분과 캐시 앞뒤", () => {
  const req = {
    system: [{ type: "text", text: "S".repeat(10), cache_control: mark }],
    messages: [{ role: "user", content: [
      { type: "text", text: "A".repeat(5), cache_control: mark },
      { type: "text", text: "B".repeat(7) },
      { type: "text", text: "P".repeat(20), cache_control: mark },
      { type: "text", text: "T".repeat(3) },
    ] }],
  };
  const r = measureRequest(req, { sharedCount: 2 });
  assert.equal(r.total, 45);
  assert.equal(r.system, 10);
  assert.deepEqual(r.shared, [5, 7]);
  assert.equal(r.prompt, 20);
  assert.equal(r.tail, 3);
  assert.equal(r.cache.markers, 3);
  assert.equal(r.cache.before, 42);
  assert.equal(r.cache.after, 3);
  assert.equal(r.cache.boundaryHashes.length, 3);
  // 표지 뒤 글만 다르면 접두 해시는 같음
  const req2 = structuredClone(req);
  (req2.messages[0].content as Array<{ text: string }>)[3].text = "다른 끝";
  assert.equal(measureRequest(req2, { sharedCount: 2 }).cache.prefixHash, r.cache.prefixHash);
  (req2.messages[0].content as Array<{ text: string }>)[1].text = "다른 덩이";
  assert.notEqual(measureRequest(req2, { sharedCount: 2 }).cache.prefixHash, r.cache.prefixHash);
});

test("spread: 최소·중앙·최대", () => {
  assert.deepEqual(spread([5, 1, 3, 9]), { n: 4, min: 1, median: 3, max: 9 });
  assert.equal(spread([]), null);
});
