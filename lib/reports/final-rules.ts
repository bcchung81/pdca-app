// 경평 초안 최종본 — 입출력 없는 규칙(설계 docs/plan/경평초안-최종본-설계.md D2·D6·D8): 잠금 문구(DB 트리거 글과 글자까지 같음 — 20261214100000)·
// 올릴 파일 이름·저장 경로 검사·그림 폴더·내려받기 머리. 서버 읽기는 final-queries.ts, 서버 액션은 app/(app)/reports/cards/final-actions.ts

import type { FinalFormat } from "./final/read.ts";

/** 활성 최종본이 있는 과제의 초안 쓰기 거절(D2 — DB guard_card_report_draft 글 그대로) */
export const FINAL_DRAFT_LOCKED_MSG = "최종본이 올라간 과제입니다 — 최종본을 내린 뒤 초안을 고칠 수 있습니다";
/** 제출·승인 중 부서의 최종본 올리기·내리기 거절(D6 — DB guard_card_report_final 글 그대로) */
export const FINAL_SUBMIT_LOCKED_MSG = "제출한 보고서의 과제입니다 — 제출을 취소한 뒤 최종본을 올리거나 내릴 수 있습니다";

/** DB 오류 글이 최종본 초안 잠금인가(서버 확인 뒤 최종본이 올라간 경합 — 트리거가 거절) */
export const isFinalLockError = (message: string | null | undefined): boolean => Boolean(message?.includes(FINAL_DRAFT_LOCKED_MSG));

/** 올릴 파일 이름 → 형식(.hwpx·.hwp, 대소문자 무시). 그 밖은 null */
export function finalExtOf(name: string): FinalFormat | null {
  const m = /\.(hwpx|hwp)$/i.exec(name.trim());
  return m ? (m[1].toLowerCase() as FinalFormat) : null;
}

/**
 * 저장 경로가 올리기 시작 때 서버가 만든 모양인지: `{cards.uid}/{randomUUID()}.{hwpx|hwp}`.
 * 앞부분만 보면 `uid/../다른-uid/…`·그림 폴더 안 경로로 다른 파일을 최종본으로 등록할 수 있음(카드 자료 isMaterialPath와 같은 검사)
 */
export function isFinalPath(uid: string, path: string): boolean {
  return /^[0-9a-f-]{36}$/.test(uid) && path.startsWith(`${uid}/`) && /^[0-9a-f-]{36}\.(hwpx|hwp)$/.test(path.slice(uid.length + 1));
}

/** 그림 폴더 = 원본 경로에서 확장자를 뺀 것(lib/storage/orphans.ts finalReferenced와 같은 규칙) */
export const finalImageFolder = (storagePath: string): string => storagePath.replace(/\.[^./]+$/, "");

/** 내려받기 머리: 형식별 종류·원래 파일 이름(따옴표 이름은 ASCII 대체)·저장 안 함 */
export function finalDownloadHeaders(format: FinalFormat, fileName: string): Record<string, string> {
  return {
    "content-type": format === "hwpx" ? "application/hwp+zip" : "application/x-hwp",
    "content-disposition": `attachment; filename="report-final.${format}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "cache-control": "private, no-store",
  };
}
