import assert from "node:assert/strict";
import { test } from "node:test";
import { DESCRIBE_IMAGE_MAX_BYTES, DESCRIBE_MARK, type DescribeInput, NO_FIGURE_TEXT, isDescribedText } from "./describe.ts";
import { imageKeyOf, imageReadSegments, imageSegmentMeta } from "./image-reads.ts";
import { DOC_IMAGE_MAX, DOC_IMAGE_MIN_BYTES, DOC_IMAGE_MIN_SIDE, type DescribeCallResult, type DocImage, NO_DESCRIBE_MSG, type ReadDeps, docImageRefs, imageInfo, insertImageReads, noDescribe, pickDocImages, readAttachmentWith } from "./read-attachment.ts";
import { PARSER_VERSION, PENDING_IMAGES_SUFFIX, type MaterialRow, materialState, parseColumns, priorImageReads } from "./material-text.ts";
import { ATTACH_LABEL, isAttachableName } from "./writer.ts";

const usage = { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };
const bytes = (n: number) => new Uint8Array(n).fill(7);

/** 호출 기록을 남기는 가짜 의존성 */
function deps(over: { kordoc?: ReadDeps["kordoc"]; describe?: (i: DescribeInput) => Promise<DescribeCallResult> } = {}) {
  const calls = { kordoc: 0, describe: [] as DescribeInput[] };
  const d: ReadDeps = {
    kordoc: async (b) => {
      calls.kordoc++;
      return over.kordoc ? over.kordoc(b) : { ok: true, markdown: "본문 ".repeat(40) };
    },
    describe: async (i) => {
      calls.describe.push(i);
      return over.describe ? over.describe(i) : { ok: true, description: "현장 점검 사진: 작업자 2명, 철탑 12m 지점", model: "claude-sonnet-5-5", usage };
    },
    isAttachable: isAttachableName,
    attachLabel: ATTACH_LABEL,
  };
  return { d, calls };
}

test("허용 형식이 아니면 읽지 않고 실패(모델도 안 부름)", async () => {
  const { d, calls } = deps();
  const r = await readAttachmentWith(bytes(10), "메모.txt", d);
  assert.equal(r.status, "failed");
  assert.match(r.error!, /AI가 읽는 형식이 아닙니다/);
  assert.match(r.error!, /이미지/);
  assert.deepEqual([calls.kordoc, calls.describe.length], [0, 0]);
});

// 2026-12-07 그림 판독: 그림 파일·스캔 PDF는 「[그림 설명」 전체 글 대신 판독 구간 하나(예전 시험: 머리 표지 DESCRIBE_MARK·「스캔한 문서 쪽」 표지)
test("그림 파일: kordoc은 안 부르고 그림 설명을 판독 구간 하나로(이름 「그림 파일」, 열쇠 = 파일 바이트) — 모델·토큰 기록, mime 전달", async () => {
  const { d, calls } = deps();
  const r = await readAttachmentWith(bytes(2000), "현장 사진.JPG", d);
  assert.equal(r.status, "parsed");
  assert.ok(!isDescribedText(r.text), "옛 「[그림 설명」 표지가 아님");
  assert.deepEqual(imageReadSegments(r.text).map((s) => [s.key, s.label, s.text]), [[imageKeyOf(bytes(2000)), "그림 파일", "현장 점검 사진: 작업자 2명, 철탑 12m 지점"]]);
  assert.deepEqual(r.segments, imageSegmentMeta(r.text));
  assert.ok(typeof r.describe?.ms === "number" && r.describe.ms >= 0, "설명 호출 소요 시간이 남음");
  assert.deepEqual({ ...r.describe, ms: undefined }, { model: "claude-sonnet-5-5", usage, ms: undefined });
  assert.equal(r.sha256.length, 64);
  assert.equal(calls.kordoc, 0);
  assert.deepEqual(calls.describe.map((c) => [c.kind, c.mime, c.name]), [["image", "image/jpeg", "현장 사진.JPG"]]);
});

