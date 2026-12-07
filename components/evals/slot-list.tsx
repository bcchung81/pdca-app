"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";
import { type MatchDecision, setEvalMatch } from "../../app/(app)/evals/match-actions";
import { type Candidate, type SearchCard, type SlotView, matchCardHref, searchCards, shownTerms } from "../../app/(app)/evals/settings/match-model.ts";
import { Tag, T } from "../ui/kit";

const man = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)}만 자` : `${n.toLocaleString("ko-KR")}자`);

/** 과제명: 누르면 옆 창 왼쪽에 그 과제원장(원본 배치 그대로, 읽기 전용)을 펼침 — 이미 펼친 과제면 닫음. 주소 상태(card=<uid>)라 뒤로 가기·새로 고침에도 그대로. base = card 없는 매칭 창 주소 */
function CardTitle({ base, uid, title, on }: { base: string; uid: string; title: string; on: boolean }) {
  return (
    <Link
      href={matchCardHref(base, on ? null : uid)}
      scroll={false}
      aria-current={on ? "true" : undefined}
      title={on ? `${title} — 과제원장 닫기` : `${title} — 과제원장 보기(읽기 전용)`}
      className="min-w-0 truncate text-ui font-medium text-navy no-underline hover:underline"
    >
      {title}
    </Link>
  );
}

function CandidateRow({ unitId, base, c, canEdit, busy, onDecide, openUid }: { unitId: string; base: string; c: Candidate; canEdit: boolean; busy: boolean; onDecide: (c: Candidate, d: MatchDecision) => void; openUid: string | null }) {
  const on = c.uid === openUid;
  const done = c.status === "confirmed" || c.status === "rejected";
  const { words, rest } = shownTerms(c);
  // 근거 줄은 겹친 낱말 앞 4개만(전체 근거는 title), 낱말이 없으면 근거 글(직접 선택·회신 등)
  const why = words.length ? `겹친 낱말: ${words.join(" · ")}${rest ? ` 외 ${rest}개` : ""}` : c.basis;
  return (
    <li className={`flex min-w-0 flex-col gap-1 border-b border-row-line px-3 py-2.5 last:border-b-0${on ? " bg-row-hover" : ""}`}>
      <div className="flex min-w-0 items-center gap-2">
        {c.rank !== null && (
          <span className="shrink-0 font-mono text-xs text-muted-2" title="추천 순위">
            {c.rank}위
          </span>
        )}
        <span className="shrink-0 font-mono text-xs text-muted-2" title={`${unitId} 과제 ${c.taskNo} 원장 ${man(c.chars)}`}>
          {c.taskNo}
        </span>
        <CardTitle base={base} uid={c.uid} title={c.title} on={on} />
        <span className="hidden shrink-0 truncate text-xs text-muted-2 md:inline md:max-w-[140px]" title={c.team}>
          {c.team}
        </span>
        {c.status === "confirmed" && <Tag tone="solid">확정</Tag>}
        {c.status === "rejected" && <Tag>제외</Tag>}
        {c.status === "auto" && c.fromAuto && <Tag tone="handoff" title="회신·규칙으로 들어온 초기 후보입니다 — 확정하기 전에는 재료가 아닙니다">회신 후보</Tag>}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {canEdit &&
            (done ? (
              <button type="button" disabled={busy} onClick={() => onDecide(c, "undo")} className={T.btnSm} aria-label={`${c.title} 되돌리기`}>
                되돌리기
              </button>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => onDecide(c, "confirm")} className={T.btnSm} aria-label={`${c.title} 확정`}>
                  확정
                </button>
                <button type="button" disabled={busy} onClick={() => onDecide(c, "reject")} className={T.btnSm} aria-label={`${c.title} 제외`}>
                  제외
                </button>
              </>
            ))}
        </span>
      </div>
      {why && (
        <p className="min-w-0 truncate text-xs leading-5 text-muted-2" title={c.basis ?? c.terms.join(" · ")}>
          {why}
        </p>
      )}
    </li>
  );
}

function List({ unitId, base, rows, canEdit, busy, onDecide, empty, openUid }: { unitId: string; base: string; rows: Candidate[]; canEdit: boolean; busy: boolean; onDecide: (c: Candidate, d: MatchDecision) => void; empty?: string; openUid: string | null }) {
  if (rows.length === 0) return empty ? <p className="px-1 text-xs text-muted">{empty}</p> : null;
  return (
    <ul className="flex min-w-0 flex-col rounded-md border border-line">
      {rows.map((c) => (
        <CandidateRow key={`${c.cardId}:${c.evalNo}`} unitId={unitId} base={base} c={c} canEdit={canEdit} busy={busy} onDecide={onDecide} openUid={openUid} />
      ))}
    </ul>
  );
}

const SEARCH_LIMIT = 20;

/** 겹친 낱말이 1개뿐인 추천(저장 전) — 먼 후보가 섞이기 쉬워 접어 둠. 회신·규칙 후보와 저장된 행은 접지 않음 */
const weak = (c: Candidate) => {
  if (c.origin !== "recommended") return false;
  const { words, rest } = shownTerms(c);
  return words.length + rest === 1;
};

/** 추천 후보 묶음: 머리에 「추천」 한 번(행마다 딱지 없음), 겹침 1개 후보는 접어서 */
function Pending({ list, rows, empty }: { list: (rows: Candidate[], empty?: string) => ReactNode; rows: Candidate[]; empty?: string }) {
  const strong = rows.filter((c) => !weak(c));
  const thin = rows.filter(weak);
  const recs = rows.filter((c) => c.origin === "recommended").length;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {recs > 0 && (
        <p className="flex min-w-0 items-center gap-2 text-xs text-muted-2">
          <Tag tone="link" title="글자 겹침으로 낸 추천입니다 — 확정하기 전에는 재료가 아닙니다">
            추천
          </Tag>
          <span className="min-w-0 truncate">글자 겹침 순 {recs}건 — 확정하기 전에는 재료가 아닙니다</span>
        </p>
      )}
      {list(strong, thin.length ? undefined : empty)}
      {thin.length > 0 && (
        <details className="min-w-0">
          <summary className="cursor-pointer text-xs text-muted-2">겹침 1개 후보 {thin.length}개 더 보기</summary>
          <div className="mt-2">{list(thin)}</div>
        </details>
      )}
    </div>
  );
}

/** 과제 찾아 추가: 두 트랙 활성 과제 전체에서 골라 확정(추천에 안 뜬 과제용). 추천은 도움일 뿐 */
function SlotSearch({ base, slot, cards, busy, onPick, openUid }: { base: string; slot: SlotView; cards: SearchCard[]; busy: boolean; onPick: (c: SearchCard, evalNo: number) => void; openUid: string | null }) {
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
            const on = c.uid === openUid;
            return (
              <li key={c.id} className={`flex min-w-0 items-center gap-2 border-b border-row-line px-3 py-2 last:border-b-0${on ? " bg-row-hover" : ""}`}>
                <span className="shrink-0 font-mono text-xs text-muted-2">{c.taskNo}</span>
                <CardTitle base={base} uid={c.uid} title={c.title} on={on} />
                <span className="hidden shrink-0 truncate text-xs text-muted-2 md:inline md:max-w-[120px]" title={c.team}>
                  {c.team}
                </span>
                <Tag>{c.track}</Tag>
                {cur?.status === "confirmed" && <Tag tone="solid">확정</Tag>}
                {cur?.status === "rejected" && <Tag>제외</Tag>}
                {cur && cur.status !== "confirmed" && cur.status !== "rejected" && <Tag tone="link">추천</Tag>}
                {cur?.status !== "confirmed" && (
                  <button type="button" disabled={busy} onClick={() => onPick(c, slot.evalNo)} className={`${T.btnSm} ml-auto shrink-0`} aria-label={`${c.title} 확정`}>
                    확정
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {more > 0 && <p className="px-1 text-xs text-muted">{more}건이 더 있습니다. 검색어를 좁혀 주세요</p>}
    </div>
  );
}

/**
 * 지표 한 건의 슬롯별 후보·확정 목록. 슬롯 = 평가내용 번호(0은 지표 전체/모든 평가내용). 평가담당·관리자만 단추. openUid = 옆 창에 펼친 과제원장(그 줄 강조).
 * base = card 없는 매칭 창 주소(과제원장 열고 닫기 — 클라이언트 부품이라 함수 대신 글), settingsHref = 사업명이 빌 때 안내하는 지표 설정 창 주소
 */
export function SlotList({ unitId, slots, searchable, project, canEdit, base, settingsHref, openUid }: { unitId: string; slots: SlotView[]; searchable: SearchCard[]; project: boolean; canEdit: boolean; base: string; settingsHref: string; openUid: string | null }) {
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
      {project && <p className="text-xs leading-5 break-keep text-muted-2">보고서에는 평가내용 번호 순서대로 씁니다(지침은 앞 4건까지만 인정). 사업명은 지표 설정에서 사람이 적습니다.</p>}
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
            <p className="text-xs leading-5 break-keep text-muted-2">
              사업명이 없어 평가내용 제목으로 추천합니다.{" "}
              <Link href={settingsHref} className="text-link">
                사업명 적기
              </Link>
            </p>
          )}
          {canEdit && <SlotSearch base={base} slot={s} cards={searchable} busy={pending} onPick={pick} openUid={openUid} />}
          <List unitId={unitId} base={base} rows={s.confirmed} canEdit={canEdit} busy={pending} onDecide={decide} openUid={openUid} />
          <Pending rows={s.pending} empty="추천 후보가 없습니다." list={(rows, empty) => <List unitId={unitId} base={base} rows={rows} canEdit={canEdit} busy={pending} onDecide={decide} empty={empty} openUid={openUid} />} />
          {s.rejected.length > 0 && (
            <details className="min-w-0">
              <summary className="cursor-pointer text-xs text-muted-2">제외한 과제 {s.rejected.length}건</summary>
              <div className="mt-2">
                <List unitId={unitId} base={base} rows={s.rejected} canEdit={canEdit} busy={pending} onDecide={decide} openUid={openUid} />
              </div>
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
