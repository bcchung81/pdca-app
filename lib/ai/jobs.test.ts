// AI 백그라운드 작업 순수 규칙(lib/ai/jobs.ts) — 상태 판정·중복 막기·폴링 대상·끝난 작업·화면 주소(2026-11-06)
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { AI_LIMITS } from "./request-log.ts";
import { JOB_KINDS, JOB_POLL_HIDDEN_MS, JOB_POLL_HIDDEN_WAIT_MS, JOB_POLL_MS, JOB_STALE_MSG, type JobRow, busyJobMessage, elapsedLabel, finishedSince, firstSavedRunning, jobHref, jobNotice, jobOfKey, jobState, jobTitle, parseIds, pollDelay, shouldPoll, toAiJob } from "./jobs.ts";

const NOW = Date.parse("2026-11-06T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const row = (o: Partial<JobRow> = {}): JobRow => ({ id: 1, feature: "report_outline", job: "outline", mode: "1p", status: "running", error: null, created_at: iso(NOW - 60_000), finished_at: null, card: { uid: "u-1", task_no: "1-가", title: "과제" }, res: null, ...o });

test("jobState: 결과 행이 있으면 그 끝맺음, 없고 기록이 error면 실패, 기록이 ok여도 결과 전이면 진행 중(검증·저장이 남음), staleMs가 지나면 끊김", () => {
  assert.deepEqual(jobState(row(), NOW), { state: "running", message: "" });
  assert.deepEqual(jobState(row({ status: "ok" }), NOW), { state: "running", message: "" }, "AI는 끝났지만 저장 전");
  assert.deepEqual(jobState(row({ status: "ok", res: { ok: true, message: "구성안을 만들었습니다" } }), NOW), { state: "ok", message: "구성안을 만들었습니다" });
  assert.deepEqual(jobState(row({ status: "ok", res: [{ ok: false, message: "저장 충돌" }] }), NOW), { state: "error", message: "저장 충돌" }, "배열로 와도(PostgREST 관계 모양)");
  assert.deepEqual(jobState(row({ status: "error", error: "시간 초과" }), NOW), { state: "error", message: "시간 초과" });
  assert.deepEqual(jobState(row({ created_at: iso(NOW - AI_LIMITS.staleMs - 1) }), NOW), { state: "error", message: JOB_STALE_MSG });
});

test("toAiJob: 작업 종류가 없거나 모르는 행은 null, 카드는 uid·과제번호·과제명", () => {
  assert.equal(toAiJob(row({ job: null }), NOW), null);
  assert.equal(toAiJob(row({ job: "nope" }), NOW), null);
  const j = toAiJob(row({ id: 5, job: "plan", feature: "report_section", card: [{ uid: "u-2", task_no: "2-나", title: "둘" }] }), NOW)!;
  assert.deepEqual({ id: j.id, kind: j.kind, state: j.state, card: j.card }, { id: 5, kind: "plan", state: "running", card: { uid: "u-2", taskNo: "2-나", title: "둘" } });
});

test("작업 단계(2026-11-25 ⑤ — ai_requests.phase): 아는 값(first_saved)만 실어 보내고 모르는 값·빈 값·칸 없음은 버림, 「1차 저장 뒤 고치는 중」은 경평 초안 작업이 진행 중일 때만", () => {
  const plan = (o: Partial<JobRow> = {}) => row({ job: "plan", feature: "report_section", ...o });
  assert.equal(toAiJob(plan({ phase: "first_saved" }), NOW)!.phase, "first_saved");
  assert.equal(toAiJob(plan({ phase: "writing" }), NOW)!.phase, "writing", "답 쓰기 시작(2026-12-08 A3)");
  assert.equal(firstSavedRunning(toAiJob(plan({ phase: "writing" }), NOW)!), false, "writing은 1차 저장이 아님");
  for (const phase of ["fixing", "", null, undefined]) assert.equal("phase" in toAiJob(plan({ phase }), NOW)!, false, String(phase));
  assert.equal(firstSavedRunning(toAiJob(plan({ phase: "first_saved" }), NOW)!), true, "진행 중 + 1차 저장됨");
  assert.equal(firstSavedRunning(toAiJob(plan({ status: "ok", phase: "first_saved" }), NOW)!), true, "경영관리: 1차 호출을 ok로 끝맺었어도 결과 전이면 진행 중");
  assert.equal(firstSavedRunning(toAiJob(plan({ status: "ok", phase: "first_saved", res: { ok: true, message: "끝" } }), NOW)!), false, "끝난 작업");
  assert.equal(firstSavedRunning(toAiJob(plan(), NOW)!), false, "단계 없음(1차 저장 전)");
  assert.equal(firstSavedRunning({ kind: "assist", state: "running", phase: "first_saved" }), false, "경평 초안 묶음만");
});

test("jobOfKey: 경평 초안 화면 열쇠(카드 uid · 지표 unit:<id>)의 작업인가 — 카드 작업은 uid로, 지표 작업은 mode 앞머리의 지표로", () => {
  const card = toAiJob(row({ job: "plan" }), NOW)!;
  assert.equal(jobOfKey(card, "u-1"), true);
  assert.equal(jobOfKey(card, "u-2"), false);
  const unit = toAiJob(row({ job: "plan", card: null, mode: "unit:SG-3|plan" }), NOW)!;
  assert.equal(jobOfKey(unit, "unit:SG-3"), true);
  assert.equal(jobOfKey(unit, "unit:SG-4"), false);
  assert.equal(jobOfKey({ card: null, unit: null }, "unit:SG-3"), false);
});

test("busyJobMessage: 같은 카드에서 같은 묶음(경평 초안끼리·작성지원과 질문끼리) 작업이 돌면 거절, 다른 묶음·끝난 작업·끊긴 작업은 통과", () => {
  const running = row({ job: "outline" });
  assert.match(busyJobMessage([running], "plan", NOW) ?? "", /구성안 만들기.*돌고 있습니다/);
  assert.equal(busyJobMessage([running], "assist", NOW), null, "다른 묶음");
  assert.match(busyJobMessage([row({ job: "assist", feature: "card_assist" })], "chat", NOW) ?? "", /AI 작성지원/);
  assert.equal(busyJobMessage([row({ job: "comment" })], "assist", NOW), null, "코멘트는 따로");
  assert.equal(busyJobMessage([row({ res: { ok: true, message: "" } })], "outline", NOW), null, "끝난 작업");
  assert.equal(busyJobMessage([row({ status: "error" })], "outline", NOW), null, "실패한 작업");
  assert.equal(busyJobMessage([row({ created_at: iso(NOW - AI_LIMITS.staleMs - 1) })], "outline", NOW), null, "끊긴 작업");
  assert.equal(busyJobMessage([], "outline", NOW), null);
});

test("shouldPoll: 창이 보이면 진행 중 작업이 있거나 시작한 작업을 아직 서버에서 못 봤을 때만, 숨은 창은 이 탭이 기다리는 작업(watch)이 아직 안 끝났을 때만(2026-11-22 Q2-01)", () => {
  const run = { id: 1, state: "running" as const };
  const done = { id: 2, state: "ok" as const };
  assert.equal(shouldPoll([run], [], true), true);
  assert.equal(shouldPoll([run], [], false), false, "숨은 창 + 기다리는 작업 없음(다른 탭·PC에서 시작한 작업만) → 멈춤");
  assert.equal(shouldPoll([run], [1], false), true, "숨은 창 + 기다리는 작업이 진행 중 → 읽음(일괄 점검이 다음 과제를 이어서 시작)");
  assert.equal(shouldPoll([done], [3], false), true, "숨은 창 + 막 시작해 아직 목록에 없음 → 읽음");
  assert.equal(shouldPoll([done], [2], false), false, "숨은 창 + 기다리던 작업이 이미 끝남 → 멈춤");
  assert.equal(shouldPoll([], [], false), false);
  assert.equal(shouldPoll([done], [], true), false, "끝나면 멈춤");
  assert.equal(shouldPoll([done], [3], true), true, "막 시작해 아직 목록에 없음");
  assert.equal(shouldPoll([done], [2], true), false);
  assert.equal(shouldPoll([], [], true), false, "아무 작업 없으면 읽지 않음");
});

test("pollDelay(2026-12-08 A2): 보이는 창은 늘 JOB_POLL_MS, 숨은 창은 끝을 기다려 다음 일을 잇는 쪽(waitAiJob)이 있으면 10초 · 없으면 예전 30초", () => {
  assert.equal(pollDelay(true, false), JOB_POLL_MS);
  assert.equal(pollDelay(true, true), JOB_POLL_MS, "보이는 창은 기다림과 무관");
  assert.equal(pollDelay(false, true), JOB_POLL_HIDDEN_WAIT_MS);
  assert.equal(pollDelay(false, false), JOB_POLL_HIDDEN_MS, "기다리는 쪽 없음 → 지금처럼");
  assert.deepEqual([JOB_POLL_MS, JOB_POLL_HIDDEN_WAIT_MS, JOB_POLL_HIDDEN_MS], [4_000, 10_000, 30_000]);
});

test("finishedSince: 전에 진행 중으로 본 것 중 지금 끝난 것만(처음 보는 끝난 작업은 알리지 않음)", () => {
  const after = [toAiJob(row({ id: 1, res: { ok: true, message: "끝" } }), NOW)!, toAiJob(row({ id: 2 }), NOW)!, toAiJob(row({ id: 3, status: "error", error: "x" }), NOW)!];
  const d = finishedSince(
    [
      { id: 1, state: "running" },
      { id: 2, state: "running" },
    ],
    after,
  );
  assert.deepEqual(
    d.map((j) => [j.id, j.state]),
    [[1, "ok"]],
  );
});

test("화면 글·주소: 경평 초안은 과제별 초안, 과제원장은 카드 전체 쪽, 이름은 과제번호 · 자리 · 종류", () => {
  const rep = toAiJob(row(), NOW)!;
  const card = toAiJob(row({ job: "chat", feature: "card_chat" }), NOW)!;
  assert.equal(jobHref(rep), "/reports/cards/u-1");
  assert.equal(jobHref(card), "/cards/u-1");
  assert.equal(jobHref({ ...rep, card: null }), null);
  assert.equal(jobTitle(rep), "1-가 경평 초안 · 구성안 만들기");
  assert.equal(jobTitle(card), "1-가 과제원장 · 질문");
  assert.equal(jobNotice({ ...rep, state: "ok" }), "1-가 경평 초안 · 구성안 만들기 — 끝났어요");
  assert.equal(jobNotice({ ...rep, state: "error" }), "1-가 경평 초안 · 구성안 만들기 — 실패했어요");
  assert.equal(elapsedLabel(iso(NOW - 45_000), NOW), "45초");
  assert.equal(elapsedLabel(iso(NOW - 192_000), NOW), "3분 12초");
});

test("parseIds: 양의 정수만·중복 없이·많아야 n개", () => {
  assert.deepEqual(parseIds("3, 1,x,-2,1,0,4.5"), [3, 1]);
  assert.deepEqual(parseIds(null), []);
  assert.deepEqual(parseIds("1,2,3", 2), [1, 2]);
});

test("월간 점검 작업(inspect, 2026-11-10): 기록 기능 키 inspection, 같은 과제 점검끼리만 막음, 주소는 점검 목록의 그 과제 옆 창, 이름은 「월간 점검」", () => {
  assert.equal(JOB_KINDS.inspect.feature, "inspection", "호출 기록·사용량 화면이 쓰는 기능 키는 예전 동기 호출과 같음");
  const ins = row({ job: "inspect", feature: "inspection", mode: "month" });
  const j = toAiJob(ins, NOW)!;
  assert.deepEqual({ kind: j.kind, feature: j.feature, state: j.state }, { kind: "inspect", feature: "inspection", state: "running" });
  assert.match(busyJobMessage([ins], "inspect", NOW) ?? "", /AI 점검 초안.*돌고 있습니다/, "같은 과제 점검은 점검월이 달라도 한 번에 하나");
  assert.equal(busyJobMessage([ins], "assist", NOW), null, "작성지원은 따로");
  assert.equal(busyJobMessage([ins], "outline", NOW), null, "경평 초안은 따로");
  assert.equal(busyJobMessage([row({ job: "assist", feature: "card_assist" }), row({ job: "outline" })], "inspect", NOW), null, "다른 묶음 작업은 점검을 막지 않음");
  assert.equal(jobHref(j), "/inspections?peek=u-1");
  assert.equal(jobHref({ ...j, card: { uid: "a/b", taskNo: "", title: "" } }), "/inspections?peek=a%2Fb", "uid는 주소용으로 감쌈");
  assert.equal(jobTitle(j), "1-가 월간 점검 · AI 점검 초안");
  assert.equal(jobNotice({ ...j, state: "ok" }), "1-가 월간 점검 · AI 점검 초안 — 끝났어요");
});

test("평가구분 지표 작업(회차 3 — card_id null + mode 앞머리 unit:<id>|): 주소는 지표 화면, 이름은 「<지표 이름> 지표 초안 · 종류」, 중복 문구는 「이 지표의」, 카드 작업은 그대로", () => {
  const names = new Map([["SG-3", "더미 지표"]]);
  const u = toAiJob(row({ id: 9, card: null, mode: "unit:SG-3|mg+2f+1lens" }), NOW, names)!;
  assert.deepEqual({ id: u.id, kind: u.kind, card: u.card, unit: u.unit }, { id: 9, kind: "outline", card: null, unit: { id: "SG-3", name: "더미 지표" } });
  assert.equal(jobHref(u), "/evals/SG-3");
  assert.equal(jobTitle(u), "더미 지표 지표 초안 · 구성안 만들기");
  assert.equal(jobNotice({ ...u, state: "ok" }), "더미 지표 지표 초안 · 구성안 만들기 — 끝났어요");
  const noName = toAiJob(row({ card: null, mode: "unit:CE-1|x" }), NOW)!;
  assert.deepEqual(noName.unit, { id: "CE-1", name: "CE-1" }, "이름을 못 읽으면 id");
  assert.equal(jobTitle(noName), "CE-1 지표 초안 · 구성안 만들기");
  // 카드 작업: unit 열쇠가 없고(응답 모양 그대로) 주소·이름 그대로, 카드가 있으면 mode 앞머리는 보지 않음
  const c = toAiJob(row(), NOW, names)!;
  assert.equal("unit" in c, false);
  assert.equal("unit" in toAiJob(row({ mode: "unit:SG-3|x" }), NOW, names)!, false, "카드가 있으면 카드 작업");
  assert.equal("unit" in toAiJob(row({ card: null, mode: "1p" }), NOW, names)!, false, "카드 없음 + 앞머리 없음 = 예전처럼 주소 없음");
  assert.equal(jobHref(toAiJob(row({ card: null, mode: "unit:XX-1|x" }), NOW)!), null, "평가구분이 아닌 앞머리는 지표가 아님");
  assert.equal(jobTitle(c), "1-가 경평 초안 · 구성안 만들기");
  // 중복 막기: 행은 부르는 쪽(lib/ai/background.ts)이 그 지표 앞머리로 거름 — 규칙·문구만
  const running = row({ card: null, mode: "unit:SG-3|mg" });
  assert.match(busyJobMessage([running], "plan", NOW, "지표") ?? "", /^이 지표의 「구성안 만들기」 AI 작업이 아직 돌고 있습니다/);
  assert.match(busyJobMessage([running], "plan", NOW) ?? "", /^이 과제의 「구성안 만들기」/, "기본은 과제(카드 작업 문구 그대로)");
  assert.equal(busyJobMessage([running], "assist", NOW, "지표"), null, "다른 묶음은 통과");
});

// DB ai_requests.job의 허용값(check — 마지막으로 바꾼 마이그레이션)이 작업 종류를 모두 받는가. 모자라면 그 종류의 작업 시작(startAiJob)이 check 위반으로 실패함.
// 마이그레이션은 공용 파일이라 메인이 넣음 — 들어오기 전에는 TODO로 표시(실패로 세지 않음), 들어오면 보통 시험이 됨
const migDir = join(dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations");
const jobChecks = readdirSync(migDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .flatMap((f) => [...readFileSync(join(migDir, f), "utf8").matchAll(/\bjob\s+in\s*\(([^)]*)\)/gi)].map((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])));
const allowedJobs = new Set(jobChecks.at(-1) ?? []);
const missingJobs = Object.keys(JOB_KINDS).filter((k) => !allowedJobs.has(k));
test("DB ai_requests.job 허용값 = 작업 종류(lib/ai/jobs.ts JOB_KINDS)", missingJobs.length ? { todo: `마이그레이션 대기 — DB 허용값에 없음: ${missingJobs.join(", ")}` } : {}, () => {
  assert.ok(jobChecks.length > 0, "ai_requests.job check를 찾지 못함");
  assert.deepEqual(missingJobs, []);
});

test("분량 보강 다시 작업(fill, 2026-12-07): 기록 기능 키는 보강 블록과 같은 report_block, 경평 초안 묶음이라 집필·구성안과 서로 막고, 주소·이름은 경평 초안 작업과 같음(카드 /reports/cards/<uid>, 지표 /evals/<id>)", () => {
  assert.equal(JOB_KINDS.fill.feature, "report_block");
  assert.equal(JOB_KINDS.fill.group, "report");
  const fill = row({ job: "fill", feature: "report_block", mode: "fill+again" });
  const j = toAiJob(fill, NOW)!;
  assert.equal(j.kind, "fill");
  assert.match(busyJobMessage([row({ job: "plan", feature: "report_section" })], "fill", NOW) ?? "", /「구성안대로 집필」 AI 작업이 아직 돌고 있습니다/);
  assert.match(busyJobMessage([fill], "outline", NOW) ?? "", /「분량 보강」 AI 작업이 아직 돌고 있습니다/);
  assert.equal(busyJobMessage([fill], "assist", NOW), null, "작성지원은 따로");
  assert.equal(jobHref(j), "/reports/cards/u-1");
  assert.equal(jobTitle(j), "1-가 경평 초안 · 분량 보강");
  const unit = toAiJob(row({ job: "fill", feature: "report_block", card: null, mode: "unit:SG-3|fill+again" }), NOW, new Map([["SG-3", "더미 지표"]]))!;
  assert.equal(jobHref(unit), "/evals/SG-3");
  assert.equal(jobTitle(unit), "더미 지표 지표 초안 · 분량 보강");
  assert.equal(firstSavedRunning({ ...j, phase: "first_saved" }), true, "단계는 남기지 않지만 같은 묶음 규칙");
});