test("AI에 보내지 않는 파일(noDescribe): 글 있는 문서는 kordoc으로 읽고, 이미지·스캔 PDF는 AI를 부르지 않고 보류 — 저장본은 다음 요청 때 다시 읽는 상태(끄면 읽음)", async () => {
  const off = (o: Parameters<typeof deps>[0] = {}) => ({ ...deps(o).d, describe: noDescribe });
  assert.equal((await readAttachmentWith(bytes(2000), "실적.hwpx", off())).status, "parsed");
  for (const r of [await readAttachmentWith(bytes(2000), "현장 사진.JPG", off()), await readAttachmentWith(bytes(2000), "스캔.pdf", off({ kordoc: async () => ({ ok: true, markdown: "" }) }))]) {
    assert.deepEqual([r.status, r.text, r.error, r.describe], ["pending", "", NO_DESCRIBE_MSG, undefined]);
    assert.equal(r.sha256.length, 64);
    const row = { id: "m", file_name: "a", storage_path: "p", bytes: 1, ...parseColumns(r) } as unknown as MaterialRow;
    assert.deepEqual([row.parse_status, row.parsed_text, row.parse_error], ["pending", null, NO_DESCRIBE_MSG]);
    assert.equal(materialState(row), "stale");
  }
});

test("이미지가 API 한도(5MB)를 넘으면 모델을 안 부르고 실패", async () => {
  const { d, calls } = deps();
  const r = await readAttachmentWith(bytes(DESCRIBE_IMAGE_MAX_BYTES + 1), "큰 사진.png", d);
  assert.equal(r.status, "failed");
  assert.match(r.error!, /이미지가 너무 큽니다/);
  assert.equal(calls.describe.length, 0);
});

test("API가 아니라 그림 설명을 못 만들면(unavailable) 보류(pending) — 글·describe 없이 사유만, 모델 오류는 실패(failed)", async () => {
  const cli = deps({ describe: async () => ({ ok: false, unavailable: true, error: "그림 설명은 API 경로에서만 만들 수 있습니다" }) });
  const p = await readAttachmentWith(bytes(100), "a.png", cli.d);
  assert.deepEqual([p.status, p.text, p.describe], ["pending", "", undefined]);
  assert.match(p.error!, /API 경로/);
  const broken = deps({ describe: async () => ({ ok: false, unavailable: false, error: "모델 오류" }) });
  const f = await readAttachmentWith(bytes(100), "a.png", broken.d);
  assert.deepEqual([f.status, f.error], ["failed", "모델 오류"]);
});

test("설명이 너무 짧으면 실패하되 이미 나간 호출(모델·토큰)은 남긴다", async () => {
  const short = deps({ describe: async () => ({ ok: true, description: "사진", model: "claude-sonnet-5-5", usage }) });
  const r = await readAttachmentWith(bytes(100), "a.webp", short.d);
  assert.equal(r.status, "failed");
  assert.match(r.error!, /비어 있습니다/);
  assert.ok(typeof r.describe?.ms === "number" && r.describe.ms >= 0, "설명 호출 소요 시간이 남음");
  assert.deepEqual({ ...r.describe, ms: undefined }, { model: "claude-sonnet-5-5", usage, ms: undefined });
});

test("글이 있는 PDF·한글·워드는 kordoc 글만 쓰고 모델을 안 부른다", async () => {
  for (const name of ["보고.pdf", "보고.hwp", "보고.docx"]) {
    const { d, calls } = deps();
    const r = await readAttachmentWith(bytes(100), name, d);
    assert.equal(r.status, "parsed", name);
    assert.ok(!r.text.startsWith(DESCRIBE_MARK));
    assert.equal(r.describe, undefined);
    assert.equal(calls.describe.length, 0, name);
  }
});

test("글이 거의 없는 PDF(스캔 문서)는 PDF를 그림 설명으로 읽어 판독 구간 하나로(mime application/pdf, 이름 「스캔 문서」)", async () => {
  const { d, calls } = deps({ kordoc: async () => ({ ok: true, markdown: "  \n" }), describe: async () => ({ ok: true, description: "— 1쪽 — 공문: 2026년 9월 점검 계획 시행 알림 …", model: "claude-sonnet-5-5", usage }) });
  const r = await readAttachmentWith(bytes(5000), "스캔 공문.pdf", d);
  assert.equal(r.status, "parsed");
  assert.deepEqual(imageReadSegments(r.text).map((s) => [s.key, s.label]), [[imageKeyOf(bytes(5000)), "스캔 문서"]]);
  assert.deepEqual(calls.describe.map((c) => [c.kind, c.mime]), [["pdf", "application/pdf"]]);
  assert.equal(calls.kordoc, 1, "kordoc으로 먼저 읽어 글이 없는지 확인");
});

