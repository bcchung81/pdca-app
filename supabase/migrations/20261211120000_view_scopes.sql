-- 열람 전용 권한(부서장·기관장 — 2026-12-11 사용자 결정: 「부서장, 기관장 전부 열람 권한만 부여 / 수정권한 불필요 / 열람 범위는 관리자가 지정 /
--   부서장은 소속팀의 과제원장 경평초안을 전체 열람 조회」). 공통 규칙 .team/vw11/common.md.
--
-- 왜: 기관장은 전체 원장, 부서장은 팀 3~4개의 과제원장·경평 초안을 보기만 합니다. role enum을 늘리지 않고 사람 단위 「열람 범위」 표로 둡니다.
--   열람자 = profiles.role = 'dept_user' + team_id is null + 활성 + view_scopes에 행이 있는 사람(팀이 없어 부서 담당자로서는 아무것도 못 봄).
--
-- 무엇을:
--   ① public.view_scopes(사용자 × 팀, team_id null = 전체 팀): 관리자만 넣고 지움(+ 앱 서버 표지), 읽기는 성과관리팀·관리자·본인.
--      복합 PK를 두지 않고 identity PK + 고유 색인 (user_id, coalesce(team_id, 0)) — profiles·teams를 FK+PK로 잇는 조인 표는
--      PostgREST 묶어 읽기(profiles → team:teams)를 모호하게 만들어 깨뜨림(2026-11-23 장애).
--      지정 가드: 활성·dept_user·팀 없음 계정만(서비스 키로 넣어도 지킴). 지정 뒤 팀이 생기거나 사용 중지되면 행은 두고 판정에서만 빠짐.
--      감사 트리거: access_events에 view_scope_granted·view_scope_revoked(detail.team_id, 행위자 없으면 via system). access_events.action에는 제약 없음.
--   ② 집합 함수(security definer·stable): private.view_team_ids() bigint[] — 내가 활성·dept_user·팀 없음일 때만, 전체 행이 있으면 모든 팀 id,
--      아니면 지정 팀 id, 그 밖 빈 배열. private.view_card_ids()·view_card_uids() text[] — 그 팀들의 활성 카드 id·uid(my_card_ids·my_card_uids와 같은 형).
--   ③ 읽기 정책 10개에 OR 하나씩(지금 식 그대로 + OR 열 = ANY ((select private.view_…())::형[]) — InitPlan 꼴, 행마다 함수 안 돎):
--      cards_read·card_versions_read·card_edits_read·card_version_edits_read·card_report_drafts_read·card_report_draft_versions_read·
--      report_draft_edits_read·report_outline_read·reports_read(그 팀 보고서)·storage card_originals_objects_read(uid 경로).
--   ④ 열람 화면이 부르는 읽기 rpc 3개: report_submit_cards(그 팀 보고서 — mine은 열람 카드면 참)·report_outline_context(열람 팀에 그 지표 카드가 있으면)·
--      mg_biz_stale(열람 카드의 주요사업 참고 낡음 표시). 본문은 직전 정의(20261208130000·20261117150000)에서 조건 한 줄씩만 더함.
--   일부러 안 바꾼 것: 쓰기 정책·쓰기 rpc 전부, private.can_read_card·can_read_report·is_member 함수 본문(can_read_card는 AI 관문 start_ai_request,
--      can_read_report는 코멘트 쓰기 조건에도 쓰여 넓히면 AI·쓰기가 같이 열림), mg_biz_refs(쓰기용 고르기 목록 — 모든 팀 주요사업 초안 목록이라 열람 범위 밖)·
--      mg_biz_ref_texts(첨부 원문), eval_card_*(평가구분), 카드 전용 자료·보고서 추가자료·점검표·공통 지식·컨설팅·평가구분·지표 단위 부분·검토 코멘트 정책.
--
-- 영향: 열람 범위 행이 없는 사람은 view_* 함수가 빈 배열이라 모든 판정이 예전과 같음(성과관리팀·관리자·부서 담당자·팀 있는 계정은 view_team_ids()가 늘 빈 배열).
--
-- 운영 반영 순서: pnpm db:push → 직후 pnpm e2e:shots(11-23 교훈 — 새 표가 PostgREST 묶어 읽기를 깨지 않는지) → 앱 배포(열람자 화면).
--   추가뿐이라 옛 코드에는 영향 없음(지정 화면이 없으면 행도 없음).
--
-- 반영 뒤 확인:
--   select policyname, qual from pg_policies where tablename = 'view_scopes' or qual like '%view_%_ids%' order by 1;   -- view_scopes 3개 + 읽기 10개
--   select proname from pg_proc where pronamespace = 'private'::regnamespace and proname in ('view_team_ids', 'view_card_ids', 'view_card_uids');   -- 3행
--   select tgname from pg_trigger where tgrelid = 'public.view_scopes'::regclass and not tgisinternal order by 1;   -- view_scopes_access_event, view_scopes_guard
--
-- 되돌리기(down):
--   ③ 각 alter policy를 OR 앞 식으로 되돌림(20261208100000의 같은 문장, reports_read는 using (private.can_read_report(id)),
--      card_originals_objects_read도 20261208100000 그대로). ④ 20261208130000의 report_submit_cards·report_outline_context,
--      20261117150000의 mg_biz_stale create or replace 문(과 뒤 revoke·grant)을 다시 실행.
--   그다음 drop function private.view_card_uids(); drop function private.view_card_ids(); drop function private.view_team_ids();
--   drop table public.view_scopes;   -- 정책·트리거·색인이 함께 지워짐
--   drop function private.guard_view_scope(); drop function private.log_view_scope_access_event();
--   (access_events의 view_scope_granted·view_scope_revoked 기록은 감사 기록이라 남김)

