// 평가구분 e2e·캡처의 시험 데이터를 만들고 지움(서비스 키). 만드는 것: 더미 지표 SG-901·902(+ 설정 행), 평가구분 설정 행(없을 때만), 평가담당 행, (시나리오가 쓰면) 지표 초안·자료 파일.
// 운영 지표(SG-1…)와 평가구분 설정 행은 건드리지 않습니다 — 이미 있던 행은 그대로 두고, 시나리오가 바꾼 칸(공통 지침)만 시작 때 값으로 되돌립니다.
// 이 파일은 DB 연결을 직접 만들지 않습니다(admin 클라이언트를 받음) — 운영 DB 보호(guardProduction)는 부르는 쪽(run.mjs·shots.mjs) 맨 앞에서 합니다.
import { EVAL_E2E_UNITS, EVAL_YEAR, RESERVED_UNIT_ID } from "./eval-plan.mjs";

export const EVAL_MATERIALS_BUCKET = "eval-materials";
const IDS = EVAL_E2E_UNITS.map((u) => u.id);

/** 표가 아직 없는(마이그레이션 전) 오류인가 */
export const isMissingTable = (e) => Boolean(e) && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|Could not find the table/i.test(e.message ?? ""));

/** 지금 DB에서 그 해 지표(active)가 있는 평가구분 — 시험 지표(900번대)는 빼고 셈. 표가 없으면 빈 집합 */
export async function operationalEvalKinds(admin) {
  const { data, error } = await admin.from("eval_unit_settings").select("eval_unit_id").eq("year", EVAL_YEAR).eq("active", true);
  if (error) {
    if (isMissingTable(error)) return new Set();
    throw new Error(`지표 설정 조회 실패 — ${error.message}`);
  }
  const kinds = new Set();
  for (const r of data ?? []) {
    if (RESERVED_UNIT_ID.test(r.eval_unit_id)) continue;
    kinds.add(r.eval_unit_id.startsWith("CE-") ? "기관장평가" : "동반성장");
  }
  return kinds;
}

/** 이전 실행이 남긴 시험 데이터: 예약 범위 지표와 pdca-e2e-ev-* 계정 */
export async function staleEvalFixtures(admin, emailLike) {
  const [u, p] = await Promise.all([admin.from("eval_units").select("id").in("id", IDS), admin.from("profiles").select("id, email").like("email", emailLike)]);
  if (u.error) throw new Error(`지표 조회 실패 — ${u.error.message}`);
  if (p.error) throw new Error(`계정 조회 실패 — ${p.error.message}`);
  return { units: (u.data ?? []).map((x) => x.id), users: p.data ?? [] };
}

/**
 * 시험 데이터 만들기. managers = [{ userId, kind }](평가담당 — 계정은 활성·팀 지정이어야 함, DB 트리거가 지킴).
 * 예약 지표가 이미 있으면 멈춤(앞서 staleEvalFixtures로 지움). 돌려주는 fx를 removeEvalFixtures에 넘겨 지움
 */
