"use server";

import { revalidatePath } from "next/cache";
import { CHAT_LIMITS, cleanHistory, inspectionBrief } from "../../../lib/ai/chat.ts";
import { cardSelectInfo, loadCardBundle, loadCardConsult } from "../../../lib/ai/context.ts";
import { type SelectNote, selectNoteOf, selectTag } from "../../../lib/knowledge/select.ts";
import { bundleRefs } from "../../../lib/knowledge/bundle.ts";
import { selectOn } from "../../../lib/knowledge/select.ts";
import { writerBundleOpts, writerScope } from "../../../lib/knowledge/mode-profile.ts";
import { latestInspection, loadWriterKnowledge } from "../../../lib/ai/writer-knowledge.ts";
import { loadMaterialTexts } from "../../../lib/ai/attachments.ts";
import { MATERIAL_COLS, type MaterialDoc, type MaterialRow, fileRefs } from "../../../lib/ai/material-text.ts";
import { type VerifiedComment, readCommentInput, readExcludeIds, verifyComments } from "../../../lib/ai/comments.ts";
import { aiErrorMessage, callChat, callComments, callWriter, modelLabel } from "../../../lib/ai/run.ts";
import { launchAiJob, startAiJob } from "../../../lib/ai/background.ts";
import { ASK_CLIP, type AssistTurn, askLines } from "../../../lib/ai/assist-thread.ts";
import { type FollowupBasis, NO_INSPECTION_MESSAGE, followupBasis } from "../../../lib/ai/followup.ts";
import { ASSIST_TEXT_MAX, type VerifiedResult, WRITER_MODES, type WriterMode, noRequirementResult, verifyResult } from "../../../lib/ai/writer.ts";
import { requireRole, requireUser } from "../../../lib/auth/dal.ts";
import { PREVIEW_WRITE_MSG, previewWriteBlocked } from "../../../lib/auth/preview.ts";
import { type CardChange, diffCards } from "../../../lib/cards/diff.ts";
import { checkEditable, recomputeDerived } from "../../../lib/cards/edit.ts";
import { canonicalJson, fixedSectionsOf } from "../../../lib/cards/fixed.ts";
import type { BlockTouch, RestoreTarget } from "../../../lib/cards/restore-types.ts";
import { RESTORE_STOP_MESSAGE, touchedBlocks } from "../../../lib/cards/blocks.ts";
import { AUTOSAVE_SUMMARY, type EditPoint, REVERT_SIDES, type RevertBlock, type RevertSide, historyMergeable, planRevert } from "../../../lib/cards/revert.ts";
import { mergeIntoLedger } from "../../../lib/cards/confirm.ts";
import { editTargets } from "../../../lib/cards/patch.ts";
import { type VersionStatus, openVersion } from "../../../lib/cards/versions.ts";
import { renderCard } from "../../../lib/cards/render.ts";
import { type InspectionResult, forDept, readResult } from "../../../lib/inspections/model.ts";
import { currentPeriod } from "../../../lib/cards/view.ts";
import { signedImageUrls } from "../../../lib/cards/queries.ts";
import { createClient } from "../../../lib/supabase/server.ts";
import { getCardTrack, getTrack } from "../../../lib/tracks/current.ts";
import { CARD_TRACK_ONLY_MSG } from "../../../lib/tracks/views.ts";
import { type TrackId, trackSpecOfUnit } from "../../../lib/tracks/index.ts";
import { prepCardChanged } from "../../../lib/prep/triggers.ts";
import { subjectOf } from "../../../lib/evals/subject.ts";
import { RETURN_NOTE_MAX } from "../../../lib/cards/limits.ts";

/** 저장 결과. rev = 원장 개정 번호(원장 저장), versionId = 열린 작성본 번호(작성본 저장) — 편집기가 다음 저장에 씀 */
export type SaveState = { status: "idle" } | { status: "ok"; message: string; at: string; rev?: number; versionId?: number } | { status: "error"; message: string };

const STALE_LEDGER = "다른 곳에서 원장이 바뀌었습니다(작성본 확정·다른 창의 수정). 화면을 새로 고친 뒤 다시 고쳐 주세요.";
const RETIRED = "보관한(삭제한) 과제입니다. 보관함에서 되살린 뒤 고칠 수 있습니다.";
const STALE_REVERT = "그사이 원장이 바뀌었습니다. 수정 이력을 새로 불러왔으니 확인한 뒤 다시 되돌려 주세요.";

const STAGES = ["Plan", "Do", "Check", "Act"];
const STATUSES = ["진행중", "완료", "보류"];

/** 과제 속성(PDCA 단계·진도율·상태) 읽기. 편집기가 이 값을 아예 안 보내면(카드 전체 쪽처럼 편집 칩이 없는 화면) null — 원장 값을 그대로 둠(지움 아님) */
function parseMeta(p: { stage?: unknown; progress?: unknown; workStatus?: unknown }): { stage: string | null; progress: number | null; workStatus: string } | string | null {
  if (p.stage === undefined && p.progress === undefined && p.workStatus === undefined) return null;
  const stage = p.stage ? String(p.stage) : null;
  const progress = p.progress === "" || p.progress === null || p.progress === undefined ? null : Number(p.progress);
  const workStatus = String(p.workStatus ?? "진행중");
  if (stage && !STAGES.includes(stage)) return "PDCA 단계를 확인해 주세요.";
  if (progress !== null && (!Number.isInteger(progress) || progress < 0 || progress > 100)) return "진도율은 0~100 사이 정수입니다.";
  if (!STATUSES.includes(workStatus)) return "상태를 확인해 주세요.";
  return { stage, progress, workStatus };
}

/**
 * 원장 저장(자동 저장·지금 저장 공용). 카드 JSON만 받아 서버가 같은 렌더러로 원본 양식을 다시 만듭니다.
 * 성과관리팀·관리자 확인 + 로그인 권한 update(RLS). 같은 사람이 30분 안에 이어 고치면 이력 한 행을 갱신합니다.
 */
