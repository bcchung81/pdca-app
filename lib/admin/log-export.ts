// 관리 화면 로그 통합 엑셀(/admin/logs/export)의 순수 부분: 기간 풀이·쪽 나눠 읽기·시트 만들기. 입출력 없음(읽기는 인자로 받은 함수) — 시험 log-export.test.ts.
// 열·라벨·금액 어림은 각 화면(AI 사용량·접속 기록·권한 변경 기록)과 같은 곳을 불러 씀. 프롬프트·응답 본문은 어디에도 없음.

import { estimateUsd, isCliModel } from "../ai/pricing.ts";
import { requestState } from "../ai/request-log.ts";
import { summarizeDetail, actionLabel as eventActionLabel } from "./access-events.ts";
import { FEATURE_LABEL, USD_KRW, modeText } from "./usage-labels.ts";
import { usageMode } from "./usage-unit.ts";
import { accessTargetText, actionName, detailText, fmtLogTime } from "../ops/access-log-view.ts";
import { isPeriod, periodLabel, shiftPeriod } from "../format.ts";
import type { XlsxCell, XlsxFormat, XlsxSheet } from "../xlsx/write.ts";

/** 시트마다 담는 줄 상한 — 넘으면 잘라 담지 않고 오류로 알림(기간을 줄여 다시) */
export const EXPORT_ROW_MAX = 50_000;
/** supabase-js 한 요청의 읽기 줄 수(PostgREST 기본 한도 1000) */
export const EXPORT_PAGE = 1000;

/** 내려받기 기간: 월(YYYY-MM) 또는 전체 */
export type ExportPeriod = { kind: "month"; period: string } | { kind: "all" };

/** ?period= → 기간. 없으면 이번 달(current), 「all」은 전체, 그 밖의 모양은 null(거절) */
export function parseExportPeriod(raw: string | null | undefined, current: string): ExportPeriod | null {
  if (raw === null || raw === undefined || raw === "") return { kind: "month", period: current };
  if (raw === "all") return { kind: "all" };
  return isPeriod(raw) ? { kind: "month", period: raw } : null;
}

/** 기간 → [시작, 끝) ISO(서울 +09:00 달 경계). 전체는 둘 다 null */
export function exportRange(p: ExportPeriod): { from: string | null; to: string | null } {
  if (p.kind === "all") return { from: null, to: null };
  return { from: `${p.period}-01T00:00:00+09:00`, to: `${shiftPeriod(p.period, 1)}-01T00:00:00+09:00` };
}

/** 파일 이름(영문) 예: kca-logs-2026-12.xlsx · kca-logs-all.xlsx */
export const exportFileName = (p: ExportPeriod) => `kca-logs-${p.kind === "all" ? "all" : p.period}.xlsx`;
export const exportPeriodText = (p: ExportPeriod) => (p.kind === "all" ? "전체" : periodLabel(p.period));

export type PageResult<T> = { data: T[] | null; error: { message: string } | null };
export type ReadAll<T> = { ok: true; rows: T[] } | { ok: false; reason: "error"; message: string } | { ok: false; reason: "over"; max: number };

/** 쪽(range)으로 나눠 끝까지 읽음. max줄을 넘으면 잘라 담지 않고 reason "over", 읽기 오류는 reason "error" */
export async function readAll<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, max = EXPORT_ROW_MAX, size = EXPORT_PAGE): Promise<ReadAll<T>> {
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { ok: false, reason: "error", message: error.message };
    const got = data ?? [];
    rows.push(...got);
    if (rows.length > max) return { ok: false, reason: "over", max };
    if (got.length < size) return { ok: true, rows };
  }
}

// ── 시트 ────────────────────────────────────────────────────────────────────────────────────
export interface PersonInfo {
  id: string;
  display_name: string | null;
  email: string | null;
  team_id: number | null;
}

export interface LogLookups {
  person: Map<string, PersonInfo>;
  team: Map<number, string>;
  /** 과제 uid → 과제번호·제목 */
  cardByUid: Map<string, { task_no: string; title: string }>;
  /** 과제 id → 과제번호·제목 */
  cardById: Map<string, { task_no: string; title: string }>;
  /** 평가단위 id → 이름 */
  unitName: Map<string, string>;
  /** 지표 요청의 「과제」 칸 글(공식 번호 + 이름, 화면과 같음) */
  unitText: Map<string, string>;
}

