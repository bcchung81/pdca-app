import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { loadKindDraftsOnce } from "../../app/(app)/evals/overview-load.ts";
import { pageNote, pageTotals, unitVolume } from "../../lib/evals/overview.ts";
import { withReturn } from "../../lib/nav/return-to.ts";
import { Peek, Tag } from "../ui/kit";

// 지표 목록의 모아 보기 부품(async 서버 부품 — 부른 쪽이 Suspense로 감쌈): 초안 어림 합·【확인】 수·쪽수 한 줄·【확인】 옆 창

const totalsOf = async (kind: string) => {
  const d = await loadKindDraftsOnce(kind);
  return d.ok ? pageTotals(d.units.map((u) => u.assigned), d.units.map((u) => u.pages), d.meta) : null;
};

export async function DraftPagesValue({ kind }: { kind: string }) {
  const t = await totalsOf(kind);
  if (!t) return <>—</>;
  return <span className={t.overDraft ? "text-warn" : undefined}>{t.draft}</span>;
}

export async function DraftPagesSub({ kind }: { kind: string }) {
  const t = await totalsOf(kind);
  return <>{t ? `쪽 (초안 ${t.drafts}개)` : "쪽"}</>;
}

export async function TodoCount({ kind }: { kind: string }) {
  const d = await loadKindDraftsOnce(kind);
  if (!d.ok) return <>—</>;
  const n = d.units.reduce((s, u) => s + (u.todos?.count ?? 0), 0);
  // 남은 일이라 기본 글자색(갈색은 막힘에만)
  return <span className={n ? "text-ink" : undefined}>{n}</span>;
}

/** 한도 한 줄 — 넘으면 경고, 아니면 「본문 배정/한도쪽 · 초안 어림 N쪽」 한 마디(원문은 title — lib/evals/overview.ts pageNote) */
export async function PageNote({ kind }: { kind: string }) {
  const t = await totalsOf(kind);
  const note = t ? pageNote(t) : null;
  if (!note) return null;
  return (
    <p title={note.title} className={`min-w-0 truncate text-xs ${note.over ? "font-semibold text-warn" : "text-muted"}`}>
      {note.text}
    </p>
  );
}

/**
 * 목록 「초안」 칸(지표 한 줄, td 안 Suspense — 기다리는 동안은 상태 표지 tag): 초안이 있으면 「어림/배정쪽」(작업대 분량 칩과 같은 판정·톤) + 【확인】 N,
 * 확정이면 상태 표지 + 어림, 구성안·없음은 상태 표지 그대로. 값은 통계 「초안 어림 합」·「【확인】」과 같은 셈(loadKindDraftsOnce 한 번)
 */
export async function DraftCell({ kind, unitId, state, tag }: { kind: string; unitId: string; state: "none" | "outline" | "draft" | "confirmed"; tag: ReactNode }) {
  if (state === "none" || state === "outline") return <>{tag}</>;
  const d = await loadKindDraftsOnce(kind);
  const u = d.ok ? d.units.find((x) => x.id === unitId) : undefined;
  if (!u || u.state !== "draft") return <>{tag}</>;
  const v = unitVolume(u.pages, u.assigned);
  const n = u.todos?.count ?? 0;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {state === "confirmed" && tag}
      {v && (
        <Tag tone={v.off ? "warn" : "muted"} title={v.title}>
          {v.text}
        </Tag>
      )}
      {n > 0 && (
        <span className="shrink-0 font-mono text-xs text-ink" title={`이 초안의 【확인: …】 자리표시 ${n}곳(같은 문구는 한 번)`}>
          【확인】 {n}
        </span>
      )}
    </span>
  );
}

export async function TodoList({ kind, from }: { kind: string; from: string }) {
  const d = await loadKindDraftsOnce(kind);
  if (!d.ok) return <p className="p-6 text-xs text-warn">초안을 읽지 못했습니다.</p>;
  return (
    <ul className="flex flex-col gap-4 p-6 max-md:p-4">
      {d.units.map((u) => {
        const href = withReturn(`/evals/${encodeURIComponent(u.id)}`, from);
        const n = u.todos?.count ?? 0;
        return (
          <li key={u.id} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 items-baseline gap-2">
              <Link prefetch={false} href={href} title="눌러서 지표 초안 열기" className="min-w-0 truncate text-sm font-semibold text-navy no-underline hover:underline">
                {u.label} {u.name}
              </Link>
              <span className={`ml-auto shrink-0 text-xs ${n ? "font-semibold text-warn" : "text-muted"}`}>{u.state === "none" ? "초안 없음" : u.state === "broken" ? "초안을 읽지 못함" : n ? `${n}곳` : "채울 것 없음"}</span>
            </div>
            {u.todos?.groups.map((g) => (
              <div key={g.evalNo ?? "rest"} className="flex min-w-0 flex-col gap-1 border-l-2 border-line pl-3">
                {g.evalNo !== null && (
                  <span className="text-xs font-semibold break-keep text-muted">
                    평가내용 {g.evalNo} {g.evalTitle}
                  </span>
                )}
                {g.places.map((p) => (
                  <Link prefetch={false} key={p.block ?? "rest"} href={href} className="block min-w-0 text-xs leading-5 text-muted-2 no-underline hover:text-navy">
                    <span className="font-medium break-keep">{p.block === null ? p.title : `${p.block}번 블록${p.title ? ` · ${p.title}` : ""}`}</span>
                    {p.needs.map((need) => (
                      <span key={need} className="block break-words">
                        【확인: {need}】
                      </span>
                    ))}
                  </Link>
                ))}
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

/** 「【확인】 모아 보기」 옆 창(지표 목록 ?todo=1) — 읽기만 */
export function TodoPeek({ kind, closeHref, from }: { kind: string; closeHref: string; from: string }) {
  return (
    <Peek label="【확인】 모아 보기" title="【확인】 모아 보기" eyebrow={`${kind} 지표 초안 — 초안마다 같은 문구는 한 번`} closeHref={closeHref}>
      <Suspense fallback={<p className="p-6 text-xs text-muted">읽는 중…</p>}>
        <TodoList kind={kind} from={from} />
      </Suspense>
    </Peek>
  );
}
