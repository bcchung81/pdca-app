// 개조식 초안(md-profile) → KCA 양식 HWPX: kordoc 입력으로 바꾸고(to_kordoc_input) → kordoc 공문서(보고서) 생성(R008)
// → KCA 후처리(postprocess.ts). 판단이 끼지 않는 결정론 변환입니다(같은 초안 → 같은 문서).

import { type GongmunOptions, markdownToHwpx } from "kordoc";
import { type KcaProfile, kcaGongmun } from "./kca-profile.ts";
import { breakLineEndRuns, toKordocInput } from "./kordoc-input.ts";
import { type PostSummary, postprocessKca } from "./postprocess.ts";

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
 * profile = 판형 부분값(평가구분 지표의 개조식 원고 — 여백·본문 pt·줄간격·참고 pt, kca-profile.ts kcaGongmun). 없으면 KCA_GONGMUN 그대로(지금과 같은 문서).
 * 후처리의 문단 글자 크기도 같은 값을 따름(kordoc이 sizes를 따르지 않아 후처리가 되돌리므로)
 */
export async function draftToKcaHwpx(input: string, profile?: KcaProfile): Promise<{ bytes: Uint8Array; warnings: string[]; summary: PostSummary }> {
  const draft = input.replace(XML_BAD, "");
  const warnings: string[] = [];
  const { gongmun, sizes } = kcaGongmun(profile);
  const raw = await markdownToHwpx(breakLineEndRuns(toKordocInput(draft)), { gongmun: gongmun as GongmunOptions, warnings });
  const { bytes, summary } = await postprocessKca(new Uint8Array(raw), starLinesOf(draft), sizes);
  return { bytes, warnings, summary };
}
