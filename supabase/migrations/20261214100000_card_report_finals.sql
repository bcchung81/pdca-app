-- 경평 초안 최종본(한글 파일) 표·버킷·잠금(2026-12-14 사용자 결정 — 설계 docs/plan/경평초안-최종본-설계.md §1·§3.1, 공통 규칙 .team/FN-COMMON.md).
--
-- 왜: 부서가 한글에서 다듬은 경평 초안 파일을 그 과제의 「최종본」으로 올립니다(초안 JSON으로 되돌려 넣지 않음 — C안).
--   올린 판은 모두 남기고(D10) 과제 × 연도마다 활성 판 하나. 활성 최종본이 있으면 그 과제 초안 쓰기를 막습니다(D2 — 「최종본 내리기」로 풂).
--
-- 무엇을:
--   ① public.card_report_finals: 올린 판 한 행(원본 경로·형식·크기·해시·화면용 배치·높이·조판 자리 모양·추출 글). 활성 판 = withdrawn_at is null,
--      고유 색인 (card_id, year) where withdrawn_at is null. 카드 완전 삭제면 연쇄 삭제(on delete cascade).
--   ② RLS: 읽기 = card_report_drafts_read와 같은 식(성과관리팀·관리자 · 담당 부서 my_card_ids · 열람 전용 view_card_ids — InitPlan 꼴).
--      넣기·고치기 = 과제 쓰기 판정(can_write_card와 같은 판정을 집합 꼴로 — 20261208100000) + 앱 서버 표지 private.app_write()(FOR ALL 없음).
--      고치기는 열 권한도 내림 칸(withdrawn_at·withdrawn_by)만. 사용자 지우기 정책·권한 없음(카드 연쇄 삭제만).
--   ③ 트리거 private.guard_card_report_final(security invoker — 앱 사용자 current_user in ('authenticated','anon')일 때만 검사):
--      넣기 — 부서(성과관리팀·관리자 아님)는 report_locked면 거절(D6). 올린 사람·시각은 DB가 찍고 내림 칸은 비움.
--      고치기 — 내림(withdrawn_at null → 값)만 허용, 다른 칸·내린 판 되살리기 거절, 부서는 report_locked면 거절. 내린 사람·시각은 DB가 찍음.
--      넣기 전 같은 과제·연도 활성 판을 내림 — 이것은 누구에게나(서비스 키 포함, 같은 거래라 활성 판 유일 색인과 부딪치지 않음).
--   ④ private.report_final_active(card_id, year): 활성 최종본이 있는가(security definer — RLS에 가려 잘못 판정하지 않게).
--      private.guard_card_report_draft(card_report_drafts·report_draft_edits 공용 — 20260927170000)를 다시 정의: 기존 부서 제출 잠금은 글자까지 그대로 두고,
--      앱 사용자(역할 무관 — 성과관리팀도)의 넣기·고치기에 「활성 최종본이 있으면 거절」을 더함. 지우기는 막지 않음(카드 완전 삭제 연쇄 삭제가 막히지 않게 — 앱이 막음).
--   ⑤ 버킷 report-finals(비공개, 50MB — report-materials와 같음): 원본 {cards.uid}/{업로드 uuid}.{ext}(= storage_path), 그림 {cards.uid}/{업로드 uuid}/{그림 키}
--      (storage_path에서 확장자를 뺀 것이 그림 폴더 접두 — lib/storage/orphans.ts). 객체 정책: 읽기 = 위 읽기 식(경로 첫 폴더 uid — my_card_uids·view_card_uids),
--      넣기·지우기 = 그 카드 쓰기 판정 + 표지(지우기는 실패 정리용).
--   ⑥ public.report_slot_context(p_eval_unit, p_year): 조판 자리 모양(경영관리 이어쓰기) 판정 재료 rpc — 목차 줄 + 초안 첫·끝 절 번호만(접근은 report_outline_context와 같음, 표지 필수).
--
-- 영향: 활성 최종본이 없는 과제는 report_final_active가 거짓이라 초안 표 동작이 예전과 같음. 기존 표·정책·rpc는 고치지 않음(함수 하나만 다시 정의).
--   초안 쓰기 경로(saveDraftRow·saveOutlineSide·edit-actions saveEditedDraft·되돌리기)는 모두 사용자 요청 액션이고, 화면을 보기만 해도 초안을 쓰는 경로는 없음(2026-12-14 전수).
--
-- 운영 반영 순서: pnpm db:push → 직후 pnpm e2e:shots(11-23 교훈 — 새 표가 PostgREST 묶어 읽기를 깨지 않는지) → 앱 배포(최종본 화면).
--   추가뿐이라 옛 코드에는 영향 없음(최종본 행이 없으면 잠금도 없음).
--
-- 반영 뒤 확인:
--   select policyname, cmd from pg_policies where tablename = 'card_report_finals' order by 1;   -- read·insert·update 3개
--   select policyname from pg_policies where schemaname = 'storage' and policyname like 'report_finals_%' order by 1;   -- delete·insert·read 3개
--   select id, public, file_size_limit from storage.buckets where id = 'report-finals';   -- false, 52428800
--   select proname from pg_proc where pronamespace = 'private'::regnamespace and proname in ('report_final_active', 'guard_card_report_final');   -- 2행
--   select has_function_privilege('authenticated', 'public.report_slot_context(text, integer)', 'EXECUTE'), has_function_privilege('anon', 'public.report_slot_context(text, integer)', 'EXECUTE');   -- true, false
--
-- 되돌리기(down):
--   drop policy report_finals_objects_read on storage.objects; drop policy report_finals_objects_insert on storage.objects; drop policy report_finals_objects_delete on storage.objects;
--   (버킷 객체를 먼저 비운 뒤) delete from storage.buckets where id = 'report-finals';
--   20260927170000_report_dept_submit.sql의 private.guard_card_report_draft create or replace 문을 다시 실행;
--   drop table public.card_report_finals;   -- 정책·트리거·색인이 함께 지워짐
--   drop function private.guard_card_report_final(); drop function private.report_final_active(text, integer);
--   drop function public.report_slot_context(text, integer);

