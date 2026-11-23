-- 평가구분 설정 3표(2026-11-23 — 동반성장 비계량 보고서 초안 M2): 평가구분 공통 설정 · 지표 설정 · 지표 ↔ 과제 매칭.
-- 계획: docs/plan/동반성장-비계량-구현계획-2026-11-23.md §3.2·§5, 설계: 핸드오프 §4.2, docs/design/evals.md. 판정 함수는 M1(20261123100000).
--
-- 무엇을:
--   eval_kind_settings  (평가구분 × 연도) 공통 지침 guide · 판형 page_format(docs/design/evals.md §4) · meta(실적 기간·기준일·제출 기한·
--                        평가 주관·기준 문서·보고서 단위·쪽수 규정·본문 밖 장 표·공통 평가의견 — 원문 글과 파생 값)
--   eval_unit_settings  (지표 × 연도) 쪽수 pages · 칸 나눔 parts · 평가내용 목록 evals · 지표 지침 guide · 평가내용별 사람 메모 item_notes
--                        (번호 → 사업명·메모) · 전년 지적 findings · meta(공식 번호·평가방법·배점·지표정의 등 + itemMode·planSubject) · sort · active
--   eval_unit_cards     (지표 × 연도 × 과제 × 평가내용 번호) 매칭 — eval_no 0 = 지표 전체, status auto·confirmed·rejected, method rule·human
--   지표 FK는 모두 restrict(지표는 지우지 않고 active로 끔). 과제 FK는 cascade(관리자의 보관 카드 영구 삭제가 예전처럼 됨).
--
-- 권한(RLS + 열 단위 권한):
--   읽기   eval_kind_settings = can_read_eval(kind), 지표 두 표 = can_read_eval_unit(eval_unit_id) — 성과관리팀·관리자·그 평가구분 평가담당
--   쓰기   eval_kind_settings 고치기 = is_eval_manager(kind), eval_unit_settings 고치기·eval_unit_cards 넣기·고치기·지우기 = can_write_eval_unit(eval_unit_id)
--          모두 맨 위 AND에 private.app_write()(넣기·고치기는 WITH CHECK, 지우기는 USING). FOR ALL 없음. 성과관리팀은 보기만
--   열     로그인 사용자는 eval_unit_settings의 pages·guide·item_notes·updated_by·updated_at, eval_kind_settings의 guide·updated_by·updated_at만 고침.
--          두 설정 표의 넣기·지우기와 나머지 칸(evals·parts·findings·meta·page_format·sort·active)은 적재 스크립트(서비스 키)만.
--          eval_unit_cards는 평가담당이 행 전체를 넣고·고치고·지움(자기 평가구분)
--   updated_at은 고칠 때마다 트리거가 now()로(private.touch_updated_at — 기존 함수 재사용, 바꾸지 않음)
--
-- 크기 check(20261117160000과 같은 이름 규칙 <표>_<열>_size·_shape, 「작은 것」 1 MiB — 지표 하나의 설정은 수 KB):
--   eval_kind_settings  page_format·meta object 1 MiB · guide 글 1 MiB(octet_length)
--   eval_unit_settings  parts array 1 MiB(null 허용) · evals·findings array 1 MiB · item_notes·meta object 1 MiB · guide 글 1 MiB
--   pages는 0 초과 30 이하 0.5쪽 단위(report_outline.pages와 같은 꼴 — numeric(3,1)), 비어 있어도 됨
--   넣지 않은 열(판단): eval_unit_cards.basis(규칙 매칭이 만든 짧은 근거 글 — 위험 작음)
--
-- 영향(기존 사용 흐름 무변경): 새 표 3개뿐이고 기존 표·정책·함수·트리거는 건드리지 않습니다. 시퀀스 없음.
--
-- 운영 반영 순서: pnpm db:push(M1~M5 한 번에, D15) → 배포. 배포가 먼저여도 보이는 평가구분 질의(lib/tracks/current.ts visibleEvalKinds)가
--   표 없음 오류를 빈 집합으로 받아 머리띠·메뉴가 예전과 같습니다. db:push 뒤에도 pnpm evals:load --write 전에는 행이 없어 새 보기가 안 보입니다.
--
-- 반영 뒤 확인:
--   select tablename, policyname, cmd, qual, with_check from pg_policies where tablename like 'eval\_%settings' or tablename = 'eval_unit_cards' order by 1, 2;
--   select table_name, privilege_type, column_name from information_schema.column_privileges
--    where grantee = 'authenticated' and table_name in ('eval_kind_settings', 'eval_unit_settings') and privilege_type <> 'SELECT' order by 1, 3;
--   select count(*) from public.eval_unit_settings;   -- evals:load --write 전에는 0
--
-- 되돌리기(down — M1보다 먼저):
--   drop table public.eval_unit_cards;
--   drop table public.eval_unit_settings;
--   drop table public.eval_kind_settings;

