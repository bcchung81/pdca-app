// supabase/migrations를 PGlite(WASM Postgres)에 실제로 적용하고, 적재와 역할별 권한(RLS)을 확인합니다.
// Supabase가 제공하는 auth·storage 스키마와 역할은 최소한으로 흉내 냅니다. PGroonga 검색 마이그레이션은 건너뜁니다
// (호스티드 Supabase에서 확인할 항목).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { readSeedInput } from "./seed-files.ts";
import { SUPABASE_STUB } from "./supabase-stub.ts";
import { buildSeedRows } from "./seed-rows.ts";
import { HAS_SEED_CARDS, NO_SEED_CARDS } from "../testing/originals.ts";
import { FEATURE_TIER } from "../ai/models.ts";
import { AI_LIMITS, DESCRIBE_FEATURE, DESCRIBE_LIMITS, INSPECT_FEATURE, INSPECT_LIMITS } from "../ai/request-log.ts";
import { BATCH_CONCURRENCY } from "../ai/pool.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const MIGRATIONS = join(ROOT, "supabase/migrations");
const SKIP = [/_search(_\w+)?\.sql$/];
// 근본책 1단계 B(초안 표 정책)는 운영 관문 확인 뒤 따로 올리는 파일 — 없으면 그 시험만 이유를 적고 건너뜀
const NO_DRAFT_MARKER = !existsSync(join(MIGRATIONS, "20261117130000_app_write_drafts.sql")) && "근본책 1단계 B 마이그레이션(20261117130000) 없음";
// 근본책 2·3단계(남은 표 정책) — 없으면 그 시험만 건너뜀
const NO_TABLE_MARKER = !existsSync(join(MIGRATIONS, "20261117140000_app_write_tables.sql")) && "근본책 2·3단계 표 마이그레이션(20261117140000) 없음";
// 저장소 쓰기 정책 표지(20261118100000) — 없으면 그 시험만 건너뜀
const NO_STORAGE_MARKER = !existsSync(join(MIGRATIONS, "20261118100000_storage_app_write.sql")) && "저장소 표지 마이그레이션(20261118100000) 없음";

let db: PGlite;
// 카드 59장 원본(seed/cards — git 밖)으로 팀·카드를 채운 DB 위에서 모든 시험이 돌므로, 원본이 없으면 DB를 만들지 않고 시험 전부를 건너뜀
const seed = HAS_SEED_CARDS ? readSeedInput(ROOT) : ({} as ReturnType<typeof readSeedInput>);
const rows = HAS_SEED_CARDS ? buildSeedRows(seed) : ({} as ReturnType<typeof buildSeedRows>);
const users = {
  inspector: "00000000-0000-0000-0000-000000000001", // 검사기획팀 담당자
  license: "00000000-0000-0000-0000-000000000002", // 자격기획팀 담당자
  pmo: "00000000-0000-0000-0000-000000000003",
  admin: "00000000-0000-0000-0000-000000000004",
};

async function insertJson(table: string, list: Array<Record<string, unknown>>, columns?: string[]) {
  if (list.length === 0) return;
  const cols = columns ?? Object.keys(list[0]);
  const colList = cols.map((c) => `"${c}"`).join(", ");
  await db.query(`insert into ${table} (${colList}) select ${colList} from jsonb_populate_recordset(null::${table}, $1::jsonb)`, [JSON.stringify(list)]);
}

/** 시험용 앱 서버 경유 표지(20261117120000) — before에서 그 sha256을 키 표에 넣음. 운영 키와 무관한 고정 값 */
const TEST_WRITE_KEY = "test-app-write-key-not-a-secret";

/** 요청 머리글 설정(PostgREST가 request.headers에 넣는 모양). null이면 설정 자체를 비움(직접 연결과 같음) */
async function setHeaders(headers: Record<string, string> | null) {
  await db.query(`select set_config('request.headers', $1, false)`, [headers ? JSON.stringify(headers) : ""]);
}

/**
 * 사용자로 한 번 실행(세션 설정 후 원래대로). 앱 서버를 거친 요청처럼 맞는 표지(x-app-write)를 기본으로 실음 —
 * mark에 null(머리글 없음)·다른 값을 주면 앱 밖 직접 요청을 흉내 냄
 */
async function as<T>(user: keyof typeof users, fn: () => Promise<T>, mark: string | null = TEST_WRITE_KEY): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [users[user]]);
  await setHeaders(mark === null ? null : { "x-app-write": mark });
  await db.exec("set role authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    await setHeaders(null);
  }
}

/** 부서 담당자 시험 계정에 자기 팀의 활성 과제를 모두 지정 — 사용자 화면의 「팀 과제 자동 매칭」을 켠 상태. 부서 담당자는 지정된 과제만 보므로 대부분의 시험이 이 상태에서 시작 */
async function assignTeams() {
  await db.query(
    `insert into public.card_assignees (card_id, user_id)
     select c.id, p.id from public.profiles p join public.cards c on c.team_id = p.team_id
     where p.role = 'dept_user' and p.active and c.status = 'active' on conflict do nothing`,
  );
}

/** 작성본 시험 자료: 그 카드 원장의 식별 칸(id·group·taskNo)만 든 JSON — 새 작성본은 식별 칸이 원장과 같아야 함(20261010120000). $1 = 카드 id */
const DRAFT_IDS = "(select jsonb_build_object('id', c.data -> 'id', 'group', c.data -> 'group', 'taskNo', c.data -> 'taskNo') from public.cards c where c.id = $1)";

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params);
  return r.rows[0].n;
}

async function rejects(fn: () => Promise<unknown>, pattern: RegExp) {
  await assert.rejects(fn, (e: Error) => pattern.test(e.message));
}

before(async () => {
  if (!HAS_SEED_CARDS) return;
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && !SKIP.some((s) => s.test(f))).sort();
  for (const f of files) await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  // 운영자가 하는 해시 등록(20261117120000 머리 주석)을 시험 키로
  await db.query("insert into private.app_write_key (hash, note) values ($1, '시험')", [createHash("sha256").update(TEST_WRITE_KEY).digest("hex")]);

  await insertJson("public.teams", rows.teams);
  await insertJson("public.eval_units", rows.evalUnits);
  const teamIds = new Map((await db.query<{ id: number; name: string }>("select id, name from public.teams")).rows.map((r) => [r.name, r.id]));
  await insertJson(
    "public.cards",
    rows.cards.map(({ team_name, ...c }) => ({ ...c, team_id: team_name ? teamIds.get(team_name) : null })),
  );
  if (seed.knowledgeAvailable) {
    await insertJson("public.knowledge_documents", rows.documents);
    await insertJson("public.knowledge_chunks", rows.chunks as unknown as Array<Record<string, unknown>>);
    await insertJson("public.card_knowledge_scope", rows.scope);
    await insertJson("public.task_map", rows.taskMap);
  }

  // 사용자: 가입 트리거가 프로필을 만들고, 관리자 권한(여기서는 postgres)으로 역할·부서 지정
  for (const [name, id] of Object.entries(users)) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${name}@kca.test`]);
  }
  await db.query("update public.profiles set team_id = $1 where id = $2", [teamIds.get("검사기획팀"), users.inspector]);
  await db.query("update public.profiles set team_id = $1 where id = $2", [teamIds.get("자격기획팀"), users.license]);
  await db.query("update public.profiles set role = 'pmo' where id = $1", [users.pmo]);
  await db.query("update public.profiles set role = 'admin' where id = $1", [users.admin]);
  await assignTeams();
});

after(async () => {
  await db?.close();
});

test("마이그레이션 적용과 적재", { skip: NO_SEED_CARDS }, async () => {
  assert.equal(await count("select 1 from public.cards"), 59);
  assert.equal(await count("select 1 from public.cards where original_html is not null"), 59, "카드마다 원본 양식 조각");
  assert.equal(await count("select 1 from public.profiles"), 4, "가입 트리거");
  assert.equal(await count("select 1 from storage.buckets"), 7, "knowledge·card-materials·card-originals·report-materials·card-imports·eval-materials(20261123140000)·report-finals(20261214100000)");
  if (seed.knowledgeAvailable) {
    assert.equal(await count("select 1 from public.knowledge_chunks"), rows.chunks.length);
    assert.equal(await count("select 1 from public.task_map"), 59);
    assert.ok((await count("select 1 from public.card_knowledge_scope where status = 'auto'")) > 0);
  }
});

test("부서 담당자는 지정된 과제만(같은 팀이어도 지정 안 된 과제·주관 부서의 다른 카드는 안 보임), 성과관리팀·관리자는 모든 과제", { skip: NO_SEED_CARDS }, async () => {
  const own = await count("select 1 from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀'");
  assert.ok(own > 1 && own < 59);
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), own, "팀 과제를 모두 지정하면 팀 과제 전체");
  assert.equal(await as("pmo", () => count("select 1 from public.cards")), 59);
  assert.equal(await as("admin", () => count("select 1 from public.cards")), 59);

  // 지정을 한 장으로 줄이면 그 한 장만
  const [keep, ...rest] = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' order by c.id")).rows.map((r) => r.id);
  await db.query("delete from public.card_assignees where user_id = $1 and card_id <> $2", [users.inspector, keep]);
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), 1);
  assert.equal(await as("inspector", () => count("select 1 from public.cards where id = $1", [keep])), 1);
  assert.equal(await as("inspector", () => count("select 1 from public.cards where id = $1", [rest[0]])), 0, "같은 팀이어도 지정 안 된 과제는 안 보임");
  assert.equal(await as("license", () => count("select 1 from public.cards")), await count("select 1 from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀'"), "다른 담당자의 지정은 그대로");
  // 지정 안 된 같은 팀 과제에는 쓰지도 못함
  const ins = `insert into public.card_versions (card_id, period, version, status, data) values ($1, '2026-09', 1, 'draft', coalesce(${DRAFT_IDS}, '{}'))`;
  await rejects(() => as("inspector", () => db.query(ins, [rest[0]])), /row-level security/);
  await as("inspector", () => db.query(ins, [keep]));
  await db.query("delete from public.card_versions where card_id = $1", [keep]);

  // 주관 부서로 지정해도 예외 없음(그 사업의 다른 카드를 읽지 못함)
  await db.query("update public.eval_units set lead_team_id = (select id from public.teams where name = '검사기획팀') where id = 'BZ-1'");
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), 1);
  await db.query("update public.eval_units set lead_team_id = null where id = 'BZ-1'");

  // 보관한 카드는 지정돼 있어도 안 보임, 사용 중지·지정 해제도 마찬가지
  await db.query("update public.cards set status = 'retired' where id = $1", [keep]);
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), 0);
  await db.query("update public.cards set status = 'active' where id = $1", [keep]);
  await db.query("update public.profiles set active = false where id = $1", [users.inspector]);
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), 0, "사용 중지된 계정");
  await db.query("update public.profiles set active = true where id = $1", [users.inspector]);
  await db.query("delete from public.card_assignees where user_id = $1", [users.inspector]);
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), 0, "지정이 없으면 아무 과제도 안 보임");
  await assignTeams();
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), own);
});

test("월별 작성본: 자기 카드만 작성, 확정은 성과관리팀", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0].id;
  const insert = `insert into public.card_versions (card_id, period, version, status, data) values ($1, '2026-09', $2, $3, coalesce(${DRAFT_IDS}, '{}')) returning id`;

  const draft = await as("inspector", () => db.query<{ id: number }>(insert, [own, 1, "submitted"]));
  await rejects(() => as("inspector", () => db.query(insert, [other, 1, "draft"])), /row-level security/);
  await rejects(() => as("inspector", () => db.query(insert, [own, 2, "confirmed"])), /성과관리팀/);
  await rejects(
    () => as("inspector", () => db.query("update public.card_versions set status = 'confirmed' where id = $1", [draft.rows[0].id])),
    /성과관리팀/,
  );
  await as("pmo", () => db.query("update public.card_versions set status = 'confirmed' where id = $1", [draft.rows[0].id]));
  assert.equal(await count("select 1 from public.card_versions where status = 'confirmed'"), 1);
  // 다른 부서 담당자는 보지도 못함
  assert.equal(await as("license", () => count("select 1 from public.card_versions")), 0);
});

test("서비스 키(service_role)는 역할·부서를 지정할 수 있다(초기 관리자 지정 스크립트)", { skip: NO_SEED_CARDS }, async () => {
  // 앞선 테스트가 관리자 권한으로 가드 함수를 이미 컴파일해 두었으면 권한 검사가 생략되므로 계획을 비웁니다
  // (호스티드는 요청마다 새 연결이라 이 검사가 일어남).
  await db.exec("discard all");
  await db.exec("set role service_role");
  try {
    await db.query("update public.profiles set role = 'pmo' where id = $1", [users.license]);
    await db.query("update public.profiles set role = 'dept_user' where id = $1", [users.license]);
  } finally {
    await db.exec("reset role");
  }
});

test("역할·부서는 관리자만 바꾼다", { skip: NO_SEED_CARDS }, async () => {
  await rejects(() => as("inspector", () => db.query("update public.profiles set role = 'admin' where id = $1", [users.inspector])), /관리자만/);
  await as("inspector", () => db.query("update public.profiles set display_name = '검사 담당' where id = $1", [users.inspector]));
  // 성과관리팀은 부서 담당자의 부서·활성은 바꾸지만(아래 테스트) 역할은 못 바꿈 — 가드 트리거가 막음
  await rejects(() => as("pmo", () => db.query("update public.profiles set role = 'admin' where id = $1", [users.license])), /관리자만/);
  assert.equal((await db.query<{ role: string }>("select role from public.profiles where id = $1", [users.license])).rows[0].role, "dept_user");
  await as("admin", () => db.query("update public.profiles set role = 'dept_user' where id = $1", [users.license]));
  assert.equal(await as("license", () => count("select 1 from public.profiles")), 1, "담당자는 자기 프로필만");
});

test("마지막 활성 관리자(2026-10-10 개선 계획 P2-5): 역할을 낮추거나 사용 중지해 활성 관리자가 0명이 되면 거절 — 서비스 키도, 다른 관리자가 있으면 됨", { skip: NO_SEED_CARDS }, async () => {
  await rejects(() => as("admin", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.admin])), /마지막 활성 관리자/);
  await rejects(() => as("admin", () => db.query("update public.profiles set active = false where id = $1", [users.admin])), /마지막 활성 관리자/);
  await db.exec("set role service_role");
  try {
    await rejects(() => db.query("update public.profiles set role = 'dept_user' where id = $1", [users.admin]), /마지막 활성 관리자/);
  } finally {
    await db.exec("reset role");
  }
  // 다른 활성 관리자가 있으면 낮출 수 있음, 사용 중지된 관리자는 셈에 안 들어감
  await as("admin", () => db.query("update public.profiles set role = 'admin' where id = $1", [users.pmo]));
  await as("admin", () => db.query("update public.profiles set active = false where id = $1", [users.pmo]));
  await rejects(() => as("admin", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.admin])), /마지막 활성 관리자/);
  await as("admin", () => db.query("update public.profiles set active = true where id = $1", [users.pmo]));
  await as("admin", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.admin]));
  // 원래대로(성과관리팀이 된 원래 관리자를 남은 관리자가 되돌리고, 남은 관리자를 다시 성과관리팀으로)
  await as("pmo", () => db.query("update public.profiles set role = 'admin' where id = $1", [users.admin]));
  await as("admin", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.pmo]));
  assert.deepEqual((await db.query<{ role: string }>("select role from public.profiles where id in ($1, $2) order by id", [users.pmo, users.admin])).rows.map((r) => r.role), ["pmo", "admin"]);
});

const cardOf = async (team: string) =>
  (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = $1 and c.status = 'active' order by c.id limit 1", [team])).rows[0].id;

test("담당자 계정 관리: 성과관리팀은 부서 담당자의 이름·부서·활성만 바꾸고, 역할·성과관리팀·관리자 행·메일은 못 바꾼다", { skip: NO_SEED_CARDS }, async () => {
  const qi = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  // 부서 담당자의 부서·활성·이름
  const moved = await as("pmo", () => db.query("update public.profiles set team_id = $1, display_name = '이동' where id = $2", [qi, users.license]));
  assert.equal(moved.affectedRows, 1);
  await as("pmo", () => db.query("update public.profiles set active = false where id = $1", [users.license]));
  await as("pmo", () => db.query("update public.profiles set active = true, team_id = $1 where id = $2", [lic, users.license]));
  // 역할 승격·성과관리팀 행·관리자 행·본인 행·메일은 안 됨
  await rejects(() => as("pmo", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.license])), /관리자만/);
  assert.equal((await as("pmo", () => db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.admin]))).affectedRows, 0, "관리자 행은 걸러짐");
  await rejects(() => as("pmo", () => db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.pmo])), /관리자만/);
  await rejects(() => as("pmo", () => db.query("update public.profiles set email = 'x@kca.test' where id = $1", [users.license])), /식별/);
  // 담당자는 자기 부서·메일을 못 바꿈, 관리자는 바꿈
  await rejects(() => as("inspector", () => db.query("update public.profiles set team_id = $1 where id = $2", [lic, users.inspector])), /관리자만/);
  await rejects(() => as("inspector", () => db.query("update public.profiles set email = 'y@kca.test' where id = $1", [users.inspector])), /식별/);
  await as("admin", () => db.query("update public.profiles set team_id = $1 where id = $2", [lic, users.license]));
});

test("과제 담당자(card_assignees): 성과관리팀이 같은 팀 활성 담당자만 지정하고, 담당자는 자기 행만 읽는다", { skip: NO_SEED_CARDS }, async () => {
  await db.query("delete from public.card_assignees"); // 앞의 시험이 채운 팀 전체 지정을 비우고 시작
  const own = await cardOf("검사기획팀");
  const other = await cardOf("자격기획팀");
  const add = "insert into public.card_assignees (card_id, user_id, assigned_by) values ($1, $2, $3)";
  await as("pmo", () => db.query(add, [own, users.inspector, users.pmo]));
  await as("pmo", () => db.query(add, [other, users.license, users.pmo]));
  assert.equal(await as("inspector", () => count("select 1 from public.card_assignees")), 1, "담당자는 자기 행만");
  assert.equal(await as("pmo", () => count("select 1 from public.card_assignees")), 2);
  // 다른 팀 과제·성과관리팀 계정·담당자 스스로 지정은 거절
  await rejects(() => as("pmo", () => db.query(add, [other, users.inspector, users.pmo])), /같은 부서/);
  await rejects(() => as("pmo", () => db.query(add, [own, users.pmo, users.pmo])), /부서 담당자 계정만/);
  await rejects(() => as("inspector", () => db.query(add, [own, users.inspector, users.inspector])), /row-level security/);
  assert.equal((await as("inspector", () => db.query("delete from public.card_assignees where user_id = $1", [users.inspector]))).affectedRows, 0, "담당자는 지우지 못함(행이 걸러짐)");
  assert.equal(await count("select 1 from public.card_assignees"), 2);
  // 사용 중지된 계정은 지정 못 함(이미 있는 지정은 남음)
  await as("pmo", () => db.query("update public.profiles set active = false where id = $1", [users.license]));
  await rejects(() => as("pmo", () => db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2) on conflict do nothing", [other, users.license])), /사용 중지/);
  await as("pmo", () => db.query("update public.profiles set active = true where id = $1", [users.license]));
});

test("과제 담당자: 사용자의 팀이 바뀌거나 카드의 팀이 바뀌면 어긋난 지정은 지워진다", { skip: NO_SEED_CARDS }, async () => {
  const qi = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const own = await cardOf("검사기획팀");
  const count0 = (sql: string, p: unknown[]) => count(sql, p);
  assert.equal(await count0("select 1 from public.card_assignees where user_id = $1", [users.inspector]), 1);
  // 사용자 팀 이동 → 그 사용자의 지정 삭제
  await as("pmo", () => db.query("update public.profiles set team_id = $1 where id = $2", [lic, users.inspector]));
  assert.equal(await count0("select 1 from public.card_assignees where user_id = $1", [users.inspector]), 0);
  await as("pmo", () => db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.inspector]));
  // 카드 팀 이동 → 그 카드의 지정 삭제
  await as("pmo", () => db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2)", [own, users.inspector]));
  await db.query("update public.cards set team_id = $1 where id = $2", [lic, own]);
  assert.equal(await count0("select 1 from public.card_assignees where card_id = $1", [own]), 0);
  await db.query("update public.cards set team_id = $1 where id = $2", [qi, own]);
  await db.query("delete from public.card_assignees");
});

test("성과관리팀 승격(붙여넣기 등록의 권한 열): 관리자만 부서 담당자를 성과관리팀으로 올리고, 올리면 담당 과제 지정이 지워진다", { skip: NO_SEED_CARDS }, async () => {
  const own = await cardOf("검사기획팀");
  await as("pmo", () => db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2) on conflict do nothing", [own, users.inspector]));
  assert.equal(await count("select 1 from public.card_assignees where user_id = $1", [users.inspector]), 1);
  await rejects(() => as("pmo", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.inspector])), /관리자만/);
  await rejects(() => as("inspector", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.inspector])), /관리자만/);
  await as("admin", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.inspector]));
  assert.equal(await count("select 1 from public.card_assignees where user_id = $1", [users.inspector]), 0, "권한이 바뀌면 담당 과제 지정은 지워짐");
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), 59, "성과관리팀이 되면 모든 과제를 봄");
  await as("admin", () => db.query("update public.profiles set role = 'dept_user' where id = $1", [users.inspector]));
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), 0, "부서 담당자로 돌아오면 지정이 없어 아무 과제도 안 보임");
  await assignTeams(); // 뒤의 시험을 위해 팀 과제 전체 지정을 되돌림
  assert.ok((await as("inspector", () => count("select 1 from public.cards"))) < 59);
});

test("권한 변경 기록(access_events, 20261116120000 — 감사 기록): 역할·팀·활성·담당 지정을 바꾸면 DB 트리거가 행위자와 바뀐 값을 남기고, 로그인 사용자는 직접 넣지 못하며(위조 막기), 담당자는 못 읽는다", { skip: NO_SEED_CARDS }, async () => {
  type Ev = { actor_id: string | null; target_user_id: string; action: string; detail: Record<string, unknown> };
  const take = async () => {
    const r = (await db.query<Ev>("select actor_id, target_user_id, action, detail from public.access_events order by id")).rows;
    await db.query("delete from public.access_events");
    return r;
  };
  const qi = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  await db.query("delete from public.access_events");

  // 로그인 사용자는 누구 이름으로도 직접 넣지 못함(성과관리팀·관리자 포함)
  const ins = "insert into public.access_events (actor_id, target_user_id, action, detail) values ($1, $2, 'user_added', '{}'::jsonb)";
  for (const who of ["pmo", "admin", "inspector"] as const) {
    await rejects(() => as(who, () => db.query(ins, [users[who], users.license])), /permission denied/);
  }
  await rejects(() => as("pmo", () => db.query("update public.access_events set action = 'x'")), /permission denied/);
  await rejects(() => as("pmo", () => db.query("delete from public.access_events")), /permission denied/);

  // 성과관리팀이 직접(PostgREST) 팀을 바꾸면: user_updated(바뀐 칸만) + 딸려 해제된 담당 지정(auto)
  const licCards = (await db.query<{ card_id: string }>("select card_id from public.card_assignees where user_id = $1 order by card_id", [users.license])).rows.map((r) => r.card_id);
  assert.ok(licCards.length > 0, "앞 시험이 팀 과제를 지정해 둠");
  await as("pmo", () => db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.license]));
  assert.deepEqual(await take(), [
    { actor_id: users.pmo, target_user_id: users.license, action: "user_updated", detail: { team: { from: lic, to: qi } } },
    { actor_id: users.pmo, target_user_id: users.license, action: "unassigned", detail: { count: licCards.length, card_ids: licCards.slice(0, 60), auto: true } },
  ]);

  // 이름만 바꾸면 남기지 않음, 활성 바꾸기는 중지·복구
  const name0 = (await db.query<{ display_name: string }>("select display_name from public.profiles where id = $1", [users.license])).rows[0].display_name;
  await as("pmo", () => db.query("update public.profiles set display_name = '이름만' where id = $1", [users.license]));
  await as("pmo", () => db.query("update public.profiles set active = false where id = $1", [users.license]));
  await as("pmo", () => db.query("update public.profiles set active = true, team_id = $1 where id = $2", [lic, users.license]));
  assert.deepEqual(await take(), [
    { actor_id: users.pmo, target_user_id: users.license, action: "user_deactivated", detail: { active: { from: true, to: false } } },
    { actor_id: users.pmo, target_user_id: users.license, action: "user_restored", detail: { team: { from: qi, to: lic }, active: { from: false, to: true } } },
  ]);

  // 담당 지정: 한 번에 여러 과제를 넣어도 사용자마다 한 줄, 빼기도 같음(직접 뺀 것은 auto 없음)
  const two = licCards.slice(0, 2).sort();
  await as("pmo", () => db.query("insert into public.card_assignees (card_id, user_id, assigned_by) select unnest($1::text[]), $2, $3", [two, users.license, users.pmo]));
  await as("pmo", () => db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2) on conflict do nothing", [two[0], users.license]));
  await as("pmo", () => db.query("delete from public.card_assignees where user_id = $1 and card_id = $2", [users.license, two[1]]));
  assert.deepEqual(await take(), [
    { actor_id: users.pmo, target_user_id: users.license, action: "assigned", detail: { count: 2, card_ids: two } },
    { actor_id: users.pmo, target_user_id: users.license, action: "unassigned", detail: { count: 1, card_ids: [two[1]] } },
  ], "이미 있는 지정(on conflict do nothing)은 남기지 않음");

  // 관리자의 역할 변경
  await as("admin", () => db.query("update public.profiles set role = 'pmo' where id = $1", [users.license]));
  await as("admin", () => db.query("update public.profiles set role = 'dept_user' where id = $1", [users.license]));
  assert.deepEqual(await take(), [
    { actor_id: users.admin, target_user_id: users.license, action: "user_updated", detail: { role: { from: "dept_user", to: "pmo" } } },
    { actor_id: users.admin, target_user_id: users.license, action: "unassigned", detail: { count: 1, card_ids: [two[0]], auto: true } },
    { actor_id: users.admin, target_user_id: users.license, action: "user_updated", detail: { role: { from: "pmo", to: "dept_user" } } },
  ]);

  // 서비스 키(계정 만들기·pnpm db:user)는 행위자 없이 경로만
  await db.exec("set role service_role");
  try {
    await db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.license]);
    await db.query("update public.profiles set team_id = $1 where id = $2", [lic, users.license]);
  } finally {
    await db.exec("reset role");
  }
  const sys = await take();
  assert.deepEqual(sys.map((e) => [e.actor_id, e.action, e.detail.via]), [[null, "user_updated", "system"], [null, "user_updated", "system"]]);

  // 읽기: 성과관리팀·관리자만
  await as("pmo", () => db.query("update public.profiles set active = false where id = $1", [users.license]));
  await as("pmo", () => db.query("update public.profiles set active = true where id = $1", [users.license]));
  assert.equal(await as("pmo", () => count("select 1 from public.access_events")), 2);
  assert.equal(await as("admin", () => count("select 1 from public.access_events")), 2);
  assert.equal(await as("inspector", () => count("select 1 from public.access_events")), 0);
  assert.equal(await as("license", () => count("select 1 from public.access_events")), 0, "자기 기록도 못 봄");
  await db.query("update public.profiles set display_name = $1 where id = $2", [name0, users.license]);
  await assignTeams(); // 뒤의 시험을 위해 팀 과제 전체 지정을 되돌림
});

test("권한 변경 기록: 계정이 지워지는 연쇄(auth.users 삭제 → 프로필 → 담당 지정)는 기록 때문에 막히지 않는다", { skip: NO_SEED_CARDS }, async () => {
  const tmp = "00000000-0000-0000-0000-0000000000aa";
  await db.query("insert into auth.users (id, email) values ($1, 'tmp@kca.test')", [tmp]);
  await db.query("update public.profiles set team_id = $1 where id = $2", [await teamId("자격기획팀"), tmp]);
  await db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2)", [await cardOf("자격기획팀"), tmp]);
  await db.query("delete from auth.users where id = $1", [tmp]);
  assert.equal(await count("select 1 from public.profiles where id = $1", [tmp]), 0);
  assert.equal(await count("select 1 from public.access_events where target_user_id = $1", [tmp]), 0, "지워진 계정의 기록은 대상 칸이 비워짐(on delete set null)");
  await db.query("delete from public.access_events");
});

test("카드 영구 삭제 기록(20261117170000): 카드 행이 지워지면 DB 트리거가 행위자·과제번호·제목을 access_events(card_purged)에 남기고, 서비스 키·직접 연결은 via system — 로그인 사용자는 직접 못 넣음", { skip: NO_SEED_CARDS }, async () => {
  const src = await cardOf("검사기획팀");
  const copy = (id: string, taskNo: string) =>
    db.query("insert into public.cards (id, eval_unit_id, task_no, title, team_id, edition, data, status) select $2, eval_unit_id, $3, '삭제 기록 시험', team_id, edition, data, 'retired' from public.cards where id = $1", [src, id, taskNo]);
  type Ev = { actor_id: string | null; target_user_id: string | null; detail: Record<string, unknown> };
  const events = async () => (await db.query<Ev>("select actor_id, target_user_id, detail from public.access_events where action = 'card_purged' order by id")).rows;
  try {
    await db.query("delete from public.access_events where action = 'card_purged'");
    await copy("시험/삭제기록1", "삭제기록-1");
    await copy("시험/삭제기록2", "삭제기록-2");
    await db.query("insert into public.card_edits (card_id, edited_by, before, after, summary) values ('시험/삭제기록1', $1, '{}', '{}', '이력')", [users.pmo]);
    const ev = await events();
    assert.equal(ev.length, 0, "넣기는 기록 안 함");
    assert.equal((await as("admin", () => db.query("delete from public.cards where id = $1 and status = 'retired'", ["시험/삭제기록1"]))).affectedRows, 1);
    assert.equal(await count("select 1 from public.card_edits where card_id = '시험/삭제기록1'"), 0, "카드 이력은 연쇄로 지워짐");
    await db.query("delete from public.cards where id = $1", ["시험/삭제기록2"]); // 스크립트(직접 연결)
    const eu = (await db.query<{ e: string }>("select eval_unit_id as e from public.cards where id = $1", [src])).rows[0].e;
    assert.deepEqual(await events(), [
      { actor_id: users.admin, target_user_id: null, detail: { card_id: "시험/삭제기록1", task_no: "삭제기록-1", title: "삭제 기록 시험", eval_unit_id: eu, status: "retired" } },
      { actor_id: null, target_user_id: null, detail: { card_id: "시험/삭제기록2", task_no: "삭제기록-2", title: "삭제 기록 시험", eval_unit_id: eu, status: "retired", via: "system" } },
    ]);
    // 로그인 사용자는 표지가 있어도 기록을 직접 넣지 못함(위조 막기), 읽기는 성과관리팀·관리자만
    await rejects(() => as("admin", () => db.query("insert into public.access_events (actor_id, action, detail) values ($1, 'card_purged', '{}'::jsonb)", [users.admin])), /permission denied/);
    assert.equal(await as("pmo", () => count("select 1 from public.access_events where action = 'card_purged'")), 2);
    assert.equal(await as("inspector", () => count("select 1 from public.access_events where action = 'card_purged'")), 0);
  } finally {
    await db.query("delete from public.cards where id = any($1)", [["시험/삭제기록1", "시험/삭제기록2"]]);
    await db.query("delete from public.access_events where action = 'card_purged'");
  }
});

test("카드 영구 삭제 정책(20261122120000): 앱 서버 표지가 있어도 관리자의 보관 카드만 지워짐 — 성과관리팀(활성·보관)·관리자(활성)·부서 담당자·표지 없는 관리자는 0행", { skip: NO_SEED_CARDS }, async () => {
  const src = await cardOf("검사기획팀");
  const cases: Array<{ k: string; who: keyof typeof users; status: string; mark?: null }> = [
    { k: "pmo_active", who: "pmo", status: "active" },
    { k: "pmo_retired", who: "pmo", status: "retired" },
    { k: "admin_active", who: "admin", status: "active" },
    { k: "admin_retired", who: "admin", status: "retired" },
    { k: "dept", who: "inspector", status: "active" }, // 자기 팀·지정된 활성 과제(읽을 수 있는 카드)
    { k: "admin_nomark", who: "admin", status: "retired", mark: null }, // 표지 없음(앱 밖 직접 요청)
  ];
  const id = (k: string) => `시험/삭제정책-${k}`;
  try {
    for (const { k, status } of cases) {
      await db.query(
        "insert into public.cards (id, eval_unit_id, task_no, title, team_id, edition, data, status) select $2, eval_unit_id, $3, '삭제 정책 시험', team_id, edition, data, $4 from public.cards where id = $1",
        [src, id(k), `삭제정책-${k}`, status],
      );
    }
    await db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2)", [id("dept"), users.inspector]);
    const got: Record<string, number> = {};
    for (const { k, who, mark } of cases) got[k] = (await as(who, () => db.query("delete from public.cards where id = $1", [id(k)]), mark)).affectedRows ?? 0;
    assert.deepEqual(got, { pmo_active: 0, pmo_retired: 0, admin_active: 0, admin_retired: 1, dept: 0, admin_nomark: 0 });
    assert.equal(await count("select 1 from public.cards where id like '시험/삭제정책-%'"), 5, "막힌 카드는 그대로 남음");
  } finally {
    await db.query("delete from public.cards where id like '시험/삭제정책-%'");
    await db.query("delete from public.access_events where action = 'card_purged'");
  }
});

test("본부 표기 정정(20260930120000): 방송콘텐츠진흥팀의 방송미디어부만 방송미디어본부로 바뀌고 여러 번 돌려도 같다", { skip: NO_SEED_CARDS }, async () => {
  const sql = readFileSync(join(MIGRATIONS, "20260930120000_users_assignees.sql"), "utf8");
  const fix = sql.split("\n").filter((l) => l.startsWith("update public.teams set hq")).join("\n");
  assert.ok(fix, "정정 문장이 있어야 함");
  const hqOf = async (name: string) => (await db.query<{ hq: string }>("select hq from public.teams where name = $1", [name])).rows[0].hq;
  const before = await hqOf("검사기획팀");
  await db.query("update public.teams set hq = '방송미디어부' where name = '방송콘텐츠진흥팀'");
  await db.exec(fix);
  await db.exec(fix);
  assert.equal(await hqOf("방송콘텐츠진흥팀"), "방송미디어본부");
  assert.equal(await hqOf("검사기획팀"), before);
  // 다시 적재해도 되돌아가지 않게 시드 변환에도 같은 정정이 있음
  assert.equal(rows.teams.find((t) => t.name === "방송콘텐츠진흥팀")?.hq, "방송미디어본부");
});

test("월간 점검: 보낸 결과만 부서에 보이고, 부서는 확인만", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const r = await as("pmo", () => db.query<{ id: number }>("insert into public.inspections (card_id, period, result) values ($1, '2026-09', '{\"summary\":\"점검\"}') returning id", [own]));
  const id = r.rows[0].id;
  assert.equal(await as("inspector", () => count("select 1 from public.inspections")), 0, "draft는 안 보임");
  await as("pmo", () => db.query("update public.inspections set status = 'sent' where id = $1", [id]));
  assert.equal(await as("inspector", () => count("select 1 from public.inspections")), 1);
  await rejects(() => as("inspector", () => db.query("update public.inspections set status = 'acknowledged', result = '{}' where id = $1", [id])), /성과관리팀만/);
  // 보낸 점검표는 성과관리팀도 내용을 못 고침(20261027100000 — 예전에는 서버 액션만 막았음): 상태만 그대로 두든, 보내기 취소와 함께든
  for (const sql of ["update public.inspections set result = '{\"summary\":\"고침\"}' where id = $1", "update public.inspections set model = 'x', knowledge_keys = '{k}' where id = $1", "update public.inspections set status = 'draft', result = '{}' where id = $1"]) {
    await rejects(() => as("pmo", () => db.query(sql, [id])), /보내기를 취소한 뒤/);
  }
  assert.equal((await db.query<{ s: string }>("select result->>'summary' as s from public.inspections where id = $1", [id])).rows[0].s, "점검", "내용 그대로");
  // 보내기 취소(상태만 → 초안)는 허용, 초안은 고칠 수 있고 다시 보낼 수 있음
  await as("pmo", () => db.query("update public.inspections set status = 'draft' where id = $1", [id]));
  assert.equal(await as("inspector", () => count("select 1 from public.inspections")), 0, "취소한 점검표는 부서에 안 보임");
  await as("pmo", () => db.query("update public.inspections set result = '{\"summary\":\"점검\"}', model = 'manual' where id = $1", [id]));
  await as("pmo", () => db.query("update public.inspections set status = 'sent' where id = $1", [id]));
  // 부서의 확인(상태만 → acknowledged)은 보낸 점검표에서 허용
  await as("inspector", () => db.query("update public.inspections set status = 'acknowledged' where id = $1", [id]));
  // 부서가 확인한 점검표는 성과관리팀도 못 고침(2026-10-10 개선 계획 P1-2 — 예전에는 성과관리팀 직접 호출이면 뚫렸음), 서비스 키는 막지 않음
  await rejects(() => as("pmo", () => db.query("update public.inspections set result = '{}' where id = $1", [id])), /확인한 점검표/);
  await rejects(() => as("pmo", () => db.query("update public.inspections set status = 'draft' where id = $1", [id])), /확인한 점검표/);
  await db.query("update public.inspections set model = 'svc' where id = $1", [id]);
  await db.query("delete from public.inspections where id = $1", [id]);
});

test("카드 전용 자료 파일: 자기 카드 폴더에만 올린다", { skip: NO_SEED_CARDS }, async () => {
  const [own, other] = (
    await db.query<{ uid: string; team: string }>(
      "select c.uid::text as uid, t.name as team from public.cards c join public.teams t on t.id = c.team_id where t.name in ('검사기획팀', '자격기획팀') order by t.name = '검사기획팀' desc limit 100",
    )
  ).rows.reduce<string[]>((acc, r) => {
    if (r.team === "검사기획팀" && !acc[0]) acc[0] = r.uid;
    if (r.team === "자격기획팀" && !acc[1]) acc[1] = r.uid;
    return acc;
  }, []);
  const put = "insert into storage.objects (bucket_id, name) values ('card-materials', $1)";
  await as("inspector", () => db.query(put, [`${own}/a.pdf`]));
  await rejects(() => as("inspector", () => db.query(put, [`${other}/b.pdf`])), /row-level security/);
  assert.equal(await as("license", () => count("select 1 from storage.objects where bucket_id = 'card-materials'")), 0);
  await rejects(() => as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('knowledge', 'x/y.pdf')")), /row-level security/);
});

test("첨부 읽은 글(20261117170000 — 사용자 권한 + 표지): 표지가 있으면 그 자료를 쓸 수 있는 사람만 읽은 글 칸만 고치고, 표지 없음·다른 칸·남의 자료·잠긴 근거·제출한 보고서(부서)는 거절", { skip: NO_SEED_CARDS }, async () => {
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const own = (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 order by c.id limit 1", [users.inspector])).rows[0];
  const other = await cardOf("자격기획팀");
  const parsed = (text: string) => `set parsed_text = '${text}', parse_status = 'parsed', parser_version = 'v', parsed_at = now(), parse_error = null, parsed_chars = ${text.length}, sha256 = 'h'`;
  const upd = (table: string, who: keyof typeof users, id: string, text: string, mark?: string | null) =>
    as(who, () => db.query(`update public.${table} ${parsed(text)} where id = $1`, [id]), mark).then((r) => r.affectedRows ?? 0);
  const textOf = async (table: string, id: string) => (await db.query<{ t: string | null }>(`select parsed_text as t from public.${table} where id = $1`, [id])).rows[0].t;
  const year = 2046;
  const reportIds: number[] = [];
  let cm = "";
  try {
    // 카드 전용 자료: 등록은 등록 칸만(읽은 글은 기본값 — 아직 안 읽음), 읽은 글 칸을 함께 넣으면 거절
    await rejects(() => as("inspector", () => db.query("insert into public.card_materials (card_id, storage_path, file_name, uploaded_by, parsed_text, parse_status) values ($1, 'x/z.hwp', 'z.hwp', $2, '글', 'parsed')", [own.id, users.inspector])), /permission denied/);
    cm = (await as("inspector", () => db.query<{ id: string }>("insert into public.card_materials (card_id, storage_path, file_name, mime_type, bytes, uploaded_by) values ($1, 'x/a.hwp', 'a.hwp', null, 1, $2) returning id", [own.id, users.inspector]))).rows[0].id;
    assert.equal(await count("select 1 from public.card_materials where id = $1 and parse_status = 'pending' and parsed_text is null and sha256 is null", [cm]), 1, "기본은 아직 안 읽음");

    // 표지가 있으면 카드 쓰기 권한이 있는 사람(담당 부서·성과관리팀·관리자)이 읽은 글 칸을 씀
    for (const who of ["inspector", "pmo", "admin"] as const) assert.equal(await upd("card_materials", who, cm, `글-${who}`), 1, who);
    assert.equal(await textOf("card_materials", cm), "글-admin");
    // 표지 없음·틀린 표지는 RLS 오류(행은 보이지만 WITH CHECK에서 거절), 남의 부서는 행이 안 보여 0행
    await rejects(() => upd("card_materials", "inspector", cm, "위조", null), /row-level security/);
    await rejects(() => upd("card_materials", "pmo", cm, "위조", "wrong"), /row-level security/);
    assert.equal(await upd("card_materials", "license", cm, "위조"), 0, "남의 부서 자료");
    // 다른 칸은 표지가 있어도 권한 없음
    for (const sql of ["update public.card_materials set storage_path = 'y/b.hwp' where id = $1", "update public.card_materials set file_name = 'b.hwp' where id = $1"])
      await rejects(() => as("admin", () => db.query(sql, [cm])), /permission denied/);
    await rejects(() => as("inspector", () => db.query("update public.card_materials set card_id = $2 where id = $1", [cm, other])), /permission denied/);
    await rejects(() => as("inspector", () => db.query("update public.card_materials set parse_status = 'done' where id = $1", [cm])), /check/);
    assert.equal(await textOf("card_materials", cm), "글-admin", "거절된 쓰기는 글을 바꾸지 않음");

    // 잠긴 근거(제출·승인한 보고서 초안의 근거 자료 — 20261104100000)는 누구도 읽은 글을 못 바꿈, 확정을 풀면 다시 씀
    const ins = "insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, $2, $3, $4) returning id";
    const lockReport = (await as("pmo", () => db.query<{ id: number }>(ins, [own.eval_unit_id, year, insp, users.pmo]))).rows[0].id;
    reportIds.push(lockReport);
    await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1)", [own.id, year, JSON.stringify({ version: 3, rows: [], sources: [{ kind: "card", id: cm, name: "a.hwp" }] })]);
    await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [lockReport]));
    for (const who of ["inspector", "pmo", "admin"] as const) assert.equal(await upd("card_materials", who, cm, "확정 뒤 바꿈"), 0, `${who}: 잠긴 근거`);
    assert.equal(await textOf("card_materials", cm), "글-admin");
    await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [lockReport]));
    assert.equal(await upd("card_materials", "inspector", cm, "다시 씀"), 1, "확정을 풀면 다시 씀");

    // 보고서 추가자료: 표지 + 제출 전 팀·성과관리팀(3차 전 행 판정 그대로)
    const mine = (await as("pmo", () => db.query<{ id: number }>(ins, ["BZ-1", 2035, insp, users.pmo]))).rows[0].id;
    const theirs = (await as("pmo", () => db.query<{ id: number }>(ins, ["BZ-1", 2035, lic, users.pmo]))).rows[0].id;
    reportIds.push(mine, theirs);
    await rejects(() => as("inspector", () => db.query("insert into public.report_materials (report_id, storage_path, file_name, uploaded_by, parsed_text) values ($1, $2, 'z.pdf', $3, '글')", [mine, `${mine}/z.pdf`, users.inspector])), /permission denied/);
    const rm = (await as("inspector", () => db.query<{ id: string }>("insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values ($1, $2, 'a.pdf', $3) returning id", [mine, `${mine}/a.pdf`, users.inspector]))).rows[0].id;
    assert.equal((await db.query<{ parse_status: string }>("select parse_status from public.report_materials where id = $1", [rm])).rows[0].parse_status, "pending", "기본은 아직 안 읽음");
    assert.equal(await upd("report_materials", "inspector", rm, "보고서 글"), 1);
    await rejects(() => upd("report_materials", "inspector", rm, "위조", null), /row-level security/);
    assert.equal(await upd("report_materials", "license", rm, "위조"), 0, "남의 부서 보고서");
    await rejects(() => as("inspector", () => db.query("update public.report_materials set report_id = $2 where id = $1", [rm, theirs])), /permission denied/);
    await rejects(() => as("inspector", () => db.query("update public.report_materials set storage_path = 'x' where id = $1", [rm])), /permission denied/);
    await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [mine]));
    await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [mine]));
    assert.equal(await upd("report_materials", "inspector", rm, "제출 뒤"), 0, "제출한 보고서는 부서가 못 바꿈");
    assert.equal(await upd("report_materials", "pmo", rm, "성과관리팀"), 1, "성과관리팀은 바꿈(지우기와 같은 판정)");
    assert.equal(await textOf("report_materials", rm), "성과관리팀");
  } finally {
    // 뒤 테스트의 건수에 끼지 않게 치움
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year]);
    await db.query("delete from public.report_materials where report_id = any($1)", [reportIds]);
    await db.query("delete from public.reports where id = any($1)", [reportIds]);
    if (cm) await db.query("delete from public.card_materials where id = $1", [cm]);
  }
});

test("AI 호출 기록: 캐시 쓰기 중 1시간 캐시 몫을 따로 남긴다", { skip: NO_SEED_CARDS }, async () => {
  await db.query("insert into public.ai_requests (user_id, feature, status, cache_write_tokens, cache_write_1h_tokens) values ($1, 'card_assist', 'ok', 10, 4)", [users.inspector]); // 사용자 쓰기는 rpc만(20261116110000) — 열 확인이라 관리자 권한으로
  assert.equal(await count("select 1 from public.ai_requests where cache_write_1h_tokens = 4"), 1);
  await db.query("delete from public.ai_requests where cache_write_1h_tokens = 4");
});

/** 끝맺기 키와 그 sha256(hex) — 서버(lib/ai/request-log.ts)가 시작 때 해시만 보내고 끝맺을 때 키를 보냄 */
const aiKey = (k: string) => ({ key: k, hash: createHash("sha256").update(k, "utf8").digest("hex") });
type AiStart = { ok: boolean; ids?: number[]; running?: number; recent?: number; paused?: boolean };
/** start_ai_request rpc(20261116110000)를 사용자로 부름 */
async function startAi(who: keyof typeof users, o: { feature?: string; card?: string | null; job?: string | null; hashes?: string[]; batch?: boolean } = {}): Promise<AiStart> {
  const r = await as(who, () =>
    db.query<{ r: AiStart }>("select public.start_ai_request($1, $2, $3, $4, $5::text[], $6) as r", [o.feature ?? "card_assist", o.card ?? null, null, o.job ?? null, o.hashes ?? [aiKey(`${who}-${Math.random()}`).hash], o.batch ?? false]),
  );
  return r.rows[0].r;
}
/** finish_ai_request rpc — 고쳤으면 true */
async function finishAi(who: keyof typeof users, id: number, key: string, extra = ""): Promise<boolean> {
  const r = await as(who, () => db.query<{ r: boolean }>(`select public.finish_ai_request(p_id => $1, p_key => $2, p_status => 'ok'${extra}) as r`, [id, key]));
  return r.rows[0].r;
}
const clearAi = () => db.query("delete from public.ai_requests where user_id = any($1)", [Object.values(users)]);

test("AI 호출 기록 쓰기(20261116110000 — 웹 취약점 점검): 로그인 사용자는 표에 직접 넣지도·고치지도 못하고 rpc로만 — 시작은 읽을 수 있는 카드만·자기 이름으로, anon·로그인 없음은 거절", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 limit 1", [users.inspector])).rows[0].id;
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0].id;
  try {
    // 직접 넣기·고치기(가짜 토큰 행·진행 중 행 닫기)는 권한 없음
    await rejects(() => as("inspector", () => db.query("insert into public.ai_requests (user_id, card_id, feature, status, output_tokens) values ($1, $2, 'card_assist', 'ok', 999)", [users.inspector, own])), /permission denied/);
    const k = aiKey("a");
    const s = await startAi("inspector", { card: own, hashes: [k.hash], job: "assist" });
    assert.ok(s.ok && s.ids?.length === 1);
    const id = s.ids![0];
    assert.equal(await count("select 1 from public.ai_requests where id = $1 and user_id = $2 and status = 'running' and job = 'assist' and finish_key_hash = $3", [id, users.inspector, k.hash]), 1, "자기 이름·running·키 해시");
    for (const sql of ["update public.ai_requests set status = 'ok' where id = $1", "update public.ai_requests set output_tokens = 1 where id = $1", "update public.ai_requests set job = 'chat' where id = $1"])
      await rejects(() => as("inspector", () => db.query(sql, [id])), /permission denied/);
    assert.equal(await count("select 1 from public.ai_requests where id = $1 and status = 'running'", [id]), 1);
    // 읽을 수 없는 카드로는 시작 못 함, 성과관리팀은 됨
    await rejects(() => startAi("inspector", { card: other }), /읽을 수 없는/);
    assert.ok((await startAi("pmo", { card: other })).ok);
    // 키 해시 모양이 아니거나 묶음이 아닌데 여러 행이면 거절, 작업 종류는 허용 목록만
    await rejects(() => startAi("inspector", { hashes: ["x"] }), /올바르지 않습니다/);
    await rejects(() => startAi("inspector", { hashes: [aiKey("1").hash, aiKey("2").hash] }), /올바르지 않습니다/);
    await rejects(() => startAi("license", { job: "nope" }), /check constraint|violates/);
    // 로그인 없음·anon — 로그인 확인을 보려고 표지만 실음(표지 없음 → 표지 거절이 먼저인 순서는 app-write-rpc.test.ts)
    await setHeaders({ "x-app-write": TEST_WRITE_KEY });
    try {
      await rejects(() => db.query("select public.start_ai_request('card_assist', null, null, null, $1::text[])", [[aiKey("z").hash]]), /로그인이 필요/);
    } finally {
      await setHeaders(null);
    }
    await db.exec("set role anon");
    try {
      await rejects(() => db.query("select public.start_ai_request('card_assist', null, null, null, $1::text[])", [[aiKey("z").hash]]), /permission denied/);
      await rejects(() => db.query("select public.finish_ai_request(1, 'k', 'ok')"), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
    // 읽기: 본인과 성과관리팀·관리자
    assert.equal(await as("license", () => count("select 1 from public.ai_requests where id = $1", [id])), 0);
    assert.equal(await as("admin", () => count("select 1 from public.ai_requests where id = $1", [id])), 1);
  } finally {
    await clearAi();
  }
});

test("AI 작업 종류 fill(20261207110000 — 경평 초안 분량 보강 다시): 허용값에 있음(기능 report_block, 지표 작업처럼 카드 없이 running 행), 모르는 작업 종류는 거절", async () => {
  try {
    const s = await startAi("license", { feature: "report_block", job: "fill" });
    assert.ok(s.ok && s.ids?.length === 1);
    assert.equal(await count("select 1 from public.ai_requests where id = $1 and job = 'fill' and feature = 'report_block' and status = 'running' and card_id is null", [s.ids![0]]), 1);
    await rejects(() => startAi("license", { feature: "report_block", job: "fill-again" }), /check constraint|violates/);
  } finally {
    await clearAi();
  }
});

test("AI 호출 시작 rpc(20261117170000): 사용 중지 계정은 남은 토큰으로도 시작 못 함(행을 남기지 않음), 되살리면 다시 됨", { skip: NO_SEED_CARDS }, async () => {
  try {
    await db.query("update public.profiles set active = false where id = $1", [users.license]);
    await rejects(() => startAi("license"), /사용 중지/);
    assert.equal(await count("select 1 from public.ai_requests where user_id = $1", [users.license]), 0);
    await db.query("update public.profiles set active = true where id = $1", [users.license]);
    assert.equal((await startAi("license")).ok, true);
  } finally {
    await db.query("update public.profiles set active = true where id = $1", [users.license]);
    await clearAi();
  }
});

test("AI 호출 끝맺기 rpc(finish_ai_request): 주인·running·키가 맞을 때만 결과 열을 쓰고 키 해시를 비움 — 틀린 키·남의 행·끝난 행은 그대로(false)", { skip: NO_SEED_CARDS }, async () => {
  try {
    const k = aiKey("mine");
    const id = (await startAi("inspector", { hashes: [k.hash] })).ids![0];
    assert.equal(await finishAi("inspector", id, "틀린 키"), false, "틀린 키");
    assert.equal(await finishAi("license", id, k.key), false, "남의 행(키를 알아도)");
    assert.equal(await count("select 1 from public.ai_requests where id = $1 and status = 'running'", [id]), 1);
    const extra = ", p_model => 'cli/opus', p_output_tokens => 100, p_cache_write_1h_tokens => 4, p_duration_ms => 1234, p_timings => '{\"call\": 1000}'::jsonb";
    assert.equal(await finishAi("inspector", id, k.key, extra), true);
    assert.equal(
      await count("select 1 from public.ai_requests where id = $1 and status = 'ok' and model = 'cli/opus' and output_tokens = 100 and cache_write_1h_tokens = 4 and duration_ms = 1234 and timings->>'call' = '1000' and finished_at is not null and finish_key_hash is null", [id]),
      1,
    );
    // 끝난 행은 같은 키로도 다시 못 고침(두 번 불러도 처음 것이 남음)
    const r = await as("inspector", () => db.query<{ r: boolean }>("select public.finish_ai_request(p_id => $1, p_key => $2, p_status => 'error', p_output_tokens => 1) as r", [id, k.key]));
    assert.equal(r.rows[0].r, false);
    assert.equal(await count("select 1 from public.ai_requests where id = $1 and status = 'ok' and output_tokens = 100", [id]), 1);
    // 상태는 ok·error만, 오류 글은 300자까지
    const k2 = aiKey("second");
    const id2 = (await startAi("inspector", { hashes: [k2.hash] })).ids![0];
    await rejects(() => as("inspector", () => db.query("select public.finish_ai_request($1, $2, 'running')", [id2, k2.key])), /올바르지 않습니다/);
    await as("inspector", () => db.query("select public.finish_ai_request(p_id => $1, p_key => $2, p_status => 'error', p_error => $3)", [id2, k2.key, "가".repeat(400)]));
    assert.equal((await db.query<{ n: number }>("select length(error) as n from public.ai_requests where id = $1", [id2])).rows[0].n, 300);
  } finally {
    await clearAi();
  }
});

test("AI 작업 단계 표시 rpc(mark_ai_request_phase, 20261125120000 — 경평 집필 「1차 초안 저장됨」): 본인 작업 행만·running 또는 ok·20분 안·허용값만 쓰고, 표지 없으면 거절·남의 행·끝난(error)·작업 아닌·오래된 행은 false, 표 직접 고치기는 권한 없음", { skip: NO_SEED_CARDS }, async () => {
  const mark = async (who: keyof typeof users, id: number, phase: string | null = "first_saved", m: string | null = TEST_WRITE_KEY) =>
    (await as(who, () => db.query<{ r: boolean }>("select public.mark_ai_request_phase($1, $2) as r", [id, phase]), m)).rows[0].r;
  const phaseOf = async (id: number) => (await db.query<{ phase: string | null }>("select phase from public.ai_requests where id = $1", [id])).rows[0].phase;
  try {
    const k = aiKey("phase-running");
    const id = (await startAi("inspector", { feature: "report_section", job: "plan", hashes: [k.hash] })).ids![0];
    // 앱 밖 직접 요청(표지 없음·틀린 표지)은 거절하고 그대로
    for (const m of [null, "wrong"]) await rejects(() => mark("inspector", id, "first_saved", m), /앱 서버를 거친 요청만/);
    assert.equal(await phaseOf(id), null);
    // 남의 행은 관리자라도 못 고침
    assert.equal(await mark("license", id), false);
    assert.equal(await mark("admin", id), false);
    // 허용값 밖은 거절
    await rejects(() => mark("inspector", id, "fixing"), /단계 값이 올바르지 않습니다/);
    await rejects(() => mark("inspector", id, null), /단계 값이 올바르지 않습니다/);
    assert.equal(await phaseOf(id), null);
    // 본인·진행 중 작업 행 → 표시
    assert.equal(await mark("inspector", id), true);
    assert.equal(await phaseOf(id), "first_saved");
    // 경영관리·평가구분 집필: 1차 AI 호출을 ok로 끝맺은 뒤(결과 행 전)에도 표시
    const k2 = aiKey("phase-ok");
    const id2 = (await startAi("inspector", { feature: "report_section", job: "plan", hashes: [k2.hash] })).ids![0];
    assert.equal(await finishAi("inspector", id2, k2.key), true);
    assert.equal(await mark("inspector", id2), true);
    assert.equal(await phaseOf(id2), "first_saved");
    // error로 끝난 작업은 안 됨
    const k3 = aiKey("phase-error");
    const id3 = (await startAi("inspector", { feature: "report_section", job: "plan", hashes: [k3.hash] })).ids![0];
    await as("inspector", () => db.query("select public.finish_ai_request(p_id => $1, p_key => $2, p_status => 'error')", [id3, k3.key]));
    assert.equal(await mark("inspector", id3), false);
    // 작업 종류가 없는 호출(블록 보강 기록 등)은 안 됨
    const k4 = aiKey("phase-nojob");
    const id4 = (await startAi("inspector", { feature: "report_block", hashes: [k4.hash] })).ids![0];
    assert.equal(await mark("inspector", id4), false);
    assert.equal(await phaseOf(id4), null);
    // 표를 직접 고치지는 못함(rpc만), 표 허용값 밖은 직접 연결로도 check 위반
    await rejects(() => as("inspector", () => db.query("update public.ai_requests set phase = 'first_saved' where id = $1", [id4])), /permission denied/);
    await rejects(() => db.query("update public.ai_requests set phase = 'nope' where id = $1", [id4]), /check constraint|violates/);
    // 시작한 지 20분(정리 시간)이 지난 행은 안 됨
    await db.query("update public.ai_requests set phase = null, created_at = now() - interval '21 minutes' where id = $1", [id]);
    assert.equal(await mark("inspector", id), false);
    assert.equal(await phaseOf(id), null);
    // 비로그인은 실행 권한 없음
    await db.exec("set role anon");
    try {
      await rejects(() => db.query("select public.mark_ai_request_phase(1, 'first_saved')"), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
  } finally {
    await clearAi();
  }
});


test("AI 작업 단계 writing(20261208110000 — 답 쓰기 시작): 본인 작업 행에 쓰고, 이미 단계가 있으면(first_saved·writing) 덮지 않으며, first_saved는 writing 위에 씀", { skip: NO_SEED_CARDS }, async () => {
  const mark = async (who: keyof typeof users, id: number, phase: string) =>
    (await as(who, () => db.query<{ r: boolean }>("select public.mark_ai_request_phase($1, $2) as r", [id, phase]))).rows[0].r;
  const phaseOf = async (id: number) => (await db.query<{ phase: string | null }>("select phase from public.ai_requests where id = $1", [id])).rows[0].phase;
  try {
    const k = aiKey("phase-writing");
    const id = (await startAi("inspector", { feature: "report_section", job: "plan", hashes: [k.hash] })).ids![0];
    assert.equal(await mark("license", id, "writing"), false, "남의 행");
    assert.equal(await mark("inspector", id, "writing"), true);
    assert.equal(await phaseOf(id), "writing");
    assert.equal(await mark("inspector", id, "writing"), false, "이미 writing");
    assert.equal(await mark("inspector", id, "first_saved"), true, "1차 저장은 writing 위에");
    assert.equal(await phaseOf(id), "first_saved");
    assert.equal(await mark("inspector", id, "writing"), false, "first_saved를 덮지 않음");
    assert.equal(await phaseOf(id), "first_saved");
    await db.query("update public.ai_requests set phase = 'writing' where id = $1", [id]);
    await rejects(() => db.query("update public.ai_requests set phase = 'nope' where id = $1", [id]), /check constraint|violates/);
  } finally {
    await clearAi();
  }
});

test("AI 호출 기록 값 상한(20261117100000): 기능 이름은 코드의 기능 목록(FEATURE_TIER)만, mode·model·토큰·소요 시간·단계 시간은 호출 한 번의 상식 범위로 자름", { skip: NO_SEED_CARDS }, async () => {
  try {
    for (const feature of Object.keys(FEATURE_TIER)) {
      assert.equal((await startAi("inspector", { feature })).ok, true, feature);
      await clearAi();
    }
    for (const feature of ["가짜기능", "card_assist ", ""]) await rejects(() => startAi("inspector", { feature }), /올바르지 않습니다/);
    const k = aiKey("caps");
    const id = (await as("inspector", () => db.query<{ r: AiStart }>("select public.start_ai_request('card_chat', null, $1, null, $2::text[]) as r", ["m".repeat(500), [k.hash]]))).rows[0].r.ids![0];
    assert.equal((await db.query<{ n: number }>("select length(mode) as n from public.ai_requests where id = $1", [id])).rows[0].n, 60);
    const big = 2147483647;
    const extra = `, p_model => '${"x".repeat(5000)}', p_input_tokens => ${big}, p_output_tokens => -5, p_cache_read_tokens => ${big}, p_cache_write_tokens => ${big}, p_cache_write_1h_tokens => ${big}, p_duration_ms => ${big}, p_timings => '{"call": "${"y".repeat(5000)}"}'::jsonb`;
    assert.equal(await finishAi("inspector", id, k.key, extra), true);
    const row = (await db.query<Record<string, number | null>>("select length(model) as model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cache_write_1h_tokens, duration_ms, timings is null as no_timings from public.ai_requests where id = $1", [id])).rows[0];
    assert.deepEqual({ ...row }, { model: 100, input_tokens: 2_000_000, output_tokens: 0, cache_read_tokens: 2_000_000, cache_write_tokens: 2_000_000, cache_write_1h_tokens: 2_000_000, duration_ms: 86_400_000, no_timings: true });
    const k2 = aiKey("caps-2");
    const id2 = (await startAi("inspector", { hashes: [k2.hash] })).ids![0];
    assert.equal(await finishAi("inspector", id2, k2.key, ", p_timings => '[1, 2]'::jsonb"), true);
    assert.equal(await count("select 1 from public.ai_requests where id = $1 and timings is null", [id2]), 1, "객체가 아닌 단계 시간은 버림");
  } finally {
    await clearAi();
  }
});

test("AI 호출 시작 rpc 한도(start_ai_request): 동시·1분 수를 TS 한도(AI_LIMITS)와 같게 판정하고, 여러 안은 진행 중 0건일 때만·n건으로 셈, 그림 설명은 따로(DESCRIBE_LIMITS), 오래된 running은 닫음", { skip: NO_SEED_CARDS }, async () => {
  try {
    // 동시 실행: 상한까지 되고 그다음은 거절(행 안 생김)
    const keys = Array.from({ length: AI_LIMITS.perMinute + 1 }, (_, i) => aiKey(`k${i}`));
    const ids: number[] = [];
    for (let i = 0; i < AI_LIMITS.running; i++) ids.push((await startAi("inspector", { hashes: [keys[i].hash] })).ids![0]);
    const busy = await startAi("inspector");
    assert.deepEqual([busy.ok, busy.running], [false, AI_LIMITS.running]);
    assert.equal(await count("select 1 from public.ai_requests where user_id = $1", [users.inspector]), AI_LIMITS.running, "거절하면 행을 넣지 않음");
    // 여러 안: 진행 중이 있으면 거절
    assert.equal((await startAi("inspector", { batch: true, hashes: [aiKey("b1").hash, aiKey("b2").hash] })).ok, false);
    // 1분 수: 끝맺어도 최근 60초 안 호출로 셈
    for (let i = 0; i < ids.length; i++) assert.ok(await finishAi("inspector", ids[i], keys[i].key));
    for (let i = AI_LIMITS.running; i < AI_LIMITS.perMinute; i++) {
      const id = (await startAi("inspector", { hashes: [keys[i].hash] })).ids![0];
      assert.ok(await finishAi("inspector", id, keys[i].key));
    }
    const often = await startAi("inspector");
    assert.deepEqual([often.ok, often.running, often.recent], [false, 0, AI_LIMITS.perMinute]);
    // 다른 사람·그림 설명은 따로
    assert.ok((await startAi("license")).ok, "다른 사람 기록은 안 셈");
    const described: number[] = [];
    for (let i = 0; i < DESCRIBE_LIMITS.running; i++) described.push((await startAi("inspector", { feature: DESCRIBE_FEATURE })).ids![0]);
    const dBusy = await startAi("inspector", { feature: DESCRIBE_FEATURE });
    assert.deepEqual([dBusy.ok, dBusy.running], [false, DESCRIBE_LIMITS.running], "그림 설명 동시 상한");
    await db.query("update public.ai_requests set status = 'ok' where id = any($1)", [described]);
    await db.query(
      "insert into public.ai_requests (user_id, feature, status) select $1, $2, 'ok' from generate_series(1, $3)",
      [users.inspector, DESCRIBE_FEATURE, DESCRIBE_LIMITS.perMinute - DESCRIBE_LIMITS.running],
    );
    const dOften = await startAi("inspector", { feature: DESCRIBE_FEATURE });
    assert.deepEqual([dOften.ok, dOften.recent], [false, DESCRIBE_LIMITS.perMinute], "그림 설명 1분 상한");
    await clearAi();

    // 여러 안: n건으로 1분 상한에 셈(최근 + n > 상한이면 거절), 한 번에 상한까지
    const many = (n: number) => Array.from({ length: n }, (_, i) => aiKey(`m${n}-${i}`).hash);
    await db.query("insert into public.ai_requests (user_id, feature, status) select $1, 'card_chat', 'ok' from generate_series(1, $2)", [users.inspector, AI_LIMITS.perMinute - 2]);
    assert.equal((await startAi("inspector", { batch: true, hashes: many(3) })).ok, false);
    const two = await startAi("inspector", { batch: true, hashes: many(2), job: "alts" });
    assert.equal(two.ids?.length, 2, "딱 상한");
    assert.deepEqual((await db.query<{ job: string | null }>("select job from public.ai_requests where id = any($1) order by id", [two.ids])).rows.map((r) => r.job), ["alts", null], "작업 종류는 첫 행에만");
    await rejects(() => startAi("license", { batch: true, hashes: many(AI_LIMITS.perMinute + 1) }), /올바르지 않습니다/);
    await clearAi();

    // 오래된 running(끝맺지 못한 호출)은 시작할 때 error로 닫고 세지 않음 — 상한 직전 것은 그대로
    const staleMin = AI_LIMITS.staleMs / 60_000;
    await db.query(
      "insert into public.ai_requests (user_id, feature, status, created_at) values ($1, 'report_section', 'running', now() - make_interval(mins => $2 + 1)), ($1, 'report_section', 'running', now() - make_interval(mins => $2 + 1)), ($1, 'report_section', 'running', now() - make_interval(mins => $2 - 1))",
      [users.inspector, staleMin],
    );
    const fresh = await startAi("inspector");
    assert.ok(fresh.ok, "오래된 두 건은 세지 않음(남은 진행 중 1건)");
    assert.equal(await count("select 1 from public.ai_requests where user_id = $1 and status = 'error' and error like '중단%'", [users.inspector]), 2);
    assert.equal(await count("select 1 from public.ai_requests where user_id = $1 and status = 'running'", [users.inspector]), 2);
  } finally {
    await clearAi();
  }
});

test("AI 호출 시작 rpc 월간 점검 동시 한도(20261125110000): 점검은 INSPECT_LIMITS.running(= 일괄 동시 수 4)까지 시작되고 그다음은 거절, 점검이 AI_LIMITS.running건 돌면 다른 기능은 거절", { skip: NO_SEED_CARDS }, async () => {
  assert.equal(BATCH_CONCURRENCY, INSPECT_LIMITS.running, "일괄 점검 동시 수 = 점검 동시 한도");
  assert.ok(INSPECT_LIMITS.running < AI_LIMITS.perMinute, "1분 상한보다 작아야 동시 한도까지 시작됨");
  try {
    // 점검: 한도까지 되고 그다음은 거절(행 안 생김) — DB 함수의 값이 코드 상수와 같음
    for (let i = 0; i < INSPECT_LIMITS.running; i++) assert.equal((await startAi("inspector", { feature: INSPECT_FEATURE })).ok, true, `점검 ${i + 1}건째`);
    const busy = await startAi("inspector", { feature: INSPECT_FEATURE });
    assert.deepEqual([busy.ok, busy.running], [false, INSPECT_LIMITS.running]);
    assert.equal(await count("select 1 from public.ai_requests where user_id = $1", [users.inspector]), INSPECT_LIMITS.running, "거절하면 행을 넣지 않음");
    await clearAi();
    // 점검이 다른 기능 한도만큼 돌면 다른 기능은 거절(진행 중 수는 함께 셈), 점검은 더 시작됨
    for (let i = 0; i < AI_LIMITS.running; i++) assert.ok((await startAi("inspector", { feature: INSPECT_FEATURE })).ok);
    const other = await startAi("inspector", { feature: "card_assist" });
    assert.deepEqual([other.ok, other.running], [false, AI_LIMITS.running], "작성지원은 동시 2건 한도 그대로");
    assert.equal((await startAi("inspector", { feature: INSPECT_FEATURE })).ok, true, "점검은 한도 4까지 더 시작됨");
    // 그림 설명은 여전히 따로
    assert.equal((await startAi("inspector", { feature: DESCRIBE_FEATURE })).ok, true);
  } finally {
    await clearAi();
  }
});

// ── 접속 기록·AI 일시 중지(20261118140000) ─────────────────────────────────────────────────────
/** log_access rpc를 사용자로 부름(표지 mark — 기본은 맞는 표지) */
const logAs = (who: keyof typeof users, args: unknown[] = ["visit", null, "203.0.113.7", "Chrome · Windows", null], mark: string | null = TEST_WRITE_KEY) =>
  as(who, () => db.query("select public.log_access($1, $2, $3, $4, $5::jsonb)", args), mark);

test("접속 기록(access_logs): rpc log_access로 자기 이름으로만 넣고(표지 없으면 거절·허용 목록 밖 거절), 관리자만 읽고(성과관리팀·부서 0행), 누구도 고치거나 지우지 못함(서비스 키·postgres 포함)", { skip: NO_SEED_CARDS }, async () => {
  const before = await count("select 1 from public.access_logs");
  // 표지 없음·틀린 표지 → 42501, 행 없음
  await rejects(() => logAs("inspector", undefined, null), /앱 서버를 거친 요청만/);
  await rejects(() => logAs("inspector", undefined, "wrong"), /앱 서버를 거친 요청만/);
  assert.equal(await count("select 1 from public.access_logs"), before);
  // 표에 직접 넣기 권한 없음(남의 이름으로 쓰기 시도 포함)
  await rejects(() => as("inspector", () => db.query("insert into public.access_logs (user_id, action) values ($1, 'login')", [users.admin])), /permission denied/);
  // 넣기: user_id는 auth.uid() — 인자로 남의 id를 줄 칸이 없음
  await logAs("inspector", ["download", "uid-1", "203.0.113.7", "Chrome · Windows", JSON.stringify({ kind: "card_hwpx", name: "1-가.hwpx" })]);
  await logAs("pmo", ["login", null, null, null, null]);
  assert.equal(await count("select 1 from public.access_logs where user_id = $1 and action = 'download' and target = 'uid-1' and ip = '203.0.113.7' and detail->>'kind' = 'card_hwpx'", [users.inspector]), 1);
  assert.equal(await count("select 1 from public.access_logs where user_id = $1 and action = 'login'", [users.pmo]), 1);
  // 허용 목록 밖·길이·detail 모양은 거절(22023)
  for (const args of [["page_view", null, null, null, null], ["visit", "x".repeat(201), null, null, null], ["visit", null, "1".repeat(101), null, null], ["visit", null, null, "u".repeat(201), null], ["visit", null, null, null, "[1]"], ["visit", null, null, null, JSON.stringify({ t: "a".repeat(5000) })]])
    await rejects(() => logAs("inspector", args), /올바르지 않습니다/);
  // 로그인 없음(표지는 맞음) → 거절
  await setHeaders({ "x-app-write": TEST_WRITE_KEY });
  try {
    await rejects(() => db.query("select public.log_access('visit')"), /로그인이 필요/);
  } finally {
    await setHeaders(null);
  }
  // anon은 실행 권한 없음
  await db.exec("set role anon");
  try {
    await rejects(() => db.query("select public.log_access('visit')"), /permission denied/);
  } finally {
    await db.exec("reset role");
  }
  // 읽기: 관리자만
  const total = await count("select 1 from public.access_logs");
  assert.equal(await as("admin", () => count("select 1 from public.access_logs")), total);
  assert.equal(await as("pmo", () => count("select 1 from public.access_logs")), 0, "성과관리팀은 자기 기록도 0행");
  assert.equal(await as("inspector", () => count("select 1 from public.access_logs")), 0, "부서 담당자 0행");
  // 고치기·지우기: 로그인 사용자(관리자 포함)는 권한 없음
  for (const who of ["admin", "pmo", "inspector"] as const) {
    await rejects(() => as(who, () => db.query("update public.access_logs set ip = '0.0.0.0'")), /permission denied/);
    await rejects(() => as(who, () => db.query("delete from public.access_logs")), /permission denied/);
  }
  // 서비스 키·postgres도 트리거가 막음(수정·삭제·비우기)
  for (const role of ["service_role", null]) {
    if (role) await db.exec(`set role ${role}`);
    try {
      await rejects(() => db.query("update public.access_logs set ip = '0.0.0.0'"), /고치거나 지울 수 없습니다/);
      await rejects(() => db.query("delete from public.access_logs"), /고치거나 지울 수 없습니다/);
      if (!role) await rejects(() => db.query("truncate public.access_logs"), /고치거나 지울 수 없습니다/);
    } finally {
      if (role) await db.exec("reset role");
    }
  }
  assert.equal(await count("select 1 from public.access_logs where ip = '0.0.0.0'"), 0);
  assert.equal(await count("select 1 from public.access_logs"), total, "지워진 행 없음");
});

test("AI 일시 중지(app_switches·set_ai_paused·start_ai_request): 관리자만 켜고 끄고(표지 필요), 켜면 시작이 paused를 돌려주고 running 행을 만들지 않음, 끄면 예전과 같음 — 스위치는 로그인 사용자 모두 읽음", { skip: NO_SEED_CARDS }, async () => {
  const pause = (who: keyof typeof users, on: boolean, mark: string | null = TEST_WRITE_KEY) => as(who, () => db.query<{ r: { on: boolean; reason: string | null } }>("select public.set_ai_paused($1, $2) as r", [on, on ? "점검 중" : null]), mark);
  try {
    assert.equal((await as("inspector", () => db.query<{ is_on: boolean }>("select is_on from public.app_switches where name = 'ai_paused'"))).rows[0].is_on, false, "기본 꺼짐·부서도 읽음");
    await rejects(() => pause("pmo", true), /관리자만/);
    await rejects(() => pause("inspector", true), /관리자만/);
    await rejects(() => pause("admin", true, null), /앱 서버를 거친 요청만/);
    await rejects(() => as("admin", () => db.query("update public.app_switches set is_on = true")), /permission denied/);
    await rejects(() => as("admin", () => db.query("select public.set_ai_paused(true, $1)", ["가".repeat(201)])), /올바르지 않습니다/);
    assert.deepEqual((await pause("admin", true)).rows[0].r.on, true);
    assert.equal(await count("select 1 from public.app_switches where name = 'ai_paused' and is_on and reason = '점검 중' and updated_by = $1", [users.admin]), 1);
    // 멈춤: 모두(관리자 포함) paused, 행 없음 — 여러 안 묶음도
    for (const who of ["inspector", "pmo", "admin"] as const) assert.deepEqual(await startAi(who), { ok: false, paused: true });
    assert.deepEqual(await startAi("inspector", { batch: true, hashes: [aiKey("p1").hash, aiKey("p2").hash] }), { ok: false, paused: true });
    assert.equal(await count("select 1 from public.ai_requests where user_id = any($1)", [Object.values(users)]), 0, "running 행을 만들지 않음");
    // 다시 켜기(멈춤 끄기) → 예전과 같음
    assert.equal((await pause("admin", false)).rows[0].r.on, false);
    const s = await startAi("inspector");
    assert.equal(s.ok, true);
    assert.equal(s.ids?.length, 1);
  } finally {
    await db.query("update public.app_switches set is_on = false, reason = null where name = 'ai_paused'");
    await clearAi();
  }
});

test("AI 백그라운드 작업 결과(ai_results, 20261106100000): 본인 결과만 읽고 지움(성과관리팀·관리자도 남의 답은 못 읽음), 자기 작업 기록에만 넣음, 만료 행은 안 보이고 다음 넣기 때 지워짐, 작업 종류는 넣을 때만·과제 영구 삭제면 연쇄", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 order by c.id limit 1", [users.inspector])).rows[0].id;
  const job = (who: keyof typeof users, card: string | null, kind: string | null = "assist") =>
    db.query<{ id: number }>("insert into public.ai_requests (user_id, card_id, feature, status, job) values ($1, $2, 'card_assist', 'running', $3) returning id", [users[who], card, kind]).then((r) => r.rows[0].id); // 사용자 쓰기는 rpc(한도 있음) — 결과 표 시험이라 관리자 권한으로
  const put = (who: keyof typeof users, req: number, card: string | null, o: { user?: keyof typeof users; feature?: string } = {}) =>
    as(who, () => db.query("insert into public.ai_results (request_id, user_id, card_id, feature, result) values ($1, $2, $3, $4, '{\"ok\":true,\"message\":\"끝\"}')", [req, users[o.user ?? who], card, o.feature ?? "card_assist"]));
  const mine = await job("inspector", own);
  const plain = await job("inspector", own, null);
  const theirs = await job("license", null);
  try {
    await rejects(() => db.query("insert into public.ai_requests (user_id, feature, status, job) values ($1, 'card_assist', 'running', 'nope')", [users.inspector]), /check constraint|violates/);
    await job("inspector", own, "inspect"); // 월간 점검 AI 초안도 백그라운드 작업(20261110120000)
    // 작업 종류는 넣을 때만(사용자 update 권한 없음 — 20261116110000)
    await rejects(() => as("inspector", () => db.query("update public.ai_requests set job = 'chat' where id = $1", [mine])), /permission denied/);

    await put("inspector", mine, own);
    assert.equal(await as("inspector", () => count("select 1 from public.ai_results where request_id = $1", [mine])), 1, "본인은 읽음");
    for (const u of ["license", "pmo", "admin"] as const) assert.equal(await as(u, () => count("select 1 from public.ai_results")), 0, `${u}: 남의 결과는 안 보임`);
    // 남의 요청·남의 이름·작업이 아닌 요청·다른 기능·다른 카드로는 못 넣음
    await rejects(() => put("inspector", theirs, null), /row-level security/);
    await rejects(() => put("license", theirs, null, { user: "inspector" }), /row-level security/);
    await rejects(() => put("inspector", plain, own), /row-level security/);
    const second = await job("inspector", own);
    await rejects(() => put("inspector", second, own, { feature: "card_chat" }), /row-level security/);
    await rejects(() => put("inspector", second, null), /row-level security/);
    // 남은 못 지우고 본인은 지움
    assert.equal((await as("license", () => db.query("delete from public.ai_results where request_id = $1", [mine]))).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("delete from public.ai_results where request_id = $1", [mine]))).affectedRows, 1);

    // 만료 행: 본인에게도 안 보이고, 누가 새로 넣으면 지워짐
    await put("inspector", mine, own);
    await db.query("update public.ai_results set expires_at = now() - interval '1 minute' where request_id = $1", [mine]);
    assert.equal(await as("inspector", () => count("select 1 from public.ai_results where request_id = $1", [mine])), 0, "만료 행은 안 보임");
    assert.equal(await count("select 1 from public.ai_results where request_id = $1", [mine]), 1, "아직 물리 삭제 전");
    await put("license", theirs, null);
    assert.equal(await count("select 1 from public.ai_results where request_id = $1", [mine]), 0, "다음 넣기 때 만료 행 삭제");
    assert.equal(await as("license", () => count("select 1 from public.ai_results where request_id = $1", [theirs])), 1, "새 행은 그대로");
    assert.equal(await count("select 1 from public.ai_results where expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 minute'"), 1, "기본 만료 7일");
  } finally {
    await db.query("delete from public.ai_requests where user_id = any($1) and (job is not null or id = $2)", [[users.inspector, users.license], plain]);
  }

  // 과제 영구 삭제(관리자 purgeCard)면 그 과제의 결과도 연쇄 삭제
  const purge = "시험/AI결과삭제";
  await db.query("insert into public.cards (id, eval_unit_id, task_no, title, team_id, edition, data, status) select $2, eval_unit_id, 'AI결과삭제-1', title, team_id, edition, data, 'retired' from public.cards where id = $1", [own, purge]);
  try {
    const req = (await db.query<{ id: number }>("insert into public.ai_requests (user_id, card_id, feature, status, job) values ($1, $2, 'card_chat', 'ok', 'chat') returning id", [users.pmo, purge])).rows[0].id;
    await db.query("insert into public.ai_results (request_id, user_id, card_id, feature, result) values ($1, $2, $3, 'card_chat', '{\"ok\":true}')", [req, users.pmo, purge]);
    assert.equal((await as("admin", () => db.query("delete from public.cards where id = $1 and status = 'retired'", [purge]))).affectedRows, 1);
    assert.equal(await count("select 1 from public.ai_results where request_id = $1", [req]), 0, "결과도 연쇄 삭제");
    assert.equal(await count("select 1 from public.ai_requests where id = $1 and card_id is null", [req]), 1, "호출 기록은 남음(card_id on delete set null)");
    await db.query("delete from public.ai_requests where id = $1", [req]);
  } finally {
    await db.query("delete from public.cards where id = $1", [purge]);
  }
});

test("카드 원본 그림: 그 카드를 볼 수 있는 사람만 읽고, 담당자는 못 올린다", { skip: NO_SEED_CARDS }, async () => {
  const uids = (
    await db.query<{ uid: string; team: string }>(
      "select c.uid::text as uid, t.name as team from public.cards c join public.teams t on t.id = c.team_id where t.name in ('검사기획팀', '자격기획팀')",
    )
  ).rows;
  const own = uids.find((r) => r.team === "검사기획팀")!.uid;
  const other = uids.find((r) => r.team === "자격기획팀")!.uid;
  await db.query("insert into storage.objects (bucket_id, name) values ('card-originals', $1), ('card-originals', $2)", [`${own}/image_001.jpg`, `${other}/image_001.jpg`]);
  assert.equal(await as("inspector", () => count("select 1 from storage.objects where bucket_id = 'card-originals'")), 1);
  assert.equal(await as("pmo", () => count("select 1 from storage.objects where bucket_id = 'card-originals'")), 2);
  await rejects(() => as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('card-originals', $1)", [`${own}/x.png`])), /row-level security/);
});

test("카드 원장 수정: 성과관리팀은 운영 값까지 고치고 이력을 남긴다, 부서 담당자는 운영 값을 못 바꿈(내용만 — 부서 확정 시험은 아래)", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  // 담당자는 원장의 운영 값(PDCA 단계·진도율·상태)을 못 고침(2026-10-27 부서 확정 뒤 — 트리거 guard_card가 거절)
  await rejects(() => as("inspector", () => db.query("update public.cards set progress = 50 where id = $1", [own])), /카드 내용만/);
  const byPmo = await as("pmo", () => db.query("update public.cards set progress = 50, stage = 'Do', work_status = '진행중' where id = $1", [own]));
  assert.equal(byPmo.affectedRows, 1);
  await as("pmo", () => db.query("insert into public.card_edits (card_id, edited_by, before, after) values ($1, $2, '{}', '{}')", [own, users.pmo]));
  // 남의 이름으로 이력을 남길 수 없음
  await rejects(
    () => as("pmo", () => db.query("insert into public.card_edits (card_id, edited_by, before, after) values ($1, $2, '{}', '{}')", [own, users.admin])),
    /row-level security/,
  );
  await rejects(() => as("pmo", () => db.query("update public.cards set progress = 120 where id = $1", [own])), /check constraint/);
  assert.equal(await as("inspector", () => count("select 1 from public.card_edits")), 1, "담당자는 자기 카드 이력을 읽음");
  assert.equal(await as("license", () => count("select 1 from public.card_edits")), 0);
});

test("자동 저장 이력 병합·AI 사용 기록 권한", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0].id;
  const row = await as("pmo", () => db.query<{ id: number }>("insert into public.card_edits (card_id, edited_by, before, after) values ($1, $2, '{}', '{\"a\":1}') returning id", [own, users.pmo]));
  const upd = await as("pmo", () => db.query("update public.card_edits set after = '{\"a\":2}' where id = $1", [row.rows[0].id]));
  assert.equal(upd.affectedRows, 1, "본인 이력 행 갱신");
  const byAdmin = await as("admin", () => db.query("update public.card_edits set after = '{}' where id = $1", [row.rows[0].id]));
  assert.equal(byAdmin.affectedRows, 0, "남의 이력 행은 못 고침");
  // AI 기록(rpc — 20261116110000): 볼 수 있는 카드만, 본인 이름으로만(행 주인은 auth.uid())
  assert.ok((await startAi("inspector", { card: own })).ok);
  await rejects(() => startAi("inspector", { card: other }), /읽을 수 없는/);
  assert.equal(await count("select 1 from public.ai_requests where user_id = $1", [users.inspector]), 1);
  assert.equal(await as("license", () => count("select 1 from public.ai_requests")), 0);
  assert.equal(await as("pmo", () => count("select 1 from public.ai_requests")), 1);
  await clearAi();
});

test("공통 지식: 팀 있는 사용자·성과관리팀·관리자가 읽고(2026-11-10 — 팀 없음·사용 중지는 아래 「공통 자료 읽기 범위」), 관리자만 쓴다(2026-11-03 — 성과관리팀도 거절). anon은 아무것도 못 읽음", { skip: NO_SEED_CARDS }, async () => {
  assert.equal(await as("inspector", () => count("select 1 from public.eval_units")), rows.evalUnits.length); // 주요사업 4 + 시드 조각이 가리키는 경영관리 지표
  await rejects(
    () => as("inspector", () => db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('x', 'x', 'x')")),
    /row-level security/,
  );
  await rejects(
    () => as("pmo", () => db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('x', 'x', 'x')")),
    /row-level security/,
  );
  await as("admin", () => db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('x', 'x', 'x')"));
  if (seed.knowledgeAvailable) {
    // 외부 컨설팅 의견은 카드 단위(20261120090000) — 시험 DB에는 경영관리 카드가 없어 부서 담당자에게는 0건
    assert.equal(await as("license", () => count("select 1 from public.knowledge_chunks")), rows.chunks.filter((c) => c.unit_type !== "consult_comment").length);
    const visibleLinks = await as("inspector", () => count("select 1 from public.card_knowledge_scope"));
    assert.ok(visibleLinks < rows.scope.length, "대응표는 볼 수 있는 카드 것만");
  }
  await db.exec("set role anon");
  try {
    await rejects(() => db.query("select 1 from public.cards"), /permission denied/);
  } finally {
    await db.exec("reset role");
  }
});

test("월별 작성본: 제출하면 내용을 못 고치고, 제출 취소(또는 돌려받음) 뒤 고친다", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const v = await as("inspector", () =>
    db.query<{ id: number }>(`insert into public.card_versions (card_id, period, version, status, data, created_by) values ($1, '2026-10', 1, 'draft', ${DRAFT_IDS} || '{"a":1}', $2) returning id`, [own, users.inspector]),
  );
  const id = v.rows[0].id;
  await as("inspector", () => db.query("update public.card_versions set data = data || '{\"a\":2}' where id = $1", [id]));
  assert.ok((await db.query<{ updated_at: string | null }>("select updated_at from public.card_versions where id = $1", [id])).rows[0].updated_at, "고친 시각");
  await as("inspector", () => db.query("update public.card_versions set status = 'submitted', submitted_at = now(), submitted_by = $2 where id = $1", [id, users.inspector]));
  await rejects(() => as("inspector", () => db.query("update public.card_versions set data = data || '{\"a\":3}' where id = $1", [id])), /제출을 취소/);
  await rejects(() => as("inspector", () => db.query("update public.card_versions set confirmed_by = $2 where id = $1", [id, users.inspector])), /확정 정보/);
  await as("inspector", () => db.query("update public.card_versions set status = 'draft' where id = $1", [id]));
  await as("inspector", () => db.query("update public.card_versions set data = data || '{\"a\":3}' where id = $1", [id]));
  // 성과관리팀은 돌려보내며 메모를 남기고, 확정도 함
  await as("pmo", () => db.query("update public.card_versions set status = 'draft', note = '목표 대비 실적을 적어 주세요' where id = $1", [id]));
  await as("pmo", () => db.query("update public.card_versions set status = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1", [id, users.pmo]));
  assert.equal(await count("select 1 from public.card_versions where id = $1 and status = 'confirmed'", [id]), 1);
});

test("경평 초안: 부서는 자기 보고서만 쓰고, 주관 부서는 그 사업 보고서를 읽고, 승인은 성과관리팀", { skip: NO_SEED_CARDS }, async () => {
  const team = async (name: string) => (await db.query<{ id: number }>("select id from public.teams where name = $1", [name])).rows[0].id;
  const insp = await team("검사기획팀");
  const lic = await team("자격기획팀");
  const insert = "insert into public.reports (eval_unit_id, year, team_id, created_by) values ('BZ-1', 2026, $1, $2) returning id";
  await rejects(() => as("inspector", () => db.query(insert, [insp, users.inspector])), /row-level security/);
  const mine = (await as("pmo", () => db.query<{ id: number }>(insert, [insp, users.pmo]))).rows[0].id;
  const theirs = (await as("pmo", () => db.query<{ id: number }>(insert, [lic, users.pmo]))).rows[0].id;

  assert.equal(await as("inspector", () => count("select 1 from public.reports")), 1);
  assert.equal(await as("pmo", () => count("select 1 from public.reports")), 2);
  // 준비 → 제출은 표 밖(전이 표 — 첫 초안이 생기면 트리거가 작성 중으로 바꿈): 작성 중을 거쳐 제출
  await rejects(() => as("inspector", () => db.query("update public.reports set status = 'submitted' where id = $1", [mine])), /바꿀 수 없는 상태/);
  await as("inspector", () => db.query("update public.reports set status = 'drafting' where id = $1", [mine]));
  await as("inspector", () => db.query("update public.reports set inputs = '{\"kpi\":{\"0\":\"12\"}}', status = 'submitted' where id = $1", [mine]));
  // 제출 → 승인은 성과관리팀만(남은 제출 행 — 부서 확정은 작성 중에서, 2026-10-27)
  await rejects(() => as("inspector", () => db.query("update public.reports set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [mine, users.inspector])), /승인 정보/);
  await rejects(() => as("inspector", () => db.query("update public.reports set status = 'approved' where id = $1", [mine])), /바꿀 수 없는 상태/);
  await rejects(() => as("inspector", () => db.query("update public.reports set team_id = $2 where id = $1", [mine, lic])), /식별/);
  const blocked = await as("inspector", () => db.query("update public.reports set inputs = '{}' where id = $1", [theirs]));
  assert.equal(blocked.affectedRows, 0, "남의 부서 보고서는 못 고침");

  // 주관 부서는 그 사업의 보고서를 모두 읽지만 고치지는 못함
  await db.query("update public.eval_units set lead_team_id = $1 where id = 'BZ-1'", [insp]);
  assert.equal(await as("inspector", () => count("select 1 from public.reports")), 2);
  assert.equal((await as("inspector", () => db.query("update public.reports set inputs = '{}' where id = $1", [theirs]))).affectedRows, 0);
  await db.query("update public.eval_units set lead_team_id = null where id = 'BZ-1'");

  // 코멘트: 볼 수 있는 보고서에만, 본인 이름으로
  await as("license", () => db.query("insert into public.report_comments (report_id, body, author_id) values ($1, '질문', $2)", [theirs, users.license]));
  await rejects(() => as("inspector", () => db.query("insert into public.report_comments (report_id, body, author_id) values ($1, 'x', $2)", [theirs, users.inspector])), /row-level security/);
  await as("pmo", () => db.query("insert into public.report_comments (report_id, anchor, kind, body, author_id) values ($1, 'b1', '수정', '수치 확인', $2)", [mine, users.pmo]));
  assert.equal(await as("inspector", () => count("select 1 from public.report_comments")), 1);
  const resolved = await as("inspector", () => db.query("update public.report_comments set status = 'resolved', resolved_by = $2, resolved_at = now() where report_id = $1", [mine, users.pmo]));
  assert.equal(resolved.affectedRows, 1, "작성 부서가 코멘트를 해결 처리");
  const who = (await db.query<{ resolved_by: string }>("select resolved_by from public.report_comments where report_id = $1", [mine])).rows[0].resolved_by;
  assert.equal(who, users.inspector, "해결한 사람은 로그인 사용자로 기록(남의 이름을 못 넣음)");
  await rejects(() => as("inspector", () => db.query("update public.report_comments set body = '바꿈' where report_id = $1", [mine])), /permission denied/);
  await rejects(() => as("inspector", () => db.query("update public.report_comments set author_id = $2 where report_id = $1", [mine, users.inspector])), /permission denied/);

  // 제출한 보고서: 부서는 내용·추가자료를 못 바꿈(제출 취소 뒤 고침)
  await rejects(() => as("inspector", () => db.query("update public.reports set inputs = '{}' where id = $1", [mine])), /제출한 보고서/);
  await rejects(() => as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('report-materials', $1)", [`${mine}/x.pdf`])), /row-level security/);
  await as("inspector", () => db.query("update public.reports set status = 'drafting' where id = $1", [mine]));

  // 추가자료 파일: 자기 보고서 폴더에만
  const put = "insert into storage.objects (bucket_id, name) values ('report-materials', $1)";
  await as("inspector", () => db.query(put, [`${mine}/a.pdf`]));
  await rejects(() => as("inspector", () => db.query(put, [`${theirs}/a.pdf`])), /row-level security/);
  await rejects(() => as("inspector", () => db.query(put, ["abc/a.pdf"])), /row-level security/);
  await as("inspector", () => db.query("insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values ($1, $2, 'a.pdf', $3)", [mine, `${mine}/a.pdf`, users.inspector]));
  assert.equal(await as("license", () => count("select 1 from public.report_materials")), 0);

  // 남은 제출 행의 승인(제출 → 승인)은 성과관리팀. 승인을 풀 때 부서는 승인 정보를 함께 비워야 함(부서 「확정 취소」 — 2026-10-27, 작성 중 → 승인 「확정」은 아래 부서 확정 시험)
  await as("inspector", () => db.query("update public.reports set status = 'submitted' where id = $1", [mine]));
  await as("pmo", () => db.query("update public.reports set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [mine, users.pmo]));
  await rejects(() => as("inspector", () => db.query("update public.reports set status = 'drafting' where id = $1", [mine])), /승인 정보를 비웁니다/);
  // 승인 → 제출은 표 밖(승인 취소는 작성 중으로만)
  await rejects(() => as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [mine])), /바꿀 수 없는 상태/);
  // 준비 → 승인(제출 우회)은 성과관리팀도 거절, 서비스 키(적재·관리 스크립트)는 막지 않음
  const fresh = (await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ('BZ-1', 2027, $1, $2) returning id", [insp, users.pmo]))).rows[0].id;
  await rejects(() => as("pmo", () => db.query("update public.reports set status = 'approved' where id = $1", [fresh])), /바꿀 수 없는 상태/);
  await db.query("update public.reports set status = 'approved' where id = $1", [fresh]);
  await db.query("delete from public.reports where id = $1", [fresh]);
});

test("작성본 식별 칸(2026-10-10 개선 계획 P2-5): 새 작성본의 id·group·taskNo는 원장과 같아야 하고, 고칠 때는 과제·식별 칸을 못 바꿈 — 성과관리팀도, 서비스 키는 예외", { skip: NO_SEED_CARDS }, async () => {
  const [own, sibling] = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' and c.status = 'active' order by c.id limit 2")).rows.map((r) => r.id);
  const insert = "insert into public.card_versions (card_id, period, version, status, data) values ($1, '2027-01', 1, 'draft', $2::jsonb) returning id";
  const ledgerIds = (await db.query<{ ids: Record<string, unknown> }>(`select ${DRAFT_IDS} as ids`, [own])).rows[0].ids;
  await rejects(() => as("inspector", () => db.query(insert, [own, JSON.stringify({ ...ledgerIds, taskNo: "9-9" })])), /식별 값/);
  await rejects(() => as("pmo", () => db.query(insert, [own, JSON.stringify({ ...ledgerIds, id: sibling })])), /식별 값/);
  const id = (await as("inspector", () => db.query<{ id: number }>(insert, [own, JSON.stringify(ledgerIds)]))).rows[0].id;
  await rejects(() => as("inspector", () => db.query(`update public.card_versions set data = data || '{"group":"주요사업9"}' where id = $1`, [id])), /바꿀 수 없습니다/);
  await rejects(() => as("pmo", () => db.query("update public.card_versions set card_id = $2 where id = $1", [id, sibling])), /바꿀 수 없습니다/);
  await rejects(() => as("pmo", () => db.query("update public.card_versions set data = data - 'taskNo' where id = $1", [id])), /바꿀 수 없습니다/);
  await as("inspector", () => db.query(`update public.card_versions set data = data || '{"memo":"고침"}' where id = $1`, [id]));
  await db.exec("set role service_role");
  try {
    await db.query(`update public.card_versions set data = data || '{"taskNo":"9-9"}' where id = $1`, [id]);
  } finally {
    await db.exec("reset role");
  }
  await db.query("delete from public.card_versions where id = $1", [id]);
});

test("고정 영역 확정: 부서 작성본은 Act·Plan·계량지표를 못 바꾸고, 나머지는 바꾼다", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; data: Record<string, unknown> }>("select c.id, c.data from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' order by c.id desc limit 1")).rows[0];
  await db.query("update public.cards set fixed_locked_at = now() where id = $1", [own.id]);
  const insert = "insert into public.card_versions (card_id, period, version, status, data) values ($1, '2026-11', $2, 'draft', $3::jsonb)";
  const changedPlan = { ...own.data, plan: { ...(own.data.plan as object), lines: ["바꾼 계획"] }, do: { ...(own.data.do as object), lines: ["이달 실적"] } };
  // 잠긴 영역은 거절하지 않고 원장 값으로 맞춤(잠금 뒤에도 작성본이 막히지 않게), 나머지 변경은 그대로
  await as("inspector", () => db.query(insert, [own.id, 1, JSON.stringify(changedPlan)]));
  const saved = (await db.query<{ data: { plan: unknown; do: { lines: string[] } } }>("select data from public.card_versions where card_id = $1 and version = 1 and period = '2026-11'", [own.id])).rows[0].data;
  assert.deepEqual(saved.plan, own.data.plan, "잠긴 Plan은 원장 값");
  assert.deepEqual(saved.do.lines, ["이달 실적"], "Do 변경은 그대로");
  // 카드마다 열린 작성본은 하나(작성 중·제출)
  await rejects(() => as("inspector", () => db.query(insert, [own.id, 2, JSON.stringify(changedPlan)])), /duplicate key|unique/);
  // 성과관리팀은 잠금과 상관없이 씀(원장 관리 주체)
  await as("pmo", () => db.query("update public.card_versions set data = $2::jsonb where card_id = $1 and period = '2026-11' and version = 1", [own.id, JSON.stringify(changedPlan)]));
  const byPmo = (await db.query<{ data: { plan: { lines: string[] } } }>("select data from public.card_versions where card_id = $1 and period = '2026-11' and version = 1", [own.id])).rows[0].data;
  assert.deepEqual(byPmo.plan.lines, ["바꾼 계획"], "성과관리팀 쓰기는 잠금 영향 없음");
  await db.query("update public.cards set fixed_locked_at = null where id = $1", [own.id]);
  await as("inspector", () => db.query("update public.card_versions set data = $2::jsonb where card_id = $1 and version = 1 and period = '2026-11'", [own.id, JSON.stringify(changedPlan)]));
  const unlocked = (await db.query<{ data: { plan: { lines: string[] } } }>("select data from public.card_versions where card_id = $1 and version = 1 and period = '2026-11'", [own.id])).rows[0].data;
  assert.deepEqual(unlocked.plan.lines, ["바꾼 계획"], "잠금을 풀면 Plan도 고침");
});

test("고정 영역 확정(경영관리 카드): 부서 작성본은 전년도 환류·지적 및 개선방안·계량지표를 못 바꾸고, 주요사업 키(act·plan)를 만들지 않음", { skip: NO_SEED_CARDS }, async () => {
  const own = (
    await db.query<{ id: string; data: Record<string, unknown> }>(
      "select c.id, c.data from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' and not exists (select 1 from public.card_versions v where v.card_id = c.id and v.status in ('draft', 'submitted')) order by c.id limit 1",
    )
  ).rows[0];
  const mg = {
    group: "경영관리1",
    feedback: { rows: [{ self: ["'25 자체평가"], plan: ["'26 반영계획"] }] },
    findings: { rows: [{ finding: ["지적 원문"], plan: ["개선방안"] }] },
    do: { lines: ["추진내용"], monthly: [] },
    kpi: { rows: [{ name: "지표", prev: "1", target: "2" }] },
    outcome: { quantitative: [], qualitative: [] },
  };
  await db.query("update public.cards set data = $2::jsonb, fixed_locked_at = now() where id = $1", [own.id, JSON.stringify(mg)]);
  const changed = { ...mg, feedback: { rows: [] }, findings: { rows: [] }, kpi: { rows: [] }, do: { lines: ["이달 실적"], monthly: [] } };
  await as("inspector", () => db.query("insert into public.card_versions (card_id, period, version, status, data, base) values ($1, '2026-11', 1, 'draft', $2::jsonb, $2::jsonb)", [own.id, JSON.stringify(changed)]));
  const saved = (await db.query<{ data: Record<string, unknown>; base: Record<string, unknown> }>("select data, base from public.card_versions where card_id = $1 and period = '2026-11' and version = 1", [own.id])).rows[0];
  for (const k of ["feedback", "findings", "kpi"] as const) {
    assert.deepEqual(saved.data[k], mg[k], `잠긴 ${k}는 원장 값`);
    assert.deepEqual(saved.base[k], mg[k], `base의 ${k}도 원장 값`);
  }
  assert.deepEqual(saved.data.do, { lines: ["이달 실적"], monthly: [] }, "추진내용 변경은 그대로");
  assert.ok(!("act" in saved.data) && !("plan" in saved.data), "경영관리 작성본에 주요사업 키를 덮어쓰지 않음");
  await db.query("delete from public.card_versions where card_id = $1 and period = '2026-11'", [own.id]);
  await db.query("update public.cards set data = $2::jsonb, fixed_locked_at = null where id = $1", [own.id, JSON.stringify(own.data)]);
});


test("보고서 목차·쪽 배정: 성과관리팀만 쓰고 부서는 자기 과제만 읽음, 0.5쪽 단위", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0];
  const other = (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0];
  const insert = "insert into public.report_outline (card_id, year, eval_unit_id, section, pages) values ($1, 2026, $2, '대상사업', $3)";
  await rejects(() => as("inspector", () => db.query(insert, [own.id, own.eval_unit_id, 1])), /row-level security/);
  await as("pmo", () => db.query(insert, [own.id, own.eval_unit_id, 1.5]));
  await as("pmo", () => db.query(insert, [other.id, other.eval_unit_id, 0.5]));
  await rejects(() => as("pmo", () => db.query("update public.report_outline set pages = 1.25 where card_id = $1", [own.id])), /check constraint/);
  assert.equal(await as("inspector", () => count("select 1 from public.report_outline")), 1);
  assert.equal(await as("pmo", () => count("select 1 from public.report_outline")), 2);
});

test("보고서 과제별 초안: 부서는 지정된 자기 부서 카드만 쓰고, 성과관리팀 읽기, 비로그인 불가", { skip: NO_SEED_CARDS }, async () => {
  // 앞선 「경평 초안」 테스트가 검사기획팀·BZ-1 보고서를 approved로 남겨 둠(부서 잠금 대상) — 이 테스트는 그 잠금과 무관하니
  // 소유자 권한(RLS·가드 트리거 밖)으로 미리 drafting으로 되돌려 둠
  await db.query("update public.reports set status = 'drafting' where eval_unit_id = 'BZ-1' and status in ('submitted', 'approved')");
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0].id;
  const upsert =
    "insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, 2026, $2::jsonb, 'm', 1) on conflict (card_id, year) do update set spec = excluded.spec";
  const spec = JSON.stringify({ version: 1, rows: [] });
  await as("inspector", () => db.query(upsert, [own, spec]));
  await as("inspector", () => db.query(upsert, [own, spec]));
  await rejects(() => as("inspector", () => db.query(upsert, [other, spec])), /row-level security/);
  await as("pmo", () => db.query(upsert, [other, spec]));
  assert.equal(await as("inspector", () => count("select 1 from public.card_report_drafts")), 1, "부서는 자기 카드 초안만 봄");
  assert.equal(await as("pmo", () => count("select 1 from public.card_report_drafts")), 2);
  const touched = await as("inspector", () => db.query("update public.card_report_drafts set model = 'x' where card_id = $1", [other]));
  assert.equal(touched.affectedRows ?? 0, 0, "남의 부서 카드 초안은 못 고침(보이지도 않음)");
  await db.exec("set role anon");
  try {
    await rejects(() => db.query("select 1 from public.card_report_drafts"), /permission denied/);
  } finally {
    await db.exec("reset role");
  }
});

test("앱 서버 경유 표지(20261117120000): 맞는 표지만 true — 머리글 없음·빈 값·다른 값은 false, 키 표는 로그인 사용자가 읽지도 쓰지도 못하고 교체 때도 2개까지", { skip: NO_SEED_CARDS }, async () => {
  const probe = async (mark: string | null) => (await as("inspector", () => db.query<{ ok: boolean }>("select public.app_write_probe() as ok"), mark)).rows[0].ok;
  assert.equal(await probe(TEST_WRITE_KEY), true);
  for (const bad of [null, "", "wrong", `${TEST_WRITE_KEY} `]) assert.equal(await probe(bad), false, `표지 ${JSON.stringify(bad)}`);
  // 로그인 전(anon)도 확인 함수는 부를 수 있음(운영 관문 확인용) — 결과는 표지대로
  for (const [mark, want] of [[TEST_WRITE_KEY, true], [null, false]] as const) {
    await setHeaders(mark === null ? null : { "x-app-write": mark });
    await db.exec("set role anon");
    try {
      assert.equal((await db.query<{ ok: boolean }>("select public.app_write_probe() as ok")).rows[0].ok, want);
    } finally {
      await db.exec("reset role");
      await setHeaders(null);
    }
  }
  await rejects(() => as("admin", () => db.query("select 1 from private.app_write_key")), /permission denied/);
  await rejects(() => as("admin", () => db.query("insert into private.app_write_key (hash) values (repeat('a', 64))")), /permission denied/);
  // 로그인 사용자는 정책 평가 때문에 app_write()를 부를 수 있어야 함(결과는 표지대로)
  assert.equal((await as("admin", () => db.query<{ ok: boolean }>("select private.app_write() as ok"), null)).rows[0].ok, false);
  assert.equal((await as("admin", () => db.query<{ ok: boolean }>("select private.app_write() as ok"))).rows[0].ok, true);
  // 해시 모양만(sha256 hex 64자), 교체 기간 2행까지 — 3행째 거절
  await rejects(() => db.query("insert into private.app_write_key (hash) values ('NOT-HEX')"), /check constraint/);
  await db.query("insert into private.app_write_key (hash, note) values (repeat('b', 64), '교체 시험')");
  try {
    await rejects(() => db.query("insert into private.app_write_key (hash) values (repeat('c', 64))"), /2개까지/);
  } finally {
    await db.query("delete from private.app_write_key where hash in (repeat('b', 64), repeat('c', 64))");
  }
  assert.equal(await count("select 1 from private.app_write_key"), 1);
});

test("앱 서버 경유 표지 — 경평 초안 표 3개(20261117130000): 표지 없음·빈 값·틀린 값이면 부서·성과관리팀·관리자 모두 넣기·고치기·지우기가 거절되고 읽기는 그대로, 맞는 표지면 예전과 같음", { skip: NO_SEED_CARDS || NO_DRAFT_MARKER }, async () => {
  const own = (await db.query<{ id: string }>(
    "select c.id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 and c.status = 'active' limit 1",
    [users.inspector],
  )).rows[0].id;
  const year = 2041; // 다른 시험·보고서 잠금과 겹치지 않는 연도
  const insp = (await db.query<{ id: number }>("select id from public.teams where name = '검사기획팀'")).rows[0].id;
  await db.query("insert into public.eval_units (id, track, name, sort, lead_team_id) values ('MG-92', '경영관리', '시험 지표 92', 92, $1)", [insp]);
  // 고치기·지우기 대상 행은 소유자 권한(RLS 밖)으로 미리 넣음
  await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, '{\"version\":1,\"rows\":[]}', 'm', 1)", [own, year]);
  await db.query("insert into public.eval_unit_report_parts (eval_unit_id, year, part, spec) values ('MG-92', $1, 'findings', '{}')", [year]);
  const writes = [
    { name: "초안 넣기", sql: "insert into public.card_report_drafts (card_id, year, spec) values ($1, $2 + 1, '{}')", args: [own, year] },
    { name: "초안 upsert", sql: "insert into public.card_report_drafts (card_id, year, spec) values ($1, $2, '{}') on conflict (card_id, year) do update set spec = excluded.spec", args: [own, year] },
    { name: "초안 판정값 고치기", sql: "update public.card_report_drafts set unknown_numbers = '{}', warnings = '[]' where card_id = $1 and year = $2", args: [own, year] },
    { name: "고치기 이력 넣기", sql: "insert into public.report_draft_edits (card_id, year, block_index, kind, before, after, edited_by) values ($1, $2, 0, 'edit', '{}', '{}', auth.uid())", args: [own, year] },
    { name: "지표 부분 넣기", sql: "insert into public.eval_unit_report_parts (eval_unit_id, year, part, spec) values ('MG-92', $1, 'prior', '{}')", args: [year] },
    { name: "지표 부분 고치기", sql: "update public.eval_unit_report_parts set spec = '{\"x\":1}' where eval_unit_id = 'MG-92' and year = $1", args: [year] },
  ];
  const deletes = [
    { name: "초안 지우기", sql: "delete from public.card_report_drafts where card_id = $1 and year = $2", args: [own, year] },
    { name: "지표 부분 지우기", sql: "delete from public.eval_unit_report_parts where eval_unit_id = 'MG-92' and year = $1", args: [year] },
  ];
  const reads = ["select 1 from public.card_report_drafts", "select 1 from public.report_draft_edits", "select 1 from public.eval_unit_report_parts"];
  const snapshot = async () => (await db.query<{ s: string }>(
    "select (select coalesce(jsonb_agg(d order by d.card_id, d.year), '[]') from public.card_report_drafts d where d.year >= $1)::text || (select count(*) from public.report_draft_edits where year >= $1)::text || (select coalesce(jsonb_agg(p order by p.part), '[]') from public.eval_unit_report_parts p where p.eval_unit_id = 'MG-92')::text as s",
    [year],
  )).rows[0].s;
  try {
    const before = await snapshot();
    for (const user of ["inspector", "pmo", "admin"] as const) {
      for (const bad of [null, "", "wrong"]) {
        for (const w of writes) {
          // 부서는 지표 부분을 고칠 권한부터 없어(주관 부서여도 — 20261122130000) 갱신이 오류 없이 0행 — 아래 스냅숏이 아무것도 안 바뀐 것을 확인
          if (user === "inspector" && w.name === "지표 부분 고치기") assert.equal((await as(user, () => db.query(w.sql, w.args), bad)).affectedRows ?? 0, 0, `${user} ${JSON.stringify(bad)} ${w.name}`);
          else await rejects(() => as(user, () => db.query(w.sql, w.args), bad), /row-level security/);
        }
        for (const d of deletes) assert.equal((await as(user, () => db.query(d.sql, d.args), bad)).affectedRows ?? 0, 0, `${user} ${JSON.stringify(bad)} ${d.name}`);
        for (const r of reads) assert.equal(await as(user, () => count(r), bad), await as(user, () => count(r)), `${user} 읽기는 표지와 무관: ${r}`);
      }
    }
    assert.equal(await snapshot(), before, "표지 없는 쓰기는 아무것도 바꾸지 못함");
    // 맞는 표지: 행 판정은 예전 그대로(부서는 자기 카드, 지우기는 초안만 — 지표 부분 지우기는 성과관리팀).
    // 지표 부분 넣기·고치기는 성과관리팀 이상만(2026-11-22 결정 — 20261122130000): MG-92의 주관 부서(검사기획팀)도 거절
    const unitWrites = writes.filter((w) => w.name.startsWith("지표 부분"));
    for (const w of writes.filter((w) => !unitWrites.includes(w))) await as("inspector", () => db.query(w.sql, w.args));
    await rejects(() => as("inspector", () => db.query(unitWrites[0].sql, unitWrites[0].args)), /row-level security/);
    for (const w of unitWrites) await as("pmo", () => db.query(w.sql, w.args));
    assert.equal((await as("inspector", () => db.query(deletes[1].sql, deletes[1].args))).affectedRows ?? 0, 0, "부서는 지표 부분을 못 지움(예전과 같음)");
    assert.equal((await as("inspector", () => db.query(deletes[0].sql, deletes[0].args))).affectedRows, 1);
    assert.equal((await as("pmo", () => db.query(deletes[1].sql, deletes[1].args))).affectedRows, 2);
  } finally {
    await db.query("delete from public.report_draft_edits where card_id = $1 and year >= $2", [own, year]);
    await db.query("delete from public.card_report_drafts where card_id = $1 and year >= $2", [own, year]);
    await db.query("delete from public.eval_unit_report_parts where eval_unit_id = 'MG-92'");
    await db.query("delete from public.eval_units where id = 'MG-92'");
  }
});

test("경평 초안 구성안(2단계): 부서는 자기 카드에 구성안만 있는 행을 넣고 읽음, spec·outline 둘 다 없거나 outline만 있고 status가 없으면 거절, 성과관리팀은 전부", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0].id;
  const outline = JSON.stringify({ version: 1, message: "m", points: [], story: "", storyWhy: "", alternative: "", blocks: [], results: "", materials: [], memo: "" });
  const insertOutline = "insert into public.card_report_drafts (card_id, year, outline, outline_status) values ($1, 2027, $2::jsonb, 'draft')";
  await as("inspector", () => db.query(insertOutline, [own, outline]));
  await rejects(() => as("inspector", () => db.query(insertOutline, [other, outline])), /row-level security/);
  await as("pmo", () => db.query(insertOutline, [other, outline]));
  assert.equal(await as("inspector", () => count("select 1 from public.card_report_drafts where year = 2027")), 1, "부서는 자기 카드 구성안만 봄(spec 없이 outline만)");
  assert.equal(await as("pmo", () => count("select 1 from public.card_report_drafts where year = 2027")), 2, "성과관리팀은 전부");
  await rejects(() => as("inspector", () => db.query("insert into public.card_report_drafts (card_id, year) values ($1, 2028)", [own])), /card_report_drafts_has_content|check constraint/);
  await rejects(() => as("inspector", () => db.query("insert into public.card_report_drafts (card_id, year, outline) values ($1, 2028, $2::jsonb)", [own, outline])), /card_report_drafts_outline_status|check constraint/);
});

test("경평 초안 구성안 승인 저장: 구성안 행에 spec+outline+approved를 함께 upsert하면 성공, outline 없이 approved만이면 제약 위반, spec만이면 구성안 그대로", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const outline = JSON.stringify({ version: 1, message: "m", points: [], story: "", storyWhy: "", alternative: "", blocks: [], results: "", materials: [], memo: "" });
  const insertOutline = "insert into public.card_report_drafts (card_id, year, outline, outline_status) values ($1, 2029, $2::jsonb, 'draft')";
  await as("inspector", () => db.query(insertOutline, [own, outline]));
  const spec = JSON.stringify({ version: 3, rows: [] });
  const upsertBoth =
    "insert into public.card_report_drafts (card_id, year, spec, model, source_rev, outline, outline_status, outline_approved_by, outline_approved_at) " +
    "values ($1, 2029, $2::jsonb, 'm', 1, $3::jsonb, 'approved', $4, now()) " +
    "on conflict (card_id, year) do update set spec = excluded.spec, model = excluded.model, source_rev = excluded.source_rev, " +
    "outline = excluded.outline, outline_status = excluded.outline_status, outline_approved_by = excluded.outline_approved_by, outline_approved_at = excluded.outline_approved_at";
  // (a) 부서가 자기 카드에 spec + outline + approved를 함께 upsert하면 성공
  await as("inspector", () => db.query(upsertBoth, [own, spec, outline, users.inspector]));
  const approved = (await db.query<{ spec: unknown; outline_status: string }>("select spec, outline_status from public.card_report_drafts where card_id = $1 and year = 2029", [own])).rows[0];
  assert.deepEqual(approved.spec, JSON.parse(spec), "spec이 채워짐");
  assert.equal(approved.outline_status, "approved");

  // (b) outline 없이 outline_status 'approved'만 upsert하면 제약 위반(회귀 방지)
  const upsertStatusOnly =
    "insert into public.card_report_drafts (card_id, year, spec, model, source_rev, outline_status) values ($1, 2029, $2::jsonb, 'm', 2, 'approved') " +
    "on conflict (card_id, year) do update set spec = excluded.spec, model = excluded.model, source_rev = excluded.source_rev, outline_status = excluded.outline_status";
  await rejects(() => as("inspector", () => db.query(upsertStatusOnly, [own, spec])), /card_report_drafts_outline_status|check constraint/);

  // (c) 구성안 행에 outline·status 없이 spec만 upsert(「AI로 바로 만들기」)하면 성공하고 기존 outline·status는 그대로 남음
  const insertOutline2 = "insert into public.card_report_drafts (card_id, year, outline, outline_status) values ($1, 2030, $2::jsonb, 'draft')";
  await as("inspector", () => db.query(insertOutline2, [own, outline]));
  const upsertSpecOnly =
    "insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, 2030, $2::jsonb, 'm', 1) on conflict (card_id, year) do update set spec = excluded.spec, model = excluded.model, source_rev = excluded.source_rev";
  await as("inspector", () => db.query(upsertSpecOnly, [own, spec]));
  const stillDraft = (await db.query<{ spec: unknown; outline: unknown; outline_status: string }>("select spec, outline, outline_status from public.card_report_drafts where card_id = $1 and year = 2030", [own])).rows[0];
  assert.deepEqual(stillDraft.spec, JSON.parse(spec), "spec만 새로 채워짐");
  assert.deepEqual(stillDraft.outline, JSON.parse(outline), "구성안은 그대로 남음");
  assert.equal(stillDraft.outline_status, "draft", "승인 상태는 그대로 남음");
});

test("경평 초안 블록 고치기 이력(report_draft_edits): 부서는 자기 부서 카드에만 자기 이름으로 넣고 읽음, 성과관리팀은 전부, 고치기·지우기는 권한 없음, 블록 번호 -1(추진성과)까지", { skip: NO_SEED_CARDS }, async () => {
  // 위와 같은 까닭(검사기획팀·BZ-1 보고서 잠금)으로 이 테스트와 무관한 잠금을 미리 풀어 둠
  await db.query("update public.reports set status = 'drafting' where eval_unit_id = 'BZ-1' and status in ('submitted', 'approved')");
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0].id;
  const insert = (edited_by: string) =>
    "insert into public.report_draft_edits (card_id, year, block_index, kind, request, quote, reply, before, after, model, edited_by) " +
    `values ($1, 2026, 0, 'edit', '요청', '고른 글', '답', '{}'::jsonb, '{"label":"x"}'::jsonb, 'm', '${edited_by}') returning id`;
  const own1 = await as("inspector", () => db.query<{ id: number }>(insert(users.inspector), [own]));
  assert.equal(own1.rows.length, 1, "부서는 자기 부서 카드에 넣음");
  // 다른 부서 카드에는 못 넣음(그 카드를 볼 수 없어 RLS 위반)
  await rejects(() => as("inspector", () => db.query(insert(users.inspector), [other])), /row-level security/);
  // edited_by를 다른 사람으로 넣으면 거절(쓴 사람 = 로그인 사용자만)
  await rejects(() => as("inspector", () => db.query(insert(users.pmo), [own])), /row-level security/);
  assert.equal(await as("inspector", () => count("select 1 from public.report_draft_edits")), 1, "부서는 자기 부서 카드 이력만 읽음");
  assert.equal(await as("pmo", () => count("select 1 from public.report_draft_edits")), 1, "성과관리팀은 전부 읽음(같은 카드)");
  await as("pmo", () => db.query(insert(users.pmo), [other]));
  assert.equal(await as("pmo", () => count("select 1 from public.report_draft_edits")), 2, "성과관리팀은 다른 부서 카드에도 넣음");
  assert.equal(await as("inspector", () => count("select 1 from public.report_draft_edits")), 1, "부서는 여전히 자기 부서 카드 이력만 봄");
  // 고치기·지우기 권한이 없음(넣기만 허용 — 테이블 GRANT 수준 거절, RLS 아님)
  await rejects(() => as("pmo", () => db.query("update public.report_draft_edits set reply = 'x' where id = $1", [own1.rows[0].id])), /permission denied/);
  await rejects(() => as("pmo", () => db.query("delete from public.report_draft_edits where id = $1", [own1.rows[0].id])), /permission denied/);
  // kind가 edit·undo 밖이면 제약 위반
  const badKind =
    "insert into public.report_draft_edits (card_id, year, block_index, kind, before, after, edited_by) values ($1, 2026, 0, 'redo', '{}'::jsonb, '{}'::jsonb, $2)";
  await rejects(() => as("inspector", () => db.query(badKind, [own, users.inspector])), /check constraint/);
  // 블록 번호: -1 = 추진성과 상자(2026-10-13)는 넣고, 그보다 작으면 제약 위반
  const byIndex = (i: number) => `insert into public.report_draft_edits (card_id, year, block_index, kind, before, after, edited_by) values ($1, 2026, ${i}, 'edit', '{"results":[],"resultBand":""}'::jsonb, '{"results":["x"],"resultBand":""}'::jsonb, $2) returning id`;
  assert.equal((await as("inspector", () => db.query(byIndex(-1), [own, users.inspector]))).rows.length, 1, "추진성과(-1) 이력은 넣음");
  await rejects(() => as("inspector", () => db.query(byIndex(-2), [own, users.inspector])), /check constraint/);
  await db.exec("set role anon");
  try {
    await rejects(() => db.query("select 1 from public.report_draft_edits"), /permission denied/);
  } finally {
    await db.exec("reset role");
  }
});

test("경평 초안 판 기록(card_report_draft_versions — 20261118120000): spec·outline이 바뀐 저장마다 직전 판 +1(같은 값·처음 넣기는 없음), 직접 고침은 같은 사람 10분 안 묶음, 31번째에 가장 오래된 판이 지워짐", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' and c.status = 'active' limit 1")).rows[0].id;
  const year = 2041;
  const versions = (y = year) => count("select 1 from public.card_report_draft_versions where card_id = $1 and year = $2", [own, y]);
  const spec = (n: number) => JSON.stringify({ version: 3, n });
  const save = (n: number) => db.query("update public.card_report_drafts set spec = $3::jsonb where card_id = $1 and year = $2", [own, year, spec(n)]);
  /** 직접 고침 저장(앱이 x-draft-save: text를 실음 — 표지 머리글과 함께) */
  const saveText = (n: number) =>
    db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ "x-app-write": TEST_WRITE_KEY, "x-draft-save": "text" })]).then(() => save(n));

  // 처음 넣기는 판 없음
  await as("inspector", () => db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1)", [own, year, spec(0)]));
  assert.equal(await versions(), 0, "처음 만들 때는 덮인 것이 없음");
  // 저장하면 직전 판 +1 — 판 내용은 덮이기 전 값, 시각은 그 행의 updated_at, 덮은 사람은 로그인 사용자
  const before = (await db.query<{ updated_at: string }>("select updated_at::text from public.card_report_drafts where card_id = $1 and year = $2", [own, year])).rows[0].updated_at;
  await as("inspector", () => save(1));
  assert.equal(await versions(), 1, "저장마다 판 하나");
  const v1 = (await db.query<{ spec: { n: number }; state_at: string; replaced_by: string; changed: string; save_kind: string | null; model: string; source_rev: number }>(
    "select spec, state_at::text, replaced_by::text, changed, save_kind, model, source_rev from public.card_report_draft_versions where card_id = $1 and year = $2", [own, year],
  )).rows[0];
  assert.deepEqual([v1.spec.n, v1.state_at, v1.replaced_by, v1.changed, v1.save_kind, v1.model, v1.source_rev], [0, before, users.inspector, "draft", null, "m", 1]);
  // 같은 값 저장·spec/outline 밖 칸만 바꾼 저장은 판 없음
  await as("inspector", () => save(1));
  await as("inspector", () => db.query("update public.card_report_drafts set model = 'm2', warnings = '[\"w\"]' where card_id = $1 and year = $2", [own, year]));
  assert.equal(await versions(), 1, "같은 값·다른 칸만 바뀐 저장은 판 없음");
  // 구성안만 바꾸면 changed = outline, 둘 다면 both
  const outline = (m: string) => JSON.stringify({ version: 1, message: m, points: [], story: "", storyWhy: "", alternative: "", blocks: [], results: "", materials: [], memo: "" });
  await as("inspector", () => db.query("update public.card_report_drafts set outline = $3::jsonb, outline_status = 'draft' where card_id = $1 and year = $2", [own, year, outline("a")]));
  await as("inspector", () => db.query("update public.card_report_drafts set outline = $3::jsonb, spec = $4::jsonb where card_id = $1 and year = $2", [own, year, outline("b"), spec(2)]));
  const changed = (await db.query<{ changed: string }>("select changed from public.card_report_draft_versions where card_id = $1 and year = $2 order by id", [own, year])).rows.map((r) => r.changed);
  assert.deepEqual(changed, ["draft", "outline", "both"]);

  // 직접 고침 묶음: 같은 사람 10분 안은 판 하나(고치기 시작 전 판), 표시 없는 저장 뒤의 직접 고침은 새 판
  await db.query("delete from public.card_report_draft_versions where card_id = $1 and year = $2", [own, year]);
  await as("inspector", () => saveText(10));
  await as("inspector", () => saveText(11));
  await as("inspector", () => saveText(12));
  const merged = (await db.query<{ n: number; save_kind: string }>("select (spec->>'n')::int as n, save_kind from public.card_report_draft_versions where card_id = $1 and year = $2 order by id", [own, year])).rows;
  assert.deepEqual(merged, [{ n: 2, save_kind: "text" }], "같은 사람 10분 안 직접 고침 3번 = 고치기 시작 전 판 하나");
  // 다른 사람(성과관리팀)의 직접 고침은 새 판
  await as("pmo", () => saveText(13));
  assert.equal(await versions(), 2, "다른 사람이면 새 판");
  // 표시 없는 저장(AI 고치기 등) 뒤의 직접 고침은 새 판(가장 최근 판이 직접 고침 판이 아님)
  await as("inspector", () => save(14));
  await as("inspector", () => saveText(15));
  assert.equal(await versions(), 4, "표시 없는 저장 뒤의 직접 고침은 새 판");
  // 10분은 마지막 저장부터 셈: 묶음의 첫 판이 11분 전이어도 마지막 저장이 9분 전이면 묶이고, 마지막 저장이 11분 전이면 새 판
  const lastSaveAgo = async (mins: number) => {
    await db.query("alter table public.card_report_drafts disable trigger card_report_drafts_touch");
    await db.query("update public.card_report_drafts set updated_at = now() - make_interval(mins => $3) where card_id = $1 and year = $2", [own, year, mins]);
    await db.query("alter table public.card_report_drafts enable trigger card_report_drafts_touch");
  };
  await db.query("update public.card_report_draft_versions set replaced_at = now() - interval '11 minutes' where card_id = $1 and year = $2", [own, year]);
  await lastSaveAgo(9);
  await as("inspector", () => saveText(16));
  assert.equal(await versions(), 4, "마지막 저장부터 10분 안이면 묶임(묶음의 첫 판이 11분 전이어도)");
  await lastSaveAgo(11);
  await as("inspector", () => saveText(17));
  assert.equal(await versions(), 5, "마지막 저장이 10분 넘게 지나면 새 판");
  await as("inspector", () => saveText(20));
  assert.equal(await versions(), 5, "새 묶음 안에서는 다시 묶임");
  // 되돌리기 표시(restore)는 묶지 않고 save_kind만 남김. 모르는 표시 값은 표시 없음으로
  await as("inspector", () => db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ "x-app-write": TEST_WRITE_KEY, "x-draft-save": "restore" })]).then(() => save(18)));
  await as("inspector", () => db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ "x-app-write": TEST_WRITE_KEY, "x-draft-save": "zzz" })]).then(() => save(19)));
  const kinds = (await db.query<{ save_kind: string | null }>("select save_kind from public.card_report_draft_versions where card_id = $1 and year = $2 order by id desc limit 2", [own, year])).rows.map((r) => r.save_kind);
  assert.deepEqual(kinds, [null, "restore"]);

  // 보관 상한: 30판까지, 31번째에 가장 오래된 판이 지워짐
  await db.query("delete from public.card_report_draft_versions where card_id = $1 and year = $2", [own, year]);
  for (let i = 100; i < 130; i++) await as("inspector", () => save(i));
  assert.equal(await versions(), 30);
  const oldest = (await db.query<{ n: number }>("select (spec->>'n')::int as n from public.card_report_draft_versions where card_id = $1 and year = $2 order by id limit 1", [own, year])).rows[0].n;
  await as("inspector", () => save(130));
  assert.equal(await versions(), 30, "31번째 저장 뒤에도 30판");
  const kept = (await db.query<{ n: number }>("select (spec->>'n')::int as n from public.card_report_draft_versions where card_id = $1 and year = $2 order by id", [own, year])).rows.map((r) => r.n);
  assert.equal(kept.includes(oldest), false, "가장 오래된 판이 지워짐");
  assert.equal(kept[kept.length - 1], 129, "가장 최근 판 = 이번 저장 직전 값");
  // 다른 과제·연도의 판은 상한 정리에 안 걸림
  await as("inspector", () => db.query("insert into public.card_report_drafts (card_id, year, spec) values ($1, $2, $3::jsonb)", [own, year + 1, spec(0)]));
  await as("inspector", () => db.query("update public.card_report_drafts set spec = $3::jsonb where card_id = $1 and year = $2", [own, year + 1, spec(1)]));
  assert.equal(await versions(year + 1), 1);
  assert.equal(await versions(), 30);
  // 초안 행을 지우면 그 과제·연도의 판도 cascade로 사라지고 새 판은 생기지 않음
  await as("inspector", () => db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own, year + 1]));
  assert.equal(await versions(year + 1), 0, "초안 행을 지우면 판도 사라짐");
  assert.equal(await versions(), 30, "다른 연도 판은 그대로");
  await db.query("delete from public.card_report_draft_versions where card_id = $1 and year >= $2", [own, year]);
  await db.query("delete from public.card_report_drafts where card_id = $1 and year >= $2", [own, year]);
});

test("경평 초안 판 기록 권한: 부서 담당자는 자기 과제 판만 읽고, 성과관리팀은 전부, 사용자가 판 표에 직접 넣기·고치기·지우기는 거절, 비로그인 불가", { skip: NO_SEED_CARDS }, async () => {
  await db.query("update public.reports set status = 'drafting' where eval_unit_id = 'BZ-1' and status in ('submitted', 'approved')");
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' and c.status = 'active' limit 1")).rows[0].id;
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' and c.status = 'active' limit 1")).rows[0].id;
  const year = 2043;
  for (const [user, card] of [["inspector", own], ["license", other]] as const) {
    await as(user, () => db.query("insert into public.card_report_drafts (card_id, year, spec) values ($1, $2, '{\"version\":3,\"n\":0}'::jsonb)", [card, year]));
    await as(user, () => db.query("update public.card_report_drafts set spec = '{\"version\":3,\"n\":1}'::jsonb where card_id = $1 and year = $2", [card, year]));
  }
  const read = (user: keyof typeof users) => as(user, () => db.query<{ card_id: string }>("select card_id from public.card_report_draft_versions where year = $1 order by card_id", [year])).then((r) => r.rows.map((x) => x.card_id));
  assert.deepEqual(await read("inspector"), [own], "부서는 자기 과제 판만");
  assert.deepEqual(await read("license"), [other]);
  assert.deepEqual(await read("pmo"), [own, other].sort(), "성과관리팀은 전부");
  // 지정이 빠진 과제는 같은 팀이어도 판을 못 읽음(카드 읽기와 같은 판정)
  await db.query("delete from public.card_assignees where card_id = $1", [own]);
  try {
    assert.deepEqual(await read("inspector"), [], "지정이 빠지면 판도 안 보임");
  } finally {
    await assignTeams();
  }
  // 사용자 쓰기는 표 권한에서 거절(트리거만 씀) — 표지가 있어도
  const id = (await db.query<{ id: number }>("select id from public.card_report_draft_versions where card_id = $1 and year = $2", [own, year])).rows[0].id;
  for (const user of ["inspector", "pmo", "admin"] as const) {
    await rejects(() => as(user, () => db.query("insert into public.card_report_draft_versions (card_id, year, spec, state_at, changed) values ($1, $2, '{}'::jsonb, now(), 'draft')", [own, year])), /permission denied/);
    await rejects(() => as(user, () => db.query("update public.card_report_draft_versions set spec = '{}'::jsonb where id = $1", [id])), /permission denied/);
    await rejects(() => as(user, () => db.query("delete from public.card_report_draft_versions where id = $1", [id])), /permission denied/);
  }
  await rejects(() => as("inspector", () => db.query("select private.keep_card_report_draft_version()")), /permission denied|trigger functions can only be called as triggers/);
  await db.exec("set role anon");
  try {
    await rejects(() => db.query("select 1 from public.card_report_draft_versions"), /permission denied/);
  } finally {
    await db.exec("reset role");
  }
  // 앱 밖 직접 저장(표지 없음)은 초안 표 정책이 거절 → 판도 생기지 않음
  const n = await count("select 1 from public.card_report_draft_versions where card_id = $1 and year = $2", [own, year]);
  await rejects(() => as("inspector", () => db.query("update public.card_report_drafts set spec = '{\"version\":3,\"n\":9}'::jsonb where card_id = $1 and year = $2", [own, year]), null), /row-level security/);
  assert.equal(await count("select 1 from public.card_report_draft_versions where card_id = $1 and year = $2", [own, year]), n, "거절된 저장은 판을 남기지 않음");
  // 크기·모양 제약(20261117160000과 같은 꼴)은 표 주인(postgres)에게도 걸림
  const put = "insert into public.card_report_draft_versions (card_id, year, spec, state_at, changed) values ($1, $2, $3::jsonb, now(), 'draft')";
  await rejects(() => db.query(put, [own, year, "[]"]), /card_report_draft_versions_spec_shape/);
  await rejects(() => db.query(put, [own, year, JSON.stringify({ t: "가".repeat(1_400_000) })]), /card_report_draft_versions_spec_size/);
  await db.query("delete from public.card_report_draft_versions where year = $1", [year]);
  await db.query("delete from public.card_report_drafts where year = $1", [year]);
});

test("경평 초안 부서 제출 잠금(report_locked·guard_card_report_draft): 부서 보고서가 제출·승인이면 부서는 그 카드 초안·구성안·이력을 못 고침, 성과관리팀은 그대로, 취소하면 다시 됨", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0];
  const insp = (await db.query<{ id: number }>("select id from public.teams where name = '검사기획팀'")).rows[0].id;
  const year = 2031;
  const reportId = (
    await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, $2, $3, $4) returning id", [own.eval_unit_id, year, insp, users.pmo]))
  ).rows[0].id;
  await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [reportId]));

  const spec = JSON.stringify({ version: 1, rows: [] });
  const upsert = "insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1) on conflict (card_id, year) do update set spec = excluded.spec, model = excluded.model";
  const editInsert =
    "insert into public.report_draft_edits (card_id, year, block_index, kind, before, after, edited_by) values ($1, $2, 0, 'edit', '{}'::jsonb, '{\"label\":\"x\"}'::jsonb, $3)";

  // drafting: 부서가 넣기·고치기·이력 넣기·지우기 모두 됨
  await as("inspector", () => db.query(upsert, [own.id, year, spec]));
  await as("inspector", () => db.query("update public.card_report_drafts set model = 'm2' where card_id = $1 and year = $2", [own.id, year]));
  await as("inspector", () => db.query(editInsert, [own.id, year, users.inspector]));
  await as("inspector", () => db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year]));
  await as("inspector", () => db.query(upsert, [own.id, year, spec]));

  // submitted: 부서는 넣기·고치기·이력 넣기·지우기 모두 거절(성과관리팀은 그대로 됨)
  await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [reportId]));
  await rejects(() => as("inspector", () => db.query(upsert, [own.id, year, spec])), /제출한 보고서의 과제입니다/);
  await rejects(() => as("inspector", () => db.query("update public.card_report_drafts set model = 'm3' where card_id = $1 and year = $2", [own.id, year])), /제출한 보고서의 과제입니다/);
  await rejects(() => as("inspector", () => db.query(editInsert, [own.id, year, users.inspector])), /제출한 보고서의 과제입니다/);
  await rejects(() => as("inspector", () => db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year])), /제출한 보고서의 과제입니다/);
  await as("pmo", () => db.query("update public.card_report_drafts set model = 'staff' where card_id = $1 and year = $2", [own.id, year]));
  await as("pmo", () => db.query(editInsert, [own.id, year, users.pmo]));

  // approved: 마찬가지로 부서는 거절
  await as("pmo", () => db.query("update public.reports set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [reportId, users.pmo]));
  await rejects(() => as("inspector", () => db.query(upsert, [own.id, year, spec])), /제출한 보고서의 과제입니다/);

  // 제출 취소(drafting으로 되돌림): 부서가 다시 고침
  await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [reportId]));
  await as("inspector", () => db.query("update public.card_report_drafts set model = 'again' where card_id = $1 and year = $2", [own.id, year]));
  const back = (await db.query<{ model: string }>("select model from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year])).rows[0];
  assert.equal(back.model, "again");
});

test("경평 초안 부서 제출: 자료 준비(preparing) 보고서에 부서가 첫 초안을 넣으면 초안 작성(drafting)으로, 이미 제출이면 그대로(성과관리팀은 잠금 밖)", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0];
  const insp = (await db.query<{ id: number }>("select id from public.teams where name = '검사기획팀'")).rows[0].id;

  // preparing → drafting: 부서 첫 구성안 행으로도 전환됨
  const preparing = (
    await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, 2032, $2, $3) returning id", [own.eval_unit_id, insp, users.pmo]))
  ).rows[0].id;
  assert.equal((await db.query<{ status: string }>("select status from public.reports where id = $1", [preparing])).rows[0].status, "preparing");
  const outline = JSON.stringify({ version: 1, message: "m", points: [], story: "", storyWhy: "", alternative: "", blocks: [], results: "", materials: [], memo: "" });
  await as("inspector", () => db.query("insert into public.card_report_drafts (card_id, year, outline, outline_status) values ($1, 2032, $2::jsonb, 'draft')", [own.id, outline]));
  assert.equal((await db.query<{ status: string }>("select status from public.reports where id = $1", [preparing])).rows[0].status, "drafting", "첫 초안(구성안)이 자료 준비를 초안 작성으로 바꿈");

  // 이미 submitted면 그대로(잠금 예외가 먼저 걸려 부서는 애초에 못 넣고, 성과관리팀이 넣어도 전환 규칙은 preparing에서만)
  const submitted = (
    await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, 2033, $2, $3) returning id", [own.eval_unit_id, insp, users.pmo]))
  ).rows[0].id;
  await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [submitted])); // 전이 표: 작성 중을 거쳐 제출(2026-10-10)
  await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [submitted]));
  await as("pmo", () => db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, 2033, $2::jsonb, 'm', 1)", [own.id, JSON.stringify({ version: 1, rows: [] })]));
  assert.equal((await db.query<{ status: string }>("select status from public.reports where id = $1", [submitted])).rows[0].status, "submitted", "제출된 보고서는 성과관리팀이 넣어도 상태 그대로");
});

test("경평 초안 부서 제출: 성과관리팀 검토 메모(review_note)는 부서가 못 바꾸고, 성과관리팀은 바꿈, 2000자 넘으면 거절", { skip: NO_SEED_CARDS }, async () => {
  const insp = (await db.query<{ id: number }>("select id from public.teams where name = '검사기획팀'")).rows[0].id;
  const reportId = (
    await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ('BZ-1', 2034, $1, $2) returning id", [insp, users.pmo]))
  ).rows[0].id;
  await rejects(() => as("inspector", () => db.query("update public.reports set review_note = '고쳐 주세요' where id = $1", [reportId])), /식별/);
  await rejects(() => as("inspector", () => db.query("update public.reports set reviewed_at = now(), reviewed_by = $2 where id = $1", [reportId, users.inspector])), /식별/);
  await as("pmo", () => db.query("update public.reports set review_note = '월별 실적을 더 채워 주세요', reviewed_at = now(), reviewed_by = $2 where id = $1", [reportId, users.pmo]));
  const noted = (await db.query<{ review_note: string }>("select review_note from public.reports where id = $1", [reportId])).rows[0];
  assert.equal(noted.review_note, "월별 실적을 더 채워 주세요");
  await rejects(() => as("pmo", () => db.query("update public.reports set review_note = $2 where id = $1", [reportId, "x".repeat(2001)])), /check constraint/);
  await as("pmo", () => db.query("update public.reports set review_note = $2 where id = $1", [reportId, "x".repeat(2000)]));
});

test("경평 초안 사업 맥락 읽기(report_outline_context rpc): 성과관리팀 전부, 카드 있는 부서는 전부(자기 줄만 mine), 카드 없는 부서는 0행, 주관 부서는 카드 없어도 받음, anon 거절", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0];
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사관리팀' and c.eval_unit_id = $1 limit 1", [own.eval_unit_id])).rows[0];
  assert.ok(other, "검사관리팀도 같은 사업(BZ-1)에 카드가 있음");
  const year = 2035;
  const insertOutline = "insert into public.report_outline (card_id, year, eval_unit_id, section, subsection, sort, pages) values ($1, $2, $3, '대상사업', '실행과제', $4, 0.5)";
  await db.query(insertOutline, [own.id, year, own.eval_unit_id, 1]);
  await db.query(insertOutline, [other.id, year, own.eval_unit_id, 2]);

  const rpc = (user: keyof typeof users) => as(user, () => db.query<{ task_no: string; mine: boolean }>("select task_no, mine from public.report_outline_context($1, $2)", [own.eval_unit_id, year]));

  // 성과관리팀: 사업 전부
  assert.equal((await rpc("pmo")).rows.length, 2);

  // 그 사업에 카드가 있는 부서(검사기획팀)는 전부 받고, 자기 카드 줄만 mine=true
  const ownTaskNo = (await db.query<{ task_no: string }>("select task_no from public.cards where id = $1", [own.id])).rows[0].task_no;
  const inspRows = (await rpc("inspector")).rows;
  assert.equal(inspRows.length, 2);
  assert.deepEqual(
    inspRows.filter((r) => r.mine).map((r) => r.task_no),
    [ownTaskNo],
  );

  // 그 사업에 카드가 없는 부서(자격기획팀)는 0행
  assert.equal((await rpc("license")).rows.length, 0);

  // 주관 부서 지정: 카드가 없어도 전부 받음
  const lic = (await db.query<{ id: number }>("select id from public.teams where name = '자격기획팀'")).rows[0].id;
  await db.query("update public.eval_units set lead_team_id = $1 where id = $2", [lic, own.eval_unit_id]);
  assert.equal((await rpc("license")).rows.length, 2, "주관 부서는 카드가 없어도 그 사업 전체를 읽음");
  await db.query("update public.eval_units set lead_team_id = null where id = $1", [own.eval_unit_id]);
  assert.equal((await rpc("license")).rows.length, 0, "주관 부서 지정을 풀면 다시 0행");

  // 비로그인(anon)은 실행 권한 없음
  await db.exec("set role anon");
  try {
    await rejects(() => db.query("select 1 from public.report_outline_context($1, $2)", [own.eval_unit_id, year]), /permission denied/);
  } finally {
    await db.exec("reset role");
  }
});

test("카드 현행화: 원장 반영 묶음은 성과관리팀만, 부서는 자기 카드 작성본용 묶음만 만들고 봄", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; uid: string }>("select c.id, c.uid from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' order by c.id limit 1")).rows[0];
  const other = (await db.query<{ id: string; uid: string }>("select c.id, c.uid from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' limit 1")).rows[0];
  const newImport = "insert into public.card_imports (scope, target_card_id, created_by) values ($1, $2, $3) returning id";
  await rejects(() => as("inspector", () => db.query(newImport, ["ledger", null, users.inspector])), /row-level security/);
  await rejects(() => as("inspector", () => db.query(newImport, ["draft", other.id, users.inspector])), /row-level security/);
  const mine = (await as("inspector", () => db.query<{ id: number }>(newImport, ["draft", own.id, users.inspector]))).rows[0].id;
  const staffImport = (await as("pmo", () => db.query<{ id: number }>(newImport, ["ledger", null, users.pmo]))).rows[0].id;
  const item = "insert into public.card_import_items (import_id, file_n, seq, parsed, match, card_id) values ($1, 1, 1, '{}'::jsonb, 'exact', $2)";
  await as("inspector", () => db.query(item, [mine, own.id]));
  await rejects(() => as("inspector", () => db.query(item, [staffImport, own.id])), /row-level security/);
  await as("pmo", () => db.query(item, [staffImport, own.id]));
  assert.equal(await as("inspector", () => count("select 1 from public.card_imports")), 1);
  assert.equal(await as("inspector", () => count("select 1 from public.card_import_items")), 1);
  assert.equal(await as("license", () => count("select 1 from public.card_import_items")), 0);
  assert.equal(await as("pmo", () => count("select 1 from public.card_imports")), 2);
  // 원본 파일: 쓸 수 있는 묶음 폴더에만
  await as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('card-imports', $1)", [`${mine}/1.hwpx`]));
  await rejects(() => as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('card-imports', $1)", [`${staffImport}/1.hwpx`])), /row-level security/);
  assert.equal(await as("license", () => count("select 1 from storage.objects where bucket_id = 'card-imports'")), 0);
  // 현행화 그림: 부서는 자기 카드 폴더에 imp 파일만 새로 올림
  await as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('card-originals', $1)", [`${own.uid}/imp${mine}-image_001.jpg`]));
  await rejects(() => as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('card-originals', $1)", [`${own.uid}/biz1-image_009.jpg`])), /row-level security/);
  await rejects(() => as("inspector", () => db.query("insert into storage.objects (bucket_id, name) values ('card-originals', $1)", [`${other.uid}/imp${mine}-image_001.jpg`])), /row-level security/);
});

test("현행화 묶음·항목 위조 막기(20261116100000 — 웹 취약점 점검): 부서는 자기 작성본 묶음의 범위·대상·만든 사람을 못 바꾸고, 항목은 그 묶음 대상 카드에만·다른 묶음으로 못 옮김 — 부서 작성본 흐름과 성과관리팀 원장 흐름은 그대로", { skip: NO_SEED_CARDS }, async () => {
  const mineCards = (await db.query<{ id: string }>("select c.id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 order by c.id limit 2", [users.inspector])).rows.map((r) => r.id);
  const other = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '자격기획팀' order by c.id limit 1")).rows[0].id;
  const [own, own2] = mineCards;
  const newImport = "insert into public.card_imports (scope, target_card_id, created_by) values ($1, $2, $3) returning id";
  const draft = (await as("inspector", () => db.query<{ id: number }>(newImport, ["draft", own, users.inspector]))).rows[0].id;
  const draft2 = (await as("inspector", () => db.query<{ id: number }>(newImport, ["draft", own2, users.inspector]))).rows[0].id;
  const ledger = (await as("pmo", () => db.query<{ id: number }>(newImport, ["ledger", null, users.pmo]))).rows[0].id;
  const item = "insert into public.card_import_items (import_id, file_n, seq, parsed, match, card_id, candidates) values ($1, 1, $2, '{}'::jsonb, 'exact', $3, $4::jsonb) returning id";
  try {
    // ① 묶음: 범위·대상·만든 사람·만든 시각은 못 바꿈(바뀌기 전 행으로 판정하던 정책 구멍)
    for (const [sql, args] of [
      ["update public.card_imports set scope = 'ledger', target_card_id = null where id = $1", [draft]],
      ["update public.card_imports set scope = 'ledger' where id = $1", [draft]],
      ["update public.card_imports set target_card_id = $2 where id = $1", [draft, own2]],
      ["update public.card_imports set created_by = $2 where id = $1", [draft, users.pmo]],
      ["update public.card_imports set created_at = now() - interval '1 day' where id = $1", [draft]],
    ] as const)
      await rejects(() => as("inspector", () => db.query(sql, [...args])), /성과관리팀만 바꿀 수 있습니다/);
    assert.equal(await count("select 1 from public.card_imports where id = $1 and scope = 'draft' and target_card_id = $2 and created_by = $3", [draft, own, users.inspector]), 1);
    // 부서의 정상 흐름(startCardImport·parseCardImport): files·status만 고침
    assert.equal((await as("inspector", () => db.query("update public.card_imports set files = '[{\"n\":1}]'::jsonb, status = 'parsed' where id = $1", [draft]))).affectedRows, 1);

    // ② 항목: draft 묶음에는 대상 카드만(다른 팀 카드·같은 팀 다른 카드 거절), 대상 카드·null은 됨
    await rejects(() => as("inspector", () => db.query(item, [draft, 1, other, JSON.stringify([other])])), /대상 카드에만/);
    await rejects(() => as("inspector", () => db.query(item, [draft, 1, own2, JSON.stringify([own2])])), /대상 카드에만/);
    const it = (await as("inspector", () => db.query<{ id: number }>(item, [draft, 1, own, JSON.stringify([own])]))).rows[0].id;
    await as("inspector", () => db.query(item, [draft, 2, null, "[]"]));
    await rejects(() => as("inspector", () => db.query("update public.card_import_items set card_id = $2 where id = $1", [it, other])), /대상 카드에만/);
    // 다른 묶음으로 옮기기는 누구도(자기 묶음끼리도, 성과관리팀도)
    await rejects(() => as("inspector", () => db.query("update public.card_import_items set import_id = $2 where id = $1", [it, draft2])), /옮길 수 없습니다/);
    await rejects(() => as("pmo", () => db.query("update public.card_import_items set import_id = $2 where id = $1", [it, ledger])), /옮길 수 없습니다/);
    // 부서 작성본 반영(applyImportToDraft): 상태·결과만 고침
    assert.equal((await as("inspector", () => db.query("update public.card_import_items set status = 'applied', result = '{\"versionId\":1}'::jsonb, decided_by = $2, decided_at = now() where id = $1", [it, users.inspector]))).affectedRows, 1);

    // ③ 성과관리팀 원장 흐름: 묶음 범위를 정하고, 아무 카드 항목이나 넣고 반영(card_id 지정)함
    const li = (await as("pmo", () => db.query<{ id: number }>(item, [ledger, 1, null, JSON.stringify([own, other])]))).rows[0].id;
    assert.equal((await as("pmo", () => db.query("update public.card_import_items set status = 'applied', card_id = $2, decided_by = $3, decided_at = now() where id = $1", [li, other, users.pmo]))).affectedRows, 1);
    assert.equal((await as("pmo", () => db.query("update public.card_imports set files = '[]'::jsonb, status = 'parsed' where id = $1", [ledger]))).affectedRows, 1);
  } finally {
    await db.query("delete from public.card_imports where id = any($1)", [[draft, draft2, ledger]]);
  }
});

test("카드 보관(삭제): 보관한 카드는 부서가 못 보고 못 씀, 성과관리팀은 보관함에서 봄", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' order by c.id limit 1 offset 1")).rows[0];
  const before = await as("inspector", () => count("select 1 from public.cards"));
  // 부서는 자기 카드를 고칠 수 있어도(2026-10-27 부서 확정) 보관(상태)은 못 바꿈 — 트리거 guard_card가 거절
  await rejects(() => as("inspector", () => db.query("update public.cards set status = 'retired' where id = $1 returning id", [own.id])), /카드 내용만/);
  await as("pmo", () => db.query("update public.cards set status = 'retired', retired_at = now(), retired_by = $2, retired_reason = '과제 통합' where id = $1", [own.id, users.pmo]));
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), before - 1);
  assert.equal(await as("pmo", () => count("select 1 from public.cards where status = 'retired'")), 1);
  await rejects(() => as("inspector", () => db.query("insert into public.card_versions (card_id, period, version, status, data) values ($1, '2026-12', 1, 'draft', '{}'::jsonb)", [own.id])), /row-level security/);
  await as("pmo", () => db.query("update public.cards set status = 'active', retired_at = null, retired_by = null, retired_reason = null where id = $1", [own.id]));
  assert.equal(await as("inspector", () => count("select 1 from public.cards")), before);
});

test("카드 원본 배치(layout): 성과관리팀만 쓰고, 배치만 바꾸면 수정일자는 그대로", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' limit 1")).rows[0].id;
  const layout = JSON.stringify({ v: 1, blocks: [] });
  // 담당자는 배치를 못 씀(트리거 guard_card)
  await rejects(() => as("inspector", () => db.query("update public.cards set layout = $2::jsonb where id = $1", [own, layout])), /카드 내용만/);
  await db.query("update public.cards set updated_at = '2026-01-01T00:00:00Z' where id = $1", [own]);
  const byPmo = await as("pmo", () => db.query("update public.cards set layout = $2::jsonb where id = $1", [own, layout]));
  assert.equal(byPmo.affectedRows, 1);
  const kept = await db.query<{ t: string }>("select to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD') as t from public.cards where id = $1", [own]);
  assert.equal(kept.rows[0].t, "2026-01-01", "배치만 바꿈 → 수정일자 그대로");
  await as("pmo", () => db.query("update public.cards set progress = 30 where id = $1", [own]));
  const moved = await db.query<{ t: string }>("select to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD') as t from public.cards where id = $1", [own]);
  assert.notEqual(moved.rows[0].t, "2026-01-01", "다른 값을 바꾸면 수정일자 갱신");
  assert.equal(await as("inspector", () => count("select 1 from public.cards where id = $1 and layout is not null", [own])), 1, "담당자는 자기 카드 배치를 읽음");
});

// ── 참고자료 3단계 표(과제 대응표·보고서 자료 연결·근거 목록표·작업 대기열) ─────────────────────────────────────────
const teamId = async (name: string) => (await db.query<{ id: number }>("select id from public.teams where name = $1", [name])).rows[0].id;
const firstCard = async (teamName: string) => (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.teams t on t.id = c.team_id where t.name = $1 order by c.id limit 1", [teamName])).rows[0];

/** 시험용 공통 지식 문서·조각(로컬 적재 유무와 상관없이) */
async function withKnowledgeFixture(fn: () => Promise<void>) {
  await db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('prep-test', 't', 't.md')");
  await db.query("insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text) values ('prep-test/1', 'prep-test', 1, 'qa_pair', '주요사업', 't', 'p', '[]'::jsonb, 'x', 'x'), ('prep-test/2', 'prep-test', 2, 'qa_pair', '주요사업', 't', 'p', '[]'::jsonb, 'x', 'x')");
  try {
    await fn();
  } finally {
    await db.query("delete from public.knowledge_documents where doc_id = 'prep-test'"); // 조각·대응표는 cascade
  }
}

/** 검사기획팀·자격기획팀 보고서와 자료(같은 사업). 사업 안에 다른 부서 카드가 있어야 함 */
async function withReportFixture(fn: (f: { mine: number; theirs: number; rm: string; rmTheirs: string; ownCard: string; otherTeamCard: string }) => Promise<void>) {
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const own = await firstCard("검사기획팀");
  const otherTeamCard = (await db.query<{ id: string }>("select id from public.cards where eval_unit_id = $1 and team_id <> $2 and status = 'active' order by id limit 1", [own.eval_unit_id, insp])).rows[0]?.id;
  assert.ok(otherTeamCard, "같은 사업에 다른 부서 카드가 있어야 시험할 수 있음");
  const insert = "insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, 2036, $2, $3) returning id";
  const mine = (await as("pmo", () => db.query<{ id: number }>(insert, [own.eval_unit_id, insp, users.pmo]))).rows[0].id;
  const theirs = (await as("pmo", () => db.query<{ id: number }>(insert, [own.eval_unit_id, lic, users.pmo]))).rows[0].id;
  const rm = (await as("inspector", () => db.query<{ id: string }>("insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values ($1, $2, 'a.pdf', $3) returning id", [mine, `${mine}/a.pdf`, users.inspector]))).rows[0].id;
  const rmTheirs = (await db.query<{ id: string }>("insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values ($1, $2, 'b.pdf', $3) returning id", [theirs, `${theirs}/b.pdf`, users.license])).rows[0].id;
  try {
    await fn({ mine, theirs, rm, rmTheirs, ownCard: own.id, otherTeamCard });
  } finally {
    await db.query("delete from public.prep_jobs");
    await db.query("delete from public.report_materials where report_id in ($1, $2)", [mine, theirs]);
    await db.query("delete from public.reports where id in ($1, $2)", [mine, theirs]);
  }
}

test("과제 대응표(3단계): 카드를 볼 수 있는 사람만 읽고, 확정·뺌은 성과관리팀·관리자만 쓰고, 제안자·상태 값은 제약을 따른다", { skip: NO_SEED_CARDS }, async () => {
  const own = (await firstCard("검사기획팀")).id;
  const other = (await firstCard("자격기획팀")).id;
  await withKnowledgeFixture(async () => {
    await db.query("insert into public.card_knowledge_scope (card_id, chunk_key, method) values ($1, 'prep-test/1', 'ai'), ($2, 'prep-test/1', 'ai')", [own, other]);
    const seen = (u: keyof typeof users) => as(u, () => count("select 1 from public.card_knowledge_scope where chunk_key = 'prep-test/1'"));
    assert.equal(await seen("inspector"), 1, "담당 부서는 자기 카드 행만");
    assert.equal(await seen("license"), 1);
    assert.equal(await seen("pmo"), 2);
    await rejects(() => as("inspector", () => db.query("insert into public.card_knowledge_scope (card_id, chunk_key, method) values ($1, 'prep-test/2', 'human')", [own])), /row-level security/);
    assert.equal((await as("inspector", () => db.query("update public.card_knowledge_scope set status = 'confirmed' where card_id = $1", [own]))).affectedRows, 0, "담당자는 확정 못 함");
    assert.equal((await as("inspector", () => db.query("delete from public.card_knowledge_scope where card_id = $1", [own]))).affectedRows, 0, "담당자는 못 지움");
    assert.equal((await as("pmo", () => db.query("update public.card_knowledge_scope set status = 'confirmed', confirmed_by = $2 where card_id = $1 and chunk_key = 'prep-test/1'", [own, users.pmo]))).affectedRows, 1);
    await as("pmo", () => db.query("insert into public.card_knowledge_scope (card_id, chunk_key, method) values ($1, 'prep-test/2', 'human')", [own]));
    await rejects(() => as("admin", () => db.query("insert into public.card_knowledge_scope (card_id, chunk_key, method, status) values ($1, 'prep-test/2', 'ai', 'done')", [other])), /check/);
    await rejects(() => as("admin", () => db.query("insert into public.card_knowledge_scope (card_id, chunk_key, method) values ($1, 'prep-test/2', 'guess')", [other])), /check/);
    await db.exec("set role anon");
    try {
      await rejects(() => db.query("select 1 from public.card_knowledge_scope"), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
  });
});

test("공통 지식 선별 결과(card_knowledge_select): 부서 담당자는 지정된 카드 행만 읽고, 로그인 사용자는 성과관리팀·관리자도 쓰지 못함(쓰기는 선별 스크립트의 서비스 키만 — 20261117110000), 순위는 1부터, 익명 차단, 조각이 지워지면 함께", { skip: NO_SEED_CARDS }, async () => {
  const own = (await firstCard("검사기획팀")).id;
  const other = (await firstCard("자격기획팀")).id;
  await withKnowledgeFixture(async () => {
    await db.query("insert into public.card_knowledge_select (card_id, chunk_key, rank, score, judge) values ($1, 'prep-test/1', 1, 0.9, 'test'), ($2, 'prep-test/1', 1, 0.8, 'test')", [own, other]);
    const seen = (u: keyof typeof users) => as(u, () => count("select 1 from public.card_knowledge_select where chunk_key = 'prep-test/1'"));
    assert.equal(await seen("inspector"), 1, "부서 담당자는 지정된 자기 카드 행만");
    assert.equal(await seen("license"), 1);
    assert.equal(await seen("pmo"), 2);
    assert.equal(await seen("admin"), 2);
    // 같은 팀이어도 지정을 빼면 안 보임
    await db.query("delete from public.card_assignees where user_id = $1 and card_id = $2", [users.inspector, own]);
    try {
      assert.equal(await seen("inspector"), 0, "지정 안 된 카드는 안 보임");
    } finally {
      await assignTeams();
    }
    // 로그인 사용자는 누구도 쓰지 못함(앱 화면에 쓰는 곳이 없음 — 위생 마이그레이션이 쓰기 권한을 거둠)
    for (const u of ["inspector", "pmo", "admin"] as const) {
      await rejects(() => as(u, () => db.query("insert into public.card_knowledge_select (card_id, chunk_key, rank, judge) values ($1, 'prep-test/2', 2, 'x')", [own])), /permission denied/);
      await rejects(() => as(u, () => db.query("update public.card_knowledge_select set rank = 5 where card_id = $1", [own])), /permission denied/);
      await rejects(() => as(u, () => db.query("delete from public.card_knowledge_select where card_id = $1", [own])), /permission denied/);
    }
    // 선별 스크립트(서비스 키)는 넣고 고치고 지움, 순위·판정 제약은 그대로
    await db.exec("set role service_role");
    try {
      await db.query("insert into public.card_knowledge_select (card_id, chunk_key, rank, judge) values ($1, 'prep-test/2', 2, 'x')", [own]);
      assert.equal((await db.query("update public.card_knowledge_select set rank = 3 where card_id = $1 and chunk_key = 'prep-test/2'", [own])).affectedRows, 1);
      assert.equal((await db.query("delete from public.card_knowledge_select where card_id = $1 and chunk_key = 'prep-test/2'", [own])).affectedRows, 1);
      await db.query("insert into public.card_knowledge_select (card_id, chunk_key, rank, judge) values ($1, 'prep-test/2', 2, 'x')", [other]);
      await rejects(() => db.query("insert into public.card_knowledge_select (card_id, chunk_key, rank, judge) values ($1, 'prep-test/2', 0, 'x')", [own]), /check/);
      await rejects(() => db.query("insert into public.card_knowledge_select (card_id, chunk_key, rank) values ($1, 'prep-test/2', 1)", [own]), /null/);
    } finally {
      await db.exec("reset role");
    }
    await db.exec("set role anon");
    try {
      await rejects(() => db.query("select 1 from public.card_knowledge_select"), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
    // 조각이 지워지면 그 행도
    await db.query("delete from public.knowledge_chunks where chunk_key = 'prep-test/2'");
    assert.equal(await count("select 1 from public.card_knowledge_select where chunk_key = 'prep-test/2'"), 0);
  });
  assert.equal(await count("select 1 from public.card_knowledge_select where chunk_key like 'prep-test/%'"), 0, "문서를 지우면 조각과 함께 지워짐");
});

test("일반 문서(5단계 범용 조각기): generic_section 유형·검색 전용 표지가 제약 없이 들어가고, 관리자만 문서를 지우며, 지우면 조각과 과제 대응표 행(사람이 확정한 행 포함)이 함께 지워진다", { skip: NO_SEED_CARDS }, async () => {
  const own = (await firstCard("검사기획팀")).id;
  await as("admin", () => db.query("insert into public.knowledge_documents (doc_id, title, file_name, status) values ('up-gen', 't', 't.pdf', 'ingest')"));
  try {
    await as("admin", () =>
      db.query(
        "insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text, meta) values ('up-gen/g0000', 'up-gen', 0, 'generic_section', '주요사업', 't', 'p', '[]'::jsonb, 'x', 'x', '{\"generic\": true, \"search_only\": true}'::jsonb)",
      ),
    );
    await db.query("insert into public.card_knowledge_scope (card_id, chunk_key, method, status) values ($1, 'up-gen/g0000', 'ai', 'confirmed')", [own]);
    assert.equal(await count("select 1 from public.knowledge_chunks where unit_type = 'generic_section' and meta->>'search_only' = 'true'"), 1, "새 유형·표지는 마이그레이션 없이 들어감");
    assert.equal((await as("inspector", () => db.query("delete from public.knowledge_documents where doc_id = 'up-gen'"))).affectedRows, 0, "부서 담당자는 못 지움");
    assert.equal((await as("pmo", () => db.query("delete from public.knowledge_documents where doc_id = 'up-gen'"))).affectedRows, 0, "성과관리팀도 못 지움(2026-11-03)");
    assert.equal((await as("admin", () => db.query("delete from public.knowledge_documents where doc_id = 'up-gen'"))).affectedRows, 1);
    assert.equal(await count("select 1 from public.knowledge_chunks where doc_id = 'up-gen'"), 0, "조각도 지워짐");
    assert.equal(await count("select 1 from public.card_knowledge_scope where chunk_key = 'up-gen/g0000'"), 0, "대응표 행도 지워짐");
  } finally {
    await db.query("delete from public.knowledge_documents where doc_id = 'up-gen'");
  }
});

test("공통 지식 판 번호(knowledge_rev — 20261208120000): 구성원은 1행을 읽고 팀 없는 계정은 0행, 로그인 사용자는 관리자도 직접 못 씀, knowledge_chunks 넣기·고치기·지우기·비우기 문장마다 +1(행 수와 무관)", { skip: NO_SEED_CARDS }, async () => {
  const rev = async () => Number((await db.query<{ rev: string }>("select rev from public.knowledge_rev where id = 1")).rows[0].rev);
  for (const who of ["license", "pmo", "admin"] as const) assert.equal(await as(who, () => count("select 1 from public.knowledge_rev")), 1, who);
  const noTeam = "00000000-0000-0000-0000-0000000000f3";
  await db.query("insert into auth.users (id, email) values ($1, 'rev-noteam@kca.test')", [noTeam]);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [noTeam]);
  await db.exec("set role authenticated");
  try {
    assert.equal(await count("select 1 from public.knowledge_rev"), 0, "팀 없는 계정(비구성원)은 0행 — 코드는 5분 만료로");
  } finally {
    await db.exec("reset role");
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
  for (const sql of ["update public.knowledge_rev set rev = rev + 1", "insert into public.knowledge_rev (id) values (1)", "delete from public.knowledge_rev"]) {
    await rejects(() => as("admin", () => db.query(sql)), /permission denied/);
  }
  const r0 = await rev();
  await db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('rev-test', 't', 't.md')");
  await db.query(
    "insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text) values ('rev-test/1', 'rev-test', 1, 'qa_pair', '주요사업', 't', 'p', '[]'::jsonb, 'x', 'x'), ('rev-test/2', 'rev-test', 2, 'qa_pair', '주요사업', 't', 'p', '[]'::jsonb, 'x', 'x')",
  );
  assert.equal(await rev(), r0 + 1, "두 행 넣기 한 문장 = +1");
  await db.query("update public.knowledge_chunks set text = 'y' where doc_id = 'rev-test'");
  assert.equal(await rev(), r0 + 2, "고치기");
  await db.query("update public.knowledge_chunks set text = 'y' where chunk_key = 'rev-none'");
  assert.equal(await rev(), r0 + 3, "0행 문장도 +1(문장 단위 — 놓치는 것보다 한 번 더 읽는 쪽)");
  await db.query("delete from public.knowledge_chunks where chunk_key = 'rev-test/1'");
  assert.equal(await rev(), r0 + 4, "지우기");
  await db.query("delete from public.knowledge_documents where doc_id = 'rev-test'");
  assert.ok((await rev()) > r0 + 4, "문서를 지울 때 조각 연쇄 삭제도");
  // 비우기(truncate) 트리거는 실제로 비우지 않고 정의만 확인(시드 조각을 지우지 않게)
  const trg = await db.query<{ t: string }>("select tgname as t from pg_trigger where tgrelid = 'public.knowledge_chunks'::regclass and not tgisinternal and tgname like 'knowledge_chunks_rev%' order by 1");
  assert.deepEqual(trg.rows.map((x) => x.t), ["knowledge_chunks_rev", "knowledge_chunks_rev_truncate"]);
});

test("옛 knowledge_card_links는 이관 뒤에도 그대로 남아 있다(운영 확인 전에는 지우지 않음)", { skip: NO_SEED_CARDS }, async () => {
  assert.equal(await count("select 1 from information_schema.tables where table_schema = 'public' and table_name = 'knowledge_card_links'"), 1);
});

test("보고서 추가자료↔과제 연결(3단계): 그 보고서의 사업·부서 활성 카드에만 잇고, 남의 부서는 읽지도 잇지도 못하고, 제출하면 부서는 못 바꾼다", { skip: NO_SEED_CARDS }, async () => {
  await withReportFixture(async ({ mine, rm, rmTheirs, ownCard, otherTeamCard }) => {
    await as("inspector", () => db.query("insert into public.report_material_cards (material_id, card_id, status, method) values ($1, $2, 'confirmed', 'human')", [rm, ownCard]));
    await rejects(() => as("inspector", () => db.query("insert into public.report_material_cards (material_id, card_id, method) values ($1, $2, 'human')", [rm, otherTeamCard])), /row-level security/);
    await rejects(() => as("inspector", () => db.query("insert into public.report_material_cards (material_id, card_id, method) values ($1, $2, 'human')", [rmTheirs, ownCard])), /row-level security/);
    await rejects(() => as("inspector", () => db.query("insert into public.report_material_cards (material_id, card_id, method) values ($1, $2, 'rule')", [rm, ownCard])), /check/);
    assert.equal(await as("inspector", () => count("select 1 from public.report_material_cards")), 1);
    assert.equal(await as("license", () => count("select 1 from public.report_material_cards")), 0, "다른 부서는 못 읽음");
    assert.equal(await as("pmo", () => count("select 1 from public.report_material_cards")), 1);
    await as("inspector", () => db.query("update public.reports set status = 'drafting' where id = $1", [mine])); // 전이 표: 작성 중을 거쳐 제출(2026-10-10)
    await as("inspector", () => db.query("update public.reports set status = 'submitted' where id = $1", [mine]));
    assert.equal((await as("inspector", () => db.query("delete from public.report_material_cards where material_id = $1", [rm]))).affectedRows, 0, "제출한 보고서는 부서가 못 바꿈");
    assert.equal((await as("pmo", () => db.query("delete from public.report_material_cards where material_id = $1", [rm]))).affectedRows, 1, "성과관리팀은 바꿈");
    // 3-5 재정의(정리 마이그레이션): AI 제안 상태(auto·candidate)는 없앰 — 사람이 확정한 것만 담음
    await rejects(() => db.query("insert into public.report_material_cards (material_id, card_id, method, status) values ($1, $2, 'ai', 'candidate')", [rm, ownCard]), /check/);
    await rejects(() => db.query("insert into public.report_material_cards (material_id, card_id, method, status) values ($1, $2, 'ai', 'auto')", [rm, ownCard]), /check/);
    await db.query("insert into public.report_material_cards (material_id, card_id, method) values ($1, $2, 'human')", [rm, ownCard]);
    assert.equal(await count("select 1 from public.report_material_cards where status = 'confirmed'"), 1, "상태를 안 적어도 확정(기본값)");
    await db.query("delete from public.report_materials where id = $1", [rm]);
    assert.equal(await count("select 1 from public.report_material_cards where material_id = $1", [rm]), 0, "자료를 지우면 연결도 사라짐");
  });
});

test("근거 목록표 표는 정리 마이그레이션으로 없어졌다(3-5 재정의 — 목록표는 요청 때 계산)", { skip: NO_SEED_CARDS }, async () => {
  assert.equal(await count("select 1 from information_schema.tables where table_schema = 'public' and table_name = 'card_context_manifest'"), 0);
});

test("작업 대기열(3단계): 자기 이름으로 그 대상 권한이 있을 때만 등록하고, 같은 대상 대기 작업은 하나, 처리 상태는 처리기만 바꾼다", { skip: NO_SEED_CARDS }, async () => {
  const own = (await firstCard("검사기획팀")).id;
  const other = (await firstCard("자격기획팀")).id;
  const ins = "insert into public.prep_jobs (kind, target, requested_by) values ($1, $2, $3)";
  await withReportFixture(async ({ rm, rmTheirs }) => {
    await as("inspector", () => db.query(ins, ["match_knowledge", own, users.inspector]));
    await rejects(() => as("inspector", () => db.query(ins, ["match_knowledge", own, users.inspector])), /duplicate key/);
    await rejects(() => as("inspector", () => db.query(ins, ["match_knowledge", other, users.inspector])), /row-level security/);
    await rejects(() => as("inspector", () => db.query(ins, ["match_knowledge", own, users.pmo])), /row-level security/);
    // 정리 마이그레이션 뒤: 처리기가 있는 작업은 match_knowledge뿐 — 없앤 종류는 등록 권한도 없고 값 검사에도 걸림
    await rejects(() => as("inspector", () => db.query(ins, ["build_manifest", own, users.inspector])), /row-level security/);
    await rejects(() => as("inspector", () => db.query(ins, ["match_report_material", rm, users.inspector])), /row-level security/);
    await rejects(() => as("inspector", () => db.query(ins, ["match_report_material", rmTheirs, users.inspector])), /row-level security/);
    await rejects(() => db.query("insert into public.prep_jobs (kind, target) values ('build_manifest', $1)", [own]), /check/);
    await rejects(() => as("inspector", () => db.query("insert into public.prep_jobs (kind, target, requested_by, status) values ('match_knowledge', $1, $2, 'done')", [own, users.inspector])), /permission denied/);
    await rejects(() => as("inspector", () => db.query("update public.prep_jobs set status = 'done'")), /permission denied/);
    assert.equal(await as("inspector", () => count("select 1 from public.prep_jobs")), 1, "본인이 건 작업");
    assert.equal(await as("license", () => count("select 1 from public.prep_jobs")), 0);
    assert.equal(await as("pmo", () => count("select 1 from public.prep_jobs")), 1);

    // 처리기(service_role)는 상태를 바꾸고, 사용자 없이(user_id 없음) AI 호출 기록을 남길 수 있다
    await db.exec("discard all");
    await db.exec("set role service_role");
    let jobId: number;
    try {
      await db.query("update public.prep_jobs set status = 'running', started_at = now(), attempts = attempts + 1 where kind = 'match_knowledge' and target = $1", [own]);
      jobId = (await db.query<{ id: number }>("select id from public.prep_jobs where kind = 'match_knowledge' and target = $1", [own])).rows[0].id;
      await db.query("insert into public.ai_requests (user_id, job_id, feature, status) values (null, $1, 'prep_match', 'ok')", [jobId]);
      await db.query("insert into public.prep_jobs (kind, target) values ('match_knowledge', $1)", [own]); // 실행 중인 것과 대기 작업은 함께 있을 수 있음
    } finally {
      await db.exec("reset role");
    }
    assert.equal(await as("inspector", () => count("select 1 from public.ai_requests where feature = 'prep_match'")), 0, "사용자 없는 기록은 성과관리팀만 봄");
    assert.equal(await as("pmo", () => count("select 1 from public.ai_requests where feature = 'prep_match'")), 1);
    await db.query("delete from public.ai_requests where feature = 'prep_match'");
  });
});

test("지표 단위 부분(eval_unit_report_parts, R5b): 성과관리팀 쓰기·확정, 그 지표·연도에 보고서 행이 있는 부서는 읽기만, 다른 지표·연도는 못 읽음, 주관 부서는 읽기만(쓰기는 성과관리팀 이상 — 20261122130000), 지표·연도·부분 불변, 부분 허용 목록", { skip: NO_SEED_CARDS }, async () => {
  const team = async (name: string) => (await db.query<{ id: number }>("select id from public.teams where name = $1", [name])).rows[0].id;
  const insp = await team("검사기획팀");
  const lic = await team("자격기획팀");
  // 시험용 경영관리 지표 둘(실제 MG-1~14와 겹치지 않는 id)
  await db.query("insert into public.eval_units (id, track, name, sort) values ('MG-90', '경영관리', '시험 지표 90', 90), ('MG-91', '경영관리', '시험 지표 91', 91)");
  await db.query("insert into public.reports (eval_unit_id, year, team_id) values ('MG-90', 2026, $1)", [insp]);
  const ins = "insert into public.eval_unit_report_parts (eval_unit_id, year, part, spec) values ($1, $2, $3, '{\"part\":\"x\"}') returning updated_at::text";
  const stamp = async (unit: string, year: number, part: string) => (await db.query<{ updated_at: string; updated_by: string; status: string }>("select updated_at::text, updated_by, status from public.eval_unit_report_parts where eval_unit_id = $1 and year = $2 and part = $3", [unit, year, part])).rows[0];
  try {
    // 성과관리팀: 넣고 고치고 확정, 고친 사람은 트리거가 채움, 고치면 updated_at(버전)이 바뀜
    await as("pmo", () => db.query(ins, ["MG-90", 2026, "findings"]));
    await as("pmo", () => db.query(ins, ["MG-90", 2027, "findings"]));
    await as("pmo", () => db.query(ins, ["MG-91", 2026, "findings"]));
    const v0 = await stamp("MG-90", 2026, "findings");
    assert.equal(v0.updated_by, users.pmo, "고친 사람은 트리거가 채움");
    assert.equal(v0.status, "draft");
    await as("admin", () => db.query("update public.eval_unit_report_parts set spec = '{\"part\":\"y\"}', status = 'confirmed' where eval_unit_id = 'MG-90' and year = 2026 and part = 'findings'"));
    const v1 = await stamp("MG-90", 2026, "findings");
    assert.equal(v1.updated_by, users.admin);
    assert.equal(v1.status, "confirmed");
    assert.notEqual(v1.updated_at, v0.updated_at, "고치면 버전이 바뀜");
    const stale = await as("pmo", () => db.query("update public.eval_unit_report_parts set spec = '{}' where eval_unit_id = 'MG-90' and year = 2026 and part = 'findings' and updated_at = $1::timestamptz", [v0.updated_at]));
    assert.equal(stale.affectedRows, 0, "읽을 때의 버전이 아니면 0행(서버가 「다른 곳에서 바뀜」)");
    assert.equal(await as("pmo", () => count("select 1 from public.eval_unit_report_parts")), 3);
    assert.equal(await as("admin", () => count("select 1 from public.eval_unit_report_parts")), 3);

    // 그 지표·연도에 보고서 행이 있는 부서(검사기획팀 — MG-90 2026)는 그 행만 읽음, 쓰기는 못 함
    assert.equal(await as("inspector", () => count("select 1 from public.eval_unit_report_parts")), 1, "다른 지표(MG-91)·다른 연도(2027)는 못 읽음");
    assert.equal(await as("license", () => count("select 1 from public.eval_unit_report_parts")), 0, "보고서 행이 없는 부서는 못 읽음");
    await rejects(() => as("inspector", () => db.query(ins, ["MG-90", 2026, "prior"])), /row-level security/);
    assert.equal((await as("inspector", () => db.query("update public.eval_unit_report_parts set spec = '{}' where eval_unit_id = 'MG-90'"))).affectedRows, 0, "부서는 고치지 못함");
    assert.equal((await as("pmo", () => db.query("delete from public.eval_unit_report_parts where eval_unit_id = 'MG-90' and year = 2027"))).affectedRows, 1, "성과관리팀은 지움");

    // 주관 부서(자격기획팀 — MG-91): 보고서 행 없이도 읽지만 쓰지 못함(2026-11-22 결정 — 20261122130000): 넣기는 RLS 오류, 고치기·확정은 0행, 지우기도 못함
    await db.query("update public.eval_units set lead_team_id = $1 where id = 'MG-91'", [lic]);
    assert.equal(await as("license", () => count("select 1 from public.eval_unit_report_parts")), 1);
    await rejects(() => as("license", () => db.query(ins, ["MG-91", 2026, "outcome"])), /row-level security/);
    assert.equal((await as("license", () => db.query("update public.eval_unit_report_parts set spec = '{\"part\":\"z\"}' where eval_unit_id = 'MG-91' and part = 'findings'"))).affectedRows, 0, "주관 부서는 고치지 못함");
    assert.equal((await as("license", () => db.query("update public.eval_unit_report_parts set status = 'confirmed' where eval_unit_id = 'MG-91' and part = 'findings'"))).affectedRows, 0, "주관 부서는 확정하지 못함");
    await rejects(() => as("license", () => db.query("insert into public.eval_unit_report_parts (eval_unit_id, year, part, spec, status) values ('MG-91', 2026, 'prior', '{}', 'confirmed')")), /확정은 성과관리팀만|row-level security/);
    const kept = (await db.query<{ spec: unknown; status: string; updated_by: string }>("select spec, status, updated_by from public.eval_unit_report_parts where eval_unit_id = 'MG-91' and year = 2026")).rows;
    assert.deepEqual(kept, [{ spec: { part: "x" }, status: "draft", updated_by: users.pmo }], "주관 부서의 쓰기 시도는 아무것도 바꾸지 못함");
    assert.equal((await as("license", () => db.query("delete from public.eval_unit_report_parts where eval_unit_id = 'MG-91'"))).affectedRows, 0, "주관 부서는 지우지 못함");
    await rejects(() => as("license", () => db.query(ins, ["MG-90", 2026, "outcome"])), /row-level security/);
    // 주관 부서 지정을 풀면 다시 못 읽음
    await db.query("update public.eval_units set lead_team_id = null where id = 'MG-91'");
    assert.equal(await as("license", () => count("select 1 from public.eval_unit_report_parts")), 0);

    // 지표·연도·부분은 성과관리팀도 못 바꿈, 부분은 허용 목록만
    await rejects(() => as("pmo", () => db.query("update public.eval_unit_report_parts set part = 'prior' where eval_unit_id = 'MG-90' and part = 'findings'")), /바꿀 수 없습니다/);
    await rejects(() => as("pmo", () => db.query("update public.eval_unit_report_parts set year = 2028 where eval_unit_id = 'MG-90' and part = 'findings'")), /바꿀 수 없습니다/);
    await rejects(() => as("pmo", () => db.query("update public.eval_unit_report_parts set eval_unit_id = 'MG-91' where eval_unit_id = 'MG-90' and part = 'findings'")), /바꿀 수 없습니다/);
    await rejects(() => as("pmo", () => db.query(ins, ["MG-90", 2026, "direction"])), /check constraint/);
    await rejects(() => as("pmo", () => db.query("insert into public.eval_unit_report_parts (eval_unit_id, year, part, spec, status) values ('MG-90', 2026, 'cover', '{}', 'done')")), /check constraint/);
    await rejects(() => as("pmo", () => db.query(ins, ["MG-90", 2026, "findings"])), /duplicate key/);
  } finally {
    await db.query("delete from public.eval_unit_report_parts where eval_unit_id in ('MG-90', 'MG-91')");
    await db.query("delete from public.reports where eval_unit_id in ('MG-90', 'MG-91')");
    await db.query("delete from public.eval_units where id in ('MG-90', 'MG-91')");
  }
});

// ── 부서 담당자 직접 확정(2026-10-27 사용자 결정 — 20261027110000_dept_confirm.sql) ─────────────────────────────────────────

type LedgerRow = { id: string; eval_unit_id: string; data: Record<string, unknown> & { do?: { lines?: string[] }; plan?: object; kpi?: object }; data_rev: number; original_html: string | null; title: string; updated_by: string | null };
/** 다른 시험과 겹치지 않는 그 팀의 세 번째 활성 카드 */
const confirmCard = async (teamName: string) =>
  (
    await db.query<LedgerRow>(
      "select c.id, c.eval_unit_id, c.data, c.data_rev, c.original_html, c.title, c.updated_by from public.cards c join public.teams t on t.id = c.team_id where t.name = $1 and c.status = 'active' order by c.id limit 1 offset 2",
      [teamName],
    )
  ).rows[0];
const withLine = (data: LedgerRow["data"], line: string) => ({ ...data, do: { ...(data.do ?? {}), lines: [...(data.do?.lines ?? []), line] } });

test("부서 확정 · 원장: 부서는 지정된 활성 카드의 내용(data·title·data_rev+1·updated_by 본인)만 바꾸고 original_html은 비워짐(값은 못 넣음), 식별·상태·팀·배치·운영 값·잠긴 고정 영역은 거절, 남의·지정 안 된·보관 카드는 0행, 성과관리팀은 그대로", { skip: NO_SEED_CARDS }, async () => {
  const own = await confirmCard("검사기획팀");
  const other = await confirmCard("자격기획팀");
  assert.ok(own.original_html, "시험 카드에 원본 양식 조각이 있어야 비워지는지 봄");
  const changed = withLine(own.data, "∙ (시험) 부서 확정");
  const upd = "update public.cards set data = $2::jsonb, title = $3, data_rev = $4, updated_by = $5 where id = $1";
  const confirmOwn = () => as("inspector", () => db.query(upd, [own.id, JSON.stringify(changed), own.title, own.data_rev + 1, users.inspector]));
  try {
    // 쓸 수 없는 카드는 행이 걸러짐(0행): 남의 부서, 같은 팀이어도 지정 안 된 과제, 보관한 과제
    assert.equal((await as("inspector", () => db.query(upd, [other.id, JSON.stringify(withLine(other.data, "x")), other.title, other.data_rev + 1, users.inspector]))).affectedRows, 0, "남의 부서 카드");
    await db.query("delete from public.card_assignees where user_id = $1 and card_id = $2", [users.inspector, own.id]);
    assert.equal((await confirmOwn()).affectedRows, 0, "지정 안 된 과제");
    await assignTeams();
    await db.query("update public.cards set status = 'retired' where id = $1", [own.id]);
    assert.equal((await confirmOwn()).affectedRows, 0, "보관한 과제");
    await db.query("update public.cards set status = 'active' where id = $1", [own.id]);

    // 내용 말고 다른 열은 못 바꿈(식별·상태·팀·보관·잠금·배치·판·운영 값·시각)
    const other_cols = [
      "team_id = null",
      "status = 'retired'",
      "retired_reason = 'x'",
      "eval_unit_id = 'BZ-2'",
      "task_no = '9-9'",
      "uid = gen_random_uuid()",
      "edition = 'x'",
      "hq = 'x'",
      "fixed_locked_at = now()",
      `fixed_locked_by = '${users.inspector}'`,
      "layout = '{}'::jsonb",
      "stage = 'Do'",
      "work_status = '보류'",
      "created_at = now()",
      "updated_at = now()",
    ];
    for (const set of other_cols) await rejects(() => as("inspector", () => db.query(`update public.cards set ${set}, updated_by = $2 where id = $1`, [own.id, users.inspector])), /카드 내용만/);
    // 카드 JSON 식별 칸·개정 번호·고친 사람
    await rejects(() => as("inspector", () => db.query(upd, [own.id, JSON.stringify({ ...changed, taskNo: "9-9" }), own.title, own.data_rev + 1, users.inspector])), /식별 값/);
    await rejects(() => as("inspector", () => db.query(upd, [own.id, JSON.stringify(changed), own.title, own.data_rev, users.inspector])), /data_rev/);
    await rejects(() => as("inspector", () => db.query(upd, [own.id, JSON.stringify(changed), own.title, own.data_rev + 2, users.inspector])), /data_rev/);
    await rejects(() => as("inspector", () => db.query(upd, [own.id, JSON.stringify(own.data), own.title, own.data_rev + 1, users.inspector])), /data_rev/);
    await rejects(() => as("inspector", () => db.query(upd, [own.id, JSON.stringify(changed), own.title, own.data_rev + 1, users.pmo])), /updated_by/);
    // 원본 양식 조각(화면에 HTML로 쓰일 수 있는 칸)에 값을 넣는 직접 호출은 거절 — 저장형 XSS 차단
    await rejects(
      () => as("inspector", () => db.query("update public.cards set data = $2::jsonb, data_rev = data_rev + 1, updated_by = $3, original_html = '<img src=x onerror=alert(1)>' where id = $1", [own.id, JSON.stringify(changed), users.inspector])),
      /original_html/,
    );
    await rejects(() => as("inspector", () => db.query("update public.cards set original_html = '<script>1</script>', updated_by = $2 where id = $1", [own.id, users.inspector])), /original_html/);

    // 됨: 내용·과제명·개정 번호 +1·고친 사람 본인 → 원본 양식 조각은 비워짐(낡음 — 화면은 data에서 그림)
    const ok = await as("inspector", () => db.query(upd, [own.id, JSON.stringify(changed), `${own.title}(시험)`, own.data_rev + 1, users.inspector]));
    assert.equal(ok.affectedRows, 1);
    const after = (await db.query<LedgerRow>("select data, data_rev, original_html, title, updated_by from public.cards where id = $1", [own.id])).rows[0];
    assert.equal(after.data.do?.lines?.at(-1), "∙ (시험) 부서 확정");
    assert.equal(after.data_rev, own.data_rev + 1);
    assert.equal(after.original_html, null, "부서 쓰기는 원본 양식 조각을 비움");
    assert.equal(after.title, `${own.title}(시험)`);
    assert.equal(after.updated_by, users.inspector);

    // 성과관리팀은 예전 그대로(원본 양식 조각을 넣고 트리거가 비우지 않음, 운영 값도)
    await as("pmo", () => db.query("update public.cards set data = $2::jsonb, original_html = $3, data_rev = data_rev + 1, updated_by = $4, progress = 10 where id = $1", [own.id, JSON.stringify(own.data), own.original_html, users.pmo]));
    const byPmo = (await db.query<LedgerRow>("select original_html from public.cards where id = $1", [own.id])).rows[0];
    assert.equal(byPmo.original_html, own.original_html, "성과관리팀이 저장하면 원본 양식 조각이 다시 채워짐");

    // 고정 영역이 확정된 카드(주요사업 Act·Plan·계량지표): 그 영역은 못 바꾸고, 나머지(Do)는 바꿈
    await db.query("update public.cards set fixed_locked_at = now() where id = $1", [own.id]);
    const rev = (await db.query<{ data_rev: number }>("select data_rev from public.cards where id = $1", [own.id])).rows[0].data_rev;
    for (const k of ["plan", "kpi", "act"]) {
      const bad = { ...own.data, [k]: { lines: ["(시험) 잠긴 영역 고침"] } };
      await rejects(() => as("inspector", () => db.query(upd, [own.id, JSON.stringify(bad), own.title, rev + 1, users.inspector])), /고정 영역/);
    }
    assert.equal((await as("inspector", () => db.query(upd, [own.id, JSON.stringify(withLine(own.data, "∙ (시험) 잠금 뒤 실적")), own.title, rev + 1, users.inspector]))).affectedRows, 1, "잠기지 않은 Do는 바꿈");

    // 경영관리 카드: 전년도 환류·지적 및 개선방안·계량지표가 잠김(guard_card_version과 같은 규칙)
    const mg = { id: own.data.id, group: "경영관리1", taskNo: own.data.taskNo, title: own.title, feedback: { rows: [{ self: ["자체평가"] }] }, findings: { rows: [{ finding: ["지적"] }] }, kpi: { rows: [{ name: "지표" }] }, do: { lines: ["추진"] } };
    await db.query("update public.cards set data = $2::jsonb, data_rev = 100 where id = $1", [own.id, JSON.stringify(mg)]);
    for (const k of ["feedback", "findings", "kpi"]) {
      await rejects(() => as("inspector", () => db.query(upd, [own.id, JSON.stringify({ ...mg, [k]: { rows: [] } }), own.title, 101, users.inspector])), /고정 영역/);
    }
    assert.equal((await as("inspector", () => db.query(upd, [own.id, JSON.stringify({ ...mg, do: { lines: ["추진", "(시험) 실적"] }, plan: { lines: ["주요사업 키는 잠금 밖"] } }), own.title, 101, users.inspector]))).affectedRows, 1, "경영관리는 추진내용(·주요사업 키) 변경 됨");
  } finally {
    await db.query("update public.cards set data = $2::jsonb, data_rev = $3, original_html = $4, title = $5, updated_by = $6, fixed_locked_at = null, progress = null, status = 'active' where id = $1", [
      own.id,
      JSON.stringify(own.data),
      own.data_rev,
      own.original_html,
      own.title,
      own.updated_by,
    ]);
    await assignTeams();
  }
});

test("부서 확정 · 작성본·이력: 부서는 자기 작성 중 작성본을 확정(확정자 본인·시각)하고 그 뒤로는 못 고침, 새 작성본을 확정으로·제출한 작성본·남의 이름 확정은 거절, 이력은 쓸 수 있는 카드에 본인 이름으로만", { skip: NO_SEED_CARDS }, async () => {
  const own = await confirmCard("검사기획팀");
  const other = await confirmCard("자격기획팀");
  const insert = `insert into public.card_versions (card_id, period, version, status, data, base, created_by) values ($1, $2, 1, $3, ${DRAFT_IDS} || '{"memo":"x"}', ${DRAFT_IDS}, $4) returning id`;
  try {
    const id = (await as("inspector", () => db.query<{ id: number }>(insert, [own.id, "2027-02", "draft", users.inspector]))).rows[0].id;
    // 확정자·확정 시각은 본인·채움으로만
    await rejects(() => as("inspector", () => db.query("update public.card_versions set status = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1", [id, users.pmo])), /확정자/);
    await rejects(() => as("inspector", () => db.query("update public.card_versions set status = 'confirmed' where id = $1", [id])), /확정자/);
    await rejects(() => as("inspector", () => db.query("update public.card_versions set confirmed_by = $2, confirmed_at = now() where id = $1", [id, users.inspector])), /확정 정보/);
    await as("inspector", () => db.query("update public.card_versions set status = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1", [id, users.inspector]));
    const v = (await db.query<{ status: string; confirmed_by: string }>("select status, confirmed_by from public.card_versions where id = $1", [id])).rows[0];
    assert.deepEqual([v.status, v.confirmed_by], ["confirmed", users.inspector]);
    // 확정한 작성본은 부서가 못 고침(RLS card_versions_update — 0행)
    assert.equal((await as("inspector", () => db.query(`update public.card_versions set data = data || '{"memo":"y"}' where id = $1`, [id]))).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("update public.card_versions set status = 'draft', confirmed_by = null, confirmed_at = null where id = $1", [id]))).affectedRows, 0, "확정 되돌리기도 못 함");
    // 새 작성본을 처음부터 확정으로, 제출한 작성본을 바로 확정은 거절(남은 제출 행은 성과관리팀이 확정)
    const insertConfirmed = `insert into public.card_versions (card_id, period, version, status, data, created_by, confirmed_by, confirmed_at) values ($1, '2027-03', 1, 'confirmed', ${DRAFT_IDS}, $2, $2, now())`;
    await rejects(() => as("inspector", () => db.query(insertConfirmed, [own.id, users.inspector])), /작성 중인 작성본/);
    const sub = (await as("inspector", () => db.query<{ id: number }>(insert, [own.id, "2027-03", "submitted", users.inspector]))).rows[0].id;
    await rejects(() => as("inspector", () => db.query("update public.card_versions set status = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1", [sub, users.inspector])), /작성 중인 작성본/);
    await as("pmo", () => db.query("update public.card_versions set status = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1", [sub, users.pmo]));
    // 남의 부서 카드 작성본은 만들지도 못함(예전 그대로)
    await rejects(() => as("inspector", () => db.query(insert, [other.id, "2027-02", "draft", users.inspector])), /row-level security/);

    // 수정 이력: 쓸 수 있는 카드에 본인 이름으로(부서 확정 기록), 남의 카드·남의 이름은 거절, 다른 부서는 못 읽음
    const edit = "insert into public.card_edits (card_id, edited_by, before, after, summary) values ($1, $2, '{}', '{}', '2월 작성본 확정(부서)')";
    await as("inspector", () => db.query(edit, [own.id, users.inspector]));
    await rejects(() => as("inspector", () => db.query(edit, [other.id, users.inspector])), /row-level security/);
    await rejects(() => as("inspector", () => db.query(edit, [own.id, users.pmo])), /row-level security/);
    assert.equal(await as("inspector", () => count("select 1 from public.card_edits where card_id = $1 and edited_by = $2", [own.id, users.inspector])), 1);
    assert.equal(await as("license", () => count("select 1 from public.card_edits where card_id = $1", [own.id])), 0);
    assert.equal(await as("pmo", () => count("select 1 from public.card_edits where card_id = $1 and edited_by = $2", [own.id, users.inspector])), 1, "성과관리팀은 원장 이력에서 부서 확정을 봄");
    // 부서는 자기 이력 행도 고치지 못함(자동 저장 병합은 성과관리팀 원장 저장만)
    assert.equal((await as("inspector", () => db.query("update public.card_edits set summary = 'x' where card_id = $1 and edited_by = $2", [own.id, users.inspector]))).affectedRows, 0);
    // 과제 매칭 작업 등록은 원래 쓸 수 있는 카드면 됨(can_enqueue_prep = can_write_card — 부서 확정 뒤 다시 매칭)
    await as("inspector", () => db.query("insert into public.prep_jobs (kind, target, requested_by) values ('match_knowledge', $1, $2)", [own.id, users.inspector]));
  } finally {
    await db.query("delete from public.prep_jobs where target = $1", [own.id]);
    await db.query("delete from public.card_edits where card_id = $1 and edited_by = $2", [own.id, users.inspector]);
    await db.query("delete from public.card_versions where card_id = $1 and period in ('2027-02', '2027-03')", [own.id]);
  }
});

test("부서 확정 · 보고서: 작성 중 → 승인(부서 확정, 승인자 본인·시각)과 승인 → 작성 중(확정 취소, 승인 정보 비움)은 부서도, 준비 → 승인은 누구도 안 됨, 확정한 보고서는 내용·과제별 초안·검토 정보를 부서가 못 바꿈, 성과관리팀 승인 풀기·작성 중 → 승인도 됨", { skip: NO_SEED_CARDS }, async () => {
  const own = await firstCard("검사기획팀");
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const year = 2038;
  const insert = "insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, $2, $3, $4) returning id";
  const mine = (await as("pmo", () => db.query<{ id: number }>(insert, [own.eval_unit_id, year, insp, users.pmo]))).rows[0].id;
  const theirs = (await as("pmo", () => db.query<{ id: number }>(insert, [own.eval_unit_id, year, lic, users.pmo]))).rows[0].id;
  const confirm = "update public.reports set status = 'approved', approved_by = $2, approved_at = now(), submitted_at = now(), submitted_by = $2 where id = $1";
  const cancel = "update public.reports set status = 'drafting', approved_by = null, approved_at = null where id = $1";
  const status = async (id: number) => (await db.query<{ status: string; approved_by: string | null }>("select status, approved_by from public.reports where id = $1", [id])).rows[0];
  const spec = JSON.stringify({ version: 1, rows: [] });
  const draft = "insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1) on conflict (card_id, year) do update set model = excluded.model";
  try {
    // 준비 → 승인은 표 밖(제출 조건 — 과제별 초안 — 을 건너뛰지 않게: 첫 초안이 생겨 작성 중이 된 뒤에만)
    await rejects(() => as("inspector", () => db.query("update public.reports set status = 'approved' where id = $1", [mine])), /바꿀 수 없는 상태/);
    await rejects(() => as("pmo", () => db.query("update public.reports set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [mine, users.pmo])), /바꿀 수 없는 상태/);
    await as("inspector", () => db.query(draft, [own.id, year, spec])); // 첫 과제별 초안 → 작성 중(report_drafting_on_draft)
    assert.equal((await status(mine)).status, "drafting");

    // 확정은 승인자(본인)·승인 시각을 함께
    await rejects(() => as("inspector", () => db.query("update public.reports set status = 'approved' where id = $1", [mine])), /승인자/);
    await rejects(() => as("inspector", () => db.query(confirm, [mine, users.pmo])), /승인자/);
    assert.equal((await as("inspector", () => db.query(confirm, [theirs, users.inspector]))).affectedRows, 0, "남의 부서 보고서는 행이 걸러짐");
    await as("inspector", () => db.query(confirm, [mine, users.inspector]));
    assert.deepEqual(await status(mine), { status: "approved", approved_by: users.inspector });

    // 확정(승인)한 보고서: 부서는 내용·승인 정보·검토 정보를 못 바꾸고 과제별 초안도 잠김(성과관리팀은 그대로)
    await rejects(() => as("inspector", () => db.query("update public.reports set inputs = '{\"kpi\":{\"a\":\"1\"}}' where id = $1", [mine])), /확정을 취소한 뒤/);
    await rejects(() => as("inspector", () => db.query("update public.reports set approved_at = approved_at - interval '1 day' where id = $1", [mine])), /승인 정보/);
    await rejects(() => as("inspector", () => db.query("update public.reports set review_note = '스스로 메모' where id = $1", [mine])), /검토 정보/);
    await rejects(() => as("inspector", () => db.query(draft, [own.id, year, spec])), /제출한 보고서의 과제입니다/);
    await as("pmo", () => db.query("update public.card_report_drafts set model = 'staff' where card_id = $1 and year = $2", [own.id, year]));

    // 확정 취소(메모 없음): 승인 정보를 비워야 함 → 다시 고침
    await rejects(() => as("inspector", () => db.query("update public.reports set status = 'drafting' where id = $1", [mine])), /승인 정보를 비웁니다/);
    await as("inspector", () => db.query(cancel, [mine]));
    assert.deepEqual(await status(mine), { status: "drafting", approved_by: null });
    await as("inspector", () => db.query(draft, [own.id, year, spec]));
    await as("inspector", () => db.query("update public.reports set inputs = '{\"kpi\":{}}' where id = $1", [mine]));

    // 성과관리팀 승인 풀기(승인 → 작성 중 + 검토 메모 — 메모 필수는 서버 액션이 확인)도 그대로
    await as("inspector", () => db.query(confirm, [mine, users.inspector]));
    await as("pmo", () => db.query("update public.reports set status = 'drafting', approved_by = null, approved_at = null, review_note = '계량 실적을 고쳐 주세요', reviewed_at = now(), reviewed_by = $2 where id = $1", [mine, users.pmo]));
    assert.equal((await status(mine)).status, "drafting");
    // 전이 표는 모두에게 같은 목록 + 성과관리팀 몫: 성과관리팀도 작성 중 → 승인(제출 조건은 서버 액션이 확인), 승인 → 제출은 누구도 안 됨
    await as("pmo", () => db.query("update public.reports set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [mine, users.pmo]));
    await rejects(() => as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [mine])), /바꿀 수 없는 상태/);
    await rejects(() => as("inspector", () => db.query("update public.reports set status = 'submitted', approved_by = null, approved_at = null where id = $1", [mine])), /승인 정보|바꿀 수 없는 상태/);
  } finally {
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year]);
    await db.query("delete from public.reports where id in ($1, $2)", [mine, theirs]);
  }
});

test("점검표 지우기(2026-11-03 §5-3): 성과관리팀·관리자도 보낸·확인한 점검표는 못 지우고 초안만 지움, 보관 카드 영구 삭제(관리자)는 보낸·확인한 점검표까지 연쇄 삭제", { skip: NO_SEED_CARDS }, async () => {
  const own = (await firstCard("검사기획팀")).id;
  const ins = "insert into public.inspections (card_id, period, result) values ($1, $2, '{\"summary\":\"점검\"}') returning id";
  const del = (user: keyof typeof users, id: number) => as(user, () => db.query("delete from public.inspections where id = $1", [id])).then((r) => r.affectedRows ?? 0);
  const sent = (await as("pmo", () => db.query<{ id: number }>(ins, [own, "2040-01"]))).rows[0].id;
  const acked = (await as("pmo", () => db.query<{ id: number }>(ins, [own, "2040-02"]))).rows[0].id;
  const draft = (await as("pmo", () => db.query<{ id: number }>(ins, [own, "2040-03"]))).rows[0].id;
  try {
    await as("pmo", () => db.query("update public.inspections set status = 'sent' where id in ($1, $2)", [sent, acked]));
    await db.query("update public.inspections set status = 'acknowledged' where id = $1", [acked]); // 부서 확인(소유자 권한으로 줄임 — 확인 흐름은 「월간 점검」 시험)
    for (const user of ["pmo", "admin"] as const) {
      assert.equal(await del(user, sent), 0, `${user}: 보낸 점검표는 못 지움`);
      assert.equal(await del(user, acked), 0, `${user}: 확인한 점검표는 못 지움`);
    }
    assert.equal(await count("select 1 from public.inspections where id in ($1, $2)", [sent, acked]), 2, "두 점검표 그대로");
    assert.equal(await as("pmo", () => count("select 1 from public.inspections where id in ($1, $2, $3)", [sent, acked, draft])), 3, "성과관리팀 읽기는 그대로");
    assert.equal(await del("inspector", draft), 0, "부서 담당자는 초안을 못 지움");
    assert.equal(await del("pmo", draft), 1, "초안은 성과관리팀이 지움");
  } finally {
    await db.query("delete from public.inspections where id in ($1, $2, $3)", [sent, acked, draft]);
  }

  // 관리자 영구 삭제(purgeCard): 보관 카드를 지우면 보낸·확인한 점검표(작성본을 가리키는 것 포함)가 on delete cascade로 함께 지워짐 — RLS는 연쇄 삭제에 적용되지 않음
  const purge = "시험/영구삭제";
  await db.query(
    "insert into public.cards (id, eval_unit_id, task_no, title, team_id, edition, data, status) select $2, eval_unit_id, '영구삭제-1', title, team_id, edition, data, 'retired' from public.cards where id = $1",
    [own, purge],
  );
  try {
    const version = (await db.query<{ id: number }>("insert into public.card_versions (card_id, period, version, status, data) values ($1, '2040-01', 1, 'confirmed', '{}') returning id", [purge])).rows[0].id;
    await db.query("insert into public.inspections (card_id, period, card_version_id, status) values ($1, '2040-01', $2, 'sent'), ($1, '2040-02', $2, 'acknowledged')", [purge, version]);
    assert.equal(await del("admin", (await db.query<{ id: number }>("select id from public.inspections where card_id = $1 and status = 'sent'", [purge])).rows[0].id), 0, "직접 지우기는 막힘");
    const gone = await as("admin", () => db.query("delete from public.cards where id = $1 and status = 'retired'", [purge]));
    assert.equal(gone.affectedRows, 1, "보관 카드 영구 삭제는 됨");
    assert.equal(await count("select 1 from public.inspections where card_id = $1", [purge]), 0, "점검표도 연쇄 삭제");
    assert.equal(await count("select 1 from public.card_versions where card_id = $1", [purge]), 0);
  } finally {
    await db.query("delete from public.cards where id = $1", [purge]);
  }
});

test("공통 지식 쓰기는 관리자만(2026-11-03 §5-2): 성과관리팀은 문서·조각·버킷(knowledge) 넣기·지우기 거절, 관리자는 됨, 읽기는 그대로", { skip: NO_SEED_CARDS }, async () => {
  const doc = "insert into public.knowledge_documents (doc_id, title, file_name) values ('rig-doc', 't', 't.md')";
  const chunk =
    "insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text, meta) values ('rig-doc/g0000', 'rig-doc', 0, 'generic_section', '주요사업', 't', 'p', '[]'::jsonb, 'x', 'x', '{}'::jsonb)";
  const obj = "insert into storage.objects (bucket_id, name) values ('knowledge', 'rig-doc/images/a.png')";
  try {
    await rejects(() => as("pmo", () => db.query(doc)), /row-level security/);
    await as("admin", () => db.query(doc));
    await rejects(() => as("pmo", () => db.query(chunk)), /row-level security/);
    await as("admin", () => db.query(chunk));
    await rejects(() => as("pmo", () => db.query(obj)), /row-level security/);
    await as("admin", () => db.query(obj));
    // 읽기는 모두(버킷 그림 포함)
    assert.equal(await as("pmo", () => count("select 1 from public.knowledge_chunks where doc_id = 'rig-doc'")), 1);
    assert.equal(await as("inspector", () => count("select 1 from storage.objects where bucket_id = 'knowledge' and name like 'rig-doc/%'")), 1);
    // 고치기·지우기: 성과관리팀은 0행, 관리자는 됨
    assert.equal((await as("pmo", () => db.query("update public.knowledge_chunks set text = 'y' where chunk_key = 'rig-doc/g0000'"))).affectedRows, 0);
    assert.equal((await as("pmo", () => db.query("delete from public.knowledge_chunks where chunk_key = 'rig-doc/g0000'"))).affectedRows, 0);
    assert.equal((await as("pmo", () => db.query("delete from storage.objects where bucket_id = 'knowledge' and name like 'rig-doc/%'"))).affectedRows, 0);
    assert.equal((await as("pmo", () => db.query("delete from public.knowledge_documents where doc_id = 'rig-doc'"))).affectedRows, 0);
    assert.equal((await as("admin", () => db.query("delete from storage.objects where bucket_id = 'knowledge' and name like 'rig-doc/%'"))).affectedRows, 1);
    assert.equal((await as("admin", () => db.query("delete from public.knowledge_chunks where chunk_key = 'rig-doc/g0000'"))).affectedRows, 1);
    assert.equal((await as("admin", () => db.query("delete from public.knowledge_documents where doc_id = 'rig-doc'"))).affectedRows, 1);
  } finally {
    await db.query("delete from storage.objects where bucket_id = 'knowledge' and name like 'rig-doc/%'");
    await db.query("delete from public.knowledge_documents where doc_id = 'rig-doc'");
  }
});

test("부서 확정 조건 재료(report_submit_cards rpc, 2026-11-03 §5-1): 같은 팀 두 담당자가 과제를 나눠 맡아도 팀 전체 과제가 나오고(동료 과제는 mine=false·초안 없음), 내용 열은 없음, 다른 팀은 0행, 성과관리팀은 전부 mine, anon 거절", { skip: NO_SEED_CARDS }, async () => {
  // 활성 과제가 둘 이상인 평가단위 × 팀
  const g = (
    await db.query<{ eval_unit_id: string; team_id: number; ids: string[] }>(
      "select eval_unit_id, team_id, array_agg(id order by id) as ids from public.cards where status = 'active' and team_id is not null group by eval_unit_id, team_id having count(*) >= 2 order by eval_unit_id, team_id limit 1",
    )
  ).rows[0];
  assert.ok(g, "과제가 둘 이상인 평가단위 × 팀이 있음");
  const otherTeam = (await db.query<{ id: number }>("select id from public.teams where id <> $1 order by id limit 1", [g.team_id])).rows[0].id;
  const [cardA, cardB] = g.ids;
  // 시험 계정: 같은 팀 담당자 A·B, 다른 팀 담당자 C(가입 트리거가 부서 담당자로 만듦)
  const temp = { a: "00000000-0000-0000-0000-0000000000a1", b: "00000000-0000-0000-0000-0000000000b1", c: "00000000-0000-0000-0000-0000000000c1" };
  // 앱 서버를 거친 요청처럼 표지를 실음(rpc가 맨 앞에서 확인 — 20261117150000)
  const asId = async <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id]);
    await setHeaders({ "x-app-write": TEST_WRITE_KEY });
    await db.exec("set role authenticated");
    try {
      return await fn();
    } finally {
      await db.exec("reset role");
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
      await setHeaders(null);
    }
  };
  type Row = { card_id: string; task_no: string; included: boolean; sort: number | null; data_rev: number; has_draft: boolean; has_outline: boolean; spec_head: unknown; source_rev: number | null; mine: boolean };
  const year = 2041;
  let reportId = 0;
  try {
    for (const [k, id] of Object.entries(temp)) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `rig-${k}@kca.test`]);
    await db.query("update public.profiles set team_id = $1 where id in ($2, $3)", [g.team_id, temp.a, temp.b]);
    await db.query("update public.profiles set team_id = $1 where id = $2", [otherTeam, temp.c]);
    await db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2), ($3, $4)", [cardA, temp.a, cardB, temp.b]);
    reportId = (await db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, status) values ($1, $2, $3, 'drafting') returning id", [g.eval_unit_id, year, g.team_id])).rows[0].id;
    // A 과제만 초안 있음(B 과제는 초안 없음)
    await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 7)", [cardA, year, JSON.stringify({ version: 1, rows: [{ label: "본문" }] })]);

    const rpc = (id: string) => asId(id, () => db.query<Row>("select * from public.report_submit_cards($1)", [reportId]));
    const a = (await rpc(temp.a)).rows;
    assert.deepEqual(a.map((r) => r.card_id).sort(), [...g.ids].sort(), "A가 불러도 팀 전체 과제");
    assert.equal(await asId(temp.a, () => count("select 1 from public.cards where eval_unit_id = $1", [g.eval_unit_id])), 1, "A가 직접 읽는 카드는 자기 과제뿐");
    const rowA = a.find((r) => r.card_id === cardA)!;
    const rowB = a.find((r) => r.card_id === cardB)!;
    assert.equal(rowA.mine, true);
    assert.equal(rowA.has_draft, true);
    assert.equal(rowA.source_rev, 7);
    assert.deepEqual(rowA.spec_head, { version: 1, rows: [], blocks: null }, "spec 본문은 안 주고 형식 머리만");
    assert.equal(rowB.mine, false, "동료 과제");
    assert.equal(rowB.has_draft, false, "B 과제는 「초안 없음」 재료");
    assert.equal(rowB.spec_head, null);
    assert.equal(rowB.included, true, "목차 줄이 없으면 든 것");
    assert.deepEqual(Object.keys(rowB).sort(), ["card_id", "data_rev", "has_draft", "has_outline", "included", "mine", "sort", "source_rev", "spec_head", "task_no"], "제목·uid·본문 열 없음");
    // B 쪽에서 보면 반대로 A 과제가 동료 과제
    const b = (await rpc(temp.b)).rows;
    assert.equal(b.length, g.ids.length);
    assert.equal(b.find((r) => r.card_id === cardA)!.mine, false);

    // 구성안만·목차에서 뺌도 재료로 나옴
    await db.query("insert into public.card_report_drafts (card_id, year, outline, outline_status) values ($1, $2, '{\"version\":1}'::jsonb, 'draft')", [cardB, year]);
    await db.query("insert into public.report_outline (card_id, year, eval_unit_id, section, sort, included) values ($1, $2, $3, '대상사업', 3, false)", [cardB, year, g.eval_unit_id]);
    const b2 = (await rpc(temp.a)).rows.find((r) => r.card_id === cardB)!;
    assert.deepEqual([b2.has_draft, b2.has_outline, b2.spec_head, b2.included, b2.sort], [true, true, null, false, 3]);

    // 다른 팀 담당자는 0행, 성과관리팀·관리자는 전부(모두 mine)
    assert.equal((await rpc(temp.c)).rows.length, 0, "다른 팀은 빈 결과");
    for (const user of ["pmo", "admin"] as const) {
      const s = (await as(user, () => db.query<Row>("select * from public.report_submit_cards($1)", [reportId]))).rows;
      assert.equal(s.length, g.ids.length);
      assert.ok(s.every((r) => r.mine));
    }
    // 보관한 과제는 빠짐
    await db.query("update public.cards set status = 'retired' where id = $1", [cardB]);
    assert.equal((await rpc(temp.a)).rows.length, g.ids.length - 1, "보관 과제는 셈에서 빠짐");
    await db.query("update public.cards set status = 'active' where id = $1", [cardB]);

    await db.exec("set role anon");
    try {
      await rejects(() => db.query("select 1 from public.report_submit_cards($1)", [reportId]), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
  } finally {
    await db.query("update public.cards set status = 'active' where id = $1", [cardB]);
    await db.query("delete from public.report_outline where card_id = $1 and year = $2", [cardB, year]);
    await db.query("delete from public.card_report_drafts where year = $1 and card_id = any($2)", [year, g.ids]);
    if (reportId) await db.query("delete from public.reports where id = $1", [reportId]);
    await db.query("delete from auth.users where id = any($1)", [Object.values(temp)]);
  }
});

test("경평 보고서 지표 옮김(20261208130000 — 2026-12-08 11-3 → MG-9): 그 해 목차 행이 다른 지표면 그 지표 × 팀 보고서에 묶임(확정 재료·첫 초안 전환·잠금·목차 맥락·추가자료 잇기), 원래 지표 보고서에서는 빠짐, 목차 행이 없으면 예전 그대로", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; eval_unit_id: string; team_id: number }>("select c.id, c.eval_unit_id, c.team_id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' and c.status = 'active' order by c.id limit 1")).rows[0];
  // 옮겨 갈 지표: 같은 트랙에서 검사기획팀 활성 카드가 없는 평가단위(옮긴 카드만으로 그 지표 보고서·목차 맥락에 드는지 봄)
  const to = (
    await db.query<{ id: string }>(
      "select u.id from public.eval_units u where u.track = (select track from public.eval_units where id = $1) and u.id <> $1 and not exists (select 1 from public.cards c where c.eval_unit_id = u.id and c.team_id = $2 and c.status = 'active') order by u.id limit 1",
      [own.eval_unit_id, own.team_id],
    )
  ).rows[0]?.id;
  assert.ok(to, "검사기획팀 카드가 없는 같은 트랙 평가단위가 있음");
  const year = 2044;
  const newReport = async (unit: string) => (await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, $2, $3, $4) returning id", [unit, year, own.team_id, users.pmo]))).rows[0].id;
  const rFrom = await newReport(own.eval_unit_id);
  const rTo = await newReport(to);
  const submitIds = async (id: number) => (await as("pmo", () => db.query<{ card_id: string }>("select card_id from public.report_submit_cards($1)", [id]))).rows.map((r) => r.card_id);
  const statusOf = async (id: number) => (await db.query<{ status: string }>("select status from public.reports where id = $1", [id])).rows[0].status;
  const setStatus = (id: number, s: string) => as("pmo", () => db.query("update public.reports set status = $2 where id = $1", [id, s]));
  const ctxMine = async (unit: string) => (await as("inspector", () => db.query<{ mine: boolean }>("select mine from public.report_outline_context($1, $2)", [unit, year]))).rows.filter((r) => r.mine).length;
  const canMatch = async (material: string) => (await as("pmo", () => db.query<{ ok: boolean }>("select private.can_match_material($1, $2) as ok", [material, own.id]))).rows[0].ok;
  const spec = JSON.stringify({ version: 1, rows: [] });
  try {
    const [mFrom, mTo] = await Promise.all(
      [rFrom, rTo].map(async (rid) => (await db.query<{ id: string }>("insert into public.report_materials (report_id, storage_path, file_name) values ($1, $2, 'a.pdf') returning id", [rid, `${rid}/rig-move.pdf`])).rows[0].id),
    );
    // 목차 행 없음: 원래 지표 보고서(예전 그대로)
    assert.ok((await submitIds(rFrom)).includes(own.id));
    assert.ok(!(await submitIds(rTo)).includes(own.id));
    assert.deepEqual([await canMatch(mFrom), await canMatch(mTo)], [true, false]);
    assert.equal(await ctxMine(to), 0);

    // 목차 행을 다른 지표로(outline-mg-plan26.ts --write가 쓰는 꼴)
    await db.query("insert into public.report_outline (card_id, year, eval_unit_id, section, sort, pages) values ($1, $2, $3, '평가내용 4. 옮김', 0, 0.5)", [own.id, year, to]);
    assert.ok((await submitIds(rTo)).includes(own.id), "옮긴 지표 × 팀 보고서의 확정 재료에 듦");
    assert.ok(!(await submitIds(rFrom)).includes(own.id), "원래 지표 보고서에서는 빠짐");
    assert.deepEqual([await canMatch(mFrom), await canMatch(mTo)], [false, true], "추가자료 잇기도 옮긴 보고서");
    assert.equal(await ctxMine(to), 1, "그 지표에 원래 카드가 없어도 옮긴 카드로 목차 맥락을 받음");

    // 첫 초안 → 옮긴 지표 보고서만 초안 작성으로
    await as("inspector", () => db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1)", [own.id, year, spec]));
    assert.deepEqual([await statusOf(rTo), await statusOf(rFrom)], ["drafting", "preparing"]);

    // 잠금은 옮긴 보고서 상태를 따름: 원래 지표 보고서 제출은 상관없고, 옮긴 보고서 제출이면 부서 거절
    const touch = (model: string) => as("inspector", () => db.query("update public.card_report_drafts set model = $3 where card_id = $1 and year = $2", [own.id, year, model]));
    await setStatus(rFrom, "drafting");
    await setStatus(rFrom, "submitted");
    await touch("from-submitted");
    await setStatus(rFrom, "drafting");
    await setStatus(rTo, "submitted");
    await rejects(() => touch("to-submitted"), /제출한 보고서의 과제입니다/);
    await setStatus(rTo, "drafting");
    await touch("again");

    // 목차 행을 지우면 예전 그대로
    await db.query("delete from public.report_outline where card_id = $1 and year = $2", [own.id, year]);
    assert.ok((await submitIds(rFrom)).includes(own.id));
    assert.ok(!(await submitIds(rTo)).includes(own.id));
  } finally {
    await db.query("delete from public.report_outline where card_id = $1 and year = $2", [own.id, year]);
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year]);
    await db.query("delete from public.reports where id = any($1)", [[rFrom, rTo]]);
  }
});

test("카드 전용 자료 근거 잠금(20261104100000): 제출·승인한 보고서 초안·구성안의 근거 자료는 부서·성과관리팀·관리자 모두 못 지움(행·저장소 객체), 근거가 아닌 자료·잠기지 않은 보고서는 지움, 과제 영구 삭제 연쇄는 그대로", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; uid: string; eval_unit_id: string }>("select c.id, c.uid::text as uid, c.eval_unit_id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' order by c.id limit 1")).rows[0];
  const insp = await teamId("검사기획팀");
  const year = 2045;
  const material = async (cardId: string, path: string) =>
    (await db.query<{ id: string }>("insert into public.card_materials (card_id, storage_path, file_name, uploaded_by) values ($1, $2, 'a.pdf', $3) returning id", [cardId, path, users.inspector])).rows[0].id;
  const object = (path: string) => db.query("insert into storage.objects (bucket_id, name) values ('card-materials', $1)", [path]);
  const delRow = (user: keyof typeof users, id: string) => as(user, () => db.query("delete from public.card_materials where id = $1", [id])).then((r) => r.affectedRows ?? 0);
  const delObj = (user: keyof typeof users, path: string) => as(user, () => db.query("delete from storage.objects where bucket_id = 'card-materials' and name = $1", [path])).then((r) => r.affectedRows ?? 0);
  const paths = { spec: `${own.uid}/lock-spec.pdf`, outline: `${own.uid}/lock-outline.pdf`, free: `${own.uid}/lock-free.pdf` };
  const ids = { spec: await material(own.id, paths.spec), outline: await material(own.id, paths.outline), free: await material(own.id, paths.free) };
  for (const p of Object.values(paths)) await object(p);
  const reportId = (await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, $2, $3, $4) returning id", [own.eval_unit_id, year, insp, users.pmo]))).rows[0].id;
  const purge = "시험/근거삭제";
  try {
    // 초안 spec.sources에 하나, 구성안 outline.sources.card에 하나(첫 초안이 보고서를 작성 중으로 바꿈)
    await db.query("insert into public.card_report_drafts (card_id, year, spec, outline, outline_status, model, source_rev) values ($1, $2, $3::jsonb, $4::jsonb, 'draft', 'm', 1)", [
      own.id,
      year,
      JSON.stringify({ version: 3, rows: [], sources: [{ kind: "card", id: ids.spec, name: "a.pdf" }, { kind: "report", id: ids.free, name: "같은 id라도 보고서 자료" }] }),
      JSON.stringify({ version: 1, blocks: [], sources: { card: [ids.outline], report: [], prior: [] } }),
    ]);
    assert.equal((await db.query<{ status: string }>("select status from public.reports where id = $1", [reportId])).rows[0].status, "drafting");
    await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [reportId]));

    // 제출: 근거 자료 둘은 누구도 못 지움(행·저장소 객체), 근거가 아닌 자료는 됨(report 종류의 같은 id는 근거 아님)
    for (const user of ["inspector", "pmo", "admin"] as const) {
      assert.equal(await delRow(user, ids.spec), 0, `${user}: 초안 근거 자료 행`);
      assert.equal(await delRow(user, ids.outline), 0, `${user}: 구성안 근거 자료 행`);
      assert.equal(await delObj(user, paths.spec), 0, `${user}: 초안 근거 자료 파일`);
      assert.equal(await delObj(user, paths.outline), 0, `${user}: 구성안 근거 자료 파일`);
    }
    assert.equal(await delRow("inspector", ids.free), 1, "근거가 아닌 자료는 부서가 지움");
    assert.equal(await delObj("inspector", paths.free), 1);
    assert.equal(await delRow("license", ids.spec), 0, "남의 부서는 예전처럼 못 지움");

    // 승인(확정)도 잠김
    await as("pmo", () => db.query("update public.reports set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [reportId, users.pmo]));
    assert.equal(await delRow("admin", ids.outline), 0, "승인한 보고서의 근거도 관리자까지 못 지움");

    // 확정을 풀면(작성 중) 다시 지움
    await as("pmo", () => db.query("update public.reports set status = 'drafting', approved_by = null, approved_at = null where id = $1", [reportId]));
    assert.equal(await delObj("inspector", paths.spec), 1, "잠기지 않은 보고서의 근거 파일은 지움");
    assert.equal(await delRow("inspector", ids.spec), 1, "잠기지 않은 보고서의 근거 자료는 지움");

    // 관리자 영구 삭제: 잠긴 근거 자료가 있는 보관 카드도 지워지고 자료·초안이 연쇄 삭제됨(RLS는 연쇄 삭제에 적용되지 않음)
    await db.query(
      "insert into public.cards (id, eval_unit_id, task_no, title, team_id, edition, data, status) select $2, eval_unit_id, '근거삭제-1', title, team_id, edition, data, 'retired' from public.cards where id = $1",
      [own.id, purge],
    );
    const purgeUid = (await db.query<{ uid: string }>("select uid::text as uid from public.cards where id = $1", [purge])).rows[0].uid;
    const locked = await material(purge, `${purgeUid}/lock.pdf`);
    await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1)", [purge, year, JSON.stringify({ version: 3, rows: [], sources: [{ kind: "card", id: locked, name: "a.pdf" }] })]);
    await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [reportId]));
    assert.equal(await delRow("admin", locked), 0, "직접 지우기는 막힘");
    assert.equal((await as("admin", () => db.query("delete from public.cards where id = $1 and status = 'retired'", [purge]))).affectedRows, 1, "보관 카드 영구 삭제는 됨");
    assert.equal(await count("select 1 from public.card_materials where card_id = $1", [purge]), 0, "자료도 연쇄 삭제");
    assert.equal(await count("select 1 from public.card_report_drafts where card_id = $1", [purge]), 0, "초안도 연쇄 삭제");
  } finally {
    await db.query("delete from public.cards where id = $1", [purge]);
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year]);
    await db.query("delete from public.card_materials where id = any($1)", [Object.values(ids)]);
    await db.query("delete from storage.objects where bucket_id = 'card-materials' and name = any($1)", [Object.values(paths)]);
    await db.query("delete from public.reports where id = $1", [reportId]);
  }
});

test("현행화 원본 파일 삭제(마이그레이션 없음): 성과관리팀은 원장 묶음의 원본 객체를 지우고 files에 지운 기록을 남김, 부서 담당자는 원본 객체를 못 지움, 묶음·반영 항목은 그대로", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string }>("select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' order by c.id limit 1")).rows[0];
  const files = JSON.stringify([{ n: 1, name: "a.hwpx", type: "hwpx", bytes: 1, path: "" }]);
  const ledger = (await as("pmo", () => db.query<{ id: number }>("insert into public.card_imports (scope, files, created_by, status) values ('ledger', $1::jsonb, $2, 'parsed') returning id", [files, users.pmo]))).rows[0].id;
  const draft = (await as("inspector", () => db.query<{ id: number }>("insert into public.card_imports (scope, target_card_id, created_by) values ('draft', $1, $2) returning id", [own.id, users.inspector]))).rows[0].id;
  try {
    await as("pmo", () => db.query("insert into public.card_import_items (import_id, file_n, seq, parsed, match, card_id, status) values ($1, 1, 1, '{}'::jsonb, 'exact', $2, 'applied')", [ledger, own.id]));
    await db.query("insert into storage.objects (bucket_id, name) values ('card-imports', $1), ('card-imports', $2)", [`${ledger}/1.hwpx`, `${draft}/1.hwpx`]);
    const delObj = (user: keyof typeof users, name: string) => as(user, () => db.query("delete from storage.objects where bucket_id = 'card-imports' and name = $1", [name])).then((r) => r.affectedRows ?? 0);
    assert.equal(await delObj("inspector", `${draft}/1.hwpx`), 0, "부서 담당자는 자기 작성본 묶음 원본도 못 지움(is_staff)");
    assert.equal(await delObj("pmo", `${ledger}/1.hwpx`), 1, "성과관리팀은 원본 객체를 지움");
    const removed = JSON.stringify([{ n: 1, name: "a.hwpx", type: "hwpx", bytes: 1, path: "", removedAt: "2045-01-01T00:00:00.000Z", removedBy: users.pmo }]);
    assert.equal((await as("pmo", () => db.query("update public.card_imports set files = $2::jsonb where id = $1", [ledger, removed]))).affectedRows, 1, "지운 기록은 묶음 files에");
    assert.equal(await count("select 1 from public.card_import_items where import_id = $1 and status = 'applied'", [ledger]), 1, "반영 항목은 그대로");
    assert.equal((await db.query<{ by: string }>("select files -> 0 ->> 'removedBy' as by from public.card_imports where id = $1", [ledger])).rows[0].by, users.pmo);
  } finally {
    await db.query("delete from storage.objects where bucket_id = 'card-imports' and name = any($1)", [[`${ledger}/1.hwpx`, `${draft}/1.hwpx`]]);
    await db.query("delete from public.card_imports where id = any($1)", [[ledger, draft]]);
  }
});

test("공통 자료 읽기 범위(20261110100000 — 보안 점검 T4 H1): 외부 가입·팀 없는 계정·사용 중지 계정은 공통 지식·원본 파일을 못 읽고, 팀 있는 담당자·성과관리팀·관리자는 읽는다", { skip: NO_SEED_CARDS }, async () => {
  // 가입 트리거가 만든 그대로(부서 담당자·팀 없음·활성) — 외부 메일 가입과 팀이 아직 없는 기관 메일 계정
  const fresh = { outsider: "00000000-0000-0000-0000-0000000000f1", noTeam: "00000000-0000-0000-0000-0000000000f2" };
  await db.query("insert into auth.users (id, email) values ($1, 'outsider@example.test'), ($2, 'noteam@kca.test')", [fresh.outsider, fresh.noTeam]);
  const asId = async <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id]);
    await db.exec("set role authenticated");
    try {
      return await fn();
    } finally {
      await db.exec("reset role");
      await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    }
  };
  await db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('t4-doc', 't4', 't4.pdf')");
  await db.query("insert into storage.objects (bucket_id, name) values ('knowledge', 't4-doc/t4.pdf')");
  const docs = "select 1 from public.knowledge_documents where doc_id = 't4-doc'";
  const files = "select 1 from storage.objects where bucket_id = 'knowledge' and name = 't4-doc/t4.pdf'";
  try {
    for (const id of [fresh.outsider, fresh.noTeam]) {
      assert.equal(await asId(id, () => count(docs)), 0, "공통 지식 문서");
      assert.equal(await asId(id, () => count(files)), 0, "knowledge 버킷 원본 파일");
      assert.equal(await asId(id, () => count("select 1 from public.knowledge_chunks")), 0, "공통 지식 조각");
      assert.equal(await asId(id, () => count("select 1 from public.eval_units")), rows.evalUnits.length, "평가단위 이름은 활성 사용자면 봄");
      assert.ok((await asId(id, () => count("select 1 from public.teams"))) > 0, "팀 이름도");
    }
    for (const u of ["inspector", "pmo", "admin"] as const) {
      assert.equal(await as(u, () => count(docs)), 1, u);
      assert.equal(await as(u, () => count(files)), 1, u);
    }
    if (seed.knowledgeAvailable) assert.equal(await as("license", () => count("select 1 from public.knowledge_chunks")), rows.chunks.filter((c) => c.unit_type !== "consult_comment").length, "팀 있는 담당자는 조각 전부(카드 단위인 외부 컨설팅 의견 말고 — 시험 DB에 경영관리 카드 없음)");
    // 사용 중지 직후 남은 접근 토큰으로도 못 읽음(평가단위·팀 이름 포함)
    await db.query("update public.profiles set active = false where id = $1", [users.inspector]);
    for (const q of [docs, files, "select 1 from public.eval_units", "select 1 from public.teams"]) assert.equal(await as("inspector", () => count(q)), 0, q);
  } finally {
    await db.query("update public.profiles set active = true where id = $1", [users.inspector]);
    await db.query("delete from storage.objects where bucket_id = 'knowledge' and name = 't4-doc/t4.pdf'");
    await db.query("delete from public.knowledge_documents where doc_id = 't4-doc'");
    await db.query("delete from auth.users where id = any($1)", [[fresh.outsider, fresh.noTeam]]); // 프로필은 연쇄 삭제
  }
});

test("외부 컨설팅 의견 조각(20261120090000): 부서 담당자는 지정된 카드의 의견만(나뉜 과제는 그 카드 중 하나라도), 다른 카드·카드 없는 의견은 직접 조회·검색으로도 못 읽고, 성과관리팀·관리자는 전부 — 다른 유형은 그대로", { skip: NO_SEED_CARDS }, async () => {
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const pick = async (team: number) => (await db.query<{ id: string }>("select id from public.cards where team_id = $1 and status = 'active' order by id limit 1", [team])).rows[0].id;
  const own = await pick(insp);
  const other = await pick(lic);
  await db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2), ($3, $4) on conflict do nothing", [own, users.inspector, other, users.license]);
  // 시험 조각(합성 — 기관 원문 아님): 이 카드 · 다른 카드 · 나뉜 과제(두 카드) · 카드 없음 · card_ids 칸 없음, 그리고 같은 문서의 다른 유형 하나
  const ids = { own: [own], other: [other], split: [other, own], none: [], bad: null } as Record<string, string[] | null>;
  await db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('consult-t', '시험 컨설팅', 'consult-t.xlsx')");
  let seq = 0;
  for (const [k, v] of Object.entries(ids)) {
    await db.query(
      "insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text, meta) values ($1, 'consult-t', $2, 'consult_comment', '경영관리', $1, '', '[]'::jsonb, '시험 의견', '시험 의견', $3::jsonb)",
      [`consult-t/${k}`, seq++, JSON.stringify(v === null ? { round: 2 } : { round: 2, card_ids: v })],
    );
  }
  await db.query("insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text, meta) values ('consult-t/plain', 'consult-t', 99, 'qa_pair', '경영관리', 'p', '', '[]'::jsonb, '시험 의견', '시험 의견', '{\"card_ids\": []}'::jsonb)");
  const seen = (u: keyof typeof users) => as(u, async () => (await db.query<{ k: string }>("select chunk_key as k from public.knowledge_chunks where doc_id = 'consult-t' order by chunk_key")).rows.map((r) => r.k.replace("consult-t/", "")));
  try {
    assert.deepEqual(await seen("inspector"), ["own", "plain", "split"], "부서 담당자: 자기 카드·나뉜 과제 의견 + 다른 유형");
    assert.deepEqual(await seen("license"), ["other", "plain", "split"]);
    for (const u of ["pmo", "admin"] as const) assert.deepEqual(await seen(u), ["bad", "none", "other", "own", "plain", "split"], u);
    // 앱이 쓰는 조회 모양(카드 id로 meta 포함 — lib/ai/context.ts loadCardConsult)으로 다른 카드를 직접 물어도 0건
    const byCard = "select 1 from public.knowledge_chunks where unit_type = 'consult_comment' and meta @> jsonb_build_object('card_ids', jsonb_build_array($1::text))";
    assert.equal(await as("inspector", () => count(byCard, [other])), 1, "나뉜 과제 조각만(own도 가리킴)");
    assert.equal(await as("inspector", () => count(`${byCard} and chunk_key = 'consult-t/other'`, [other])), 0);
    assert.equal(await as("pmo", () => count(byCard, [other])), 2);
    // 검색(search_knowledge)은 security invoker라 이 정책을 그대로 따름 — PGroonga 파일은 PGlite에서 건너뛰므로 선언을 확인하고, 같은 꼴의 invoker 함수로 결과를 봄
    assert.match(readFileSync(join(MIGRATIONS, "20260925090400_search.sql"), "utf8"), /function public\.search_knowledge[\s\S]*?security invoker/);
    await db.exec(`create function public.zz_consult_search(q text) returns setof text language sql stable security invoker set search_path = public as $$ select chunk_key from public.knowledge_chunks where search_text like '%' || q || '%' order by chunk_key $$;
      grant execute on function public.zz_consult_search(text) to authenticated;`);
    const found = (u: keyof typeof users) => as(u, async () => (await db.query<{ k: string }>("select k from public.zz_consult_search('시험 의견') as k")).rows.map((r) => r.k.replace("consult-t/", "")));
    assert.deepEqual(await found("inspector"), ["own", "plain", "split"]);
    assert.equal((await found("pmo")).length, 6);
    // 담당 지정을 풀면 그 카드 의견도 안 보임(접근 범위 = 담당자 지정 — 20261001100000)
    await db.query("delete from public.card_assignees where card_id = $1 and user_id = $2", [own, users.inspector]);
    assert.deepEqual(await seen("inspector"), ["plain"]);
  } finally {
    await db.exec("drop function if exists public.zz_consult_search(text)");
    await db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2) on conflict do nothing", [own, users.inspector]);
    await db.query("delete from public.knowledge_documents where doc_id = 'consult-t'"); // 조각은 연쇄 삭제
  }
});

test("카드 판정 집합(20261208100000 — 속도 2단계 P1): 옛 판정 함수(can_read_card·can_write_card·경로 card_id_by_uid·can_read_consult)와 바뀐 정책(is_staff 또는 my_card_ids·my_card_uids)이 모든 카드 × 사용자에서 같은 행 — 기본·담당 해제 직후·보관 카드·사용 중지 계정, 카드·과제 매칭표·저장소(원본 그림·전용 자료)·컨설팅 조각", { skip: NO_SEED_CARDS }, async () => {
  const all = (await db.query<{ id: string; uid: string }>("select id, uid::text as uid from public.cards order by id")).rows;
  const ids = all.map((r) => r.id);
  // 저장소 객체: 모든 카드 폴더 + 없는 uid·uid 아닌 폴더·폴더 없음(옛 식은 card_id_by_uid가 null → 부서 거짓)
  const names = [...all.map((r) => `${r.uid}/zz-eq.png`), "00000000-0000-0000-0000-00000000dead/zz-eq.png", "nouid/zz-eq.png", "zz-eq.png"];
  // 컨설팅 조각 card_ids 표본(합성): 카드마다 하나 + 나뉜 과제 + 빈 배열·칸 없음·배열 아님(문자열·객체)·숫자·null 원소
  const metas: Record<string, unknown> = Object.fromEntries(ids.map((id, i) => [`c${i}`, { card_ids: [id] }]));
  Object.assign(metas, { split: { card_ids: [ids[0], ids[ids.length - 1]] }, none: { card_ids: [] }, bad: { round: 2 }, str: { card_ids: ids[0] }, obj: { card_ids: { [ids[0]]: 1 } }, num: { card_ids: [1] }, nul: { card_ids: [null, ids[0]] } });
  await db.query("insert into storage.objects (bucket_id, name) select b, n from unnest($1::text[]) n cross join (values ('card-originals'), ('card-materials')) v(b)", [names]);
  await db.query("insert into public.knowledge_documents (doc_id, title, file_name) values ('eq-t', '시험 동치', 'eq-t.xlsx')");
  let seq = 0;
  for (const [k, meta] of Object.entries(metas))
    await db.query(
      "insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text, meta) values ($1, 'eq-t', $2, 'consult_comment', '경영관리', $1, '', '[]'::jsonb, '시험', '시험', $3::jsonb)",
      [k, seq++, JSON.stringify(meta)],
    );
  const sorted = (xs: string[]) => [...xs].sort();
  /** 한 사용자의 「옛 판정으로 보일 행」과 「지금 정책으로 보이는 행」 — 표마다 같아야 함 */
  const judge = (u: keyof typeof users) =>
    as(u, async () => {
      const col = async (sql: string, p: unknown[] = []) => sorted((await db.query<{ x: string }>(sql, p)).rows.map((r) => r.x));
      const oldRead = await col("select id as x from unnest($1::text[]) id where private.can_read_card(id)", [ids]);
      const oldWrite = await col("select id as x from unnest($1::text[]) id where private.can_write_card(id)", [ids]);
      const oldObj = await col("select n as x from unnest($1::text[]) n where private.can_read_card(private.card_id_by_uid((storage.foldername(n))[1])) or private.eval_card_original_ok(n)", [names]);
      const oldMat = await col("select n as x from unnest($1::text[]) n where private.can_read_card(private.card_id_by_uid((storage.foldername(n))[1]))", [names]);
      const oldConsult = await col("select k as x from jsonb_each($1::jsonb) e(k, m) where private.is_member() and private.can_read_consult(m -> 'card_ids')", [JSON.stringify(metas)]);
      return {
        oldRead,
        pairs: [
          ["카드 쓰기 함수 = 읽기 함수", oldWrite, oldRead],
          ["cards", await col("select id as x from public.cards"), oldRead],
          ["새 식(쓰기 정책 자리)", await col("select id as x from unnest($1::text[]) id where (select private.is_staff()) or id = any((select private.my_card_ids())::text[])", [ids]), oldWrite],
          ["task_map", await col("select distinct card_id as x from public.task_map"), oldRead.filter((id) => taskMapIds.has(id))],
          ["card-originals", await col("select name as x from storage.objects where bucket_id = 'card-originals' and name like '%zz-eq.png'"), oldObj],
          ["card-materials", await col("select name as x from storage.objects where bucket_id = 'card-materials' and name like '%zz-eq.png'"), oldMat],
          ["컨설팅 조각", await col("select chunk_key as x from public.knowledge_chunks where doc_id = 'eq-t'"), oldConsult],
        ] as Array<[string, string[], string[]]>,
      };
    });
  const taskMapIds = new Set((await db.query<{ id: string }>("select distinct card_id as id from public.task_map")).rows.map((r) => r.id));
  const check = async (state: string) => {
    const out: Record<string, number> = {};
    for (const u of Object.keys(users) as Array<keyof typeof users>) {
      const { oldRead, pairs } = await judge(u);
      for (const [what, now, old] of pairs) assert.deepEqual(now, old, `${state} · ${u} · ${what}`);
      out[u] = oldRead.length;
    }
    return out;
  };
  const insp = (await db.query<{ id: string }>("select c.id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 and c.status = 'active' order by c.id", [users.inspector])).rows.map((r) => r.id);
  assert.ok(insp.length >= 3, "검사기획팀 담당 카드가 셋 이상이어야 사례를 만듦");
  try {
    const base = await check("기본");
    assert.ok(base.inspector > 0 && base.inspector < ids.length && base.license > 0, "부서 담당자는 일부만(시험이 뻔하지 않게)");
    assert.equal(base.pmo, ids.length);
    assert.equal(base.admin, ids.length);
    // 담당 해제 직후 — 같은 팀이지만 지정 안 된 카드
    await db.query("delete from public.card_assignees where card_id = $1 and user_id = $2", [insp[0], users.inspector]);
    assert.equal((await check("담당 해제")).inspector, base.inspector - 1);
    // 보관 카드(지정은 남아 있음)
    await as("pmo", () => db.query("update public.cards set status = 'retired', retired_at = now(), retired_by = $2, retired_reason = '동치 시험' where id = $1", [insp[1], users.pmo]));
    const retired = await check("보관 카드");
    assert.equal(retired.inspector, base.inspector - 2);
    assert.equal(retired.pmo, ids.length, "성과관리팀은 보관 카드도");
    // 팀이 어긋난 지정(트리거가 막는 상태를 트리거를 끄고 만듦 — 카드 팀 = 내 팀 조건만 거름)
    const lic = (await db.query<{ id: string }>("select card_id as id from public.card_assignees where user_id = $1 order by card_id limit 1", [users.license])).rows[0].id;
    await db.exec("set session_replication_role = replica");
    try {
      await db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2)", [lic, users.inspector]);
    } finally {
      await db.exec("set session_replication_role = origin");
    }
    assert.equal((await check("팀 어긋난 지정")).inspector, retired.inspector);
    await db.query("delete from public.card_assignees where card_id = $1 and user_id = $2", [lic, users.inspector]);
    // 사용 중지 계정(my_role·my_team이 null — 담당 지정은 트리거가 지움)
    await db.query("update public.profiles set active = false where id = $1", [users.license]);
    assert.equal((await check("사용 중지")).license, 0);
  } finally {
    await db.query("update public.profiles set active = true where id = $1", [users.license]);
    await as("pmo", () => db.query("update public.cards set status = 'active', retired_at = null, retired_by = null, retired_reason = null where id = $1", [insp[1]]));
    await assignTeams();
    await db.query("delete from storage.objects where name like '%zz-eq.png'");
    await db.query("delete from public.knowledge_documents where doc_id = 'eq-t'");
  }
});

test("주요사업 초안 참고(mg_biz_refs·mg_biz_ref_texts·mg_biz_stale, 20261112100000): 읽을 수 있는 경영관리 카드로 부를 때만(지정 부서 담당자·성과관리팀·관리자), 같은 팀 미지정·주요사업만 지정·주요사업 카드 id·anon은 빈 결과, 붙임은 그 주요사업 카드 소속만, 지문은 키 순서와 무관하고 내용이 바뀌면 다름, 낡음은 고른 것 중 바뀐·없어진 것만", { skip: NO_SEED_CARDS }, async () => {
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const year = 2047;
  // 주요사업 카드: 자격기획팀 둘(bizA·bizB)과 그 밖 하나(bizC — 초안은 구성안만)
  const [bizA, bizB] = (await db.query<{ id: string }>("select id from public.cards where team_id = $1 and status = 'active' and eval_unit_id !~ '^MG-' order by id limit 2", [lic])).rows.map((r) => r.id);
  const bizC = (await db.query<{ id: string }>("select id from public.cards where team_id = $1 and status = 'active' and eval_unit_id !~ '^MG-' order by id limit 1", [insp])).rows[0].id;
  const bizAUnit = (await db.query<{ eval_unit_id: string }>("select eval_unit_id from public.cards where id = $1", [bizA])).rows[0].eval_unit_id;
  // 시험용 경영관리 지표·카드 둘(같은 팀 검사기획팀): mg1은 inspector에게 지정, mg2는 미지정
  const mg1 = "경영관리95/95-1";
  const mg2 = "경영관리95/95-2";
  const reportIds: number[] = [];
  type Ref = { biz_card_id: string; uid: string; group_name: string; task_no: string; title: string; team_name: string; stamp: string; updated_at: string; unknown_count: number; file_count: number; chars: number };
  type Text = { biz_card_id: string; data: unknown; spec: Record<string, unknown>; stamp: string; unknown_numbers: string[]; files: Array<{ kind: string; id: string; name: string; text: string }>; team_name: string };
  type Stale = { card_id: string; biz_card_id: string; task_no: string; updated_at: string | null };
  const refs = (user: keyof typeof users, card: string) => as(user, () => db.query<Ref>("select * from public.mg_biz_refs($1, $2)", [card, year])).then((r) => r.rows);
  const texts = (user: keyof typeof users, card: string, ids: string[]) => as(user, () => db.query<Text>("select * from public.mg_biz_ref_texts($1, $2, $3)", [card, year, ids])).then((r) => r.rows);
  const stale = (user: keyof typeof users, cards: string[]) => as(user, () => db.query<Stale>("select * from public.mg_biz_stale($1, $2)", [cards, year])).then((r) => r.rows);
  const cardMaterial = async (cardId: string, name: string, text: string | null) =>
    (await db.query<{ id: string }>("insert into public.card_materials (card_id, storage_path, file_name, parsed_text) values ($1, $2, $3, $4) returning id", [cardId, `mgbiz/${name}`, name, text])).rows[0].id;
  const reportMaterial = async (reportId: number, name: string, text: string) =>
    (await db.query<{ id: string }>("insert into public.report_materials (report_id, storage_path, file_name, parsed_text) values ($1, $2, $3, $4) returning id", [reportId, `mgbiz/${name}`, name, text])).rows[0].id;
  try {
    await db.query("insert into public.eval_units (id, track, name, sort) values ('MG-95', '경영관리', '시험 지표 95', 95)");
    for (const [id, no] of [[mg1, "95-1"], [mg2, "95-2"]]) {
      await db.query("insert into public.cards (id, eval_unit_id, task_no, title, team_id, edition, data) values ($1, 'MG-95', $2, '시험 경영관리 과제', $3, 'test', $4::jsonb)", [id, no, insp, JSON.stringify({ group: "경영관리95", taskNo: no })]);
    }
    await db.query("insert into public.card_assignees (card_id, user_id) values ($1, $2)", [mg1, users.inspector]);

    // 붙임: bizA 소속 카드 자료(글 있음·글 없음), 다른 카드(bizB) 자료, bizA 평가단위 × 팀 × 연도 보고서 자료, 다른 팀 보고서 자료
    const own = await cardMaterial(bizA, "a-own.pdf", "가 자료 글 123");
    const empty = await cardMaterial(bizA, "a-empty.pdf", null);
    const foreign = await cardMaterial(bizB, "b-own.pdf", "나 자료 글");
    const repA = (await db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id) values ($1, $2, $3) returning id", [bizAUnit, year, lic])).rows[0].id;
    const repX = (await db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id) values ($1, $2, $3) returning id", [bizAUnit, year, insp])).rows[0].id;
    reportIds.push(repA, repX);
    const repOwn = await reportMaterial(repA, "r-own.pdf", "보고서 자료 글");
    const repOther = await reportMaterial(repX, "r-other.pdf", "다른 팀 보고서 글");
    const specA = {
      version: 3,
      rows: [{ label: "본문", text: "실적 10건" }],
      sources: [
        { kind: "report", id: repOwn, name: "r-own.pdf" },
        { kind: "card", id: own, name: "a-own.pdf" },
        { kind: "card", id: empty, name: "a-empty.pdf" },
        { kind: "card", id: foreign, name: "남의 카드 자료" },
        { kind: "report", id: repOther, name: "남의 팀 보고서 자료" },
        { kind: "prior", id: "rpt25-biz-x", name: "전년" },
      ],
    };
    await db.query("insert into public.card_report_drafts (card_id, year, spec, unknown_numbers, model, source_rev) values ($1, $2, $3::jsonb, $4, 'm', 1)", [bizA, year, JSON.stringify(specA), ["99"]]);
    // bizB는 키 순서를 일부러 바꿔 넣음
    await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, '{\"z\":\"x\",\"rows\":[],\"version\":3}'::jsonb, 'm', 1)", [bizB, year]);
    await db.query("insert into public.card_report_drafts (card_id, year, outline, outline_status) values ($1, $2, '{\"version\":1}'::jsonb, 'draft')", [bizC, year]);

    // 목록: 지정된 부서 담당자·성과관리팀·관리자는 받음(구성안만 있는 bizC는 빠짐), 본문 열 없음
    const listed = await refs("inspector", mg1);
    assert.deepEqual(listed.map((r) => r.biz_card_id).filter((id) => [bizA, bizB, bizC].includes(id)).sort(), [bizA, bizB].sort(), "초안(spec 객체) 있는 주요사업만");
    assert.ok(listed.every((r) => !r.biz_card_id.startsWith("경영관리")), "경영관리 카드는 대상 아님");
    assert.deepEqual(Object.keys(listed[0]).sort(), ["biz_card_id", "chars", "file_count", "group_name", "stamp", "task_no", "team_name", "title", "uid", "unknown_count", "updated_at"]);
    const rowA = listed.find((r) => r.biz_card_id === bizA)!;
    assert.equal(rowA.team_name, "자격기획팀");
    assert.match(rowA.group_name, /^주요사업\d$/);
    assert.equal(rowA.unknown_count, 1);
    assert.equal(rowA.file_count, 2, "그 카드 소속·글 있는 붙임 둘(카드 자료·보고서 자료)");
    // 글자 수: 원장 JSON + 초안 spec + 붙임 글자 수(parsed_chars, 없으면 글 길이) — 목록은 붙임 본문을 읽지 않음
    const base = (await db.query<{ n: number }>("select (length(c.data::text) + length(d.spec::text))::int as n from public.cards c join public.card_report_drafts d on d.card_id = c.id and d.year = $2 where c.id = $1", [bizA, year])).rows[0].n;
    assert.equal(rowA.chars, base + "가 자료 글 123".length + "보고서 자료 글".length, "parsed_chars가 없으면 글 길이");
    await db.query("update public.card_materials set parsed_chars = 5000 where id = $1", [own]);
    assert.equal((await refs("inspector", mg1)).find((r) => r.biz_card_id === bizA)!.chars, base + 5000 + "보고서 자료 글".length, "parsed_chars가 있으면 그 값");
    for (const user of ["pmo", "admin"] as const) assert.equal((await refs(user, mg1)).length, listed.length, `${user}도 같은 목록`);

    // 빈 결과: 같은 팀 미지정 카드, 주요사업만 지정된 담당자, 주요사업 카드 id, 보관한 경영관리 카드
    assert.equal((await refs("inspector", mg2)).length, 0, "같은 팀이어도 지정 안 된 경영관리 카드");
    assert.equal((await refs("license", mg1)).length, 0, "주요사업만 지정된 부서 담당자");
    assert.equal((await refs("license", bizA)).length, 0, "주요사업 카드 id로 부르면 빈 결과");
    assert.equal((await refs("pmo", bizA)).length, 0, "성과관리팀도 주요사업 카드 id로는 빈 결과");
    assert.equal((await texts("license", mg1, [bizA])).length, 0);
    assert.equal((await texts("inspector", mg2, [bizA])).length, 0);

    // 글: 고른 것만, 붙임은 그 주요사업 카드 소속·글 있는 것만(sources 순서), 없는 숫자는 배열
    const got = await texts("inspector", mg1, [bizA, bizC, "없는 카드"]);
    assert.deepEqual(got.map((r) => r.biz_card_id), [bizA], "고른 것 중 초안 있는 것만");
    assert.deepEqual(got[0].files.map((f) => [f.kind, f.id, f.name, f.text]), [
      ["report", repOwn, "r-own.pdf", "보고서 자료 글"],
      ["card", own, "a-own.pdf", "가 자료 글 123"],
    ]);
    assert.deepEqual(got[0].unknown_numbers, ["99"]);
    assert.deepEqual(got[0].spec, specA);
    assert.equal(got[0].stamp, rowA.stamp, "목록과 글의 지문이 같음");
    assert.equal((await texts("inspector", mg1, Array.from({ length: 31 }, () => bizA))).length, 0, "30개를 넘으면 빈 결과");

    // 지문: 키 순서만 다르면 같고 내용이 바뀌면 다름
    const stampB = () => refs("pmo", mg1).then((rs) => rs.find((r) => r.biz_card_id === bizB)!.stamp);
    const b0 = await stampB();
    await db.query("update public.card_report_drafts set spec = '{\"version\":3,\"rows\":[],\"z\":\"x\"}'::jsonb where card_id = $1 and year = $2", [bizB, year]);
    assert.equal(await stampB(), b0, "같은 내용이면 같은 지문");
    await db.query("update public.card_report_drafts set spec = '{\"version\":3,\"rows\":[],\"z\":\"y\"}'::jsonb where card_id = $1 and year = $2", [bizB, year]);
    const b1 = await stampB();
    assert.notEqual(b1, b0, "spec이 바뀌면 다른 지문");

    // 낡음: 경영관리 초안 둘이 bizA(지금 지문)·bizB(옛 지문)를 참고
    const mgSpec = (stampA: string, stampB2: string) =>
      JSON.stringify({ version: 1, blocks: [], sources: [{ kind: "biz", id: bizA, name: "주요사업 참고", stamp: stampA }, { kind: "biz", id: bizB, name: "주요사업 참고", stamp: stampB2 }, { kind: "card", id: own, name: "다른 종류는 안 봄" }] });
    await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1), ($4, $2, $3::jsonb, 'm', 1)", [mg1, year, mgSpec(rowA.stamp, b0), mg2]);
    let s = await stale("inspector", [mg1, mg2, bizA]);
    assert.deepEqual(s.map((r) => [r.card_id, r.biz_card_id]), [[mg1, bizB]], "읽을 수 있는 경영관리 카드에서 바뀐 것만(미지정 mg2·주요사업 id는 빠짐)");
    assert.ok(s[0].updated_at, "지금 초안 갱신 시각");
    assert.equal(s[0].task_no, (await db.query<{ task_no: string }>("select task_no from public.cards where id = $1", [bizB])).rows[0].task_no);
    assert.deepEqual((await stale("pmo", [mg1, mg2])).map((r) => r.card_id), [mg1, mg2], "성과관리팀은 둘 다");
    assert.equal((await stale("license", [mg1, mg2])).length, 0, "주요사업만 지정된 담당자는 빈 결과");
    assert.equal((await stale("pmo", Array.from({ length: 301 }, () => mg1))).length, 0, "300장을 넘으면 빈 결과");

    // bizA 초안이 바뀌면 bizA도, bizB 초안이 지워지면 updated_at null
    await db.query("update public.card_report_drafts set spec = jsonb_set(spec, '{version}', '4') where card_id = $1 and year = $2", [bizA, year]);
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [bizB, year]);
    s = await stale("inspector", [mg1]);
    assert.deepEqual(s.map((r) => r.biz_card_id), [bizA, bizB].sort());
    assert.equal(s.find((r) => r.biz_card_id === bizB)!.updated_at, null, "초안이 없어지면 updated_at null");
    assert.ok(s.find((r) => r.biz_card_id === bizA)!.updated_at);

    // anon은 실행 권한 없음, 내부 함수는 로그인 사용자도 직접 못 부름
    await db.exec("set role anon");
    try {
      await rejects(() => db.query("select 1 from public.mg_biz_refs($1, $2)", [mg1, year]), /permission denied/);
      await rejects(() => db.query("select 1 from public.mg_biz_stale($1, $2)", [[mg1], year]), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
    await rejects(() => as("pmo", () => db.query("select 1 from private.mg_biz_files($1, $2, '[]'::jsonb)", [bizA, year])), /permission denied/);
  } finally {
    await db.query("delete from public.card_report_drafts where year = $1", [year]);
    await db.query("delete from public.report_materials where storage_path like 'mgbiz/%'");
    await db.query("delete from public.card_materials where storage_path like 'mgbiz/%'");
    if (reportIds.length) await db.query("delete from public.reports where id = any($1)", [reportIds]);
    await db.query("delete from public.card_assignees where card_id = any($1)", [[mg1, mg2]]);
    await db.query("delete from public.cards where id = any($1)", [[mg1, mg2]]);
    await db.query("delete from public.eval_units where id = 'MG-95'");
  }
});

// ── 근본책 2·3단계(20261117140000): 남은 표 쓰기 정책 전부에 앱 서버 경유 표지 ─────────────────────────

/** SQL 문자열 리터럴(시험이 만든 고정 값만 넣음) */
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** 쓰기가 막혔는지: 오류로 거절됐거나 0행 */
async function blocked(fn: () => Promise<{ affectedRows?: number }>): Promise<boolean> {
  try {
    return ((await fn()).affectedRows ?? 0) === 0;
  } catch {
    return true;
  }
}

/** 표 이름에 스키마가 없으면 public(저장소 사례는 storage.objects로 줌) */
const qualified = (table: string) => (table.includes(".") ? table : `public.${table}`);

/** 표지 없음·빈 값·틀린 값이면 역할과 무관하게 읽기 결과가 맞는 표지와 같은지 */
async function sameReadsWithoutMark(table: string) {
  for (const user of ["inspector", "license", "pmo", "admin"] as const) {
    const sql = `select 1 from ${qualified(table)}`;
    const want = await as(user, () => count(sql));
    for (const bad of [null, "", "wrong"]) assert.equal(await as(user, () => count(sql), bad), want, `${user} ${table} 읽기는 표지와 무관(${JSON.stringify(bad)})`);
  }
}

/**
 * 표 하나 × 명령: who(맞는 표지면 예전 정책대로 쓸 수 있는 역할)가 표지 없이 넣기·고치기 → RLS 오류, 지우기 → 0행.
 * 다른 역할도 표지 없이는 아무것도 못 바꿈(표 전체 지문이 그대로). 그다음 맞는 표지로 who가 넣기·고치기·지우기를 예전처럼 함.
 * setup·cleanup은 소유자 권한(RLS 밖)으로 돎
 */
interface MarkCase {
  name: string;
  table: string;
  who: keyof typeof users;
  setup?: string;
  insert?: string;
  update?: string;
  del?: string;
  cleanup: string;
}

async function checkMarkCase(k: MarkCase) {
  if (k.setup) await db.exec(k.setup);
  try {
    const fingerprint = async () =>
      (await db.query<{ h: string }>(`select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h from ${qualified(k.table)} t`)).rows[0].h;
    const before = await fingerprint();
    for (const user of ["inspector", "pmo", "admin"] as const) {
      for (const bad of [null, "", "wrong"]) {
        const tag = `${k.name} — ${user} 표지 ${JSON.stringify(bad)}`;
        for (const [op, sql] of [["넣기", k.insert], ["고치기", k.update]] as const) {
          if (!sql) continue;
          if (user === k.who) await rejects(() => as(user, () => db.query(sql), bad), /row-level security/);
          else assert.ok(await blocked(() => as(user, () => db.query(sql), bad)), `${tag} ${op}`);
        }
        if (k.del) assert.equal((await as(user, () => db.query(k.del!), bad)).affectedRows ?? 0, 0, `${tag} 지우기`);
      }
    }
    assert.equal(await fingerprint(), before, `${k.name}: 표지 없는 쓰기는 아무것도 바꾸지 못함`);
    // 맞는 표지면 예전과 같음
    if (k.insert) await as(k.who, () => db.query(k.insert!));
    if (k.update) assert.ok(((await as(k.who, () => db.query(k.update!))).affectedRows ?? 0) > 0, `${k.name}: 맞는 표지로 고치기`);
    if (k.del) assert.ok(((await as(k.who, () => db.query(k.del!))).affectedRows ?? 0) > 0, `${k.name}: 맞는 표지로 지우기`);
  } finally {
    await db.exec(k.cleanup);
  }
}

test("앱 서버 경유 표지 — 남은 표 전부(20261117140000): 표지 없음·빈 값·틀린 값이면 부서·성과관리팀·관리자 모두 넣기·고치기·지우기가 막히고 읽기는 그대로, 맞는 표지면 예전과 같음(FOR ALL을 나눈 표 포함)", { skip: NO_SEED_CARDS || NO_TABLE_MARKER }, async () => {
  const own = (await db.query<{ eval_unit_id: string; team_id: number }>(
    "select c.eval_unit_id, c.team_id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 and c.status = 'active' limit 1",
    [users.inspector],
  )).rows[0];
  const unit = lit(own.eval_unit_id);
  const team = own.team_id;
  // 고정 카드: F·F4(검사기획팀 담당자 지정 — 부서가 쓰는 표), F2·F3(같은 팀, 지정 안 함 — 담당 지정·목록표)
  const [F, F2, F3, F4, G, H] = ["표지시험/F", "표지시험/F2", "표지시험/F3", "표지시험/F4", "표지시험/G", "표지시험/H"].map(lit);
  const newCard = (id: string, no: string, status = "active") => `insert into public.cards (id, eval_unit_id, task_no, title, edition, data, team_id, status) values (${id}, ${unit}, '${no}', '표지 시험', 'e', '{}', ${team}, '${status}')`;
  const insp = lit(users.inspector);
  const pmo = lit(users.pmo);
  await db.exec(`
    ${newCard(F, "표지-F")}; ${newCard(F2, "표지-F2")}; ${newCard(F3, "표지-F3")}; ${newCard(F4, "표지-F4")};
    insert into public.card_assignees (card_id, user_id) values (${F}, ${insp}), (${F4}, ${insp});
    insert into public.reports (eval_unit_id, year, team_id, status) values (${unit}, 2050, ${team}, 'preparing');
    insert into public.knowledge_documents (doc_id, title, file_name) values ('표지시험-base', '표지 시험', 'x.pdf');
    insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text)
      select '표지시험-k' || n, '표지시험-base', n, 'section', '주요사업', '조각', '', '[]', '글', '글' from generate_series(1, 3) n;
  `);
  const R = (await db.query<{ id: number }>("select id from public.reports where eval_unit_id = $1 and year = 2050 and team_id = $2", [own.eval_unit_id, team])).rows[0].id;
  const reportMaterial = (path: string) => `(select id from public.report_materials where storage_path = '${path}')`;
  const cases: MarkCase[] = [
    // ① 부서도 쓰는 표
    {
      name: "카드 원장(성과관리팀 — FOR ALL을 나눔)", table: "cards", who: "pmo",
      setup: newCard(G, "표지-G"), insert: newCard(H, "표지-H"),
      update: `update public.cards set title = title where id in (${G}, ${H})`,
      cleanup: `delete from public.cards where id in (${G}, ${H})`,
    },
    {
      // 지우기는 관리자의 보관 카드만(20261122120000)
      name: "카드 원장(관리자 — 보관 카드 영구 삭제)", table: "cards", who: "admin",
      setup: newCard(G, "표지-G", "retired"), del: `delete from public.cards where id = ${G}`,
      cleanup: `delete from public.cards where id = ${G}`,
    },
    { name: "카드 원장(부서 내용 고치기)", table: "cards", who: "inspector", update: `update public.cards set updated_by = auth.uid() where id = ${F}`, cleanup: `update public.cards set updated_by = null where id = ${F}` },
    {
      // 카드마다 열린 작성본은 하나(card_versions_one_open_idx) — 넣기는 다른 담당 카드 F4에
      name: "작성본", table: "card_versions", who: "inspector",
      setup: `insert into public.card_versions (card_id, period, version, status, data) values (${F}, '2050-01', 1, 'draft', '{}')`,
      insert: `insert into public.card_versions (card_id, period, version, status, data) values (${F4}, '2050-01', 1, 'draft', '{}')`,
      update: `update public.card_versions set note = note where card_id in (${F}, ${F4})`, del: `delete from public.card_versions where card_id in (${F}, ${F4}) and status = 'draft'`,
      cleanup: `delete from public.card_versions where card_id in (${F}, ${F4})`,
    },
    {
      name: "보고서(성과관리팀)", table: "reports", who: "pmo",
      setup: `insert into public.reports (eval_unit_id, year, team_id) values (${unit}, 2052, ${team})`,
      insert: `insert into public.reports (eval_unit_id, year, team_id) values (${unit}, 2053, ${team})`,
      update: `update public.reports set inputs = inputs where eval_unit_id = ${unit} and team_id = ${team} and year in (2052, 2053)`,
      del: `delete from public.reports where eval_unit_id = ${unit} and team_id = ${team} and year in (2052, 2053)`,
      cleanup: `delete from public.reports where eval_unit_id = ${unit} and team_id = ${team} and year in (2052, 2053)`,
    },
    { name: "보고서(부서 고치기)", table: "reports", who: "inspector", update: `update public.reports set inputs = inputs where id = ${R}`, cleanup: "" },
    { name: "편집 기록(부서 넣기)", table: "card_edits", who: "inspector", insert: `insert into public.card_edits (card_id, edited_by, before, after) values (${F}, auth.uid(), '{}', '{}')`, cleanup: `delete from public.card_edits where card_id = ${F}` },
    {
      name: "편집 기록(성과관리팀 넣기·이어 쓰기)", table: "card_edits", who: "pmo",
      setup: `insert into public.card_edits (card_id, edited_by, before, after) values (${F}, ${pmo}, '{}', '{}')`,
      insert: `insert into public.card_edits (card_id, edited_by, before, after) values (${F}, auth.uid(), '{}', '{}')`,
      update: `update public.card_edits set summary = summary where card_id = ${F} and edited_by = auth.uid()`,
      cleanup: `delete from public.card_edits where card_id = ${F}`,
    },
    {
      name: "현행화 묶음(부서 작성본용)", table: "card_imports", who: "inspector",
      setup: `insert into public.card_imports (scope, target_card_id, created_by) values ('draft', ${F}, ${insp})`,
      insert: `insert into public.card_imports (scope, target_card_id, created_by) values ('draft', ${F}, auth.uid())`,
      update: `update public.card_imports set status = status where target_card_id = ${F} and created_by = auth.uid()`,
      cleanup: `delete from public.card_imports where target_card_id = ${F}`,
    },
    {
      name: "현행화 묶음(성과관리팀 원장)", table: "card_imports", who: "pmo",
      setup: `insert into public.card_imports (scope, created_by, files) values ('ledger', ${pmo}, '["표지 시험 묶음"]')`,
      insert: `insert into public.card_imports (scope, created_by, files) values ('ledger', auth.uid(), '["표지 시험 묶음"]')`,
      update: `update public.card_imports set status = status where files = '["표지 시험 묶음"]'`, del: `delete from public.card_imports where files = '["표지 시험 묶음"]'`,
      cleanup: `delete from public.card_imports where files = '["표지 시험 묶음"]'`,
    },
    {
      name: "현행화 항목(FOR ALL을 나눔)", table: "card_import_items", who: "pmo",
      setup: `insert into public.card_imports (scope, created_by, files) values ('ledger', ${pmo}, '["표지 시험 항목"]');
        insert into public.card_import_items (import_id, file_n, seq, parsed, match) select id, 1, 1, '{}', 'none' from public.card_imports where files = '["표지 시험 항목"]'`,
      insert: `insert into public.card_import_items (import_id, file_n, seq, parsed, match) select id, 1, 2, '{}', 'none' from public.card_imports where files = '["표지 시험 항목"]'`,
      update: `update public.card_import_items set match_reason = match_reason where import_id = (select id from public.card_imports where files = '["표지 시험 항목"]')`,
      del: `delete from public.card_import_items where import_id = (select id from public.card_imports where files = '["표지 시험 항목"]')`,
      cleanup: `delete from public.card_imports where files = '["표지 시험 항목"]'`,
    },
    {
      name: "카드 전용 자료", table: "card_materials", who: "inspector",
      setup: `insert into public.card_materials (card_id, storage_path, file_name, uploaded_by) values (${F}, 'pyoji/a.txt', 'a.txt', ${insp})`,
      insert: `insert into public.card_materials (card_id, storage_path, file_name, uploaded_by) values (${F}, 'pyoji/b.txt', 'b.txt', auth.uid())`,
      update: `update public.card_materials set parse_error = parse_error where card_id = ${F}`, // 읽은 글 칸만(20261117170000)
      del: `delete from public.card_materials where card_id = ${F}`, cleanup: `delete from public.card_materials where card_id = ${F}`,
    },
    {
      name: "보고서 추가자료", table: "report_materials", who: "inspector",
      setup: `insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values (${R}, 'pyoji-r/a.pdf', 'a.pdf', ${insp})`,
      insert: `insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values (${R}, 'pyoji-r/b.pdf', 'b.pdf', auth.uid())`,
      update: `update public.report_materials set parse_error = parse_error where storage_path like 'pyoji-r/%'`, // 읽은 글 칸만(20261117170000)
      del: `delete from public.report_materials where storage_path like 'pyoji-r/%'`, cleanup: `delete from public.report_materials where storage_path like 'pyoji-r/%'`,
    },
    {
      name: "보고서 검토 코멘트", table: "report_comments", who: "inspector",
      setup: `insert into public.report_comments (report_id, kind, body, author_id) values (${R}, '질문', '표지 시험', ${insp})`,
      insert: `insert into public.report_comments (report_id, kind, body, author_id) values (${R}, '질문', '표지 시험 2', auth.uid())`,
      update: `update public.report_comments set status = status where report_id = ${R}`, del: `delete from public.report_comments where report_id = ${R}`,
      cleanup: `delete from public.report_comments where report_id = ${R}`,
    },
    {
      name: "추가자료 ↔ 과제 연결", table: "report_material_cards", who: "inspector",
      setup: `insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values (${R}, 'pyoji-m/a.pdf', 'a.pdf', ${insp}), (${R}, 'pyoji-m/b.pdf', 'b.pdf', ${insp});
        insert into public.report_material_cards (material_id, card_id, method) values (${reportMaterial("pyoji-m/a.pdf")}, ${F}, 'human')`,
      insert: `insert into public.report_material_cards (material_id, card_id, method) values (${reportMaterial("pyoji-m/b.pdf")}, ${F}, 'human')`,
      update: `update public.report_material_cards set basis = basis where card_id = ${F}`, del: `delete from public.report_material_cards where card_id = ${F}`,
      cleanup: `delete from public.report_materials where storage_path like 'pyoji-m/%'`,
    },
    {
      name: "AI 답 보관", table: "ai_results", who: "inspector",
      setup: `insert into public.ai_requests (user_id, card_id, feature, status, job) values (${insp}, ${F}, 'card_chat', 'ok', 'chat'), (${insp}, ${F}, 'card_chat', 'ok', 'chat');
        insert into public.ai_results (request_id, user_id, card_id, feature, result) select min(id), ${insp}, ${F}, 'card_chat', '{}' from public.ai_requests where card_id = ${F}`,
      insert: `insert into public.ai_results (request_id, user_id, card_id, feature, result) select max(id), auth.uid(), ${F}, 'card_chat', '{}' from public.ai_requests where card_id = ${F}`,
      del: `delete from public.ai_results where card_id = ${F}`,
      cleanup: `delete from public.ai_requests where card_id = ${F}`,
    },
    { name: "매칭 작업 요청", table: "prep_jobs", who: "inspector", insert: `insert into public.prep_jobs (kind, target, requested_by) values ('match_knowledge', ${F}, auth.uid())`, cleanup: `delete from public.prep_jobs where target = ${F}` },
    { name: "프로필(본인)", table: "profiles", who: "inspector", update: "update public.profiles set display_name = display_name where id = auth.uid()", cleanup: "" },
    // ② 점검표
    {
      name: "점검표(성과관리팀)", table: "inspections", who: "pmo",
      setup: `insert into public.inspections (card_id, period, status) values (${F}, '2050-01', 'draft')`,
      insert: `insert into public.inspections (card_id, period, status) values (${F}, '2050-02', 'draft')`,
      update: `update public.inspections set model = model where card_id = ${F}`, del: `delete from public.inspections where card_id = ${F} and status = 'draft'`,
      cleanup: `delete from public.inspections where card_id = ${F}`,
    },
    {
      name: "점검표(부서 확인)", table: "inspections", who: "inspector",
      setup: `insert into public.inspections (card_id, period, status) values (${F}, '2050-03', 'sent')`,
      update: `update public.inspections set status = 'acknowledged' where card_id = ${F} and period = '2050-03'`,
      cleanup: `delete from public.inspections where card_id = ${F}`,
    },
    // ③·④ FOR ALL을 나눈 성과관리팀·관리자 표
    {
      name: "과제 담당자", table: "card_assignees", who: "pmo",
      setup: `insert into public.card_assignees (card_id, user_id) values (${F3}, ${insp})`,
      insert: `insert into public.card_assignees (card_id, user_id) values (${F2}, ${insp})`,
      del: `delete from public.card_assignees where card_id in (${F2}, ${F3})`, cleanup: `delete from public.card_assignees where card_id in (${F2}, ${F3})`,
    },
    {
      name: "과제 대응표", table: "card_knowledge_scope", who: "pmo",
      setup: `insert into public.card_knowledge_scope (card_id, chunk_key, method) values (${F}, '표지시험-k1', 'human')`,
      insert: `insert into public.card_knowledge_scope (card_id, chunk_key, method) values (${F}, '표지시험-k2', 'human')`,
      update: `update public.card_knowledge_scope set basis = basis where card_id = ${F}`, del: `delete from public.card_knowledge_scope where card_id = ${F}`,
      cleanup: `delete from public.card_knowledge_scope where card_id = ${F}`,
    },
    {
      name: "평가단위", table: "eval_units", who: "pmo",
      setup: "insert into public.eval_units (id, track, name, sort) values ('MG-93', '경영관리', '시험 지표 93', 93)",
      insert: "insert into public.eval_units (id, track, name, sort) values ('MG-94', '경영관리', '시험 지표 94', 94)",
      update: "update public.eval_units set name = name where id in ('MG-93', 'MG-94')", del: "delete from public.eval_units where id in ('MG-93', 'MG-94')",
      cleanup: "delete from public.eval_units where id in ('MG-93', 'MG-94')",
    },
    {
      name: "공통 지식 문서(관리자)", table: "knowledge_documents", who: "admin",
      setup: "insert into public.knowledge_documents (doc_id, title, file_name) values ('표지시험-d2', '표지 시험', 'x.pdf')",
      insert: "insert into public.knowledge_documents (doc_id, title, file_name) values ('표지시험-d3', '표지 시험', 'x.pdf')",
      update: "update public.knowledge_documents set title = title where doc_id in ('표지시험-d2', '표지시험-d3')",
      del: "delete from public.knowledge_documents where doc_id in ('표지시험-d2', '표지시험-d3')",
      cleanup: "delete from public.knowledge_documents where doc_id in ('표지시험-d2', '표지시험-d3')",
    },
    {
      name: "공통 지식 조각(관리자)", table: "knowledge_chunks", who: "admin",
      insert: "insert into public.knowledge_chunks (chunk_key, doc_id, seq, unit_type, track, title, context_prefix, blocks, text, search_text) values ('표지시험-k9', '표지시험-base', 9, 'section', '주요사업', '조각', '', '[]', '글', '글')",
      update: "update public.knowledge_chunks set title = title where chunk_key in ('표지시험-k3', '표지시험-k9')",
      del: "delete from public.knowledge_chunks where chunk_key in ('표지시험-k3', '표지시험-k9')",
      cleanup: "delete from public.knowledge_chunks where chunk_key = '표지시험-k9'",
    },
    {
      name: "보고서 목차", table: "report_outline", who: "pmo",
      setup: `insert into public.report_outline (card_id, year, eval_unit_id, section) values (${F}, 2050, ${unit}, '표지')`,
      insert: `insert into public.report_outline (card_id, year, eval_unit_id, section) values (${F}, 2051, ${unit}, '표지')`,
      update: `update public.report_outline set section = section where card_id = ${F}`, del: `delete from public.report_outline where card_id = ${F}`,
      cleanup: `delete from public.report_outline where card_id = ${F}`,
    },
    {
      name: "과제 기준 목록표", table: "task_map", who: "pmo",
      setup: `insert into public.task_map (card_id) values (${F2})`, insert: `insert into public.task_map (card_id) values (${F3})`,
      update: `update public.task_map set note = note where card_id in (${F2}, ${F3})`, del: `delete from public.task_map where card_id in (${F2}, ${F3})`,
      cleanup: `delete from public.task_map where card_id in (${F2}, ${F3})`,
    },
  ];
  try {
    for (const k of cases) {
      await checkMarkCase(k);
      await sameReadsWithoutMark(k.table);
    }
    // 쓰기 권한이 아예 없는 표(위생 20261117110000) — 정책은 나눴고 쓰기는 표지와 무관하게 예전처럼 권한 오류, 읽기는 그대로
    for (const t of ["teams", "knowledge_card_links", "card_knowledge_select"]) {
      for (const mark of [TEST_WRITE_KEY, null]) await rejects(() => as("admin", () => db.query(`delete from public.${t}`), mark), /permission denied/);
      await sameReadsWithoutMark(t);
    }
  } finally {
    await db.exec(`
      delete from public.reports where eval_unit_id = ${unit} and team_id = ${team} and year >= 2050;
      delete from public.prep_jobs where target in (${F}, ${F2}, ${F3}, ${F4});
      delete from public.ai_requests where card_id in (${F}, ${F2}, ${F3}, ${F4});
      delete from public.cards where id in (${F}, ${F2}, ${F3}, ${F4}, ${G}, ${H});
      delete from public.knowledge_documents where doc_id like '표지시험-%';
      delete from public.eval_units where id in ('MG-93', 'MG-94');
    `);
  }
});

test("앱 서버 경유 표지 — invoker 트리거가 다른 표에 쓰는 흐름(20261117140000): 맞는 표지로 첫 과제별 초안을 넣으면 같은 요청 안의 보고서 상태 전환(reports_update)도 통과, 표지 없으면 둘 다 안 바뀜", { skip: NO_SEED_CARDS || NO_TABLE_MARKER }, async () => {
  const own = (await db.query<{ id: string; eval_unit_id: string; team_id: number }>(
    "select c.id, c.eval_unit_id, c.team_id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 and c.status = 'active' limit 1",
    [users.inspector],
  )).rows[0];
  const year = 2054;
  await db.query("insert into public.reports (eval_unit_id, year, team_id, status) values ($1, $2, $3, 'preparing')", [own.eval_unit_id, year, own.team_id]);
  const status = async () => (await db.query<{ status: string }>("select status from public.reports where eval_unit_id = $1 and year = $2 and team_id = $3", [own.eval_unit_id, year, own.team_id])).rows[0].status;
  const insertDraft = () => db.query("insert into public.card_report_drafts (card_id, year, spec) values ($1, $2, '{}')", [own.id, year]);
  try {
    for (const bad of [null, "wrong"]) {
      await rejects(() => as("inspector", insertDraft, bad), /row-level security/);
      assert.equal(await status(), "preparing", `표지 ${JSON.stringify(bad)}: 보고서 상태 그대로`);
    }
    await as("inspector", insertDraft);
    assert.equal(await status(), "drafting", "트리거(invoker)가 같은 요청의 표지로 reports_update를 통과");
  } finally {
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year]);
    await db.query("delete from public.reports where eval_unit_id = $1 and year = $2 and team_id = $3", [own.eval_unit_id, year, own.team_id]);
  }
});

// ── 저장소 쓰기 정책 표지(20261118100000): Storage 서버가 요청 머리글을 request.headers로 넘기므로 표와 같은 표지 ─────────────────────────

test("앱 서버 경유 표지 — 저장소 객체(20261118100000): 표지 없음·빈 값·틀린 값이면 카드 전용 자료·카드 그림(부서 현행화 그림·성과관리팀)·현행화 원본·보고서 추가자료·공통 지식 파일의 넣기·지우기가 부서·성과관리팀·관리자 모두 막히고 읽기는 그대로, 맞는 표지면 예전과 같음", { skip: NO_SEED_CARDS || NO_STORAGE_MARKER }, async () => {
  const own = (await db.query<{ id: string; uid: string; eval_unit_id: string; team_id: number }>(
    "select c.id, c.uid, c.eval_unit_id, c.team_id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 and c.status = 'active' order by c.id limit 1",
    [users.inspector],
  )).rows[0];
  const draft = (await db.query<{ id: number }>("insert into public.card_imports (scope, target_card_id, created_by) values ('draft', $1, $2) returning id", [own.id, users.inspector])).rows[0].id;
  const ledger = (await db.query<{ id: number }>("insert into public.card_imports (scope, created_by) values ('ledger', $1) returning id", [users.pmo])).rows[0].id;
  const R = (await db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, status) values ($1, 2061, $2, 'preparing') returning id", [own.eval_unit_id, own.team_id])).rows[0].id;
  const put = (bucket: string, ...names: string[]) => `insert into storage.objects (bucket_id, name) values ${names.map((n) => `(${lit(bucket)}, ${lit(n)})`).join(", ")}`;
  const drop = (bucket: string, ...names: string[]) => `delete from storage.objects where bucket_id = ${lit(bucket)} and name in (${names.map(lit).join(", ")})`;
  const T = "storage.objects";
  const u = own.uid;
  const cases: MarkCase[] = [
    { name: "카드 전용 자료(부서)", table: T, who: "inspector", setup: put("card-materials", `${u}/mark-a.pdf`), insert: put("card-materials", `${u}/mark-b.pdf`), del: drop("card-materials", `${u}/mark-a.pdf`, `${u}/mark-b.pdf`), cleanup: drop("card-materials", `${u}/mark-a.pdf`, `${u}/mark-b.pdf`) },
    { name: "카드 그림 — 부서 현행화 그림(imp… 넣기만)", table: T, who: "inspector", insert: put("card-originals", `${u}/imp${draft}-mark.png`), cleanup: drop("card-originals", `${u}/imp${draft}-mark.png`) },
    { name: "카드 그림(성과관리팀 FOR ALL)", table: T, who: "pmo", setup: put("card-originals", `${u}/mark-c.png`), insert: put("card-originals", `${u}/mark-d.png`), del: drop("card-originals", `${u}/mark-c.png`, `${u}/mark-d.png`), cleanup: drop("card-originals", `${u}/mark-c.png`, `${u}/mark-d.png`) },
    { name: "현행화 원본(부서 작성본 묶음 넣기)", table: T, who: "inspector", insert: put("card-imports", `${draft}/9.hwpx`), cleanup: drop("card-imports", `${draft}/9.hwpx`) },
    { name: "현행화 원본(성과관리팀 넣기·지우기)", table: T, who: "pmo", setup: put("card-imports", `${ledger}/1.hwpx`), insert: put("card-imports", `${ledger}/2.hwpx`), del: drop("card-imports", `${ledger}/1.hwpx`, `${ledger}/2.hwpx`), cleanup: drop("card-imports", `${ledger}/1.hwpx`, `${ledger}/2.hwpx`) },
    { name: "보고서 추가자료(부서)", table: T, who: "inspector", setup: put("report-materials", `${R}/mark-a.pdf`), insert: put("report-materials", `${R}/mark-b.pdf`), del: drop("report-materials", `${R}/mark-a.pdf`, `${R}/mark-b.pdf`), cleanup: drop("report-materials", `${R}/mark-a.pdf`, `${R}/mark-b.pdf`) },
    { name: "공통 지식 파일(관리자 FOR ALL)", table: T, who: "admin", setup: put("knowledge", "mark-doc/a.pdf"), insert: put("knowledge", "mark-doc/b.pdf"), del: drop("knowledge", "mark-doc/a.pdf", "mark-doc/b.pdf"), cleanup: drop("knowledge", "mark-doc/a.pdf", "mark-doc/b.pdf") },
  ];
  // 읽기 확인용 객체(버킷마다 하나 — 부서 담당자도 다섯 다 읽을 수 있는 자리)
  const readable = [
    ["card-materials", `${u}/mark-read.pdf`],
    ["card-originals", `${u}/mark-read.png`],
    ["card-imports", `${draft}/8.hwpx`],
    ["report-materials", `${R}/mark-read.pdf`],
    ["knowledge", "mark-doc/read.pdf"],
  ] as const;
  try {
    for (const k of cases) await checkMarkCase(k);
    for (const [b, n] of readable) await db.exec(put(b, n));
    const mine = `select 1 from storage.objects where name like '%mark-read%' or name = ${lit(`${draft}/8.hwpx`)} or name = 'mark-doc/read.pdf'`;
    for (const user of ["inspector", "pmo", "admin"] as const) {
      for (const bad of [null, "", "wrong"]) assert.equal(await as(user, () => count(mine), bad), 5, `${user} 읽기(표지 ${JSON.stringify(bad)}) — 다섯 버킷 다`);
    }
    for (const bad of [TEST_WRITE_KEY, null]) assert.equal(await as("license", () => count(mine), bad), 1, "다른 팀 담당자는 표지와 무관하게 공통 지식 파일만 읽음");
    await sameReadsWithoutMark(T);
  } finally {
    for (const [b, n] of readable) await db.exec(drop(b, n));
    await db.query("delete from public.reports where id = $1", [R]);
    await db.query("delete from public.card_imports where id = any($1)", [[draft, ledger]]);
  }
});

// ── 평가구분(기관장평가·동반성장) — M1 20261123100000 · M2 20261123110000 ────────────────────────
// 기존 정책·함수 무변경(계획 §5): 정적 시험(글)과 PGlite 대조 시험은 「M1부터 이름이 <14자리>_eval_로 시작하는 파일」에 걸림 —
// 회차 2의 M3~M5(…_eval_unit_drafts·…_eval_card_ledgers·…_eval_materials)도 그대로 들어옴. 카드 원본 없이 늘 돎.

const EVAL_M1 = "20261123100000_eval_kinds_managers.sql";
const EVAL_M2 = "20261123110000_eval_settings.sql";
/** 장애 후속: eval_unit_cards 과제 외래키 → 트리거(2026-11-23) */
const EVAL_CARD_REF = "20261123150000_eval_unit_cards_card_ref.sql";
/** 평가구분 마이그레이션: M1부터 이름이 「<14자리>_eval_」인 파일(정렬) */
const evalMigrationFiles = () => readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && f >= EVAL_M1 && /^\d{14}_eval_/.test(f)).sort();
/** 주석을 지우고 공백을 하나로, 소문자로(글 검사용) */
const sqlText = (src: string) => src.replace(/--[^\n]*/g, " ").replace(/\s+/g, " ").toLowerCase();

test("평가구분 마이그레이션(정적 — 계획 §5): 기존 이름을 바꾸는 문장이 없다 — create or replace·alter policy/function/trigger·drop·스키마 전체 grant/revoke·기본 권한·RLS 끄기·이름 바꾸기 없음, 기존 표 alter는 eval_units check 둘뿐(eval_units_track_check 다시 만들기·eval_units_eval_kind_id 더하기)", () => {
  const files = evalMigrationFiles();
  assert.ok(files.includes(EVAL_M1) && files.includes(EVAL_M2), `평가구분 마이그레이션 목록: ${files.join(", ")}`);
  const FORBIDDEN: Array<[string, RegExp]> = [
    ["create or replace", /\bcreate or replace\b/g],
    ["alter 정책·함수·트리거 등", /\balter (policy|function|procedure|routine|trigger|view|type|schema|index|sequence|domain)\b/g],
    ["drop", /\bdrop (policy|trigger|function|procedure|routine|table|view|index|type|schema|constraint|column|owned|role|extension|sequence|domain|rule)\b/g],
    ["스키마 전체 grant·revoke", /\b(grant|revoke) [^;]*\bon all (tables|functions|sequences|routines|procedures) in schema\b/g],
    ["기본 권한 바꾸기", /\balter default privileges\b/g],
    ["RLS 끄기", /\b(disable|no force) row level security\b/g],
    ["이름·소유자 바꾸기", /\b(rename (to|column|constraint)|owner to)\b/g],
  ];
  // 허용: M1의 eval_units_track_check 다시 만들기(한 문장 안의 drop + add, 값을 넓히기만) 한 번
  const ALLOWED = "alter table public.eval_units drop constraint eval_units_track_check, add constraint eval_units_track_check check (track in ('주요사업', '경영관리', '가점', '기관장평가', '동반성장'))";
  // 허용: 장애 후속(20261123150000)의 M2 자기 표 외래키 지우기 한 번 — 기존 이름이 아니라 M2가 만든 이름(PGlite 대조 시험이 따로 확인)
  const ALLOWED_FK = "alter table public.eval_unit_cards drop constraint if exists eval_unit_cards_card_id_fkey;";
  const found: string[] = [];
  const created = new Set<string>();
  for (const f of files) {
    let sql = sqlText(readFileSync(join(MIGRATIONS, f), "utf8"));
    for (const m of sql.matchAll(/\bcreate table (?:if not exists )?((?:public|private)\.\w+)/g)) created.add(m[1]);
    if (f === EVAL_M1) {
      assert.equal(sql.split(ALLOWED).length - 1, 1, "M1의 track check 다시 만들기는 한 번");
      sql = sql.replace(ALLOWED, " ");
    }
    if (f === EVAL_CARD_REF) {
      assert.equal(sql.split(ALLOWED_FK).length - 1, 1, "과제 외래키 지우기는 한 번");
      sql = sql.replace(ALLOWED_FK, " ");
    }
    for (const [what, re] of FORBIDDEN) for (const m of sql.matchAll(re)) found.push(`${f}: ${what} — ${sql.slice(m.index, m.index + 90)}`);
    for (const m of sql.matchAll(/\balter table (?:only )?(?:if exists )?([\w.]+) ([^;]*)/g)) {
      const [, t, rest] = m;
      if (created.has(t)) continue;
      if (t === "public.eval_units" && /^add constraint eval_units_eval_kind_id check\b/.test(rest)) continue;
      found.push(`${f}: 기존 표 alter — ${t} ${rest.slice(0, 70)}`);
    }
  }
  assert.deepEqual(found, []);
  // 글 검사 도우미가 실제로 잡는지(빈 시험이 되지 않게)
  assert.equal([...sqlText("-- drop policy x\nCREATE OR REPLACE FUNCTION private.x()").matchAll(FORBIDDEN[0][1])].length, 1);
  assert.equal([...sqlText("-- drop policy x\nselect 1").matchAll(FORBIDDEN[2][1])].length, 0, "주석 안의 drop은 셈하지 않음");
});

/** 이름 → 정의 한 줄: 정책·함수(정의·권한)·트리거·제약·열(형식·null·기본값·열 권한)·표(권한·RLS)·스키마 권한·기본 권한·버킷 */
async function schemaSnapshot(pg: PGlite): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const NS = "('public', 'private', 'storage', 'auth')";
  const queries = [
    "select 'policy ' || schemaname || '.' || tablename || '.' || policyname as k, concat_ws(' | ', permissive, roles::text, cmd, qual, with_check) as v from pg_policies",
    `select 'function ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as k, concat_ws(' | ', pg_get_functiondef(p.oid), p.proacl::text) as v
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ${NS} and p.prokind in ('f', 'p')`,
    `select 'trigger ' || n.nspname || '.' || c.relname || '.' || t.tgname as k, pg_get_triggerdef(t.oid) || ' | ' || t.tgenabled::text as v
       from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal`,
    `select 'constraint ' || n.nspname || '.' || c.relname || '.' || k.conname as k, pg_get_constraintdef(k.oid) as v
       from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ${NS}`,
    `select 'column ' || n.nspname || '.' || c.relname || '.' || a.attname as k, concat_ws(' | ', format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid), a.attacl::text) as v
       from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
       left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where n.nspname in ${NS} and c.relkind in ('r', 'p', 'v', 'm') and a.attnum > 0 and not a.attisdropped`,
    `select 'relation ' || n.nspname || '.' || c.relname as k, concat_ws(' | ', c.relkind, c.relacl::text, c.relrowsecurity, c.relforcerowsecurity) as v
       from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ${NS} and c.relkind in ('r', 'p', 'v', 'm', 'S')`,
    `select 'schema ' || nspname as k, coalesce(nspacl::text, '') as v from pg_namespace where nspname in ${NS}`,
    "select 'default_acl ' || defaclrole::regrole::text || '.' || defaclnamespace::text || '.' || defaclobjtype::text as k, defaclacl::text as v from pg_default_acl",
    "select 'bucket ' || id as k, concat_ws(' | ', name, public, file_size_limit) as v from storage.buckets",
  ];
  for (const sql of queries) for (const r of (await pg.query<{ k: string; v: string }>(sql)).rows) out.set(r.k, r.v);
  return out;
}

test("평가구분 마이그레이션(PGlite 대조 — 계획 §5): M1 앞까지 올린 DB의 정책·함수(정의·실행 권한)·트리거·제약·열·표 권한·버킷이 평가구분 마이그레이션을 올린 뒤에도 기존 이름은 한 글자도 같다 — 바뀐 것은 eval_units_track_check 하나(값 넓히기), 새로 생긴 것은 모두 평가구분 이름", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(SUPABASE_STUB);
    const all = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && !SKIP.some((s) => s.test(f))).sort();
    for (const f of all.filter((f) => f < EVAL_M1)) await pg.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
    const before = await schemaSnapshot(pg);
    for (const f of evalMigrationFiles()) await pg.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
    const after = await schemaSnapshot(pg);
    assert.ok(before.size > 1000, `대조할 이름이 충분히 많음(${before.size})`);
    const changed = [...before].filter(([k, v]) => after.get(k) !== v).map(([k]) => k);
    assert.deepEqual(changed, ["constraint public.eval_units.eval_units_track_check"]);
    assert.equal(
      after.get("constraint public.eval_units.eval_units_track_check"),
      "CHECK ((track = ANY (ARRAY['주요사업'::text, '경영관리'::text, '가점'::text, '기관장평가'::text, '동반성장'::text])))",
    );
    const added = [...after.keys()].filter((k) => !before.has(k));
    assert.ok(added.length > 0);
    assert.deepEqual(added.filter((k) => !/eval/.test(k)), [], "새 이름은 모두 평가구분 것(eval)");
    // 같은 질의를 운영 db:push 앞뒤에 돌려 대조할 수 있도록 기존 정책 수가 그대로인지도
    assert.equal([...after.keys()].filter((k) => k.startsWith("policy ") && before.has(k)).length, [...before.keys()].filter((k) => k.startsWith("policy ")).length);
  } finally {
    await pg.close();
  }
});

// PostgREST는 한 표가 두 표를 가리키는 외래키를 둘 다 갖고 그 외래키 열이 그 표의 기본 키(또는 unique)에 함께 들면 두 표 사이 다대다 관계로 봅니다.
// cards ↔ eval_units에 그런 표가 생기면 기존 cards → eval_units 묶어 읽기(eval_units(…)·unit:eval_units!inner(…))가 관계가 둘이라 모호해져
// 기존 화면(/my·/cards·/dashboard·/inspections·/links)이 깨집니다(2026-11-23 장애 — eval_unit_cards, 20261123150000에서 과제 외래키를 트리거로 바꿈).
// 지금 저장소에는 평가구분 표 밖에 그런 표가 없어 모든 공개 표를 봅니다. 카드 원본 없이 늘 돎.
const CARDS_EVAL_UNITS_M2M = `
  with fk as (
    select k.conrelid as rel, k.confrelid as target, k.conkey as cols from pg_constraint k
     where k.contype = 'f' and k.confrelid in ('public.cards'::regclass, 'public.eval_units'::regclass)
  )
  select distinct a.rel::regclass::text as t
    from fk a join fk b on b.rel = a.rel and a.target = 'public.cards'::regclass and b.target = 'public.eval_units'::regclass
    join pg_index i on i.indrelid = a.rel and i.indisunique
   where a.cols <@ i.indkey::int2[] and b.cols <@ i.indkey::int2[]
   order by 1`;

test("평가구분 마이그레이션(PGlite — PostgREST 다대다 방지): cards와 eval_units를 둘 다 가리키는 외래키를 갖고 그 두 열이 기본 키·unique에 함께 든 표가 없다 — 있으면 PostgREST 묶어 읽기가 모호해져 기존 화면이 깨짐(2026-11-23 장애)", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(SUPABASE_STUB);
    const all = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && !SKIP.some((s) => s.test(f))).sort();
    assert.ok(evalMigrationFiles().every((f) => all.includes(f)), "평가구분 마이그레이션 전부를 올림");
    for (const f of all) await pg.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
    assert.deepEqual((await pg.query<{ t: string }>(CARDS_EVAL_UNITS_M2M)).rows.map((r) => r.t), []);
    // 질의가 실제로 잡는지(빈 시험이 되지 않게): 장애 때 eval_unit_cards와 같은 꼴의 표는 잡고, 외래키 하나만 키에 든 표는 안 잡음
    await pg.exec(`
      create table public.zz_m2m (eval_unit_id text references public.eval_units (id), card_id text references public.cards (id), year int, primary key (eval_unit_id, year, card_id));
      create table public.zz_one (eval_unit_id text references public.eval_units (id), card_id text references public.cards (id), primary key (card_id));
    `);
    assert.deepEqual((await pg.query<{ t: string }>(CARDS_EVAL_UNITS_M2M)).rows.map((r) => r.t), ["zz_m2m"]);
  } finally {
    await pg.close();
  }
});

/** 평가구분 시험 지표(적재 스크립트 자리 — postgres로 넣음): SG-91 동반성장, CE-91 기관장평가 */
async function withEvalUnits(fn: () => Promise<void>) {
  await db.exec("insert into public.eval_units (id, track, name, sort) values ('SG-91', '동반성장', '더미 지표', 91), ('CE-91', '기관장평가', '더미 지표', 91)");
  try {
    await fn();
  } finally {
    await db.exec(`
      delete from public.eval_unit_cards where eval_unit_id in ('SG-91', 'CE-91');
      delete from public.eval_unit_settings where eval_unit_id in ('SG-91', 'CE-91');
      delete from public.eval_kind_settings where year in (2026, 2027);
      delete from public.eval_managers;
      delete from public.eval_units where id in ('SG-91', 'CE-91');
      delete from public.access_events;
    `);
  }
}
const grantEval = (kind: string, who: keyof typeof users) => db.query("insert into public.eval_managers (kind, user_id) values ($1, $2)", [kind, users[who]]);

test("평가구분 지표 행(20261123100000 ①②⑤): 기존 BZ-·MG-·GA- 행은 새 check를 통과하고, 새 track은 CE-n·SG-n만(접두 ⇔ track), 기존 track에 SG-·CE- id는 거절 — 새 track 행은 로그인 사용자가 표지가 있어도(성과관리팀·관리자 포함) 넣고·고치고·지우지 못하고 적재 스크립트(서비스 키·직접 연결)만, 기존 track 행 쓰기는 예전과 같음", { skip: NO_SEED_CARDS }, async () => {
  const okAll = "select 1 from public.eval_units where not ((track in ('기관장평가', '동반성장')) = (id ~ '^(CE|SG)-[0-9]+$') and (track = '기관장평가') = (id like 'CE-%') and (track = '동반성장') = (id like 'SG-%'))";
  assert.equal(await count(okAll), 0, "기존 행은 모두 새 check 통과");
  assert.ok((await count("select 1 from public.eval_units where track = '주요사업'")) > 0);
  const biz = (await db.query<{ id: string }>("select id from public.eval_units where track = '주요사업' order by id limit 1")).rows[0].id;
  const ins = (id: string, track: string) => db.query("insert into public.eval_units (id, track, name) values ($1, $2, '더미 지표')", [id, track]);
  // id 검사(postgres로 넣어도)
  for (const [id, track] of [["SG-x", "동반성장"], ["SG-", "동반성장"], ["sg-1", "동반성장"], ["CE-1", "동반성장"], ["SG-1", "기관장평가"], ["XX-1", "동반성장"], ["SG-1", "주요사업"], ["CE-2", "경영관리"], ["SG-3", "가점"], ["SG-abc", "주요사업"]]) {
    await rejects(() => ins(id, track), /eval_units_eval_kind_id/);
  }
  await rejects(() => ins("ZZ-92", "평가"), /eval_units_track_check/);
  // 적재 스크립트: 직접 연결(postgres)·서비스 키는 넣고 고치고 지움
  await ins("SG-91", "동반성장");
  await db.exec("set role service_role");
  try {
    await ins("CE-91", "기관장평가");
    await db.query("update public.eval_units set name = '더미 지표 2', sort = 3 where id = 'CE-91'");
    await db.query("delete from public.eval_units where id = 'CE-91'");
  } finally {
    await db.exec("reset role");
  }
  // 로그인 사용자: 표지가 있어도 새 track 행은 넣기·고치기·지우기 거절(기존 track 행을 새 track으로 옮기기도)
  for (const who of ["pmo", "admin", "inspector"] as const) {
    const refused = /적재 스크립트|row-level security/;
    await rejects(() => as(who, () => ins("SG-93", "동반성장")), who === "inspector" ? refused : /적재 스크립트/);
    if (who === "inspector") continue;
    await rejects(() => as(who, () => db.query("update public.eval_units set name = '바꿈', lead_team_id = null where id = 'SG-91'")), /적재 스크립트/);
    await rejects(() => as(who, () => db.query("delete from public.eval_units where id = 'SG-91'")), /적재 스크립트/);
    await rejects(() => as(who, () => db.query("update public.eval_units set track = '동반성장' where id = $1", [biz])), /적재 스크립트/);
  }
  assert.equal((await db.query<{ name: string }>("select name from public.eval_units where id = 'SG-91'")).rows[0].name, "더미 지표", "로그인 사용자는 못 바꿈");
  // 기존 track 행은 예전처럼: 성과관리팀이 주관 부서를 지정·해제, 가점 행을 넣고 지움(표지 필요 — 표지 없으면 0행·거절), 부서 담당자는 못 씀
  const qi = await teamId("검사기획팀");
  assert.equal((await as("pmo", () => db.query("update public.eval_units set lead_team_id = $1 where id = $2", [qi, biz]))).affectedRows, 1);
  assert.equal((await as("pmo", () => db.query("update public.eval_units set lead_team_id = null where id = $1", [biz]))).affectedRows, 1);
  await as("pmo", () => ins("GA-91", "가점"));
  assert.equal((await as("pmo", () => db.query("delete from public.eval_units where id = 'GA-91'"))).affectedRows, 1);
  await rejects(() => as("pmo", () => ins("GA-92", "가점"), null), /row-level security/);
  await rejects(() => as("inspector", () => ins("GA-92", "가점")), /row-level security/);
  assert.equal((await as("inspector", () => db.query("update public.eval_units set lead_team_id = null where id = $1", [biz]))).affectedRows, 0);
  // 읽기: 활성 사용자는 새 track 지표 행도 읽음(eval_units_read 그대로 — 이름은 민감하지 않음)
  assert.equal(await as("license", () => count("select 1 from public.eval_units where id = 'SG-91'")), 1);
  await db.query("delete from public.eval_units where id = 'SG-91'");
  assert.equal(await count("select 1 from public.eval_units where id like 'SG-%' or id like 'CE-%' or id like 'GA-9%'"), 0);
});

test("평가담당 지정(eval_managers — 20261123100000 ③): 관리자만(표지 필요) 넣고 지우고 고치기는 없음, 팀 없는·사용 중지 계정은 누구도(서비스 키 포함) 지정 못 함, 권한 변경 기록에 eval_manager_granted·revoked(kind)가 남고, 읽기는 성과관리팀·관리자·본인, 계정 삭제 연쇄는 막히지 않음", { skip: NO_SEED_CARDS }, async () => {
  await db.query("delete from public.access_events");
  const ins = "insert into public.eval_managers (kind, user_id, assigned_by) values ($1, $2, auth.uid())";
  try {
    // 관리자가 아니면 거절, 관리자도 표지가 없으면 거절
    await rejects(() => as("pmo", () => db.query(ins, ["동반성장", users.inspector])), /row-level security/);
    await rejects(() => as("inspector", () => db.query(ins, ["동반성장", users.inspector])), /row-level security/);
    for (const bad of [null, "", "wrong"]) await rejects(() => as("admin", () => db.query(ins, ["동반성장", users.inspector]), bad), /row-level security/);
    // 팀 없는 계정(시험 성과관리팀 계정은 팀 없음)·사용 중지 계정은 거절 — 서비스 키·직접 연결로도
    await rejects(() => as("admin", () => db.query(ins, ["동반성장", users.pmo])), /팀이 지정된/);
    await rejects(() => db.query(ins, ["동반성장", users.pmo]), /팀이 지정된/);
    await db.query("update public.profiles set active = false where id = $1", [users.license]);
    await rejects(() => as("admin", () => db.query(ins, ["동반성장", users.license])), /사용 중지/);
    await db.exec("set role service_role");
    try {
      await rejects(() => db.query(ins, ["동반성장", users.license]), /사용 중지/);
    } finally {
      await db.exec("reset role");
    }
    await db.query("update public.profiles set active = true where id = $1", [users.license]);
    await rejects(() => as("admin", () => db.query(ins, ["경영관리", users.inspector])), /eval_managers_kind_check/);
    assert.equal(await count("select 1 from public.eval_managers"), 0);
    await db.query("delete from public.access_events");

    // 관리자가 지정
    await as("admin", () => db.query(ins, ["동반성장", users.inspector]));
    await as("admin", () => db.query(ins, ["기관장평가", users.license]));
    await rejects(() => as("admin", () => db.query(ins, ["동반성장", users.inspector])), /duplicate key/);
    // 읽기: 성과관리팀·관리자 전부, 본인은 자기 행만
    assert.equal(await as("pmo", () => count("select 1 from public.eval_managers")), 2);
    assert.equal(await as("admin", () => count("select 1 from public.eval_managers")), 2);
    assert.deepEqual((await as("inspector", () => db.query<{ kind: string }>("select kind from public.eval_managers"))).rows.map((r) => r.kind), ["동반성장"]);
    assert.deepEqual((await as("license", () => db.query<{ kind: string }>("select kind from public.eval_managers"))).rows.map((r) => r.kind), ["기관장평가"]);
    // 고치기 권한 없음(관리자도), 지우기는 관리자 + 표지
    await rejects(() => as("admin", () => db.query("update public.eval_managers set kind = '기관장평가' where user_id = $1", [users.inspector])), /permission denied/);
    assert.equal((await as("pmo", () => db.query("delete from public.eval_managers where user_id = $1", [users.license]))).affectedRows, 0);
    assert.equal((await as("license", () => db.query("delete from public.eval_managers where user_id = $1", [users.license]))).affectedRows, 0, "본인도 못 지움");
    assert.equal((await as("admin", () => db.query("delete from public.eval_managers where user_id = $1", [users.license]), null)).affectedRows, 0);
    assert.equal((await as("admin", () => db.query("delete from public.eval_managers where user_id = $1", [users.license]))).affectedRows, 1);
    type Ev = { actor_id: string | null; target_user_id: string; action: string; detail: Record<string, unknown> };
    const events = async () => (await db.query<Ev>("select actor_id, target_user_id, action, detail from public.access_events where action like 'eval_manager_%' order by id")).rows;
    assert.deepEqual(await events(), [
      { actor_id: users.admin, target_user_id: users.inspector, action: "eval_manager_granted", detail: { kind: "동반성장" } },
      { actor_id: users.admin, target_user_id: users.license, action: "eval_manager_granted", detail: { kind: "기관장평가" } },
      { actor_id: users.admin, target_user_id: users.license, action: "eval_manager_revoked", detail: { kind: "기관장평가" } },
    ]);
    assert.equal(await as("inspector", () => count("select 1 from public.access_events")), 0, "기록은 성과관리팀·관리자만 읽음(그대로)");
    // 서비스 키(적재·운영 SQL)는 행위자 없이 via system
    await db.query("delete from public.access_events");
    await db.exec("set role service_role");
    try {
      await db.query("insert into public.eval_managers (kind, user_id) values ('기관장평가', $1)", [users.inspector]);
      await db.query("delete from public.eval_managers where kind = '기관장평가' and user_id = $1", [users.inspector]);
    } finally {
      await db.exec("reset role");
    }
    assert.deepEqual((await events()).map((e) => [e.actor_id, e.action, e.detail]), [
      [null, "eval_manager_granted", { kind: "기관장평가", via: "system" }],
      [null, "eval_manager_revoked", { kind: "기관장평가", via: "system" }],
    ]);
    // 사용 중지·팀 바꾸기는 행을 건드리지 않음(판정에서만 빠짐 — 아래 판정 시험)
    await db.query("update public.profiles set active = false where id = $1", [users.inspector]);
    await db.query("update public.profiles set active = true where id = $1", [users.inspector]);
    assert.equal(await count("select 1 from public.eval_managers where user_id = $1", [users.inspector]), 1);
    // 계정이 지워지는 연쇄(auth.users → 프로필 → 평가담당)는 기록 때문에 막히지 않고 행도 사라짐
    const tmp = "00000000-0000-0000-0000-0000000000eb";
    await db.query("insert into auth.users (id, email) values ($1, 'eval-tmp@kca.test')", [tmp]);
    await db.query("update public.profiles set team_id = $1 where id = $2", [await teamId("자격기획팀"), tmp]);
    await db.query("insert into public.eval_managers (kind, user_id) values ('동반성장', $1)", [tmp]);
    await db.query("delete from public.access_events");
    await db.query("delete from auth.users where id = $1", [tmp]);
    assert.equal(await count("select 1 from public.eval_managers where user_id = $1", [tmp]), 0);
    assert.equal(await count("select 1 from public.access_events where action = 'eval_manager_revoked'"), 0, "지워지는 계정은 해제 기록을 남기지 않음");
  } finally {
    await db.query("delete from public.eval_managers");
    await db.query("update public.profiles set active = true where id = any($1)", [[users.license, users.inspector]]);
    await db.query("delete from public.access_events");
  }
});

test("평가구분 판정 함수(20261123100000 ④): 역할 3 × 평가담당 유무 × 평가구분 2가 식대로 — 성과관리팀은 읽기만(평가담당이면 그 평가구분만 쓰기), 관리자는 전부, 다른 평가구분 평가담당은 거짓, 평가구분이 아닌 값은 관리자에게도 거짓, 사용 중지·팀 해제면 거짓(행은 남고 되살리면 참)", { skip: NO_SEED_CARDS }, async () => {
  await withEvalUnits(async () => {
    type J = { m_sg: boolean; m_ce: boolean; r_sg: boolean; r_ce: boolean; ru_sg: boolean; ru_ce: boolean; w_sg: boolean; w_ce: boolean };
    const judge = async (who: keyof typeof users) =>
      ({ ...(await as(who, () => db.query<J>(
        `select private.is_eval_manager('동반성장') m_sg, private.is_eval_manager('기관장평가') m_ce,
                private.can_read_eval('동반성장') r_sg, private.can_read_eval('기관장평가') r_ce,
                private.can_read_eval_unit('SG-91') ru_sg, private.can_read_eval_unit('CE-91') ru_ce,
                private.can_write_eval_unit('SG-91') w_sg, private.can_write_eval_unit('CE-91') w_ce`,
      ))).rows[0] });
    const J = (m: [boolean, boolean], r: [boolean, boolean], ru: [boolean, boolean], w: [boolean, boolean]): J => ({ m_sg: m[0], m_ce: m[1], r_sg: r[0], r_ce: r[1], ru_sg: ru[0], ru_ce: ru[1], w_sg: w[0], w_ce: w[1] });
    const T: [boolean, boolean] = [true, true];
    const F: [boolean, boolean] = [false, false];
    const SG: [boolean, boolean] = [true, false];
    const NONE = J(F, F, F, F);
    const qi = await teamId("검사기획팀");
    // 평가담당 없음
    assert.deepEqual(await judge("inspector"), NONE, "부서 담당자");
    assert.deepEqual(await judge("pmo"), J(F, T, T, F), "성과관리팀: 읽기만");
    assert.deepEqual(await judge("admin"), J(T, T, T, T), "관리자: 전부");
    // 동반성장 평가담당 지정: 부서 담당자, 성과관리팀(팀이 있어야 지정됨 — D4)
    await db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.pmo]);
    try {
      await grantEval("동반성장", "inspector");
      await grantEval("동반성장", "pmo");
      assert.deepEqual(await judge("inspector"), J(SG, SG, SG, SG), "부서 담당자 + 동반성장 평가담당");
      assert.deepEqual(await judge("pmo"), J(SG, T, T, SG), "성과관리팀 + 동반성장 평가담당: 읽기 전부, 쓰기는 동반성장만");
      // 성과관리팀 평가담당도 팀이 풀리면 평가담당 판정에서 빠짐(is_member는 성과관리팀이면 팀 없이도 참 — my_team 조건, 2026-11-23 메인 결정). 읽기는 is_staff로 그대로
      await db.query("update public.profiles set team_id = null where id = $1", [users.pmo]);
      assert.deepEqual(await judge("pmo"), J(F, T, T, F), "성과관리팀 평가담당 + 팀 해제: 읽기만");
      assert.equal(await count("select 1 from public.eval_managers where user_id = $1", [users.pmo]), 1, "행은 남음");
      await db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.pmo]);
      assert.deepEqual(await judge("pmo"), J(SG, T, T, SG), "팀을 다시 지정하면 되살아남");
      assert.deepEqual(await judge("admin"), J(T, T, T, T));
      assert.deepEqual(await judge("license"), NONE, "평가담당이 아닌 부서 담당자");
      await grantEval("기관장평가", "license");
      assert.deepEqual(await judge("license"), J([false, true], [false, true], [false, true], [false, true]), "기관장평가 평가담당은 동반성장 거짓");
      // 평가구분이 아닌 값·없는 지표·로그인 없음
      const biz = (await db.query<{ id: string }>("select id from public.eval_units where track = '주요사업' order by id limit 1")).rows[0].id;
      const other = await as("admin", () => db.query<Record<string, boolean>>(
        "select private.is_eval_manager('주요사업') a, private.is_eval_manager(null) b, private.can_write_eval_unit($1) c, private.can_write_eval_unit('없는-지표') d, private.can_read_eval('주요사업') e",
        [biz],
      ));
      assert.deepEqual({ ...other.rows[0] }, { a: false, b: false, c: false, d: false, e: true }, "관리자도 카드 트랙 지표에는 평가구분 쓰기 거짓(읽기는 is_staff라 참)");
      assert.equal((await db.query<{ x: boolean }>("select private.is_eval_manager('동반성장') or private.can_read_eval('동반성장') or private.can_read_eval_unit('SG-91') as x")).rows[0].x, false, "로그인 없음(서비스 키·직접 연결의 판정)");
      // 사용 중지면 거짓(행은 남음), 되살리면 참
      await db.query("update public.profiles set active = false where id = $1", [users.inspector]);
      assert.deepEqual(await judge("inspector"), NONE, "사용 중지");
      assert.equal(await count("select 1 from public.eval_managers where user_id = $1", [users.inspector]), 1, "행은 남음");
      await db.query("update public.profiles set active = true where id = $1", [users.inspector]);
      assert.deepEqual(await judge("inspector"), J(SG, SG, SG, SG), "되살림");
      // 팀이 해제되면 거짓(is_member), 다시 지정하면 참
      await db.query("update public.profiles set team_id = null where id = $1", [users.inspector]);
      assert.deepEqual(await judge("inspector"), NONE, "팀 해제");
      await db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.inspector]);
      assert.deepEqual(await judge("inspector"), J(SG, SG, SG, SG), "팀 다시 지정");
    } finally {
      await db.query("update public.profiles set team_id = null where id = $1", [users.pmo]);
      await db.query("update public.profiles set active = true, team_id = $1 where id = $2", [qi, users.inspector]);
      await assignTeams(); // 팀 해제로 지워진 담당 지정을 되돌림
    }
  });
});

test("평가구분 설정(20261123110000): 읽기는 성과관리팀·관리자·그 평가구분 평가담당, 평가담당·관리자는 쪽수·지침·평가내용 메모만 고치고(칸 나눔·전년 지적·지표 메타·순서·사용 여부·키는 열 권한으로 거절 — 평가내용 목록·판형·평가구분 메타는 20261207100000부터 화면 편집), 로그인 사용자는 설정 행을 넣거나 지우지 못함, 성과관리팀·다른 평가구분 평가담당은 고치기 0행 — 적재 스크립트(서비스 키)는 다 씀", { skip: NO_SEED_CARDS }, async () => {
  await withEvalUnits(async () => {
    await db.exec(`
      insert into public.eval_unit_settings (eval_unit_id, year, pages, evals, meta, sort) values
        ('SG-91', 2026, 6, '[{"no": 1, "title": "더미 평가내용"}]', '{"planSubject": true}', 1), ('CE-91', 2026, 2, '[]', '{}', 1);
      insert into public.eval_kind_settings (kind, year, page_format) values ('동반성장', 2026, '{"paper": {"name": "A4"}}'), ('기관장평가', 2026, '{}');
    `);
    await grantEval("동반성장", "inspector");
    const units = "select eval_unit_id from public.eval_unit_settings order by 1";
    const kinds = "select kind from public.eval_kind_settings order by 1";
    const read = async (who: keyof typeof users) => [
      (await as(who, () => db.query<{ eval_unit_id: string }>(units))).rows.map((r) => r.eval_unit_id),
      (await as(who, () => db.query<{ kind: string }>(kinds))).rows.map((r) => r.kind),
    ];
    assert.deepEqual(await read("inspector"), [["SG-91"], ["동반성장"]], "동반성장 평가담당은 동반성장만");
    assert.deepEqual(await read("license"), [[], []], "평가담당 아닌 부서 담당자");
    assert.deepEqual(await read("pmo"), [["CE-91", "SG-91"], ["기관장평가", "동반성장"]]);
    assert.deepEqual(await read("admin"), [["CE-91", "SG-91"], ["기관장평가", "동반성장"]]);

    // 고칠 수 있는 칸: 쪽수·지침·평가내용 메모·고친 사람·시각
    const editUnit = "update public.eval_unit_settings set pages = 5.5, guide = '더미 지침', item_notes = '{\"1\": {\"title\": \"더미 사업\"}}', updated_by = auth.uid(), updated_at = now() where eval_unit_id = $1";
    const t0 = (await db.query<{ t: string }>("select updated_at::text t from public.eval_unit_settings where eval_unit_id = 'SG-91'")).rows[0].t;
    assert.equal((await as("inspector", () => db.query(editUnit, ["SG-91"]))).affectedRows, 1);
    assert.equal((await as("inspector", () => db.query(editUnit, ["CE-91"]))).affectedRows, 0, "다른 평가구분 지표");
    assert.equal((await as("pmo", () => db.query(editUnit, ["SG-91"]))).affectedRows, 0, "성과관리팀은 보기만");
    assert.equal((await as("license", () => db.query(editUnit, ["SG-91"]))).affectedRows, 0);
    assert.equal((await as("admin", () => db.query(editUnit, ["CE-91"]))).affectedRows, 1, "관리자");
    await rejects(() => as("inspector", () => db.query(editUnit, ["SG-91"]), null), /row-level security/);
    const row = (await db.query<{ pages: string; guide: string; item_notes: unknown; updated_by: string; changed: boolean }>(
      "select pages::text, guide, item_notes, updated_by, updated_at::text <> $1 as changed from public.eval_unit_settings where eval_unit_id = 'SG-91'", [t0],
    )).rows[0];
    assert.deepEqual({ ...row }, { pages: "5.5", guide: "더미 지침", item_notes: { 1: { title: "더미 사업" } }, updated_by: users.inspector, changed: true });
    const editKind = "update public.eval_kind_settings set guide = '공통 더미 지침', updated_by = auth.uid() where kind = $1";
    assert.equal((await as("inspector", () => db.query(editKind, ["동반성장"]))).affectedRows, 1);
    assert.equal((await as("inspector", () => db.query(editKind, ["기관장평가"]))).affectedRows, 0);
    assert.equal((await as("pmo", () => db.query(editKind, ["동반성장"]))).affectedRows, 0);
    assert.equal((await as("admin", () => db.query(editKind, ["기관장평가"]))).affectedRows, 1);

    // 적재 스크립트 칸은 평가담당·관리자도 못 고침(열 권한)
    for (const who of ["inspector", "admin"] as const) {
      // evals는 20261207100000부터 화면 편집 칸(아래 시험) — 이 목록에서 뺌
      for (const set of ["parts = '[]'", "findings = '[]'", "meta = '{}'", "sort = 2", "active = false", "year = 2027", "eval_unit_id = 'SG-91'"]) {
        await rejects(() => as(who, () => db.query(`update public.eval_unit_settings set ${set} where eval_unit_id = 'SG-91'`)), /permission denied/);
      }
      // page_format·meta는 20261207100000부터 화면 편집 칸(아래 시험) — 이 목록에서 뺌
      for (const set of ["kind = '동반성장'", "year = 2027"]) {
        await rejects(() => as(who, () => db.query(`update public.eval_kind_settings set ${set} where kind = '동반성장'`)), /permission denied/);
      }
      // 설정 행 넣기·지우기 없음
      await rejects(() => as(who, () => db.query("insert into public.eval_unit_settings (eval_unit_id, year) values ('SG-91', 2027)")), /permission denied/);
      await rejects(() => as(who, () => db.query("insert into public.eval_kind_settings (kind, year) values ('동반성장', 2027)")), /permission denied/);
      await rejects(() => as(who, () => db.query("delete from public.eval_unit_settings where eval_unit_id = 'SG-91'")), /permission denied/);
      await rejects(() => as(who, () => db.query("delete from public.eval_kind_settings where kind = '동반성장'")), /permission denied/);
    }
    // 쪽수: 0 초과 30 이하 0.5쪽 단위, 비워도 됨
    for (const bad of ["0", "-1", "30.5", "6.3"]) await rejects(() => as("inspector", () => db.query(`update public.eval_unit_settings set pages = ${bad} where eval_unit_id = 'SG-91'`)), /eval_unit_settings_pages_check/);
    for (const good of ["0.5", "30", "null"]) assert.equal((await as("inspector", () => db.query(`update public.eval_unit_settings set pages = ${good} where eval_unit_id = 'SG-91'`))).affectedRows, 1, good);
    // 적재 스크립트(서비스 키)는 행·모든 칸을 씀
    await db.exec("set role service_role");
    try {
      await db.query("insert into public.eval_unit_settings (eval_unit_id, year, evals, active) values ('SG-91', 2027, '[]', false)");
      await db.query("update public.eval_unit_settings set evals = '[{\"no\": 1}]', findings = '[{\"no\": 1}]', parts = '[]', meta = '{\"itemMode\": \"project\"}', sort = 5 where eval_unit_id = 'SG-91' and year = 2027");
      await db.query("insert into public.eval_kind_settings (kind, year, meta) values ('동반성장', 2027, '{\"period\": {}}')");
      await db.query("update public.eval_kind_settings set page_format = '{\"volumeScale\": 0.5}' where kind = '동반성장' and year = 2027");
      await db.query("delete from public.eval_unit_settings where eval_unit_id = 'SG-91' and year = 2027");
      await db.query("delete from public.eval_kind_settings where kind = '동반성장' and year = 2027");
    } finally {
      await db.exec("reset role");
    }
    // 지표는 설정이 있으면 못 지움(restrict — 지표는 active로 끔)
    await rejects(() => db.query("delete from public.eval_units where id = 'SG-91'"), /foreign key/);
    // 평가구분 값 check
    await rejects(() => db.query("insert into public.eval_kind_settings (kind, year) values ('경영관리', 2026)"), /eval_kind_settings_kind_check/);
  });
});

test("평가구분 설정 화면 편집(20261207100000): 평가내용 목록(evals)·판형(page_format)·평가구분 메타(meta)는 그 평가구분 평가담당·관리자만 1행, 다른 평가구분 평가담당·성과관리팀·부서 담당자는 0행, 앱 서버 표지 없는 직접 호출은 거절 — 모양 check는 그대로, 지표 메타는 여전히 열 권한 거절", { skip: NO_SEED_CARDS }, async () => {
  await withEvalUnits(async () => {
    await db.exec(`
      insert into public.eval_unit_settings (eval_unit_id, year, pages, evals, meta, sort) values
        ('SG-91', 2026, 6, '[{"no": 1, "title": "더미 평가내용", "themes": ["옛 대주제"], "points": [], "pages": 6}]', '{}', 1), ('CE-91', 2026, 2, '[]', '{}', 1);
      insert into public.eval_kind_settings (kind, year, page_format, meta) values ('동반성장', 2026, '{}', '{"findings": []}'), ('기관장평가', 2026, '{}', '{}');
    `);
    await grantEval("동반성장", "inspector");
    const evals = `'[{"no": 1, "title": "더미 평가내용", "themes": ["새 대주제 가", "새 대주제 나"], "points": ["새 착안"], "pages": 5.5}]'`;
    const editEvals = `update public.eval_unit_settings set evals = ${evals}, updated_by = auth.uid(), updated_at = now() where eval_unit_id = $1`;
    const editKind = `update public.eval_kind_settings set page_format = '{"paper": {"name": "A4", "widthMm": 210, "heightMm": 297}}', meta = '{"findings": [], "draftDue": {"raw": "더미 기한", "date": "2026-12-18"}}', updated_by = auth.uid() where kind = $1`;
    // 평가담당(동반성장): 자기 평가구분만
    assert.equal((await as("inspector", () => db.query(editEvals, ["SG-91"]))).affectedRows, 1, "평가담당 ○");
    assert.equal((await as("inspector", () => db.query(editEvals, ["CE-91"]))).affectedRows, 0, "다른 평가구분 지표 ×");
    assert.equal((await as("inspector", () => db.query(editKind, ["동반성장"]))).affectedRows, 1);
    assert.equal((await as("inspector", () => db.query(editKind, ["기관장평가"]))).affectedRows, 0, "다른 평가구분 ×");
    // 성과관리팀·부서 담당자는 0행, 관리자는 둘 다
    for (const who of ["pmo", "license"] as const) {
      assert.equal((await as(who, () => db.query(editEvals, ["SG-91"]))).affectedRows, 0, who);
      assert.equal((await as(who, () => db.query(editKind, ["동반성장"]))).affectedRows, 0, who);
    }
    assert.equal((await as("admin", () => db.query(editEvals, ["CE-91"]))).affectedRows, 1, "관리자 ○");
    assert.equal((await as("admin", () => db.query(editKind, ["기관장평가"]))).affectedRows, 1);
    // 표지 없는 직접 호출은 평가담당·관리자도 거절
    for (const who of ["inspector", "admin"] as const) {
      await rejects(() => as(who, () => db.query(editEvals, ["SG-91"]), null), /row-level security/);
      await rejects(() => as(who, () => db.query(editKind, ["동반성장"]), null), /row-level security/);
    }
    const row = (await db.query<{ themes: unknown; pages: unknown; paper: unknown; due: unknown; findings: unknown }>(
      "select s.evals->0->'themes' themes, s.evals->0->'pages' pages, k.page_format->'paper'->'name' paper, k.meta->'draftDue'->'date' due, k.meta->'findings' findings from public.eval_unit_settings s, public.eval_kind_settings k where s.eval_unit_id = 'SG-91' and k.kind = '동반성장'",
    )).rows[0];
    assert.deepEqual({ ...row }, { themes: ["새 대주제 가", "새 대주제 나"], pages: 5.5, paper: "A4", due: "2026-12-18", findings: [] });
    // 모양 check는 그대로(배열·객체)
    await rejects(() => as("inspector", () => db.query("update public.eval_unit_settings set evals = '{}' where eval_unit_id = 'SG-91'")), /eval_unit_settings_evals_shape/);
    await rejects(() => as("inspector", () => db.query("update public.eval_kind_settings set page_format = '[]' where kind = '동반성장'")), /eval_kind_settings_page_format_shape/);
    await rejects(() => as("inspector", () => db.query("update public.eval_kind_settings set meta = '[]' where kind = '동반성장'")), /eval_kind_settings_meta_shape/);
    // 지표 메타·칸 나눔·전년 지적은 여전히 적재 스크립트만
    for (const set of ["meta = '{}'", "parts = '[]'", "findings = '[]'"]) {
      await rejects(() => as("admin", () => db.query(`update public.eval_unit_settings set ${set} where eval_unit_id = 'SG-91'`)), /permission denied/);
    }
  });
});

test("평가구분 과제 매칭(eval_unit_cards — 20261123110000): 평가담당·관리자가 자기 평가구분 지표에만 넣고·고치고·지우고(평가내용 슬롯 eval_no, 0 = 지표 전체), 성과관리팀·다른 평가구분 평가담당·부서 담당자는 거절, 읽기는 성과관리팀·관리자·그 평가구분 평가담당 — 값 제약, 지표는 매칭이 있으면 못 지우고 과제 영구 삭제면 매칭도 지워짐, 없는 과제는 거절(과제 참조는 외래키 대신 트리거 — 20261123150000)", { skip: NO_SEED_CARDS }, async () => {
  await withEvalUnits(async () => {
    await grantEval("동반성장", "inspector");
    const [c1, c2] = (await db.query<{ id: string }>("select id from public.cards where status = 'active' order by id limit 2")).rows.map((r) => r.id);
    const ins = "insert into public.eval_unit_cards (eval_unit_id, year, card_id, eval_no, status, method, basis, rank, confirmed_by, confirmed_at) values ($1, 2026, $2, $3, $4, $5, '더미 근거', $6, auth.uid(), now())";
    await as("inspector", () => db.query(ins, ["SG-91", c1, 0, "confirmed", "human", 1]));
    await as("inspector", () => db.query(ins, ["SG-91", c1, 2, "auto", "rule", 2]));
    await rejects(() => as("inspector", () => db.query(ins, ["CE-91", c1, 0, "confirmed", "human", 1])), /row-level security/);
    await rejects(() => as("pmo", () => db.query(ins, ["SG-91", c2, 0, "confirmed", "human", 1])), /row-level security/);
    await rejects(() => as("license", () => db.query(ins, ["SG-91", c2, 0, "confirmed", "human", 1])), /row-level security/);
    await as("admin", () => db.query(ins, ["CE-91", c2, 0, "auto", "rule", null]));
    const n = "select 1 from public.eval_unit_cards";
    assert.equal(await as("inspector", () => count(n)), 2, "동반성장 지표 매칭만");
    assert.equal(await as("license", () => count(n)), 0);
    assert.equal(await as("pmo", () => count(n)), 3);
    assert.equal(await as("admin", () => count(n)), 3);
    // 고치기
    assert.equal((await as("inspector", () => db.query("update public.eval_unit_cards set status = 'rejected' where eval_unit_id = 'SG-91'"))).affectedRows, 2);
    assert.equal((await as("inspector", () => db.query("update public.eval_unit_cards set status = 'rejected' where eval_unit_id = 'CE-91'"))).affectedRows, 0);
    assert.equal((await as("pmo", () => db.query("update public.eval_unit_cards set status = 'confirmed'"))).affectedRows, 0);
    await rejects(() => as("inspector", () => db.query("update public.eval_unit_cards set eval_unit_id = 'CE-91' where eval_unit_id = 'SG-91' and eval_no = 2")), /row-level security/);
    // 지우기
    assert.equal((await as("pmo", () => db.query("delete from public.eval_unit_cards"))).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("delete from public.eval_unit_cards where eval_unit_id = 'CE-91'"))).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("delete from public.eval_unit_cards where eval_unit_id = 'SG-91' and eval_no = 2"))).affectedRows, 1);
    // 값 제약(postgres로 넣어도)
    const raw = (cols: string, vals: string) => db.query(`insert into public.eval_unit_cards (eval_unit_id, year, card_id, ${cols}) values ('SG-91', 2026, ${lit(c2)}, ${vals})`);
    await rejects(() => raw("status", "'x'"), /eval_unit_cards_status_check/);
    await rejects(() => raw("method", "'ai'"), /eval_unit_cards_method_check/);
    await rejects(() => raw("rank", "0"), /eval_unit_cards_rank_check/);
    await rejects(() => raw("eval_no", "-1"), /eval_unit_cards_eval_no_check/);
    await raw("basis", "null");
    const d = (await db.query<{ eval_no: number; status: string; method: string }>("select eval_no, status, method from public.eval_unit_cards where eval_unit_id = 'SG-91' and card_id = $1", [c2])).rows[0];
    assert.deepEqual({ ...d }, { eval_no: 0, status: "auto", method: "rule" }, "기본값: 지표 전체·auto·rule");
    await rejects(() => raw("basis", "null"), /duplicate key/);
    // 과제는 외래키 대신 트리거(20261123150000): 없는 과제 거절(외래키 위반과 같은 23503), card_id를 없는 과제로 고쳐도 거절
    const fkLike = (re: RegExp) => (e: { code?: string; message: string }) => e.code === "23503" && re.test(e.message);
    await assert.rejects(() => db.query("insert into public.eval_unit_cards (eval_unit_id, year, card_id) values ('SG-91', 2026, '없는 과제')"), fkLike(/없는 과제/));
    await assert.rejects(() => db.query("update public.eval_unit_cards set card_id = '없는 과제' where eval_unit_id = 'SG-91' and card_id = $1", [c2]), fkLike(/없는 과제/));
    // 지표는 매칭이 있으면 못 지움(restrict), 과제를 영구 삭제하면 매칭도 지워짐(트리거 — 예전 cascade와 같이 관리자의 보관 카드 영구 삭제가 됨), 매칭이 있는 과제의 id는 못 바꿈
    await rejects(() => db.query("delete from public.eval_units where id = 'CE-91'"), /foreign key/);
    const src = (await db.query<{ eval_unit_id: string; team_id: number }>("select eval_unit_id, team_id from public.cards where id = $1", [c1])).rows[0];
    await db.query("insert into public.cards (id, eval_unit_id, task_no, title, edition, data, team_id, status) values ('평가시험/X', $1, '평가-X', '시험', 'e', '{}', $2, 'retired')", [src.eval_unit_id, src.team_id]);
    await db.query("insert into public.eval_unit_cards (eval_unit_id, year, card_id) values ('SG-91', 2026, '평가시험/X')");
    await assert.rejects(() => db.query("update public.cards set id = '평가시험/Y' where id = '평가시험/X'"), fkLike(/id는 바꿀 수 없/));
    assert.equal((await as("admin", () => db.query("delete from public.cards where id = '평가시험/X'"))).affectedRows, 1);
    assert.equal(await count("select 1 from public.eval_unit_cards where card_id = '평가시험/X'"), 0);
  });
});

test("앱 서버 경유 표지 — 평가구분 표(20261123100000·20261123110000): 표지 없음·빈 값·틀린 값이면 평가담당·관리자도 평가담당 지정·설정 고치기·과제 매칭 넣기·고치기·지우기가 막히고 읽기는 그대로, 맞는 표지면 위 규칙대로", { skip: NO_SEED_CARDS }, async () => {
  await withEvalUnits(async () => {
    await db.exec(`
      insert into public.eval_unit_settings (eval_unit_id, year, pages) values ('SG-91', 2026, 6);
      insert into public.eval_kind_settings (kind, year) values ('동반성장', 2026);
    `);
    await grantEval("동반성장", "inspector");
    const card = (await db.query<{ id: string }>("select id from public.cards where status = 'active' order by id limit 1")).rows[0].id;
    const c = lit(card);
    const cases: MarkCase[] = [
      {
        name: "평가담당 지정(관리자)", table: "eval_managers", who: "admin",
        insert: `insert into public.eval_managers (kind, user_id) values ('기관장평가', ${lit(users.license)})`,
        del: `delete from public.eval_managers where kind = '기관장평가' and user_id = ${lit(users.license)}`,
        cleanup: `delete from public.eval_managers where kind = '기관장평가'`,
      },
      { name: "지표 설정 고치기(평가담당)", table: "eval_unit_settings", who: "inspector", update: "update public.eval_unit_settings set guide = '표지 시험' where eval_unit_id = 'SG-91'", cleanup: "" },
      { name: "평가구분 설정 고치기(평가담당)", table: "eval_kind_settings", who: "inspector", update: "update public.eval_kind_settings set guide = '표지 시험' where kind = '동반성장'", cleanup: "" },
      { name: "평가내용 목록 고치기(평가담당 — 20261207100000)", table: "eval_unit_settings", who: "inspector", update: "update public.eval_unit_settings set evals = '[{\"no\": 1, \"themes\": [\"표지 시험\"]}]' where eval_unit_id = 'SG-91'", cleanup: "" },
      { name: "판형·원문 칸 고치기(평가담당 — 20261207100000)", table: "eval_kind_settings", who: "inspector", update: "update public.eval_kind_settings set page_format = '{\"refPt\": 11}', meta = '{\"owner\": \"표지 시험\"}' where kind = '동반성장'", cleanup: "" },
      {
        name: "과제 매칭(평가담당)", table: "eval_unit_cards", who: "inspector",
        setup: `insert into public.eval_unit_cards (eval_unit_id, year, card_id, eval_no) values ('SG-91', 2026, ${c}, 1)`,
        insert: `insert into public.eval_unit_cards (eval_unit_id, year, card_id, eval_no) values ('SG-91', 2026, ${c}, 2)`,
        update: "update public.eval_unit_cards set status = 'confirmed' where eval_unit_id = 'SG-91'",
        del: "delete from public.eval_unit_cards where eval_unit_id = 'SG-91'",
        cleanup: "delete from public.eval_unit_cards where eval_unit_id = 'SG-91'",
      },
    ];
    for (const k of cases) await checkMarkCase(k);
    for (const t of ["eval_managers", "eval_unit_settings", "eval_kind_settings", "eval_unit_cards"]) await sameReadsWithoutMark(t);
  });
});

// ── 평가구분 지표 초안·원장 읽기·자료 파일(20261123120000·20261123130000·20261123140000) ─────────────────────
/** 시험 초안 spec(내용은 번호만) */
const EVAL_SPEC = (n: number) => JSON.stringify({ version: 3, n });
/** 평가구분 자료 저장 경로(<ce|sg>/<지표 id|common>/<uuid>.<확장자>) — n으로 uuid 끝자리를 만듦 */
const evPath = (folder: string, n: number, ext = "pdf") => `${folder}/00000000-0000-0000-0000-${String(n).padStart(12, "0")}.${ext}`;
/** 평가구분 시험 지표(SG-91·CE-91) 위에서 초안·이력·자료·저장소 객체를 쓰고 끝나면 지움(확정을 먼저 풀어야 근거 파일이 지워짐) */
async function withEvalDrafts(fn: () => Promise<void>) {
  await withEvalUnits(async () => {
    try {
      await fn();
    } finally {
      await db.exec(`
        update public.eval_unit_drafts set confirmed_at = null, confirmed_by = null where confirmed_at is not null;
        delete from public.eval_materials;
        delete from storage.objects where bucket_id = 'eval-materials';
        delete from public.eval_unit_draft_edits;
        delete from public.eval_unit_drafts;
      `);
    }
  });
}
const bizUnit = async () => (await db.query<{ id: string }>("select id from public.eval_units where track = '주요사업' order by id limit 1")).rows[0].id;

test("평가구분 지표 초안(eval_unit_drafts — 20261123120000): 읽기는 성과관리팀·관리자·그 평가구분 평가담당, 쓰기는 그 평가구분 평가담당·관리자만(성과관리팀·다른 평가구분 평가담당·평가담당 아닌 부서 담당자 거절), 로그인 사용자는 확정 칸을 직접 못 씀, 카드 트랙 지표에는 관리자도 못 씀, 지표는 초안이 있으면 못 지움", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    const ins = "insert into public.eval_unit_drafts (eval_unit_id, year, spec, model, created_by) values ($1, 2026, $2::jsonb, 'm', auth.uid())";
    await rejects(() => as("inspector", () => db.query(ins, ["SG-91", EVAL_SPEC(0)])), /row-level security/);
    assert.equal(await as("inspector", () => count("select 1 from public.eval_unit_drafts")), 0);
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    await as("inspector", () => db.query(ins, ["SG-91", EVAL_SPEC(0)]));
    await rejects(() => as("inspector", () => db.query(ins, ["CE-91", EVAL_SPEC(0)])), /row-level security/);
    await rejects(() => as("pmo", () => db.query(ins, ["CE-91", EVAL_SPEC(0)])), /row-level security/);
    await as("license", () => db.query(ins, ["CE-91", EVAL_SPEC(0)]));
    assert.equal((await db.query<{ c: string }>("select created_by::text as c from public.eval_unit_drafts where eval_unit_id = 'SG-91'")).rows[0].c, users.inspector);
    const read = async (who: keyof typeof users) => (await as(who, () => db.query<{ eval_unit_id: string }>("select eval_unit_id from public.eval_unit_drafts order by 1"))).rows.map((r) => r.eval_unit_id);
    assert.deepEqual(await read("inspector"), ["SG-91"], "동반성장 평가담당은 동반성장 초안만");
    assert.deepEqual(await read("license"), ["CE-91"]);
    assert.deepEqual(await read("pmo"), ["CE-91", "SG-91"], "성과관리팀은 전부 읽음");
    assert.deepEqual(await read("admin"), ["CE-91", "SG-91"]);
    // 고치기·지우기
    const upd = "update public.eval_unit_drafts set spec = $2::jsonb where eval_unit_id = $1";
    assert.equal((await as("inspector", () => db.query(upd, ["SG-91", EVAL_SPEC(1)]))).affectedRows, 1);
    assert.equal((await as("inspector", () => db.query(upd, ["CE-91", EVAL_SPEC(1)]))).affectedRows, 0, "다른 평가구분");
    assert.equal((await as("pmo", () => db.query(upd, ["SG-91", EVAL_SPEC(2)]))).affectedRows, 0, "성과관리팀은 보기만");
    assert.equal((await as("admin", () => db.query(upd, ["CE-91", EVAL_SPEC(1)]))).affectedRows, 1, "관리자");
    assert.equal((await as("pmo", () => db.query("delete from public.eval_unit_drafts"))).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("delete from public.eval_unit_drafts where eval_unit_id = 'CE-91'"))).affectedRows, 0);
    await rejects(() => as("inspector", () => db.query("update public.eval_unit_drafts set eval_unit_id = 'CE-91', year = 2027 where eval_unit_id = 'SG-91'")), /row-level security/);
    // 확정 칸은 로그인 사용자가 직접 못 씀(관리자도 — rpc eval_unit_confirm으로만)
    for (const who of ["inspector", "admin"] as const) {
      await rejects(() => as(who, () => db.query("update public.eval_unit_drafts set confirmed_at = now(), confirmed_by = auth.uid() where eval_unit_id = 'SG-91'")), /row-level security/);
      await rejects(() => as(who, () => db.query("update public.eval_unit_drafts set confirmed_by = auth.uid() where eval_unit_id = 'SG-91'")), /row-level security|eval_unit_drafts_confirmed_by/);
      await rejects(() => as(who, () => db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec, confirmed_at) values ('SG-91', 2028, '{}', now())")), /row-level security/);
    }
    assert.equal(await count("select 1 from public.eval_unit_drafts where confirmed_at is not null or confirmed_by is not null"), 0);
    // 내용 제약(카드 초안과 같음 — postgres로 넣어도)
    await rejects(() => db.query("insert into public.eval_unit_drafts (eval_unit_id, year) values ('SG-91', 2029)"), /eval_unit_drafts_has_content/);
    await rejects(() => db.query("insert into public.eval_unit_drafts (eval_unit_id, year, outline) values ('SG-91', 2029, '{}')"), /eval_unit_drafts_outline_status/);
    // 카드 트랙 지표(주요사업)에는 관리자도 지표 초안을 못 씀
    const biz = await bizUnit();
    await rejects(() => as("admin", () => db.query(ins, [biz, EVAL_SPEC(0)])), /row-level security/);
    // 지표는 초안이 있으면 못 지움(restrict — 지표는 active로 끔)
    await rejects(() => db.query("delete from public.eval_units where id = 'SG-91'"), /foreign key/);
  });
});

test("평가구분 지표 초안 확정·풀기(eval_unit_confirm — 20261123120000): 평가담당·관리자만(성과관리팀·다른 평가구분 거절), 확정 중에는 관리자도 내용·구성안을 못 고치고(판 되돌리기 포함) 못 지우고 고치기 이력도 못 남김, 같은 상태면 그대로 성공, 집필본 없이 확정 거절, 풀면 다시 고침 — 확정·풀기는 판을 남기지 않음", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec, outline, outline_status) values ('SG-91', 2026, $1::jsonb, '{}'::jsonb, 'approved')", [EVAL_SPEC(0)]);
    type C = { confirmed: boolean; confirmed_at: string | null; confirmed_by: string | null; updated_at: string; changed: boolean };
    const confirm = (who: keyof typeof users, on: boolean | null, unit = "SG-91", year = 2026) =>
      as(who, () => db.query<{ r: C }>("select public.eval_unit_confirm($1, $2, $3) as r", [unit, year, on])).then((x) => x.rows[0].r);
    const versions = () => count("select 1 from public.eval_unit_draft_versions where eval_unit_id = 'SG-91'");
    const v0 = await versions();
    const denied = /평가담당·관리자만/;
    await rejects(() => confirm("pmo", true), denied);
    await rejects(() => confirm("license", true), denied);
    await rejects(() => as("inspector", () => db.query("select public.eval_unit_confirm('SG-91', 2026, true)"), null), /앱 서버를 거친 요청만/);
    // 확정(평가담당)
    const c1 = await confirm("inspector", true);
    assert.deepEqual([c1.confirmed, c1.changed, c1.confirmed_by], [true, true, users.inspector]);
    const same = await db.query<{ ok: boolean }>(
      "select ($1::jsonb ->> 'updated_at')::timestamptz = d.updated_at and ($1::jsonb ->> 'confirmed_at')::timestamptz = d.confirmed_at as ok from public.eval_unit_drafts d where d.eval_unit_id = 'SG-91'",
      [JSON.stringify(c1)],
    );
    assert.equal(same.rows[0].ok, true, "돌려준 시각 = 행의 확정·갱신 시각(다음 저장의 버전 조건)");
    // 같은 상태면 그대로 성공(확정자 그대로)
    const c2 = await confirm("admin", true);
    assert.deepEqual([c2.confirmed, c2.changed, c2.confirmed_by], [true, false, users.inspector]);
    // 확정 중: 평가담당·관리자 모두 고치기·구성안·지우기 0행, 고치기 이력 거절
    for (const who of ["inspector", "admin"] as const) {
      assert.equal((await as(who, () => db.query("update public.eval_unit_drafts set spec = $1::jsonb where eval_unit_id = 'SG-91'", [EVAL_SPEC(9)]))).affectedRows, 0, `${who} 고치기`);
      assert.equal((await as(who, () => db.query("update public.eval_unit_drafts set outline = $1::jsonb where eval_unit_id = 'SG-91'", [JSON.stringify({ m: 1 })]))).affectedRows, 0, `${who} 구성안`);
      assert.equal((await as(who, () => db.query("delete from public.eval_unit_drafts where eval_unit_id = 'SG-91'"))).affectedRows, 0, `${who} 지우기`);
      await rejects(() => as(who, () => db.query("select public.eval_unit_draft_edit_add('SG-91', 2026, $1::jsonb)", [JSON.stringify([{ block_index: 0, kind: "edit", before: {}, after: {} }])])), /확정된/);
    }
    // 판 되돌리기(머리글 restore 저장)도 저장이라 막힘
    const restore = await as("inspector", () =>
      db.query("select set_config('request.headers', $1, false)", [JSON.stringify({ "x-app-write": TEST_WRITE_KEY, "x-draft-save": "restore" })])
        .then(() => db.query("update public.eval_unit_drafts set spec = $1::jsonb where eval_unit_id = 'SG-91'", [EVAL_SPEC(8)])),
    );
    assert.equal(restore.affectedRows, 0, "확정 중 판 되돌리기");
    assert.equal((await db.query<{ n: number }>("select (spec ->> 'n')::int as n from public.eval_unit_drafts where eval_unit_id = 'SG-91'")).rows[0].n, 0, "확정본 그대로");
    assert.equal(await versions(), v0, "확정은 판을 남기지 않음(spec·outline 그대로)");
    // 다른 평가구분 평가담당·성과관리팀은 풀지도 못함
    await rejects(() => confirm("license", false), denied);
    await rejects(() => confirm("pmo", false), denied);
    // 풀기(관리자) → 다시 고침
    const c3 = await confirm("admin", false);
    assert.deepEqual([c3.confirmed, c3.changed, c3.confirmed_at, c3.confirmed_by], [false, true, null, null]);
    assert.equal((await confirm("inspector", false)).changed, false, "이미 풀림");
    assert.equal((await as("inspector", () => db.query("update public.eval_unit_drafts set spec = $1::jsonb where eval_unit_id = 'SG-91'", [EVAL_SPEC(1)]))).affectedRows, 1);
    assert.equal(await versions(), v0 + 1, "푼 뒤 저장은 판을 남김");
    // 집필본 없이(구성안만) 확정 거절, 없는 초안·카드 트랙 지표·빈 값
    await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, outline, outline_status) values ('CE-91', 2026, '{}', 'draft')");
    await rejects(() => confirm("license", true, "CE-91"), /집필한 초안/);
    await rejects(() => confirm("inspector", true, "SG-91", 2027), /확정할 지표 초안이 없습니다/);
    const biz = await bizUnit();
    await rejects(() => confirm("admin", true, biz), denied);
    await rejects(() => confirm("admin", true, "없는-지표"), denied);
    await rejects(() => confirm("admin", null), /확정 값이 올바르지 않습니다/);
    // DB 제약: 확정자는 확정 시각과 함께, 확정은 집필본이 있을 때만(postgres도)
    await rejects(() => db.query("update public.eval_unit_drafts set confirmed_by = $1 where eval_unit_id = 'SG-91'", [users.admin]), /eval_unit_drafts_confirmed_by/);
    await rejects(() => db.query("update public.eval_unit_drafts set confirmed_at = now() where eval_unit_id = 'CE-91'"), /eval_unit_drafts_confirmed_spec/);
  });
});

test("평가구분 지표 초안 판 기록(eval_unit_draft_versions — 20261123120000): 카드 초안 판 기록과 같은 규칙 — spec·outline이 바뀐 저장마다 직전 판 +1(같은 값·처음 넣기는 없음), 직접 고침은 같은 사람 마지막 저장부터 10분 안 묶음, 31번째에 가장 오래된 판이 지워짐, 초안을 지우면 판도 지워짐, 서비스 키 저장도 남김 — 읽기는 성과관리팀·관리자·그 평가구분 평가담당, 사용자는 판 표에 못 씀", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    const key = ["SG-91", 2026] as const;
    const versions = () => count("select 1 from public.eval_unit_draft_versions where eval_unit_id = $1 and year = $2", [...key]);
    const list = async () => (await db.query<{ n: number; changed: string; save_kind: string | null }>("select (spec ->> 'n')::int as n, changed, save_kind from public.eval_unit_draft_versions where eval_unit_id = $1 and year = $2 order by id", [...key])).rows.map((r) => ({ ...r }));
    const save = (n: number) => db.query("update public.eval_unit_drafts set spec = $3::jsonb where eval_unit_id = $1 and year = $2", [...key, EVAL_SPEC(n)]);
    const saveAs = (kind: string) => (n: number) =>
      db.query("select set_config('request.headers', $1, false)", [JSON.stringify({ "x-app-write": TEST_WRITE_KEY, "x-draft-save": kind })]).then(() => save(n));
    const saveText = saveAs("text");

    await as("inspector", () => db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1)", [...key, EVAL_SPEC(0)]));
    assert.equal(await versions(), 0, "처음 만들 때는 덮인 것이 없음");
    const before = (await db.query<{ t: string }>("select updated_at::text as t from public.eval_unit_drafts where eval_unit_id = $1 and year = $2", [...key])).rows[0].t;
    await as("inspector", () => save(1));
    const v1 = (await db.query<{ n: number; state_at: string; replaced_by: string; changed: string; save_kind: string | null; model: string; source_rev: number }>(
      "select (spec ->> 'n')::int as n, state_at::text, replaced_by::text, changed, save_kind, model, source_rev from public.eval_unit_draft_versions where eval_unit_id = $1 and year = $2", [...key],
    )).rows[0];
    assert.deepEqual({ ...v1 }, { n: 0, state_at: before, replaced_by: users.inspector, changed: "draft", save_kind: null, model: "m", source_rev: 1 });
    await as("inspector", () => save(1));
    await as("inspector", () => db.query("update public.eval_unit_drafts set model = 'm2', warnings = $3::jsonb where eval_unit_id = $1 and year = $2", [...key, JSON.stringify(["w"])]));
    assert.equal(await versions(), 1, "같은 값·다른 칸만 바뀐 저장은 판 없음");
    await as("inspector", () => db.query("update public.eval_unit_drafts set outline = $3::jsonb, outline_status = 'draft' where eval_unit_id = $1 and year = $2", [...key, JSON.stringify({ version: 1, m: "a" })]));
    await as("inspector", () => db.query("update public.eval_unit_drafts set outline = $3::jsonb, spec = $4::jsonb where eval_unit_id = $1 and year = $2", [...key, JSON.stringify({ version: 1, m: "b" }), EVAL_SPEC(2)]));
    assert.deepEqual((await list()).map((r) => r.changed), ["draft", "outline", "both"]);

    // 직접 고침 묶음: 같은 사람 10분 안은 판 하나, 다른 사람·표시 없는 저장 뒤는 새 판
    await db.query("delete from public.eval_unit_draft_versions where eval_unit_id = $1 and year = $2", [...key]);
    for (const n of [10, 11, 12]) await as("inspector", () => saveText(n));
    assert.deepEqual((await list()).map((r) => [r.n, r.save_kind]), [[2, "text"]], "같은 사람 10분 안 직접 고침 3번 = 고치기 시작 전 판 하나");
    await as("admin", () => saveText(13));
    assert.equal(await versions(), 2, "다른 사람이면 새 판");
    await as("inspector", () => save(14));
    await as("inspector", () => saveText(15));
    assert.equal(await versions(), 4, "표시 없는 저장 뒤의 직접 고침은 새 판");
    const lastSaveAgo = async (mins: number) => {
      await db.query("alter table public.eval_unit_drafts disable trigger eval_unit_drafts_touch");
      await db.query("update public.eval_unit_drafts set updated_at = now() - make_interval(mins => $3) where eval_unit_id = $1 and year = $2", [...key, mins]);
      await db.query("alter table public.eval_unit_drafts enable trigger eval_unit_drafts_touch");
    };
    await lastSaveAgo(9);
    await as("inspector", () => saveText(16));
    assert.equal(await versions(), 4, "마지막 저장부터 10분 안이면 묶임");
    await lastSaveAgo(11);
    await as("inspector", () => saveText(17));
    assert.equal(await versions(), 5, "마지막 저장이 10분 넘게 지나면 새 판");
    await as("inspector", () => saveAs("restore")(18));
    await as("inspector", () => saveAs("zzz")(19));
    assert.deepEqual((await list()).slice(-2).map((r) => r.save_kind), ["restore", null], "되돌리기 표시는 남기고 모르는 값은 표시 없음");

    // 보관 상한 30판
    await db.query("delete from public.eval_unit_draft_versions where eval_unit_id = $1 and year = $2", [...key]);
    for (let i = 100; i <= 130; i++) await as("inspector", () => save(i));
    const kept = (await list()).map((r) => r.n);
    assert.deepEqual([kept.length, kept[0], kept[kept.length - 1]], [30, 100, 129], "31번 저장해도 30판 — 가장 오래된 판(19)이 지워짐");
    // 다른 연도는 상한에 안 걸리고, 초안을 지우면 그 판도 지워짐
    await as("inspector", () => db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2027, $1::jsonb)", [EVAL_SPEC(0)]));
    await as("inspector", () => db.query("update public.eval_unit_drafts set spec = $1::jsonb where eval_unit_id = 'SG-91' and year = 2027", [EVAL_SPEC(1)]));
    assert.equal(await count("select 1 from public.eval_unit_draft_versions where year = 2027"), 1);
    await as("inspector", () => db.query("delete from public.eval_unit_drafts where eval_unit_id = 'SG-91' and year = 2027"));
    assert.equal(await count("select 1 from public.eval_unit_draft_versions where year = 2027"), 0, "초안을 지우면 판도 지워짐");
    assert.equal(await versions(), 30);
    // 읽기
    for (const [who, n] of [["inspector", 30], ["pmo", 30], ["admin", 30], ["license", 0]] as const) {
      assert.equal(await as(who, () => count("select 1 from public.eval_unit_draft_versions")), n, who);
    }
    // 사용자 쓰기는 표 권한에서 거절(트리거만 씀) — 표지가 있어도
    const id = (await db.query<{ id: number }>("select max(id)::int as id from public.eval_unit_draft_versions")).rows[0].id;
    for (const who of ["inspector", "admin"] as const) {
      await rejects(() => as(who, () => db.query("insert into public.eval_unit_draft_versions (eval_unit_id, year, spec, state_at, changed) values ('SG-91', 2026, '{}', now(), 'draft')")), /permission denied/);
      await rejects(() => as(who, () => db.query("update public.eval_unit_draft_versions set spec = '{}' where id = $1", [id])), /permission denied/);
      await rejects(() => as(who, () => db.query("delete from public.eval_unit_draft_versions where id = $1", [id])), /permission denied/);
    }
    await rejects(() => as("inspector", () => db.query("select private.keep_eval_unit_draft_version()")), /permission denied|trigger functions can only be called as triggers/);
    // 서비스 키(스크립트) 저장도 판을 남김(덮은 사람 없음)
    await db.exec("set role service_role");
    try {
      await save(200);
    } finally {
      await db.exec("reset role");
    }
    assert.equal((await db.query<{ r: string | null; n: number }>("select replaced_by::text as r, (spec ->> 'n')::int as n from public.eval_unit_draft_versions order by id desc limit 1")).rows[0].r, null);
  });
});

test("평가구분 지표 초안 고치기 이력(eval_unit_draft_edits — 20261123120000): rpc eval_unit_draft_edit_add로만 — 그 평가구분 평가담당·관리자가 확정 전 초안에 넣고(넣은 사람은 늘 본인, 되돌리기 ref_id는 같은 지표·연도만), 성과관리팀·다른 평가구분·초안 없음 거절, 값이 틀리면 거절, 표 직접 쓰기는 권한 없음 — 읽기는 성과관리팀·관리자·그 평가구분 평가담당", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2026, $1::jsonb), ('CE-91', 2026, $1::jsonb)", [EVAL_SPEC(0)]);
    const add = (who: keyof typeof users, unit: string, rows: unknown) =>
      as(who, () => db.query<{ r: Array<number | string> }>("select public.eval_unit_draft_edit_add($1, 2026, $2::jsonb) as r", [unit, JSON.stringify(rows)])).then((x) => x.rows[0].r.map(Number));
    const row = (n: number, extra: Record<string, unknown> = {}) => ({ block_index: n, kind: "edit", request: "고쳐 주세요", quote: "글", reply: "답", before: { n }, after: { n: n + 1 }, model: "m", ...extra });
    const ids = await add("inspector", "SG-91", [row(0), row(-1, { was_human: true, edited_by: users.admin })]);
    assert.equal(ids.length, 2);
    type E = { id: number; eval_unit_id: string; block_index: number; kind: string; request: string; edited_by: string; was_human: boolean; model: string };
    const got = (await db.query<E>("select id::int, eval_unit_id, block_index, kind, request, edited_by::text, was_human, model from public.eval_unit_draft_edits where id = any($1::bigint[]) order by id", [ids])).rows;
    assert.deepEqual(got.map((r) => [r.id, r.eval_unit_id, r.block_index, r.kind, r.request, r.edited_by, r.was_human, r.model]), [
      [ids[0], "SG-91", 0, "edit", "고쳐 주세요", users.inspector, false, "m"],
      [ids[1], "SG-91", -1, "edit", "고쳐 주세요", users.inspector, true, "m"],
    ], "넣은 순서·넣은 사람은 늘 본인(행의 edited_by는 무시)");
    // 빈 글 칸은 기본값(빈 글)
    const [plain] = await add("inspector", "SG-91", [{ block_index: 1, kind: "edit", before: {}, after: {} }]);
    assert.deepEqual({ ...(await db.query<Record<string, unknown>>("select request, quote, reply, was_human, model from public.eval_unit_draft_edits where id = $1", [plain])).rows[0] }, { request: "", quote: "", reply: "", was_human: false, model: null });
    // 되돌리기: 같은 지표·연도 이력만
    assert.equal((await add("inspector", "SG-91", [row(0, { kind: "undo", ref_id: ids[0] })])).length, 1);
    const [ceId] = await add("license", "CE-91", [row(1)]);
    await rejects(() => add("inspector", "SG-91", [row(0, { kind: "undo", ref_id: ceId })]), /이 지표 초안의 것이 아닙니다/);
    await rejects(() => add("inspector", "SG-91", [row(0, { ref_id: 999999999 })]), /이 지표 초안의 것이 아닙니다/);
    // 권한·초안 없음
    const denied = /평가담당·관리자만/;
    await rejects(() => add("pmo", "SG-91", [row(0)]), denied);
    await rejects(() => add("license", "SG-91", [row(0)]), denied);
    const biz = await bizUnit();
    await rejects(() => add("admin", biz, [row(0)]), denied);
    assert.equal((await add("admin", "SG-91", [row(2)])).length, 1, "관리자");
    await rejects(() => as("inspector", () => db.query("select public.eval_unit_draft_edit_add('SG-91', 2027, $1::jsonb)", [JSON.stringify([row(0)])])), /또는 없는/);
    // 값: 배열 1~200개·원소는 객체, 열 제약(kind·block_index·before/after 모양·not null)
    const bad = /고치기 이력 값이 올바르지 않습니다/;
    for (const rows of [[], {}, [1], ["글"], Array.from({ length: 201 }, () => row(0))]) await rejects(() => add("inspector", "SG-91", rows), bad);
    await rejects(() => add("inspector", "SG-91", [row(0, { kind: "x" })]), /eval_unit_draft_edits_kind_check/);
    await rejects(() => add("inspector", "SG-91", [row(-2)]), /eval_unit_draft_edits_block_index_check/);
    await rejects(() => add("inspector", "SG-91", [row(0, { before: [] })]), /eval_unit_draft_edits_before_shape/);
    await rejects(() => add("inspector", "SG-91", [{ block_index: 0, kind: "edit" }]), /not-null/);
    const n0 = await count("select 1 from public.eval_unit_draft_edits");
    assert.equal((await add("inspector", "SG-91", Array.from({ length: 200 }, (_, i) => row(i)))).length, 200, "200개까지");
    assert.equal(await count("select 1 from public.eval_unit_draft_edits"), n0 + 200, "거절된 호출은 아무것도 남기지 않음");
    // 읽기
    const all = await count("select 1 from public.eval_unit_draft_edits");
    assert.equal(await as("pmo", () => count("select 1 from public.eval_unit_draft_edits")), all);
    assert.equal(await as("admin", () => count("select 1 from public.eval_unit_draft_edits")), all);
    assert.equal(await as("license", () => count("select 1 from public.eval_unit_draft_edits")), 1, "기관장평가 평가담당은 기관장평가 이력만");
    assert.equal(await as("inspector", () => count("select 1 from public.eval_unit_draft_edits")), all - 1);
    // 표 직접 쓰기 권한 없음(표지가 있어도)
    for (const who of ["inspector", "admin"] as const) {
      await rejects(() => as(who, () => db.query("insert into public.eval_unit_draft_edits (eval_unit_id, year, block_index, kind, before, after) values ('SG-91', 2026, 0, 'edit', '{}', '{}')")), /permission denied/);
      await rejects(() => as(who, () => db.query("update public.eval_unit_draft_edits set reply = 'x'")), /permission denied/);
      await rejects(() => as(who, () => db.query("delete from public.eval_unit_draft_edits")), /permission denied/);
    }
  });
});

test("평가구분 과제 원장 읽기(eval_card_ledgers — 20261123130000): 평가담당(아무 평가구분)·관리자·성과관리팀만, 두 트랙 활성 카드 전부의 9개 열만(카드 전용 자료·초안 없음) — 보관 카드·카드 트랙이 아닌 지표의 카드 제외, p_ids는 그 카드만(300개까지 — 넘으면 0행), 평가담당 아닌 부서 담당자·사용 중지·팀 해제는 0행, anon은 못 부름", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    const call = (who: keyof typeof users, ids: string[] | null = null) =>
      as(who, () => db.query<Record<string, unknown>>("select * from public.eval_card_ledgers($1::text[])", [ids])).then((r) => r.rows);
    const active = await count("select 1 from public.cards c join public.eval_units u on u.id = c.eval_unit_id where c.status = 'active' and u.track in ('주요사업', '경영관리')");
    assert.ok(active > 0);
    assert.deepEqual(await call("inspector"), [], "평가담당 지정 전 부서 담당자는 0행");
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    const own = await as("inspector", () => count("select 1 from public.cards where status = 'active'"));
    const rows = await call("inspector");
    assert.equal(rows.length, active, "두 트랙 활성 카드 전부");
    assert.ok(rows.length > own, `부서 담당자가 RLS로 읽는 ${own}장보다 넓음(D10)`);
    assert.deepEqual(Object.keys(rows[0]), ["id", "uid", "task_no", "title", "team_name", "eval_unit_id", "data", "data_rev", "updated_at"], "반환 열 고정");
    const c = (await db.query<{ uid: string; task_no: string; title: string; team: string | null; eval_unit_id: string; data: unknown; data_rev: number }>(
      "select c.uid::text, c.task_no, c.title, t.name as team, c.eval_unit_id, c.data, c.data_rev from public.cards c left join public.teams t on t.id = c.team_id where c.id = $1", [rows[0].id],
    )).rows[0];
    assert.deepEqual([rows[0].uid, rows[0].task_no, rows[0].title, rows[0].team_name, rows[0].eval_unit_id, rows[0].data, rows[0].data_rev], [c.uid, c.task_no, c.title, c.team, c.eval_unit_id, c.data, c.data_rev], "카드 표와 같은 값");
    assert.equal((await call("license")).length, active, "기관장평가 평가담당도(아무 평가구분)");
    assert.equal((await call("pmo")).length, active, "성과관리팀(지금 권한 안)");
    assert.equal((await call("admin")).length, active, "관리자");
    // 보관 카드·카드 트랙이 아닌 지표의 카드는 빼고, 경영관리 활성 카드는 넣음
    const src = (await db.query<{ eval_unit_id: string; team_id: number }>("select eval_unit_id, team_id from public.cards where id = $1", [rows[0].id])).rows[0];
    await db.query("insert into public.eval_units (id, track, name) values ('MG-91', '경영관리', '더미 지표')");
    const mk = (id: string, unit: string, status: string) =>
      db.query("insert into public.cards (id, eval_unit_id, task_no, title, edition, data, team_id, status) values ($1, $2, $1, '원장 시험', 'e', '{}', $3, $4)", [id, unit, src.team_id, status]);
    try {
      await mk("원장시험/보관", src.eval_unit_id, "retired");
      await mk("원장시험/경영", "MG-91", "active");
      await mk("원장시험/평가", "SG-91", "active");
      const ids = (await call("inspector")).map((r) => r.id);
      assert.ok(ids.includes("원장시험/경영"), "경영관리 활성 카드");
      assert.ok(!ids.includes("원장시험/보관"), "보관 카드 제외");
      assert.ok(!ids.includes("원장시험/평가"), "카드 트랙이 아닌 지표의 카드 제외");
      const first = String(rows[0].id);
      assert.deepEqual((await call("inspector", ["원장시험/경영", "원장시험/보관", "없는 카드", first])).map((r) => r.id).sort(), ["원장시험/경영", first].sort(), "p_ids는 그 카드 중 두 트랙 활성만");
      assert.deepEqual(await call("inspector", []), [], "빈 목록은 0행");
      const many = Array.from({ length: 299 }, (_, i) => `없음-${i}`);
      assert.equal((await call("inspector", [...many, "원장시험/경영"])).length, 1, "300개까지");
      assert.deepEqual(await call("inspector", [...many, "없음-x", "원장시험/경영"]), [], "301개면 0행");
    } finally {
      await db.query("delete from public.cards where id like '원장시험/%'");
      await db.query("delete from public.eval_units where id = 'MG-91'");
    }
    // 평가담당이 아닌 부서 담당자·사용 중지·팀 해제는 0행
    await db.query("delete from public.eval_managers where user_id = $1", [users.license]);
    assert.deepEqual(await call("license"), [], "평가담당이 아닌 부서 담당자");
    await db.query("update public.profiles set active = false where id = $1", [users.inspector]);
    try {
      assert.deepEqual(await call("inspector"), [], "사용 중지");
    } finally {
      await db.query("update public.profiles set active = true where id = $1", [users.inspector]);
    }
    const qi = await teamId("검사기획팀");
    await db.query("update public.profiles set team_id = null where id = $1", [users.inspector]);
    try {
      assert.deepEqual(await call("inspector"), [], "팀 해제");
    } finally {
      await db.query("update public.profiles set team_id = $1 where id = $2", [qi, users.inspector]);
      await assignTeams();
    }
    assert.equal((await call("inspector")).length, active, "되살리면 다시");
    await db.exec("set role anon");
    try {
      await rejects(() => db.query("select * from public.eval_card_ledgers()"), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
  });
});

test("평가구분 과제원장 보기(eval_card_view·card_originals_objects_eval_read — 20261125100000): 평가담당(아무 평가구분)·관리자·성과관리팀만 두 트랙 활성 카드 한 장의 8개 열(원장 JSON·원본 배치 — 카드 전용 자료·초안 없음), 보관·카드 트랙 아닌 지표·없는 uid는 0행, 평가담당 아닌 부서 담당자 0행, 표지 없으면 거절, anon은 못 부름 — 그림은 원장이 가리키는 것만(배치 그림·원장 JSON 그림 칸), 작성본에만 쓰이는 imp… 그림·배치에 없는 그림·하위 폴더·보관 카드 그림은 평가담당에게 안 열림", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    const call = (who: keyof typeof users, uid: string, mark: string | null = TEST_WRITE_KEY) =>
      as(who, () => db.query<Record<string, unknown>>("select * from public.eval_card_view($1)", [uid]), mark).then((r) => r.rows);
    const biz = await bizUnit();
    const data = { title: "보기 시험", body: [{ image: { src: "images/biz1/image_001.jpg", kordoc: "a" } }, { lines: [{ image: { src: "images\\imp77\\image_002.png", kordoc: "b" } }] }] };
    const layout = { v: 1, bins: [{ id: 1, ext: "png", src: 1, key: "hwp-aaaa1111.png" }, { id: 2, ext: "png", src: 2, key: null }] };
    const mk = async (id: string, unit: string, status: string) =>
      (await db.query<{ uid: string }>(
        "insert into public.cards (id, eval_unit_id, task_no, title, edition, data, layout, team_id, status) values ($1, $2, $1, '보기 시험', 'e', $3::jsonb, $4::jsonb, null, $5) returning uid::text",
        [id, unit, JSON.stringify(data), JSON.stringify(layout), status],
      )).rows[0].uid;
    const a = await mk("보기시험/활성", biz, "active");
    const r = await mk("보기시험/보관", biz, "retired");
    const s = await mk("보기시험/평가", "SG-91", "active");
    const ok = [`${a}/hwp-aaaa1111.png`, `${a}/biz1-image_001.jpg`, `${a}/imp77-image_002.png`];
    const no = [`${a}/imp88-image_003.png`, `${a}/hwp-bbbb2222.png`, `${a}/biz1-image_009.jpg`, `${a}/sub/biz1-image_001.jpg`, `${r}/hwp-aaaa1111.png`, `${r}/biz1-image_001.jpg`, `${s}/biz1-image_001.jpg`];
    await db.query("insert into storage.objects (bucket_id, name) select 'card-originals', unnest($1::text[])", [[...ok, ...no]]);
    const seen = (who: keyof typeof users, mark: string | null = TEST_WRITE_KEY) =>
      as(who, () => db.query<{ name: string }>("select name from storage.objects where bucket_id = 'card-originals' and name = any($1) order by name", [[...ok, ...no]]), mark).then((x) => x.rows.map((o) => o.name));
    try {
      assert.deepEqual(await call("inspector", a), [], "평가담당 지정 전 부서 담당자는 0행(과제 미지정)");
      assert.deepEqual(await seen("inspector"), [], "평가담당 지정 전 그림 0개");
      await grantEval("동반성장", "inspector");
      const rows = await call("inspector", a);
      assert.equal(rows.length, 1);
      assert.deepEqual(Object.keys(rows[0]), ["id", "uid", "task_no", "title", "team_name", "eval_unit_id", "data", "layout"], "반환 열 고정");
      assert.deepEqual([rows[0].id, rows[0].uid, rows[0].data, rows[0].layout], ["보기시험/활성", a, data, layout], "카드 표와 같은 값");
      assert.equal(await as("inspector", () => count("select 1 from public.cards where id = '보기시험/활성'")), 0, "카드 표 직접 읽기는 그대로 안 됨(RLS)");
      assert.deepEqual(await call("inspector", r), [], "보관 카드");
      assert.deepEqual(await call("inspector", s), [], "카드 트랙이 아닌 지표의 카드");
      assert.deepEqual(await call("inspector", "없는-uid"), [], "uid 꼴이 아니어도 오류 없이 0행");
      assert.deepEqual(await call("inspector", "00000000-0000-0000-0000-00000000abcd"), [], "없는 uid");
      assert.deepEqual(await call("license", a), [], "평가담당이 아닌 부서 담당자");
      assert.equal((await call("pmo", a)).length, 1, "성과관리팀");
      assert.equal((await call("admin", a)).length, 1, "관리자");
      await rejects(() => call("inspector", a, null), /앱 서버를 거친 요청만 받습니다/);
      await rejects(() => call("inspector", a, "틀린 표지"), /앱 서버를 거친 요청만 받습니다/);
      // 그림: 평가담당은 원장이 가리키는 것만, 표지 없으면 0개
      assert.deepEqual(await seen("inspector"), [...ok].sort(), "원장 그림만(배치 그림·원장 JSON 그림 칸 — 역슬래시 src 포함)");
      assert.deepEqual(await seen("inspector", null), [], "표지 없으면 0개(Storage API 직접 호출)");
      assert.deepEqual(await seen("license"), [], "평가담당 아님");
      const okOf = (name: string) => as("inspector", () => db.query<{ x: boolean }>("select private.eval_card_original_ok($1) as x", [name])).then((x) => x.rows[0].x);
      assert.equal(await okOf(`${a}/imp88-image_003.png`), false, "작성본에만 쓰일 수 있는 imp… 그림(원장이 안 가리킴)");
      assert.equal(await okOf(`${a}/imp77-image_002.png`), true, "원장에 반영된 imp… 그림");
      // 성과관리팀은 기존 정책(can_read_card) 그대로 — 그 카드 폴더 전부
      const pmoSeen = await seen("pmo");
      for (const n of [...ok, ...no.filter((x) => x.startsWith(`${a}/`))]) assert.ok(pmoSeen.includes(n), `성과관리팀: ${n}`);
      // 다른 평가구분 평가담당도(아무 평가구분), 평가담당에서 빠지면 다시 0
      await grantEval("기관장평가", "license");
      assert.deepEqual(await seen("license"), [...ok].sort());
      await db.query("delete from public.eval_managers where user_id = $1", [users.inspector]);
      assert.deepEqual(await seen("inspector"), [], "평가담당 해제");
      assert.deepEqual(await call("inspector", a), [], "평가담당 해제 — 0행");
      await db.exec("set role anon");
      try {
        await rejects(() => db.query("select * from public.eval_card_view('x')"), /permission denied/);
      } finally {
        await db.exec("reset role");
      }
    } finally {
      await db.query("delete from storage.objects where bucket_id = 'card-originals' and name = any($1)", [[...ok, ...no]]);
      await db.query("delete from public.cards where id like '보기시험/%'");
    }
  });
});

test("평가구분 자료 파일(eval_materials — 20261123140000): 그 평가구분 평가담당·관리자가 올리고 지우고, 성과관리팀은 읽기만, 다른 평가구분 평가담당·평가담당 아닌 부서 담당자는 읽지도 못함 — 넣기는 등록 칸만, 고치기는 읽은 글 칸과 표지 칸(근거·종류·판·기준일·평가내용·스캔·민감)만, 경로는 영문 꼴·행의 평가구분·지표와 같아야 하고, ②③⑤⑦은 숫자 근거로 못 켬(스캔본·그림 파일은 20261207120000부터 됨), 지표는 자료가 있으면 못 지움", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    const ins = "insert into public.eval_materials (kind, year, eval_unit_id, eval_no, storage_path, file_name, bytes, is_evidence, doc_type, created_by) values ($1, 2026, $2, $3, $4, '자료.pdf', 10, $5, $6, auth.uid()) returning id";
    const put = (who: keyof typeof users, kind: string, unit: string | null, path: string, o: { no?: number; evidence?: boolean; type?: number } = {}) =>
      as(who, () => db.query<{ id: string }>(ins, [kind, unit, o.no ?? 0, path, o.evidence ?? false, o.type ?? 1])).then((r) => r.rows[0].id);
    const sg1 = evPath("sg/SG-91", 1);
    await rejects(() => put("inspector", "동반성장", "SG-91", sg1), /row-level security/);
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    const f1 = await put("inspector", "동반성장", "SG-91", sg1, { no: 2, evidence: true });
    const f2 = await put("inspector", "동반성장", null, evPath("sg/common", 2, "hwpx"), { type: 2 });
    const f3 = await put("license", "기관장평가", "CE-91", evPath("ce/CE-91", 3));
    await put("admin", "동반성장", "SG-91", evPath("sg/SG-91", 7), { type: 7 });
    await rejects(() => put("inspector", "기관장평가", "CE-91", evPath("ce/CE-91", 4)), /row-level security/);
    await rejects(() => put("pmo", "동반성장", "SG-91", evPath("sg/SG-91", 5)), /row-level security/);
    await rejects(() => put("license", "동반성장", "SG-91", evPath("sg/SG-91", 6)), /row-level security/);
    assert.equal((await db.query<{ c: string; s: string }>("select created_by::text as c, parse_status as s from public.eval_materials where id = $1", [f1])).rows[0].c, users.inspector);
    // 읽기
    const read = async (who: keyof typeof users) => (await as(who, () => db.query<{ storage_path: string }>("select storage_path from public.eval_materials"))).rows.map((r) => r.storage_path).sort();
    assert.deepEqual(await read("inspector"), [sg1, evPath("sg/SG-91", 7), evPath("sg/common", 2, "hwpx")].sort(), "동반성장 평가담당은 동반성장 자료만(공통 포함)");
    assert.deepEqual(await read("license"), [evPath("ce/CE-91", 3)]);
    assert.equal((await read("pmo")).length, 4, "성과관리팀은 전부 읽음");
    assert.equal((await read("admin")).length, 4);
    // 열 권한: 넣기는 등록 칸만
    await rejects(() => as("inspector", () => db.query("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, parsed_text) values ('동반성장', 2026, 'SG-91', $1, 'a.pdf', 1, '글')", [evPath("sg/SG-91", 8)])), /permission denied/);
    await rejects(() => as("inspector", () => db.query("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, parse_status) values ('동반성장', 2026, 'SG-91', $1, 'a.pdf', 1, 'parsed')", [evPath("sg/SG-91", 8)])), /permission denied/);
    await rejects(() => as("inspector", () => db.query("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, created_at) values ('동반성장', 2026, 'SG-91', $1, 'a.pdf', 1, now())", [evPath("sg/SG-91", 8)])), /permission denied/);
    // 고치기: 읽은 글 칸·표지 칸은 되고, 나머지 칸은 권한 없음
    assert.equal((await as("inspector", () => db.query("update public.eval_materials set sha256 = 'x', parsed_text = '글', parse_status = 'parsed', parser_version = 'v', parsed_at = now(), parse_error = null, parsed_chars = 1 where id = $1", [f1]))).affectedRows, 1);
    assert.equal((await as("inspector", () => db.query("update public.eval_materials set is_evidence = false, doc_type = 4, edition = '2차', as_of = '2026-10-31', eval_no = 1, scanned = true, sensitive = true where id = $1", [f1]))).affectedRows, 1);
    for (const set of ["kind = '동반성장'", "year = 2027", "eval_unit_id = 'SG-91'", `storage_path = ${lit(sg1)}`, "file_name = 'b.pdf'", "mime_type = 'x'", "bytes = 1", "created_by = null", "created_at = now()", "id = gen_random_uuid()"]) {
      await rejects(() => as("inspector", () => db.query(`update public.eval_materials set ${set} where id = $1`, [f1])), /permission denied/);
    }
    assert.equal((await as("pmo", () => db.query("update public.eval_materials set edition = 'x' where id = $1", [f1]))).affectedRows, 0, "성과관리팀은 못 고침");
    assert.equal((await as("license", () => db.query("update public.eval_materials set edition = 'x' where id = $1", [f1]))).affectedRows, 0, "다른 평가구분");
    // 스캔본·그림 파일도 숫자 근거(20261207120000 — 판독 수치는 사람 확인 전까지 「확인 전」): 켜기가 되고, 앞 상태로 되돌림
    assert.equal((await as("inspector", () => db.query("update public.eval_materials set scanned = true, is_evidence = true, doc_type = 1 where id = $1", [f1]))).affectedRows, 1);
    assert.equal((await as("inspector", () => db.query("update public.eval_materials set is_evidence = false, doc_type = 4 where id = $1", [f1]))).affectedRows, 1);
    // 값 제약(postgres로 넣어도)
    const base = { kind: "동반성장", year: 2026, eval_unit_id: "SG-91" as string | null, eval_no: 0, storage_path: evPath("sg/SG-91", 9), file_name: "a.pdf", doc_type: 1, is_evidence: false, scanned: false };
    const rawIns = (over: Record<string, unknown>) => {
      const row = { ...base, ...over };
      const cols = Object.keys(row);
      return db.query(`insert into public.eval_materials (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
    };
    const viol = (over: Record<string, unknown>, re: RegExp) => rejects(() => rawIns(over), re);
    await viol({ eval_unit_id: "CE-91", storage_path: evPath("sg/CE-91", 10) }, /eval_materials_unit_kind/);
    for (const p of ["sg/SG-91/한글.pdf", evPath("sg/SG-91", 11, "PDF"), evPath("sg/SG-91", 11, "한글"), "sg/SG-91/" + "g".repeat(36) + ".pdf", evPath("sg/SG-91/x", 11), "sg/SG-91/a.pdf"]) {
      await viol({ storage_path: p }, /"eval_materials_path"/);
    }
    await viol({ storage_path: evPath("sg/common", 12) }, /eval_materials_path_owner/);
    await viol({ kind: "기관장평가", eval_unit_id: null, storage_path: evPath("sg/common", 13) }, /eval_materials_path_owner/);
    for (const t of [2, 3, 5, 7]) await viol({ doc_type: t, is_evidence: true }, /eval_materials_evidence/);
    // 스캔본 근거는 이제 됨(20261207120000) — 따로 넣었다 지움
    await rawIns({ doc_type: 1, is_evidence: true, scanned: true, storage_path: evPath("sg/SG-91", 98) });
    await db.query("delete from public.eval_materials where storage_path = $1", [evPath("sg/SG-91", 98)]);
    for (const t of [0, 8]) await viol({ doc_type: t }, /eval_materials_doc_type_check/);
    await viol({ eval_unit_id: null, storage_path: evPath("sg/common", 14), eval_no: 1 }, /eval_materials_common_slot/);
    await viol({ eval_no: -1 }, /eval_materials_eval_no_check/);
    await viol({ kind: "경영관리" }, /eval_materials_kind_check/);
    await viol({ eval_unit_id: "SG-999", storage_path: evPath("sg/SG-999", 15) }, /foreign key/);
    await viol({ storage_path: sg1 }, /duplicate key/);
    for (const [i, t] of [1, 4, 6].entries()) await rawIns({ doc_type: t, is_evidence: true, storage_path: evPath("sg/SG-91", 20 + i) });
    const d = (await db.query<Record<string, unknown>>("select is_evidence, scanned, sensitive, eval_no, parse_status from public.eval_materials where storage_path = $1", [evPath("sg/SG-91", 7)])).rows[0];
    assert.deepEqual({ ...d }, { is_evidence: false, scanned: false, sensitive: false, eval_no: 0, parse_status: "pending" }, "기본값: 근거 아님·원본·민감 아님·지표 전체·안 읽음");
    // 지우기
    assert.equal((await as("pmo", () => db.query("delete from public.eval_materials where id = $1", [f2]))).affectedRows, 0);
    assert.equal((await as("license", () => db.query("delete from public.eval_materials where id = $1", [f2]))).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("delete from public.eval_materials where id = $1", [f2]))).affectedRows, 1);
    assert.equal((await as("admin", () => db.query("delete from public.eval_materials where id = $1", [f3]))).affectedRows, 1, "관리자");
    // 지표는 자료가 있으면 못 지움(restrict)
    await rejects(() => db.query("delete from public.eval_units where id = 'SG-91'"), /foreign key/);
    // 평가담당이 풀리면 읽지도 못함(행은 그대로)
    await db.query("delete from public.eval_managers where user_id = $1", [users.inspector]);
    assert.deepEqual(await read("inspector"), []);
  });
});

test("평가구분 자료 「AI에 보내지 않음」(ai_excluded — 20261125200000): 기본 false, 그 평가구분 평가담당·관리자만 넣고 고침(성과관리팀·다른 평가구분·부서 담당자는 못 함), 표지 없으면 거절, 숫자 근거와 함께 켜지 못함(check), 확정된 지표 초안의 근거 파일은 누구도 못 켜고 풀면 켬", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    const ins = (who: keyof typeof users, n: number, o: { excluded?: boolean; evidence?: boolean; mark?: string | null } = {}) =>
      as(
        who,
        () =>
          db.query<{ id: string }>(
            "insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, is_evidence, ai_excluded) values ('동반성장', 2026, 'SG-91', $1, 'a.pdf', 1, $2, $3) returning id",
            [evPath("sg/SG-91", n), o.evidence ?? false, o.excluded ?? true],
          ),
        o.mark === undefined ? TEST_WRITE_KEY : o.mark,
      ).then((r) => r.rows[0].id);
    const set = (who: keyof typeof users, id: string, v: boolean, mark: string | null = TEST_WRITE_KEY) => as(who, () => db.query("update public.eval_materials set ai_excluded = $2 where id = $1", [id, v]), mark).then((r) => r.affectedRows ?? 0);
    const get = async (id: string) => (await db.query<{ v: boolean }>("select ai_excluded as v from public.eval_materials where id = $1", [id])).rows[0].v;
    // 넣기
    const own = await ins("inspector", 71);
    assert.equal(await get(own), true);
    await ins("admin", 72);
    for (const who of ["pmo", "license"] as const) await rejects(() => ins(who, 73), /row-level security/);
    for (const mark of [null, "", "wrong"]) await rejects(() => ins("inspector", 74, { mark }), /row-level security/);
    await rejects(() => ins("inspector", 75, { evidence: true }), /eval_materials_ai_excluded/);
    const f = (await db.query<{ id: string; v: boolean }>("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, is_evidence) values ('동반성장', 2026, 'SG-91', $1, 'b.pdf', 1, true) returning id, ai_excluded as v", [evPath("sg/SG-91", 76)])).rows[0];
    assert.equal(f.v, false, "기본은 AI에 보냄(옛 코드의 넣기도 그대로)");
    // 고치기
    for (const who of ["inspector", "admin"] as const) await rejects(() => set(who, f.id, true), /eval_materials_ai_excluded/);
    await rejects(() => db.query("update public.eval_materials set ai_excluded = true where id = $1", [f.id]), /eval_materials_ai_excluded/);
    assert.equal(await set("pmo", own, false), 0, "성과관리팀은 보기만");
    assert.equal(await set("license", own, false), 0, "다른 평가구분 평가담당");
    for (const mark of [null, "", "wrong"]) await rejects(() => set("inspector", own, false, mark), /row-level security/);
    assert.equal(await get(own), true);
    assert.equal((await as("inspector", () => db.query("update public.eval_materials set ai_excluded = true, is_evidence = false where id = $1", [f.id]))).affectedRows, 1, "근거를 함께 끄면 켬");
    assert.equal(await set("inspector", f.id, false), 1);
    assert.equal(await set("admin", f.id, false), 1, "관리자");
    await db.query("delete from public.eval_managers where user_id = $1 and kind = '기관장평가'", [users.license]);
    assert.equal(await set("license", own, false), 0, "평가담당이 아닌 부서 담당자");
    await rejects(() => ins("license", 77), /row-level security/);
    // 확정한 지표의 근거 파일: 켜고 끄기도 잠김(근거가 아닌 파일은 됨), 풀면 다시 됨
    await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2026, $1::jsonb)", [JSON.stringify({ version: 3, blocks: [], sources: [{ kind: "eval", id: f.id, name: "b.pdf" }] })]);
    await as("inspector", () => db.query("select public.eval_unit_confirm('SG-91', 2026, true)"));
    for (const who of ["inspector", "admin"] as const) assert.equal(await set(who, f.id, true), 0, `${who}: 확정본 근거`);
    assert.equal(await get(f.id), false);
    assert.equal(await set("inspector", own, false), 1, "확정본 근거가 아닌 파일");
    await as("admin", () => db.query("select public.eval_unit_confirm('SG-91', 2026, false)"));
    assert.equal(await set("inspector", f.id, true), 1);
  });
});

test("평가구분 자료 범위(unit_ids — 20261127110000): 기본 null(옛 꼴 넣기 그대로), 그 평가구분 평가담당·관리자만 넣고 고침(성과관리팀·다른 평가구분 평가담당 거절·0행, 표지 없으면 거절), 다른 평가구분·없는 지표·중복은 트리거가, null 원소·다차원·접두·60개 초과는 check가 거절, {}(공통) 허용, 평가내용 번호는 범위가 지표 하나일 때만, 확정된 지표 초안의 근거 파일은 범위도 못 고치고 풀면 고침", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    await db.exec("insert into public.eval_units (id, track, name, sort) values ('SG-92', '동반성장', '더미 지표 둘', 92)");
    try {
      await grantEval("동반성장", "inspector");
      await grantEval("기관장평가", "license");
      /** 넣기(올린 자리 SG-91 또는 공통) — units는 unit_ids 값 */
      const ins = (who: keyof typeof users, n: number, units: Array<string | null> | null, o: { home?: string | null; no?: number; mark?: string | null } = {}) => {
        const home = o.home === undefined ? "SG-91" : o.home;
        return as(
          who,
          () => db.query<{ id: string }>("insert into public.eval_materials (kind, year, eval_unit_id, eval_no, storage_path, file_name, doc_type, unit_ids) values ('동반성장', 2026, $1, $2, $3, 'a.pdf', 1, $4) returning id", [home, o.no ?? 0, evPath(home ? `sg/${home}` : "sg/common", n), units]),
          o.mark === undefined ? TEST_WRITE_KEY : o.mark,
        ).then((r) => r.rows[0].id);
      };
      const set = (who: keyof typeof users, id: string, units: string[] | null, mark: string | null = TEST_WRITE_KEY) => as(who, () => db.query("update public.eval_materials set unit_ids = $2 where id = $1", [id, units]), mark).then((r) => r.affectedRows ?? 0);
      const get = async (id: string) => (await db.query<{ v: string[] | null }>("select unit_ids as v from public.eval_materials where id = $1", [id])).rows[0].v;
      // 옛 꼴(칸 없이 넣기 — db:push 뒤 배포 전의 옛 코드)은 null = 예전 뜻
      const legacy = (await db.query<{ id: string; v: unknown }>("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type) values ('동반성장', 2026, 'SG-91', $1, 'b.pdf', 1) returning id, unit_ids as v", [evPath("sg/SG-91", 80)])).rows[0];
      assert.equal(legacy.v, null, "기본 null");
      // 넣기: 평가담당·관리자, 여러 지표·공통({})
      const multi = await ins("inspector", 81, ["SG-91", "SG-92"]);
      assert.deepEqual(await get(multi), ["SG-91", "SG-92"]);
      const common = await ins("admin", 82, [], { home: "SG-91" });
      assert.deepEqual(await get(common), [], "{} = 평가구분 공통(올린 자리가 지표여도)");
      for (const who of ["pmo", "license"] as const) await rejects(() => ins(who, 83, ["SG-91"]), /row-level security/);
      for (const mark of [null, "wrong"]) await rejects(() => ins("inspector", 84, ["SG-91"], { mark }), /row-level security/);
      // 트리거: 다른 평가구분 지표·없는 지표·중복
      await rejects(() => ins("inspector", 85, ["CE-91"]), /이 평가구분\(동반성장\)의 지표가 아닙니다/);
      await rejects(() => ins("inspector", 86, ["SG-91", "SG-999"]), /이 평가구분\(동반성장\)의 지표가 아닙니다/);
      await rejects(() => ins("inspector", 87, ["SG-92", "SG-92"]), /같은 지표가 두 번/);
      // check: null 원소·다차원(트리거를 지나도), 접두·60개 초과(트리거를 끈 직접 연결로 check만)
      await rejects(() => ins("inspector", 88, ["SG-91", null]), /eval_materials_unit_ids/);
      await rejects(() => db.query("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, unit_ids) values ('동반성장', 2026, 'SG-91', $1, 'a.pdf', 1, '{{SG-91},{SG-92}}')", [evPath("sg/SG-91", 89)]), /eval_materials_unit_ids/);
      await db.exec("set session_replication_role = replica");
      try {
        for (const [n, units] of [[90, ["CE-91"]], [91, ["sg-91"]], [92, ["SG-91 "]], [93, Array.from({ length: 61 }, (_, i) => `SG-${i + 1}`)]] as const) {
          await rejects(() => db.query("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, unit_ids) values ('동반성장', 2026, 'SG-91', $1, 'a.pdf', 1, $2)", [evPath("sg/SG-91", n), units]), /eval_materials_unit_ids/);
        }
      } finally {
        await db.exec("set session_replication_role = default");
      }
      // 평가내용 번호: 범위가 지표 하나(또는 옛 꼴 — 올린 자리 하나)일 때만, 공통 자리는 예전 check가 막음
      await rejects(() => ins("inspector", 94, ["SG-91", "SG-92"], { no: 1 }), /eval_materials_units_slot/);
      await rejects(() => ins("inspector", 95, [], { no: 1 }), /eval_materials_units_slot/);
      await ins("inspector", 96, ["SG-92"], { no: 1 });
      await ins("inspector", 97, null, { no: 2 });
      await rejects(() => ins("inspector", 98, ["SG-91"], { home: null, no: 1 }), /eval_materials_common_slot/);
      // 고치기: 평가담당·관리자만, 표지 필요, 트리거도 걸림, null로 되돌림
      assert.equal(await set("inspector", legacy.id, ["SG-92"]), 1);
      assert.deepEqual(await get(legacy.id), ["SG-92"]);
      assert.equal(await set("admin", legacy.id, []), 1, "관리자");
      assert.equal(await set("pmo", legacy.id, ["SG-91"]), 0, "성과관리팀은 보기만");
      assert.equal(await set("license", legacy.id, ["SG-91"]), 0, "다른 평가구분 평가담당");
      for (const mark of [null, "wrong"]) await rejects(() => set("inspector", legacy.id, ["SG-91"], mark), /row-level security/);
      await rejects(() => set("inspector", legacy.id, ["SG-91", "SG-91"]), /같은 지표가 두 번/);
      assert.deepEqual(await get(legacy.id), []);
      assert.equal(await set("inspector", legacy.id, null), 1, "예전 뜻으로 되돌림");
      assert.equal(await get(legacy.id), null);
      // 확정한 지표의 근거 파일: 범위도 잠김(근거가 아닌 파일은 됨), 풀면 다시 됨
      await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2026, $1::jsonb)", [JSON.stringify({ version: 3, blocks: [], sources: [{ kind: "eval", id: multi, name: "a.pdf" }] })]);
      await as("inspector", () => db.query("select public.eval_unit_confirm('SG-91', 2026, true)"));
      for (const who of ["inspector", "admin"] as const) assert.equal(await set(who, multi, ["SG-91"]), 0, `${who}: 확정본 근거`);
      assert.deepEqual(await get(multi), ["SG-91", "SG-92"]);
      assert.equal(await set("inspector", common, ["SG-92"]), 1, "확정본 근거가 아닌 파일");
      await as("admin", () => db.query("select public.eval_unit_confirm('SG-91', 2026, false)"));
      assert.equal(await set("inspector", multi, ["SG-91"]), 1);
    } finally {
      await db.exec(`
        update public.eval_unit_drafts set confirmed_at = null, confirmed_by = null where confirmed_at is not null;
        delete from public.eval_materials;
        delete from public.eval_units where id = 'SG-92';
      `);
    }
  });
});

test("보고서 추가자료 잠금(20261125201000): 작성 전·작성 중은 팀·성과관리팀·관리자가 지우고, 제출·승인은 부서·성과관리팀·관리자 누구도 행·저장소 객체를 못 지움, 되돌리면 다시 지움 — 남의 부서·표지 없음은 늘 거절, 보고서 삭제(연쇄)·서비스 키는 막지 않음", { skip: NO_SEED_CARDS }, async () => {
  await withReportFixture(async ({ mine }) => {
    const objs: string[] = [];
    let n = 0;
    const add = async (report: number) => {
      const path = `${report}/lock-${++n}.pdf`;
      const id = (await db.query<{ id: string }>("insert into public.report_materials (report_id, storage_path, file_name, uploaded_by) values ($1, $2, 'a.pdf', $3) returning id", [report, path, users.inspector])).rows[0].id;
      await db.query("insert into storage.objects (bucket_id, name) values ('report-materials', $1)", [path]);
      objs.push(path);
      return { id, path };
    };
    const delRow = (who: keyof typeof users, id: string, mark: string | null = TEST_WRITE_KEY) => as(who, () => db.query("delete from public.report_materials where id = $1", [id]), mark).then((r) => r.affectedRows ?? 0);
    const delObj = (who: keyof typeof users, path: string, mark: string | null = TEST_WRITE_KEY) => as(who, () => db.query("delete from storage.objects where bucket_id = 'report-materials' and name = $1", [path]), mark).then((r) => r.affectedRows ?? 0);
    const locked = async () => (await db.query<{ l: boolean }>("select private.report_materials_locked($1) as l", [mine])).rows[0].l;
    const status = (s: string) => db.query("update public.reports set status = $2 where id = $1", [mine, s]);
    try {
      // 다른 부서 담당자(license)는 어느 상태에서도 0행
      const cases: Array<[string, boolean, Array<keyof typeof users>]> = [
        ["preparing", false, ["inspector", "pmo", "admin"]],
        ["drafting", false, ["inspector", "pmo", "admin"]],
        ["submitted", true, []],
        ["approved", true, []],
      ];
      for (const [s, lock, can] of cases) {
        await status(s);
        assert.equal(await locked(), lock, s);
        for (const who of ["inspector", "license", "pmo", "admin"] as const) {
          const m = await add(mine);
          const want = can.includes(who) ? 1 : 0;
          for (const mark of [null, "wrong"]) assert.deepEqual([await delRow(who, m.id, mark), await delObj(who, m.path, mark)], [0, 0], `${s} ${who} 표지 없음`);
          assert.equal(await delObj(who, m.path), want, `${s} ${who} 파일`);
          assert.equal(await delRow(who, m.id), want, `${s} ${who} 행`);
        }
      }
      // 작성 중으로 되돌리면(승인 취소) 다시 지움
      await status("drafting");
      const back = await add(mine);
      assert.deepEqual([await delObj("inspector", back.path), await delRow("inspector", back.id)], [1, 1]);
      // 제출·승인이어도 읽은 글 고치기(서버가 채움)·읽기는 그대로, 서비스 키·보고서 연쇄 삭제는 막지 않음
      await status("approved");
      const keep = await add(mine);
      assert.equal(await as("pmo", () => count("select 1 from public.report_materials where id = $1", [keep.id])), 1);
      await db.exec("set role service_role");
      try {
        assert.equal((await db.query("delete from public.report_materials where id = $1", [keep.id])).affectedRows, 1, "서비스 키");
      } finally {
        await db.exec("reset role");
      }
      const team = await teamId("검사기획팀");
      const r2 = (await db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, status) values ('BZ-1', 2037, $1, 'preparing') returning id", [team])).rows[0].id;
      const c = await add(r2);
      await db.query("update public.reports set status = 'approved' where id = $1", [r2]);
      await db.query("delete from public.reports where id = $1", [r2]);
      assert.equal(await count("select 1 from public.report_materials where id = $1", [c.id]), 0, "보고서를 지우면 추가자료 행도 연쇄로 지워짐");
      // 경로에 보고서 번호가 없는 객체(꼴이 틀림)는 판정이 null — 지우지 못함
      await db.query("insert into storage.objects (bucket_id, name) values ('report-materials', 'x/lock.pdf')");
      objs.push("x/lock.pdf");
      assert.equal(await delObj("license", "x/lock.pdf"), 0);
    } finally {
      await db.query("delete from storage.objects where bucket_id = 'report-materials' and name = any($1)", [objs]);
    }
  });
});

test("평가구분 확정본 근거 파일 잠금(20261123140000 — D6): 확정된 지표 초안의 spec.sources·outline.sources에 든 자료는 평가담당·관리자·직접 연결·서비스 키 누구도 지우지 못하고(행 — 트리거, 저장소 객체 — 정책) 읽은 글·표지 칸도 못 고침, 공통 자료도 같음, 근거가 아닌 자료·확정 전 초안의 근거는 지움, 확정을 풀면 다시 지움", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    await grantEval("동반성장", "inspector");
    const mk = async (unit: string | null, n: number) => {
      const path = evPath(unit ? `sg/${unit}` : "sg/common", n);
      const id = (await db.query<{ id: string }>("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, is_evidence) values ('동반성장', 2026, $1, $2, 'a.pdf', 1, true) returning id", [unit, path])).rows[0].id;
      await db.query("insert into storage.objects (bucket_id, name) values ('eval-materials', $1)", [path]);
      return { id, path };
    };
    const f = { spec: await mk("SG-91", 31), outline: await mk("SG-91", 32), common: await mk(null, 33), free: await mk("SG-91", 34) };
    await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec, outline, outline_status) values ('SG-91', 2026, $1::jsonb, $2::jsonb, 'approved')", [
      JSON.stringify({ version: 3, blocks: [], sources: [{ kind: "eval", id: f.spec.id, name: "a.pdf" }, { kind: "eval", id: f.common.id, name: "공통" }] }),
      JSON.stringify({ version: 1, blocks: [], sources: { card: [], report: [], prior: [], eval: [f.outline.id] } }),
    ]);
    const isLocked = async (path: string) => (await db.query<{ l: boolean }>("select private.eval_material_locked($1) as l", [path])).rows[0].l;
    const delRow = (who: keyof typeof users, id: string) => as(who, () => db.query("delete from public.eval_materials where id = $1", [id])).then((r) => r.affectedRows ?? 0);
    const delObj = (who: keyof typeof users, path: string) => as(who, () => db.query("delete from storage.objects where bucket_id = 'eval-materials' and name = $1", [path])).then((r) => r.affectedRows ?? 0);
    const confirm = (who: keyof typeof users, on: boolean) => as(who, () => db.query("select public.eval_unit_confirm('SG-91', 2026, $1)", [on]));
    const locked = /확정된 지표 초안의 근거 파일/;
    assert.deepEqual([await isLocked(f.spec.path), await isLocked(f.outline.path), await isLocked(f.common.path)], [false, false, false], "확정 전에는 근거 목록에 있어도 잠기지 않음");
    await confirm("inspector", true);
    for (const k of ["spec", "outline", "common"] as const) {
      assert.equal(await isLocked(f[k].path), true, `${k} 잠김`);
      for (const who of ["inspector", "admin"] as const) {
        await rejects(() => delRow(who, f[k].id), locked);
        assert.equal(await delObj(who, f[k].path), 0, `${who} ${k} 파일`);
        assert.equal((await as(who, () => db.query("update public.eval_materials set parsed_text = '바뀜', parse_status = 'parsed' where id = $1", [f[k].id]))).affectedRows, 0, `${who} ${k} 읽은 글`);
        assert.equal((await as(who, () => db.query("update public.eval_materials set is_evidence = false where id = $1", [f[k].id]))).affectedRows, 0, `${who} ${k} 표지 칸`);
      }
      await rejects(() => db.query("delete from public.eval_materials where id = $1", [f[k].id]), locked);
      await db.exec("set role service_role");
      try {
        await rejects(() => db.query("delete from public.eval_materials where id = $1", [f[k].id]), locked);
      } finally {
        await db.exec("reset role");
      }
    }
    assert.equal(await isLocked(f.free.path), false, "근거 목록에 없는 자료");
    assert.equal(await delObj("inspector", f.free.path), 1);
    assert.equal(await delRow("inspector", f.free.id), 1);
    // 확정을 풀면(관리자가 풀어도) 다시 지우고 고침
    await confirm("admin", false);
    assert.equal(await delObj("inspector", f.spec.path), 1);
    assert.equal(await delRow("inspector", f.spec.id), 1);
    assert.equal((await as("inspector", () => db.query("update public.eval_materials set parsed_text = '다시' where id = $1", [f.outline.id]))).affectedRows, 1, "풀면 읽은 글도 다시 씀");
  });
});

test("평가구분 자료 저장소 객체(eval-materials — 20261123140000): 비공개 버킷, 경로 첫 폴더(ce·sg) = 평가구분 — 그 평가구분 평가담당·관리자만 넣고 지우고, 성과관리팀·평가담당은 읽고, 다른 평가구분·평가담당 아닌 부서 담당자는 못 읽음, 경로 꼴(영문·uuid·소문자 확장자·지표 접두)이 틀리면 거절", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    assert.deepEqual({ ...(await db.query<Record<string, unknown>>("select public, file_size_limit::int as lim from storage.buckets where id = 'eval-materials'")).rows[0] }, { public: false, lim: 52428800 });
    const put = (who: keyof typeof users, name: string) => as(who, () => db.query("insert into storage.objects (bucket_id, name) values ('eval-materials', $1)", [name]));
    const n = (who: keyof typeof users) => as(who, () => count("select 1 from storage.objects where bucket_id = 'eval-materials'"));
    const sgPath = evPath("sg/SG-91", 41);
    await rejects(() => put("inspector", sgPath), /row-level security/);
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    await put("inspector", sgPath);
    await put("inspector", evPath("sg/common", 42));
    await put("license", evPath("ce/CE-91", 43));
    await put("admin", evPath("ce/common", 44));
    for (const bad of [evPath("ce/CE-91", 45), "sg/SG-91/한글.pdf", evPath("sg/SG-91", 46, "PDF"), evPath("sg/CE-91", 47), evPath("SG/SG-91", 48), evPath("sg", 49), evPath("sg/SG-91/x", 50), "sg/SG-91/" + "g".repeat(36) + ".pdf"]) {
      await rejects(() => put("inspector", bad), /row-level security/);
    }
    await rejects(() => put("pmo", evPath("sg/SG-91", 51)), /row-level security/);
    assert.equal(await n("inspector"), 2, "동반성장 평가담당: 동반성장 객체만");
    assert.equal(await n("license"), 2, "기관장평가 평가담당: 기관장평가 객체만");
    assert.equal(await n("pmo"), 4);
    assert.equal(await n("admin"), 4);
    const del = (who: keyof typeof users, name: string) => as(who, () => db.query("delete from storage.objects where bucket_id = 'eval-materials' and name = $1", [name])).then((r) => r.affectedRows ?? 0);
    assert.equal(await del("license", sgPath), 0);
    assert.equal(await del("pmo", sgPath), 0);
    assert.equal(await del("inspector", sgPath), 1);
    await db.query("delete from public.eval_managers where user_id = $1", [users.license]);
    assert.equal(await n("license"), 0, "평가담당이 풀리면 못 읽음");
  });
});

test("앱 서버 경유 표지 — 평가구분 초안·자료(20261123120000·20261123130000·20261123140000): 표지 없음·빈 값·틀린 값이면 평가담당·관리자도 지표 초안·자료 파일·저장소 객체 넣기·고치기·지우기와 rpc 셋(확정·이력·원장)이 막히고 읽기는 그대로, 맞는 표지면 위 규칙대로", { skip: NO_SEED_CARDS }, async () => {
  await withEvalDrafts(async () => {
    await grantEval("동반성장", "inspector");
    const sp = lit(EVAL_SPEC(0));
    const p = (k: number) => lit(evPath("sg/SG-91", k));
    const cases: MarkCase[] = [
      {
        name: "지표 초안(평가담당)", table: "eval_unit_drafts", who: "inspector",
        setup: `insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2026, ${sp})`,
        insert: `insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2027, ${sp})`,
        update: "update public.eval_unit_drafts set model = 'm' where eval_unit_id = 'SG-91'",
        del: "delete from public.eval_unit_drafts where eval_unit_id = 'SG-91'",
        cleanup: "delete from public.eval_unit_drafts where eval_unit_id = 'SG-91'",
      },
      {
        name: "자료 파일(평가담당)", table: "eval_materials", who: "inspector",
        setup: `insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type) values ('동반성장', 2026, 'SG-91', ${p(61)}, 'a.pdf', 1)`,
        insert: `insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type) values ('동반성장', 2026, 'SG-91', ${p(62)}, 'b.pdf', 1)`,
        update: "update public.eval_materials set edition = '판' where kind = '동반성장'",
        del: "delete from public.eval_materials where kind = '동반성장'",
        cleanup: "delete from public.eval_materials where kind = '동반성장'",
      },
      {
        name: "자료 저장소 객체(평가담당)", table: "storage.objects", who: "inspector",
        setup: `insert into storage.objects (bucket_id, name) values ('eval-materials', ${p(63)})`,
        insert: `insert into storage.objects (bucket_id, name) values ('eval-materials', ${p(64)})`,
        del: "delete from storage.objects where bucket_id = 'eval-materials'",
        cleanup: "delete from storage.objects where bucket_id = 'eval-materials'",
      },
    ];
    for (const k of cases) await checkMarkCase(k);
    for (const t of ["eval_unit_drafts", "eval_unit_draft_versions", "eval_unit_draft_edits", "eval_materials"]) await sameReadsWithoutMark(t);
    await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2026, $1::jsonb)", [EVAL_SPEC(0)]);
    const edit = JSON.stringify([{ block_index: 0, kind: "edit", before: {}, after: {} }]);
    for (const who of ["inspector", "admin"] as const) {
      for (const bad of [null, "", "wrong"]) {
        await rejects(() => as(who, () => db.query("select public.eval_unit_confirm('SG-91', 2026, true)"), bad), /앱 서버를 거친 요청만/);
        await rejects(() => as(who, () => db.query("select public.eval_unit_draft_edit_add('SG-91', 2026, $1::jsonb)", [edit]), bad), /앱 서버를 거친 요청만/);
        await rejects(() => as(who, () => db.query("select * from public.eval_card_ledgers()"), bad), /앱 서버를 거친 요청만/);
      }
    }
    assert.equal(await count("select 1 from public.eval_unit_drafts where confirmed_at is not null"), 0, "표지 없는 확정은 아무것도 바꾸지 않음");
    assert.equal(await count("select 1 from public.eval_unit_draft_edits"), 0);
    // 맞는 표지면 위 규칙대로
    await as("inspector", () => db.query("select public.eval_unit_confirm('SG-91', 2026, true)"));
    assert.equal(await count("select 1 from public.eval_unit_drafts where confirmed_at is not null"), 1);
  });
});

test("카드 작성본 판 기록(card_version_edits — 20261127100000): 작성본 시작·data가 바뀐 저장마다 전후 내용, 같은 사람 10분 안 직접 고침만 한 행, 채우기·다른 사람·10분 뒤는 새 행, data가 같으면 기록 없음, 스크립트는 고친 사람 null, 작성본 삭제면 연쇄", { skip: NO_SEED_CARDS }, async () => {
  const free = (team: string) =>
    db.query<{ id: string }>(
      "select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = $1 and c.status = 'active' and not exists (select 1 from public.card_versions v where v.card_id = c.id and v.status in ('draft', 'submitted')) order by c.id limit 1",
      [team],
    ).then((r) => r.rows[0].id);
  const own = await free("검사기획팀");
  const edits = (versionId: number) =>
    db.query<{ id: number; summary: string; edited_by: string | null; before: { a?: number }; after: { a?: number }; card_id: string }>(
      "select id, summary, edited_by::text, before, after, card_id from public.card_version_edits where version_id = $1 order by id", [versionId],
    ).then((r) => r.rows);
  const save = (who: keyof typeof users, id: number, a: number, note: string | null) =>
    as(who, () => db.query("update public.card_versions set data = data || jsonb_build_object('a', $2::int), edit_note = $3 where id = $1", [id, a, note]));

  // 작성본 시작(요약 없음 — 옛 앱): before = base, after = data, 고친 사람 = 본인
  const id = (await as("inspector", () =>
    db.query<{ id: number }>(`insert into public.card_versions (card_id, period, version, status, data, base, created_by) values ($1, '2040-01', 1, 'draft', ${DRAFT_IDS} || '{"a":1}', ${DRAFT_IDS} || '{"a":0}', $2) returning id`, [own, users.inspector]),
  )).rows[0].id;
  let rows = await edits(id);
  assert.deepEqual(rows.map((r) => [r.summary, r.edited_by, r.before.a, r.after.a, r.card_id]), [["작성본 시작", users.inspector, 0, 1, own]]);

  // 직접 고침: 새 행(앞 행은 시작) → 10분 안 같은 사람·같은 요약은 그 행의 after만(before는 묶음 시작 전)
  await save("inspector", id, 2, "직접 고침");
  await save("inspector", id, 3, "직접 고침");
  rows = await edits(id);
  assert.deepEqual(rows.map((r) => [r.summary, r.before.a, r.after.a]), [["작성본 시작", 0, 1], ["직접 고침", 1, 3]], "직접 고침 두 번은 한 행");
  // data가 같은 저장·상태만 바꾸기는 기록 없음
  await save("inspector", id, 3, "직접 고침");
  await as("inspector", () => db.query("update public.card_versions set note = null where id = $1", [id]));
  assert.equal((await edits(id)).length, 2, "data가 같으면 기록 없음");

  // 일 단위 요약(채우기·AI 반영)은 같은 요약이어도 늘 새 행, 그 뒤 직접 고침도 새 행
  await save("inspector", id, 4, "작성본 채우기: a.hwp (Do)");
  await save("inspector", id, 5, "작성본 채우기: a.hwp (Do)");
  await save("inspector", id, 6, "AI 작성지원 제안 반영");
  await save("inspector", id, 7, "AI 작성지원 제안 반영");
  await save("inspector", id, 8, "직접 고침");
  rows = await edits(id);
  assert.deepEqual(rows.slice(2).map((r) => [r.summary, r.before.a, r.after.a]), [
    ["작성본 채우기: a.hwp (Do)", 3, 4],
    ["작성본 채우기: a.hwp (Do)", 4, 5],
    ["AI 작성지원 제안 반영", 5, 6],
    ["AI 작성지원 제안 반영", 6, 7],
    ["직접 고침", 7, 8],
  ]);
  // 10분이 지나면(마지막 저장부터) 새 행, 다른 사람(성과관리팀)도 새 행
  await db.query("update public.card_version_edits set edited_at = now() - interval '11 minutes' where id = $1", [rows.at(-1)!.id]);
  await save("inspector", id, 9, "직접 고침");
  await save("pmo", id, 10, "직접 고침");
  // 요약 없이 data만(edit_note를 비운 저장 — 옛 앱 + 새 DB) → 「작성본 저장」(합치기 대상)
  await save("inspector", id, 11, null);
  await save("inspector", id, 12, null);
  rows = await edits(id);
  assert.deepEqual(rows.slice(7).map((r) => [r.summary, r.edited_by, r.before.a, r.after.a]), [
    ["직접 고침", users.inspector, 8, 9],
    ["직접 고침", users.pmo, 9, 10],
    ["작성본 저장", users.inspector, 10, 12],
  ]);
  // 스크립트(서비스 키·postgres — auth.uid() 없음)의 저장도 남고 고친 사람은 null, 합치지 않음
  await db.query("update public.card_versions set data = data || '{\"a\":13}', edit_note = '직접 고침' where id = $1", [id]);
  await db.query("update public.card_versions set data = data || '{\"a\":14}', edit_note = '직접 고침' where id = $1", [id]);
  rows = await edits(id);
  assert.deepEqual(rows.slice(-2).map((r) => [r.edited_by, r.after.a]), [[null, 13], [null, 14]]);
  // 요약 길이 상한(500자 — 트리거가 아니라 작성본 열 제약)
  await rejects(() => save("inspector", id, 15, "가".repeat(501)), /card_versions_edit_note_len/);
  // 앱 밖 직접 저장(표지 없음)은 작성본 정책이 거절 → 기록도 없음
  const n = (await edits(id)).length;
  await rejects(() => as("inspector", () => db.query("update public.card_versions set data = data || '{\"a\":16}' where id = $1", [id]), null), /row-level security|0 rows/);
  assert.equal((await edits(id)).length, n, "거절된 저장은 기록을 남기지 않음");

  // 작성본을 지우면(부서 — 작성 중) 그 기록도 연쇄로 지워짐
  await as("inspector", () => db.query("delete from public.card_versions where id = $1", [id]));
  assert.equal(await count("select 1 from public.card_version_edits where version_id = $1", [id]), 0, "작성본 삭제 연쇄");
});

test("카드 작성본 판 기록 권한: 부서 담당자는 지정된 자기 과제 기록만 읽고(다른 팀·지정 빠짐은 0행), 성과관리팀은 전부, 누구도 기록 표에 직접 넣기·고치기·지우기 못 함, 비로그인 불가", { skip: NO_SEED_CARDS }, async () => {
  const free = (team: string) =>
    db.query<{ id: string }>(
      "select c.id from public.cards c join public.teams t on t.id = c.team_id where t.name = $1 and c.status = 'active' and not exists (select 1 from public.card_versions v where v.card_id = c.id and v.status in ('draft', 'submitted')) order by c.id limit 1",
      [team],
    ).then((r) => r.rows[0].id);
  const own = await free("검사기획팀");
  const other = await free("자격기획팀");
  const ids: number[] = [];
  for (const [user, card] of [["inspector", own], ["license", other]] as const) {
    const id = (await as(user, () => db.query<{ id: number }>(`insert into public.card_versions (card_id, period, version, status, data, edit_note) values ($1, '2040-02', 1, 'draft', ${DRAFT_IDS}, '작성본 시작(직접 고침)') returning id`, [card]))).rows[0].id;
    await as(user, () => db.query("update public.card_versions set data = data || '{\"a\":1}', edit_note = '직접 고침' where id = $1", [id]));
    ids.push(id);
  }
  const read = (user: keyof typeof users) =>
    as(user, () => db.query<{ card_id: string }>("select distinct card_id from public.card_version_edits where version_id = any($1::bigint[]) order by card_id", [ids])).then((r) => r.rows.map((x) => x.card_id));
  assert.deepEqual(await read("inspector"), [own], "부서는 자기 과제 기록만");
  assert.deepEqual(await read("license"), [other]);
  assert.deepEqual(await read("pmo"), [own, other].sort(), "성과관리팀은 전부");
  assert.deepEqual(await read("admin"), [own, other].sort());
  // 시작 기록의 요약은 앱이 실은 값
  assert.equal((await db.query<{ summary: string }>("select summary from public.card_version_edits where version_id = $1 order by id limit 1", [ids[0]])).rows[0].summary, "작성본 시작(직접 고침)");
  // 지정이 빠진 과제는 같은 팀이어도 기록을 못 읽음(카드 읽기와 같은 판정)
  await db.query("delete from public.card_assignees where card_id = $1", [own]);
  try {
    assert.deepEqual(await read("inspector"), [], "지정이 빠지면 기록도 안 보임");
  } finally {
    await assignTeams();
  }
  // 사용자 쓰기는 표 권한에서 거절(트리거만 씀) — 표지가 있어도
  const editId = (await db.query<{ id: number }>("select id from public.card_version_edits where version_id = $1 order by id limit 1", [ids[0]])).rows[0].id;
  for (const user of ["inspector", "pmo", "admin"] as const) {
    await rejects(() => as(user, () => db.query("insert into public.card_version_edits (version_id, card_id, summary, before, after) values ($1, $2, '위조', '{}'::jsonb, '{}'::jsonb)", [ids[0], own])), /permission denied/);
    await rejects(() => as(user, () => db.query("update public.card_version_edits set summary = '위조' where id = $1", [editId])), /permission denied/);
    await rejects(() => as(user, () => db.query("delete from public.card_version_edits where id = $1", [editId])), /permission denied/);
  }
  await rejects(() => as("inspector", () => db.query("select private.record_card_version_edit()")), /permission denied|trigger functions can only be called as triggers/);
  await db.exec("set role anon");
  try {
    await rejects(() => db.query("select 1 from public.card_version_edits"), /permission denied/);
  } finally {
    await db.exec("reset role");
  }
  // 크기·모양 제약(20261117160000과 같은 꼴)은 표 주인(postgres)에게도 걸림
  const put = "insert into public.card_version_edits (version_id, card_id, summary, before, after) values ($1, $2, '시험', $3::jsonb, '{}'::jsonb)";
  await rejects(() => db.query(put, [ids[0], own, "[]"]), /card_version_edits_before_shape/);
  await rejects(() => db.query(put, [ids[0], own, JSON.stringify({ t: "가".repeat(1_400_000) })]), /card_version_edits_before_size/);
  // 확정한 작성본의 기록은 남음(감사) — 정리
  await db.query("update public.card_versions set status = 'confirmed' where id = any($1::bigint[])", [ids]);
  assert.equal(await count("select 1 from public.card_version_edits where version_id = any($1::bigint[])", [ids]), 4, "확정해도 기록은 그대로");
  await db.query("delete from public.card_versions where id = any($1::bigint[])", [ids]);
});

test("구역 되살리기의 DB 경로(restoreCardBlocks — 20261127100000): 같은 달 확정본이 있어도 부서가 새 작성본(base = 원장, data = 원장 + 한 구역, 「되돌림: …」)을 넣으면 기록 1행(전 = base·후 = data·요약·본인), 잠긴 고정 영역은 원장 값으로 들어가고 기록도 그 값, 되돌림 요약 두 번은 합치지 않고 2행, 다른 팀·지정 빠짐은 못 넣고 제출한 작성본은 못 고침(기록 없음), 이어서 부서 확정이 되고 기록은 남음", { skip: NO_SEED_CARDS }, async () => {
  const own = (
    await db.query<LedgerRow>(
      "select c.id, c.eval_unit_id, c.data, c.data_rev, c.original_html, c.title, c.updated_by from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' and c.status = 'active' and not exists (select 1 from public.card_versions v where v.card_id = c.id and v.status in ('draft', 'submitted')) order by c.id limit 1 offset 1",
    )
  ).rows[0];
  const period = "2041-03";
  type Edit = { summary: string; edited_by: string | null; before: LedgerRow["data"]; after: LedgerRow["data"] };
  const edits = (versionId: number) => db.query<Edit>("select summary, edited_by::text, before, after from public.card_version_edits where version_id = $1 order by id", [versionId]).then((r) => r.rows);
  const note = (n: number) => `되돌림: 2041-03-02 10:0${n} 작성본 채우기: a.hwp ([Do] 추진내용) 전(기록 #${n}) — [Do] 추진내용`;
  const restored = { ...withLine(own.data, "∙ (시험) 되살린 추진"), plan: { lines: ["(시험) 잠긴 계획을 되살리려 함"] } };
  const insert = "insert into public.card_versions (card_id, period, version, status, data, base, created_by, edit_note) values ($1, $2, 2, 'draft', $3::jsonb, $4::jsonb, $5, $6) returning id";
  const args = (who: string) => [own.id, period, JSON.stringify(restored), JSON.stringify(own.data), who, note(1)];
  try {
    // 같은 달 확정본(앞서 부서가 확정한 작성본 — 관리 연결로 바로 넣음)이 있고 고정 영역이 확정된 카드
    await db.query("insert into public.card_versions (card_id, period, version, status, data, created_by, confirmed_by, confirmed_at) values ($1, $2, 1, 'confirmed', $3::jsonb, $4, $4, now())", [own.id, period, JSON.stringify(own.data), users.inspector]);
    await db.query("update public.cards set fixed_locked_at = now() where id = $1", [own.id]);
    // 다른 팀·지정 빠진 담당자는 새 작성본을 못 넣음
    await rejects(() => as("license", () => db.query(insert, args(users.license))), /row-level security/);
    await db.query("delete from public.card_assignees where user_id = $1 and card_id = $2", [users.inspector, own.id]);
    await rejects(() => as("inspector", () => db.query(insert, args(users.inspector))), /row-level security/);
    await assignTeams();
    assert.equal(await count("select 1 from public.card_versions where card_id = $1 and period = $2 and status = 'draft'", [own.id, period]), 0);

    // 새 작성본 시작(되살림): 기록 1행 — 전 = base(원장), 후 = data, 요약 그대로, 고친 사람 본인. 잠긴 Plan은 작성본·기록 모두 원장 값(트리거)
    const id = (await as("inspector", () => db.query<{ id: number }>(insert, args(users.inspector)))).rows[0].id;
    let rows = await edits(id);
    assert.deepEqual(rows.map((r) => [r.summary, r.edited_by]), [[note(1), users.inspector]]);
    assert.deepEqual(rows[0].before.do?.lines, own.data.do?.lines, "전 = base(원장)");
    assert.equal(rows[0].after.do?.lines?.at(-1), "∙ (시험) 되살린 추진");
    assert.deepEqual(rows[0].after.plan, own.data.plan, "잠긴 고정 영역은 기록에도 원장 값");
    const saved = (await db.query<{ data: LedgerRow["data"] }>("select data from public.card_versions where id = $1", [id])).rows[0].data;
    assert.deepEqual(saved.plan, own.data.plan, "작성본도 원장 값");

    // 같은 작성본에 되돌림 두 번 — 같은 사람·10분 안이어도 합치지 않음(일 단위 요약)
    const restoreAgain = (line: string, n: number) =>
      as("inspector", () => db.query("update public.card_versions set data = $2::jsonb, rev = rev + 1, edit_note = $3 where id = $1", [id, JSON.stringify(withLine(saved, line)), note(n)]));
    await restoreAgain("∙ (시험) 둘째", 2);
    await restoreAgain("∙ (시험) 셋째", 3);
    rows = await edits(id);
    assert.deepEqual(rows.map((r) => r.summary), [note(1), note(2), note(3)]);

    // 제출한 작성본은 되살리기(data 바꾸기)를 거절하고 기록도 없음 — 제출 취소 뒤에는 됨
    await as("inspector", () => db.query("update public.card_versions set status = 'submitted', submitted_at = now(), submitted_by = $2 where id = $1", [id, users.inspector]));
    await rejects(() => restoreAgain("∙ (시험) 제출 뒤", 4), /제출을 취소/);
    assert.equal((await edits(id)).length, 3, "거절된 쓰기는 기록 없음");
    await as("inspector", () => db.query("update public.card_versions set status = 'draft', submitted_at = null where id = $1", [id]));

    // 이어서 부서 확정(원장 쓰기 + 이력 + 작성본 확정) — 확정 뒤에도 기록은 그대로
    const draft = (await db.query<{ data: LedgerRow["data"] }>("select data from public.card_versions where id = $1", [id])).rows[0].data;
    const ok = await as("inspector", () => db.query("update public.cards set data = $2::jsonb, title = $3, data_rev = $4, updated_by = $5 where id = $1", [own.id, JSON.stringify(draft), own.title, own.data_rev + 1, users.inspector]));
    assert.equal(ok.affectedRows, 1, "부서 확정의 원장 쓰기");
    await as("inspector", () =>
      db.query("insert into public.card_edits (card_id, edited_by, before, after, summary) values ($1, $2, $3::jsonb, $4::jsonb, '3월 작성본 확정(부서)')", [own.id, users.inspector, JSON.stringify(own.data), JSON.stringify(draft)]),
    );
    await as("inspector", () => db.query("update public.card_versions set status = 'confirmed', confirmed_by = $2, confirmed_at = now() where id = $1", [id, users.inspector]));
    assert.equal(await count("select 1 from public.card_versions where id = $1 and status = 'confirmed'", [id]), 1);
    assert.equal((await edits(id)).length, 3, "확정해도 기록은 그대로");
  } finally {
    await db.query("delete from public.card_edits where card_id = $1 and edited_by = $2", [own.id, users.inspector]);
    await db.query("delete from public.card_versions where card_id = $1 and period = $2", [own.id, period]);
    await db.query("update public.cards set data = $2::jsonb, data_rev = $3, original_html = $4, title = $5, updated_by = $6, fixed_locked_at = null where id = $1", [
      own.id,
      JSON.stringify(own.data),
      own.data_rev,
      own.original_html,
      own.title,
      own.updated_by,
    ]);
    await assignTeams();
  }
});

test("첨부 그림 판독 확인(material_image_check — 20261207120000): 그 자료의 읽은 글을 고칠 수 있는 사람만 확인·고침·취소(카드 — 담당 부서·성과관리팀·관리자, 남의 카드 ×·잠긴 근거 ×, 보고서 — 제출 뒤 부서 ×·성과관리팀 ○, 평가구분 — 그 평가구분 평가담당·관리자, 다른 평가구분·성과관리팀 ×·확정 근거 ×), by·at은 DB가 찍고, 열쇠는 그 행 판독 구간에 있어야 하며, 표지 없음·값 틀림은 거절 — image_reads는 직접 못 쓰고 image_segments는 읽은 글과 같은 길로만", { skip: NO_SEED_CARDS }, async () => {
  const K1 = "0123456789abcdef";
  const K2 = "fedcba9876543210";
  const H = "1111111111111111";
  const SEGS = JSON.stringify([{ key: K1, label: "그림 1", textHash: H }, { key: K2, label: "그림 2", textHash: H }]);
  type Reads = Record<string, { status: string; textHash: string; text?: string; by: string; at: string }>;
  const check = (who: keyof typeof users, table: string, id: string, key: string, action: string, text: string | null = null, mark?: string | null, hash: string | null = action === "clear" ? null : H) =>
    as(who, () => db.query<{ r: boolean }>("select public.material_image_check($1, $2, $3, $4, $5, $6) as r", [table, id, key, action, hash, text]), mark).then((r) => r.rows[0].r);
  const reads = async (table: string, id: string) => (await db.query<{ v: Reads }>(`select image_reads as v from public.${table} where id = $1`, [id])).rows[0].v;
  const bad = /그림 판독 확인 값이 올바르지 않습니다/;
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const own = (await db.query<{ id: string; eval_unit_id: string }>("select c.id, c.eval_unit_id from public.cards c join public.card_assignees a on a.card_id = c.id where a.user_id = $1 order by c.id limit 1", [users.inspector])).rows[0];
  const other = await cardOf("자격기획팀");
  const year = 2047;
  const reportIds: number[] = [];
  const cmIns = "insert into public.card_materials (card_id, storage_path, file_name, image_segments) values ($1, $2, 'a.png', $3::jsonb) returning id";
  let cmOwn = "";
  let cmOther = "";
  try {
    cmOwn = (await db.query<{ id: string }>(cmIns, [own.id, "imgchk/own.png", SEGS])).rows[0].id;
    cmOther = (await db.query<{ id: string }>(cmIns, [other, "imgchk/other.png", SEGS])).rows[0].id;
    // 기본값·모양 check(postgres로도)
    assert.deepEqual((await db.query("select image_segments, image_reads from public.report_materials limit 0")).fields.map((f) => f.name), ["image_segments", "image_reads"]);
    await rejects(() => db.query("update public.card_materials set image_segments = '{}' where id = $1", [cmOwn]), /card_materials_image_segments_check/);
    await rejects(() => db.query("update public.card_materials set image_reads = '[]' where id = $1", [cmOwn]), /card_materials_image_reads_check/);
    await rejects(() => db.query("update public.card_materials set image_segments = jsonb_build_array(repeat('x', 1048576)) where id = $1", [cmOwn]), /card_materials_image_segments_check/);
    await rejects(() => db.query("update public.card_materials set image_reads = jsonb_build_object('k', repeat('x', 4194304)) where id = $1", [cmOwn]), /card_materials_image_reads_check/);

    // image_segments: 읽은 글과 같은 길(열 권한 + update 정책 + 표지), image_reads·넣기는 권한 없음
    assert.equal((await as("inspector", () => db.query("update public.card_materials set image_segments = $2::jsonb where id = $1", [cmOwn, SEGS]))).affectedRows, 1);
    assert.equal((await as("license", () => db.query("update public.card_materials set image_segments = '[]' where id = $1", [cmOwn]))).affectedRows, 0, "남의 부서 자료");
    await rejects(() => as("inspector", () => db.query("update public.card_materials set image_segments = $2::jsonb where id = $1", [cmOwn, SEGS]), null), /row-level security/);
    await rejects(() => as("admin", () => db.query("update public.card_materials set image_reads = '{}' where id = $1", [cmOwn])), /permission denied/);
    await rejects(() => as("inspector", () => db.query("insert into public.card_materials (card_id, storage_path, file_name, image_segments) values ($1, 'imgchk/x.png', 'x.png', '[]')", [own.id])), /permission denied/);

    // 카드 전용 자료: 담당 부서·성과관리팀·관리자, 남의 카드는 false(아무것도 안 바뀜)
    assert.equal(await check("inspector", "card_materials", cmOwn, K1, "confirm"), true);
    const r1 = await reads("card_materials", cmOwn);
    assert.deepEqual({ status: r1[K1].status, textHash: r1[K1].textHash, by: r1[K1].by }, { status: "confirmed", textHash: H, by: users.inspector }, "by는 DB가 auth.uid()로");
    assert.ok(!Number.isNaN(Date.parse(r1[K1].at)), "at은 DB가 now()로");
    assert.equal(await check("inspector", "card_materials", cmOther, K1, "confirm"), false, "남의 카드");
    assert.equal(await check("license", "card_materials", cmOwn, K2, "confirm"), false, "다른 팀 부서 담당자");
    assert.deepEqual(await reads("card_materials", cmOther), {});
    assert.equal(await check("pmo", "card_materials", cmOwn, K2, "edit", "매출 12억 원"), true, "성과관리팀 고침");
    const r2 = await reads("card_materials", cmOwn);
    assert.deepEqual({ status: r2[K2].status, text: r2[K2].text, by: r2[K2].by }, { status: "edited", text: "매출 12억 원", by: users.pmo });
    assert.equal(r2[K1].status, "confirmed", "다른 열쇠는 그대로(합침)");
    assert.equal(await check("admin", "card_materials", cmOther, K1, "confirm"), true, "관리자는 남의 팀 카드도");
    // 열쇠가 판독 구간에 없으면 false, 값이 틀리면 22023
    assert.equal(await check("inspector", "card_materials", cmOwn, "aaaaaaaaaaaaaaaa", "confirm"), false, "판독 구간에 없는 열쇠");
    for (const [key, action, text, hash, table, id] of [
      ["XYZ", "confirm", null, H, "card_materials", cmOwn],
      [K1, "approve", null, H, "card_materials", cmOwn],
      [K1, "confirm", null, null, "card_materials", cmOwn],
      [K1, "confirm", null, "zz", "card_materials", cmOwn],
      [K1, "edit", null, H, "card_materials", cmOwn],
      [K1, "edit", "   ", H, "card_materials", cmOwn],
      [K1, "edit", "가".repeat(8001), H, "card_materials", cmOwn],
      [K1, "confirm", null, H, "cards", cmOwn],
      [K1, "confirm", null, H, "card_materials", "not-a-uuid"],
    ] as const) {
      await rejects(() => check("admin", table, id, key, action, text, undefined, hash), bad);
    }
    assert.equal(await check("inspector", "card_materials", cmOwn, K1, "edit", "가".repeat(8000)), true, "고친 글 8,000자까지");
    // 확인 취소: 그 열쇠만 지움
    assert.equal(await check("inspector", "card_materials", cmOwn, K1, "clear"), true);
    assert.deepEqual(Object.keys(await reads("card_materials", cmOwn)), [K2]);
    // 표지 없음·틀린 표지는 거절(아무것도 안 바뀜), 사용 중지 계정도 거절
    for (const mark of [null, "", "wrong"]) await rejects(() => check("pmo", "card_materials", cmOwn, K1, "confirm", null, mark), /앱 서버를 거친 요청만/);
    await db.query("update public.profiles set active = false where id = $1", [users.license]);
    try {
      await rejects(() => check("license", "card_materials", cmOther, K2, "confirm"), /로그인이 필요/);
    } finally {
      await db.query("update public.profiles set active = true where id = $1", [users.license]);
    }
    assert.deepEqual(Object.keys(await reads("card_materials", cmOwn)), [K2], "거절된 호출은 바꾸지 않음");
    // 잠긴 근거(제출·승인한 보고서 초안의 근거 자료)는 누구도 확인을 바꾸지 못함, 풀면 다시
    const insR = "insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, $2, $3, $4) returning id";
    const lockReport = (await as("pmo", () => db.query<{ id: number }>(insR, [own.eval_unit_id, year, insp, users.pmo]))).rows[0].id;
    reportIds.push(lockReport);
    await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1)", [own.id, year, JSON.stringify({ version: 3, rows: [], sources: [{ kind: "card", id: cmOwn, name: "a.png" }] })]);
    await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [lockReport]));
    for (const who of ["inspector", "pmo", "admin"] as const) assert.equal(await check(who, "card_materials", cmOwn, K1, "confirm"), false, `${who}: 잠긴 근거`);
    await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [lockReport]));
    assert.equal(await check("inspector", "card_materials", cmOwn, K1, "confirm"), true, "확정을 풀면 다시 확인");

    // 보고서 추가자료: 팀은 제출 전만, 성과관리팀은 늘, 남의 부서 ×
    const mine = (await as("pmo", () => db.query<{ id: number }>(insR, ["BZ-1", 2036, insp, users.pmo]))).rows[0].id;
    const theirs = (await as("pmo", () => db.query<{ id: number }>(insR, ["BZ-1", 2036, lic, users.pmo]))).rows[0].id;
    reportIds.push(mine, theirs);
    const rm = (await db.query<{ id: string }>("insert into public.report_materials (report_id, storage_path, file_name, image_segments) values ($1, $2, 'a.png', $3::jsonb) returning id", [mine, `${mine}/a.png`, SEGS])).rows[0].id;
    assert.equal((await as("inspector", () => db.query("update public.report_materials set image_segments = $2::jsonb where id = $1", [rm, SEGS]))).affectedRows, 1, "판독 구간 요약은 읽은 글과 같은 길");
    await rejects(() => as("inspector", () => db.query("update public.report_materials set image_reads = '{}' where id = $1", [rm])), /permission denied/);
    assert.equal(await check("inspector", "report_materials", rm, K1, "confirm"), true);
    assert.equal(await check("license", "report_materials", rm, K2, "confirm"), false, "남의 부서 보고서");
    await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [mine]));
    await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [mine]));
    assert.equal(await check("inspector", "report_materials", rm, K2, "confirm"), false, "제출한 보고서는 부서가 못 바꿈");
    assert.equal(await check("pmo", "report_materials", rm, K2, "edit", "고침"), true, "성과관리팀은 바꿈");
    assert.deepEqual(Object.keys(await reads("report_materials", rm)).sort(), [K1, K2].sort());
  } finally {
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [own.id, year]);
    await db.query("delete from public.report_materials where report_id = any($1)", [reportIds]);
    await db.query("delete from public.reports where id = any($1)", [reportIds]);
    await db.query("delete from public.card_materials where storage_path like 'imgchk/%'");
  }

  // 평가구분 자료 파일: 그 평가구분 평가담당·관리자, 다른 평가구분 평가담당·성과관리팀 ×, 확정된 지표 초안의 근거 ×(풀면 ○)
  await withEvalDrafts(async () => {
    await grantEval("동반성장", "inspector");
    await grantEval("기관장평가", "license");
    const ev = (await db.query<{ id: string }>("insert into public.eval_materials (kind, year, eval_unit_id, storage_path, file_name, doc_type, image_segments) values ('동반성장', 2026, 'SG-91', $1, 'a.png', 1, $2::jsonb) returning id", [evPath("sg/SG-91", 81, "png"), SEGS])).rows[0].id;
    assert.equal((await as("inspector", () => db.query("update public.eval_materials set image_segments = $2::jsonb where id = $1", [ev, SEGS]))).affectedRows, 1, "판독 구간 요약은 읽은 글과 같은 길");
    await rejects(() => as("inspector", () => db.query("update public.eval_materials set image_reads = '{}' where id = $1", [ev])), /permission denied/);
    assert.equal(await check("inspector", "eval_materials", ev, K1, "confirm"), true);
    assert.equal(await check("license", "eval_materials", ev, K2, "confirm"), false, "다른 평가구분 평가담당");
    assert.equal(await check("pmo", "eval_materials", ev, K2, "confirm"), false, "성과관리팀은 보기만");
    assert.equal(await check("admin", "eval_materials", ev, K2, "confirm"), true, "관리자");
    await db.query("insert into public.eval_unit_drafts (eval_unit_id, year, spec) values ('SG-91', 2026, $1::jsonb)", [JSON.stringify({ version: 3, blocks: [], sources: [{ kind: "eval", id: ev, name: "a.png" }] })]);
    await as("inspector", () => db.query("select public.eval_unit_confirm('SG-91', 2026, true)"));
    for (const who of ["inspector", "admin"] as const) assert.equal(await check(who, "eval_materials", ev, K1, "clear"), false, `${who}: 확정 근거`);
    await as("admin", () => db.query("select public.eval_unit_confirm('SG-91', 2026, false)"));
    assert.equal(await check("inspector", "eval_materials", ev, K1, "clear"), true, "풀면 다시");
    assert.deepEqual(Object.keys(await reads("eval_materials", ev)), [K2]);
  });
});

// ── 열람 범위(부서장·기관장 — 20261211120000) ─────────────────────────────
/** 시험 전용 계정(users 밖)으로 한 번 실행 — 앱 서버 표지를 실음 */
async function asUid<T>(id: string, fn: () => Promise<T>, mark: string | null = TEST_WRITE_KEY): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id]);
  await setHeaders(mark === null ? null : { "x-app-write": mark });
  await db.exec("set role authenticated");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
    await setHeaders(null);
  }
}

test("열람 범위(view_scopes — 20261211120000): 팀 없는 부서 담당자 권한 계정에 관리자가 팀(또는 전체)을 주면 그 팀 활성 과제의 원장·작성본·이력·과제별 초안·판·목차·보고서·원본 그림만 읽고, 쓰기·AI·전용 자료·추가자료·점검표·코멘트는 그대로 막힘, 지정은 관리자만·대상 조건·권한 변경 기록, 나중에 팀이 생기면 범위가 빠짐", { skip: NO_SEED_CARDS }, async () => {
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const A = (await db.query<{ id: string; uid: string; eval_unit_id: string }>("select id, uid::text, eval_unit_id from public.cards where team_id = $1 and status = 'active' order by id limit 1", [insp])).rows[0];
  const B = (await db.query<{ id: string; uid: string; eval_unit_id: string }>("select id, uid::text, eval_unit_id from public.cards where team_id = $1 and status = 'active' order by id limit 1", [lic])).rows[0];
  const inspActive = await count("select 1 from public.cards where team_id = $1 and status = 'active'", [insp]);
  const v = { team: "00000000-0000-0000-0000-0000000000d1", all: "00000000-0000-0000-0000-0000000000d2", off: "00000000-0000-0000-0000-0000000000d3" };
  const year = 2043;
  const ins = "insert into public.view_scopes (user_id, team_id, assigned_by) values ($1, $2, auth.uid())";
  const reportIds: number[] = [];
  try {
    for (const [k, id] of Object.entries(v)) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `view-${k}@kca.test`]);
    await db.query("update public.profiles set active = false where id = $1", [v.off]);
    await db.query("delete from public.access_events");

    // ── 지정: 관리자 + 표지만, 대상은 활성·부서 담당자 권한·팀 없음(서비스 키로도)
    await rejects(() => as("pmo", () => db.query(ins, [v.team, insp])), /row-level security/);
    await rejects(() => asUid(v.team, () => db.query(ins, [v.team, insp])), /row-level security/);
    await rejects(() => as("admin", () => db.query(ins, [v.team, insp]), null), /row-level security/);
    await rejects(() => as("admin", () => db.query(ins, [users.inspector, insp])), /팀이 지정된/);
    await rejects(() => as("admin", () => db.query(ins, [users.pmo, null])), /성과관리팀·관리자는/);
    await rejects(() => as("admin", () => db.query(ins, [v.off, null])), /사용 중지/);
    await db.exec("set role service_role");
    try {
      await rejects(() => db.query(ins, [users.license, null]), /팀이 지정된/);
    } finally {
      await db.exec("reset role");
    }
    await as("admin", () => db.query(ins, [v.team, insp]));
    await as("admin", () => db.query(ins, [v.all, null]));
    await rejects(() => as("admin", () => db.query(ins, [v.all, null])), /duplicate key/);
    await rejects(() => as("admin", () => db.query("update public.view_scopes set team_id = $2 where user_id = $1", [v.team, lic])), /permission denied/);
    // 읽기: 성과관리팀·관리자 전부, 본인은 자기 행만
    assert.equal(await as("pmo", () => count("select 1 from public.view_scopes")), 2);
    assert.equal(await asUid(v.team, () => count("select 1 from public.view_scopes")), 1);
    assert.equal(await as("inspector", () => count("select 1 from public.view_scopes")), 0);
    assert.deepEqual(
      (await db.query<{ actor_id: string; target_user_id: string; action: string; detail: unknown }>("select actor_id, target_user_id, action, detail from public.access_events where action like 'view_scope_%' order by id")).rows,
      [
        { actor_id: users.admin, target_user_id: v.team, action: "view_scope_granted", detail: { team_id: insp } },
        { actor_id: users.admin, target_user_id: v.all, action: "view_scope_granted", detail: { team_id: null } },
      ],
    );

    // ── 재료: 두 팀 카드의 작성본·원장 이력·과제별 초안(+판)·고치기 이력·목차·보고서·원본 그림, 그리고 보이면 안 되는 것
    for (const c of [A, B]) {
      await db.query(`insert into public.card_versions (card_id, period, version, status, data) values ($1, '2043-01', 1, 'draft', coalesce(${DRAFT_IDS}, '{}'))`, [c.id]);
      await db.query("insert into public.card_edits (card_id, edited_by, before, after, summary) values ($1, $2, '{}', '{}', '열람 시험')", [c.id, users.pmo]);
      await db.query("insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, '{\"version\":1,\"rows\":[]}'::jsonb, 'm', 1)", [c.id, year]);
      await db.query("update public.card_report_drafts set spec = '{\"version\":1,\"rows\":[{}]}'::jsonb where card_id = $1 and year = $2", [c.id, year]);
      await db.query("insert into public.report_draft_edits (card_id, year, block_index, kind, before, after, edited_by) values ($1, $2, 0, 'edit', '{}', '{}', $3)", [c.id, year, users.pmo]);
      await db.query("insert into public.report_outline (card_id, year, eval_unit_id, section, sort) values ($1, $2, $3, '대상사업', 1)", [c.id, year, c.eval_unit_id]);
      await db.query("insert into storage.objects (bucket_id, name) values ('card-originals', $1)", [`${c.uid}/view-test.png`]);
      await db.query("insert into public.card_materials (card_id, storage_path, file_name) values ($1, $2, 'a.pdf')", [c.id, `${c.uid}/view-test.pdf`]);
      await db.query("insert into public.inspections (card_id, period, status) values ($1, '2043-01', 'sent')", [c.id]);
    }
    for (const [c, team] of [[A, insp], [B, lic]] as const) {
      const id = (await db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, status) values ($1, $2, $3, 'drafting') returning id", [c.eval_unit_id, year, team])).rows[0].id;
      reportIds.push(id);
      await db.query("insert into public.report_materials (report_id, storage_path, file_name) values ($1, $2, 'r.pdf')", [id, `${id}/view-test.pdf`]);
      await db.query("insert into public.report_comments (report_id, body, author_id) values ($1, '코멘트', $2)", [id, users.pmo]);
    }
    const [repA, repB] = reportIds;
    assert.equal(await count("select 1 from public.card_report_draft_versions where card_id = any($1) and year = $2", [[A.id, B.id], year]), 2, "판 재료");
    assert.equal(await count("select 1 from public.card_version_edits where card_id = any($1)", [[A.id, B.id]]), 2, "작성본 판 재료");

    const visible = async (who: string, card: { id: string; uid: string }, rep: number) => asUid(who, async () => [
      await count("select 1 from public.cards where id = $1", [card.id]),
      await count("select 1 from public.card_versions where card_id = $1 and period = '2043-01'", [card.id]),
      await count("select 1 from public.card_edits where card_id = $1 and summary = '열람 시험'", [card.id]),
      await count("select 1 from public.card_version_edits where card_id = $1", [card.id]),
      await count("select 1 from public.card_report_drafts where card_id = $1 and year = $2", [card.id, year]),
      await count("select 1 from public.card_report_draft_versions where card_id = $1 and year = $2", [card.id, year]),
      await count("select 1 from public.report_draft_edits where card_id = $1 and year = $2", [card.id, year]),
      await count("select 1 from public.report_outline where card_id = $1 and year = $2", [card.id, year]),
      await count("select 1 from public.reports where id = $1", [rep]),
      await count("select 1 from storage.objects where bucket_id = 'card-originals' and name = $1", [`${card.uid}/view-test.png`]),
    ]);
    const ALL = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    const NONE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    assert.deepEqual(await visible(v.team, A, repA), ALL, "팀 범위 열람자: 지정 팀");
    assert.deepEqual(await visible(v.team, B, repB), NONE, "팀 범위 열람자: 다른 팀");
    assert.equal(await asUid(v.team, () => count("select 1 from public.cards")), inspActive, "지정 팀 활성 카드 전부");
    assert.deepEqual(await visible(v.all, A, repA), ALL, "전체 열람자");
    assert.deepEqual(await visible(v.all, B, repB), ALL, "전체 열람자");
    assert.equal(await asUid(v.all, () => count("select 1 from public.cards")), await count("select 1 from public.cards where status = 'active'"));
    assert.deepEqual(await visible(v.off, A, repA), NONE, "행 없는 팀 없음 계정");

    // ── 안 보임: 카드 전용 자료·점검표·보고서 추가자료·검토 코멘트·공통 지식(is_member — 팀 없음이라 거짓)
    for (const who of [v.team, v.all]) {
      assert.deepEqual(await asUid(who, async () => [
        await count("select 1 from public.card_materials where card_id = $1", [A.id]),
        await count("select 1 from public.inspections where card_id = $1", [A.id]),
        await count("select 1 from public.report_materials where report_id = $1", [repA]),
        await count("select 1 from public.report_comments where report_id = $1", [repA]),
        await count("select 1 from public.knowledge_chunks"),
      ]), [0, 0, 0, 0, 0], who);
    }

    // ── 쓰기 0(표지가 있어도)
    for (const who of [v.team, v.all]) {
      assert.equal((await asUid(who, () => db.query("update public.cards set title = title where id = $1", [A.id]))).affectedRows, 0, "원장 고치기");
      await rejects(() => asUid(who, () => db.query(`insert into public.card_versions (card_id, period, version, status, data) values ($1, '2043-02', 1, 'draft', coalesce(${DRAFT_IDS}, '{}'))`, [A.id])), /row-level security/);
      assert.equal((await asUid(who, () => db.query("update public.card_versions set note = 'x' where card_id = $1", [A.id]))).affectedRows, 0, "작성본 고치기");
      await rejects(() => asUid(who, () => db.query("insert into public.card_report_drafts (card_id, year, spec, model) values ($1, 2044, '{}'::jsonb, 'm')", [A.id])), /row-level security/);
      assert.equal((await asUid(who, () => db.query("update public.card_report_drafts set model = 'x' where card_id = $1 and year = $2", [A.id, year]))).affectedRows, 0, "과제별 초안 고치기");
      assert.equal((await asUid(who, () => db.query("update public.reports set status = 'submitted' where id = $1", [repA]))).affectedRows, 0, "보고서 고치기");
      await rejects(() => asUid(who, () => db.query("insert into public.report_draft_edits (card_id, year, block_index, kind, before, after) values ($1, $2, 0, 'edit', '{}', '{}')", [A.id, year])), /row-level security/);
      await rejects(() => asUid(who, () => db.query("insert into public.report_comments (report_id, body, author_id) values ($1, 'x', auth.uid())", [repA])), /row-level security/);
      // AI 관문은 그대로(can_read_card) — 보이는 카드라도 「읽을 수 없는 과제」
      await rejects(() => asUid(who, () => db.query("select public.start_ai_request('card_assist', $1, null, null, $2::text[])", [A.id, [aiKey(`view-${who}`).hash]])), /읽을 수 없는/);
    }
    assert.equal(await count("select 1 from public.ai_requests where user_id = any($1)", [Object.values(v)]), 0, "AI 행 없음");

    // ── 읽기 rpc: 확정 조건 재료(그 팀 보고서만, 열람 카드는 mine)·목차 맥락
    const submit = (who: string, rep: number) => asUid(who, () => db.query<{ card_id: string; mine: boolean }>("select card_id, mine from public.report_submit_cards($1)", [rep]));
    const teamCards = await count("select 1 from public.cards where team_id = $1 and status = 'active' and eval_unit_id = $2", [insp, A.eval_unit_id]);
    const s = (await submit(v.team, repA)).rows;
    assert.equal(s.length, teamCards);
    assert.ok(s.every((r) => r.mine));
    assert.equal((await submit(v.team, repB)).rows.length, 0, "다른 팀 보고서");
    assert.ok((await submit(v.all, repB)).rows.length > 0, "전체 열람자");
    assert.ok((await asUid(v.team, () => count("select 1 from public.report_outline_context($1, $2)", [A.eval_unit_id, year]))) > 0, "목차 맥락");
    assert.equal(await asUid(v.off, () => count("select 1 from public.report_outline_context($1, $2)", [A.eval_unit_id, year])), 0);

    // ── 보관 카드는 안 보임
    await db.query("update public.cards set status = 'retired' where id = $1", [A.id]);
    assert.deepEqual((await visible(v.team, A, repA)).slice(0, 8), [0, 0, 0, 0, 0, 0, 0, 0], "보관 카드와 그 행");
    await db.query("update public.cards set status = 'active' where id = $1", [A.id]);

    // ── 나중에 팀이 생기면 열람 범위는 더는 적용되지 않음(행은 남음 — 부서 담당자로서 지정된 과제만)
    await db.query("update public.profiles set team_id = $1 where id = $2", [lic, v.team]);
    assert.deepEqual(await visible(v.team, A, repA), NONE, "팀이 생긴 뒤");
    assert.equal(await count("select 1 from public.view_scopes where user_id = $1", [v.team]), 1);
    await db.query("update public.profiles set team_id = null where id = $1", [v.team]);
    // 사용 중지도 같음
    await db.query("update public.profiles set active = false where id = $1", [v.all]);
    assert.deepEqual(await visible(v.all, A, repA), NONE, "사용 중지 뒤");
    await db.query("update public.profiles set active = true where id = $1", [v.all]);

    // ── 해제: 관리자 + 표지만, 기록
    assert.equal((await as("pmo", () => db.query("delete from public.view_scopes where user_id = $1", [v.team]))).affectedRows, 0);
    assert.equal((await asUid(v.team, () => db.query("delete from public.view_scopes where user_id = $1", [v.team]))).affectedRows, 0, "본인도 못 지움");
    assert.equal((await as("admin", () => db.query("delete from public.view_scopes where user_id = $1", [v.team]), null)).affectedRows, 0);
    assert.equal((await as("admin", () => db.query("delete from public.view_scopes where user_id = $1", [v.team]))).affectedRows, 1);
    assert.equal(await count("select 1 from public.access_events where action = 'view_scope_revoked' and target_user_id = $1 and actor_id = $2 and detail = $3::jsonb", [v.team, users.admin, JSON.stringify({ team_id: insp })]), 1);
    assert.deepEqual(await visible(v.team, A, repA), NONE, "해제 뒤");
  } finally {
    await db.query("delete from public.card_versions where period = '2043-01'");
    await db.query("delete from public.card_edits where summary = '열람 시험'");
    await db.query("delete from public.report_draft_edits where year = $1", [year]);
    await db.query("delete from public.card_report_drafts where year = $1", [year]);
    await db.query("delete from public.report_outline where year = $1", [year]);
    await db.query("delete from public.inspections where period = '2043-01'");
    await db.query("delete from public.card_materials where storage_path like '%/view-test.pdf'");
    await db.query("delete from storage.objects where name like '%/view-test.png'");
    await db.query("delete from public.reports where id = any($1)", [reportIds]);
    await db.query("update public.cards set status = 'active' where id = $1", [A.id]);
    await db.query("delete from public.access_events");
    await db.query("delete from auth.users where id = any($1)", [Object.values(v)]);
  }
});

// ── 경평 초안 최종본(20261214100000) ─────────────────────────────
test("경평 초안 최종본(card_report_finals·report-finals — 20261214100000): 담당 부서·성과관리팀은 넣고(표지 필요), 다른 부서는 못 읽고 못 넣고, 열람 전용은 읽기만, 새 판을 넣으면 이전 활성 판이 내려가 활성 하나, 고치기는 내림만, 부서 보고서 제출 중엔 부서 넣기·내리기 거절, 활성 최종본이 있으면 초안·이력 쓰기는 누구도 거절(내린 뒤 됨), 카드 완전 삭제는 연쇄", { skip: NO_SEED_CARDS }, async () => {
  const insp = await teamId("검사기획팀");
  const lic = await teamId("자격기획팀");
  const card = (team: number) => db.query<{ id: string; uid: string; eval_unit_id: string }>("select id, uid::text, eval_unit_id from public.cards where team_id = $1 and status = 'active' order by id limit 1", [team]).then((r) => r.rows[0]);
  const A = await card(insp);
  const B = await card(lic);
  const viewer = "00000000-0000-0000-0000-0000000000f1";
  const purge = "시험/최종본삭제";
  const year = 2044;
  const fin = "insert into public.card_report_finals (card_id, year, storage_path, file_name, format, bytes, sha256, layout, height_mm, text) values ($1, $2, $3, 'final.hwpx', 'hwpx', 10, repeat('a', 64), '{}'::jsonb, 120.5, '【확인: x】') returning id";
  let n = 0;
  const put = (user: keyof typeof users, c: { id: string; uid: string }, mark: string | null = TEST_WRITE_KEY) => as(user, () => db.query<{ id: number }>(fin, [c.id, year, `${c.uid}/f${++n}.hwpx`]), mark).then((r) => r.rows[0].id);
  const active = (c: { id: string }) => count("select 1 from public.card_report_finals where card_id = $1 and year = $2 and withdrawn_at is null", [c.id, year]);
  const withdraw = (user: keyof typeof users, c: { id: string }) => as(user, () => db.query("update public.card_report_finals set withdrawn_at = now() where card_id = $1 and year = $2 and withdrawn_at is null", [c.id, year]));
  const draft = "insert into public.card_report_drafts (card_id, year, spec, model, source_rev) values ($1, $2, $3::jsonb, 'm', 1) on conflict (card_id, year) do update set spec = excluded.spec, model = excluded.model";
  const spec = JSON.stringify({ version: 1, rows: [] });
  const editInsert = "insert into public.report_draft_edits (card_id, year, block_index, kind, before, after, edited_by) values ($1, $2, 0, 'edit', '{}'::jsonb, '{\"label\":\"x\"}'::jsonb, $3)";
  const reportIds: number[] = [];
  try {
    await db.query("insert into auth.users (id, email) values ($1, 'final-viewer@kca.test')", [viewer]);
    await as("admin", () => db.query("insert into public.view_scopes (user_id, team_id, assigned_by) values ($1, $2, auth.uid())", [viewer, insp]));

    // ── 최종본 없으면 초안 쓰기는 예전과 같음
    await as("inspector", () => db.query(draft, [A.id, year, spec]));
    await as("inspector", () => db.query("update public.card_report_drafts set model = 'm2' where card_id = $1 and year = $2", [A.id, year]));

    // ── 넣기: 담당 부서 됨(올린 사람은 DB가 찍음), 다른 부서·표지 없음·열람 전용 거절
    const first = await put("inspector", A);
    assert.deepEqual((await db.query("select uploaded_by, withdrawn_at from public.card_report_finals where id = $1", [first])).rows[0], { uploaded_by: users.inspector, withdrawn_at: null });
    await rejects(() => put("license", A), /row-level security/);
    await rejects(() => put("inspector", B), /row-level security/);
    await rejects(() => put("inspector", A, null), /row-level security/);
    await rejects(() => asUid(viewer, () => db.query(fin, [A.id, year, `${A.uid}/viewer.hwpx`])), /row-level security/);

    // ── 읽기: 담당 부서·성과관리팀·열람 전용 됨, 다른 부서 0
    assert.equal(await as("inspector", () => count("select 1 from public.card_report_finals where card_id = $1", [A.id])), 1);
    assert.equal(await as("pmo", () => count("select 1 from public.card_report_finals where card_id = $1", [A.id])), 1);
    assert.equal(await asUid(viewer, () => count("select 1 from public.card_report_finals where card_id = $1", [A.id])), 1);
    assert.equal(await as("license", () => count("select 1 from public.card_report_finals where card_id = $1", [A.id])), 0);

    // ── 새 판(성과관리팀): 이전 활성 판이 내려가 활성 하나
    const second = await put("pmo", A);
    assert.equal(await active(A), 1);
    assert.deepEqual((await db.query("select id, withdrawn_by, withdrawn_at is not null as down from public.card_report_finals where card_id = $1 and year = $2 order by id", [A.id, year])).rows, [
      { id: first, withdrawn_by: users.pmo, down: true },
      { id: second, withdrawn_by: null, down: false },
    ]);

    // ── 고치기: 내린 판 되살리기·내린 사람 바꾸기 거절, 다른 칸은 권한 없음
    await rejects(() => as("inspector", () => db.query("update public.card_report_finals set withdrawn_at = null, withdrawn_by = null where id = $1", [first])), /내리기만/);
    await rejects(() => as("inspector", () => db.query("update public.card_report_finals set withdrawn_by = $2 where id = $1", [first, users.inspector])), /내리기만/);
    await rejects(() => as("pmo", () => db.query("update public.card_report_finals set file_name = 'x.hwpx' where id = $1", [second])), /permission denied/);
    await rejects(() => as("admin", () => db.query("delete from public.card_report_finals where id = $1", [second])), /permission denied/);

    // ── 활성 최종본이 있으면 초안·이력 넣기·고치기는 부서·성과관리팀 모두 거절
    for (const who of ["inspector", "pmo"] as const) {
      await rejects(() => as(who, () => db.query("update public.card_report_drafts set model = 'm3' where card_id = $1 and year = $2", [A.id, year])), /최종본이 올라간 과제입니다/);
      await rejects(() => as(who, () => db.query(draft, [A.id, year, spec])), /최종본이 올라간 과제입니다/);
      await rejects(() => as(who, () => db.query(editInsert, [A.id, year, users[who]])), /최종본이 올라간 과제입니다/);
    }
    // 열람 전용은 내리지 못함(0행), 담당 부서가 내리면(내린 사람 DB가 찍음) 초안 다시 됨
    assert.equal((await asUid(viewer, () => db.query("update public.card_report_finals set withdrawn_at = now() where card_id = $1 and year = $2", [A.id, year]))).affectedRows, 0);
    assert.equal((await withdraw("inspector", A)).affectedRows, 1);
    assert.equal(await count("select 1 from public.card_report_finals where id = $1 and withdrawn_by = $2", [second, users.inspector]), 1);
    assert.equal(await active(A), 0);
    await as("pmo", () => db.query("update public.card_report_drafts set model = 'again' where card_id = $1 and year = $2", [A.id, year]));
    await as("inspector", () => db.query(editInsert, [A.id, year, users.inspector]));

    // ── 부서 보고서 제출 중: 부서는 넣기·내리기 거절, 성과관리팀은 됨
    const reportId = (await as("pmo", () => db.query<{ id: number }>("insert into public.reports (eval_unit_id, year, team_id, created_by) values ($1, $2, $3, $4) returning id", [A.eval_unit_id, year, insp, users.pmo]))).rows[0].id;
    reportIds.push(reportId);
    await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [reportId]));
    await as("pmo", () => db.query("update public.reports set status = 'submitted' where id = $1", [reportId]));
    await rejects(() => put("inspector", A), /제출한 보고서의 과제입니다 — 제출을 취소한 뒤 최종본을 올리거나 내릴 수 있습니다/);
    await put("pmo", A);
    await rejects(() => withdraw("inspector", A), /제출한 보고서의 과제입니다 — 제출을 취소한 뒤 최종본을/);
    assert.equal((await withdraw("pmo", A)).affectedRows, 1);
    await as("pmo", () => db.query("update public.reports set status = 'drafting' where id = $1", [reportId]));
    await put("inspector", A);
    assert.equal((await withdraw("inspector", A)).affectedRows, 1, "제출 취소 뒤 부서 다시 됨");

    // ── 저장소: 그 카드 폴더만 넣고(표지 필요), 읽기는 담당 부서·성과관리팀·열람 전용, 지우기는 쓰기 권한
    const obj = (c: { uid: string }, name: string) => `${c.uid}/${name}`;
    const putObj = (name: string) => db.query("insert into storage.objects (bucket_id, name) values ('report-finals', $1)", [name]);
    await as("inspector", () => putObj(obj(A, "u1.hwpx")));
    await as("inspector", () => putObj(obj(A, "u1/hwp-0123456789abcdef.png")));
    await rejects(() => as("inspector", () => putObj(obj(B, "u1.hwpx"))), /row-level security/);
    await rejects(() => as("inspector", () => putObj(obj(A, "u2.hwpx")), null), /row-level security/);
    await rejects(() => asUid(viewer, () => putObj(obj(A, "u3.hwpx"))), /row-level security/);
    const objs = "select 1 from storage.objects where bucket_id = 'report-finals' and name like $1";
    assert.equal(await as("inspector", () => count(objs, [`${A.uid}/%`])), 2);
    assert.equal(await as("pmo", () => count(objs, [`${A.uid}/%`])), 2);
    assert.equal(await asUid(viewer, () => count(objs, [`${A.uid}/%`])), 2);
    assert.equal(await as("license", () => count(objs, [`${A.uid}/%`])), 0);
    assert.equal((await as("license", () => db.query("delete from storage.objects where bucket_id = 'report-finals' and name = $1", [obj(A, "u1.hwpx")]))).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("delete from storage.objects where bucket_id = 'report-finals' and name = $1", [obj(A, "u1.hwpx")]), null)).affectedRows, 0);
    assert.equal((await as("inspector", () => db.query("delete from storage.objects where bucket_id = 'report-finals' and name = $1", [obj(A, "u1.hwpx")]))).affectedRows, 1);

    // ── 카드 완전 삭제(관리자): 활성 최종본·초안이 있어도 연쇄로 지워짐(스크립트 넣기도 이전 활성 판을 내림)
    await db.query("insert into public.cards (id, eval_unit_id, task_no, title, team_id, edition, data, status) select $2, eval_unit_id, '최종본삭제-1', '최종본 삭제 시험', team_id, edition, data, 'retired' from public.cards where id = $1", [A.id, purge]);
    await db.query(draft, [purge, year, spec]);
    await db.query(fin, [purge, year, "purge-uid/p1.hwpx"]);
    await db.query(fin, [purge, year, "purge-uid/p2.hwpx"]);
    assert.equal(await active({ id: purge }), 1, "직접 연결도 이전 활성 판을 내림");
    assert.equal((await as("admin", () => db.query("delete from public.cards where id = $1 and status = 'retired'", [purge]))).affectedRows, 1);
    assert.equal(await count("select 1 from public.card_report_finals where card_id = $1", [purge]), 0);
    assert.equal(await count("select 1 from public.card_report_drafts where card_id = $1", [purge]), 0);
  } finally {
    await db.query("delete from public.cards where id = $1", [purge]);
    await db.query("delete from public.card_report_finals where year = $1", [year]);
    await db.query("delete from public.report_draft_edits where year = $1", [year]);
    await db.query("delete from public.card_report_drafts where year = $1", [year]);
    await db.query("delete from public.reports where id = any($1)", [reportIds]);
    await db.query("delete from storage.objects where bucket_id = 'report-finals'");
    await db.query("delete from auth.users where id = $1", [viewer]);
    await db.query("delete from public.access_events where target_user_id = $1 or action = 'card_purged'", [viewer]);
  }
});

test("경평 초안 최종본 자리 모양 재료(report_slot_context rpc — 20261214100000): 접근은 report_outline_context와 같음(부서는 다른 팀 과제 줄도 받음, 카드 없는 지표는 0줄), 첫·끝 절 번호는 초안 mg.parts에서 — 정수가 아니거나 초안·parts가 없으면 null, 표지 없으면 거절, anon 권한 없음", { skip: NO_SEED_CARDS }, async () => {
  const own = (await db.query<{ id: string; eval_unit_id: string; task_no: string }>("select c.id, c.eval_unit_id, c.task_no from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사기획팀' and c.status = 'active' order by c.id limit 1")).rows[0];
  const other = (await db.query<{ id: string; task_no: string }>("select c.id, c.task_no from public.cards c join public.teams t on t.id = c.team_id where t.name = '검사관리팀' and c.eval_unit_id = $1 and c.status = 'active' order by c.id limit 1", [own.eval_unit_id])).rows[0];
  assert.ok(other, "검사관리팀도 같은 사업에 카드가 있음");
  const year = 2045;
  const insertOutline = "insert into public.report_outline (card_id, year, eval_unit_id, section, subsection, sort, pages) values ($1, $2, $3, '대상사업', '실행과제', $4, 0.5)";
  const rpc = "select task_no, sort, included, first_eval, first_theme, last_eval, last_theme from public.report_slot_context($1, $2)";
  try {
    await db.query(insertOutline, [own.id, year, own.eval_unit_id, 1]);
    await db.query(insertOutline, [other.id, year, own.eval_unit_id, 2]);
    // 내 과제 초안: 첫 절 1·2, 끝 절 3·4 / 다른 팀 과제 초안: 정수가 아닌 값(글·소수·큰 수·없음)은 null
    await db.query("insert into public.card_report_drafts (card_id, year, spec) values ($1, $2, $3::jsonb)", [own.id, year, JSON.stringify({ version: 1, mg: { parts: [{ evalNo: 1, themeNo: 2 }, { evalNo: 9 }, { evalNo: 3, themeNo: 4 }] } })]);
    await db.query("insert into public.card_report_drafts (card_id, year, spec) values ($1, $2, $3::jsonb)", [other.id, year, JSON.stringify({ version: 1, mg: { parts: [{ evalNo: "1", themeNo: 1.5 }, { evalNo: 12345678901 }] } })]);
    const expect = [
      { task_no: own.task_no, sort: 1, included: true, first_eval: 1, first_theme: 2, last_eval: 3, last_theme: 4 },
      { task_no: other.task_no, sort: 2, included: true, first_eval: null, first_theme: null, last_eval: null, last_theme: null },
    ];
    assert.deepEqual((await as("pmo", () => db.query(rpc, [own.eval_unit_id, year]))).rows, expect);
    assert.deepEqual((await as("inspector", () => db.query(rpc, [own.eval_unit_id, year]))).rows, expect, "부서는 다른 팀 과제 줄·절 번호도 받음(내용 열은 없음)");
    assert.equal(await as("inspector", () => count("select 1 from public.card_report_drafts where card_id = $1 and year = $2", [other.id, year])), 0, "그 초안 행 자체는 RLS로 못 읽음");
    assert.equal((await as("license", () => db.query(rpc, [own.eval_unit_id, year]))).rows.length, 0, "그 지표에 카드가 없는 부서는 0줄");
    // 초안이 없거나 parts가 배열이 아니면 null
    await db.query("delete from public.card_report_drafts where card_id = $1 and year = $2", [other.id, year]);
    await db.query("update public.card_report_drafts set spec = $3::jsonb where card_id = $1 and year = $2", [own.id, year, JSON.stringify({ version: 1, mg: { parts: { evalNo: 1 } } })]);
    assert.deepEqual((await as("pmo", () => db.query<{ first_eval: number | null; last_theme: number | null }>(rpc, [own.eval_unit_id, year]))).rows.map((r) => [r.first_eval, r.last_theme]), [[null, null], [null, null]]);
    // 표지 없음 거절, anon 권한 없음
    await rejects(() => as("pmo", () => db.query(rpc, [own.eval_unit_id, year]), null), /앱 서버를 거친 요청만/);
    await db.exec("set role anon");
    try {
      await rejects(() => db.query(rpc, [own.eval_unit_id, year]), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
  } finally {
    await db.query("delete from public.card_report_drafts where year = $1", [year]);
    await db.query("delete from public.report_outline where year = $1", [year]);
  }
});
