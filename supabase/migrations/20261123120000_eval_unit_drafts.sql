-- 평가구분 지표 초안 3표(2026-11-23 — 동반성장 비계량 보고서 초안 M3): 지표 초안 · 판 기록 · 블록 고치기 이력 + 확정·풀기 rpc.
-- 계획: docs/plan/동반성장-비계량-구현계획-2026-11-23.md §5·§7.3, 설계: 핸드오프 §4.1·§4.2·§4.3(D6), docs/design/evals.md. 판정 함수는 M1(20261123100000).
--
-- 왜: 평가담당이 경영관리 경평 초안 엔진(구성안 → 승인 → 집필 → 보강)으로 지표 하나에 초안 한 건을 씁니다. 카드 초안(card_report_drafts)과 같은 엔진·저장
--   경로(lib/reports/draft-store.ts saveVersionedRow — 키 열 + updated_at 조건)를 쓰려고 열을 카드 표와 같게 두고, 키만 (지표, 연도)로 바꿉니다.
--   카드 표·정책·트리거·함수는 하나도 건드리지 않고, 같은 일을 하는 것을 eval 이름으로 새로 만듭니다.
--
-- 무엇을:
--   eval_unit_drafts            PK (eval_unit_id, year), 지표 FK restrict. card_report_drafts와 같은 열(spec·warnings·unknown_numbers·model·source_rev·
--                               created_by·created_at·updated_at·구성안 칸 outline·outline_status·outline_warnings·outline_model·outline_at·
--                               outline_approved_by·outline_approved_at) + 확정 칸 confirmed_at·confirmed_by. 같은 제약(내용 있음·구성안 상태·
--                               크기 4 MiB·object) + 확정 제약(확정자는 확정 시각과 함께, 확정은 집필본 spec이 있을 때만)
--   eval_unit_draft_versions    card_report_draft_versions와 같은 열(키만 지표). 판 기록 트리거(카드 트리거 복제 — 저장 직전 판, 같은 사람의
--                               직접 고침(머리글 x-draft-save: text)은 마지막 저장부터 10분 안이면 판 하나, 지표·연도마다 최근 30판). 초안 행을 지우면 판도 지워짐
--   eval_unit_draft_edits       report_draft_edits와 같은 열(키만 지표) — 블록 고치기 이력. 로그인 사용자는 rpc eval_unit_draft_edit_add로만 넣음
--   public.eval_unit_confirm(p_unit, p_year, p_on)   확정(p_on = true)·풀기(false). 첫 문장 앱 서버 표지, 판정 can_write_eval_unit(평가담당·관리자).
--                               이미 같은 상태면 아무것도 바꾸지 않고 성공(changed = false). 확정은 집필본(spec)이 있을 때만.
--                               반환 jsonb {confirmed, confirmed_at, confirmed_by, updated_at, changed} — updated_at은 다음 저장의 버전 조건(touch 트리거가 바꿈)
--   public.eval_unit_draft_edit_add(p_unit, p_year, p_rows)   고치기 이력 넣기(p_rows = 행 객체 배열 1~200개 — 열 이름은 report_draft_edits와 같음:
--                               block_index·kind·request·quote·reply·before·after·model·was_human·ref_id). 첫 문장 표지, 판정 can_write_eval_unit,
--                               확정된(또는 없는) 초안이면 거절, edited_by는 늘 auth.uid(), ref_id는 같은 지표·연도 이력만. 넣은 id 배열(넣은 순서)을 돌려줌
--
-- 권한(RLS):
--   읽기   세 표 모두 can_read_eval_unit(eval_unit_id) — 성과관리팀·관리자·그 평가구분 평가담당
--   초안   넣기 WITH CHECK  can_write_eval_unit and confirmed_at is null and confirmed_by is null and app_write()
--          고치기 USING     can_write_eval_unit and confirmed_at is null
--                 WITH CHECK can_write_eval_unit and confirmed_at is null and confirmed_by is null and app_write()
--          지우기 USING     can_write_eval_unit and confirmed_at is null and app_write()
--          → 확정 중에는 관리자도 내용·구성안을 못 고치고(판 되돌리기도 저장이라 같음) 못 지움 — 풀고 고침. 로그인 사용자는 확정 칸을 직접 쓰지 못하고
--            확정·풀기는 rpc로만(소유자 권한이라 RLS 밖). 표지는 카드 초안 정책과 같은 자리(고치기는 WITH CHECK — 표지 없는 고치기는 RLS 오류).
--          성과관리팀은 보기만(can_write_eval_unit에 is_staff가 없음). FOR ALL 없음
--   판·이력 로그인 사용자 쓰기 권한·정책 없음(판은 트리거, 이력은 rpc). 시퀀스 권한 없음
--   서비스 키(스크립트)는 RLS 밖 — 판 기록 트리거는 서비스 키 저장도 남김(replaced_by null)
--   사용자 FK는 on delete set null(계정이 지워지는 연쇄를 막지 않게) — 이력의 edited_by만 카드 이력처럼 not null·no action
--
-- 크기 check(20261117160000·20261118120000과 같은 꼴): spec·outline·before·after 4 MiB, object. 경고 목록은 카드 표처럼 넣지 않음.
--
-- 영향(기존 사용 흐름 무변경): 새 표 3개·함수 4개(rpc 2·트리거 1·없음)뿐이고 기존 표·정책·함수·트리거는 건드리지 않습니다(private.touch_updated_at만 그대로 씀).
--   카드 초안의 근거 잠금(card_material_locked)·부서 제출 잠금(guard_card_report_draft)은 이 표에 걸리지 않습니다 — 확정 잠금은 위 정책 조건.
--
-- 운영 반영 순서: pnpm db:push(M1~M5 한 번에, D15) → 배포. 새 표·rpc를 부르는 코드는 배포 뒤에만 돌고, 배포가 먼저여도 평가구분 보기가
--   빈 집합이라 지표 초안 화면에 들어갈 수 없습니다(계획 §3.1).
--
-- 반영 뒤 확인:
--   select tablename, policyname, cmd, qual, with_check from pg_policies where tablename like 'eval\_unit\_draft%' order by 1, 2;
--   select tgrelid::regclass, tgname from pg_trigger where tgrelid in ('public.eval_unit_drafts'::regclass) and not tgisinternal order by 2;
--   select p.proname, has_function_privilege('authenticated', p.oid, 'EXECUTE') from pg_proc p where p.proname in ('eval_unit_confirm', 'eval_unit_draft_edit_add', 'keep_eval_unit_draft_version');
--
-- 되돌리기(down — M5를 먼저 되돌린 뒤):
--   drop function public.eval_unit_draft_edit_add(text, integer, jsonb);
--   drop function public.eval_unit_confirm(text, integer, boolean);
--   drop table public.eval_unit_draft_edits;
--   drop table public.eval_unit_draft_versions;
--   drop table public.eval_unit_drafts;   -- 정책·트리거가 함께 지워짐
--   drop function private.keep_eval_unit_draft_version();

