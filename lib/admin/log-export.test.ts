// 로그 통합 엑셀(lib/admin/log-export.ts) 시험 — 기간 풀이·쪽 나눠 읽기(상한은 잘라 담지 않고 멈춤)·세 시트의 열과 값·안내 시트.

import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCESS_EVENT_HEADER, ACCESS_LOG_HEADER, USAGE_HEADER, type LogLookups, accessEventSheet, accessLogSheet, exportFileName, exportRange, noticeSheet, parseExportPeriod, readAll, usageSheet } from "./log-export.ts";

test("parseExportPeriod: 비면 이번 달, all은 전체, YYYY-MM만 받고 그 밖은 거절", () => {
  assert.deepEqual(parseExportPeriod(null, "2026-12"), { kind: "month", period: "2026-12" });
  assert.deepEqual(parseExportPeriod("", "2026-12"), { kind: "month", period: "2026-12" });
  assert.deepEqual(parseExportPeriod("all", "2026-12"), { kind: "all" });
  assert.deepEqual(parseExportPeriod("2026-03", "2026-12"), { kind: "month", period: "2026-03" });
  for (const bad of ["2026-13", "2026-3", "x", "2026-12-01", "ALL"]) assert.equal(parseExportPeriod(bad, "2026-12"), null, bad);
});

test("exportRange·exportFileName: 서울 달 경계(12월 → 다음 해 1월), 전체는 경계 없음, 파일 이름은 영문", () => {
  assert.deepEqual(exportRange({ kind: "month", period: "2026-12" }), { from: "2026-12-01T00:00:00+09:00", to: "2027-01-01T00:00:00+09:00" });
  assert.deepEqual(exportRange({ kind: "all" }), { from: null, to: null });
  assert.equal(exportFileName({ kind: "month", period: "2026-12" }), "kca-logs-2026-12.xlsx");
  assert.equal(exportFileName({ kind: "all" }), "kca-logs-all.xlsx");
});

test("readAll: 쪽으로 나눠 끝까지 읽고, 딱 쪽 크기면 빈 쪽까지 확인, 상한을 넘으면 잘라 담지 않고 멈춤, 오류는 알림", async () => {
  const data = Array.from({ length: 2500 }, (_, i) => i);
  const calls: Array<[number, number]> = [];
  const page = (src: number[]) => async (a: number, b: number) => {
    calls.push([a, b]);
    return { data: src.slice(a, b + 1), error: null };
  };
  const r = await readAll(page(data), 5000, 1000);
  assert.ok(r.ok && r.rows.length === 2500 && r.rows[0] === 0 && r.rows[2499] === 2499);
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999]]);
  calls.length = 0;
  const exact = await readAll(page(data.slice(0, 2000)), 5000, 1000);
  assert.ok(exact.ok && exact.rows.length === 2000);
  assert.equal(calls.length, 3);
  const over = await readAll(page(data), 2000, 1000);
  assert.deepEqual(over, { ok: false, reason: "over", max: 2000 });
  const atMax = await readAll(page(data.slice(0, 2000)), 2000, 1000);
  assert.ok(atMax.ok && atMax.rows.length === 2000);
  const err = await readAll<number>(async () => ({ data: null, error: { message: "boom" } }));
  assert.deepEqual(err, { ok: false, reason: "error", message: "boom" });
});

const lookups: LogLookups = {
  person: new Map([
    ["11111111-1111-4111-8111-111111111111", { id: "11111111-1111-4111-8111-111111111111", display_name: "시험관리자", email: "admin@example.test", team_id: 1 }],
    ["22222222-2222-4222-8222-222222222222", { id: "22222222-2222-4222-8222-222222222222", display_name: "", email: "u@example.test", team_id: null }],
  ]),
  team: new Map([[1, "시험팀"]]),
  cardByUid: new Map([["uid-1", { task_no: "1-가", title: "시험 과제" }]]),
  cardById: new Map([["card-1", { task_no: "1-가", title: "시험 과제" }]]),
  unitName: new Map([["CE-1", "시험 지표"]]),
  unitText: new Map([["CE-1", "1 시험 지표"]]),
};
const A = "11111111-1111-4111-8111-111111111111";
const base = { id: 1, user_id: A, card_id: null, feature: "card_assist", mode: "improve", model: "claude-sonnet-5-5", status: "ok", input_tokens: 1_000_000, output_tokens: 100_000, cache_read_tokens: 0, cache_write_tokens: 0, cache_write_1h_tokens: 0, error: null, created_at: "2026-12-06T15:30:05Z", duration_ms: 12_345 };

