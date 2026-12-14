// 로그인 사용자(authenticated)·비로그인(anon)의 쓰기 권한 목록을 고정합니다(2026-11-17 근본책 0단계 — 권한 위생 20261117110000).
// 모든 마이그레이션을 호스티드 Supabase 기본 권한 흉내(supabase-stub.ts) 위에 올린 뒤, 공개 표·열의 쓰기 권한(넣기·고치기·지우기·비우기·참조·트리거),
// 시퀀스 권한, 공개 함수 실행 권한이 아래 기대 목록과 **똑같아야** 합니다. 권한을 넓히는 마이그레이션은 이 목록부터 고쳐야 통과합니다
// (넓힐 때는 그 표의 RLS 정책·앱 경로를 함께 확인). 어느 행이 쓰이는지는 RLS 정책이 정하고 그 사례는 migrations.test.ts에 있습니다.
// 카드 원본(seed) 없이 마이그레이션만 올리므로 늘 돕니다. PGroonga 검색 마이그레이션(search_knowledge)은 건너뜁니다(호스티드에서 확인).

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { SUPABASE_STUB } from "./supabase-stub.ts";

const MIGRATIONS = join(resolve(import.meta.dirname, "../.."), "supabase/migrations");
const SKIP = [/_search(_\w+)?\.sql$/];

let db: PGlite;

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && !SKIP.some((s) => s.test(f))).sort()) await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
});

after(async () => {
  await db?.close();
});

const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

/**
 * 공개 표 쓰기 권한 한 줄씩: 「역할 권한 표」 또는 열 단위면 「역할 권한(열,…) 표」. 실제로 쓸 수 있는지(has_*_privilege — PUBLIC·역할 상속 포함)로 셈.
 * 운영 확인 SQL(.team 보고서)과 같은 모양
 */
async function tableWrites(): Promise<string[]> {
  const out: string[] = [];
  const tables = await rows<{ t: string; oid: number }>("select c.oid::int as oid, 'public.' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') order by c.relname");
  for (const role of ["anon", "authenticated"]) {
    for (const { t, oid } of tables) {
      for (const priv of ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
        const [{ whole }] = await rows<{ whole: boolean }>("select has_table_privilege($1, $2::oid, $3) as whole", [role, oid, priv]);
        if (whole) {
          out.push(`${role} ${priv} ${t}`);
          continue;
        }
        if (priv !== "INSERT" && priv !== "UPDATE" && priv !== "REFERENCES") continue;
        const cols = await rows<{ c: string }>(
          "select a.attname as c from pg_attribute a where a.attrelid = $2::oid and a.attnum > 0 and not a.attisdropped and has_column_privilege($1, $2::oid, a.attname, $3) order by a.attname",
          [role, oid, priv],
        );
        if (cols.length) out.push(`${role} ${priv}(${cols.map((r) => r.c).join(",")}) ${t}`);
      }
    }
  }
  return out;
}

/** 공개 시퀀스 권한(USAGE·SELECT·UPDATE) */
async function sequenceGrants(): Promise<string[]> {
  const r = await rows<{ line: string }>(
    `select r.role || ' ' || p.priv || ' public.' || c.relname as line
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       cross join (values ('anon'), ('authenticated')) r(role)
       cross join (values ('USAGE'), ('SELECT'), ('UPDATE')) p(priv)
      where n.nspname = 'public' and c.relkind = 'S' and has_sequence_privilege(r.role, c.oid, p.priv)
      order by 1`,
  );
  return r.map((x) => x.line);
}

/** 공개 스키마 함수 중 실행할 수 있는 것(PostgREST rpc로 부를 수 있는 것) */
async function functionGrants(): Promise<string[]> {
  const r = await rows<{ line: string }>(
    `select r.role || ' EXECUTE public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as line
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       cross join (values ('anon'), ('authenticated')) r(role)
      where n.nspname = 'public' and has_function_privilege(r.role, p.oid, 'EXECUTE')
      order by 1`,
  );
  return r.map((x) => x.line);
}

// ── 기대 목록(위생 20261117110000 뒤 · 3차 20261117100000 · 근본책 1단계 A 20261117120000 · 읽은 글 표지 20261117170000 포함) ─────────────────────────
// anon은 공개 표·시퀀스에 아무 권한도 없고, 실행할 수 있는 공개 함수는 확인용 app_write_probe 하나뿐.

