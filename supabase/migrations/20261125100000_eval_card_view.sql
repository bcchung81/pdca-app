-- 평가구분 과제 매칭의 과제원장 보기(2026-11-25 — 사용자 결정 1·2): public.eval_card_view(p_uid text) + 원장 그림 읽기 정책 하나.
-- 설계: docs/design/evals.md §2(금기 4)·§3(과제원장 읽기). 앞 판: 20261123130000_eval_card_ledgers.sql(원장 JSON만 — 그대로 둠).
--
-- 왜: 과제 매칭 화면·지표 초안 재료 열에서 과제명을 누르면 그 과제원장을 한글 원본 배치 그대로(읽기 전용) 보여 줍니다.
--   평가담당은 대개 과제 미지정 부서 담당자라 RLS로 카드 표·원본 그림(card-originals)을 못 읽습니다. 그래서 평가담당 예외를
--   「원장 JSON」에서 「원장 JSON + 원본 배치(cards.layout) + 원장이 쓰는 원본 그림 — 보기 전용, AI 재료 아님」으로 넓힙니다(결정 1, A안).
--   AI 재료는 예전처럼 eval_card_ledgers의 원장 JSON뿐이고, 이 함수의 결과는 화면 그리기에만 씁니다.
--
-- 무엇을:
--   ① public.eval_card_view(p_uid text): 두 트랙(eval_units.track 주요사업·경영관리) **활성** 카드 한 장의
--      id · uid · task_no · title · team_name · eval_unit_id · data(원장 JSON) · layout(원본 배치)   ← 반환 열은 이것뿐(시험으로 고정)
--      카드 전용 자료·경평 초안·작성본(card_versions)·original_html은 돌려주지 않습니다. 없는 uid·보관 카드·카드 트랙이 아닌 지표의 카드는 0행.
--      부를 수 있는 사람(문 조건 — 아니면 0행): 평가담당(아무 평가구분 — private.is_eval_manager, 관리자 포함) 또는 성과관리팀(private.is_staff).
--      공개 security definer 함수라 첫 문장에서 앱 서버 표지를 확인합니다(20261123130000과 같은 꼴). 아무것도 쓰지 않습니다(stable).
--   ② private.eval_card_original_ok(p_name text): card-originals 객체 이름 「{uid}/{파일}」이 평가담당이 볼 수 있는 **원장 그림**인가.
--      원장 그림 = 그 카드(활성·두 트랙)의 원본 배치 그림(cards.layout.bins[].key와 같은 이름 — hwp-…)이거나
--      원장 JSON 속 그림 칸(…image.src = images/<biz|imp N>/<image_NNN.확장자> — 저장 이름은 <biz|imp N>-<image_NNN.확장자>, lib/cards/original-html.ts)이 가리키는 그림.
--      같은 폴더에 있어도 원장이 안 가리키는 그림은 거절합니다(결정 2):
--        · 부서 담당자가 「한글 파일로 작성본 채우기」로 올린 imp… 그림(20260925091600 card_originals_objects_import — 작성본 card_versions에만 쓰임)
--        · 성과관리팀이 현행화 읽기 단계에서 미리 올렸지만 아직 반영하지 않은 그림(imp…·hwp-…), 보관·정리 전 옛 그림
--      하위 폴더·맨 위 객체(앱이 만들지 않음)는 거절. 판정은 평가담당(아무 평가구분)일 때만 — 성과관리팀·관리자·지정 담당자는 기존 정책(can_read_card)이 그대로 읽힘.
--   ③ storage.objects 읽기 정책 card_originals_objects_eval_read(새로 덧붙임 — 기존 card_originals_objects_read는 고치지 않음, 허용 정책끼리는 OR):
--      bucket = card-originals 이고 ②가 참이고 앱 서버 표지가 있을 때. 표지를 거는 까닭: 서명 주소는 서버(lib/cards/queries.ts signedImageUrls)가
--      사용자 토큰 + x-app-write 머리글로 만들므로 화면 경로는 통과하고(20261118100000 머리 주석 ① — Storage 요청 머리글도 request.headers에 들어감),
--      평가담당이 공개 키 + 자기 토큰으로 Storage API를 직접 불러 목록·내려받기를 하는 길은 막습니다.
--
-- 영향(기존 사용 흐름 무변경): 새 함수 둘 + 새 읽기 정책 하나. 카드 표 정책·기존 저장소 정책·eval_card_ledgers는 그대로.
--   부서 담당자가 카드 표를 직접 읽는 범위는 늘지 않습니다(definer rpc로만, 평가담당일 때만).
--
-- 운영 반영 순서: pnpm db:push → 배포(함수·정책만 먼저 생겨도 옛 코드는 부르지 않음). 배포 뒤 평가담당 계정으로 과제 매칭에서 과제명을 눌러
--   원장·그림이 보이는지 확인(그림이 빈 칸이면 ③의 표지가 Storage 서명 요청에 안 실린 것 — 서버 로그 확인).
--
-- 반영 뒤 확인:
--   select pg_get_function_result('public.eval_card_view(text)'::regprocedure);
--   select has_function_privilege('authenticated', 'public.eval_card_view(text)', 'EXECUTE'), has_function_privilege('anon', 'public.eval_card_view(text)', 'EXECUTE');
--   select policyname, cmd, qual from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'card_originals%';
--
-- 되돌리기(down):
--   drop policy card_originals_objects_eval_read on storage.objects;
--   drop function private.eval_card_original_ok(text);
--   drop function public.eval_card_view(text);

