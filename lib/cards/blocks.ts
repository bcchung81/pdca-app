// 카드 구역(블록) 단위 비교·옮기기 — 수정 이력의 「바뀐 구역」 칩과 부서 담당자의 구역 되살리기(입출력 없는 순수 로직, 계약 타입 lib/cards/restore-types.ts).
// 구역은 현행화와 같은 블록(lib/cards/hwp/sync.ts SYNC_BLOCKS·MGMT_SYNC_BLOCKS·syncBlocksOf) — 부서가 「한글 파일로 작성본 채우기」에서 보는 구역 이름과 같음.
// 쓰는 곳: 이력 조회 getCardHistory(app/(app)/cards/actions.ts — 행마다 touchedBlocks), 되살리기 previewCardRestore·restoreCardBlocks(app/(app)/my/actions.ts — planBlockRestore).
// 비교는 canonicalJson(jsonb 키 순서 무시). 월별 실적은 상자 단위(현행화와 같은 짝 규칙 — 기간 + 같은 기간 안 차례, pairMonthly)이고 무손실:
// 고른 상자만 바꾸거나 더하고, 그 시점 뒤에 생긴 상자는 지우지 않음(현행화 무손실 가드와 같은 원칙).

import type { LooseJson } from "../loose-json.ts";
import { type CardChange, diffCards } from "./diff.ts";
import { checkEditable, recomputeDerived } from "./edit.ts";
import { canonicalJson, fixedSectionsOf, withFixedFrom } from "./fixed.ts";
import { BASIC_KEYS, type BlockKey, INDEX_KEYS, periodKey, syncBlocksOf } from "./hwp/sync.ts";
import { isMgmtCard } from "./mgmt-card.ts";
import type { BlockTouch, RestoreBlock, RestoreBox, RestorePick, RestoreStop } from "./restore-types.ts";

/** 막는 까닭 문구(이력 조회·서버 액션 공용 — "use server" 파일은 값을 내보낼 수 없어 여기에 둠) */
export const RESTORE_STOP_MESSAGE: Record<RestoreStop, string> = {
  role: "부서 담당자가 자기 부서 과제에서만 되살립니다.",
  submitted: "제출한 작성본입니다 — 「제출 취소」 뒤에 되살릴 수 있습니다.",
  retired: "보관한(삭제한) 과제는 되살릴 수 없습니다.",
  missing: "기록을 찾을 수 없습니다. 수정 이력을 다시 열어 주세요.",
  empty: "그 시점의 내용이 없습니다.",
  identity: "그 시점의 과제 식별 값이 지금 원장과 달라 되살릴 수 없습니다.",
  sync: "이 시점 뒤에 한글 현행화가 있어 되살릴 수 없습니다(원본 배치가 바뀌었을 수 있음).",
  same: "지금 내용과 같습니다.",
  invalid: "그 내용을 작성본에 쓸 수 없습니다.",
};

/** 서버가 받는 고른 상자 열쇠: 개수·길이 상한 */
export const PICK_BOXES_MAX = 60;
export const BOX_ID_MAX = 40;
/** 구역(상자)마다 보여 줄 칸 비교 상한(이력 조회와 같은 40칸) */
const CHANGES_MAX = 40;
const IDENTITY = ["id", "group", "taskNo"] as const;
const AX_KEYS = ["axAttachments", "axAttachment"];

const isObject = (v: unknown): v is Record<string, LooseJson> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const unique = (xs: string[]) => [...new Set(xs)];
/** card.do에서 monthly를 뺀 얕은 사본 */
const withoutMonthly = (d: Record<string, LooseJson>) => {
  const rest = { ...d };
  delete rest.monthly;
  return rest;
};
const capped = (changes: CardChange[]) => ({ changes: changes.slice(0, CHANGES_MAX), more: Math.max(0, changes.length - CHANGES_MAX) });

