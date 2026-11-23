// 페이지 안 작업(shot-marks.mjs): 실명 가림(글 노드·요소 경계를 넘는 일치), 파일 올리기 단계, 모달 창 위 번호 표기,
// 영상 모드(녹화 중 가림·허용 클릭 실행 검사·장면 녹화 shot-video.mjs). 정적 HTML + 헤드리스 Chrome, Chrome이 없으면 건너뜀(녹화는 ffmpeg도). 시험 데이터는 모두 가상.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { applyMasks, drawMarks, liveMaskScript, runStep } from "./shot-marks.mjs";
import { startScene, videoLaunchArgs } from "./shot-video.mjs";

const chromePath = "/Applications/Google Chrome.app";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let chromium: any = null;
try { ({ chromium } = await import("playwright-core")); } catch { /* 없으면 건너뜀 */ }
const skip = (!chromium || (process.platform === "darwin" && !existsSync(chromePath))) && "playwright-core나 Chrome이 없음";

async function run(html: string, pairs: string[][], read: string) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.setContent(`<body>${html}</body>`);
    const n = await applyMasks(page, pairs);
    const out = await page.evaluate((sel: string) => document.querySelector(sel)!.textContent, read);
    return { n, out, html: await page.content() };
  } finally { await browser.close(); }
}

test("단어마다 쪼개진 span을 가로지르는 일치", { skip }, async () => {
  const r = await run(
    "<table><tr><td id=c><span>가</span> <span>나</span> <span>팀장</span> / <span>다라마</span> <span>차장</span></td></tr></table>",
    [["가 나 팀장", "송도윤 팀장"], ["가 나", "송도윤"], ["다라마 차장", "김가온 차장"], ["다라마", "김가온"]], "#c");
  assert.equal(r.out, "송도윤 팀장 / 김가온 차장");
  assert.equal(r.n, 2);
});

test("한 노드 안·여러 번·중첩 inline·블록 분리", { skip }, async () => {
  const one = await run("<p id=c>홍길동 과장, 홍길동 과장</p>", [["홍길동", "이가상"]], "#c");
  assert.equal(one.out, "이가상 과장, 이가상 과장");
  const nested = await run("<p id=c><span>홍<b>길</b></span>동 님</p>", [["홍길동", "이가상"]], "#c");
  assert.equal(nested.out, "이가상 님");
  const split = await run("<div id=c><p>끝은 홍길</p><p>동입니다</p></div>", [["홍길동", "이가상"]], "#c");
  assert.equal(split.out, "끝은 홍길동입니다");
  assert.equal(split.n, 0);
  const chain = await run("<p id=c>가나 다라</p>", [["가나", "다라"], ["다라", "마바"]], "#c");
  assert.equal(chain.out, "다라 마바");
});

test("속성·입력값, 쌍이 없으면 건드리지 않음, script 제외", { skip }, async () => {
  const r = await run("<p id=c title='홍길동'>x</p><input placeholder='홍길동' value='홍길동'><script id=s>var a='홍길동'</script>", [["홍길동", "이가상"]], "#c");
  assert.match(r.html, /title="이가상"/);
  assert.match(r.html, /placeholder="이가상"/);
  assert.match(r.html, /var a='홍길동'/);
  const none = await run("<p id=c>가 <b>나</b></p>", [], "#c");
  assert.equal(none.n, 0);
  assert.equal(none.out, "가 나");
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function withPage(html: string, f: (page: any) => Promise<void>) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`<body>${html}</body>`);
    await f(page);
  } finally { await browser.close(); }
}

test("upload: 단추의 조상에서 숨은 파일 입력을 찾아 넣고 done이 보일 때까지 기다림", { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "shotup-"));
  writeFileSync(join(dir, "sample.pdf"), "%PDF-1.4 가상");
  await withPage(
    `<form><input type=file class=sr-only style="position:absolute;width:1px;height:1px;opacity:0" onchange="setTimeout(()=>{const s=document.createElement('span');s.textContent='카드 자료 1/1 '+this.files[0].name;document.body.append(s)},300)"><button type=button aria-label="파일 첨부">첨부</button></form>`,
    async (page) => {
      await runStep(page, { upload: { target: { role: "button", name: "파일 첨부" }, file: "sample.pdf", done: { text: "카드 자료" } } }, { root: dir });
      assert.match(await page.locator("body").innerText(), /카드 자료 1\/1 sample\.pdf/);
      // done이 없으면 파일 이름 글을 기다림
      await runStep(page, { upload: { target: { role: "button", name: "파일 첨부" }, file: "sample.pdf" } }, { root: dir });
    },
  );
});

