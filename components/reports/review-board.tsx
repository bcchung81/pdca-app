"use client";

import { MessageSquare } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { COMMENT_BODY_MAX } from "../../lib/reports/input-limits.ts";
import { addComment, setCommentStatus } from "../../app/(app)/reports/actions";
import { fmtDateTime } from "../../lib/format.ts";
import { COMMENT_KINDS } from "../../lib/reports/model.ts";
import { DRAFT_STATE_LABEL, type DraftState } from "../../lib/reports/submission.ts";
import { FIT_RANGE_TEXT, fitVerdict } from "../../lib/reports/fit.ts";
import { T, Tag, type Tone } from "../ui/kit";
import { FinalTag } from "./final-tag";
import { FIT_TAG } from "../ui/status-tone.ts";
import { NarrowSheet, SheetButton } from "../workspace/narrow-sheet";
import { NARROW_QUERY, PHONE_QUERY, mediaMatches, useMedia } from "../workspace/use-narrow.ts";

/** 휴대폰 폭 머리의 「코멘트」 단추 → 이 화면의 ReviewBoard가 코멘트 시트를 엶(머리는 서버 화면이라 창 이벤트로 잇는다) */
const OPEN_COMMENTS_EVENT = "pdca-review-open-comments";

/** 휴대폰 폭(md 미만) 검토 머리 오른쪽의 「코멘트 N」(N = 미해결) — 떠 있는 코멘트 단추 대신. 휴대폰 폭에서만 그림(데스크톱 DOM 그대로) */
export function PhoneCommentsButton({ open }: { open: number }) {
  const phone = useMedia(PHONE_QUERY);
  if (!phone) return null;
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_COMMENTS_EVENT))}
      aria-label="코멘트 열기"
      title={open ? `코멘트 — 미해결 ${open}건` : "코멘트"}
      className="flex h-9 shrink-0 items-center gap-1 rounded-md border border-field-line bg-paper px-2 text-xs font-semibold whitespace-nowrap text-ink hover:border-navy"
    >
      <MessageSquare size={14} aria-hidden />
      코멘트
      {open > 0 && <span className="rounded-full bg-navy px-1.5 font-mono leading-[18px] text-white">{open > 99 ? "99+" : open}</span>}
    </button>
  );
}

/** 과제 칸 머리의 동작 버튼(카드 보기·과제별 초안 열기·코멘트) — 글자 링크 대신 같은 모양의 작은 버튼 */
const HEAD_BTN = "flex h-7 shrink-0 items-center rounded-md border border-field-line bg-paper px-2.5 text-xs font-semibold whitespace-nowrap text-ink no-underline hover:border-navy";

const primary = T.btnPrimary;

const STATE_TONE: Record<DraftState, Tone> = { none: "muted", outline: "warn", draft: "navy", stale: "warnSolid" };

export interface ReviewCard {
  id: string;
  uid: string;
  taskNo: string;
  title: string;
  included: boolean;
  state: DraftState;
  fitPct: number | null;
  needs: number;
  figures: number;
  unknown: number;
  /** 경영관리: 참고한 주요사업 초안이 바뀐 과제번호(「3-나」 — 없으면 비움, 주요사업은 늘 비어 줄이 그대로) */
  bizStale?: string[];
  /** 활성 최종본이 있는 과제(2026-12-14 — 「최종본」 칩만, 초안 상태는 그대로) */
  final?: boolean;
  /** blockMarks를 켠 sectionHtml — data-block마다 클릭해 그 블록에 코멘트를 답니다 */
  html: string | null;
  /**
   * 없는 숫자를 다시 세지 못함(lib/reports/draft-recount.ts — 2026-11-17 3차, 서버가 글을 만들어 넘김: 이 부품은 클라이언트라 그 모듈을 읽지 않음).
   * label = 표지 글(「없는 숫자 확인 불가」), reason = 까닭, warning = 표지 title(막힘 경고 전문). html이 없으면 「그릴 수 없음」 칸
   */
  recountFail?: { label: string; reason: string; warning: string };
  cardHref: string;
  draftHref: string;
}