/** 구역이 가진 카드 JSON 맨 위 키. do·monthly는 둘 다 do(do = monthly를 뺀 나머지, monthly = do.monthly) */
export function blockFields(card: LooseJson, key: BlockKey): readonly string[] {
  switch (key) {
    case "basic":
      return isMgmtCard(card) ? [...BASIC_KEYS, "partners"] : BASIC_KEYS;
    case "index":
      return INDEX_KEYS;
    case "do":
    case "monthly":
      return ["do"];
    case "ax":
      return AX_KEYS;
    default:
      return [key];
  }
}

/**
 * 구역이 가진 카드 JSON 조각(비교·옮기기의 단위). basic = BASIC_KEYS(경영관리는 + partners), index = INDEX_KEYS,
 * do = card.do에서 monthly 뺀 것, monthly = card.do.monthly, ax = axAttachments(+ axAttachment), 그 밖 = card[key]
 */
export function blockSlice(card: LooseJson, key: BlockKey): LooseJson {
  const c = isObject(card) ? card : {};
  switch (key) {
    case "monthly":
      return Array.isArray(c.do?.monthly) ? c.do.monthly : [];
    case "do":
      return isObject(c.do) ? withoutMonthly(c.do) : (c.do ?? null);
    case "basic":
    case "index":
    case "ax":
      return Object.fromEntries(blockFields(c, key).filter((k) => c[k] !== undefined).map((k) => [k, c[k]]));
    default:
      return c[key] ?? null;
  }
}

/** 월별 상자에 열쇠를 붙임: 기간 정규화(periodKey) + 같은 기간 안 차례(「3월#0」) — pairMonthly와 같은 짝 규칙(k번째 ↔ k번째) */
export function monthlyBoxes(card: LooseJson): Array<{ id: string; period: string; box: LooseJson }> {
  const list: LooseJson[] = Array.isArray(card?.do?.monthly) ? card.do.monthly : [];
  const seen = new Map<string, number>();
  return list.map((box) => {
    const k = periodKey(box?.period);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return { id: `${k}#${n}`, period: String(box?.period ?? "").trim() || "기간 없음", box };
  });
}

/** before → after에서 바뀐·생긴·없어진 상자의 기간 글(after 차례, 없어진 것은 뒤에) */
function changedPeriods(before: LooseJson, after: LooseJson): string[] {
  const old = new Map(monthlyBoxes(before).map((b) => [b.id, b]));
  const out: string[] = [];
  for (const b of monthlyBoxes(after)) {
    const o = old.get(b.id);
    old.delete(b.id);
    if (!o || canonicalJson(o.box) !== canonicalJson(b.box)) out.push(b.period);
  }
  for (const o of old.values()) out.push(o.period);
  return unique(out);
}

/** before → after에서 바뀐 구역(카드 양식 순서, canonicalJson 비교). 구역 밖 키(source·raw·parseWarnings·식별 값 등)는 안 봄 */
export function touchedBlocks(before: LooseJson, after: LooseJson): BlockTouch[] {
  const ref = isObject(after) && after.group ? after : before;
  const out: BlockTouch[] = [];
  for (const { key, label } of syncBlocksOf(ref)) {
    if (key === "monthly") {
      const boxes = changedPeriods(before, after);
      if (boxes.length) out.push({ key, label, boxes });
    } else if (canonicalJson(blockSlice(before, key)) !== canonicalJson(blockSlice(after, key))) out.push({ key, label });
  }
  return out;
}

// 달 순서(첫 달 → 끝 달, 기간을 못 읽으면 뒤) — 현행화 병합(sync.ts applySync)과 같은 순서
const monthNums = (p: unknown) => (String(p ?? "").match(/\d{1,2}(?=\s*월)/g) ?? []).map(Number);
const monthOrder = (m: LooseJson) => {
  const ns = monthNums(m?.period);
  return ns.length ? [ns[0], ns[ns.length - 1]] : [99, 99];
};

/**
 * target에 source의 고른 구역·상자만 옮긴 카드(구역 밖 키는 target 그대로, 입력은 고치지 않음). 구역은 target 카드 종류의 것만.
 * 월별: 고른 상자가 target에 있으면 그 자리에서 교체, 없으면 추가(추가가 있으면 달 순서 정렬), 고르지 않은 상자·target에만 있는 상자는 그대로
 */