test("upload: 파일 입력이 없으면 오류", { skip }, async () => {
  await withPage("<button>올릴 곳</button>", async (page) => {
    await assert.rejects(runStep(page, { upload: { target: { text: "올릴 곳" }, file: "x.pdf" } }, { root: tmpdir() }), /파일 입력을 못 찾음/);
  });
});

test("type 단계: 초점 칸에 글을 침", { skip }, async () => {
  await withPage("<input id=i>", async (page) => {
    await page.focus("#i");
    await runStep(page, { type: "가." });
    assert.equal(await page.inputValue("#i"), "가.");
  });
});

test("모달 창이 열려 있어도 번호 표기: 표기는 최상위 층(popover), 바탕막 뒤 요소는 가림으로 안 셈, 창 상자에 덮인 요소는 셈", { skip }, async () => {
  await withPage(
    `<div style="padding:8px"><span id=bar>작성 중</span> <button id=ok>확정(원장 반영)</button></div>
     <div id=under style="position:absolute;left:350px;top:280px;width:100px;height:40px">창 아래</div>
     <dialog id=d style="width:300px;height:200px"><h3>9월 작성본을 원장에 반영할까요?</h3><button>취소</button><button>확정</button></dialog>`,
    async (page) => {
      await page.evaluate(() => (document.getElementById("d") as HTMLDialogElement).showModal());
      const failed = await drawMarks(page, [
        { n: 1, target: { css: "#bar" } },
        { n: 2, target: { css: 'button:text-is("확정(원장 반영)")' } },
        { n: 3, target: { css: "dialog[open] h3" } },
        { n: 4, target: { css: 'dialog[open] button:text-is("확정")' } },
      ], "modal");
      assert.equal(failed, 0);
      assert.equal(await page.evaluate(() => document.querySelector("[data-shot-marks]")!.matches(":popover-open")), true);
      assert.equal(await drawMarks(page, [{ n: 5, target: { css: "#under" } }], "modal"), 1);
    },
  );
});

test("녹화 중 가림: 나중에 그려진 글·속성도 가리고, 도구 층([data-shot-overlay])은 안 건드림", { skip }, async () => {
  await withPage("<p id=a>홍길동 과장</p><div id=box></div>", async (page) => {
    await page.evaluate(liveMaskScript([["홍길동", "이가상"]]));
    await page.evaluate(liveMaskScript([["홍길동", "이가상"]])); // 두 번 불러도 한 번만 설치
    assert.equal(await page.textContent("#a"), "이가상 과장");
    await page.evaluate(() => {
      const d = document.createElement("div");
      d.id = "ans";
      d.innerHTML = "<p>담당 <b>홍</b>길동 차장이 보낸 답</p><span title='홍길동'>x</span>";
      document.getElementById("box")!.append(d);
      const o = document.createElement("div");
      o.setAttribute("data-shot-overlay", "");
      o.textContent = "홍길동";
      document.documentElement.append(o);
    });
    await page.waitForTimeout(50);
    assert.equal(await page.textContent("#ans p"), "담당 이가상 차장이 보낸 답");
    assert.equal(await page.getAttribute("#ans span", "title"), "이가상");
    assert.equal(await page.textContent("[data-shot-overlay]"), "홍길동");
    await page.evaluate(() => { document.querySelector("#ans p b")!.textContent = "홍길동"; });
    await page.waitForTimeout(50);
    assert.match((await page.textContent("#ans p"))!, /이가상/);
    assert.doesNotMatch((await page.textContent("#ans p"))!, /홍길동/);
  });
});

/** 커서·녹화 없이 runStep의 영상 모드 클릭 검사만 보는 가짜 장면 */
const stubScene = () => ({ pendingCancel: false, clicks: [] as string[], event() {}, async click(loc: { click: () => Promise<void> }, label: string) { this.clicks.push(label); await loc.click(); }, async step() {}, async type() {} });

