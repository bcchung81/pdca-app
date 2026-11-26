// 평가구분(기관장평가·동반성장) e2e·캡처 계획 — 순수 모듈(DB·브라우저·환경변수 없음). 시나리오 실행은 evals.mjs, 시험 데이터는 eval-fixtures.mjs.
// 근거: docs/plan/동반성장-비계량-구현계획-2026-11-23.md §3.1(보기 규칙)·§7.5, 핸드오프 §4.6(역할별 권한 표)·§5.1.
// 기대값은 앱 코드가 아니라 이 표에서 따로 적고, eval-plan.test.ts가 앱의 판정(lib/evals/access.ts canManageEval 등)과 대조합니다.

/** 머리띠 보기 네 값(lib/tracks/views.ts VIEW_ORDER와 같음 — 시험이 대조) */
export const VIEWS = ["경영관리", "주요사업", "기관장평가", "동반성장"];
export const EVAL_VIEWS = ["기관장평가", "동반성장"];
export const VIEW_SLUG = { 경영관리: "mg", 주요사업: "biz", 기관장평가: "ce", 동반성장: "sg" };
export const EVAL_YEAR = 2026;
/** 시험 데이터를 넣는 팀(기존 e2e와 같음 — 시험 계정은 팀이 있어야 평가담당이 됨) */
export const EVAL_E2E_TEAM = "검사기획팀";

/** e2e 시험 계정(끝에 지움). mgr = 동반성장 평가담당, mgrCe = 기관장평가 평가담당(= 동반성장에서는 「그 밖의 사용자」), dept = 평가담당 아닌 부서 담당자 */
export const EVAL_E2E_ACCOUNTS = {
  admin: { email: "pdca-e2e-ev-admin@kca.kr", role: "admin", team: null, kinds: [] },
  pmo: { email: "pdca-e2e-ev-pmo@kca.kr", role: "pmo", team: null, kinds: [] },
  mgr: { email: "pdca-e2e-ev-mgr@kca.kr", role: "dept_user", team: EVAL_E2E_TEAM, kinds: ["동반성장"] },
  mgrCe: { email: "pdca-e2e-ev-mgrce@kca.kr", role: "dept_user", team: EVAL_E2E_TEAM, kinds: ["기관장평가"] },
  dept: { email: "pdca-e2e-ev-dept@kca.kr", role: "dept_user", team: EVAL_E2E_TEAM, kinds: [] },
  // 팀이 없는 부서 계정 — 평가담당 지정이 거절돼야 하는 대상(로그인하지 않음)
  noTeam: { email: "pdca-e2e-ev-noteam@kca.kr", role: "dept_user", team: null, kinds: [] },
};
/** 행위자 이름 → 권한 표의 행위자(mgrCe·dept·noTeam은 모두 「그 밖의 사용자」) */
export const ACTOR_OF = { admin: "admin", pmo: "pmo", mgr: "mgr", mgrCe: "other", dept: "other", noTeam: "other" };
export const EVAL_E2E_EMAIL_LIKE = "pdca-e2e-ev-%";

/**
 * 더미 지표 2개 — 운영 지표(SG-1…)와 안 겹치는 900번대(이 범위는 e2e 전용 — 시작 때 남은 것은 지움).
 * 하나는 평가 기준 방식(criteria), 하나는 평가내용 = 사업 방식(project). 값은 모두 가상.
 */
export const RESERVED_UNIT_ID = /^SG-9[0-9]{2}$/;
export const EVAL_E2E_UNITS = [
  {
    id: "SG-901",
    kind: "동반성장",
    name: "더미 지표 가",
    pages: 2,
    itemMode: "criteria",
    evals: [{ no: 1, title: "더미 평가내용 가", pages: 2, pagesRaw: "2쪽", themes: ["더미 대주제"], note: "", points: ["더미 착안 하나"] }],
  },
  {
    id: "SG-902",
    kind: "동반성장",
    name: "더미 지표 나",
    pages: 4,
    itemMode: "project",
    evals: [1, 2].map((no) => ({ no, title: `더미 평가내용 ${no}`, pages: 2, pagesRaw: "2쪽", themes: [], note: "", points: [] })),
  },
];
export const unitIdsOf = (kind) => EVAL_E2E_UNITS.filter((u) => u.kind === kind).map((u) => u.id);

