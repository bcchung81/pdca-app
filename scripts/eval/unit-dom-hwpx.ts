// 사업 조판 「HWPX 내려받기(화면 그대로)」 실데이터 측정(수동 실행 전용 — 2026-12-01). 호스티드 DB는 읽기만(쓰지 않음), AI 안 씀.
// 평가단위마다: 화면·라우트와 같은 함수(loadUnitLayout → businessCopy → businessCopyDocument)로 표지 없는 사본 HTML을 만들어 이 스크립트의 작은 http 서버로 내고,
// 헤드리스 Chrome(설치된 Chrome — 이 PC 글꼴)에서 앱과 같은 사본 뜨기(capture.ts captureHidden — 숨은 iframe·글꼴 표지·안정 기다림)와 추출기(extract.ts)로 스냅숏을 뜸 →
// 원본·gzip 크기·노드 수·틀 높이·묶음(break-before) 수 → 변환(snapshotToHwpx — 라우트와 같은 옵션) → 쪽 나눔 문단 수·kordoc validateHwpx·readHwpx 글 보존(text-keep.ts)·
// kordoc parse(마크다운)에 사본의 제목(평가내용·대주제·절·장·대상사업·실행과제·소항목 제목)이 모두 글로 남는지.
// 경영관리 카드 밖 부분은 loadUnitParts와 같은 규칙(저장된 행 → 없으면 재료로 만든 초안)으로 만듦(서버 액션은 로그인 사용자가 필요해 여기서 다시 씀).
//
// 실행: node --conditions=react-server --env-file=.env.local scripts/eval/unit-dom-hwpx.ts [--units BZ-1,MG-7] [--out <폴더>] [--settle 60000]
//   --units 없으면 주요사업 BZ-1~3 중 초안이 가장 많은 것 + 경영관리 지표 중 카드 밖 부분 행이 있고 조판 쪽(본문 + 카드 밖)이 가장 많은 것
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import JSZip from "jszip";
import { parse, validateHwpx } from "kordoc";
import { chromium } from "playwright-core";
import { readHwpx } from "../../lib/hwp/hwpx.ts";
import { businessCopy, businessCopyDocument } from "../../lib/reports/business-copy.ts";
import { BUSINESS_COPY_FRAME_ATTR } from "../../lib/reports/business-copy-marks.ts";
import { captureHidden } from "../../lib/reports/dom-hwpx/capture.ts";
import { snapshotHwpxInput, snapshotToHwpx } from "../../lib/reports/dom-hwpx/convert.ts";
import { extractLayout } from "../../lib/reports/dom-hwpx/extract.ts";
import { DRAFT_VERSION_META, SNAP_LIMITS, spacingUndoFor } from "../../lib/reports/dom-hwpx/policy.ts";
import type { LayoutSnapshot, SnapNode } from "../../lib/reports/dom-hwpx/snapshot.ts";
import { REPORT_PAGE_MM } from "../../lib/reports/section-hwpx.ts";
import { freshUnitPart, readUnitPart } from "../../lib/reports/unit-parts-edit.ts";
import { type UnitPart, type UnitPartsMg, mgUnitPartKeys, unitPartsSource } from "../../lib/reports/unit-parts-mg.ts";
import { loadUnitMaterials, loadUnitPartRows } from "../../lib/reports/unit-parts-queries.ts";
import { loadUnitLayout } from "../../lib/reports/unit-layout-queries.ts";
import type { UnitPartKey } from "../../lib/tracks/index.ts";
import { hwpParaTexts, missingLines, screenLines } from "./text-keep.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

const args = process.argv.slice(2);
const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const OUT = resolve(opt("--out") ?? join(tmpdir(), "unit-dom-hwpx"));
const SETTLE = Number(opt("--settle") ?? 60000);
mkdirSync(OUT, { recursive: true });
const year = 2026;
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

/** loadUnitParts(app/(app)/reports/business/[unit]/parts/actions.ts)와 같은 규칙으로 카드 밖 부분 view(로그인 확인만 뺌) */
async function viewOf(unit: string, name: string): Promise<{ view: UnitPartsMg; saved: number }> {
  const [{ materials }, stored] = await Promise.all([loadUnitMaterials(db, unit, year), loadUnitPartRows(db, unit, year)]);
  const now = unitPartsSource(materials);
  const parts = new Map<UnitPartKey, UnitPart>();
  for (const key of mgUnitPartKeys(unit)) {
    const row = stored.get(key);
    const spec = row ? readUnitPart(row.spec, key) : null;
    parts.set(key, spec ?? freshUnitPart(materials, key)!.part);
  }
  const pick = (k: UnitPartKey) => (parts.get(k) ?? null) as any;
  return { view: { unit, indicator: name, year, cover: pick("cover"), findings: pick("findings"), prior: pick("prior"), outcome: pick("outcome"), source: now }, saved: stored.size };
}

