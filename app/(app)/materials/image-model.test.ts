import assert from "node:assert/strict";
import { test } from "node:test";
import { readTextHash } from "../../../lib/ai/image-reads.ts";
import { imageChipLabel, imagePendingText, isImageCheckAction, isImageKey, isImageTable, isMaterialId, numberParts, parseMaterialIds, wholeFileMime } from "./image-model.ts";
import { imageStatus, segmentState } from "./image-status.ts";

const K1 = "0123456789abcdef";
const K2 = "fedcba9876543210";
const check = (status: "confirmed" | "edited", textHash: string, text?: string) => ({ status, textHash, by: "u", at: "2026-12-07T00:00:00Z", ...(text ? { text } : {}) });

test("요청 값 검사: 세 첨부 표·uuid·16자 열쇠·세 동작만", () => {
  assert.deepEqual(["card_materials", "report_materials", "eval_materials", "cards", "", null].map(isImageTable), [true, true, true, false, false, false]);
  assert.equal(isMaterialId("00000000-0000-0000-0000-000000000001"), true);
  assert.equal(isMaterialId("../etc"), false);
  assert.deepEqual([K1, "0123456789ABCDEF", "0123", 1].map(isImageKey), [true, false, false, false]);
  assert.deepEqual(["confirm", "edit", "clear", "approve"].map(isImageCheckAction), [true, true, true, false]);
});

test("파일 판독 수: 같은 그림이 두 번 나와도 하나로 세고, 확인됨·고침은 빼고, 글이 바뀐 확인은 확인 전", () => {
  const seg = [{ key: K1, label: "그림 1", textHash: "h1" }, { key: K2, label: "그림 2", textHash: "h2" }, { key: K1, label: "그림 1", textHash: "h1" }];
  assert.deepEqual(imageStatus(seg, {}), { total: 2, pending: 2 });
  assert.deepEqual(imageStatus(seg, { [K1]: check("confirmed", "h1") }), { total: 2, pending: 1 });
  assert.deepEqual(imageStatus(seg, { [K1]: check("confirmed", "다름"), [K2]: check("edited", "다름", "고친 글") }), { total: 2, pending: 1 }, "고침은 글이 바뀌어도 유효, 확인됨은 무효");
  assert.deepEqual(imageStatus(null, null), { total: 0, pending: 0 }, "모양이 틀린 DB 값");
});

test("칩 글: 구간이 없으면 그리지 않음, 확인 전이 있으면 수, 모두 확인하면 「확인됨」", () => {
  assert.equal(imageChipLabel({ total: 0, pending: 0 }), null);
  assert.equal(imageChipLabel({ total: 3, pending: 2 }), "그림 판독 3 · 확인 전 2");
  assert.equal(imageChipLabel({ total: 3, pending: 0 }), "그림 판독 3 · 확인됨");
});

test("확정 창 알림: 확인 안 한 그림 수치가 있을 때만 한 줄(막지 않음)", () => {
  assert.equal(imagePendingText(undefined), null);
  assert.equal(imagePendingText(0), null);
  assert.equal(imagePendingText(3), "확인 안 한 그림 수치 3개 — 원본 그림과 대조해 주세요(확정은 됩니다)");
});

test("구간 상태: 확인 전·확인됨·고침, 글이 바뀐 확인은 다시 확인 필요(stale)", () => {
  const seg = { key: K1, text: "매출 12억 원" };
  assert.deepEqual(segmentState(seg, {}), { state: "pending", stale: false });
  assert.deepEqual(segmentState(seg, { [K1]: check("confirmed", readTextHash("매출 12억 원")) }), { state: "confirmed", stale: false });
  assert.deepEqual(segmentState(seg, { [K1]: check("confirmed", readTextHash("매출 10억 원")) }), { state: "pending", stale: true });
  assert.deepEqual(segmentState(seg, { [K1]: check("edited", "x", "매출 13억 원") }), { state: "edited", stale: false, text: "매출 13억 원" });
});

test("수치 조각: 숫자·쉼표·점·%를 한 덩이로, 나머지는 그대로 이어 붙이면 원문", () => {
  const text = "2025년 매출 1,234.5억 원(전년 대비 12%) 증가.";
  const parts = numberParts(text);
  assert.deepEqual(parts.filter((p) => p.num).map((p) => p.text), ["2025", "1,234.5", "12%"]);
  assert.equal(parts.map((p) => p.text).join(""), text);
  assert.deepEqual(numberParts("수치 없음"), [{ text: "수치 없음", num: false }]);
});

test("파일 통째 형식: 그림·PDF만, SVG·HTML은 안 보임", () => {
  assert.deepEqual(["a.PNG", "b.jpeg", "c.bmp", "d.pdf", "e.svg", "f.html", "g"].map(wholeFileMime), ["image/png", "image/jpeg", "image/bmp", "application/pdf", null, null, null]);
});

test("상태 라우트 ids: 꼴이 맞는 것만·중복 없이·50개까지", () => {
  const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  assert.deepEqual(parseMaterialIds(`${id(1)},x,${id(1)},${id(2)}`), [id(1), id(2)]);
  assert.equal(parseMaterialIds(Array.from({ length: 60 }, (_, i) => id(i)).join(",")).length, 50);
  assert.deepEqual(parseMaterialIds(null), []);
});