export async function saveCard(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const me = await requireRole(["pmo", "admin"], "/cards");
  if (!me) return { status: "error", message: "성과관리팀·관리자만 수정할 수 있습니다." };
  if (await previewWriteBlocked()) return { status: "error", message: PREVIEW_WRITE_MSG };
  const uid = String(formData.get("uid") ?? "");
  const raw = String(formData.get("payload") ?? "");
  if (!raw || raw.length > 800_000) return { status: "error", message: "보낼 내용이 없거나 너무 큽니다." };
  let payload: { data?: Record<string, unknown>; rev?: unknown; stage?: unknown; progress?: unknown; workStatus?: unknown };
  try {
    payload = JSON.parse(raw);
  } catch {
    return { status: "error", message: "내용을 읽지 못했습니다." };
  }
  const meta = parseMeta(payload);
  if (typeof meta === "string") return { status: "error", message: meta };

  const supabase = await createClient();
  const { data: row } = await supabase.from("cards").select("id, data, data_rev, stage, progress, work_status, status").eq("uid", uid).maybeSingle();
  if (!row) return { status: "error", message: "카드를 찾을 수 없습니다." };
  if (row.status !== "active") return { status: "error", message: RETIRED };
  if (!payload.data || typeof payload.data !== "object") return { status: "error", message: "카드 내용이 없습니다." };
  // 편집기가 불러온 원장 개정 번호(없으면 예전 화면 — 지금 번호로 봄)
  const rev = typeof payload.rev === "number" ? payload.rev : row.data_rev;
  const after = recomputeDerived(payload.data);
  const problem = checkEditable(row.data, after);
  if (problem) return { status: "error", message: problem };
  let html: string;
  try {
    html = renderCard(after);
  } catch (e) {
    console.error("saveCard render", e);
    return { status: "error", message: "원본 양식으로 그리지 못했습니다. 입력을 확인해 주세요." };
  }
  const now = new Date().toISOString();
  const dataChanged = canonicalJson(row.data) !== canonicalJson(after);
  const metaChanged = meta !== null && (row.stage !== meta.stage || row.progress !== meta.progress || row.work_status !== meta.workStatus);
  if (!dataChanged && !metaChanged) return { status: "ok", message: "저장됨", at: now, rev: row.data_rev };
  if (dataChanged && rev !== row.data_rev) return { status: "error", message: STALE_LEDGER };

  // 카드 내용이 바뀌면 개정 번호가 그대로일 때만 쓰고 1 올림(그사이 확정·다른 창 수정이 있으면 0행 → 거절)
  // meta를 안 보낸 화면(편집 칩 없음)은 stage·progress·work_status를 건드리지 않음(원장 값 그대로)
  let q = supabase
    .from("cards")
    .update({
      ...(dataChanged ? { data: after, title: String(after.title).trim(), original_html: html, data_rev: rev + 1 } : {}),
      ...(meta !== null ? { stage: meta.stage, progress: meta.progress, work_status: meta.workStatus } : {}),
      updated_by: me.id,
    })
    .eq("uid", uid);
  if (dataChanged) q = q.eq("data_rev", rev);
  const { data: updated, error } = await q.select("id, data_rev");
  if (error || !updated?.length) {
    console.error("saveCard update", error?.message ?? "0 rows");
    return { status: "error", message: dataChanged ? STALE_LEDGER : "저장하지 못했습니다." };
  }
  // 운영 값만 바꾼 저장은 원장 번호를 올리지 않으므로 읽은 번호를 그대로 돌려줌(그사이 바뀐 원장을 본 것으로 치지 않게)
  const newRev = dataChanged ? (updated[0].data_rev as number) : row.data_rev;

  // 수정 이력: 30분 안의 내 이력 행이 있으면 after만 갱신(처음 before 유지), 없으면 새 행. meta를 안 보냈으면 원장에 남은 값으로 적음
  const stageLabel = meta ? (meta.stage ?? "—") : (row.stage ?? "—");
  const progressLabel = meta ? (meta.progress ?? "—") : (row.progress ?? "—");
  const workStatusLabel = meta ? meta.workStatus : row.work_status;
  const summary = `${AUTOSAVE_SUMMARY}(${stageLabel}·${progressLabel}%·${workStatusLabel})`;
  const { data: last } = await supabase.from("card_edits").select("id, edited_by, edited_at, summary").eq("card_id", row.id).order("edited_at", { ascending: false }).limit(1).maybeSingle();
  // 자동 저장 이력끼리만 합침(작성본 확정·되돌림 같은 다른 기록은 그대로 둠 — lib/cards/revert.ts historyMergeable)
  const merge = historyMergeable(last, me.id, Date.now());
  const { error: logError } = merge
    ? await supabase.from("card_edits").update({ after, summary, edited_at: now }).eq("id", last!.id)
    : await supabase.from("card_edits").insert({ card_id: row.id, edited_by: me.id, before: row.data, after, summary });
  if (logError) console.error("saveCard history", logError.message);
  // 과제 정체성(과제명·실행과제·계량지표)이 바뀌었으면 공통 지식 매칭·근거 목록표를 다시 준비(참고자료 3단계 — 실패해도 저장은 그대로)
  if (dataChanged) await prepCardChanged(supabase, me.id, row.id, row.data, after);

  revalidatePath("/cards");
  return { status: "ok", message: "저장됨", at: now, rev: newRev };
}

/**
 * skipped = AI가 못 읽어 빠진 카드 자료 이름(「AI가 못 읽음」 — 요청은 나머지로 함). ok = AI 없이 바로 낸 결과(보완 점검 미흡 0건),
 * started = 백그라운드 작업을 시작함(결과는 화면이 GET /api/ai/requests·/api/ai/results로 받음 — lib/ai/background.ts)
 */
export type AssistState = { status: "idle" } | { status: "ok"; mode: WriterMode; result: VerifiedResult; model: string; sources: number; skipped: string[] } | { status: "started"; requestId: number } | { status: "error"; message: string };

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * 과제원장 AI(작성지원·질문·코멘트)에 넣는 카드 전용 자료: 이 카드의 자료 전부에서 사람이 뺀 것만 빼고(참고자료 설계 1단계·D8 — 요청마다 6건·20MB 고르기 없앰),
 * 올릴 때 읽어 둔 전체 글을 씁니다(아직 안 읽었거나 판이 다르면 여기서 읽어 채움). 그 카드의 card_materials 안에서만, 사용자 권한으로 읽음(금기 4).
 * 못 읽은 자료(스캔 PDF·형식 밖)는 요청을 막지 않고 skipped로 돌려줌
 */
async function loadCardFiles(supabase: Supabase, cardId: string, exclude: unknown[]): Promise<{ files: MaterialDoc[]; skipped: string[] }> {
  const off = new Set(exclude.map((v) => String(v ?? "").trim()).filter(Boolean));
  const { data } = await supabase.from("card_materials").select(MATERIAL_COLS).eq("card_id", cardId).order("created_at");
  const rows = ((data ?? []) as MaterialRow[]).filter((m) => !off.has(String(m.id)));
  const { docs, failed } = await loadMaterialTexts(supabase, "card_materials", rows);
  return { files: docs, skipped: failed.map((f) => f.name) };
}