-- ── ① 과제원장 한 장(보기 전용) ─────────────────────────────────────────────────────────────
create function public.eval_card_view(p_uid text)
returns table (id text, uid text, task_no text, title text, team_name text, eval_unit_id text, data jsonb, layout jsonb)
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
    c.layout
  from public.cards c
  join public.eval_units u on u.id = c.eval_unit_id and u.track in ('주요사업', '경영관리')
  left join public.teams t on t.id = c.team_id
  where c.uid::text = p_uid
    and c.status = 'active'
    and (private.is_staff() or private.is_eval_manager('기관장평가') or private.is_eval_manager('동반성장'));
end;
$$;
comment on function public.eval_card_view(text) is '평가구분 과제원장 보기(결정 1): 평가담당(아무 평가구분·관리자)·성과관리팀만, 두 트랙 활성 카드 한 장의 id·uid·과제번호·제목·부서·평가단위·원장 JSON·원본 배치(보기 전용 — AI 재료 아님, 카드 전용 자료·초안 없음)';
revoke all on function public.eval_card_view(text) from public, anon;
grant execute on function public.eval_card_view(text) to authenticated;

-- ── ② 원장 그림인가(평가담당) ───────────────────────────────────────────────────────────────
create function private.eval_card_original_ok(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select exists (
      select 1
        from public.cards c
        join public.eval_units u on u.id = c.eval_unit_id and u.track in ('주요사업', '경영관리')
       where c.uid::text = split_part(p_name, '/', 1)
         and c.status = 'active'
         and (
           -- 원본 배치 그림(hwp-…): 배치의 그림 목록에 같은 이름
           exists (
             select 1 from jsonb_array_elements(case when jsonb_typeof(c.layout -> 'bins') = 'array' then c.layout -> 'bins' else '[]'::jsonb end) b
              where b ->> 'key' = split_part(p_name, '/', 2)
           )
           -- 원장 JSON 그림(<biz|imp N>-image_NNN.확장자): 원장 그림 칸의 src가 images/<biz|imp N>/image_NNN.확장자
           or (
             split_part(p_name, '/', 2) ~* '^(biz|imp)[0-9]+-image_[0-9]{3,}\.(jpg|jpeg|png|gif|bmp|webp)$'
             and exists (
               select 1 from jsonb_path_query(c.data, 'lax $.**.image.src') s
                where jsonb_typeof(s) = 'string'
                  and replace(s #>> '{}', E'\\', '/') = 'images/' || regexp_replace(split_part(p_name, '/', 2), '^((biz|imp)[0-9]+)-', '\1/', 'i')
             )
           )
         )
    )
    where p_name ~ '^[0-9a-fA-F-]{36}/[^/]+$'
      and (private.is_eval_manager('기관장평가') or private.is_eval_manager('동반성장'))
  ), false)
$$;
comment on function private.eval_card_original_ok(text) is 'card-originals 객체({uid}/{파일})가 평가담당이 볼 수 있는 원장 그림인가(결정 2): 활성·두 트랙 카드의 원본 배치 그림(layout.bins.key) 또는 원장 JSON 그림 칸이 가리키는 그림만 — 작성본에만 쓰이는 현행화 그림(imp…)·반영 전 그림은 거절';
revoke all on function private.eval_card_original_ok(text) from public, anon;
grant execute on function private.eval_card_original_ok(text) to authenticated, service_role;

-- ── ③ 저장소 읽기 정책(덧붙임) ──────────────────────────────────────────────────────────────
create policy card_originals_objects_eval_read on storage.objects for select to authenticated
  using (bucket_id = 'card-originals' and private.eval_card_original_ok(name) and private.app_write());
