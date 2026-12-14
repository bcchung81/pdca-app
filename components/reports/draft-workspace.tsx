"use client";

import { FIRST_SAVED_LOCK, type ReportSelectPreview, draftExpect, draftProgress, rangeText } from "../../lib/ai/progress.ts";
import { JOB_KINDS, firstSavedRunning, jobOfKey } from "../../lib/ai/jobs.ts";
import { useAiJobs } from "../workspace/ai-jobs";
import type { FrameChoice } from "../../lib/reports/framework-pick.ts";
import { ChevronLeft, ChevronRight, Ellipsis, FolderOpen, History, PanelRightClose, PanelRightOpen, Save, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { fitTextLines } from "../../lib/reports/fit-dom";
import { reportFontsReady } from "./report-font-probe";
import { Toast } from "../cards/review/review-ui";
import { ListIconButton, PhoneBackButton } from "../workspace/list-icon-button";
import { NarrowSheet, SheetButton } from "../workspace/narrow-sheet";
import { PaneResizer, usePaneWidth } from "../workspace/pane-resizer";
import { paneClass, paneWidthStyle } from "../workspace/right-pane.ts";
import { type StepZoomRange, useFitZoom } from "../workspace/use-fit-zoom.ts";
import { NARROW_QUERY, PHONE_QUERY, mediaMatches, useMedia } from "../workspace/use-narrow.ts";
import { ZoomControl } from "../workspace/zoom-control";
import { type DraftBusy, DraftCompose } from "./draft-compose";
import type { DraftThreadData } from "../../lib/reports/draft-thread.ts";
import { DraftComposer, DraftHistory, DraftReviewNote, DraftSelectionBar, RESULT_AT, flashBlock, hoverBlock, useDraftReview } from "./draft-review";
import { DraftSources, type SourceProps, useDraftSelection } from "./draft-workbench";
import { type DraftPick, mergeSources, pickOf } from "../../lib/reports/draft-sources.ts";
import { getReportSelectPreview } from "../../app/(app)/reports/cards/actions";
import { approveReportOutline, saveReportOutline } from "../../app/(app)/reports/cards/outline-actions";
import type { ToastSpec } from "../cards/review/use-card-review";
import { AutosaveSwitch } from "../workspace/autosave";
import { useDraftTextEdit } from "./draft-text-edit";
import { PICK_HIGHLIGHT_CSS } from "../cards/pick-highlight.ts";
import { FrameworkGallery } from "./framework-gallery";
import { OutlineNotes } from "./outline-notes";
import { type OutlineData, OutlinePanel, partName, rowOf, useOutlineEdit } from "./outline-panel";
import { type AltsRequest, OutlineAlts, reopenAlts, startAlts } from "./outline-alts";
import { T } from "../ui/kit";
import { ShapePicker } from "./shape-picker";
import { type DomHwpxItem, useDomHwpx } from "./dom-hwpx-download";
import { type FinalAct, FinalDialogs, finalCopyTarget } from "./final-dialogs";
import { BlockShapes } from "./block-shapes";
import { UNIT_WORDS, isUnitKey, unitMenuTitle, unitSibName } from "./unit-words.ts";
import type { ShapeMenuItem } from "../../lib/reports/block-shape.ts";

/** 오른쪽 자리에 잠시 바꿔 여는 패널(✕·Esc로 「AI 초안」 대화로 돌아옴) — outline = 답의 「구성안 고치기」로 여는 구성안 편집(2026-11-04) */
type Other = "sources" | "history" | "shapes" | "outline";
/** 좁은 폭 시트 머리·떠 있는 단추의 이름(지금 오른쪽 자리에 든 패널) */
const SIDE_LABEL = { ai: "AI 초안", sources: "근거 자료", history: "수정 이력", shapes: "다른 모양", outline: "구성안 고치기" } as const;
/** 휴대폰 폭 떠 있는 단추의 짧은 이름(없으면 SIDE_LABEL) */
const SIDE_SHORT: Partial<Record<keyof typeof SIDE_LABEL, string>> = { ai: "AI" };
/** 구성안 고치기 창 단추 중 AI 요청(시작하면 창을 닫고 대화에서 진행 줄을 봄 — 판면 줄이기·저장은 창에 남음) */
const OUTLINE_AI = new Set(["story", "again", "approve"]);
/** 더보기 항목이 부르는 화면 동작(링크가 아님) — fill = 분량 보강 다시(오른쪽 「AI 초안」 대화가 확인 창·진행 줄을 맡음, lib/reports/mg-fill-again.ts), final-* = 최종본 올리기·내리기·이력 창(final-dialogs.tsx) */
export type MenuAct = "fill" | FinalAct;
/**
 * 더보기 항목: 링크(download면 내려받기) 또는 화면 그대로 한글 내려받기(dom — 누르면 숨은 사본을 떠 서버로 보냄, dom-hwpx-download.tsx)
 * 또는 화면 동작(act — href는 쓰지 않음, 빈 글)
 */
export type MenuItem = {
  href: string;
  label: string;
  hint?: string;
  download?: boolean;
  dom?: DomHwpxItem;
  /** dom과 함께: 최종본 작업용 사본(사업 조판 자리 모양 — final-dialogs.tsx finalCopyTarget) */
  slot?: boolean;
  act?: MenuAct;
  /** 막힌 까닭(있으면 항목을 끄고 까닭을 보임 — 부서 보고서 제출·승인 중 최종본 올리기·내리기) */
  blocked?: string;
};
/** 종이 자리에 보는 판 — final = 올린 최종본 쪽 보기(있을 때만) */
type PaperView = "final" | "draft" | "outline";
const VIEW_LABEL: Record<PaperView, string> = { final: "최종본", draft: "초안", outline: "구성안" };
const VIEW_TITLE: Record<PaperView, string> = { final: "한글에서 다듬어 올린 최종본(읽기 전용)", draft: "AI가 쓴 초안", outline: "구성안 블록을 높이 예산대로 쌓은 판면" };
type Sib = { href: string; taskNo: string; title: string } | null;

/** 머리의 아이콘 단추(과제원장 옆 창·전체 페이지와 같은 모양, 이름은 aria-label·title) */

/** 종이 폭(본문 170mm + 좌우 여백 6mm = 182mm) CSS px */
const PAPER_PX = (182 * 96) / 25.4;
/** 여백 메모 열 폭 + 종이와의 간격, 왼쪽 열 안 좌우 여백(px-6 두 번) */
const NOTES_PX = 272 + 20;
const PAD_PX = 48;
/** 휴대폰 폭(md 미만)의 좌우 여백(px-2 두 번) */
const PAD_PHONE_PX = 16;
/** 맞춤 확대 범위(남는 폭 ÷ 종이 폭) */
const FIT_ZOOM = { min: 0.8, max: 1.6 } as const;
/** 좁은 폭(64rem 미만) 맞춤 범위 — 휴대폰(390px)에서도 종이(182mm) 전체가 화면 폭에 들게 아래 한도를 낮춤(읽기용 축소, 보이는 종이에만 — 한글 변환 숨은 사본과 무관) */
const NARROW_FIT_ZOOM = { min: 0.4, max: 1.6 } as const;
/** 단추로 고르는 범위 */
const HAND_ZOOM: StepZoomRange = { min: 0.5, max: 2, step: 0.1 };
const ZOOM_KEY = "report-zoom";
/** 종이 위 블록 강조(과제원장 카드 리뷰어와 같은 모양 — globals.css의 .kca-card 규칙을 보고서 종이에) */
const PAPER_MARK_CSS = `[aria-label="구성안 판면"] [data-block]{cursor:pointer}
.k-text-edit .kca-dg-doc .k-t{border-radius:2px;transition:background-color .12s}
.k-text-edit .kca-dg-doc .k-t:hover{background:rgba(0,105,158,.08);cursor:text}
.kca-dg-doc .k-t.k-editing{background:#fff;outline:2px solid #1b1760;outline-offset:1px;white-space:pre-wrap;cursor:text}
.kca-dg-doc .k-t.k-saving{opacity:.45}
.kca-dg-doc .k-t.k-dirty{background:rgba(255,241,194,.6);text-decoration:underline dashed rgba(138,90,0,.75);text-underline-offset:3px}
.kca-dg-doc .kc-anchor-hot{outline:2px solid var(--hl-hot);outline-offset:2px}
.kca-dg-doc .kc-off{opacity:.35}`;

/**
 * 경평 초안 과제별 초안 작업 공간(과제원장 전체 페이지 — components/cards/card-workspace.tsx와 같은 짜임):
 * 머리 한 줄(돌아가기 · 앞뒤 과제 · 과제번호 · 과제명 | 근거 자료 · 더보기) → 왼쪽은 도구줄 + 종이(초안 또는 구성안 판면) + 여백 메모(구성안 블록마다 — 과제원장 여백 메모 자리),
 * 오른쪽은 「AI 초안」 대화(머리 한 줄 상태 — 2026-11-04, 예전 「점검 결과」 탭은 마지막 답의 할 일로 합침) — 근거 자료·수정 이력·구성안 고치기는 그 자리에 잠시 바꿔 열고 ✕·Esc로 대화에 돌아옴.
 * 종이는 남는 폭에 맞춰 CSS zoom으로 확대(기본 맞춤, 도구줄 −·+로 고르면 이 브라우저에 기억). 좁은 창(종이 80% + 여백 메모를 못 담음)은 여백 메모 대신 오른쪽 구성안 목록.
 * 고른 근거(첨부·전년 절)와 구성안 편집 상태는 이 부품이 들고 요청 칸·근거 자료 패널·구성안 고치기 창·여백 메모가 함께 씀. 대화·근거 자료·구성안 창은 늘 그려 두고 숨김만(입력·선택이 남음).
 */
export function DraftWorkspace(
  props: SourceProps & {
    uid: string;
    /** 로그인한 사용자 id(쪽이 요청마다 새로 줌 — 블록 고치기 결과 메모 탭 기록의 주인) */
    userId: string;
    title: string;
    taskNo: string;
    group: string;
    /** 과제번호에 붙이는 설명(연도·사업명·부서) */
    place: string;
    /** 구성안 요청에 넣는 최종 점검표의 미흡 요약(「’26.9 점검 · 미흡 2」 — 없으면 null, 진행 줄 「넣은 근거」) */
    inspection?: string | null;
    back: { href: string; label: string };
    prev: Sib;
    next: Sib;
    menu: MenuItem[];
    canWrite: boolean;
    /** 제출·승인된 보고서의 과제(부서만 — 성과관리팀·관리자는 늘 false) — 쓰기 도구를 숨기고 머리 아래 띠로 안내 */
    locked: boolean;
    hasSpec: boolean;
    /** 「AI 초안」 대화 재료(차례·할 일·머리 상태·확정 링크 — derive.ts threadOf) */
    thread: DraftThreadData;
    /** 카드 화면(원장 실적 넣기 — 할 일 「카드에서 실적 반영」) */
    cardHref: string;
    /** 관리자(짜임 고르기의 여러 안 비용 어림) */
    admin?: boolean;
    /** 참고한 주요사업 경평 초안이 바뀜(경영관리 — 대화의 마지막 초안 차례 표지, 도구줄은 서버가 따로 그림) */
    bizStale?: { text: string; title: string } | null;
    /** 왼쪽 도구줄 칩(서버가 그림: 과제·판면·반영 근거·상태)과 오른쪽 끝(BP·내려받기) */
    toolbar: ReactNode;
    toolbarEnd: ReactNode;
    /** 보고서 미리보기 또는 빈 안내 */
    preview: ReactNode;
    /** 구성안(있을 때) */
    outline: OutlineData | null;
    /** 구성안 블록마다 초안 블록 순번(planMatch) */
    match: Array<number | null>;
    /** 처음 볼 판(구성안이 확인 전·초안 없음·짝이 절반 미만이면 구성안, 최종본이 있으면 최종본) */
    defaultView: PaperView;
    /** 올린 최종본 쪽 보기(2026-12-14 — 있으면 보는 판 맨 앞 「최종본」, 초안·구성안은 읽기 전용으로 봄) */
    finalView?: ReactNode;
    /** 초안을 고칠 수 없는 까닭 한 줄(최종본이 올라감 — 머리 아래 띠·대화 아래 칸) */
    lockNote?: string | null;
    /** 초안 행 updated_at(블록 목록 초안일 때만 — 블록 고치기의 동시 편집 확인값, 없으면 블록 고치기 끔) */
    version: string | null;
    /** 사람이 고친 블록 순번(다시 만들기 전 경고) */
    humanEdits: number[];
    /** 경영관리 카드(평가내용 → 대주제 → 절 — 바로 만들기 없음, 구성안에서 절마다 틀) */
    mg?: boolean;
    /** 「다른 모양으로」 모양 목록(이 트랙·근거 조건 — lib/reports/block-shape.ts shapeMenu)과 초안 블록마다 지금 모양 코드 */
    shapeMenu?: ShapeMenuItem[];
    blockCodes?: string[];
    /** 부서 화면 보기(성과관리팀·관리자가 ?team=으로 — 읽기 전용): canWrite는 이미 false, 끌어 고르기 도구줄(「질문」 AI 호출 포함)도 그리지 않고 머리에 표시 */
    deptView?: boolean;
    /** 머리 단추 자리(목록 아이콘 뒤·「수정 이력」 앞 — 평가구분 지표 작업대의 지침·과제 매칭·자료 옆 창 링크). 안 넘기면 예전과 같음(카드 경평 초안) */
    actions?: ReactNode;
  },
) {
  const [other, setOther] = useState<null | Other>(null);
  // 평가구분 지표(unit:<지표 id>)면 머리 글만 지표 말로(unit-words.ts — 카드 글은 그대로)
  const isUnit = isUnitKey(props.uid);
  // 「다른 모양으로」 대상 블록(끌어 고르기 도구줄 「다른 모양」 — 오른쪽 자리에 잠시 열고, 닫아도 결과는 같은 블록이면 남음)
  const [shapeAt, setShapeAt] = useState<{ blockIndex: number; quote: string; key: number } | null>(null);
  // 오른쪽 창 접기(좁은 화면에서 왼쪽 문서 폭을 확보 — 기억하지 않음). 접어도 언마운트하지 않아 AI 요청 진행·입력 중인 글이 남음
  const [paneOpen, setPaneOpen] = useState(true);
  // 좁은 폭(64rem 미만)에서는 오른쪽 창을 아래 시트로(components/workspace/narrow-sheet.tsx) — 처음엔 닫혀 종이가 전체 폭. 넓은 폭에서는 이 값이 화면에 영향이 없음
  const [sheetOpen, setSheetOpen] = useState(false);
  const narrow = useMedia(NARROW_QUERY);
  const phone = useMedia(PHONE_QUERY);
  const side = other ?? "ai";
  // 휴대폰 머리 「할 일」: 대화의 할 일을 펼쳐 그 자리로(누를 때마다 늘림)
  const [todoFocus, setTodoFocus] = useState(0);
  const sel = useDraftSelection(props);
  // 지금 고른 근거(서버 액션에 보냄 — 구성안대로 집필·자료 반영 고치기·블록 고치기·모양 바꾸기가 저장된 근거에 더함, 뺀 자료는 뺌)
  const pick = pickOf(
    sel.card.map((f) => f.id),
    sel.report.map((f) => f.id),
    sel.offKeys,
    sel.biz.map((b) => b.id),
  );
  // 초안 근거에 없던 지금 고른 첨부(블록 고치기·모양 바꾸기 진행 줄 「새 자료」 — 서버 loadDraftForEdit와 같은 합치기)
  const sinceDraft = mergeSources(props.used, pick).added;
  const addedSinceDraft = [...props.cardFiles.filter((f) => sinceDraft.card.includes(f.id)).map((f) => f.fileName), ...(props.reportFiles ?? []).filter((f) => sinceDraft.report.includes(f.id)).map((f) => f.fileName)];
  const [busy, setBusy] = useState<DraftBusy>(false);
  // 집필이 1차 초안을 저장하고 자동 고치기·분량 보강 중(서버 단계 first_saved — lib/ai/request-phase.ts, 2026-11-25 ⑤): 화면은 1차 초안을 보이되(DraftCompose가 한 번 새로 그림)
  // 끝날 때까지 직접 고치기·블록 고치기·되돌리기·모양 바꾸기·구성안 고치기를 막음 — 그 사이 저장하면 고친 판 저장이 버전 충돌로 버려짐(조용히 잃지 않게 아예 막음). 질문은 그대로
  const jobs = useAiJobs();
  const fixing = jobs.some((j) => jobOfKey(j, props.uid) && firstSavedRunning(j));
  // 이 초안의 경평 초안 작업이 도는 중(다른 화면·PC에서 보낸 것 포함) — 더보기 「분량 보강 다시」를 막음(서버도 같은 묶음 중복을 막음)
  const reportRunning = jobs.some((j) => jobOfKey(j, props.uid) && JOB_KINDS[j.kind].group === "report" && j.state === "running");
  // 더보기 「분량 보강 다시」를 누른 횟수 — 대화(DraftCompose)가 바뀔 때마다 확인 창을 띄우고 보냄(진행 줄·결과는 대화 차례로)
  const [fillAsk, setFillAsk] = useState(0);
  // 「다른 짜임 여러 안」 대화 창(짜임 고르기에서 시작 — 요청 칸·구성안 패널·경영관리 절 모두 여기 하나)
  const [alts, setAlts] = useState<AltsRequest | null>(null);
  // 진행 줄의 「공통 지식」: 이 카드에 선별 방식이 적용되면 고른 원문 수(서버가 요청 때와 같은 묶음으로 셈, null이면 통째로 넣기) — 요청 칸(DraftCompose)과 여러 안이 같은 값을 씀. 요청을 보낼 수 없으면 안 물음
  const [selectPreview, setSelectPreview] = useState<ReportSelectPreview>({ selected: null });
  useEffect(() => {
    if (!props.canWrite) return;
    void getReportSelectPreview(props.uid).then(setSelectPreview);
  }, [props.uid, props.canWrite]);
  /** 여러 안 진행 줄 — 실제로 넣는 근거(서버 prepareDraft와 같음: 고른 첨부·전년 절, 구성안에서 시작하면 구성안에 저장된 근거, 선별 방식이면 고른 원문 수) */
  const altProgress = (n: number, src: { card: string[]; report: string[]; prior?: string[] } | null | undefined) =>
    draftProgress("alts", {
      files: src ? [...props.cardFiles.filter((f) => src.card.includes(f.id)).map((f) => f.fileName), ...(props.reportFiles ?? []).filter((f) => src.report.includes(f.id)).map((f) => f.fileName)] : [],
      prior: (src?.prior ?? props.prior.auto)
        .map((k) => props.prior.options.find((o) => o.key === k)?.label)
        .filter((x): x is string => Boolean(x))
        .slice(0, 2),
      lens: props.lens.length,
      inspection: props.inspection ?? null,
      mg: props.mg,
      alts: n,
      selected: selectPreview.selected ?? undefined,
      selectNote: selectPreview.note,
    }, isUnit);
  /** 여러 안 시작(누른 처리기에서 — 서버 호출은 startAlts가 한 번) */
  const openAlts = (cands: FrameChoice[], request: string, o: { sources?: { card: string[]; report: string[]; prior?: string[]; biz?: string[] }; part?: string; confirm: string | null }) =>
    setAlts(startAlts(props.uid, { alts: cands, request, sources: o.sources, part: o.part, confirm: o.confirm, progress: altProgress(cands.length, o.sources) }));
  // 오른쪽 창의 내용을 여는 곳은 모두 이것으로 — 접혀 있으면 먼저 펼침(k가 null이면 대화로)
  const openSide = (k: Other | null) => {
    setOther(k);
    setPaneOpen(true);
    setSheetOpen(true);
  };
  /** 시트 안에서 종이의 한 자리로 옮길 때: 좁은 폭이면 시트를 닫아 종이가 보이게 */
  const revealPaper = () => {
    if (mediaMatches(NARROW_QUERY)) setSheetOpen(false);
  };
  const paperRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const outline = props.outline;
  const ed = useOutlineEdit(props.uid, outline);
  // 구성안 고치기 창에서 AI 요청(짜임 바꾸기·다시 만들기·승인하고 집필·절 다시 짜기)을 시작하면 창을 닫고 대화로 — 진행 줄·결과는 대화 차례로 보임
  const [seenEdBusy, setSeenEdBusy] = useState(ed.busy);
  if (seenEdBusy !== ed.busy) {
    setSeenEdBusy(ed.busy);
    if (ed.busy && OUTLINE_AI.has(ed.busy) && other === "outline") setOther(null);
  }
  // 최종본 | 초안 | 구성안 판: 둘 이상 있을 때만 바꿔 봄(최종본이 없으면 예전처럼 초안 | 구성안)
  const [view, setView] = useState<PaperView>(props.defaultView);
  const shown: PaperView = props.finalView && view === "final" ? "final" : !outline ? "draft" : !props.hasSpec ? "outline" : view === "final" ? "draft" : view;
  const views = (["final", "draft", "outline"] as const).filter((v) => (v === "final" ? Boolean(props.finalView) : v === "draft" ? props.hasSpec || !outline : Boolean(outline)));
  // 최종본 창(더보기 올리기·내리기·이력)
  const [finalAct, setFinalAct] = useState<FinalAct | null>(null);
  // 블록 고치기(초안 판·블록 목록 초안): 끌어 고른 글 → 도구줄 → 여백 작성 카드 → 결과 메모. 여백 열은 좁은 창에서도 이때는 둠
  // 좁은 폭(64rem 미만)에서는 끌어 고르기·여백 메모 열(272px)을 쓰지 않음 — 구성안 메모는 시트의 구성안 목록으로, 고친 이력은 수정 이력으로
  // 최종본이 올라가 있으면(lockNote) 끌어 고르기·여백 메모도 그리지 않음 — 질문 포함 초안 요청을 받지 않음
  const reviewOn = shown === "draft" && Boolean(props.version) && !props.deptView && !narrow && !props.lockNote;
  // 고칠 수 있음(쓰기 권한 + 1차 저장 뒤 고치는 중이 아님 — fixing)
  const canEdit = props.canWrite && !fixing;
  const review = useDraftReview({ uid: props.uid, userId: props.userId, version: props.version, enabled: reviewOn, canEdit, paper: paperRef, content: contentRef, pick });
  // 고치는 중이 되면 열어 둔 「다른 모양」 창을 닫음(적용하면 고친 판과 부딪힘)
  if (fixing && other === "shapes") setOther(null);
  // 왼쪽 열 폭 → 여백 메모를 둘 수 있는지(margin) · 맞춤 확대(종이는 늘 182mm 고정 폭 — docWidthPx)
  // 구성안 블록 메모(도식 구조)는 「구성안」 판에서만 여백에(2026-09-28 사용자 요구 — 초안 판에 도식 구조가 섞여 보였음). 초안 판의 여백은 블록 고치기 메모만
  const marginOf = (leftW: number) => !narrow && Boolean(outline) && shown === "outline" && leftW > 0 && leftW >= PAPER_PX * FIT_ZOOM.min + NOTES_PX + PAD_PX;
  const columnOf = (leftW: number) => marginOf(leftW) || reviewOn;
  const { width: paneW, setWidth: setPaneW, setLive: setPaneLive, dragging: paneDragging, setDragging: setPaneDragging } = usePaneWidth("report-pane-w");
  // 좁은 폭은 손으로 고른 배율을 따로 기억(데스크톱 배율이 휴대폰에 넘어가지 않게)
  const { scrollRef, zoom, hand, setZoom, leftW } = useFitZoom({
    // 휴대폰 폭은 확대 단추가 없어 늘 폭 맞춤(아무도 쓰지 않는 열쇠 — 태블릿에서 고른 배율이 넘어오지 않게)
    storageKey: phone ? `${ZOOM_KEY}-phone` : narrow ? `${ZOOM_KEY}-narrow` : ZOOM_KEY,
    docWidthPx: PAPER_PX,
    reservePx: (w) => (phone ? PAD_PHONE_PX : PAD_PX) + (columnOf(w) ? NOTES_PX : 0),
    fitRange: narrow ? NARROW_FIT_ZOOM : FIT_ZOOM,
    handRange: HAND_ZOOM,
    paused: paneDragging,
  });
  const margin = marginOf(leftW);
  const column = columnOf(leftW);
  // 확대·판이 바뀌면 자간 맞춤을 다시(줄 수는 실제 글꼴 폭으로 재므로 확대 뒤 다시 잼 — 여백 메모는 크기 변화로 다시 섬). 글꼴 표지(자간 보정)가 달린 뒤에
  useEffect(() => {
    const el = paperRef.current;
    if (!el || shown !== "draft") return;
    let off = false;
    void reportFontsReady().then(() => {
      if (!off) fitTextLines(el);
    });
    return () => {
      off = true;
    };
  }, [zoom, shown]);

  // Esc: 근거 자료·구성안 고치기 패널을 닫고 대화로(더보기 메뉴가 열려 있으면 메뉴가 먼저 받음 — 메뉴는 capture 단계에서 preventDefault,
  // 그 위에 뜬 대화 창(도식 목록·짜임 고르기·확인 창 — dialog)이나 옆 창(Peek — 지표 작업대의 지침·설정·매칭)이 열려 있으면 그 창만 닫힘)
  useEffect(() => {
    if (!other) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open], aside.peek-sheet")) setOther(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [other]);

  const todoCount = props.thread.todo.count;
  /** 구성안 고치기 창 열기(왼쪽은 구성안 판면 — 여백 메모가 블록 편집 자리) */
  const openOutline = () => {
    openSide("outline");
    setView("outline");
  };

  // 대화 할 일의 항목 → 왼쪽 미리보기의 그 자리로 옮겨 잠시 강조(글로 찾음 — 못 찾으면 아무것도 안 함). 구성안 판이면 초안 판으로 바꾼 뒤
  const onJump = (e: ReactMouseEvent<HTMLDivElement>) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-jump]");
    if (!b) return;
    const kind = b.dataset.jump;
    // 성과관리팀 코멘트: 블록 순번(data-block)으로 바로 찾아 깜박임(kc-flash — 카드 리뷰어와 같은 표시)
    revealPaper();
    if (kind === "comment") {
      const j = Number(b.dataset.block);
      if (!Number.isInteger(j)) return;
      const go = () => flashBlock(paperRef.current, j);
      if (shown !== "draft" && props.hasSpec) {
        setView("draft");
        setTimeout(go, 60);
      } else go();
      return;
    }
    const want = norm(b.dataset.text ?? "");
    if (!want) return;
    const nth = Number(b.dataset.nth ?? 0) || 0;
    const find = () => {
      const root = paperRef.current;
      if (!root) return;
      const pool =
        kind === "need"
          ? [...root.querySelectorAll(".k-need")].filter((el) => norm(el.textContent ?? "") === want)
          : kind === "fig"
            ? [...root.querySelectorAll(".k-fig")].filter((el) => norm(el.querySelector(".k-fig__desc")?.textContent ?? "") === want)
            : kind === "weak"
              ? [...root.querySelectorAll(".k-weak")].filter((el) => sameSentence(norm(el.textContent ?? ""), want))
              : [];
      const el = pool[Math.min(nth, pool.length - 1)];
      if (!(el instanceof HTMLElement)) return;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: still ? "auto" : "smooth" });
      el.animate(
        [
          { outline: "3px solid rgba(199,154,0,0.95)", outlineOffset: "2px" },
          { outline: "3px solid rgba(199,154,0,0.95)", outlineOffset: "2px", offset: 0.6 },
          { outline: "3px solid rgba(199,154,0,0)", outlineOffset: "2px" },
        ],
        { duration: still ? 2400 : 1800, easing: "ease-out" },
      );
    };
    if (shown !== "draft" && props.hasSpec) {
      setView("draft");
      setTimeout(find, 60);
    } else find();
  };

  // 여백 메모의 재료 칩 → 오른쪽 구성안 고치기 창의 재료 목록 그 재료(펼쳐 강조 — 구성안 패널이 맡음)
  const showMaterial = (mid: string) => {
    openSide("outline");
    ed.focusMaterial(mid);
  };

  const pane = (on: boolean) => `${on ? "flex" : "hidden"} min-h-0 grow flex-col`;
  const segBtn = (on: boolean) => `flex h-8 items-center px-2.5 text-xs font-semibold whitespace-nowrap ${on ? "bg-navy text-white" : "bg-paper text-ink hover:text-navy"}`;
  /** 휴대폰 폭 머리의 초안|구성안(테두리 포함 36px — 머리 한 줄 48px 안, 좁은 여백) */
  const phoneSeg = (on: boolean) => `flex h-[34px] items-center px-2 text-xs font-semibold whitespace-nowrap ${on ? "bg-navy text-white" : "bg-paper text-ink hover:text-navy"}`;

  const head = (
    <div className="flex shrink-0 flex-col border-b border-line">
      {/* 휴대폰 폭(md 미만, 보기 중심): 머리·칩 줄·도구줄을 합쳐 한 줄(높이 48px) — [‹ 목록으로] 과제번호 · 제목(말줄임) [초안|구성안] [점검 N].
          앞뒤 과제·묶음 이름·아이콘 묶음(목록·수정 이력·근거 자료·더보기·닫기)과 아래 도구줄은 그리지 않음. 휴대폰 전용 단추는 휴대폰 폭에서만 그림(phone) */}
      <div className="flex min-h-14 items-center justify-between gap-4 px-5 py-2 max-md:min-h-12 max-md:gap-1.5 max-md:px-2 max-md:py-1.5">
        <div className="flex min-w-0 items-center gap-3 max-md:gap-1.5">
          <PhoneBackButton href={props.back.href} label={props.back.label} />
          {(props.prev || props.next) && (
            <nav aria-label={isUnit ? UNIT_WORDS.sibNav : "같은 보고서의 다른 과제"} className="flex shrink-0 items-center gap-1 max-md:hidden">
              <SibLink sib={props.prev} dir="prev" unit={isUnit} />
              <SibLink sib={props.next} dir="next" unit={isUnit} />
            </nav>
          )}
          <span className="shrink-0 font-mono text-xs whitespace-nowrap text-muted" title={props.place}>
            <span className="max-md:hidden">{props.group} · </span>
            {props.taskNo}
          </span>
          <h1 className="min-w-0 truncate font-serif text-title leading-8 font-bold tracking-[-0.3px] text-navy max-md:text-base max-md:leading-6" title={props.title}>
            {props.title}
          </h1>
        </div>
        {phone && (
          <div className="flex shrink-0 items-center gap-1.5">
            {views.length > 1 && (
              <span role="group" aria-label="보는 판" className="inline-flex overflow-hidden rounded-md border border-field-line">
                {views.map((v, i) => (
                  <button key={v} type="button" aria-pressed={shown === v} onClick={() => setView(v)} className={i ? `${phoneSeg(shown === v)} border-l border-field-line` : phoneSeg(shown === v)}>
                    {VIEW_LABEL[v]}
                  </button>
                ))}
              </span>
            )}
            {todoCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  openSide(null);
                  setTodoFocus((n) => n + 1);
                }}
                aria-label={`채울 자료 ${todoCount}건 보기`}
                title={`채울 자료 ${todoCount}건 — AI 초안 대화의 마지막 답`}
                className="flex h-9 shrink-0 items-center gap-1 rounded-md border border-field-line bg-paper px-2 text-xs font-semibold whitespace-nowrap text-ink hover:border-navy"
              >
                할 일
                <span className="rounded-full bg-st-handoff px-1.5 font-mono leading-[18px] text-white">{todoCount > 99 ? "99+" : todoCount}</span>
              </button>
            )}
          </div>
        )}
        <div className="flex shrink-0 items-center gap-2 max-md:hidden">
          {props.deptView && <span className="shrink-0 text-xs text-muted">부서 화면 보기 · 읽기 전용</span>}
          <ListIconButton href={props.back.href} label={props.back.label} />
          {props.actions}
          <button
            type="button"
            aria-pressed={paneOpen && side === "history"}
            aria-label="수정 이력"
            title="수정 이력 — 블록 고치기·되돌리기"
            onClick={() => (paneOpen && other === "history" ? openSide(null) : openSide("history"))}
            className={`${T.iconLabelBtn} ${paneOpen && side === "history" ? "border-navy bg-navy text-white" : "border-field-line text-ink hover:border-navy"}`}
          >
            <History size={16} aria-hidden />
            <span className={T.deskOnly}>수정 이력</span>
          </button>
          <button
            type="button"
            aria-pressed={paneOpen && side === "sources"}
            aria-label="근거 자료"
            title={isUnit ? UNIT_WORDS.sourcesTitle : "근거 자료 — 전년 보고서 절·평가 기준·카드 전용 자료·보고서 추가자료 고르기"}
            onClick={() => (paneOpen && other === "sources" ? openSide(null) : openSide("sources"))}
            className={`${T.iconLabelBtn} ${paneOpen && side === "sources" ? "border-navy bg-navy text-white" : "border-field-line text-ink hover:border-navy"}`}
          >
            <FolderOpen size={16} aria-hidden />
            <span className={T.deskOnly}>근거 자료</span>
          </button>
          <button
            type="button"
            aria-expanded={paneOpen}
            aria-controls={`${id}-pane`}
            aria-label={paneOpen ? "오른쪽 창 접기" : "오른쪽 창 펴기"}
            title={paneOpen ? "오른쪽 창 접기 — 문서를 넓게 봅니다" : "오른쪽 창 펴기"}
            onClick={() => setPaneOpen((v) => !v)}
            className={`${T.iconLabelBtn} border-field-line text-ink hover:border-navy max-lg:hidden`}
          >
            {paneOpen ? <PanelRightClose size={16} aria-hidden /> : <PanelRightOpen size={16} aria-hidden />}
            <span className={T.deskOnly}>{paneOpen ? "오른쪽 창 접기" : "오른쪽 창 펴기"}</span>
          </button>
          <MoreMenu
            items={props.menu}
            unit={isUnit}
            actBlocked={Boolean(busy) || Boolean(ed.busy) || fixing || reportRunning}
            onAct={(act) => {
              // 최종본 올리기·내리기·이력은 창(final-dialogs.tsx)
              if (act !== "fill") {
                setFinalAct(act);
                return;
              }
              // 확인 창·진행 줄은 오른쪽 「AI 초안」 대화에서 — 다른 패널이 열려 있거나 접혀 있으면 대화를 펼침
              openSide(null);
              setFillAsk((n) => n + 1);
            }}
          />
          {/* 닫기(2026-09-29 사용자 요구 — 과제원장 옆 창처럼 맨 오른쪽 ✕): 목록 아이콘과 같은 곳(이 화면을 연 곳)으로 — 링크라 고친 글은 먼저 저장(onLinkCapture) */}
          <Link href={props.back.href} aria-label={`닫기 — ${props.back.label}`} title={`닫기 — ${props.back.label}`} className={`${T.iconLabelBtn} border-field-line text-muted hover:border-navy`}>
            <X size={16} aria-hidden />
            <span className={T.deskOnly}>닫기</span>
          </Link>
        </div>
      </div>
    </div>
  );

  // ── 글 직접 고치기(2026-09-28 「과제원장처럼 두 번 눌러 고치기」 + 자동 저장·저장 단추): components/reports/draft-text-edit.ts
  const [textToast, setTextToast] = useState<{ key: number; spec: ToastSpec } | null>(null);
  // 휴대폰 폭(md 미만)은 보기 중심 — 판면 글 직접 고치기를 켜지 않음(실수 입력 방지, 데스크톱·태블릿은 그대로)
  const textEditable = shown === "draft" && Boolean(props.version) && canEdit && !props.locked && !phone;
  const text = useDraftTextEdit({ uid: props.uid, version: props.version, enabled: textEditable, paperRef, onError: (m) => setTextToast({ key: Date.now(), spec: { text: m, tone: "warn", ms: 5000 } }) });
  // 두 번 누를 때 낱말 고르기를 막고(고치기), 그 밖에는 블록 고치기의 끌어 고르기
  const onPaperMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (text.blocksMouseDown(e)) {
      if (e.detail >= 2) e.preventDefault();
      return;
    }
    review.onPaperMouseDown(e);
  };

  // 요청 칸 「구성안대로 집필」·「자료 반영 고치기」: 고친(저장 안 한) 구성안이 있으면 먼저 저장하고 승인하고 집필(구성안 패널의 「승인하고 집필」과 같음) — 지금 고른 근거·요청 글을 함께
  const planDraft = async (o: { pick: DraftPick; request?: string; revise?: boolean }) => {
    if (ed.dirty) {
      const saved = await saveReportOutline(props.uid, { edit: ed.edit });
      if (!saved.ok) return saved;
    }
    return approveReportOutline(props.uid, o);
  };
  // 종이의 블록을 누르면 그 구성안 블록 메모가 펼쳐짐(여백 메모가 없으면 오른쪽 구성안 목록에서) — 끌어 고른 글이 있으면(블록 고치기) 그대로 둠
  const openNoteAt = (e: ReactMouseEvent<HTMLDivElement>) => {
    // 초안 판에서는 구성안 메모를 펼치지 않음(도식 구조는 구성안 판에서만)
    if (!outline || shown !== "outline" || window.getSelection()?.toString() || (e.target as HTMLElement).closest(".k-editing")) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-block]");
    if (!el) return;
    const idx = Number(el.dataset.block);
    const pos = shown === "outline" ? idx : ed.items.findIndex((x) => x.block.from !== null && props.match[x.block.from] === idx);
    const it = ed.items[pos];
    if (!it) return;
    ed.setOpenKey(it.key);
    if (!margin) openSide("outline");
  };
  const outlinePanel = outline ? <OutlinePanel uid={props.uid} canWrite={canEdit} ed={ed} margin={margin} humanEdits={props.humanEdits} onShowMaterial={showMaterial} pick={pick} /> : null;
  // 구성안 판면(와이어프레임): 고치는 동안에도 서버 미리보기(previewReportOutline)가 다시 그린 판면 — 블록마다 data-block = 지금 순서
  const sheetView = ed.view ?? outline?.view ?? null;
  const sheet =
    outline && sheetView ? (
      <section aria-label="구성안 판면" className={`min-w-0 transition-opacity ${ed.previewing ? "opacity-70" : ""}`}>
        <style>{outline.sheetCss}</style>
        <div dangerouslySetInnerHTML={{ __html: sheetView.sheetHtml }} />
      </section>
    ) : null;
  // 도식 목록 대상 블록의 지금 모양·AI 추천 모양(칩 표시)
  const pickItem = ed.picker ? ed.items[ed.picker.pos]?.block : null;
  const pickOrig = pickItem && pickItem.from !== null ? outline?.outline.blocks[pickItem.from] : null;
  const codeOf = (kind: string, variant: string) => (rowOf(outline?.names.table ?? [], kind, variant)?.code ?? kind);

  return (
    <main className="flex min-h-0 min-w-0 grow flex-col bg-paper" onClickCapture={text.onLinkCapture}>
      <style>{PAPER_MARK_CSS}</style>
      <style>{PICK_HIGHLIGHT_CSS}</style>
      {head}
      {fixing && props.canWrite && (
        <div role="status" className="flex shrink-0 items-center border-b border-line bg-thead px-5 py-2 text-ui text-muted-2">
          <span className="min-w-0 break-keep">{props.mg ? FIRST_SAVED_LOCK.fill : FIRST_SAVED_LOCK.fix}</span>
        </div>
      )}
      {props.locked && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-warn-bg px-5 py-2 text-ui text-warn max-md:hidden">
          <span>확정(승인)·제출한 보고서의 과제라 누구도 고칠 수 없습니다 — 확정·제출을 취소하면(성과관리팀은 보고서 검토의 「승인 풀기」) 고칠 수 있습니다.</span>
          {/* 부서는 경평 초안 허브, 성과관리팀·관리자는 이 보고서 검토(thread.submit — derive.ts threadOf) */}
          <Link href={props.thread.submit?.href ?? "/my/report"} className={T.btnSm}>
            {props.thread.submit?.href.startsWith("/reports/") ? "보고서 검토 열기" : "경평 초안 열기"}
          </Link>
        </div>
      )}
      {props.lockNote && (
        <div role="status" className="flex shrink-0 items-center border-b border-line bg-thead px-5 py-2 text-ui text-muted-2">
          <span className="min-w-0 break-keep">{props.lockNote}</span>
        </div>
      )}
      <div className="flex min-h-0 grow">
        {/* 왼쪽: 보고서(과제원장의 카드 편집기 자리) — 도구줄 + 회색 바탕 위 종이(확대) + 여백 메모 */}
        <div className="relative flex min-w-0 grow flex-col">
          {/* 휴대폰 폭: 칩 줄·보기·확대·저장·BP·내려받기 도구줄을 그리지 않음(초안|구성안·점검은 머리 한 줄로, 배율은 폭 맞춤) */}
          <div className="flex min-h-14 shrink-0 items-center gap-x-2 border-b border-line bg-thead px-5 py-2 max-md:hidden">
            {/* 칩은 자르거나 가로로 밀지 않고 다음 줄로(2026-12-07) */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">{props.toolbar}</div>
            <span className="ml-auto flex shrink-0 items-center gap-2">
              {views.length > 1 && (
                <span role="group" aria-label="보는 판" className="inline-flex overflow-hidden rounded-md border border-field-line">
                  {views.map((v, i) => (
                    <button key={v} type="button" aria-pressed={shown === v} onClick={() => setView(v)} className={i ? `${segBtn(shown === v)} border-l border-field-line` : segBtn(shown === v)} title={VIEW_TITLE[v]}>
                      {VIEW_LABEL[v]}
                    </button>
                  ))}
                </span>
              )}
              <ZoomControl zoom={zoom} fitted={hand === null} range={HAND_ZOOM} onZoom={setZoom} />
              {/* 글 직접 고치기의 자동 저장·저장(과제원장 편집기와 같은 자리·모양) */}
              {textEditable && (
                <>
                  <AutosaveSwitch on={text.autosave} onToggle={text.toggleAutosave} />
                  <span role="status" aria-live="polite" className={`text-xs whitespace-nowrap ${text.status.kind === "error" ? "text-error" : text.status.kind === "dirty" ? "text-warn" : "text-muted-2"}`}>
                    {text.status.text}
                    {text.pendingCount > 1 && text.status.kind === "dirty" ? ` ${text.pendingCount}곳` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => void text.saveAll()}
                    disabled={text.status.kind === "saving"}
                    aria-label="지금 저장"
                    title={text.autosave ? "지금 저장(자동 저장 켜짐 — 고친 뒤 1.5초면 저장)" : "지금 저장(자동 저장 꺼짐)"}
                    className={`${T.iconLabelBtn} border-field-line bg-paper text-navy hover:border-navy`}
                  >
                    <Save size={15} aria-hidden="true" />
                    <span className={T.deskOnly}>저장</span>
                  </button>
                </>
              )}
              {props.toolbarEnd}
            </span>
          </div>
          <div ref={scrollRef} className="min-h-0 grow overflow-auto bg-[#e9eae9]">
            <div ref={contentRef} className="relative flex w-max min-w-full items-start justify-center gap-5 px-6 py-5 max-md:px-2 max-md:py-3">
              {/* 끌어 고르기 시작만 기억(도구줄은 창의 mouseup에서 — 블록 고치기) */}
              <div
                ref={paperRef}
                className={`shrink-0 ${textEditable ? "k-text-edit" : ""}`}
                style={{ zoom }}
                onMouseDown={onPaperMouseDown}
                onClick={openNoteAt}
                onDoubleClick={text.startEdit}
                title={textEditable ? "글을 두 번 누르면 그 자리에서 고칩니다(Enter 끝 · Esc 취소)" : undefined}
              >
                {shown === "outline" ? sheet : shown === "final" ? props.finalView : props.preview}
              </div>
              {column && (
                <OutlineNotes
                  box={paperRef}
                  layoutKey={`${shown}|${zoom}`}
                  // 여백 열은 초안·구성안 판에서만 그려짐(최종본 판이면 column이 거짓)
                  view={shown === "outline" ? "outline" : "draft"}
                  data={outline}
                  showOutline={Boolean(outline) && margin}
                  ed={ed}
                  canEdit={canEdit && !props.locked}
                  match={props.match}
                  zoom={zoom}
                  onShowMaterial={showMaterial}
                  onShowOutline={() => setView("outline")}
                  composer={reviewOn && review.composer ? <DraftComposer state={review.composer} canEdit={canEdit} onChange={review.setComposer} onSend={review.sendComposer} onClose={review.closeComposer} /> : null}
                  reviewNotes={
                    reviewOn
                      ? review.notes.map((n) => (
                          <DraftReviewNote
                            key={n.id}
                            n={n}
                            paused={review.paused}
                            canEdit={canEdit}
                            onGoto={() => flashBlock(paperRef.current, n.blockIndex)}
                            onHover={(on) => hoverBlock(paperRef.current, on ? n.blockIndex : null)}
                            onCancel={() => {
                              const back = review.cancel(n.id);
                              if (back) review.setComposer({ blockIndex: back.blockIndex, others: [], quote: back.quote, kind: back.kind, text: back.request });
                            }}
                            onUndo={() => void review.undo(n)}
                            onRetry={() => review.retry(n.id)}
                            onRemove={() => review.remove(n.id)}
                            onRefresh={review.refresh}
                          />
                        ))
                      : null
                  }
                  reviewCount={reviewOn ? review.notes.length : 0}
                />
              )}
              {reviewOn && review.pick && (
                <DraftSelectionBar
                  top={review.pick.top}
                  left={review.pick.left}
                  canEdit={canEdit}
                  onPick={review.onPick}
                  // 추진성과 상자(RESULT_AT)는 모양 바꾸기 없음 — 「AI 수정 요청」·「질문」만
                  onShape={
                    props.shapeMenu && review.pick.blockIndex !== RESULT_AT
                      ? () => {
                          const at = review.takePick();
                          if (!at) return;
                          setShapeAt((cur) => (cur && cur.blockIndex === at.blockIndex ? { ...cur, quote: at.quote } : { ...at, key: Date.now() }));
                          openSide("shapes");
                        }
                      : undefined
                  }
                />
              )}
            </div>
          </div>
          <Toast key={review.toast?.key ?? 0} spec={review.toast?.spec ?? null} onDone={review.clearToast} />
          {textToast && <Toast key={`t${textToast.key}`} spec={textToast.spec} onDone={() => setTextToast(null)} />}
        </div>
        {paneOpen && <PaneResizer width={paneW} onWidth={setPaneLive} onDragging={setPaneDragging} onCommit={setPaneW} label="오른쪽 패널 폭 조절" />}
        {/* 좁은 폭: 오른쪽 창을 시트로(처음엔 닫힘 — 떠 있는 단추로 엶, 접기 단추는 숨김). 넓은 폭: 감싼 상자가 display:contents라 예전 그대로 */}
        <SheetButton open={sheetOpen} onOpen={() => setSheetOpen(true)} label={SIDE_LABEL[side]} short={SIDE_SHORT[side]} icon={<Sparkles size={16} aria-hidden />} />
        <NarrowSheet open={sheetOpen} onClose={() => setSheetOpen(false)} label={SIDE_LABEL[side]}>
          {/* 오른쪽: 「AI 초안」 대화(머리 = 이름 + 한 줄 상태) 또는 근거 자료·수정 이력·다른 모양·구성안 고치기 */}
          <div id={`${id}-pane`} ref={rightRef} className={`${paneOpen ? "flex" : "hidden max-lg:flex"} ${paneClass(paneW)} flex-col border-l border-line bg-paper`} style={paneWidthStyle(paneW)}>
            <div className={`${other ? "hidden" : "flex"} h-14 shrink-0 items-center gap-3 border-b border-line px-5`}>
              <h2 className="shrink-0 font-serif text-base font-bold text-navy">AI 초안</h2>
              <span role="status" className="min-w-0 truncate text-xs text-muted-2" title={props.thread.status}>
                {props.thread.status}
              </span>
            </div>
            {/* 할 일 항목 단추(data-jump)를 누르면(키보드로 눌러도 click이 올라옴) 여기서 받아 미리보기의 그 자리로 */}
            <div onClick={onJump} className={pane(side === "ai")}>
              <DraftCompose
                uid={props.uid}
                canWrite={props.canWrite}
                selected={selectPreview.selected}
                selectNote={selectPreview.note}
                hasSpec={props.hasSpec}
                hasOutline={Boolean(outline)}
                draftFromOutline={props.thread.turns.some((t) => t.kind === "draft" && t.plan)}
                thread={props.thread}
                cardHref={props.cardHref}
                locked={props.locked}
                lockNote={props.lockNote}
                onOpenOutline={openOutline}
                onGotoBlock={(j) => {
                  revealPaper();
                  setView("draft");
                  setTimeout(() => flashBlock(paperRef.current, j), 60);
                }}
                todoFocus={todoFocus}
                fillAsk={fillAsk}
                cardFiles={props.cardFiles}
                reportFiles={props.reportFiles}
                lensCount={props.lens.length}
                inspection={props.inspection ?? null}
                sel={sel}
                busy={busy}
                setBusy={setBusy}
                onOpenSources={() => openSide("sources")}
                humanEdits={props.humanEdits}
                outlineHuman={outline ? (ed.view ?? outline.view).human : 0}
                avail={outline ? (ed.view ?? outline.view).avail : null}
                currentStory={outline?.outline.story || null}
                onPlan={planDraft}
                alternative={outline?.outline.alternative || null}
                active={side === "ai" && (sheetOpen || !narrow)}
                outlineRun={{ busy: ed.busy, at: ed.busyAt, msg: ed.msg, frame: ed.busyFrame, part: Boolean(ed.redoKey) }}
                onAlts={(cands, request, sources) => openAlts(cands, request, { sources, confirm: outline && (ed.view ?? outline.view).human > 0 ? `구성안에 담당자가 고르거나 더한 블록 ${(ed.view ?? outline.view).human}개가 있습니다. 고른 안으로 바꾸면 고친 내용은 사라집니다. 계속할까요?` : null })}
                onOpenAlts={(id) =>
                  // 다른 화면에 가 있는 동안 끝난 여러 안: 결과(본인만 — 작업 결과 표)를 받아 비교 창으로. 덮을지 묻는 글은 지금 구성안으로 셈
                  setAlts(
                    reopenAlts(id, {
                      confirmOf: (part) => (part ? ed.partWarning(part) : outline && (ed.view ?? outline.view).human > 0 ? `구성안에 담당자가 고르거나 더한 블록 ${(ed.view ?? outline.view).human}개가 있습니다. 고른 안으로 바꾸면 고친 내용은 사라집니다. 계속할까요?` : null),
                      progress: { title: "여러 안 불러오는 중", expect: { min: 1, max: 10 }, sources: [] },
                    }),
                  )
                }
                outlineSources={outline?.outline.sources ?? null}
                prior={props.prior}
                mg={props.mg}
                admin={props.admin}
                bizStale={props.bizStale}
                biz={props.biz}
              />
            </div>
            {/* 구성안 고치기(답의 「구성안 고치기」 — 블록 편집·도식 고르기·재료표·짜임 갤러리·경영관리 절 목록, 기능은 예전 구성안 패널 그대로) */}
            {outlinePanel && (
              <div className={pane(side === "outline")}>
                <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-5">
                  <h2 className="min-w-0 truncate font-serif text-base font-bold text-navy">구성안 고치기</h2>
                  <button type="button" onClick={() => setOther(null)} aria-label="구성안 고치기 닫기" title="닫기 — AI 초안 대화로(Esc)" className={`${T.iconBtn} ml-auto border-field-line text-muted hover:border-navy`}>
                    <X size={16} aria-hidden />
                  </button>
                </div>
                <div className="min-h-0 grow overflow-y-auto px-5 py-4">{outlinePanel}</div>
              </div>
            )}
            <div className={pane(side === "sources")}>
              <DraftSources {...props} sel={sel} busy={Boolean(busy)} onClose={() => setOther(null)} />
            </div>
            {shapeAt && props.shapeMenu && !fixing && (
              <div className={pane(side === "shapes")}>
                <BlockShapes
                  key={shapeAt.key}
                  uid={props.uid}
                  blockIndex={shapeAt.blockIndex}
                  quote={shapeAt.quote}
                  version={props.version}
                  currentCode={props.blockCodes?.[shapeAt.blockIndex] ?? ""}
                  menu={props.shapeMenu}
                  mg={Boolean(props.mg)}
                  pick={pick}
                  added={addedSinceDraft}
                  onClose={() => setOther(null)}
                  onRefresh={review.refresh}
                  onApplied={(r, request) => {
                    review.record({ blockIndex: r.blockIndex, request, reply: r.reply, message: r.message, editId: r.editId, changed: r.changed, version: r.version });
                    setShapeAt(null);
                    setOther(null);
                  }}
                />
              </div>
            )}
            {side === "history" && (
              <div className={pane(true)}>
                <DraftHistory
                  uid={props.uid}
                  version={props.version}
                  onClose={() => setOther(null)}
                  onGoto={(j) => {
                    revealPaper();
                    setView("draft");
                    setTimeout(() => flashBlock(paperRef.current, j), 60);
                  }}
                />
              </div>
            )}
          </div>
        </NarrowSheet>
      </div>
      {outline && (
        <>
          <ShapePicker
            open={Boolean(ed.picker)}
            uid={props.uid}
            edit={ed.edit}
            target={ed.picker}
            table={outline.names.table}
            current={ed.picker?.mode === "change" && pickItem ? codeOf(pickItem.kind, pickItem.variant) : null}
            aiCodes={pickOrig ? [...(pickOrig.ai ? [codeOf(pickOrig.ai.kind, pickOrig.ai.variant)] : []), ...(pickOrig.alts ?? []).map((a) => codeOf(a.kind, a.variant))] : []}
            aiReasons={pickOrig ? Object.fromEntries([...(pickOrig.ai ? [[codeOf(pickOrig.ai.kind, pickOrig.ai.variant), "처음 구성안에서 고른 도식"]] : []), ...(pickOrig.alts ?? []).filter((a) => a.why).map((a) => [codeOf(a.kind, a.variant), a.why])]) : {}}
            fit={(ed.view ?? outline.view).fit}
            context={ed.picker && pickItem ? `${ed.picker.pos + 1}번 「${pickItem.label || rowOf(outline.names.table, pickItem.kind, pickItem.variant)?.name || "블록"}」` : undefined}
            onPick={ed.pick}
            onClose={() => ed.setPicker(null)}
          />
          <FrameworkGallery
            open={ed.gallery}
            uid={props.uid}
            current={outline.outline.story || null}
            aiStory={outline.outline.story || null}
            alternative={outline.outline.alternative || null}
            avail={(ed.view ?? outline.view).avail}
            busy={Boolean(ed.busy)}
            confirmLabel={`이 짜임으로 구성안 다시 만들기(${rangeText(draftExpect("story", props.mg))})`}
            request={{ initial: ed.memo }}
            alts={props.canWrite}
            showCost={props.admin}
            onPick={(frame, request) => ed.regenerate(frame, request)}
            onAlts={(cands, request) => {
              ed.setGallery(false);
              openAlts(cands, request, { sources: outline.outline.sources, confirm: ed.regenWarning });
            }}
            onClose={() => ed.setGallery(false)}
          />
          {/* 경영관리 절별 「짜임 고르기」(2026-10-12): 그 절만 이야기 틀·구성 패턴·2025 예시 절·요청 글로 다시 짜거나 여러 안 */}
          {outline.outline.mg && (
            <FrameworkGallery
              open={Boolean(ed.partGallery)}
              uid={props.uid}
              mg
              context={(() => {
                const meta = outline.outline.mg.parts.find((x) => x.key === ed.partGallery);
                return meta ? partName(meta, ed.parts.find((x) => x.key === meta.key)?.title ?? meta.title) : undefined;
              })()}
              current={outline.outline.mg.parts.find((x) => x.key === ed.partGallery)?.story || null}
              busy={Boolean(ed.busy)}
              confirmLabel={`이 짜임으로 절 다시 짜기(${rangeText(draftExpect("story", true))})`}
              request={{ initial: "" }}
              alts={props.canWrite}
              showCost={props.admin}
              onPick={(frame, request) => ed.partGallery && ed.regeneratePart(ed.partGallery, frame, request)}
              onAlts={(cands, request) => {
                const key = ed.partGallery;
                if (!key) return;
                ed.setPartGallery(null);
                openAlts(cands, request, { sources: outline.outline.sources, part: key, confirm: ed.partWarning(key) });
              }}
              onClose={() => ed.setPartGallery(null)}
            />
          )}
        </>
      )}
      <OutlineAlts uid={props.uid} req={alts} onClose={() => setAlts(null)} onAdopted={() => setOther(null)} />
      <FinalDialogs uid={props.uid} act={finalAct} onClose={() => setFinalAct(null)} />
    </main>
  );
}