-- ── 평가구분 공통 설정 ───────────────────────────────────────────────────────────────────────
create table public.eval_kind_settings (
  kind text not null check (kind in ('기관장평가', '동반성장')),
  year integer not null check (year between 2020 and 2100),
  guide text,
  page_format jsonb not null default '{}'::jsonb,
  meta jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (kind, year),
  constraint eval_kind_settings_guide_size check (octet_length(guide) <= 1048576),
  constraint eval_kind_settings_page_format_size check (octet_length(page_format::text) <= 1048576),
  constraint eval_kind_settings_page_format_shape check (jsonb_typeof(page_format) = 'object'),
  constraint eval_kind_settings_meta_size check (octet_length(meta::text) <= 1048576),
  constraint eval_kind_settings_meta_shape check (jsonb_typeof(meta) = 'object')
);
comment on table public.eval_kind_settings is '평가구분(기관장평가·동반성장) × 연도 공통 설정. 행·page_format·meta는 적재 스크립트만, 평가담당은 공통 지침(guide)만 고침';
comment on column public.eval_kind_settings.page_format is '판형·분량(docs/design/evals.md §4 — paper·margins·body·refPt·volumeScale·source·asOf, 모두 선택). 비면 예전 출력 그대로';
create trigger eval_kind_settings_touch before update on public.eval_kind_settings
  for each row execute function private.touch_updated_at();

-- ── 지표 설정 ─────────────────────────────────────────────────────────────────────────────
create table public.eval_unit_settings (
  eval_unit_id text not null references public.eval_units (id) on delete restrict,
  year integer not null check (year between 2020 and 2100),
  pages numeric(3, 1) check (pages > 0 and pages <= 30 and pages * 2 = floor(pages * 2)),
  parts jsonb,
  evals jsonb not null default '[]'::jsonb,
  guide text,
  item_notes jsonb not null default '{}'::jsonb,
  findings jsonb not null default '[]'::jsonb,
  meta jsonb not null default '{}'::jsonb,
  sort integer not null default 0,
  active boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (eval_unit_id, year),
  constraint eval_unit_settings_guide_size check (octet_length(guide) <= 1048576),
  constraint eval_unit_settings_parts_size check (octet_length(parts::text) <= 1048576),
  constraint eval_unit_settings_parts_shape check (jsonb_typeof(parts) = 'array'),
  constraint eval_unit_settings_evals_size check (octet_length(evals::text) <= 1048576),
  constraint eval_unit_settings_evals_shape check (jsonb_typeof(evals) = 'array'),
  constraint eval_unit_settings_item_notes_size check (octet_length(item_notes::text) <= 1048576),
  constraint eval_unit_settings_item_notes_shape check (jsonb_typeof(item_notes) = 'object'),
  constraint eval_unit_settings_findings_size check (octet_length(findings::text) <= 1048576),
  constraint eval_unit_settings_findings_shape check (jsonb_typeof(findings) = 'array'),
  constraint eval_unit_settings_meta_size check (octet_length(meta::text) <= 1048576),
  constraint eval_unit_settings_meta_shape check (jsonb_typeof(meta) = 'object')
);
comment on table public.eval_unit_settings is '평가구분 지표 × 연도 설정. 행과 evals·parts·findings·meta·sort·active는 적재 스크립트만, 평가담당은 pages·guide·item_notes만 고침. 그 해 active 행이 있는 평가구분만 머리띠에 보임';
comment on column public.eval_unit_settings.item_notes is '평가내용 번호 → 사람이 적는 사업명·메모(예: {"2": {"title": "…"}}). 3번 창의·선도처럼 평가내용 하나가 사업 한 건인 지표의 슬롯';
create trigger eval_unit_settings_touch before update on public.eval_unit_settings
  for each row execute function private.touch_updated_at();

