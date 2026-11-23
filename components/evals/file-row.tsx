"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteEvalMaterial, updateEvalMaterial } from "../../app/(app)/evals/file-actions";
import { fmtDateTime } from "../../lib/format.ts";
import { EVAL_DOC_TYPES, EVAL_DOC_TYPE_LABEL, EVAL_EDITION_MAX, type EvalDocType, evidenceAllowed, evidenceLockReason, isEvalDocType, isScannedFile } from "../../lib/evals/files.ts";
import { Tag, T } from "../ui/kit";
import { useAsk } from "../ui/confirm-dialog";

/** 서버가 읽어 넘기는 자료 파일 한 줄(eval_materials) */
export interface EvalMaterialItem {
  id: string;
  /** null = 평가구분 공통 파일 */
  unitId: string | null;
  fileName: string;
  bytes: number | null;
  docType: number;
  /** 칸에 켜진 값 */
  isEvidence: boolean;
  /** 요청 때 실제로 숫자 근거인지(종류·스캔·그림 설명까지 본 판정 — materialIsEvidence) */
  evidenceEffective: boolean;
  evalNo: number;
  edition: string | null;
  asOf: string | null;
  scanned: boolean;
  parseStatus: "pending" | "parsed" | "failed";
  parseError: string | null;
  chars: number | null;
  createdAt: string;
  url: string | null;
}

