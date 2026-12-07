"use client";

import { Sparkles } from "lucide-react";
import { saveDraft } from "../../app/(app)/my/actions";
import { fixedLabelOf } from "../../lib/cards/fixed.ts";
import { NarrowSheet, SheetButton } from "../workspace/narrow-sheet";
import { PaneResizer } from "../workspace/pane-resizer";
import { NARROW_QUERY, PHONE_QUERY, useMedia } from "../workspace/use-narrow.ts";
import { type PaneTabItem, PaneTabs } from "../workspace/pane-tabs";
import { AiAssist } from "./ai-assist";
import { CardEditor } from "./card-editor";
import type { WorkspaceProps } from "./card-workspace";
import { FixedChip, LockedChip } from "./card-workspace-bars";
import { DraftImportPanel } from "./import/draft-import-panel";
import { HistoryPanel } from "./history-panel";
import { InspectionPanel } from "./inspection-panel";
import { MaterialsPanel } from "./materials-panel";
import type { CardWorkspaceState } from "./use-card-workspace";

const PANE_TABS: PaneTabItem<"ai" | "inspection">[] = [
  { key: "ai", label: "AI 작성지원" },
  { key: "inspection", label: "점검 결과" },
];

/** 좁은 폭 시트 머리·떠 있는 단추의 이름(지금 오른쪽 자리에 든 패널) */
const SIDE_LABEL = { ai: "AI 작성지원", inspection: "점검 결과", materials: "자료", history: "수정 이력", import: "한글 파일로 채우기" } as const;
/** 휴대폰 폭 떠 있는 단추의 짧은 이름(없으면 SIDE_LABEL) */
const SIDE_SHORT: Partial<Record<keyof typeof SIDE_LABEL, string>> = { ai: "AI", inspection: "점검" };

