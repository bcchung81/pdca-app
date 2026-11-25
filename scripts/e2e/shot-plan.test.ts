// 캡처 계획 검증(shot-plan.mjs): 정상 계획·옛 배열 형식·클릭 금지어·who/steps/marks 모양 오류. 시험 데이터는 모두 가상.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AI_JOB_KINDS, CARD_PSEUDO, NO_VOICE, VIDEO_ALLOW, allowNamePattern, cfrFrames, resolveAt, cleanupTable, finalizeEvents, forbiddenClick, formatWrites, loadPlan, neverClick, parseCardRef, personMaskPairs, planWrites, remapTime, validatePlan } from "./shot-plan.mjs";

const good = {
  out: "data/manual/x/shots",
  team: "가상팀",
  track: "경영관리",
  assign: [["MG-1", "1-1"]],
  shots: [
    ["anon", "/login", "1-1-login", { marks: [{ n: 1, target: { label: "기관 메일" } }] }],
    [
      "dept",
      "/my?peek={{uid:MG-1:1-1}}",
      "2-1-peek",
      {
        click: "초안 열기",
        steps: [
          { click: "월별 실적" },
          { click: { role: "button", name: "기간", nth: 1 } },
          { eval: "sessionStorage.setItem('a','b')" },
          { wait: 300 },
          { reload: true },
          { waitFor: { text: "카드" } },
          { scrollTo: { css: "#x" } },
          { key: "Escape" },
          { dragSelect: { text: "글" } },
          { dragSelect: { css: ".c" } },
        ],
        marks: [{ n: 1, targets: [{ text: "a" }, { placeholder: "b", exact: true }], pad: 6, badge: "br" }],
      },
    ],
  ],
};
const bad = (plan: unknown) => validatePlan(plan);

test("정상 계획은 오류가 없음", () => {
  assert.deepEqual(validatePlan(good), []);
});

test("옛 배열 형식은 {shots}로 정규화되어 통과", () => {
  const plan = loadPlan(JSON.stringify([["dept", "/my", "dept-my"], ["pmo", "/cards", "c", { full: true }]]));
  assert.equal(plan.shots.length, 2);
  assert.deepEqual(validatePlan(plan), []);
});

test("loadPlan: JSON 객체 문자열과 @파일", () => {
  assert.equal(loadPlan(JSON.stringify(good)).team, "가상팀");
  const f = join(mkdtempSync(join(tmpdir(), "shotplan-")), "p.json");
  writeFileSync(f, JSON.stringify(good));
  assert.equal(loadPlan(`@${f}`).shots.length, 2);
  assert.throws(() => loadPlan("not json"));
  assert.throws(() => loadPlan("{깨진"));
});

test("금지어 클릭 거부: 옛 click·steps.click(글·대상)", () => {
  for (const w of ["확정", "로그인 메일 받기", "카드에 반영", "저장", "승인하고 집필", "요청 보내기"]) {
    assert.ok(bad({ shots: [["dept", "/my", "a", { click: w }]] }).some((e) => e.includes("금지어")), `click ${w}`);
    assert.ok(bad({ shots: [["dept", "/my", "a", { steps: [{ click: `${w} 단추` }] }]] }).some((e) => e.includes("금지어")), `steps ${w}`);
  }
  assert.ok(bad({ shots: [["dept", "/my", "a", { steps: [{ click: { role: "button", name: "삭제" } }] }]] }).some((e) => e.includes("금지어")));
  assert.deepEqual(bad({ shots: [["dept", "/my", "a", { steps: [{ click: "초안 열기" }] }]] }), []);
});

test("알 수 없는 who·path·name·겹친 name", () => {
  assert.ok(bad({ shots: [["boss", "/my", "a"]] }).some((e) => e.includes("who")));
  assert.ok(bad({ shots: [["dept", "my", "a"]] }).some((e) => e.includes("path")));
  assert.ok(bad({ shots: [["dept", "/my", "한글"]] }).some((e) => e.includes("name")));
  assert.ok(bad({ shots: [["dept", "/my", "a"], ["pmo", "/my", "a"]] }).some((e) => e.includes("겹")));
  assert.ok(bad({ shots: [] }).length > 0);
  assert.ok(bad({ shots: [["dept", "/my"]] }).length > 0);
});

test("steps 모양 오류", () => {
  const steps = (s: unknown) => bad({ shots: [["dept", "/my", "a", { steps: s }]] });
  assert.ok(steps("x").length > 0);
  assert.ok(steps([{ jump: 1 }]).some((e) => e.includes("알 수 없는")));
  assert.ok(steps([{ wait: "1" }]).length > 0);
  assert.ok(steps([{ click: "가", wait: 1 }]).length > 0);
  assert.ok(steps([{ waitFor: { text: "a", css: "b" } }]).length > 0);
  assert.ok(steps([{ dragSelect: {} }]).length > 0);
  assert.ok(steps([{ scrollTo: { role: "button" } }]).some((e) => e.includes("name")));
  assert.ok(steps([{ waitFor: { text: "a", nth: -1 } }]).length > 0);
});

test("marks 모양 오류", () => {
  const marks = (m: unknown) => bad({ shots: [["dept", "/my", "a", { marks: m }]] });
  assert.ok(marks({}).length > 0);
  assert.ok(marks([{ n: 0, target: { text: "a" } }]).length > 0);
  assert.ok(marks([{ n: 1 }]).length > 0);
  assert.ok(marks([{ n: 1, target: { text: "a" }, targets: [{ text: "b" }] }]).length > 0);
  assert.ok(marks([{ n: 1, targets: [] }]).length > 0);
  assert.ok(marks([{ n: 1, target: { text: "a" }, badge: "zz" }]).length > 0);
  assert.ok(marks([{ n: 1, target: { text: "a" }, pad: -1 }]).length > 0);
});

