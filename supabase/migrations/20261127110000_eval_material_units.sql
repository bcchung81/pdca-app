-- 평가구분 자료 파일 범위(2026-11-27 XFILE — 한 파일을 여러 지표에 지정): eval_materials.unit_ids(text[]) · check 둘 · 검증 트리거 · 열 단위 권한.
-- 계획 .team/XFILE-plan.md §2(데이터 모델 — 배열 칸 하나, 조인 표 없음)·§14 사용자 결정, 설계 docs/design/evals.md §2·§6.
-- 표·정책·잠금·저장 경로 규칙은 20261123140000·20261125200000 그대로(바꾸지 않음) — 칸 하나와 check 둘, 트리거 하나, 열 권한만 더합니다.
--
-- 왜: 같은 파일을 지표마다 따로 올려(운영 sha256 같은 묶음 5개·13행) 크기·관리가 늘었습니다. 범위는 「이 파일을 어느 지표 요청에 넣나」라는
--   파일 한 건의 속성이고 범위로 거르는 질의·RLS 판정이 없어(앱은 평가구분의 파일을 읽고 코드에서 거름) 새 표 대신 칸 하나로 둡니다.
--   새 표·새 외래키가 없어 PostgREST 관계가 하나도 생기지 않습니다(2026-11-23 다대다 모호 장애의 원인 자체를 피함).
--
-- 무엇을:
--   unit_ids text[] (기본 null) — 세 값(lib/evals/scope.ts scopeOfRow):
--     null(안 정함) = 지금 뜻 그대로 — eval_unit_id가 null이면 평가구분 공통, 아니면 그 지표 하나(기존 행·옛 코드·범위를 안 준 올리기)
--     {}            = 평가구분 공통(모든 지표)
--     {CE-1,CE-8}   = 그 지표들에만(1개 이상)
--   eval_unit_id는 지금처럼 「올린 자리」(저장 폴더와 묶인 값 — 아무도 못 바꿈)로 남습니다. 저장 경로 규칙·경로 check·저장소 정책 무변경.
--   check eval_materials_unit_ids — null이거나 빈 배열이거나, 1차원·60개 이하·null 원소 없음·전부 그 평가구분 접두(CE-n 기관장평가 · SG-n 동반성장)
--   check eval_materials_units_slot — 평가내용 번호(eval_no > 0)는 범위가 지표 하나일 때만(unit_ids null — 올린 자리 하나 — 또는 원소 1개).
--     기존 eval_materials_common_slot(공통 자리면 eval_no = 0)은 그대로 둡니다(바꿔 달지 않음 — 칸을 지우면 이 check만 함께 지워져 되돌리기가 깨끗함)
--   private.guard_eval_material_units() + 트리거 eval_materials_units_guard(넣기·unit_ids 고치기 전):
--     같은 지표가 두 번 있으면 거절, 그 평가구분의 지표(public.eval_units, track = kind)가 아니면 거절(23503). security definer · search_path '' · 실행 권한 거둠
--   열 단위 권한: insert·update에 unit_ids(authenticated). 행 판정은 지금 정책 그대로 이 칸에도 걸림 —
--     넣기 is_eval_manager + app_write, 고치기 is_eval_manager + 확정된 지표 초안의 근거가 아님(eval_material_locked) + app_write.
--     그래서 확정한 지표가 근거로 쓴 파일의 범위는 확정을 풀기 전에 못 바꿈(0행). 성과관리팀은 보기만
--   넣지 않는 것: 지표 행 삭제 때 배열 정리(평가구분 지표 행은 적재 스크립트만 쓰고 지우지 않음 — 쓰지 않는 지표 id는 앱이 활성 지표와 맞춰 무시)
--
-- 영향: 기본값 null — 지금 있는 행은 모두 예전 뜻 그대로(동작 무변경). 범위를 읽는 SQL은 없음(잠금 함수는 자료 id로만 봄).
--
-- 운영 반영 순서: pnpm db:push 먼저 → 배포.
--   db:push만 된 사이 옛 코드는 이 칸을 읽지도 쓰지도 않아(열을 이름으로 고름, 넣기는 기본값 null = 옛 뜻) 그대로 동작합니다.
--   배포가 먼저면 새 코드가 없는 칸을 골라 읽어 자료 목록이 비고 지표 초안 요청이 「고른 자료 중 찾을 수 없는 것」으로 막힙니다(ai_excluded 때와 같은 함정) — 순서를 지킵니다.
--   측정 도구(scripts/eval/ctx-size.ts·est-check.ts)도 새 코드로 돌리면 이 칸을 읽으므로 db:push 뒤에 돌립니다.
--   반영 뒤 확인: 평가담당 계정으로 시험 파일 하나를 지표 2개 지정으로 올림 → 두 지표 자료 창에 보임 → 범위를 한 지표로 줄임 → 지움.
--
-- 반영 뒤 확인(질의):
--   select count(*) filter (where unit_ids is not null) as scoped, count(*) as total from public.eval_materials;   -- 0, 지금 건수
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.eval_materials'::regclass and conname like 'eval_materials_unit%' order by 1;   -- 2줄
--   select tgname from pg_trigger where tgrelid = 'public.eval_materials'::regclass and not tgisinternal order by 1;   -- eval_materials_evidence_lock, eval_materials_units_guard
--   select privilege_type from information_schema.column_privileges where grantee = 'authenticated' and table_name = 'eval_materials' and column_name = 'unit_ids' order by 1;   -- INSERT, SELECT, UPDATE
--   REST: GET /rest/v1/eval_materials?select=id,unit_ids&limit=1 → 200, 그리고 /evals·/cards·/dashboard가 열리는지 눈으로(새 표가 없어 묶어 읽기 영향은 없지만 11-23 교훈대로)
--
-- 되돌리기(down — 앱을 먼저 이전 판으로 배포한 뒤. 여러 지표 파일은 옛 코드에서 올린 자리 지표 하나에만 들어감, 넘치지는 않음):
--   alter table public.eval_materials drop column unit_ids;   -- check 둘·트리거·열 권한이 함께 지워짐
--   drop function private.guard_eval_material_units();

