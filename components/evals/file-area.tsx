"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { finishEvalMaterialUpload, startEvalMaterialUpload } from "../../app/(app)/evals/file-actions";
import { ATTACH_ACCEPT, ATTACH_LABEL } from "../../lib/ai/writer.ts";
import type { SizeRow } from "../../lib/evals/estimate.ts";
import {
  AI_EXCLUDED_REASON,
  EVAL_DOC_TYPES,
  EVAL_DOC_TYPE_LABEL,
  EVAL_EDITION_MAX,
  EVAL_MATERIALS_BUCKET,
  SENSITIVE_MEANING,
  checkEvalMaterialFields,
  defaultEvidence,
  evalMaterialNameProblem,
  evidenceLockReason,
} from "../../lib/evals/files.ts";
import { homeOf, inScope, scopeColumn } from "../../lib/evals/scope.ts";
import { UPLOAD_ANCHOR } from "../../lib/evals/upload-needs.ts";
import { PEER_NOTE, type PickMode, isPeerDoc, nearNotice, overMessage, rangeProblem, scopeOfPick } from "../../lib/evals/scope-view.ts";
import { FileDrop } from "../ui/file-drop";
import { T } from "../ui/kit";
import { type EvalMaterialItem, type EvalNoOption, FileRow } from "./file-row";
import { ScopePick } from "./scope-pick";
import { SizePreview, SizeTable, useSizePreview } from "./size-preview";

/** 자료 파일 영역에 필요한 지표의 설정(평가내용 칸·범위 고르기용) */
export interface FileAreaUnit {
  id: string;
  /** 지표 번호(공식 번호, 없으면 id) — 범위 고르기 목록에 보임 */
  no: string;
  name: string;
  /** project = 평가내용 하나가 사업 한 건 — 범위가 이 지표 하나일 때만 평가내용 칸이 보임 */
  itemMode: "criteria" | "project";
  /** 평가내용 번호·이름(사업 방식이면 설정에서 적은 사업명이 앞섬) */
  evalNos: EvalNoOption[];
}

/**
 * 자료 파일 영역(목록 + 「파일 올리기」). unit이 없으면(설정 화면) 평가구분 공통 + 지표 2개 이상 파일, 있으면(작업대) 범위에 그 지표가 든 파일 — 판정은 inScope(scope, unit.id)뿐.
 * 올릴 때 「범위」를 고름(2026-11-27 XFILE): 이 지표만(작업대에서만) · 지표 지정(여러 지표 — 같은 파일을 지표마다 따로 올리지 않음) · 평가구분 공통. 범위를 고르면 그 지표들의 요청 크기(여유)를 미리 보이고,
 * 올린 뒤 서버가 읽은 글자 수로 다시 세어 상한을 넘으면 저장하지 않음(행·파일을 지우고 넘는 지표 표를 돌려줌), 80%를 넘으면 저장하고 알림.
 * 지표 초안 화면·설정 › 지표 옆 창·평가구분 탭이 이 부품을 그대로 씀. 올리기 양식은 「파일 올리기」를 눌러야 펼쳐지고, 올리기가 다 성공하거나 「닫기」를 누르면 접힘.
 * 올리기 전에 외부 AI 확인(P15)을 받아야 파일 선택이 열림(접었다 펴면 다시 확인). 「AI에 보내지 않음」을 켜면 받지 않음(보내지 않으므로 — 나중에 끌 때 받음).
 * 올릴 때 칸 검사는 서버와 같은 함수(checkEvalMaterialFields)
 */
