// 집필 뒤 첨부가 바뀜 칩(lib/reports/draft-changed.ts) — 지워진 근거 파일·초안 뒤 올라온 파일, 문구·참고 등급
import assert from "node:assert/strict";
import { test } from "node:test";
import { type NowFile, draftFileChangeLabel, draftFileChanges } from "./draft-changed.ts";
import { warningLevel } from "./warning-levels.ts";

const AT = "2026-11-20T00:00:00Z";
const f = (id: string, createdAt: string, over: Partial<NowFile> = {}): NowFile => ({ id, name: `${id}.hwpx`, createdAt, attachable: true, ...over });
const sources = [
  { kind: "card", id: "c1", name: "가짜 실적.hwpx" },
  { kind: "card", id: "c2", name: "지운 자료.pdf" },
  { kind: "report", id: "r1", name: "가짜 추가자료.pdf" },
  { kind: "prior", id: "p1", name: "2025 절" },
  { kind: "biz", id: "주요사업1/1-가", name: "주요사업 초안" },
];

test("바뀐 것이 없으면 칩 없음 · 근거 목록이 없는 옛 초안·초안 시각이 없으면 대조하지 않음", () => {
  const same = { sources: sources.filter((s) => s.id !== "c2"), at: AT, card: [f("c1", "2026-11-01T00:00:00Z")], report: [f("r1", "2026-11-01T00:00:00Z")] };
  assert.deepEqual(draftFileChanges(same), { gone: [], added: [] });
  assert.equal(draftFileChangeLabel(draftFileChanges(same)), null);
  assert.deepEqual(draftFileChanges({ ...same, sources: undefined, card: [f("new", "2026-11-21T00:00:00Z")] }), { gone: [], added: [] });
  assert.deepEqual(draftFileChanges({ ...same, at: null, card: [] }), { gone: [], added: [] });
});

test("지워진 근거 파일(card·report만 — 전년 절·주요사업 초안은 아님)과 초안 뒤 올라온 파일: 시각은 초안 시각보다 뒤(같으면 아님), 이미 근거에 있는 것·못 읽은 것은 안 셈", () => {
  const c = draftFileChanges({
    sources,
    at: AT,
    card: [f("c1", "2026-11-21T00:00:00Z"), f("c9", "2026-11-21T00:00:00Z"), f("c8", AT), f("c7", "2026-11-21T00:00:00Z", { attachable: false })],
    report: [f("r9", "2026-11-22T00:00:00Z")],
  });
  assert.deepEqual(c, { gone: ["지운 자료.pdf", "가짜 추가자료.pdf"], added: ["c9.hwpx", "r9.hwpx"] });
  assert.deepEqual(draftFileChanges({ sources, at: AT, card: [f("c1", AT), f("c2", AT)], report: null }), { gone: [], added: [] }, "보고서를 못 읽으면(준비 전·권한 밖) 추가자료는 견주지 않음");
});

test("칩 글·title: 평가구분 화면과 같은 「재료 바뀜」 머리, 이름 앞 5개 + 「외 N건」, 참고 등급", () => {
  const l = draftFileChangeLabel({ gone: ["가.pdf"], added: ["1.pdf", "2.pdf", "3.pdf", "4.pdf", "5.pdf", "6.pdf"] })!;
  assert.equal(l.text, "재료 바뀜 — 지워진 파일 1 · 새 파일 6");
  assert.equal(l.title, "근거 파일 1건이 지워졌습니다 — 「가.pdf」(다시 셀 때 그 파일의 숫자는 근거에서 빠짐).\n초안 뒤 올라온 파일 6건이 초안에 없습니다 — 「1.pdf」 · 「2.pdf」 · 「3.pdf」 · 「4.pdf」 · 「5.pdf」 외 1건(다시 집필하거나 「자료 반영 고치기」로 넣음).");
  assert.equal(draftFileChangeLabel({ gone: [], added: ["가.pdf"] })!.text, "재료 바뀜 — 새 파일 1");
  assert.equal(warningLevel(`재료 바뀜: ${l.title}`), "info");
});
