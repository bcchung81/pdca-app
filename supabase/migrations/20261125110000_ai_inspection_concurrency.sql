-- 월간 점검(inspection)만 AI 동시 한도 2 → 4(2026-11-25 AI 응답 속도 조사 ② — 일괄 월간 점검 동시 2건 → 4건).
--
-- 왜: 일괄 점검(components/inspections/ai-batch-button.tsx)은 과제당 수 분이 걸리는 점검 초안을 BATCH_CONCURRENCY건씩 동시에 돌리는데,
--   사용자별 동시 한도(v_running_max 2)가 그 수를 묶고 있었습니다. 점검을 시작할 때만 한도를 4로 올립니다.
--
-- 무엇을: public.start_ai_request의 마지막 정의(20261118140000_access_logs_ai_switch.sql)를 그대로 옮기고
--   v_running_max 한 줄만 바꿨습니다 — 그림 설명 3 · 월간 점검 4 · 나머지 2(인자·반환형·권한·나머지 본문 그대로).
--   진행 중 수는 예전처럼 그림 설명을 뺀 모든 기능을 함께 셉니다 — 일괄 점검이 4건 도는 동안 다른 기능(한도 2)은 「이미 N건」으로 기다리고,
--   점검을 더 시작하는 것만 4건까지 됩니다. 1분 상한(5회)·그림 설명 한도·여러 안(p_batch)·정리 시간(20분)은 그대로.
--   코드의 같은 값: lib/ai/request-log.ts INSPECT_LIMITS.running = lib/ai/pool.ts BATCH_CONCURRENCY(lib/db/migrations.test.ts가 대조).
--
-- 운영 반영 순서: pnpm db:push → 배포.
--   함수만 먼저 바뀌면 옛 코드(일괄 동시 2건)는 한도 안이라 그대로 동작합니다. 거꾸로(배포 먼저)면 그 사이 새 화면이 점검을 동시 4건 시작하려다
--   3·4번째가 「이미 2건」으로 거절돼 그 과제가 실패로 남습니다(다시 누르면 남은 과제부터 이어짐).
--
-- 되돌리기(down):
--   20261118140000_access_logs_ai_switch.sql의 start_ai_request 정의(create or replace … 와 revoke·grant 두 줄)를 다시 실행
--   (코드도 INSPECT_LIMITS.running을 2로 — BATCH_CONCURRENCY가 따라감)

create or replace function public.start_ai_request(p_feature text, p_card_id text, p_mode text, p_job text, p_key_hashes text[], p_batch boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n integer := coalesce(array_length(p_key_hashes, 1), 0);
  v_describe boolean := p_feature = 'material_describe';
  v_per_minute integer := case when p_feature = 'material_describe' then 15 else 5 end;
  v_running_max integer := case p_feature when 'material_describe' then 3 when 'inspection' then 4 else 2 end;
  v_stale interval := interval '20 minutes';
  v_running integer;
  v_recent integer;
  v_ids bigint[] := '{}';
  v_id bigint;
begin
  if not private.app_write() then
    raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;
  -- 관리자 AI 일시 중지(20261118140000) — 행을 만들지 않고 멈춤만 알림
  if exists (select 1 from public.app_switches s where s.name = 'ai_paused' and s.is_on) then
    return jsonb_build_object('ok', false, 'paused', true);
  end if;
  -- 사용 중지(profiles.active = false)·프로필 없는 계정 — my_role()은 활성 프로필의 역할만 돌려줌
  if private.my_role() is null then
    raise exception '사용 중지된 계정입니다' using errcode = '42501';
  end if;
  -- 기능 이름 허용 목록 = lib/ai/models.ts FEATURE_TIER의 열쇠(시험이 대조 — 기능을 더하면 여기도)
  if p_feature is null
     or p_feature not in ('card_assist', 'card_chat', 'card_comment', 'inspection', 'report_outline', 'report_section', 'report_fix', 'report_block', 'report_unit_mg', 'prep_match', 'material_describe')
     or v_n < 1 or (not p_batch and v_n <> 1) or v_n > v_per_minute
     or exists (select 1 from unnest(p_key_hashes) h where h is null or h !~ '^[0-9a-f]{64}$') then
    raise exception 'AI 호출 기록 시작 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  if p_card_id is not null and not private.can_read_card(p_card_id) then
    raise exception '읽을 수 없는 과제입니다' using errcode = '42501';
  end if;

  -- 같은 사용자의 시작을 줄 세움(세고 나서 넣기 사이 경쟁 막기) — 트랜잭션이 끝나면 풀림
  perform pg_advisory_xact_lock(hashtext('ai_requests'), hashtext(v_uid::text));

  update public.ai_requests
     set status = 'error', error = '중단 — 끝맺지 못한 호출(시간 제한에서 끊김 추정)', finished_at = now()
   where user_id = v_uid and status = 'running' and created_at < now() - v_stale;

  -- 그림 설명은 그것끼리, 나머지 기능은 그림 설명을 빼고 셈
  select count(*) filter (where r.status = 'running' and r.created_at >= now() - v_stale),
         count(*) filter (where r.created_at >= now() - interval '60 seconds')
    into v_running, v_recent
    from public.ai_requests r
   where r.user_id = v_uid
     and r.created_at >= now() - v_stale
     and (case when v_describe then r.feature = 'material_describe' else r.feature is distinct from 'material_describe' end);

  if (p_batch and (v_running > 0 or v_recent + v_n > v_per_minute))
     or (not p_batch and (v_running >= v_running_max or v_recent >= v_per_minute)) then
    return jsonb_build_object('ok', false, 'running', v_running, 'recent', v_recent);
  end if;

  for i in 1 .. v_n loop
    insert into public.ai_requests (user_id, card_id, feature, mode, status, job, finish_key_hash)
    values (v_uid, p_card_id, p_feature, left(p_mode, 60), 'running', case when i = 1 then p_job end, p_key_hashes[i])
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids));
end;
$$;
revoke all on function public.start_ai_request(text, text, text, text, text[], boolean) from public, anon;
grant execute on function public.start_ai_request(text, text, text, text, text[], boolean) to authenticated;
