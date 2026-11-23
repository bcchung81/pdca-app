// 영상 녹화 모드(계획 video): 장면(shot) 하나를 CDP 스크린캐스트로 녹화해 30fps H.264 mp4 두 벌(대기 그대로·대기 압축)과 사건 목록(events.json)을 만듭니다.
// 녹화 방식: Page.startScreencast(JPEG 92 · 창 1440×900 × 배율 2 = 2880×1800, 프레임마다 시각) → 프레임 파일 → 30fps 칸마다 그 시각의 프레임을 골라(cfrFrames)
// ffmpeg에 차례로 넘김 → libx264 CRF 18(일반 색 범위 yuv420p). 프레임 수가 사건 시각과 정확히 맞음.
// Playwright recordVideo는 VP8 1Mbps 고정이라 2배 확대 때 글자가 뭉개지고, 따로 받는 ffmpeg가 있어야 해서 쓰지 않음.
// 가짜 커서·물결은 <html>에 붙인 최상위 층(popover) 요소(확인 창·번호 표기 위), 확대는 하지 않음(영상 조립에서 함). 계약: data/manual/dept-user/shots-plan-contract.md §6
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VIDEO_FPS, VIDEO_SCALE, VIDEO_VIEWPORT, VIDEO_WAIT_MAX_MS, cfrFrames, finalizeEvents, remapTime } from "./shot-plan.mjs";
import { drawMarks, liveMaskScript, resolveTarget, targetLabel } from "./shot-marks.mjs";

/** 녹화용 브라우저 인자: 창 크기를 화면과 같게, 실제 2배로 그림(스크린캐스트는 에뮬레이션 배율이 아니라 창 표면을 찍음) */
export const videoLaunchArgs = (vp = VIDEO_VIEWPORT) => [`--window-size=${vp.width},${vp.height}`, `--force-device-scale-factor=${VIDEO_SCALE}`];

const MOVE_MS = 700; // 커서가 대상까지 가는 시간
const CURSOR_TRANSITION = "left .7s cubic-bezier(.4,0,.2,1),top .7s cubic-bezier(.4,0,.2,1)";
const PAUSE_MS = 400; // 도착 뒤 누르기 전 멈춤
const TAIL_MS = 600; // 마지막 단계 뒤 남기는 꼬리
const GAP_MS = 1000 / VIDEO_FPS; // 프레임 저장 간격(이보다 촘촘한 프레임은 다음 것으로 대체)
const WAIT_GAP_MS = 200; // 대기 구간 저장 간격(어차피 압축됨 — 디스크 절약)
const TYPE_MS = [45, 65]; // 글자 사이 간격(사람처럼 55ms 안팎)

/** 커서 층: 없으면 만들고, 있으면 맨 위 층으로 다시 올림(나중에 열린 확인 창·번호 표기 위). pos = 처음 놓을 자리 */
function cursorLayer(pos) {
  let c = document.querySelector("[data-shot-overlay]");
  if (!c) {
    c = document.createElement("div");
    c.setAttribute("data-shot-overlay", "");
    c.popover = "manual";
    c.style.cssText = `position:fixed;inset:auto;left:${pos.x}px;top:${pos.y}px;width:0;height:0;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;transition:left .7s cubic-bezier(.4,0,.2,1),top .7s cubic-bezier(.4,0,.2,1)`;
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", "22");
    svg.setAttribute("height", "30");
    svg.setAttribute("viewBox", "0 0 22 30");
    svg.style.cssText = "position:absolute;left:-1px;top:-1px;overflow:visible;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))";
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M1 1 L1 23 L6.5 17.5 L10.5 27 L14 25.5 L10 16.5 L17.5 16.5 Z");
    path.setAttribute("fill", "#111");
    path.setAttribute("stroke", "#fff");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    c.append(svg);
    document.documentElement.append(c);
  }
  if (c.matches(":popover-open")) c.hidePopover();
  c.showPopover();
}

/** 클릭 물결: 커서 끝에서 퍼지며 사라지는 원(0.65초) */
function cursorRipple() {
  const c = document.querySelector("[data-shot-overlay]");
  if (!c) return;
  const r = document.createElement("div");
  r.style.cssText = "position:absolute;left:-22px;top:-22px;width:44px;height:44px;box-sizing:border-box;border-radius:50%;background:rgba(0,128,192,.25);border:2.5px solid rgba(255,255,255,.95);box-shadow:0 0 0 2px rgba(0,105,158,.85);pointer-events:none"; // 밝은 바탕·어두운 단추 모두에서 보이게 흰 테두리 + 파란 바깥 선
  c.prepend(r);
  r.animate([{ transform: "scale(.25)", opacity: 1 }, { transform: "scale(1.5)", opacity: 0 }], { duration: 650, easing: "cubic-bezier(.2,.6,.3,1)" }).finished.then(() => r.remove());
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (r) => (r ? { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.w * 10) / 10, h: Math.round(r.h * 10) / 10 } : null);
/** 페이지마다 마지막 커서 자리(장면이 바뀌어도 이어짐) */
const cursorAt = new WeakMap();