-- ── 지표 초안 ────────────────────────────────────────────────────────────────────────────
create table public.eval_unit_drafts (
  eval_unit_id text not null references public.eval_units (id) on delete restrict,
  year integer not null check (year between 2020 and 2100),
  -- 초안(card_report_drafts와 같은 이름·꼴)
  spec jsonb,
  warnings jsonb not null default '[]'::jsonb,
  unknown_numbers text[] not null default '{}',
  model text,
  source_rev integer,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 구성안
  outline jsonb,
  outline_status text check (outline_status in ('draft', 'approved')),
  outline_warnings jsonb not null default '[]'::jsonb,
  outline_model text,
  outline_at timestamptz,
  outline_approved_by uuid references auth.users (id) on delete set null,
  outline_approved_at timestamptz,
  -- 확정(rpc eval_unit_confirm만 씀)
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id) on delete set null,
  primary key (eval_unit_id, year),
  constraint eval_unit_drafts_has_content check (spec is not null or outline is not null),
  constraint eval_unit_drafts_outline_status check ((outline is null) = (outline_status is null)),
  constraint eval_unit_drafts_spec_size check (octet_length(spec::text) <= 4194304),
  constraint eval_unit_drafts_spec_shape check (jsonb_typeof(spec) = 'object'),
  constraint eval_unit_drafts_outline_size check (octet_length(outline::text) <= 4194304),
  constraint eval_unit_drafts_outline_shape check (jsonb_typeof(outline) = 'object'),
  constraint eval_unit_drafts_confirmed_by check (confirmed_by is null or confirmed_at is not null),
  constraint eval_unit_drafts_confirmed_spec check (confirmed_at is null or spec is not null)
);
comment on table public.eval_unit_drafts is '평가구분 지표 초안(지표 × 연도 한 행 — 카드 초안 card_report_drafts와 같은 열 + 확정 칸). 평가담당·관리자가 확정 전에만 씀, 확정·풀기는 rpc eval_unit_confirm';
comment on column public.eval_unit_drafts.confirmed_at is '확정 시각(rpc eval_unit_confirm만 씀). 확정 중에는 누구도 내용·구성안을 고치거나 지우지 못하고, spec·구성안 근거 목록의 자료 파일은 지우지 못함(M5)';
create trigger eval_unit_drafts_touch before update on public.eval_unit_drafts
  for each row execute function private.touch_updated_at();

