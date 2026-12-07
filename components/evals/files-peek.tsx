import Link from "next/link";
import { isUploadedLine } from "../../lib/evals/changed.ts";
import type { UnitEstimate } from "../../lib/evals/estimate.ts";
import { inScope } from "../../lib/evals/scope.ts";
import { UPLOAD_EVIDENCE_HINT, type UploadNeeds, needAnchor, needUploadHref } from "../../lib/evals/upload-needs.ts";
import { Peek, T, Tag } from "../ui/kit";
import { type FileAreaUnit, FileArea } from "./file-area";
import type { EvalMaterialItem } from "./file-row";
import { SizeMeter } from "./size-meter";

/**
 * 「자료」 옆 창(지표 초안 작업대 ?files=1 — 머리 「자료 N」·도구줄 경고 칩): 「올릴 자료 N」(needs가 있고 빈칸·항목이 있을 때만 — lib/evals/upload-needs.ts, 2026-12-07 결정 3 A)
 * → 「집필 뒤 재료가 바뀜」(있을 때만 — 집필 뒤 올린 파일이 있으면 「자료 반영 고치기」 안내) → 재료 크기(요청 크기 — 지표 하나의 UnitEstimate) → 자료 파일(목록 → 「파일 올리기」).
 * 「이 자료 올리기」는 자료 창 주소(filesHref)에 need=<평가내용>을 붙인 링크 — 페이지가 readNeedPreset으로 읽어 preset을 넘기면 올리기 양식이 펼쳐지고 미리 채워짐.
 * 근거 고르기는 작업대의 「근거 자료」 창(경평 초안과 같음), 파일 관리(올리기·범위·근거·민감·AI 제외·삭제)는 여기. 목록은 범위에 이 지표가 든 파일(공통 + 이 지표 + 여러 지표 파일)
 * 쓰기 단추는 canEdit(평가담당·관리자이고 확정 전)일 때만 — 성과관리팀·확정 중에는 목록만, 까닭은 note
 */
export function FilesPeek({
  kind,
  label,
  unit,
  items,
  estimate,
  units,
  changed,
  canEdit,
  note,
  closeHref,
  needs = null,
  filesHref = null,
  preset = null,
}: {
  kind: string;
  /** 지표 번호(공식 번호 또는 id) */
  label: string;
  unit: FileAreaUnit;
  items: EvalMaterialItem[];
  estimate: UnitEstimate | null;
  /** 이 평가구분의 활성 지표(범위 고르기 목록) */
  units: FileAreaUnit[];
  /** 집필 뒤 재료가 바뀐 것 한 줄씩(참고 등급 알림) */
  changed: string[];
  canEdit: boolean;
  /** 읽기 전용 까닭(없으면 null) */
  note: string | null;
  closeHref: string;
  /** 올릴 자료(lib/evals/upload-needs.ts uploadNeeds — 없으면 절 없음) */
  needs?: UploadNeeds | null;
  /** 이 자료 창 주소(「이 자료 올리기」 링크의 바탕 — 없으면 단추 없음) */
  filesHref?: string | null;
  /** 올리기 양식 미리 채움(주소 need — readNeedPreset) */
  preset?: { evalNo: number } | null;
}) {
  const files = items.filter((m) => inScope(m.scope, unit.id)).length;
  const heavy = estimate !== null && estimate.level !== "ok";
  const showNeeds = needs !== null && (needs.gaps.length > 0 || needs.items.length > 0);
  return (
    <Peek label="자료" title="자료" eyebrow={`${kind} · ${label} ${unit.name}`} closeHref={closeHref} width={760}>
      <div className="flex flex-col gap-5 p-6 max-md:p-4">
        {showNeeds && (
          <section aria-label="올릴 자료" className="flex min-w-0 flex-col gap-2">
            <h3 className="text-xs font-semibold text-muted" title="구성안의 「자료 필요」와 초안의 【확인】 자리를 평가내용별로 모음 — 숫자 근거로 쓰는 파일을 올리고 「자료 반영 고치기」로 반영합니다">
              올릴 자료 {needs.items.length}
            </h3>
            {needs.gaps.length > 0 && (
              <ul className="flex min-w-0 flex-col gap-1 rounded-md border border-warn bg-warn-bg px-3 py-2 text-xs leading-5 break-keep text-warn">
                {needs.gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            )}
            <p className="text-xs leading-5 break-keep text-muted">증빙 예: {UPLOAD_EVIDENCE_HINT}</p>
            {needs.items.length > 0 && (
              <ul className="flex min-w-0 flex-col divide-y divide-line rounded-md border border-line">
                {needs.items.map((it) => (
                  <li key={needAnchor(it.evalNo)} id={needAnchor(it.evalNo)} className="flex min-w-0 scroll-mt-4 flex-col gap-1 px-3 py-2">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <span className="min-w-0 text-ui font-semibold break-keep text-ink">
                        {it.evalNo !== null ? `평가내용 ${it.evalNo} ` : ""}
                        {it.title}
                      </span>
                      {canEdit && filesHref && (
                        <Link href={needUploadHref(filesHref, it.evalNo)} className={`${T.btnSm} shrink-0`}>
                          이 자료 올리기
                        </Link>
                      )}
                    </div>
                    {it.needs.length > 0 && (
                      <ul className="flex min-w-0 flex-col gap-0.5 text-xs leading-5 break-keep text-ink">
                        {it.needs.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    )}
                    {(it.blocked > 0 || it.uploaded) && (
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted">
                        {it.blocked > 0 && <span>막힌 자리 {it.blocked}곳</span>}
                        {it.uploaded && <Tag tone="warn">올림 · 자료 반영 고치기 필요</Tag>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {changed.length > 0 && (
          <section aria-label="집필 뒤 재료가 바뀜" className="flex min-w-0 flex-col gap-1 rounded-md border border-line bg-field px-3 py-2">
            <h3 className="text-xs font-semibold text-muted">집필 뒤 재료가 바뀜 (참고)</h3>
            <ul className="flex flex-col gap-1 text-xs leading-5 break-keep text-ink">
              {changed.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
            {changed.some(isUploadedLine) && <p className="text-xs leading-5 break-keep text-muted">AI 초안 창 「고치기 › 자료 반영 고치기」로 새 파일을 초안에 반영합니다.</p>}
          </section>
        )}
        <section className={`flex min-w-0 flex-col gap-2 ${heavy ? "rounded-md border border-warn bg-warn-bg px-3 py-2" : ""}`}>
          <h3 className={`text-xs font-semibold ${heavy ? "text-warn" : "text-muted"}`}>재료 크기</h3>
          <SizeMeter est={estimate} />
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-xs font-semibold text-muted" title="범위에 이 지표가 든 파일 — 이 지표 파일 + 여러 지표 파일 + 평가구분 공통 파일">
            자료 파일 {files}개
          </h3>
          {note && !canEdit && <p className="text-xs leading-5 break-keep text-muted">{note}</p>}
          <FileArea key={preset ? `need-${preset.evalNo}` : "plain"} kind={kind} unit={unit} units={units} items={items} canEdit={canEdit} preset={preset} />
        </section>
      </div>
    </Peek>
  );
}
