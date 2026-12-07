-- RLS 정책의 행 독립 private 함수 호출을 「질의당 한 번」 꼴로(2026-12-07 속도 1단계 S1 — .team/speed/reports/SRV.md R1·2-1절).
--
-- 왜: 정책의 private.is_staff()·is_admin()·is_member()·my_role()·app_write()는 SECURITY DEFINER라 인라인되지 않아 **행마다** 실행됩니다
--   (안에서 profiles를 또 읽음). 운영 실측(읽기 전용 EXPLAIN ANALYZE): 같은 질의가 서비스 키 대비 부서 담당자 30~270배, 성과관리팀·관리자 20~130배
--   (지식 묶음 4ms → 156~266ms, 작성 방법론 3ms → 422~809ms, 저장소 폴더 목록 10ms → 968~1,585ms — .team/impl/S1/before.json).
--   인자가 행 값에 기대지 않는 호출을 스칼라 부질의 (select private.fn())로 감싸면 플래너가 InitPlan으로 질의당 한 번만 평가합니다
--   (Supabase RLS 성능 권고와 같은 꼴).
--
-- 무엇을: public·storage 스키마 정책 161개 중 126개의 USING·WITH CHECK에서 인자 없는 private 호출 198곳(is_staff 67·is_admin 23·
--   app_write 103·my_role 2·is_member 3)을 (select …)로 감쌈. 각 문장의 식은 모든 마이그레이션을 적용한 최종 정책(pg_get_expr, search_path ''로
--   스키마까지 적음)에서 그 호출만 감싼 것 — 2026-12-07 운영 pg_policy 161개와 글자까지 같음을 확인한 뒤 만듦. 그 밖의 글자는 그대로.
--   행 열을 인자로 받는 호출(can_read_card(card_id)·can_write_card(…)·is_eval_manager(kind) 등)은 그대로 둠(행마다 값이 달라 감쌀 수 없음 — 2단계 몫).
--   ALTER POLICY는 식만 바꾸고 이름·명령·역할·허용/제한은 그대로이며, USING만 적은 문장은 WITH CHECK를(그 반대도) 건드리지 않음.
--
-- 영향: 판정식의 뜻은 같음(행 독립 함수는 행마다 불러도 한 번 불러도 같은 값 — 한 문장 안에서 사용자·요청 머리글이 바뀌지 않음).
--   표·열·권한·rpc·트리거 무변경. 앞으로 새 정책도 이 꼴(lib/db/grants.test.ts 「행 독립 private 호출은 (select …)로 감쌈」이 막음).
--
-- 운영 반영 순서: 코드 배포와 무관 — pnpm db:push만으로 반영(옛·새 코드 모두 같은 결과). 반영 뒤 전후 비교:
--   node --env-file=.env.local .team/impl/S1/measure.mjs .team/impl/S1/after.json   (before.json과 같은 질의·사용자, 읽기 전용 트랜잭션)
--   db:push 직후 e2e:shots로 화면이 열리는지 확인(11-23 교훈).
--
-- 반영 뒤 확인(질의): 감싸지 않은 인자 없는 private 호출이 0건
--   select count(*) from pg_policy p cross join lateral (values (pg_get_expr(p.polqual, p.polrelid)), (pg_get_expr(p.polwithcheck, p.polrelid))) e(x)
--    where regexp_replace(e.x, 'SELECT private\.\w+\(\) AS \w+', '', 'g') ~ 'private\.\w+\(\)';   -- 0 (감싼 것은 「SELECT private.fn() AS fn」으로 되살아남)
--
-- 되돌리기(down): 뜻이 같아 되돌릴 일은 성능 문제뿐. 이 파일의 각 문장에서 「(select private.fn())」를 「private.fn()」로 바꾼 같은 ALTER POLICY를 실행
--   (예: alter policy access_logs_read on public.access_logs using (private.is_admin());).

alter policy access_events_read on public.access_events
  using ((select private.is_staff()));

alter policy access_logs_read on public.access_logs
  using ((select private.is_admin()));

alter policy ai_requests_read on public.ai_requests
  using (((user_id = ( SELECT auth.uid() AS uid)) OR (select private.is_staff())));