export interface UsageExportRow {
  id: number;
  user_id: string | null;
  card_id: string | null;
  feature: string;
  mode: string | null;
  model: string | null;
  status: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  cache_write_1h_tokens: number | null;
  error: string | null;
  created_at: string;
  duration_ms: number | null;
}
export interface AccessLogExportRow { id: number; user_id: string; created_at: string; action: string; target: string | null; ip: string | null; ua: string | null; detail: unknown }
export interface AccessEventExportRow { id: number; actor_id: string | null; target_user_id: string | null; action: string; detail: unknown; created_at: string }

const BG_NAME = "백그라운드(과제 매칭)";
const STATUS_TEXT = { running: "진행 중", stalled: "끊김", ok: "성공", error: "오류" } as const;

const nameOf = (l: LogLookups, id: string) => l.person.get(id)?.display_name || l.person.get(id)?.email || "알 수 없는 계정";

export const USAGE_HEADER = ["시각(KST)", "사용자", "메일", "기능", "요청 종류", "과제/지표", "모델", "과금 구분", "상태", "입력 토큰", "출력 토큰", "캐시 읽기", "캐시 쓰기", "추정 USD", "추정 원", "걸린 시간(초)", "오류"];
const USAGE_FORMATS: Array<XlsxFormat | undefined> = [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, "int", "int", "int", "int", "dec4", "int", "dec2", undefined];

/** AI 호출 기록 시트 — 금액은 성공한 호출만(화면과 같음), 모르는 모델은 비움 */
export function usageSheet(rows: UsageExportRow[], l: LogLookups, now: number): XlsxSheet {
  const body = rows.map((r): XlsxCell[] => {
    const p = r.user_id ? l.person.get(r.user_id) : undefined;
    const c = r.card_id ? l.cardById.get(r.card_id) : undefined;
    const unitId = c ? null : usageMode(r.mode).unitId;
    const usd =
      r.status === "ok"
        ? estimateUsd(r.model, { input: r.input_tokens ?? 0, output: r.output_tokens ?? 0, cacheRead: r.cache_read_tokens ?? 0, cacheWrite: r.cache_write_tokens ?? 0, cacheWrite1h: r.cache_write_1h_tokens ?? 0 })
        : null;
    return [
      fmtLogTime(r.created_at),
      r.user_id === null ? BG_NAME : nameOf(l, r.user_id),
      p?.email ?? "",
      FEATURE_LABEL[r.feature] ?? r.feature,
      modeText(r),
      c ? `${c.task_no} ${c.title}` : unitId ? (l.unitText.get(unitId) ?? unitId) : "",
      r.model ?? "",
      !r.model ? "" : isCliModel(r.model) ? "API 환산(CLI·실제 청구 아님)" : pricedText(r.model),
      STATUS_TEXT[requestState(r, now)],
      r.input_tokens,
      r.output_tokens,
      r.cache_read_tokens,
      r.cache_write_tokens,
      usd,
      usd === null ? null : Math.round(usd * USD_KRW),
      r.duration_ms === null ? null : Math.round(r.duration_ms / 10) / 100,
      r.error ?? "",
    ];
  });
  return { name: "AI 호출 기록", header: USAGE_HEADER, rows: body, formats: USAGE_FORMATS, widths: [19, 16, 26, 22, 22, 34, 24, 22, 8, 12, 12, 12, 12, 11, 10, 12, 50] };
}
const pricedText = (model: string) => (estimateUsd(model, { input: 0, output: 0 }) === null ? "단가 모름" : "API");