test("assign은 team이 있어야 하고 쌍 모양이어야 함", () => {
  assert.ok(bad({ assign: [["MG-1", "1-1"]], shots: [["dept", "/my", "a"]] }).some((e) => e.includes("team")));
  assert.ok(bad({ team: "가상팀", assign: [["MG-1"]], shots: [["dept", "/my", "a"]] }).length > 0);
});

test("viewport: 양의 정수 둘이면 통과, 아니면 오류", () => {
  const vp = (v: unknown) => bad({ shots: [["dept", "/my", "a", { viewport: v }]] });
  assert.deepEqual(vp({ width: 1440, height: 1500 }), []);
  assert.ok(vp(1440).length > 0);
  assert.ok(vp({ width: 1440 }).length > 0);
  assert.ok(vp({ width: 0, height: 900 }).length > 0);
  assert.ok(vp({ width: 1440.5, height: 900 }).length > 0);
  assert.ok(vp({ width: "1440", height: 900 }).length > 0);
  assert.ok(vp({ width: 1440, height: 900, scale: 2 }).length > 0);
});

test("personMaskPairs: 직함 있는 이름·공백 있는 이름·직함 없는 이름", () => {
  assert.deepEqual(personMaskPairs("가나다 팀장", "송도윤"), [["가나다 팀장", "송도윤 팀장"], ["가나다", "송도윤"]]);
  assert.deepEqual(personMaskPairs("가 나 다 팀장", "송도윤"), [["가 나 다 팀장", "송도윤 팀장"], ["가 나 다", "송도윤"], ["가나다", "송도윤"]]);
  assert.deepEqual(personMaskPairs("가나다팀장", "송도윤"), [["가나다팀장", "송도윤 팀장"], ["가나다", "송도윤"]]);
  assert.deepEqual(personMaskPairs("가나다", "송도윤"), [["가나다", "송도윤"]]);
});

test("personMaskPairs: 여러 사람은 각각, 이름 길이·글자 조건, 빈 값", () => {
  const alias = (n: string) => (n === "가나다" ? "송도윤" : "문하윤");
  assert.deepEqual(personMaskPairs("가나다 팀장 / 라마바 과장, 사아자 대리", alias).map((p) => p[1]), [
    "송도윤 팀장", "송도윤", "문하윤 과장", "문하윤", "문하윤 대리", "문하윤",
  ]);
  assert.deepEqual(personMaskPairs("가 팀장", "송도윤"), []);
  assert.deepEqual(personMaskPairs("가나다라마 팀장", "송도윤"), []);
  assert.deepEqual(personMaskPairs("ABC 팀장", "송도윤"), []);
  assert.deepEqual(personMaskPairs("", "송도윤"), []);
  assert.deepEqual(personMaskPairs(null, "송도윤"), []);
});

test("personMaskPairs: 같은 값 중복 없음, 가상 이름은 프로필용과 안 겹침", () => {
  const ps = personMaskPairs("가나다 팀장 / 가나다 팀장", "송도윤");
  assert.equal(ps.length, new Set(ps.map((p) => p[0])).size);
  assert.equal(new Set(CARD_PSEUDO).size, CARD_PSEUDO.length);
  for (const n of ["김가온", "이나래", "박다솜", "최라온", "정마루", "한소람", "오두리", "윤하늘", "강보람", "임새롬"]) assert.ok(!CARD_PSEUDO.includes(n));
});

test("클릭 허용: 「확정(원장 반영)」은 정확히 그 이름일 때만(글·대상 모두)", () => {
  assert.equal(forbiddenClick("확정(원장 반영)"), null);
  assert.equal(forbiddenClick(" 확정(원장 반영) "), null);
  assert.deepEqual(bad({ shots: [["dept", "/my", "a", { steps: [{ click: "확정(원장 반영)" }] }]] }), []);
  assert.deepEqual(bad({ shots: [["dept", "/my", "a", { steps: [{ click: { role: "button", name: "확정(원장 반영)" } }] }]] }), []);
  // 창 안의 「확정」, 이름이 더 긴 것, css로 고른 것은 금지
  for (const name of ["확정", "확정(원장 반영) 확인", "확정 취소", "선택한 과제로 확정"]) assert.ok(forbiddenClick(name), name);
  assert.ok(bad({ shots: [["dept", "/my", "a", { steps: [{ click: { css: 'dialog[open] button:text-is("확정")' } }] }]] }).some((e) => e.includes("금지어")));
});

test("클릭 금지: 확인·반영·보내기·요청·삭제·승인·AI 미리보기·메일·지우기", () => {
  for (const name of [
    "확인했습니다", "카드에 반영", "실적 반영 요청", "보완 점검 요청", "구성안 다시 만들기 요청", "구성안 만들기 요청", "질문 보내기", "AI에 보내기",
    "삭제", "승인하고 집필", "승인하고 다시 집필", "자료 반영 고치기", "바로 만들기", "다른 모양", "이 모양으로 바꾸기", "기록 지우기", "다시 받기", "고친 내용 저장",
  ]) {
    assert.ok(forbiddenClick(name), name);
    assert.ok(bad({ shots: [["dept", "/my", "a", { steps: [{ click: { role: "button", name } }] }]] }).some((e) => e.includes("금지어")), name);
  }
  // 화면 상태만 바꾸는 클릭은 허용
  for (const name of ["구성안", "질문", "실적 반영", "인용한 근거", "확인할 것", "초안 열기", "구성안 고치기", "파일 첨부", "점검 결과"]) assert.equal(forbiddenClick(name), null, name);
});