alter policy ai_results_delete on public.ai_results
  using (((user_id = ( SELECT auth.uid() AS uid)) AND (select private.app_write())));

alter policy ai_results_insert on public.ai_results
  with check (((user_id = ( SELECT auth.uid() AS uid)) AND ((card_id IS NULL) OR private.can_read_card(card_id)) AND (EXISTS ( SELECT 1
   FROM public.ai_requests r
  WHERE ((r.id = ai_results.request_id) AND (r.user_id = ( SELECT auth.uid() AS uid)) AND (r.job IS NOT NULL) AND (r.feature = ai_results.feature) AND (NOT (r.card_id IS DISTINCT FROM ai_results.card_id))))) AND (select private.app_write())));

alter policy card_assignees_delete on public.card_assignees
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy card_assignees_insert on public.card_assignees
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy card_assignees_read on public.card_assignees
  using (((select private.is_staff()) OR (user_id = ( SELECT auth.uid() AS uid))));

alter policy card_assignees_staff_read on public.card_assignees
  using ((select private.is_staff()));

alter policy card_assignees_update on public.card_assignees
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy card_edits_dept_insert on public.card_edits
  with check ((private.can_write_card(card_id) AND (edited_by = ( SELECT auth.uid() AS uid)) AND (select private.app_write())));

alter policy card_edits_insert on public.card_edits
  with check (((select private.is_staff()) AND (edited_by = ( SELECT auth.uid() AS uid)) AND (select private.app_write())));

alter policy card_edits_update on public.card_edits
  using (((select private.is_staff()) AND (edited_by = ( SELECT auth.uid() AS uid))))
  with check (((select private.is_staff()) AND (edited_by = ( SELECT auth.uid() AS uid)) AND (select private.app_write())));

alter policy card_import_items_delete on public.card_import_items
  using ((private.can_use_import(import_id) AND (select private.app_write())));

alter policy card_import_items_insert on public.card_import_items
  with check ((private.can_use_import(import_id) AND (select private.app_write())));

alter policy card_import_items_update on public.card_import_items
  with check ((private.can_use_import(import_id) AND (select private.app_write())));

alter policy card_imports_delete on public.card_imports
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy card_imports_insert on public.card_imports
  with check (((created_by = ( SELECT auth.uid() AS uid)) AND ((select private.is_staff()) OR ((scope = 'draft'::text) AND private.can_write_card(target_card_id))) AND (select private.app_write())));

alter policy card_imports_read on public.card_imports
  using (((select private.is_staff()) OR (created_by = ( SELECT auth.uid() AS uid))));

alter policy card_imports_update on public.card_imports
  with check ((private.can_use_import(id) AND (select private.app_write())));

alter policy card_knowledge_scope_delete on public.card_knowledge_scope
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy card_knowledge_scope_insert on public.card_knowledge_scope
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy card_knowledge_scope_staff_read on public.card_knowledge_scope
  using ((select private.is_staff()));

alter policy card_knowledge_scope_update on public.card_knowledge_scope
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy card_knowledge_select_delete on public.card_knowledge_select
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy card_knowledge_select_insert on public.card_knowledge_select
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy card_knowledge_select_staff_read on public.card_knowledge_select
  using ((select private.is_staff()));

alter policy card_knowledge_select_update on public.card_knowledge_select
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy card_materials_delete on public.card_materials
  using ((private.can_write_card(card_id) AND (NOT private.card_material_locked(storage_path)) AND (select private.app_write())));

alter policy card_materials_insert on public.card_materials
  with check ((private.can_write_card(card_id) AND (select private.app_write())));

alter policy card_materials_update on public.card_materials
  with check ((private.can_write_card(card_id) AND (NOT private.card_material_locked(storage_path)) AND (select private.app_write())));

alter policy card_report_drafts_delete on public.card_report_drafts
  using ((private.can_write_card(card_id) AND (select private.app_write())));

alter policy card_report_drafts_insert on public.card_report_drafts
  with check ((private.can_write_card(card_id) AND (select private.app_write())));

alter policy card_report_drafts_update on public.card_report_drafts
  with check ((private.can_write_card(card_id) AND (select private.app_write())));

alter policy card_versions_delete on public.card_versions
  using ((((select private.is_staff()) OR (private.can_write_card(card_id) AND (status = 'draft'::text))) AND (select private.app_write())));

