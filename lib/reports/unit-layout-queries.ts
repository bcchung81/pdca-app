import "server-only";

// 사업 조판(화면)과 한글 내려받기(화면 그대로 — html 사본·hwpx 변환 route)가 같이 쓰는 읽기 — 로그인 사용자 권한(RLS). 조판 과제 읽기(목차 + 과제별 초안)와
// 경영관리 지표의 카드 밖 부분 끼움(R5d): 쪽 기준·카드 밖 장 높이·조판·비고 쪽을 한 곳에서 만들어 두 곳의 쪽·글이 어긋나지 않게 함.
// 초안 모양 검사(2026-11-17 3차): 앱 밖에서 깨뜨린 초안은 초안 없음처럼 조판하고(그리기가 던지지 않게) recountFail에 까닭. 화면만 opts.recount로
// 없는 숫자를 다시 셈(저장값 대신 — 붉은 점선, draft-recount-queries.ts recountLayoutItems, 동시 4장) — 한글 내려받기 사본은 점선을 안 써 다시 세지 않음
// 경평 초안 최종본(2026-12-14): 목차 과제의 활성 최종본(card_report_finals — withdrawn_at null, 그 해)을 한 번에 읽어 item.final(최종본 과제는 다시 세지 않음 — 시스템 점검 제외),
// 그림 서명 주소는 opts.sign일 때만(화면·사본 — createSignedUrls 한 번, 변환 라우트는 판만 맞추면 되어 서명하지 않음). 표를 못 읽으면(마이그레이션 전 등) 최종본 없음과 같음
import type { SupabaseClient } from "@supabase/supabase-js";
import { type BusinessItem, type BusinessLayout, layoutBusiness } from "./business-layout.ts";
import { readDraftSpec } from "./draft-recount.ts";
import { recountLayoutItems } from "./draft-recount-queries.ts";
import { readSlot } from "./final-slot.ts";
import type { FinalLayout } from "./final/read.ts";
import { pendingConfirms } from "./final/text.ts";
import { buildMgOutline, mgCardPages } from "./mg-page-plan.ts";
import { reportUnitSources } from "./mg-items.ts";
import { loadMgPageRefs } from "./mg-queries.ts";
import type { MgPageRef } from "./mg-page-plan.ts";
import { MG_FRONT_PAGE_2025, findingRemarks, unitPartsOutside } from "./unit-parts-layout.ts";
import type { UnitPartsMg } from "./unit-parts-mg.ts";
import type { LooseJson } from "../loose-json.ts";
import { FINAL_BUCKET } from "../storage/orphans.ts";

const first = <X,>(v: X | X[] | null): X | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/** report_outline select 한 행(card 조인은 객체로도 배열로도 옴) */
interface LayoutOutlineDbRow {
  card_id: string;
  section: string;
  subsection: string | null;
  sort: number | string;
  pages: number | string;
  included: boolean | null;
  card: LayoutCardJoin | LayoutCardJoin[] | null;
}
interface LayoutCardJoin {
  id: string;
  uid: string;
  task_no: string;
  title: string;
  data_rev: number | null;
  status: string;
}
/** card_report_drafts select 한 행 */
interface LayoutDraftDbRow {
  card_id: string;
  spec: unknown;
  unknown_numbers: string[] | null;
  source_rev: number | null;
}

/** card_report_finals select 한 행(활성 판) */
interface LayoutFinalDbRow {
  id: number | string;
  card_id: string;
  storage_path: string;
  layout: FinalLayout;
  height_mm: number | string;
  slot: unknown;
  text: string | null;
}

/** 그림 서명 주소 유효 시간(초) — 카드 원본 그림(lib/cards/queries.ts signedImageUrls)과 같은 1시간 */
const FINAL_SIGN_SEC = 3600;

/** 조판 과제 + 없는 숫자를 확인하지 못한 까닭(초안 모양이 깨졌거나 다시 세지 못함 — 있으면 화면이 「없는 숫자 확인 불가」 알림) */
export type LayoutItem = BusinessItem & { recountFail?: string };

/**
 * 조판할 과제(목차 report_outline 행 + 그 연도 과제별 초안 — 구성안만 있는 행은 초안이 아님). 목차 순서(sort).
 * opts.recount: 없는 숫자를 저장값 대신 다시 센 값으로(사업 조판 화면 — 붉은 점선). 실패한 장은 저장값 + recountFail. 최종본 과제는 다시 세지 않음.
 * opts.sign: 최종본 그림 서명 주소(item.final.imageUrls)
 */
