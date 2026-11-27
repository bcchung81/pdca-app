"use client";

import { useEffect, useState, useTransition } from "react";
import { previewCardRestore, restoreCardBlocks } from "../../app/(app)/my/actions";
import type { CardChange } from "../../lib/cards/diff.ts";
import type { RestoreBlock, RestorePick, RestorePreview, RestoreResult, RestoreSource } from "../../lib/cards/restore-types.ts";
import { useAsk } from "../ui/confirm-dialog";
import { T, Tag } from "../ui/kit";
import {
  BOX_STATE,
  EMPTY_PICK,
  LOCKED_TAG,
  LOCKED_TITLE,
  STALE_RESTORE,
  allPick,
  defaultPick,
  isMonthly,
  keptNote,
  pickCount,
  pickLabels,
  pickWithin,
  restoreAsk,
  restoreButtonLabel,
  restoreIntro,
  toggleBlock,
  toggleBox,
  touchedTag,
} from "./restore-pick.ts";

/** 칸별 전후 비교(원장 이력·작성본 기록·구역 고르기 공용): 위 줄 = 앞(취소선), 아래 줄 = 뒤. 뒤가 빈 칸은 empty 글 */
export function Changes({ changes, more, empty = "(삭제)" }: { changes: CardChange[]; more: number; empty?: string }) {
  return (
    <ol className="mt-2 flex flex-col gap-2">
      {changes.map((c) => (
        <li key={c.path} className="flex min-w-0 flex-col gap-0.5 rounded-md bg-field px-2.5 py-1.5 text-xs leading-5">
          <span className="font-semibold text-muted">{c.section}</span>
          {c.before && <span className="text-muted line-through decoration-muted/60">{c.before}</span>}
          {c.after ? <span className="text-ink">{c.after}</span> : <span className="text-warn">{empty}</span>}
        </li>
      ))}
      {more > 0 && <li className="text-xs text-muted">그 밖에 {more}칸</li>}
    </ol>
  );
}

/** 「지금 → 되살릴 내용」 펼쳐 보기 */
function Diff({ changes, more }: { changes: CardChange[]; more: number }) {
  if (!changes.length && !more) return null;
  return (
    <details className="mt-1.5">
      <summary className="cursor-pointer text-xs text-link">지금 → 되살릴 내용</summary>
      <Changes changes={changes} more={more} empty="(비움)" />
    </details>
  );
}

/** 구역 한 줄(월별 실적은 상자마다 체크 상자, 잠긴 구역은 체크 상자 없음) */
function BlockRow({ b, pick, kind, onPick }: { b: RestoreBlock; pick: RestorePick; kind: RestoreSource["kind"]; onPick: (p: RestorePick) => void }) {
  const ready = b.state === "ready";
  const boxes = isMonthly(b) ? (b.boxes ?? []) : null;
  const name = <span className="min-w-0 truncate text-ui font-semibold text-ink">{b.label}</span>;
  return (
    <li className="border-b border-row-line px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {ready && !boxes ? (
          <label className="flex min-w-0 cursor-pointer items-center gap-2">
            <input type="checkbox" checked={pick.blocks.includes(b.key)} onChange={() => onPick(toggleBlock(pick, b.key))} />
            {name}
          </label>
        ) : (
          name
        )}
        {!boxes && <span className="shrink-0 text-xs text-muted-2">칸 {b.changes.length + b.more}개</span>}
        {b.touched && <Tag tone="navy">{touchedTag(kind)}</Tag>}
        {!ready && <Tag title={LOCKED_TITLE}>{LOCKED_TAG}</Tag>}
      </div>
      {!boxes && <Diff changes={b.changes} more={b.more} />}
      {boxes && (
        <ul className="mt-2 flex flex-col gap-2 pl-1">
          {boxes.map((x) => (
            <li key={x.id} className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {ready ? (
                  <label className="flex min-w-0 cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={pick.boxes.includes(x.id)} onChange={() => onPick(toggleBox(pick, x.id))} />
                    <span className="min-w-0 truncate text-ui text-ink">{x.period}</span>
                  </label>
                ) : (
                  <span className="min-w-0 truncate text-ui text-ink">{x.period}</span>
                )}
                <Tag tone={x.state === "missing" ? "warn" : "muted"}>{BOX_STATE[x.state]}</Tag>
                {x.touched && <Tag tone="navy">{touchedTag(kind)}</Tag>}
              </div>
              <Diff changes={x.changes} more={x.more} />
            </li>
          ))}
        </ul>
      )}
      {b.kept?.length ? <p className="mt-2 text-xs leading-5 text-muted">{keptNote(b.kept)}</p> : null}
    </li>
  );
}

