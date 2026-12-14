"use server";

// 경평 초안 최종본(한글 파일) 올리기·내리기·이력(2026-12-14 — 설계 docs/plan/경평초안-최종본-설계.md D4·D5·D6·D8·D9·D10, §3.3).
// 올리기는 두 단계: 서명 업로드 주소(startFinalUpload — Vercel 4.5MB 한도 회피, components/ui/file-drop.tsx) → 올린 파일을 서버가 내려받아 읽기·검사·배치·그림 저장·행 넣기(finishFinalUpload).
// 권한: 과제 쓰기 권한자(부서는 자기 부서 과제 — 최종 판정은 RLS·저장소 정책), 부서는 보고서 제출·승인 중 거절(성과관리팀은 잠금 밖 — DB 트리거 guard_card_report_final과 같음).
// 서버 액션은 공개 API처럼 사용자를 다시 확인하고 맨 앞에서 부서 화면 보기(?team=)·열람 전용을 거절(previewWriteBlocked).
// 접속 기록은 남기지 않음(기록 종류가 login·visit·download·user_manage·ai_switch뿐 — 내려받기는 라우트 [uid]/final이 download로 남김)

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireUser } from "../../../../lib/auth/dal.ts";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../../lib/auth/preview.ts";
import { currentPeriod } from "../../../../lib/cards/view.ts";
import { FINAL_MAX_BYTES, finalLayout, readFinalFile } from "../../../../lib/reports/final/read.ts";
import { finalHeightMm } from "../../../../lib/reports/final/render.ts";
import { finalText } from "../../../../lib/reports/final/text.ts";
import { FINAL_SUBMIT_LOCKED_MSG, finalExtOf, finalImageFolder, isFinalPath } from "../../../../lib/reports/final-rules.ts";
import { type FinalVersion, listFinals } from "../../../../lib/reports/final-queries.ts";
import { headMismatch, slotHeadDiff } from "../../../../lib/reports/final-slot.ts";
import { loadCardSlot } from "../../../../lib/reports/final-slot-queries.ts";
import { reportUnitOf } from "../../../../lib/reports/mg-items.ts";
import { reportLockedFor } from "../../../../lib/reports/queries.ts";
import { type ReportSectionSpec, readSection } from "../../../../lib/reports/section.ts";
import { FINAL_BUCKET } from "../../../../lib/storage/orphans.ts";
import { removeObjects } from "../../../../lib/storage/remove.ts";
import { createClient } from "../../../../lib/supabase/server.ts";
import { refresh } from "./draft-prepare.ts";

/** 추출 글 상한(DB check와 같음 — 그 위는 잘라 저장) */
const FINAL_TEXT_MAX = 200000;
const NO_SLOT_NOTICE = "사업 조판 자리 모양을 확인하지 못해 조판 머리와 다를 수 있습니다";

type Fail = { ok: false; message: string };

/** 자리 모양과 다른 머리 거절 문구(머리 줄은 30자까지) */
const headMismatchMsg = (line: string) =>
  `조판 자리 모양과 다른 파일입니다 — 이 과제는 앞 과제와 머리를 이어 쓰는 자리라 「${line.length > 30 ? `${line.slice(0, 30)}…` : line}」 머리가 없어야 합니다. 더보기 「최종본 작업용 HWPX 내려받기」로 받은 파일을 고쳐 올려 주세요.`;

/** 과제별 화면·과제 목록·사업 조판(경평 보고서 지표 — 옮긴 카드는 옮긴 지표) 다시 그림 */
function refreshFinal(uid: string, card: { eval_unit_id: string; task_no: string | null }) {
  refresh(uid);
  revalidatePath(`/reports/business/${encodeURIComponent(reportUnitOf(card))}`);
}

/** 올리기·내리기 공통 판정: 사용자·카드(RLS)·활성 과제·부서는 자기 부서 과제·부서 제출 잠금(D6) */
async function finalGate(uid: string) {
  const me = await requireUser("/reports/cards");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, task_no, team_id, status").eq("uid", String(uid ?? "")).maybeSingle();
  if (!card) return { ok: false as const, message: "카드를 찾을 수 없습니다." };
  if (card.status !== "active") return { ok: false as const, message: "보관한 과제에는 최종본을 올리거나 내리지 않습니다." };
  if (me.role === "dept_user" && card.team_id !== me.team?.id) return { ok: false as const, message: "자기 부서 과제만 최종본을 올리거나 내릴 수 있습니다." };
  const year = Number(currentPeriod().slice(0, 4));
  if (me.role === "dept_user" && (await reportLockedFor(supabase, card, year))) return { ok: false as const, message: FINAL_SUBMIT_LOCKED_MSG };
  return { ok: true as const, me, supabase, card, year };
}
type Gate = Extract<Awaited<ReturnType<typeof finalGate>>, { ok: true }>;

