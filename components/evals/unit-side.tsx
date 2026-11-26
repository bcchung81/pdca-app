import Link from "next/link";
import type { ReactNode } from "react";
import { type MaterialMeter, matchCardHref } from "../../app/(app)/evals/settings/match-model.ts";
import { UNIT_GUIDE } from "../../lib/evals/guide-view.ts";
import { fmtDateTime } from "../../lib/format.ts";
import { Tag } from "../ui/kit";
import { type FileAreaUnit, FileArea } from "./file-area";
import type { EvalMaterialItem } from "./file-row";
import { SideFold } from "./side-fold";
import { SizeMeter } from "./size-meter";

/** 확정 매칭 과제 한 줄(원장 전문은 안 넘김 — 번호·제목·부서·확정한 평가내용 번호) */
export interface UnitSideMatch {
  id: string;
  /** cards.uid — 과제명을 누르면 과제 매칭 옆 창에 그 과제원장(원본 배치 그대로, 읽기 전용) */
  uid: string;
  taskNo: string;
  title: string;
  team: string | null;
  /** 확정한 평가내용 번호(0 = 지표 전체) */
  evalNos: number[];
}

/**
 * 지표 초안 화면의 왼쪽 재료 열(서버 컴포넌트가 조립 — 확정·풀기 단추는 slot으로 받음, 접기·펼치기는 SideFold).
 * 순서: 분량 → 확정·풀기 → 「집필 뒤 재료가 바뀜」(있을 때만) → 지표 작성 지침 → 지표 설정 → 확정 매칭 과제 → 자료 파일(목록 → 「파일 올리기」) → 재료 크기(80% 넘으면 경고 상자, 평소 한 줄).
 * 지침·지표 설정·과제 매칭·과제원장은 모두 같은 화면의 옆 창(주소 derive.ts unitPeekHrefs) — 작업대를 떠나지 않음.
 * 쓰기 단추(올리기·칸 고치기·삭제)는 canEdit일 때만 — 성과관리팀·확정 중에는 목록만. 좁은 폭(lg 미만)에서는 숨김(근거 자료 창에서 고름)
 */
