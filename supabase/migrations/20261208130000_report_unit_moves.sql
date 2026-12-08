-- 경평 보고서 지표를 옮긴 카드(2026-12-08 사용자 결정 — 11-3을 경평 초안에서만 조직 및 인적자원관리 MG-9 평가내용 4로): DB의 「카드 → 경평 보고서」 판정을
-- cards.eval_unit_id 대신 「그 해 목차 행(report_outline)이 있으면 그 eval_unit_id, 없으면 cards.eval_unit_id」로 바꿉니다.
--
-- 왜: 앱은 옮김 표(lib/reports/mg-items.ts MG_REPORT_MOVES · reportUnitOf)로 옮긴 카드를 옮긴 지표 × 부서 보고서에 묶는데(제출 묶음·잠금·지표 문맥),
--   DB 함수는 카드의 평가단위(cards.eval_unit_id — 원장·월간 점검·공통 지식이 쓰므로 바꾸지 않음)로 보고서를 찾아 옮긴 카드가 원래 지표 보고서에 묶였음.
--   목차 행(카드 × 연도, eval_unit_id = 그 카드가 실린 보고서 지표)은 이미 성과관리팀이 쓰는 경평 전용 자리라 판정 근거로 씀 — 목차 행이 없는 카드·해는 예전과 같음.
--   지금(2026-12-08) 운영 목차 103행은 모두 카드의 평가단위와 같아 이 마이그레이션만으로는 판정이 하나도 바뀌지 않고, 목차를 옮김 표대로 쓰면(outline-mg-plan26.ts --write) 11-3만 바뀜.
-- 바꾸는 함수(본문은 아래 각 함수 위에 적은 마지막 정의에서 카드 ↔ 보고서 대응 조건만 바꿈 — 인자·반환형·security·search_path·변동성·권한 그대로):
--   private.report_locked(p_card_id, p_year) — 부서 잠금(과제별 초안·구성안·블록 고치기 이력 트리거 guard_card_report_draft, 카드 전용 자료 지우기 card_material_locked가 부름)
--   private.report_drafting_on_draft() — 첫 과제별 초안이 보고서를 자료 준비 → 초안 작성으로(invoker — 부서는 자기 카드 목차 행을 RLS로 읽음)
--   public.report_submit_cards(p_report_id) — 부서 확정 조건 재료(그 보고서에 묶인 팀 활성 과제)
--   public.report_outline_context(p_eval_unit, p_year) — 사업 목차 맥락: 그 지표에 「경평 카드」가 있는 부서가 받음(목차 줄 자체는 원래도 목차 행 기준)
--   private.can_match_material(p_material, p_card) — 보고서 추가자료를 이을 수 있는 카드(그 보고서에 묶인 팀 활성 과제)
-- 바꾸지 않음: 보고서 읽기·쓰기(can_read_report 등 — 팀 단위), 카드 밖 부분(eval_unit_report_parts — 보고서 행 기준), 주요사업 초안 참고(mg_biz_* — 보고서 소속 무관).
--
-- 운영 반영 순서: pnpm db:push → 배포(앱의 reportUnitOf) → node … scripts/reports/outline-mg-plan26.ts --write(11-3 목차 행을 MG-9로 — 이때 DB 판정도 옮겨 감).
--   db:push만 하고 목차를 안 쓰면 DB는 예전과 같고, 배포 뒤 목차를 쓰기 전 잠깐은 앱(MG-9)과 DB(MG-11)의 잠금·확정 재료가 11-3 한 장에서 다를 수 있음(둘 다 drafting이면 차이 없음).
--
-- 되돌리기(down — 예전 정의로): 아래 파일의 해당 create or replace function 문(과 뒤 revoke·grant)을 그대로 다시 실행.
--   report_locked·report_drafting_on_draft: 20260927170000_report_dept_submit.sql
--   report_submit_cards·report_outline_context: 20261117150000_app_write_rpcs.sql
--   can_match_material: 20260930090000_prep_tables.sql

-- report_locked (예전 정의: 20260927170000_report_dept_submit.sql)
create or replace function private.report_locked(p_card_id text, p_year integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.cards c
    left join public.report_outline o on o.card_id = c.id and o.year = p_year
    join public.reports r on r.eval_unit_id = coalesce(o.eval_unit_id, c.eval_unit_id) and r.team_id = c.team_id
    where c.id = p_card_id and r.year = p_year and r.status in ('submitted', 'approved')
  )
$$;

-- report_drafting_on_draft (예전 정의: 20260927170000_report_dept_submit.sql — 트리거 card_report_drafts_drafting은 그대로)
create or replace function private.report_drafting_on_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.reports r
  set status = 'drafting'
  from public.cards c
  left join public.report_outline o on o.card_id = c.id and o.year = new.year
  where c.id = new.card_id
    and r.eval_unit_id = coalesce(o.eval_unit_id, c.eval_unit_id)
    and r.team_id = c.team_id
    and r.year = new.year
    and r.status = 'preparing';
  return null;
end;
$$;

-- report_submit_cards (예전 정의: 20261117150000_app_write_rpcs.sql)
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
    private.can_read_card(c.id)
  from public.reports r
  join public.eval_units u on u.id = r.eval_unit_id
  join public.cards c on c.team_id = r.team_id and c.status = 'active'
  left join public.report_outline o on o.card_id = c.id and o.year = r.year
  left join public.card_report_drafts d on d.card_id = c.id and d.year = r.year
  where r.id = p_report_id
    and coalesce(o.eval_unit_id, c.eval_unit_id) = r.eval_unit_id
    and private.can_read_report(r.id)
    and u.track = case when r.eval_unit_id ~ '^MG-' then '경영관리' else '주요사업' end
  order by o.sort nulls last, c.task_no;
end;
$$;
revoke all on function public.report_submit_cards(bigint) from public, anon;
grant execute on function public.report_submit_cards(bigint) to authenticated;

-- report_outline_context (예전 정의: 20261117150000_app_write_rpcs.sql)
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
    )
  order by o.sort, c.task_no;
end;
$$;
revoke all on function public.report_outline_context(text, integer) from public, anon;
grant execute on function public.report_outline_context(text, integer) to authenticated;

-- can_match_material (예전 정의: 20260930090000_prep_tables.sql)
create or replace function private.can_match_material(p_material uuid, p_card text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.report_materials m
    join public.reports r on r.id = m.report_id
    join public.cards c on c.id = p_card
    left join public.report_outline o on o.card_id = c.id and o.year = r.year
    where m.id = p_material
      and private.can_edit_report_content(m.report_id)
      and coalesce(o.eval_unit_id, c.eval_unit_id) = r.eval_unit_id
      and c.team_id = r.team_id
      and c.status = 'active'
  )
$$;
grant execute on function private.can_match_material(uuid, text) to authenticated, service_role;
