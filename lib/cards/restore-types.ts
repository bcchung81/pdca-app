// 카드 구역 되살리기 계약(타입만 — 서버 액션·순수 로직·화면 공용). 값 import 금지(클라이언트 묶음에 렌더러가 들어가지 않게)
import type { CardChange } from "./diff.ts";
import type { BlockKey } from "./hwp/sync.ts";
import type { RevertSide } from "./revert.ts";

/** 출처: 작성본 기록(card_version_edits) 또는 원장 이력(card_edits) 한 행의 한쪽 — after = 그 기록 직후, before = 그 기록 전 */
export interface RestoreSource {
  kind: "draft" | "ledger";
  id: number;
  side: RevertSide;
}

/** 기록 한 행이 바꾼 구역(그 행의 before → after). 이력 목록의 칩 */
export interface BlockTouch {
  key: BlockKey;
  label: string;
  /** 월별 실적만: 바뀐·생긴·없어진 상자의 기간 글(「3월」) — 칩에 「▣ 월별 실적(3월·4월)」 */
  boxes?: string[];
}

/** 대상: draft = 지금 작성 중인 작성본에 넣음, new = 새 작성본을 시작(base = 지금 원장) */
export type RestoreTarget = "draft" | "new";

/** 통째로 막는 까닭 */
export type RestoreStop = "role" | "submitted" | "retired" | "missing" | "empty" | "identity" | "sync" | "same" | "invalid";

/** 월별 실적 상자 한 개(그 시점에 있던 상자 가운데 지금과 다른 것만 옴) */
export interface RestoreBox {
  /** 상자 열쇠: 기간 정규화 + 같은 기간 안 차례(「3월#0」) — restoreCardBlocks에 그대로 돌려보냄 */
  id: string;
  /** 화면용 기간 글 */
  period: string;
  /** changed = 지금도 있는데 내용이 다름, missing = 지금은 없음(되살리면 추가) */
  state: "changed" | "missing";
  /** 고른 기록이 이 상자를 바꿨나(기본 선택) */
  touched: boolean;
  /** 지금(before) → 되살릴 내용(after) */
  changes: CardChange[];
  more: number;
}

/** 구역 한 개 */
export interface RestoreBlock {
  key: BlockKey;
  label: string;
  /** ready = 고를 수 있음, locked = 지금과 다르지만 확정된 고정 영역(못 고름). 지금과 같은 구역은 목록에 안 옴 */
  state: "ready" | "locked";
  /** 고른 기록이 이 구역을 바꿨나(기본 선택) */
  touched: boolean;
  /** 지금(before) → 되살릴 내용(after). 월별 실적은 비우고 boxes에 */
  changes: CardChange[];
  more: number;
  /** 월별 실적만 */
  boxes?: RestoreBox[];
  /** 월별 실적만: 그 시점 뒤에 생겨 그대로 두는 상자의 기간 글 */
  kept?: string[];
}

/** 고른 것. 월별 실적은 blocks에 넣지 않고 boxes(상자 열쇠)로만 */
export interface RestorePick {
  blocks: BlockKey[];
  boxes: string[];
}

/** 미리보기를 본 때의 대상·개정 번호(draft면 작성본 rev, new면 원장 data_rev) — 실행 때 다르면 거절 */
export interface RestoreExpect {
  target: RestoreTarget;
  rev: number;
}

export type RestorePreview =
  | {
      ok: true;
      expect: RestoreExpect;
      /** 출처 한 줄(안내 문구용) — 「2026-11-26 14:05」·원래 요약 */
      at: string;
      summary: string;
      /** 대상 작성본의 달 글(「11월」 — new면 이번 달) */
      month: string;
      /** 지금과 다른 구역만(카드 양식 순서). ready가 하나도 없으면 ok: false(code same)로 옴 */
      blocks: RestoreBlock[];
    }
  | { ok: false; code: RestoreStop; message: string };

export type RestoreResult =
  | {
      ok: true;
      message: string;
      /** 반영 뒤 작성본 내용·개정 번호·작성본 id(편집기 reset에) */
      data: Record<string, unknown>;
      rev: number;
      versionId: number;
      /** 새 작성본을 시작했나 */
      started: boolean;
      /** 되살린 내용에만 있는 그림의 서명 주소 */
      imageUrls: Record<string, string>;
    }
  | { ok: false; message: string; /** 낡음(개정 번호 다름·대상 바뀜) — 화면은 미리보기를 다시 부름 */ stale?: boolean };