export function UnitSide({
  kind,
  unit,
  note,
  confirmedAt,
  volume,
  changed,
  guideHref,
  unitHref,
  matches,
  missing,
  matchHref,
  meter,
  items,
  canEdit,
  canManage,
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
  /** 「지표 작성 지침」 옆 창 주소(같은 화면) */
  guideHref: string;
  /** 「지표 설정」 옆 창 주소(같은 화면 — 쪽수·사업명·평가 기준) */
  unitHref: string;
  matches: UnitSideMatch[];
  /** 확정했는데 원장을 못 읽은(보관·삭제) 과제 수 */
  missing: number;
  /** 「과제 매칭」 옆 창 주소(같은 화면 — 확정 과제 제목은 여기에 card만 더함) */
  matchHref: string;
  meter: MaterialMeter;
  items: EvalMaterialItem[];
  canEdit: boolean;
  /** 평가담당·관리자(확정 중이어도 지침·설정을 고칠 수 있음 — 링크 글만 「보기·고치기」) */
  canManage: boolean;
  /** 확정·풀기 단추(없으면 null) */
  action: ReactNode;
}) {
  const files = items.filter((m) => m.unitId === null || m.unitId === unit.id).length;
  const heavy = meter.level !== "ok";
  return (
    <SideFold
      head={
        <>
          <h2 className="min-w-0 truncate text-xs font-semibold text-muted" title={unit.name}>
            {unit.name}
          </h2>
          {confirmedAt && (
            <Tag tone="solid" title={`확정 ${fmtDateTime(confirmedAt)}`}>
              확정
            </Tag>
          )}
        </>
      }
      rail={{ volumeOff: Boolean(volume?.off), volumeTitle: volume?.text ?? null, meterOver: meter.level === "over", matched: matches.length, files }}
    >
      {(volume || note || action) && (
        <section className="flex min-w-0 flex-col gap-2">
          {volume && (
            <p className={`text-ui break-keep ${volume.off ? "text-warn" : "text-muted-2"}`} title={volume.title}>
              {volume.text}
            </p>
          )}
          {note && <p className="text-xs leading-5 break-keep text-muted">{note}</p>}
          {action}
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
        </section>
      )}

      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted" title={UNIT_GUIDE.help}>
          {UNIT_GUIDE.label}
        </h3>
        <Link href={guideHref} scroll={false} aria-label={canManage ? "지표 작성 지침 보기·고치기" : "지표 작성 지침 보기"} className="text-xs font-medium text-link no-underline hover:underline">
          {canManage ? "보기·고치기 →" : "보기 →"}
        </Link>
      </div>

      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 truncate text-xs font-semibold text-muted" title="쪽수·사업명·평가 기준">
          지표 설정 <span className="font-normal">· 쪽수·사업명·평가 기준</span>
        </h3>
        <Link href={unitHref} scroll={false} aria-label={canManage ? "지표 설정 보기·고치기(쪽수·사업명·평가 기준)" : "지표 설정 보기(쪽수·사업명·평가 기준)"} className="shrink-0 text-xs font-medium text-link no-underline hover:underline">
          {canManage ? "보기·고치기 →" : "보기 →"}
        </Link>
      </div>

      <section className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-muted">확정 매칭 과제 {matches.length}건</h3>
          <Link href={matchHref} scroll={false} className="text-xs font-medium text-link no-underline hover:underline">
            과제 매칭 →
          </Link>
        </div>
        {matches.length === 0 ? (
          <p className="text-xs leading-5 break-keep text-muted">확정한 과제가 없습니다. 확정한 과제의 원장만 재료로 들어갑니다.</p>
        ) : (
          <ul className="flex min-w-0 flex-col rounded-md border border-line">
            {matches.map((m) => {
              const nos = m.evalNos.filter((n) => n > 0);
              const sub = [m.team, nos.length ? `평가내용 ${nos.join("·")}` : ""].filter(Boolean).join(" · ");
              return (
                <li key={m.id} className="flex min-w-0 items-center gap-1.5 border-b border-row-line px-2.5 py-1.5 text-xs last:border-b-0" title={[m.title, sub].filter(Boolean).join(" — ")}>
                  <span className="shrink-0 font-mono text-muted-2">{m.taskNo}</span>
                  <Link href={matchCardHref(matchHref, m.uid)} scroll={false} className="min-w-0 truncate text-ink no-underline hover:underline" aria-label={`${m.title} — 과제원장 보기(읽기 전용)`}>
                    {m.title}
                  </Link>
                  {nos.length > 0 && <span className="ml-auto shrink-0 font-mono text-muted-2">평가내용 {nos.join("·")}</span>}
                </li>
              );
            })}
          </ul>
        )}
        {missing > 0 && <p className="text-xs leading-5 break-keep text-warn">확정했지만 원장을 읽지 못한 과제 {missing}건은 재료에서 빠졌습니다(보관·삭제).</p>}
      </section>

      <section className="flex min-w-0 flex-col gap-2">
        <h3 className="text-xs font-semibold text-muted" title="이 지표 파일 + 평가구분 공통 파일">
          자료 파일 {files}개
        </h3>
        <FileArea kind={kind} unit={unit} items={items} canEdit={canEdit} />
      </section>

      {heavy ? (
        <section className="flex min-w-0 flex-col gap-2 rounded-md border border-warn bg-warn-bg px-3 py-2">
          <h3 className="text-xs font-semibold text-warn">재료 크기</h3>
          <SizeMeter meter={meter} />
        </section>
      ) : (
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs text-muted">재료 크기</span>
          <div className="min-w-0 grow">
            <SizeMeter meter={meter} compact />
          </div>
        </div>
      )}
    </SideFold>
  );
}
