-- 카드 작성본 판 기록(card_version_edits, 2026-11-27): 월별 작성본(card_versions)의 내용(data)이 바뀔 때마다 「언제·누가·무슨 일(요약)·전후 내용」을 DB가 남깁니다.
--
-- 왜: 부서 담당자는 원장이 아니라 작성본을 고치는데, 작성본은 저장마다 data를 그 자리에서 덮어써(rev만 +1) 고치기 전 내용이 어디에도 남지 않았습니다.
--   수정 이력(card_edits)은 원장 변경·현행화·작성본 확정만 남깁니다. 2026-11-26 부서가 AI 작성지원·카드 리뷰어로 다듬은 작성본을
--   「한글 파일로 작성본 채우기」로 옛 한글 내용으로 덮은 뒤 확정해 다듬은 내용이 사라졌고 어떤 이력에도 없었습니다.
--
-- 무엇을:
--   ① card_versions.edit_note(요약): 앱이 data를 바꾸는 insert·update에 같이 싣는 한 줄(lib/cards/draft-edits.ts — 직접 고침·AI 작성지원 제안 반영·
--      카드 리뷰어 코멘트 반영·「작성본 채우기: <파일> (<구역>)」·구역 되살리기 「되돌림: … — <구역>」). 500자까지.
--   ② 트리거(AFTER, private.record_card_version_edit — security definer): INSERT면 기록 1행(before = base(없으면 {}), after = data,
--      요약 = edit_note, 없으면 「작성본 시작」). UPDATE이고 data가 바뀌었을 때만 기록(before = 고치기 전 data, after = 새 data, 요약 = edit_note,
--      없으면 「작성본 저장」). 고친 사람 = auth.uid()(서비스 키·postgres 스크립트면 null — 화면 「관리 작업」). data가 같은 저장(상태·메모만)은 기록 없음.
--   ③ 합치기: 이번 요약이 직접 고침류(아래 v_mergeable — TS lib/cards/draft-edits.ts DRAFT_EDIT_MERGEABLE와 같은 목록, 시험이 대조)이고
--      같은 작성본의 가장 최근 기록이 같은 사람·같은 요약이며 그 기록의 마지막 저장(edited_at)이 10분 안이면 새 행 대신 그 행의 after·edited_at만 갱신
--      (자동 저장 1.5초마다 행이 쌓이지 않게 — before는 묶음을 시작하기 전 내용 그대로). 채우기·되돌림·AI·코멘트 반영 같은 일 단위 요약은 늘 새 행.
--   ④ 보존: 감사 목적이라 지우지 않음. 작성본 삭제·카드 영구 삭제 때만 따라 지워짐(version_id FK on delete cascade — 카드 삭제는 card_versions cascade로).
--
-- card_id에 FK를 걸지 않는 까닭: 새 표가 cards와 다른 표를 함께 FK로 이으면 PostgREST 묶어 읽기(embed)가 모호해져 운영 장애가 난 적이 있음
--   (20261123150000 eval_unit_cards). card_id는 트리거가 작성본 행에서 그대로 옮겨 적으므로 어긋나지 않음.
--
-- 권한: 읽기는 그 카드를 볼 수 있는 사람(private.can_read_card — card_versions_read와 같은 범위, 부서 담당자는 지정된 자기 과제만).
--   사용자 쓰기 정책·권한은 두지 않습니다(트리거만 씀 — authenticated는 select만, anon 없음, 시퀀스 권한 없음). 트리거 함수는 private 스키마
--   security definer(표 주인으로 넣음 — RLS 밖), search_path 고정, 실행 권한 회수(returns trigger라 rpc로도 못 부름).
--   표지(private.app_write())를 따로 확인하지 않는 까닭: 작성본 쓰기 자체를 card_versions 정책(표지 포함)이 이미 거르고, 서비스 키 스크립트의 쓰기도 기록에 남아야 함.
--   edit_note는 작성본 쓰기와 같은 길(표지 + RLS)로만 들어오므로 앱 밖에서 요약을 꾸밀 수 없음.
--
-- 남는 한계: edit_note는 열 값이라 다음 쓰기가 값을 안 실으면 앞 값이 남습니다. 지금 앱에서 data를 바꾸는 쓰기(saveDraft·applyImportToDraft·restoreCardBlocks — 새 작성본 넣기 포함)는
--   모두 edit_note를 싣습니다. 새 경로를 만들면 함께 실어야 요약이 맞습니다(안 실어도 기록 자체는 빠짐없이 남음).
--
-- 크기(20261117160000_size_checks.sql과 같은 꼴): before·after 4 MiB, object — card_versions의 같은 제약을 지난 값을 옮기므로 정상 저장을 막지 않음.
--   용량 어림: 행 하나 ≈ 카드 JSON 두 벌(운영 최대 15KB × 2). 직접 고침은 10분 묶음이라 하루 몇십 행 수준.
--
-- 운영 반영 순서: DB 먼저(이 파일 pnpm db:push) → 앱 배포.
--   옛 앱 + 새 DB: 앱이 edit_note를 안 실으므로 요약이 기본값(「작성본 시작」·「작성본 저장」)으로만 남을 뿐 저장·확정은 그대로 동작하고 기록도 빠짐없이 쌓임
--   (「작성본 저장」도 합치기 대상이라 자동 저장마다 행이 쌓이지 않음).
--   새 앱 + 옛 DB(순서를 어기면): 저장이 edit_note 열이 없다고 실패하므로 반드시 DB 먼저.
--
-- 되돌리기(down):
--   drop trigger card_versions_edit_log_insert on public.card_versions;
--   drop trigger card_versions_edit_log_update on public.card_versions;
--   drop function private.record_card_version_edit();
--   drop table public.card_version_edits;
--   alter table public.card_versions drop column edit_note;   -- 앱을 옛 판으로 먼저 되돌린 뒤

