"use client";

import { type ReactNode, useEffect, useState, useTransition } from "react";
import { type DraftEditEntry, type HistoryEntry, type RestoreAccess, type RevertMark, type RevertResult, getCardHistory, revertCard } from "../../app/(app)/cards/actions";
import type { BlockTouch, RestoreResult, RestoreSource } from "../../lib/cards/restore-types.ts";
import type { RevertBlock, RevertSide } from "../../lib/cards/revert.ts";
import { fmtDateTime } from "../../lib/format.ts";
import { PaneTabs } from "../workspace/pane-tabs";
import { useAsk } from "../ui/confirm-dialog";
import { T, Tag } from "../ui/kit";
import { chipRow, restoreRowLabels } from "./restore-pick.ts";
import { Changes, RestorePicker } from "./restore-picker";

/** 원장 되돌리기(성과관리팀 원장 편집에서만 — 부서 작성본·부서 화면 보기·읽기 전용에는 안 넘김) */
export interface HistoryRevert {
  /** 편집기에 남은 변경을 먼저 저장(못 하면 되돌리지 않음) */
  flush: () => Promise<boolean>;
  /** 되돌린 뒤: 편집기를 새 내용·개정 번호로, 화면 새로 고침 */
  onDone: (r: Extract<RevertResult, { ok: true }>) => void;
}

/** 구역 되살리기(부서 작성본을 고치는 화면에서만 — 부서 화면 보기·읽기 전용·성과관리팀 원장 편집에는 안 넘김) */
export interface HistoryBlockRestore {
  /** 편집기에 남은 변경을 먼저 저장(못 하면 되살리지 않음) */
  flush: () => Promise<boolean>;
  /** 되살린 뒤: 그림 주소 더하기 → 편집기를 새 내용·작성본 개정 번호·작성본 id로 → 화면 새로 고침 */
  onDone: (r: Extract<RestoreResult, { ok: true }>) => void;
}

/** 흐린 단추 옆 짧은 까닭(전체 문장은 title) — same(지금과 같음)은 단추를 안 그림 */
const SHORT: Record<RevertBlock, string> = {
  same: "지금과 같음",
  sync: "현행화 앞 시점",
  empty: "등록 전 내용 없음",
  retired: "보관한 과제",
  identity: "식별 값이 다름",
  invalid: "원장에 쓸 수 없음",
};
const STATUS_LABEL = { draft: "작성 중", submitted: "제출", confirmed: "확정" } as const;
const versionLabel = (d: DraftEditEntry) => [d.period ? `${Number(d.period.slice(5))}월 작성본` : "작성본", d.status ? STATUS_LABEL[d.status] : null].filter(Boolean).join(" · ");
const SIDES: RevertSide[] = ["before", "after"];

type Tab = "ledger" | "draft";
const TABS = [
  { key: "ledger" as const, label: "원장 이력" },
  { key: "draft" as const, label: "작성본 기록" },
];

/** 행이 바꾼 구역 칩(서버가 준 이름 그대로, 4개 넘으면 「외 N」) — 바뀐 구역이 없으면(운영 값만 바뀜 등) 안 그림 */
function BlockChips({ blocks }: { blocks: BlockTouch[] }) {
  if (!blocks.length) return null;
  const { shown, rest } = chipRow(blocks);
  return (
    <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
      {shown.map((t, i) => (
        <Tag key={i} title={t}>
          {t}
        </Tag>
      ))}
      {rest > 0 && <span className="text-xs text-muted-2">외 {rest}</span>}
    </span>
  );
}

/**
 * 카드 수정 이력: 탭 둘 — 「원장 이력」(원장 변경·작성본 확정, card_edits)·「작성본 기록」(작성본 data가 바뀐 때마다, card_version_edits — 확정한 작성본 것도 보임).
 * 둘 다 최근 순·바뀐 구역 칩·칸별 전후 비교. revert가 있으면 원장 행마다 「이 시점으로」(가장 오래된 행은 「이 수정 전으로」도 — 성과관리팀 원장 통째 되돌리기),
 * blockRestore가 있고 서버가 되살리기를 허락하면(restore.target) 두 탭의 행마다 「이 기록(수정) 전·직후 내용에서 되살리기」 → 같은 자리에서 구역 고르기(RestorePicker).
 * 허락하지 않는 까닭(제출한 작성본 등)이 오면 흐린 단추 + 까닭. 휴대폰 폭에서는 되살리기 단추를 안 그림. draftFirst면 작성본 기록 탭부터
 */