const { data: units } = await db.from("eval_units").select("id, name, card_group, track").not("card_group", "is", null);
const unitOf = new Map((units ?? []).map((u: any) => [u.id as string, u]));
async function build(unit: string) {
  const u = unitOf.get(unit);
  if (!u) throw new Error(`평가단위 없음 ${unit}`);
  const mg = u.track === "경영관리";
  const parts = mg ? await viewOf(unit, u.name) : null;
  const { layout, loaded } = await loadUnitLayout(db, unit, year, { mg, view: parts?.view ?? null, map: false, start: null });
  const copy = businessCopy({ layout, view: parts?.view ?? null, remarks: loaded?.remarks ?? {}, mg });
  const pages = layout.summary.laid + (layout.outside?.pages ?? 0);
  return { unit, u, mg, layout, copy, saved: parts?.saved ?? 0, pages, html: businessCopyDocument(copy, { title: `${unit} ${u.name}`, mg }) };
}

let picks = opt("--units")?.split(",");
if (!picks) {
  const biz = await Promise.all(["BZ-1", "BZ-2", "BZ-3"].map(build));
  const mgs = await Promise.all(
    [...unitOf.keys()]
      .filter((id) => /^MG-\d+$/.test(id))
      .map(build),
  );
  const b = biz.sort((x, y) => y.copy.drafts - x.copy.drafts)[0];
  // 저장된 부분 행이 있는 지표를 먼저, 없으면(재료로 만든 초안만) 카드 밖 부분이 끼워진 지표 중 쪽이 가장 많은 것
  const withOutside = mgs.filter((x) => x.layout.outside).sort((x, y) => y.pages - x.pages);
  const m = withOutside.find((x) => x.saved > 0) ?? withOutside[0];
  console.log("주요사업 초안 수:", biz.map((x) => `${x.unit} ${x.copy.drafts}/${x.layout.sections.length}`).join(" · "));
  console.log("경영관리(부분 행 · 쪽):", mgs.map((x) => `${x.unit} ${x.saved}행 ${x.pages}쪽 초안 ${x.copy.drafts}`).join(" · "));
  picks = [b.unit, m.unit];
}

