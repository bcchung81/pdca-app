-- 평가구분 자료 파일(2026-11-23 — 동반성장 비계량 보고서 초안 M5): eval_materials 표 · 비공개 버킷 eval-materials · 객체 정책 3개 · 확정본 근거 파일 잠금.
-- 계획: docs/plan/동반성장-비계량-구현계획-2026-11-23.md §3.2·§5·§7.3, 설계: 핸드오프 §4.1·§4.2·§4.3(D6)·§10.1 P7, docs/design/evals.md §2·§6.
-- 선례: card_materials(20260925090000_core.sql·20261117170000_material_parse_marker.sql — 열 단위 권한·읽은 글 칸), 근거 잠금(20261104100000),
--   저장소 쓰기 표지(20261118100000). 기존 표·버킷·정책은 건드리지 않습니다.
--
-- 왜: 평가담당이 지표마다(또는 평가구분 공통으로) 자료 파일을 올리고, 카드 첨부와 같은 파이프라인(lib/ai/attachments.ts — 올릴 때 kordoc으로 전체 글 저장,
--   요청 때 통째로)으로 읽습니다. 자료 종류(①~⑦)에 따라 숫자 근거 여부·「근거 아님」 표지가 갈립니다(docs/design/evals.md §6).
--
-- 무엇을:
--   eval_materials  id uuid · kind(기관장평가·동반성장) · year · eval_unit_id(null = 평가구분 공통, 지표 FK restrict) · eval_no(0 = 지표 전체, n = 평가내용 슬롯)
--                   · storage_path(unique) · file_name · mime_type · bytes · is_evidence · doc_type(1~7) · edition(판) · as_of(실적 기준일) · scanned · sensitive
--                   · 읽은 글 칸(card_materials와 같은 이름 7개: sha256·parsed_text·parse_status·parser_version·parsed_at·parse_error·parsed_chars) · created_by·created_at
--     check        평가구분 ↔ 지표: 지표가 있으면 CE-n은 기관장평가, SG-n은 동반성장(eval_units_eval_kind_id와 같은 접두 규칙)
--                  공통 자료(지표 없음)는 eval_no = 0
--                  저장 경로: ^(ce|sg)/(common|(CE|SG)-[0-9]+)/[0-9a-f-]{36}\.[a-z0-9]+$ (영문 소문자 확장자 — 한글 금지)
--                             + 첫 폴더 = 평가구분(ce 기관장평가·sg 동반성장), 둘째 폴더 = 지표 id 또는 common(행의 kind·eval_unit_id와 같음)
--                  숫자 근거: 자료 종류 ②지침 ③계획 ⑤전년 평가 결과 ⑦기타 참고이거나 스캔본이면 is_evidence = false
--                  크기: bytes 1 ~ 50 MiB(버킷 상한·카드 첨부 MATERIAL_MAX_BYTES와 같음), file_name 500자·edition 200자
--                  (parsed_text는 카드 첨부와 같이 상한 없음 — 요청 크기는 앱의 INPUT_BUDGET이 지킴)
--   private.eval_material_locked(storage_path)  확정(confirmed_at)된 eval_unit_drafts의 근거 목록에 든 자료인가 —
--                  spec.sources 배열의 원소 객체 id = 자료 id(종류 열쇠와 무관 — lib/reports/section.ts ReportSource, 자료 종류는 "eval"),
--                  또는 outline.sources의 아무 배열(열쇠 eval 등 — lib/reports/composition.ts Composition.sources)에 자료 id 글이 있음
--   private.guard_eval_material_delete()  행 지우기 전 트리거(D6): 잠긴 자료면 누구도(서비스 키 포함) 못 지움 — 확정을 풀면 지움
--   private.eval_kind_of_path(name)  저장소 경로 → 평가구분(꼴이 틀리면 null). 객체 정책 3개가 씀
--   버킷 eval-materials(비공개, 50 MiB) + 객체 정책 eval_materials_objects_read·_insert·_delete
--
-- 권한(RLS + 열 단위 권한):
--   행     읽기 can_read_eval(kind)(성과관리팀·관리자·그 평가구분 평가담당) · 넣기 is_eval_manager(kind) + 표지 ·
--          고치기 is_eval_manager(kind) + 잠긴 근거가 아님(+ WITH CHECK 표지 — 확정본 근거 자료는 읽은 글·종류도 그대로, card_materials_update와 같은 꼴) ·
--          지우기 is_eval_manager(kind) + 표지(잠긴 근거는 위 트리거가 거절). 성과관리팀은 읽기만. FOR ALL 없음
--   열     넣기 = 등록 칸(id·kind·year·eval_unit_id·eval_no·storage_path·file_name·mime_type·bytes·is_evidence·doc_type·edition·as_of·scanned·sensitive·created_by),
--          고치기 = 읽은 글 칸 7개 + 평가담당이 고치는 칸(is_evidence·doc_type·edition·as_of·eval_no·scanned·sensitive).
--          평가구분·연도·지표·경로·파일 이름·크기·올린 사람은 아무도 못 바꿈(지우고 다시 올림)
--   객체   읽기 can_read_eval(경로의 평가구분) · 넣기 is_eval_manager(경로의 평가구분) + 표지 · 지우기 is_eval_manager + 잠긴 근거 아님 + 표지
--
-- 영향(기존 사용 흐름 무변경): 새 표·버킷·함수·정책뿐. storage.objects의 기존 정책·버킷은 그대로(새 정책은 bucket_id = 'eval-materials'에만 걸림).
--
-- 운영 반영 순서: pnpm db:push(M1~M5 한 번에, D15) → 배포. M3(eval_unit_drafts)가 먼저 있어야 잠금 함수가 만들어집니다(파일 이름 순서).
--   저장소 표지는 20261118100000과 같은 길(Storage 서버가 요청 머리글을 request.headers로 넘김)이라 앱 변경 없이 동작합니다.
--   반영 뒤 확인: 평가담당 계정으로 동반성장 지표에 자료 하나 올리기 → 목록 「읽음」 → 지우기(통합 회차 화면 점검에서).
--
-- 반영 뒤 확인(질의):
--   select id, public, file_size_limit from storage.buckets where id = 'eval-materials';
--   select policyname, cmd, qual, with_check from pg_policies where (tablename = 'eval_materials') or (tablename = 'objects' and policyname like 'eval\_%') order by 1;
--   select privilege_type, column_name from information_schema.column_privileges where grantee = 'authenticated' and table_name = 'eval_materials' and privilege_type <> 'SELECT' order by 1, 2;
--
-- 되돌리기(down — 버킷의 객체를 먼저 비운 뒤):
--   drop policy eval_materials_objects_read on storage.objects;
--   drop policy eval_materials_objects_insert on storage.objects;
--   drop policy eval_materials_objects_delete on storage.objects;
--   delete from storage.buckets where id = 'eval-materials';
--   drop table public.eval_materials;   -- 정책·트리거가 함께 지워짐
--   drop function private.guard_eval_material_delete();
--   drop function private.eval_material_locked(text);
--   drop function private.eval_kind_of_path(text);