const TABLE_WRITES = [
  // ai_results: 백그라운드 작업 결과(본인 행 넣기·「기록 지우기」)
  "authenticated INSERT public.ai_results",
  "authenticated DELETE public.ai_results",
  // card_assignees: 성과관리팀의 담당 지정(정책 is_staff, 감사 트리거)
  "authenticated INSERT public.card_assignees",
  "authenticated DELETE public.card_assignees",
  // card_edits: 원장 고친 이력(넣기, 성과관리팀 본인 행 이어 쓰기)
  "authenticated INSERT public.card_edits",
  "authenticated UPDATE public.card_edits",
  // 한글 현행화 묶음·항목(가드 guard_card_import*)
  "authenticated INSERT public.card_import_items",
  "authenticated UPDATE public.card_import_items",
  "authenticated DELETE public.card_import_items",
  "authenticated INSERT public.card_imports",
  "authenticated UPDATE public.card_imports",
  "authenticated DELETE public.card_imports",
  // 과제 대응표(성과관리팀 확정·뺌)
  "authenticated INSERT public.card_knowledge_scope",
  "authenticated UPDATE public.card_knowledge_scope",
  "authenticated DELETE public.card_knowledge_scope",
  // 카드 전용 자료: 등록 칸만 넣고, 읽은 글 칸만 고치고(앱 서버 표지 + 잠긴 근거 아님 — 20261117170000), 지우기
  "authenticated INSERT(bytes,card_id,file_name,id,mime_type,storage_path,uploaded_by) public.card_materials",
  // 그림 판독 구간 요약(image_segments — 20261207120000)도 읽은 글과 같은 길. 사람 확인(image_reads)은 rpc material_image_check만
  "authenticated UPDATE(image_segments,parse_error,parse_status,parsed_at,parsed_chars,parsed_text,parser_version,sha256) public.card_materials",
  "authenticated DELETE public.card_materials",
  // 경평 과제별 초안·구성안
  "authenticated INSERT public.card_report_drafts",
  "authenticated UPDATE public.card_report_drafts",
  "authenticated DELETE public.card_report_drafts",
  // 경평 초안 최종본(20261214100000): 넣기(가드가 이전 활성 판을 내림), 고치기는 내림 칸만 — 지우기 없음(카드 연쇄 삭제만)
  "authenticated INSERT public.card_report_finals",
  "authenticated UPDATE(withdrawn_at,withdrawn_by) public.card_report_finals",
  // 작성본
  "authenticated INSERT public.card_versions",
  "authenticated UPDATE public.card_versions",
  "authenticated DELETE public.card_versions",
  // 원장(부서는 내용만 — guard_card)
  "authenticated INSERT public.cards",
  "authenticated UPDATE public.cards",
  "authenticated DELETE public.cards",
  // 평가담당 지정(관리자만 — 정책 is_admin + 표지, 지정 가드·감사 트리거 — 20261123100000)
  "authenticated INSERT public.eval_managers",
  "authenticated DELETE public.eval_managers",
  // 평가구분 설정(20261123110000 · 화면 편집 20261207100000): 행·나머지 칸은 적재 스크립트(서비스 키)만, 평가담당은 지침·쪽수·평가내용 메모·평가내용 목록(대주제·착안사항·쪽)·판형·원문 칸만 고침. 매칭은 평가담당이 행 전체
  "authenticated UPDATE(guide,meta,page_format,updated_at,updated_by) public.eval_kind_settings",
  "authenticated UPDATE(evals,guide,item_notes,pages,updated_at,updated_by) public.eval_unit_settings",
  "authenticated INSERT public.eval_unit_cards",
  "authenticated UPDATE public.eval_unit_cards",
  "authenticated DELETE public.eval_unit_cards",
  // 평가구분 지표 초안(20261123120000): 평가담당·관리자가 확정 전에만(정책 — 확정·풀기는 rpc eval_unit_confirm). 판 기록·고치기 이력 표는 쓰기 권한 없음(트리거·rpc eval_unit_draft_edit_add)
  "authenticated INSERT public.eval_unit_drafts",
  "authenticated UPDATE public.eval_unit_drafts",
  "authenticated DELETE public.eval_unit_drafts",
  // 평가구분 자료 파일(20261123140000 · ai_excluded 20261125200000 · 범위 unit_ids 20261127110000): 등록 칸만 넣고, 읽은 글 칸 + 평가담당이 고치는 표지 칸·범위만 고치고(잠긴 근거 아님 + 표지), 지우기(잠긴 근거는 트리거가 거절)
  "authenticated INSERT(ai_excluded,as_of,bytes,created_by,doc_type,edition,eval_no,eval_unit_id,file_name,id,is_evidence,kind,mime_type,scanned,sensitive,storage_path,unit_ids,year) public.eval_materials",
  "authenticated UPDATE(ai_excluded,as_of,doc_type,edition,eval_no,image_segments,is_evidence,parse_error,parse_status,parsed_at,parsed_chars,parsed_text,parser_version,scanned,sensitive,sha256,unit_ids) public.eval_materials",
  "authenticated DELETE public.eval_materials",
  // 지표 단위 카드 밖 부분
  "authenticated INSERT public.eval_unit_report_parts",
  "authenticated UPDATE public.eval_unit_report_parts",
  "authenticated DELETE public.eval_unit_report_parts",
  // 평가단위(성과관리팀 — 주관 부서)
  "authenticated INSERT public.eval_units",
  "authenticated UPDATE public.eval_units",
  "authenticated DELETE public.eval_units",
  // 월간 점검표
  "authenticated INSERT public.inspections",
  "authenticated UPDATE public.inspections",
  "authenticated DELETE public.inspections",
  // 공통 지식(관리자 화면 올리기·지우기)
  "authenticated INSERT public.knowledge_chunks",
  "authenticated UPDATE public.knowledge_chunks",
  "authenticated DELETE public.knowledge_chunks",
  "authenticated INSERT public.knowledge_documents",
  "authenticated UPDATE public.knowledge_documents",
  "authenticated DELETE public.knowledge_documents",
  // 매칭 작업 등록(네 칸만)
  "authenticated INSERT(kind,payload,requested_by,target) public.prep_jobs",
  // 프로필: 갱신만(가드 guard_profile_update — 넣기는 가입 트리거, 지우기는 계정 삭제 연쇄)
  "authenticated UPDATE public.profiles",
  // 보고서 검토 코멘트(해결 표시 세 칸)
  "authenticated INSERT public.report_comments",
  "authenticated UPDATE(resolved_at,resolved_by,status) public.report_comments",
  "authenticated DELETE public.report_comments",
  // 블록 고치기 이력(넣기만)
  "authenticated INSERT public.report_draft_edits",
  // (card_report_draft_versions — 경평 초안 판 기록·card_version_edits — 카드 작성본 판 기록은 쓰기 권한 없음: 트리거만 씀, 아래 「판 기록 표」 시험)
  // 추가자료 ↔ 과제 연결
  "authenticated INSERT public.report_material_cards",
  "authenticated UPDATE public.report_material_cards",
  "authenticated DELETE public.report_material_cards",
  // 보고서 추가자료: 등록 칸만 넣고, 읽은 글 칸만 고치고(앱 서버 표지 — 20261117170000), 지우기
  "authenticated INSERT(bytes,file_name,id,mime_type,report_id,storage_path,uploaded_by) public.report_materials",
  "authenticated UPDATE(image_segments,parse_error,parse_status,parsed_at,parsed_chars,parsed_text,parser_version,sha256) public.report_materials",
  "authenticated DELETE public.report_materials",
  // 보고서 목차(성과관리팀)
  "authenticated INSERT public.report_outline",
  "authenticated UPDATE public.report_outline",
  "authenticated DELETE public.report_outline",
  // 보고서
  "authenticated INSERT public.reports",
  "authenticated UPDATE public.reports",
  "authenticated DELETE public.reports",
  // 과제 기준 목록표(성과관리팀)
  "authenticated INSERT public.task_map",
  "authenticated UPDATE public.task_map",
  "authenticated DELETE public.task_map",
  // 열람 범위 지정(관리자만 — 정책 is_admin + 표지, 지정 가드·감사 트리거 — 20261211120000)
  "authenticated INSERT public.view_scopes",
  "authenticated DELETE public.view_scopes",
];

const SEQUENCES = [
  "access_events_id_seq",
  "ai_requests_id_seq",
  "card_edits_id_seq",
  "card_import_items_id_seq",
  "card_imports_id_seq",
  "card_versions_id_seq",
  "inspections_id_seq",
  "prep_jobs_id_seq",
  "report_comments_id_seq",
  "report_draft_edits_id_seq",
  "reports_id_seq",
  "teams_id_seq",
].map((s) => `authenticated USAGE public.${s}`);

const FUNCTIONS = [
  "anon EXECUTE public.app_write_probe()",
  "authenticated EXECUTE public.app_write_probe()",
  // 접속 기록 넣기·AI 일시 중지(20261118140000 — 둘 다 표지 확인 맨 앞, set_ai_paused는 관리자만)
  "authenticated EXECUTE public.log_access(p_action text, p_target text, p_ip text, p_ua text, p_detail jsonb)",
  "authenticated EXECUTE public.set_ai_paused(p_on boolean, p_reason text)",
  // 평가구분(20261123120000·20261123130000 — 셋 다 표지 확인 맨 앞): 지표 초안 확정·풀기, 고치기 이력 넣기, 두 트랙 활성 과제 원장 읽기(평가담당·성과관리팀)
  "authenticated EXECUTE public.eval_unit_confirm(p_unit text, p_year integer, p_on boolean)",
  "authenticated EXECUTE public.eval_unit_draft_edit_add(p_unit text, p_year integer, p_rows jsonb)",
  "authenticated EXECUTE public.eval_card_ledgers(p_ids text[])",
  // 과제원장 보기(20261125100000 — 표지 확인 맨 앞): 두 트랙 활성 과제 한 장의 원장 JSON·원본 배치(평가담당·성과관리팀, 보기 전용)
  "authenticated EXECUTE public.eval_card_view(p_uid text)",
  "authenticated EXECUTE public.finish_ai_request(p_id bigint, p_key text, p_status text, p_model text, p_input_tokens integer, p_output_tokens integer, p_cache_read_tokens integer, p_cache_write_tokens integer, p_cache_write_1h_tokens integer, p_error text, p_duration_ms integer, p_timings jsonb)",
  // 경평 집필 단계 표시(20261125120000 — 본인 작업 행만, rpc만)
  "authenticated EXECUTE public.mark_ai_request_phase(p_id bigint, p_phase text)",
  // 첨부 그림 판독 사람 확인(20261207120000 — 표지 확인 맨 앞, 그 자료의 읽은 글을 고칠 수 있는 사람만, by·at은 DB가 찍음)
  "authenticated EXECUTE public.material_image_check(p_table text, p_id text, p_key text, p_action text, p_text_hash text, p_text text)",
  "authenticated EXECUTE public.mg_biz_ref_texts(p_card_id text, p_year integer, p_biz_ids text[])",
  "authenticated EXECUTE public.mg_biz_refs(p_card_id text, p_year integer)",
  "authenticated EXECUTE public.mg_biz_stale(p_card_ids text[], p_year integer)",
  "authenticated EXECUTE public.report_outline_context(p_eval_unit text, p_year integer)",
  // 경평 초안 최종본 자리 모양 재료(20261214100000 — 표지 확인 맨 앞, 접근은 report_outline_context와 같음, 목차 줄 + 초안 절 끝 번호만)
  "authenticated EXECUTE public.report_slot_context(p_eval_unit text, p_year integer)",
  "authenticated EXECUTE public.report_submit_cards(p_report_id bigint)",
  "authenticated EXECUTE public.start_ai_request(p_feature text, p_card_id text, p_mode text, p_job text, p_key_hashes text[], p_batch boolean)",
];

