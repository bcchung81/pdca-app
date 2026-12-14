"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { finishFinalUpload, listFinalVersions, startFinalUpload, withdrawFinal } from "../../app/(app)/reports/cards/final-actions";
import { fmtDateTime } from "../../lib/format.ts";
import { DRAFT_VERSION_META } from "../../lib/reports/dom-hwpx/policy.ts";
import { FINAL_BUCKET } from "../../lib/storage/orphans.ts";
import { draftHrefs } from "../evals/unit-hrefs";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { uploadSigned } from "../ui/file-drop";
import { Tag } from "../ui/kit";
import type { DomHwpxItem, DomHwpxTarget } from "./dom-hwpx-download";
import { reportFontsReady } from "./report-font-probe";

// 경평 초안 최종본 창(2026-12-14 — docs/plan/경평초안-최종본-설계.md §3.5): 과제별 초안 더보기의 올리기·내리기·이력.
// 서버 액션(app/(app)/reports/cards/final-actions.ts)이 권한·잠금을 다시 판정하고, 이 창은 헛 요청을 줄이고 결과를 보임

/** 더보기 항목의 최종본 동작 */
export type FinalAct = "final-upload" | "final-withdraw" | "final-history";

/**
 * 「최종본 작업용 HWPX 내려받기」 대상: 경평 초안 화면 그대로 내려받기(dom-hwpx-download.tsx reportTarget)와 같은 값에
 * 사본 주소만 사업 조판 자리 모양(?for=hwpx&slot=1 — [uid]/html/route.ts). 그 부품·unit-hrefs는 고치지 않음
 */
export function finalCopyTarget(it: DomHwpxItem): DomHwpxTarget {
  const href = draftHrefs(it.uid);
  return {
    copyHref: `${href.copy}&slot=1`,
    postHref: href.post,
    frameSelector: ".k-frame",
    markAttr: "data-kfont",
    expectMark: reportFontsReady,
    requireMark: false,
    fontAttr: "data-kfont",
    versionMeta: DRAFT_VERSION_META,
    version: it.version,
    fonts: true,
    limitMm: it.limitMm,
    gzip: false,
    fallback: null,
  };
}

/** 고른 동작의 창 하나(null이면 없음) */
export function FinalDialogs({ uid, act, onClose }: { uid: string; act: FinalAct | null; onClose: () => void }) {
  if (act === "final-upload") return <UploadDialog uid={uid} onClose={onClose} />;
  if (act === "final-withdraw") return <WithdrawDialog uid={uid} onClose={onClose} />;
  if (act === "final-history") return <HistoryDialog uid={uid} onClose={onClose} />;
  return null;
}

const para = "text-ui leading-6 text-ink";

/** 올리기: 서명 업로드(Vercel 4.5MB 한도 회피 — file-drop.tsx uploadSigned) → 서버가 읽기·검사·등록, 알림(notice)은 창에 남겨 보임 */
function UploadDialog({ uid, onClose }: { uid: string; onClose: () => void }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const send = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    const r = await uploadSigned(
      FINAL_BUCKET,
      file,
      (name, size) => startFinalUpload(uid, name, size),
      (path, name) => finishFinalUpload(uid, path, name),
    );
    setBusy(false);
    if (!r.ok) {
      setErr(r.message ?? "올리지 못했습니다.");
      return;
    }
    setDone(r.notice ? `최종본을 올렸습니다 — ${r.notice}` : "최종본을 올렸습니다. 이 과제 초안은 잠겼습니다.");
    router.refresh();
  };
  return (
    <ConfirmDialog label="최종본 올리기" title="최종본 올리기" open onOpenChange={(v) => !v && onClose()} confirmLabel={busy ? "올리는 중…" : "올리기"} confirmDisabled={!file} noConfirm={Boolean(done)} pending={busy} onConfirm={() => void send()}>
      {done ? (
        <p role="status" className={para}>
          {done}
        </p>
      ) : (
        <>
          <p className={para}>「최종본 작업용 HWPX 내려받기」로 받은 파일을 한글에서 다듬은 뒤 <b>한글에서 저장한</b> HWPX·HWP를 올립니다.</p>
          <p className={para}>올리면 이 과제 초안은 잠깁니다 — 최종본을 내리면 다시 고칠 수 있습니다.</p>
          <input type="file" accept=".hwpx,.hwp" aria-label="올릴 최종본 파일" disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="min-w-0 text-ui" />
          {err && (
            <p role="alert" className="text-xs text-error">
              {err}
            </p>
          )}
        </>
      )}
    </ConfirmDialog>
  );
}

/** 내리기(확인 창) — 내린 판은 이력에 남음(D10) */
function WithdrawDialog({ uid, onClose }: { uid: string; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <ConfirmDialog
      label="최종본 내리기"
      title="최종본을 내릴까요?"
      open
      onOpenChange={(v) => !v && onClose()}
      confirmLabel="내리기"
      pending={pending}
      onConfirm={() =>
        start(async () => {
          const r = await withdrawFinal(uid);
          if (!r.ok) {
            setErr(r.message);
            return;
          }
          router.refresh();
          onClose();
        })
      }
    >
      <p className={para}>내리면 이 과제 초안을 다시 고칠 수 있고, 사업 조판의 이 과제 자리는 초안으로 돌아갑니다.</p>
      <p className={para}>내린 판은 「최종본 이력」에 남아 내려받을 수 있습니다.</p>
      {err && (
        <p role="alert" className="text-xs text-error">
          {err}
        </p>
      )}
    </ConfirmDialog>
  );
}

/** 이력: 올린 판 모두(최신순) — 판마다 원본 내려받기(/final?id=) */
function HistoryDialog({ uid, onClose }: { uid: string; onClose: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof listFinalVersions>> | null>(null);
  useEffect(() => {
    void listFinalVersions(uid).then(setData);
  }, [uid]);
  return (
    <ConfirmDialog label="최종본 이력" title="최종본 이력" open noConfirm onOpenChange={(v) => !v && onClose()} confirmLabel="" pending={false} onConfirm={onClose}>
      {!data ? (
        <p role="status" className="text-ui text-muted-2">
          불러오는 중…
        </p>
      ) : !data.ok ? (
        <p role="alert" className="text-xs text-error">
          {data.message}
        </p>
      ) : !data.items.length ? (
        <p className="text-ui text-muted">올린 최종본이 없습니다.</p>
      ) : (
        <ul className="flex max-h-[50vh] flex-col overflow-y-auto rounded-md border border-line">
          {data.items.map((v) => (
            <li key={v.id} className="flex min-w-0 flex-col gap-0.5 border-b border-row-line px-3 py-2 last:border-b-0">
              <span className="flex min-w-0 items-center gap-2">
                <a href={`/reports/cards/${uid}/final?id=${v.id}`} download className="min-w-0 truncate text-ui text-link" title={`${v.file_name} 내려받기`}>
                  {v.file_name}
                </a>
                {v.active && <Tag tone="navy">지금 최종본</Tag>}
              </span>
              <span className="text-xs text-muted">
                {`올림 ${fmtDateTime(v.created_at)} · ${v.uploader}`}
                {v.withdrawn_at ? ` · 내림 ${fmtDateTime(v.withdrawn_at)} · ${v.withdrawer ?? "—"}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </ConfirmDialog>
  );
}
