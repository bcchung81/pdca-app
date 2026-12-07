import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { imageReadBlock, imageReadSegments, readImageChecks, readTextHash, splitImageReads } from "./image-reads.ts";
import { MATERIAL_TABLES, type MaterialRow, PARSER_VERSION, PENDING_IMAGES_SUFFIX, type ParseOutcome, fileRefs, materialState, parseColumns, priorImageReads, saveParsed, withImageChecks } from "./material-text.ts";
import { withoutImageReads } from "../reports/image-read-text.ts";

const row = (over: Partial<MaterialRow> = {}): MaterialRow => ({
  id: "m1",
  file_name: "실적.hwpx",
  storage_path: "u/a.hwpx",
  bytes: 10,
  parsed_text: "전체 글",
  parse_status: "parsed",
  parser_version: PARSER_VERSION,
  parse_error: null,
  ...over,
});

test("파서 판: 설치된 kordoc 판을 담음(kordoc을 올리면 판이 바뀌어 첨부를 다시 읽음)", () => {
  const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../node_modules/kordoc/package.json"), "utf8"));
  assert.ok(PARSER_VERSION.startsWith(`kordoc-${version}/`), PARSER_VERSION);
});

test("저장본 상태: 같은 판의 읽은 글은 그대로, 같은 판의 실패는 다시 안 읽음, 판이 다르거나 아직이면 다시 읽음", () => {
  assert.equal(materialState(row()), "ready");
  assert.equal(materialState(row({ parse_status: "failed", parsed_text: null, parse_error: "글자 없음" })), "failed");
  assert.equal(materialState(row({ parse_status: "pending", parsed_text: null, parser_version: null })), "stale", "이미 올린 첨부(1단계 전)");
  assert.equal(materialState(row({ parser_version: "kordoc-0.0.1/att-1" })), "stale", "판이 바뀜");
  assert.equal(materialState(row({ parse_status: "failed", parser_version: "kordoc-0.0.1/att-1" })), "stale", "예전 판의 실패도 다시 시도");
  assert.equal(materialState(row({ parsed_text: null })), "stale", "읽었다는데 글이 없으면 다시");
});

test("저장 칸: 읽은 글·글자 수·판·시각, 실패는 글 없이 사유", () => {
  const at = new Date("2026-09-29T00:00:00Z");
  assert.deepEqual(parseColumns({ status: "parsed", text: "가나다", error: null, sha256: "h" }, at), {
    sha256: "h",
    parsed_text: "가나다",
    parse_status: "parsed",
    parser_version: PARSER_VERSION,
    parsed_at: at.toISOString(),
    parse_error: null,
    parsed_chars: 3,
    image_segments: [],
  });
  const failed = parseColumns({ status: "failed", text: "", error: "글자를 읽지 못함", sha256: "h" }, at);
  assert.equal(failed.parsed_text, null);
  assert.equal(failed.parsed_chars, null);
  assert.equal(failed.parse_error, "글자를 읽지 못함");
});

test("첨부 봉투 열쇠: file:N(1부터), 제목은 파일 이름, 글은 자르지 않음", () => {
  const long = "가".repeat(90_000);
  const refs = fileRefs([
    { id: "a", kind: "card", name: "a.hwp", text: long },
    { id: "b", kind: "report", name: "b.pdf", text: "나" },
  ]);
  assert.deepEqual(
    refs.map((r) => [r.key, r.title, r.unitType, r.text.length]),
    [
      ["file:1", "a.hwp", "card_material", 90_000],
      ["file:2", "b.pdf", "report_material", 1],
    ],
  );
});

test("첨부 표 대응표: 카드·보고서는 예전 버킷·종류 그대로, 세 번째 표(평가구분 자료 파일)는 eval-materials·eval", () => {
  assert.deepEqual(MATERIAL_TABLES, {
    card_materials: { bucket: "card-materials", kind: "card", unitType: "card_material" },
    report_materials: { bucket: "report-materials", kind: "report", unitType: "report_material" },
    eval_materials: { bucket: "eval-materials", kind: "eval", unitType: "eval_material" },
  });
  const refs = fileRefs([
    { id: "a", kind: "card", name: "a.hwp", text: "가" },
    { id: "e", kind: "eval", name: "e.pdf", text: "다" },
  ]);
  assert.deepEqual(refs.map((r) => [r.key, r.unitType]), [["file:1", "card_material"], ["file:2", "eval_material"]]);
});