alter table public.card_versions
  add column edit_note text,
  add constraint card_versions_edit_note_len check (char_length(edit_note) <= 500);
comment on column public.card_versions.edit_note is '이 쓰기의 요약(앱이 data를 바꿀 때 같이 실음 — 작성본 기록 card_version_edits.summary로 옮겨짐). 없으면 「작성본 시작」·「작성본 저장」';

create table public.card_version_edits (
  id bigint generated always as identity primary key,
  version_id bigint not null references public.card_versions (id) on delete cascade,
  card_id text not null,
  edited_by uuid references auth.users (id) on delete set null,
  edited_at timestamptz not null default now(),
  summary text not null,
  before jsonb not null,
  after jsonb not null,
  constraint card_version_edits_before_size check (octet_length(before::text) <= 4194304),
  constraint card_version_edits_before_shape check (jsonb_typeof(before) = 'object'),
  constraint card_version_edits_after_size check (octet_length(after::text) <= 4194304),
  constraint card_version_edits_after_shape check (jsonb_typeof(after) = 'object')
);
comment on table public.card_version_edits is '카드 작성본 판 기록: card_versions의 data가 바뀔 때마다 전후 내용. 트리거만 씀, 직접 고침은 같은 사람 10분 안 한 행, 지우지 않음(작성본·카드 삭제 때만 연쇄)';
comment on column public.card_version_edits.card_id is '작성본의 카드(card_versions.card_id 그대로 — FK 없음: PostgREST 다대다 모호 방지)';
comment on column public.card_version_edits.edited_by is '고친 사람(auth.uid() — 서비스 키·스크립트면 null)';
comment on column public.card_version_edits.edited_at is '기록 시각(합친 행은 마지막 저장 시각)';
comment on column public.card_version_edits.before is '그 기록 앞 내용(작성본 시작이면 base — 원장, 합친 행은 묶음 시작 전)';
create index card_version_edits_card on public.card_version_edits (card_id, edited_at desc);
create index card_version_edits_version on public.card_version_edits (version_id, edited_at desc);

alter table public.card_version_edits enable row level security;
create policy card_version_edits_read on public.card_version_edits for select to authenticated using (private.can_read_card(card_id));

revoke all on public.card_version_edits from public, anon, authenticated;
grant select on public.card_version_edits to authenticated;
grant all on public.card_version_edits to service_role;
revoke all on sequence public.card_version_edits_id_seq from public, anon, authenticated;

-- 기록 넣기(AFTER — 가드 트리거 card_versions_guard가 고정 영역을 맞춘 뒤의 값, 쓰기가 성공한 뒤에만)
create function private.record_card_version_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- 합치는 요약(직접 고침류) — lib/cards/draft-edits.ts DRAFT_EDIT_MERGEABLE와 같은 목록(lib/cards/draft-edits.test.ts가 대조)
  v_mergeable constant text[] := array['직접 고침', '작성본 저장'];
  v_me uuid := auth.uid();
  v_summary text;
  v_last public.card_version_edits%rowtype;
begin
  if tg_op = 'INSERT' then
    insert into public.card_version_edits (version_id, card_id, edited_by, summary, before, after)
    values (new.id, new.card_id, v_me, coalesce(nullif(btrim(new.edit_note), ''), '작성본 시작'), coalesce(new.base, '{}'::jsonb), new.data);
    return null;
  end if;
  v_summary := coalesce(nullif(btrim(new.edit_note), ''), '작성본 저장');
  -- 합치기: 같은 작성본의 가장 최근 기록이 같은 사람·같은 직접 고침류 요약이고 마지막 저장이 10분 안이면 그 행의 after·시각만
  if v_me is not null and v_summary = any (v_mergeable) then
    select * into v_last
      from public.card_version_edits e
     where e.version_id = new.id
     order by e.edited_at desc, e.id desc
     limit 1;
    if found and v_last.edited_by = v_me and v_last.summary = v_summary and v_last.edited_at > now() - interval '10 minutes' then
      update public.card_version_edits set after = new.data, edited_at = now() where id = v_last.id;
      return null;
    end if;
  end if;
  insert into public.card_version_edits (version_id, card_id, edited_by, summary, before, after)
  values (new.id, new.card_id, v_me, v_summary, old.data, new.data);
  return null;
end;
$$;
comment on function private.record_card_version_edit() is '카드 작성본 판 기록 트리거: 작성본 시작·data가 바뀐 저장마다 전후 내용을 남김(직접 고침류는 같은 사람 10분 안 한 행)';
revoke all on function private.record_card_version_edit() from public, anon, authenticated;

create trigger card_versions_edit_log_insert after insert on public.card_versions
  for each row execute function private.record_card_version_edit();
create trigger card_versions_edit_log_update after update on public.card_versions
  for each row
  when (old.data is distinct from new.data)
  execute function private.record_card_version_edit();