export async function loadBusinessItems(supabase: SupabaseClient, unit: string, year: number, opts: { recount?: boolean; sign?: boolean } = {}): Promise<LayoutItem[]> {
  const [{ data: rows }, { data: drafts }, { data: finals }] = await Promise.all([
    supabase
      .from("report_outline")
      .select("card_id, section, subsection, sort, pages, included, card:cards!inner(id, uid, task_no, title, data_rev, status)")
      .eq("year", year)
      .eq("eval_unit_id", unit)
      .eq("card.status", "active")
      .order("sort"),
    // 목차 행(그 지표 — 옮겨 온 카드 포함)의 초안만 쓰므로 옮겨 오는 카드의 원래 지표까지 읽음(mg-items.ts reportUnitSources)
    supabase.from("card_report_drafts").select("card_id, spec, unknown_numbers, source_rev, card:cards!inner(eval_unit_id)").eq("year", year).in("card.eval_unit_id", reportUnitSources(unit)).not("spec", "is", null),
    // 활성 최종본(초안과 같은 범위 — 목차 행에 붙는 것만 씀)
    supabase
      .from("card_report_finals")
      .select("id, card_id, storage_path, layout, height_mm, slot, text, card:cards!inner(eval_unit_id)")
      .eq("year", year)
      .is("withdrawn_at", null)
      .in("card.eval_unit_id", reportUnitSources(unit)),
  ]);
  const draftOf = new Map(((drafts ?? []) as LayoutDraftDbRow[]).map((d) => [d.card_id, d]));
  const finalOf = new Map(((finals ?? []) as LayoutFinalDbRow[]).map((f) => [f.card_id, f]));
  const items = ((rows ?? []) as LayoutOutlineDbRow[]).map((r): LayoutItem => {
    const c = first(r.card);
    const d = draftOf.get(r.card_id);
    const { spec, issue } = readDraftSpec(d?.spec);
    const f = finalOf.get(r.card_id);
    return {
      cardId: r.card_id,
      uid: c?.uid ?? "",
      taskNo: c?.task_no ?? r.card_id,
      title: c?.title ?? "",
      section: r.section,
      subsection: r.subsection,
      sort: Number(r.sort),
      pages: Number(r.pages),
      included: Boolean(r.included),
      spec,
      unknownNumbers: d?.unknown_numbers ?? [],
      sourceRev: d?.source_rev ?? null,
      dataRev: c?.data_rev ?? null,
      ...(f
        ? {
            final: {
              id: Number(f.id),
              folder: f.storage_path.replace(/\.[^./]*$/, ""),
              layout: f.layout,
              heightMm: Number(f.height_mm),
              slot: readSlot(f.slot),
              pending: pendingConfirms(f.text ?? ""),
            },
          }
        : issue
          ? { recountFail: issue }
          : {}),
    };
  });
  if (opts.sign) await signFinalImages(supabase, items);
  if (!opts.recount) return items;
  // 목차에서 뺀 과제는 조판하지 않으므로(business-layout.ts) 다시 세지 않음 — 최종본 과제도(종이에 초안이 아니라 최종본을 그림)
  const views = await recountLayoutItems(supabase, unit, year, items.filter((it) => it.included && !it.final));
  return items.map((it) => {
    const v = views.get(it.cardId);
    return v ? { ...it, unknownNumbers: v.unknown, ...(v.failed ? { recountFail: v.failed } : {}) } : it;
  });
}

/** 조판에 넣는 최종본 그림을 한 번에 서명해 item.final.imageUrls에 둠(키 = layout.bins[].key, 경로 = 폴더/키). 실패하면 주소 없음(그림 자리만) */
async function signFinalImages(supabase: SupabaseClient, items: LayoutItem[]): Promise<void> {
  const want = items.flatMap((it) => (it.included && it.final ? it.final.layout.bins.flatMap((b) => (b.key ? [{ f: it.final!, key: b.key }] : [])) : []));
  if (!want.length) return;
  const { data } = await supabase.storage.from(FINAL_BUCKET).createSignedUrls(
    want.map((w) => `${w.f.folder}/${w.key}`),
    FINAL_SIGN_SEC,
  );
  want.forEach((w, i) => {
    const url = data?.[i]?.signedUrl;
    if (url) w.f.imageUrls = { ...w.f.imageUrls, [w.key]: url };
  });
}