/** 가짜 클라이언트(사용자 권한): 읽기는 rows(사용자에게 보이는 행), 쓰기는 calls에 남기고 writable(RLS가 허락한 행)이면 1행 */
function fakeDb(rows: Array<{ id: string; storage_path: string }>, calls: Array<{ table: string; patch: unknown; eq: Array<[string, unknown]> }>, writable = true) {
  return {
    from(table: string) {
      const eq: Array<[string, unknown]> = [];
      let patch: unknown = null;
      const q = {
        select: () => q,
        update: (p: unknown) => ((patch = p), q),
        eq: (k: string, v: unknown) => (eq.push([k, v]), q),
        maybeSingle: async () => ({ data: rows.find((r) => eq.every(([k, v]) => (r as Record<string, unknown>)[k] === v)) ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => {
          calls.push({ table, patch, eq });
          return Promise.resolve({ data: writable ? [{ id: eq[0]?.[1] }] : [], error: null }).then(res);
        },
      };
      return q;
    },
  } as unknown as Parameters<typeof saveParsed>[0];
}

test("읽은 글 저장(saveParsed — 20261117170000): 사용자 권한 클라이언트로, 보이는 행이고 경로가 같을 때만 그 칸을 씀", async () => {
  const o: ParseOutcome = { status: "parsed", text: "전체 글", error: null, sha256: "h" };
  const now = new Date("2026-11-17T00:00:00Z");
  const visible = [{ id: "m1", storage_path: "u/a.hwpx" }];

  const calls: Array<{ table: string; patch: unknown; eq: Array<[string, unknown]> }> = [];
  assert.equal(await saveParsed(fakeDb(visible, calls), "card_materials", "m1", "u/a.hwpx", o, now), true);
  assert.deepEqual(calls, [{ table: "card_materials", patch: parseColumns(o, now), eq: [["id", "m1"], ["storage_path", "u/a.hwpx"]] }], "그 행·그 경로만, 읽은 글 칸만");

  const none: typeof calls = [];
  assert.equal(await saveParsed(fakeDb(visible, none), "report_materials", "m2", "u/a.hwpx", o, now), false, "보이지 않는(남의) 행");
  assert.equal(await saveParsed(fakeDb(visible, none), "card_materials", "m1", "u/b.hwpx", o, now), false, "방금 읽은 파일과 경로가 다른 행");
  assert.equal(await saveParsed(fakeDb(visible, none), "card_materials", "m1", "u/a.hwpx", { ...o, sha256: "" }, now), false, "파일을 못 내려받음(읽은 것 없음)");
  assert.deepEqual(none, [], "쓰기 시도 없음");

  const locked: typeof calls = [];
  assert.equal(await saveParsed(fakeDb(visible, locked, false), "card_materials", "m1", "u/a.hwpx", o, now), false, "RLS가 0행(잠긴 근거·쓰기 권한 없음)이면 저장 안 됨");
  assert.equal(locked.length, 1);
});

test("읽은 글 저장: 세 번째 표(eval_materials)도 같은 칸·같은 조건으로 씀", async () => {
  const o: ParseOutcome = { status: "parsed", text: "지표 자료 글", error: null, sha256: "h" };
  const now = new Date("2026-11-23T00:00:00Z");
  const path = "sg/SG-1/00000000-0000-4000-8000-000000000001.pdf";
  const calls: Array<{ table: string; patch: unknown; eq: Array<[string, unknown]> }> = [];
  assert.equal(await saveParsed(fakeDb([{ id: "e1", storage_path: path }], calls), "eval_materials", "e1", path, o, now), true);
  assert.deepEqual(calls, [{ table: "eval_materials", patch: parseColumns(o, now), eq: [["id", "e1"], ["storage_path", path]] }]);
});

// ---------------------------------------------------------------------------
// 그림 판독(2026-12-07)

const K1 = "0123456789abcdef";
const K2 = "fedcba9876543210";
const doc = `머리 12건\n${imageReadBlock({ key: K1, label: "문서 속 그림 1(image_001.png)", text: "가상 성과 321건" })}\n가운데\n${imageReadBlock({ key: K2, label: "문서 속 그림 2(image_002.png)", text: "가상 표 12,345회" })}\n끝`;

test("저장 칸(그림 판독): 판독 구간 요약을 읽은 글과 함께 쓰고, 문서 속 그림 보류가 있으면 판에 보류 꼬리(materialState stale — 다시 읽음), 실패는 빈 요약", () => {
  const ok = parseColumns({ status: "parsed", text: doc, error: null, sha256: "h" });
  assert.deepEqual(ok.image_segments.map((s) => [s.key, s.label]), [[K1, "문서 속 그림 1(image_001.png)"], [K2, "문서 속 그림 2(image_002.png)"]]);
  assert.equal(ok.parser_version, PARSER_VERSION);
  const pend = parseColumns({ status: "parsed", text: doc, error: null, sha256: "h", pendingImages: 2 });
  assert.equal(pend.parser_version, `${PARSER_VERSION}${PENDING_IMAGES_SUFFIX}`);
  assert.equal(materialState(row({ parsed_text: doc, parser_version: pend.parser_version })), "stale");
  assert.deepEqual(parseColumns({ status: "failed", text: "", error: "x", sha256: "h", pendingImages: 1 }).image_segments, []);
  assert.equal(parseColumns({ status: "failed", text: "", error: "x", sha256: "h", pendingImages: 1 }).parser_version, PARSER_VERSION, "보류 꼬리는 읽은 글이 있을 때만");
});

test("앞선 판독(다시 읽기): 같은 그림설명 판으로 만든 저장본의 구간만 열쇠별로, 판이 다르거나 글이 없으면 빈 표", () => {
  const prior = priorImageReads({ parsed_text: doc, parser_version: `${PARSER_VERSION}${PENDING_IMAGES_SUFFIX}` });
  assert.deepEqual([...prior.values()].map((p) => [p.key, p.text]), [[K1, "가상 성과 321건"], [K2, "가상 표 12,345회"]]);
  assert.equal(priorImageReads({ parsed_text: doc, parser_version: "kordoc-4.15.3/att-2+describe-1" }).size, 0);
  assert.equal(priorImageReads({ parsed_text: null, parser_version: PARSER_VERSION }).size, 0);
});

test("확인 반영 글(withImageChecks): 맞음은 표지를 걷고 글만, 고침은 사람 글, 확인 전은 표지째 — 남은 구간을 빼면 splitImageReads의 확인된 글과 같음", () => {
  const checks = readImageChecks({
    [K1]: { status: "confirmed", textHash: readTextHash("가상 성과 321건"), by: "u", at: "t" },
  });
  const one = withImageChecks(doc, checks);
  assert.equal(imageReadSegments(one).length, 1, "확인 전 구간(K2)만 남음");
  assert.ok(one.startsWith("머리 12건\n가상 성과 321건\n가운데\n[그림 판독 fedcba9876543210"));
  assert.equal(withoutImageReads(one), splitImageReads(doc, checks).confirmed);
  const edited = readImageChecks({ [K2]: { status: "edited", textHash: "0000000000000000", text: "사람 표 59,865회", by: "u", at: "t" } });
  const two = withImageChecks(doc, edited);
  assert.ok(two.endsWith("\n가운데\n사람 표 59,865회\n끝"));
  assert.equal(withoutImageReads(two), splitImageReads(doc, edited).confirmed);
  const stale = readImageChecks({ [K1]: { status: "confirmed", textHash: "0000000000000000", by: "u", at: "t" } });
  assert.equal(withImageChecks(doc, stale), doc, "글이 바뀐 구간의 맞음은 무효(확인 전 그대로)");
  assert.equal(withImageChecks(doc, undefined), doc);
  assert.equal(withImageChecks("구간 없는 글", checks), "구간 없는 글");
});