/** 본문: 왼쪽 카드 편집기 + 오른쪽 패널(AI 작성지원·점검 결과 / 자료·한글 파일 채우기·수정 이력) */
export function WorkspaceBody({ props, ws }: { props: WorkspaceProps; ws: CardWorkspaceState }) {
  const { draft } = props;
  const { editor, side, aiOpen, inspOpen, assistPane, sidePane, sidePaneStyle } = ws;
  // 좁은 폭에서 시트가 닫혀 있으면 AI 작성지원은 안 보이는 것으로(시트를 열 때 마지막 답 자리로 옮김 — ai-assist active)
  const narrow = useMedia(NARROW_QUERY);
  // 휴대폰 폭의 부서 화면 보기(성과관리팀·관리자가 부서 화면을 읽기 전용으로 봄)에서는 떠 있는 「AI」 단추를 그리지 않음(카드 아래쪽을 가림 — 2026-12-07 #10).
  // 부서 담당자 본인의 읽기 전용 작성본은 그대로(점검 결과 탭으로 가는 길). 자료·수정 이력 등 머리 아이콘으로 연 패널의 단추도 그대로
  const phone = useMedia(PHONE_QUERY);
  const hideAiButton = phone && props.preview && side === "ai";
  // 오른쪽 패널의 탭: AI 작성지원 | 점검 결과(같은 패널·같은 폭에서 바꿔 봄)
  const assistTabs = <PaneTabs id={ws.paneId} ariaLabel="AI 작성지원·점검 결과" tabs={PANE_TABS} active={side === "inspection" ? "inspection" : "ai"} onChange={ws.setTab} />;
  return (
    <div className="flex min-h-0 grow">
      <div className="flex min-w-0 grow flex-col">
        <CardEditor
          ref={editor}
          uid={props.uid}
          userId={props.userId}
          initial={props.initial}
          imageUrls={ws.imageUrls}
          layout={props.layout ?? null}
          excludeIds={[...ws.offDocs]}
          readOnly={props.readOnly}
          preview={props.preview}
          defaultPeriod={props.defaultPeriod}
          zoomPaused={ws.paneDragging}
          onSaved={ws.onSaved}
          saveAction={ws.draftMode ? saveDraft : undefined}
          variant={ws.draftMode ? "draft" : "ledger"}
          locked={props.locked}
          versionId={props.versionId ?? null}
          rev={props.rev}
          base={ws.draftMode && draft?.status !== "draft" && draft?.status !== "submitted" ? props.initial : undefined}
          metaSlot={
            props.fixedLockedAt !== undefined && !props.preview && !draft ? (
              <FixedChip uid={props.uid} lockedAt={props.fixedLockedAt} label={fixedLabelOf({ group: props.group })} onDone={ws.setMessage} />
            ) : props.locked?.length ? (
              <LockedChip label={fixedLabelOf({ group: props.group })} />
            ) : null
          }
        />
      </div>
      <PaneResizer width={ws.paneW} onWidth={ws.setPaneLive} onDragging={ws.setPaneDragging} onCommit={ws.setPaneW} label="오른쪽 패널 폭 조절" />
      {/* 좁은 폭: 아래 패널들을 시트로(처음엔 닫힘 — 떠 있는 단추로 엶). 넓은 폭: 감싼 상자가 display:contents라 예전처럼 옆에 붙음 */}
      {!hideAiButton && <SheetButton open={ws.sheet} onOpen={() => ws.setSheet(true)} label={SIDE_LABEL[side]} short={SIDE_SHORT[side]} icon={<Sparkles size={16} aria-hidden />} />}
      <NarrowSheet open={ws.sheet} onClose={() => ws.setSheet(false)} label={SIDE_LABEL[side]}>
        {assistPane && (
          <div className={`${sidePane} ${aiOpen ? "" : "hidden"}`} style={sidePaneStyle}>
            <AiAssist
              uid={props.uid}
              userId={props.userId}
              title={props.title}
              canApply={!props.readOnly}
              off={ws.offDocs}
              onOffChange={ws.setOffDocs}
              getCard={() => editor.current?.current()}
              onApply={(s) => editor.current?.apply(s)}
              canUpload={!props.preview}
              preview={props.preview}
              tabs={assistTabs}
              active={aiOpen && (ws.sheet || !narrow)}
              modeRequest={{ mode: "followup", n: ws.followupReq }}
              locked={props.locked}
            />
          </div>
        )}
        {assistPane && ws.inspSeen && (
          <div className={`${sidePane} ${inspOpen ? "" : "hidden"}`} style={sidePaneStyle}>
            <InspectionPanel uid={props.uid} canAck={ws.draftMode} tabs={assistTabs} onFollowup={props.preview || props.readOnly ? undefined : ws.askFollowup} />
          </div>
        )}
        {side === "materials" && (
          <div className={sidePane} style={sidePaneStyle}>
            <MaterialsPanel uid={props.uid} readOnly={Boolean(props.preview)} onClose={() => ws.setOther(null)} />
          </div>
        )}
        {side === "import" && (
          <div className={sidePane} style={sidePaneStyle}>
            <DraftImportPanel
              uid={props.uid}
              flush={async () => (await editor.current?.flush()) ?? true}
              onApplied={(r) => {
                ws.setImageUrls((u) => ({ ...u, ...r.imageUrls }));
                editor.current?.reset(r.data, r.rev, { versionId: r.versionId, label: "한글 파일 반영됨" });
                ws.setMessage(r.message);
                ws.router.refresh();
              }}
              onClose={() => ws.setOther(null)}
            />
          </div>
        )}
        {side === "history" && (
          <div className={sidePane} style={sidePaneStyle}>
            <HistoryPanel
              uid={props.uid}
              version={ws.savedTick}
              onClose={() => ws.setOther(null)}
              // 원장 되돌리기: 성과관리팀 원장 편집에서만(부서 작성본·부서 화면 보기·보관 등 읽기 전용은 단추 없음 — 서버도 역할·Referer로 거절)
              revert={
                !draft && !props.readOnly && !props.preview
                  ? {
                      flush: async () => (await editor.current?.flush()) ?? true,
                      onDone: (r) => {
                        ws.setImageUrls((u) => ({ ...u, ...r.imageUrls }));
                        editor.current?.reset(r.data, r.rev, { label: "되돌림" });
                        ws.onSaved();
                      },
                    }
                  : undefined
              }
              // 작성본 기록 탭부터: 부서 작성본 화면(부서 화면 보기 포함). 구역 되살리기는 부서 작성본을 고치는 화면에서만(부서 화면 보기·읽기 전용은 단추 없음 — 서버도 Referer·역할·제출 여부로 거절)
              draftFirst={Boolean(draft)}
              blockRestore={
                ws.draftMode && !props.readOnly
                  ? {
                      flush: async () => (await editor.current?.flush()) ?? true,
                      onDone: (r) => {
                        ws.setImageUrls((u) => ({ ...u, ...r.imageUrls }));
                        editor.current?.reset(r.data, r.rev, { versionId: r.versionId, label: r.started ? "작성본 시작" : "되살림" });
                        ws.onSaved();
                      },
                    }
                  : undefined
              }
            />
          </div>
        )}
      </NarrowSheet>
    </div>
  );
}
