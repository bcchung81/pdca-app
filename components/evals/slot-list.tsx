"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type MatchDecision, setEvalMatch } from "../../app/(app)/evals/match-actions";
import { type Candidate, type SearchCard, type SlotView, searchCards } from "../../app/(app)/evals/settings/match-model.ts";
import { Tag, T } from "../ui/kit";

const man = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)}만 자` : `${n.toLocaleString("ko-KR")}자`);

function CandidateRow({ unitId, c, canEdit, busy, onDecide }: { unitId: string; c: Candidate; canEdit: boolean; busy: boolean; onDecide: (c: Candidate, d: MatchDecision) => void }) {
  const done = c.status === "confirmed" || c.status === "rejected";
  return (
    <li className="flex min-w-0 flex-col gap-1 border-b border-row-line px-3 py-2.5 last:border-b-0">
      <div className="flex min-w-0 items-center gap-2">
        {c.rank !== null && (
          <span className="shrink-0 font-mono text-xs text-muted-2" title="추천 순위">
            {c.rank}위
          </span>
        )}
        <span className="shrink-0 font-mono text-xs text-muted-2">{c.taskNo}</span>
        <span className="min-w-0 truncate text-ui font-medium text-navy" title={c.title}>
          {c.title}
        </span>
        <span className="hidden shrink-0 truncate text-xs text-muted-2 md:inline md:max-w-[140px]" title={c.team}>
          {c.team}
        </span>
        {c.status === "confirmed" && <Tag tone="solid">확정</Tag>}
        {c.status === "rejected" && <Tag>제외</Tag>}
        {c.origin === "recommended" && <Tag tone="link" title="글자 겹침으로 낸 추천입니다 — 눌러서 확정하기 전에는 재료가 아닙니다">추천</Tag>}
        {c.status === "auto" && c.fromAuto && <Tag tone="handoff" title="회신·규칙으로 들어온 초기 후보입니다 — 확정하기 전에는 재료가 아닙니다">회신 후보</Tag>}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {canEdit &&
            (done ? (
              <button type="button" disabled={busy} onClick={() => onDecide(c, "undo")} className={T.btnSm} aria-label={`${c.title} 되돌리기`}>
                되돌리기
              </button>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => onDecide(c, "confirm")} className={T.btnPrimarySm} aria-label={`${c.title} 확정`}>
                  확정
                </button>
                <button type="button" disabled={busy} onClick={() => onDecide(c, "reject")} className={T.btnSm} aria-label={`${c.title} 제외`}>
                  제외
                </button>
              </>
            ))}
        </span>
      </div>
      {(c.terms.length > 0 || c.basis) && (
        <p className="ml-0 min-w-0 text-xs leading-5 break-keep text-muted-2">
          {c.terms.length > 0 && <span className="mr-2">겹친 낱말: {c.terms.join(" · ")}</span>}
          {c.basis && <span>{c.basis}</span>}
        </p>
      )}
      <span className="sr-only">
        {unitId} 과제 {c.taskNo} 원장 {man(c.chars)}
      </span>
    </li>
  );
}

function List({ unitId, rows, canEdit, busy, onDecide, empty }: { unitId: string; rows: Candidate[]; canEdit: boolean; busy: boolean; onDecide: (c: Candidate, d: MatchDecision) => void; empty?: string }) {
  if (rows.length === 0) return empty ? <p className="px-1 text-xs text-muted">{empty}</p> : null;
  return (
    <ul className="flex min-w-0 flex-col rounded-md border border-line">
      {rows.map((c) => (
        <CandidateRow key={`${c.cardId}:${c.evalNo}`} unitId={unitId} c={c} canEdit={canEdit} busy={busy} onDecide={onDecide} />
      ))}
    </ul>
  );
}

const SEARCH_LIMIT = 20;

/** 과제 찾아 추가: 두 트랙 활성 과제 전체에서 골라 확정(추천에 안 뜬 과제용). 추천은 도움일 뿐 */
function SlotSearch({ slot, cards, busy, onPick }: { slot: SlotView; cards: SearchCard[]; busy: boolean; onPick: (c: SearchCard, evalNo: number) => void }) {
  const [q, setQ] = useState("");
  const { rows, more } = searchCards(cards, q, SEARCH_LIMIT);
  const state = new Map([...slot.confirmed, ...slot.pending, ...slot.rejected].map((c) => [c.cardId, c]));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="과제 찾아 추가 — 과제번호·과제명·팀" aria-label={`${slot.label} 과제 찾아 추가`} className={T.field} />
      {rows.length > 0 && (
        <ul className="flex min-w-0 flex-col rounded-md border border-line">
          {rows.map((c) => {
            const cur = state.get(c.id);
            return (
              <li key={c.id} className="flex min-w-0 items-center gap-2 border-b border-row-line px-3 py-2 last:border-b-0">
                <span className="shrink-0 font-mono text-xs text-muted-2">{c.taskNo}</span>
                <span className="min-w-0 truncate text-ui font-medium text-navy" title={c.title}>
                  {c.title}
                </span>
                <span className="hidden shrink-0 truncate text-xs text-muted-2 md:inline md:max-w-[120px]" title={c.team}>
                  {c.team}
                </span>
                <Tag>{c.track}</Tag>
                {cur?.status === "confirmed" && <Tag tone="solid">확정</Tag>}
                {cur?.status === "rejected" && <Tag>제외</Tag>}
                {cur && cur.status !== "confirmed" && cur.status !== "rejected" && <Tag tone="link">추천</Tag>}
                {cur?.status !== "confirmed" && (
                  <button type="button" disabled={busy} onClick={() => onPick(c, slot.evalNo)} className={`${T.btnPrimarySm} ml-auto shrink-0`} aria-label={`${c.title} 확정`}>
                    확정
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {more > 0 && <p className="px-1 text-xs text-muted">{more}건 더 — 검색어를 좁혀 주세요</p>}
    </div>
  );
}

/** 지표 한 건의 슬롯별 후보·확정 목록. 슬롯 = 평가내용 번호(0은 지표 전체/모든 평가내용). 평가담당·관리자만 단추 */
export function SlotList({ unitId, slots, searchable, project, canEdit, settingsHref }: { unitId: string; slots: SlotView[]; searchable: SearchCard[]; project: boolean; canEdit: boolean; settingsHref: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const decide = (c: Candidate, d: MatchDecision) =>
    run(async () => {
      setErr(null);
      const r = await setEvalMatch(unitId, c.cardId, c.evalNo, d, { basis: c.basis, rank: c.rank });
      if (!r.ok) setErr(r.message);
      router.refresh();
    });

  const pick = (c: SearchCard, evalNo: number) =>
    run(async () => {
      setErr(null);
      const r = await setEvalMatch(unitId, c.id, evalNo, "confirm", { basis: "직접 선택" });
      if (!r.ok) setErr(r.message);
      router.refresh();
    });

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {project && <p className="text-xs leading-5 break-keep text-muted-2">슬롯 번호는 보고서 작성 순서입니다(지침이 작성순 최대 4건만 인정). 사업은 사람이 정하며, 슬롯마다 사업명을 설정 화면에서 적습니다.</p>}
      {err && (
        <p role="alert" className="text-xs text-error">
          {err}
        </p>
      )}
      {slots.map((s) => (
        <section key={s.evalNo} aria-label={s.label} className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="min-w-0 truncate text-sm font-semibold text-navy" title={s.label}>
              {s.label}
            </h3>
            {s.projectTitle && <Tag tone="link">사업: {s.projectTitle}</Tag>}
            <span className="ml-auto shrink-0 font-mono text-xs text-muted-2">확정 {s.confirmed.length}</span>
          </div>
          {s.needsTitle && (
            <p className="text-xs leading-5 break-keep text-warn">
              사업명을 먼저 적어 주세요.{" "}
              <Link href={settingsHref} className="text-link">
                설정에서 적기
              </Link>
              (사업명이 없으면 이 슬롯은 추천을 내지 않습니다)
            </p>
          )}
          {canEdit && <SlotSearch slot={s} cards={searchable} busy={pending} onPick={pick} />}
          <List unitId={unitId} rows={s.confirmed} canEdit={canEdit} busy={pending} onDecide={decide} />
          <List unitId={unitId} rows={s.pending} canEdit={canEdit} busy={pending} onDecide={decide} empty={s.needsTitle ? undefined : "추천 후보가 없습니다."} />
          {s.rejected.length > 0 && (
            <details className="min-w-0">
              <summary className="cursor-pointer text-xs text-muted-2">제외한 과제 {s.rejected.length}건</summary>
              <div className="mt-2">
                <List unitId={unitId} rows={s.rejected} canEdit={canEdit} busy={pending} onDecide={decide} />
              </div>
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