/**
 * 카드 AI 작성지원(담당자 작성지원 지침 09). 카드를 볼 수 있는 사람이면 누구나 요청하고, 결과는 제안입니다.
 * 반영은 편집 권한이 있는 사람이 화면에서 합니다.
 */
export async function runCardAssist(_prev: AssistState, formData: FormData): Promise<AssistState> {
  const me = await requireUser("/cards");
  if (await previewWriteBlocked()) return { status: "error", message: PREVIEW_WRITE_MSG };
  const uid = String(formData.get("uid") ?? "");
  const mode = String(formData.get("mode") ?? "") as WriterMode;
  if (!(mode in WRITER_MODES)) return { status: "error", message: "요청 종류를 골라 주세요." };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, data, status, fixed_locked_at").eq("uid", uid).maybeSingle();
  if (!card) return { status: "error", message: "카드를 찾을 수 없습니다." };
  if (card.status !== "active") return { status: "error", message: RETIRED };

  // 질문과 같은 규칙의 최종 점검표 1건(보낸·확인한 것 중 점검월이 가장 늦은 것 — 초안 제외, 부서 담당자는 RLS로 받은 것만): 모든 요청 종류의 자료 범위를 정하고(lib/knowledge/mode-profile.ts),
  // 개선 제안·실적 발굴·실적 반영은 요청 글에 그 요약을, 보완 점검(모드 C)은 미흡 행을 근거로 씀.
  // 보완 점검은 점검표가 없거나 미흡이 0건이면 AI를 부르지 않고(호출 기록·첨부 읽기도 하지 않음) 안내/코드 결과를 돌려준다.
  const ins = await latestInspection(supabase, card.id);
  let followup: FollowupBasis | null = null;
  if (mode === "followup") {
    followup = followupBasis(ins);
    if (!followup) return { status: "error", message: NO_INSPECTION_MESSAGE };
    if (!followup.rows.length) return { status: "ok", mode, result: noRequirementResult(followup), model: "코드(AI 호출 없음)", sources: 0, skipped: [] };
  }

  // 요청 칸 하나: 실적 반영이면 붙여 넣은 실적 문장·수치(와 요청)를 「실적 자료·요청」으로(2만 자), 그 밖은 요청 내용(2천 자)
  const text = String(formData.get("note") ?? "").trim();
  const attachmentText = mode === "reflect" ? text.slice(0, ASSIST_TEXT_MAX.reflect) || null : null;
  // 카드 전용 자료(모든 요청 종류): 이 카드의 자료 전부 — 화면에서 뺀 자료(exclude_ids)만 빼고, 올릴 때 읽어 둔 전체 글로
  const loaded = await loadCardFiles(supabase, card.id, formData.getAll("exclude_ids"));
  const files = loaded.files;
  if (mode === "reflect" && !attachmentText && !files.length) return { status: "error", message: "실적 반영은 이번 달 실적 자료가 필요합니다. 파일을 이 창에 끌어 놓아 카드 자료로 올리거나 실적 문장·수치를 요청 칸에 붙여 넣어 주세요." };

  const period = currentPeriod();
  const req = {
    mode,
    note: mode === "reflect" ? "" : text.slice(0, ASSIST_TEXT_MAX.note),
    periodLabel: `${period.slice(0, 4)}년 ${Number(period.slice(5))}월`,
    attachmentText,
    // 확정된 고정 영역(부서 작성본은 그 칸을 못 고침 — 리뷰어 runCardComments와 같은 규칙): AI에 알려 그 칸은 제안하지 않게
    locked: card.fixed_locked_at && me.role === "dept_user" ? [...fixedSectionsOf(card.data)] : null,
  };
  // AI 기준 카드 = 편집기에 지금 보이는 카드(부서는 작성본). 제안 경로도 이것으로 검사해 반영 위치가 어긋나지 않게
  let working: Record<string, unknown> = card.data;
  const rawCard = String(formData.get("card_json") ?? "");
  if (rawCard && rawCard.length <= 800_000) {
    try {
      const parsed = JSON.parse(rawCard);
      if (parsed && typeof parsed === "object" && !checkEditable(card.data, parsed)) working = parsed;
    } catch {
      // 편집기 카드를 못 읽으면 저장된 카드로
    }
  } else if (me.role === "dept_user") {
    working = (await openVersion(supabase, card.id))?.data ?? card.data;
  }
  // 공통 지식: 요청 종류 × 점검표 유무의 자료 범위(지침 09·08 자료 규칙 — lib/knowledge/mode-profile.ts) + 점검표 요약(개선 제안·실적 발굴·실적 반영, 있을 때만).
  // KNOWLEDGE_SELECT에 card·writer가 있으면 범위를 줄인 뒤 선별 방식(실적 반영은 선별 안 씀) — 평가 실행기(scripts/eval/writer-run.ts)와 같은 함수
  const { kb, inspection } = await loadWriterKnowledge(supabase, { id: card.id, evalUnitId: card.eval_unit_id, data: working }, mode, ins);
  // 남용 방지·호출 기록: 같은 카드 대화 중복 막기 + 진행 중 호출도 세는 1분 5회·동시 실행 제한(lib/ai/request-log.ts — 다른 AI 기능과 합산)
  // 호출 기록 mode 끝 표지: 선별을 닮은 순으로 채웠거나 선별이 켜졌는데 통째로 넣었을 때만(selectTag — 그 밖에는 빈 글이라 예전 mode 그대로, 경평 draft-prepare.ts와 같은 표지)
  const job = await startAiJob({ userId: me.id, cardId: card.id, kind: "assist", mode: `${mode}${selectTag(kb)}` });
  if (!job.ok) return { status: "error", message: job.message };
  const ai = job.reqs[0];
  // 결과 차례(요청 말풍선 포함 — 다른 PC·닫은 탭에서도 이 결과로 대화를 다시 채움, lib/ai/assist-thread.ts mergeServerTurns)
  const names = files.map((f) => f.name);
  const base = { id: `r${job.requestId}`, requestId: job.requestId, at: new Date().toISOString(), mode, ask: askLines({ note: text, files: names, clip: mode === "reflect" ? ASK_CLIP : undefined }), files: names };
  // AI 호출·검증은 응답 뒤(after) — 화면은 requestId로 끝을 기다림
  launchAiJob(job, async () => {
    const t0 = Date.now();
    try {
      const call = await callWriter({ card: working, kb, req: { ...req, followup, inspection }, files });
      // 토큰은 검증 전에 기록(검증이 예외를 던져도 쓴 토큰이 남음)
      await ai.finish({ status: "ok", model: call.provider === "cli" ? `cli/${call.model}` : call.model, usage: call.usage, timings: { call: Date.now() - t0 } });
      // 인용 대조: 공통 지식 조각 + 첨부 전체 글(file:N)
      const result = verifyResult(call.result, working, [...bundleRefs(kb), ...fileRefs(files)], followup);
      const turn: AssistTurn = { ...base, status: "ok", result, model: modelLabel(call), sources: bundleRefs(kb).length + files.length, skipped: loaded.skipped, doneAt: new Date().toISOString() };
      return { ok: true, message: "", data: turn };
    } catch (e) {
      const message = aiErrorMessage(e);
      console.error("runCardAssist", e);
      await ai.finish({ status: "error", error: message });
      const turn: AssistTurn = { ...base, status: "error", message };
      return { ok: false, message, data: turn };
    }
  });
  return { status: "started", requestId: job.requestId };
}