/** 비교용 글: 빈칸·강조 표시·자리표시 괄호를 걷음 */
const norm = (s: string) => s.replace(/\*\*|\^\{|【확인:|】|\s+/g, "").replace(/[{}]/g, "");
/** 근거 약한 문장 찾기: 같은 글이거나 앞 24자가 같으면 */
const sameSentence = (a: string, b: string) => a === b || (a.length >= 8 && b.length >= 8 && a.slice(0, 24) === b.slice(0, 24));

function SibLink({ sib, dir, unit = false }: { sib: Sib; dir: "prev" | "next"; unit?: boolean }) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  const cls = "flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border px-1.5 text-xs whitespace-nowrap no-underline max-md:w-7 max-md:px-0";
  const word = unit ? (dir === "prev" ? UNIT_WORDS.prev : UNIT_WORDS.next) : dir === "prev" ? "앞 과제" : "다음 과제";
  if (!sib)
    return (
      <span aria-hidden className={`${cls} border-line text-muted opacity-40`}>
        <Icon size={15} />
        <span className="max-md:hidden">{word}</span>
      </span>
    );
  const name = unit ? unitSibName(dir, sib.taskNo, sib.title) : `${dir === "prev" ? "앞" : "다음"} 과제 ${sib.taskNo} ${sib.title}`;
  return (
    <Link href={sib.href} aria-label={name} title={name} className={`${cls} border-field-line text-ink hover:border-navy`}>
      <Icon size={15} aria-hidden />
      <span className="max-md:hidden">{word}</span>
    </Link>
  );
}

