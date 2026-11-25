-- 제출·승인한 보고서의 추가자료는 누구도 지우지 못하게(2026-11-25 사용자 결정 12).
-- 선례: 카드 전용 자료 잠금 20261104100000(정책에 private 판정 함수를 더함 — 행 트리거를 쓰지 않음).
--
-- 왜: report_materials 지우기와 저장소 report-materials 객체 지우기는 can_edit_report_content(20260925091300)만 보아
--   제출(submitted)·승인(approved) 뒤에도 성과관리팀·관리자는 지울 수 있었습니다(부서는 이미 못 지움).
--   추가자료는 과제별 초안의 숫자 근거라, 제출·승인한 보고서의 근거 파일이 사라질 수 있었습니다.
--
-- 무엇을: private.report_materials_locked(보고서 id) = 그 보고서가 submitted·approved인가. 두 정책이 같은 함수를 씀:
--   report_materials_delete(마지막 정의 20261117140000) · report_materials_objects_delete(마지막 정의 20261118100000)에 「잠기지 않음」을 더함.
--   기존 조건(can_edit_report_content · app_write())은 그대로. 넣기·읽기·읽은 글 고치기 정책은 바꾸지 않음.
--   보고서를 작성 중(drafting)·작성 전(preparing)으로 되돌리면 다시 지움. 보고서 삭제의 연쇄 삭제(report_id on delete cascade)와
--   서비스 키는 RLS 밖이라 막지 않음(카드 자료 잠금과 같음).
--   서버 액션(app/(app)/reports/actions.ts deleteMaterial)도 같은 규칙으로 먼저 거절하고 문구를 보임.
--
-- 운영 반영 순서: db:push 먼저 → 배포(어느 쪽이 먼저여도 깨지지 않음).
--   정책만 먼저면 옛 코드의 지우기는 제출·승인 보고서에서 0행으로 끝나 「지우지 못했습니다(자기 부서 보고서만)」로 보임 — 문구는 어긋나도 자료는 지켜짐
--   (행을 먼저 지우는 순서라 파일만 지워지는 일은 없음).
--
-- 반영 뒤 확인(질의):
--   select policyname, qual from pg_policies where policyname in ('report_materials_delete', 'report_materials_objects_delete');
--
-- 되돌리기(down):
--   alter policy report_materials_delete on public.report_materials
--     using (private.can_edit_report_content(report_id) and private.app_write());
--   drop policy report_materials_objects_delete on storage.objects;
--   create policy report_materials_objects_delete on storage.objects for delete to authenticated
--     using (bucket_id = 'report-materials' and private.can_edit_report_content(private.report_id_from_path(name)) and private.app_write());
--   drop function private.report_materials_locked(bigint);

create function private.report_materials_locked(p_report_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.reports r where r.id = p_report_id and r.status in ('submitted', 'approved'))
$$;
comment on function private.report_materials_locked(bigint) is '제출·승인한 보고서인가 — 그러면 그 보고서 추가자료(행·저장소 객체) 지우기를 누구에게나 거절';
revoke all on function private.report_materials_locked(bigint) from public, anon;
grant execute on function private.report_materials_locked(bigint) to authenticated, service_role;

alter policy report_materials_delete on public.report_materials
  using (private.can_edit_report_content(report_id) and not private.report_materials_locked(report_id) and private.app_write());

drop policy report_materials_objects_delete on storage.objects;
create policy report_materials_objects_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'report-materials'
    and private.can_edit_report_content(private.report_id_from_path(name))
    and not private.report_materials_locked(private.report_id_from_path(name))
    and private.app_write()
  );