const size = (b: number | null) => (b === null ? "" : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const charsLabel = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)}만 자` : `${n}자`);

export interface EvalNoOption {
  no: number;
  label: string;
}

/** 목록 한 줄: 이름·종류·근거·평가내용·판·기준일·읽기 상태·크기. 평가담당은 칸 고치기·삭제 */
export function FileRow({ kind, item, canEdit, evalNos, showScope }: { kind: string; item: EvalMaterialItem; canEdit: boolean; evalNos: EvalNoOption[] | null; showScope: boolean }) {
  const router = useRouter();
  const { ask, dialog } = useAsk();
  const [pending, run] = useTransition();
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [docType, setDocType] = useState<number>(item.docType);
  const [evidence, setEvidence] = useState(item.isEvidence);
  const [evalNo, setEvalNo] = useState(item.evalNo);
  const [edition, setEdition] = useState(item.edition ?? "");
  const [asOf, setAsOf] = useState(item.asOf ?? "");

  const scanned = isScannedFile(item.fileName, item.scanned);
  const valid = isEvalDocType(docType);
  const lock = valid ? evidenceLockReason(docType as EvalDocType, scanned) : null;
  const evalLabel = item.evalNo > 0 ? (evalNos?.find((o) => o.no === item.evalNo)?.label ?? `평가내용 ${item.evalNo}`) : null;
  const typeLabel = isEvalDocType(item.docType) ? EVAL_DOC_TYPE_LABEL[item.docType] : "종류 없음";

  const save = () =>
    run(async () => {
      setErr(null);
      const r = await updateEvalMaterial(kind, item.id, { docType, isEvidence: evidence && !lock, evalNo, edition, asOf: asOf || null });
      if (!r.ok) {
        setErr(r.message);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  const remove = () =>
    ask([{ title: `「${item.fileName}」을(를) 지울까요?`, body: ["지운 파일은 되돌릴 수 없습니다."], confirmLabel: "삭제" }], () =>
      run(async () => {
        const r = await deleteEvalMaterial(kind, item.id);
        if (!r.ok) setErr(r.message);
        router.refresh();
      }),
    );

  return (
    <li className="flex min-w-0 flex-col gap-1.5 border-b border-row-line px-3 py-2.5 last:border-b-0">
      {dialog}
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-10 shrink-0 font-mono text-xs text-muted uppercase">{(item.fileName.split(".").pop() ?? "").slice(0, 5)}</span>
        {item.url ? (
          <a href={item.url} className="min-w-0 truncate text-ui text-link" title={item.fileName}>
            {item.fileName}
          </a>
        ) : (
          <span className="min-w-0 truncate text-ui" title={item.fileName}>
            {item.fileName}
          </span>
        )}
        {showScope && <Tag title={item.unitId ? `${item.unitId} 지표 파일` : "평가구분의 모든 지표에 쓰는 공통 파일"}>{item.unitId ? "지표" : "공통"}</Tag>}
        {item.evidenceEffective ? <Tag tone="link" title="숫자·사실의 근거로 씁니다">근거</Tag> : <Tag title="숫자 근거로 쓰지 않습니다(참고·기준 자료)">근거 아님</Tag>}
        {item.scanned && <Tag tone="warn" title="AI가 그림을 보고 적은 글로 읽습니다">스캔</Tag>}
        {item.parseStatus === "failed" ? (
          <Tag tone="warn" title={item.parseError ?? "읽지 못했습니다"}>
            AI가 못 읽음
          </Tag>
        ) : item.parseStatus === "pending" ? (
          <Tag title="올린 뒤 아직 읽지 않았습니다(요청 때 다시 읽음)">읽기 대기</Tag>
        ) : (
          item.chars != null && <span className="shrink-0 font-mono text-xs text-muted-2">{charsLabel(item.chars)}</span>
        )}
        <span className="ml-auto shrink-0 font-mono text-xs text-muted">{size(item.bytes)}</span>
        {canEdit && !editing && (
          <>
            <button type="button" disabled={pending} onClick={() => setEditing(true)} className="shrink-0 text-xs text-muted underline hover:text-navy" aria-label={`${item.fileName} 칸 고치기`}>
              고치기
            </button>
            <button type="button" disabled={pending} onClick={remove} className="shrink-0 text-xs text-muted underline hover:text-warn" aria-label={`${item.fileName} 삭제`}>
              삭제
            </button>
          </>
        )}
      </div>
      <p className="ml-12 min-w-0 text-xs leading-5 break-keep text-muted-2">
        {[typeLabel, evalLabel, item.edition && `판 ${item.edition}`, item.asOf && `기준일 ${item.asOf}`, fmtDateTime(item.createdAt)].filter(Boolean).join(" · ")}
      </p>
      {editing && (
        <div className="ml-12 flex min-w-0 flex-col gap-2 rounded-md border border-line bg-field p-3">
          <div className="grid min-w-0 grid-cols-2 gap-2 max-md:grid-cols-1">
            <label className={T.label}>
              자료 종류
              <select
                value={docType}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setDocType(next);
                  if (isEvalDocType(next) && !evidenceAllowed(next, scanned)) setEvidence(false);
                }}
                className={T.field}
              >
                {EVAL_DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EVAL_DOC_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            {evalNos && (
              <label className={T.label}>
                평가내용
                <select value={evalNo} onChange={(e) => setEvalNo(Number(e.target.value))} className={T.field}>
                  <option value={0}>지표 전체</option>
                  {evalNos.map((o) => (
                    <option key={o.no} value={o.no}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={T.label}>
              판
              <input value={edition} onChange={(e) => setEdition(e.target.value)} maxLength={EVAL_EDITION_MAX} className={T.field} />
            </label>
            <label className={T.label}>
              실적 기준일
              <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className={T.field} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink" title={lock ?? undefined}>
            <input type="checkbox" checked={evidence && !lock} disabled={Boolean(lock)} onChange={(e) => setEvidence(e.target.checked)} />
            숫자·사실의 근거로 씀
            {lock && <span className="text-xs text-muted">({lock})</span>}
          </label>
          <div className="flex items-center gap-2">
            <button type="button" disabled={pending} onClick={save} className={T.btnPrimarySm}>
              {pending ? "저장 중…" : "저장"}
            </button>
            <button type="button" disabled={pending} onClick={() => { setEditing(false); setErr(null); }} className={T.btnSm}>
              취소
            </button>
          </div>
        </div>
      )}
      {err && (
        <p role="alert" className="ml-12 text-xs text-error">
          {err}
        </p>
      )}
    </li>
  );
}
