import Link from "next/link";
import type { ReactNode } from "react";
import type { MaterialMeter } from "../../app/(app)/evals/settings/match-model.ts";
import { fmtDateTime } from "../../lib/format.ts";
import { Tag } from "../ui/kit";
import { type FileAreaUnit, FileArea } from "./file-area";
import type { EvalMaterialItem } from "./file-row";
import { SizeMeter } from "./size-meter";

/** 확정 매칭 과제 한 줄(원장 전문은 안 넘김 — 번호·제목·부서·확정한 평가내용 번호) */
export interface UnitSideMatch {
  id: string;
  taskNo: string;
  title: string;
  team: string | null;
  /** 확정한 평가내용 번호(0 = 지표 전체) */
  evalNos: number[];
}

/**
 * 지표 초안 화면의 왼쪽 재료 열(서버 컴포넌트가 조립 — 확정·풀기 단추는 slot으로 받음): 상태·분량 → 「집필 뒤 재료가 바뀜」 알림 → 확정 매칭 과제 → 재료 크기 → 자료 파일(올리기·목록).
 * 쓰기 단추(올리기·칸 고치기·삭제)는 canEdit일 때만 — 성과관리팀·확정 중에는 목록만. 좁은 폭(lg 미만)에서는 숨김(근거 자료 창에서 고름)
 */
export function UnitSide({
  kind,
  unit,
  note,
  confirmedAt,
  volume,
  changed,
  matches,
  missing,
  matchHref,
  meter,
  items,
  canEdit,
  action,
}: {
  kind: string;
  unit: FileAreaUnit;
  /** 읽기 전용 까닭(없으면 null) */
  note: string | null;
  confirmedAt: string | null;
  volume: { text: string; title: string; off: boolean } | null;
  /** 집필 뒤 재료가 바뀐 것 한 줄씩(참고 등급 알림) */
  changed: string[];
  matches: UnitSideMatch[];
  /** 확정했는데 원장을 못 읽은(보관·삭제) 과제 수 */
  missing: number;
  matchHref: string;
  meter: MaterialMeter;
  items: EvalMaterialItem[];
  canEdit: boolean;
  /** 확정·풀기 단추(없으면 null) */
  action: ReactNode;
}) {
  return (
    <aside aria-label="지표 재료" className="flex w-[320px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-paper px-4 py-4 max-lg:hidden">
      <section className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h2 className="min-w-0 truncate text-xs font-semibold text-muted" title={unit.name}>
            {unit.name}
          </h2>
          {confirmedAt && (
            <Tag tone="solid" title={`확정 ${fmtDateTime(confirmedAt)}`}>
              확정
            </Tag>
          )}
        </div>
        {volume && (
          <p className={`text-ui break-keep ${volume.off ? "text-warn" : "text-muted-2"}`} title={volume.title}>
            {volume.text}
          </p>
        )}
        {note && <p className="text-xs leading-5 break-keep text-muted">{note}</p>}
        {action}
      </section>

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

      <section className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-muted">확정 매칭 과제 {matches.length}건</h3>
          <Link href={matchHref} className="text-xs font-medium text-link no-underline hover:underline">
            과제 매칭 →
          </Link>
        </div>
        {matches.length === 0 ? (
          <p className="text-xs leading-5 break-keep text-muted">확정한 과제가 없습니다. 확정한 과제의 원장만 재료로 들어갑니다.</p>
        ) : (
          <ul className="flex min-w-0 flex-col rounded-md border border-line">
            {matches.map((m) => (
              <li key={m.id} className="flex min-w-0 flex-col gap-0.5 border-b border-row-line px-2.5 py-1.5 last:border-b-0">
                <span className="min-w-0 truncate text-xs text-ink" title={m.title}>
                  <span className="mr-1.5 font-mono text-muted-2">{m.taskNo}</span>
                  {m.title}
                </span>
                <span className="min-w-0 truncate text-xs text-muted-2">
                  {m.team ?? ""}
                  {m.evalNos.some((n) => n > 0) ? ` · 평가내용 ${m.evalNos.filter((n) => n > 0).join("·")}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        {missing > 0 && <p className="text-xs leading-5 break-keep text-warn">확정했지만 원장을 읽지 못한 과제 {missing}건은 재료에서 빠졌습니다(보관·삭제).</p>}
      </section>

      <section className="flex min-w-0 flex-col gap-2">
        <h3 className="text-xs font-semibold text-muted">재료 크기</h3>
        <SizeMeter meter={meter} compact />
      </section>

      <section className="flex min-w-0 flex-col gap-2">
        <h3 className="text-xs font-semibold text-muted">자료 파일 (이 지표 + 평가구분 공통)</h3>
        <FileArea kind={kind} unit={unit} items={items} canEdit={canEdit} />
      </section>
    </aside>
  );
}
