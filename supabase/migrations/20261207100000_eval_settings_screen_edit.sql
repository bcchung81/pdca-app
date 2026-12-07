-- 평가구분 설정 화면 편집 넓히기(2026-12-07 — 평가담당이 열리기 전에 화면에서 고치게, 사용자 결정): 지표 평가내용 목록(evals — 평가내용별 대주제·착안사항·쪽)과
-- 평가구분 판형(page_format)·공통 원문 칸(meta — 실적 기간·초안 기한·제출 기한·전체 쪽수 상한·쪽수 규정·글자 등)을 화면에서 고침. 설계 docs/design/evals.md §3·§5.
--
-- 무엇을: 열 권한만 넓힘. 정책·check·함수·트리거는 그대로 —
--   eval_unit_settings  update(evals) 더함(지금 pages·guide·item_notes·updated_by·updated_at)
--   eval_kind_settings  update(page_format, meta) 더함(지금 guide·updated_by·updated_at)
--   행을 거르는 정책은 20261123110000 그대로: eval_unit_settings_update = can_write_eval_unit(지표)·eval_kind_settings_update = is_eval_manager(평가구분),
--   둘 다 with check에 private.app_write() — 그 평가구분 평가담당·관리자만 1행, 성과관리팀·다른 평가구분 평가담당은 0행, 앱 서버 표지 없는 직접 호출은 거절.
--   shape·size check(evals 배열·page_format·meta 객체, 1 MiB)도 이 칸에 그대로 걸림.
--   칸 안에서 무엇을 바꾸는지는 서버 액션이 정함(app/(app)/evals/settings/actions.ts — lib/evals/settings.ts mergeEvalItems·checkPageFormatForm·mergeKindMeta):
--   평가내용 번호·제목·개수·나머지 칸은 그대로(편람 고정), meta는 원문 칸(KIND_FIELDS)만 바꾸고 findings·extraChapters 등은 그대로.
--   다시 적재해도 화면 값은 --force 없이는 덮지 않음(lib/evals/load.ts planLoad — DB 값이 파일과 다르면 「화면 수정이라 건너뜀」).
--
-- 영향(기존 사용 흐름 무변경): 권한을 더하기만 함. 지표 meta·parts·findings·sort·active, 행 넣기·지우기는 지금처럼 적재 스크립트(서비스 키)만.
--
-- 운영 반영 순서: pnpm db:push → 배포. 배포가 먼저면 새 양식의 저장(지표 설정 창의 평가내용 칸이 든 저장·판형·원문 칸 저장)이 열 권한 거절로
--   「저장하지 못했습니다」가 됨(읽기·지침 저장은 그대로). db:push만 먼저여도 예전 앱은 이 칸을 안 쓰므로 영향 없음.
--
-- 반영 뒤 확인:
--   select table_name, privilege_type, column_name from information_schema.column_privileges
--    where grantee = 'authenticated' and table_name in ('eval_kind_settings', 'eval_unit_settings') and privilege_type <> 'SELECT' order by 1, 3;
--   -- eval_kind_settings: guide·meta·page_format·updated_at·updated_by / eval_unit_settings: evals·guide·item_notes·pages·updated_at·updated_by
--
-- 되돌리기(down):
--   revoke update (evals) on public.eval_unit_settings from authenticated;
--   revoke update (page_format, meta) on public.eval_kind_settings from authenticated;
--   (설명은 20261123110000의 comment 문구로 되돌림)

grant update (evals) on public.eval_unit_settings to authenticated;
grant update (page_format, meta) on public.eval_kind_settings to authenticated;

comment on table public.eval_kind_settings is '평가구분(기관장평가·동반성장) × 연도 공통 설정. 행은 적재 스크립트만, 평가담당은 공통 지침(guide)·판형(page_format)·원문 칸(meta 중 실적 기간·기한 등 — 서버 액션이 그 칸만 바꿈)을 고침';
comment on table public.eval_unit_settings is '평가구분 지표 × 연도 설정. 행과 parts·findings·meta·sort·active는 적재 스크립트만, 평가담당은 pages·guide·item_notes와 evals(평가내용별 대주제·착안사항·쪽만 — 서버 액션이 그 칸만 바꿈)를 고침. 그 해 active 행이 있는 평가구분만 머리띠에 보임';
