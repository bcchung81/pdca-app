-- 공통 지식 판 번호(knowledge_rev) — 조각 캐시를 5분 만료 대신 「판이 같으면 계속 씀」으로(2026-12-08 속도 3단계 T1 — .team/impl3/K.md).
--
-- 왜: 서버 인스턴스의 공통 지식 조각 캐시(lib/knowledge/chunk-cache.ts)는 5분마다 만료돼, 인스턴스마다 공통 지식 2MB를 다시 읽었음
--   (과제별 초안 /reports/cards/[uid]의 data 단계가 캐시가 비면 1.7초, 따뜻하면 0.33~0.75초). 조각은 적재할 때만 바뀌는데,
--   다른 인스턴스는 적재 뒤에도 최대 5분 낡은 조각을 썼음.
-- 무엇을:
--   · public.knowledge_rev: 한 행 표(id 1 고정) — rev는 knowledge_chunks가 바뀔 때마다 +1, changed_at은 그 시각.
--     읽기는 공통 지식과 같은 구성원만(정책 knowledge_rev_read — (select private.is_member())), 로그인 사용자 쓰기 권한·쓰기 정책 없음(트리거만 씀).
--   · private.bump_knowledge_rev(): 문장 단위 트리거 함수(security definer, search_path '') — 넣기·고치기·지우기·비우기 한 문장마다 rev +1.
--     문장 단위라 적재 한 번(행 수천 개)에 +1씩만 하고 행마다 돌지 않음. 문서를 지울 때 연쇄 삭제(외래 키 cascade)도 knowledge_chunks 문장이라 함께 셈.
--   · 캐시에 넣는 질의(lib/ai/context.ts loadBundleChunks·loadMethodChunks, 공통 지식 화면 facets)는 knowledge_chunks만 읽어 이 표 하나에만 트리거.
--   코드(chunk-cache knowledgeRev): 요청마다 이 표를 한 번 읽어 캐시 항목의 rev와 같으면 그대로 씀(안전망 최대 1시간). rev를 못 읽으면
--   (표 없음·비구성원 0행·오류) 예전과 똑같이 5분 만료.
--
-- 운영 반영 순서: 무관 — 표가 없으면 코드가 rev를 못 읽어 예전처럼 5분 만료로 동작하고, 옛 코드는 이 표를 읽지 않음(트리거는 쓰기에 +1만 더함).
--
-- 되돌리기(down):
--   drop trigger knowledge_chunks_rev on public.knowledge_chunks;
--   drop trigger knowledge_chunks_rev_truncate on public.knowledge_chunks;
--   drop function private.bump_knowledge_rev();
--   drop table public.knowledge_rev;

create table public.knowledge_rev (
  id smallint primary key default 1 check (id = 1),
  rev bigint not null default 0,
  changed_at timestamptz not null default now()
);
comment on table public.knowledge_rev is '공통 지식 판 번호(한 행) — knowledge_chunks가 바뀌는 문장마다 트리거가 rev +1. 서버 조각 캐시가 판이 같으면 계속 씀(lib/knowledge/chunk-cache.ts)';
insert into public.knowledge_rev (id) values (1);

alter table public.knowledge_rev enable row level security;
create policy knowledge_rev_read on public.knowledge_rev for select to authenticated using ((select private.is_member()));
revoke all on public.knowledge_rev from public, anon, authenticated;
grant select on public.knowledge_rev to authenticated;
grant select on public.knowledge_rev to service_role;

create or replace function private.bump_knowledge_rev()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.knowledge_rev set rev = rev + 1, changed_at = now() where id = 1;
  return null;
end;
$$;
revoke all on function private.bump_knowledge_rev() from public, anon, authenticated;
comment on function private.bump_knowledge_rev() is '공통 지식 판 번호 +1(knowledge_chunks 문장 단위 트리거) — lib/knowledge/chunk-cache.ts';

create trigger knowledge_chunks_rev after insert or update or delete on public.knowledge_chunks for each statement execute function private.bump_knowledge_rev();
create trigger knowledge_chunks_rev_truncate after truncate on public.knowledge_chunks for each statement execute function private.bump_knowledge_rev();