-- ── ① 열람 범위 표 ────────────────────────────────────────────────────────────────────────
create table public.view_scopes (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  team_id bigint references public.teams (id) on delete cascade,
  assigned_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.view_scopes is '열람 범위(부서장·기관장 — 사람 × 팀, team_id null = 전체 팀). 과제원장·경평 초안을 보기만. 관리자만 지정, 대상은 활성·부서 담당자 권한·팀 없음 계정. 팀이 생기거나 사용 중지면 행은 남고 판정(private.view_team_ids)에서만 빠짐';
create unique index view_scopes_user_team_key on public.view_scopes (user_id, coalesce(team_id, 0));
create index view_scopes_team_idx on public.view_scopes (team_id);

create function private.guard_view_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active boolean;
  v_role text;
  v_team bigint;
begin
  select p.active, p.role::text, p.team_id into v_active, v_role, v_team from public.profiles p where p.id = new.user_id;
  if v_active is not true then
    raise exception '사용 중지된(또는 없는) 계정에는 열람 범위를 줄 수 없습니다';
  end if;
  if v_role is distinct from 'dept_user' then
    raise exception '성과관리팀·관리자는 이미 전체를 봅니다 — 열람 범위는 부서 담당자 권한 계정에만 줍니다';
  end if;
  if v_team is not null then
    raise exception '팀이 지정된 계정에는 열람 범위를 줄 수 없습니다(팀 없는 열람 전용 계정만)';
  end if;
  return new;
end;
$$;
create trigger view_scopes_guard before insert or update on public.view_scopes
  for each row execute function private.guard_view_scope();

-- 감사 기록: 지정·해제마다 한 줄(log_eval_manager_access_event와 같은 모양)
create function private.log_view_scope_access_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_user uuid;
  v_detail jsonb;
begin
  if tg_op = 'INSERT' then
    v_user := new.user_id;
    v_detail := jsonb_build_object('team_id', new.team_id);
  else
    v_user := old.user_id;
    v_detail := jsonb_build_object('team_id', old.team_id);
  end if;
  -- 계정 자체가 지워지는 중(auth.users 삭제 → 프로필 → 이 표 연쇄)이면 남기지 않음 — 대상 행이 없어 외래 키가 삭제를 막기 때문
  if not exists (select 1 from auth.users u where u.id = v_user) then
    return null;
  end if;
  if v_actor is null then
    v_detail := v_detail || jsonb_build_object('via', 'system');
  end if;
  insert into public.access_events (actor_id, target_user_id, action, detail)
  values (v_actor, v_user, case when tg_op = 'INSERT' then 'view_scope_granted' else 'view_scope_revoked' end, v_detail);
  return null;
end;
$$;
create trigger view_scopes_access_event after insert or delete on public.view_scopes
  for each row execute function private.log_view_scope_access_event();

alter table public.view_scopes enable row level security;

create policy view_scopes_read on public.view_scopes for select to authenticated
  using (((select private.is_staff()) or (user_id = (select auth.uid()))));
create policy view_scopes_insert on public.view_scopes for insert to authenticated
  with check (((select private.is_admin()) and (select private.app_write())));
create policy view_scopes_delete on public.view_scopes for delete to authenticated
  using (((select private.is_admin()) and (select private.app_write())));

revoke all on public.view_scopes from public, anon, authenticated;
grant select, insert, delete on public.view_scopes to authenticated;
grant all on public.view_scopes to service_role;
revoke execute on function private.guard_view_scope(), private.log_view_scope_access_event() from public, anon, authenticated;

-- ── ② 집합 함수 ────────────────────────────────────────────────────────────────────────
create function private.view_team_ids()
returns bigint[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.active and p.role = 'dept_user' and p.team_id is null
    ) then '{}'::bigint[]
    when exists (select 1 from public.view_scopes v where v.user_id = (select auth.uid()) and v.team_id is null)
      then (select coalesce(array_agg(t.id), '{}') from public.teams t)
    else (select coalesce(array_agg(v.team_id), '{}') from public.view_scopes v where v.user_id = (select auth.uid()))
  end
$$;
comment on function private.view_team_ids() is '열람자(활성·부서 담당자 권한·팀 없음 + view_scopes 행)가 보는 팀 id — 전체 행이면 모든 팀. 그 밖 모든 사람은 빈 배열';

create function private.view_card_ids()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(c.id), '{}') from public.cards c
  where c.status = 'active' and c.team_id = any((select private.view_team_ids())::bigint[])