export async function createEvalFixtures(admin, { managers = [] } = {}) {
  const have = await admin.from("eval_units").select("id").in("id", IDS);
  if (have.error) throw new Error(`지표 조회 실패 — ${have.error.message}`);
  if (have.data?.length) throw new Error(`시험 지표가 이미 있어 만들지 않습니다: ${have.data.map((x) => x.id).join(", ")}`);
  const fx = { units: [], kindRows: [], guides: [], managers: [], uploadedPaths: [] };
  const must = (what, { error }) => {
    if (error) throw new Error(`${what} 실패 — ${error.message}`);
  };
  must("지표 만들기", await admin.from("eval_units").insert(EVAL_E2E_UNITS.map((u, i) => ({ id: u.id, track: u.kind, name: u.name, sort: 9000 + i }))));
  fx.units = [...IDS];
  for (const kind of new Set(EVAL_E2E_UNITS.map((u) => u.kind))) {
    const { data, error } = await admin.from("eval_kind_settings").select("kind").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle();
    must("평가구분 설정 읽기", { error });
    if (!data) {
      must("평가구분 설정 만들기", await admin.from("eval_kind_settings").insert({ kind, year: EVAL_YEAR }));
      fx.kindRows.push(kind);
    }
  }
  must(
    "지표 설정 만들기",
    await admin.from("eval_unit_settings").insert(
      EVAL_E2E_UNITS.map((u, i) => ({
        eval_unit_id: u.id,
        year: EVAL_YEAR,
        pages: u.pages,
        evals: u.evals,
        meta: { itemMode: u.itemMode, officialNo: `더미-${i + 1}`, definition: "더미 지표 정의(시험용)" },
        sort: 9000 + i,
        active: true,
      })),
    ),
  );
  for (const m of managers) {
    must(`평가담당 지정 ${m.kind}`, await admin.from("eval_managers").insert({ kind: m.kind, user_id: m.userId }));
    fx.managers.push(m);
  }
  return fx;
}

/** 평가구분 공통 지침을 바꾸기 전 값을 적어 둠(끝에 되돌림). 설정 행을 이 실행이 만들었으면 행째 지워지므로 적지 않음 */
export async function rememberKindGuide(admin, fx, kind) {
  if (fx.kindRows.includes(kind) || fx.guides.some((g) => g.kind === kind)) return;
  const { data, error } = await admin.from("eval_kind_settings").select("guide, updated_by, updated_at").eq("kind", kind).eq("year", EVAL_YEAR).maybeSingle();
  if (error) throw new Error(`평가구분 지침 읽기 실패 — ${error.message}`);
  if (data) fx.guides.push({ kind, ...data });
}

/** 확정 시험용 지표 초안 한 행(집필본이 있어야 확정됨 — 내용은 가짜 빈 본문, 화면으로 열지 않음) */
export async function insertDummyDraft(admin, unitId) {
  const { error } = await admin.from("eval_unit_drafts").insert({ eval_unit_id: unitId, year: EVAL_YEAR, spec: { dummy: true, blocks: [] }, model: "e2e" });
  if (error) throw new Error(`시험 초안 넣기 실패 — ${error.message}`);
}

/**
 * 시험 데이터 지우기(FK restrict 순서): 초안 고치기 이력 → 초안(판 연쇄) → 매칭 → 자료(행 → 파일) → 지표 설정 → 지표 → 평가구분 설정(만든 것만) → 지침 되돌림 → 평가담당 → 권한 변경 기록(시험 계정 대상).
 userIds = 시험 계정 id(자료 작성자·평가담당·기록 대상). 표 없음(마이그레이션 전)은 0건으로 셈. 돌려주는 rows = [{ name, made, deleted, left }]
 */
