// 경평 초안 최종본(한글에서 고쳐 저장한 파일) 읽기·검사·배치 — 입출력 없는 순수 모듈(설계 docs/plan/경평초안-최종본-설계.md §3.2, D8·D9).
//  · 읽기·검사: 바이트 → HwpDoc(형식·크기·줄 배치 있음·쪽 정의 = section-hwpx.ts REPORT_PAGE_MM) — 거절 사유는 사용자에게 보이는 한 줄
//  · 배치: 문서 본문 전체(구역 여럿이면 이어서) → 카드 원본 배치와 같은 모양(CardLayout — lib/hwp/layout.ts의 topBlocks·subset 그대로) + 그림 목록

import { createHash } from "node:crypto";
import { toWebImage } from "../../cards/hwp/image.ts";
import { readHwp5 } from "../../hwp/hwp5.ts";
import { readHwpx } from "../../hwp/hwpx.ts";
import { type CardLayout, subset, topBlocks } from "../../hwp/layout.ts";
import type { HwpDoc, Obj, PageDef, Para } from "../../hwp/model.ts";
import { REPORT_PAGE_MM } from "../section-hwpx.ts";
import { finalText } from "./text.ts";

export type FinalFormat = "hwpx" | "hwp";
export const FINAL_MAX_BYTES = 30 * 1024 * 1024;
/** 최종본 배치 = 카드 원본 배치와 같은 모양(카드 그리기 부품을 그대로 씀) */
export type FinalLayout = CardLayout;
/** 배치 그림: key = 웹 그림 내용 해시(카드 배치 그림 이름과 같은 모양 hwp-…, 한글 없음 — 같은 그림 같은 키) */
export interface FinalImage {
  key: string;
  ext: string;
  mime: string;
  data: Uint8Array;
}

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const startsWith = (b: Uint8Array, sig: number[]) => b.byteLength >= sig.length && sig.every((v, i) => b[i] === v);

/** 매직 바이트: zip = HWPX, OLE 복합 문서 = HWP 5 */
export function finalFormatOf(bytes: Uint8Array): FinalFormat | null {
  return startsWith(bytes, ZIP) ? "hwpx" : startsWith(bytes, OLE) ? "hwp" : null;
}

const HU_PER_MM = 7200 / 25.4;
const PAGE_TOLERANCE_MM = 0.5;
/** 쪽 정의 칸 → 경평 양식 값(mm)·이름 */
const PAGE_FIELDS: [keyof PageDef, number, string][] = [
  ["width", REPORT_PAGE_MM.width, "용지 폭"],
  ["height", REPORT_PAGE_MM.height, "용지 길이"],
  ["left", REPORT_PAGE_MM.inside, "안쪽(왼쪽)"],
  ["right", REPORT_PAGE_MM.outside, "바깥쪽(오른쪽)"],
  ["top", REPORT_PAGE_MM.top, "위쪽"],
  ["bottom", REPORT_PAGE_MM.bottom, "아래쪽"],
  ["header", REPORT_PAGE_MM.header, "머리말"],
  ["footer", REPORT_PAGE_MM.footer, "꼬리말"],
  ["gutter", REPORT_PAGE_MM.gutter, "제본"],
];
const mmText = (v: number) => `${Math.round(v * 10) / 10}mm`;

/** 구역마다 쪽 정의가 경평 양식과 같은가(허용 0.5mm) — 다르면 다른 값을 적은 사유 */
function pageProblem(doc: HwpDoc): string | null {
  const pages = doc.sections.map((s) => s.page).filter((p): p is PageDef => Boolean(p));
  if (!pages.length) return "쪽 모양(용지·여백)을 읽지 못했습니다. 한글에서 저장한 파일을 올려 주세요.";
  for (const [i, p] of pages.entries()) {
    const diff = PAGE_FIELDS.filter(([k, want]) => Math.abs((p[k] as number) / HU_PER_MM - want) > PAGE_TOLERANCE_MM).map(([k, want, name]) => `${name} ${mmText((p[k] as number) / HU_PER_MM)}(양식 ${mmText(want)})`);
    if (diff.length) return `용지·여백이 경평 양식과 다릅니다${pages.length > 1 ? `(${i + 1}구역)` : ""} — ${diff.join(", ")}. 작업용 파일의 쪽 모양 그대로 저장해 주세요.`;
  }
  return null;
}