$$;
comment on function private.view_card_ids() is '열람자가 보는 카드 id(열람 팀의 활성 카드) — 읽기 정책·읽기 rpc만 씀(쓰기·AI 판정에는 안 씀)';

create function private.view_card_uids()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(c.uid::text), '{}') from public.cards c
  where c.status = 'active' and c.team_id = any((select private.view_team_ids())::bigint[])
$$;
comment on function private.view_card_uids() is 'view_card_ids()와 같은 카드의 uid(저장소 경로 첫 폴더와 비교)';

revoke all on function private.view_team_ids(), private.view_card_ids(), private.view_card_uids() from public, anon;
grant execute on function private.view_team_ids(), private.view_card_ids(), private.view_card_uids() to authenticated, service_role;

-- ── ③ 읽기 정책(지금 식 + OR 열람) ─────────────────────────────────────────────────────────
alter policy cards_read on public.cards
  using (((select private.is_staff()) OR (id = ANY ((select private.my_card_ids())::text[])) OR (id = ANY ((select private.view_card_ids())::text[]))));

alter policy card_versions_read on public.card_versions
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));

alter policy card_edits_read on public.card_edits
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));

alter policy card_version_edits_read on public.card_version_edits
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));

alter policy card_report_drafts_read on public.card_report_drafts
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));

alter policy card_report_draft_versions_read on public.card_report_draft_versions
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));

alter policy report_draft_edits_read on public.report_draft_edits
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));

alter policy report_outline_read on public.report_outline
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));

alter policy reports_read on public.reports
  using ((private.can_read_report(id) OR (team_id = ANY ((select private.view_team_ids())::bigint[]))));

alter policy card_originals_objects_read on storage.objects
  using (((bucket_id = 'card-originals'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[])) OR ((storage.foldername(name))[1] = ANY ((select private.view_card_uids())::text[])))));

