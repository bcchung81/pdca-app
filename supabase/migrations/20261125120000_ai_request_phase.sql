-- 경평 집필 「1차 초안 저장됨」 단계 표시(2026-11-25 AI 속도 개선 ⑤ — docs/design/report-draft.md 「1차 초안 먼저 보기」).
-- 집필(구성안대로 집필·바로 만들기·자료 반영 고치기)은 1차 초안을 먼저 저장한 뒤 주요사업은 자동 고치기, 경영관리·평가구분 지표는 분량 보강을 더 돌림(1차 저장 뒤 수십 초~15분).
-- 화면이 그동안 1차 초안을 먼저 보이도록 서버가 1차 저장에 성공한 직후 그 작업의 호출 기록 행에 단계 'first_saved'를 남기고, GET /api/ai/requests가 실어 보냄.
-- 화면은 이 신호로만 판단함(저장 시각 비교로 추측하지 않음 — 사람이 직접 고친 저장과 구분이 안 됨).
--
--   · ai_requests.phase: null(단계 없음) 또는 'first_saved'(허용값 check — lib/ai/request-phase.ts AI_PHASES와 같은 목록)
--   · public.mark_ai_request_phase(p_id, p_phase): 앱 서버 표지(private.app_write()) → 로그인 → 사용 중지 아님 → 허용값 →
--     본인 행·작업 행(job 있음)·시작한 지 20분(start_ai_request의 정리 시간) 안·상태 running 또는 ok일 때만 씀.
--     ok도 받는 까닭: 경영관리·평가구분 집필은 1차 AI 호출 직후 토큰을 기록하며 ok로 끝맺고 그 뒤에 1차 저장·보강을 함(작업은 결과 행 ai_results가 생길 때까지 진행 중).
--     표 쓰기 권한·정책은 늘리지 않음(rpc만 — 20261116110000과 같은 뜻). 고쳤으면 true, 해당 행이 없으면 false.
--
-- 운영 반영 순서: 이 마이그레이션(pnpm db:push) → 배포. 새 코드의 GET 라우트가 phase 칸을 읽으므로 칸이 없으면 진행 상태 읽기가 실패함.
-- 옛 코드는 phase 칸·rpc를 모르므로 먼저 적용해도 영향 없음.
--
-- 되돌리기(down):
--   drop function public.mark_ai_request_phase(bigint, text);
--   alter table public.ai_requests drop constraint ai_requests_phase_check;
--   alter table public.ai_requests drop column phase;

alter table public.ai_requests add column phase text;
alter table public.ai_requests add constraint ai_requests_phase_check check (phase is null or phase = 'first_saved');
comment on column public.ai_requests.phase is '작업 단계(서버가 rpc mark_ai_request_phase로만) — first_saved: 경평 집필의 1차 초안을 저장했고 자동 고치기·분량 보강이 남음';

create or replace function public.mark_ai_request_phase(p_id bigint, p_phase text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.app_write() then
    raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501';
  end if;
  if auth.uid() is null then
    raise exception '로그인이 필요합니다' using errcode = '42501';
  end if;
  if private.my_role() is null then
    raise exception '사용 중지된 계정입니다' using errcode = '42501';
  end if;
  if p_phase is null or p_phase <> 'first_saved' then
    raise exception 'AI 작업 단계 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  update public.ai_requests
     set phase = p_phase
   where id = p_id
     and user_id = auth.uid()
     and job is not null
     and status = any (array['running', 'ok'])
     and created_at >= now() - interval '20 minutes';
  return found;
end;
$$;
revoke all on function public.mark_ai_request_phase(bigint, text) from public, anon;
grant execute on function public.mark_ai_request_phase(bigint, text) to authenticated;
comment on function public.mark_ai_request_phase(bigint, text) is 'AI 작업 단계 표시(경평 집필 1차 초안 저장됨): 표지·본인·작업 행·20분 안·running 또는 ok·허용값만. lib/ai/request-phase.ts';
