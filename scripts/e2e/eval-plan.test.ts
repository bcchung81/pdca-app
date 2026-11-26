// 평가구분 e2e·캡처 계획(eval-plan.mjs)과 시험 데이터 도구(eval-fixtures.mjs·evals.mjs)의 정합 시험 — DB·브라우저·서버에 닿지 않음.
// 막는 회귀: ① 기대값 표가 앱의 판정(canReadEval·canManageEval·보기 목록)과 어긋남 ② 카드 화면 가드 목록이 앱과 어긋나 e2e가 새 가드를 빠뜨림
// ③ 시험 데이터를 만드는 표와 지우는 표가 일대일이 아니거나 FK 순서가 틀림 ④ 운영 DB 보호(guardProduction)가 새 시나리오 앞에서 빠짐 ⑤ 캡처 계획이 검증을 못 넘김.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import test from "node:test";
import { canManageEval, canReadEval } from "../../lib/evals/access.ts";
import { EVAL_KINDS, EVAL_KIND_PREFIX, EVAL_UNIT_ID, EVAL_YEAR as APP_YEAR, evalKindOfUnit } from "../../lib/evals/kinds.ts";
import { VIEW_ORDER } from "../../lib/tracks/views.ts";
import {
  ACTOR_OF, BATCH_ACTIONS, BATCH_TEST_YEAR, CARD_DOWNLOADS, CARD_PAGES, EVAL_E2E_ACCOUNTS, EVAL_E2E_UNITS, EVAL_VIEWS, EVAL_YEAR, PERMISSIONS, RESERVED_UNIT_ID, VIEWS, VIEW_SLUG,
  buildEvalShotPlan, evalLinks, expectAllowed, expectedVisibleKinds, headerKinds, headerViews,
} from "./eval-plan.mjs";
import { fieldsOfForm } from "./evals.mjs";
import { formatWrites, planWrites, validatePlan } from "./shot-plan.mjs";

const root = resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(join(root, f), "utf8");

// ── 계약: 앱의 평가구분 값과 같음 ────────────────────────────────────────────────────────────────────────
test("계약: 보기 네 값·평가구분·연도·지표 id 모양이 앱(lib/tracks·lib/evals)과 같음", () => {
  assert.deepEqual([...VIEWS], [...VIEW_ORDER]);
  assert.deepEqual([...EVAL_VIEWS], [...EVAL_KINDS]);
  assert.equal(EVAL_YEAR, APP_YEAR);
  assert.deepEqual(Object.keys(VIEW_SLUG).sort(), [...VIEWS].sort());
  assert.equal(new Set(Object.values(VIEW_SLUG)).size, 4);
});

test("시험 지표: 900번대 예약 id·앱의 id 모양·평가구분 접두와 맞고 평가내용 번호가 1부터 이어짐", () => {
  assert.equal(EVAL_E2E_UNITS.length, 2);
  for (const u of EVAL_E2E_UNITS) {
    assert.match(u.id, RESERVED_UNIT_ID);
    assert.match(u.id, EVAL_UNIT_ID);
    assert.equal(evalKindOfUnit(u.id), u.kind);
    assert.ok(u.id.startsWith(EVAL_KIND_PREFIX[u.kind as keyof typeof EVAL_KIND_PREFIX]));
    assert.deepEqual(u.evals.map((e: { no: number }) => e.no), u.evals.map((_: unknown, i: number) => i + 1));
    assert.equal(u.pages * 2, Math.floor(u.pages * 2), "0.5쪽 단위");
    assert.equal(u.evals.reduce((n: number, e: { pages: number }) => n + e.pages, 0), u.pages);
  }
  assert.deepEqual(new Set(EVAL_E2E_UNITS.map((u) => u.itemMode)), new Set(["criteria", "project"]), "두 방식 모두 시험");
  assert.ok(!RESERVED_UNIT_ID.test("SG-1") && !RESERVED_UNIT_ID.test("SG-10") && !RESERVED_UNIT_ID.test("CE-901"), "운영 지표 번호와 겹치지 않음");
});