test("영상 모드 허용 클릭(실행 때): 이름·자리·확인 창 「취소」를 다시 확인", { skip }, async () => {
  await withPage(
    `<section aria-label="AI 작성지원"><button onclick="this.dataset.hit=1">실적 반영 요청</button></section>
     <button id=out onclick="this.dataset.hit=1">질문 보내기</button>
     <button id=ok onclick="document.getElementById('d').showModal()">확정(원장 반영)</button><button id=other>취소</button>
     <dialog id=d><button onclick="this.closest('dialog').close()">취소</button><button id=yes>확정</button></dialog>`,
    async (page) => {
      const scene = stubScene();
      await runStep(page, { click: "실적 반영 요청", allow: "assist-send" }, { scene });
      assert.equal(await page.getAttribute("section button", "data-hit"), "1");
      // AI 작성지원 밖의 같은 이름 단추는 거부(누르지 않음)
      await assert.rejects(runStep(page, { click: "질문 보내기", allow: "assist-send" }, { scene }), /안에 없음/);
      assert.equal(await page.getAttribute("#out", "data-hit"), null);
      // 허용 목록 밖 이름·영상 모드 밖 allow·절대 금지 단추
      await assert.rejects(runStep(page, { click: "질문 보내기", allow: "assist-apply" }, { scene }), /허용되지 않은/);
      await assert.rejects(runStep(page, { click: "실적 반영 요청", allow: "assist-send" }), /허용되지 않은/);
      await assert.rejects(runStep(page, { click: "확정" }, { scene }), /누를 수 없는/);
      // 「확정(원장 반영)」 뒤에는 열린 확인 창 안 「취소」만
      await runStep(page, { click: "확정(원장 반영)" }, { scene });
      assert.equal(scene.pendingCancel, true);
      await assert.rejects(runStep(page, { click: { css: "#out" } }, { scene }), /취소」만/);
      await runStep(page, { click: "취소" }, { scene });
      assert.equal(await page.evaluate(() => (document.getElementById("d") as HTMLDialogElement).open), false);
      assert.equal(scene.pendingCancel, false);
      // 영상 전용 단계는 장면 없이 실행하면 오류
      await assert.rejects(runStep(page, { at: 1 }), /영상 모드/);
    },
  );
});

const ffmpegOk = spawnSync("ffmpeg", ["-version"]).status === 0;
test("장면 녹화: 2880×1800 30fps mp4 두 벌 + events.json, 대기 구간 압축·사건 시각·표기", { skip: skip || (!ffmpegOk && "ffmpeg 없음") }, async () => {
  const out = mkdtempSync(join(tmpdir(), "shotvideo-"));
  const browser = await chromium.launch({ channel: "chrome", args: videoLaunchArgs() });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.setContent(`<body style="font:15px sans-serif;padding:40px"><button id=b>보내기 예시</button> <span id=n>홍길동</span>
      <script>document.getElementById('b').onclick=()=>setTimeout(()=>{const p=document.createElement('p');p.id='ans';p.textContent='답: 홍길동 담당';document.body.append(p)},2500)</script></body>`);
    const marks = [{ n: 1, target: { css: "#b" } }];
    const scene = await startScene(page, { name: "T1", out, marks, maskPairs: [["홍길동", "이가상"]], maxMs: 1000 });
    await runStep(page, { at: 0.3 }, { scene });
    await runStep(page, { mark: [1] }, { scene });
    await runStep(page, { click: { css: "#b" } }, { scene });
    await runStep(page, { unmark: "all" }, { scene });
    await runStep(page, { waitAi: { until: { css: "#ans" }, label: "AI 답" } }, { scene });
    await runStep(page, { hover: { css: "#ans" } }, { scene });
    assert.equal(await page.textContent("#ans"), "답: 이가상 담당");
    await runStep(page, { dragSelect: { css: "#ans" } }, { scene });
    assert.match(await page.evaluate(() => String(getSelection())), /이가상/);
    const r = await scene.finish();
    const doc = JSON.parse(readFileSync(join(out, "T1.events.json"), "utf8"));
    assert.deepEqual([doc.scene, doc.video, doc.size, doc.viewport, doc.fps], ["T1", "T1.mp4", { w: 2880, h: 1800 }, { w: 1440, h: 900 }, 30]);
    assert.deepEqual(doc.events.map((e: { kind: string }) => e.kind), ["mark", "click", "unmark", "wait", "hover", "drag"]);
    assert.ok(doc.events[5].rect.w > 0);
    const wait = doc.events[3];
    assert.ok(wait.rawMs > 1000 && wait.toMs - wait.fromMs === 1000, JSON.stringify(wait));
    assert.ok(doc.events[0].t >= 300 && doc.events[0].rect.w > 0);
    assert.ok(doc.events[4].t >= wait.toMs);
    const probe = (f: string) => spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,r_frame_rate,pix_fmt,codec_name:format=duration", "-of", "json", f], { encoding: "utf8" }).stdout;
    const cut = JSON.parse(probe(join(out, "T1.mp4"))), raw = JSON.parse(probe(join(out, "raw", "T1.mp4")));
    assert.deepEqual([cut.streams[0].codec_name, cut.streams[0].width, cut.streams[0].height, cut.streams[0].r_frame_rate, cut.streams[0].pix_fmt], ["h264", 2880, 1800, "30/1", "yuv420p"]);
    assert.ok(Math.abs(Number(cut.format.duration) * 1000 - doc.durationMs) < 40, `${cut.format.duration} vs ${doc.durationMs}`);
    assert.ok(Math.abs(Number(raw.format.duration) * 1000 - r.rawMs) < 40);
    assert.ok(Number(raw.format.duration) * 1000 - doc.durationMs > wait.rawMs - 1000 - 80);
    assert.equal(existsSync(join(out, "raw", ".frames-T1")), false);
  } finally { await browser.close(); }
});

