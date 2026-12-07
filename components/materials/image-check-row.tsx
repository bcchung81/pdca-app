"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { checkImageRead } from "../../app/(app)/materials/image-actions";
import { IMAGE_EDIT_MAX, type ImageCheckAction, SEGMENT_STATE_LABEL, numberParts } from "../../app/(app)/materials/image-model.ts";
import { T, Tag } from "../ui/kit";

/** 확인한 뒤 알림(2026-12-07 그림 판독 — 확인한 그림의 수치는 근거가 되고, 화면의 없는 숫자 다시 세기가 바로 반영) */
const AFTER_CHECK = "이 그림의 수치가 일반 수치가 됩니다(초안을 다시 쓰지 않아도 화면 다시 세기에 반영).";

const STATE_TONE = { pending: "warn", confirmed: "link", edited: "navy" } as const;

/** 판독 글 — 수치는 굵게 */
function ReadText({ text }: { text: string }) {
  return (
    <p className="text-sm leading-7 break-keep whitespace-pre-wrap text-ink">
      {numberParts(text).map((p, i) =>
        p.num ? (
          <b key={i} className="rounded-sm bg-warn-bg px-0.5 font-semibold text-ink">
            {p.text}
          </b>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  );
}

/**
 * 그림 판독 구간 한 줄(확인 페이지): 왼쪽 원본 그림(그림 보기 라우트 — 그림이 아니면(스캔 PDF 등) 「원본 열기」 링크) | 오른쪽 판독 글(수치 굵게)·상태 칩·
 * 「맞음」·「고치기」(글 칸 → 「고쳐서 저장」)·「확인 취소」. canWrite가 아니면(쓸 수 없는 사람·부서 화면 보기) 읽기만. 저장은 서버 액션 checkImageRead(rpc)
 */
export function ImageCheckRow(props: {
  table: string;
  id: string;
  seg: { key: string; label: string; text: string };
  state: "pending" | "confirmed" | "edited";
  /** 확인했지만 그 뒤 판독 글이 바뀌어 다시 확인해야 함 */
  stale: boolean;
  /** 고친 글(state가 edited일 때) */
  editedText?: string;
  /** 같은 그림이 파일에 나온 횟수(2번 이상이면 표시 — 확인은 한 번) */
  repeats: number;
  imgSrc: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(props.editedText ?? props.seg.text);
  const [broken, setBroken] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (action: ImageCheckAction, text?: string) =>
    start(async () => {
      setMsg(null);
      const r = await checkImageRead({ table: props.table, id: props.id, key: props.seg.key, action, text });
      if (!r.ok) {
        setMsg({ ok: false, text: r.message ?? "저장하지 못했습니다." });
        return;
      }
      setEditing(false);
      setMsg({ ok: true, text: action === "clear" ? "확인을 취소했습니다 — 이 그림의 수치는 다시 「그림 판독·확인 전」입니다." : AFTER_CHECK });
      router.refresh();
    });
  const checked = props.state !== "pending";

  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 border-b border-row-line px-5 py-4 last:border-b-0 max-md:grid-cols-1 max-md:px-3">
      <div className="flex min-w-0 flex-col gap-1">
        {broken ? (
          <a href={props.imgSrc} target="_blank" rel="noreferrer" className="flex h-40 items-center justify-center rounded-md border border-line bg-field text-ui text-link">
            원본 열기
          </a>
        ) : (
          // 원본 그림(비공개 — 사용자 권한으로 내려받아 서버가 보냄). next/image 최적화를 거치지 않음
          // eslint-disable-next-line @next/next/no-img-element
          <img src={props.imgSrc} alt={`${props.seg.label} 원본`} loading="lazy" onError={() => setBroken(true)} className="max-h-[480px] w-full rounded-md border border-line bg-white object-contain" />
        )}
        <a href={props.imgSrc} target="_blank" rel="noreferrer" className="self-start text-xs text-link">
          새 창에서 크게 보기
        </a>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-sm font-semibold text-navy" title={props.seg.label}>
            {props.seg.label}
          </span>
          <Tag tone={STATE_TONE[props.state]} title={props.stale ? "확인한 뒤 판독 글이 바뀌어 다시 확인해야 합니다" : undefined}>
            {props.stale ? "다시 확인" : SEGMENT_STATE_LABEL[props.state]}
          </Tag>
          {props.repeats > 1 && <Tag title="같은 그림이 파일에 여러 번 나옵니다 — 확인은 한 번이면 모두에 적용">{props.repeats}번 나옴</Tag>}
        </div>
        {props.state === "edited" && !editing ? (
          <>
            <ReadText text={props.editedText ?? ""} />
            <details className="text-xs text-muted">
              <summary className="cursor-pointer">AI가 적은 글 보기</summary>
              <div className="mt-1 opacity-80">
                <ReadText text={props.seg.text} />
              </div>
            </details>
          </>
        ) : !editing ? (
          <ReadText text={props.seg.text} />
        ) : (
          <label className={T.label}>
            고친 글(원본 그림과 대조해 수치를 바로잡음)
            <textarea value={draft} maxLength={IMAGE_EDIT_MAX} rows={6} onChange={(e) => setDraft(e.target.value)} className="min-w-0 rounded-md border border-field-line bg-paper px-2.5 py-1.5 text-sm leading-6 text-ink" />
          </label>
        )}
        {props.canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            {editing ? (
              <>
                <button type="button" disabled={pending || !draft.trim()} onClick={() => run("edit", draft)} className={T.btnPrimarySm}>
                  {pending ? "저장 중…" : "고쳐서 저장"}
                </button>
                <button type="button" disabled={pending} onClick={() => setEditing(false)} className={T.btnSm}>
                  취소
                </button>
              </>
            ) : (
              <>
                {props.state !== "confirmed" && (
                  <button type="button" disabled={pending} onClick={() => run("confirm")} className={T.btnPrimarySm} title="원본 그림과 대조해 판독 글이 맞으면">
                    맞음
                  </button>
                )}
                <button type="button" disabled={pending} onClick={() => setEditing(true)} className={T.btnSm}>
                  고치기
                </button>
                {checked && (
                  <button type="button" disabled={pending} onClick={() => run("clear")} className={T.btnSm}>
                    확인 취소
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={`text-xs break-keep ${msg.ok ? "text-muted-2" : "text-error"}`}>
            {msg.text}
          </p>
        )}
      </div>
    </li>
  );
}