-- ── 지표 ↔ 과제 매칭 ─────────────────────────────────────────────────────────────────────
create table public.eval_unit_cards (
  eval_unit_id text not null references public.eval_units (id) on delete restrict,
  year integer not null check (year between 2020 and 2100),
  card_id text not null references public.cards (id) on delete cascade,
  eval_no integer not null default 0 check (eval_no >= 0),
  status text not null default 'auto' check (status in ('auto', 'confirmed', 'rejected')),
  method text not null default 'rule' check (method in ('rule', 'human')),
  basis text,
  rank integer check (rank >= 1),
  confirmed_by uuid references auth.users (id) on delete set null,
  confirmed_at timestamptz,
  primary key (eval_unit_id, year, card_id, eval_no)
);
comment on table public.eval_unit_cards is '평가구분 지표 ↔ 과제 매칭(eval_no 0 = 지표 전체, n = 평가내용 슬롯). 확정(confirmed) 과제의 원장 JSON만 재료로 씀(카드 전용 자료·경평 초안은 안 씀 — 금기 4)';
create index eval_unit_cards_card_idx on public.eval_unit_cards (card_id);

-- ── 권한·RLS ─────────────────────────────────────────────────────────────────────────────
alter table public.eval_kind_settings enable row level security;
alter table public.eval_unit_settings enable row level security;
alter table public.eval_unit_cards enable row level security;

create policy eval_kind_settings_read on public.eval_kind_settings for select to authenticated
  using (private.can_read_eval(kind));
create policy eval_kind_settings_update on public.eval_kind_settings for update to authenticated
  using (private.is_eval_manager(kind)) with check (private.is_eval_manager(kind) and private.app_write());

create policy eval_unit_settings_read on public.eval_unit_settings for select to authenticated
  using (private.can_read_eval_unit(eval_unit_id));
create policy eval_unit_settings_update on public.eval_unit_settings for update to authenticated
  using (private.can_write_eval_unit(eval_unit_id)) with check (private.can_write_eval_unit(eval_unit_id) and private.app_write());

create policy eval_unit_cards_read on public.eval_unit_cards for select to authenticated
  using (private.can_read_eval_unit(eval_unit_id));
create policy eval_unit_cards_insert on public.eval_unit_cards for insert to authenticated
  with check (private.can_write_eval_unit(eval_unit_id) and private.app_write());
create policy eval_unit_cards_update on public.eval_unit_cards for update to authenticated
  using (private.can_write_eval_unit(eval_unit_id)) with check (private.can_write_eval_unit(eval_unit_id) and private.app_write());
create policy eval_unit_cards_delete on public.eval_unit_cards for delete to authenticated
  using (private.can_write_eval_unit(eval_unit_id) and private.app_write());

revoke all on public.eval_kind_settings, public.eval_unit_settings, public.eval_unit_cards from public, anon, authenticated;
grant select on public.eval_kind_settings, public.eval_unit_settings to authenticated;
grant update (guide, updated_by, updated_at) on public.eval_kind_settings to authenticated;
grant update (pages, guide, item_notes, updated_by, updated_at) on public.eval_unit_settings to authenticated;
grant select, insert, update, delete on public.eval_unit_cards to authenticated;
grant all on public.eval_kind_settings, public.eval_unit_settings, public.eval_unit_cards to service_role;