test("허용 클릭 shape-preview(실행 때): 「다른 모양으로」 패널 안 「안 만들기 · …」만 누름", { skip }, async () => {
  await withPage(
    `<section aria-label="다른 모양으로"><button onclick="this.dataset.hit=1">안 만들기 · 1~2분</button></section><button id=out>안 만들기 · 1분</button>`,
    async (page) => {
      const scene = stubScene();
      await runStep(page, { click: "안 만들기", allow: "shape-preview" }, { scene });
      assert.equal(await page.getAttribute("section button", "data-hit"), "1");
      await page.evaluate(() => document.querySelector("section")!.remove());
      await assert.rejects(runStep(page, { click: "안 만들기", allow: "shape-preview" }, { scene }), /안에 없음/);
    },
  );
});

test("문서 시작부터 가림(addInitScript): 처음 받은 HTML의 실명도 그려지기 전에 바뀜", { skip }, async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const ctx = await browser.newContext();
    await ctx.addInitScript(liveMaskScript([["홍길동", "이가상"]]));
    const page = await ctx.newPage();
    await page.route("http://shot.test/", (r: { fulfill: (o: object) => Promise<void> }) => r.fulfill({ contentType: "text/html; charset=utf-8", body: "<title>홍길동</title><p id=a>담당 홍길동 차장</p><script>window.seen=document.getElementById('a').textContent</script><p id=b title='홍길동'>x</p>" }));
    await page.goto("http://shot.test/");
    assert.equal(await page.textContent("#a"), "담당 이가상 차장");
    assert.equal(await page.getAttribute("#b", "title"), "이가상");
    assert.equal(await page.evaluate(() => (window as unknown as { seen: string }).seen), "담당 이가상 차장"); // 바로 뒤 스크립트가 읽을 때 이미 가려짐
  } finally { await browser.close(); }
});

test("장면 녹화: 안쪽 스크롤로 표기 대상이 화면 밖으로 나가면 상자를 끔(가장자리에 붙여 그리지 않음)", { skip: skip || (!ffmpegOk && "ffmpeg 없음") }, async () => {
  const out = mkdtempSync(join(tmpdir(), "shotvideo-"));
  const browser = await chromium.launch({ channel: "chrome", args: videoLaunchArgs() });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
    await page.setContent(`<div id=box style="height:600px;overflow:auto"><p id=top>위 글</p><div style="height:3000px"></div><p id=low>아래 글</p></div>`);
    const scene = await startScene(page, { name: "T2", out, marks: [{ n: 2, target: { css: "#top" } }] });
    await runStep(page, { mark: [2] }, { scene });
    await runStep(page, { scroll: { css: "#low" } }, { scene });
    assert.equal(await page.locator("[data-shot-marks] [data-n]").count(), 0);
    await scene.finish();
    const ev = JSON.parse(readFileSync(join(out, "T2.events.json"), "utf8")).events;
    assert.deepEqual(ev.map((e: { kind: string; moved?: boolean }) => [e.kind, Boolean(e.moved)]), [["mark", false], ["scroll", false], ["unmark", true]]);
  } finally { await browser.close(); }
});