/** ffmpeg: 프레임 파일을 칸마다 차례로(같은 장은 되풀이) 넘겨 30fps 고정 H.264(CRF 18, JPEG의 전체 색 범위 → 일반 범위) */
async function encode(files, picks, outFile) {
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(VIDEO_FPS), "-c:v", "mjpeg", "-i", "-", "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-r", String(VIDEO_FPS), "-movflags", "+faststart", outFile], { stdio: ["pipe", "ignore", "pipe"] });
  let err = "";
  ff.stderr.on("data", (d) => { err += d; });
  const done = new Promise((ok, no) => { ff.on("error", no); ff.on("close", (code) => (code === 0 ? ok() : no(new Error(`ffmpeg 실패 ${outFile}: ${err}`)))); });
  let cache = { i: -1, buf: null };
  for (const i of picks) {
    if (cache.i !== i) cache = { i, buf: readFileSync(files[i]) };
    if (!ff.stdin.write(cache.buf)) await new Promise((r) => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  await done;
}
function probeSize(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file], { encoding: "utf8" });
  const [w, h] = (r.stdout ?? "").trim().split(",").map(Number);
  return { w, h };
}

/**
 * 장면 녹화 시작. marks = 이 장면 계획의 marks(mark·unmark가 번호로 고름), maskPairs = 실명 가림 쌍(녹화 중 계속 적용), maxMs = 대기 구간 압축 상한.
 * 돌려주는 장면 객체를 runStep의 ctx.scene으로 넘기고, 끝에 finish()(또는 실패 때 abort())
 * @param {import("playwright-core").Page} page
 * @param {{ name: string, out: string, marks?: object[], maskPairs?: string[][], maxMs?: number }} opts
 */