-- ── 판 기록 ──────────────────────────────────────────────────────────────────────────────
create table public.eval_unit_draft_versions (
  id bigint generated always as identity primary key,
  eval_unit_id text not null references public.eval_units (id) on delete restrict,
  year integer not null check (year between 2020 and 2100),
  -- 판 내용: 그 시점 초안 행의 칸 그대로(eval_unit_drafts와 같은 이름·꼴 — 확정 칸은 판에 넣지 않음)
  spec jsonb,
  warnings jsonb not null default '[]'::jsonb,
  unknown_numbers text[] not null default '{}',
  model text,
  source_rev integer,
  outline jsonb,
  outline_status text check (outline_status in ('draft', 'approved')),
  outline_warnings jsonb not null default '[]'::jsonb,
  outline_model text,
  outline_at timestamptz,
  outline_approved_by uuid references auth.users (id) on delete set null,
  outline_approved_at timestamptz,
  -- 판 정보
  state_at timestamptz not null,
  replaced_by uuid references auth.users (id) on delete set null,
  replaced_at timestamptz not null default now(),
  changed text not null check (changed in ('draft', 'outline', 'both')),
  save_kind text check (save_kind in ('text', 'restore')),
  -- 목록용(본문을 읽지 않고 블록 수를 보임)
  block_count integer generated always as (case when jsonb_typeof(spec -> 'blocks') = 'array' then jsonb_array_length(spec -> 'blocks') end) stored,
  constraint eval_unit_draft_versions_draft foreign key (eval_unit_id, year) references public.eval_unit_drafts (eval_unit_id, year) on delete cascade,
  constraint eval_unit_draft_versions_has_content check (spec is not null or outline is not null),
  constraint eval_unit_draft_versions_spec_size check (octet_length(spec::text) <= 4194304),
  constraint eval_unit_draft_versions_spec_shape check (jsonb_typeof(spec) = 'object'),
  constraint eval_unit_draft_versions_outline_size check (octet_length(outline::text) <= 4194304),
  constraint eval_unit_draft_versions_outline_shape check (jsonb_typeof(outline) = 'object')
);
comment on table public.eval_unit_draft_versions is '평가구분 지표 초안 판 기록: eval_unit_drafts 저장 직전 판(초안 + 구성안). 트리거만 씀, 지표·연도마다 최근 30판';
comment on column public.eval_unit_draft_versions.save_kind is '덮은 저장의 종류(머리글 x-draft-save): text = 직접 고침(같은 사람 10분 안 묶음), restore = 판 되돌리기, null = 그 밖';
create index eval_unit_draft_versions_key on public.eval_unit_draft_versions (eval_unit_id, year, id desc);