// ── 보기 규칙(계획 §3.1): 보이는 평가구분 = 그 해 쓰는 지표가 있고 내가 읽을 수 있는 것 ──────────────────────────────
/**
 * 그 사용자에게 머리띠에 보여야 하는 평가구분. role = dept_user·pmo·admin, unitKinds = 지표(active)가 있는 평가구분,
 * managerKinds = 내가 평가담당인 평가구분(팀 있는 활성 계정). 성과관리팀·관리자는 평가담당이 아니어도 봄
 */
export function expectedVisibleKinds({ role, unitKinds, managerKinds = /** @type {readonly string[]} */ ([]) }) {
  const has = (set, k) => (set instanceof Set ? set.has(k) : set.includes(k));
  return EVAL_VIEWS.filter((k) => has(unitKinds, k) && (role === "pmo" || role === "admin" || has(managerKinds, k)));
}

/** 머리띠(트랙 전환)에 그려진 보기 이름들 — 단추 aria-label과 좁은 폭 선택 상자 option(VIEWS 순) */
export function headerViews(html) {
  const found = new Set();
  for (const m of String(html).matchAll(/aria-label="(경영관리|주요사업|기관장평가|동반성장)"/g)) found.add(m[1]);
  for (const m of String(html).matchAll(/<option[^>]*value="(경영관리|주요사업|기관장평가|동반성장)"/g)) found.add(m[1]);
  return VIEWS.filter((v) => found.has(v));
}
export const headerKinds = (html) => headerViews(html).filter((v) => EVAL_VIEWS.includes(v));
/** 메뉴·화면 속 /evals 링크(평가구분 보기의 메뉴 「지표 초안」·「설정」과 안내 화면의 「지표 초안으로」) */
export function evalLinks(html) {
  return [...new Set([...String(html).matchAll(/href="(\/evals[^"#]*)[^"]*"/g)].map((m) => m[1]))].sort();
}

// ── 카드 트랙 화면 가드(계획 §3.1·핸드오프 §4.5): 평가구분 보기에서 열면 안내·404·거절 ───────────────────────────────
/** 안내 화면(CardTrackOnly)이 막는 카드 화면 12개 — eval-plan.test.ts가 앱의 가드 목록과 대조 */
export const CARD_PAGES = ["/cards", "/dashboard", "/inspections", "/inspections/summary", "/knowledge", "/my", "/my/inspections", "/my/report", "/reports", "/reports/business", "/reports/cards", "/reports/outline"];
/** 평가구분 보기에서 404여야 하는 내려받기 3개 */
export const CARD_DOWNLOADS = ["/cards/export", "/inspections/export", "/inspections/summary/md"];
/**
 * 평가구분 보기에서 거절 문구(CARD_TRACK_ONLY_MSG)여야 하는 일괄 쓰기 액션 4개(파일 3개). 인자는 아무 것도 못 바꾸게 고름 —
 * 가드가 없어도 빈 목록(setFixedLock)·없는 점검월(sendAllDrafts)·1999년(prepareReports·buildReportOutline — 만들어지면 끝에 지움)에만 닿음
 */
export const BATCH_ACTIONS = [
  { path: "/cards", name: "setFixedLock", args: [[], true] },
  { path: "/inspections", name: "sendAllDrafts", args: ["1999-01"] },
  { path: "/reports", name: "prepareReports", args: [1999] },
  { path: "/reports/outline", name: "buildReportOutline", args: [1999, false] },
];
export const BATCH_TEST_YEAR = 1999;
export const CARD_ONLY_MSG = /과제 트랙/;
/** 안내 화면에 있는 글 */
export const CARD_ONLY_TEXT = "이 화면은 과제 트랙에서 씁니다.";

// ── 권한(핸드오프 §4.6) ──────────────────────────────────────────────────────────────────────────────────
/** 행위자: mgr = 그 평가구분의 평가담당, pmo = 성과관리팀, admin = 관리자, other = 그 밖(평가담당 아닌 부서 담당자·다른 평가구분 평가담당) */
export const ACTORS = ["mgr", "pmo", "admin", "other"];
/** 행위 → 행위자별 가능 여부. "beforeConfirm" = 확정 전에만 가능 */
export const PERMISSIONS = {
  readDraft: { mgr: true, pmo: true, admin: true, other: false },
  writeDraft: { mgr: "beforeConfirm", pmo: false, admin: "beforeConfirm", other: false },
  confirm: { mgr: true, pmo: false, admin: true, other: false },
  editSettings: { mgr: true, pmo: false, admin: true, other: false },
  match: { mgr: true, pmo: false, admin: true, other: false },
  uploadMaterial: { mgr: true, pmo: false, admin: true, other: false },
  readMaterial: { mgr: true, pmo: true, admin: true, other: false },
  grantManager: { mgr: false, pmo: false, admin: true, other: false },
};
/** 행위가 허용돼야 하면 true. confirmed = 지표 초안이 확정된 상태 */
export function expectAllowed(actor, action, { confirmed = false } = {}) {
  const v = PERMISSIONS[action]?.[actor];
  if (v === undefined) throw new Error(`모르는 권한 항목: ${actor}·${action}`);
  return v === "beforeConfirm" ? !confirmed : v;
}

// ── 캡처 계획(pnpm e2e:shots --evals=cards|full) ──────────────────────────────────────────────────────────
/** 카드 트랙 주요 화면(전후 대조용 — 두 트랙 모두, 쿠키 pdca_track을 바꿔 찍음) */
export const BASELINE_SCREENS = {
  pmo: ["/dashboard", "/cards", "/inspections", "/inspections/summary", "/links", "/reports", "/reports/outline", "/knowledge"],
  dept: ["/my", "/my/inspections", "/my/report"],
  admin: ["/users"],
};
/** 평가구분 화면: 지표 목록(+ 과제 매칭 옆 창)·지표 초안(둘)·작업대 옆 창(지침·지표 설정·과제 매칭·자료)·설정(평가구분 공통) — 2026-11-26 화면 흐름 통합·작업대를 경평 초안 틀로 */
export const EVAL_SCREENS = ["/evals", "/evals?match=SG-902", "/evals/SG-901", "/evals/SG-902", "/evals/SG-901?guide=1", "/evals/SG-902?unit=1", "/evals/SG-901?match=1", "/evals/SG-901?files=1", "/evals/settings"];
const slugOf = (path) => path.replace(/^\//, "").replace(/[?&=]/g, "-").replace(/\//g, "-") || "home";

const shot = (view, who, path, extra = {}, name = `${VIEW_SLUG[view]}-${who}-${slugOf(path)}`) => [who, path, name, { track: view, ...extra }];

/**
 * 캡처 계획. variant "cards" = 평가구분 데이터 없이 두 카드 트랙의 주요 화면만(지표가 없을 때의 불변 조건 — 새 판과 옛 판에서 같은 이름으로 찍어 폴더를 견줌),
 * "full" = + 더미 지표·평가담당(plan.evals)으로 4 보기 × 역할(관리자·성과관리팀·평가담당·평가담당 아닌 부서 담당자)
 */
export function buildEvalShotPlan(variant, { out } = {}) {
  if (variant !== "cards" && variant !== "full") throw new Error(`variant는 cards·full 중 하나여야 합니다: ${variant}`);
  const shots = [];
  for (const view of ["경영관리", "주요사업"]) for (const [who, paths] of Object.entries(BASELINE_SCREENS)) for (const p of paths) shots.push(shot(view, who, p));
  if (variant === "full") {
    // 동반성장(지표 있음): 읽을 수 있는 셋은 평가구분 화면 전부, 평가담당 아닌 부서 담당자는 안 보임
    for (const who of ["admin", "pmo", "evalmgr"]) for (const p of EVAL_SCREENS) shots.push(shot("동반성장", who, p));
    shots.push(shot("동반성장", "dept", "/evals"));
    // 평가구분 보기에서 카드 화면(안내)
    shots.push(shot("동반성장", "pmo", "/dashboard"), shot("동반성장", "admin", "/cards"), shot("동반성장", "evalmgr", "/my"));
    // 기관장평가(지표 없음): 안 보이는 보기 — 쿠키가 있어도 카드 트랙으로 읽혀야 함
    shots.push(shot("기관장평가", "admin", "/evals"), shot("기관장평가", "admin", "/dashboard"), shot("기관장평가", "dept", "/my"));
    // 「사용자」 평가담당 체크(관리자만 — 옆 창은 시험 평가담당 행을 눌러 엶)
    shots.push(shot("동반성장", "admin", "/users", { full: true, steps: [{ click: { text: "pdca-shot-evalmgr@kca.kr" } }, { wait: 1200 }] }, "sg-admin-users-evalmgr-peek"));
  }
  return { ...(out ? { out } : {}), ...(variant === "full" ? { evals: true } : {}), shots };
}

/** evalmgr 계정(평가담당 — shots.mjs가 만듦). shot-plan.mjs SHOT_USERS와 같은 이메일 */
export const EVAL_SHOT_MANAGER_KIND = "동반성장";