/** 초안(spec)이 있어야 올림(D5) — 없으면 null */
async function draftSpec(g: Gate): Promise<ReportSectionSpec | null> {
  const { data } = await g.supabase.from("card_report_drafts").select("spec").eq("card_id", g.card.id).eq("year", g.year).maybeSingle();
  return readSection(data?.spec);
}
const NO_DRAFT_MSG = "초안이 있는 과제만 최종본을 올릴 수 있습니다 — 먼저 경평 초안을 만들어 주세요.";

/** 최종본 올리기 1단계: 서명 업로드 주소(경로 {uid}/{uuid}.{ext} — 저장소 insert 권한 = 그 과제 쓰기 권한자) */
export async function startFinalUpload(uid: string, fileName: string, bytes: number): Promise<{ ok: true; path: string; token: string } | Fail> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const ext = typeof fileName === "string" ? finalExtOf(fileName) : null;
  if (!ext) return { ok: false, message: "한글 파일(.hwpx·.hwp)만 올릴 수 있습니다." };
  const size = Number(bytes);
  if (!(size > 0)) return { ok: false, message: "파일을 골라 주세요." };
  if (size > FINAL_MAX_BYTES) return { ok: false, message: `파일은 ${FINAL_MAX_BYTES / 1024 / 1024}MB 이하만 올릴 수 있습니다.` };
  const g = await finalGate(uid);
  if (!g.ok) return g;
  if (!(await draftSpec(g))) return { ok: false, message: NO_DRAFT_MSG };
  const { data, error } = await g.supabase.storage.from(FINAL_BUCKET).createSignedUploadUrl(`${uid}/${randomUUID()}.${ext}`);
  if (error || !data) return { ok: false, message: "올릴 수 없습니다(그 과제를 고칠 수 있는 사람만 올립니다)." };
  return { ok: true, path: data.path, token: data.token };
}

/**
 * 최종본 올리기 2단계: 올린 파일을 사용자 권한으로 내려받아 읽기·검사(한글 저장본·경평 양식 용지 — D8·D9) → 배치·그림(그림 폴더에 올림)·흐름 높이·추출 글·해시·조판 자리 모양 →
 * 행 넣기(DB가 이전 활성 판을 내림). 검사 거절·그림 저장 실패·행 넣기 실패면 올린 원본·그림을 지움(같은 경로가 이미 등록된 경우는 지우지 않음 — 등록된 판의 파일).
 * 자리 모양을 못 정하면(목차 밖·경영관리 앞 과제를 못 읽음·재료 오류) slot 없이 넣고 notice. 자리 모양이 빼는 머리(앞 과제와 이어 쓰는 대상사업 상자·실행과제 띠·평가내용 상자·대주제 띠)가
 * 파일 앞부분에 있으면 거절(머리 전부인 기존 「HWPX 내려받기」 파일 — final-slot.ts headMismatch)
 */
