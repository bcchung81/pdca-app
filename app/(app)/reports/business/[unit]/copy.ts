import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { currentPeriod } from "../../../../../lib/cards/view.ts";
import { type BusinessCopy, businessCopy } from "../../../../../lib/reports/business-copy.ts";
import { type UnitCopyQuery, unitCopyQuery } from "../../../../../lib/reports/business-copy-marks.ts";
import { loadUnitLayout } from "../../../../../lib/reports/unit-layout-queries.ts";
import { loadUnitParts } from "./parts/actions";

// 사업 조판 「HWPX 내려받기(화면 그대로)」 사본 재료 읽기(2026-12-01) — 사본 라우트(html)·변환 라우트(hwpx)가 같이 씀. 화면(page.tsx)과 같은 순서·같은 함수:
// 평가단위 → (경영관리) 카드 밖 부분 loadUnitParts(못 읽으면 본문만 — 화면과 같음) → loadUnitLayout → businessCopy. 읽기는 로그인 사용자 권한(RLS), 역할 확인은 부르는 쪽.
// opts.sign: 최종본 그림 서명 주소(사본 라우트 — 변환 라우트는 판만 맞추면 되어 서명하지 않음, 판은 서명과 무관). finalFolders = 조판에 든 최종본 그림 폴더(변환 라우트의 그림 허용 목록)

export type BusinessCopyLoad =
  | { ok: false; status: 404; message: string }
  | { ok: true; unit: { id: string; name: string; cardGroup: string | null }; mg: boolean; year: number; query: UnitCopyQuery; copy: BusinessCopy; finalFolders: string[] };

export async function loadBusinessCopy(supabase: SupabaseClient, unit: string, params: URLSearchParams, opts: { sign?: boolean } = {}): Promise<BusinessCopyLoad> {
  const { data: u } = await supabase.from("eval_units").select("id, name, card_group, track").eq("id", unit).not("card_group", "is", null).maybeSingle();
  if (!u) return { ok: false, status: 404, message: "평가단위를 찾을 수 없습니다." };
  const mg = u.track === "경영관리";
  const year = Number(currentPeriod().slice(0, 4));
  const query = unitCopyQuery(mg, (k) => params.get(k));
  const partsR = mg ? await loadUnitParts(unit) : null;
  const view = partsR?.ok ? partsR.view : null;
  const { layout, loaded } = await loadUnitLayout(supabase, unit, year, { mg, view, map: query.map, start: query.start, ...(opts.sign ? { sign: true } : {}) });
  const copy = businessCopy({ layout, view, remarks: loaded?.remarks ?? {}, mg });
  const finalFolders = layout.items.flatMap((it) => (it.final ? [it.final.folder] : []));
  return { ok: true, unit: { id: String(u.id), name: String(u.name), cardGroup: u.card_group ?? null }, mg, year, query, copy, finalFolders };
}

/** 내려받는 파일 이름 재료: 경영관리 「지표N」, 주요사업 「주요사업N」(평가단위 id는 식별자라 파일 이름에 쓰지 않음) + 「<이름> <연도>년도 경영실적보고서」 */
export function unitHwpxName(unit: { id: string; name: string }, mg: boolean, year: number): { no: string; title: string } {
  const no = mg ? `지표${unit.id.replace(/^MG-/, "")}` : `주요사업${unit.id.replace(/^BZ-/, "")}`;
  return { no, title: `${unit.name} ${year}년도 경영실적보고서` };
}