export function applyBlocks(target: LooseJson, source: LooseJson, pick: RestorePick): LooseJson {
  const out: LooseJson = structuredClone(isObject(target) ? target : {});
  const src: LooseJson = isObject(source) ? source : {};
  const allowed = new Set(syncBlocksOf(out).map((b) => b.key));
  for (const key of new Set(pick.blocks)) {
    if (key === "monthly" || !allowed.has(key)) continue;
    if (key === "do") {
      const keep = isObject(out.do) ? out.do.monthly : undefined;
      out.do = structuredClone(isObject(src.do) ? withoutMonthly(src.do) : {});
      if (keep !== undefined) out.do.monthly = keep;
      continue;
    }
    for (const k of blockFields(out, key)) {
      if (src[k] === undefined) delete out[k];
      else out[k] = structuredClone(src[k]);
    }
  }
  const want = new Set(pick.boxes);
  if (want.size && allowed.has("monthly")) {
    const list: LooseJson[] = Array.isArray(out.do?.monthly) ? out.do.monthly : [];
    const at = new Map(monthlyBoxes(out).map((b, i) => [b.id, i]));
    let added = false;
    for (const b of monthlyBoxes(src)) {
      if (!want.has(b.id)) continue;
      const i = at.get(b.id);
      if (i === undefined) {
        list.push(structuredClone(b.box));
        added = true;
      } else list[i] = structuredClone(b.box);
    }
    if (added) list.sort((a, b) => monthOrder(a)[0] - monthOrder(b)[0] || monthOrder(a)[1] - monthOrder(b)[1]);
    out.do = { ...(isObject(out.do) ? out.do : {}), monthly: list };
  }
  return out;
}

export interface BlockRestoreInput {
  /** 그 시점 내용(출처 행의 before 또는 after) */
  point: LooseJson;
  /** 출처 행 자체가 바꾼 구역·상자(기본 선택 표시) — touchedBlocks(row.before, row.after) */
  touched: BlockTouch[];
  /** 기준 내용: 작성 중 작성본 data 또는 지금 원장 */
  current: LooseJson;
  /** 지금 원장(식별 값·고정 영역·구조 검사 기준) */
  ledger: { data: LooseJson; locked: boolean };
  /** 실행 때만 */
  pick?: RestorePick;
}

export type BlockRestorePlan =
  | { ok: true; blocks: RestoreBlock[]; /** pick이 있을 때만: 쓸 내용과 실제로 옮긴 구역 이름(월별은 「▣ 월별 실적(3월·4월)」) */ data?: LooseJson; applied?: string[] }
  | { ok: false; code: Extract<RestoreStop, "empty" | "identity" | "same" | "invalid">; reason: string };

const stop = (code: "empty" | "identity" | "same", reason = RESTORE_STOP_MESSAGE[code]): BlockRestorePlan => ({ ok: false, code, reason });

/** 월별 실적 구역: 그 시점에 있던 상자 가운데 지금과 다른 것(바뀜·지금 없음) + 그 뒤에 생겨 그대로 두는 상자. 다른 상자가 없으면 null */
function monthlyBlock(current: LooseJson, point: LooseJson, label: string, touched: BlockTouch | undefined): RestoreBlock | null {
  const now = new Map(monthlyBoxes(current).map((b) => [b.id, b]));
  const then = monthlyBoxes(point);
  const touchedPeriods = new Set(touched?.boxes ?? []);
  const boxes: RestoreBox[] = [];
  for (const b of then) {
    const cur = now.get(b.id);
    if (cur && canonicalJson(cur.box) === canonicalJson(b.box)) continue;
    // 상자 하나끼리 비교(카드 전체로 비교하면 추가한 상자 때문에 뒤 상자 번호가 밀려 다 바뀐 것처럼 보임)
    const { changes, more } = capped(diffCards({ do: { monthly: [cur?.box ?? {}] } }, { do: { monthly: [b.box] } }));
    boxes.push({ id: b.id, period: b.period, state: cur ? "changed" : "missing", touched: touchedPeriods.has(b.period), changes, more });
  }
  if (!boxes.length) return null;
  const thenIds = new Set(then.map((b) => b.id));
  const kept = unique([...now.values()].filter((b) => !thenIds.has(b.id)).map((b) => b.period));
  return { key: "monthly", label, state: "ready", touched: Boolean(touched), changes: [], more: 0, boxes, kept };
}