-- ── ④ 열람 화면이 부르는 읽기 rpc(직전 정의에서 조건만 더함) ───────────────────────────────────────
-- report_submit_cards (직전 정의: 20261208130000_report_unit_moves.sql) — 보고서 조건에 「열람 팀 보고서」, mine에 「열람 카드」
create or replace function public.report_submit_cards(p_report_id bigint)
returns table (card_id text, task_no text, included boolean, sort integer, data_rev integer, has_draft boolean, has_outline boolean, spec_head jsonb, source_rev integer, mine boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.app_write() then
    raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501';
  end if;
  return query
  select
    c.id,
    c.task_no,
    coalesce(o.included, true),
    o.sort,
    c.data_rev,
    d.card_id is not null,
    coalesce(jsonb_typeof(d.outline) <> 'null', false),
    case
      when jsonb_typeof(d.spec) = 'object' then jsonb_build_object(
        'version', d.spec -> 'version',
        'rows', case when jsonb_typeof(d.spec -> 'rows') = 'array' then '[]'::jsonb end,
        'blocks', case when jsonb_typeof(d.spec -> 'blocks') = 'array' then '[]'::jsonb end
      )
    end,
    d.source_rev,
    private.can_read_card(c.id) or c.id = any(private.view_card_ids())
  from public.reports r
  join public.eval_units u on u.id = r.eval_unit_id
  join public.cards c on c.team_id = r.team_id and c.status = 'active'
  left join public.report_outline o on o.card_id = c.id and o.year = r.year
  left join public.card_report_drafts d on d.card_id = c.id and d.year = r.year
  where r.id = p_report_id
    and coalesce(o.eval_unit_id, c.eval_unit_id) = r.eval_unit_id
    and (private.can_read_report(r.id) or r.team_id = any(private.view_team_ids()))
    and u.track = case when r.eval_unit_id ~ '^MG-' then '경영관리' else '주요사업' end
  order by o.sort nulls last, c.task_no;
end;
$$;
revoke all on function public.report_submit_cards(bigint) from public, anon;
grant execute on function public.report_submit_cards(bigint) to authenticated;

-- report_outline_context (직전 정의: 20261208130000_report_unit_moves.sql) — 열람 팀에 그 지표 카드가 있으면 받음(mine은 그대로 — 성과관리팀 부서 화면 보기와 같음)
create or replace function public.report_outline_context(p_eval_unit text, p_year integer)
returns table (task_no text, title text, team_name text, section text, subsection text, sort integer, pages numeric, included boolean, mine boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.app_write() then
    raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501';
  end if;
  return query
  select c.task_no, c.title, t.name, o.section, o.subsection, o.sort, o.pages, o.included, c.team_id = private.my_team()
  from public.report_outline o
  join public.cards c on c.id = o.card_id
  left join public.teams t on t.id = c.team_id
  where o.eval_unit_id = p_eval_unit
    and o.year = p_year
    and c.status = 'active'
    and (
      private.is_staff()
      or (
        private.my_team() is not null
        and (
          exists (
            select 1
            from public.cards m
            left join public.report_outline mo on mo.card_id = m.id and mo.year = p_year
            where coalesce(mo.eval_unit_id, m.eval_unit_id) = p_eval_unit and m.team_id = private.my_team() and m.status = 'active'
          )
          or exists (select 1 from public.eval_units u where u.id = p_eval_unit and u.lead_team_id = private.my_team())
        )
      )
      or exists (
        select 1
        from public.cards m
        left join public.report_outline mo on mo.card_id = m.id and mo.year = p_year
        where coalesce(mo.eval_unit_id, m.eval_unit_id) = p_eval_unit and m.team_id = any(private.view_team_ids()) and m.status = 'active'
      )
    )
  order by o.sort, c.task_no;
end;
$$;
revoke all on function public.report_outline_context(text, integer) from public, anon;
grant execute on function public.report_outline_context(text, integer) to authenticated;

-- mg_biz_stale (직전 정의: 20261117150000_app_write_rpcs.sql) — 열람 카드도
create or replace function public.mg_biz_stale(p_card_ids text[], p_year integer)
returns table (card_id text, biz_card_id text, task_no text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.app_write() then
    raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501';
  end if;
  return query
  select
    m.id,
    s.v ->> 'id',
    coalesce(b.task_no, s.v ->> 'id'),
    cur.updated_at
  from public.cards m
  join public.card_report_drafts d on d.card_id = m.id and d.year = p_year
    and jsonb_typeof(d.spec) = 'object' and jsonb_typeof(d.spec -> 'sources') = 'array'
  cross join lateral jsonb_array_elements(d.spec -> 'sources') as s(v)
  left join public.cards b on b.id = s.v ->> 'id'
  left join public.card_report_drafts cur on cur.card_id = b.id and cur.year = p_year
    and jsonb_typeof(cur.spec) = 'object' and b.eval_unit_id !~ '^MG-' and b.status = 'active'
  where m.id = any(p_card_ids)
    and coalesce(cardinality(p_card_ids), 0) <= 300
    and m.eval_unit_id ~ '^MG-'
    and m.status = 'active'
    and (private.can_read_card(m.id) or m.id = any(private.view_card_ids()))
    and jsonb_typeof(s.v) = 'object'
    and s.v ->> 'kind' = 'biz'
    and (cur.card_id is null or md5(cur.spec::text) is distinct from s.v ->> 'stamp')
  order by m.id, s.v ->> 'id';
end;
$$;
revoke all on function public.mg_biz_stale(text[], integer) from public, anon;
grant execute on function public.mg_biz_stale(text[], integer) to authenticated;
