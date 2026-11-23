-- 평가구분(기관장평가·동반성장) 지표 틀과 평가담당(2026-11-23 — 동반성장 비계량 보고서 초안 M1).
-- 계획: docs/plan/동반성장-비계량-구현계획-2026-11-23.md §5, 설계: docs/plan/기관장-동반성장-평가추가-핸드오프-2026-11-18.md §4.1·§4.2, docs/design/evals.md.
--
-- 왜: 머리띠에 기관장평가·동반성장 보기를 더하고, 사람에게 붙는 권한 「평가담당」이 그 평가구분의 모든 지표 초안을 씁니다(핸드오프 D1~D4).
--   지표는 eval_units 행(track = 기관장평가·동반성장, id CE-n·SG-n, card_group 없음)으로 두고 적재 스크립트(pnpm evals:load — 서비스 키)만 씁니다(Q10).
--
-- 무엇을:
--   ① eval_units.track check를 5값으로(주요사업·경영관리·가점 + 기관장평가·동반성장). 같은 이름(eval_units_track_check)으로 다시 만듦 — 값만 넓힘
--   ② eval_units_eval_kind_id check: 새 track ⇔ id가 ^(CE|SG)-[0-9]+$ 이고, CE- ⇔ 기관장평가, SG- ⇔ 동반성장(lib/evals/kinds.ts EVAL_UNIT_ID와 같은 식)
--   ③ eval_managers(평가구분 × 사용자): 관리자만 넣고 지움(+ 앱 서버 표지), 읽기는 성과관리팀·관리자·본인.
--      지정 가드: 활성 + 팀이 지정된 계정만(D2 — 서비스 키로 넣어도 지킴). 지정 뒤 사용 중지·팀 해제는 행을 두고 판정에서만 빠짐(복구하면 되살아남),
--      계정이 지워지면 연쇄 삭제. 감사 트리거: access_events에 eval_manager_granted·eval_manager_revoked(detail.kind, 행위자 없으면 via system)
--   ④ 판정 함수(security definer, search_path 고정)
--      private.is_eval_manager(kind)     = 평가구분 2값 중 하나이고 (is_admin() 또는 (is_member() 그리고 my_team()이 있고 그리고 eval_managers에 (kind, 나)))
--        my_team() 조건(2026-11-23 메인 결정 — D2 「팀이 지정된 계정만」): is_member()는 성과관리팀이면 팀이 없어도 참이라, 성과관리팀 평가담당이
--        팀을 잃어도 판정이 남았음. 관리자가 아니면 팀이 있어야 평가담당(지정 가드와 같은 조건 — 지정 뒤 팀이 풀리면 행은 두고 판정에서만 빠짐)
--      private.can_read_eval(kind)       = is_staff() 또는 is_eval_manager(kind)
--      private.can_read_eval_unit(unit)  = is_staff() 또는 is_eval_manager(그 지표 track)
--      private.can_write_eval_unit(unit) = is_eval_manager(그 지표 track) — is_staff()는 넣지 않음(성과관리팀은 보기만, D4)
--      평가구분이 아닌 값(주요사업·경영관리·가점·null)이면 is_eval_manager는 관리자에게도 거짓 — 카드 트랙 지표에 평가구분 표를 쓰지 못하게
--   ⑤ eval_units 가드 트리거: track이 새 2값인 행(바꾸기 전·뒤 어느 쪽이든)의 넣기·고치기·지우기를 로그인 사용자 요청이면 거절
--      (auth.uid()가 있거나 호출 역할이 authenticated·anon). 서비스 키·DB 직접 연결(적재 스크립트·마이그레이션)은 통과. 정책은 그대로
--
-- 영향(기존 사용 흐름 무변경): 기존 정책·함수·트리거는 하나도 바꾸지 않습니다(eval_units_track_check 다시 만들기만).
--   기존 eval_units 행(BZ-·MG-·GA-)은 두 check를 그대로 통과하고, 가드 트리거는 새 track 행에만 걸려 성과관리팀의 주관 부서 지정 등 기존 쓰기는 예전과 같습니다.
--   새 표·함수를 부르는 코드는 아직 없습니다. 함수 실행 권한은 새 함수에만 줌(스키마 전체 grant를 쓰지 않음 — 거둔 트리거 함수 권한을 되살리지 않게).
--
-- 운영 반영 순서: pnpm db:push(M1~M5 한 번에, D15) → 배포. 새 것은 추가뿐이라 옛 코드에는 영향이 없고, 거꾸로(배포 먼저)여도
--   보이는 평가구분 질의(eval_unit_settings — M2)가 표 없음 오류를 빈 집합으로 받아 화면이 예전과 같습니다(계획 §3.1).
--
-- 반영 전 확인(읽기만 — 0행이면 통과): 기존 행이 새 check를 어기는지
--   select id, track from public.eval_units
--    where not (track in ('주요사업', '경영관리', '가점', '기관장평가', '동반성장'))
--       or (track in ('기관장평가', '동반성장')) <> (id ~ '^(CE|SG)-[0-9]+$')
--       or (track = '기관장평가') <> (id like 'CE-%')
--       or (track = '동반성장') <> (id like 'SG-%');
-- 반영 뒤 확인:
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.eval_units'::regclass and contype = 'c' order by 1;
--   select tablename, policyname, cmd, qual, with_check from pg_policies where tablename = 'eval_managers' order by 2;
--   select tgrelid::regclass, tgname from pg_trigger where tgrelid in ('public.eval_units'::regclass, 'public.eval_managers'::regclass) and not tgisinternal order by 1, 2;
--
-- 되돌리기(down — M2를 먼저 되돌린 뒤. 새 track 지표 행이 있으면 먼저 지움):
--   drop trigger eval_units_eval_kind_guard on public.eval_units;
--   drop function private.guard_eval_kind_unit();
--   drop function private.can_write_eval_unit(text);
--   drop function private.can_read_eval_unit(text);
--   drop function private.can_read_eval(text);
--   drop function private.is_eval_manager(text);
--   drop table public.eval_managers;   -- 정책·트리거·색인이 함께 지워짐
--   drop function private.guard_eval_manager();
--   drop function private.log_eval_manager_access_event();
--   alter table public.eval_units drop constraint eval_units_eval_kind_id;
--   alter table public.eval_units drop constraint eval_units_track_check,
--     add constraint eval_units_track_check check (track in ('주요사업', '경영관리', '가점'));
--   (access_events의 eval_manager_granted·eval_manager_revoked 기록은 감사 기록이라 남김)

