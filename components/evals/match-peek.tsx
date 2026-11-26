import Link from "next/link";
import { buildSlots, confirmedCardIds, matchCardHref, materialMeter } from "../../app/(app)/evals/settings/match-model.ts";
import { ledgerInfo, loadCardView, loadLedgers, loadStoredMatches, searchCardsOf } from "../../app/(app)/evals/settings/data.ts";
import { recommendFor } from "../../app/(app)/evals/settings/match-recs.ts";
import { currentPeriod } from "../../lib/cards/view.ts";
import { materialSizes } from "../../lib/evals/files.ts";
import type { UnitSettingsView } from "../../lib/evals/settings.ts";
import { monthLabel } from "../../lib/format.ts";
import { CardSplit } from "../workspace/card-split";
import { Peek, Tag } from "../ui/kit";
import { SizeMeter } from "./size-meter";
import { SlotList } from "./slot-list";

/** 과제원장을 펼친 매칭 옆 창의 오른쪽(매칭 목록) 기본 폭 — 1512px에서 카드 쪽이 0.6~1.1배 안에 들게. 휴대폰 폭은 매칭 목록만(과제원장 숨김) */
const MATCH_PANE = "w-[clamp(520px,46vw,760px)] shrink-0 max-md:w-full";

/**
 * 「과제 매칭」 옆 창(지표 초안 작업대 ?match=1 · 지표 목록 ?match=<지표>) — 자기 데이터를 읽는 서버 부품이라 열 때만 원장을 읽음.
 * 원장은 rpc로만 읽고(전문은 안 그림) 재료 크기 어림과 슬롯별 후보를 만든다. card(<uid>)가 있으면 옆 창을 나눠 왼쪽에 그 과제원장
 * (원본 배치 그대로, 읽기 전용 — rpc eval_card_view, 보기 전용·AI 재료 아님).
 * base = card 없는 이 창 주소(과제원장 열고 닫기는 matchCardHref(base, uid)), unitHref = 사업명이 빌 때 안내하는 지표 설정 창 주소.
 * 확정했는데 원장을 못 읽은(보관·삭제) 과제는 목록에 안 나오므로 머리에 그 수만 알림
 */
export async function MatchPeek({
  unit,
  kind,
  canManage,
  closeHref,
  base,
  cardUid,
  unitHref,
  sizeRows,
}: {
  unit: UnitSettingsView;
  kind: string;
  canManage: boolean;
  closeHref: string;
  base: string;
  /** 주소의 card 값(없으면 빈 글) — uuid 꼴이 아니면 읽지 않음(loadCardView) */
  cardUid: string;
  unitHref: string;
  /** 자료 파일 글자 수 줄(loadEvalMaterialItems의 sizeRows — 재료 크기 어림) */
  sizeRows: Parameters<typeof materialSizes>[0];
}) {
  const [ledgers, stored, view] = await Promise.all([loadLedgers(), loadStoredMatches([unit.id]), cardUid ? loadCardView(cardUid) : Promise.resolve(null)]);
  const cards = ledgerInfo(ledgers);
  const mine = stored[unit.id] ?? [];
  const confirmed = confirmedCardIds(mine);
  const meter = materialMeter(materialSizes(sizeRows, [unit.id])[unit.id], confirmed.reduce((n, cid) => n + (cards.get(cid)?.chars ?? 0), 0));
  // 원장 목록을 아예 못 읽었으면(아래 경고) 빠진 수는 세지 않음
  const missing = ledgers.length ? confirmed.filter((cid) => !cards.has(cid)).length : 0;
  const slots = buildSlots(
    { itemMode: unit.itemMode, evals: unit.evals.map((e) => ({ no: e.no, title: e.title })), itemTitles: Object.fromEntries(Object.entries(unit.itemNotes).map(([k, v]) => [k, v.title])) },
    mine,
    recommendFor(unit, ledgers),
    cards,
  );
  const body = (
    <div className="flex flex-col gap-5 p-6 max-md:p-4">
      <SizeMeter meter={meter} />
      {!canManage && <p className="text-xs text-muted">이 평가구분의 매칭은 평가담당·관리자만 고칩니다(성과관리팀은 보기만).</p>}
      {ledgers.length === 0 && <p className="text-xs text-warn">과제 원장을 읽지 못했습니다(평가담당·성과관리팀만 읽을 수 있습니다).</p>}
      {missing > 0 && <p className="text-xs leading-5 break-keep text-warn">확정했지만 원장을 읽지 못한 과제 {missing}건은 재료에서 빠졌습니다(보관·삭제).</p>}
      {cardUid && !view && <p className="text-xs text-warn">과제원장을 열지 못했습니다(보관됐거나 없는 과제).</p>}
      <SlotList unitId={unit.id} slots={slots} searchable={canManage ? searchCardsOf(ledgers) : []} project={unit.itemMode === "project"} canEdit={canManage} base={base} settingsHref={unitHref} openUid={view?.uid ?? null} />
    </div>
  );
  return (
    <Peek label="과제 매칭" title={unit.name} eyebrow={`${kind} · ${unit.officialNo ?? unit.id}`} closeHref={closeHref} width={view ? 1720 : 760} fill={Boolean(view)}>
      {view ? (
        <CardSplit
          card={{ uid: view.uid, data: view.data, imageUrls: view.imageUrls, layout: view.layout }}
          defaultPeriod={monthLabel(currentPeriod())}
          storageKey="eval-match-pane-w"
          paneClass={MATCH_PANE}
          cardLabel="과제원장"
          paneLabel="과제 매칭 목록"
          resizerLabel="매칭 목록 폭 조절"
          cardClass="max-md:hidden"
          strip={
            <div className="flex shrink-0 items-center gap-2 border-b border-line px-6 py-2.5 text-xs text-muted-2 max-md:px-4">
              <span className="shrink-0">과제원장</span>
              <span className="min-w-0 truncate font-medium text-ink" title={[view.taskNo, view.title, view.team].filter(Boolean).join(" · ")}>
                {view.taskNo} {view.title}
              </span>
              <Tag title="원본 배치 그대로 보기만 합니다 — 지표 초안의 재료는 확정한 과제의 원장 글(JSON)뿐입니다">보기 전용</Tag>
              <Link href={matchCardHref(base, null)} scroll={false} className="ml-auto shrink-0 text-xs font-medium text-link no-underline hover:underline">
                과제원장 닫기
              </Link>
            </div>
          }
        >
          {body}
        </CardSplit>
      ) : (
        body
      )}
    </Peek>
  );
}
