// 공통 지식 선별 방식(실험, 기본 꺼짐 — 지식공급 하이브리드 선별 계획 §4.1·6단계). 순수 함수.
// 통째로 넣기 묶음(buildBundle)을 받아 기준류(rule)는 공통 규칙 문서로(트랙 스펙 selectRules = digest — 주요사업. raw인 경영관리는 원문 그대로),
// 사례류(critique·survey·prior·case)는 이 카드에 고른 원문 + 제목 목록으로 바꿉니다.
// 작성 방법론·실적 근거·기타(method·evidence·other)는 원래 층에 원문 그대로 둡니다(요구사항 R1 「빠짐없이」의 안전장치 — chunk-role.ts).
// 인용·숫자 대조는 선별 전 원문 전부(select.all)로 합니다(bundle.ts bundleRefs·relevantRefs).

import { type BundleChunk, type BundlePurpose, type KnowledgeBundle, type LayerId, layerOf } from "./bundle.ts";
import { type ChunkRole, DIGEST_ROLES, SELECTABLE_ROLES, chunkRole } from "./chunk-role.ts";
import { chunkHash } from "./rules-digest.ts";
import { trackSpecOfUnit } from "../tracks/index.ts";

/** 선별 방식을 켜는 환경변수 — 쉼표 목록, 용도(card·report) 또는 card 용도 안의 기능(writer·chat·comment). 비면 모두 통째로 넣기 */
export const SELECT_ENV_KEY = "KNOWLEDGE_SELECT";

const PURPOSES: readonly BundlePurpose[] = ["card", "report"];

/** card 용도 안의 기능 — 작성지원(요청 종류 넷·보완 점검)·질문·리뷰어 코멘트. 문자열 유니온(열거형 아님) */
export type SelectFeature = "writer" | "chat" | "comment";
export const SELECT_FEATURES: readonly SelectFeature[] = ["writer", "chat", "comment"];

/** 쉼표 목록에서 고를 수 있는 값만(소문자·앞뒤 공백 무시) */
function pick<T extends string>(env: string | undefined, allowed: readonly T[]): Set<T> {
  const out = new Set<T>();
  for (const raw of (env ?? "").split(",")) {
    const v = raw.trim().toLowerCase();
    const hit = allowed.find((p) => p === v);
    if (hit) out.add(hit);
  }
  return out;
}

/** 환경변수 값 → 선별 방식으로 할 용도. 비거나 모르는 값은 무시 */
export const selectPurposes = (env: string | undefined): Set<BundlePurpose> => pick(env, PURPOSES);

/** 환경변수 값 → 선별 방식으로 할 card 용도 기능. 비거나 모르는 값은 무시 */
export const selectFeatures = (env: string | undefined): Set<SelectFeature> => pick(env, SELECT_FEATURES);

/** 이 요청을 선별 방식으로 할지 — 용도가 켜졌거나, card 용도이고 그 기능이 켜졌으면. 기능을 모르면(안 넘김) 용도로만 판정(하위 호환) */
export function selectOn(env: string | undefined, purpose: BundlePurpose, feature?: SelectFeature): boolean {
  if (selectPurposes(env).has(purpose)) return true;
  return purpose === "card" && feature !== undefined && selectFeatures(env).has(feature);
}

/**
 * 선별 방식을 켤 트랙(쉼표 목록). 항목은 `<트랙>` 또는 `<트랙>:<값>|<값>…`(예: `주요사업,경영관리:card`). 비면 모든 트랙(실험 하위 호환).
 * DB 출처(lib/ai/context.ts dbSelection)에만 씀 — 다른 트랙에 선별 행을 올려도 그 트랙이 저절로 선별 방식이 되지 않게(꽂은 실험 출처는 그대로)
 */
export const SELECT_TRACKS_ENV_KEY = "KNOWLEDGE_SELECT_TRACKS";

/** 트랙 항목에 적는 값 — 용도(card·report) 또는 card 용도 안의 기능. card = card 용도 기능 셋 전부 */
export type SelectTrackValue = BundlePurpose | SelectFeature;
const TRACK_VALUES: readonly SelectTrackValue[] = [...PURPOSES, ...SELECT_FEATURES];

