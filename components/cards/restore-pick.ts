// 구역 되살리기 화면의 순수 도우미(입출력 없음) — 이력 행 칩, 기본 선택·고른 것 → RestorePick, 안내·단추·확인 창 글.
// 계약은 lib/cards/restore-types.ts(타입만). 구역 이름은 서버가 준 label만 씀(화면에 구역 목록 상수를 두지 않음 — 트랙으로 모양을 가르지 않게)
import type { BlockKey } from "../../lib/cards/hwp/sync.ts";
import type { BlockTouch, RestoreBlock, RestorePick, RestoreSource, RestoreTarget } from "../../lib/cards/restore-types.ts";
import type { RevertSide } from "../../lib/cards/revert.ts";
import type { AskStep } from "../ui/confirm-dialog";

/** 월별 실적 구역 열쇠(계약: 월별은 RestorePick.blocks가 아니라 boxes로만 고름) */
const MONTHLY: BlockKey = "monthly";

/** 상자별로 고르는 구역(월별 실적)인가 */
export const isMonthly = (b: { key: BlockKey }): boolean => b.key === MONTHLY;

/** 칩·확인 창의 구역 글 — 월별 실적은 「▣ 월별 실적(3월·4월)」 */
export function blockText(label: string, boxes?: string[]): string {
  return boxes?.length ? `${label}(${boxes.join("·")})` : label;
}

/** 이력 행 칩은 이만큼까지, 넘으면 「외 N」 */
export const CHIP_MAX = 4;

/** 이력 행의 바뀐 구역 칩 줄 */
export function chipRow(blocks: BlockTouch[]): { shown: string[]; rest: number } {
  const all = blocks.map((b) => blockText(b.label, b.boxes));
  return { shown: all.slice(0, CHIP_MAX), rest: Math.max(0, all.length - CHIP_MAX) };
}

export const EMPTY_PICK: RestorePick = { blocks: [], boxes: [] };

/** 전체 선택: 고를 수 있는(ready) 구역 + 그 안의 모든 월별 상자. 잠긴(locked) 구역은 빠짐 */
export function allPick(blocks: RestoreBlock[]): RestorePick {
  const out: RestorePick = { blocks: [], boxes: [] };
  for (const b of blocks) {
    if (b.state !== "ready") continue;
    if (isMonthly(b)) out.boxes.push(...(b.boxes ?? []).map((x) => x.id));
    else out.blocks.push(b.key);
  }
  return out;
}

/** 기본 선택: 고른 기록이 바꾼(touched) 고를 수 있는 구역·상자만. 바꾼 것이 없으면 빈 선택 */
export function defaultPick(blocks: RestoreBlock[]): RestorePick {
  const out: RestorePick = { blocks: [], boxes: [] };
  for (const b of blocks) {
    if (b.state !== "ready") continue;
    if (isMonthly(b)) out.boxes.push(...(b.boxes ?? []).filter((x) => x.touched).map((x) => x.id));
    else if (b.touched) out.blocks.push(b.key);
  }
  return out;
}

/** 고른 것 가운데 지금 목록에서도 고를 수 있는 것만(낡음 뒤 다시 불러올 때·실행 직전 확인) */
export function pickWithin(pick: RestorePick, blocks: RestoreBlock[]): RestorePick {
  const all = allPick(blocks);
  return { blocks: pick.blocks.filter((k) => all.blocks.includes(k)), boxes: pick.boxes.filter((id) => all.boxes.includes(id)) };
}

/** 고른 수(체크한 상자 수 — 월별은 상자마다 하나) */
export const pickCount = (pick: RestorePick): number => pick.blocks.length + pick.boxes.length;

export function toggleBlock(pick: RestorePick, key: BlockKey): RestorePick {
  return { ...pick, blocks: pick.blocks.includes(key) ? pick.blocks.filter((k) => k !== key) : [...pick.blocks, key] };
}

export function toggleBox(pick: RestorePick, id: string): RestorePick {
  return { ...pick, boxes: pick.boxes.includes(id) ? pick.boxes.filter((x) => x !== id) : [...pick.boxes, id] };
}