const fixturePlan = (shots: unknown[], extra: Record<string, unknown> = {}) => ({ team: "가상팀", assign: [["MG-1", "1-1"], ["MG-1", "1-2"]], fixtures: [["MG-1", "1-1"]], shots, ...extra });
const UID = "{{uid:MG-1:1-1}}";

test("새 단계 type·upload·seedInspection: 정상 모양은 통과", () => {
  const plan = fixturePlan([
    ["dept", `/my?peek=${UID}`, "a", { steps: [{ type: "." }, { upload: { target: { role: "button", name: "파일 첨부" }, file: "data/x/sample.pdf", done: { text: "카드 자료" } } }] }],
    ["dept", "/my/inspections", "b", { steps: [{ seedInspection: { card: "MG-1:1-1", period: "2026-11" } }, { reload: true }] }],
  ]);
  assert.deepEqual(validatePlan(plan), []);
  assert.deepEqual(validatePlan(plan, { fileExists: () => true }), []);
  assert.ok(validatePlan(plan, { fileExists: () => false }).some((e) => e.includes("파일이 없습니다")));
});

test("새 단계 모양 오류", () => {
  const one = (st: unknown) => validatePlan(fixturePlan([["dept", `/my?peek=${UID}`, "a", { steps: [st] }]]));
  assert.ok(one({ type: "" }).length > 0);
  assert.ok(one({ upload: { file: "a.pdf" } }).length > 0);
  assert.ok(one({ upload: { target: { text: "x" }, file: "/abs/a.pdf" } }).some((e) => e.includes("상대 경로")));
  assert.ok(one({ upload: { target: { text: "x" }, file: "../a.pdf" } }).some((e) => e.includes("상대 경로")));
  assert.ok(one({ upload: { target: { text: "x" }, file: "a.pdf", extra: 1 } }).some((e) => e.includes("알 수 없는 키")));
  assert.ok(one({ seedInspection: { card: "MG-1 1-1" } }).some((e) => e.includes("card")));
  assert.ok(one({ seedInspection: { card: "MG-1:1-1", period: "2026-13" } }).some((e) => e.includes("period")));
  assert.deepEqual(parseCardRef("MG-13:13-4"), ["MG-13", "13-4"]);
  assert.equal(parseCardRef("MG-13"), null);
});

