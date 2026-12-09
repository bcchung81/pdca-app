// 「집필 뒤 재료가 바뀜」 알림(순수 — 핸드오프 D6): 평가구분 지표 초안이 쓸 때 남긴 근거(spec.sources의 자료 파일·읽은 판, spec.ev의 매칭 원장 data_rev·설정 쪽수·지침 해시·평가내용별 대주제·쪽)와
// 지금 값을 견줘 바뀐 것을 갈래마다 한 줄씩 냄. 참고 등급(앞머리 「재료 바뀜」 — lib/reports/warning-levels.ts WARNING_HEADS). 초안 글은 바꾸지 않음.
// 확정본이 근거로 쓴 파일은 DB가 지우기를 막고(20261123140000), 그 밖의 재료(매칭·쪽수·지침·원장)는 막지 않고 이 알림만 띄움.
// 지금 값 읽기는 app/(app)/evals/prepare-unit.ts loadUnitChanges(사용자 권한).

import type { EvDraftItem } from "../reports/draft-recount.ts";
import type { ReportSectionSpec } from "../reports/section.ts";

/** 알림 앞머리 */
export const CHANGED_HEAD = "재료 바뀜";

/** 지금 값(읽기는 부르는 쪽) */
export interface UnitNow {
  /**
   * 근거 목록에 있는 자료 파일 중 지금 있는 것(없으면 지워짐) — stamp = 읽은 판(prepare-unit.ts fileStamp), aiExcluded = 지금 「AI에 보내지 않음」,
   * outOfScope = 지금 범위(unit_ids — lib/evals/scope.ts)에 이 지표가 없음, evidence = 지금 칸으로 본 숫자 근거 여부(materialIsEvidence — 없으면 그 갈래를 건너뜀)
   */
  files: ReadonlyArray<{ id: string; name: string; stamp: string; aiExcluded?: boolean; outOfScope?: boolean; evidence?: boolean }>;
  /** 지금 확정 매칭 원장(rpc eval_card_ledgers — 보관 과제는 안 옴) */
  ledgers: ReadonlyArray<{ id: string; taskNo: string; title: string; dataRev: number }>;
  /** 지금 설정 쪽수 */
  pages: number | null;
  /** 지금 지침 해시(lib/evals/guide.ts guideHash — 비면 빈 글) */
  guides: { kind: string; unit: string };
  /** 지금 평가내용별 대주제·쪽(evItemsMeta — 없으면 그 갈래를 건너뜀) */
  items?: readonly EvDraftItem[];
  /**
   * 범위 안 자료 파일(근거 목록 밖도 — 「집필 뒤 올린 파일」 줄, 2026-12-07 결정 3 C). evidence = 요청 때 숫자 근거(materialIsEvidence), createdAt = 올린 때.
   * 없으면(또는 draftAt이 없으면) 그 갈래를 건너뜀
   */
  uploads?: ReadonlyArray<{ id: string; name: string; createdAt: string; evidence: boolean }>;
  /** 초안을 쓴 때(구성안대로 쓴 초안은 outline_approved_at, 아니면 updated_at) */
  draftAt?: string | null;
}

/** 「집필 뒤 올린 파일」 줄 머리(자료 창이 이 줄이 있으면 「자료 반영 고치기」 안내를 붙임 — isUploadedLine) */
const UPLOADED = "집필 뒤 올린 파일";
export const isUploadedLine = (line: string) => line.startsWith(`${CHANGED_HEAD}: ${UPLOADED} `);

/** 평가내용별 대주제·쪽 기록(초안 spec.ev.items·지금 값 공용 — 빈 대주제는 빼고, 쪽이 없으면 열쇠 없음) */
export function evItemsMeta(evals: ReadonlyArray<{ no: number; pages: number | null; themes: readonly string[] }>): EvDraftItem[] {
  return evals.map((e) => ({ no: e.no, ...(e.pages !== null ? { pages: e.pages } : {}), themes: e.themes.map((t) => t.trim()).filter(Boolean) }));
}

/** 이름 목록 한 줄(앞 5개, 나머지는 「외 N건」) */
const names = (xs: readonly string[]) => `${xs.slice(0, 5).join(" · ")}${xs.length > 5 ? ` 외 ${xs.length - 5}건` : ""}`;
const taskName = (l: { taskNo: string; title: string }) => `${l.taskNo} ${l.title.length > 24 ? `${l.title.slice(0, 24)}…` : l.title}`.trim();

/**
 * 바뀐 재료 줄(갈래 순서: 지운 파일 → AI 제외로 바뀐 파일 → 범위에서 빠진 파일(AI 제외가 아닌 것) → 다시 읽은 파일 → 숫자 근거 여부가 바뀐 파일(AI 제외·범위 밖이 아닌 것) → 집필 뒤 올린 파일(범위 안·숫자 근거·근거 목록 밖) → 원장 고침 → 매칭 빠짐 → 새 매칭 → 쪽수 → 평가내용 대주제 → 평가내용 쪽 → 평가구분 공통 지침 → 지표 지침). 바뀐 것이 없으면 빈 목록.
 * spec.ev가 없는 초안(근거 기록 전)은 대조하지 않음. 쓸 때 기록이 없는 칸(stamp·evidence·pages·guides·items)은 그 갈래를 건너뜀(items는 양쪽에 있는 평가내용 번호만 견줌)
 */