test("usageSheet: 화면과 같은 열·라벨·금액(성공만 어림), 서울 시각, CLI는 API 환산, 모르는 모델·오류·백그라운드·지표 요청", () => {
  const s = usageSheet(
    [
      { ...base, card_id: "card-1" },
      { ...base, id: 2, user_id: null, feature: "prep_match", mode: null, model: "cli/claude-sonnet-5-5" },
      { ...base, id: 3, model: "unknown-model", mode: "unit:CE-1|improve" },
      { ...base, id: 4, status: "error", error: "=오류", input_tokens: null, output_tokens: null, duration_ms: null },
    ],
    lookups,
    Date.parse("2026-12-07T00:00:00Z"),
  );
  assert.equal(s.name, "AI 호출 기록");
  assert.deepEqual(s.header, USAGE_HEADER);
  assert.ok(s.rows.every((r) => r.length === USAGE_HEADER.length));
  const [r1, r2, r3, r4] = s.rows;
  assert.equal(r1[0], "2026-12-07 00:30:05"); // UTC 15:30 → 서울 다음 날 00:30
  assert.deepEqual(r1.slice(1, 9), ["시험관리자", "admin@example.test", "카드 작성지원", "개선 제안", "1-가 시험 과제", "claude-sonnet-5-5", "API", "성공"]);
  assert.equal(r1[13], 3); // 입력 1M × $2 + 출력 0.1M × $10
  assert.equal(r1[14], 4200);
  assert.equal(r1[15], 12.35);
  assert.equal(r2[1], "백그라운드(과제 매칭)");
  assert.equal(r2[7], "API 환산(CLI·실제 청구 아님)");
  assert.equal(r3[5], "1 시험 지표");
  assert.equal(r3[7], "단가 모름");
  assert.equal(r3[13], null);
  assert.equal(r4[8], "오류");
  assert.equal(r4[13], null);
  assert.equal(r4[16], "=오류");
});

test("accessLogSheet·accessEventSheet: 화면 열 + 메일·팀·내용, 대상 풀이, 시각 KST", () => {
  const a = accessLogSheet(
    [
      { id: 1, user_id: A, created_at: "2026-12-01T00:00:00Z", action: "download", target: "uid-1", ip: "1.2.3.4", ua: "Chrome · macOS", detail: { kind: "logs_xlsx", count: 5 } },
      { id: 2, user_id: "33333333-3333-4333-8333-333333333333", created_at: "2026-12-01T00:00:00Z", action: "login", target: "CE-1", ip: null, ua: null, detail: null },
    ],
    lookups,
  );
  assert.deepEqual(a.header, ACCESS_LOG_HEADER);
  assert.deepEqual(a.rows[0], ["2026-12-01 09:00:00", "시험관리자", "admin@example.test", "시험팀", "내려받기", "1-가 시험 과제", "관리 로그 통합(엑셀) · 5줄", "1.2.3.4", "Chrome · macOS"]);
  assert.deepEqual(a.rows[1].slice(1, 6), ["알 수 없는 계정", "", "", "로그인", "CE-1 시험 지표"]);
  const e = accessEventSheet(
    [
      { id: 1, actor_id: A, target_user_id: "22222222-2222-4222-8222-222222222222", action: "user_updated", detail: { role: { from: "dept_user", to: "pmo" } }, created_at: "2026-12-01T00:00:00Z" },
      { id: 2, actor_id: null, target_user_id: null, action: "assigned", detail: { card_ids: ["card-1"], count: 1 }, created_at: "2026-12-01T00:00:00Z" },
    ],
    lookups,
  );
  assert.deepEqual(e.header, ACCESS_EVENT_HEADER);
  assert.deepEqual(e.rows[0], ["2026-12-01 09:00:00", "시험관리자", "u@example.test", "", "역할·팀 변경", "역할 부서 담당자 → 성과관리팀"]);
  assert.deepEqual(e.rows[1], ["2026-12-01 09:00:00", "시스템", "", "", "담당 과제 지정", "1-가"]);
});

test("noticeSheet: 추출 시각·기간·시트별 건수·상한·금액 어림 문구", () => {
  const s = noticeSheet({ at: "2026-12-07T00:00:00Z", period: { kind: "month", period: "2026-12" }, by: "관리자", counts: [{ sheet: "AI 호출 기록", n: 7 }] });
  const t = new Map(s.rows.map((r) => [r[0], r[1]]));
  assert.equal(t.get("추출 시각(KST)"), "2026-12-07 09:00:00");
  assert.match(String(t.get("기간")), /2026년 12월/);
  assert.equal(t.get("건수 · AI 호출 기록"), 7);
  assert.match(String(t.get("줄 수 상한")), /50,000줄/);
  assert.match(String(t.get("추정 금액(USD·원)")), /1,400원/);
  assert.match(String(t.get("본문")), /본문은 저장하지 않아/);
});