test("글이 없는 한글·워드 파일은 그림 설명 대상이 아니라 실패, kordoc 오류·예외도 던지지 않고 실패", async () => {
  const empty = deps({ kordoc: async () => ({ ok: true, markdown: "" }) });
  const r = await readAttachmentWith(bytes(100), "빈.hwpx", empty.d);
  assert.equal(r.status, "failed");
  assert.match(r.error!, /글자를 읽지 못했습니다/);
  assert.equal(empty.calls.describe.length, 0);
  const bad = deps({ kordoc: async () => ({ ok: false, code: "PASSWORD" }) });
  assert.match((await readAttachmentWith(bytes(100), "a.pdf", bad.d)).error!, /읽지 못했습니다\(PASSWORD\)/);
  const boom = deps({ kordoc: async () => { throw new Error("손상"); } });
  assert.match((await readAttachmentWith(bytes(100), "a.pdf", boom.d)).error!, /손상되었거나 암호/);
});

test("저장 칸: 보류는 pending·글 없음·사유만 저장하고 같은 판이어도 「아직 안 읽음」이라 요청 때 다시 읽는다, 성공·실패는 지금처럼", () => {
  const pending = parseColumns({ status: "pending", text: "", error: "API 경로에서만", sha256: "h" });
  assert.deepEqual([pending.parse_status, pending.parsed_text, pending.parse_error, pending.parsed_chars, pending.parser_version], ["pending", null, "API 경로에서만", null, PARSER_VERSION]);
  const row = (over: Partial<MaterialRow>): MaterialRow => ({ id: "1", file_name: "a.png", storage_path: "p", bytes: 1, parsed_text: null, parse_status: "pending", parser_version: PARSER_VERSION, parse_error: "x", ...over });
  assert.equal(materialState(row({})), "stale");
  assert.equal(materialState(row({ parse_status: "parsed", parsed_text: "글" })), "ready");
  assert.equal(materialState(row({ parse_status: "failed" })), "failed");
  assert.equal(parseColumns({ status: "parsed", text: "글", error: null, sha256: "h" }).parse_status, "parsed");
});

test("파서 판에 그림 설명 판이 들어 있어 바뀌면 이미 올린 첨부도 다시 읽는다", () => {
  assert.match(PARSER_VERSION, /describe-\d+$/);
  assert.equal(materialState({ id: "1", file_name: "a.png", storage_path: "p", bytes: 1, parsed_text: "글", parse_status: "parsed", parser_version: "kordoc-4.15.3/att-1", parse_error: null }), "stale");
});

// ---------------------------------------------------------------------------
// 문서 속 그림 판독(2026-12-07)

/** 머리만 맞춘 가짜 그림(형식·가로세로만 읽힘 — seed로 바이트를 달리해 열쇠를 가름) */
function fakeImage(type: "png" | "jpeg" | "gif" | "bmp" | "webp", w: number, h: number, size = 8000, seed = 1): Uint8Array {
  const b = new Uint8Array(size).fill(seed);
  const dv = new DataView(b.buffer);
  const ascii = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  if (type === "png") {
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    ascii(12, "IHDR");
    dv.setUint32(16, w);
    dv.setUint32(20, h);
  } else if (type === "jpeg") {
    b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 0);
    b.set([0xff, 0xc0, 0x00, 0x11, 0x08], 20);
    dv.setUint16(25, h);
    dv.setUint16(27, w);
  } else if (type === "gif") {
    ascii(0, "GIF89a");
    dv.setUint16(6, w, true);
    dv.setUint16(8, h, true);
  } else if (type === "bmp") {
    ascii(0, "BM");
    dv.setInt32(14, 40, true);
    dv.setInt32(18, w, true);
    dv.setInt32(22, -h, true);
  } else {
    ascii(0, "RIFF");
    ascii(8, "WEBPVP8X");
    b[24] = (w - 1) & 0xff;
    b[25] = ((w - 1) >> 8) & 0xff;
    b[26] = 0;
    b[27] = (h - 1) & 0xff;
    b[28] = ((h - 1) >> 8) & 0xff;
    b[29] = 0;
  }
  return b;
}
const img = (filename: string, data: Uint8Array): DocImage => ({ filename, data, mimeType: "image/png" });

