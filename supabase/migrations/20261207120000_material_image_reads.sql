-- 첨부 그림 판독 구간 요약·사람 확인(2026-12-07 사용자 결정 1 — 그림 판독): 세 첨부 표에 칸 둘 · 확인 rpc 하나 · 크기 check.
-- 설계: lib/ai/image-reads.ts(판독 구간 글 형식·열쇠·확인 판정 — 순수), .team/imx/common.md §1.
--
-- 왜: 문서 속 그림·그림 파일·스캔 PDF를 API(Claude 비전)로 읽어 그 수치를 초안에 바로 씁니다. AI가 읽은 수치는 사람이 그림 한 장 단위로
--   확인(맞음·고침)하기 전까지 「그림 판독·확인 전」이고, 확인한 구간만 숫자 근거가 됩니다(splitImageReads). 확인은 읽은 글과 따로 두어야
--   파서 판이 바뀌어 다시 읽어도(같은 그림 = 같은 열쇠) 확인이 남고, 글이 바뀐 구간만 다시 확인을 받습니다(validCheck — 글 해시).
--
-- 무엇을(card_materials · report_materials · eval_materials 세 표 같게):
--   image_segments jsonb not null default '[]'  판독 구간 요약 ImageSegmentMeta[]({ key, label, textHash }) — 서버가 읽은 글과 함께 씀
--     (lib/ai/material-text.ts saveParsed — 읽은 글 칸과 같은 길: 열 단위 update 권한 + 지금 update 정책(20261117170000·20261123140000) —
--     카드는 카드 쓰기 권한 + 잠긴 근거 아님, 보고서는 can_edit_report_content, 평가구분은 평가담당·관리자 + 잠긴 근거 아님, WITH CHECK 표지).
--     넣기 권한은 주지 않음(등록 때는 기본값 — 아직 안 읽음).
--   image_reads jsonb not null default '{}'  사람 확인 ImageChecks — 열쇠(그림 바이트 sha256 앞 16자) → { status: confirmed|edited, textHash, text?, by, at }.
--     로그인 사용자에게 쓰기 권한이 없고 rpc material_image_check로만 씀(by = auth.uid()·at = now()는 DB가 찍음 — 남의 이름·시각을 못 적음).
--   check: image_segments는 배열·1 MiB 이하, image_reads는 객체·4 MiB 이하(octet_length(::text) — 20261117160000과 같은 잼).
--     상한 근거: 구간 요약 한 건 ≈ 100바이트(열쇠 16 + 이름 + 해시 16) → 1 MiB ≈ 1만 구간. 확인 한 건은 고친 글 8,000자(한글 3바이트 → 약 24 KB)까지라
--     4 MiB ≈ 고친 구간 170개(문서 한 건의 그림 수로 넉넉함). 둘 다 새 칸이라 기존 행은 기본값으로 통과.
--   public.material_image_check(p_table, p_id, p_key, p_action, p_text_hash, p_text) returns boolean
--     security definer · search_path '' · 첫 문장 앱 서버 표지(private.app_write()) · 사용 중지 계정 거절.
--     p_action: confirm(판독 글 그대로 맞음 — p_text_hash 필요) · edit(사람이 고친 글 p_text, 1~8,000자 — p_text_hash 필요) · clear(확인 취소).
--     p_text_hash는 앱 서버가 그 행의 지금 판독 글로 계산한 값(readTextHash — 화면이 보낸 값을 믿지 않음, app/(app)/materials/image-actions.ts).
--     행 판정 = 그 자료의 읽은 글을 고칠 수 있는 사람(위 update 정책과 같은 식):
--       card_materials    private.can_write_card(card_id) and not private.card_material_locked(storage_path)
--       report_materials  private.can_edit_report_content(report_id)            — 부서는 제출 전만, 성과관리팀·관리자는 늘
--       eval_materials    private.is_eval_manager(kind) and not private.eval_material_locked(storage_path)
--     잠금을 넣은 까닭: 확인은 숫자 근거를 바꿈(확인 전 → 근거, 고친 글). 확정한 초안의 근거 자료는 읽은 글처럼 확인도 그대로 둠 —
--     확정 창은 「확인 안 한 그림 수치 N개」를 보여 확정 전에 확인하게 함(확정은 막지 않음). 확정을 풀면 다시 확인.
--     열쇠는 그 행 image_segments에 있어야 함(없는 그림에 확인을 적지 않음). 합치기는 한 문장 update(image_reads || {열쇠: 값}, 취소는 - 열쇠)라
--     같은 파일의 다른 그림을 두 사람이 동시에 확인해도 서로 덮지 않음. 쓴 행이 있으면 true, 권한 없음·행 없음·열쇠 없음은 false(무엇도 안 바꿈).
--     값이 틀리면(표·열쇠·동작·해시 꼴·글 길이) 22023.
--
-- 영향: 기존 칸·정책·rpc 무변경(새 칸 둘·check 둘씩·열 권한 update(image_segments)·새 rpc 하나). 기존 행은 기본값('[]'·'{}') — 판독 구간 없음.
--   지금 앱은 이 칸을 읽지도 쓰지도 않음(열을 이름으로 고름).
--
--   eval_materials_evidence check 완화(20261123140000:96 — 예전 「숫자 근거면 스캔본 아님」): 그림 파일·스캔 PDF도 숫자 근거를 켤 수 있게
--     `not is_evidence or doc_type not in (2, 3, 5, 7)`만 남김. 그 자료의 판독 수치는 사람 확인 전까지 「그림 판독·확인 전」이고 확인한 구간만 근거
--     (lib/evals/files.ts evidenceAllowed·evidenceLockReason도 스캔 여부를 안 봄). 완화만이라 기존 행은 그대로 통과.
--
-- 운영 반영 순서: pnpm db:push 먼저 → 배포.
--   새 코드는 읽은 글을 저장할 때 image_segments를 함께 씀 — 배포가 먼저면 그 사이 읽은 글 저장이 「없는 칸」으로 실패해 첨부가
--   「아직 안 읽음」으로 남고(요청 때마다 다시 읽음), 확인 화면·칩이 칸을 못 읽음. db:push만 된 사이 옛 코드는 그대로 동작.
--   db:push 직후 e2e:shots(11-23 교훈 — 새 표·외래키는 없어 묶어 읽기 영향은 없지만 화면이 열리는지 눈으로).
--
-- 반영 뒤 확인(질의):
--   select table_name, column_name, column_default from information_schema.columns where column_name in ('image_segments', 'image_reads') order by 1, 2;   -- 6줄
--   select table_name, privilege_type from information_schema.column_privileges where grantee = 'authenticated' and column_name in ('image_segments', 'image_reads') and privilege_type <> 'SELECT' order by 1;   -- UPDATE 3줄(image_segments만)
--   select has_function_privilege('authenticated', 'public.material_image_check(text, text, text, text, text, text)', 'EXECUTE');   -- true
--
-- 되돌리기(down — 앱을 먼저 이전 판으로 배포한 뒤):
--   drop function public.material_image_check(text, text, text, text, text, text);
--   alter table public.card_materials drop column image_segments, drop column image_reads;     -- check·열 권한이 함께 지워짐
--   alter table public.report_materials drop column image_segments, drop column image_reads;
--   alter table public.eval_materials drop column image_segments, drop column image_reads;
--   update public.eval_materials set is_evidence = false where is_evidence and scanned;   -- 다시 조이기 전에 스캔본 근거를 끔
--   alter table public.eval_materials drop constraint eval_materials_evidence,
--     add constraint eval_materials_evidence check (not is_evidence or (doc_type not in (2, 3, 5, 7) and not scanned));