-- ── ① 최종본 표 ───────────────────────────────────────────────────────────────────────────
create table public.card_report_finals (
  id bigint generated always as identity primary key,
  card_id text not null references public.cards (id) on delete cascade,
  year integer not null check (year between 2020 and 2100),
  storage_path text not null unique check (char_length(storage_path) between 1 and 300),
  file_name text not null check (char_length(file_name) between 1 and 255),
  format text not null check (format in ('hwpx', 'hwp')),
  bytes bigint check (bytes between 0 and 52428800),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  layout jsonb not null,
  height_mm numeric not null check (height_mm >= 0),
  slot jsonb,
  -- 추출 글 상한: 과제 한 건은 많아야 수십 쪽(쪽당 2~3천 자)이라 20만 자면 넉넉하고, 그 위는 잘못 읽은 파일로 봄
  text text not null default '' check (char_length(text) <= 200000),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid references auth.users (id) on delete set null,
  check (withdrawn_by is null or withdrawn_at is not null)
);
comment on table public.card_report_finals is '경평 초안 최종본(부서가 한글에서 다듬어 올린 과제별 파일 — 2026-12-14). 올린 판은 모두 남고 과제 × 연도마다 활성 판(withdrawn_at is null) 하나. 활성 판이 있으면 그 과제 초안(card_report_drafts) 쓰기를 막음(guard_card_report_draft)';
comment on column public.card_report_finals.storage_path is '버킷 report-finals 원본 경로 {cards.uid}/{업로드 uuid}.{ext} — 확장자를 뺀 것이 그림 폴더 접두({cards.uid}/{업로드 uuid}/{그림 키})';
comment on column public.card_report_finals.file_name is '올린 파일의 원래 이름(표시·내려받기용 — 저장소 키가 아님)';
comment on column public.card_report_finals.format is '파일 형식 hwpx·hwp';
comment on column public.card_report_finals.bytes is '원본 파일 크기(바이트)';
comment on column public.card_report_finals.sha256 is '원본 파일 sha256(소문자 16진수)';
comment on column public.card_report_finals.layout is '화면용 배치(카드 원본 배치 CardLayout과 같은 모양) — 그림 키는 그림 폴더 안 이름';
comment on column public.card_report_finals.height_mm is '조판에 끼울 흐름 높이(mm, 최종본 자기 쪽 나눔은 무시)';
comment on column public.card_report_finals.slot is '올릴 때의 사업 조판 자리 모양({head, mgCont}) — 지금 자리 모양과 다르면 경고. 목차 밖 과제는 null';
comment on column public.card_report_finals.text is '추출 글(남은 【확인: …】 셈·검색용, 20만 자 상한)';
comment on column public.card_report_finals.uploaded_by is '올린 사람(앱 사용자는 DB가 찍음)';
comment on column public.card_report_finals.withdrawn_at is '내린 시각 — null이면 활성 판. 새 판을 올리면 이전 활성 판이 자동으로 내려감';
comment on column public.card_report_finals.withdrawn_by is '내린 사람(앱 사용자는 DB가 찍음, 서비스 키는 null)';
create unique index card_report_finals_active_key on public.card_report_finals (card_id, year) where withdrawn_at is null;
create index card_report_finals_card_year_idx on public.card_report_finals (card_id, year);

