-- 평가구분 과제 원장 읽기 rpc(2026-11-23 — 동반성장 비계량 보고서 초안 M4): public.eval_card_ledgers(p_ids text[] default null).
-- 계획: docs/plan/동반성장-비계량-구현계획-2026-11-23.md §5·§7.3, 설계: 핸드오프 §4.1·D10(원장 전문은 rpc로만), docs/design/evals.md §2·§3.
--
-- 왜: 평가담당은 사람에게 붙는 권한이라 부서 담당자일 수 있고, 부서 담당자는 RLS로 지정된 과제만 읽습니다(20261001100000).
--   지표 초안의 과제 매칭(추천 후보·확정 화면·집필·다시 세기)은 두 트랙 활성 과제 전부의 원장을 봐야 하므로(D10 — CLAUDE.md 접근 범위의 새 예외),
--   소유자 권한(security definer) 함수가 원장 칸만 꺼내 줍니다. 카드 전용 자료·경평 초안·작성본은 돌려주지 않습니다(금기 4).
--
-- 무엇을: 두 트랙(eval_units.track 주요사업·경영관리) **활성** 카드의
--   id · uid · task_no · title · team_name(부서 이름) · eval_unit_id · data(원장 JSON) · data_rev · updated_at   ← 반환 열은 이것뿐(시험으로 고정)
--   p_ids가 null이면 전부, 있으면 그 카드 id(cards.id — eval_unit_cards.card_id와 같은 값)만. p_ids는 300개까지(mg_biz_stale 선례 — 넘으면 0행).
--   순서: 묶음(data.group) → 과제번호 앞 숫자 → 과제번호 → id(mg_biz_refs와 같은 순서 + id).
--
-- 부를 수 있는 사람(문 조건 — 아니면 0행):
--   평가담당(아무 평가구분 — private.is_eval_manager, 관리자 포함, 활성·팀 지정) 또는 성과관리팀(private.is_staff).
--   성과관리팀은 지금도 RLS로 모든 카드(보관 포함)를 읽으므로 새로 드러나는 것이 없고, 평가구분 화면(성과관리팀은 보기만)이 같은 경로로
--   매칭 후보를 그리게 둡니다(mg_biz_* 선례: 그 카드를 읽을 수 있는 사람이면 성과관리팀도 받음). 평가담당이 아닌 부서 담당자·사용 중지·팀 없는 계정은 0행.
--   읽기 rpc지만 로그인 사용자가 부를 수 있는 공개 security definer 함수라 첫 문장에서 앱 서버 표지를 확인합니다(20261117150000과 같은 꼴 — plpgsql + return query).
--   아무것도 쓰지 않습니다(stable).
--
-- 영향(기존 사용 흐름 무변경): 새 함수 하나. 카드 표·정책·RLS는 그대로 — 부서 담당자가 카드 표를 직접 읽는 범위는 늘지 않습니다.
--
-- 운영 반영 순서: pnpm db:push(M1~M5 한 번에, D15) → 배포. 함수만 먼저 생겨도 옛 코드는 부르지 않습니다.
--
-- 반영 뒤 확인:
--   select pg_get_function_result('public.eval_card_ledgers(text[])'::regprocedure);
--   select has_function_privilege('authenticated', 'public.eval_card_ledgers(text[])', 'EXECUTE'), has_function_privilege('anon', 'public.eval_card_ledgers(text[])', 'EXECUTE');
--
-- 되돌리기(down):
--   drop function public.eval_card_ledgers(text[]);

create function public.eval_card_ledgers(p_ids text[] default null)
returns table (id text, uid text, task_no text, title text, team_name text, eval_unit_id text, data jsonb, data_rev integer, updated_at timestamptz)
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
    c.uid::text,
    c.task_no,
    c.title,
    t.name,
    c.eval_unit_id,
    c.data,
    c.data_rev,
    c.updated_at
  from public.cards c
  join public.eval_units u on u.id = c.eval_unit_id and u.track in ('주요사업', '경영관리')
  left join public.teams t on t.id = c.team_id
  where c.status = 'active'
    and (p_ids is null or c.id = any(p_ids))
    and coalesce(cardinality(p_ids), 0) <= 300
    and (private.is_staff() or private.is_eval_manager('기관장평가') or private.is_eval_manager('동반성장'))
  order by c.data ->> 'group', nullif(substring(c.task_no from '^\d+'), '')::integer nulls last, c.task_no, c.id;
end;
$$;
comment on function public.eval_card_ledgers(text[]) is '평가구분 과제 원장 읽기(D10): 평가담당(아무 평가구분·관리자)·성과관리팀만, 두 트랙 활성 카드의 id·uid·과제번호·제목·부서·평가단위·원장 JSON·data_rev·updated_at(카드 전용 자료·초안 없음). p_ids 300개까지';
revoke all on function public.eval_card_ledgers(text[]) from public, anon;
grant execute on function public.eval_card_ledgers(text[]) to authenticated;
