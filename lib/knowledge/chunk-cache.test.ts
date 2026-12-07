// 공통 지식 조각 캐시(lib/knowledge/chunk-cache.ts) 시험 — 2026-10-10 개선 계획 P2-2: 5분 캐시를 문서를 올린 뒤에도 비우지 않아,
// 같은 서버에서 연달아 올리면 크기 보호(40만 자)가 앞 문서가 빠진 낡은 조각으로 재고, 올린 직후 AI 요청에도 새 문서가 최대 5분 안 보였음.

import assert from "node:assert/strict";
import { test } from "node:test";
import { CHUNK_MAX_MS, CHUNK_TTL_MS, REV_REUSE_MS, cachedChunks, clearChunkCache, knowledgeRev, storeChunks } from "./chunk-cache.ts";

test("캐시: 5분 안이면 같은 것을, 지나면 null, 비우면 null", () => {
  clearChunkCache();
  storeChunks("all", [{ k: 1 }], 1_000);
  assert.deepEqual(cachedChunks("all", 1_000 + CHUNK_TTL_MS - 1), [{ k: 1 }]);
  assert.equal(cachedChunks("all", 1_000 + CHUNK_TTL_MS + 1), null, "5분 지나면 다시 읽음");
  storeChunks("주요사업", [{ k: 2 }], 2_000);
  clearChunkCache();
  assert.equal(cachedChunks("주요사업", 2_001), null, "올리기·지우기 뒤 비움");
  assert.equal(cachedChunks("없는 열쇠", 0), null);
});

test("캐시: 빈 배열은 두지 않고 있던 값도 덮지 않음 — 비구성원의 RLS 빈 결과로 5분간 모든 사람의 집계가 비던 회귀(2026-11-10 T3 리뷰 T4-R1)", () => {
  clearChunkCache();
  storeChunks("facets", [], 1_000);
  assert.equal(cachedChunks("facets", 1_001), null, "빈 결과는 캐시하지 않음 — 다음 요청이 다시 읽음");
  storeChunks("facets", [{ chunk_key: "a" }], 2_000);
  storeChunks("facets", [], 2_001);
  assert.deepEqual(cachedChunks("facets", 2_002), [{ chunk_key: "a" }], "구성원이 채운 값을 빈 결과가 덮지 않음");
  storeChunks("주요사업", [], 3_000);
  assert.equal(cachedChunks("주요사업", 3_001), null, "AI 묶음 열쇠(loadBundleChunks)도 같음");
  clearChunkCache();
});

test("캐시: 넣을 때·꺼낼 때 배열을 복사 — 부르는 쪽이 제자리로 정렬·추가해도 다음 요청의 목록은 그대로(2026-11-17 웹 취약점 점검 후속)", () => {
  clearChunkCache();
  const rows = [{ k: 2 }, { k: 1 }];
  storeChunks("all", rows, 1_000);
  rows.push({ k: 3 });
  const a = cachedChunks<{ k: number }>("all", 1_001)!;
  a.sort((x, y) => x.k - y.k).push({ k: 9 });
  assert.deepEqual(cachedChunks("all", 1_002), [{ k: 2 }, { k: 1 }]);
  clearChunkCache();
});

test("판 번호(2026-12-08 속도 3단계 T1): 판이 같으면 5분이 지나도 같은 것을, 판이 바뀌면 null, 판이 같아도 1시간 넘으면 null", () => {
  clearChunkCache();
  storeChunks("all", [{ k: 1 }], 1_000, 7);
  assert.deepEqual(cachedChunks("all", 1_000 + CHUNK_TTL_MS + 1, 7), [{ k: 1 }], "판이 같으면 5분 넘어도 씀");
  assert.equal(cachedChunks("all", 1_001, 8), null, "다른 인스턴스가 적재해 판이 바뀌면 바로 다시 읽음");
  assert.equal(cachedChunks("all", 1_000 + CHUNK_MAX_MS, 7), null, "안전망 최대 수명");
  clearChunkCache();
});

test("판 번호: 지금 판이나 항목의 판을 모르면 예전처럼 5분 만료", () => {
  clearChunkCache();
  storeChunks("all", [{ k: 1 }], 1_000, 7);
  assert.deepEqual(cachedChunks("all", 1_000 + CHUNK_TTL_MS - 1, null), [{ k: 1 }], "판을 못 읽음(표 없음·0행·오류) — 5분 안");
  assert.equal(cachedChunks("all", 1_000 + CHUNK_TTL_MS + 1, null), null, "판을 못 읽음 — 5분 지나면 다시 읽음");
  storeChunks("facets", [{ k: 2 }], 1_000);
  assert.deepEqual(cachedChunks("facets", 1_000 + CHUNK_TTL_MS - 1, 7), [{ k: 2 }], "판 없이 넣은 항목 — 5분 안");
  assert.equal(cachedChunks("facets", 1_000 + CHUNK_TTL_MS + 1, 7), null, "판 없이 넣은 항목 — 5분 지나면 다시 읽음");
  clearChunkCache();
});

/** knowledge_rev만 흉내 내는 가짜 클라이언트 — 부를 때마다 calls +1 */
function revDb(answer: () => { data: unknown; error: unknown }) {
  const db = {
    calls: 0,
    from(table: string) {
      assert.equal(table, "knowledge_rev");
      db.calls++;
      const q = { select: () => q, eq: () => q, maybeSingle: async () => answer() };
      return q;
    },
  };
  return db;
}

test("판 번호 읽기(knowledgeRev): 숫자면 그 값, 0행·오류·던짐은 null, 같은 클라이언트는 REV_REUSE_MS 안에 한 번만", async () => {
  const ok = revDb(() => ({ data: { rev: 12 }, error: null }));
  const db = ok as unknown as Parameters<typeof knowledgeRev>[0];
  assert.deepEqual(await Promise.all([knowledgeRev(db, 1_000), knowledgeRev(db, 1_001)]), [12, 12]);
  assert.equal(ok.calls, 1, "동시·연달아 부르면 한 번");
  assert.equal(await knowledgeRev(db, 1_000 + REV_REUSE_MS), 12);
  assert.equal(ok.calls, 2, "시간이 지나면 다시 읽음");
  const as = (d: ReturnType<typeof revDb>) => d as unknown as Parameters<typeof knowledgeRev>[0];
  assert.equal(await knowledgeRev(as(revDb(() => ({ data: { rev: "13" }, error: null })))), 13, "bigint가 글자로 와도");
  assert.equal(await knowledgeRev(as(revDb(() => ({ data: null, error: null })))), null, "비구성원 0행");
  assert.equal(await knowledgeRev(as(revDb(() => ({ data: null, error: { message: "relation does not exist" } })))), null, "표 없음(마이그레이션 전)");
  assert.equal(await knowledgeRev(as(revDb(() => { throw new Error("network"); }))), null, "던짐");
  const sync = { from: () => { throw new Error("no table"); } } as unknown as Parameters<typeof knowledgeRev>[0];
  assert.equal(await knowledgeRev(sync), null, "바로 던져도");
});