/** 문서 읽기 가짜 의존성 — 그림 이름(요청 name 끝 괄호)별 답 */
function docDeps(markdown: string, images: DocImage[], answer: (name: string) => DescribeCallResult = (n) => ({ ok: true, description: `가상 도표 ${n} 321건 · 105만불`, model: "claude-haiku-5-5", usage })) {
  const calls: DescribeInput[] = [];
  const d: ReadDeps = {
    kordoc: async () => ({ ok: true, markdown, images }),
    describe: async (i) => {
      calls.push(i);
      return answer(/\(([^)]+)\)$/.exec(i.name)?.[1] ?? i.name);
    },
    isAttachable: isAttachableName,
    attachLabel: ATTACH_LABEL,
  };
  return { d, calls };
}

test("그림 머리 읽기: png·jpeg·gif·bmp·webp 가로세로, 모르는 꼴은 null", () => {
  for (const t of ["png", "jpeg", "gif", "bmp", "webp"] as const) assert.deepEqual(imageInfo(fakeImage(t, 640, 360)), { type: t, width: 640, height: 360 }, t);
  assert.equal(imageInfo(new Uint8Array([0x49, 0x49, 0x2a, 0x00, 1, 2, 3, 4])), null, "tiff");
  assert.equal(imageInfo(new Uint8Array(3)), null);
});

test("문서 속 그림: 글 안 자리 표시(본문 「![image](…)」·표 칸 「<img src=…>」)를 그 그림의 판독 구간으로 제자리에서 바꿈 — 맥락(「1월~11월」 칸) 보존, 요청은 「문서 속 그림」", async () => {
  const a = fakeImage("png", 800, 500, 9000, 1);
  const b = fakeImage("jpeg", 600, 400, 9000, 2);
  const md = `앞 글 12건\n\n![image](image_001.png)\n\n<table><tr><td>1월~11월</td><td><img src="image_002.jpg" alt="image"></td></tr></table>\n뒤 글`;
  const { d, calls } = docDeps(md, [img("image_001.png", a), img("image_002.jpg", b)]);
  const r = await readAttachmentWith(bytes(100), "실적.hwpx", d);
  assert.equal(r.status, "parsed");
  assert.deepEqual(calls.map((c) => [c.kind, c.inDoc, c.mime]), [["image", true, "image/png"], ["image", true, "image/jpeg"]]);
  const segs = imageReadSegments(r.text);
  assert.deepEqual(segs.map((s) => [s.key, s.label]), [[imageKeyOf(a), "문서 속 그림 1(image_001.png)"], [imageKeyOf(b), "문서 속 그림 2(image_002.jpg)"]]);
  assert.ok(r.text.startsWith("앞 글 12건\n\n[그림 판독 "));
  assert.match(r.text, /<td>1월~11월<\/td><td>\[그림 판독 [0-9a-f]{16} · 문서 속 그림 2\(image_002\.jpg\)[^\n]*\]\n가상 도표 image_002\.jpg 321건 · 105만불\n\[\/그림 판독 [0-9a-f]{16}\]<\/td>/);
  assert.ok(!/!\[image\]|<img/.test(r.text), "읽은 그림의 자리 표시는 남지 않음");
  assert.deepEqual(r.segments, imageSegmentMeta(r.text));
  assert.deepEqual([r.describe?.model, r.describe?.usage.input], ["claude-haiku-5-5", usage.input * 2], "여러 장의 사용량 합");
});