/**
 * 구역 고르기(수정 이력 패널 안 보기 — 새 창·모달 아님, 확인만 useAsk). 계약 lib/cards/restore-types.ts, 계획 .team/XHIST-plan.md §4-5.
 * 열릴 때 previewCardRestore → 기본 선택(그 기록이 바꾼 고를 수 있는 구역·상자) → 「되살리기」 → 확인 → flush(편집기에 남은 변경 저장)
 * → 미리보기를 한 번 더 받아 확인값(expect)만 새로 쓰고 고른 구역이 여전히 고를 수 있는지 확인(달라졌으면 실행하지 않고 새 목록) → restoreCardBlocks.
 * 낡음(stale)이면 미리보기를 다시 받고 알림. 최종 판정은 서버(역할·제출·보관·현행화 앞 시점·잠긴 고정 영역)
 */
export function RestorePicker({ uid, source, flush, onBack, onDone }: { uid: string; source: RestoreSource; flush: () => Promise<boolean>; onBack: () => void; onDone: (r: Extract<RestoreResult, { ok: true }>) => void }) {
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [pick, setPick] = useState<RestorePick>(EMPTY_PICK);
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { ask, dialog } = useAsk();
  useEffect(() => {
    let alive = true;
    previewCardRestore(uid, source).then((p) => {
      if (!alive) return;
      setPreview(p);
      if (p.ok) setPick(defaultPick(p.blocks));
    });
    return () => {
      alive = false;
    };
  }, [uid, source]);

  // 새로 받은 미리보기로 바꾸고 고른 것은 지금도 고를 수 있는 것만 남김
  const refresh = (p: RestorePreview, keep: RestorePick, text: string) => {
    setPreview(p);
    if (p.ok) setPick(pickWithin(keep, p.blocks));
    setNote(text);
  };

  const run = () => {
    if (!preview?.ok) return;
    const target = preview.expect.target;
    const chosen = pick;
    ask([restoreAsk(target, pickLabels(preview.blocks, chosen))], () =>
      startTransition(async () => {
        setNote(null);
        if (!(await flush())) {
          setNote("고친 내용을 저장하지 못해 되살리지 않았습니다.");
          return;
        }
        // flush가 작성본 개정 번호를 올리거나 새 작성본을 만들 수 있어 미리보기를 한 번 더 받음
        const fresh = await previewCardRestore(uid, source);
        if (!fresh.ok || fresh.expect.target !== target || pickCount(pickWithin(chosen, fresh.blocks)) !== pickCount(chosen)) {
          refresh(fresh, chosen, STALE_RESTORE);
          return;
        }
        const r = await restoreCardBlocks(uid, source, chosen, fresh.expect);
        if (r.ok) onDone(r);
        else if (r.stale) refresh(await previewCardRestore(uid, source), chosen, STALE_RESTORE);
        else setNote(r.message);
      }),
    );
  };

  const ready = preview?.ok ? preview : null;
  const n = pickCount(pick);
  const all = ready ? allPick(ready.blocks) : EMPTY_PICK;
  const allOn = pickCount(all) > 0 && n === pickCount(all);
  return (
    <div className="flex min-h-0 grow flex-col">
      {(pending || note) && (
        <p role={note && !pending ? "alert" : "status"} className={`shrink-0 border-b border-row-line px-4 py-2 text-xs leading-5 ${note && !pending ? "text-error" : "text-muted"}`}>
          {pending ? "되살리는 중…" : note}
        </p>
      )}
      <div className="min-h-0 grow overflow-y-auto">
        {!preview && <p className="px-4 py-6 text-center text-ui text-muted">불러오는 중…</p>}
        {preview && !preview.ok && (
          <p role="alert" className="px-4 py-6 text-center text-ui leading-6 text-error">
            {preview.message}
          </p>
        )}
        {ready && (
          <>
            <div className="flex min-w-0 items-start gap-3 border-b border-row-line px-4 py-3">
              <p className="min-w-0 grow text-ui leading-6 text-ink">{restoreIntro(ready.expect.target, ready, source.side)}</p>
              {pickCount(all) > 0 && (
                <button type="button" className={T.btnQuiet} disabled={pending} onClick={() => setPick(allOn ? EMPTY_PICK : all)}>
                  {allOn ? "선택 해제" : "전체 선택"}
                </button>
              )}
            </div>
            <ol className="flex flex-col">
              {ready.blocks.map((b) => (
                <BlockRow key={b.key} b={b} pick={pick} kind={source.kind} onPick={setPick} />
              ))}
            </ol>
          </>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3">
        <button type="button" className={T.btn} disabled={pending} onClick={onBack}>
          취소
        </button>
        {ready && (
          <button type="button" className={T.btnPrimary} disabled={n === 0 || pending} onClick={run}>
            {restoreButtonLabel(ready.expect.target, n)}
          </button>
        )}
      </div>
      {dialog}
    </div>
  );
}
