// 경평 초안 경고 등급(순수, 2026-10-17 품질 향상 A — 경고 홍수 줄이기).
// 초안 경고(card_report_drafts.warnings)는 앞머리 「문장:」「판면:」… 또는 글 패턴으로 종류를 알 수 있고, 이 모듈은 글을 바꾸지 않고 등급만 매긴다
// (저장된 경고·프롬프트·판 해시와 호환). 운영 측정(43장 평균 4.3건)에서 문장·칸 채우기·추진성과 표현 같은 참고성 신호가 사실 문제를 묻어 버려 둘로 가름.
//  - block(막힘): 제출 전에 사람이 꼭 봐야 하는 사실·판면 문제 — 근거에 없는 숫자·전년 인용·올해 실적 누락·실적 칸의 계획 표현·판면/분량 넘침·카드 밖 부분 넘침·빠진 근거/절
//  - info(참고): 문장·칸 채우기·추진성과 표현·그림·짜임 다양성 등 다듬기 신호. 모르는 앞머리도 info
// 앞머리 표 WARNING_HEADS는 경고를 만드는 코드(lib/reports/*.ts·draft-write.ts·화면의 다시 세기 draft-recount.ts)의 앞머리와 같아야 하며 warning-levels.test.ts가 코드를 읽어 대조한다.

export type WarningLevel = "block" | "info";

