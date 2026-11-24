// 개조식 초안(md-profile) → KCA 양식 HWPX: kordoc 입력으로 바꾸고(to_kordoc_input) → kordoc 공문서(보고서) 생성(R008)
// → KCA 후처리(postprocess.ts). 판단이 끼지 않는 결정론 변환입니다(같은 초안 → 같은 문서).

import { type GongmunOptions, markdownToHwpx } from "kordoc";
import { type KcaProfile, kcaGongmun } from "./kca-profile.ts";
import { breakLineEndRuns, toKordocInput } from "./kordoc-input.ts";
import { type PostSummary, postprocessKca, readHwpxFiles, writeHwpxPackage } from "./postprocess.ts";

/** 초안의 ※·＊ 줄(표·인용 블록 밖)이 순서대로 ＊였는가 — kordoc이 ＊를 ※로 바꿔 내는 것을 되돌리는 데 씀(R011) */
export function starLinesOf(draft: string): boolean[] {
  const out: boolean[] = [];
  let fence = false;
  for (const raw of draft.split(/\r?\n/)) {
    const t = raw.trim();
    if (/^```/.test(t)) {
      fence = !fence;
      continue;
    }
    if (fence || t.startsWith("|")) continue;
    if (t.startsWith("※") || t.startsWith("＊")) out.push(t.startsWith("＊"));
  }
  return out;
}

/** XML 1.0에 쓸 수 없는 글자 — kordoc은 C0 조종 문자만 걷고 U+FFFE·U+FFFF는 남겨 한글이 파일을 못 열 수 있음(2026-11-17 웹 취약점 점검 W5) */
const XML_BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/**
 * kordoc 보고서 양식(preset 「보고서」)은 쪽 정의에 머리말·꼬리말 12.7mm(3600)를 늘 넣고 옵션으로 바꿀 수 없음 — 한글은 본문을 위 여백 + 머리말에서 시작함.
 * 판형 부분값의 위·아래 여백은 이미 머리말·꼬리말 몫을 더한 값이라(page-format.ts gongmunOverride·kca-profile.ts KcaProfile) 그대로 두면 12.7mm가 두 번 들어감(2026-11-24 표본: 위 30 + 12.7 = 42.7mm, 2025 제출본은 30mm).
 * 그래서 쪽 정의의 머리말·꼬리말을 0으로 둬 본문 시작·끝 = 위·아래 여백이 되게 함. KCA 기본 경로(부분값 없음 — 경영관리·주요사업 개조식 원고)도 같음(2026-11-24 사용자 결정:
 * 한컴 뷰어에서 본문이 약 38mm에서 시작했음 — 의도는 위 10 + 머리말 15 = 25mm, KCA_GONGMUN.margins.top)
 * paper(판형 용지 — kordoc 옵션에 칸이 없어 늘 A4)가 있으면 같은 자리에서 쪽 정의 폭·높이도 그 크기로(HWPUNIT = mm × 7200 / 25.4). kordoc 값과 0.1mm 안이면 그대로(A4 판형 바이트 불변)
 */
async function withoutHeaderFooter(raw: Uint8Array, paper?: KcaProfile["paper"]): Promise<Uint8Array> {
  const files = await readHwpxFiles(raw);
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  for (const name of [...files.keys()].filter((n) => /^Contents\/section\d+\.xml$/.test(n))) {
    let xml = dec.decode(files.get(name)!).replace(/(<hp:pagePr\b[^>]*>\s*<hp:margin )header="\d+" footer="\d+"/g, '$1header="0" footer="0"');
    if (paper) xml = xml.replace(/<hp:pagePr\b[^>]*>/g, (tag) => tag.replace(/\b(width|height)="(\d+)"/g, (m, k: string, v: string) => sized(m, k, Number(v), k === "width" ? paper.widthMm : paper.heightMm)));
    files.set(name, enc.encode(xml));
  }
  return (await writeHwpxPackage(files)).bytes;
}

/** 쪽 정의 칸 하나(폭·높이)를 용지 mm로 — 지금 값과 0.1mm 안이면 그대로 */
const sized = (attr: string, key: string, hu: number, mm: number) => (Math.abs((hu * 25.4) / 7200 - mm) < 0.1 ? attr : `${key}="${Math.round((mm * 7200) / 25.4)}"`);

/**
 * profile = 판형 부분값(평가구분 지표의 개조식 원고 — 여백·본문 pt·줄간격·참고 pt, kca-profile.ts kcaGongmun). 없으면 KCA_GONGMUN 그대로.
 * 후처리의 문단 글자 크기도 같은 값을 따름(kordoc이 sizes를 따르지 않아 후처리가 되돌리므로). 쪽 정의의 머리말·꼬리말은 늘 0(withoutHeaderFooter — 위·아래 여백에 몫을 더해 둠), 용지는 profile.paper가 있을 때만 그 크기
 */
export async function draftToKcaHwpx(input: string, profile?: KcaProfile): Promise<{ bytes: Uint8Array; warnings: string[]; summary: PostSummary }> {
  const draft = input.replace(XML_BAD, "");
  const warnings: string[] = [];
  const { gongmun, sizes } = kcaGongmun(profile);
  const raw = new Uint8Array(await markdownToHwpx(breakLineEndRuns(toKordocInput(draft)), { gongmun: gongmun as GongmunOptions, warnings }));
  const { bytes, summary } = await postprocessKca(await withoutHeaderFooter(raw, profile?.paper), starLinesOf(draft), sizes);
  return { bytes, warnings, summary };
}