alter table public.eval_materials
  add column unit_ids text[],
  add constraint eval_materials_unit_ids check (
    unit_ids is null
    or cardinality(unit_ids) = 0
    or (
      array_ndims(unit_ids) = 1
      and cardinality(unit_ids) <= 60
      and array_to_string(unit_ids, ',', '-') ~ case kind when '기관장평가' then '^CE-[0-9]+(,CE-[0-9]+)*$' when '동반성장' then '^SG-[0-9]+(,SG-[0-9]+)*$' end
    )
  ),
  add constraint eval_materials_units_slot check (eval_no = 0 or unit_ids is null or cardinality(unit_ids) = 1);
comment on column public.eval_materials.unit_ids is '자료 범위 — null = 예전 뜻(eval_unit_id가 null이면 평가구분 공통, 아니면 그 지표 하나) · {} = 평가구분 공통 · {CE-1,CE-8} = 그 지표들. eval_unit_id는 올린 자리(저장 폴더)로 남음';

-- 범위의 지표 검사(check로는 다른 표를 못 봄): 중복 원소·없는 지표·다른 평가구분 지표 거절. null 원소·다차원은 check eval_materials_unit_ids가 거절
-- (null 원소는 array_to_string의 대체 글자 '-'가 접두 식에 걸림 — array_position은 다차원 배열에서 오류라 쓰지 않음)
create function private.guard_eval_material_units()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.unit_ids is null or cardinality(new.unit_ids) = 0 then
    return new;
  end if;
  if array_ndims(new.unit_ids) <> 1 or exists (select 1 from unnest(new.unit_ids) u where u is null) then
    return new;
  end if;
  if cardinality(new.unit_ids) <> (select count(distinct u) from unnest(new.unit_ids) u) then
    raise exception '자료 범위에 같은 지표가 두 번 있습니다' using errcode = '23514';
  end if;
  if exists (
    select 1 from unnest(new.unit_ids) u
    where not exists (select 1 from public.eval_units e where e.id = u and e.track = new.kind)
  ) then
    raise exception '자료 범위의 지표가 이 평가구분(%)의 지표가 아닙니다', new.kind using errcode = '23503';
  end if;
  return new;
end;
$$;
comment on function private.guard_eval_material_units() is '평가구분 자료 범위(unit_ids) 검사 — 같은 지표 두 번·그 평가구분 지표(eval_units.track = kind)가 아닌 id 거절';
create trigger eval_materials_units_guard before insert or update of unit_ids on public.eval_materials
  for each row execute function private.guard_eval_material_units();
revoke all on function private.guard_eval_material_units() from public, anon, authenticated;

grant insert (unit_ids), update (unit_ids) on public.eval_materials to authenticated;