test("seedAiJob: 올바른 단계(카드·지표)는 통과하고 쓰기 목록에 「AI 기록」 만듦으로 나옴", () => {
  const card = { seedAiJob: { card: "MG-1:1-2", kind: "plan", phase: "first_saved" } };
  const unit = { seedAiJob: { unit: "SG-901", kind: "draft" } };
  const plan = fixturePlan([["dept", "/my", "a", { steps: [card, unit] }], ["dept", "/my", "b"]]);
  assert.deepEqual(validatePlan(plan), []); // fixtures 밖 카드도 허용
  const w = planWrites(plan, "2026-11");
  assert.equal(w.aiJobs.length, 2);
  const text = formatWrites(w).join("\n");
  assert.match(text, /진행 중 행\(seedAiJob.*「a」 MG-1:1-2 plan·first_saved, 「a」 지표 SG-901 draft/);
  assert.match(text, /AI 기록\(ai_results\): 만들지 않음/);
});

test("seedAiJob 모양 오류: card·unit 둘/없음, 모르는 kind·phase·키, 비로그인 장면", () => {
  const one = (st: unknown, who = "dept") => validatePlan(fixturePlan([[who, "/my", "a", { steps: [st] }]]));
  assert.ok(one({ seedAiJob: { card: "MG-1:1-2", unit: "SG-901", kind: "plan" } }).some((e) => e.includes("하나만")));
  assert.ok(one({ seedAiJob: { kind: "plan" } }).some((e) => e.includes("하나만")));
  assert.ok(one({ seedAiJob: { card: "MG-1 1-2", kind: "plan" } }).some((e) => e.includes("card")));
  assert.ok(one({ seedAiJob: { unit: "X-1", kind: "plan" } }).some((e) => e.includes("unit")));
  assert.ok(one({ seedAiJob: { card: "MG-1:1-2", kind: "outline" } }).some((e) => e.includes("kind")));
  assert.ok(one({ seedAiJob: { card: "MG-1:1-2", kind: "plan", phase: "done" } }).some((e) => e.includes("phase")));
  assert.ok(one({ seedAiJob: { card: "MG-1:1-2", kind: "plan", x: 1 } }).some((e) => e.includes("알 수 없는 키")));
  assert.ok(one("seedAiJob" as unknown).length > 0);
  assert.ok(one({ seedAiJob: "x" }).some((e) => e.includes("객체")));
  assert.ok(one({ seedAiJob: { card: "MG-1:1-2", kind: "plan" } }, "anon").some((e) => e.includes("로그인한 장면")));
});

test("seedAiJob 허용 kind는 lib/ai/jobs.ts JOB_KINDS의 feature와 같음", async () => {
  const { JOB_KINDS } = await import("../../lib/ai/jobs.ts");
  for (const [k, f] of Object.entries(AI_JOB_KINDS)) assert.equal(JOB_KINDS[k as keyof typeof JOB_KINDS].feature, f);
});

test("fixtures: assign 안의 카드만, 쓰는 단계는 fixtures 카드에만", () => {
  assert.ok(validatePlan(fixturePlan([["dept", "/my", "a"]], { fixtures: [["MG-9", "9-1"]] })).some((e) => e.includes("assign에 없는")));
  assert.ok(validatePlan(fixturePlan([["dept", "/my", "a"]], { fixtures: [] })).some((e) => e.includes("fixtures")));
  // fixtures 없이 쓰는 단계
  assert.ok(validatePlan({ shots: [["dept", `/my?peek=${UID}`, "a", { steps: [{ type: "." }] }]] }).some((e) => e.includes("fixtures 카드")));
  // 화면 주소의 카드가 fixtures가 아님 · 주소에 카드가 없음
  assert.ok(validatePlan(fixturePlan([["dept", "/my?peek={{uid:MG-1:1-2}}", "a", { steps: [{ type: "." }] }]])).some((e) => e.includes("fixtures 카드")));
  assert.ok(validatePlan(fixturePlan([["dept", "/my", "a", { steps: [{ upload: { target: { text: "x" }, file: "a.pdf" } }] }]])).some((e) => e.includes("fixtures 카드")));
  // 점검표: fixtures 밖 카드 · 같은 카드·점검월 두 번
  assert.ok(validatePlan(fixturePlan([["dept", "/my", "a", { steps: [{ seedInspection: { card: "MG-1:1-2" } }] }]])).some((e) => e.includes("fixtures에 없는")));
  const twice = { seedInspection: { card: "MG-1:1-1", period: "2026-11" } };
  assert.ok(validatePlan(fixturePlan([["dept", "/my", "a", { steps: [twice, twice] }]])).some((e) => e.includes("겹칩니다")));
});

test("planWrites·formatWrites: 계정·담당·작성본·점검표·자료·멈춤 조건", () => {
  const plan = fixturePlan([
    ["dept", `/my?peek=${UID}`, "edit", { steps: [{ type: "." }] }],
    ["dept", `/my?peek=${UID}`, "up", { steps: [{ upload: { target: { text: "x" }, file: "data/x/sample.pdf" } }] }],
    ["dept", "/my/inspections", "ins", { steps: [{ seedInspection: { card: "MG-1:1-1" } }] }],
  ]);
  const w = planWrites(plan, "2026-11");
  assert.deepEqual(w.accounts.map((a: { role: string }) => a.role), ["dept_user", "pmo"]);
  assert.deepEqual(w.assign, ["MG-1:1-1", "MG-1:1-2"]);
  assert.deepEqual(w.versions.map((v: { card: string }) => v.card), ["MG-1:1-1"]);
  assert.deepEqual(w.inspections, [{ card: "MG-1:1-1", period: "2026-11", shot: "ins" }]);
  assert.deepEqual(w.materials.map((m: { file: string }) => m.file), ["data/x/sample.pdf"]);
  assert.deepEqual(w.checkPeriods, ["2026-11"]);
  const text = formatWrites(w).join("\n");
  for (const s of ["운영 DB에 만들 것", "운영 DB에서 지울 것", "시작 전 멈춤 조건", "pdca-shot-dept@kca.kr", "MG-1:1-1 2026-11 보냄(sent)", "data/x/sample.pdf"]) assert.ok(text.includes(s), s);
  // 읽기만 하는 계획: 작성본·점검표·자료 없음
  const ro = planWrites({ shots: [["anon", "/login", "a"]] }, "2026-11");
  assert.deepEqual([ro.accounts.length, ro.versions.length, ro.inspections.length, ro.materials.length], [0, 0, 0, 0]);
});

test("cleanupTable: 머리 + 항목마다 한 줄", () => {
  const lines = cleanupTable([{ name: "점검표", made: 1, deleted: 1, left: 0 }, { name: "시험 계정", made: 2, deleted: 2, left: 0 }]);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /만든 것.*지운 것.*남은 것/);
  assert.match(lines[1], /^점검표\s+1\s+1\s+0$/);
});

const SHOTS = fileURLToPath(new URL("./shots.mjs", import.meta.url));
/** --plan-only 실행: DB 주소·키·DB_TARGET을 지운 환경 — DB 보호(guardProduction)나 DB 클라이언트에 닿으면 실패·다른 출력이 됨 */
function planOnly(plan: unknown) {
  const dir = mkdtempSync(join(tmpdir(), "shotplan-only-"));
  const f = join(dir, "p.json");
  writeFileSync(f, JSON.stringify(plan));
  const env = { ...process.env };
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "DB_TARGET", "E2E_BASE"]) delete env[k];
  return { dir, r: spawnSync(process.execPath, [SHOTS, `@${f}`, "--plan-only"], { env, encoding: "utf8" }) };
}

test("--plan-only: DB·브라우저 없이 검증 + 쓰기 미리보기만 하고 폴더도 안 만듦", () => {
  const out = join(tmpdir(), `shotplan-out-${process.pid}-${Date.now()}`);
  const { r } = planOnly({ ...fixturePlan([["dept", "/my/inspections", "ins", { steps: [{ seedInspection: { card: "MG-1:1-1" } }] }]]), out });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /캡처 계획 검증 통과: 1장/);
  assert.match(r.stdout, /운영 DB에 만들 것/);
  assert.doesNotMatch(r.stdout + r.stderr, /운영 DB\(DB_TARGET=production\)/);
  assert.equal(existsSync(out), false);
});