const sorted = (a: string[]) => [...a].sort();

test("공개 표·열 쓰기 권한(authenticated·anon)이 기대 목록과 같다 — 넓히려면 이 목록부터(TRUNCATE·REFERENCES·TRIGGER·정책 없는 명령·앱이 안 쓰는 표 쓰기는 없음)", async () => {
  assert.deepEqual(sorted(await tableWrites()), sorted(TABLE_WRITES));
});

test("공개 시퀀스: 로그인 사용자는 USAGE만(값 바꾸기 없음), 비로그인은 없음", async () => {
  assert.deepEqual(sorted(await sequenceGrants()), sorted(SEQUENCES));
});

test("공개 함수 실행 권한(rpc로 부를 수 있는 것)이 기대 목록과 같다 — 비로그인은 확인용 app_write_probe만", async () => {
  assert.deepEqual(sorted(await functionGrants()), sorted(FUNCTIONS));
});

test("경평 초안 판 기록 표(card_report_draft_versions — 20261118120000): 로그인 사용자는 읽기만(쓰기 권한·쓰기 정책 없음 — 트리거만 씀), 시퀀스·트리거 함수 실행 권한 없음", async () => {
  const t = await rows<{ role: string; sel: boolean; ins: boolean; upd: boolean; del: boolean }>(
    `select r.role, has_table_privilege(r.role, 'public.card_report_draft_versions', 'SELECT') as sel, has_table_privilege(r.role, 'public.card_report_draft_versions', 'INSERT') as ins,
            has_table_privilege(r.role, 'public.card_report_draft_versions', 'UPDATE') as upd, has_table_privilege(r.role, 'public.card_report_draft_versions', 'DELETE') as del
       from (values ('anon'), ('authenticated')) r(role) order by 1`,
  );
  assert.deepEqual(t.map((x) => [x.role, x.sel, x.ins, x.upd, x.del]), [["anon", false, false, false, false], ["authenticated", true, false, false, false]]);
  const policies = (await clientPolicies()).filter((p) => p.tbl === "card_report_draft_versions").map((p) => `${p.name}:${p.cmd}`);
  assert.deepEqual(policies, ["card_report_draft_versions_read:r"], "읽기 정책 하나뿐");
  const seq = await rows<{ p: boolean }>("select has_sequence_privilege('authenticated', 'public.card_report_draft_versions_id_seq', 'USAGE') or has_sequence_privilege('anon', 'public.card_report_draft_versions_id_seq', 'USAGE') as p");
  assert.equal(seq[0].p, false, "시퀀스 권한 없음");
  const fn = await rows<{ definer: boolean; auth: boolean; anon: boolean }>(
    "select p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'keep_card_report_draft_version'",
  );
  assert.deepEqual(fn, [{ definer: true, auth: false, anon: false }], "트리거 함수: private security definer, 로그인 사용자·비로그인 실행 권한 없음");
});

test("카드 작성본 판 기록 표(card_version_edits — 20261127100000): 로그인 사용자는 읽기만(쓰기 권한·쓰기 정책 없음 — 트리거만 씀), 읽기 정책은 카드 읽기 판정, 시퀀스·트리거 함수 실행 권한 없음, 트리거 둘(시작·data 바뀐 저장)", async () => {
  const t = await rows<{ role: string; sel: boolean; ins: boolean; upd: boolean; del: boolean }>(
    `select r.role, has_table_privilege(r.role, 'public.card_version_edits', 'SELECT') as sel, has_table_privilege(r.role, 'public.card_version_edits', 'INSERT') as ins,
            has_table_privilege(r.role, 'public.card_version_edits', 'UPDATE') as upd, has_table_privilege(r.role, 'public.card_version_edits', 'DELETE') as del
       from (values ('anon'), ('authenticated')) r(role) order by 1`,
  );
  assert.deepEqual(t.map((x) => [x.role, x.sel, x.ins, x.upd, x.del]), [["anon", false, false, false, false], ["authenticated", true, false, false, false]]);
  const policies = (await clientPolicies()).filter((p) => p.tbl === "card_version_edits").map((p) => `${p.name}:${p.cmd}:${p.qual}`);
  assert.deepEqual(policies, ["card_version_edits_read:r:(private.is_staff() OR (card_id = ANY (private.my_card_ids()::text[])) OR (card_id = ANY (private.view_card_ids()::text[])))"], "읽기 정책 하나뿐(card_versions_read와 같은 판정 — 20261208100000 집합 꼴 + 열람 범위 20261211120000)");
  const seq = await rows<{ p: boolean }>("select has_sequence_privilege('authenticated', 'public.card_version_edits_id_seq', 'USAGE') or has_sequence_privilege('anon', 'public.card_version_edits_id_seq', 'USAGE') as p");
  assert.equal(seq[0].p, false, "시퀀스 권한 없음");
  const fn = await rows<{ definer: boolean; auth: boolean; anon: boolean }>(
    "select p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'record_card_version_edit'",
  );
  assert.deepEqual(fn, [{ definer: true, auth: false, anon: false }], "트리거 함수: private security definer, 로그인 사용자·비로그인 실행 권한 없음");
  const trg = await rows<{ t: string }>("select tgname as t from pg_trigger where tgrelid = 'public.card_versions'::regclass and not tgisinternal and tgname like 'card_versions_edit_log%' order by 1");
  assert.deepEqual(trg.map((x) => x.t), ["card_versions_edit_log_insert", "card_versions_edit_log_update"]);
  // card_id에는 외래키 없음(PostgREST 다대다 모호 방지 — cards와 card_versions를 함께 잇지 않음), version_id만 card_versions로
  const fks = await rows<{ ref: string }>("select confrelid::regclass::text as ref from pg_constraint where conrelid = 'public.card_version_edits'::regclass and contype = 'f' order by 1");
  assert.deepEqual(fks.map((x) => x.ref), ["auth.users", "card_versions"]);
});

