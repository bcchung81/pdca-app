import Link from "next/link";
import type { MaterialMeter } from "../../app/(app)/evals/settings/match-model.ts";
import { T, Tag } from "../ui/kit";
import { SizeMeter } from "./size-meter";

export interface MatchRowView {
  id: string;
  officialNo: string | null;
  name: string;
  project: boolean;
  confirmed: number;
  /** 회신·규칙으로 들어온 초기 후보 중 아직 결정 안 한 것 */
  auto: number;
  meter: MaterialMeter;
}

/** 지표별 과제 매칭 현황 표 — 지표 줄을 누르면 옆 창에서 슬롯별 후보를 봄(서버 컴포넌트에서 그림). 초기 후보가 한 건도 없으면 그 열은 숨김 */
export function MatchTable({ rows, openId, base }: { rows: MatchRowView[]; openId: string | undefined; base: string }) {
  const showAuto = rows.some((r) => r.auto > 0);
  const heads = ["번호", "지표", "확정 과제", ...(showAuto ? ["초기 후보"] : []), "재료 크기 어림"];
  return (
    <section aria-label="과제 매칭 지표 목록" className={T.wrap}>
      <div className="overflow-x-auto">
        <table className={`${T.table} min-w-[720px]`}>
          <colgroup>
            <col className="w-[72px]" />
            <col />
            <col className="w-[84px]" />
            {showAuto && <col className="w-[96px]" />}
            <col className="w-[240px]" />
          </colgroup>
          <thead>
            <tr className={T.headRow}>
              {heads.map((h, i) => (
                <th key={h} scope="col" className={`${T.th} ${i === 0 ? T.stickTh : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.id === openId ? T.rowOn : T.row}>
                <td className={`${T.td} font-mono text-xs text-muted-2 ${T.stickTd}`}>{r.officialNo ?? r.id}</td>
                <td className={T.td}>
                  <Link href={`${base}?tab=match&open=${encodeURIComponent(r.id)}`} scroll={false} title="눌러서 열기" className="flex min-w-0 items-center gap-1.5 no-underline hover:underline">
                    <span className="truncate font-semibold text-navy">{r.name}</span>
                    {r.project && <Tag title="평가내용 하나가 사업 한 건">평가내용=사업</Tag>}
                  </Link>
                </td>
                <td className={`${T.td} font-mono text-ui text-muted-2`}>{r.confirmed}건</td>
                {showAuto && <td className={`${T.td} font-mono text-ui text-muted-2`}>{r.auto > 0 ? `${r.auto}건` : "—"}</td>}
                <td className="border-b border-row-line px-3">
                  <SizeMeter meter={r.meter} compact />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={heads.length} className="px-3 py-8 text-center text-sm text-muted">
                  쓰는 지표가 없습니다.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