/**
 * 고른 출처 시점(point)을 기준 내용(current)에 구역 단위로 되살려도 되나 + (pick이 있으면) 쓸 내용.
 * 판정 순서: 빈 내용 → 식별 값(지금 원장과 같아야) → 구역별 비교(지금과 같은 구역은 뺌 — 잠긴 카드의 고정 영역은 맞추기 전 값으로 비교해 locked로 보임)
 * → ready 0개면 same → (pick) 고를 수 있는 구역·상자만 남김(모르는 키·없는 상자·잠긴 구역은 무시, 남는 게 없으면 거절) → applyBlocks → recomputeDerived
 * → 잠김이면 withFixedFrom(원장 값) → checkEditable(원장, data) → 지금과 같으면 same
 */
export function planBlockRestore(input: BlockRestoreInput): BlockRestorePlan {
  const { point, touched, current, ledger, pick } = input;
  if (!isObject(point) || !Object.keys(point).length) return stop("empty");
  const now: LooseJson = isObject(ledger.data) ? ledger.data : {};
  if (IDENTITY.some((k) => point[k] !== now[k])) return stop("identity");
  const fixed = new Set(ledger.locked ? fixedSectionsOf(now) : []);
  const touchedOf = new Map(touched.map((t) => [t.key, t]));
  const blocks: RestoreBlock[] = [];
  for (const { key, label } of syncBlocksOf(now)) {
    if (key === "monthly") {
      const b = monthlyBlock(current, point, label, touchedOf.get(key));
      if (b) blocks.push(b);
      continue;
    }
    if (canonicalJson(blockSlice(current, key)) === canonicalJson(blockSlice(point, key))) continue;
    const { changes, more } = capped(diffCards(current, applyBlocks(current, point, { blocks: [key], boxes: [] })));
    blocks.push({ key, label, state: fixed.has(key) ? "locked" : "ready", touched: touchedOf.has(key), changes, more });
  }
  const ready = blocks.filter((b) => b.state === "ready");
  if (!ready.length) return blocks.length ? stop("same", "지금과 다른 구역이 확정된 고정 영역뿐입니다 — 고정 영역은 성과관리팀만 바꿉니다.") : stop("same");
  if (!pick) return { ok: true, blocks };

  const readyKeys = new Set(ready.map((b) => b.key));
  const monthly = ready.find((b) => b.key === "monthly");
  const boxIds = new Set((monthly?.boxes ?? []).map((b) => b.id));
  const chosen: RestorePick = {
    blocks: unique(pick.blocks).filter((k) => k !== "monthly" && readyKeys.has(k as BlockKey)) as BlockKey[],
    boxes: unique(pick.boxes).filter((id) => boxIds.has(id)),
  };
  if (!chosen.blocks.length && !chosen.boxes.length) return { ok: false, code: "invalid", reason: "되살릴 구역을 하나 이상 골라 주세요." };
  let data = recomputeDerived(applyBlocks(current, point, chosen));
  if (ledger.locked) data = withFixedFrom(data, now);
  const problem = checkEditable(now, data);
  if (problem) return { ok: false, code: "invalid", reason: `그 내용을 작성본에 쓸 수 없습니다(${problem}).` };
  if (canonicalJson(data) === canonicalJson(ledger.locked ? withFixedFrom(current, now) : current)) return stop("same", "고른 구역이 지금 내용과 같습니다.");
  const periods = unique((monthly?.boxes ?? []).filter((b) => chosen.boxes.includes(b.id)).map((b) => b.period));
  const applied: string[] = [];
  for (const { key, label } of syncBlocksOf(now)) {
    if (key === "monthly") {
      if (periods.length) applied.push(`${label}(${periods.join("·")})`);
    } else if (chosen.blocks.includes(key)) applied.push(label);
  }
  return { ok: true, blocks, data, applied };
}
