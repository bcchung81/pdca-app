-- AI 작업 단계 「답을 쓰는 중」(writing) 추가(2026-12-08 속도 2단계 A3 — .team/speed/reports/AI.md, docs/design/ai-assist.md).
-- API 경로는 첫 글이 나오기 전 생각 시간이 길어(작성지원 78초·구성안 87초 — 1차 호출의 76~80%) 그동안 진행 줄에 변화가 없었음.
-- 서버가 구조화 출력 스트림에서 첫 글 블록이 시작되는 순간(lib/ai/stream-timing.ts의 text와 같은 순간)을 보면 그 작업 행에 'writing'을 남기고,
-- 화면은 진행 줄 제목만 바꿈(지어내지 않음 — 서버가 실제로 본 순간). CLI 경로는 신호가 없어 예전 그대로.
--
--   · ai_requests_phase_check: null · 'first_saved' · 'writing'(lib/ai/request-phase.ts AI_PHASES와 같은 목록)
--   · public.mark_ai_request_phase: 허용값에 'writing'을 더하고, writing은 단계가 비어 있을 때만 씀(먼저 남은 first_saved를 덮지 않음 —
--     경평 집필은 1차 저장 뒤 화면이 그 신호로 1차 초안을 그리고 직접 고치기를 막음). 나머지 판정(표지·로그인·사용 중지·본인·작업 행·20분·running 또는 ok)은 20261125120000 그대로.
--
-- 운영 반영 순서: 이 마이그레이션(pnpm db:push) → 배포. 새 코드가 'writing'을 보내면 옛 함수는 22023으로 거절하지만 표시 실패는 AI 요청을 막지 않음(기록만).
-- 옛 코드는 'writing'을 보내지 않으므로 먼저 적용해도 영향 없음.
--
-- 되돌리기(down):
--   update public.ai_requests set phase = null where phase = 'writing';
--   alter table public.ai_requests drop constraint ai_requests_phase_check;
--   alter table public.ai_requests add constraint ai_requests_phase_check check (phase is null or phase = 'first_saved');
--   20261125120000의 mark_ai_request_phase 본문을 다시 적용

alter table public.ai_requests drop constraint ai_requests_phase_check;
alter table public.ai_requests add constraint ai_requests_phase_check check (phase is null or phase in ('first_saved', 'writing'));
comment on column public.ai_requests.phase is '작업 단계(서버가 rpc mark_ai_request_phase로만) — writing: API 스트림이 답을 쓰기 시작함, first_saved: 경평 집필의 1차 초안을 저장했고 자동 고치기·분량 보강이 남음';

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
  if p_phase is null or p_phase not in ('first_saved', 'writing') then
    raise exception 'AI 작업 단계 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  update public.ai_requests
     set phase = p_phase
   where id = p_id
     and user_id = auth.uid()
     and job is not null
     and status = any (array['running', 'ok'])
     and created_at >= now() - interval '20 minutes'
     and (p_phase = 'first_saved' or phase is null);
  return found;
end;
$$;
revoke all on function public.mark_ai_request_phase(bigint, text) from public, anon;
grant execute on function public.mark_ai_request_phase(bigint, text) to authenticated;
comment on function public.mark_ai_request_phase(bigint, text) is 'AI 작업 단계 표시(writing: 답 쓰기 시작 — 단계가 비어 있을 때만, first_saved: 경평 집필 1차 초안 저장됨): 표지·본인·작업 행·20분 안·running 또는 ok·허용값만. lib/ai/request-phase.ts';
