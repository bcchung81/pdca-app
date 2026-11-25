import { guideCount } from "../../lib/evals/guide-view.ts";
import { GUIDE_MAX } from "../../lib/evals/settings.ts";
import { Markdown } from "../ui/markdown";

/** 지침 읽기 전용: 설명 한 줄 + 글자 수, 본문은 마크다운(제목·목록)으로 — React 요소로만 그려 HTML 태그는 글자로 남음 */
export function GuideView({ help, text }: { help: string; text: string | null }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-baseline gap-3 max-md:flex-col max-md:gap-0.5">
        <p className="min-w-0 grow text-xs leading-5 break-keep text-muted">{help}</p>
        {text && <span className="shrink-0 font-mono text-xs text-muted">{guideCount(text, GUIDE_MAX)}</span>}
      </div>
      {text ? <Markdown text={text} size="md" className="[overflow-wrap:anywhere] [&_[role=heading]:not(:first-child)]:mt-3" /> : <p className="text-sm text-muted">없음</p>}
    </div>
  );
}