test("문서 속 그림 고르기: 작은 그림(짧은 변·바이트)·읽지 않는 형식·글에 안 나오는 그림은 건너뛰고, 같은 바이트는 한 번(첫 자리에만 구간)", () => {
  const big = fakeImage("png", 800, 500, 9000, 3);
  const md = `![image](a.png) ![image](thin.png) ![image](small.png) ![image](tiff.tif) ![image](dup.png) ![image](a.png)`;
  const images = [
    img("a.png", big),
    img("thin.png", fakeImage("png", 1800, DOC_IMAGE_MIN_SIDE - 1, 9000, 4)), // 구분선·제목 띠
    img("small.png", fakeImage("png", 400, 400, DOC_IMAGE_MIN_BYTES - 1, 5)), // 단색
    img("tiff.tif", new Uint8Array(9000).fill(6)),
    img("dup.png", big), // 같은 바이트(다른 이름)
    img("unused.png", fakeImage("png", 800, 500, 9000, 7)), // 글에 없음
  ];
  const { picks, over } = pickDocImages(md, images);
  assert.deepEqual(picks.map((p) => [p.image.filename, p.n]), [["a.png", 1]]);
  assert.equal(over, 0);
  assert.deepEqual(docImageRefs(md).map((r) => r.name), ["a.png", "thin.png", "small.png", "tiff.tif", "dup.png", "a.png"]);
  const out = insertImageReads(md, new Map([["a.png", { key: picks[0].key, label: "문서 속 그림 1(a.png)", text: "가상 120건" }]]));
  assert.equal(imageReadSegments(out).length, 1, "같은 그림의 두 번째 자리는 자리 표시 그대로");
  assert.ok(out.endsWith("![image](a.png)"));
});

test("문서 속 그림 상한: 파일당 DOC_IMAGE_MAX장만 판독, 넘은 그림은 자리 표시 그대로 + 알림", async () => {
  const n = DOC_IMAGE_MAX + 2;
  const images = Array.from({ length: n }, (_, i) => img(`image_${i + 1}.png`, fakeImage("png", 800, 500, 9000, 10 + i)));
  const md = images.map((x) => `![image](${x.filename})`).join("\n\n");
  const { d, calls } = docDeps(md, images);
  const r = await readAttachmentWith(bytes(100), "보고.pdf", d);
  assert.equal(calls.length, DOC_IMAGE_MAX);
  assert.equal(imageReadSegments(r.text).length, DOC_IMAGE_MAX);
  assert.match(r.text, new RegExp(`!\\[image\\]\\(image_${n}\\.png\\)`));
  assert.match(r.note ?? "", new RegExp(`앞 ${DOC_IMAGE_MAX}장만.*나머지 2장`));
  assert.equal(r.pendingImages, undefined);
});

test("문서 속 그림 보류: 못 읽은 그림은 자리 표시 그대로 두고 글은 저장(보류 판 꼬리 → 다음 요청 때 다시 읽음), 다시 읽을 때 읽어 둔 그림은 부르지 않고 같은 글", async () => {
  const a = fakeImage("png", 800, 500, 9000, 31);
  const b = fakeImage("png", 800, 500, 9000, 32);
  const md = "머리\n\n![image](image_001.png)\n\n![image](image_002.png)\n\n끝";
  const first = docDeps(md, [img("image_001.png", a), img("image_002.png", b)], (name) => (name === "image_002.png" ? { ok: false, unavailable: true, error: "그림 설명을 미뤘습니다 — 한도" } : { ok: true, description: "가상 도표 12,345회", model: "m", usage }));
  const r1 = await readAttachmentWith(bytes(100), "실적.hwp", first.d);
  assert.equal(r1.status, "parsed");
  assert.equal(r1.pendingImages, 1);
  assert.match(r1.note ?? "", /1장은 아직 읽지 못했습니다/);
  assert.ok(r1.text.includes("![image](image_002.png)"), "보류한 그림은 자리 표시 그대로");
  const saved = { id: "m", file_name: "실적.hwp", storage_path: "p", bytes: 1, ...parseColumns(r1) } as unknown as MaterialRow;
  assert.equal(saved.parser_version, `${PARSER_VERSION}${PENDING_IMAGES_SUFFIX}`);
  assert.equal(materialState(saved), "stale", "보류가 있으면 다음 요청 때 다시 읽음");
  const second = docDeps(md, [img("image_001.png", a), img("image_002.png", b)], () => ({ ok: true, description: "가상 도표 다시 읽음 1건", model: "m", usage }));
  const r2 = await readAttachmentWith(bytes(100), "실적.hwp", second.d, { prior: priorImageReads(saved) });
  assert.deepEqual(second.calls.map((c) => c.name.endsWith("(image_002.png)")), [true], "보류했던 그림만 부름");
  const segs = imageReadSegments(r2.text);
  assert.deepEqual(segs.map((s) => s.text), ["가상 도표 12,345회", "가상 도표 다시 읽음 1건"], "앞서 읽은 그림은 같은 글(사람 확인의 글 해시 그대로)");
  assert.equal(parseColumns(r2).parser_version, PARSER_VERSION);
});