export async function removeEvalFixtures(admin, fx, { userIds = [] } = {}) {
  const rows = [];
  const count = async (q) => {
    const { count: n, error } = await q;
    if (error) {
      if (isMissingTable(error)) return 0;
      throw new Error(error.message);
    }
    return n ?? 0;
  };
  /** table에서 apply(q)로 고른 행을 지우고 줄 하나를 남김 */
  const purge = async (name, table, apply) => {
    try {
      const made = await count(apply(admin.from(table).select("*", { count: "exact", head: true })));
      let deleted = 0;
      if (made) {
        const { data, error } = await apply(admin.from(table).delete()).select("*");
        if (error) console.error(`[정리 실패] ${name} — ${error.message}`);
        deleted = data?.length ?? 0;
      }
      rows.push({ name, made, deleted, left: await count(apply(admin.from(table).select("*", { count: "exact", head: true }))) });
    } catch (e) {
      console.error(`[정리 오류] ${name} — ${e.message}`);
      rows.push({ name: `${name} — 오류, 손으로 확인`, made: "?", deleted: "?", left: 1 });
    }
  };
  await purge("지표 초안 고치기 이력(eval_unit_draft_edits)", "eval_unit_draft_edits", (q) => q.in("eval_unit_id", IDS));
  await purge("지표 초안(eval_unit_drafts — 판 기록 연쇄)", "eval_unit_drafts", (q) => q.in("eval_unit_id", IDS));
  await purge("지표 ↔ 과제 매칭(eval_unit_cards)", "eval_unit_cards", (q) => q.in("eval_unit_id", IDS));

  // 자료: 행이 가리키는 파일 + 올리다 끊겨 행이 없는 파일(fx.uploadedPaths) 먼저 지우고 행을 지움
  const paths = new Set(fx.uploadedPaths ?? []);
  try {
    const mine = userIds.length ? `eval_unit_id.in.(${IDS.join(",")}),created_by.in.(${userIds.join(",")})` : `eval_unit_id.in.(${IDS.join(",")})`;
    const { data: mats, error } = await admin.from("eval_materials").select("id, storage_path").or(mine);
    if (error && !isMissingTable(error)) throw new Error(error.message);
    for (const m of mats ?? []) paths.add(m.storage_path);
    if (paths.size) {
      const { error: rmErr } = await admin.storage.from(EVAL_MATERIALS_BUCKET).remove([...paths]);
      if (rmErr) console.error(`[정리 실패] 자료 파일 — ${rmErr.message}`);
    }
    await purge("평가구분 자료 파일(eval_materials 행)", "eval_materials", (q) => q.or(mine));
    let still = 0;
    for (const p of paths) {
      const [dir, ...rest] = [p.slice(0, p.lastIndexOf("/")), p.slice(p.lastIndexOf("/") + 1)];
      const { data: objs } = await admin.storage.from(EVAL_MATERIALS_BUCKET).list(dir, { search: rest[0] });
      if ((objs ?? []).some((o) => o.name === rest[0])) still++;
    }
    rows.push({ name: "자료 파일(저장소 eval-materials)", made: paths.size, deleted: paths.size - still, left: still });
  } catch (e) {
    console.error(`[정리 오류] 자료 — ${e.message}`);
    rows.push({ name: "평가구분 자료 정리 오류 — 손으로 확인", made: "?", deleted: "?", left: 1 });
  }

  await purge("지표 설정(eval_unit_settings)", "eval_unit_settings", (q) => q.in("eval_unit_id", IDS));
  await purge("시험 지표(eval_units SG-9xx)", "eval_units", (q) => q.in("id", IDS));
  if (fx.kindRows?.length) await purge("평가구분 설정(이 실행이 만든 행만)", "eval_kind_settings", (q) => q.in("kind", fx.kindRows).eq("year", EVAL_YEAR));
  // 이미 있던 평가구분 설정 행: 시나리오가 바꾼 공통 지침을 시작 때 값으로
  for (const g of fx.guides ?? []) {
    const { error } = await admin.from("eval_kind_settings").update({ guide: g.guide, updated_by: g.updated_by, updated_at: g.updated_at }).eq("kind", g.kind).eq("year", EVAL_YEAR);
    if (error) console.error(`[정리 실패] 평가구분 지침 되돌리기 ${g.kind} — ${error.message}`);
    const { data: back } = await admin.from("eval_kind_settings").select("guide").eq("kind", g.kind).eq("year", EVAL_YEAR).maybeSingle();
    rows.push({ name: `평가구분 공통 지침 되돌림(${g.kind})`, made: 1, deleted: back?.guide === g.guide ? 1 : 0, left: back?.guide === g.guide ? 0 : 1 });
  }
  if (userIds.length) {
    await purge("평가담당(eval_managers — 시험 계정)", "eval_managers", (q) => q.in("user_id", userIds));
    // 지정·해제 기록은 대상 계정이 지워지면 대상이 빈 채 남으므로, 계정을 지우기 전에 시험 계정 대상 기록을 지움
    await purge("권한 변경 기록(access_events — 시험 계정 대상)", "access_events", (q) => q.in("target_user_id", userIds));
  }
  return rows;
}