test("--plan-only: 계획 오류면 오류와 미리보기를 찍고 종료 코드 1", () => {
  const { r } = planOnly({ shots: [["dept", "/my", "a", { steps: [{ click: "확인했습니다" }] }]] });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /클릭 금지어/);
});

// 2판 계획(로컬 전용 data/ — 없으면 건너뜀): 검증 통과 + 그림마다 붉은 번호 수 = 원고 범례 행 수
const V2 = fileURLToPath(new URL("../../data/manual/dept-user/shots-plan-v2.json", import.meta.url));
test("2판 계획: 검증 통과, 번호 수 = 범례 행 수", { skip: !existsSync(V2) && "data/manual/dept-user/shots-plan-v2.json 없음" }, () => {
  const plan = loadPlan(`@${V2}`);
  assert.deepEqual(validatePlan(plan), []);
  const legend: Record<string, number> = { "1-1": 2, "1-2": 1, "2": 4, "3": 5, "4": 5, "5": 4, "6": 4, "7": 4, "8": 4, "10": 4, "11": 3 };
  const got = Object.fromEntries(plan.shots.map((s: [string, string, string, { marks: Array<{ n: number }> }]) => [s[2].replace(/-[a-z].*$/, ""), s[3].marks.length]));
  assert.deepEqual(got, legend);
  for (const s of plan.shots) assert.deepEqual(s[3].marks.map((m: { n: number }) => m.n), s[3].marks.map((_: unknown, i: number) => i + 1), s[2]);
});

// ── 영상 녹화 모드(video) ──
const vplan = (shots: unknown[], extra: Record<string, unknown> = {}) => ({ ...fixturePlan(shots), video: { out: "data/x/clips", speedup: { maxMs: 3000 } }, ...extra });
const vone = (steps: unknown[], opts: Record<string, unknown> = {}, path = `/my?peek=${UID}`) => validatePlan(vplan([["dept", path, "S1", { steps, ...opts }]]));

test("영상 모드: 새 단계(at·mark·unmark·hover·fakeClick·waitAi·scroll)와 stay는 통과", () => {
  const plan = vplan([
    ["dept", `/my?peek=${UID}`, "S13", {
      marks: [{ n: 1, target: { role: "radiogroup", name: "요청 종류" } }, { n: 2, target: { text: "x" } }],
      steps: [
        { at: 0.5 }, { mark: [1, 2] }, { hover: { role: "radio", name: "질문", exact: true } }, { fakeClick: { role: "button", name: "로그인 메일 받기" } },
        { scroll: { text: "인용한 근거" } }, { at: 4.2 }, { unmark: [2] }, { unmark: "all" },
        { waitAi: { until: { css: "[data-answer]" }, label: "AI 답", timeoutMs: 600000 } },
      ],
    }],
    ["dept", `/my?peek=${UID}`, "S14", { stay: true, steps: [{ wait: 100 }] }],
  ]);
  assert.deepEqual(validatePlan(plan), []);
});

test("영상 모드 단계는 video 없이는 거부, 모양 오류도 거부", () => {
  for (const st of [{ at: 1 }, { mark: [1] }, { unmark: "all" }, { hover: { text: "a" } }, { fakeClick: { text: "a" } }, { waitAi: { until: { text: "a" } } }, { scroll: { text: "a" } }]) {
    assert.ok(bad({ shots: [["dept", "/my", "a", { steps: [st], marks: [{ n: 1, target: { text: "a" } }] }]] }).some((e) => e.includes("영상 모드")), JSON.stringify(st));
  }
  assert.ok(vone([{ at: -1 }]).some((e) => e.includes("at")));
  assert.ok(vone([{ at: 3 }, { at: 2 }]).some((e) => e.includes("앞 at")));
  assert.ok(vone([{ mark: [] }]).some((e) => e.includes("mark")));
  assert.ok(vone([{ unmark: "some" }]).some((e) => e.includes("unmark")));
  assert.ok(vone([{ mark: [3] }], { marks: [{ n: 1, target: { text: "a" } }] }).some((e) => e.includes("marks에 없습니다")));
  assert.ok(vone([{ waitAi: { until: { text: "a" }, timeoutMs: 0 } }]).some((e) => e.includes("timeoutMs")));
  assert.ok(vone([{ waitAi: { label: "x" } }]).length > 0);
  assert.ok(vone([{ reload: true }]).some((e) => e.includes("reload")));
  assert.ok(vone([], { viewport: { width: 1440, height: 1500 } }).some((e) => e.includes("고정")));
  assert.ok(vone([], { full: true }).some((e) => e.includes("full")));
  assert.ok(validatePlan(vplan([["dept", "/my", "S1"]], { video: { out: "", speedup: { maxMs: -1, rate: 2 }, x: 1 } })).length >= 4);
});

test("stay: 영상 모드에서만, 바로 앞 장면과 who·path가 같아야 함", () => {
  assert.ok(validatePlan(vplan([["dept", "/my", "S1"], ["dept", "/my/report", "S2", { stay: true }]])).some((e) => e.includes("stay")));
  assert.ok(validatePlan(vplan([["dept", "/my", "S1"], ["pmo", "/my", "S2", { stay: true }]])).some((e) => e.includes("stay")));
  assert.ok(validatePlan(vplan([["dept", "/my", "S1", { stay: true }]])).some((e) => e.includes("stay")));
  assert.ok(bad({ shots: [["dept", "/my", "S1"], ["dept", "/my", "S2", { stay: true }]] }).some((e) => e.includes("영상 모드")));
});