/** 앞머리(「…:」 앞 글) → 기본 등급. 같은 앞머리에서 글에 따라 갈리는 것은 WARNING_RULES가 먼저 정함 */
export const WARNING_HEADS: Readonly<Record<string, WarningLevel>> = {
  // ── block: 사실·판면
  "올해 실적": "block", // 수치 띠·추진성과에 올해 실적이 없음(자리표시 개수 초과만 info — 규칙)
  "전년 인용": "block", // 2025 보고서 글에서만 찾은 인용을 올해 블록에 씀
  판면: "block", // 어림 높이가 판면 밖(넘침 block, 빔 info — 규칙)
  분량: "block", // 경영관리 배정 쪽수 ±25%(많음 block, 적음 info — 규칙)
  첨부: "block", // AI가 읽지 못한 첨부를 빼고 씀(근거 빠짐)
  "빈 칸": "block", // 표·수치 띠의 값 칸이 비어 있음
  "실적 칸": "block", // 추진성과·추진실적 칸에 계획 표현(예정·할 계획)이나 아직 안 온 시점(lib/reports/result-plan.ts, 2026-10-17 F1)
  "제목 폭": "block", // 소항목 제목이 한 줄(판면 폭 170mm)을 넘음 — 2025 소항목 제목은 모두 한 줄, 자동 고치기 사유(lib/reports/title-checks.ts, 2026-10-28)
  "값 충돌": "block", // 경영관리: 구성안이 근거에서 찾은 같은 항목의 다른 값 중 쓰지 않을 값이 초안 블록에 남음 — 사실 어긋남(lib/reports/mg-consistency.ts conflictWarnings, 2026-10-30)
  "로드맵 계획": "block", // 로드맵 표(table:roadmap)의 계획 열 수치가 추진성과·결과 줄에 실적처럼 다시 나옴(lib/reports/branch-checks.ts roadmapPlanWarning, 2026-11-09 P2 C3)
  "비율 차": "block", // 「A%에서 B%로 C% 증가」처럼 두 비율의 차를 %로 씀 — %p여야 함(lib/reports/writing-checks.ts percentPointWarning, 2026-11-09 P6 C6)
  "규정 분량 초과(어림)": "block", // 평가구분 지표: 쪽 근거가 「규정」인 평가내용의 어림 높이가 규정 쪽을 넘음 — 표시만, 저장은 막지 않음(lib/evals/engine.ts evItemVolumeWarnings, 2026-11-23)
  "구성안 분량": "block", // 평가구분 구성안: 평가내용의 구성안 보통 모양 어림이 배정 쪽을 넘음(덜 블록이 없거나 사람 편집) — 집필 뒤 더 넘침(lib/evals/engine.ts evPlanVolumeWarnings, 2026-11-25)
  "표 칸": "block", // 평가구분 지표: 수치 표 칸 글이 상한(행 머리 80·값 120자)을 넘어 앱이 잘랐음 — 글이 끊겨 보임(lib/reports/blocks.ts cleanBlocks unit, 2026-11-25 C2)
  "없는 숫자 확인 불가": "block", // 저장된 초안의 없는 숫자를 다시 세지 못함(초안 모양이 깨짐·근거 읽기·다시 세기 실패) — 저장값을 믿지 않음(lib/reports/draft-recount.ts, 2026-11-17 3차)
  "그림 판독 수치": "block", // 초안 숫자가 근거에는 없고 확인 전 그림 판독 구간에만 있음 — 원본 그림과 대조해 맞음·고침(lib/reports/section.ts imagePendingWarning, 2026-12-07 그림 판독). 확정은 막지 않음
  // ── info: 문장·표현·짜임
  문장: "info",
  문체: "info",
  "칸 채우기": "info",
  추진성과: "info", // 추진성과가 블록 수치를 되풀이
  "추진성과 보강": "info", // 집필이 비운 추진성과를 원장 성과 줄로 채움(lib/reports/mg-close.ts, 2026-10-29)
  "분량 보강": "info", // 경영관리 집필 뒤 분량 채움 보강이 다시 쓴 블록·채운 mm(lib/reports/mg-fill.ts, 2026-10-29) — 보탠 글 확인 신호
  "분량 맞추기": "info", // 평가구분 구성안: 평가내용별 예산(배정 ÷ 집필 늘어남·쪽당 블록 수)을 넘어 앱이 덜어 낸 블록(lib/evals/engine.ts evPlanTrim, 2026-11-25)
  "분량 보강 실패": "info", // 보강하지 못해 1차 글을 유지한 블록과 까닭(근거 밖 숫자·모양 바뀜·시간·호출 한도) — 1차 초안의 경고는 따로 남음
  "성과 배정": "info", // 경영관리 구성안: 두 절 추진성과가 같은 성과 재료 · 수치 없이 닫은 절이 있는데 수치 성과 재료가 남음(lib/reports/mg-outline.ts mgOutcomeIssues, 2026-10-29)
  "데이터 블록": "info", // 경영관리 구성안: 수치 묶음 재료(같은 단위 값 3개 이상)를 맡은 절에 수치 표·막대 표가 없음(lib/reports/mg-outline.ts mgBundleIssues, 2026-10-29 S2)
  PDCA: "info", // 경영관리 구성안: 카드에 재료가 있는 PDCA 단계(P·D·C)를 맡은 블록이 카드 전체에 없음 — stage가 적힌 구성안만(lib/reports/mg-pdca.ts pdcaIssues, 2026-10-30)
  "추진성과 막대": "info",
  "추진성과 강조 띠": "info",
  그림: "info",
  "그림 자리": "info",
  도식: "info",
  짜임: "info",
  절: "info", // 경영관리 절을 성과로 닫지 않음
  구성안: "info", // 승인한 짜임과 다름(절이 빠진 경우만 block — 규칙)
  "근거 약함": "info", // 신호일 뿐 판정이 아님
  "자동 고치기": "info", // 실패·시간 부족 — 남은 문제는 각자 경고로 따로 나옴
  갈래: "info",
  "갈래 칩": "info",
  막대: "info", // 블록 정리에서 뺀 막대 · 글 블록 없이 막대만 있는 사다리 행(lib/reports/mg-close.ts, 2026-10-29)
  "수치 띠": "info", // 블록 정리에서 뺀 수치 띠
  "글 한도": "info",
  "칸 수": "info",
  모양: "info",
  재료: "info",
  "재료 없는 블록": "info",
  겹침: "info",
  평가내용: "info",
  "최소 짜임 표": "info", // 평가구분 1쪽 이하 지표(최소 짜임): 표가 2열을 넘거나 칸 글이 한 줄 폭을 넘음 — 넘침 자체는 「분량」·「규정 분량 초과(어림)」가 막힘으로 알림(lib/evals/engine.ts evMinTableWarnings, 2026-11-24)
  대주제: "info", // 평가구분 지표: 구성안·초안의 대주제가 지표 설정의 대주제보다 많거나 빠짐(lib/reports/mg-outline.ts mgThemeIssues, 2026-11-24)
  구성: "info", // 구성안 정리가 블록·절을 뺌
  "목적 없는 블록": "info",
  "목소리–해법": "info",
  "번호 일치": "info", // ⑰ 개요 칸 번호·키워드 ↔ 뒤 갈래 행, ④ 말풍선 ↔ 해법 행, ① 단계 이름 ↔ 세부 실적 이름(lib/reports/branch-checks.ts numberLinkWarnings, 2026-11-09 P2 C1)
  "갈래 수": "info", // ⑱ 원인 칸 수·조치 표 행 수·추진성과 갈래 수가 다름(lib/reports/branch-checks.ts branchCountWarning, 2026-11-09 P2 C2)
  "제목 수치": "info", // 소항목·블록 제목의 수치가 본문·추진성과에 한 번도 안 나옴(lib/reports/writing-checks.ts titleFigureWarning, 2026-11-09 P6 C4)
  "제목 수치 시점": "info", // 평가구분 지표: 대주제·절·블록 제목의 숫자가 전년 자료에만 있는데 시점 표기가 없음(lib/evals/engine.ts evTitleTimingWarnings, 2026-11-24)
  "비교 기준": "info", // 수치는 있는데 비교 기준(전년·기존·목표·대비·→ 등)이 없는 추진성과 줄이 둘 이상(lib/reports/writing-checks.ts compareBaseWarning, 2026-11-09 P6 C5)
  "과장 낱말": "info", // 최초·최고·역대·유일·근절·제로·무재해·전무가 근거 글에 없음(lib/reports/writing-checks.ts hypeWordWarning, 2026-11-09 P6 C7)
  "AI 기준선": "info", // AI 성과 줄(AX 전환형이면 수치 있는 추진성과 줄 전부)에 기준선이 없음(lib/reports/writing-checks.ts aiBaselineWarning, 2026-11-09 P6 C8)
  "성과 축": "info",
  틀: "info",
  "표기 없는 상자": "info", // 상자형 도식에 라벨·제목·칸 머리·칩이 하나도 없음(맨 상자 — lib/reports/title-checks.ts bareBoxWarnings, 2026-10-28)
  "글 모양": "info", // 괄호 짝·쪼개진 문장·날짜만 있는 조각 불릿(lib/reports/text-shape.ts, 2026-10-28)
  "블록 제목": "info", // 블록 제목 화살표 양쪽에 같은 대상이 없음(「사후 확인 → AI 사전예방 전환」 — lib/reports/title-checks.ts, 2026-10-28)
  "반복 수치": "info", // 같은 수치를 서로 다른 블록 3개 이상(경영관리는 절 2개 이상)에 되풀이(lib/reports/repeat-figures.ts, 2026-10-27)
  "반복 문장": "info", // 서로 다른 블록에 거의 같은 문장(textSimilarity ≥ 0.8 — lib/reports/repeat-figures.ts sentenceRepeatWarning, 2026-10-29)
  "계획→실적": "info", // 실적 칸 줄이 카드 계획 줄과 많이 겹치고 실행 근거와는 적게 겹침(lib/reports/result-plan.ts planAsResult, 2026-10-27)
  "재료 바뀜": "info", // 평가구분 지표: 집필 뒤 자료 파일·매칭 원장·쪽수·지침이 바뀜(lib/evals/changed.ts, 2026-11-23)
  매칭: "info", // 평가구분 지표: 확정한 매칭 과제의 원장을 읽지 못해 빼고 씀(app/(app)/evals/prepare-unit.ts, 2026-11-23)
  판형: "info", // 평가구분 지표: 평가구분 판형 값을 읽지 못해 화면 판면 기준으로 어림(app/(app)/evals/prepare-unit.ts, 2026-11-23)
  "계획 수치 완료형": "info", // 평가구분 계획 평가 지표: 목표 근거(계획 파일)에만 있는 숫자를 완료형 문장에 씀(lib/evals/plan-check.ts planDoneWarnings, 2026-11-23)
  "다른 사업의 숫자": "info", // 평가구분 사업 방식 지표: 절의 숫자가 그 평가내용 묶음 재료에는 없고 다른 평가내용 묶음에만 있음(lib/evals/plan-check.ts otherItemNumberWarnings, 2026-11-23)
  "제목 완료형": "info", // 경영관리: 절 제목은 완료 끝말(확정·정착·상승 등)인데 같은 절의 계획 줄(예정·아직 안 온 시점)이 같은 대상을 말함(lib/reports/mg-consistency.ts titleDoneWarning, 2026-10-30)
  계량지표: "info", // 카드 계량지표 이름이 초안에 없음 — 주요사업만(lib/reports/kpi-cover.ts, 2026-10-27)
  // 블록 정리가 근거 없는 인용·사례·정의를 뺀 줄의 머리(블록 종류 또는 종류(라벨))
  quotes: "info",
  voices: "info",
  case: "info",
  define: "info",
};