/**
 * 머리의 더보기(… 단추): 바깥 누르기·Esc로 닫히고, 위·아래 화살표로 항목을 옮김. unit = 지표 초안(설명은 지표 메뉴 항목 이름만).
 * 화면 동작 항목(act)은 onAct로 넘기고, AI 작업이 도는 동안(actBlocked)은 막음
 */
function MoreMenu({ items, unit = false, onAct, actBlocked = false }: { items: MenuItem[]; unit?: boolean; onAct?: (act: MenuAct) => void; actBlocked?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  // 화면 그대로 한글 내려받기 — 메뉴가 닫혀도 진행·확인 창이 남도록 늘 그려지는 이 부품이 가짐
  const hwpx = useDomHwpx();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    // capture 단계: 근거 자료 패널의 Esc보다 먼저 받아 메뉴만 닫음
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onEsc, true);
    // 열면 첫 항목에 초점(키보드로 바로 고를 수 있게)
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onEsc, true);
    };
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    const go = (j: number) => {
      e.preventDefault();
      list[(j + list.length) % list.length]?.focus();
    };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (e.key === "Tab") setOpen(false);
  };
  const itemCls = "px-3 py-2 text-ink no-underline hover:bg-row-hover focus:bg-row-hover focus:outline-none";

  return (
    <div ref={box} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label="더보기"
        title={unit ? unitMenuTitle(items.map((it) => it.label)) : "더보기 — 카드 보기·보고서에서 보기·HWPX 내려받기"}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`${T.iconLabelBtn} ${open ? "border-navy text-navy" : "border-field-line text-ink hover:border-navy"}`}
      >
        <Ellipsis size={16} aria-hidden />
        <span className={T.deskOnly}>더보기</span>
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={unit ? UNIT_WORDS.menuAria : "과제별 초안 더보기"} onKeyDown={onMenuKey} className="absolute top-9 right-0 z-menu flex w-64 flex-col rounded-md border border-line-strong bg-paper py-1 text-ui shadow-menu">
          {items.map((it) => {
            const body = (
              <>
                {it.label}
                {it.hint && <span className="block text-xs text-muted">{it.hint}</span>}
                {it.blocked && <span className="block text-xs text-warn">{it.blocked}</span>}
              </>
            );
            if (it.act) {
              const act = it.act;
              return (
                <button
                  key={it.label}
                  type="button"
                  role="menuitem"
                  // 이력(읽기)은 AI 작업 중에도 열림
                  disabled={Boolean(it.blocked) || (actBlocked && act !== "final-history") || !onAct}
                  title={actBlocked && act !== "final-history" ? "AI 작업이 도는 중입니다 — 끝난 뒤 누를 수 있습니다" : undefined}
                  onClick={() => {
                    setOpen(false);
                    onAct?.(act);
                  }}
                  className={`${itemCls} text-left ${T.off}`}
                >
                  {body}
                </button>
              );
            }
            if (it.dom) {
              const dom = it.dom;
              return (
                <button
                  key={it.label}
                  type="button"
                  role="menuitem"
                  disabled={hwpx.busy}
                  onClick={() => {
                    setOpen(false);
                    if (it.slot) hwpx.startTarget(finalCopyTarget(dom));
                    else hwpx.start(dom);
                  }}
                  className={`${itemCls} text-left ${T.off}`}
                >
                  {body}
                </button>
              );
            }
            return it.download ? (
              <a key={it.label} role="menuitem" href={it.href} download onClick={() => setOpen(false)} className={itemCls}>
                {body}
              </a>
            ) : (
              <Link key={it.label} role="menuitem" href={it.href} onClick={() => setOpen(false)} className={itemCls}>
                {body}
              </Link>
            );
          })}
        </div>
      )}
      {hwpx.ui}
    </div>
  );
}