-- ── 칸 ─────────────────────────────────────────────────────────────────────────────────────
alter table public.card_materials
  add column image_segments jsonb not null default '[]',
  add column image_reads jsonb not null default '{}',
  add constraint card_materials_image_segments_check check (jsonb_typeof(image_segments) = 'array' and octet_length(image_segments::text) <= 1048576),
  add constraint card_materials_image_reads_check check (jsonb_typeof(image_reads) = 'object' and octet_length(image_reads::text) <= 4194304);

alter table public.report_materials
  add column image_segments jsonb not null default '[]',
  add column image_reads jsonb not null default '{}',
  add constraint report_materials_image_segments_check check (jsonb_typeof(image_segments) = 'array' and octet_length(image_segments::text) <= 1048576),
  add constraint report_materials_image_reads_check check (jsonb_typeof(image_reads) = 'object' and octet_length(image_reads::text) <= 4194304);

alter table public.eval_materials
  add column image_segments jsonb not null default '[]',
  add column image_reads jsonb not null default '{}',
  add constraint eval_materials_image_segments_check check (jsonb_typeof(image_segments) = 'array' and octet_length(image_segments::text) <= 1048576),
  add constraint eval_materials_image_reads_check check (jsonb_typeof(image_reads) = 'object' and octet_length(image_reads::text) <= 4194304);