export function HistoryPanel({ uid, onClose, version, revert, draftFirst, blockRestore }: { uid: string; onClose: () => void; version: number; revert?: HistoryRevert; draftFirst?: boolean; blockRestore?: HistoryBlockRestore }) {
  const [state, setState] = useState<{ loading: boolean; items: HistoryEntry[]; rev: number | null; drafts: DraftEditEntry[]; draftsError: string | null; restore: RestoreAccess | null; error: string | null }>({
    loading: true,
    items: [],
    rev: null,
    drafts: [],
    draftsError: null,
    restore: null,
    error: null,
  });
  const [tab, setTab] = useState<Tab>(draftFirst ? "draft" : "ledger");
  const [reload, setReload] = useState(0);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // 구역 고르기 중인 출처(있으면 목록 대신 RestorePicker)
  const [picking, setPicking] = useState<RestoreSource | null>(null);
  const [pending, startTransition] = useTransition();
  const { ask, dialog } = useAsk();
  useEffect(() => {
    let alive = true;
    getCardHistory(uid).then((r) => {
      if (alive)
        setState({
          loading: false,
          items: r.items ?? [],
          rev: r.rev ?? null,
          drafts: r.drafts ?? [],
          draftsError: r.draftsError ?? null,
          restore: r.restore ?? null,
          error: r.ok ? null : (r.message ?? "이력을 읽지 못했습니다."),
        });
    });
    return () => {
      alive = false;
    };
  }, [uid, version, reload]);

  const go = (h: HistoryEntry, side: RevertSide) => {
    if (!revert || state.rev === null) return;
    const rev = state.rev;
    ask(
      [
        {
          title: side === "after" ? "이 시점으로 되돌릴까요?" : "이 수정 전으로 되돌릴까요?",
          body: [`${fmtDateTime(h.at)} · ${h.who} · ${h.summary}`, "이 시점의 카드 내용으로 되돌립니다. 원본 배치·팀·단계는 그대로입니다.", "되돌린 일도 수정 이력에 남아 다시 되돌릴 수 있습니다."],
          confirmLabel: "되돌리기",
        },
      ],
      () =>
        startTransition(async () => {
          setNote(null);
          if (!(await revert.flush())) {
            setNote({ ok: false, text: "고친 내용을 저장하지 못해 되돌리지 않았습니다." });
            return;
          }
          const r = await revertCard(uid, h.id, side, rev);
          setNote({ ok: r.ok, text: r.message });
          if (r.ok) revert.onDone(r);
          else setReload((n) => n + 1);
        }),
    );
  };

  const button = (key: string, label: string, mark: RevertMark | undefined, onClick: () => void) => {
    if (!mark || (!mark.ok && mark.code === "same")) return null;
    return (
      <span key={key} className="flex min-w-0 items-center gap-1.5">
        <button type="button" className={T.btnSm} disabled={!mark.ok || pending} title={mark.ok ? undefined : mark.reason} onClick={onClick}>
          {label}
        </button>
        {!mark.ok && <span className="truncate text-xs text-muted">{SHORT[mark.code]}</span>}
      </span>
    );
  };

  // 구역 되살리기 단추 둘(전·직후) — 서버가 허락(target)하면 누를 수 있고, 까닭(reason)만 오면 흐리게 + 까닭, 둘 다 없으면 안 그림
  const access = blockRestore ? state.restore : null;
  const restoreButtons = (kind: RestoreSource["kind"], id: number) => {
    if (!access || (access.target === null && !access.reason)) return null;
    const labels = restoreRowLabels(kind);
    return (
      <span className={T.deskOnlyWrap}>
        {SIDES.map((side) => (
          <button
            key={side}
            type="button"
            className={T.btnSm}
            disabled={access.target === null || pending}
            title={access.target === null ? access.reason : undefined}
            onClick={() => {
              setNote(null);
              setPicking({ kind, id, side });
            }}
          >
            {labels[side]}
          </button>
        ))}
        {access.target === null && (
          <span className="min-w-0 truncate text-xs text-muted" title={access.reason}>
            {access.reason}
          </span>
        )}
      </span>
    );
  };
  const actionRow = (revertActions: ReactNode[], restore: ReactNode) =>
    revertActions.length > 0 || restore ? (
      // 되살리기 단추만 있는 줄은 휴대폰 폭에서 줄째 숨김(빈 여백이 남지 않게)
      <div className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 ${revertActions.length ? "" : T.deskOnly}`}>
        {revertActions}
        {restore}
      </div>
    ) : null;

  const empty = tab === "ledger" ? state.items.length === 0 : state.drafts.length === 0;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-stretch justify-between gap-2 border-b border-line px-4">
        {picking ? (
          <span className="flex min-w-0 items-center gap-2">
            <button type="button" className={T.btnSm} onClick={() => setPicking(null)}>
              ← 기록으로
            </button>
            <h3 className="truncate text-sm font-bold text-navy">되살릴 구역 고르기</h3>
          </span>
        ) : (
          <PaneTabs ariaLabel="수정 이력" tabs={TABS} active={tab} onChange={setTab} />
        )}
        <span className="flex items-center">
          <button type="button" onClick={onClose} aria-label="수정 이력 닫기" className="flex size-7 items-center justify-center rounded-md border border-field-line text-muted hover:border-navy">
            ✕
          </button>
        </span>
      </div>
      {picking && blockRestore ? (
        <RestorePicker
          key={`${picking.kind}-${picking.id}-${picking.side}`}
          uid={uid}
          source={picking}
          flush={blockRestore.flush}
          onBack={() => setPicking(null)}
          onDone={(r) => {
            blockRestore.onDone(r);
            setPicking(null);
            setNote({ ok: true, text: r.message });
          }}
        />
      ) : (
        <>
          {(pending || note) && (
            <p role={note && !note.ok ? "alert" : "status"} className={`shrink-0 border-b border-row-line px-4 py-2 text-xs leading-5 ${note && !note.ok ? "text-error" : "text-muted"}`}>
              {pending ? "되돌리는 중…" : note?.text}
            </p>
          )}
          <div role="tabpanel" aria-label={tab === "ledger" ? "원장 이력" : "작성본 기록"} className="min-h-0 grow overflow-y-auto">
            {state.loading && <p className="px-4 py-6 text-center text-ui text-muted">불러오는 중…</p>}
            {state.error && (
              <p role="alert" className="px-4 py-6 text-center text-ui text-error">
                {state.error}
              </p>
            )}
            {!state.loading && !state.error && tab === "draft" && state.draftsError && (
              <p role="alert" className="px-4 py-6 text-center text-ui text-error">
                {state.draftsError}
              </p>
            )}
            {!state.loading && !state.error && !(tab === "draft" && state.draftsError) && empty && (
              <p className="px-4 py-8 text-center text-ui leading-6 text-muted">{tab === "ledger" ? "아직 수정 이력이 없습니다." : "아직 작성본 기록이 없습니다."}</p>
            )}
            {tab === "ledger" && (
              <ol className="flex flex-col">
                {state.items.map((h) => {
                  const actions = revert ? [button("after", "이 시점으로", h.revertAfter, () => go(h, "after")), button("before", "이 수정 전으로", h.revertBefore, () => go(h, "before"))].filter(Boolean) : [];
                  return (
                    <li key={h.id} className="border-b border-row-line px-4 py-3">
                      <details>
                        <summary className="flex cursor-pointer list-none flex-col gap-0.5">
                          <span className="flex items-center gap-2 text-xs">
                            <span className="font-mono text-muted">{fmtDateTime(h.at)}</span>
                            <span className="truncate font-semibold text-navy">{h.who}</span>
                            <span className="ml-auto shrink-0 text-muted-2">칸 {h.changes.length + h.more}개</span>
                          </span>
                          <span className="truncate text-ui text-ink">{h.summary}</span>
                          <BlockChips blocks={h.blocks} />
                        </summary>
                        <Changes changes={h.changes} more={h.more} />
                      </details>
                      {actionRow(actions, restoreButtons("ledger", h.id))}
                    </li>
                  );
                })}
              </ol>
            )}
            {tab === "draft" && (
              <ol className="flex flex-col">
                {state.drafts.map((d) => (
                  <li key={d.id} className="border-b border-row-line px-4 py-3">
                    <details>
                      <summary className="flex cursor-pointer list-none flex-col gap-0.5">
                        <span className="flex items-center gap-2 text-xs">
                          <span className="font-mono text-muted">{fmtDateTime(d.at)}</span>
                          <span className="truncate font-semibold text-navy">{d.who}</span>
                          <span className="ml-auto shrink-0 text-muted-2">칸 {d.changes.length + d.more}개</span>
                        </span>
                        <span className="truncate text-ui text-ink" title={d.summary}>
                          {d.summary}
                        </span>
                        <span className="truncate text-xs text-muted">{versionLabel(d)}</span>
                        <BlockChips blocks={d.blocks} />
                      </summary>
                      <Changes changes={d.changes} more={d.more} />
                    </details>
                    {actionRow([], restoreButtons("draft", d.id))}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
      {revert && dialog}
    </div>
  );
}
