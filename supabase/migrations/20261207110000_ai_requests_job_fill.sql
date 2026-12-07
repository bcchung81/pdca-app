-- 경평 초안 「분량 보강 다시」를 백그라운드 작업으로(2026-12-07 — lib/ai/jobs.ts JOB_KINDS.fill, app/(app)/reports/cards/actions.ts fillReportDraftAgain).
-- 무엇: ai_requests.job 허용값에 'fill'을 더함(feature는 보강 블록 호출 기록과 같은 'report_block' — start_ai_request의 기능 목록에 이미 있음, mode는 'fill+again').
-- 영향: 저장된 경영관리 카드·평가구분 지표 초안에 분량 채움 보강을 한 번 더 돌리는 작업 행이 job = 'fill'로 들어감. 다른 작업·기존 행은 그대로(허용값만 늘림).
--
-- 운영 반영 순서: db:push를 배포보다 먼저. 새 코드는 job = 'fill'로 running 행을 넣으므로 이 제약이 없으면 「분량 보강 다시」 시작이
--   「AI 호출 기록을 남기지 못해 요청을 멈췄습니다」로 실패함. 옛 코드는 'fill'을 쓰지 않아 db:push만 먼저 돼도 깨지지 않음.
--
-- 확인(db:push 뒤): select pg_get_constraintdef(oid) from pg_constraint where conname = 'ai_requests_job_check'; — 목록 끝에 'fill'
--
-- 되돌리기(down):
--   update public.ai_requests set job = null where job = 'fill';
--   alter table public.ai_requests drop constraint ai_requests_job_check;
--   alter table public.ai_requests add constraint ai_requests_job_check check (job is null or job in ('outline', 'alts', 'part', 'plan', 'revise', 'draft', 'assist', 'chat', 'comment', 'inspect'));

alter table public.ai_requests drop constraint ai_requests_job_check;
alter table public.ai_requests add constraint ai_requests_job_check
  check (job is null or job in ('outline', 'alts', 'part', 'plan', 'revise', 'draft', 'assist', 'chat', 'comment', 'inspect', 'fill'));