comment on column public.card_materials.image_segments is '그림 판독 구간 요약(lib/ai/image-reads.ts ImageSegmentMeta[] — key·label·textHash). 앱 서버가 읽은 글과 함께 씀(읽은 글 칸과 같은 권한) — 20261207120000';
comment on column public.report_materials.image_segments is '그림 판독 구간 요약(lib/ai/image-reads.ts ImageSegmentMeta[] — key·label·textHash). 앱 서버가 읽은 글과 함께 씀(읽은 글 칸과 같은 권한) — 20261207120000';
comment on column public.eval_materials.image_segments is '그림 판독 구간 요약(lib/ai/image-reads.ts ImageSegmentMeta[] — key·label·textHash). 앱 서버가 읽은 글과 함께 씀(읽은 글 칸과 같은 권한) — 20261207120000';
comment on column public.card_materials.image_reads is '그림 판독 사람 확인(lib/ai/image-reads.ts ImageChecks — 열쇠 → status·textHash·text·by·at). rpc material_image_check로만 씀 — 20261207120000';
comment on column public.report_materials.image_reads is '그림 판독 사람 확인(lib/ai/image-reads.ts ImageChecks — 열쇠 → status·textHash·text·by·at). rpc material_image_check로만 씀 — 20261207120000';
comment on column public.eval_materials.image_reads is '그림 판독 사람 확인(lib/ai/image-reads.ts ImageChecks — 열쇠 → status·textHash·text·by·at). rpc material_image_check로만 씀 — 20261207120000';

-- 판독 구간 요약은 읽은 글과 같은 길로만(열 단위 update — 행 판정은 지금 update 정책). image_reads는 권한 없음(rpc만)
grant update (image_segments) on public.card_materials, public.report_materials, public.eval_materials to authenticated;

-- ── 확인 rpc ───────────────────────────────────────────────────────────────────────────────
create function public.material_image_check(p_table text, p_id text, p_key text, p_action text, p_text_hash text default null, p_text text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_seg jsonb := jsonb_build_array(jsonb_build_object('key', p_key));
  v_entry jsonb;
begin
  if not private.app_write() then raise exception '앱 서버를 거친 요청만 받습니다' using errcode = '42501'; end if;
  if auth.uid() is null or private.my_role() is null then
    raise exception '로그인이 필요합니다(사용 중지된 계정은 쓸 수 없습니다)' using errcode = '42501';
  end if;
  if p_table is null or p_table not in ('card_materials', 'report_materials', 'eval_materials')
     or p_id is null or p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_key is null or p_key !~ '^[0-9a-f]{16}$'
     or p_action is null or p_action not in ('confirm', 'edit', 'clear')
     or (p_action <> 'clear' and (p_text_hash is null or p_text_hash !~ '^[0-9a-f]{16}$'))
     or (p_action = 'edit' and (p_text is null or btrim(p_text) = '' or char_length(p_text) > 8000)) then
    raise exception '그림 판독 확인 값이 올바르지 않습니다' using errcode = '22023';
  end if;
  v_id := p_id::uuid;
  v_entry := case p_action
    when 'clear' then null
    else jsonb_build_object('status', case p_action when 'edit' then 'edited' else 'confirmed' end, 'textHash', p_text_hash, 'by', auth.uid()::text, 'at', now())
      || case when p_action = 'edit' then jsonb_build_object('text', p_text) else '{}'::jsonb end
  end;

  if p_table = 'card_materials' then
    update public.card_materials m
       set image_reads = case when v_entry is null then m.image_reads - p_key else m.image_reads || jsonb_build_object(p_key, v_entry) end
     where m.id = v_id
       and m.image_segments @> v_seg
       and private.can_write_card(m.card_id)
       and not private.card_material_locked(m.storage_path);
  elsif p_table = 'report_materials' then
    update public.report_materials m
       set image_reads = case when v_entry is null then m.image_reads - p_key else m.image_reads || jsonb_build_object(p_key, v_entry) end
     where m.id = v_id
       and m.image_segments @> v_seg
       and private.can_edit_report_content(m.report_id);
  else
    update public.eval_materials m
       set image_reads = case when v_entry is null then m.image_reads - p_key else m.image_reads || jsonb_build_object(p_key, v_entry) end
     where m.id = v_id
       and m.image_segments @> v_seg
       and private.is_eval_manager(m.kind)
       and not private.eval_material_locked(m.storage_path);
  end if;
  return found;
end;
$$;
comment on function public.material_image_check(text, text, text, text, text, text) is '첨부 그림 판독 사람 확인(confirm·edit·clear): 앱 서버 표지 + 그 자료의 읽은 글을 고칠 수 있는 사람만, 열쇠는 그 행 image_segments에 있어야 함. by·at은 DB가 찍음. 쓴 행이 있으면 true';
revoke all on function public.material_image_check(text, text, text, text, text, text) from public, anon;
grant execute on function public.material_image_check(text, text, text, text, text, text) to authenticated;

-- 평가구분 숫자 근거 check 완화 — 그림 파일·스캔 PDF도 근거(판독 수치는 확인 전까지 「확인 전」)
alter table public.eval_materials drop constraint eval_materials_evidence,
  add constraint eval_materials_evidence check (not is_evidence or doc_type not in (2, 3, 5, 7));
