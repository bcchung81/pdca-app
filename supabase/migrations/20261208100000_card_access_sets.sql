-- 부서 담당자 카드 판정을 「행마다 함수」에서 「질의당 한 번 집합」으로(2026-12-08 속도 2단계 P1 — .team/speed/reports/SRV.md R2·R10·2-1절).
--
-- 왜: 정책의 private.can_read_card(card_id)·can_write_card(…)·can_read_consult(meta -> 'card_ids')·저장소 경로 판정은 행 열을 인자로 받는
--   SECURITY DEFINER 함수라 인라인되지도 InitPlan이 되지도 않고 **행마다** 실행됩니다(안에서 profiles·card_assignees·cards를 또 읽음).
--   1단계(20261207130000) 뒤 운영 실측(읽기 전용): 부서 담당자 카드 질의 43ms·컨설팅 조각 99ms·작성 방법론 100ms, 저장소 폴더 목록(card-originals 24개)
--   성과관리팀 608ms·부서 담당자 1,431ms — 버킷 전체 2천여 행에 경로 판정이 돎(.team/impl/reports/S1.md). 기준값 .team/impl2/P1/before.json.
--
-- 무엇을:
--   ① private.my_card_ids()·my_card_uids(): 지금 사용자가 부서 담당자일 때 can_read_card/can_write_card가 참이 되는 카드(지정됨·활성·카드 팀 = 내 팀)의
--      id·uid 배열. 성과관리팀·관리자·팀 없음·사용 중지·비로그인은 빈 배열(그들의 판정은 아래 is_staff 지름길이 맡음). 본문 조건은 can_read_card의
--      exists 부분과 글자까지 같은 조건(두 함수 본문은 같음 — 20261001100000).
--   ② 정책 36개(카드 판정 호출 41곳): can_read_card(X)·can_write_card(X) → ((select private.is_staff()) OR (X = ANY ((select private.my_card_ids())::text[]))),
--      저장소 경로 판정 can_…_card(card_id_by_uid((storage.foldername(name))[1])) → 같은 꼴에 my_card_uids()(uid는 cards.uid 유일 — 없는 uid는 옛 식도 거짓),
--      can_read_consult(meta -> 'card_ids') → 그 함수 본문을 펼친 식(배열 원소 중 하나가 내 카드 — 배열이 아니면 빈 배열),
--      평가담당 원장 그림 읽기(card_originals_objects_eval_read)는 eval_card_original_ok(name) 앞에 그 함수 안의 평가담당 조건을 (select …)로 한 번 더 둠
--      (평가담당이 아니면 함수가 늘 거짓 — 이제 행마다 부르지 않음). 각 문장의 식은 최종 정책(pg_get_expr, search_path '')에서 그 호출만 바꾼 것.
--   옛 함수(can_read_card·can_write_card·can_read_consult·card_id_by_uid)는 rpc·트리거·다른 판정 함수가 쓰므로 그대로 둠.
--
-- 영향: 판정 결과는 같음 — 한 문장 안에서 사용자·담당 지정·카드 행이 바뀌지 않으므로(STABLE 함수와 InitPlan은 같은 스냅숏) 행마다 물으나 한 번 모아 비교하나 같음.
--   옛 판정 = 새 판정을 PGlite(모든 카드 × 역할·사용 중지·보관·담당 해제 사례, lib/db/migrations.test.ts)와 운영(활성 부서 담당자 전원·성과관리팀·관리자,
--   읽기 전용 — .team/impl2/P1/equiv.json)에서 행 id 집합으로 대조함. 새 식은 판정 대상 열이 null이면 null(옛 식은 거짓)이지만 모든 자리가
--   정책 맨 위 AND·OR 안이라(NOT 아래 없음) 둘 다 거절로 같음. 표·열·권한·rpc·트리거 무변경.
--
-- 운영 반영 순서: 코드 배포와 무관 — pnpm db:push만으로 반영(옛·새 코드 모두 같은 결과). 반영 직후 pnpm e2e:shots(11-23 교훈)와 전후 측정:
--   node --env-file=.env.local .team/impl2/P1/measure.mjs .team/impl2/P1/after.json
--
-- 반영 뒤 확인(질의): 정책에 행마다 부르는 카드 판정이 0건, 새 함수 2개
--   select count(*) from pg_policy p cross join lateral (values (pg_get_expr(p.polqual, p.polrelid)), (pg_get_expr(p.polwithcheck, p.polrelid))) e(x)
--    where e.x ~ 'private\.(can_read_card|can_write_card|can_read_consult|card_id_by_uid)\(';   -- 0
--   select proname from pg_proc where pronamespace = 'private'::regnamespace and proname in ('my_card_ids', 'my_card_uids');   -- 2행
--
-- 되돌리기(down): 각 문장에서 바꾼 식을 옛 호출로 되돌린 같은 ALTER POLICY(예: alter policy cards_read on public.cards using (private.can_read_card(id));,
--   knowledge_chunks_read는 (( SELECT private.is_member() AS is_member) AND ((unit_type <> 'consult_comment'::text) OR private.can_read_consult((meta -> 'card_ids'::text))))),
--   그다음 drop function private.my_card_ids(); drop function private.my_card_uids();

create or replace function private.my_card_ids()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(a.card_id), '{}')
  from public.card_assignees a
  join public.cards c on c.id = a.card_id
  where (select private.my_role()) = 'dept_user'
    and a.user_id = (select auth.uid())
    and c.status = 'active'
    and c.team_id = (select private.my_team())
$$;
comment on function private.my_card_ids() is '부서 담당자가 읽고 쓰는 카드 id(지정됨·활성·내 팀) — can_read_card·can_write_card의 담당자 부분을 집합으로. 성과관리팀·관리자는 빈 배열(정책의 is_staff가 맡음)';
grant execute on function private.my_card_ids() to authenticated, service_role;