/**
 * 트랙 설정 값 → 트랙마다 켤 것. 트랙만 적으면 null(KNOWLEDGE_SELECT가 켠 것 전부), 값을 적으면 그 값 집합(KNOWLEDGE_SELECT와 교집합).
 * 값은 소문자·앞뒤 공백 무시, 모르는 값은 무시 — 적은 값이 모두 모르는 값이면 빈 집합(그 트랙은 아무것도 안 켬: 오타가 선별을 넓히지 않게). 같은 트랙을 두 번 적으면 합침(하나라도 트랙만이면 전부)
 */
export function selectTracks(env: string | undefined): Map<string, Set<SelectTrackValue> | null> {
  const out = new Map<string, Set<SelectTrackValue> | null>();
  for (const raw of (env ?? "").split(",")) {
    const [name, ...rest] = raw.split(":");
    const track = name.trim();
    if (!track) continue;
    if (!rest.length) {
      out.set(track, null);
      continue;
    }
    const values = pick(rest.join(":").replaceAll("|", ","), TRACK_VALUES);
    const prev = out.get(track);
    if (prev !== null) out.set(track, new Set([...(prev ?? []), ...values]));
  }
  return out;
}

/**
 * 이 트랙의 이 요청(용도·card 용도의 기능)이 트랙 설정상 선별 대상인지 — 목록이 비면 모든 트랙, 목록에 없는 트랙은 아님, 트랙만 적었으면 맞음.
 * 값을 적었으면 report는 report가, card 용도는 card 또는 그 기능이 있어야 함(기능을 모르면 card가 있어야 — selectOn과 같은 결)
 */
export function selectTrackOn(env: string | undefined, track: string, purpose: BundlePurpose, feature?: SelectFeature): boolean {
  const tracks = selectTracks(env);
  if (!tracks.size) return true;
  if (!tracks.has(track)) return false;
  const values = tracks.get(track);
  if (!values) return true;
  if (purpose === "report") return values.has("report");
  return values.has("card") || (feature !== undefined && values.has(feature));
}

/** 이 평가단위 트랙이 기준류를 원문 그대로 두는지(TrackSpec.selectRules = raw — 경영관리: 규칙 문서 없이 사례류만 고름) */
export const rawRules = (unit: string): boolean => trackSpecOfUnit(unit).selectRules === "raw";

/**
 * DB 선별 결과(card_knowledge_select)에서 대응표 rejected를 뺀 뒤 이보다 적으면 닮은 순으로 채우고(fillSelectionKeys), 채워도 모자라면 통째로 넣기 —
 * 주요사업 59장 Jev 선별 실측 하위 10% 경계(1~4건만 고른 카드는 근거가 거의 사라짐)
 */
export const SELECT_MIN_KEYS = 5;

/**
 * 선별 방식이 켜졌는데 통째로 넣은 사유(진행 줄·호출 기록 표시용 — 사실대로만): digest-missing = 이 트랙 규칙 문서가 없음 · digest-stale = 규칙 문서가 지금 원문과 다름(낡음) ·
 * few-keys = 고른 키가 SELECT_MIN_KEYS개 미만이고 닮은 순으로도 못 채움 · digest-gap = 이 평가단위 층의 기준류 자리를 규칙 문서가 다 못 대신함(digestCovers). 문자열 유니온(열거형 아님)
 */
export type SelectMiss = "digest-missing" | "digest-stale" | "few-keys" | "digest-gap";

/** 진행 줄에 넘기는 선별 표시(lib/ai/progress.ts SELECT_MISS_LABEL이 글로 바꿈): filled = 고른 키가 모자라 채우기 길을 탔을 때 닮은 순으로 더한 수(0 = 과제 연결만으로 참), miss = 통째로 넣은 사유. 둘 다 아니면 없음 */
export type SelectNote = { filled: number } | { miss: SelectMiss };

/** 묶음 → 진행 줄 선별 표시(채움·통째로 넣은 사유가 없으면 undefined — 예전 진행 줄 그대로) */
export function selectNoteOf(kb: KnowledgeBundle): SelectNote | undefined {
  if (kb.select?.filled) return { filled: kb.select.filled.length };
  return kb.selectMiss ? { miss: kb.selectMiss } : undefined;
}

/** mode 글 → 앞 mode + 선별 표시(selectTag의 거꾸로 — 관리 화면 「AI 사용량」 글). 표지가 없으면 note 없이 그대로 */
export function splitSelectTag(mode: string): { base: string; note?: SelectNote } {
  const m = /\+(?:selfill(\d+)|whole:(digest-missing|digest-stale|few-keys|digest-gap))$/.exec(mode);
  if (!m) return { base: mode };
  return { base: mode.slice(0, m.index), note: m[1] ? { filled: Number(m[1]) } : { miss: m[2] as SelectMiss } };
}