test("접속 기록 표(access_logs)·운영 스위치 표(app_switches — 20261118140000): 로그인 사용자는 읽기만(쓰기 권한·쓰기 정책 없음 — rpc만 씀), 시퀀스·트리거 함수 실행 권한 없음, 읽기 정책은 접속 기록 관리자만·스위치 전체", async () => {
  for (const t of ["access_logs", "app_switches"]) {
    const r = await rows<{ role: string; sel: boolean; ins: boolean; upd: boolean; del: boolean }>(
      `select r.role, has_table_privilege(r.role, $1, 'SELECT') as sel, has_table_privilege(r.role, $1, 'INSERT') as ins,
              has_table_privilege(r.role, $1, 'UPDATE') as upd, has_table_privilege(r.role, $1, 'DELETE') as del
         from (values ('anon'), ('authenticated')) r(role) order by 1`,
      [`public.${t}`],
    );
    assert.deepEqual(r.map((x) => [x.role, x.sel, x.ins, x.upd, x.del]), [["anon", false, false, false, false], ["authenticated", true, false, false, false]], t);
  }
  const policies = (await clientPolicies()).filter((p) => p.tbl === "access_logs" || p.tbl === "app_switches").map((p) => `${p.tbl}.${p.name}:${p.cmd}:${p.qual}`);
  assert.deepEqual(policies, ["access_logs.access_logs_read:r:private.is_admin()", "app_switches.app_switches_read:r:true"]);
  const seq = await rows<{ p: boolean }>("select has_sequence_privilege('authenticated', 'public.access_logs_id_seq', 'USAGE') or has_sequence_privilege('anon', 'public.access_logs_id_seq', 'USAGE') as p");
  assert.equal(seq[0].p, false, "시퀀스 권한 없음");
  const fn = await rows<{ auth: boolean; anon: boolean }>(
    "select has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'access_logs_immutable'",
  );
  assert.deepEqual(fn, [{ auth: false, anon: false }], "위·변조 막기 트리거 함수: 로그인 사용자·비로그인 실행 권한 없음");
  const trg = await rows<{ t: string }>("select tgname as t from pg_trigger where tgrelid = 'public.access_logs'::regclass and not tgisinternal order by 1");
  assert.deepEqual(trg.map((x) => x.t), ["access_logs_no_delete", "access_logs_no_truncate", "access_logs_no_update"]);
});

test("공통 지식 판 번호 표(knowledge_rev — 20261208120000): 로그인 사용자는 읽기만(쓰기 권한·쓰기 정책 없음 — 트리거만 씀), 읽기 정책은 구성원, 트리거 함수는 private security definer·실행 권한 없음, 문장 단위 트리거 둘", async () => {
  const t = await rows<{ role: string; sel: boolean; ins: boolean; upd: boolean; del: boolean }>(
    `select r.role, has_table_privilege(r.role, 'public.knowledge_rev', 'SELECT') as sel, has_table_privilege(r.role, 'public.knowledge_rev', 'INSERT') as ins,
            has_table_privilege(r.role, 'public.knowledge_rev', 'UPDATE') as upd, has_table_privilege(r.role, 'public.knowledge_rev', 'DELETE') as del
       from (values ('anon'), ('authenticated')) r(role) order by 1`,
  );
  assert.deepEqual(t.map((x) => [x.role, x.sel, x.ins, x.upd, x.del]), [["anon", false, false, false, false], ["authenticated", true, false, false, false]]);
  const policies = (await clientPolicies()).filter((p) => p.tbl === "knowledge_rev").map((p) => `${p.name}:${p.cmd}:${p.qual}`);
  assert.deepEqual(policies, ["knowledge_rev_read:r:private.is_member()"]);
  const fn = await rows<{ definer: boolean; auth: boolean; anon: boolean }>(
    "select p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'bump_knowledge_rev'",
  );
  assert.deepEqual(fn, [{ definer: true, auth: false, anon: false }]);
  // tgtype 비트 0 = 행 단위(ROW) — 둘 다 0이어야 문장 단위
  const trg = await rows<{ t: string; row: boolean }>("select tgname as t, (tgtype & 1) = 1 as row from pg_trigger where tgrelid = 'public.knowledge_chunks'::regclass and not tgisinternal and tgname like 'knowledge_chunks_rev%' order by 1");
  assert.deepEqual(trg.map((x) => [x.t, x.row]), [["knowledge_chunks_rev", false], ["knowledge_chunks_rev_truncate", false]]);
});

test("평가구분 표(20261123100000·20261123110000): 정책은 명령별 이름 그대로(설정 두 표는 읽기·고치기뿐 — 넣기·지우기 정책 없음), 판정 함수는 로그인 사용자가 실행하고 트리거 함수는 실행 권한 없음, 비로그인은 아무것도 못 함", async () => {
  const policies = (await clientPolicies()).filter((p) => /^eval_(managers|kind_settings|unit_settings|unit_cards)$/.test(p.tbl)).map((p) => `${p.tbl}.${p.name}:${p.cmd}`);
  assert.deepEqual(policies, [
    "eval_kind_settings.eval_kind_settings_read:r", "eval_kind_settings.eval_kind_settings_update:w",
    "eval_managers.eval_managers_delete:d", "eval_managers.eval_managers_insert:a", "eval_managers.eval_managers_read:r",
    "eval_unit_cards.eval_unit_cards_delete:d", "eval_unit_cards.eval_unit_cards_insert:a", "eval_unit_cards.eval_unit_cards_read:r", "eval_unit_cards.eval_unit_cards_update:w",
    "eval_unit_settings.eval_unit_settings_read:r", "eval_unit_settings.eval_unit_settings_update:w",
  ]);
  const fns = await rows<{ f: string; definer: boolean; auth: boolean; anon: boolean }>(
    `select p.proname as f, p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname in ('is_eval_manager', 'can_read_eval', 'can_read_eval_unit', 'can_write_eval_unit', 'guard_eval_manager', 'log_eval_manager_access_event', 'guard_eval_kind_unit')
      order by 1`,
  );
  assert.deepEqual(fns.map((x) => [x.f, x.definer, x.auth, x.anon]), [
    ["can_read_eval", true, true, false],
    ["can_read_eval_unit", true, true, false],
    ["can_write_eval_unit", true, true, false],
    ["guard_eval_kind_unit", false, false, false], // invoker — current_user로 호출 역할을 봄
    ["guard_eval_manager", true, false, false],
    ["is_eval_manager", true, true, false],
    ["log_eval_manager_access_event", true, false, false],
  ]);
  for (const t of ["eval_managers", "eval_kind_settings", "eval_unit_settings", "eval_unit_cards"]) {
    const r = await rows<{ sel: boolean; w: boolean }>(
      "select has_table_privilege('anon', $1, 'SELECT') as sel, has_table_privilege('anon', $1, 'INSERT') or has_table_privilege('anon', $1, 'UPDATE') or has_table_privilege('anon', $1, 'DELETE') as w",
      [`public.${t}`],
    );
    assert.deepEqual(r[0], { sel: false, w: false }, `비로그인 ${t}`);
  }
});