create or replace function private.my_card_uids()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(c.uid::text), '{}')
  from public.card_assignees a
  join public.cards c on c.id = a.card_id
  where (select private.my_role()) = 'dept_user'
    and a.user_id = (select auth.uid())
    and c.status = 'active'
    and c.team_id = (select private.my_team())
$$;
comment on function private.my_card_uids() is 'my_card_ids()와 같은 카드의 uid(저장소 경로 첫 폴더와 비교) — 성과관리팀·관리자는 빈 배열';
grant execute on function private.my_card_uids() to authenticated, service_role;

alter policy ai_results_insert on public.ai_results
  with check (((user_id = ( SELECT auth.uid() AS uid)) AND ((card_id IS NULL) OR ((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])))) AND (EXISTS ( SELECT 1
   FROM public.ai_requests r
  WHERE ((r.id = ai_results.request_id) AND (r.user_id = ( SELECT auth.uid() AS uid)) AND (r.job IS NOT NULL) AND (r.feature = ai_results.feature) AND (NOT (r.card_id IS DISTINCT FROM ai_results.card_id))))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_edits_dept_insert on public.card_edits
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (edited_by = ( SELECT auth.uid() AS uid)) AND ( SELECT private.app_write() AS app_write)));

alter policy card_edits_read on public.card_edits
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_imports_insert on public.card_imports
  with check (((created_by = ( SELECT auth.uid() AS uid)) AND (( SELECT private.is_staff() AS is_staff) OR ((scope = 'draft'::text) AND ((select private.is_staff()) OR (target_card_id = ANY ((select private.my_card_ids())::text[]))))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_knowledge_scope_read on public.card_knowledge_scope
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_knowledge_select_read on public.card_knowledge_select
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_materials_delete on public.card_materials
  using ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (NOT private.card_material_locked(storage_path)) AND ( SELECT private.app_write() AS app_write)));

alter policy card_materials_insert on public.card_materials
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_materials_read on public.card_materials
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_materials_update on public.card_materials
  using ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (NOT private.card_material_locked(storage_path))))
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (NOT private.card_material_locked(storage_path)) AND ( SELECT private.app_write() AS app_write)));

alter policy card_report_draft_versions_read on public.card_report_draft_versions
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_report_drafts_delete on public.card_report_drafts
  using ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_report_drafts_insert on public.card_report_drafts
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_report_drafts_read on public.card_report_drafts
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_report_drafts_update on public.card_report_drafts
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))))
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_version_edits_read on public.card_version_edits
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_versions_delete on public.card_versions
  using (((( SELECT private.is_staff() AS is_staff) OR (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (status = 'draft'::text))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_versions_insert on public.card_versions
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_versions_read on public.card_versions
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_versions_update on public.card_versions
  using ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ((status <> 'confirmed'::text) OR ( SELECT private.is_staff() AS is_staff))))
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy cards_dept_update on public.cards
  using (((select private.is_staff()) OR (id = ANY ((select private.my_card_ids())::text[]))))
  with check ((((select private.is_staff()) OR (id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy cards_read on public.cards
  using (((select private.is_staff()) OR (id = ANY ((select private.my_card_ids())::text[]))));

alter policy inspections_ack on public.inspections
  using (((status = 'sent'::text) AND ((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])))))
  with check (((status = 'acknowledged'::text) AND ((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy inspections_read on public.inspections
  using (((status <> 'draft'::text) AND ((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[])))));

alter policy knowledge_card_links_read on public.knowledge_card_links
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy knowledge_chunks_read on public.knowledge_chunks
  using ((( SELECT private.is_member() AS is_member) AND ((unit_type <> 'consult_comment'::text) OR ((select private.is_staff()) OR (EXISTS ( SELECT 1 FROM jsonb_array_elements_text(CASE WHEN (jsonb_typeof((meta -> 'card_ids'::text)) = 'array'::text) THEN (meta -> 'card_ids'::text) ELSE '[]'::jsonb END) t(card_id) WHERE (t.card_id = ANY ((select private.my_card_ids())::text[]))))))));

alter policy report_draft_edits_insert on public.report_draft_edits
  with check ((((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))) AND (edited_by = auth.uid()) AND ( SELECT private.app_write() AS app_write)));

alter policy report_draft_edits_read on public.report_draft_edits
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy report_outline_read on public.report_outline
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy task_map_read on public.task_map
  using (((select private.is_staff()) OR (card_id = ANY ((select private.my_card_ids())::text[]))));

alter policy card_materials_objects_delete on storage.objects
  using (((bucket_id = 'card-materials'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[]))) AND (NOT private.card_material_locked(name)) AND ( SELECT private.app_write() AS app_write)));

alter policy card_materials_objects_insert on storage.objects
  with check (((bucket_id = 'card-materials'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_materials_objects_read on storage.objects
  using (((bucket_id = 'card-materials'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[])))));

alter policy card_originals_objects_eval_read on storage.objects
  using (((bucket_id = 'card-originals'::text) AND ((select private.is_eval_manager('기관장평가'::text)) OR (select private.is_eval_manager('동반성장'::text))) AND private.eval_card_original_ok(name) AND ( SELECT private.app_write() AS app_write)));

alter policy card_originals_objects_import on storage.objects
  with check (((bucket_id = 'card-originals'::text) AND (storage.filename(name) ~~ 'imp%'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[]))) AND ( SELECT private.app_write() AS app_write)));

alter policy card_originals_objects_read on storage.objects
  using (((bucket_id = 'card-originals'::text) AND ((select private.is_staff()) OR ((storage.foldername(name))[1] = ANY ((select private.my_card_uids())::text[])))));