/** 호출 기록 mode 칸(ai_requests.mode)에 붙일 표지 — 채움 `+selfill<N>`, 통째로 넣은 사유 `+whole:<사유>`, 둘 다 아니면 빈 글(예전 mode 그대로) */
export function selectTag(kb: KnowledgeBundle): string {
  const note = selectNoteOf(kb);
  if (!note) return "";
  return "filled" in note ? `+selfill${note.filled}` : `+whole:${note.miss}`;
}

/**
 * 규칙 문서 조각이 지금 원문과 맞는지 — 조각마다 meta.sources(원문 조각 key·글 해시, rules-digest.ts chunkHash)가 모두 지금 조각과 같아야 함.
 * sources 기록이 없거나, 원문 조각이 사라졌거나, 해시가 다르면 낡음(false). chunks = 이 트랙 조각 전부
 */
export function digestFresh(digests: BundleChunk[], chunks: BundleChunk[]): boolean {
  const now = new Map(chunks.map((c) => [c.chunk_key, c]));
  return digests.every((d) => {
    const sources = d.meta?.sources;
    if (!Array.isArray(sources)) return false;
    return sources.every((s: { key?: unknown; hash?: unknown } | null) => {
      const c = now.get(String(s?.key ?? ""));
      return c !== undefined && chunkHash(c) === s?.hash;
    });
  });
}

/**
 * 규칙 문서(한 범위의 조각들)가 그 범위의 지금 입력과 같은지 — 모든 조각의 meta.sources key 합집합이 지금 범위(scope = digestChunks 결과)의 key 집합과 같고 해시도 같아야 함.
 * 새 기준류 조각이 범위에 들어왔거나 빠졌거나 바뀌었으면 낡음(false). digests가 비면 이 범위 규칙 문서가 없는 것이라 판단하지 않음(true — 빈 자리는 digestCovers가 막음).
 * sources가 빈 목록이어도 범위가 비어 있지 않으면 낡음
 */
export function digestScopeFresh(digests: BundleChunk[], scope: BundleChunk[]): boolean {
  if (!digests.length) return true;
  const recorded = new Map<string, unknown>();
  for (const d of digests) {
    const sources = d.meta?.sources;
    if (!Array.isArray(sources)) return false;
    for (const s of sources as ({ key?: unknown; hash?: unknown } | null)[]) recorded.set(String(s?.key ?? ""), s?.hash);
  }
  if (recorded.size !== scope.length) return false;
  return scope.every((c) => recorded.has(c.chunk_key) && recorded.get(c.chunk_key) === chunkHash(c));
}

/** 한 카드의 선별 결과 — keys = 고른 사례류 조각 키(순서 = 순위), digest = 공통 규칙 문서 글(track = 트랙 공통 ①②, unit = 평가단위 ③ — 기준류가 원문 그대로인 트랙(rawRules)은 빈 글) */
export interface CardSelection {
  keys: string[];
  digest: { track: string; unit: string };
}

const isDigest = (r: ChunkRole | undefined) => r !== undefined && DIGEST_ROLES.includes(r);
const isSelectable = (r: ChunkRole | undefined) => r !== undefined && SELECTABLE_ROLES.includes(r);

/**
 * 규칙 문서가 빠진 기준류를 대신할 수 있는지 — 이 평가단위 층에 기준류가 있는데 그 자리 규칙 문서가 비면 false(조용히 반쪽 선별하지 않고 통째로 넣기로 둠).
 * ①② 기준류는 트랙 공통 글, ③ 기준류는 평가단위 글이 있어야 함. 기준류를 원문 그대로 두는 트랙(rawRules — 경영관리)은 대신할 것이 없어 늘 true
 */
export function digestCovers(chunks: BundleChunk[], unit: string, purpose: BundlePurpose, sel: CardSelection): boolean {
  if (rawRules(unit)) return true;
  let shared = false;
  let own = false;
  for (const c of chunks) {
    if (!isDigest(chunkRole(c))) continue;
    const layer = layerOf(c, unit, purpose);
    if (layer === "business") own = true;
    else if (layer) shared = true;
  }
  return (!shared || sel.digest.track.trim() !== "") && (!own || sel.digest.unit.trim() !== "");
}