test("시험 계정: pdca-e2e-ev- 접두·평가담당 종류·팀(평가담당은 팀 필요)", () => {
  for (const [k, a] of Object.entries(EVAL_E2E_ACCOUNTS)) {
    assert.match(a.email, /^pdca-e2e-ev-[a-z]+@kca\.kr$/, k);
    assert.ok(k in ACTOR_OF, `${k} 행위자 대응`);
    if (a.kinds.length) assert.ok(a.team, `${k}: 평가담당은 팀이 있어야 함`);
  }
  assert.equal(EVAL_E2E_ACCOUNTS.noTeam.team, null);
  assert.deepEqual(EVAL_E2E_ACCOUNTS.mgr.kinds, ["동반성장"]);
  assert.deepEqual(EVAL_E2E_ACCOUNTS.mgrCe.kinds, ["기관장평가"]);
  assert.equal(new Set(Object.values(EVAL_E2E_ACCOUNTS).map((a) => a.email)).size, Object.keys(EVAL_E2E_ACCOUNTS).length);
});

// ── 보기 규칙: 기대값 표 = 앱의 판정 ──────────────────────────────────────────────────────────────────────
test("보기 기대값: 역할 3 × 지표 있는 평가구분 × 평가담당 전수가 앱의 canReadEval과 같음", () => {
  const subsets = (): string[][] => [[], ["기관장평가"], ["동반성장"], ["기관장평가", "동반성장"]];
  for (const role of ["dept_user", "pmo", "admin"] as const)
    for (const unitKinds of subsets())
      for (const managerKinds of subsets()) {
        const want = EVAL_KINDS.filter((k) => canReadEval({ role, hasTeam: true }, managerKinds.includes(k), unitKinds.includes(k)));
        assert.deepEqual(expectedVisibleKinds({ role, unitKinds, managerKinds }), want, `${role} 지표 ${unitKinds} 평가담당 ${managerKinds}`);
      }
  // 지표가 없으면 누구에게도 안 보임
  for (const role of ["dept_user", "pmo", "admin"] as const) assert.deepEqual(expectedVisibleKinds({ role, unitKinds: new Set(), managerKinds: EVAL_KINDS }), []);
  // Set도 받음
  assert.deepEqual(expectedVisibleKinds({ role: "pmo", unitKinds: new Set(["동반성장"]) }), ["동반성장"]);
});

test("머리띠·링크 읽기: 단추(aria-label)·선택 상자 option에서 보기 이름을 뽑음", () => {
  const html = '<div role="group" aria-label="트랙"><button aria-label="경영관리">x</button><button aria-label="주요사업">y</button><button aria-label="동반성장">z</button></div><select aria-label="트랙"><option value="동반성장">동반성장</option></select><a href="/evals">지표 초안</a><a href="/evals/settings?tab=kind#x">설정</a><a href="/cards">원장</a>';
  assert.deepEqual(headerViews(html), ["경영관리", "주요사업", "동반성장"]);
  assert.deepEqual(headerKinds(html), ["동반성장"]);
  assert.deepEqual(evalLinks(html), ["/evals", "/evals/settings?tab=kind"]);
  assert.deepEqual(headerViews('<div role="group" aria-label="트랙"><button aria-label="경영관리">a</button><button aria-label="주요사업">b</button></div>'), ["경영관리", "주요사업"]);
  assert.deepEqual(evalLinks("<a href='/cards'>"), []);
});

// ── 권한 표(핸드오프 §4.6) = 앱의 판정 ─────────────────────────────────────────────────────────────────────
const ACTOR_INPUT = {
  mgr: [{ role: "dept_user", hasTeam: true } as const, true],
  pmo: [{ role: "pmo", hasTeam: false } as const, false],
  admin: [{ role: "admin", hasTeam: false } as const, false],
  other: [{ role: "dept_user", hasTeam: true } as const, false],
} as const;

test("권한 기대값: 쓰는 행위는 canManageEval, 읽는 행위는 canReadEval과 같음(행위자 4 × 확정 여부)", () => {
  for (const actor of ["mgr", "pmo", "admin", "other"] as const) {
    const [a, assigned] = ACTOR_INPUT[actor];
    for (const action of ["editSettings", "match", "uploadMaterial", "confirm"]) assert.equal(expectAllowed(actor, action), canManageEval(a, assigned), `${actor} ${action}`);
    for (const action of ["readDraft", "readMaterial"]) assert.equal(expectAllowed(actor, action), canReadEval(a, assigned, true), `${actor} ${action}`);
    assert.equal(expectAllowed(actor, "writeDraft"), canManageEval(a, assigned), `${actor} 확정 전 초안 쓰기`);
    assert.equal(expectAllowed(actor, "writeDraft", { confirmed: true }), false, `${actor} 확정 중 초안 쓰기는 누구도 못 함`);
  }
  assert.deepEqual(Object.entries(PERMISSIONS.grantManager).filter(([, v]) => v).map(([k]) => k), ["admin"], "평가담당 부여는 관리자만");
  assert.throws(() => expectAllowed("mgr", "없는행위"), /모르는 권한/);
});