test("평가구분 지표 초안·자료 파일(20261123120000·20261123140000·범위 검사 20261127110000): 정책은 명령별 이름 그대로(판 기록·고치기 이력은 읽기만), 판·이력 표는 쓰기 권한·시퀀스 권한 없음, 트리거 함수는 실행 권한 없음·판정 도우미는 로그인 사용자 실행, 비로그인은 아무것도 못 함", async () => {
  const policies = (await clientPolicies()).filter((p) => /^eval_(unit_drafts|unit_draft_versions|unit_draft_edits|materials)$/.test(p.tbl)).map((p) => `${p.tbl}.${p.name}:${p.cmd}`);
  assert.deepEqual(policies, [
    "eval_materials.eval_materials_delete:d", "eval_materials.eval_materials_insert:a", "eval_materials.eval_materials_read:r", "eval_materials.eval_materials_update:w",
    "eval_unit_draft_edits.eval_unit_draft_edits_read:r",
    "eval_unit_draft_versions.eval_unit_draft_versions_read:r",
    "eval_unit_drafts.eval_unit_drafts_delete:d", "eval_unit_drafts.eval_unit_drafts_insert:a", "eval_unit_drafts.eval_unit_drafts_read:r", "eval_unit_drafts.eval_unit_drafts_update:w",
  ]);
  for (const t of ["eval_unit_draft_versions", "eval_unit_draft_edits"]) {
    const r = await rows<{ role: string; sel: boolean; ins: boolean; upd: boolean; del: boolean }>(
      `select r.role, has_table_privilege(r.role, $1, 'SELECT') as sel, has_table_privilege(r.role, $1, 'INSERT') as ins,
              has_table_privilege(r.role, $1, 'UPDATE') as upd, has_table_privilege(r.role, $1, 'DELETE') as del
         from (values ('anon'), ('authenticated')) r(role) order by 1`,
      [`public.${t}`],
    );
    assert.deepEqual(r.map((x) => [x.role, x.sel, x.ins, x.upd, x.del]), [["anon", false, false, false, false], ["authenticated", true, false, false, false]], t);
    const seq = await rows<{ p: boolean }>("select has_sequence_privilege('authenticated', $1, 'USAGE') or has_sequence_privilege('anon', $1, 'USAGE') as p", [`public.${t}_id_seq`]);
    assert.equal(seq[0].p, false, `${t} 시퀀스 권한 없음`);
  }
  for (const t of ["eval_unit_drafts", "eval_materials"]) {
    const r = await rows<{ sel: boolean; w: boolean }>(
      "select has_table_privilege('anon', $1, 'SELECT') as sel, has_table_privilege('anon', $1, 'INSERT') or has_table_privilege('anon', $1, 'UPDATE') or has_table_privilege('anon', $1, 'DELETE') as w",
      [`public.${t}`],
    );
    assert.deepEqual(r[0], { sel: false, w: false }, `비로그인 ${t}`);
  }
  const fns = await rows<{ f: string; definer: boolean; auth: boolean; anon: boolean }>(
    `select p.proname as f, p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname in ('keep_eval_unit_draft_version', 'eval_material_locked', 'guard_eval_material_delete', 'guard_eval_material_units', 'eval_kind_of_path')
      order by 1`,
  );
  assert.deepEqual(fns.map((x) => [x.f, x.definer, x.auth, x.anon]), [
    ["eval_kind_of_path", false, true, false], // 경로 꼴만 보는 순수 함수(객체 정책이 씀)
    ["eval_material_locked", true, true, false], // 행·객체 정책이 로그인 사용자로 부름
    ["guard_eval_material_delete", true, false, false],
    ["guard_eval_material_units", true, false, false], // 범위 검사 트리거 함수(20261127110000) — 실행 권한 없음
    ["keep_eval_unit_draft_version", true, false, false],
  ]);
});

test("비로그인은 공개 표를 읽지도 못하고 private 스키마도 못 씀", async () => {
  const readable = await rows<{ t: string }>("select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and has_table_privilege('anon', c.oid, 'SELECT')");
  assert.deepEqual(readable, []);
  assert.equal((await rows<{ u: boolean }>("select has_schema_privilege('anon', 'private', 'USAGE') as u"))[0].u, false);
});