export function changedLines(spec: ReportSectionSpec, now: UnitNow): string[] {
  const ev = spec.ev;
  if (!ev) return [];
  const out: string[] = [];
  const line = (body: string) => out.push(`${CHANGED_HEAD}: ${body}`);
  // 자료 파일
  const saved = (spec.sources ?? []).filter((s) => s.kind === "eval");
  const fileNow = new Map(now.files.map((f) => [f.id, f]));
  const gone = saved.filter((s) => !fileNow.has(s.id));
  const excluded = saved.filter((s) => fileNow.get(s.id)?.aiExcluded === true);
  const outScope = saved.filter((s) => fileNow.get(s.id)?.outOfScope === true && !fileNow.get(s.id)!.aiExcluded);
  const reread = saved.filter((s) => s.stamp !== undefined && fileNow.has(s.id) && !fileNow.get(s.id)!.aiExcluded && !fileNow.get(s.id)!.outOfScope && fileNow.get(s.id)!.stamp !== s.stamp);
  if (gone.length) line(`근거 파일 ${gone.length}건이 지워졌습니다 — ${names(gone.map((s) => `「${s.name}」`))}(다시 셀 때 그 파일의 숫자는 근거에서 빠짐).`);
  if (excluded.length) line(`근거 파일 ${excluded.length}건이 AI 제외로 바뀌었습니다 — ${names(excluded.map((s) => `「${fileNow.get(s.id)!.name}」`))}(다음 요청에 넣지 않고, 다시 셀 때 그 파일의 숫자는 근거에서 빠짐).`);
  if (outScope.length) line(`근거 파일 ${outScope.length}건이 이 지표 범위에서 빠졌습니다 — ${names(outScope.map((s) => `「${fileNow.get(s.id)!.name}」`))}(다음 요청에 넣지 않고, 다시 셀 때 그 파일의 숫자는 근거에서 빠짐).`);
  const flipped = saved.filter((s) => {
    const f = fileNow.get(s.id);
    return s.evidence !== undefined && f?.evidence !== undefined && !f.aiExcluded && !f.outOfScope && f.evidence !== s.evidence;
  });
  const was = (b: boolean) => (b ? "근거" : "근거 아님");
  if (reread.length) line(`근거 파일 ${reread.length}건을 집필 뒤 다시 읽었습니다 — ${names(reread.map((s) => `「${fileNow.get(s.id)!.name}」`))}(읽은 글이 달라졌을 수 있음).`);
  if (flipped.length) line(`근거 파일 ${flipped.length}건의 숫자 근거 여부가 집필 뒤 바뀌었습니다(다시 셀 때 그 파일의 숫자가 근거에서 빠지거나 더해짐) — ${names(flipped.map((s) => `「${fileNow.get(s.id)!.name}」(${was(s.evidence!)} → ${was(!s.evidence)})`))}.`);
  if (now.uploads && now.draftAt) {
    const used = new Set(saved.map((s) => s.id));
    const after = Date.parse(now.draftAt);
    const fresh = now.uploads.filter((f) => f.evidence && !used.has(f.id) && Date.parse(f.createdAt) > after);
    if (fresh.length) line(`${UPLOADED} ${fresh.length}건 — 「자료 반영 고치기」로 반영합니다: ${names(fresh.map((f) => `「${f.name}」`))}.`);
  }
  // 매칭 원장
  const ledgerNow = new Map(now.ledgers.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const cards = ev.cards.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  const revised = cards.flatMap((c) => {
    const l = ledgerNow.get(c.id);
    return l && l.dataRev !== c.rev ? [`${taskName(l)}(판 ${c.rev} → ${l.dataRev})`] : [];
  });
  const dropped = cards.filter((c) => !ledgerNow.has(c.id));
  const added = now.ledgers.filter((l) => !seen.has(l.id));
  if (revised.length) line(`집필 뒤 원장이 고쳐진 매칭 과제 ${revised.length}건 — ${names(revised)}.`);
  if (dropped.length) line(`집필 때 쓴 매칭 과제 ${dropped.length}건이 지금 확정 매칭에 없습니다(매칭을 풀었거나 과제를 보관함).`);
  if (added.length) line(`집필 뒤 새로 확정한 매칭 과제 ${added.length}건이 초안에 없습니다 — ${names(added.map(taskName))}.`);
  // 설정
  if (ev.pages !== undefined && (now.pages ?? null) !== ev.pages) line(now.pages === null ? `${ev.pages}쪽이던 배정 쪽수가 없어졌습니다.` : `배정 쪽수가 ${ev.pages}쪽에서 ${now.pages}쪽으로 바뀌었습니다.`);
  if (ev.items && now.items) {
    const nowItems = new Map(now.items.map((it) => [it.no, it]));
    const pairs = ev.items.flatMap((was) => {
      const is = nowItems.get(was.no);
      return is ? [{ was, is }] : [];
    });
    const themed = pairs.filter(({ was, is }) => was.themes.join("\u0000") !== is.themes.join("\u0000")).map(({ was }) => was.no);
    const paged = pairs.filter(({ was, is }) => (was.pages ?? null) !== (is.pages ?? null));
    const pg = (p: number | undefined) => (p === undefined ? "없음" : `${p}쪽`);
    if (themed.length) line(`평가내용 ${themed.join("·")}의 대주제가 집필 뒤 바뀌었습니다(구성안을 다시 짜면 새 대주제로 나눔).`);
    if (paged.length) line(`평가내용별 쪽이 집필 뒤 바뀌었습니다 — ${names(paged.map(({ was, is }) => `평가내용 ${was.no} ${pg(was.pages)} → ${pg(is.pages)}`))}.`);
  }
  if (ev.guides?.kind !== undefined && ev.guides.kind !== now.guides.kind) line("평가구분 공통 지침이 집필 뒤 바뀌었습니다.");
  if (ev.guides?.unit !== undefined && ev.guides.unit !== now.guides.unit) line("지표 작성 지침이 집필 뒤 바뀌었습니다.");
  return out;
}