export const ACCESS_LOG_HEADER = ["일시", "사용자", "메일", "팀", "행위", "대상", "내용", "IP", "기기"];
/** 접속 기록 시트 — 화면 열(일시·사용자·행위·대상·IP·기기)에 메일·팀·내용(화면은 사용자·대상 옆 작은 글)을 따로 칸으로 */
export function accessLogSheet(rows: AccessLogExportRow[], l: LogLookups): XlsxSheet {
  const body = rows.map((r): XlsxCell[] => {
    const p = l.person.get(r.user_id);
    return [fmtLogTime(r.created_at), nameOf(l, r.user_id), p?.email ?? "", p?.team_id ? (l.team.get(p.team_id) ?? "") : "", actionName(r.action), accessTargetText(r.target, { cardByUid: l.cardByUid, personName: (id) => (l.person.has(id) ? nameOf(l, id) : undefined), unitName: l.unitName }), detailText(r.action, r.detail), r.ip ?? "", r.ua ?? ""];
  });
  return { name: "접속 기록", header: ACCESS_LOG_HEADER, rows: body, widths: [19, 16, 26, 20, 14, 40, 36, 16, 22] };
}

export const ACCESS_EVENT_HEADER = ["일시", "한 사람", "대상", "대상 팀", "무엇을", "내용"];
/** 권한 변경 기록 시트 — 화면 열(일시·한 사람·대상·무엇을·내용)에 대상 팀을 따로 칸으로 */
export function accessEventSheet(rows: AccessEventExportRow[], l: LogLookups): XlsxSheet {
  const lookup = { team: (id: number) => l.team.get(id), taskNo: (id: string) => l.cardById.get(id)?.task_no };
  const body = rows.map((e): XlsxCell[] => {
    const t = e.target_user_id ? l.person.get(e.target_user_id) : undefined;
    return [
      fmtLogTime(e.created_at),
      e.actor_id ? (l.person.get(e.actor_id)?.display_name || l.person.get(e.actor_id)?.email || "삭제된 계정") : "시스템",
      e.target_user_id ? (t?.display_name || t?.email || "삭제된 계정") : "",
      t?.team_id ? (l.team.get(t.team_id) ?? "") : "",
      eventActionLabel(e.action),
      summarizeDetail(e.action, e.detail, lookup),
    ];
  });
  return { name: "권한 변경 기록", header: ACCESS_EVENT_HEADER, rows: body, widths: [19, 16, 16, 20, 18, 60] };
}

/** 안내 시트: 추출 시각·기간·시트별 건수·읽는 법(금액 어림은 AI 사용량 화면과 같은 문구 기준) */
export function noticeSheet(info: { at: string; period: ExportPeriod; by: string; counts: Array<{ sheet: string; n: number }> }): XlsxSheet {
  const rows: XlsxCell[][] = [
    ["파일", "관리 화면 로그 통합 내려받기(경평AI비서)"],
    ["추출 시각(KST)", fmtLogTime(info.at)],
    ["기간", `${exportPeriodText(info.period)}(서울 시각 기준 달 경계)`],
    ["추출한 관리자", info.by],
    ...info.counts.map((c): XlsxCell[] => [`건수 · ${c.sheet}`, c.n]),
    ["줄 수 상한", `시트마다 ${EXPORT_ROW_MAX.toLocaleString("ko-KR")}줄 — 넘으면 잘라 담지 않고 내려받기를 멈추므로, 이 파일은 기간 안의 기록을 빠짐없이 담음`],
    ["추정 금액(USD·원)", `토큰 사용량 × 단가표(lib/ai/pricing.ts) 어림이며 실제 청구와 다를 수 있음. 1달러 ${USD_KRW.toLocaleString("ko-KR")}원 가정 · 부가세 별도`],
    ["금액이 빈 줄", "성공이 아닌 호출(진행 중·끊김·오류) 또는 단가표에 없는 모델(과금 구분 「단가 모름」)"],
    ["과금 구분", "「API 환산」은 Claude Code 구독(CLI)으로 돈 호출 — 실제로 청구되지 않고 API 단가로 어림한 값"],
    ["본문", "프롬프트·응답 본문은 저장하지 않아 어느 시트에도 없음"],
    ["취급 주의", "사용자 이름·메일·IP 등 개인정보가 든 파일 — 관리자 외에게 넘기지 말 것"],
  ];
  return { name: "안내", header: ["항목", "내용"], rows, widths: [28, 100], formats: [undefined, "int"] };
}
