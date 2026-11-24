// KCA 표준보고서 양식 값 — 출처: resources/harness/report-harness/format-profile.kca.md(§1·§2·§6) · hwpx-recipe.md §2(R008).
// kordoc markdownToHwpx의 공문서(보고서) 옵션으로 넘기고, kordoc이 따르지 않는 크기는 postprocess.ts가 되돌립니다.

/** 계층별 글자 크기(pt) — format-profile §2, postprocess_hwpx.FORM_SIZES_PT와 같은 값 */
export const FORM_SIZES_PT = { dae: 15, yo: 15, dash: 15, arrow: 15, star: 13, cham: 13 } as const;
/** 제목 박스 24pt('26.9.24 사용자 확정, 양식 명시값 20pt에서 올림) */
export const TITLE_SIZE_PT = 24;
/** 발신 줄 12pt(R018) */
export const SENDER_SIZE_PT = 12;
/** 「특히 강조」(==…==) 노란 음영 + 볼드(R040, 260331 실무본 실측 인코딩) */
export const HIGHLIGHT_SHADE = "#FFFF00";

/**
 * kordoc 공문서 옵션(R008 — 필수 전달). 여백은 양식(위 10 · 아래 15 · 좌우 20mm, 머리말 15 · 꼬리말 10mm)에서
 * 머리말 배너 주입(R030)을 옮기지 않았으므로 머리말·꼬리말 몫을 위·아래 여백에 더해 본문 시작 위치를 맞춥니다.
 */
export const KCA_GONGMUN = {
  preset: "보고서",
  bodyPt: 15,
  lineSpacing: 160,
  bullet2: "ㅇ",
  bodyTitleBox: true,
  margins: { top: 25, bottom: 25, left: 20, right: 20 },
  fonts: { heading: "HY헤드라인M", body: "휴먼명조", ref: "맑은고딕", table: "맑은 고딕" },
  sizes: { dae: FORM_SIZES_PT.dae, cham: FORM_SIZES_PT.cham, table: 12, bodyTitle: TITLE_SIZE_PT },
  // levels 생략 금지('26.9.8 실측): 생략하면 ㅇ 문단 전체가 볼드 — depth 1 bold:false로 괄호 리드(R016)만 볼드
  levels: {
    0: { font: "HY헤드라인M", pt: FORM_SIZES_PT.dae, bold: true },
    1: { font: "휴먼명조", pt: FORM_SIZES_PT.yo, bold: false },
    2: { font: "휴먼명조", pt: FORM_SIZES_PT.dash, bold: false },
  },
} as const;

/** 후처리(postprocess.ts)가 문단 종류마다 맞추는 글자 크기(pt) — FORM_SIZES_PT와 같은 모양 */
export type FormSizes = { readonly [K in keyof typeof FORM_SIZES_PT]: number };

/**
 * 개조식 원고 판형 부분값(평가구분 지표 — lib/evals/page-format.ts gongmunOverride가 만듦). 키 이름은 KCA_GONGMUN과 같고 refPt만 새 칸(※ 참고 글자 크기).
 * 여백은 kordoc에 그대로 넘기는 값(머리말·꼬리말 몫을 이미 더한 위·아래). 용지(paper)는 kordoc 옵션이 아니라 생성 뒤 쪽 정의를 고치는 값(generate.ts)
 */
export interface KcaProfile {
  paper?: { widthMm: number; heightMm: number };
  margins?: { top: number; bottom: number; left: number; right: number };
  bodyPt?: number;
  lineSpacing?: number;
  refPt?: number;
}

/**
 * KCA_GONGMUN·FORM_SIZES_PT에 판형 부분값을 덮음. profile이 없거나 값이 하나도 없으면 두 상수 그대로(같은 객체 — 출력 바이트가 지금과 같음). 용지는 kordoc 옵션이 아니라 여기서 보지 않음.
 * 본문 pt는 KCA 양식에서 본문 크기인 것(□·ㅇ·- 단계 글자·□ 크기·☞ 줄 — 모두 15pt)을 함께 바꾸고, 참고 pt는 ※ 줄(sizes.cham·후처리 cham)만 바꿈(＊ 각주·표·제목·발신 줄은 그대로)
 */
export function kcaGongmun(profile?: KcaProfile): { gongmun: object; sizes: FormSizes } {
  if (!profile || [profile.margins, profile.bodyPt, profile.lineSpacing, profile.refPt].every((v) => v === undefined)) return { gongmun: KCA_GONGMUN, sizes: FORM_SIZES_PT };
  const ref = profile.refPt ?? KCA_GONGMUN.sizes.cham;
  const g = KCA_GONGMUN;
  const gongmun = {
    ...g,
    bodyPt: profile.bodyPt ?? g.bodyPt,
    lineSpacing: profile.lineSpacing ?? g.lineSpacing,
    margins: profile.margins ?? g.margins,
    sizes: { ...g.sizes, dae: profile.bodyPt ?? g.sizes.dae, cham: ref },
    levels: { 0: { ...g.levels[0], pt: profile.bodyPt ?? g.levels[0].pt }, 1: { ...g.levels[1], pt: profile.bodyPt ?? g.levels[1].pt }, 2: { ...g.levels[2], pt: profile.bodyPt ?? g.levels[2].pt } },
  };
  const b = profile.bodyPt;
  const sizes: FormSizes = { ...FORM_SIZES_PT, ...(b !== undefined ? { dae: b, yo: b, dash: b, arrow: b } : {}), cham: ref };
  return { gongmun, sizes };
}

/**
 * 부호 칸 폭(em) — kordoc이 손대지 않는 부호 문단(표 칸의 「∙ … / ∙ …」 등)에 후처리가 주는 내어쓰기(postprocess.ts hangParagraphs).
 * kordoc 본문 부호 문단과 같은 셈(부호 폭 + 0.5em — ㅇ 15pt intent −2250 = 1.5em): 전각 부호 1.5em,
 * 반각 부호(NARROW_MARKS)는 1.2em(글꼴에 따라 반각·전각 어느 쪽이어도 부호 뒤 탭이 0보다 큰 폭을 갖게)
 */
export const MARK_CELL_EM = { wide: 1.5, narrow: 1.2 } as const;
/** 반각으로 그려질 수 있는 부호 */
export const NARROW_MARKS = "-–·∙•*";