test("허용 클릭: 허용 목록의 단추만 allow로 통과(실적 반영·질문 보내기·카드에 반영·다른 모양·확정(원장 반영)+취소)", () => {
  const ok = [
    [{ click: { role: "button", name: "실적 반영 요청", exact: true }, allow: "assist-send" }],
    [{ click: "질문 보내기", allow: "assist-send" }],
    [{ allow: "assist-send", click: "실적 반영 요청" }],
    [{ click: { role: "button", name: "카드에 반영", nth: 1 }, allow: "assist-apply" }],
    [{ click: "다른 모양", allow: "shape-open" }],
    [{ click: "확정(원장 반영)", allow: "confirm-open" }, { mark: [1] }, { fakeClick: { css: "dialog[open] button" } }, { click: "취소" }],
    [{ click: "확정(원장 반영)" }, { click: { role: "button", name: "취소", exact: true } }],
  ];
  for (const steps of ok) assert.deepEqual(vone(steps, { marks: [{ n: 1, target: { text: "a" } }] }), [], JSON.stringify(steps));
  // 허용 목록 이름이 「절대 금지」에 걸리지 않음
  for (const e of Object.values(VIDEO_ALLOW)) for (const n of e.names) assert.equal(neverClick(n), null, n);
});

test("허용 클릭 거부: 절대 금지 단추·목록 밖 이름·다른 사유 키·영상 모드 밖·css 대상", () => {
  const never = ["확정", "확인했습니다", "확정 취소", "구성안 만들기", "구성안 다시 만들기", "승인하고 집필", "구성안대로 집필", "자료 반영 고치기", "다른 모양으로", "로그인 메일 받기", "다시 받기", "기록 지우기", "삭제"];
  for (const name of never) {
    assert.ok(neverClick(name), name);
    for (const key of Object.keys(VIDEO_ALLOW)) assert.ok(vone([{ click: name, allow: key }]).some((e) => e.includes("allow로도")), `${key} ${name}`);
  }
  assert.ok(vone([{ click: "보완 점검 요청", allow: "assist-send" }]).some((e) => e.includes("허용하는 단추")));
  assert.ok(vone([{ click: "카드에 반영", allow: "assist-send" }]).some((e) => e.includes("허용하는 단추")));
  assert.ok(vone([{ click: "실적 반영 요청", allow: "anything" }]).some((e) => e.includes("사유 키")));
  assert.ok(vone([{ click: { css: "button.send" }, allow: "assist-send" }]).some((e) => e.includes("allow 클릭")));
  assert.ok(vone([{ click: { text: "실적 반영 요청" }, allow: "assist-send" }]).some((e) => e.includes("allow 클릭")));
  assert.ok(bad({ shots: [["dept", "/my", "a", { steps: [{ click: "실적 반영 요청", allow: "assist-send" }] }]] }).some((e) => e.includes("영상 모드")));
  // allow 없이는 지금처럼 금지어
  assert.ok(vone([{ click: "실적 반영 요청" }]).some((e) => e.includes("금지어")));
  assert.ok(vone([{ click: "카드에 반영" }]).some((e) => e.includes("금지어")));
});

test("「확정(원장 반영)」 뒤 같은 장면에 「취소」가 바로 이어지지 않으면 실패", () => {
  assert.ok(vone([{ click: "확정(원장 반영)", allow: "confirm-open" }]).some((e) => e.includes("취소")));
  assert.ok(vone([{ click: "확정(원장 반영)" }, { wait: 500 }]).some((e) => e.includes("취소")));
  assert.ok(vone([{ click: "확정(원장 반영)" }, { click: { text: "다른 곳" } }, { click: "취소" }]).some((e) => e.includes("취소")));
  assert.ok(vone([{ click: "확정(원장 반영)" }, { click: "취소하기" }]).some((e) => e.includes("취소")));
  // 장면이 나뉘면 앞 장면은 실패
  assert.ok(validatePlan(vplan([["dept", "/my", "S1", { steps: [{ click: "확정(원장 반영)" }] }], ["dept", "/my", "S2", { stay: true, steps: [{ click: "취소" }] }]])).some((e) => e.includes("취소")));
  // 스크린샷 모드는 예전대로(확인 창을 연 채 찍음)
  assert.deepEqual(bad({ shots: [["dept", "/my", "a", { steps: [{ click: "확정(원장 반영)" }] }]] }), []);
});

test("dblclick(직접 고침): Escape로 끝나야 하고 그 사이 글자 입력·클릭은 거부", () => {
  assert.deepEqual(vone([{ dblclick: { css: "[data-t]" } }, { wait: 800 }, { mark: [1] }, { key: "Escape" }], { marks: [{ n: 1, target: { text: "a" } }] }), []);
  assert.ok(vone([{ dblclick: { css: "[data-t]" } }, { wait: 800 }]).some((e) => e.includes("Escape")));
  assert.ok(vone([{ dblclick: { css: "[data-t]" } }, { type: "가" }, { key: "Escape" }]).some((e) => e.includes("type")));
  assert.ok(vone([{ dblclick: { css: "[data-t]" } }, { key: "a" }, { key: "Escape" }]).some((e) => e.includes("key")));
  assert.ok(vone([{ dblclick: { css: "[data-t]" } }, { click: { text: "밖" } }, { key: "Escape" }]).some((e) => e.includes("click")));
  assert.ok(bad({ shots: [["dept", "/my", "a", { steps: [{ dblclick: { css: "[data-t]" } }, { type: "가" }] }]] }).some((e) => e.includes("Escape")));
});