test("권한 표 모양: 행위 8개 × 행위자 4(성과관리팀은 읽기만)", () => {
  assert.equal(Object.keys(PERMISSIONS).length, 8);
  for (const row of Object.values(PERMISSIONS)) assert.deepEqual(Object.keys(row), ["mgr", "pmo", "admin", "other"]);
  for (const [action, row] of Object.entries(PERMISSIONS)) if (!/^read/.test(action)) assert.equal(row.pmo, false, `성과관리팀은 ${action}을 못 씀`);
});

// ── 카드 화면 가드 목록 = 앱의 가드(guard-static.test.ts가 쓰는 정의와 같은 식) ────────────────────────────────
function sources(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") ? [] : sources(rel);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [relative(root, join(root, rel))] : [];
  });
}
const appFiles = sources("app/(app)");
const routeOf = (f: string) => "/" + f.replace(/^app\/\(app\)\//, "").replace(/\/?(page\.tsx|route\.ts|actions\.ts)$/, "");

test("가드 목록: 안내 화면 12·404 내려받기 3이 앱의 가드와 같음", () => {
  const pages = appFiles.filter((f) => f.endsWith("page.tsx") && /if \(!\(await getCardTrack\(\)\)\) return <CardTrackOnly/.test(read(f))).map(routeOf).sort();
  assert.deepEqual(pages, [...CARD_PAGES].sort());
  assert.equal(CARD_PAGES.length, 12);
  const routes = appFiles.filter((f) => f.endsWith("route.ts") && read(f).includes('if (!(await getCardTrack())) return new Response("Not Found", { status: 404 });')).map(routeOf).sort();
  assert.deepEqual(routes, [...CARD_DOWNLOADS].sort());
  assert.equal(CARD_DOWNLOADS.length, 3);
});

test("가드 목록: 일괄 쓰기 액션 4개가 앱의 거절 가드와 같고 인자는 아무 것도 못 바꿈", () => {
  const found: Array<{ dir: string; name: string }> = [];
  for (const f of appFiles.filter((x) => x.endsWith("actions.ts"))) {
    const src = read(f);
    const lines = src.split("\n");
    lines.forEach((line, i) => {
      if (!line.includes("if (!(await getCardTrack())) return { ok: false, message: CARD_TRACK_ONLY_MSG };")) return;
      for (let j = i; j >= 0; j--) {
        const m = /^export async function (\w+)/.exec(lines[j]);
        if (m) { found.push({ dir: routeOf(f), name: m[1] }); break; }
      }
    });
  }
  assert.deepEqual(found.map((x) => x.name).sort(), BATCH_ACTIONS.map((a) => a.name).sort());
  for (const a of BATCH_ACTIONS) assert.ok(a.path.startsWith(found.find((x) => x.name === a.name)!.dir), `${a.name} 화면 주소`);
  // 인자: 가드가 없어도 바꾸는 것이 없음
  const byName = Object.fromEntries(BATCH_ACTIONS.map((a) => [a.name, a.args]));
  assert.deepEqual(byName.setFixedLock, [[], true], "빈 과제 목록");
  assert.deepEqual(byName.sendAllDrafts, ["1999-01"], "없는 점검월");
  assert.deepEqual(byName.prepareReports, [BATCH_TEST_YEAR]);
  assert.deepEqual(byName.buildReportOutline, [BATCH_TEST_YEAR, false]);
  assert.equal(BATCH_TEST_YEAR, 1999);
});

// ── 시험 데이터 도구: 만드는 표 = 지우는 표, FK 순서 ──────────────────────────────────────────────────────────
test("시험 데이터: 만드는 표가 모두 지우는 쪽에 있고 지우는 순서가 FK(restrict)를 지킴", () => {
  const src = read("scripts/e2e/eval-fixtures.mjs");
  const remove = src.slice(src.indexOf("export async function removeEvalFixtures"));
  for (const t of ["eval_units", "eval_unit_settings", "eval_kind_settings", "eval_managers", "eval_unit_drafts", "eval_unit_draft_edits", "eval_unit_cards", "eval_materials", "access_events"]) assert.ok(remove.includes(`"${t}"`), `${t} 지우기`);
  for (const t of ["eval_units", "eval_unit_settings", "eval_kind_settings", "eval_managers"]) assert.ok(src.slice(0, src.indexOf("export async function removeEvalFixtures")).includes(`from("${t}")`), `${t} 만들기`);
  const at = (t: string) => remove.indexOf(`"${t}"`);
  // 지표(restrict)를 가리키는 표를 먼저: 고치기 이력 → 초안 → 매칭 → 자료 → 지표 설정 → 지표 → 평가구분 설정, 평가담당 → 권한 변경 기록
  const order = ["eval_unit_draft_edits", "eval_unit_drafts", "eval_unit_cards", "eval_materials", "eval_unit_settings", "eval_units"].map(at);
  assert.deepEqual([...order].sort((a, b) => a - b), order, "지표를 가리키는 표가 지표보다 먼저 지워짐");
  assert.ok(at("eval_managers") < at("access_events"), "평가담당을 지우며 생기는 기록까지 지움");
  // 초안은 근거 파일 잠금(트리거)보다 먼저 — 서비스 키로도 확정 초안의 근거 자료 행은 못 지움
  assert.ok(at("eval_unit_drafts") < at("eval_materials"));
  // 시험 지표만 지움: 모든 지표 지우기는 예약 id 목록(IDS) 조건
  assert.match(src, /const IDS = EVAL_E2E_UNITS\.map\(\(u\) => u\.id\)/);
  assert.ok(!/\.delete\(\)\s*\.neq|delete\(\)\.not\(/.test(src), "조건 없는 지우기 없음");
});

test("시험 데이터 도구: DB 연결을 직접 만들지 않고 모듈 바깥에서 아무 것도 실행하지 않음", () => {
  for (const f of ["scripts/e2e/eval-fixtures.mjs", "scripts/e2e/evals.mjs", "scripts/e2e/eval-plan.mjs"]) {
    const src = read(f);
    assert.ok(!/createClient\(/.test(src), `${f}: 클라이언트를 만들지 않음(부르는 쪽이 준 것만 씀)`);
    assert.ok(!/process\.exit\(/.test(src), `${f}: 프로세스를 끝내지 않음`);
    assert.ok(!/^await /m.test(src), `${f}: 모듈 바깥에서 await 실행 없음`);
    assert.ok(!/process\.env\./.test(src), `${f}: 환경변수를 읽지 않음`);
  }
});

// ── 운영 DB 보호가 새 시나리오 앞에서 그대로 걸림(정적) ───────────────────────────────────────────────────────
test("guardProduction: pnpm e2e는 DB 연결·평가구분 시나리오보다 앞, e2e:shots는 시험 데이터를 만들기보다 앞", () => {
  const run = read("scripts/e2e/run.mjs");
  const g = run.indexOf('guardProduction("e2e")');
  assert.ok(g > 0);
  assert.ok(g < run.indexOf("createClient("), "run.mjs: 가드 → DB 클라이언트");
  const first = run.indexOf("runEvalScenarios(evalCtx)");
  assert.ok(g < first && first === run.indexOf("await runEvalScenarios(evalCtx);".replace("await ", "")), "run.mjs: 가드 → 시나리오 호출");
  assert.ok(run.indexOf('process.argv.includes("--evals-only")') > g, "--evals-only도 가드 뒤");
  assert.equal(run.split("runEvalScenarios(evalCtx)").length - 1, 2, "--evals-only 한 곳 + 평소 흐름 끝 한 곳");
  const shots = read("scripts/e2e/shots.mjs");
  const sg = shots.indexOf('guardProduction("e2e:shots")');
  assert.ok(sg > shots.indexOf('process.argv.includes("--plan-only")'), "미리보기(--plan-only)는 가드 앞에서 DB에 닿지 않고 끝남");
  for (const needle of ["createClient(", "createEvalFixtures(admin", "staleEvalFixtures(admin", "removeEvalFixtures(admin"]) assert.ok(shots.indexOf(needle) > sg, `shots.mjs: 가드 → ${needle}`);
  assert.ok(shots.indexOf("buildEvalShotPlan(") < sg, "계획 만들기는 DB에 안 닿는 순수 함수라 가드 앞");
});

// ── 캡처 계획 ─────────────────────────────────────────────────────────────────────────────────────────────
test("캡처 계획(cards): 검증 통과·시험 데이터 없음·두 카드 트랙을 장면마다 쿠키로 바꿈", () => {
  const plan = buildEvalShotPlan("cards");
  assert.deepEqual(validatePlan(plan), []);
  assert.equal("evals" in plan, false);
  assert.deepEqual(new Set(plan.shots.map((s: unknown[]) => (s[3] as { track: string }).track)), new Set(["경영관리", "주요사업"]));
  const w = planWrites(plan, "2026-11");
  assert.equal("evals" in w, false, "평가구분 데이터를 만들지 않음");
  assert.ok(!formatWrites(w).join("\n").includes("평가구분"), "기존 계획의 만들 것 목록은 그대로");
  assert.ok(plan.shots.every((s: unknown[]) => s[0] !== "evalmgr"));
});

test("캡처 계획(full): 검증 통과·4 보기 × 역할·평가담당 계정과 더미 지표를 만들고 끝에 지운다고 적음", () => {
  const plan = buildEvalShotPlan("full", { out: "tmp/x" });
  assert.deepEqual(validatePlan(plan), []);
  assert.equal(plan.evals, true);
  assert.equal(plan.out, "tmp/x");
  const views = new Set(plan.shots.map((s: unknown[]) => (s[3] as { track: string }).track));
  assert.deepEqual([...views].sort(), [...VIEWS].sort(), "네 보기");
  const sgWho = new Set(plan.shots.filter((s: unknown[]) => (s[3] as { track: string }).track === "동반성장").map((s: unknown[]) => s[0]));
  assert.deepEqual([...sgWho].sort(), ["admin", "dept", "evalmgr", "pmo"], "동반성장 보기는 관리자·성과관리팀·평가담당·평가담당 아닌 부서 담당자");
  for (const p of ["/evals", "/evals?match=SG-902", "/evals/SG-901", "/evals/SG-902?unit=1", "/evals/SG-901?match=1", "/evals/SG-901?files=1", "/evals/settings"]) assert.ok(plan.shots.some((s: unknown[]) => s[1] === p), p);
  assert.ok(plan.shots.every((s: unknown[]) => !String(s[1]).includes("tab=")), "옛 설정 탭 주소를 찍지 않음");
  assert.ok(plan.shots.some((s: unknown[]) => s[1] === "/users" && s[0] === "admin"), "「사용자」 평가담당 체크");
  const w = planWrites(plan, "2026-11");
  assert.deepEqual(w.evals, { units: ["SG-901", "SG-902"], kinds: ["동반성장"], manager: { email: "pdca-shot-evalmgr@kca.kr", kind: "동반성장" } });
  assert.ok(w.accounts.some((a: { email: string; evalKinds?: string[] }) => a.email === "pdca-shot-evalmgr@kca.kr" && a.evalKinds?.[0] === "동반성장"));
  const text = formatWrites(w).join("\n");
  assert.match(text, /SG-901, SG-902/);
  assert.match(text, /평가담당 동반성장/);
  assert.match(text, /시험 지표·설정 행·평가담당·권한 변경 기록/);
  assert.ok(new Set(plan.shots.map((s: unknown[]) => s[2])).size === plan.shots.length, "장면 이름이 겹치지 않음");
  assert.throws(() => buildEvalShotPlan("all"), /cards·full/);
});

test("캡처 계획 검증: evals·evalmgr·opts.track 규칙", () => {
  const ok = { shots: [["admin", "/dashboard", "a", { track: "주요사업" }], ["pmo", "/cards", "b", { track: "동반성장" }]] };
  assert.deepEqual(validatePlan(ok), []);
  assert.match(validatePlan({ shots: [["admin", "/dashboard", "a", { track: "없는보기" }]] }).join("\n"), /track: 경영관리·주요사업·기관장평가·동반성장 중 하나/);
  assert.match(validatePlan({ shots: [["admin", "/dashboard", "a", { track: "주요사업" }], ["pmo", "/cards", "b"]] }).join("\n"), /shots\[1\]: opts\.track가 없습니다/);
  assert.deepEqual(validatePlan({ shots: [["anon", "/login", "a", { track: "주요사업" }], ["anon", "/login", "b"]] }), [], "로그인 안 한 장면은 보기를 안 적어도 됨");
  assert.match(validatePlan({ evals: false, shots: [["admin", "/dashboard", "a"]] }).join("\n"), /evals는 true여야/);
  assert.match(validatePlan({ shots: [["evalmgr", "/evals", "a"]] }).join("\n"), /evalmgr 계정은 계획에 evals: true/);
  assert.deepEqual(validatePlan({ evals: true, shots: [["evalmgr", "/evals", "a"]] }), []);
  // 기존 계획(보기 옵션 없음)은 그대로 통과
  assert.deepEqual(validatePlan({ shots: [["dept", "/my", "a"], ["pmo", "/cards", "b"]] }), []);
});

// ── 서버 액션 폼 읽기 ─────────────────────────────────────────────────────────────────────────────────────
test("fieldsOfForm: 숨은 서버 액션 칸·입력·textarea를 모으고 단추·체크 칸은 뺌, 없으면 null", () => {
  const html = '<form action="x"><input type="hidden" name="$ACTION_REF_1"/><input type="hidden" name="unit" value="SG-901"/><input name="pages" value="2.5"/><textarea name="guide">지침 &amp; 글</textarea><input type="submit" name="go" value="저장"/><input type="checkbox" name="c" value="1"/></form><form><input name="other" value="1"/></form>';
  assert.deepEqual(fieldsOfForm(html, "pages"), [["$ACTION_REF_1", ""], ["unit", "SG-901"], ["pages", "2.5"], ["guide", "지침 & 글"]]);
  assert.equal(fieldsOfForm(html, "nothing"), null);
  assert.deepEqual(fieldsOfForm(html, "other"), [["other", "1"]]);
});

// ── shots.mjs --evals: 계획 미리보기는 DB·브라우저에 안 닿고, 실행은 운영 DB 보호가 시험 데이터 앞에서 멈춤 ───────────────
const SHOTS = join(root, "scripts/e2e/shots.mjs");
const cleanEnv = () => {
  const env = { ...process.env };
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "DB_TARGET", "E2E_BASE"]) delete env[k];
  return env;
};

test("shots.mjs --evals=full --plan-only: 검증 통과·평가구분 시험 데이터 미리보기, DB 안 닿음", () => {
  const r = spawnSync(process.execPath, [SHOTS, "--evals=full", "--plan-only"], { env: cleanEnv(), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /캡처 계획 검증 통과: \d+장/);
  assert.match(r.stdout, /평가구분 시험 지표\(eval_units \+ eval_unit_settings\) 2: SG-901, SG-902/);
  assert.match(r.stdout, /pdca-shot-evalmgr@kca\.kr\(부서 담당자 · 검사기획팀 · 평가담당 동반성장\)/);
  assert.doesNotMatch(r.stdout + r.stderr, /운영 DB\(DB_TARGET=production\)/);
});

test("shots.mjs --evals=cards --plan-only: 평가구분 데이터 줄 없음(두 카드 트랙 캡처만)", () => {
  const r = spawnSync(process.execPath, [SHOTS, "--evals=cards", "--plan-only"], { env: cleanEnv(), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /캡처 계획 검증 통과/);
  assert.doesNotMatch(r.stdout, /평가구분 시험 지표/);
});

test("shots.mjs --evals=틀림: 계획을 못 만들면 DB에 닿기 전에 멈춤", () => {
  const r = spawnSync(process.execPath, [SHOTS, "--evals=all", "--plan-only"], { env: cleanEnv(), encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /cards·full/);
});

test("shots.mjs --evals=full(미리보기 아님): DB_TARGET 비어 있으면 운영 DB 보호가 시험 데이터를 만들기 전에 멈춤", () => {
  const r = spawnSync(process.execPath, [SHOTS, "--evals=full"], { env: cleanEnv(), encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /운영 DB\(DB_TARGET=production\)에서는 실행하지 않습니다/);
  assert.doesNotMatch(r.stdout, /평가구분 시험 데이터를 만듦/);
});