-- 저장 직전 판 넣기(AFTER UPDATE — 저장이 성공한 뒤에만). private.keep_card_report_draft_version(20261118120000)과 같은 규칙, 표·키만 다름
create function private.keep_eval_unit_draft_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_kind text;
  v_last public.eval_unit_draft_versions%rowtype;
begin
  v_kind := nullif(current_setting('request.headers', true), '')::json ->> 'x-draft-save';
  if v_kind is not null and v_kind not in ('text', 'restore') then
    v_kind := null;
  end if;
  -- 직접 고침 묶음: 가장 최근 판이 같은 사람의 직접 고침 판이고 마지막 저장(old.updated_at)이 10분 안이면 넣지 않음(고치기 시작 전 판이 남아 있음)
  if v_kind = 'text' and v_me is not null then
    select * into v_last
      from public.eval_unit_draft_versions v
     where v.eval_unit_id = old.eval_unit_id and v.year = old.year
     order by v.id desc
     limit 1;
    if found and v_last.save_kind = 'text' and v_last.replaced_by = v_me and old.updated_at > now() - interval '10 minutes' then
      return null;
    end if;
  end if;
  insert into public.eval_unit_draft_versions (
    eval_unit_id, year, spec, warnings, unknown_numbers, model, source_rev,
    outline, outline_status, outline_warnings, outline_model, outline_at, outline_approved_by, outline_approved_at,
    state_at, replaced_by, replaced_at, changed, save_kind
  ) values (
    old.eval_unit_id, old.year, old.spec, old.warnings, old.unknown_numbers, old.model, old.source_rev,
    old.outline, old.outline_status, old.outline_warnings, old.outline_model, old.outline_at, old.outline_approved_by, old.outline_approved_at,
    old.updated_at, v_me, now(),
    case
      when old.spec is distinct from new.spec and old.outline is distinct from new.outline then 'both'
      when old.spec is distinct from new.spec then 'draft'
      else 'outline'
    end,
    v_kind
  );
  -- 보관 상한: 이 지표·연도 최근 30판만
  delete from public.eval_unit_draft_versions v
   where v.eval_unit_id = old.eval_unit_id and v.year = old.year
     and v.id not in (
       select k.id from public.eval_unit_draft_versions k
        where k.eval_unit_id = old.eval_unit_id and k.year = old.year
        order by k.id desc
        limit 30
     );
  return null;
end;
$$;
comment on function private.keep_eval_unit_draft_version() is '평가구분 지표 초안 판 기록 트리거: 저장 직전 판을 넣고(직접 고침은 같은 사람 10분 안 묶음) 지표·연도마다 최근 30판만 남김';

create trigger eval_unit_drafts_version after update on public.eval_unit_drafts
  for each row
  when (old.spec is distinct from new.spec or old.outline is distinct from new.outline)
  execute function private.keep_eval_unit_draft_version();

-- ── 블록 고치기 이력 ──────────────────────────────────────────────────────────────────────
create table public.eval_unit_draft_edits (
  id bigint generated always as identity primary key,
  eval_unit_id text not null references public.eval_units (id) on delete restrict,
  year integer not null check (year between 2020 and 2100),
  block_index integer not null check (block_index >= -1),
  kind text not null check (kind in ('edit', 'undo')),
  request text not null default '',
  quote text not null default '',
  reply text not null default '',
  before jsonb not null,
  after jsonb not null,
  model text,
  was_human boolean not null default false,
  ref_id bigint references public.eval_unit_draft_edits (id) on delete set null,
  edited_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  constraint eval_unit_draft_edits_before_size check (octet_length(before::text) <= 4194304),
  constraint eval_unit_draft_edits_before_shape check (jsonb_typeof(before) = 'object'),
  constraint eval_unit_draft_edits_after_size check (octet_length(after::text) <= 4194304),
  constraint eval_unit_draft_edits_after_shape check (jsonb_typeof(after) = 'object')
);
comment on table public.eval_unit_draft_edits is '평가구분 지표 초안 블록 고치기 이력(report_draft_edits와 같은 열, 키는 지표). 로그인 사용자는 rpc eval_unit_draft_edit_add로만 넣음';
create index eval_unit_draft_edits_key on public.eval_unit_draft_edits (eval_unit_id, year, created_at desc);

