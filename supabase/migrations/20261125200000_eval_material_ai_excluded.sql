-- 평가구분 자료 파일 「AI에 보내지 않음」(2026-11-25 사용자 결정 13): eval_materials.ai_excluded.
-- 설계 docs/design/evals.md §6. 표·정책·잠금은 20261123140000(바꾸지 않음) — 칸 하나와 check 하나, 열 단위 권한만 더합니다.
--
-- 왜: 「민감」(sensitive)은 표시만이고 AI에 그대로 씁니다(민감으로 표시한 파일이 핵심 근거인 지표가 있어 자동으로 빼지 않음).
--   파일마다 AI 요청에서 빼는 칸이 따로 없어, 목록·내려받기에는 두되 외부 AI로는 보내지 않을 자료를 둘 자리가 없었습니다.
--
-- 무엇을:
--   ai_excluded boolean not null default false — 켠 파일은 앱이 어떤 AI 요청·숫자 근거·인용 대조·다시 세기·재료 크기에도 넣지 않음
--     (app/(app)/evals/prepare-unit.ts prepareUnitDraft · [unit]/load.ts loadUnitBuild, 그림 설명도 만들지 않음 — file-actions.ts)
--   check eval_materials_ai_excluded — AI에 보내지 않는 파일은 숫자 근거가 될 수 없음(AI가 못 읽은 글의 숫자)
--   열 단위 권한 insert·update에 이 칸을 더함(authenticated). 행 판정은 지금 정책 그대로 이 칸에도 걸림 —
--     넣기 is_eval_manager + app_write, 고치기 is_eval_manager + 확정된 지표 초안의 근거가 아님(eval_material_locked) + app_write.
--     그래서 확정한 지표가 근거로 쓴 파일은 확정을 풀기 전에 켜고 끌 수 없음(초안의 숫자 근거가 확정 뒤 바뀌지 않게).
--
-- 영향: 기본값 false — 지금 있는 행은 모두 「AI에 보냄」(동작 그대로).
--
-- 운영 반영 순서: pnpm db:push 먼저 → 배포.
--   db:push만 된 사이 옛 코드는 이 칸을 읽지도 쓰지도 않아(열을 이름으로 고름, 넣기는 기본값) 그대로 동작합니다.
--   배포가 먼저면 새 코드가 없는 칸을 골라 읽어 자료 목록이 비고 지표 초안 요청이 「고른 자료 중 찾을 수 없는 것」으로 막힙니다 — 순서를 지킵니다.
--   반영 뒤 확인: 평가담당 계정으로 지표 자료 목록이 그대로 보이는지, 파일 하나를 「AI에 보내지 않음」으로 켰다가 끌 수 있는지.
--
-- 반영 뒤 확인(질의):
--   select count(*) filter (where ai_excluded) as excluded, count(*) as total from public.eval_materials;   -- 0, 지금 건수
--   select privilege_type from information_schema.column_privileges where grantee = 'authenticated' and table_name = 'eval_materials' and column_name = 'ai_excluded' order by 1;   -- INSERT, SELECT, UPDATE
--
-- 되돌리기(down — 앱을 먼저 이전 판으로 배포한 뒤):
--   alter table public.eval_materials drop column ai_excluded;   -- check·열 권한이 함께 지워짐

alter table public.eval_materials
  add column ai_excluded boolean not null default false,
  add constraint eval_materials_ai_excluded check (not (ai_excluded and is_evidence));
comment on column public.eval_materials.ai_excluded is '「AI에 보내지 않음」 — 켠 파일은 AI 요청·숫자 근거·인용 대조·다시 세기에 넣지 않음(목록·내려받기에는 남음). 숫자 근거(is_evidence)와 함께 켤 수 없음';

grant insert (ai_excluded), update (ai_excluded) on public.eval_materials to authenticated;