const built = await Promise.all(picks.map(build));
const served = new Map(built.map((b) => [b.unit, b.html]));
const server = createServer((req, res) => {
  const m = /^\/copy\/([^/?]+)/.exec(req.url ?? "");
  const html = m ? served.get(decodeURIComponent(m[1])) : "<!doctype html><html><body></body></html>";
  res.writeHead(html ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(html ?? "");
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;

const count = (n: SnapNode, depth = 1): { nodes: number; depth: number; breaks: number; images: number } => {
  if (n.kind !== "box") return { nodes: 1, depth, breaks: 0, images: 0 };
  const acc = { nodes: 1, depth, breaks: n.style.breakBefore === "page" ? 1 : 0, images: n.image ? 1 : 0 };
  for (const c of n.children) {
    const k = count(c, depth + 1);
    acc.nodes += k.nodes;
    acc.depth = Math.max(acc.depth, k.depth);
    acc.breaks += k.breaks;
    acc.images += k.images;
  }
  return acc;
};
const squash = (s: string) => s.replace(/\s+/g, "");

const rows: any[] = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const b of built) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 1 });
    // 1) 사본을 바로 열어 글꼴 표지 값(앱은 같은 PC의 앱 화면이 잰 값을 기다림)과 제목 글을 얻음
    await page.goto(`${base}/copy/${encodeURIComponent(b.unit)}`);
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-kfont"), null, { timeout: 10000 }).catch(() => undefined);
    const mark = await page.evaluate(() => document.documentElement.getAttribute("data-kfont") ?? "");
    const titles = (await page.evaluate(`Array.from(document.querySelectorAll("[${BUSINESS_COPY_FRAME_ATTR}] :is(h3,h4,h5,.k-biz)")).map((e) => e.textContent.replace(/\\s+/g, " ").trim()).filter(Boolean)`)) as string[];
    // 2) 앱과 같은 사본 뜨기(빈 부모 쪽에 숨은 iframe)
    await page.goto(`${base}/blank`);
    const t0 = Date.now();
    const cap = (await page.evaluate(
      `(${captureHidden.toString()})(${JSON.stringify(`${base}/copy/${encodeURIComponent(b.unit)}`)}, ${JSON.stringify({ frameSelector: `[${BUSINESS_COPY_FRAME_ATTR}]`, markAttr: "data-kfont", expectMark: mark, requireMark: false, fontAttr: "data-kfont", versionMeta: DRAFT_VERSION_META, settleMs: SETTLE })}, ${extractLayout.toString()})`,
    )) as { snap: LayoutSnapshot; version: string | null };
    const captureMs = Date.now() - t0;
    const snap = cap.snap;
    const json = JSON.stringify({ version: cap.version, snapshot: snap });
    const gz = gzipSync(json);
    const k = count(snap.root);
    writeFileSync(join(OUT, `${b.unit}.copy.html`), b.html);
    writeFileSync(join(OUT, `${b.unit}.snapshot.json`), json);
    const opts = { lines: false, title: `${b.unit} ${b.u.name}`, page: REPORT_PAGE_MM, spacingUndo: spacingUndoFor(snap.fontMark) };
    const t1 = Date.now();
    const { bytes, stats, approx } = await snapshotToHwpx(snap, opts);
    const convertMs = Date.now() - t1;
    const breaksInModel = snapshotHwpxInput(snap, opts).input.paras.filter((p) => p.pageBreak).length;
    const file = join(OUT, `${b.unit}.hwpx`);
    writeFileSync(file, bytes);
    const v: any = await (validateHwpx as any)(Buffer.from(bytes));
    const doc = await readHwpx(bytes);
    const paraTexts = hwpParaTexts(doc);
    const missing = missingLines(screenLines(snap), paraTexts);
    const all = squash(paraTexts.join("\n"));
    const r: any = await parse(Buffer.from(bytes));
    // kordoc 마크다운은 표를 | 칸·HTML 표로 적으므로 표시를 걷고 견줌
    const md = r.success ? squash(r.markdown.replace(/<[^>]+>/g, "").replace(/\|\s*-{3,}\s*/g, "").replace(/[|*#]/g, "")) : "";
    const lostHwp = titles.filter((t) => !all.includes(squash(t)));
    const lostMd = titles.filter((t) => !md.includes(squash(t)));
    // 다시 읽은 파일의 쪽 나눔 문단 수(section0.xml)
    const xml = await (await JSZip.loadAsync(bytes)).file("Contents/section0.xml")!.async("string");
    const heads = (xml.match(/<hp:p [^>]*pageBreak="1"/g) ?? []).length;
    const row = {
      unit: b.unit,
      name: b.u.name,
      sections: b.layout.sections.length,
      drafts: b.copy.drafts,
      skipped: b.copy.skipped,
      groups: b.copy.groups.length,
      laid: b.layout.summary.laid,
      outside: b.layout.outside?.pages ?? 0,
      fontMark: snap.fontMark,
      versionMatch: cap.version === b.copy.version,
      frameMm: `${snap.frame.w.toFixed(1)}×${snap.frame.h.toFixed(1)}`,
      frameH: snap.frame.h,
      nodes: k.nodes,
      depth: k.depth,
      images: k.images,
      breakBoxes: k.breaks,
      breaksInModel,
      breaksReadBack: heads,
      jsonBytes: json.length,
      gzipBytes: gz.length,
      captureMs,
      convertMs,
      hwpxBytes: bytes.length,
      valid: v.ok ? "ok" : `실패 ${JSON.stringify(v.issues ?? v).slice(0, 300)}`,
      readBack: `readHwpx 문단 ${paraTexts.length} · kordoc ${r.success ? "ok" : `실패 ${r.code ?? ""}`}`,
      screenLines: screenLines(snap).length,
      missingLines: missing.length,
      missingSample: missing.slice(0, 5).map((l) => l.text),
      titles: titles.length,
      lostTitlesHwp: lostHwp,
      lostTitlesMd: lostMd,
      stats: `문단 ${stats.paras} · 표 ${stats.tables} · 칸 ${stats.cells} · 깊이 ${stats.depth} · 나눔 표 ${stats.split} · 겹침 ${stats.tight}+${stats.stacked} · 내어쓰기 없음 ${stats.flat}/${stats.marked}`,
      approx: approx.map((a) => `${a.kind} ${a.count}`),
      limits: { nodes: SNAP_LIMITS.nodes, frameH: SNAP_LIMITS.frameH, images: SNAP_LIMITS.images, depth: SNAP_LIMITS.depth },
      file,
    };
    rows.push(row);
    console.log(JSON.stringify(row, null, 1));
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
writeFileSync(join(OUT, "results.json"), JSON.stringify(rows, null, 1));
console.log(`출력: ${OUT}`);