export interface ReviewCommentItem {
  id: number;
  anchor: string;
  kind: string;
  body: string;
  status: "open" | "resolved";
  author: string;
  authorId: string;
  createdAt: string;
}

const ANCHOR_RE = /^card:([^#]+)(?:#b(\d+))?$/;

/** 코멘트 앵커(card:<uid> · card:<uid>#b<n> · 옛 원고 블록 id) → 읽기 쉬운 이름 */
function anchorLabel(anchor: string, cards: ReviewCard[], legacy: Array<{ id: string; label: string }>): string {
  if (anchor === "all") return "보고서 전체";
  const m = ANCHOR_RE.exec(anchor);
  if (m) {
    const c = cards.find((x) => x.uid === m[1]);
    const taskNo = c?.taskNo ?? m[1];
    return m[2] !== undefined ? `${taskNo} · ${Number(m[2]) + 1}번 블록` : `${taskNo} 전체`;
  }
  return legacy.find((b) => b.id === anchor)?.label ?? anchor;
}

function elementFor(anchor: string): HTMLElement | null {
  const m = ANCHOR_RE.exec(anchor);
  if (!m) return anchor === "all" ? null : document.getElementById(anchor);
  const root = document.getElementById(`rv-card-${m[1]}`);
  if (!root) return null;
  return m[2] !== undefined ? (root.querySelector<HTMLElement>(`[data-block="${m[2]}"]`) ?? root) : root;
}

function flashTo(anchor: string) {
  const el = elementFor(anchor);
  if (!el) return;
  el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  el.classList.remove("kc-flash");
  void el.offsetWidth;
  el.classList.add("kc-flash");
  setTimeout(() => el.classList.remove("kc-flash"), 2600);
}

/**
 * 좁은 폭(64rem 미만)에서만 종이(182mm)를 상자 폭에 맞춰 CSS zoom으로 줄임(읽기용 — 1배를 넘겨 키우지 않음).
 * 넓은 폭이면 zoom을 걸지 않아 예전 그대로(좁으면 가로 스크롤). 안쪽 상자는 좁은 폭에서만 w-max라 그 폭 ÷ 지금 배율 = 1배 폭
 */
function useShrinkToFit(on: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const doc = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    const b = box.current;
    const d = doc.current;
    if (!on || !b || !d) {
      setZoom(1);
      return;
    }
    const measure = () => {
      const cur = Number(d.style.zoom) || 1;
      const natural = d.getBoundingClientRect().width / cur;
      if (!natural || !b.clientWidth) return;
      const next = Math.min(1, Math.floor((b.clientWidth / natural) * 100) / 100);
      setZoom((prev) => (Math.abs(prev - next) < 0.005 ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(d);
    return () => ro.disconnect();
  }, [on]);
  return { box, doc, zoom: on && zoom < 1 ? zoom : undefined };
}

/** 미리보기 문서(sectionHtml) — 코멘트를 달 수 있으면 블록을 눌러 그 블록을 코멘트 대상으로 고릅니다. 좁은 폭에서는 종이를 화면 폭에 맞춰 줄임 */
function CardDoc({ uid, html, live, narrow, onPick }: { uid: string; html: string; live: boolean; narrow: boolean; onPick: (anchor: string, label: string) => void }) {
  const { box, doc, zoom } = useShrinkToFit(narrow);
  return (
    <div
      ref={box}
      id={`rv-card-${uid}`}
      className={`rv-doc min-w-0 overflow-x-auto ${live ? "rv-doc--live" : ""}`}
      onClick={
        live
          ? (e) => {
              const el = (e.target as HTMLElement).closest<HTMLElement>("[data-block]");
              if (!el) return;
              const n = Number(el.dataset.block);
              onPick(`card:${uid}#b${n}`, `${n + 1}번 블록`);
            }
          : undefined
      }
    >
      <div ref={doc} className="max-lg:w-max" style={zoom === undefined ? undefined : { zoom }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

/**
 * 경평 초안 검토 화면 본문: 과제별 초안을 목차 순서로 나열하고, 과제 머리의 「코멘트」나 미리보기의 블록을 눌러 코멘트를 답니다.
 * canComment(성과관리팀)만 새 코멘트를 답니다 — 부서는 읽고 「해결」 표시만.
 */
export function ReviewBoard({
  reportId,
  cards,
  comments,
  canComment,
  canResolve,
  meId,
  legacyBlocks,
}: {
  reportId: number;
  cards: ReviewCard[];
  comments: ReviewCommentItem[];
  canComment: boolean;
  canResolve: boolean;
  /** 지금 사용자(제 코멘트는 해결 표시 가능) — 부서 화면 보기(읽기 전용)면 null */
  meId: string | null;
  legacyBlocks: Array<{ id: string; label: string }>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [target, setTarget] = useState<{ anchor: string; label: string } | null>(null);
  const [kind, setKind] = useState<string>("수정");
  const [body, setBody] = useState("");
  const [show, setShow] = useState<"all" | "open" | "resolved">("all");
  // 좁은 폭(64rem 미만): 코멘트 패널은 아래 시트(처음엔 닫힘 — 떠 있는 「코멘트」 단추로 엶), 종이는 화면 폭에 맞춰 줄임
  const narrow = useMedia(NARROW_QUERY);
  // 휴대폰 폭: 떠 있는 단추 대신 머리의 「코멘트」(PhoneCommentsButton)가 시트를 엶
  const phone = useMedia(PHONE_QUERY);
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    const on = () => setSheet(true);
    window.addEventListener(OPEN_COMMENTS_EVENT, on);
    return () => window.removeEventListener(OPEN_COMMENTS_EVENT, on);
  }, []);

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, okText?: string) =>
    start(async () => {
      const res = await fn();
      setMsg(res.ok ? (okText || res.message ? { ok: true, text: res.message ?? okText! } : null) : { ok: false, text: res.message ?? "처리하지 못했습니다." });
      if (res.ok) router.refresh();
    });

  // 코멘트 대상 고르기 — 좁은 폭에서는 쓰는 칸이 시트에 있으므로 시트를 엶(넓은 폭에서는 sheet 값이 화면에 영향 없음)
  const pick = (anchor: string, label: string) => {
    setTarget({ anchor, label });
    setSheet(true);
  };
  const countsOf = (uid: string) => {
    const mine = comments.filter((c) => c.anchor === `card:${uid}` || c.anchor.startsWith(`card:${uid}#`));
    return { total: mine.length, open: mine.filter((c) => c.status === "open").length };
  };
  const shown = comments.filter((c) => show === "all" || c.status === show);

  return (
    <div className="flex min-h-0 grow">
      <style>{`
        .rv-doc [data-block]{border-radius:2px}
        .rv-doc--live [data-block]{cursor:pointer}
        .rv-doc--live [data-block]:hover{outline:1.5px dashed rgba(27,23,96,.4);outline-offset:2px}
      `}</style>
      <main className="min-w-0 grow overflow-auto bg-desk px-8 py-6 max-md:px-2 max-md:py-3">
        <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4">
          {cards.length === 0 && <p className="rounded-md border border-dashed border-field-line bg-paper px-4 py-3 text-ui text-muted-2">목차에 든 과제가 없습니다.</p>}
          {cards.map((c) => {
            const cnt = countsOf(c.uid);
            return (
              <section key={c.id} className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-paper p-4 max-md:p-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="shrink-0 font-mono text-sm text-navy">{c.taskNo}</span>
                  <h3 className="min-w-0 flex-1 truncate text-base max-md:min-w-[10rem] font-bold text-ink" title={c.title}>
                    {c.title}
                  </h3>
                  {!c.included && <Tag tone="muted">목차 제외</Tag>}
                  <Tag tone={STATE_TONE[c.state]}>{DRAFT_STATE_LABEL[c.state]}</Tag>
                  {c.final && <FinalTag />}
                  {c.fitPct !== null && (
                    <FitTag pct={c.fitPct} />
                  )}
                  {c.needs + c.figures > 0 && <Tag tone="warn">채울 자료 {c.needs + c.figures}</Tag>}
                  {c.recountFail && (
                    <Tag tone="warnSolid" title={c.recountFail.warning}>
                      {c.recountFail.label}
                    </Tag>
                  )}
                  {c.unknown > 0 && <Tag tone="warnSolid">근거에 없는 숫자 {c.unknown}</Tag>}
                  {c.bizStale && c.bizStale.length > 0 && (
                    <Tag tone="warnSolid" title={`참고한 주요사업 초안이 그 뒤 바뀜: ${c.bizStale.join("·")} — 제출을 막지는 않습니다`}>
                      주요사업 초안 바뀜 {c.bizStale.length}
                    </Tag>
                  )}
                  {cnt.total > 0 && (
                    <Tag tone={cnt.open ? "warnSolid" : "muted"} title={`코멘트 ${cnt.total}건 · 미해결 ${cnt.open}건`}>
                      코멘트 {cnt.total}
                    </Tag>
                  )}
                  <Link prefetch={false} href={c.cardHref} className={HEAD_BTN}>
                    카드 보기
                  </Link>
                  <Link prefetch={false} href={c.draftHref} className={HEAD_BTN}>
                    과제별 초안 열기
                  </Link>
                  {canComment && (
                    <button type="button" onClick={() => pick(`card:${c.uid}`, `${c.taskNo} 전체`)} className={HEAD_BTN}>
                      코멘트
                    </button>
                  )}
                </div>
                {c.html ? (
                  <CardDoc uid={c.uid} html={c.html} live={canComment} narrow={narrow} onPick={pick} />
                ) : c.recountFail && c.state !== "none" && c.state !== "outline" ? (
                  <div id={`rv-card-${c.uid}`} className="flex items-center gap-2 rounded-md border border-dashed border-warn/60 bg-warn-bg px-4 py-6 text-ui text-warn">
                    <span className="min-w-0">저장된 초안을 그릴 수 없습니다 — {c.recountFail.reason}</span>
                    <Link prefetch={false} href={c.draftHref} className="ml-auto shrink-0 text-xs font-semibold text-link no-underline hover:underline">
                      과제별 초안 열기
                    </Link>
                  </div>
                ) : (
                  <div id={`rv-card-${c.uid}`} className="flex items-center gap-2 rounded-md border border-dashed border-field-line bg-field px-4 py-6 text-ui text-muted-2">
                    초안 없음
                    <Link prefetch={false} href={c.draftHref} className="ml-auto shrink-0 text-xs font-semibold text-link no-underline hover:underline">
                      초안 만들기
                    </Link>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </main>
      {!phone && <SheetButton open={sheet} onOpen={() => setSheet(true)} label="코멘트" icon={<MessageSquare size={16} aria-hidden />} badge={comments.filter((c) => c.status === "open").length} />}
      <NarrowSheet open={sheet} onClose={() => setSheet(false)} label={`코멘트 ${comments.length}`} closeLabel="코멘트 시트 닫기">
        <aside aria-label="코멘트" className="flex w-[380px] max-w-[42%] shrink-0 flex-col border-l border-line-strong bg-paper">
          {/* 좁은 폭에서는 시트 머리가 같은 글(코멘트 N)을 이미 보임 */}
          <h2 className="border-b border-line px-4 py-3 text-sm font-bold text-navy max-lg:hidden">코멘트 {comments.length}</h2>
          {canComment && (
            <div className="flex flex-col gap-2 border-b border-line p-4">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate rounded-md border border-field-line bg-field px-2 py-1.5 text-xs text-ink" title={target?.label ?? "보고서 전체"}>
                  대상: {target?.label ?? "보고서 전체"}
                </span>
                {target && (
                  <button type="button" onClick={() => setTarget(null)} className="shrink-0 text-xs text-link">
                    초기화
                  </button>
                )}
              </div>
              <div className="flex shrink-0 gap-1" role="radiogroup" aria-label="코멘트 종류">
                {COMMENT_KINDS.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`h-8 rounded-md border px-2 text-xs font-semibold ${kind === k ? "border-navy bg-navy text-white" : "border-field-line bg-paper text-muted-2"}`}>
                    {k}
                  </button>
                ))}
              </div>
              <textarea value={body} maxLength={COMMENT_BODY_MAX} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="코멘트 내용" aria-label="코멘트 내용" className="rounded-md border border-field-line bg-paper px-2.5 py-1.5 text-ui" />
              <div className="flex items-center gap-2">
                {msg && (
                  <span role={msg.ok ? "status" : "alert"} className={`max-w-[220px] truncate text-xs ${msg.ok ? "text-muted-2" : "text-error"}`} title={msg.text}>
                    {msg.text}
                  </span>
                )}
                <button
                  type="button"
                  disabled={pending || !body.trim()}
                  onClick={() =>
                    run(async () => {
                      const r = await addComment(reportId, target?.anchor ?? "all", kind, body);
                      if (r.ok) setBody("");
                      return r;
                    })
                  }
                  className={`${primary} ml-auto`}
                >
                  보내기
                </button>
              </div>
            </div>
          )}
          <div className="flex gap-1 border-b border-line px-4 py-2 text-xs">
            {(
              [
                ["all", `전체 ${comments.length}`],
                ["open", `미해결 ${comments.filter((c) => c.status === "open").length}`],
                ["resolved", `해결됨 ${comments.filter((c) => c.status === "resolved").length}`],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)} className={`rounded-full px-2.5 py-0.5 ${show === k ? "bg-navy text-white" : "text-muted-2 hover:bg-row-hover"}`}>
                {l}
              </button>
            ))}
          </div>
          <ol className="flex min-h-0 grow flex-col overflow-y-auto">
            {shown.length === 0 && <li className="px-4 py-8 text-center text-ui text-muted">코멘트가 없습니다.</li>}
            {shown.map((c) => (
              <li key={c.id} className={`flex flex-col gap-1.5 border-b border-row-line px-4 py-3 ${c.status === "resolved" ? "opacity-70" : ""}`}>
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      // 좁은 폭: 시트를 닫아 종이가 보이게 한 뒤 그 자리로
                      if (mediaMatches(NARROW_QUERY)) setSheet(false);
                      flashTo(c.anchor);
                    }}
                    className="min-w-0 truncate font-semibold text-navy hover:underline"
                    title="눌러 그 자리로"
                  >
                    {anchorLabel(c.anchor, cards, legacyBlocks)}
                  </button>
                  <span className="shrink-0 rounded-chip border border-field-line px-1 text-muted-2">{c.kind}</span>
                  <span className={`ml-auto shrink-0 ${c.status === "open" ? "text-warn" : "text-link"}`}>{c.status === "open" ? "미해결" : "해결됨"}</span>
                </div>
                <p className="text-ui leading-5 whitespace-pre-wrap text-ink">{c.body}</p>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span className="truncate">
                    {c.author} · {fmtDateTime(c.createdAt)}
                  </span>
                  {(canResolve || c.authorId === meId) && (
                    <button type="button" disabled={pending} onClick={() => run(() => setCommentStatus(c.id, reportId, c.status === "open" ? "resolved" : "open"))} className="ml-auto shrink-0 text-link underline">
                      {c.status === "open" ? "해결로 표시" : "다시 열기"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </NarrowSheet>
    </div>
  );
}

/** 판면 칩(판정은 lib/reports/fit.ts fitVerdict 하나 — 뜻을 먼저, %는 뒤에) */
function FitTag({ pct }: { pct: number }) {
  const v = fitVerdict(pct);
  return (
    <Tag tone={FIT_TAG[v.tone]} title={`판면 어림 ÷ 예산 — ${v.hint} · ${FIT_RANGE_TEXT}`}>
      {v.label} · {pct}%
    </Tag>
  );
}
