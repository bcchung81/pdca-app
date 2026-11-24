// 지표(평가구분) 작업대 문구 — 지표 초안 화면(app/(app)/evals/[unit]/page.tsx)이 카드 초안 작업대 부품(draft-*·report-card-*·block-shapes·shape-picker·framework-gallery·dom-hwpx-download)을
// 그대로 쓸 때 지표 갈래에서만 쓰는 글. 카드(주요사업·경영관리) 갈래 글은 각 부품에 그대로 둠(바이트 그대로 — 시험이 원문을 대조).
// 갈래 판정은 주체 열쇠 하나(lib/evals/subject.ts — 지표 = 「unit:<지표 id>」). 순수 모듈(클라이언트·서버 부품 모두 import).

import { subjectOf } from "../../lib/evals/subject.ts";

/** 주체 열쇠가 평가구분 지표인가(draft-workbench.tsx DraftSources의 isUnit과 같은 식) */
export const isUnitKey = (uid: unknown): boolean => subjectOf(uid)?.kind === "unit";

/** 지표 갈래 글(카드 갈래 글은 부르는 부품에 그대로) */
export const UNIT_WORDS = {
  /** 머리 앞뒤 단추(카드: 앞 과제·다음 과제) */
  prev: "앞 지표",
  next: "다음 지표",
  /** 앞뒤 단추 묶음 이름(카드: 같은 보고서의 다른 과제) */
  sibNav: "같은 평가구분의 다른 지표",
  /** 머리 「근거 자료」 단추 설명 — 지표는 전년 보고서 절을 쓰지 않음 */
  sourcesTitle: "근거 자료 — 평가 기준·이 지표 자료·평가구분 공통 자료 고르기",
  /** 더보기 메뉴 이름(카드: 과제별 초안 더보기) */
  menuAria: "지표 초안 더보기",
  /** 빈 대화 안내(카드 경영관리: 경영관리는 구성안에서 이 카드가 …) */
  emptyIntro: "구성안에서 이 지표의 평가내용·대주제·절을 먼저 정한 뒤 집필합니다.",
  /** 보기 전용 요청 칸 자리·빈 미리보기(카드: 이 과제를 맡은 부서나 성과관리팀이 …) */
  readOnly: "이 지표를 맡은 평가담당이 초안을 만듭니다.",
  previewEmpty: "이 지표를 맡은 평가담당이 만듭니다.",
  previewBroken: "이 지표를 맡은 평가담당이 다시 만들어야 합니다.",
  /** 근거 자료 창 머리(카드: 과제관리카드(원장)) */
  ledgerHead: "확정 매칭 과제 원장",
  /** 「다른 모양」·도식 목록의 근거가 있어야 쓰는 무리(카드: 이 과제만의 요소) */
  ownGroup: "이 지표만의 요소",
  /** 할 일 「올해 실적 없음」 줄의 링크(cardHref = 지표 과제 매칭 화면, 카드: 카드에서 실적 반영) */
  todoLink: "과제 매칭에서 고르기",
  /** 짜임 고르기 머리 안내(카드: … 이 과제 근거에 있는 것만 씁니다) */
  galleryNote: "갈래마다 하나씩 함께 고를 수 있습니다(예: 이야기 틀 + 구성 패턴). 짜임은 뼈대일 뿐입니다. 사실·숫자는 이 지표의 근거에 있는 것만 씁니다.",
  galleryNoteTitle: "고른 짜임은 뼈대일 뿐입니다. 사실·숫자는 이 지표의 근거에 있는 것만 쓰고, 근거가 없는 칸은 만들지 않습니다.",
  /** 화면 그대로 내려받기의 글꼴 확인(지표 초안에는 대상사업·과제 번호 딱지가 없음) */
  fontWarn: "한글 파일에는 원래 글꼴 이름을 적습니다. 이 글꼴이 없는 PC의 한글은 함초롬돋움으로 대신 그립니다. 함초롬돋움은 화면보다 넓어서 제목·표 머리의 줄바꿈이 화면과 다를 수 있습니다.",
} as const;

/** 앞뒤 단추 접근 이름(카드: 「앞 과제 {번호} {이름}」) */
export const unitSibName = (dir: "prev" | "next", taskNo: string, title: string) => `${dir === "prev" ? "앞" : "다음"} 지표 ${taskNo} ${title}`;

/** 더보기 단추 설명 — 지표 메뉴에 실제로 있는 항목 이름만(카드: 카드 보기·보고서에서 보기·HWPX 내려받기) */
export const unitMenuTitle = (labels: readonly string[]) => (labels.length ? `더보기 — ${labels.join("·")}` : "더보기");

/** 구성안 만들기 설명(range = 걸리는 시간 어림) */
export const unitOutlineHint = (range: string) => `초안을 쓰기 전에 글의 뼈대(이 지표의 평가내용·절과 절마다 쓸 내용 순서)를 만듭니다. 보고 고쳐 승인하면 그대로 초안을 씁니다(${range})`;

/** 요청 칸 「초안 근거」 줄과 그 설명 — 지표는 전년 절·주요사업 초안이 없음(count = 넣을 지표 파일 + 평가구분 공통 자료) */
export const unitSelectionLine = (count: number) => `확정 매칭 과제 원장 · 자료 ${count}건`;
export const unitSelectionTitle = (range: string) => `넣을 근거 — 확정 매칭 과제 원장은 늘 넣음 · 보내면 ${range}`;

/** 첨부 칩 설명(카드: 카드 전용 자료·보고서 추가자료) */
export const unitFileKind = (common: boolean) => (common ? "평가구분 공통 자료" : "지표 파일");
/** 뺀 자료 목록 단추(카드: 카드 자료 N ▾ / 자료 N ▾) */
export const unitExcludedLabel = (hasCommon: boolean) => (hasCommon ? "자료" : "지표 파일");

/**
 * 도구줄 「반영」 칩 — 지표 초안 근거 목록(spec.sources)의 eval(지표 파일·평가구분 공통 자료)·lens(평가 기준). 지표는 전년 보고서 절을 쓰지 않음
 * (카드: 반영: 첨부 N · 전년 절 N / 카드만, title 첨부·전년 보고서 절·평가 근거)
 */
export function unitUsedChip(sources: ReadonlyArray<{ kind: string; name: string }> | null | undefined): { text: string; title: string; any: boolean } {
  const files = (sources ?? []).filter((s) => s.kind === "eval");
  const lens = (sources ?? []).filter((s) => s.kind === "lens");
  return {
    text: `반영: ${files.length ? `자료 ${files.length}` : "과제 원장만"}`,
    title: [files.length ? `자료: ${files.map((s) => s.name).join(", ")}` : "자료 파일 없이 확정 매칭 과제 원장으로 만든 초안", lens.length ? `평가 근거:\n${lens.map((s) => s.name).join("\n")}` : ""].filter(Boolean).join("\n"),
    any: files.length > 0,
  };
}