/** 고른 구역 이름(미리보기 순서 = 카드 양식 순서). 월별은 고른 상자의 기간을 괄호로 */
export function pickLabels(blocks: RestoreBlock[], pick: RestorePick): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (isMonthly(b)) {
      const periods = (b.boxes ?? []).filter((x) => pick.boxes.includes(x.id)).map((x) => x.period);
      if (periods.length) out.push(blockText(b.label, periods));
    } else if (pick.blocks.includes(b.key)) out.push(b.label);
  }
  return out;
}

/** 이력 행 단추 글 — 원장 이력은 「수정」, 작성본 기록은 「기록」 */
export function restoreRowLabels(kind: RestoreSource["kind"]): Record<RevertSide, string> {
  const w = kind === "ledger" ? "수정" : "기록";
  return { before: `이 ${w} 전 내용에서 되살리기`, after: `이 ${w} 직후 내용에서 되살리기` };
}

/** 구역·상자 딱지: 고른 기록이 바꾼 것(기본 선택) */
export const touchedTag = (kind: RestoreSource["kind"]): string => (kind === "ledger" ? "이 수정이 바꿈" : "이 기록이 바꿈");

/** 월별 상자 딱지 */
export const BOX_STATE = { changed: "바뀜", missing: "지금 없음(되살리면 추가)" } as const;

/** 잠긴 구역 딱지·설명 */
export const LOCKED_TAG = "확정된 고정 영역";
export const LOCKED_TITLE = "확정된 고정 영역 — 성과관리팀만 바꿉니다.";

/** 그 시점 뒤에 생겨 그대로 두는 월별 상자 안내 */
export const keptNote = (kept: string[]): string => `그 뒤에 생긴 상자(${kept.join("·")})는 그대로 둡니다.`;

/** 미리보기 뒤 작성본·원장이 바뀌어 다시 불러왔을 때 */
export const STALE_RESTORE = "그사이 작성본(또는 원장)이 바뀌었습니다. 구역을 새로 불러왔으니 확인한 뒤 다시 되살려 주세요.";

const SIDE: Record<RevertSide, string> = { before: "전", after: "직후" };

/** 구역 목록 위 안내 한 줄(대상별). at·summary는 미리보기가 준 출처 글 그대로 */
export function restoreIntro(target: RestoreTarget, source: { at: string; summary: string }, side: RevertSide): string {
  const head = `${source.at} 「${source.summary}」 ${SIDE[side]} 내용과`;
  return target === "draft"
    ? `${head} 지금 작성본이 다른 구역입니다. 고른 구역만 그때 내용으로 바뀌고 원장은 그대로입니다.`
    : `${head} 지금 원장이 다른 구역입니다. 고른 구역만 그때 내용으로 넣은 새 작성본을 시작합니다. 원장에는 「확정(원장 반영)」을 눌러야 반영됩니다.`;
}

/** 아래 주 단추 글 */
export function restoreButtonLabel(target: RestoreTarget, n: number): string {
  return target === "draft" ? `고른 구역을 작성본에 되살리기(${n})` : `고른 구역으로 새 작성본 시작(${n})`;
}

/** 확인 창 한 단계(useAsk) — 본문 첫 문단은 고른 구역 이름 */
export function restoreAsk(target: RestoreTarget, labels: string[]): AskStep {
  const list = labels.join(" · ");
  return target === "draft"
    ? {
        title: "고른 구역을 그때 내용으로 되살릴까요?",
        body: [list, "지금 작성 중인 작성본의 이 구역만 바뀝니다. 원장은 그대로입니다.", "되살린 일도 작성본 기록에 남아 다시 되돌릴 수 있습니다."],
        confirmLabel: "되살리기",
      }
    : {
        title: "고른 구역으로 새 작성본을 시작할까요?",
        body: [list, "지금 원장 내용에 이 구역만 그때 내용으로 넣은 작성본을 만듭니다.", "확인한 뒤 「확정(원장 반영)」을 눌러야 원장에 반영됩니다."],
        confirmLabel: "새 작성본 시작",
      };
}
