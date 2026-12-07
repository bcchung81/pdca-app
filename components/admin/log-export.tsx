import { currentPeriod } from "../../lib/cards/view.ts";
import { periodLabel, shiftPeriod } from "../../lib/format.ts";
import { T } from "../ui/kit";

/** 관리 화면 머리의 「로그 엑셀」 — 월 하나 또는 전체를 골라 /admin/logs/export로 내려받음(관리자에게만 그릴 것). 휴대폰 폭에서는 숨김 */
export function LogExport({ defaultPeriod }: { defaultPeriod?: string }) {
  const cur = currentPeriod();
  const months = Array.from({ length: 12 }, (_, i) => shiftPeriod(cur, -i));
  const chosen = defaultPeriod && (defaultPeriod === "all" || /^\d{4}-\d{2}$/.test(defaultPeriod)) ? defaultPeriod : cur;
  if (chosen !== "all" && !months.includes(chosen)) months.push(chosen);
  return (
    // 파일을 내려받는 주소라 form GET(링크 미리 불러오기로 내려받기가 기록되지 않게 Link를 쓰지 않음)
    <form method="get" action="/admin/logs/export" className="flex items-center gap-1.5 max-md:hidden" title="AI 호출·접속·권한 변경 기록을 한 엑셀 파일(시트별)로 내려받습니다. 개인정보가 들어 있습니다.">
      <select name="period" defaultValue={chosen} aria-label="로그 엑셀 기간" className="h-8 min-w-0 rounded-md border border-field-line bg-paper px-2 text-sm text-ink">
        {months.map((m) => (
          <option key={m} value={m}>
            {periodLabel(m)}
          </option>
        ))}
        <option value="all">전체</option>
      </select>
      <button type="submit" className={T.btn}>
        로그 엑셀
      </button>
    </form>
  );
}