test("보고서 추가자료 잠금 판정(20261125201000): private.report_materials_locked는 로그인 사용자가 실행(행·객체 정책이 부름)·비로그인은 못 함, 지우기 정책 둘 다 맨 위 AND 항에 「잠기지 않음」", async () => {
  const fn = await rows<{ definer: boolean; auth: boolean; anon: boolean }>(
    "select p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'report_materials_locked'",
  );
  assert.deepEqual(fn, [{ definer: true, auth: true, anon: false }]);
  const policies = [...(await clientPolicies()), ...(await clientPolicies("storage"))].filter((p) => p.name === "report_materials_delete" || p.name === "report_materials_objects_delete");
  assert.deepEqual(policies.map((p) => p.name).sort(), ["report_materials_delete", "report_materials_objects_delete"]);
  for (const p of policies) {
    const ands = topLevel(p.qual ?? "", "AND").map((x) => x.replace(/\s+/g, " "));
    assert.ok(ands.some((x) => /^\(*not private\.report_materials_locked\(/i.test(x)), `${p.name}: ${p.qual}`);
    assert.ok(ands.some((x) => /private\.can_edit_report_content\(/.test(x)), p.name);
  }
});

// 금기 2(모든 테이블에 RLS)와 security definer 함수의 search_path 고정(QA Q4-01, 2026-11-22). 위 쓰기 목록은 읽기 권한을 안 보므로
// 읽기만 준 표에 RLS를 잊으면 거기서는 안 잡힘 — 여기서 표·함수 전부를 봄.
test("공개 스키마의 모든 표(일반·분할)는 RLS가 켜져 있다 — 금기 2", async () => {
  const all = await rows<{ t: string; rls: boolean }>(
    "select c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1",
  );
  assert.ok(all.length > 0, "공개 표를 하나도 못 찾음");
  assert.deepEqual(all.filter((x) => !x.rls).map((x) => x.t), [], "RLS 없는 공개 표");
});

test("public·private 스키마의 security definer 함수는 모두 search_path를 빈 값으로 고정한다(set search_path = '')", async () => {
  const fns = await rows<{ f: string; fixed: boolean }>(
    `select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as f,
            coalesce('search_path=""' = any(p.proconfig), false) as fixed
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef
      order by 1`,
  );
  assert.ok(fns.length > 0, "security definer 함수를 하나도 못 찾음");
  assert.deepEqual(fns.filter((x) => !x.fixed).map((x) => x.f), [], "search_path를 고정하지 않은 security definer 함수");
});

test("앞으로 만드는 공개 표·시퀀스·함수는 기본으로 닫힘(마이그레이션이 명시적으로 grant 해야 함), private 판정 함수는 로그인 사용자가 실행", async () => {
  await db.exec(`
    create table public.zz_new (id bigint generated always as identity primary key, v text);
    create function public.zz_rpc() returns int language sql as $$ select 1 $$;
    create function private.zz_check() returns boolean language sql as $$ select true $$;
  `);
  try {
    const t = await rows<{ role: string; p: boolean }>(
      "select r.role, has_table_privilege(r.role, 'public.zz_new', 'SELECT') or has_table_privilege(r.role, 'public.zz_new', 'INSERT') or has_table_privilege(r.role, 'public.zz_new', 'UPDATE') or has_table_privilege(r.role, 'public.zz_new', 'DELETE') or has_table_privilege(r.role, 'public.zz_new', 'TRUNCATE') as p from (values ('anon'), ('authenticated')) r(role)",
    );
    assert.deepEqual(t.map((x) => [x.role, x.p]), [["anon", false], ["authenticated", false]], "새 표");
    const s = await rows<{ p: boolean }>("select has_sequence_privilege('authenticated', 'public.zz_new_id_seq', 'USAGE') or has_sequence_privilege('anon', 'public.zz_new_id_seq', 'USAGE') as p");
    assert.equal(s[0].p, false, "새 시퀀스");
    const f = await rows<{ anon: boolean; auth: boolean; svc: boolean }>("select has_function_privilege('anon', 'public.zz_rpc()', 'EXECUTE') as anon, has_function_privilege('authenticated', 'public.zz_rpc()', 'EXECUTE') as auth, has_function_privilege('service_role', 'public.zz_rpc()', 'EXECUTE') as svc");
    assert.deepEqual(f[0], { anon: false, auth: false, svc: true }, "새 공개 함수(서비스 키는 그대로)");
    const p = await rows<{ anon: boolean; auth: boolean }>("select has_function_privilege('anon', 'private.zz_check()', 'EXECUTE') as anon, has_function_privilege('authenticated', 'private.zz_check()', 'EXECUTE') as auth");
    assert.deepEqual(p[0], { anon: false, auth: true }, "새 private 판정 함수(RLS 정책이 로그인 사용자로 부름)");
  } finally {
    await db.exec("drop table public.zz_new; drop function public.zz_rpc(); drop function private.zz_check();");
  }
});

// ── 쓰기 정책 구조(근본책 2·3단계, 2026-11-17) ─────────────────────────────────────────
// 로그인 사용자(또는 PUBLIC)에게 걸린 공개 표의 쓰기 정책은 모두 「앱 서버 경유 표지」(private.app_write())를 쓰기 쪽 식의
// **맨 위 AND 항 하나로** 가져야 합니다(삽입·갱신은 WITH CHECK, 삭제는 USING). OR·NOT·CASE 안에 들어가면 무력해지므로 인정하지 않습니다.
// FOR ALL 정책은 두지 않습니다(USING이 읽기에도 쓰여 표지를 넣으면 읽기까지 막히고, 안 넣으면 삭제가 표지 없이 통과).
// 로그인 사용자가 부를 수 있는 공개 security definer 함수는 본문 첫 문장에서 표지를 확인해야 합니다(RLS를 거치지 않으므로).
// 새 표·정책·rpc를 만들 때 표지를 잊으면 여기서 실패합니다. 예외는 이름과 이유를 적어 아래 배열에 — 비어 있는 것이 목표.

/** 표지 없이 두는 쓰기 정책 `표.정책` → 이유 */
const POLICY_EXCEPTIONS: Record<string, string> = {};
/** 표지 확인 없이 두는 공개 security definer 함수 이름 → 이유 */
const DEFINER_EXCEPTIONS: Record<string, string> = {
  app_write_probe: "확인용 — 표지가 실렸는지 true·false만 돌려주고 아무것도 쓰지 않음",
};

/** 따옴표·괄호 밖의 맨 위 단계에서 sep(대문자 키워드)로 나눔. 겉을 감싼 괄호는 벗김 */
function topLevel(expr: string, sep: "AND" | "OR"): string[] {
  let s = expr.trim();
  const wrapped = (x: string) => {
    if (!x.startsWith("(") || !x.endsWith(")")) return false;
    let depth = 0;
    let q = false;
    for (let i = 0; i < x.length; i++) {
      const ch = x[i];
      if (ch === "'") q = !q;
      if (q) continue;
      if (ch === "(") depth++;
      if (ch === ")" && --depth === 0 && i < x.length - 1) return false;
    }
    return true;
  };
  while (wrapped(s)) s = s.slice(1, -1).trim();
  const parts: string[] = [];
  let depth = 0;
  let q = false;
  let start = 0;
  const tok = ` ${sep} `;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") q = !q;
    if (q) continue;
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth === 0 && s.startsWith(tok, i)) {
      parts.push(s.slice(start, i).trim());
      start = i + tok.length;
      i += tok.length - 1;
    }
  }
  parts.push(s.slice(start).trim());
  return parts;
}

/** 식의 맨 위 AND 항 가운데 하나가 정확히 private.app_write() 인가(OR가 맨 위에 있으면 AND 항이 식 전체 하나라서 거짓) */
function hasAppWriteConjunct(expr: string | null): boolean {
  if (!expr) return false;
  if (topLevel(expr, "OR").length > 1) return false;
  const unwrap = (x: string) => topLevel(x, "AND").length === 1 ? topLevel(x, "AND")[0] : x;
  return topLevel(expr, "AND").some((p) => unwrap(p) === "private.app_write()");
}

test("표지 판정 도우미: 맨 위 AND 항만 인정하고 OR·NOT 안의 표지는 인정하지 않음", () => {
  assert.equal(hasAppWriteConjunct("(private.can_write_card(card_id) AND private.app_write())"), true);
  assert.equal(hasAppWriteConjunct("((a = 'x AND private.app_write()') AND (private.app_write()))"), true);
  assert.equal(hasAppWriteConjunct("private.app_write()"), true);
  assert.equal(hasAppWriteConjunct("(private.can_write_card(card_id) OR private.app_write())"), false);
  assert.equal(hasAppWriteConjunct("((private.is_staff() AND private.app_write()) OR private.is_admin())"), false);
  assert.equal(hasAppWriteConjunct("(private.is_staff() AND (private.is_admin() OR private.app_write()))"), false);
  assert.equal(hasAppWriteConjunct("(private.is_staff() AND (NOT private.app_write()))"), false);
  assert.equal(hasAppWriteConjunct("(private.is_staff() AND (a = 'private.app_write()'))"), false);
  assert.equal(hasAppWriteConjunct(null), false);
});

type PolicyRow = { tbl: string; name: string; cmd: string; permissive: boolean; qual: string | null; check: string | null };

/**
 * 스키마(기본 public) 표 정책 가운데 로그인 사용자·비로그인·PUBLIC에 걸린 것(식은 pg_get_expr로 되살린 글).
 * 질의당 한 번 꼴로 감싼 호출 「( SELECT private.fn() AS fn)」은 「private.fn()」로 펴서 돌려줌(20261207130000 — 이 시험들은 판정 구조만 보고, 감쌈은 아래 따로 시험)
 */
async function clientPolicies(schema = "public"): Promise<PolicyRow[]> {
  const unwrap = (x: string | null) => x?.replace(/\( SELECT (private\.\w+\(\)) AS \w+\)/g, "$1") ?? null;
  const list = await rows<PolicyRow>(
    `select c.relname as tbl, p.polname as name, p.polcmd::text as cmd, p.polpermissive as permissive,
            pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as check
       from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = $1
        and (0 = any(p.polroles) or exists (select 1 from pg_roles r where r.oid = any(p.polroles) and r.rolname in ('authenticated', 'anon')))
      order by 1, 2`,
    [schema],
  );
  return list.map((p) => ({ ...p, qual: unwrap(p.qual), check: unwrap(p.check) }));
}

test("공개 표에 FOR ALL 정책이 없다(명령별로 나누고 읽기 정책은 따로)", async () => {
  const all = (await clientPolicies()).filter((p) => p.cmd === "*").map((p) => `${p.tbl}.${p.name}`);
  assert.deepEqual(all, [], `FOR ALL 정책: ${all.join(", ")}`);
});

test("공개 표의 쓰기 정책(삽입·갱신 WITH CHECK, 삭제 USING)은 모두 맨 위 AND 항에 private.app_write()가 있다 — 예외는 POLICY_EXCEPTIONS에 이유와 함께", async () => {
  const missing: string[] = [];
  for (const p of await clientPolicies()) {
    if (!p.permissive) continue; // 제한(RESTRICTIVE) 정책은 허용 범위를 좁히기만 함
    const key = `${p.tbl}.${p.name}`;
    if (key in POLICY_EXCEPTIONS) continue;
    const need =
      p.cmd === "a" ? [["WITH CHECK", p.check]] :
      p.cmd === "w" ? [["WITH CHECK", p.check]] :
      p.cmd === "d" ? [["USING", p.qual]] :
      p.cmd === "*" ? [["USING", p.qual], ["WITH CHECK", p.check ?? p.qual]] : [];
    for (const [where, expr] of need) if (!hasAppWriteConjunct(expr as string | null)) missing.push(`${key}(${p.cmd === "a" ? "INSERT" : p.cmd === "w" ? "UPDATE" : p.cmd === "d" ? "DELETE" : "ALL"} ${where})`);
  }
  assert.deepEqual(missing, [], `표지 빠진 정책 ${missing.length}개:\n  ${missing.join("\n  ")}`);
  const names = new Set((await clientPolicies()).map((p) => `${p.tbl}.${p.name}`));
  assert.deepEqual(Object.keys(POLICY_EXCEPTIONS).filter((k) => !names.has(k)), [], "예외 목록에 남은 없는 정책");
});

// 저장소(20261118100000): storage.objects의 쓰기 정책도 맨 위 AND 항에 표지 — Storage 서버가 요청 머리글을 request.headers로 넘김(마이그레이션 머리 주석).
// FOR ALL 두 개(knowledge_objects_write·card_originals_objects_write)는 이름을 지키려고 남기되 USING·WITH CHECK 둘 다에 표지(같은 사람의 읽기는 따로 있는 …_read 정책이 맡음).
// 읽기 정책은 표지를 요구하지 않음(서명 URL·목록·내려받기는 그대로). 예외는 평가담당의 원장 그림 읽기(20261125100000) 하나 — 기존 읽기 정책에 덧붙인
// 보기 전용 통로라 앱 서버(서명 주소 만들기)만 통과하고 Storage API 직접 호출은 막음(맨 위 AND 항).
test("저장소 객체의 쓰기 정책(넣기·지우기·FOR ALL)은 모두 맨 위 AND 항에 private.app_write()가 있고, 읽기 정책에는 없다(평가담당 원장 그림 읽기만 맨 위 AND 항에 있음)", async () => {
  const policies = (await clientPolicies("storage")).filter((p) => p.tbl === "objects");
  const missing: string[] = [];
  for (const p of policies) {
    const need = p.cmd === "a" || p.cmd === "w" ? [p.check] : p.cmd === "d" ? [p.qual] : p.cmd === "*" ? [p.qual, p.check ?? p.qual] : [];
    if (need.some((expr) => !hasAppWriteConjunct(expr))) missing.push(`${p.name}(${p.cmd})`);
  }
  assert.deepEqual(missing, [], `표지 빠진 저장소 정책 ${missing.length}개`);
  const reads = policies.filter((p) => p.cmd === "r");
  assert.deepEqual(reads.filter((p) => (p.qual ?? "").includes("app_write")).map((p) => p.name), ["card_originals_objects_eval_read"], "읽기 정책은 표지와 무관(평가담당 원장 그림 읽기만)");
  assert.ok(hasAppWriteConjunct(reads.find((p) => p.name === "card_originals_objects_eval_read")?.qual ?? null), "평가담당 원장 그림 읽기: 표지가 맨 위 AND 항");
  // 정책 수가 바뀌면(새 버킷·정책) 이 시험과 migrations.test.ts 저장소 사례를 함께 봄
  assert.deepEqual(
    policies.map((p) => `${p.name}:${p.cmd}`),
    [
      "card_imports_objects_delete:d", "card_imports_objects_insert:a", "card_imports_objects_read:r",
      "card_materials_objects_delete:d", "card_materials_objects_insert:a", "card_materials_objects_read:r",
      "card_originals_objects_eval_read:r", "card_originals_objects_import:a", "card_originals_objects_read:r", "card_originals_objects_write:*",
      "eval_materials_objects_delete:d", "eval_materials_objects_insert:a", "eval_materials_objects_read:r",
      "knowledge_objects_read:r", "knowledge_objects_write:*",
      "report_finals_objects_delete:d", "report_finals_objects_insert:a", "report_finals_objects_read:r",
      "report_materials_objects_delete:d", "report_materials_objects_insert:a", "report_materials_objects_read:r",
    ],
  );
});

/** 본문에서 주석을 지우고 첫 begin 다음 첫 문장이 표지 확인(거절)인가 */
function guardsFirst(src: string): boolean {
  const s = src.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").toLowerCase();
  const m = /\bbegin\b([\s\S]*)/.exec(s);
  if (!m) return false;
  return /^\s*if\s+not\s+private\.app_write\(\)\s+then\s+raise\s+exception\b[^;]*;\s*end\s+if\s*;/.test(m[1]);
}

test("표지 확인 도우미: 첫 문장이 「if not private.app_write() then raise …; end if;」일 때만 인정", () => {
  const ok = "\ndeclare v int;\nbegin\n  -- 앱 서버 경유\n  if not private.app_write() then raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501'; end if;\n  return 1;\nend;";
  assert.equal(guardsFirst(ok), true);
  assert.equal(guardsFirst("\nbegin\n  perform 1;\n  if not private.app_write() then raise exception 'x'; end if;\nend;"), false);
  assert.equal(guardsFirst("\nbegin\n  if not private.app_write() or true then raise exception 'x'; end if;\nend;"), false);
  assert.equal(guardsFirst(" select private.app_write() "), false);
});

test("로그인 사용자가 부를 수 있는 공개 security definer 함수는 본문 첫 문장에서 표지를 확인한다 — 예외는 DEFINER_EXCEPTIONS에 이유와 함께", async () => {
  const fns = await rows<{ name: string; lang: string; src: string }>(
    `select p.proname as name, l.lanname as lang, p.prosrc as src
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
      where n.nspname = 'public' and p.prosecdef and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))
      order by 1`,
  );
  const missing = fns.filter((f) => !(f.name in DEFINER_EXCEPTIONS) && !(f.lang === "plpgsql" && guardsFirst(f.src))).map((f) => `${f.name}(${f.lang})`);
  assert.deepEqual(missing, [], `표지 확인 빠진 security definer 함수 ${missing.length}개: ${missing.join(", ")}`);
  const unused = Object.keys(DEFINER_EXCEPTIONS).filter((k) => !fns.some((f) => f.name === k));
  assert.deepEqual(unused, [], "예외 목록에 남은 없는 함수");
});

// ── 정책 식의 행 독립 호출은 질의당 한 번(2026-12-07 속도 S1 — 20261207130000) ─────────────────────────────
// private 판정 함수는 SECURITY DEFINER라 인라인되지 않아, 정책에 그냥 쓰면 행마다 실행됨(운영 실측 부서 담당자 30~270배).
// 인자가 행 값에 기대지 않는 호출(인자 없음·상수뿐)은 (select private.fn())로 감싸 InitPlan으로 한 번만 평가되게 함. 행 열을 받는 호출은 그대로.

/** 식에서 감싸지 않은 행 독립 private 호출의 함수 이름 — 감싼 꼴 「( SELECT private.fn(…) AS fn)」과 따옴표 안 글은 셈하지 않음 */
function bareRowFreeCalls(expr: string | null): string[] {
  if (!expr) return [];
  const s = expr.replace(/'(?:[^']|'')*'/g, "''");
  const out: string[] = [];
  for (const m of s.matchAll(/(?<![\w.])(private\.\w+)\(/g)) {
    let depth = 0;
    let j = m.index + m[0].length - 1;
    for (; j < s.length; j++) {
      if (s[j] === "(") depth++;
      else if (s[j] === ")" && --depth === 0) break;
    }
    const args = s.slice(m.index + m[0].length, j).replace(/''/g, "").replace(/::[\w ."[\]]+/g, "").replace(/\b(NULL|true|false)\b/gi, "");
    if (/[a-z_]/i.test(args)) continue; // 행 값(열)을 받는 호출
    if (/\(\s*SELECT\s+$/i.test(s.slice(0, m.index))) continue; // 이미 감쌈
    out.push(m[1]);
  }
  return out;
}

test("행 독립 호출 판정 도우미: 인자 없음·상수뿐이고 감싸지 않은 호출만", () => {
  assert.deepEqual(bareRowFreeCalls("(private.is_staff() OR private.can_read_card(card_id))"), ["private.is_staff"]);
  assert.deepEqual(bareRowFreeCalls("(( SELECT private.is_staff() AS is_staff) OR private.can_read_card(card_id))"), []);
  assert.deepEqual(bareRowFreeCalls("(private.is_eval_manager('ceo'::text) AND private.is_eval_manager(kind))"), ["private.is_eval_manager"]);
  assert.deepEqual(bareRowFreeCalls("(private.can_write_card(private.card_id_by_uid((storage.foldername(name))[1])) AND private.app_write())"), ["private.app_write"]);
  assert.deepEqual(bareRowFreeCalls("(a = 'private.is_staff()')"), []);
  assert.deepEqual(bareRowFreeCalls(null), []);
});

test("정책 식(public·storage)의 행 독립 private 호출은 모두 (select …)로 감쌈 — 대표 정책의 실행 계획에 InitPlan", async () => {
  const pols = await rows<{ k: string; qual: string | null; chk: string | null }>(
    `select n.nspname || '.' || c.relname || '.' || p.polname as k, pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as chk
       from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'storage') order by 1`,
  );
  const bare = pols.flatMap((p) => [...bareRowFreeCalls(p.qual), ...bareRowFreeCalls(p.chk)].map((f) => `${p.k}: ${f}`));
  assert.deepEqual(bare, [], `감싸지 않은 행 독립 호출 ${bare.length}개 — (select private.fn())로 감쌀 것`);
  await db.exec("set role authenticated");
  try {
    // access_logs_read = (select private.is_admin()) — 행마다가 아니라 한 번(InitPlan)
    const plan = (await rows<{ "QUERY PLAN": string }>("explain (costs off) select * from public.access_logs")).map((r) => r["QUERY PLAN"]).join("\n");
    assert.match(plan, /InitPlan/, plan);
  } finally {
    await db.exec("reset role");
  }
});

// ── 카드 판정은 집합으로(2026-12-08 속도 2단계 P1 — 20261208100000) ─────────────────────────────
// 행 열을 받는 카드 판정 함수(can_read_card·can_write_card·can_read_consult·경로의 card_id_by_uid)를 정책에 쓰면 행마다 실행됨.
// 정책은 (select private.is_staff()) OR 열 = ANY ((select private.my_card_ids())::text[]) 꼴로(옛 함수는 rpc·트리거용으로 남김). 같은 판정인지는 migrations.test.ts 「카드 판정 집합」.
test("정책 식(public·storage)에 행마다 부르는 카드 판정 함수가 없고, 집합 함수 둘은 private security definer·로그인 사용자만 실행 — 카드 읽기 실행 계획은 InitPlan", async () => {
  const left = await rows<{ k: string }>(
    `select n.nspname || '.' || c.relname || '.' || p.polname as k
       from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'storage')
        and concat(pg_get_expr(p.polqual, p.polrelid), ' ', pg_get_expr(p.polwithcheck, p.polrelid)) ~ 'private\\.(can_read_card|can_write_card|can_read_consult|card_id_by_uid)\\('
      order by 1`,
  );
  assert.deepEqual(left.map((r) => r.k), [], "카드 판정 함수를 행마다 부르는 정책");
  const fns = await rows<{ f: string; definer: boolean; auth: boolean; anon: boolean }>(
    `select p.proname as f, p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname in ('my_card_ids', 'my_card_uids') order by 1`,
  );
  assert.deepEqual(fns.map((x) => [x.f, x.definer, x.auth, x.anon]), [["my_card_ids", true, true, false], ["my_card_uids", true, true, false]]);
  await db.exec("set role authenticated");
  try {
    const plan = (await rows<{ "QUERY PLAN": string }>("explain (costs off) select id from public.cards")).map((r) => r["QUERY PLAN"]).join("\n");
    assert.match(plan, /InitPlan/, plan);
    assert.doesNotMatch(plan, /can_read_card/, plan);
  } finally {
    await db.exec("reset role");
  }
});

// ── 열람 범위(부서장·기관장 — 20261211120000) ─────────────────────────────
test("열람 범위 표(view_scopes — 20261211120000): 정책은 명령별 셋(읽기·넣기·지우기 — 고치기 없음), 외래 키 열은 PK가 아님(PostgREST 다대다 모호 방지), 집합 함수 셋은 private security definer·로그인 사용자만 실행, 트리거 함수는 실행 권한 없음, 읽기 정책 10개(+ 경평 초안 최종본 표·객체 읽기 2개 — 20261214100000)에만 열람 집합이 OR로 붙음", async () => {
  const policies = (await clientPolicies()).filter((p) => p.tbl === "view_scopes").map((p) => `${p.name}:${p.cmd}`);
  assert.deepEqual(policies, ["view_scopes_delete:d", "view_scopes_insert:a", "view_scopes_read:r"]);
  const pk = await rows<{ cols: string }>("select pg_get_constraintdef(oid) as cols from pg_constraint where conrelid = 'public.view_scopes'::regclass and contype = 'p'");
  assert.deepEqual(pk.map((x) => x.cols), ["PRIMARY KEY (id)"]);
  const fns = await rows<{ f: string; definer: boolean; auth: boolean; anon: boolean }>(
    `select p.proname as f, p.prosecdef as definer, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth, has_function_privilege('anon', p.oid, 'EXECUTE') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname in ('view_team_ids', 'view_card_ids', 'view_card_uids', 'guard_view_scope', 'log_view_scope_access_event') order by 1`,
  );
  assert.deepEqual(fns.map((x) => [x.f, x.definer, x.auth, x.anon]), [
    ["guard_view_scope", true, false, false],
    ["log_view_scope_access_event", true, false, false],
    ["view_card_ids", true, true, false],
    ["view_card_uids", true, true, false],
    ["view_team_ids", true, true, false],
  ]);
  const r = await rows<{ sel: boolean; w: boolean }>("select has_table_privilege('anon', 'public.view_scopes', 'SELECT') as sel, has_table_privilege('anon', 'public.view_scopes', 'INSERT') or has_table_privilege('anon', 'public.view_scopes', 'DELETE') as w");
  assert.deepEqual(r[0], { sel: false, w: false }, "비로그인");
  // 열람 집합은 읽기 정책에만(쓰기 정책에 붙으면 열람자가 쓰게 됨)
  const withView = [...(await clientPolicies()), ...(await clientPolicies("storage"))].filter((p) => /view_(team|card)_u?ids/.test(`${p.qual} ${p.check}`));
  assert.deepEqual(withView.filter((p) => p.cmd !== "r" || /view_/.test(p.check ?? "")).map((p) => p.name), [], "쓰기 정책에 열람 집합");
  assert.deepEqual(withView.map((p) => p.name).sort(), [
    "card_edits_read", "card_originals_objects_read", "card_report_draft_versions_read", "card_report_drafts_read", "card_report_finals_read", "card_version_edits_read",
    "card_versions_read", "cards_read", "report_draft_edits_read", "report_finals_objects_read", "report_outline_read", "reports_read",
  ]);
});