-- ── ② 판정 함수(security definer — RLS와 무관하게 활성 판을 봄) ─────────────────────────────────
create function private.report_final_active(p_card_id text, p_year integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.card_report_finals f
    where f.card_id = p_card_id and f.year = p_year and f.withdrawn_at is null
  )
$$;
comment on function private.report_final_active(text, integer) is '그 과제 × 연도에 활성 최종본이 있는가(초안 쓰기 잠금 guard_card_report_draft가 부름)';
revoke all on function private.report_final_active(text, integer) from public, anon;
grant execute on function private.report_final_active(text, integer) to authenticated, service_role;

-- ── ③ 최종본 넣기·내리기 가드 ──────────────────────────────────────────────────────────────
-- security invoker(트리거 안 current_user로 앱 사용자를 판정 — definer면 소유자가 되어 판정이 무력해짐, guard_card_report_draft와 같음)
create function private.guard_card_report_final()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_app boolean := current_user in ('authenticated', 'anon');
begin
  if v_app and not private.is_staff() and private.report_locked(new.card_id, new.year) then
    raise exception '제출한 보고서의 과제입니다 — 제출을 취소한 뒤 최종본을 올리거나 내릴 수 있습니다';
  end if;
  if tg_op = 'INSERT' then
    if v_app then
      new.uploaded_by := auth.uid();
      new.created_at := now();
      new.withdrawn_at := null;
      new.withdrawn_by := null;
    end if;
    -- 같은 과제·연도의 활성 판을 내림(한 거래 — 활성 판 유일 색인과 부딪치지 않음)
    update public.card_report_finals
    set withdrawn_at = now(), withdrawn_by = auth.uid()
    where card_id = new.card_id and year = new.year and withdrawn_at is null;
    return new;
  end if;
  -- UPDATE: 내림(null → 값)만
  if v_app then
    if old.withdrawn_at is not null or new.withdrawn_at is null
       or (to_jsonb(new) - 'withdrawn_at' - 'withdrawn_by') is distinct from (to_jsonb(old) - 'withdrawn_at' - 'withdrawn_by') then
      raise exception '최종본은 내리기만 할 수 있습니다';
    end if;
    new.withdrawn_at := now();
    new.withdrawn_by := auth.uid();
  end if;
  return new;
end;
$$;
revoke all on function private.guard_card_report_final() from public, anon, authenticated;

create trigger card_report_finals_guard before insert or update on public.card_report_finals
  for each row execute function private.guard_card_report_final();

-- ── RLS·권한 ──────────────────────────────────────────────────────────────────────────────
alter table public.card_report_finals enable row level security;

create policy card_report_finals_read on public.card_report_finals for select to authenticated
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])) OR (card_id = ANY ((select private.view_card_ids())::text[]))));
create policy card_report_finals_insert on public.card_report_finals for insert to authenticated
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (select private.app_write())));
create policy card_report_finals_update on public.card_report_finals for update to authenticated
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))))
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (select private.app_write())));

revoke all on public.card_report_finals from public, anon, authenticated;
grant select, insert on public.card_report_finals to authenticated;
grant update (withdrawn_at, withdrawn_by) on public.card_report_finals to authenticated;
grant all on public.card_report_finals to service_role;