export function FileArea({
  kind,
  unit,
  units,
  items,
  canEdit,
  preset = null,
}: {
  kind: string;
  unit: FileAreaUnit | null;
  units: FileAreaUnit[];
  items: EvalMaterialItem[];
  canEdit: boolean;
  /**
   * 「올릴 자료」의 「이 자료 올리기」(2026-12-07 결정 3 A — lib/evals/upload-needs.ts readNeedPreset): 양식을 펼친 채로 시작하고 종류 ①·숫자 근거 켬·범위 이 지표·평가내용 번호를 미리 채우며
   * 실적 기준일 칸을 강조. 값이 바뀌면 부르는 쪽이 key로 새로 그림. unit이 없으면(설정 화면) 무시
   */
  preset?: { evalNo: number } | null;
}) {
  const pre = unit ? preset : null;
  const [mode, setMode] = useState<PickMode>(unit ? "home" : "common");
  const [ids, setIds] = useState<string[]>(unit ? [unit.id] : []);
  const [docType, setDocType] = useState<number>(1);
  const [evidence, setEvidence] = useState(true);
  const [scanned, setScanned] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  const [aiExcluded, setAiExcluded] = useState(false);
  const [evalNo, setEvalNo] = useState(pre && unit?.evalNos.some((o) => o.no === pre.evalNo) ? pre.evalNo : 0);
  const [edition, setEdition] = useState("");
  const [asOf, setAsOf] = useState("");
  const [ack, setAck] = useState(false);
  const [open, setOpen] = useState(Boolean(pre));
  /** 저장이 거절된 올리기의 넘는 지표 표(다음 올리기를 시작하면 지움) */
  const [over, setOver] = useState<SizeRow[] | null>(null);
  /** 저장은 됐지만 상한의 80%를 넘은 지표 알림 — 양식이 접혀도 남음(다시 열면 지움) */
  const [notice, setNotice] = useState<string | null>(null);
  const router = useRouter();
  // 이번 올리기 묶음에서 시작한 수·등록까지 된 수·거절이 있었는지(FileDrop이 다 끝나면 onChange를 부름 — 모두 성공했을 때만 양식을 접음)
  const tally = useRef({ started: 0, done: 0, bad: false });
  const close = () => {
    setOpen(false);
    setAck(false);
  };

  const problem = rangeProblem(mode, ids);
  const scope = scopeOfPick(mode, ids, unit?.id ?? null);
  // 평가내용 칸은 범위가 사업 방식 지표 하나일 때만(여러 지표·공통이면 0 — 번호의 뜻이 지표마다 다름)
  const single = scope && scope.length === 1 ? (units.find((u) => u.id === scope[0]) ?? null) : null;
  const project = single?.itemMode === "project";
  const lock = evidenceLockReason(docType as (typeof EVAL_DOC_TYPES)[number], scanned, aiExcluded);
  const evidenceOn = evidence && !lock;
  const fields = {
    docType,
    isEvidence: evidenceOn,
    evalNo: project ? evalNo : 0,
    edition,
    asOf: asOf || null,
  };
  const check = checkEvalMaterialFields(fields, { scanned, aiExcluded, target: single ? { itemMode: single.itemMode, evalCount: single.evalNos.length } : null, units: scope === null ? 0 : scope.length });
  const ready = (ack || aiExcluded) && check.ok && !problem;
  // 올린 자리(저장 폴더): 공통 null · 아니면 고른 지표 중 첫 지표(lib/evals/scope.ts homeOf)
  const unitId = scope === null ? null : homeOf(scope);
  const preview = useSizePreview(kind, open && !problem ? { scopeOnly: scope } : null);

  const shown = unit ? items.filter((m) => inScope(m.scope, unit.id)) : items.filter((m) => m.scope === null || m.scope.length > 1);
  // 평가내용 번호는 범위가 이 지표 하나인 사업 방식 지표 파일에만
  const evalNosOf = (m: EvalMaterialItem): EvalNoOption[] | null => (unit && unit.itemMode === "project" && m.scope?.length === 1 && m.scope[0] === unit.id ? unit.evalNos : null);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {shown.length === 0 ? (
        <p className="text-ui text-muted">아직 올린 자료가 없습니다.</p>
      ) : (
        <ul className="flex min-w-0 flex-col rounded-md border border-line">
          {shown.map((m) => (
            <FileRow key={m.id} kind={kind} item={m} units={units} canEdit={canEdit} evalNos={evalNosOf(m)} />
          ))}
        </ul>
      )}
      {notice && (
        <p role="status" className="text-xs leading-5 break-keep text-muted">
          {notice}
        </p>
      )}
      {canEdit && !open && (
        <button
          type="button"
          onClick={() => {
            setNotice(null);
            setOpen(true);
          }}
          className={`${T.btnSm} self-start`}
        >
          파일 올리기
        </button>
      )}
      {canEdit && open && (
        <div id={UPLOAD_ANCHOR} className="flex min-w-0 scroll-mt-4 flex-col gap-3 rounded-lg border border-line p-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-muted">파일 올리기</h4>
            <button type="button" onClick={close} className="shrink-0 text-xs text-muted underline hover:text-navy">
              닫기
            </button>
          </div>
          <ScopePick
            units={units}
            mode={mode}
            ids={ids}
            home={unit}
            onChange={(m, i) => {
              setMode(m);
              setIds(i);
              setEvalNo(0);
            }}
          />
          {problem && (
            <p role="alert" className="text-xs text-error">
              {problem}
            </p>
          )}
          <SizePreview state={preview} how="upload" />
          <div className="grid min-w-0 grid-cols-2 gap-3 max-md:grid-cols-1">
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
            {project && single && (
              <label className={T.label}>
                평가내용
                <select value={evalNo} onChange={(e) => setEvalNo(Number(e.target.value))} className={T.field}>
                  <option value={0}>지표 전체</option>
                  {single.evalNos.map((o) => (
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
            <label className={`${T.label} ${pre && !asOf ? "rounded-md bg-warn-bg text-warn" : ""}`}>
              실적 기준일{pre && !asOf ? " — 실적 기간 안인지 봅니다" : ""}
              <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className={T.field} />
            </label>
          </div>
          {isPeerDoc(docType) && !aiExcluded && <p className="text-xs leading-5 break-keep text-muted">{PEER_NOTE}</p>}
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
            <label className="flex items-center gap-2 text-sm text-ink" title={SENSITIVE_MEANING}>
              <input type="checkbox" checked={sensitive} onChange={(e) => setSensitive(e.target.checked)} />
              민감 자료로 표시
            </label>
            <label className="flex items-center gap-2 text-sm text-ink" title={AI_EXCLUDED_REASON}>
              <input
                type="checkbox"
                checked={aiExcluded}
                onChange={(e) => {
                  setAiExcluded(e.target.checked);
                  if (e.target.checked) setEvidence(false);
                }}
              />
              AI에 보내지 않음
            </label>
          </div>
          {lock && <p className="text-xs leading-5 break-keep text-muted">{lock}.</p>}
          {aiExcluded ? (
            <p className="text-sm leading-6 break-keep text-ink">외부 AI로 보내지 않습니다. 구성안·집필에 쓰지 않고 목록·내려받기에만 남습니다.</p>
          ) : (
            <label className="flex items-start gap-2 text-sm leading-6 break-keep text-ink">
              <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1.5" />
              <span>이 파일의 글 전체를 외부 AI로 보냅니다. 개인 연락처·대외비가 없는지 확인했습니다.</span>
            </label>
          )}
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
              checkName={(name) => {
                const nameProblem = evalMaterialNameProblem(name);
                if (nameProblem) tally.current.bad = true;
                return nameProblem;
              }}
              start={async (name, bytes) => {
                if (tally.current.started === 0) {
                  setOver(null);
                  setNotice(null);
                }
                tally.current.started += 1;
                const r = await startEvalMaterialUpload(kind, unitId, name, bytes);
                if (!r.ok) tally.current.bad = true;
                return r;
              }}
              finish={async (path, name, _mime, bytes) => {
                // 공통은 unitIds를 안 보냄(올린 자리 null = 공통, 옛 뜻 그대로) — 지표 지정·이 지표만은 고른 지표들(정렬본)
                const r = await finishEvalMaterialUpload({ ...fields, kind, unitId, path, fileName: name, bytes, scanned, sensitive, aiExcluded, aiAck: ack, ...(scope === null ? {} : { unitIds: scopeColumn(scope) }) });
                if (r.over?.length) {
                  setOver(r.over);
                  tally.current.bad = true;
                  return { ...r, ok: false, message: overMessage(r.over, "upload") };
                }
                if (r.ok) {
                  tally.current.done += 1;
                  const n = nearNotice(r.near ?? []);
                  if (n) setNotice(n);
                } else tally.current.bad = true;
                return r;
              }}
              onChange={() => {
                const t = tally.current;
                if (!t.bad && t.started > 0 && t.done === t.started) close();
                tally.current = { started: 0, done: 0, bad: false };
                router.refresh();
              }}
              remove={async () => ({ ok: false, message: "" })}
            />
          ) : (
            <p className="rounded-lg border border-dashed border-field-line bg-field px-3 py-4 text-center text-xs leading-5 break-keep text-muted">
              {problem ? "범위에 넣을 지표를 고르면 파일 선택이 열립니다." : ack || aiExcluded ? "위 칸을 바로잡으면 파일 선택이 열립니다." : "외부 AI 전송 확인에 체크하면 파일 선택이 열립니다."}
            </p>
          )}
          {over && (
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-semibold text-warn">저장하지 못한 올리기 — 넘는 지표(지금 → 올린 뒤)</p>
              <SizeTable rows={over} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
