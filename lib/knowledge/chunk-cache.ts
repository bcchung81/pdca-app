// 공통 지식 조각 캐시(서버 인스턴스마다 — 그 인스턴스의 모든 요청이 함께 씀). 조각은 적재할 때만 바뀜.
// 열쇠: 트랙 id·"all"(lib/ai/context.ts loadBundleChunks), "report_method"(경평 초안 작성 방법론 — loadMethodChunks), "facets"·"facets-member"(공통 지식 화면의 유형·지표 집계 — 성과관리팀 이상·부서 담당자).
// 사람마다 DB 결과가 다른 조각(외부 컨설팅 의견 — 카드 단위 읽기, 20261120090000)은 어느 열쇠에도 넣지 않음(조회가 그 유형을 뺌).
// 2026-10-10 개선 계획 P2-2: 올리기·지우기 경로가 크기 보호 전에는 새로 읽고(fresh) 저장 뒤에는 비움 — 예전에는 연달아 올리면 낡은 조각으로 크기를 쟀음.
// 2026-11-10(T3 리뷰 T4-R1): 공통 지식은 구성원(성과관리팀·관리자, 팀이 지정된 활성 사용자 — DB private.is_member())만 읽음. 구성원은 모두 같은 조각을 읽지만
// 비구성원(팀 없는 부서 담당자·사용 중지 직후 토큰)은 RLS로 0행을 오류 없이 받음 → 빈 배열은 넣지 않음(그 결과로 모든 사람의 집계가 비지 않게).
// 부르는 쪽도 구성원일 때만 읽고 채움(공통 지식 화면은 isKnowledgeMember로 가림, loadBundleChunks는 카드를 읽을 수 있는 경로·관리자 화면·서비스 키 스크립트만 부름).
// 2026-12-08(속도 3단계 T1): 판 번호(DB public.knowledge_rev — knowledge_chunks가 바뀌는 문장마다 트리거가 +1, 20261208120000)를 같이 둠.
// 부르는 쪽이 요청마다 knowledgeRev로 지금 판을 읽어 넘기면, 항목의 판과 같을 때 계속 씀(최대 CHUNK_MAX_MS) — 다른 인스턴스가 적재해도 다음 요청에서 바로 새로 읽음.
// 판을 못 읽으면(표 없음·비구성원 0행·오류 → null) 예전과 똑같이 5분(CHUNK_TTL_MS). 판은 조각을 읽기 **전에** 읽어 넣음(읽는 사이 적재되면 다음 요청이 다시 읽게).
import type { SupabaseClient } from "@supabase/supabase-js";

export const CHUNK_TTL_MS = 5 * 60_000;
/** 판이 같아도 이만큼 지나면 다시 읽음 — 트리거를 건너뛰는 쓰기(session_replication_role = replica 복원 등)에 대한 안전망. 인스턴스마다 시간당 2MB 한 번이라 싸다 */
export const CHUNK_MAX_MS = 60 * 60_000;
/** 같은 클라이언트(요청)가 판을 다시 읽지 않는 시간 — 사업 조판처럼 한 요청이 과제마다 조각을 꺼내도 판 질의는 한 번 */
export const REV_REUSE_MS = 5_000;

const cache = new Map<string, { at: number; rows: unknown[]; rev: number | null }>();

/**
 * 캐시의 조각 목록 — 넣을 때·꺼낼 때 배열을 복사함(부르는 쪽이 sort 같은 제자리 변경을 해도 다음 요청에 번지지 않게, 2026-11-17 웹 취약점 점검 후속). 조각 객체는 함께 씀.
 * rev: 지금 판(knowledgeRev) — 항목과 둘 다 판이 있으면 판이 같고 CHUNK_MAX_MS 안일 때만, 아니면 5분 만료
 */
export function cachedChunks<T>(key: string, now = Date.now(), rev: number | null = null): T[] | null {
  const hit = cache.get(key);
  if (!hit) return null;
  const fresh = rev !== null && hit.rev !== null ? hit.rev === rev && now - hit.at < CHUNK_MAX_MS : now - hit.at < CHUNK_TTL_MS;
  return fresh ? ([...hit.rows] as T[]) : null;
}

/** 조각을 캐시에 둠(rev = 조각을 읽기 전에 읽은 판, 모르면 null) — 빈 배열은 두지 않음(비구성원의 RLS 빈 결과·아직 적재 전). 이미 있는 값도 빈 배열로 덮지 않음 */
export function storeChunks(key: string, rows: unknown[], now = Date.now(), rev: number | null = null): void {
  if (!rows.length) return;
  cache.set(key, { at: now, rows: [...rows], rev });
}

export function clearChunkCache(): void {
  cache.clear();
}

const revReads = new WeakMap<object, { at: number; p: Promise<number | null> }>();

/**
 * 지금 공통 지식 판(public.knowledge_rev.rev) — 부르는 쪽 권한(구성원만 1행). 못 읽으면 null(표 없음·0행·오류 — 캐시는 5분 만료로).
 * 같은 클라이언트가 REV_REUSE_MS 안에 다시 부르면 같은 읽기를 씀(동시에 부르는 loadBundleChunks·loadMethodChunks도 한 번)
 */
export function knowledgeRev(supabase: SupabaseClient, now = Date.now()): Promise<number | null> {
  const hit = revReads.get(supabase);
  if (hit && now - hit.at < REV_REUSE_MS) return hit.p;
  const p = (async () => {
    const { data, error } = await supabase.from("knowledge_rev").select("rev").eq("id", 1).maybeSingle();
    const rev = error || !data ? NaN : Number((data as { rev: unknown }).rev);
    return Number.isFinite(rev) ? rev : null;
  })().catch(() => null);
  revReads.set(supabase, { at: now, p });
  return p;
}