-- ── ④ 초안 잠금에 「활성 최종본」 더함(예전 정의: 20260927170000_report_dept_submit.sql — 부서 제출 잠금 부분은 그대로) ──────────
create or replace function private.guard_card_report_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_card text;
  v_year integer;
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'DELETE' then
      v_card := old.card_id;
      v_year := old.year;
    else
      v_card := new.card_id;
      v_year := new.year;
    end if;
    if not private.is_staff() and private.report_locked(v_card, v_year) then
      raise exception '제출한 보고서의 과제입니다 — 제출을 취소한 뒤 고칠 수 있습니다';
    end if;
    -- 활성 최종본(2026-12-14): 넣기·고치기는 누구도(성과관리팀 포함), 지우기는 막지 않음(카드 완전 삭제 연쇄 — 앱이 막음)
    if tg_op <> 'DELETE' and private.report_final_active(v_card, v_year) then
      raise exception '최종본이 올라간 과제입니다 — 최종본을 내린 뒤 초안을 고칠 수 있습니다';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ── ⑤ 버킷·객체 정책 ─────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('report-finals', 'report-finals', false, 52428800)
on conflict (id) do nothing;

create policy report_finals_objects_read on storage.objects for select to authenticated
  using (((bucket_id = 'report-finals'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[])) OR ((storage.foldername(name))[1] = ANY ((select private.view_card_uids())::text[])))));
create policy report_finals_objects_insert on storage.objects for insert to authenticated
  with check (((bucket_id = 'report-finals'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[]))) AND (select private.app_write())));
create policy report_finals_objects_delete on storage.objects for delete to authenticated
  using (((bucket_id = 'report-finals'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[]))) AND (select private.app_write())));

-- ── ⑥ 조판 자리 모양 읽기 rpc(경영관리 이어쓰기 판정용 — 2026-12-14 메인 요청, FN3 lib/reports/final-slot-queries.ts) ─────────────────────
-- 부서 담당자는 같은 지표의 다른 팀·미지정 과제 초안을 RLS로 못 읽어 「바로 앞 과제의 마지막 절」을 모름 → 목차 줄 + 초안 절 끝 번호만 줌(내용 열 없음).
-- 접근은 report_outline_context와 같음(그 함수가 돌려주는 task_no만 — 성과관리팀 전부·그 지표 카드가 있는 팀·주관 부서·열람 팀).
-- first/last = 초안 spec.mg.parts 첫·끝 원소의 evalNo·themeNo(lib/reports/business-layout.ts mgEnds와 같은 뜻). 정수 숫자가 아니면 null(캐스트가 던지지 않게), 초안·parts가 없으면 null.
-- 되돌리기: drop function public.report_slot_context(text, integer);
create function public.report_slot_context(p_eval_unit text, p_year integer)
returns table (task_no text, section text, subsection text, sort integer, included boolean, first_eval integer, first_theme integer, last_eval integer, last_theme integer)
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
  select c.task_no, o.section, o.subsection, o.sort, o.included,
         case when jsonb_typeof(e.fe) = 'number' and e.fe::text ~ '^-?[0-9]{1,9}$' then e.fe::text::integer end,
         case when jsonb_typeof(e.ft) = 'number' and e.ft::text ~ '^-?[0-9]{1,9}$' then e.ft::text::integer end,
         case when jsonb_typeof(e.le) = 'number' and e.le::text ~ '^-?[0-9]{1,9}$' then e.le::text::integer end,
         case when jsonb_typeof(e.lt) = 'number' and e.lt::text ~ '^-?[0-9]{1,9}$' then e.lt::text::integer end
  from public.report_outline o
  join public.cards c on c.id = o.card_id
  left join public.card_report_drafts d on d.card_id = o.card_id and d.year = p_year
  left join lateral (
    select p -> 0 -> 'evalNo' as fe, p -> 0 -> 'themeNo' as ft, p -> -1 -> 'evalNo' as le, p -> -1 -> 'themeNo' as lt
    from (select case when jsonb_typeof(d.spec -> 'mg' -> 'parts') = 'array' then d.spec -> 'mg' -> 'parts' end as p) x
  ) e on true
  where o.eval_unit_id = p_eval_unit and o.year = p_year and c.status = 'active'
    and c.task_no in (select x.task_no from public.report_outline_context(p_eval_unit, p_year) x)
  order by o.sort, c.task_no;
end;
$$;
comment on function public.report_slot_context(text, integer) is '경평 초안 최종본 자리 모양(경영관리 이어쓰기) 판정 재료: 그 지표·연도 목차 줄 + 과제별 초안 첫·끝 절의 평가내용·대주제 번호. 접근은 report_outline_context와 같음, 앱 서버 표지 필수';
revoke all on function public.report_slot_context(text, integer) from public, anon;
grant execute on function public.report_slot_context(text, integer) to authenticated;