export async function finishFinalUpload(uid: string, path: string, fileName: string): Promise<{ ok: true; notice?: string } | Fail> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (typeof path !== "string" || !isFinalPath(String(uid ?? ""), path)) return { ok: false, message: "경로가 올바르지 않습니다." };
  if (typeof fileName !== "string" || !finalExtOf(fileName)) return { ok: false, message: "한글 파일(.hwpx·.hwp)만 올릴 수 있습니다." };
  const g = await finalGate(uid);
  if (!g.ok) return g;
  const spec = await draftSpec(g);
  if (!spec) return { ok: false, message: NO_DRAFT_MSG };
  const { supabase, card, year } = g;
  // 이미 등록된 경로(같은 요청을 두 번)면 손대지 않음 — 아래 실패 정리가 등록된 판의 파일을 지우지 않게
  const { data: dup } = await supabase.from("card_report_finals").select("id").eq("storage_path", path).maybeSingle();
  if (dup) return { ok: false, message: "이미 등록한 파일입니다. 화면을 새로 고쳐 주세요." };
  const { data: blob, error: dlError } = await supabase.storage.from(FINAL_BUCKET).download(path);
  if (dlError || !blob) return { ok: false, message: "올린 파일을 찾지 못했습니다. 다시 올려 주세요." };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const uploaded = [path];
  const fail = async (message: string): Promise<Fail> => {
    await removeObjects(supabase, FINAL_BUCKET, uploaded, "finishFinalUpload");
    return { ok: false, message };
  };
  const read = await readFinalFile(bytes);
  if (!read.ok) return fail(read.message);
  const text = finalText(read.doc);
  const slot = await loadCardSlot(supabase, card, year).catch((e: unknown) => {
    console.error("finishFinalUpload slot", e instanceof Error ? e.message : String(e));
    return null;
  });
  // 머리 전부인 기존 「HWPX 내려받기」 파일을 고쳐 올리면 조판에서 앞 과제와 같은 머리가 두 번 나옴 — 자리 모양이 빼는 머리가 파일 앞부분에 있으면 거절(자리 모양을 모르면 판정 안 함)
  const { omitted, first } = slotHeadDiff(spec, slot);
  const hit = headMismatch(text, omitted, first);
  if (hit.length) return fail(headMismatchMsg(hit[0]));
  const { layout, images } = finalLayout(read.doc);
  const folder = finalImageFolder(path);
  for (const img of images) {
    const at = `${folder}/${img.key}`;
    const { error } = await supabase.storage.from(FINAL_BUCKET).upload(at, img.data, { contentType: img.mime, upsert: false });
    if (error) {
      console.error("finishFinalUpload image", error.message);
      return fail("최종본의 그림을 저장하지 못했습니다. 다시 올려 주세요.");
    }
    uploaded.push(at);
  }
  const { error } = await supabase
    .from("card_report_finals")
    .insert({
      card_id: card.id,
      year,
      storage_path: path,
      file_name: fileName.trim().slice(0, 255),
      format: read.format,
      bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      layout,
      height_mm: finalHeightMm(layout),
      slot,
      text: text.slice(0, FINAL_TEXT_MAX),
    })
    .select("id")
    .single();
  if (error) {
    console.error("finishFinalUpload insert", error.message);
    if (error.code === "23505") return { ok: false, message: "이미 등록한 파일입니다. 화면을 새로 고쳐 주세요." };
    return fail(error.message.includes(FINAL_SUBMIT_LOCKED_MSG) ? FINAL_SUBMIT_LOCKED_MSG : "최종본을 등록하지 못했습니다(권한을 확인해 주세요).");
  }
  refreshFinal(uid, card);
  return { ok: true, ...(slot ? {} : { notice: NO_SLOT_NOTICE }) };
}

/** 최종본 내리기: 활성 판의 내림 칸만 보냄(DB가 시각·사람을 찍음). 내리면 초안을 다시 고칠 수 있음(D2) */
export async function withdrawFinal(uid: string): Promise<{ ok: true; message: string } | Fail> {
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const g = await finalGate(uid);
  if (!g.ok) return g;
  const { data, error } = await g.supabase.from("card_report_finals").update({ withdrawn_at: new Date().toISOString() }).eq("card_id", g.card.id).eq("year", g.year).is("withdrawn_at", null).select("id");
  if (error) {
    console.error("withdrawFinal", error.message);
    return { ok: false, message: error.message.includes(FINAL_SUBMIT_LOCKED_MSG) ? FINAL_SUBMIT_LOCKED_MSG : "최종본을 내리지 못했습니다(권한을 확인해 주세요)." };
  }
  if (!data?.length) return { ok: false, message: "올라간 최종본이 없습니다. 화면을 새로 고쳐 주세요." };
  refreshFinal(uid, g.card);
  return { ok: true, message: "최종본을 내렸습니다 — 초안을 다시 고칠 수 있습니다." };
}

/** 이력 한 행(화면 표시용) — 올린·내린 사람 이름은 읽을 수 있는 프로필만(못 읽으면 「나」·「다른 사용자」) */
export type FinalVersionItem = FinalVersion & { uploader: string; withdrawer: string | null; active: boolean };

/** 이 과제·올해 최종본 이력(내린 판 포함, 최신순). 읽기만 — 부서 화면 보기·열람 전용에서도 됨(RLS) */
export async function listFinalVersions(uid: string): Promise<{ ok: true; year: number; items: FinalVersionItem[] } | Fail> {
  const me = await requireUser("/reports/cards");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id").eq("uid", String(uid ?? "")).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const year = Number(currentPeriod().slice(0, 4));
  const rows = await listFinals(supabase, card.id, year);
  const ids = [...new Set(rows.flatMap((r) => [r.uploaded_by, r.withdrawn_by]).filter((x): x is string => Boolean(x)))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, display_name, email").in("id", ids) : { data: [] as Array<{ id: string; display_name: string | null; email: string | null }> };
  const nameOf = new Map((people ?? []).map((x: { id: string; display_name: string | null; email: string | null }) => [x.id, x.display_name || x.email || "—"]));
  const who = (id: string | null) => (id ? (nameOf.get(id) ?? (id === me.id ? "나" : "다른 사용자")) : "—");
  return { ok: true, year, items: rows.map((r) => ({ ...r, uploader: who(r.uploaded_by), withdrawer: r.withdrawn_at ? who(r.withdrawn_by) : null, active: r.withdrawn_at === null })) };
}
