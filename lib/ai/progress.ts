// AI 요청을 기다리는 동안의 진행 줄(components/workspace/ai-progress.tsx)의 글과 셈(순수) — 과제원장 「AI 작성지원」·경평 초안 「AI 초안」이 함께 씀.
// 서버가 단계를 알려 주지 않으므로 단계·진행률은 지어내지 않습니다: 경과 시간과 「보통 걸리는 시간」만 보이고, 넘기면 「조금 더 걸리고 있습니다」.
// 예외는 서버가 실제로 남기는 단계 둘(API 스트림 「답을 쓰는 중」 writingProgress, 경평 집필 「1차 초안 저장됨」 firstSavedProgress — lib/ai/request-phase.ts)뿐입니다.
// 「넣은 근거」는 서버 액션이 실제로 넣는 자료만 적습니다 — 과제원장은 app/(app)/cards/actions.ts(runCardChat의 loadCardBundle — 규칙 범위 전부, runCardAssist는 요청 종류별 범위
// lib/knowledge/mode-profile.ts writerScope + 최종 점검표, 선별 방식이 적용되는 요청은 getCardSelectPreview가 미리 알려 준 고른 수로 「공통 규칙 문서 + 고른 자료 + 제목 목록」),
// 경평 초안은 app/(app)/reports/cards/draft-prepare.ts(prepareDraft — 고른 근거, 구성안대로 집필·자료 반영 고치기는 구성안에 저장된 근거 ∪ 지금 고른 첨부(lib/reports/draft-sources.ts mergeSources),
// 선별 방식이면 getReportSelectPreview가 알려 준 고른 수). 자료 범위가 바뀌면 여기도 함께 고칩니다.
import type { JobKind } from "./jobs.ts";
import { MG_FILL } from "../reports/mg-fill-limits.ts";
import { CHAT_LIMITS } from "./chat.ts";
import { WRITER_MODES, type WriterMode } from "./writer.ts";
import { DROP_LABEL, SOURCE_GROUPS, SOURCE_GROUP_IDS, type SourceGroup, type WriterScope, groupOf, writerScope } from "../knowledge/mode-profile.ts";
import { DEFAULT_TRACK, type SelectRules, TRACK_SPECS, type TrackId, type TrackSpec } from "../tracks/index.ts";
import type { SelectMiss, SelectNote } from "../knowledge/select.ts";

/** 근거 하나(짧은 이름) + 펼쳤을 때 설명 */
export interface ProgressSource {
  label: string;
  detail: string;
}

/** 보통 걸리는 시간(초) */
export interface ProgressExpect {
  min: number;
  max: number;
}

export interface ProgressSpec {
  /** 「개선 제안 쓰는 중」 */
  title: string;
  expect: ProgressExpect;
  sources: ProgressSource[];
}