/** 질문 시작: 백그라운드 작업 requestId(답은 화면이 GET /api/ai/results로 받음) */
export type ChatState = { ok: true; requestId: number } | { ok: false; message: string };

/**
 * 카드 「AI 작성지원 › 질문」(담당자 작성지원 지침 09를 채팅으로, 앞의 요청·답을 이력으로 받음). 카드를 볼 수 있는 사람이면 누구나 묻고, 카드는 고치지 않고 개선안(마크다운)만 돌려줍니다.
 * 근거는 편집기에 지금 보이는 카드(부서는 작성본) + 공통 지식 + 이 과제의 최종 점검표(부서에 보낸·확인한 것 중 점검월이 가장 늦은 1건 — 초안은 성과관리팀이 물어도 주지 않음).
 * 대화 이력은 브라우저(sessionStorage)가 보내고, 답 차례는 요청한 본인만 읽는 결과 표(ai_results — 7일)에 남깁니다(호출 기록 ai_requests.feature = card_chat).
 */
/** excludeIds = 화면에서 뺀 카드 자료(나머지 카드 자료는 전부 근거로) */
export async function runCardChat(uid: string, question: string, history: unknown, cardJson: string | null, excludeIds: string[] = []): Promise<ChatState> {
  const me = await requireUser("/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const q = String(question ?? "")
    .trim()
    .slice(0, CHAT_LIMITS.question);
  if (!q) return { ok: false, message: "질문을 적어 주세요." };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, data, status").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  if (card.status !== "active") return { ok: false, message: RETIRED };

  const loaded = await loadCardFiles(supabase, card.id, Array.isArray(excludeIds) ? excludeIds : []);

  // AI 기준 카드 = 편집기에 지금 보이는 카드(부서는 작성본)
  let working: Record<string, unknown> = card.data;
  if (cardJson && cardJson.length <= 800_000) {
    try {
      const parsed = JSON.parse(cardJson);
      if (parsed && typeof parsed === "object" && !checkEditable(card.data, parsed)) working = parsed;
    } catch {
      // 편집기 카드를 못 읽으면 저장된 카드로
    }
  } else if (me.role === "dept_user") {
    working = (await openVersion(supabase, card.id))?.data ?? card.data;
  }
  const [kb, ins] = await Promise.all([
    loadCardBundle(supabase, { id: card.id, evalUnitId: card.eval_unit_id, data: working }, "card", "chat"),
    // 최종 점검표: 작성지원·보완 점검과 같은 고르기(lib/ai/writer-knowledge.ts latestInspection — 보낸·확인한 것 중 점검월이 가장 늦은 1건, 초안은 최종이 아님)
    latestInspection(supabase, card.id),
  ]);
  const period = currentPeriod();
  const req = {
    question: q,
    history: cleanHistory(history),
    periodLabel: `${period.slice(0, 4)}년 ${Number(period.slice(5))}월`,
    inspection: inspectionBrief(ins),
  };
  // 남용 방지·호출 기록: 같은 카드 대화 중복 막기 + AI 작성지원·코멘트·점검과 합산(lib/ai/request-log.ts)
  const job = await startAiJob({ userId: me.id, cardId: card.id, kind: "chat", mode: `${req.history.length ? `turn:${Math.floor(req.history.length / 2) + 1}` : "turn:1"}${selectTag(kb)}` });
  if (!job.ok) return { ok: false, message: job.message };
  const ai = job.reqs[0];
  const names = loaded.files.map((f) => f.name);
  const base = { id: `r${job.requestId}`, requestId: job.requestId, at: new Date().toISOString(), mode: "chat" as const, ask: askLines({ note: q, files: names }), files: names };
  launchAiJob(job, async () => {
    const t0 = Date.now();
    try {
      const call = await callChat({ card: working, kb, req, files: loaded.files });
      await ai.finish({ status: "ok", model: call.provider === "cli" ? `cli/${call.model}` : call.model, usage: call.usage, timings: { call: Date.now() - t0 } });
      const answer = call.result.answer.trim();
      if (!answer) {
        const message = "AI가 빈 답을 보냈습니다. 다시 물어 주세요.";
        return { ok: false, message, data: { ...base, status: "error", message } satisfies AssistTurn };
      }
      const turn: AssistTurn = { ...base, status: "ok", answer, model: modelLabel(call), sources: bundleRefs(kb).length + loaded.files.length, skipped: loaded.skipped, doneAt: new Date().toISOString() };
      return { ok: true, message: "", data: turn };
    } catch (e) {
      const message = aiErrorMessage(e);
      console.error("runCardChat", e);
      await ai.finish({ status: "error", error: message });
      return { ok: false, message, data: { ...base, status: "error", message } satisfies AssistTurn };
    }
  });
  return { ok: true, requestId: job.requestId };
}

/**
 * 「기록 지우기」: 이 카드의 AI 작성지원·질문 결과 중 본인 것(ai_results — RLS가 본인 행만)을 지움. 브라우저 탭 기록은 화면이 지움.
 * 지우지 않으면 다음에 열 때 서버 결과로 대화가 다시 채워짐
 */
export async function clearCardAiResults(uid: string): Promise<{ ok: boolean; message?: string }> {
  const me = await requireUser("/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const { error } = await supabase.from("ai_results").delete().eq("user_id", me.id).eq("card_id", card.id).in("feature", ["card_assist", "card_chat"]);
  return error ? { ok: false, message: "서버 기록을 지우지 못했습니다." } : { ok: true };
}

/**
 * 진행 줄 미리보기: selected = 선별 방식이 실제로 적용되는 요청 → 고른 원문 수(키가 없으면 통째로 넣기), inspection = 최종 점검표가 있음(작성지원 자료 범위·「최근 점검표」 줄),
 * track = 카드 평가단위의 트랙(실적 반영 범위가 트랙마다 다름 — 서버는 늘 채움, 받기 전 화면 기본값은 비움)
 */
export interface AssistPreview {
  selected: Partial<Record<WriterMode | "chat", number>>;
  /** 진행 줄 선별 표시(닮은 순으로 채운 수·통째로 넣은 사유 — lib/knowledge/select.ts selectNoteOf). 하나도 없으면 칸 없음 */
  notes?: Partial<Record<WriterMode | "chat", SelectNote>>;
  inspection: boolean;
  track?: TrackId;
}

/**
 * AI 작성지원 진행 줄의 「공통 지식」·「최종 점검표」를 실제와 같게(lib/ai/progress.ts assistProgress). 질문은 cardSelectPreview 그대로,
 * 작성지원은 요청 종류마다 요청 때와 같은 범위로 셈(lib/ai/writer-knowledge.ts와 같은 점검표 읽기·writerScope — 선별 방식이 꺼져 있으면 묶음을 읽지 않음).
 * 읽기만 하는 조회라 부서 화면 보기에서도 막지 않음
 */
export async function getCardSelectPreview(uid: string): Promise<AssistPreview> {
  await requireUser("/cards");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, data").eq("uid", uid).maybeSingle();
  if (!card) return { selected: {}, inspection: false };
  const c = { id: card.id, evalUnitId: card.eval_unit_id, data: card.data };
  const track = trackSpecOfUnit(card.eval_unit_id);
  const [base, ins] = await Promise.all([cardSelectInfo(supabase, c), latestInspection(supabase, card.id)]);
  const selected: AssistPreview["selected"] = base.selected.chat === undefined ? {} : { chat: base.selected.chat };
  const notes: NonNullable<AssistPreview["notes"]> = base.notes.chat ? { chat: base.notes.chat } : {};
  if (selectOn(process.env.KNOWLEDGE_SELECT, "card", "writer")) {
    const modes = (Object.keys(WRITER_MODES) as WriterMode[]).filter((m) => writerScope(m, ins !== null, track).select);
    const kbs = await Promise.all(modes.map((m) => loadCardBundle(supabase, c, "card", "writer", writerBundleOpts(writerScope(m, ins !== null, track)))));
    modes.forEach((m, i) => {
      const n = kbs[i].select?.picked.length;
      if (n !== undefined) selected[m] = n;
      const note = selectNoteOf(kbs[i]);
      if (note) notes[m] = note;
    });
  }
  return { selected, ...(Object.keys(notes).length ? { notes } : {}), inspection: ins !== null, track: track.id };
}

/**
 * AI 진행 줄의 「컨설팅 의견」을 실제와 같게(lib/ai/progress.ts assistProgress·draftProgress): 이 카드 요청에 넣는 외부 컨설팅 의견 조각의 제목(요청 때와 같은 loadCardConsult — 사용자 권한,
 * DB가 카드 단위로 거름). 의견이 없는 카드(주요사업 전부)는 빈 목록. 읽기만 하는 조회라 부서 화면 보기에서도 막지 않음
 */
export async function getCardConsultTitles(uid: string): Promise<string[]> {
  await requireUser("/cards");
  // 컨설팅 의견은 카드에만 — 경영관리·평가구분 지표 공용 초안 화면이 지표 열쇠(unit:…)로도 부르는데, uuid가 아닌 값을 cards.uid에 넣으면 DB가 400을 냄(2026-11-26 운영 로그)
  if (subjectOf(uid)?.kind !== "card") return [];
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id").eq("uid", uid).maybeSingle();
  return card ? (await loadCardConsult(supabase, card.id)).map((c) => c.title) : [];
}

/** 코멘트 처리 결과(ai_results.result.data — 화면이 받아 지금 카드에 합침). card = 보낼 때 카드(서버가 기준으로 쓴 것 — 다른 화면에 갔다 와도 같은 기준으로 합침) */
export interface CommentJobData {
  comments: VerifiedComment[];
  model: string;
  card: Record<string, unknown>;
  /** AI가 못 읽어 뺀 카드 자료 이름(옛 결과에는 없음 — readSkippedNames) */
  skipped?: string[];
}

/** 코멘트 시작: 백그라운드 작업 requestId */
export type CommentRunResult = { ok: true; requestId: number } | { ok: false; message: string };

/**
 * 카드 리뷰어 코멘트 묶음 → AI(담당자 작성지원 지침 09). 카드를 볼 수 있는 사람이면 누구나 보냅니다.
 * AI는 화면이 보낸 카드(편집기에 지금 보이는 카드 — 부서는 작성본) 기준으로 편집·답을 돌려주고, 서버는 카드를 저장하지 않습니다(결과는 본인만 읽는 ai_results에).
 * 편집은 편집 권한이 있는 화면이 지금 카드에 합친 뒤 평소 자동 저장(원장 saveCard·작성본 saveDraft)으로 저장됩니다.
 */
export async function runCardComments(uid: string, payload: string): Promise<CommentRunResult> {
  const me = await requireUser("/cards");
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!payload || payload.length > 900_000) return { ok: false, message: "보낼 내용이 없거나 너무 큽니다." };
  let raw: { card?: unknown; comments?: unknown; keeps?: unknown; exclude?: unknown };
  try {
    raw = JSON.parse(payload);
  } catch {
    return { ok: false, message: "코멘트를 읽지 못했습니다." };
  }
  const input = readCommentInput(raw);
  if (typeof input === "string") return { ok: false, message: input };
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, eval_unit_id, data, status, fixed_locked_at").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  if (card.status !== "active") return { ok: false, message: RETIRED };
  // 편집 경로가 화면의 카드와 어긋나지 않게, 화면이 보낸 카드만 기준으로 씀
  const working = raw.card && typeof raw.card === "object" ? (raw.card as Record<string, unknown>) : null;
  if (!working || checkEditable(card.data, working)) return { ok: false, message: "카드 내용을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 보내 주세요." };

  // 부서 작성본은 확정된 고정 영역을 고치지 않음(서버·트리거도 원장 값으로 맞춤)
  const locked = card.fixed_locked_at && me.role === "dept_user" ? [...fixedSectionsOf(card.data)] : undefined;
  const targets = editTargets(working, locked);
  const period = currentPeriod();
  const mode = (["edit", "ask"] as const)
    .map((k) => [k, input.comments.filter((c) => c.kind === k).length] as const)
    .filter(([, n]) => n)
    .map(([k, n]) => `${k}:${n}`)
    .join(",");
  // 근거: 공통 지식 규칙 범위 전부 + 이 카드의 카드 전용 자료 전부(참고자료 설계 1·2단계 — 「첨부 기준으로 수치 고쳐 줘」 같은 코멘트도 근거로 처리). 작성지원 창에서 뺀 자료(exclude)만 뺌
  const [kb, loaded] = await Promise.all([loadCardBundle(supabase, { id: card.id, evalUnitId: card.eval_unit_id, data: working }, "card", "comment"), loadCardFiles(supabase, card.id, readExcludeIds(raw.exclude))]);
  // 남용 방지·호출 기록: 같은 카드 코멘트 묶음 중복 막기 + AI 작성지원과 합산(lib/ai/request-log.ts)
  const job = await startAiJob({ userId: me.id, cardId: card.id, kind: "comment", mode: `${mode}${selectTag(kb)}` });
  if (!job.ok) return { ok: false, message: job.message };
  const ai = job.reqs[0];
  launchAiJob(job, async () => {
    const t0 = Date.now();
    try {
      const call = await callComments({ card: working, targets, kb, req: { periodLabel: `${period.slice(0, 4)}년 ${Number(period.slice(5))}월`, comments: input.comments, keeps: input.keeps }, files: loaded.files });
      await ai.finish({ status: "ok", model: call.provider === "cli" ? `cli/${call.model}` : call.model, usage: call.usage, timings: { call: Date.now() - t0 } });
      const data: CommentJobData = { comments: verifyComments(call.result, working, targets, input.comments), model: modelLabel(call), card: working, skipped: loaded.skipped };
      return { ok: true, message: "", data };
    } catch (e) {
      const message = aiErrorMessage(e);
      console.error("runCardComments", e);
      await ai.finish({ status: "error", error: message });
      return { ok: false, message };
    }
  });
  return { ok: true, requestId: job.requestId };
}

/**
 * 제출된 작성본 확정 — 성과관리팀·관리자(2026-10-27부터 부서는 제출하지 않고 직접 확정 — app/(app)/my/actions.ts confirmMyDraft. 이 경로는 남은 제출 작성본용).
 * 1) 작성본을 먼저 「확정」으로 선점(제출 상태일 때만 — 그사이 부서가 제출을 취소했으면 멈춤)
 * 2) 작성본을 시작할 때의 원장(base)과 비교해 부서가 바꾼 구역만 지금 원장에 반영(성과관리팀의 다른 원장 변경은 지킴 — lib/cards/confirm.ts, 부서 확정과 같은 규칙)
 * 3) 원장 쓰기에 실패하면 작성본을 다시 제출 상태로 되돌림. 돌아온 값(data)으로 편집기가 원장을 새로 보여 줍니다.
 */
export async function confirmDraft(versionId: number): Promise<{ ok: boolean; message?: string; data?: Record<string, unknown>; rev?: number }> {
  const me = await requireRole(["pmo", "admin"], "/cards");
  if (!me) return { ok: false, message: "성과관리팀·관리자만 확정할 수 있습니다." };
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const supabase = await createClient();
  const now = new Date().toISOString();
  const { data: claimed } = await supabase
    .from("card_versions")
    .update({ status: "confirmed", confirmed_by: me.id, confirmed_at: now })
    .eq("id", versionId)
    .eq("status", "submitted")
    .select("id, card_id, period, data, base")
    .maybeSingle();
  if (!claimed) return { ok: false, message: "제출 상태의 작성본이 아닙니다(부서가 제출을 취소했거나 이미 처리됨)." };
  const month = `${Number(String(claimed.period).slice(5))}월`;
  const res = await mergeIntoLedger(supabase, { id: me.id, staff: true }, claimed.card_id, { data: claimed.data, base: claimed.base }, `${month} 작성본 확정`);
  if (!res.ok) {
    // 원장 쓰기에 실패하면 작성본을 다시 제출 상태로(선점 되돌림)
    await supabase.from("card_versions").update({ status: "submitted", confirmed_by: null, confirmed_at: null }).eq("id", claimed.id);
    return { ok: false, message: res.message };
  }
  revalidatePath("/cards");
  revalidatePath("/inspections");
  return { ok: true, data: res.data, rev: res.rev };
}

/** 제출된 작성본 돌려보내기(메모와 함께 부서 작성 중으로) — 성과관리팀·관리자 */
export async function returnDraft(versionId: number, note: string): Promise<{ ok: boolean; message?: string }> {
  const me = await requireRole(["pmo", "admin"], "/cards");
  if (!me) return { ok: false, message: "성과관리팀·관리자만 돌려보낼 수 있습니다." };
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const memo = note.trim().slice(0, RETURN_NOTE_MAX);
  if (!memo) return { ok: false, message: "돌려보내는 이유를 적어 주세요." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("card_versions").update({ status: "draft", note: memo, submitted_at: null }).eq("id", versionId).eq("status", "submitted").select("id");
  if (error || !data?.length) return { ok: false, message: "돌려보내지 못했습니다." };
  revalidatePath("/cards");
  revalidatePath("/inspections");
  return { ok: true };
}

/** 이력 행 한쪽(after·before)으로 되돌릴 수 있나: ok, 또는 막는 까닭(same = 지금과 같음 — 화면은 단추를 안 그림) */
export type RevertMark = { ok: true } | { ok: false; code: RevertBlock; reason: string };

export interface HistoryEntry {
  id: number;
  at: string;
  who: string;
  summary: string;
  changes: CardChange[];
  more: number;
  /** 이 수정이 바꾼 구역(칩 — lib/cards/restore-types.ts) */
  blocks: BlockTouch[];
  /** 「이 시점으로」(그 수정 직후) */
  revertAfter: RevertMark;
  /** 「이 수정 전으로」 — 목록의 가장 오래된 행에만 */
  revertBefore?: RevertMark;
}

/** 작성본 기록 한 행(card_version_edits — 20261127100000) */
export interface DraftEditEntry {
  id: number;
  at: string;
  who: string;
  summary: string;
  versionId: number;
  /** 그 작성본의 달(「2026-11」)·상태 — 작성본 행을 못 읽으면 null */
  period: string | null;
  status: VersionStatus | null;
  changes: CardChange[];
  more: number;
  /** 이 기록이 바꾼 구역(칩) */
  blocks: BlockTouch[];
}

/** 이 사용자가 지금 구역 되살리기를 할 수 있나(단추를 그릴지·흐릴지). 최종 판정은 previewCardRestore·restoreCardBlocks가 다시 함 */
export interface RestoreAccess {
  /** null = 못 함 */
  target: RestoreTarget | null;
  /** target이 null인데 까닭을 보여 줄 때(제출한 작성본 등). 성과관리팀·다른 팀·보관은 까닭 없이 null(단추 자체를 안 그림) */
  reason?: string;
}

const HISTORY_LIMIT = 30;
const markOf = (plan: ReturnType<typeof planRevert>): RevertMark => (plan.ok ? { ok: true } : { ok: false, code: plan.code, reason: plan.reason });

/**
 * 카드 수정 이력(원장 변경·작성본 확정) + 작성본 기록(작성본 data가 바뀐 때마다 — 확정·제출한 작성본 것도) — 카드를 볼 수 있는 사람. 칸별 전후 비교를 함께.
 * rev = 지금 원장 개정 번호(되돌리기가 「그사이 원장이 바뀌었나」 확인에 씀), 행마다 되돌릴 수 있나(revertCard와 같은 planRevert — 단추는 화면이 성과관리팀 원장 편집에서만 그림).
 * 두 목록 모두 행마다 바뀐 구역(blocks — lib/cards/blocks.ts touchedBlocks, 현행화와 같은 구역 이름·월별 실적은 상자 기간).
 * restore = 이 사용자가 구역 되살리기(app/(app)/my/actions.ts previewCardRestore·restoreCardBlocks)를 할 수 있나 — 부서 담당자·자기 팀·활성 카드면
 * 작성 중 작성본이 있으면 "draft", 없으면 "new", 제출이면 null + 까닭. 그 밖(성과관리팀·관리자·다른 팀·보관)은 까닭 없이 null(단추를 안 그림). 최종 판정은 액션이 다시 함.
 * 작성본 기록을 못 읽어도(DB 반영 전 등) 원장 이력은 그대로 돌려주고 draftsError에 까닭.
 */
export async function getCardHistory(uid: string): Promise<{ ok: boolean; items?: HistoryEntry[]; rev?: number; drafts?: DraftEditEntry[]; draftsError?: string; restore?: RestoreAccess; message?: string }> {
  const me = await requireUser("/cards");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id, data, data_rev, status, team_id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, message: "카드를 찾을 수 없습니다." };
  const [{ data: rows, error }, { data: draftRows, error: draftError }, open] = await Promise.all([
    supabase.from("card_edits").select("id, edited_by, edited_at, summary, before, after").eq("card_id", card.id).order("edited_at", { ascending: false }).limit(HISTORY_LIMIT),
    supabase.from("card_version_edits").select("id, version_id, edited_by, edited_at, summary, before, after").eq("card_id", card.id).order("edited_at", { ascending: false }).order("id", { ascending: false }).limit(HISTORY_LIMIT),
    openVersion(supabase, card.id),
  ]);
  if (error) return { ok: false, message: "이력을 읽지 못했습니다." };
  if (draftError) console.error("getCardHistory drafts", draftError.message);
  const dlist = draftRows ?? [];
  const versionIds = [...new Set(dlist.map((r) => r.version_id))];
  const { data: versions } = versionIds.length ? await supabase.from("card_versions").select("id, period, status").in("id", versionIds) : { data: [] as Array<{ id: number; period: string; status: VersionStatus }> };
  const versionOf = new Map((versions ?? []).map((v) => [v.id, v]));
  const ids = [...new Set([...(rows ?? []), ...dlist].map((r) => r.edited_by).filter(Boolean))] as string[];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, display_name, email").in("id", ids) : { data: [] };
  const name = new Map((people ?? []).map((p) => [p.id, p.display_name || p.email || ""]));
  const list = rows ?? [];
  const current = { data: card.data, retired: card.status !== "active" };
  const items = list.map((r, i) => {
    const changes = diffCards(r.before, r.after);
    // 최근 순 목록이라 앞쪽 행(0..i-1)이 이 행보다 뒤의 수정(목록은 최근 30행이라 뒤의 행은 모두 들어 있음)
    const pick: EditPoint = { id: r.id, at: r.edited_at, summary: r.summary, before: r.before, after: r.after };
    const later = list.slice(0, i);
    return {
      id: r.id,
      at: r.edited_at,
      who: name.get(r.edited_by ?? "") || "성과관리팀",
      summary: r.summary ?? "수정",
      changes: changes.slice(0, 40),
      more: Math.max(0, changes.length - 40),
      blocks: touchedBlocks(r.before, r.after),
      revertAfter: markOf(planRevert(pick, "after", later, current)),
      ...(i === list.length - 1 ? { revertBefore: markOf(planRevert(pick, "before", later, current)) } : {}),
    };
  });
  // 작성본 기록: 이름은 읽을 수 있는 프로필만(부서 담당자는 자기 것만 — RLS profiles_read), 못 읽으면 「다른 사용자」, 스크립트(null)는 「관리 작업」
  const drafts: DraftEditEntry[] = dlist.map((r) => {
    const changes = diffCards(r.before, r.after);
    const v = versionOf.get(r.version_id);
    return {
      id: r.id,
      at: r.edited_at,
      who: r.edited_by ? name.get(r.edited_by) || "다른 사용자" : "관리 작업",
      summary: r.summary,
      versionId: r.version_id,
      period: v?.period ?? null,
      status: v?.status ?? null,
      changes: changes.slice(0, 40),
      more: Math.max(0, changes.length - 40),
      blocks: touchedBlocks(r.before, r.after),
    };
  });
  const restore: RestoreAccess =
    me.role !== "dept_user" || (me.team?.id ?? -1) !== card.team_id || card.status !== "active"
      ? { target: null }
      : open?.status === "submitted"
        ? { target: null, reason: RESTORE_STOP_MESSAGE.submitted }
        : { target: open ? "draft" : "new" };
  return { ok: true, items, rev: card.data_rev, drafts, restore, ...(draftError ? { draftsError: "작성본 기록을 읽지 못했습니다." } : {}) };
}

export type RevertResult = { ok: true; message: string; data: Record<string, unknown>; rev: number; imageUrls: Record<string, string> } | { ok: false; message: string };

/**
 * 원장 「이 시점으로 되돌리기」 — 성과관리팀·관리자. 고른 이력 행의 after(그 수정 직후) 또는 before(가장 오래된 행의 수정 전) 카드 내용으로.
 * 카드 내용(cards.data·title·original_html)만 되돌리고 원본 배치·팀·본부·판·단계·고정 잠금은 그대로(2026-11-18 결정 1).
 * 판정은 lib/cards/revert.ts planRevert(현행화 뒤 시점·새 과제 등록 전·보관·식별 값·지금과 같음), 쓰기는 saveCard와 같은 규칙
 * (rev = 화면이 이력을 불러온 때의 원장 개정 번호 — 다르면 거절, 조건부 update로 1 올림, 이력은 합치지 않는 새 행, 저장 뒤 매칭 준비)
 */
export async function revertCard(uid: string, editId: number, side: RevertSide, rev: number): Promise<RevertResult> {
  const me = await requireRole(["pmo", "admin"], "/cards");
  if (!me) return { ok: false, message: "성과관리팀·관리자만 되돌릴 수 있습니다." };
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  if (!REVERT_SIDES.includes(side) || !Number.isSafeInteger(editId) || !Number.isSafeInteger(rev)) return { ok: false, message: "되돌릴 시점을 다시 골라 주세요." };
  const supabase = await createClient();
  const { data: row } = await supabase.from("cards").select("id, data, data_rev, status").eq("uid", String(uid)).maybeSingle();
  if (!row) return { ok: false, message: "카드를 찾을 수 없습니다." };
  if (row.status !== "active") return { ok: false, message: RETIRED };
  if (rev !== row.data_rev) return { ok: false, message: STALE_REVERT };
  const { data: pick } = await supabase.from("card_edits").select("id, edited_at, summary, before, after").eq("card_id", row.id).eq("id", editId).maybeSingle();
  if (!pick) return { ok: false, message: "이력을 찾을 수 없습니다. 수정 이력을 다시 열어 주세요." };
  // 고른 시점보다 뒤의 이력(요약만 — 현행화가 있으면 막음). 같은 시각은 뒤로 쳐 막는 쪽으로
  const { data: later, error: laterError } = await supabase.from("card_edits").select("id, summary").eq("card_id", row.id).gte("edited_at", pick.edited_at).neq("id", pick.id);
  if (laterError) return { ok: false, message: "이력을 읽지 못했습니다." };
  const plan = planRevert({ id: pick.id, at: pick.edited_at, summary: pick.summary, before: pick.before, after: pick.after }, side, later ?? [], { data: row.data });
  if (!plan.ok) return { ok: false, message: plan.reason };
  let html: string;
  try {
    html = renderCard(plan.data);
  } catch (e) {
    console.error("revertCard render", e);
    return { ok: false, message: "그 시점 내용을 원본 양식으로 그리지 못했습니다." };
  }
  const { data: updated, error } = await supabase
    .from("cards")
    .update({ data: plan.data, title: String(plan.data.title).trim(), original_html: html, data_rev: rev + 1, updated_by: me.id })
    .eq("id", row.id)
    .eq("data_rev", rev)
    .select("id, data_rev");
  if (error || !updated?.length) {
    console.error("revertCard update", error?.message ?? "0 rows");
    return { ok: false, message: STALE_REVERT };
  }
  // 이력: 늘 새 행(앞 행에 합치지 않음 — 뒤이은 자동 저장도 historyMergeable이 이 행에 합치지 않음)
  const { error: logError } = await supabase.from("card_edits").insert({ card_id: row.id, edited_by: me.id, before: row.data, after: plan.data, summary: plan.summary });
  if (logError) console.error("revertCard history", logError.message);
  await prepCardChanged(supabase, me.id, row.id, row.data, plan.data);
  revalidatePath("/cards");
  // 되돌린 내용에만 있는 그림(옛 현행화 그림 등)의 서명 주소 — 편집기가 처음 받은 주소에 더함
  const imageUrls = Object.fromEntries(await signedImageUrls(uid, html));
  return { ok: true, message: `${plan.summary.slice(plan.summary.indexOf(" ") + 1)}으로 되돌렸습니다.`, data: plan.data, rev: updated[0].data_rev as number, imageUrls };
}

export interface CardInspection {
  id: number;
  period: string;
  status: "draft" | "sent" | "acknowledged";
  result: InspectionResult;
  updatedAt: string;
}

/** 카드 옆 창 「점검」: 이 과제의 최근 월간 점검(부서 담당자는 보낸 것만 — RLS, 운영 알림·AI 정보는 빼고 줌 — forDept) */
export async function getCardInspections(uid: string): Promise<{ ok: boolean; items: CardInspection[]; message?: string }> {
  const me = await requireUser("/cards");
  const supabase = await createClient();
  const { data: card } = await supabase.from("cards").select("id").eq("uid", uid).maybeSingle();
  if (!card) return { ok: false, items: [], message: "카드를 찾을 수 없습니다." };
  const { data } = await supabase.from("inspections").select("id, period, status, result, updated_at").eq("card_id", card.id).order("period", { ascending: false }).limit(6);
  const shown = (raw: unknown) => (me.role === "dept_user" ? forDept(readResult(raw)) : readResult(raw));
  return { ok: true, items: (data ?? []).map((r) => ({ id: r.id, period: r.period, status: r.status, result: shown(r.result), updatedAt: r.updated_at })) };
}

/** 고정 영역(주요사업 Act·Plan·계량지표, 경영관리 전년도 환류·지적 및 개선방안·계량지표) 확정·풀기 — 성과관리팀·관리자. uids를 비우면 머리띠에서 고른 트랙의 아직 확정하지 않은(풀기면 확정된) 과제 모두 */
export async function setFixedLock(uids: string[], lock: boolean): Promise<{ ok: boolean; message?: string; count?: number }> {
  const me = await requireRole(["pmo", "admin"], "/cards");
  if (!me) return { ok: false, message: "성과관리팀·관리자만 확정합니다." };
  if (await previewWriteBlocked()) return { ok: false, message: PREVIEW_WRITE_MSG };
  const supabase = await createClient();
  let q = supabase.from("cards").update(lock ? { fixed_locked_at: new Date().toISOString(), fixed_locked_by: me.id } : { fixed_locked_at: null, fixed_locked_by: null });
  if (uids.length) q = q.in("uid", uids.slice(0, 200));
  else {
    if (!(await getCardTrack())) return { ok: false, message: CARD_TRACK_ONLY_MSG };
    // 일괄은 고른 트랙의 과제만(경영관리 평가단위 id는 MG-…) — 주요사업 원장의 「모두 확정」이 경영관리 카드까지 잠그지 않게
    q = (await getTrack()) === "경영관리" ? q.like("eval_unit_id", "MG-%") : q.not("eval_unit_id", "like", "MG-%");
    q = lock ? q.is("fixed_locked_at", null).eq("status", "active") : q.not("fixed_locked_at", "is", null);
  }
  const { data, error } = await q.select("id");
  if (error) return { ok: false, message: "바꾸지 못했습니다." };
  revalidatePath("/cards");
  revalidatePath("/my");
  if (lock && uids.length && !data?.length) return { ok: false, count: 0, message: "확정할 과제가 없습니다." };
  return { ok: true, count: data?.length ?? 0, message: `${data?.length ?? 0}개 과제 고정 영역을 ${lock ? "확정했습니다" : "풀었습니다"}.` };
}

