-- 평가구분 과제 매칭의 과제 참조를 외래키에서 트리거로(2026-11-23 운영 장애 후속 — 20261123110000 M2 보정).
--
-- 장애 경위:
--   M2(20261123110000)의 public.eval_unit_cards가 card_id → cards(id)와 eval_unit_id → eval_units(id) 외래키를 둘 다 가졌고 두 열이 PK
--   (eval_unit_id, year, card_id, eval_no) 안에 있어, PostgREST가 cards ↔ eval_units 사이에 다대다 관계를 하나 더 찾았습니다.
--   그래서 기존 화면의 cards → eval_units 묶어 읽기(eval_units(…)·unit:eval_units!inner(…))가
--   「Could not embed because more than one relationship was found for 'cards' and 'eval_units'」로 실패했습니다
--   (/my·/cards·/dashboard·/inspections·/inspections/summary·/links). 2026-11-23 운영 DB에서 곧바로
--   alter table public.eval_unit_cards drop constraint eval_unit_cards_card_id_fkey 를 실행해 복구했습니다(그때 표는 0행).
--   이미 적용된 M2 파일은 고치지 않고, 이 파일이 같은 결과를 저장소에 남기고 지운 무결성을 트리거로 옮깁니다.
--
-- 무엇을:
--   ① eval_unit_cards_card_id_fkey 지우기(if exists — 운영은 이미 지워졌고 새 DB에는 M2가 만든 것이 있음)
--   ② eval_unit_cards 넣기·card_id 고치기: 그 과제가 public.cards에 없으면 거절(errcode 23503 — 예전 외래키 위반과 같은 코드).
--      외래키처럼 그 카드 행을 FOR KEY SHARE로 잠가 같은 때의 카드 삭제와 엇갈리지 않게 함
--   ③ public.cards 행을 지우면 그 card_id의 eval_unit_cards 행을 지움(예전 on delete cascade와 같음 — 관리자의 보관 카드 영구 삭제),
--      cards.id를 바꾸면 매칭이 있을 때 거절(예전 외래키의 on update no action과 같음)
--   함수는 private·security definer(RLS와 무관하게 확인·지움 — 외래키 검사와 같음)·search_path = ''·실행 권한 거둠.
--   지표 FK(eval_unit_id → eval_units restrict)는 그대로 둡니다(외래키 하나만으로는 다대다로 잡히지 않음).
--
-- 운영 반영 순서: 운영은 외래키가 이미 지워졌으므로 pnpm db:push만(배포 불필요 — 앱 코드 무변경). ①은 if exists라 그대로 지나감.
--
-- 반영 뒤 확인:
--   -- 0행이어야 함(eval_unit_cards에서 cards로 가는 외래키 없음)
--   select conname from pg_constraint where conrelid = 'public.eval_unit_cards'::regclass and contype = 'f' and confrelid = 'public.cards'::regclass;
--   -- eval_unit_cards_card_ref·cards_eval_unit_cards_ref 두 줄
--   select tgrelid::regclass, tgname, pg_get_triggerdef(oid) from pg_trigger where tgname in ('eval_unit_cards_card_ref', 'cards_eval_unit_cards_ref');
--   -- 두 함수 모두 prosecdef = t, 로그인 사용자 실행 권한 f
--   select proname, prosecdef, has_function_privilege('authenticated', oid, 'EXECUTE') from pg_proc
--    where proname in ('check_eval_unit_card_ref', 'cascade_eval_unit_cards');
--   -- PostgREST 묶어 읽기: 앱 /cards·/dashboard가 열리면 됨(또는 REST로 cards?select=id,eval_units(name)&limit=1 이 200)
--
-- 되돌리기(down — 외래키를 되살리면 이번 장애가 다시 남. 되돌리려면 앱의 cards → eval_units 묶어 읽기에 !eval_unit_id 같은 관계 지정이 먼저 필요):
--   drop trigger cards_eval_unit_cards_ref on public.cards;
--   drop trigger eval_unit_cards_card_ref on public.eval_unit_cards;
--   drop function private.cascade_eval_unit_cards();
--   drop function private.check_eval_unit_card_ref();

-- ── ① 외래키 지우기 ───────────────────────────────────────────────────────────────────────
alter table public.eval_unit_cards drop constraint if exists eval_unit_cards_card_id_fkey;
comment on column public.eval_unit_cards.card_id is 'public.cards.id. 외래키 대신 트리거(존재 확인·카드 삭제 연쇄) — PostgREST cards ↔ eval_units 다대다 모호 방지(20261123150000)';

-- ── ② 넣기·고치기: 과제가 있어야 함 ─────────────────────────────────────────────────────────────
create function private.check_eval_unit_card_ref()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.card_id is not distinct from old.card_id then
    return new;
  end if;
  perform 1 from public.cards c where c.id = new.card_id for key share;
  if not found then
    raise exception '없는 과제입니다: %', new.card_id using errcode = '23503';
  end if;
  return new;
end;
$$;
create trigger eval_unit_cards_card_ref before insert or update of card_id on public.eval_unit_cards
  for each row execute function private.check_eval_unit_card_ref();

-- ── ③ 카드 지우기·id 바꾸기 ───────────────────────────────────────────────────────────────────
create function private.cascade_eval_unit_cards()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.eval_unit_cards m where m.card_id = old.id;
    return old;
  end if;
  if new.id is distinct from old.id and exists (select 1 from public.eval_unit_cards m where m.card_id = old.id) then
    raise exception '평가구분 과제 매칭이 있는 과제의 id는 바꿀 수 없습니다: %', old.id using errcode = '23503';
  end if;
  return new;
end;
$$;
create trigger cards_eval_unit_cards_ref after delete or update of id on public.cards
  for each row execute function private.cascade_eval_unit_cards();

-- 트리거 함수: 트리거 실행에는 실행 권한이 필요 없음(20261123100000과 같게 거둠)
revoke all on function private.check_eval_unit_card_ref(), private.cascade_eval_unit_cards() from public, anon, authenticated;
