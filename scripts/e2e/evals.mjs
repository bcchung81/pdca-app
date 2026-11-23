// 평가구분(기관장평가·동반성장) 시나리오(pnpm e2e에서 run.mjs가 부름): 보기 규칙·카드 화면 가드·역할별 권한(핸드오프 §4.6)·자료·매칭·확정.
// 호스티드 DB에 시험 계정 6개(pdca-e2e-ev-*)·더미 지표 SG-901·902·평가담당 행을 잠시 만들고 끝에 모두 지웁니다(eval-fixtures.mjs). 운영 지표·평가구분 설정은 바꾸지 않습니다.
// 이 파일은 DB 연결을 만들지 않고(run.mjs가 준 도구만 씀), 부르기 전에 run.mjs 맨 앞의 guardProduction("e2e")이 이미 지나갔습니다(eval-plan.test.ts가 정적으로 확인).
// AI는 부르지 않습니다 — 구성안·집필·보강 단추에 해당하는 액션은 거절 쪽만 부르고(허용 쪽은 AI를 일으키므로 안 부름), 확정·풀기는 가짜 빈 초안 행으로 합니다.
import { ACTOR_OF, BATCH_ACTIONS, BATCH_TEST_YEAR, CARD_DOWNLOADS, CARD_ONLY_MSG, CARD_ONLY_TEXT, CARD_PAGES, EVAL_E2E_ACCOUNTS, EVAL_E2E_EMAIL_LIKE, EVAL_YEAR, expectAllowed, expectedVisibleKinds, headerKinds, headerViews, evalLinks } from "./eval-plan.mjs";
import { createEvalFixtures, insertDummyDraft, operationalEvalKinds, rememberKindGuide, removeEvalFixtures, staleEvalFixtures } from "./eval-fixtures.mjs";

const ERR = /Application error|Unhandled Runtime Error|Internal Server Error/;
const HOME = { admin: "/dashboard", pmo: "/dashboard", mgr: "/my", mgrCe: "/my", dept: "/my" };
const VIEW_COOKIE = "pdca_track";
const BUCKET = "eval-materials";
const U1 = "SG-901";
const U2 = "SG-902";
/** 카드 화면 중 부서 담당자(평가담당)도 열 수 있는 것 */
const DEPT_PAGES = ["/my", "/my/inspections", "/my/report", "/knowledge"];

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** name 칸이 든 form의 입력(input·textarea·select) 이름·값 — 서버 액션 숨은 칸 포함. 없으면 null */
export function fieldsOfForm(html, name) {
  const form = [...String(html).matchAll(/<form([^>]*)>([\s\S]*?)<\/form>/g)].find((m) => new RegExp(`name="${name}"`).test(m[2]));
  if (!form) return null;
  const out = [];
  for (const m of form[2].matchAll(/<input([^>]*?)\/?>/g)) {
    const n = /name="([^"]*)"/.exec(m[1]);
    const v = /value="([^"]*)"/.exec(m[1]);
    if (n && !/type="(submit|button|checkbox|radio)"/.test(m[1])) out.push([decode(n[1]), v ? decode(v[1]) : ""]);
  }
  for (const m of form[2].matchAll(/<textarea([^>]*)>([\s\S]*?)<\/textarea>/g)) {
    const n = /name="([^"]*)"/.exec(m[1]);
    if (n) out.push([decode(n[1]), decode(m[2])]);
  }
  return out;
}
const withField = (fields, name, value) => [...fields.filter(([k]) => k !== name), [name, value]];

/**
 * ctx = run.mjs가 넘기는 도구: { admin, check, text, login, call, ensureUser, deleteUser, userClient, actionNames }
 *  login(email) → 브라우저(jar·get·post), call(b, path, 액션이름, 인자) → 결과 JSON, userClient(email) → 그 사용자 권한 supabase 클라이언트
 */