/** 앞머리로 못 가리는 글·앞머리 예외(위에서부터 먼저 맞는 것). 글은 바꾸지 않고 등급만 정함 */
export const WARNING_RULES: ReadonlyArray<{ test: RegExp; level: WarningLevel }> = [
  { test: /^올해 실적: 자리표시가 \d+개/, level: "info" },
  // 평가구분 성과 대주제 절 수치 띠의 전년 칸 과반(actuals.ts yearIssues unit·outcomeAt, 2026-12-11 EB#2) — 할 일은 같은 「올해 실적」이라 참고
  { test: /^올해 실적: 성과 수치 띠 칸 중 \d+개가 전년 이전 값/, level: "info" },
  // 평가구분 구성안 모자람(evPlanVolumeWarnings 「…의 NN%입니다」, 2026-12-11 FX R1 — 지표 작성 지침이 블록 수를 정하면 모자랄 수 있어 참고). 넘침은 막힘 그대로
  { test: /^구성안 분량: .*의 \d+%입니다/, level: "info" },
  { test: /^판면: .*빕니다/, level: "info" },
  { test: /^판면: .*넘칩니다/, level: "block" },
  { test: /^분량: .*대비 \+\d+%/, level: "block" },
  { test: /^분량: /, level: "info" },
  { test: /^재료: 평가내용 \d+에 재료.*절이 없습니다/, level: "block" }, // 평가구분 구성안: 재료 있는 평가내용에 절이 없음(lib/evals/materials.ts evEmptyItemWarnings, 2026-11-25)
  { test: /^구성안: 승인한 절 \d+개 중 \d+개/, level: "block" },
  // 앞머리 없는 글
  { test: /에 없는 숫자 \d+개/, level: "block" }, // 「카드·근거 자료에 없는 숫자 N개」(초안)·「근거에 없는 숫자 N개」
  { test: /^추진성과 상자가 비었습니다/, level: "block" },
  { test: /^사람이 고친 블록 \d+개/, level: "info" },
  { test: /^도식 블록이 2개보다 적습니다/, level: "info" },
  // 사업 조판 검사 레일의 조판 알림(lib/reports/business-layout.ts)
  { test: /^카드 밖 부분 \d+쪽 넘침/, level: "block" },
  { test: /^카드 밖 부분을 불러오지 못해/, level: "block" },
  { test: /^지표 전체 [\d.]+쪽이 작성분량 .*많음/, level: "block" },
  { test: /^지표 전체 [\d.]+쪽이 작성분량 .*적음/, level: "info" },
  { test: /^비어 있는 칸 \d+개/, level: "info" },
  { test: /^\d+쪽이 \d+%만 참/, level: "info" },
];