export async function startScene(page, { name, out, marks = [], maskPairs = [], maxMs = VIDEO_WAIT_MAX_MS }) {
  const vp = page.viewportSize() ?? VIDEO_VIEWPORT;
  const dir = join(out, "raw", `.frames-${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const rawEvents = [], waits = [], active = new Set();
  let failedMarks = 0;

  const ensure = async () => {
    if (maskPairs.length) await page.evaluate(liveMaskScript(maskPairs));
    await page.evaluate(cursorLayer, cursorAt.get(page) ?? { x: Math.round(vp.width * 0.55), y: Math.round(vp.height * 0.6) });
  };
  const onLoad = () => void ensure().catch(() => {});
  page.on("domcontentloaded", onLoad); // 장면 안에서 문서가 바뀌어도 커서·가림을 다시 붙임
  await ensure();

  // ── 스크린캐스트: 프레임마다 파일 하나, 시각은 프레임 자체의 시각(녹화 시작 기준 ms)
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let held = null, lastT = -Infinity, gap = GAP_MS, n = 0, stopped = false;
  const write = (f) => {
    const file = join(dir, `f${String(++n).padStart(6, "0")}.jpg`);
    writeFileSync(file, f.buf);
    frames.push({ file, t: f.t });
    lastT = f.t;
  };
  const t0 = Date.now();
  const now = () => Date.now() - t0;
  cdp.on("Page.screencastFrame", (f) => {
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    if (stopped) return;
    const fr = { t: (f.metadata.timestamp ? f.metadata.timestamp * 1000 : Date.now()) - t0, buf: Buffer.from(f.data, "base64") };
    // 앞 프레임이 gap 넘게 화면에 있었으면 남김, 새 프레임은 마지막 저장에서 gap이 지났으면 바로 남기고 아니면 대기(다음 프레임에 밀리면 버림)
    if (held && fr.t - held.t >= gap) write(held);
    held = null;
    if (fr.t - lastT >= gap) write(fr);
    else held = fr;
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: vp.width * VIDEO_SCALE, maxHeight: vp.height * VIDEO_SCALE });

  const event = (kind, data = {}) => rawEvents.push({ t: now(), kind, ...data });
  /** 뷰포트 사각형(CSS px) + 화면 안에서 보이는지(중심점의 맨 위 요소가 대상 쪽) */
  const view = (loc) => loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    const hit = inside ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    return { x: r.left, y: r.top, w: r.width, h: r.height, shown: Boolean(hit && (el.contains(hit) || hit.contains(el))) };
  });
  /** 부드럽게 스크롤해 대상을 가운데로, 멈출 때까지(최대 3초) 기다림 */
  const smoothScroll = async (loc, label) => {
    await loc.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" }));
    let prev = null;
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      const r = await view(loc);
      if (prev && Math.abs(r.x - prev.x) < 0.5 && Math.abs(r.y - prev.y) < 0.5) break;
      prev = r;
    }
    const r = await view(loc);
    event("scroll", { label, rect: round(r) });
    await redrawMarks();
    return r;
  };
  /** 가짜 커서를 대상 가운데로(0.7초) 옮기고 실제 마우스도 그 자리로(누르지는 않음). 대상의 뷰포트 사각형을 돌려줌 */
  const pointAt = async (loc, label) => {
    await loc.waitFor({ state: "visible", timeout: 15000 });
    let r = await view(loc);
    if (!r.shown) r = await smoothScroll(loc, label);
    const p = { x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) };
    await ensure();
    await page.evaluate(({ x, y }) => { const c = document.querySelector("[data-shot-overlay]"); c.style.left = `${x}px`; c.style.top = `${y}px`; }, p);
    cursorAt.set(page, p);
    await sleep(MOVE_MS);
    await page.mouse.move(p.x, p.y);
    return round(r);
  };
  const ripple = () => page.evaluate(cursorRipple);

  /** 번호 표기의 뷰포트 사각형(그린 상자 = 대상들을 합친 것 + pad) */
  const markRect = async (m) => {
    const rs = [];
    for (const t of m.targets ?? [m.target]) { const b = await resolveTarget(page, t).boundingBox().catch(() => null); if (b) rs.push(b); }
    if (!rs.length) return null;
    const pad = m.pad ?? 4, x = Math.min(...rs.map((b) => b.x)), y = Math.min(...rs.map((b) => b.y));
    return round({ x: x - pad, y: y - pad, w: Math.max(...rs.map((b) => b.x + b.width)) - x + 2 * pad, h: Math.max(...rs.map((b) => b.y + b.height)) - y + 2 * pad });
  };
  const removeMarks = (ns) => page.evaluate((list) => {
    for (const k of list) for (const e of document.querySelectorAll(`[data-shot-marks] [data-n="${k}"]`)) e.remove();
    for (const r of document.querySelectorAll("[data-shot-marks]")) if (!r.children.length) r.remove();
  }, ns);
  const mark = async (ns, moved = false) => {
    for (const k of ns) {
      const m = marks.find((x) => x.n === k);
      await removeMarks([k]);
      // 스크롤로 대상이 화면 밖으로 완전히 나갔으면 가장자리에 눌러 붙여 그리지 않고 끔
      if (moved) {
        const r = await markRect(m);
        if (!r || r.y + r.h <= 0 || r.y >= vp.height || r.x + r.w <= 0 || r.x >= vp.width) { active.delete(k); event("unmark", { n: k, moved: true }); continue; }
      }
      failedMarks += await drawMarks(page, [m], name);
      active.add(k);
      event("mark", { n: k, rect: await markRect(m), ...(moved ? { moved: true } : {}) });
    }
    await ensure(); // 커서를 표기 위로
  };
  async function redrawMarks() { if (active.size) await mark([...active], true); }

  return {
    pendingCancel: false,
    event,
    get failedMarks() { return failedMarks; },
    /** 실제 클릭(dblclick이면 두 번): 커서 이동 → 멈춤 → 물결 → 누름 */
    async click(loc, label, { double = false } = {}) {
      const rect = await pointAt(loc, label);
      await sleep(PAUSE_MS);
      await ripple();
      event(double ? "dblclick" : "click", { label, rect });
      if (double) await loc.dblclick();
      else await loc.click();
    },
    /** 끌어 고르기: 커서가 시작점으로(0.7초) → 누른 채 끝점까지 커서와 실제 마우스가 함께 0.8초에 걸쳐 감 → 놓음. 사건 drag(rect = 두 점을 둘러싼 사각형) */
    async drag(from, to, label) {
      const [x0, y0] = from.map(Math.round), [x1, y1] = to.map(Math.round);
      await ensure();
      await page.evaluate(({ x, y }) => { const c = document.querySelector("[data-shot-overlay]"); c.style.left = `${x}px`; c.style.top = `${y}px`; }, { x: x0, y: y0 });
      await sleep(MOVE_MS);
      await page.mouse.move(x0, y0);
      await sleep(PAUSE_MS);
      event("drag", { label, rect: round({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }) });
      await page.mouse.down();
      const DRAG_MS = 800, STEPS = 16;
      await page.evaluate(({ x, y, ms }) => { const c = document.querySelector("[data-shot-overlay]"); c.style.transition = `left ${ms}ms linear,top ${ms}ms linear`; c.style.left = `${x}px`; c.style.top = `${y}px`; }, { x: x1, y: y1, ms: DRAG_MS });
      for (let i = 1; i <= STEPS; i++) { await page.mouse.move(x0 + ((x1 - x0) * i) / STEPS, y0 + ((y1 - y0) * i) / STEPS); await sleep(DRAG_MS / STEPS); }
      await page.mouse.up();
      await page.evaluate((t) => { document.querySelector("[data-shot-overlay]").style.transition = t; }, CURSOR_TRANSITION);
      cursorAt.set(page, { x: x1, y: y1 });
    },
    /** 사람처럼 한 글자씩(55ms 안팎). 사건 사각형은 초점 칸 */
    async type(text) {
      const rect = await page.evaluate(() => { const r = document.activeElement?.getBoundingClientRect(); return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null; });
      event("type", { label: text, rect: round(rect) });
      for (const ch of text) { await page.keyboard.type(ch); await sleep(TYPE_MS[0] + Math.random() * (TYPE_MS[1] - TYPE_MS[0])); }
    },
    /** 영상 전용 단계(VIDEO_STEPS) */
    async step(k, v) {
      if (k === "at") {
        if (typeof v !== "number") throw new Error(`장면 시각이 풀리지 않음(나레이션 확인): ${JSON.stringify(v)}`);
        const clock = remapTime(now(), waits, maxMs), want = v * 1000;
        if (clock < want) await sleep(want - clock);
        else if (clock - want > 100) console.log(`[at 지남] ${name} ${v}초(지금 ${(clock / 1000).toFixed(1)}초)`);
      } else if (k === "mark") await mark(v);
      else if (k === "unmark") {
        const ns = v === "all" ? [...active] : v;
        await removeMarks(ns);
        for (const x of ns) { active.delete(x); event("unmark", { n: x }); }
      } else if (k === "hover") {
        const loc = resolveTarget(page, v);
        event("hover", { label: targetLabel(v), rect: await pointAt(loc, targetLabel(v)) });
      } else if (k === "fakeClick") {
        // 되돌릴 수 없는 단추를 보여 줄 때: 커서 이동 + 물결만, 실제로 누르지 않음
        const rect = await pointAt(resolveTarget(page, v), targetLabel(v));
        await sleep(PAUSE_MS);
        await ripple();
        event("click", { label: targetLabel(v), rect, fake: true });
        await sleep(300);
      } else if (k === "scroll") await smoothScroll(resolveTarget(page, v), targetLabel(v));
      else if (k === "waitAi") {
        const from = now();
        gap = WAIT_GAP_MS;
        try { await resolveTarget(page, v.until).waitFor({ state: "visible", timeout: v.timeoutMs ?? 600000 }); } finally { gap = GAP_MS; }
        const to = now();
        waits.push({ from, to });
        rawEvents.push({ kind: "wait", label: v.label ?? "AI 답", from, to });
        console.log(`[대기] ${name} ${v.label ?? "AI 답"} ${((to - from) / 1000).toFixed(1)}초`);
      }
    },
    /** 녹화를 끝내고 raw/<장면>.mp4(그대로)·<장면>.mp4(대기 압축)·<장면>.events.json을 씀 */
    async finish() {
      await sleep(TAIL_MS);
      const end = now();
      stopped = true;
      await cdp.send("Page.stopScreencast").catch(() => {});
      await cdp.detach().catch(() => {});
      page.off("domcontentloaded", onLoad);
      if (held) write(held);
      if (!frames.length) throw new Error(`녹화된 프레임이 없음: ${name}`);
      const map = (t) => remapTime(t, waits, maxMs);
      const files = frames.map((f) => f.file), cut = cfrFrames(frames, end, map);
      await encode(files, cfrFrames(frames, end), join(out, "raw", `${name}.mp4`));
      await encode(files, cut, join(out, `${name}.mp4`));
      const size = probeSize(join(out, `${name}.mp4`));
      const doc = { scene: name, video: `${name}.mp4`, size, viewport: { w: vp.width, h: vp.height }, fps: VIDEO_FPS, durationMs: Math.round((cut.length * 1000) / VIDEO_FPS), events: finalizeEvents(rawEvents, waits, maxMs) };
      writeFileSync(join(out, `${name}.events.json`), `${JSON.stringify(doc, null, 2)}\n`);
      rmSync(dir, { recursive: true, force: true });
      return { ...doc, rawMs: end, frames: frames.length };
    },
    /** 실패 때: 녹화를 멈추고 프레임 폴더를 지움(영상은 만들지 않음) */
    async abort() {
      stopped = true;
      await cdp.send("Page.stopScreencast").catch(() => {});
      await cdp.detach().catch(() => {});
      page.off("domcontentloaded", onLoad);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