-- ── 자료 파일 표 ──────────────────────────────────────────────────────────────────────────
create table public.eval_materials (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('기관장평가', '동반성장')),
  year integer not null check (year between 2020 and 2100),
  eval_unit_id text references public.eval_units (id) on delete restrict,
  eval_no integer not null default 0 check (eval_no >= 0),
  storage_path text not null unique,
  file_name text not null,
  mime_type text,
  bytes bigint,
  -- 자료 표지(docs/design/evals.md §6 — 종류 1 실적·통계 2 편람·지침 3 계획서 4 전년 보고서 5 전년 평가 결과·지적 6 실사 질의응답 7 기타 참고)
  is_evidence boolean not null default false,
  doc_type smallint not null check (doc_type between 1 and 7),
  edition text,
  as_of date,
  scanned boolean not null default false,
  sensitive boolean not null default false,
  -- 읽은 글(card_materials와 같은 이름·꼴 — lib/ai/material-text.ts saveParsed가 씀)
  sha256 text,
  parsed_text text,
  parse_status text not null default 'pending' check (parse_status in ('pending', 'parsed', 'failed')),
  parser_version text,
  parsed_at timestamptz,
  parse_error text,
  parsed_chars integer,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint eval_materials_unit_kind check (
    eval_unit_id is null
    or (kind = '기관장평가' and eval_unit_id ~ '^CE-[0-9]+$')
    or (kind = '동반성장' and eval_unit_id ~ '^SG-[0-9]+$')
  ),
  constraint eval_materials_common_slot check (eval_unit_id is not null or eval_no = 0),
  constraint eval_materials_path check (storage_path ~ '^(ce|sg)/(common|(CE|SG)-[0-9]+)/[0-9a-f-]{36}\.[a-z0-9]+$'),
  constraint eval_materials_path_owner check (
    split_part(storage_path, '/', 1) = case kind when '기관장평가' then 'ce' when '동반성장' then 'sg' end
    and split_part(storage_path, '/', 2) = coalesce(eval_unit_id, 'common')
  ),
  constraint eval_materials_evidence check (not is_evidence or (doc_type not in (2, 3, 5, 7) and not scanned)),
  constraint eval_materials_bytes check (bytes > 0 and bytes <= 52428800),
  constraint eval_materials_file_name_length check (char_length(file_name) between 1 and 500),
  constraint eval_materials_edition_length check (char_length(edition) <= 200)
);
comment on table public.eval_materials is '평가구분 자료 파일(지표별 또는 평가구분 공통 — 버킷 eval-materials). 평가담당·관리자가 올리고 지움, 성과관리팀은 읽기만. 확정된 지표 초안의 근거 파일은 풀기 전에 못 지움';
comment on column public.eval_materials.parsed_text is '앱 서버가 저장소 파일을 읽은 전체 글(사용자 권한 + 표지로 씀 — card_materials와 같음, 잠긴 근거는 못 바꿈). AI 첨부 원문, is_evidence면 숫자 근거';
create index eval_materials_unit_idx on public.eval_materials (kind, year, eval_unit_id);