export async function runEvalScenarios(ctx) {
  const { admin, check, text, login, call, ensureUser, deleteUser, userClient, actionNames } = ctx;
  const skipped = [];
  const skip = (name, why) => {
    skipped.push(`${name} — ${why}`);
    console.log(`건너뜀 ${name} — ${why}`);
  };
  const keys = Object.keys(EVAL_E2E_ACCOUNTS);
  const ids = {};
  const br = {};
  const uc = {};
  let fx = null;
  let removed = false;
  const rows = [];
  const batchYearLeft = async () => {
    const n = async (t) => (await admin.from(t).select("*", { count: "exact", head: true }).eq("year", BATCH_TEST_YEAR)).count ?? 0;
    return (await n("reports")) + (await n("report_outline"));
  };
  const cleanup = async () => {
    if (removed) return;
    removed = true;
    rows.push(...(await removeEvalFixtures(admin, fx ?? { kindRows: [], guides: [], uploadedPaths: [] }, { userIds: Object.values(ids) })));
  };
  const setView = (b, view) => (view ? b.jar.set(VIEW_COOKIE, encodeURIComponent(view)) : b.jar.delete(VIEW_COOKIE));
  const pageOf = async (b, path) => {
    const r = await b.get(path);
    return { ...r, t: text(r.html) };
  };

  try {
    // ── 0. 이전 실행이 남긴 것(예약 범위)부터 지움
    const stale = await staleEvalFixtures(admin, EVAL_E2E_EMAIL_LIKE);
    if (stale.units.length || stale.users.length) {
      console.log(`이전 평가구분 시험이 남긴 것부터 지움: 지표 ${stale.units.join(",") || "없음"} · 계정 ${stale.users.length}개`);
      await removeEvalFixtures(admin, { kindRows: [], guides: [], uploadedPaths: [] }, { userIds: stale.users.map((u) => u.id) });
      for (const u of stale.users) await deleteUser(u.email);
    }
    if (await batchYearLeft()) throw new Error(`${BATCH_TEST_YEAR}년 보고서·목차 행이 이미 있어 평가구분 시험을 하지 않습니다(일괄 액션 시험용 해)`);
    const opKinds = await operationalEvalKinds(admin);
    console.log(`평가구분 시험: 운영에 지표가 있는 평가구분 = ${opKinds.size ? [...opKinds].join("·") : "없음"}`);

    for (const k of keys) ids[k] = await ensureUser(EVAL_E2E_ACCOUNTS[k].email, EVAL_E2E_ACCOUNTS[k].role, EVAL_E2E_ACCOUNTS[k].team);
    for (const k of Object.keys(HOME)) br[k] = await login(EVAL_E2E_ACCOUNTS[k].email);
    const roleOf = (k) => EVAL_E2E_ACCOUNTS[k].role;
    const kindsSeen = async (k) => headerKinds((await br[k].get(HOME[k])).html);

    // ── 1. 지표가 없을 때: 두 트랙 화면이 지금과 같음(머리띠에 새 보기 없음·메뉴에 /evals 없음)
    const before = {};
    for (const k of Object.keys(HOME)) {
      const r = await br[k].get(HOME[k]);
      before[k] = { views: headerViews(r.html), links: evalLinks(r.html) };
      const want = expectedVisibleKinds({ role: roleOf(k), unitKinds: opKinds, managerKinds: [] });
      check(`[보기·지표 없음] ${k} 머리띠의 평가구분 = ${want.join("·") || "없음"}`, r.status === 200 && !ERR.test(r.html) && JSON.stringify(headerKinds(r.html)) === JSON.stringify(want), `${r.status} ${headerKinds(r.html).join("·")}`);
    }
    if (!opKinds.size) {
      for (const k of Object.keys(HOME)) check(`[보기·지표 없음] ${k} 화면에 평가구분 링크(/evals) 없음`, before[k].links.length === 0, before[k].links.join(","));
      const um = await pageOf(br.admin, `/users?edit=${ids.mgr}`);
      check("[보기·지표 없음] 「사용자」 옆 창에 평가담당 칸 없음(전과 같음)", um.status === 200 && !um.t.includes("평가담당"), String(um.status));
    } else skip("[보기·지표 없음] /evals 링크·사용자 옆 창 대조", `운영에 평가구분 지표가 있음(${[...opKinds].join("·")})`);

    // ── 2. 시험 데이터: 더미 지표 2개 + 평가담당(mgr = 동반성장, mgrCe = 기관장평가)
    fx = await createEvalFixtures(admin, { managers: [{ userId: ids.mgr, kind: "동반성장" }, { userId: ids.mgrCe, kind: "기관장평가" }] });
    for (const k of Object.keys(HOME)) uc[k] = await userClient(EVAL_E2E_ACCOUNTS[k].email).catch((e) => (console.error(`사용자 클라이언트 실패 ${k}: ${e.message}`), null));
    const unitKinds = new Set([...opKinds, "동반성장"]);

    // ── 3. 보기 규칙: 관리자·성과관리팀·평가담당에게 동반성장이 보이고 그 밖에는 안 보임, 지표 없는 평가구분은 안 보임
    for (const k of Object.keys(HOME)) {
      const r = await br[k].get(HOME[k]);
      const want = expectedVisibleKinds({ role: roleOf(k), unitKinds, managerKinds: EVAL_E2E_ACCOUNTS[k].kinds });
      check(`[보기] ${k} 머리띠의 평가구분 = ${want.join("·") || "없음"}`, r.status === 200 && !ERR.test(r.html) && JSON.stringify(headerKinds(r.html)) === JSON.stringify(want), `${r.status} ${headerKinds(r.html).join("·")}`);
    }
    check("[보기] 지표 없는 평가구분(기관장평가)은 관리자에게도 안 보임", !opKinds.has("기관장평가") ? !headerKinds((await br.admin.get("/dashboard")).html).includes("기관장평가") : true);
    check("[보기] 다른 평가구분의 평가담당(mgrCe)에게는 동반성장이 안 보임", !(await kindsSeen("mgrCe")).includes("동반성장"));
    // 기본 보기(쿠키 없음)에서는 카드 화면 그대로 — 안내 화면이 아님
    check("[보기] 쿠키 없는 관리자 /dashboard는 카드 화면(안내 아님)", !(await pageOf(br.admin, "/dashboard")).t.includes(CARD_ONLY_TEXT));
    // 안 보이는 평가구분 값이 쿠키에 남아 있어도 카드 트랙으로 읽힘
    setView(br.dept, "동반성장");
    const ghost = await pageOf(br.dept, "/my");
    check("[보기] 평가담당 아닌 부서 담당자가 동반성장 쿠키를 가져도 /my는 카드 화면", ghost.status === 200 && !ghost.t.includes(CARD_ONLY_TEXT) && !headerKinds(ghost.html).includes("동반성장"), String(ghost.status));
    setView(br.dept, null);

    // ── 4. 평가구분 보기에서 카드 트랙 화면: 12 화면은 안내, 내려받기 3개는 404, 일괄 쓰기 액션 4개는 거절
    for (const k of ["admin", "pmo"]) {
      setView(br[k], "동반성장");
      for (const p of CARD_PAGES) {
        const r = await pageOf(br[k], p);
        check(`[가드] ${k} 동반성장 보기 ${p} → 안내 화면`, r.status === 200 && r.t.includes(CARD_ONLY_TEXT) && !ERR.test(r.html), String(r.status));
      }
    }
    setView(br.mgr, "동반성장");
    for (const p of DEPT_PAGES) {
      const r = await pageOf(br.mgr, p);
      check(`[가드] mgr 동반성장 보기 ${p} → 안내 화면`, r.status === 200 && r.t.includes(CARD_ONLY_TEXT), String(r.status));
    }
    for (const p of CARD_DOWNLOADS) check(`[가드] 관리자 동반성장 보기 ${p} → 404`, (await br.admin.get(p)).status === 404);
    const batchOk = [];
    for (const a of BATCH_ACTIONS) {
      const r = await call(br.pmo, a.path, a.name, a.args);
      batchOk.push(r);
      check(`[가드] 성과관리팀 동반성장 보기 ${a.name} → 거절 문구`, r.ok === false && CARD_ONLY_MSG.test(r.message ?? ""), JSON.stringify(r).slice(0, 160));
    }
    check(`[가드] 일괄 액션이 ${BATCH_TEST_YEAR}년 행을 만들지 않음`, (await batchYearLeft()) === 0);
    await admin.from("report_outline").delete().eq("year", BATCH_TEST_YEAR);
    await admin.from("reports").delete().eq("year", BATCH_TEST_YEAR);
    for (const k of ["admin", "pmo", "mgr"]) setView(br[k], null);

    // ── 5. 권한 표(핸드오프 §4.6) — 읽기: 지표 목록·지표 화면
    for (const k of Object.keys(HOME)) setView(br[k], "동반성장");
    for (const k of Object.keys(HOME)) {
      const want = expectAllowed(ACTOR_OF[k], "readDraft");
      for (const p of ["/evals", `/evals/${U1}`]) {
        const r = await pageOf(br[k], p);
        const shown = r.status === 200 && r.t.includes("더미 지표 가");
        check(`[읽기] ${k} ${p} ${want ? "열림" : "안 열림"}`, want ? shown && !ERR.test(r.html) : !shown, `${r.status}`);
      }
    }
    // DB 읽기(RLS): 지표 설정·자료 — 사용자 권한 클라이언트
    for (const k of Object.keys(HOME)) {
      if (!uc[k]) { skip(`[읽기·RLS] ${k}`, "사용자 클라이언트를 못 만듦"); continue; }
      const want = expectAllowed(ACTOR_OF[k], "readDraft");
      const { data, error } = await uc[k].from("eval_unit_settings").select("eval_unit_id").in("eval_unit_id", [U1, U2]);
      check(`[읽기·RLS] ${k} 시험 지표 설정 ${want ? 2 : 0}행`, !error && (data?.length ?? 0) === (want ? 2 : 0), error?.message ?? String(data?.length));
    }

    // ── 6. 쪽수·지침·사업명(saveUnitSettings)과 평가구분 공통 지침(saveKindGuide)
    const unitPage = `/evals/settings?tab=unit&open=${U1}`;
    const mPage = await pageOf(br.mgr, unitPage);
    const base1 = fieldsOfForm(mPage.html, "pages");
    check("[설정] 평가담당에게 지표 설정 폼(쪽수·지침)이 보임", mPage.status === 200 && base1 !== null, String(mPage.status));
    const readUnit = async (id) => (await admin.from("eval_unit_settings").select("pages, guide, item_notes").eq("eval_unit_id", id).eq("year", EVAL_YEAR).single()).data;
    if (base1) {
      const post = (k, pages, guide) => br[k].post(unitPage, withField(withField(base1, "pages", String(pages)), "guide", guide));
      await post("mgr", "5.3", "시험 지침 가");
      check("[설정] 0.5쪽 단위가 아닌 5.3쪽은 거절(저장 안 됨)", Number((await readUnit(U1)).pages) === 2);
      await post("mgr", "5.5", "시험 지침 가");
      let u = await readUnit(U1);
      check("[설정] 평가담당: 쪽수 5.5·지침 저장", Number(u.pages) === 5.5 && u.guide === "시험 지침 가", `${u.pages}`);
      for (const k of ["pmo", "dept", "mgrCe"]) {
        await post(k, "7", `시험 지침 ${k}`);
        u = await readUnit(U1);
        check(`[설정] ${k}: 쪽수·지침 수정 거절(${ACTOR_OF[k] === "pmo" ? "성과관리팀은 보기만" : "그 밖"})`, !expectAllowed(ACTOR_OF[k], "editSettings") && Number(u.pages) === 5.5 && u.guide === "시험 지침 가", `${u.pages}`);
      }
      await post("admin", "6", "시험 지침 관리자");
      u = await readUnit(U1);
      check("[설정] 관리자: 쪽수·지침 수정", expectAllowed("admin", "editSettings") && Number(u.pages) === 6 && u.guide === "시험 지침 관리자", `${u.pages}`);
    }
    // 평가내용 = 사업 지표: 사업명(item_notes)
    const projPage = `/evals/settings?tab=unit&open=${U2}`;
    const baseP = fieldsOfForm((await pageOf(br.mgr, projPage)).html, "title_1");
    if (!baseP) check("[설정] 사업 방식 지표(SG-902)에 사업명 칸이 보임", false, "title_1 칸 없음");
    else {
      await br.mgr.post(projPage, withField(withField(baseP, "title_1", "더미 사업 하나"), "title_2", "더미 사업 둘"));
      const n = (await readUnit(U2)).item_notes;
      check("[설정] 평가담당: 평가내용 번호별 사업명 저장", n?.["1"]?.title === "더미 사업 하나" && n?.["2"]?.title === "더미 사업 둘", JSON.stringify(n).slice(0, 100));
      await br.pmo.post(projPage, withField(baseP, "title_1", "성과관리팀 시도"));
      check("[설정] 성과관리팀: 사업명 수정 거절", (await readUnit(U2)).item_notes?.["1"]?.title === "더미 사업 하나");
    }
    // 평가구분 공통 지침
    await rememberKindGuide(admin, fx, "동반성장");
    const kindPage = "/evals/settings?tab=kind";
    const baseK = fieldsOfForm((await pageOf(br.mgr, kindPage)).html, "guide");
    const readKind = async () => (await admin.from("eval_kind_settings").select("guide").eq("kind", "동반성장").eq("year", EVAL_YEAR).single()).data?.guide;
    if (!baseK) check("[설정] 평가구분 탭에 공통 지침 폼이 보임", false, "guide 칸 없음");
    else {
      await br.pmo.post(kindPage, withField(baseK, "guide", "성과관리팀 시도"));
      check("[설정] 성과관리팀: 공통 지침 수정 거절", (await readKind()) !== "성과관리팀 시도");
      await br.dept.post(kindPage, withField(baseK, "guide", "부서 담당자 시도"));
      check("[설정] 평가담당 아닌 부서 담당자: 공통 지침 수정 거절", (await readKind()) !== "부서 담당자 시도");
      await br.mgrCe.post(kindPage, withField(baseK, "guide", "다른 평가구분 시도"));
      check("[설정] 다른 평가구분 평가담당: 공통 지침 수정 거절", (await readKind()) !== "다른 평가구분 시도");
      await br.mgr.post(kindPage, withField(baseK, "guide", "시험 공통 지침"));
      check("[설정] 평가담당: 공통 지침 저장", (await readKind()) === "시험 공통 지침");
    }
    for (const k of ["admin", "pmo", "mgr"]) for (const tab of ["unit", "kind", "match"]) {
      const r = await pageOf(br[k], `/evals/settings?tab=${tab}`);
      check(`[설정] ${k} 설정 화면 ${tab} 탭 열림`, r.status === 200 && !ERR.test(r.html), String(r.status));
    }
    for (const k of ["dept", "mgrCe"]) {
      const r = await pageOf(br[k], "/evals/settings?tab=unit");
      check(`[설정] ${k} 설정 화면 안 열림`, !(r.status === 200 && r.t.includes("더미 지표 가")), String(r.status));
    }

    // ── 7. 과제 매칭(setEvalMatch)과 원장 읽기(rpc eval_card_ledgers)
    const { data: cardRow } = await admin.from("cards").select("id").eq("status", "active").limit(1).maybeSingle();
    if (!cardRow) skip("[매칭]", "활성 카드가 없음");
    else {
      const matchRow = async () => (await admin.from("eval_unit_cards").select("status, method").match({ eval_unit_id: U1, year: EVAL_YEAR, card_id: cardRow.id, eval_no: 0 }).maybeSingle()).data;
      for (const k of ["pmo", "dept", "mgrCe"]) {
        const r = await call(br[k], "/evals/settings", "setEvalMatch", [U1, cardRow.id, 0, "confirm"]);
        check(`[매칭] ${k} 확정 거절`, r.ok === false && !(await matchRow()), JSON.stringify(r).slice(0, 100));
      }
      let r = await call(br.mgr, "/evals/settings", "setEvalMatch", [U1, cardRow.id, 0, "confirm"]);
      check("[매칭] 평가담당 확정", r.ok === true && (await matchRow())?.status === "confirmed", JSON.stringify(r).slice(0, 100));
      r = await call(br.pmo, "/evals/settings", "setEvalMatch", [U1, cardRow.id, 0, "undo"]);
      check("[매칭] 성과관리팀 되돌리기 거절(행 그대로)", r.ok === false && (await matchRow())?.status === "confirmed");
      r = await call(br.mgr, "/evals/settings", "setEvalMatch", [U1, cardRow.id, 0, "undo"]);
      check("[매칭] 평가담당 되돌리기(사람이 만든 행은 지움)", r.ok === true && !(await matchRow()), JSON.stringify(r).slice(0, 100));
      r = await call(br.admin, "/evals/settings", "setEvalMatch", [U1, cardRow.id, 0, "confirm"]);
      check("[매칭] 관리자 확정", expectAllowed("admin", "match") && r.ok === true && (await matchRow())?.status === "confirmed", JSON.stringify(r).slice(0, 100));
      await admin.from("eval_unit_cards").delete().eq("eval_unit_id", U1);
      // 원장 읽기: 평가담당(어느 평가구분이든)·성과관리팀·관리자는 활성 카드 원장 전문, 평가담당 아닌 부서 담당자는 0행
      const wantLedger = { mgr: 1, mgrCe: 1, pmo: 1, admin: 1, dept: 0 };
      for (const k of Object.keys(HOME)) {
        if (!uc[k]) continue;
        const { data, error } = await uc[k].rpc("eval_card_ledgers", { p_ids: [cardRow.id] });
        check(`[원장 읽기] ${k} rpc eval_card_ledgers ${wantLedger[k]}행`, !error && (data?.length ?? 0) === wantLedger[k], error?.message ?? String(data?.length));
      }
    }

    // ── 8. 자료 파일: 올리기(서명 업로드 → 등록) · 읽기 · 칸 고치기 · 지우기
    const bytes = Buffer.from("PK\u0003\u0004e2e-dummy");
    const fileName = "더미 자료.hwpx";
    for (const k of ["pmo", "dept", "mgrCe"]) {
      const r = await call(br[k], "/evals/settings", "startEvalMaterialUpload", ["동반성장", U1, fileName, bytes.length]);
      check(`[자료] ${k} 올리기 시작 거절`, r.ok === false, JSON.stringify(r).slice(0, 100));
    }
    const start = await call(br.mgr, "/evals/settings", "startEvalMaterialUpload", ["동반성장", U1, fileName, bytes.length]);
    check("[자료] 평가담당 올리기 시작(서명 주소)", start.ok === true && /^sg\/SG-901\/[0-9a-f-]{36}\.hwpx$/.test(start.path ?? ""), JSON.stringify(start).slice(0, 120));
    let matId = null;
    if (start.ok && uc.mgr) {
      const up = await uc.mgr.storage.from(BUCKET).uploadToSignedUrl(start.path, start.token, bytes, { contentType: "application/octet-stream" });
      if (!up.error) fx.uploadedPaths.push(start.path);
      check("[자료] 서명 업로드(저장소 eval-materials)", !up.error, up.error?.message);
      const input = { kind: "동반성장", unitId: U1, path: start.path, fileName, bytes: bytes.length, scanned: false, sensitive: false, aiAck: true, docType: 7, isEvidence: false, evalNo: 0, edition: "", asOf: null };
      for (const k of ["pmo", "dept", "mgrCe"]) {
        const r = await call(br[k], "/evals/settings", "finishEvalMaterialUpload", [input]);
        check(`[자료] ${k} 등록 거절`, r.ok === false, JSON.stringify(r).slice(0, 100));
      }
      const fin = await call(br.mgr, "/evals/settings", "finishEvalMaterialUpload", [{ ...input, aiAck: false }]);
      check("[자료] 외부 AI 확인 없이는 등록 안 됨", fin.ok === false && /AI/.test(fin.message ?? ""), JSON.stringify(fin).slice(0, 100));
      const fin2 = await call(br.mgr, "/evals/settings", "finishEvalMaterialUpload", [input]);
      matId = fin2.id ?? null;
      check("[자료] 평가담당 등록(못 읽어도 등록은 됨)", fin2.ok === true && Boolean(matId), JSON.stringify(fin2).slice(0, 140));
    }
    if (matId) {
      for (const k of Object.keys(HOME)) {
        if (!uc[k]) continue;
        const want = expectAllowed(ACTOR_OF[k], "readMaterial");
        const { data, error } = await uc[k].from("eval_materials").select("id").eq("id", matId);
        check(`[자료] ${k} 자료 읽기 ${want ? "○" : "×(RLS)"}`, !error && (data?.length ?? 0) === (want ? 1 : 0), error?.message ?? String(data?.length));
      }
      let r = await call(br.pmo, "/evals/settings", "updateEvalMaterial", ["동반성장", matId, { edition: "성과관리팀 시도" }]);
      check("[자료] 성과관리팀 칸 고치기 거절", r.ok === false);
      r = await call(br.mgr, "/evals/settings", "updateEvalMaterial", ["동반성장", matId, { docType: 7, edition: "더미판" }]);
      check("[자료] 평가담당 칸 고치기", r.ok === true && (await admin.from("eval_materials").select("edition").eq("id", matId).single()).data?.edition === "더미판", JSON.stringify(r).slice(0, 100));
      for (const k of ["pmo", "dept", "mgrCe"]) {
        r = await call(br[k], "/evals/settings", "deleteEvalMaterial", ["동반성장", matId]);
        check(`[자료] ${k} 지우기 거절`, r.ok === false && Boolean((await admin.from("eval_materials").select("id").eq("id", matId).maybeSingle()).data));
      }
      r = await call(br.mgr, "/evals/settings", "deleteEvalMaterial", ["동반성장", matId]);
      const { data: still } = await admin.from("eval_materials").select("id").eq("id", matId).maybeSingle();
      const { data: objs } = await admin.storage.from(BUCKET).list(`sg/${U1}`, { search: start.path.split("/").pop() });
      check("[자료] 평가담당 지우기(행·파일 모두)", r.ok === true && !still && !(objs ?? []).some((o) => start.path.endsWith(o.name)), JSON.stringify(r).slice(0, 100));
    }

    // ── 9. 초안 쓰기·확정·풀기(가짜 빈 초안 행 — AI 없음)
    await insertDummyDraft(admin, U1).catch((e) => skip("[확정] 시험 초안 행", e.message));
    const draftRow = async () => (await admin.from("eval_unit_drafts").select("confirmed_at, confirmed_by").eq("eval_unit_id", U1).eq("year", EVAL_YEAR).maybeSingle()).data;
    if (!(await draftRow())) skip("[확정·풀기]", "시험 초안 행이 없음(표가 아직 없거나 넣기 실패)");
    else {
      const names = actionNames();
      // 확정·풀기는 한 액션 confirmEvalUnit(지표 id, 켜기 여부)(app/(app)/evals/confirm-actions.ts) — 이름이 바뀌면 아래에서 비슷한 이름을 찾고, 못 정하면 건너뜀
      const cands = names.includes("confirmEvalUnit") ? ["confirmEvalUnit"] : names.filter((n) => /confirm|lock/i.test(n) && /unit/i.test(n) && !/^(un|release|reopen)/i.test(n));
      const rels = names.filter((n) => /^(unconfirm|release|reopen|unlock)/i.test(n) && /unit/i.test(n));
      if (cands.length !== 1 || rels.length > 1) skip("[확정·풀기]", `확정 액션을 하나로 못 정함(확정 후보 ${cands.join("·") || "없음"} / 풀기 후보 ${rels.join("·") || "없음"}) — evals.mjs 9절 이름을 맞춰 주세요`);
      else {
        const [on, off] = [cands[0], rels[0] ?? cands[0]];
        const argsOn = rels.length ? [U1] : [U1, true];
        const argsOff = rels.length ? [U1] : [U1, false];
        const confirmBy = (k, args, name = on) => call(br[k], `/evals/${U1}`, name, args);
        for (const k of ["pmo", "dept", "mgrCe"]) {
          const r = await confirmBy(k, argsOn);
          check(`[확정] ${k} 확정 거절`, r.ok === false && !(await draftRow())?.confirmed_at, JSON.stringify(r).slice(0, 100));
        }
        let r = await confirmBy("mgr", argsOn);
        const d = await draftRow();
        check("[확정] 평가담당 확정(확정자 = 본인)", r.ok === true && Boolean(d?.confirmed_at) && d.confirmed_by === ids.mgr, JSON.stringify(r).slice(0, 100));
        // 확정 중 직접 고치기는 누구도 못 함(평가담당·관리자도) — 저장 액션이 AI 없이 확정 문구로 거절
        for (const k of ["mgr", "admin", "pmo"]) {
          const w = await call(br[k], `/evals/${U1}`, "saveDraftTexts", [`unit:${U1}`, { edits: [{ path: "0", text: "시험" }], version: "0" }]);
          check(`[확정] ${k} 확정 중 초안 고치기 거절`, w.ok === false && (k === "pmo" || /확정/.test(w.message ?? "")), JSON.stringify(w).slice(0, 140));
        }
        r = await confirmBy("pmo", argsOff, off);
        check("[확정] 성과관리팀 풀기 거절(확정 그대로)", r.ok === false && Boolean((await draftRow())?.confirmed_at));
        r = await confirmBy("mgr", argsOff, off);
        check("[확정] 평가담당 풀기", r.ok === true && !(await draftRow())?.confirmed_at, JSON.stringify(r).slice(0, 100));
        const w2 = await call(br.mgr, `/evals/${U1}`, "saveDraftTexts", [`unit:${U1}`, { edits: [{ path: "0", text: "시험" }], version: "0" }]);
        check("[확정] 풀면 확정 문구로 막히지 않음", !/확정한 지표/.test(w2.message ?? ""), JSON.stringify(w2).slice(0, 140));
        r = await confirmBy("admin", argsOn);
        check("[확정] 관리자 확정", expectAllowed("admin", "confirm") && r.ok === true && Boolean((await draftRow())?.confirmed_at), JSON.stringify(r).slice(0, 100));
        r = await confirmBy("admin", argsOff, off);
        check("[확정] 관리자 풀기", r.ok === true && !(await draftRow())?.confirmed_at, JSON.stringify(r).slice(0, 100));
      }
      // AI를 일으키는 쓰기(구성안·집필)는 허용 쪽을 안 부름 — 거절 쪽만: 성과관리팀·그 밖은 권한 검사에서 막혀야 함
      for (const k of ["pmo", "dept", "mgrCe"]) {
        const r = await call(br[k], `/evals/${U1}`, "runReportSectionDraft", [`unit:${U1}`]);
        check(`[초안 쓰기] ${k} 집필 시작 거절(AI 안 일어남)`, r.ok === false || r.status === "error", JSON.stringify(r).slice(0, 140));
      }
    }

    // ── 10. 평가담당 부여(관리자만): setEvalManager · 「사용자」 옆 창
    const grant = (k, uid, kind, on) => call(br[k], "/users", "setEvalManager", [uid, kind, on]);
    const hasRow = async (uid, kind) => Boolean((await admin.from("eval_managers").select("user_id").match({ kind, user_id: uid }).maybeSingle()).data);
    for (const k of ["pmo", "mgr", "dept"]) {
      const r = await grant(k, ids.dept, "동반성장", true);
      check(`[부여] ${k} 평가담당 부여 거절(관리자만)`, r.ok === false && !(await hasRow(ids.dept, "동반성장")), JSON.stringify(r).slice(0, 100));
    }
    let g = await grant("admin", ids.noTeam, "동반성장", true);
    check("[부여] 팀 없는 계정은 지정 거절", g.ok === false && !(await hasRow(ids.noTeam, "동반성장")), JSON.stringify(g).slice(0, 100));
    g = await grant("admin", ids.dept, "동반성장", true);
    check("[부여] 관리자: 평가담당 지정", expectAllowed("admin", "grantManager") && g.ok === true && (await hasRow(ids.dept, "동반성장")), JSON.stringify(g).slice(0, 100));
    check("[부여] 지정하면 그 부서 담당자 머리띠에 동반성장이 보임", (await kindsSeen("dept")).includes("동반성장"));
    const um2 = await pageOf(br.admin, `/users?edit=${ids.dept}`);
    check("[부여] 「사용자」 옆 창에 평가담당 체크(동반성장)", um2.status === 200 && um2.t.includes("평가담당") && um2.t.includes("동반성장"), String(um2.status));
    const um3 = await pageOf(br.pmo, `/users?edit=${ids.dept}`);
    check("[부여] 성과관리팀 옆 창에도 평가담당 칸이 보이되 지정은 관리자만 한다는 안내", um3.status === 200 && um3.t.includes("평가담당") && /관리자만/.test(um3.t), String(um3.status));
    g = await grant("admin", ids.dept, "동반성장", false);
    check("[부여] 관리자: 평가담당 해제", g.ok === true && !(await hasRow(ids.dept, "동반성장")), JSON.stringify(g).slice(0, 100));
    check("[부여] 해제하면 머리띠에서 다시 안 보임", !(await kindsSeen("dept")).includes("동반성장"));
    const ev = await admin.from("access_events").select("action").in("target_user_id", [ids.dept]).in("action", ["eval_manager_granted", "eval_manager_revoked"]);
    check("[부여] 지정·해제가 권한 변경 기록에 남음", (ev.data ?? []).length >= 2, String(ev.data?.length));
    for (const k of Object.keys(HOME)) setView(br[k], null);

    // ── 11. 시험 데이터를 지우면 두 트랙 화면이 지표 없을 때와 같음
    await cleanup();
    if (!opKinds.size) {
      for (const k of Object.keys(HOME)) {
        const r = await br[k].get(HOME[k]);
        const after = { views: headerViews(r.html), links: evalLinks(r.html) };
        check(`[되돌림] ${k} 지표를 지운 뒤 머리띠·링크가 지표 없을 때와 같음`, JSON.stringify(after) === JSON.stringify(before[k]), `${after.views.join("·")} / ${after.links.join(",")}`);
      }
    } else skip("[되돌림] 머리띠 대조", "운영에 평가구분 지표가 있음");
  } finally {
    await cleanup().catch((e) => console.error(`[정리 오류] ${e.message}`));
    try {
      await admin.from("report_outline").delete().eq("year", BATCH_TEST_YEAR);
      await admin.from("reports").delete().eq("year", BATCH_TEST_YEAR);
    } catch {}
    for (const k of keys) await deleteUser(EVAL_E2E_ACCOUNTS[k].email);
    const left = (await admin.from("profiles").select("id", { count: "exact", head: true }).like("email", EVAL_E2E_EMAIL_LIKE)).count ?? 0;
    rows.push({ name: "시험 계정(pdca-e2e-ev-*)", made: keys.length, deleted: keys.length - left, left });
    const w = Math.max(4, ...rows.map((r) => r.name.length));
    console.log(`평가구분 시험 정리 — ${"항목".padEnd(w)}  만든것 지운것 남은것`);
    for (const r of rows) console.log(`  ${r.name.padEnd(w)}  ${String(r.made).padStart(6)} ${String(r.deleted).padStart(6)} ${String(r.left).padStart(6)}`);
    for (const r of rows) if (Number(r.left)) check(`[정리] 남은 것 없음: ${r.name}`, false, `남은 것 ${r.left}`);
    if (skipped.length) console.log(`건너뛴 평가구분 시험 ${skipped.length}건:\n${skipped.map((s) => `- ${s}`).join("\n")}`);
  }
}