alter policy card_versions_insert on public.card_versions
  with check ((private.can_write_card(card_id) AND (select private.app_write())));

alter policy card_versions_update on public.card_versions
  using ((private.can_write_card(card_id) AND ((status <> 'confirmed'::text) OR (select private.is_staff()))))
  with check ((private.can_write_card(card_id) AND (select private.app_write())));

alter policy cards_delete on public.cards
  using (((select private.is_admin()) AND (status = 'retired'::text) AND (select private.app_write())));

alter policy cards_dept_update on public.cards
  with check ((private.can_write_card(id) AND (select private.app_write())));

alter policy cards_insert on public.cards
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy cards_staff_read on public.cards
  using ((select private.is_staff()));

alter policy cards_update on public.cards
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy eval_kind_settings_update on public.eval_kind_settings
  with check ((private.is_eval_manager(kind) AND (select private.app_write())));

alter policy eval_managers_delete on public.eval_managers
  using (((select private.is_admin()) AND (select private.app_write())));

alter policy eval_managers_insert on public.eval_managers
  with check (((select private.is_admin()) AND (select private.app_write())));

alter policy eval_managers_read on public.eval_managers
  using (((select private.is_staff()) OR (user_id = ( SELECT auth.uid() AS uid))));

alter policy eval_materials_delete on public.eval_materials
  using ((private.is_eval_manager(kind) AND (select private.app_write())));

alter policy eval_materials_insert on public.eval_materials
  with check ((private.is_eval_manager(kind) AND (select private.app_write())));

alter policy eval_materials_update on public.eval_materials
  with check ((private.is_eval_manager(kind) AND (NOT private.eval_material_locked(storage_path)) AND (select private.app_write())));

alter policy eval_unit_cards_delete on public.eval_unit_cards
  using ((private.can_write_eval_unit(eval_unit_id) AND (select private.app_write())));

alter policy eval_unit_cards_insert on public.eval_unit_cards
  with check ((private.can_write_eval_unit(eval_unit_id) AND (select private.app_write())));

alter policy eval_unit_cards_update on public.eval_unit_cards
  with check ((private.can_write_eval_unit(eval_unit_id) AND (select private.app_write())));

alter policy eval_unit_drafts_delete on public.eval_unit_drafts
  using ((private.can_write_eval_unit(eval_unit_id) AND (confirmed_at IS NULL) AND (select private.app_write())));

alter policy eval_unit_drafts_insert on public.eval_unit_drafts
  with check ((private.can_write_eval_unit(eval_unit_id) AND (confirmed_at IS NULL) AND (confirmed_by IS NULL) AND (select private.app_write())));

alter policy eval_unit_drafts_update on public.eval_unit_drafts
  with check ((private.can_write_eval_unit(eval_unit_id) AND (confirmed_at IS NULL) AND (confirmed_by IS NULL) AND (select private.app_write())));

alter policy eval_unit_report_parts_delete on public.eval_unit_report_parts
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy eval_unit_report_parts_insert on public.eval_unit_report_parts
  with check ((private.can_write_unit_parts(eval_unit_id) AND (select private.app_write())));

alter policy eval_unit_report_parts_update on public.eval_unit_report_parts
  with check ((private.can_write_unit_parts(eval_unit_id) AND (select private.app_write())));

alter policy eval_unit_settings_update on public.eval_unit_settings
  with check ((private.can_write_eval_unit(eval_unit_id) AND (select private.app_write())));

alter policy eval_units_delete on public.eval_units
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy eval_units_insert on public.eval_units
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy eval_units_read on public.eval_units
  using (((select private.my_role()) IS NOT NULL));

alter policy eval_units_staff_read on public.eval_units
  using ((select private.is_staff()));

alter policy eval_units_update on public.eval_units
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy inspections_ack on public.inspections
  with check (((status = 'acknowledged'::text) AND private.can_write_card(card_id) AND (select private.app_write())));

alter policy inspections_staff_delete on public.inspections
  using (((select private.is_staff()) AND (status = 'draft'::text) AND (select private.app_write())));

alter policy inspections_staff_insert on public.inspections
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy inspections_staff_read on public.inspections
  using ((select private.is_staff()));