/** 경고 앞머리(「머리: 본문」의 머리, 없으면 빈 글) — 머리 글은 콜론 앞 24자 이내, 줄바꿈·숫자 시작 제외 */
export function warningHead(text: string): string {
  const m = /^([^:：\n]{1,24})[:：]\s/.exec(text.trim());
  return m ? m[1].trim() : "";
}

/** 블록 정리 줄의 머리 `kind(라벨)` → `kind` */
const headKey = (head: string) => head.replace(/\(.*\)$/, "");

/** 경고 글 → 등급. 규칙 → 앞머리 표 → (모르면) info */
export function warningLevel(text: string): WarningLevel {
  const t = text.trim();
  for (const r of WARNING_RULES) if (r.test.test(t)) return r.level;
  const head = warningHead(t);
  return WARNING_HEADS[head] ?? WARNING_HEADS[headKey(head)] ?? "info";
}

export interface GradedWarning {
  text: string;
  level: WarningLevel;
}

/** 등급 매기고 정렬: block 먼저, 같은 등급 안은 원래 순서(안정 정렬) */
export function gradeWarnings(list: readonly string[]): GradedWarning[] {
  const graded = list.map((text) => ({ text, level: warningLevel(text) }));
  return [...graded.filter((w) => w.level === "block"), ...graded.filter((w) => w.level === "info")];
}

/** 기본으로 보이는 경고 수(막힘 + 참고 합쳐) — 막힘이 이 수를 넘으면 막힘만 보임 */
export const WARNING_SHOWN_MAX = 3;

export interface WarningView {
  /** 기본으로 보이는 경고(막힘 전부 + 참고는 합쳐 WARNING_SHOWN_MAX개까지) */
  shown: GradedWarning[];
  /** 「참고 N개 더 보기」로 접히는 경고(모두 참고) */
  folded: GradedWarning[];
  blockCount: number;
  infoCount: number;
}

/** 경고 목록 → 기본 표시(막힘 전부 + 참고는 WARNING_SHOWN_MAX에서 막힘 수를 뺀 만큼)와 접힌 참고 */
export function warningView(list: readonly string[]): WarningView {
  const graded = gradeWarnings(list);
  const blocks = graded.filter((w) => w.level === "block");
  const infos = graded.filter((w) => w.level === "info");
  const room = Math.max(0, WARNING_SHOWN_MAX - blocks.length);
  return { shown: [...blocks, ...infos.slice(0, room)], folded: infos.slice(room), blockCount: blocks.length, infoCount: infos.length };
}
