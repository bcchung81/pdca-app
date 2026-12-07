// 숫자 셈용 판독 구간 가르기(lib/reports/image-read-text.ts) 시험 — 약속 모듈(lib/ai/image-reads.ts)의 구간 풀기와 결과가 같아야 함(글 형식을 바꾸면 둘을 함께).

import assert from "node:assert/strict";
import { test } from "node:test";
import { IMAGE_READ_HEAD, imageKeyOf, imageReadBlock, imageReadSegments, splitImageReads } from "../ai/image-reads.ts";
import { IMAGE_READ_MARK, hasImageReadSpans, imageReadSpans, imageReadText, withoutImageReads } from "./image-read-text.ts";

const k1 = imageKeyOf(new Uint8Array([1, 2, 3]));
const k2 = imageKeyOf(new Uint8Array([4, 5, 6]));
const samples = [
  `머리 12건\n${imageReadBlock({ key: k1, label: "문서 속 그림 1(image_001.png)", text: "가상 성과 321건 · 105만불" })}\n가운데\n${imageReadBlock({ key: k2, label: "그림 [표]", text: "| 구분 | 값 |\n|---|---|\n| 계 | 12,345회 |" })}\n끝`,
  `<td>1월~11월</td><td>${imageReadBlock({ key: k1, label: "문서 속 그림 2", text: "가상 120건" })}</td>`,
  `[그림 판독 ${k1} · 그림 — 안내]\n꼬리 열쇠 다름\n[/그림 판독 ${k2}]`,
  `[그림 판독 ${k1} · 그림 — 안내]\n꼬리 없음`,
  "구간 없는 글 3건",
  "",
];

test("구간 찾기: 약속 모듈 imageReadSegments와 위치·열쇠·글이 같음(머리 표지도 같은 글)", () => {
  assert.equal(IMAGE_READ_MARK, IMAGE_READ_HEAD);
  for (const s of samples) {
    assert.deepEqual(
      imageReadSpans(s).map((x) => [x.key, x.start, x.end, x.text]),
      imageReadSegments(s).map((x) => [x.key, x.start, x.end, x.text]),
      s.slice(0, 30),
    );
    assert.equal(hasImageReadSpans(s), imageReadSegments(s).length > 0);
  }
});

test("근거 글 가르기: 구간을 뺀 글 = 확인 없이 나눈 확인된 글(splitImageReads), 구간 글은 이어서 따로", () => {
  for (const s of samples) assert.equal(withoutImageReads(s), splitImageReads(s, {}).confirmed);
  assert.equal(imageReadText(samples[0]), "가상 성과 321건 · 105만불\n| 구분 | 값 |\n|---|---|\n| 계 | 12,345회 |");
  assert.equal(imageReadText("구간 없는 글"), "");
});
