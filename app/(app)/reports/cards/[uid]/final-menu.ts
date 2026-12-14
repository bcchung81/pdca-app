// 과제별 초안 더보기 메뉴의 최종본 항목(순수 — 2026-12-14 docs/plan/경평초안-최종본-설계.md §3.5, D2·D4·D5·D6·D10).
// 기존 메뉴(derive.ts menuOf)는 고치지 않고 그 결과에 더함 — 최종본도 이력도 없고 올릴 수 없으면(write false) 예전 메뉴에 작업용 내려받기만 더해짐.

import type { MenuItem } from "../../../../../components/reports/draft-workspace";

/** 최종본이 있을 때 오른쪽 대화·화면 머리에 보이는 한 줄(서버도 막음 — final-rules.ts FINAL_DRAFT_LOCKED_MSG) */
export const FINAL_LOCK_NOTE = "최종본이 올라가 있어 초안을 고칠 수 없습니다 — 최종본을 내리면 다시 고칠 수 있습니다";

export interface FinalMenuInput {
  uid: string;
  /** 초안(spec)이 있음 — 올리기 조건(D5) */
  hasSpec: boolean;
  /** 활성 최종본(없으면 null) */
  final: { fileName: string } | null;
  /** 올린 판 수(내린 판 포함 — 이력 항목) */
  versions: number;
  /** 올리기·내리기 권한(과제 쓰기 권한자, 부서 화면 보기·열람 전용·보관 과제는 false — D4) */
  write: boolean;
  /** 올리기·내리기가 막힌 까닭(부서의 보고서 제출·승인 중 — D6). 있으면 항목을 끄고 까닭을 보임 */
  blocked: string | null;
}

/**
 * menuOf 결과에 최종본 항목을 더함: 「HWPX 내려받기」(화면 그대로) 바로 뒤에 작업용 내려받기(사업 조판 자리 모양 사본 — slot)·올리기,
 * 활성 최종본이 있으면 「HWPX 내려받기」는 올린 원본(/final)으로 바뀌고 내리기, 판이 하나라도 있으면 이력.
 * 「HWPX 내려받기」 항목이 없으면(초안 없음) 글꼴 안내 앞에 붙임
 */
export function withFinalMenu(menu: MenuItem[], o: FinalMenuInput): MenuItem[] {
  const at = menu.findIndex((it) => it.dom);
  const hwpx = at >= 0 ? menu[at] : null;
  const blocked = o.blocked ?? undefined;
  const items: MenuItem[] = [];
  if (o.final) items.push({ href: `/reports/cards/${o.uid}/final`, label: "HWPX 내려받기", hint: `올린 최종본 원본 그대로 — ${o.final.fileName}`, download: true });
  else if (hwpx) items.push(hwpx);
  if (hwpx?.dom) items.push({ href: hwpx.href, label: "최종본 작업용 HWPX 내려받기", hint: "사업 조판 자리 모양 그대로 — 한글에서 다듬어 최종본으로 올림", dom: { ...hwpx.dom, fallback: null }, slot: true });
  if (o.write && o.hasSpec) items.push({ href: "", act: "final-upload", label: "최종본 올리기", hint: o.final ? "새 판으로 바꿈 — 지금 최종본은 이력에 남음" : "한글에서 저장한 HWPX·HWP — 올리면 초안이 잠김", blocked });
  if (o.write && o.final) items.push({ href: "", act: "final-withdraw", label: "최종본 내리기", hint: "내리면 초안을 다시 고칠 수 있음", blocked });
  if (o.versions > 0) items.push({ href: "", act: "final-history", label: "최종본 이력", hint: `올린 판 ${o.versions}개 — 판마다 내려받기` });
  if (!items.length) return menu;
  // 「HWPX 내려받기」 자리(없으면 마지막 글꼴 안내 앞)에 끼움
  const pos = at >= 0 ? at : Math.max(0, menu.length - 1);
  return [...menu.slice(0, pos), ...items, ...menu.slice(at >= 0 ? at + 1 : pos)];
}