-- ── 권한·RLS ─────────────────────────────────────────────────────────────────────────────
alter table public.eval_unit_drafts enable row level security;
alter table public.eval_unit_draft_versions enable row level security;
alter table public.eval_unit_draft_edits enable row level security;

create policy eval_unit_drafts_read on public.eval_unit_drafts for select to authenticated
  using (private.can_read_eval_unit(eval_unit_id));
create policy eval_unit_drafts_insert on public.eval_unit_drafts for insert to authenticated
  with check (private.can_write_eval_unit(eval_unit_id) and confirmed_at is null and confirmed_by is null and private.app_write());
create policy eval_unit_drafts_update on public.eval_unit_drafts for update to authenticated
  using (private.can_write_eval_unit(eval_unit_id) and confirmed_at is null)
  with check (private.can_write_eval_unit(eval_unit_id) and confirmed_at is null and confirmed_by is null and private.app_write());
create policy eval_unit_drafts_delete on public.eval_unit_drafts for delete to authenticated
  using (private.can_write_eval_unit(eval_unit_id) and confirmed_at is null and private.app_write());

create policy eval_unit_draft_versions_read on public.eval_unit_draft_versions for select to authenticated
  using (private.can_read_eval_unit(eval_unit_id));
create policy eval_unit_draft_edits_read on public.eval_unit_draft_edits for select to authenticated
  using (private.can_read_eval_unit(eval_unit_id));

revoke all on public.eval_unit_drafts, public.eval_unit_draft_versions, public.eval_unit_draft_edits from public, anon, authenticated;
grant select, insert, update, delete on public.eval_unit_drafts to authenticated;
grant select on public.eval_unit_draft_versions, public.eval_unit_draft_edits to authenticated;
grant all on public.eval_unit_drafts, public.eval_unit_draft_versions, public.eval_unit_draft_edits to service_role;
revoke all on sequence public.eval_unit_draft_versions_id_seq, public.eval_unit_draft_edits_id_seq from public, anon, authenticated;
-- 트리거 함수: 트리거 실행에는 실행 권한이 필요 없음(20261118120000과 같게 거둠)
revoke all on function private.keep_eval_unit_draft_version() from public, anon, authenticated;