/** 경과 시간 m:ss */
export function fmtElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const secLabel = (s: number) => (s % 60 === 0 ? `${s / 60}분` : s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`);

/** 「보통 30초~2분」 · 「보통 1~3분」(둘 다 분이면 앞의 「분」을 뺌) */
export function expectLabel(e: ProgressExpect): string {
  if (e.min % 60 === 0 && e.max % 60 === 0) return `보통 ${e.min / 60}~${e.max / 60}분`;
  return `보통 ${secLabel(e.min)}~${secLabel(e.max)}`;
}

/** 보통 걸리는 시간을 넘겼는지 */
export const overdue = (sec: number, e: ProgressExpect) => sec > e.max;

// ---------------------------------------------------------------------------
// 과제원장 「AI 작성지원」

/** 요청 종류·질문 모두 「보통 30초~2분」(예전 표시 그대로) */
export const ASSIST_EXPECT: ProgressExpect = { min: 30, max: 120 };
/** 월간 점검 AI 초안 한 건 — 2026-11-25 effort high 실측 출력 2.2만~3.3만 토큰(로컬 CLI 153~217초, 예전 xhigh 5~7분) */
export const INSPECT_EXPECT: ProgressExpect = { min: 120, max: 240 };
/** 보완 점검(미흡 행마다 답) — 실측 CLI 4행 117초 · 20행 248초 */
export const FOLLOWUP_EXPECT: ProgressExpect = { min: 60, max: 240 };

/**
 * 카드 AI 작성지원 한 요청의 진행 줄.
 * files = 이 요청에 고른 카드 전용 자료 이름, history = 이 요청 전에 받은 답 수(질문만 — 서버는 최근 CHAT_LIMITS.turns 글, 곧 그 절반 차례까지 받음)
 */
/** 규칙 범위(lib/knowledge/bundle.ts) 전부를 가리키는 공통 문구 — 질문·경평 초안은 늘 이것, 작성지원은 뺀 갈래가 없을 때만(writerKnowledgeDetail). AI 가점 실사는 관련 카드에만(lib/knowledge/bonus-scope.ts, 2026-11-21) */
const KNOWLEDGE_SCOPE_DETAIL = "규칙 범위 전부 — 기관 공통(관리계획 서술·점검표·편람·중장기·기관장 지표·AX·붙임2 B+·B0) · 공통지표·사업 미지정 실사(AI 가점 실사는 AI활용 칸·과제 연결·경영관리 지표 13 과제만) · 이 사업의 지적·실사·Pool·편람·2025 보고서 절 (이 과제와 글이 닮은 순 앞 30건은 목록으로 함께 알림)";

/**
 * 선별 방식이 실제로 적용된 요청의 공통 지식(lib/knowledge/select.ts applySelection) — picked = 이 과제에 고른 사례류 원문 수(과제 연결 포함).
 * rules = 그 트랙의 기준류 넣는 법(TrackSpec.selectRules): digest = 공통 규칙 문서(주요사업), raw = 기준 자료 원문 그대로(경영관리 — 규칙 문서 없음, ③ 지적·전년 보고서는 늘 고름).
 * rulesKept = 요청에 기준 자료가 남는지(작성지원 요청 종류 범위가 점검표가 대신하는 자료를 빼면 false — raw는 그때 기준 자료를 적지 않음),
 * indicators = digest에서 원문 그대로 두는 지표 기준 문구(작성지원만 — rawIndicators, 질문·경평 초안은 빈 글)
 */
const selectedScopeDetail = (picked: number, rules: SelectRules = "digest", rulesKept = true, indicators = "") =>
  rules === "digest"
    ? `선별 방식 — 공통 규칙 문서(트랙 공통·이 사업의 조항·기준을 정리한 글) + ${indicators}이 과제에 고른 자료 ${picked}건(지적·실사·2025 보고서 절·사례 원문, 과제 연결 포함) + 나머지 지적·실사·보고서 절·사례는 제목 목록 · 그 밖의 범위(실적 근거 등)는 원문 그대로`
    : `선별 방식 — ${rulesKept ? "기준 자료(편람·관리계획 서술·자가진단 체크리스트)는 원문 그대로 + " : ""}이 과제에 고른 자료 ${picked}건(이 지표의 지적·2025 보고서 장과 고른 실사 원문, 과제 연결 포함) + 나머지 실사는 제목 목록 · 그 밖의 범위(핵심공통항목 등)는 원문 그대로`;

/** 경평 초안 진행 줄 미리보기(서버 getReportSelectPreview): selected = 선별 방식이 적용되면 고른 원문 수(null이면 통째로 넣기), note = 닮은 순으로 채운 수·통째로 넣은 사유 */
export interface ReportSelectPreview {
  selected: number | null;
  note?: SelectNote;
}

/** 선별 방식이 켜졌는데 통째로 넣은 사유(서버 lib/ai/context.ts loadCardBundle — KnowledgeBundle.selectMiss) → 글 */
export const SELECT_MISS_LABEL: Record<SelectMiss, string> = {
  "digest-missing": "공통 규칙 문서 없음",
  "digest-stale": "공통 규칙 문서가 지금 원문과 다름(낡음)",
  "few-keys": "이 과제에 고른 자료가 기준 건수 미만이고 닮은 순으로도 못 채움",
  "digest-gap": "공통 규칙 문서가 이 사업 기준 자료를 다 대신하지 못함",
};

/** 공통 지식 설명 끝에 붙이는 선별 표시(lib/knowledge/select.ts selectNoteOf — 서버가 묶음에서 읽은 그대로). 없으면 빈 글(예전 문구 그대로) */
export function selectNoteText(note: SelectNote | undefined): string {
  if (!note) return "";
  if ("filled" in note && note.filled === 0) return " · 이 과제에 고른 자료가 적어 과제 연결을 더해 기준 건수를 채움";
  return "filled" in note
    ? ` · 고른 자료 중 ${note.filled}건은 이 과제에 고른 자료가 적어 과제 연결 다음에 이 과제와 글이 닮은 순으로 채운 것`
    : ` · 선별 방식이 켜져 있지만 이 과제는 공통 지식을 통째로 넣음 — ${SELECT_MISS_LABEL[note.miss]}`;
}

/**
 * 작성지원 선별 방식(digest)에서 규칙 문서로 바꾸지 않고 원문 그대로 두는 지표 기준(lib/knowledge/mode-profile.ts RAW_INDICATOR_RULES) — 이 요청 종류 범위에 드는 것만
 * (점검표가 대신하는 자료를 빼면 편람도 빠짐). 없으면 빈 글
 */
function rawIndicators(scope: WriterScope): string {
  const items = [scope.groups.includes("strategy") ? "Pool·중장기·기관장 지표" : "", scope.groups.includes("replaced") ? "이 사업 편람 지표" : ""].filter(Boolean);
  return items.length ? `지표 기준(${items.join("·")})은 원문 그대로 + ` : "";
}

/**
 * 이 카드에 대한 외부 컨설팅 의견(서버 getCardConsultTitles — 그 카드 요청에 실제로 넣는 조각의 제목, lib/ai/context.ts loadCardConsult와 같은 조회). 없으면 줄 없음.
 * 경영관리 카드에만 있음(2026-11-20 — 이 카드 것만, 공통 지식 화면에는 부서 담당자에게 안 보임)
 */
function consultSources(titles: string[] | undefined): ProgressSource[] {
  return titles?.length ? [{ label: `컨설팅 의견 ${titles.length}건`, detail: `${titles.join(" · ")} — 외부 컨설팅이 이 카드에 남긴 보완 의견(이 카드 것만). 빈 곳을 짚는 점검 관점으로만 씀(사실·숫자 근거 아님)` }] : [];
}

/**
 * 작성지원 요청 종류의 공통 지식(서버 runCardAssist — lib/knowledge/mode-profile.ts writerScope와 같은 표). 뺀 갈래가 없으면 질문과 같은 문구,
 * 점검표 규칙 밖으로도 갈래를 정한 범위(실적 반영)는 넣는 갈래만, 나머지는 규칙 범위에서 뺀 자료를 적음. 선별 방식이면 고르기 전에 뺀 자료 —
 * 공통 규칙 문서를 쓰는 트랙(selectRules digest)만 「공통 규칙 문서는 그대로」
 */
function writerKnowledgeDetail(mode: WriterMode, inspection: boolean, track: TrackSpec, selected?: number): string {
  const scope = writerScope(mode, inspection, track);
  const out = SOURCE_GROUP_IDS.filter((g) => !scope.groups.includes(g));
  const drops = scope.dropUnits.filter((u) => scope.groups.includes(groupOf(u)));
  const rules = track.selectRules;
  const rulesKept = scope.groups.includes("replaced");
  const indicators = rawIndicators(scope);
  if (!out.length && !drops.length) return selected === undefined ? KNOWLEDGE_SCOPE_DETAIL : selectedScopeDetail(selected, rules, true, indicators);
  const group = (g: SourceGroup) => `${SOURCE_GROUPS[g].name}(${SOURCE_GROUPS[g].items})`;
  const tail = rules === "digest" ? "(공통 규칙 문서는 그대로)" : rulesKept ? "(기준 자료는 원문 그대로)" : "";
  const picked = (n: number) => selectedScopeDetail(n, rules, rulesKept, indicators);
  if (out.some((g) => g !== "replaced")) {
    // 점검표가 없는 실적 반영은 자가진단 체크리스트를 더 넣음(점검 대비 귀띔의 기준 — extraUnits)
    const extra = scope.extraUnits.length ? ` · 자가진단 체크리스트(점검 대비 귀띔용 — 최근 점검표가 없어서)` : "";
    const only = `요청 종류 범위 — ${scope.groups.map(group).join(" · ")}${extra}만`;
    if (!scope.select) return `${only} 원문 그대로(선별 방식 안 씀)`;
    return selected === undefined ? `${only} 원문 그대로` : `${picked(selected)} · ${only}${tail}`;
  }
  const dropped = [...out.map((g) => `${group(g)}${g === "replaced" ? ` — 최종 점검표가 대신함` : ""}`), ...drops.map((u) => DROP_LABEL[u] ?? u)].join(" · ");
  return selected === undefined
    ? `규칙 범위에서 이 요청 종류가 쓰지 않는 자료를 뺀 나머지 — 뺀 자료: ${dropped} · 규칙 범위: ${KNOWLEDGE_SCOPE_DETAIL.replace(/^규칙 범위 전부 — /, "")}`
    : `${picked(selected)} · 고르기 전에 뺀 자료: ${dropped}${tail}`;
}

/**
 * selected = 이 요청에 선별 방식이 실제로 적용될 때 고른 원문 수(서버 getCardSelectPreview — 없으면 통째로 넣기), consult = 이 카드 외부 컨설팅 의견 제목(consultSources),
 * inspection = 최종 점검표가 있음(서버 getCardSelectPreview — 작성지원 자료 범위와 「최근 점검표」 줄, 보완 점검은 늘 있음), track = 카드의 트랙(같은 미리보기 — 실적 반영 범위와
 * 선별 방식의 기준류 넣는 법 TrackSpec.selectRules가 트랙마다 다름, 없으면 기본 트랙). 경평 초안 진행 줄은 경영관리가 선별 대상이 아니라 digest 문구 그대로
 */
export function assistProgress(mode: WriterMode | "chat", o: { files: string[]; history?: number; selected?: number; selectNote?: SelectNote; consult?: string[]; inspection?: boolean; track?: TrackId }): ProgressSpec {
  const sources: ProgressSource[] = [{ label: "카드", detail: "편집기에 지금 보이는 카드(부서 담당자는 이달 작성본)" }];
  if (o.files.length) sources.push({ label: `첨부 ${o.files.length}건`, detail: o.files.join(" · ") });
  const inspection = mode === "followup" || Boolean(o.inspection);
  const track = o.track ? TRACK_SPECS[o.track] : DEFAULT_TRACK;
  const scope = mode === "chat" ? null : writerScope(mode, inspection, track);
  sources.push({ label: "공통 지식", detail: `${mode === "chat" ? (o.selected === undefined ? KNOWLEDGE_SCOPE_DETAIL : selectedScopeDetail(o.selected, track.selectRules)) : writerKnowledgeDetail(mode, inspection, track, o.selected)}${selectNoteText(o.selectNote)}` });
  if (!scope || scope.groups.includes("consult")) sources.push(...consultSources(o.consult));
  if (mode === "followup") sources.push({ label: "최종 점검표", detail: "부서에 보낸·확인한 점검 중 점검월이 가장 늦은 1건의 미흡 항목(없으면 AI 없이 안내)" });
  else if (scope?.inspection) sources.push({ label: "최종 점검표", detail: "부서에 보낸·확인한 점검 중 점검월이 가장 늦은 1건의 요약(총평·미흡 항목 보완방안·★사례제안) — 판정·문장은 바꾸지 않고 씀" });
  if (mode === "chat") {
    const turns = Math.min(o.history ?? 0, CHAT_LIMITS.turns / 2);
    sources.push({ label: "최종 점검표", detail: "부서에 보낸·확인한 점검 중 점검월이 가장 늦은 1건(없으면 없음)" });
    if (turns > 0) sources.push({ label: `앞 대화 ${turns}차례`, detail: `이 탭의 앞 요청·답 — 최근 ${CHAT_LIMITS.turns / 2}차례·${(CHAT_LIMITS.history / 10_000).toLocaleString("ko-KR")}만 자까지` });
    return { title: "질문에 답하는 중", expect: ASSIST_EXPECT, sources };
  }
  return { title: `${WRITER_MODES[mode].short} 쓰는 중`, expect: mode === "followup" ? FOLLOWUP_EXPECT : ASSIST_EXPECT, sources };
}

// ---------------------------------------------------------------------------
// 경평 초안 「AI 초안」

/**
 * outline = 구성안 만들기 · story = 고른 짜임(틀·구성 패턴·예시 절)으로 구성안 다시 짜기 · again = 메모 반영해 구성안 다시 만들기
 * plan = 구성안대로 집필(승인하고 집필) · revise = 자료 반영 고치기(초안이 있을 때 — 같은 구성안대로 새 자료·요청을 더해 다시 씀, 2026-10-29) ·
 * draft = 구성안 없이 바로 만들기 · alts = 다른 짜임 여러 안(구성안 N번을 동시에 — 저장 안 함, 2026-10-12) ·
 * fill = 분량 보강 다시(저장된 경영관리·평가구분 지표 초안에 분량 채움 보강만 한 번 더 — 2026-12-07)
 */
export type DraftRunKind = "outline" | "story" | "again" | "plan" | "revise" | "draft" | "alts" | "fill";

/** 구성안을 만드는 요청(끝나면 구성안 머리로 옮김) */
export const OUTLINE_RUNS = new Set<DraftRunKind>(["outline", "story", "again"]);

// 보통 걸리는 시간(2026-10-10 로컬 CLI 실측, 경평 effort high — B4 사용자 결정 뒤): 주요사업 구성안 69~175초(같은 9장 라운드 Z), 구성안대로 집필(고치기 포함) 45~121초,
// 바로 만들기 196초(1차 102 + 고치기 57 + 판면만 한 번 더 38), 경영관리 구성안 108·150초·집필 89·99초. 예전 xhigh 때는 구성안 226~535초·바로 만들기 632~787초였음
const DRAFT_EXPECT: Record<DraftRunKind, ProgressExpect> = {
  outline: { min: 60, max: 240 },
  story: { min: 60, max: 240 },
  again: { min: 60, max: 240 },
  plan: { min: 60, max: 180 },
  // 자료 반영 고치기 = 구성안대로 집필과 같은 호출(요청 글에 새 자료 이름·담당자 요청만 더함)
  revise: { min: 60, max: 180 },
  draft: { min: 120, max: 300 },
  // 여러 안은 동시에 불러 가장 늦은 안을 기다림 — 구성안 한 번의 범위 위쪽을 조금 넓힘(실측 전 어림)
  alts: { min: 60, max: 300 },
  // 분량 보강 다시: 보탤 것이 없으면 AI 없이 곧 끝나고, 있으면 보강 전체 상한(MG_FILL.maxSec — Vercel은 fixDeadlineMs 690초가 먼저)까지 블록을 하나씩
  fill: { min: 30, max: MG_FILL.maxSec },
};
// 경영관리 집필·자료 반영 고치기는 집필 한 번(89·99초) 뒤 분량 채움 보강(2026-10-29 — lib/reports/mg-fill.ts)이 보강할 수 있는 블록 전부를 하나씩, 모자라면 2회차까지 다시 씀.
// 위쪽 = 집필 180초 + 보강 전체 상한 MG_FILL.maxSec(실측 블록 호출 16~44초·평균 약 27초 × 두 라운드 블록 약 20개 — mg-fill-limits.ts). 보강 사유가 없으면 집필 한 번으로 끝나 아래쪽은 그대로
const MG_FILL_SEC = MG_FILL.maxSec;
const DRAFT_EXPECT_MG: Partial<Record<DraftRunKind, ProgressExpect>> = {
  outline: { min: 60, max: 240 },
  story: { min: 60, max: 240 },
  again: { min: 60, max: 240 },
  plan: { min: 60, max: 180 + MG_FILL_SEC },
  revise: { min: 60, max: 180 + MG_FILL_SEC },
};

// 경영관리에 주요사업 초안(+ 그 붙임)을 참고로 넣으면 요청 글이 길어져 더 걸림 — 2026-11-12 실호출(주요사업 초안 2건 참고) 구성안+집필+보강 총 633.8초(제한 900초로만 성공).
// 단계별 시간은 기록이 없어 구성안·집필 위쪽만 넓힘(어림 — 단계별 실측이 쌓이면 맞춤)
const DRAFT_EXPECT_MG_BIZ: Partial<Record<DraftRunKind, ProgressExpect>> = {
  outline: { min: 120, max: 420 },
  story: { min: 120, max: 420 },
  again: { min: 120, max: 420 },
  plan: { min: 120, max: 300 + MG_FILL_SEC },
  revise: { min: 120, max: 300 + MG_FILL_SEC },
};

/** 경평 초안 요청의 보통 걸리는 시간(진행 줄·단추 글이 함께 씀). biz = 경영관리에 주요사업 초안을 참고로 넣음(있을 때만 늘림) */
export const draftExpect = (kind: DraftRunKind, mg = false, biz = false): ProgressExpect => (mg && biz ? DRAFT_EXPECT_MG_BIZ[kind] : undefined) ?? (mg ? DRAFT_EXPECT_MG[kind] : undefined) ?? DRAFT_EXPECT[kind];
/** 단추·안내 글의 시간(「2~4분」 — 「보통」 없이) */
export const rangeText = (e: ProgressExpect) => expectLabel(e).replace(/^보통 /, "");
const DRAFT_TITLE: Record<DraftRunKind, string> = {
  outline: "구성안 만드는 중",
  story: "고른 짜임으로 구성안 짜는 중",
  again: "구성안 다시 만드는 중",
  plan: "구성안대로 초안 쓰는 중",
  revise: "자료를 반영해 초안 다시 쓰는 중",
  draft: "초안 쓰는 중",
  alts: "여러 안을 동시에 짜는 중",
  fill: "분량을 다시 채우는 중",
};

/** 경평 초안 진행 줄의 공통 지식 — selected가 없으면 예전 「공통 지식 전체」 그대로, 있으면 선별 방식 문구. 방법론은 선별 대상이 아니라(chunk-role method) 둘 다 원문 그대로 */
function reportKnowledge(selected: number | undefined, tail = "", note?: SelectNote): ProgressSource {
  const method = "경평 초안 작성 방법론(특강·강의 — 글 쓰는 방식의 참고)";
  return selected === undefined
    ? { label: "공통 지식 전체", detail: `${KNOWLEDGE_SCOPE_DETAIL} · ${method}${tail}${selectNoteText(note)}` }
    : { label: "공통 지식", detail: `${selectedScopeDetail(selected)} · ${method}${tail}${selectNoteText(note)}` };
}

/**
 * 경평 초안 과제별 초안 한 요청의 진행 줄.
 * 근거(서버 prepareDraft): 원장 카드·올해 실적(원장 정량 성과 칸·예상 칸 — 늘) + 첨부(카드 전용 자료·보고서 추가자료 이름) + 전년 보고서 같은 과제 절(이름) + 평가 기준·평가위원 관점 수(공통 지식에서 자동).
 * story·again은 구성안에 저장된 근거로, plan·revise는 구성안에 저장된 근거 ∪ 지금 고른 첨부로 씁니다(부르는 쪽이 그 근거를 넘김 — 근거 기록이 없는 옛 구성안이면 전년 절은 자동).
 * added = 그중 구성안에 없던 첨부 이름(요청 글 「구성안 뒤 추가된 자료」), request = 담당자 요청이 있음(요청 글 「담당자 요청」 — 근거 아님)
 */
export function draftProgress(
  kind: DraftRunKind,
  o: {
    files: string[];
    prior: string[];
    lens: number;
    inspection?: string | null;
    mg?: boolean;
    /** 고른 구성 패턴·2025 예시 절 이름(구성안 요청) */
    frame?: { pattern?: string; example?: string };
    /** 여러 안 수(alts) */
    alts?: number;
    /** 선별 방식이 실제로 적용될 때 고른 원문 수(서버 getReportSelectPreview — 없으면 통째로 넣기) */
    selected?: number;
    /** 닮은 순으로 채운 수 또는 통째로 넣은 사유(서버 getReportSelectPreview — 없으면 표시 없음) */
    selectNote?: SelectNote;
    /** 참고로 넣는 주요사업 초안 과제번호(「3-나」 — 서버가 실제로 넣는 선택만, 경영관리) */
    biz?: string[];
    /** 구성안 뒤 추가된 첨부 이름(plan·revise) */
    added?: string[];
    /** 담당자 요청 글이 있음(plan·revise) */
    request?: boolean;
    /** 이 카드 외부 컨설팅 의견 제목(consultSources — 경영관리) */
    consult?: string[];
  },
  /** 평가구분 지표 초안(주체 열쇠 unit:) — 근거 목록을 지표 요청이 실제로 넣는 것으로(unitDraftSources). 없으면 카드 경로 그대로 */
  unit?: boolean,
): ProgressSpec {
  if (kind === "fill") return { title: DRAFT_TITLE.fill, expect: draftExpect("fill"), sources: fillAgainSources(o, unit) };
  if (unit) return { title: DRAFT_TITLE[kind], expect: draftExpect(kind, o.mg), sources: unitDraftSources(kind, o) };
  const sources: ProgressSource[] = [
    { label: "카드", detail: "확정 과제관리카드(원장)" },
    { label: "올해 실적", detail: "원장 정량 성과 칸·예상 칸의 올해 실적" },
  ];
  if (o.files.length) sources.push({ label: `첨부 ${o.files.length}건`, detail: o.files.join(" · ") });
  if (o.mg && o.biz?.length) sources.push({ label: `주요사업 초안 ${o.biz.length}건`, detail: `${o.biz.join("·")} — 고른 주요사업 경평 초안과 그 초안이 쓴 붙임(출처를 밝혀 연계 성과로 씀, 그 초안에서 이미 「없는 숫자」인 것은 근거 아님)` });
  if (o.added?.length) sources.push({ label: `새 자료 ${o.added.length}건`, detail: `구성안 뒤 추가된 자료(첨부 중) — ${o.added.join(" · ")} · 짜임은 그대로 두고 같은 블록의 사실·빈 칸·추진성과를 채우는 데 먼저 씀` });
  if (o.request) sources.push({ label: "담당자 요청", detail: "요청 칸 글 — 쓰는 방향에 대한 지시로만 씀(근거 아님)" });
  if (o.prior.length) sources.push({ label: `전년 절 ${o.prior.length}`, detail: `2025 경영실적보고서 같은 과제 절 — ${o.prior.join(" · ")}` });
  if (o.lens) sources.push({ label: `평가 근거 ${o.lens}`, detail: "편람·평가 특징·지적·실사 질의응답 등 평가 기준·평가위원 관점(공통 지식에서 자동)" });
  // 원장 → 종합점검 → 경평 구성안(2026-10-09): 구성안을 만드는 요청만 최종 점검표의 미흡 행을 넣음(lib/reports/inspection-input.ts)
  if (o.inspection && (OUTLINE_RUNS.has(kind) || kind === "alts")) sources.push({ label: "월간 점검 보완 요청", detail: `최종 점검표의 미흡 항목 — ${o.inspection}(논점을 정하는 참고, 근거 아님)` });
  // 담당자가 고른 짜임(2026-10-12 — lib/reports/framework-pick.ts framePrompt): 뼈대 참고일 뿐 근거 아님
  if (o.frame?.pattern) sources.push({ label: "구성 패턴", detail: `${o.frame.pattern} — 단 구성·블록 순서·배치의 뼈대(근거 아님)` });
  if (o.frame?.example) sources.push({ label: "2025 예시 절", detail: `${o.frame.example} — 짜임만 본뜸(사실·숫자 근거 아님, 숫자 대조에 안 씀)` });
  if (kind === "alts" && o.alts) sources.push({ label: `${o.alts}안`, detail: `안마다 구성안 한 번(같은 근거·같은 요청 글)을 동시에 부름 — 저장하지 않고, 고른 안만 구성안으로 저장` });
  // 경영관리 집필 뒤 분량 채움 보강(서버 draft-write.ts writeMgDraft → lib/reports/mg-fill.ts runMgFill — 실제로 하는 단계만 적음: 사유가 없으면 이 단계 없이 끝남)
  if (o.mg && (kind === "plan" || kind === "revise"))
    sources.push({ label: "분량 보강", detail: `초안을 쓴 뒤 먼저 저장하고, 분량이 배정의 ${Math.round(MG_FILL.low * 100)}%보다 적거나 나란한 칸이 비거나 초안에 안 쓴 원장 성과·같은 수치 되풀이(반복 수치)가 있으면 보강할 수 있는 블록을 모두 하나씩 다시 쓰고, 아직 배정의 ${Math.round(MG_FILL.low * 100)}%에 못 미치면 한 번 더(최대 ${MG_FILL.rounds}회·${Math.round(MG_FILL.maxSec / 60)}분 안 — 블록 고치기와 같은 근거·검증, 받지 못한 블록은 1차 글 그대로)` });
  sources.push(reportKnowledge(o.selected, " — 평가 근거·전년 절은 그중 이 과제에 맞게 고른 것", o.selectNote));
  sources.push(...consultSources(o.consult));
  return { title: DRAFT_TITLE[kind], expect: draftExpect(kind, o.mg, Boolean(o.mg && o.biz?.length)), sources };
}

/**
 * 평가구분 지표 초안의 근거(서버 app/(app)/evals/prepare-unit.ts prepareUnitDraft → lib/evals/materials.ts evMaterialsPrompt 순서 — report-draft-ev/inputs.md ①~⑥):
 * 지침 두 자리 · 고른 자료 파일(공통 → 지표) · 확정 매칭 과제 원장 · 올해 실적 재료(원장에서 뽑음 — evActuals) · 평가 기준·전년 평가의견(지표 설정 — evalLens) · 전년 보고서 구성(지표 설정 대주제 제목 — evPrior).
 * 공통 지식·카드 전용 자료·전년 절 글·주요사업 초안·컨설팅 의견·월간 점검은 넣지 않음(D8·금기 4). 분량 보강은 지표도 집필 뒤 같은 보강을 돎(draft-write.ts writeUnitDraftWork → runMgFill)
 */
function unitDraftSources(kind: DraftRunKind, o: { files: string[]; lens: number; frame?: { pattern?: string; example?: string }; alts?: number; added?: string[]; request?: boolean }): ProgressSource[] {
  const sources: ProgressSource[] = [{ label: "지침", detail: "지표 작성 지침·평가구분 공통 지침(적혀 있을 때) — 쓰는 방식 지시로만 씀(근거 아님)" }];
  if (o.files.length) sources.push({ label: `자료 파일 ${o.files.length}건`, detail: `${o.files.join(" · ")} — 평가구분 공통 파일 → 지표 파일(평가내용별) 순, 파일마다 붙은 표지(수치 근거·기준 문서·계획 등)대로 씀 · 다른 지표를 다룬 절은 빼고(맞는 절이 없으면 통째) 표는 칸 줄로 펴서 넣음` });
  sources.push(
    { label: "매칭 과제 원장", detail: "평가담당이 이 지표(평가내용)에 확정한 과제의 원장 글(추천만 된 과제·뺀 과제는 넣지 않음)" },
    { label: "올해 실적", detail: "확정 매칭 과제 원장의 계량지표·월별 실적·추진성과 칸에서 뽑은 올해 값과 작성일(값이 없으면 【확인】 자리표시)" },
  );
  if (o.added?.length) sources.push({ label: `새 자료 ${o.added.length}건`, detail: `구성안 뒤 고른 자료 파일 — ${o.added.join(" · ")} · 짜임은 그대로 두고 같은 블록의 사실·빈 칸·추진성과를 채우는 데 먼저 씀` });
  if (o.request) sources.push({ label: "담당자 요청", detail: "요청 칸 글 — 쓰는 방향 지시로만 씀(근거 아님)" });
  if (o.lens) sources.push({ label: `평가 기준 ${o.lens}`, detail: "지표 설정의 평가 기준(지표정의·평가내용·평가기준)과 전년 평가의견(의견 속 수치는 근거 아님)" });
  sources.push({ label: "전년 보고서 구성", detail: "지표 설정에 적은 전년 보고서의 평가내용 → 대주제 제목(적혀 있을 때, 글 없이 제목만)" });
  if (o.frame?.pattern) sources.push({ label: "구성 패턴", detail: `${o.frame.pattern} — 단 구성·블록 순서·배치의 뼈대(근거 아님)` });
  if (o.frame?.example) sources.push({ label: "2025 예시 절", detail: `${o.frame.example} — 짜임만 본뜸(사실·숫자 근거 아님, 숫자 대조에 안 씀)` });
  if (kind === "alts" && o.alts) sources.push({ label: `${o.alts}안`, detail: `안마다 구성안을 한 번씩(같은 근거·같은 요청 글) 동시에 부름 — 저장하지 않고 고른 안만 구성안으로 저장` });
  if (kind === "plan" || kind === "revise")
    sources.push({ label: "분량 보강", detail: `초안을 쓴 뒤 먼저 저장하고, 분량이 자료가 있는 평가내용 몫(지표 설정 쪽 수)의 ${Math.round(MG_FILL.low * 100)}%보다 적거나, 나란한 칸이 비었거나, 초안에 안 쓴 매칭 과제 원장 성과나 같은 수치 되풀이(반복 수치)가 있으면 보강할 수 있는 블록을 하나씩 다시 씀(최대 ${MG_FILL.rounds}회·${Math.round(MG_FILL.maxSec / 60)}분 안, 블록 고치기와 같은 근거·검증, 규정 쪽을 넘은 평가내용은 보태지 않음, 받지 못한 블록은 1차 글 그대로)` });
  return sources;
}

/**
 * 분량 보강 다시의 근거(서버 app/(app)/reports/cards/draft-write.ts fillMgDraftAgain·fillUnitDraftAgain — 블록 고치기·집필 뒤 보강과 같은 근거·검증):
 * 저장된 초안 + 승인한 구성안 + 초안을 만들 때의 근거(저장된 근거 목록 — 그 뒤 지운 자료는 빠짐). 카드는 원장·공통 지식(블록 요청과 같음), 지표는 지표 작성 지침·확정 매칭 원장·자료 파일 글.
 * 새로 고른 자료·요청 글은 넣지 않음(이 요청에는 요청 칸이 없음)
 */
function fillAgainSources(o: { selected?: number; selectNote?: SelectNote }, unit?: boolean): ProgressSource[] {
  const draft: ProgressSource = { label: "지금 초안", detail: `저장된 초안 — 분량이 배정의 ${Math.round(MG_FILL.low * 100)}%보다 적거나 나란한 칸이 비었거나 안 쓴 원장 성과·같은 수치·비슷한 문장 되풀이·구성안에서 빠진 블록이 있는지 코드가 재고, 있을 때만 블록을 골라 하나씩 다시 씀(없으면 AI를 부르지 않음)` };
  const plan: ProgressSource = { label: "승인한 구성안", detail: "빠진 블록 되살리기·되풀이 수치를 남길 자리를 정함" };
  const run: ProgressSource = { label: "분량 보강", detail: `최대 ${MG_FILL.rounds}회·${Math.round(MG_FILL.maxSec / 60)}분 안(배포 서버는 약 11분) — 블록 고치기와 같은 검증(근거 밖 숫자·모양 바뀜·분량 줄어듦이면 받지 않고 지금 글 그대로), 사람이 고친 블록도 고를 수 있음` };
  if (unit)
    return [
      draft,
      { label: "지침", detail: "지표 작성 지침(적혀 있을 때) — 블록 요청 맨 앞, 쓰는 방식 지시로만 씀(근거 아님)" },
      { label: "매칭 과제 원장", detail: "평가담당이 이 지표에 확정한 과제의 원장 글(보탤 원장 성과도 여기서)" },
      { label: "초안 근거", detail: "초안을 만들 때 고른 자료 파일의 글(그 뒤 지우거나 「AI에 보내지 않음」으로 바꾼 파일은 빠짐)" },
      plan,
      run,
    ];
  return [
    draft,
    { label: "카드", detail: "확정 과제관리카드(원장)" },
    { label: "초안 근거", detail: "초안을 만들 때 고른 첨부·주요사업 초안·실사 답변·2025 보고서 등 숫자 근거와 이 과제에 연결된 공통 지식 조각(그 뒤 지우거나 뺀 첨부는 빠짐)" },
    plan,
    run,
    reportKnowledge(o.selected, "", o.selectNote),
  ];
}

/** 백그라운드 작업 종류 → 경평 초안 진행 줄 종류 */
const JOB_RUN: Partial<Record<JobKind, DraftRunKind>> = { outline: "outline", alts: "alts", part: "story", plan: "plan", revise: "revise", draft: "draft", fill: "fill" };

/**
 * 다른 화면·다른 PC에서 보내 아직 도는 경평 초안 작업의 진행 줄(2026-11-06 — 백그라운드 작업): 이 화면은 그 요청에 넣은 근거를 모르므로 근거 목록은 비우고
 * 제목·보통 걸리는 시간만(지어내지 않음). 경과 시간은 부르는 쪽이 작업 시작 시각(running 행 created_at)으로 셈
 */
export function remoteDraftProgress(kind: JobKind, mg = false): ProgressSpec {
  const run = JOB_RUN[kind] ?? "outline";
  return { title: DRAFT_TITLE[run], expect: draftExpect(run, mg), sources: [] };
}

/** 1차 초안을 저장한 뒤(서버 단계 first_saved) 진행 줄 제목 — fix: 주요사업 자동 고치기, fill: 경영관리·평가구분 지표 분량 보강 */
export const FIRST_SAVED_TITLE = {
  fix: "1차 초안을 저장했어요 — 판면·경고를 고치는 중",
  fill: "1차 초안을 저장했어요 — 분량을 채우는 중",
} as const;

/** 그동안 초안 위에 띄우는 한 줄(직접 고치기·블록 도구를 잠시 막음 — components/reports/draft-workspace.tsx) */
export const FIRST_SAVED_LOCK = {
  fix: "고치는 중에는 직접 고치기를 잠시 막습니다 — 끝나면 고친 판으로 바뀝니다",
  fill: "분량을 채우는 중에는 직접 고치기를 잠시 막습니다 — 끝나면 채운 판으로 바뀝니다",
} as const;

/** 답 쓰기 시작 뒤(서버 단계 writing) 진행 줄 제목 끝에 붙는 글 */
export const WRITING_TAIL = "생각을 마치고 답을 쓰는 중";

/**
 * API 스트림이 답을 쓰기 시작한 뒤의 진행 줄(2026-12-08 속도 2단계 A3 — 서버가 첫 글 블록을 본 순간 남긴 단계 writing, lib/ai/phase-scope.ts):
 * 제목 끝에만 붙이고 보통 걸리는 시간·근거 목록은 그대로. 단계가 없으면(CLI·아직 생각 중) 부르는 쪽이 spec 그대로 씀
 */
export function writingProgress(spec: ProgressSpec): ProgressSpec {
  return { ...spec, title: `${spec.title} — ${WRITING_TAIL}` };
}

/**
 * 경평 집필이 1차 초안을 저장한 뒤의 진행 줄(2026-11-25 ⑤): 제목만 바꾸고 보통 걸리는 시간·근거 목록은 그대로(경과 시간은 부르는 쪽이 작업 시작부터 셈).
 * mg = 경영관리 카드·평가구분 지표(집필 뒤 분량 보강 — draft-write.ts writeMgDraftWork·writeUnitDraftWork), 아니면 주요사업 자동 고치기(onFirst)
 */
export function firstSavedProgress(spec: ProgressSpec, mg = false): ProgressSpec {
  return { ...spec, title: mg ? FIRST_SAVED_TITLE.fill : FIRST_SAVED_TITLE.fix };
}

// ---------------------------------------------------------------------------
// 경평 초안 「다른 모양으로」(블록 하나의 같은 내용을 다른 모양 2~3안 — app/(app)/reports/cards/edit-actions.ts previewBlockShapes, 2026-10-12)

/** 보통 걸리는 시간 — 블록 고치기(한 블록, 보통 30~60초)의 안 2~3개 몫. 실측 전 어림(실제 호출은 사용자 승인 뒤 연기 시험으로 맞춤) */
export const BLOCK_SHAPES_EXPECT: ProgressExpect = { min: 40, max: 150 };

/** 「다른 모양으로」 진행 줄 — 근거는 서버가 실제로 넣는 것(블록 고치기와 같음: 초안을 만들 때 고른 근거 + 지금 고른 새 첨부(added), 뺀 첨부·그 뒤 지운 첨부는 빠짐) */
export function blockShapesProgress(
  o: { blockNo: number; want: string | null; /** draftProgress와 같음 */ selected?: number; /** draftProgress와 같음 */ selectNote?: SelectNote; /** 초안 근거에 없던 지금 고른 첨부 이름 */ added?: string[] },
  /** 평가구분 지표 초안 — 서버 edit-actions.ts previewUnitBlockShapes(지표 재료 카드 = 확정 매칭 원장 글 + 고른 자료 파일 글, 공통 지식 없음). 없으면 카드 경로 그대로 */
  unit?: boolean,
): ProgressSpec {
  const title = o.want ? `${o.blockNo}번 블록을 「${o.want}」 모양으로 쓰는 중` : `${o.blockNo}번 블록을 다른 모양으로 쓰는 중`;
  const block: ProgressSource = { label: "이 블록", detail: "지금 블록(JSON)·앞뒤 블록 이름·판면 어림·바꿀 수 있는 모양과 모양마다 한 줄 글자 수(코드가 셈)" };
  if (unit)
    return {
      title,
      expect: BLOCK_SHAPES_EXPECT,
      sources: [
        block,
        { label: "매칭 과제 원장", detail: "평가담당이 이 지표에 확정한 과제의 원장 글" },
        { label: "초안 근거", detail: "초안을 만들 때 고른 자료 파일의 글(그 뒤 지우거나 뺀 파일은 빠짐)" },
        ...(o.added?.length ? [{ label: `새 자료 ${o.added.length}건`, detail: `초안 뒤 고른 자료 파일 — ${o.added.join(" · ")}` }] : []),
      ],
    };
  return {
    title,
    expect: BLOCK_SHAPES_EXPECT,
    sources: [
      block,
      { label: "카드", detail: "확정 과제관리카드(원장)" },
      { label: "초안 근거", detail: "초안을 만들 때 고른 첨부·전년 보고서 절·실사 답변·원장의 올해 실적(그 뒤 지우거나 뺀 첨부는 빠짐)" },
      ...(o.added?.length ? [{ label: `새 자료 ${o.added.length}건`, detail: `초안 뒤 고른 첨부 — ${o.added.join(" · ")}` }] : []),
      reportKnowledge(o.selected, "", o.selectNote),
    ],
  };
}

// ---------------------------------------------------------------------------
// 경평 초안 지표 단위 부분 「AI로 문장 채우기」(경영관리 카드 밖 표 — app/(app)/reports/business/[unit]/parts/actions.ts fillUnitPartsAi, R5c 2026-10-16)

/** 보통 걸리는 시간 — 지표당 1회(로컬 CLI, effort high). 2026-10-16 실측 MG-8(카드 3·초안 1, 요청 약 4.4만 자) 59초·출력 0.9만 토큰 — 초안이 다 있으면 요청이 늘어 위쪽을 넉넉히(docs/design/report-draft.md 「R5c」) */
export const UNIT_AI_EXPECT: ProgressExpect = { min: 60, max: 240 };

/**
 * 「AI로 문장 채우기」 진행 줄 — 근거는 서버가 실제로 넣는 것(lib/reports/unit-parts-ai.ts unitAiPrompt): 카드 원장·과제별 초안·원장 올해 실적·'25 평가위원 지적·
 * 시정조치 계획·2025 같은 장·핵심공통항목·편람. 카드 전용 자료·보고서 추가자료 원문은 넣지 않음(금기 4)
 */
export function unitAiProgress(o: { parts: string[]; overwrite: boolean; cards: number }): ProgressSpec {
  return {
    title: `${o.parts.join("·")} 문장 ${o.overwrite ? "다시 쓰는" : "채우는"} 중`,
    expect: UNIT_AI_EXPECT,
    sources: [
      { label: `카드 ${o.cards}장`, detail: "이 지표 활성 과제관리카드 원장(작성본 아님)" },
      { label: "과제별 초안", detail: "이 지표 카드들의 경평 과제별 초안 본문(목차 순 — 카드 전용 자료·보고서 추가자료 원문은 넣지 않음)" },
      { label: "원장 올해 실적", detail: "이 지표 카드들 원장(정량 성과 칸)의 올해 실적" },
      { label: "평가 근거", detail: "'25 평가위원 지적 원문·지적 시정조치 계획(약속 — 실적 아님)·’26 편람 이 지표" },
      { label: "2025 보고서", detail: "이 지표 2025 보고서의 같은 장(표지·지적·전년 대비·성과분석)과 핵심공통항목('25)" },
    ],
  };
}