-- ── ①② 평가단위: track 값 넓히기 · 평가구분 지표 id 검사 ─────────────────────────────────────
alter table public.eval_units
  drop constraint eval_units_track_check,
  add constraint eval_units_track_check check (track in ('주요사업', '경영관리', '가점', '기관장평가', '동반성장'));

alter table public.eval_units
  add constraint eval_units_eval_kind_id check (
    (track in ('기관장평가', '동반성장')) = (id ~ '^(CE|SG)-[0-9]+$')
    and (track = '기관장평가') = (id like 'CE-%')
    and (track = '동반성장') = (id like 'SG-%')
  );

comment on table public.eval_units is '평가 단위. lead_team_id는 주요사업 주관 부서(사업 공통 부분 작성). 기관장평가(CE-n)·동반성장(SG-n) 지표는 적재 스크립트만 씀(eval_units_eval_kind_guard)';

-- ── ③ 평가담당 ────────────────────────────────────────────────────────────────────────────
create table public.eval_managers (
  kind text not null check (kind in ('기관장평가', '동반성장')),
  user_id uuid not null references public.profiles (id) on delete cascade,
  assigned_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (kind, user_id)
);
comment on table public.eval_managers is '평가담당(평가구분 × 사용자 — 사람에게 붙는 권한, 그 평가구분의 모든 지표를 씀). 관리자만 지정. 사용 중지·팀 해제면 행은 남고 판정(private.is_eval_manager)에서만 빠짐';
create index eval_managers_user_idx on public.eval_managers (user_id);

-- 지정 조건: 활성이고 팀이 지정된 계정(D2). 서비스 키로 넣을 때도 지킴
create function private.guard_eval_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active boolean;
  v_team bigint;
begin
  select p.active, p.team_id into v_active, v_team from public.profiles p where p.id = new.user_id;
  if v_active is not true then
    raise exception '사용 중지된(또는 없는) 계정은 평가담당으로 지정할 수 없습니다';
  end if;
  if v_team is null then
    raise exception '팀이 지정된 계정만 평가담당으로 지정할 수 있습니다';
  end if;
  return new;
end;
$$;
create trigger eval_managers_guard before insert or update on public.eval_managers
  for each row execute function private.guard_eval_manager();

-- 감사 기록: 지정·해제마다 한 줄(20261116120000과 같은 모양 — 행위자는 auth.uid(), 없으면 via system)
create function private.log_eval_manager_access_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_user uuid;
  v_kind text;
  v_detail jsonb;