alter policy inspections_staff_update on public.inspections
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy knowledge_card_links_delete on public.knowledge_card_links
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy knowledge_card_links_insert on public.knowledge_card_links
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy knowledge_card_links_staff_read on public.knowledge_card_links
  using ((select private.is_staff()));

alter policy knowledge_card_links_update on public.knowledge_card_links
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy knowledge_chunks_admin_read on public.knowledge_chunks
  using ((select private.is_admin()));

alter policy knowledge_chunks_delete on public.knowledge_chunks
  using (((select private.is_admin()) AND (select private.app_write())));

alter policy knowledge_chunks_insert on public.knowledge_chunks
  with check (((select private.is_admin()) AND (select private.app_write())));

alter policy knowledge_chunks_read on public.knowledge_chunks
  using (((select private.is_member()) AND ((unit_type <> 'consult_comment'::text) OR private.can_read_consult((meta -> 'card_ids'::text)))));

alter policy knowledge_chunks_update on public.knowledge_chunks
  using ((select private.is_admin()))
  with check (((select private.is_admin()) AND (select private.app_write())));

alter policy knowledge_documents_admin_read on public.knowledge_documents
  using ((select private.is_admin()));

alter policy knowledge_documents_delete on public.knowledge_documents
  using (((select private.is_admin()) AND (select private.app_write())));

alter policy knowledge_documents_insert on public.knowledge_documents
  with check (((select private.is_admin()) AND (select private.app_write())));

alter policy knowledge_documents_read on public.knowledge_documents
  using ((select private.is_member()));

alter policy knowledge_documents_update on public.knowledge_documents
  using ((select private.is_admin()))
  with check (((select private.is_admin()) AND (select private.app_write())));

alter policy prep_jobs_insert on public.prep_jobs
  with check (((requested_by = ( SELECT auth.uid() AS uid)) AND private.can_enqueue_prep(kind, target) AND (select private.app_write())));

alter policy prep_jobs_read on public.prep_jobs
  using (((select private.is_staff()) OR (requested_by = ( SELECT auth.uid() AS uid))));

alter policy profiles_read on public.profiles
  using (((id = ( SELECT auth.uid() AS uid)) OR (select private.is_staff())));

alter policy profiles_update on public.profiles
  using (((id = ( SELECT auth.uid() AS uid)) OR (select private.is_admin()) OR ((select private.is_staff()) AND (role = 'dept_user'::public.app_role))))
  with check ((((id = ( SELECT auth.uid() AS uid)) OR (select private.is_admin()) OR ((select private.is_staff()) AND (role = 'dept_user'::public.app_role))) AND (select private.app_write())));

alter policy report_comments_delete on public.report_comments
  using ((((author_id = ( SELECT auth.uid() AS uid)) OR (select private.is_staff())) AND (select private.app_write())));

alter policy report_comments_insert on public.report_comments
  with check ((private.can_read_report(report_id) AND (author_id = ( SELECT auth.uid() AS uid)) AND (select private.app_write())));

alter policy report_comments_update on public.report_comments
  with check ((private.can_read_report(report_id) AND (select private.app_write())));

alter policy report_draft_edits_insert on public.report_draft_edits
  with check ((private.can_write_card(card_id) AND (edited_by = auth.uid()) AND (select private.app_write())));

alter policy report_material_cards_delete on public.report_material_cards
  using ((private.can_match_material(material_id, card_id) AND (select private.app_write())));

alter policy report_material_cards_insert on public.report_material_cards
  with check ((private.can_match_material(material_id, card_id) AND (select private.app_write())));

alter policy report_material_cards_update on public.report_material_cards
  with check ((private.can_match_material(material_id, card_id) AND (select private.app_write())));

alter policy report_materials_delete on public.report_materials
  using ((private.can_edit_report_content(report_id) AND (NOT private.report_materials_locked(report_id)) AND (select private.app_write())));

alter policy report_materials_insert on public.report_materials
  with check ((private.can_edit_report_content(report_id) AND (uploaded_by = ( SELECT auth.uid() AS uid)) AND (select private.app_write())));

alter policy report_materials_update on public.report_materials
  with check ((private.can_edit_report_content(report_id) AND (select private.app_write())));

