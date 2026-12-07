import { evalPagesNotice } from "../../lib/evals/eval-pages.ts";
import { GUIDE_MAX, PAGES_MAX, POINTS_MAX, THEMES_MAX, TITLE_MAX, type UnitSettingsView } from "../../lib/evals/settings.ts";
import { Peek } from "../ui/kit";
import { Facts } from "./facts";
import { UnitSettingsForm } from "./settings-forms";

const LIMITS = { pagesMax: PAGES_MAX, guideMax: GUIDE_MAX, titleMax: TITLE_MAX };
const ITEM_LIMITS = { themesMax: THEMES_MAX, pointsMax: POINTS_MAX };

/**
 * 「지표 설정」 옆 창(지표 초안 작업대 ?unit=1): 지표정의·평가방법·배점·쪽 근거(읽기) → 쪽수 → 평가내용마다 사업명(「평가내용 = 사업」 지표만)·쪽·대주제·착안사항.
 * 평가내용 번호·제목·개수는 편람 고정이라 보이기만 함. 지침은 「지표 작성 지침」 창(?guide=1), 자료 파일은 「자료」 창(?files=1)에서 다룸 — 여기 양식은 쪽수·사업명·평가내용 칸만 보냄(saveUnitSettings가 지침을 건드리지 않음).
 * 쓰기 양식은 평가담당·관리자(canManage)만, 성과관리팀은 같은 값을 읽기로 봄
 */
export function UnitPeek({ unit, kindName, canManage, closeHref }: { unit: UnitSettingsView; kindName: string; canManage: boolean; closeHref: string }) {
  const project = unit.itemMode === "project";
  const notice = evalPagesNotice(
    unit.evals.map((e) => e.pages),
    unit.pages,
    unit.pagesAssigned,
  );
  return (
    <Peek label="지표 설정" title="지표 설정" eyebrow={`${kindName} · ${unit.officialNo ?? unit.id} ${unit.name}`} closeHref={closeHref} width={760}>
      <div className="flex flex-col gap-5 p-6 max-md:p-4">
        <Facts
          rows={[
            { label: "지표정의", value: unit.definition || "—" },
            { label: "평가방법", value: unit.method || "—" },
            { label: "배점", value: unit.scoreRaw || "—" },
            { label: "쪽 근거", value: [unit.pagesBasis, unit.pagesAssigned !== null ? `할당 ${unit.pagesAssigned}쪽` : ""].filter(Boolean).join(" · ") || "—" },
          ]}
        />
        {canManage ? (
          <UnitSettingsForm
            version={`${unit.id}:${unit.updatedAt}`}
            unitId={unit.id}
            pages={unit.pages}
            assigned={unit.pagesAssigned}
            evals={unit.evals.map((e) => ({ no: e.no, title: e.title, pages: e.pages, themes: e.themes, points: e.points, projectTitle: project ? (unit.itemNotes[String(e.no)]?.title ?? "") : null }))}
            limits={LIMITS}
            itemLimits={ITEM_LIMITS}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 border-t border-line pt-4">
              <Facts rows={[{ label: "쪽수", value: unit.pages !== null ? `${unit.pages}쪽` : "—" }]} />
              <p className="text-xs text-muted">이 평가구분의 설정은 평가담당·관리자만 고칩니다(성과관리팀은 보기만).</p>
            </div>
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <h3 className="text-xs font-semibold text-muted">평가내용 {unit.evals.length}개</h3>
              {notice && <p className="text-xs leading-5 break-keep text-warn">{notice}</p>}
              <ol className="flex flex-col gap-3">
                {unit.evals.map((e) => (
                  <li key={e.no} className="flex min-w-0 flex-col gap-1 text-sm">
                    <span className="break-keep text-ink">
                      <span className="mr-1.5 font-mono text-xs text-muted-2">{e.no}</span>
                      {e.title}
                      {e.pages !== null && <span className="ml-1.5 font-mono text-xs text-muted">{e.pages}쪽</span>}
                      {project && unit.itemNotes[String(e.no)]?.title && <span className="ml-1.5 text-xs text-link">사업: {unit.itemNotes[String(e.no)].title}</span>}
                    </span>
                    {e.themes.length > 0 && <span className="ml-4 text-xs leading-5 break-keep text-muted">대주제: {e.themes.map((t, i) => `${i + 1}. ${t}`).join(" · ")}</span>}
                    {e.points.length > 0 && (
                      <ul className="ml-4 list-disc text-xs leading-5 break-keep text-muted-2">
                        {e.points.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </>
        )}
      </div>
    </Peek>
  );
}
