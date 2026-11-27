import type { UnitEstimate } from "../../lib/evals/estimate.ts";
import { inScope } from "../../lib/evals/scope.ts";
import { Peek } from "../ui/kit";
import { type FileAreaUnit, FileArea } from "./file-area";
import type { EvalMaterialItem } from "./file-row";
import { SizeMeter } from "./size-meter";

/**
 * 「자료」 옆 창(지표 초안 작업대 ?files=1 — 머리 「자료 N」·도구줄 경고 칩): 「집필 뒤 재료가 바뀜」(있을 때만) → 재료 크기(요청 크기 — 지표 하나의 UnitEstimate) → 자료 파일(목록 → 「파일 올리기」).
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
}) {
  const files = items.filter((m) => inScope(m.scope, unit.id)).length;
  const heavy = estimate !== null && estimate.level !== "ok";
  return (
    <Peek label="자료" title={unit.name} eyebrow={`${kind} · ${label}`} closeHref={closeHref} width={760}>
      <div className="flex flex-col gap-5 p-6 max-md:p-4">
        {changed.length > 0 && (
          <section aria-label="집필 뒤 재료가 바뀜" className="flex min-w-0 flex-col gap-1 rounded-md border border-line bg-field px-3 py-2">
            <h3 className="text-xs font-semibold text-muted">집필 뒤 재료가 바뀜 (참고)</h3>
            <ul className="flex flex-col gap-1 text-xs leading-5 break-keep text-ink">
              {changed.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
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
          <FileArea kind={kind} unit={unit} units={units} items={items} canEdit={canEdit} />
        </section>
      </div>
    </Peek>
  );
}
