"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useRef, useState, useTransition } from "react";
import { fmtDateTime } from "../../lib/format.ts";
import { createBrowserSupabase } from "../../lib/supabase/browser.ts";
import { useAsk } from "./confirm-dialog";
import { T } from "./kit";

export interface FileItem {
  id: string;
  fileName: string;
  bytes: number | null;
  createdAt: string;
  /** 올린 사람 이름(못 읽은 프로필은 「다른 사용자」 — lib/users/who.ts). 없으면 안 보임 */
  uploadedBy?: string | null;
  /** 지울 수 없는 까닭(확정된 보고서의 근거 자료 등) — 있으면 삭제 단추를 끄고 까닭을 title로 */
  locked?: string | null;
  url: string | null;
  /** AI가 못 읽었는지(참고자료 설계 1단계) — 있으면 「AI가 못 읽음」 표지를 보임 */
  parseError?: string | null;
  /** 읽은 글 수(읽었을 때만) */
  chars?: number | null;
}

/** 「올린 사람 · 11.04 14:20」(올린 사람 기록이 없으면 때만) */
const uploadedLabel = (m: Pick<FileItem, "uploadedBy" | "createdAt">) => [m.uploadedBy, fmtDateTime(m.createdAt)].filter(Boolean).join(" · ");

/** 읽은 글 수(1만 자 이상은 「1.1만 자」, 미만은 「n자」) */
const charsLabel = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)}만 자` : `${n}자`);

type Ok = { ok: boolean; message?: string };
type StartUpload = (name: string, size: number) => Promise<{ ok: true; path: string; token: string } | { ok: false; message: string }>;
/** parseError = 등록은 됐지만 AI가 못 읽음(참고자료 설계 1단계 — 올리기 자체는 성공), notice = 저장은 했지만 알릴 것(요청 크기 80%·같은 파일 — lib/cards/material-size.ts) */
type FinishUpload = (path: string, name: string, mime: string, size: number) => Promise<Ok & { id?: string; parseError?: string; notice?: string }>;

/** 서명 업로드 한 건: 서버가 주소를 주면 브라우저가 저장소에 바로 올리고(함수 본문 한도와 무관) 서버가 목록에 등록. FileDrop·AI 작성지원 공용 */
export async function uploadSigned(bucket: string, file: File, start: StartUpload, finish: FinishUpload): Promise<Ok & { id?: string; parseError?: string; notice?: string }> {
  const s = await start(file.name, file.size);
  if (!s.ok) return { ok: false, message: s.message };
  const { error } = await createBrowserSupabase().storage.from(bucket).uploadToSignedUrl(s.path, s.token, file, { contentType: file.type || "application/octet-stream" });
  if (error) return { ok: false, message: `${file.name}: 올리지 못했습니다.` };
  const f = await finish(s.path, file.name, file.type, file.size);
  return f.ok ? { ok: true, id: f.id, parseError: f.parseError, notice: f.notice } : { ok: false, message: f.message ?? "등록하지 못했습니다." };
}

/**
 * 파일 끌어 놓기·골라 올리기 + 목록(공용). 서버가 서명 업로드 주소를 주면(저장소 insert 권한 = RLS) 브라우저가 저장소에 바로 올리고,
 * 올린 뒤 서버가 목록에 등록합니다 — Vercel 함수 본문 한도(4.5MB)를 거치지 않습니다.
 */
export function FileDrop(props: {
  bucket: string;
  items: FileItem[];
  canEdit: boolean;
  hint: string;
  maxLabel?: string;
  accept?: string;
  /** 올리기 전 파일 이름 검사 — 거절 문구를 돌려주면 그 파일은 올리지 않고 보임(없으면 검사 안 함) */
  checkName?: (name: string) => string | null;
  start: StartUpload;
  finish: FinishUpload;
  remove: (id: string) => Promise<Ok>;
  /** 올리거나 지운 뒤(기본: 화면 새로 고침) */
  onChange?: () => void;
  compact?: boolean;
  /** false면 올리기 칸만(목록은 쓰는 쪽이 따로 그림) */
  list?: boolean;
  /** 목록 줄의 파일 이름 뒤에 덧붙일 것(예: 그림 판독 칩) */
  rowExtra?: (m: FileItem) => ReactNode;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [pending, start] = useTransition();
  const { ask, dialog } = useAsk();
  const changed = () => (props.onChange ? props.onChange() : router.refresh());
  const remove = (m: FileItem) =>
    ask([{ title: `「${m.fileName}」을(를) 지울까요?`, body: ["지운 파일은 되돌릴 수 없습니다."], confirmLabel: "삭제" }], () =>
      start(async () => {
        const r = await props.remove(m.id);
        if (!r.ok) setErr(r.message ?? "지우지 못했습니다.");
        changed();
      }),
    );

  const upload = async (files: FileList | File[]) => {
    setErr(null);
    setNotice(null);
    const notices: string[] = [];
    for (const file of Array.from(files)) {
      const problem = props.checkName?.(file.name);
      if (problem) {
        setErr(problem);
        continue;
      }
      setBusy(`${file.name} 올리는 중…`);
      const r = await uploadSigned(props.bucket, file, props.start, props.finish);
      if (!r.ok) {
        setErr(r.message ?? "올리지 못했습니다.");
        break;
      }
      if (r.notice) notices.push(`「${file.name}」 — ${r.notice}`);
    }
    setBusy(null);
    if (notices.length) setNotice(notices.join(" / "));
    if (input.current) input.current.value = "";
    changed();
  };
  const size = (b: number | null) => (b === null ? "" : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

  return (
    <div className="flex flex-col gap-3">
      {dialog}
      {props.canEdit && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center gap-2 rounded-lg border border-dashed text-center ${props.compact ? "px-3 py-4" : "px-4 py-6"} ${over ? "border-navy bg-info-bg" : "border-field-line bg-field"}`}
        >
          <p className="text-sm text-ink">파일을 끌어 놓거나 눌러서 올리기</p>
          <p className="text-xs leading-5 text-muted">{props.hint}</p>
          <input ref={input} type="file" multiple accept={props.accept} className="sr-only" onChange={(e) => e.target.files && void upload(e.target.files)} aria-label="올릴 파일 고르기" />
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => input.current?.click()}
            className={T.btn}
          >
            파일 선택
          </button>
          {busy && (
            <p role="status" className="text-xs text-muted-2">
              {busy}
            </p>
          )}
          {notice && (
            <p role="status" className="text-xs text-warn">
              {notice}
            </p>
          )}
          {err && (
            <p role="alert" className="text-xs text-error">
              {err}
            </p>
          )}
        </div>
      )}
      {props.list === false ? null : props.items.length === 0 ? (
        <p className="text-ui text-muted">아직 올린 자료가 없습니다.</p>
      ) : (
        <ul className="flex flex-col rounded-md border border-line">
          {props.items.map((m) => (
            <li key={m.id} className="flex min-w-0 items-center gap-3 border-b border-row-line px-3 py-2 last:border-b-0">
              <span className="w-10 shrink-0 font-mono text-xs text-muted uppercase">{(m.fileName.split(".").pop() ?? "").slice(0, 5)}</span>
              {/* 좁은 옆 창(compact)은 올린 사람·때를 파일 이름 아래 둘째 줄에, 넓은 화면은 한 줄 끝에 */}
              <span className="flex min-w-0 grow flex-col">
                <span className="flex min-w-0 items-center gap-3">
                  {m.url ? (
                    <a href={m.url} className="min-w-0 truncate text-ui text-link" title={m.parseError ? `${m.fileName} — AI가 못 읽음: ${m.parseError}` : m.fileName}>
                      {m.fileName}
                    </a>
                  ) : (
                    <span className="min-w-0 truncate text-ui" title={m.parseError ? `AI가 못 읽음: ${m.parseError}` : undefined}>
                      {m.fileName}
                    </span>
                  )}
                  {m.parseError ? (
                    <span className="shrink-0 rounded-chip bg-warn-bg px-1 text-xs text-warn" title={m.parseError}>
                      AI가 못 읽음
                    </span>
                  ) : (
                    m.chars != null && <span className="shrink-0 font-mono text-xs text-muted-2">{charsLabel(m.chars)}</span>
                  )}
                  {props.rowExtra?.(m)}
                  <span className="ml-auto shrink-0 font-mono text-xs text-muted">{size(m.bytes)}</span>
                  {!props.compact && <span className="shrink-0 text-xs text-muted">{uploadedLabel(m)}</span>}
                </span>
                {props.compact && (
                  <span className="truncate text-xs text-muted" title={`올린 사람 · 올린 때: ${uploadedLabel(m)}`}>
                    {uploadedLabel(m)}
                  </span>
                )}
              </span>
              {props.canEdit && (
                <button
                  type="button"
                  disabled={pending || Boolean(m.locked)}
                  onClick={() => remove(m)}
                  className="shrink-0 text-xs text-muted underline hover:text-warn disabled:cursor-not-allowed disabled:no-underline disabled:hover:text-muted"
                  aria-label={`${m.fileName} 삭제`}
                  title={m.locked ?? undefined}
                >
                  삭제
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