test("문서 속 그림: 글자·수치 없는 그림(정해진 한 줄)은 끼우지 않고, 한 장이 실패·던져도 문서 글은 그대로", async () => {
  const images = [img("photo.png", fakeImage("png", 800, 500, 9000, 41)), img("bad.png", fakeImage("png", 800, 500, 9000, 42)), img("boom.png", fakeImage("png", 800, 500, 9000, 43))];
  const md = "![image](photo.png)\n![image](bad.png)\n![image](boom.png)\n본문 3건";
  const { d } = docDeps(md, images, (name) => {
    if (name === "photo.png") return { ok: true, description: ` ${NO_FIGURE_TEXT}. `, model: "m", usage };
    if (name === "bad.png") return { ok: false, unavailable: false, error: "400 이미지가 잘못됨" };
    throw new Error("연결 끊김");
  });
  const r = await readAttachmentWith(bytes(100), "실적.docx", d);
  assert.equal(r.status, "parsed");
  assert.equal(r.text, md, "판독 구간 없이 글 그대로");
  assert.equal(r.pendingImages, undefined, "실패는 보류가 아님(다시 해도 같음)");
  assert.deepEqual(r.segments, []);
});

test("문서 속 그림: 파이프 표 줄 안 그림은 줄을 깨지 않게 자리 표시를 두고 구간을 표 바로 뒤에", async () => {
  const a = fakeImage("png", 800, 500, 9000, 51);
  const md = "| 구분 | 그림 |\n|---|---|\n| 1월~11월 | ![image](t.png) |\n| 합계 | 3건 |\n다음 글";
  const { d } = docDeps(md, [img("t.png", a)]);
  const r = await readAttachmentWith(bytes(100), "표.hwpx", d);
  const lines = r.text.split("\n");
  assert.deepEqual(lines.slice(0, 4), md.split("\n").slice(0, 4), "표 줄은 그대로");
  assert.equal(lines[4], "");
  assert.ok(lines[5].startsWith(`[그림 판독 ${imageKeyOf(a)} · 문서 속 그림 1(t.png)`));
  assert.ok(r.text.endsWith("\n\n다음 글"));
  assert.equal(imageReadSegments(r.text).length, 1);
});

test("문서 속 그림 형식: API가 받는 꼴로 바꾸는 의존성(toApiImage)이 없으면 BMP는 건너뛰고, 있으면 그 꼴로 보냄", async () => {
  const bmp = fakeImage("bmp", 800, 500, 9000, 61);
  const md = "![image](a.bmp)";
  const none = docDeps(md, [img("a.bmp", bmp)]);
  assert.equal((await readAttachmentWith(bytes(100), "a.hwp", none.d)).text, md);
  assert.equal(none.calls.length, 0);
  const conv = docDeps(md, [img("a.bmp", bmp)]);
  const r = await readAttachmentWith(bytes(100), "a.hwp", { ...conv.d, toApiImage: () => ({ data: new Uint8Array([1, 2]), mime: "image/png" }) });
  assert.deepEqual(conv.calls.map((c) => [c.mime, c.bytes.length]), [["image/png", 2]]);
  assert.equal(imageReadSegments(r.text)[0].key, imageKeyOf(bmp), "열쇠는 바꾸기 전 원래 바이트");
});

test("다시 읽기: 그림 파일·스캔 문서도 앞서 읽은 같은 파일이면 부르지 않고 같은 글, 그림설명 판이 다르면 새로 읽음", async () => {
  const { d, calls } = deps();
  const r1 = await readAttachmentWith(bytes(2000), "현장.png", d);
  const row = { parsed_text: r1.text, parser_version: PARSER_VERSION };
  const again = deps();
  const r2 = await readAttachmentWith(bytes(2000), "현장.png", again.d, { prior: priorImageReads(row) });
  assert.equal(r2.text, r1.text);
  assert.deepEqual([calls.describe.length, again.calls.describe.length], [1, 0]);
  assert.equal(priorImageReads({ parsed_text: r1.text, parser_version: "kordoc-4.15.3/att-2+describe-1" }).size, 0, "옛 그림설명 판");
});
