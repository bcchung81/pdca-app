import assert from "node:assert/strict";
import { test } from "node:test";
import { hasImageReads, imageKeyOf, imageReadBlock, imageReadSegments, imageSegmentMeta, pendingSegments, readImageChecks, readImageSegmentMeta, readTextHash, splitImageReads, validCheck } from "./image-reads.ts";

const k1 = imageKeyOf(new Uint8Array([1, 2, 3]));
const k2 = imageKeyOf(new Uint8Array([4, 5, 6]));
const doc = `머리 글 12건\n${imageReadBlock({ key: k1, label: "문서 속 그림 1(image_001)", text: "가상 성과 321건 · 105만불" })}\n가운데 글\n${imageReadBlock({ key: k2, label: "문서 속 그림 2 [표]", text: "가상 표 12,345회" })}\n끝 글`;

test("구간 글 형식: 머리·꼬리 열쇠가 같고, 이름의 대괄호·줄바꿈은 지움, 풀면 같은 글", () => {
  assert.equal(k1.length, 16);
  const segs = imageReadSegments(doc);
  assert.deepEqual(segs.map((s) => [s.key, s.label, s.text]), [
    [k1, "문서 속 그림 1(image_001)", "가상 성과 321건 · 105만불"],
    [k2, "문서 속 그림 2 표", "가상 표 12,345회"],
  ]);
  assert.equal(doc.slice(segs[0].start, segs[0].end).startsWith("[그림 판독 "), true);
  assert.ok(hasImageReads(doc));
  assert.ok(!hasImageReads("[그림 판독 없음]"));
});

test("꼬리 열쇠가 다르거나 꼬리가 없으면 구간이 아님", () => {
  const bad = `[그림 판독 ${k1} · 그림 — 안내]\n글\n[/그림 판독 ${k2}]`;
  assert.equal(imageReadSegments(bad).length, 0);
  assert.equal(imageReadSegments(`[그림 판독 ${k1} · 그림 — 안내]\n글`).length, 0);
});

test("확인 판정: confirmed는 글 해시가 같을 때만, edited는 늘 유효, 없으면 확인 전", () => {
  const seg = { key: k1, text: "가상 성과 321건 · 105만불" };
  assert.equal(validCheck(seg, {}), null);
  const ok = readImageChecks({ [k1]: { status: "confirmed", textHash: readTextHash(seg.text), by: "u", at: "t" } });
  assert.ok(validCheck(seg, ok));
  const stale = readImageChecks({ [k1]: { status: "confirmed", textHash: "0000000000000000", by: "u", at: "t" } });
  assert.equal(validCheck(seg, stale), null);
  const edited = readImageChecks({ [k1]: { status: "edited", textHash: "0000000000000000", text: "사람 글 407건", by: "u", at: "t" } });
  assert.equal(validCheck(seg, edited)?.text, "사람 글 407건");
});

test("나누기: 확인된 구간은 글(고친 것은 사람 글)로 남고, 확인 전 구간은 빠져 pending으로", () => {
  const checks = readImageChecks({ [k2]: { status: "edited", textHash: "x", text: "사람 표 59,865회", by: "u", at: "t" } });
  const s = splitImageReads(doc, checks);
  assert.equal(s.confirmed, "머리 글 12건\n\n가운데 글\n사람 표 59,865회\n끝 글");
  assert.deepEqual(s.pending.map((p) => p.key), [k1]);
  const none = splitImageReads("구간 없는 글 3건", {});
  assert.deepEqual(none, { confirmed: "구간 없는 글 3건", pending: [] });
});

test("확인 표 읽기: 열쇠 꼴·상태·칸이 틀린 항목은 버림", () => {
  const c = readImageChecks({ 짧은열쇠: { status: "confirmed", textHash: "a", by: "u", at: "t" }, [k1]: { status: "other", textHash: "a", by: "u", at: "t" }, [k2]: { status: "edited", textHash: "a", by: "u", at: "t" } });
  assert.deepEqual(c, {});
  assert.deepEqual(readImageChecks(null), {});
  assert.deepEqual(readImageChecks([1]), {});
});

test("구간 요약·확인 전 셈: 해시가 바뀐 confirmed는 다시 확인 전, edited는 확인됨", () => {
  const meta = imageSegmentMeta(doc);
  assert.deepEqual(readImageSegmentMeta(JSON.parse(JSON.stringify(meta))), meta);
  assert.deepEqual(readImageSegmentMeta([{ key: 1 }, "x"]), []);
  const checks = readImageChecks({
    [k1]: { status: "confirmed", textHash: "0000000000000000", by: "u", at: "t" },
    [k2]: { status: "edited", textHash: "0000000000000000", text: "사람", by: "u", at: "t" },
  });
  assert.deepEqual(pendingSegments(meta, checks).map((m) => m.key), [k1]);
  assert.deepEqual(pendingSegments(meta, {}).map((m) => m.key), [k1, k2]);
});