begin
  if tg_op = 'INSERT' then
    v_user := new.user_id;
    v_kind := new.kind;
  else
    v_user := old.user_id;
    v_kind := old.kind;
  end if;
  -- 계정 자체가 지워지는 중(auth.users 삭제 → 프로필 → 이 표 연쇄)이면 남기지 않음 — 대상 행이 없어 외래 키가 삭제를 막기 때문
  if not exists (select 1 from auth.users u where u.id = v_user) then
    return null;
  end if;
  v_detail := jsonb_build_object('kind', v_kind);
  if v_actor is null then
    v_detail := v_detail || jsonb_build_object('via', 'system');
  end if;
  insert into public.access_events (actor_id, target_user_id, action, detail)
  values (v_actor, v_user, case when tg_op = 'INSERT' then 'eval_manager_granted' else 'eval_manager_revoked' end, v_detail);
  return null;
end;
$$;
create trigger eval_managers_access_event after insert or delete on public.eval_managers
  for each row execute function private.log_eval_manager_access_event();

-- ── ④ 판정 함수 ───────────────────────────────────────────────────────────────────────────
create function private.is_eval_manager(p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_kind in ('기관장평가', '동반성장'), false)
     and (private.is_admin() or (private.is_member() and private.my_team() is not null and exists (
       select 1 from public.eval_managers m where m.kind = p_kind and m.user_id = (select auth.uid())
     )))
$$;
comment on function private.is_eval_manager(text) is '그 평가구분(기관장평가·동반성장)의 평가담당인가: 관리자, 또는 활성이고 팀이 지정된 사람(is_member·my_team — 성과관리팀도 팀이 있어야) 중 eval_managers에 행이 있는 사람';

create function private.can_read_eval(p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() or private.is_eval_manager(p_kind)
$$;
comment on function private.can_read_eval(text) is '평가구분 읽기: 성과관리팀·관리자 또는 그 평가구분의 평가담당';

create function private.can_read_eval_unit(p_unit text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() or exists (
    select 1 from public.eval_units u where u.id = p_unit and private.is_eval_manager(u.track)
  )
$$;
comment on function private.can_read_eval_unit(text) is '평가구분 지표 읽기: 성과관리팀·관리자 또는 그 지표 평가구분(eval_units.track)의 평가담당';

create function private.can_write_eval_unit(p_unit text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.eval_units u where u.id = p_unit and private.is_eval_manager(u.track)
  )
$$;
comment on function private.can_write_eval_unit(text) is '평가구분 지표 쓰기: 그 지표 평가구분의 평가담당(관리자 포함). 성과관리팀은 보기만(is_staff를 넣지 않음)';

-- ── ⑤ 평가구분 지표 행은 적재 스크립트만(Q10) ───────────────────────────────────────────────
-- security invoker라 current_user가 호출 역할(앱 사용자 요청은 authenticated). definer 함수 안에서 불려도 auth.uid()로 로그인 사용자를 가림
create function private.guard_eval_kind_unit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old text;
  v_new text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := old.track;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := new.track;
  end if;
  if (coalesce(v_old in ('기관장평가', '동반성장'), false) or coalesce(v_new in ('기관장평가', '동반성장'), false))
     and (current_user in ('authenticated', 'anon') or (select auth.uid()) is not null) then
    raise exception '평가구분(기관장평가·동반성장) 지표는 적재 스크립트(pnpm evals:load)로만 넣고 고칩니다' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
create trigger eval_units_eval_kind_guard before insert or update or delete on public.eval_units
  for each row execute function private.guard_eval_kind_unit();

-- ── 권한·RLS ─────────────────────────────────────────────────────────────────────────────
alter table public.eval_managers enable row level security;

create policy eval_managers_read on public.eval_managers for select to authenticated
  using (private.is_staff() or user_id = (select auth.uid()));
create policy eval_managers_insert on public.eval_managers for insert to authenticated
  with check (private.is_admin() and private.app_write());
create policy eval_managers_delete on public.eval_managers for delete to authenticated
  using (private.is_admin() and private.app_write());

revoke all on public.eval_managers from public, anon, authenticated;
grant select, insert, delete on public.eval_managers to authenticated;
grant all on public.eval_managers to service_role;

revoke all on function private.is_eval_manager(text), private.can_read_eval(text), private.can_read_eval_unit(text), private.can_write_eval_unit(text) from public, anon;
grant execute on function private.is_eval_manager(text), private.can_read_eval(text), private.can_read_eval_unit(text), private.can_write_eval_unit(text) to authenticated, service_role;
-- 트리거 함수: 트리거 실행에는 실행 권한이 필요 없음(20261116120000과 같게 거둠)
revoke execute on function private.guard_eval_manager(), private.log_eval_manager_access_event(), private.guard_eval_kind_unit() from public, anon, authenticated;