export interface MgUnitLayout {
  items: LayoutItem[];
  layout: BusinessLayout;
  /** 쪽 기준(작성분량 적용). 2025 보고서 조각이 없는 지표는 undefined */
  ref: MgPageRef | undefined;
  /** 본문 예산 중 카드가 맡은 쪽(0이면 모름) */
  budget: number;
  /** 지적 행 id → 비고(「p.N」) — 지적 부분이 없으면 빈 객체 */
  remarks: Record<string, string>;
  /** 비고 시작 쪽(책 인쇄 쪽 — 쿼리 값 또는 2025 기본) */
  start: number | null;
  /** 시작 쪽이 2025 기본값인가(쿼리로 바꾸지 않음) */
  startIsDefault: boolean;
}

/**
 * 경영관리 지표 조판: 과제 + 카드 밖 부분(view — 저장된 부분 또는 재료로 만든 초안, loadUnitParts가 줌)을 끼움.
 * 카드 밖 부분은 앞(지적사항 조치실적 + 전년 대비)·뒤(성과분석 및 환류)에 끼워 쪽 번호가 앞 쪽 수만큼 밀리고, 비고 「p.N」은 조판 결과의 절 쪽으로 셈(조판 → 비고 → 한 번에 끝: 비고는 높이에 안 들어감)
 */
export async function loadMgUnitLayout(supabase: SupabaseClient, unit: string, year: number, view: UnitPartsMg | null, startQuery?: number | null, opts: { recount?: boolean; sign?: boolean } = {}): Promise<MgUnitLayout> {
  const [items, refs] = await Promise.all([loadBusinessItems(supabase, unit, year, opts), loadMgPageRefs(supabase)]);
  const ref = refs.get(unit);
  const plan = ref ? buildMgOutline(unit, ref, items.map((it) => ({ id: it.cardId, taskNo: it.taskNo }))) : null;
  const budget = ref && plan ? mgCardPages(ref, plan.orphan, plan.open) : 0;
  const outside = view
    ? unitPartsOutside(view, {
        ...(ref ? { pages2025: Math.max(0, ref.content - (ref.direction ?? 0)) } : {}),
        ...(ref?.volume !== undefined ? { wholeTarget: Math.max(0, ref.volume - (ref.direction ?? 0)) } : {}),
      })
    : undefined;
  const layout = layoutBusiness(items, { mg: { budget, ...(outside ? { outside } : {}) } });
  const startIsDefault = !(startQuery && startQuery > 0);
  const start = startQuery && startQuery > 0 ? startQuery : (MG_FRONT_PAGE_2025[unit] ?? null);
  let remarks: Record<string, string> = {};
  if (view?.findings?.rows.length && start) {
    const { data: cards } = await supabase.from("cards").select("id, data").in("eval_unit_id", reportUnitSources(unit)).eq("status", "active");
    remarks = findingRemarks(view.findings, {
      start,
      layout,
      cards: Object.fromEntries(((cards ?? []) as Array<{ id: string; data: LooseJson }>).map((c) => [String(c.id), c.data])),
      specs: Object.fromEntries(items.map((it) => [it.cardId, it.spec])),
    });
  }
  return { items, layout, ref, budget, remarks, start, startIsDefault };
}

/**
 * 사업 조판 화면·HWPX 사본·변환 라우트 공용 조판(같은 재료·같은 조판이어야 사본 판이 화면 판과 맞음 — business-copy.ts):
 * 경영관리면 카드 밖 부분을 끼운 지표 조판(start = 비고 시작 쪽), 주요사업이면 과제 조판(map = 대상사업 머리 지도). sign = 최종본 그림 서명 주소(화면·사본)
 */
export async function loadUnitLayout(
  supabase: SupabaseClient,
  unit: string,
  year: number,
  o: { mg: boolean; view: UnitPartsMg | null; map: boolean; start: number | null; recount?: boolean; sign?: boolean },
): Promise<{ items: LayoutItem[]; layout: BusinessLayout; loaded: MgUnitLayout | null }> {
  const opts = { ...(o.recount ? { recount: true } : {}), ...(o.sign ? { sign: true } : {}) };
  const loaded = o.mg ? await loadMgUnitLayout(supabase, unit, year, o.view, o.start, opts) : null;
  const items = loaded?.items ?? (await loadBusinessItems(supabase, unit, year, opts));
  const layout = loaded?.layout ?? layoutBusiness(items, o.map ? { map: true } : {});
  return { items, layout, loaded };
}