test("영상 모드 쓰기 규칙: 「카드에 반영」은 fixtures 카드 화면에서만, 로그인 전 화면의 type은 fixtures 없이 허용", () => {
  assert.ok(vone([{ click: "카드에 반영", allow: "assist-apply" }], {}, "/my?peek={{uid:MG-1:1-2}}").some((e) => e.includes("fixtures 카드")));
  assert.deepEqual(validatePlan({ video: {}, shots: [["anon", "/login", "S03", { steps: [{ click: { label: "기관 메일" } }, { type: "a@b.kr" }] }]] }), []);
  assert.ok(validatePlan({ shots: [["dept", "/my", "a", { steps: [{ type: "a" }] }]] }).some((e) => e.includes("fixtures 카드")));
});

test("planWrites·formatWrites(영상 모드): AI 기록·카드에 반영 작성본·허용 클릭 목록", () => {
  const plan = vplan([
    ["dept", `/my?peek=${UID}`, "S14", { steps: [{ click: "실적 반영 요청", allow: "assist-send" }] }],
    ["dept", `/my?peek=${UID}`, "S16", { stay: true, steps: [{ click: "카드에 반영", allow: "assist-apply" }] }],
  ]);
  const w = planWrites(plan, "2026-11");
  assert.deepEqual(w.ai, [{ name: "실적 반영 요청", shot: "S14" }]);
  assert.deepEqual(w.versions.map((v: { card: string; via?: string }) => [v.card, v.via]), [["MG-1:1-1", "카드에 반영"]]);
  const text = formatWrites(w).join("\n");
  assert.match(text, /AI 기록\(ai_requests·ai_results\): 만듦 — 「S14」 실적 반영 요청/);
  assert.match(text, /영상 모드 허용 클릭: 「S14」 실적 반영 요청\(assist-send/);
  assert.doesNotMatch(text, /만들지 않음\(요청·보내기/);
  // AI 허용 클릭이 없으면 예전 문구 그대로
  assert.match(formatWrites(planWrites({ shots: [["anon", "/login", "a"]] }, "2026-11")).join("\n"), /AI 기록\(ai_requests·ai_results\): 만들지 않음/);
});

test("remapTime: 대기 구간을 최대 maxMs로 고르게 줄이고 뒤 시각을 앞당김", () => {
  const waits = [{ from: 5000, to: 100000 }, { from: 101000, to: 102000 }];
  assert.equal(remapTime(1200, waits), 1200);
  assert.equal(remapTime(5000, waits), 5000);
  assert.equal(remapTime(52500, waits), 6500); // 95초 구간의 한가운데 → 3초 구간의 한가운데
  assert.equal(remapTime(100000, waits), 8000);
  assert.equal(remapTime(100500, waits), 8500);
  assert.equal(remapTime(101500, waits), 9500); // 1초 구간은 maxMs보다 짧아 그대로
  assert.equal(remapTime(110000, waits), 18000);
  assert.equal(remapTime(110000, waits, 0), 14000); // maxMs 0 = 대기 두 구간(95초·1초)을 통째로 뺌
  assert.equal(remapTime(3000, []), 3000);
});

test("finalizeEvents: 압축 뒤 t·대기 사건의 fromMs·toMs·rawMs", () => {
  const waits = [{ from: 5000, to: 100000 }];
  const ev = finalizeEvents([
    { t: 1200, kind: "click", label: "실적 반영", rect: { x: 1, y: 2, w: 3, h: 4 } },
    { kind: "wait", label: "AI 답", from: 5000, to: 100000 },
    { t: 101000, kind: "mark", n: 2, rect: { x: 0, y: 0, w: 1, h: 1 } },
  ], waits);
  assert.deepEqual(ev, [
    { t: 1200, kind: "click", label: "실적 반영", rect: { x: 1, y: 2, w: 3, h: 4 } },
    { t: 5000, kind: "wait", label: "AI 답", fromMs: 5000, toMs: 8000, rawMs: 95000 },
    { t: 9000, kind: "mark", n: 2, rect: { x: 0, y: 0, w: 1, h: 1 } },
  ]);
});

test("cfrFrames: 30fps 칸마다 그 시각까지 나온 마지막 프레임, 길이 = 끝 시각 × fps, 압축 반영", () => {
  const frames = [{ t: 40 }, { t: 100 }, { t: 2000 }];
  const p = cfrFrames(frames, 2100);
  assert.equal(p.length, 63);
  assert.deepEqual(p.slice(0, 5), [0, 0, 0, 1, 1]); // 첫 장(40ms)은 0초부터, 3번째 칸(100ms)부터 둘째 장
  assert.equal(p[59], 1);
  assert.equal(p[60], 2); // 2000ms = 60번째 칸
  // 1000~1900ms 대기를 300ms로: 끝 2100 → 1500, 셋째 장(2000) → 1400
  const map = (t: number) => remapTime(t, [{ from: 1000, to: 1900 }], 300);
  const q = cfrFrames(frames, 2100, map);
  assert.equal(q.length, 45);
  assert.equal(q[41], 1);
  assert.equal(q[42], 2);
  assert.deepEqual(cfrFrames([{ t: 0 }], 0), [0]);
});

test("--plan-only(영상 모드): 검증 + AI 기록 미리보기, DB·폴더 안 건드림", () => {
  const out = join(tmpdir(), `shotplan-vout-${process.pid}-${Date.now()}`);
  const { r } = planOnly(vplan([["dept", `/my?peek=${UID}`, "S14", { steps: [{ click: "실적 반영 요청", allow: "assist-send" }] }]], { video: { out } }));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /캡처 계획 검증 통과: 1장/);
  assert.match(r.stdout, /AI 기록\(ai_requests·ai_results\): 만듦/);
  assert.equal(existsSync(out), false);
  const bad2 = planOnly(vplan([["dept", "/my", "S1", { steps: [{ click: "확정(원장 반영)" }] }]]));
  assert.equal(bad2.r.status, 1);
  assert.match(bad2.r.stdout, /취소/);
});

// 영상 계획(로컬 전용 data/ — 없으면 건너뜀): 검증 통과
const VPLANS = ["record-plan-poc.json", "record-plan-anon.json"].map((f) => fileURLToPath(new URL(`../../data/manual/dept-user/video/${f}`, import.meta.url)));
for (const f of VPLANS) {
  test(`영상 계획 ${f.split("/").pop()}: 검증 통과`, { skip: !existsSync(f) && `${f} 없음` }, () => {
    assert.deepEqual(validatePlan(loadPlan(`@${f}`), { fileExists: (p: string) => existsSync(fileURLToPath(new URL(`../../${p}`, import.meta.url))) }), []);
  });
}

// ── 문장 기준 at·「다른 모양」 미리보기 허용(2026-11-12 추가) ──
const SENT = [{ i: 1, start: 0, end: 2880 }, { i: 2, start: 3230, end: 5550 }, { i: 3, start: 5900, end: 11820 }];
const voiced = (steps: unknown[], extra: Record<string, unknown> = {}) => ({ ...vplan([["dept", `/my?peek=${UID}`, "S13", { steps }]]), video: { voice: "data/x/tts", ...extra } });

test("resolveAt: 숫자는 그대로, { s, plus }는 그 문장 start + plus초, 없으면 null", () => {
  assert.equal(resolveAt(4.2, null), 4.2);
  assert.equal(resolveAt({ s: 2 }, SENT), 3.23);
  assert.ok(Math.abs(resolveAt({ s: 3, plus: 0.2 }, SENT)! - 6.1) < 1e-9);
  assert.equal(resolveAt({ s: 1, plus: -1 }, SENT), 0); // 0 밑으로는 안 감
  assert.equal(resolveAt({ s: 4 }, SENT), null);
  assert.equal(resolveAt({ s: 1 }, null), null);
});

test("문장 기준 at 검증: video.voice 필요, 나레이션 없음, 문장 번호 범위, 풀린 시각 순서", () => {
  const voice = (scene: string) => (scene === "S13" ? SENT : null);
  assert.deepEqual(validatePlan(voiced([{ at: { s: 1, plus: 0.3 } }, { at: { s: 3 } }, { at: 9 }]), { voice }), []);
  assert.ok(validatePlan({ ...voiced([{ at: { s: 1 } }]), video: {} }, { voice }).some((e) => e.includes("video.voice")));
  const missing = validatePlan(voiced([{ at: { s: 1 } }]), { voice: () => null });
  assert.ok(missing.some((e) => e.startsWith(NO_VOICE)), JSON.stringify(missing));
  assert.ok(validatePlan(voiced([{ at: { s: 5 } }]), { voice }).some((e) => e.includes("5번째 문장")));
  assert.ok(validatePlan(voiced([{ at: { s: 3 } }, { at: { s: 2 } }]), { voice }).some((e) => e.includes("앞 at")));
  assert.ok(validatePlan(voiced([{ at: { s: 0 } }]), { voice }).some((e) => e.includes("at.s")));
  assert.ok(validatePlan(voiced([{ at: { s: 1, plus: "x" } }]), { voice }).some((e) => e.includes("plus")));
  assert.ok(validatePlan(voiced([{ at: { s: 1, minus: 1 } }]), { voice }).some((e) => e.includes("알 수 없는 키")));
  // 나레이션을 읽는 함수가 없으면(직접 실행 검증) 모양만 봄
  assert.deepEqual(validatePlan(voiced([{ at: { s: 9 } }])), []);
});

test("허용 클릭 shape-preview: 「안 만들기」(뒤에 예상 시간이 붙음)만, 다시 만들기·적용 단추는 거부", () => {
  assert.deepEqual(vone([{ click: "안 만들기", allow: "shape-preview" }]), []);
  assert.ok(vone([{ click: "다시 만들기", allow: "shape-preview" }]).some((e) => e.includes("허용하는 단추")));
  assert.ok(vone([{ click: "이 모양으로 바꾸기", allow: "shape-preview" }]).some((e) => e.includes("allow로도")));
  assert.ok(vone([{ click: "안 만들기" }]).some((e) => e.includes("금지어")));
  const re = allowNamePattern(VIDEO_ALLOW["shape-preview"], "안 만들기") as RegExp;
  assert.ok(re.test("안 만들기 · 1~2분") && re.test("안 만들기"));
  assert.ok(!re.test("다시 만들기 · 1~2분") && !re.test("안 만들기요"));
  assert.equal(allowNamePattern(VIDEO_ALLOW["assist-send"], "질문 보내기"), "질문 보내기");
  assert.deepEqual(planWrites(vplan([["dept", `/my?peek=${UID}`, "S30", { steps: [{ click: "안 만들기", allow: "shape-preview" }] }]]), "2026-11").ai, [{ name: "안 만들기", shot: "S30" }]);
});

test("--plan-only: 나레이션이 없으면 경고만 하고 통과", () => {
  const { r } = planOnly({ ...voiced([{ at: { s: 1 } }]), video: { voice: "data/없는-폴더" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[경고\] 나레이션이 없어/);
  assert.match(r.stdout, /검증 통과: 1장/);
});