-- ── 확정본 근거 파일 잠금(D6) ───────────────────────────────────────────────────────────────
-- 근거 목록 = 확정된 지표 초안의 spec.sources(원소 객체의 id) 또는 outline.sources의 배열들(자료 id 글).
-- 지표·평가구분·연도를 따지지 않고 「확정된 어느 지표 초안이든 근거로 적었으면」 잠금(공통 자료는 여러 지표가 씀). 자료 id는 uuid라 다른 종류 근거 id와 겹치지 않음
create function private.eval_material_locked(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.eval_materials m
    join public.eval_unit_drafts d on d.confirmed_at is not null
    where m.storage_path = p_storage_path
      and (
        coalesce(d.spec -> 'sources', '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('id', m.id::text))
        or exists (
          select 1
          from jsonb_each(case when jsonb_typeof(d.outline -> 'sources') = 'object' then d.outline -> 'sources' else '{}'::jsonb end) s
          where jsonb_typeof(s.value) = 'array' and s.value @> jsonb_build_array(to_jsonb(m.id::text))
        )
      )
  )
$$;
comment on function private.eval_material_locked(text) is '평가구분 자료 파일(저장 경로)이 확정된 지표 초안의 근거(spec.sources 원소 id · outline.sources 배열)인가 — 그러면 지우기·고치기 거절';

create function private.guard_eval_material_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.eval_material_locked(old.storage_path) then
    raise exception '확정된 지표 초안의 근거 파일입니다 — 확정을 푼 뒤 지울 수 있습니다' using errcode = '42501';
  end if;
  return old;
end;
$$;
create trigger eval_materials_evidence_lock before delete on public.eval_materials
  for each row execute function private.guard_eval_material_delete();

-- ── 권한·RLS ─────────────────────────────────────────────────────────────────────────────
alter table public.eval_materials enable row level security;

create policy eval_materials_read on public.eval_materials for select to authenticated
  using (private.can_read_eval(kind));
create policy eval_materials_insert on public.eval_materials for insert to authenticated
  with check (private.is_eval_manager(kind) and private.app_write());
create policy eval_materials_update on public.eval_materials for update to authenticated
  using (private.is_eval_manager(kind) and not private.eval_material_locked(storage_path))
  with check (private.is_eval_manager(kind) and not private.eval_material_locked(storage_path) and private.app_write());
create policy eval_materials_delete on public.eval_materials for delete to authenticated
  using (private.is_eval_manager(kind) and private.app_write());

revoke all on public.eval_materials from public, anon, authenticated;
grant select, delete on public.eval_materials to authenticated;
grant insert (id, kind, year, eval_unit_id, eval_no, storage_path, file_name, mime_type, bytes, is_evidence, doc_type, edition, as_of, scanned, sensitive, created_by)
  on public.eval_materials to authenticated;
grant update (sha256, parsed_text, parse_status, parser_version, parsed_at, parse_error, parsed_chars, is_evidence, doc_type, edition, as_of, eval_no, scanned, sensitive)
  on public.eval_materials to authenticated;
grant all on public.eval_materials to service_role;

revoke all on function private.eval_material_locked(text) from public, anon;
grant execute on function private.eval_material_locked(text) to authenticated, service_role;
revoke all on function private.guard_eval_material_delete() from public, anon, authenticated;

-- ── 저장소(비공개 버킷 eval-materials/<ce|sg>/<지표 id 또는 common>/<파일 uuid>.<확장자>) ─────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('eval-materials', 'eval-materials', false, 52428800)
on conflict (id) do nothing;

-- 경로 → 평가구분(꼴이 틀리면 null — 판정 함수가 null이면 거짓). 둘째 폴더의 지표 접두는 첫 폴더와 같아야 함
create function private.eval_kind_of_path(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name ~ '^ce/(common|CE-[0-9]+)/[0-9a-f-]{36}\.[a-z0-9]+$' then '기관장평가'
    when p_name ~ '^sg/(common|SG-[0-9]+)/[0-9a-f-]{36}\.[a-z0-9]+$' then '동반성장'
  end
$$;
comment on function private.eval_kind_of_path(text) is '평가구분 자료 파일 저장 경로(ce|sg/지표 id|common/uuid.확장자) → 평가구분. 꼴이 틀리면 null';
revoke all on function private.eval_kind_of_path(text) from public, anon;
grant execute on function private.eval_kind_of_path(text) to authenticated, service_role;

create policy eval_materials_objects_read on storage.objects for select to authenticated
  using (bucket_id = 'eval-materials' and private.can_read_eval(private.eval_kind_of_path(name)));
create policy eval_materials_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'eval-materials' and private.is_eval_manager(private.eval_kind_of_path(name)) and private.app_write());
create policy eval_materials_objects_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'eval-materials'
    and private.is_eval_manager(private.eval_kind_of_path(name))
    and not private.eval_material_locked(name)
    and private.app_write()
  );