-- ── 확정·풀기 rpc ────────────────────────────────────────────────────────────────────────
create function public.eval_unit_confirm(p_unit text, p_year integer, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.eval_unit_drafts%rowtype;
  v_changed boolean := false;
begin
  if not private.app_write() then
    raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;
  if p_on is null or p_year is null then
    raise exception '확정 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  -- 평가담당(그 지표 평가구분)·관리자만 — 성과관리팀은 보기만. 없는 지표·카드 트랙 지표도 여기서 거절(초안이 있는지 알려 주지 않음)
  if not private.can_write_eval_unit(p_unit) then
    raise exception '이 지표 초안을 확정하거나 풀 수 없습니다(평가담당·관리자만)' using errcode = '42501';
  end if;
  select * into v_row from public.eval_unit_drafts d where d.eval_unit_id = p_unit and d.year = p_year for update;
  if not found then
    raise exception '확정할 지표 초안이 없습니다' using errcode = 'P0002';
  end if;
  if p_on and v_row.confirmed_at is null then
    if v_row.spec is null then
      raise exception '집필한 초안이 있어야 확정할 수 있습니다(구성안만 있음)' using errcode = '22023';
    end if;
    update public.eval_unit_drafts d set confirmed_at = now(), confirmed_by = v_uid
     where d.eval_unit_id = p_unit and d.year = p_year
    returning * into v_row;
    v_changed := true;
  elsif not p_on and v_row.confirmed_at is not null then
    update public.eval_unit_drafts d set confirmed_at = null, confirmed_by = null
     where d.eval_unit_id = p_unit and d.year = p_year
    returning * into v_row;
    v_changed := true;
  end if;
  return jsonb_build_object(
    'confirmed', v_row.confirmed_at is not null,
    'confirmed_at', v_row.confirmed_at,
    'confirmed_by', v_row.confirmed_by,
    'updated_at', v_row.updated_at,
    'changed', v_changed
  );
end;
$$;
comment on function public.eval_unit_confirm(text, integer, boolean) is '평가구분 지표 초안 확정(p_on true)·풀기(false): 앱 서버 표지 + 평가담당·관리자만, 같은 상태면 그대로 성공(changed false), 확정은 집필본이 있을 때만';
revoke all on function public.eval_unit_confirm(text, integer, boolean) from public, anon;
grant execute on function public.eval_unit_confirm(text, integer, boolean) to authenticated;

-- ── 고치기 이력 넣기 rpc ──────────────────────────────────────────────────────────────────
create function public.eval_unit_draft_edit_add(p_unit text, p_year integer, p_rows jsonb)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ids bigint[];
begin
  if not private.app_write() then
    raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;
  if p_year is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 200
     or exists (select 1 from jsonb_array_elements(p_rows) e(v) where jsonb_typeof(e.v) <> 'object') then
    raise exception '고치기 이력 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  if not private.can_write_eval_unit(p_unit) then
    raise exception '이 지표 초안에 고치기 이력을 남길 수 없습니다(평가담당·관리자만)' using errcode = '42501';
  end if;
  -- 확정 중(또는 초안 없음)이면 거절 — 초안을 고치지 못하는 때 이력만 남지 않게
  if not exists (select 1 from public.eval_unit_drafts d where d.eval_unit_id = p_unit and d.year = p_year and d.confirmed_at is null) then
    raise exception '확정된(또는 없는) 지표 초안에는 고치기 이력을 남기지 않습니다' using errcode = '42501';
  end if;
  -- 되돌리기가 가리키는 이력은 같은 지표·연도 것만
  if exists (
    select 1 from jsonb_array_elements(p_rows) e(v)
     where e.v ? 'ref_id' and jsonb_typeof(e.v -> 'ref_id') <> 'null'
       and not exists (
         select 1 from public.eval_unit_draft_edits x
          where x.id = (e.v ->> 'ref_id')::bigint and x.eval_unit_id = p_unit and x.year = p_year
       )
  ) then
    raise exception '되돌릴 고치기 이력이 이 지표 초안의 것이 아닙니다' using errcode = '22023';
  end if;
  with ins as (
    insert into public.eval_unit_draft_edits (eval_unit_id, year, block_index, kind, request, quote, reply, before, after, model, was_human, ref_id, edited_by)
    select p_unit, p_year,
           (e.v ->> 'block_index')::integer,
           e.v ->> 'kind',
           coalesce(e.v ->> 'request', ''),
           coalesce(e.v ->> 'quote', ''),
           coalesce(e.v ->> 'reply', ''),
           e.v -> 'before',
           e.v -> 'after',
           e.v ->> 'model',
           coalesce((e.v ->> 'was_human')::boolean, false),
           (e.v ->> 'ref_id')::bigint,
           v_uid
      from jsonb_array_elements(p_rows) with ordinality as e(v, ord)
     order by e.ord
    returning id
  )
  select array_agg(ins.id order by ins.id) into v_ids from ins;
  return v_ids;
end;
$$;
comment on function public.eval_unit_draft_edit_add(text, integer, jsonb) is '평가구분 지표 초안 블록 고치기 이력 넣기: 앱 서버 표지 + 평가담당·관리자만, 확정 전 초안에만, 넣은 사람은 auth.uid(), 되돌리기 ref_id는 같은 지표·연도만. 넣은 id 배열';
revoke all on function public.eval_unit_draft_edit_add(text, integer, jsonb) from public, anon;
grant execute on function public.eval_unit_draft_edit_add(text, integer, jsonb) to authenticated;
