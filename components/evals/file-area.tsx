"use client";

import { useState } from "react";
import { finishEvalMaterialUpload, startEvalMaterialUpload } from "../../app/(app)/evals/file-actions";
import { ATTACH_ACCEPT, ATTACH_LABEL } from "../../lib/ai/writer.ts";
import {
  EVAL_DOC_TYPES,
  EVAL_DOC_TYPE_LABEL,
  EVAL_EDITION_MAX,
  EVAL_MATERIALS_BUCKET,
  checkEvalMaterialFields,
  defaultEvidence,
  evalMaterialNameProblem,
  evidenceLockReason,
} from "../../lib/evals/files.ts";
import { FileDrop } from "../ui/file-drop";
import { T } from "../ui/kit";
import { type EvalMaterialItem, type EvalNoOption, FileRow } from "./file-row";

/** 지표 파일 영역에 필요한 그 지표의 설정(평가내용 칸·대상 고르기용) */
export interface FileAreaUnit {
  id: string;
  name: string;
  /** project = 평가내용 하나가 사업 한 건 — 이때만 평가내용 칸이 보임 */
  itemMode: "criteria" | "project";
  /** 평가내용 번호·이름(사업 방식이면 설정에서 적은 사업명이 앞섬) */
  evalNos: EvalNoOption[];
}

/**
 * 자료 파일 영역(올리기 + 목록). unit이 없으면 평가구분 공통 파일 전용, 있으면 「이 지표 / 평가구분 공통」을 고름.
 * 지표 초안 화면(회차 4)도 이 부품을 그대로 가져다 씀. 올리기 전에 외부 AI 확인(P15)을 받아야 파일 선택이 열림.
 * 올릴 때 칸 검사는 서버와 같은 함수(checkEvalMaterialFields)
 */
export function FileArea({ kind, unit, items, canEdit }: { kind: string; unit: FileAreaUnit | null; items: EvalMaterialItem[]; canEdit: boolean }) {
  const [target, setTarget] = useState<"unit" | "common">(unit ? "unit" : "common");
  const [docType, setDocType] = useState<number>(1);
  const [evidence, setEvidence] = useState(true);
  const [scanned, setScanned] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  const [evalNo, setEvalNo] = useState(0);
  const [edition, setEdition] = useState("");
  const [asOf, setAsOf] = useState("");
  const [ack, setAck] = useState(false);

  const unitId = unit && target === "unit" ? unit.id : null;
  const project = Boolean(unit && target === "unit" && unit.itemMode === "project");
  const lock = evidenceLockReason(docType as (typeof EVAL_DOC_TYPES)[number], scanned);
  const evidenceOn = evidence && !lock;
  const fields = {
    docType,
    isEvidence: evidenceOn,
    evalNo: project ? evalNo : 0,
    edition,
    asOf: asOf || null,
  };
  const check = checkEvalMaterialFields(fields, { scanned, target: unitId && unit ? { itemMode: unit.itemMode, evalCount: unit.evalNos.length } : null });
  const ready = ack && check.ok;

  const shown = unit ? items.filter((m) => m.unitId === null || m.unitId === unit.id) : items.filter((m) => m.unitId === null);
  const evalNos = unit && unit.itemMode === "project" ? unit.evalNos : null;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {canEdit && (
        <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-line p-3">
          <div className="grid min-w-0 grid-cols-2 gap-3 max-md:grid-cols-1">
            {unit && (
              <label className={T.label}>
                대상
                <select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value === "common" ? "common" : "unit");
                    setEvalNo(0);
                  }}
                  className={T.field}
                >
                  <option value="unit">이 지표 ({unit.name})</option>
                  <option value="common">평가구분 공통 (모든 지표)</option>
                </select>
              </label>
            )}
            <label className={T.label}>
              자료 종류
              <select
                value={docType}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setDocType(next);
                  setEvidence(defaultEvidence(next as (typeof EVAL_DOC_TYPES)[number], scanned));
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
            {project && unit && (
              <label className={T.label}>
                평가내용
                <select value={evalNo} onChange={(e) => setEvalNo(Number(e.target.value))} className={T.field}>
                  <option value={0}>지표 전체</option>
                  {unit.evalNos.map((o) => (
                    <option key={o.no} value={o.no}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={T.label}>
              판 (작성일·버전)
              <input value={edition} onChange={(e) => setEdition(e.target.value)} maxLength={EVAL_EDITION_MAX} placeholder="예: 2025년 12월판" className={T.field} />
            </label>
            <label className={T.label}>
              실적 기준일
              <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className={T.field} />
            </label>
          </div>
          <div className="flex min-w-0 flex-wrap gap-x-5 gap-y-1.5">
            <label className="flex items-center gap-2 text-sm text-ink" title={lock ?? undefined}>
              <input type="checkbox" checked={evidenceOn} disabled={Boolean(lock)} onChange={(e) => setEvidence(e.target.checked)} />
              숫자·사실의 근거로 씀
              {lock && <span className="text-xs text-muted">(잠김)</span>}
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={scanned}
                onChange={(e) => {
                  setScanned(e.target.checked);
                  if (e.target.checked) setEvidence(false);
                }}
              />
              스캔본 (AI가 그림을 보고 읽음)
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={sensitive} onChange={(e) => setSensitive(e.target.checked)} />
              민감 자료로 표시
            </label>
          </div>
          {lock && <p className="text-xs leading-5 break-keep text-muted">{lock}.</p>}
          <label className="flex items-start gap-2 text-sm leading-6 break-keep text-ink">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1.5" />
            <span>이 파일의 글 전체가 외부 AI로 보내집니다. 개인 연락처·대외비가 없는지 확인했습니다.</span>
          </label>
          {!check.ok && (
            <p role="alert" className="text-xs text-error">
              {check.message}
            </p>
          )}
          {ready ? (
            <FileDrop
              bucket={EVAL_MATERIALS_BUCKET}
              items={[]}
              list={false}
              canEdit
              compact
              hint={`파일당 50MB · 받는 형식: ${ATTACH_LABEL} · 올리면 글 전체를 한 번 읽어 저장합니다`}
              accept={ATTACH_ACCEPT}
              checkName={evalMaterialNameProblem}
              start={(name, bytes) => startEvalMaterialUpload(kind, unitId, name, bytes)}
              finish={(path, name, _mime, bytes) => finishEvalMaterialUpload({ ...fields, kind, unitId, path, fileName: name, bytes, scanned, sensitive, aiAck: ack })}
              remove={async () => ({ ok: false, message: "" })}
            />
          ) : (
            <p className="rounded-lg border border-dashed border-field-line bg-field px-3 py-4 text-center text-xs leading-5 break-keep text-muted">
              {ack ? "위 칸을 바로잡으면 파일 선택이 열립니다." : "외부 AI 전송 확인에 체크하면 파일 선택이 열립니다."}
            </p>
          )}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="text-ui text-muted">아직 올린 자료가 없습니다.</p>
      ) : (
        <ul className="flex min-w-0 flex-col rounded-md border border-line">
          {shown.map((m) => (
            <FileRow key={m.id} kind={kind} item={m} canEdit={canEdit} evalNos={m.unitId && unit && m.unitId === unit.id ? evalNos : null} showScope={Boolean(unit)} />
          ))}
        </ul>
      )}
    </div>
  );
}