alter policy report_outline_delete on public.report_outline
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy report_outline_insert on public.report_outline
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy report_outline_staff_read on public.report_outline
  using ((select private.is_staff()));

alter policy report_outline_update on public.report_outline
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy reports_delete on public.reports
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy reports_insert on public.reports
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy reports_update on public.reports
  with check ((private.can_write_report(id) AND (select private.app_write())));

alter policy task_map_delete on public.task_map
  using (((select private.is_staff()) AND (select private.app_write())));

alter policy task_map_insert on public.task_map
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy task_map_staff_read on public.task_map
  using ((select private.is_staff()));

alter policy task_map_update on public.task_map
  using ((select private.is_staff()))
  with check (((select private.is_staff()) AND (select private.app_write())));

alter policy teams_admin_read on public.teams
  using ((select private.is_admin()));

alter policy teams_delete on public.teams
  using (((select private.is_admin()) AND (select private.app_write())));

alter policy teams_insert on public.teams
  with check (((select private.is_admin()) AND (select private.app_write())));

alter policy teams_read on public.teams
  using (((select private.my_role()) IS NOT NULL));

alter policy teams_update on public.teams
  using ((select private.is_admin()))
  with check (((select private.is_admin()) AND (select private.app_write())));

alter policy card_imports_objects_delete on storage.objects
  using (((bucket_id = 'card-imports'::text) AND (select private.is_staff()) AND (select private.app_write())));

alter policy card_imports_objects_insert on storage.objects
  with check (((bucket_id = 'card-imports'::text) AND private.can_use_import(private.import_id_from_path(name)) AND (select private.app_write())));

alter policy card_materials_objects_delete on storage.objects
  using (((bucket_id = 'card-materials'::text) AND private.can_write_card(private.card_id_by_uid((storage.foldername(name))[1])) AND (NOT private.card_material_locked(name)) AND (select private.app_write())));

alter policy card_materials_objects_insert on storage.objects
  with check (((bucket_id = 'card-materials'::text) AND private.can_write_card(private.card_id_by_uid((storage.foldername(name))[1])) AND (select private.app_write())));

alter policy card_originals_objects_eval_read on storage.objects
  using (((bucket_id = 'card-originals'::text) AND private.eval_card_original_ok(name) AND (select private.app_write())));

alter policy card_originals_objects_import on storage.objects
  with check (((bucket_id = 'card-originals'::text) AND (storage.filename(name) ~~ 'imp%'::text) AND private.can_write_card(private.card_id_by_uid((storage.foldername(name))[1])) AND (select private.app_write())));

alter policy card_originals_objects_write on storage.objects
  using (((bucket_id = 'card-originals'::text) AND (select private.is_staff()) AND (select private.app_write())))
  with check (((bucket_id = 'card-originals'::text) AND (select private.is_staff()) AND (select private.app_write())));

alter policy eval_materials_objects_delete on storage.objects
  using (((bucket_id = 'eval-materials'::text) AND private.is_eval_manager(private.eval_kind_of_path(name)) AND (NOT private.eval_material_locked(name)) AND (select private.app_write())));

alter policy eval_materials_objects_insert on storage.objects
  with check (((bucket_id = 'eval-materials'::text) AND private.is_eval_manager(private.eval_kind_of_path(name)) AND (select private.app_write())));

alter policy knowledge_objects_read on storage.objects
  using (((bucket_id = 'knowledge'::text) AND (select private.is_member())));

alter policy knowledge_objects_write on storage.objects
  using (((bucket_id = 'knowledge'::text) AND (select private.is_admin()) AND (select private.app_write())))
  with check (((bucket_id = 'knowledge'::text) AND (select private.is_admin()) AND (select private.app_write())));

alter policy report_materials_objects_delete on storage.objects
  using (((bucket_id = 'report-materials'::text) AND private.can_edit_report_content(private.report_id_from_path(name)) AND (NOT private.report_materials_locked(private.report_id_from_path(name))) AND (select private.app_write())));

alter policy report_materials_objects_insert on storage.objects
  with check (((bucket_id = 'report-materials'::text) AND private.can_edit_report_content(private.report_id_from_path(name)) AND (select private.app_write())));
