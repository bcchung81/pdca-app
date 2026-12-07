// 근거 글 속 그림 판독 구간(lib/ai/image-reads.ts 글 형식 — 2026-12-07 그림 판독)을 숫자 셈에서 가르는 순수 함수. 숫자 셈(section.ts knownNumbers·numberStates)이 씀.
// section.ts는 화면 묶음에도 들어가므로(components/reports/report-controls.tsx → submission.ts → section.ts) node:crypto를 쓰는 image-reads.ts를 끌어오지 않게
// 구간 찾기 식만 같은 꼴로 둠 — image-read-text.test.ts가 image-reads.ts imageReadSegments와 결과를 대조함(글 형식을 바꾸면 둘을 함께).
// 근거 글에 남은 구간 = 확인 전(부르는 쪽이 확인한 구간은 lib/ai/material-text.ts withImageChecks로 표지를 걷어 둠).

/** 판독 구간 머리 앞부분(image-reads.ts IMAGE_READ_HEAD와 같은 글) */
export const IMAGE_READ_MARK = "[그림 판독 ";

const SEGMENT = /\[그림 판독 ([0-9a-f]{16}) · ([^\]\n]*?) — [^\]\n]*\]\n([\s\S]*?)\n\[\/그림 판독 \1\]/g;

/** 글 안 판독 구간(나온 순서) — 위치 [start, end)와 구간 글 */
export function imageReadSpans(text: string): Array<{ key: string; start: number; end: number; text: string }> {
  if (!text.includes(IMAGE_READ_MARK)) return [];
  return [...text.matchAll(SEGMENT)].map((m) => ({ key: m[1], start: m.index, end: m.index + m[0].length, text: m[3] }));
}

/** 근거 글에서 판독 구간(확인 전)을 뺀 글 — 숫자 근거는 이 글로 셈. 구간이 없으면 글 그대로 */
export function withoutImageReads(text: string): string {
  const spans = imageReadSpans(text);
  if (!spans.length) return text;
  let out = "";
  let at = 0;
  for (const s of spans) {
    out += text.slice(at, s.start);
    at = s.end;
  }
  return out + text.slice(at);
}

/** 근거 글에 남은 판독 구간(확인 전)의 글을 이은 것 — 이 글의 수치가 「그림 판독·확인 전」. 없으면 빈 글 */
export const imageReadText = (text: string): string =>
  imageReadSpans(text)
    .map((s) => s.text)
    .join("\n");

/** 판독 구간이 남은 글인가(요청 글의 관계 문구 — 「구간 수치는 확인 전」 안내를 붙임) */
export const hasImageReadSpans = (text: string): boolean => imageReadSpans(text).length > 0;