/**
 * 선별 키가 min(SELECT_MIN_KEYS)개 미만일 때 더할 키(2026-11-26 — 주요사업 6장이 Jev p ≥ 0.2 조각 1~4건뿐이라 공통 지식을 통째로(다른 카드의 약 2.7배) 넣었음).
 * 셈 = 이 묶음(b — 요청 종류 범위로 줄인 뒤) 층에 든 사례류 중 (keys ∪ 과제 연결) — applySelection이 원문으로 넣는 것과 같은 집합. 모자란 만큼 「닮은 순」(b.list.similar —
 * 카드 글과의 글자 겹침 순위, 요청 때 계산) 사례류를 앞에서부터 더함(대응표 rejected는 더하지 않음). 이미 min 이상이면 빈 배열, 닮은 순까지 더해도 min 미만이면 null(통째로 넣기 그대로)
 */
export function fillSelectionKeys(b: KnowledgeBundle, keys: string[], roles: Map<string, ChunkRole>, rejected: ReadonlySet<string> = new Set(), min = SELECT_MIN_KEYS): string[] | null {
  const selectable = new Set(b.layers.flatMap((l) => l.refs.map((r) => r.key)).filter((k) => isSelectable(roles.get(k)) && !rejected.has(k)));
  const have = new Set([...keys, ...b.list.relevant].filter((k) => selectable.has(k)));
  const fill: string[] = [];
  for (const k of b.list.similar) {
    if (have.size >= min) break;
    if (!selectable.has(k) || have.has(k)) continue;
    have.add(k);
    fill.push(k);
  }
  return have.size >= min ? fill : null;
}

/** 조각 키 → 성격(묶음에 든 조각만 있으면 됨) */
export function rolesOf(chunks: BundleChunk[]): Map<string, ChunkRole> {
  return new Map(chunks.map((c) => [c.chunk_key, chunkRole(c)]));
}

/**
 * 통째로 넣기 묶음 → 선별 방식 묶음. 층에서 기준류·사례류를 빼고(나머지는 그대로), 사례류는 (sel.keys ∪ 과제 연결)에 든 것만 원문으로 고름 —
 * 과제 연결(자동·확정)은 늘 넣음. 순서 = sel.keys 순서, 그 뒤 연결 중 남은 것. 목록표 키는 요청에 원문이 든 조각만 남김(모델이 못 받은 키를 가리키지 않게).
 * 기준류를 원문 그대로 두는 트랙(rawRules(b.unit) — 경영관리)은 기준류를 층에 남기고 규칙 문서 글을 비움(규칙 문서 덩이가 안 생김).
 * keepRaw = 규칙 문서를 쓰는 트랙에서도 원래 층에 원문으로 남길 기준류(조각·층 → 참) — 규칙 문서 글은 그대로 둠(겹침 허용). 안 넘기면 예전과 같음
 */
export function applySelection(b: KnowledgeBundle, sel: CardSelection, roles: Map<string, ChunkRole>, keepRaw?: (ref: { unitType: string }, layer: LayerId) => boolean): KnowledgeBundle {
  const raw = rawRules(b.unit);
  const all = b.layers.flatMap((l) => l.refs);
  const selectable = new Map(all.filter((r) => isSelectable(roles.get(r.key))).map((r) => [r.key, r]));
  const order = [...new Set([...sel.keys, ...b.list.relevant])].filter((k) => selectable.has(k));
  const picked = order.map((k) => selectable.get(k)!);
  const pickedKeys = new Set(order);
  const unpicked = [...selectable.values()].filter((r) => !pickedKeys.has(r.key)).map((r) => ({ key: r.key, title: r.title, unitType: r.unitType }));
  const layers = b.layers.map((l) => ({ id: l.id, refs: l.refs.filter((r) => (raw || !isDigest(roles.get(r.key)) || keepRaw?.(r, l.id) === true) && !isSelectable(roles.get(r.key))) }));
  const inRequest = new Set([...layers.flatMap((l) => l.refs.map((r) => r.key)), ...order]);
  const keep = (xs: string[]) => xs.filter((k) => inRequest.has(k));
  return {
    unit: b.unit,
    layers,
    list: { relevant: keep(b.list.relevant), taskRow: b.list.taskRow, peers: keep(b.list.peers), prior: keep(b.list.prior), similar: keep(b.list.similar) },
    select: { picked, unpicked, all, relevant: b.list.relevant, digest: raw ? { track: "", unit: "" } : sel.digest },
    ...(b.consult ? { consult: b.consult } : {}),
  };
}