/** 문단과 그 표 칸·글상자·도형 글 안의 문단 전부 */
const deepParas = (paras: Para[]): Para[] => paras.flatMap((p) => [p, ...p.items.flatMap((it) => (it.kind === "obj" ? objParas(it.obj) : []))]);
const objParas = (o: Obj): Para[] =>
  o.kind === "table" ? o.cells.flatMap((c) => deepParas(c.paras)) : o.kind === "pic" ? [] : [...deepParas(o.text?.paras ?? []), ...o.children.flatMap(objParas)];

/** 바이트 → 문서(검사 통과) 또는 거절 사유 한 줄 */
export async function readFinalFile(bytes: Uint8Array): Promise<{ ok: true; doc: HwpDoc; format: FinalFormat } | { ok: false; message: string }> {
  const fail = (message: string) => ({ ok: false as const, message });
  if (bytes.byteLength > FINAL_MAX_BYTES) return fail(`파일이 너무 큽니다(${Math.ceil(bytes.byteLength / 1024 / 1024)}MB — ${FINAL_MAX_BYTES / 1024 / 1024}MB까지).`);
  const format = finalFormatOf(bytes);
  if (!format) return fail("한글 파일(HWPX·HWP)만 올릴 수 있습니다.");
  let doc: HwpDoc;
  try {
    doc = format === "hwpx" ? await readHwpx(bytes) : readHwp5(bytes);
  } catch {
    return fail("한글 파일을 읽지 못했습니다. 한글에서 다시 저장해 올려 주세요.");
  }
  const paras = doc.sections.flatMap((s) => s.paras);
  if (!finalText(doc).trim() && !paras.some((p) => p.items.some((it) => it.kind === "obj"))) return fail("본문이 비어 있습니다.");
  // 줄 배치(linesegarray)는 한글이 저장할 때 적음 — 없으면 한글에서 연 적 없는 파일(우리 변환기 기본 출력 등)이라 화면·높이를 맞출 수 없음.
  // 글 없이 개체(표·그림)만 품은 문단은 보지 않음(우리 변환기 lines: true 출력도 그런 문단엔 줄 배치를 안 씀 — 한글 저장본은 모두 있음)
  if (deepParas(paras).some((p) => !p.lines.length && p.items.some((it) => it.kind === "text" && it.text.trim()))) return fail("줄 배치 정보가 없는 파일입니다. 한글에서 열어 저장한 파일을 올려 주세요.");
  const page = pageProblem(doc);
  if (page) return fail(page);
  return { ok: true, doc, format };
}

/** 배치 그림 이름: 웹 그림 내용 해시 + 확장자(lib/cards/layout-build.ts imageKey와 같은 모양 — isLayoutImageKey로 확인됨) */
const imageKey = (data: Uint8Array, ext: string) => `hwp-${createHash("sha256").update(data).digest("hex").slice(0, 16)}.${ext}`;

/** 문서 본문 전체 → 배치(bins.key = 그림 키) + 올릴 그림(같은 키는 한 번) */
export function finalLayout(doc: HwpDoc): { layout: FinalLayout; images: FinalImage[] } {
  const sec = doc.sections.find((s) => s.page) ?? doc.sections[0];
  const layout = subset(doc, topBlocks(doc), sec?.page ?? null, { footer: doc.sections.find((s) => s.footer)?.footer, pageNum: doc.sections.find((s) => s.pageNum)?.pageNum });
  const images: FinalImage[] = [];
  for (const b of layout.bins) {
    const src = doc.bins.get(b.src);
    if (!src?.data) continue;
    const web = toWebImage(src.data, `bin${b.src}.${src.ext}`);
    const ext = (web.name.split(".").pop() ?? "").toLowerCase() || "bin";
    b.key = imageKey(web.data, ext);
    if (!images.some((x) => x.key === b.key)) images.push({ key: b.key, ext, mime: web.mime, data: web.data });
  }
  return { layout, images };
}
