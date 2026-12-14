// 경평 초안 최종본 규칙(lib/reports/final-rules.ts) 시험 — 잠금 문구가 DB 트리거 글과 같음, 올릴 파일 이름·저장 경로 검사, 그림 폴더, 내려받기 머리,
// 그리고 초안 저장(draft-store.ts)이 DB의 최종본 잠금 오류를 그 문구의 conflict로 돌려주는지(경합 — 서버 확인 뒤 최종본이 올라감)

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FINAL_DRAFT_LOCKED_MSG, FINAL_SUBMIT_LOCKED_MSG, finalDownloadHeaders, finalExtOf, finalImageFolder, isFinalLockError, isFinalPath } from "./final-rules.ts";
import { saveDraftRow, saveOutlineSide } from "./draft-store.ts";
import { finalReferenced } from "../storage/orphans.ts";

const UID = "00000000-0000-4000-8000-0000000000b1";
const UP = "11111111-2222-4333-8444-555555555555";

test("잠금 문구는 마이그레이션 트리거 글과 글자까지 같음(20261214100000)", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261214100000_card_report_finals.sql", import.meta.url), "utf8");
  assert.ok(sql.includes(`raise exception '${FINAL_DRAFT_LOCKED_MSG}'`));
  assert.ok(sql.includes(`raise exception '${FINAL_SUBMIT_LOCKED_MSG}'`));
  assert.equal(isFinalLockError(`${FINAL_DRAFT_LOCKED_MSG}`), true);
  assert.equal(isFinalLockError(`ERROR: ${FINAL_DRAFT_LOCKED_MSG} (P0001)`), true);
  assert.equal(isFinalLockError("제출한 보고서의 과제입니다 — 제출을 취소한 뒤 고칠 수 있습니다"), false);
  assert.equal(isFinalLockError(undefined), false);
});

test("올릴 파일 이름: .hwpx·.hwp(대소문자 무시)만 형식으로", () => {
  assert.equal(finalExtOf("최종본.hwpx"), "hwpx");
  assert.equal(finalExtOf("최종본.HWP "), "hwp");
  assert.equal(finalExtOf("최종본.hwp.pdf"), null);
  assert.equal(finalExtOf("최종본.hwpxx"), null);
  assert.equal(finalExtOf("hwpx"), null);
});

test("저장 경로: {uid}/{uuid}.{hwpx|hwp}만 — 다른 카드·상위 경로·그림 폴더·다른 확장자 거절", () => {
  assert.equal(isFinalPath(UID, `${UID}/${UP}.hwpx`), true);
  assert.equal(isFinalPath(UID, `${UID}/${UP}.hwp`), true);
  assert.equal(isFinalPath(UID, `${UID}/${UP}.pdf`), false);
  assert.equal(isFinalPath(UID, `${UID}/${UP}`), false);
  assert.equal(isFinalPath(UID, `${UID}/${UP}/hwp-0123456789abcdef.png`), false);
  assert.equal(isFinalPath(UID, `${UID}/../${UP}.hwpx`), false);
  assert.equal(isFinalPath(UID, `${UP}/${UP}.hwpx`), false);
  assert.equal(isFinalPath("../x", `../x/${UP}.hwpx`), false);
});

test("그림 폴더 = 원본 경로에서 확장자 뺀 것 — 저장소 정리(finalReferenced)가 참조로 보는 자리와 같음", () => {
  const path = `${UID}/${UP}.hwpx`;
  const folder = finalImageFolder(path);
  assert.equal(folder, `${UID}/${UP}`);
  const ref = finalReferenced([path]);
  assert.equal(ref(`${folder}/hwp-0123456789abcdef.png`), true);
  assert.equal(ref(path), true);
});

test("내려받기 머리: 형식별 종류·원래 이름(UTF-8)·저장 안 함", () => {
  const h = finalDownloadHeaders("hwpx", "1-가 최종.hwpx");
  assert.equal(h["content-type"], "application/hwp+zip");
  assert.equal(h["cache-control"], "private, no-store");
  assert.ok(h["content-disposition"].startsWith("attachment; "));
  assert.ok(h["content-disposition"].includes(`filename*=UTF-8''${encodeURIComponent("1-가 최종.hwpx")}`));
  assert.equal(finalDownloadHeaders("hwp", "a.hwp")["content-type"], "application/x-hwp");
});

/** update·insert가 늘 같은 DB 오류를 내는 가짜 클라이언트 */
function errorDb(message: string, code = "P0001") {
  const fail = { data: null, error: { message, code } };
  const chain: Record<string, unknown> = {};
  for (const k of ["eq", "setHeader"]) chain[k] = () => chain;
  chain.select = async () => fail;
  chain.maybeSingle = async () => ({ data: { updated_at: "t0", outline: null, outline_status: null, outline_at: null, outline_approved_at: null, outline_approved_by: null }, error: null });
  return { from: () => ({ update: () => chain, insert: () => ({ select: async () => fail }), select: () => chain }) } as never;
}

test("초안 저장: DB가 활성 최종본으로 거절하면 최종본 문구의 conflict(덮지 않음), 다른 DB 오류는 예전처럼 오류", async () => {
  const key = { cardId: "card-b1", year: 2026 };
  const want = { ok: false, conflict: true, message: FINAL_DRAFT_LOCKED_MSG };
  assert.deepEqual(await saveDraftRow(errorDb(FINAL_DRAFT_LOCKED_MSG), key, { spec: {} }, "t0"), want);
  assert.deepEqual(await saveDraftRow(errorDb(FINAL_DRAFT_LOCKED_MSG), key, { spec: {} }, null), want);
  assert.deepEqual(await saveOutlineSide(errorDb(FINAL_DRAFT_LOCKED_MSG), key, { outline: {} }, "t0", "x"), want);
  assert.deepEqual(await saveDraftRow(errorDb("permission denied"), key, { spec: {} }, "t0"), { ok: false, conflict: false, message: "permission denied" });
});
