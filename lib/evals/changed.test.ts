import assert from "node:assert/strict";
import { test } from "node:test";
import { CHANGED_HEAD, type UnitNow, changedLines, evItemsMeta, isUploadedLine } from "./changed.ts";
import type { ReportSectionSpec } from "../reports/section.ts";
import { warningLevel } from "../reports/warning-levels.ts";

/** 쓸 때 근거를 남긴 더미 초안(파일 2·원장 2·쪽 6·지침 해시 둘) */
const spec = (over: Partial<ReportSectionSpec> = {}) =>
  ({
    sources: [
      { kind: "eval", id: "f1", name: "더미 결과.hwpx", stamp: "v1#100" },
      { kind: "eval", id: "f2", name: "더미 공통.pdf", stamp: "v1#50" },
      { kind: "lens", id: "ev/SG-91/criteria/def", name: "평가 기준 · 지표정의" },
    ],
    ev: { cards: [{ id: "c1", rev: 3 }, { id: "c2", rev: 0, evalNo: 2 }], pages: 6, guides: { kind: "aaaa1111", unit: "" } },
    ...over,
  }) as unknown as ReportSectionSpec;

const same: UnitNow = {
  files: [
    { id: "f1", name: "더미 결과.hwpx", stamp: "v1#100" },
    { id: "f2", name: "더미 공통.pdf", stamp: "v1#50" },
  ],
  ledgers: [
    { id: "c1", taskNo: "1-가", title: "더미 주요사업 과제", dataRev: 3 },
    { id: "c2", taskNo: "3-1", title: "더미 경영관리 과제", dataRev: 0 },
  ],
  pages: 6,
  guides: { kind: "aaaa1111", unit: "" },
};

test("재료 바뀜: 지금 값이 쓸 때와 같으면 알림 없음 · 근거 기록(spec.ev)이 없는 초안은 대조하지 않음", () => {
  assert.deepEqual(changedLines(spec(), same), []);
  assert.deepEqual(changedLines(spec({ ev: undefined }), { ...same, files: [], ledgers: [], pages: 1 }), []);
});

test("재료 바뀜: 갈래마다 한 줄(지운 파일 → 다시 읽은 파일 → 원장 고침 → 매칭 빠짐 → 새 매칭 → 쪽수 → 공통 지침 → 지표 지침)", () => {
  const now: UnitNow = {
    files: [{ id: "f1", name: "더미 결과.hwpx", stamp: "v2#120" }],
    ledgers: [
      { id: "c1", taskNo: "1-가", title: "더미 주요사업 과제", dataRev: 5 },
      { id: "c3", taskNo: "9-9", title: "아주 긴 더미 과제 이름이 스물네 자를 훌쩍 넘어 잘리는 경우", dataRev: 1 },
    ],
    pages: 8,
    guides: { kind: "bbbb2222", unit: "cccc3333" },
  };
  assert.deepEqual(changedLines(spec(), now), [
    "재료 바뀜: 근거 파일 1건이 지워졌습니다 — 「더미 공통.pdf」(다시 셀 때 그 파일의 숫자는 근거에서 빠짐).",
    "재료 바뀜: 근거 파일 1건을 집필 뒤 다시 읽었습니다 — 「더미 결과.hwpx」(읽은 글이 달라졌을 수 있음).",
    "재료 바뀜: 집필 뒤 원장이 고쳐진 매칭 과제 1건 — 1-가 더미 주요사업 과제(판 3 → 5).",
    "재료 바뀜: 집필 때 쓴 매칭 과제 1건이 지금 확정 매칭에 없습니다(매칭을 풀었거나 과제를 보관함).",
    "재료 바뀜: 집필 뒤 새로 확정한 매칭 과제 1건이 초안에 없습니다 — 9-9 아주 긴 더미 과제 이름이 스물네 자를 훌쩍….",
    "재료 바뀜: 배정 쪽수가 6쪽에서 8쪽으로 바뀌었습니다.",
    "재료 바뀜: 평가구분 공통 지침이 집필 뒤 바뀌었습니다.",
    "재료 바뀜: 지표 작성 지침이 집필 뒤 바뀌었습니다.",
  ]);
});

test("재료 바뀜: 쓸 때 기록이 없는 칸(읽은 판·쪽수·지침 해시)은 그 갈래를 건너뜀 · 쪽수가 비면 「없음」", () => {
  const bare = spec({ sources: [{ kind: "eval", id: "f1", name: "더미 결과.hwpx" }] as ReportSectionSpec["sources"], ev: { cards: [] } });
  const now: UnitNow = { files: [{ id: "f1", name: "더미 결과.hwpx", stamp: "v9#1" }], ledgers: [], pages: 3, guides: { kind: "x", unit: "y" } };
  assert.deepEqual(changedLines(bare, now), []);
  assert.deepEqual(changedLines(spec(), { ...same, pages: null }), ["재료 바뀜: 6쪽이던 배정 쪽수가 없어졌습니다."]);
});

test("재료 바뀜: 같은 과제 id가 근거에 두 번 있어도 한 번만 셈 · 이름이 여섯 건 넘으면 「외 N건」", () => {
  const dup = spec({ ev: { cards: [{ id: "c1", rev: 1 }, { id: "c1", rev: 1 }] } });
  const ledgers = ["c1", "n1", "n2", "n3", "n4", "n5", "n6"].map((id, i) => ({ id, taskNo: `${i}-가`, title: "더미", dataRev: 1 }));
  assert.deepEqual(changedLines(dup, { ...same, ledgers }), ["재료 바뀜: 집필 뒤 새로 확정한 매칭 과제 6건이 초안에 없습니다 — 1-가 더미 · 2-가 더미 · 3-가 더미 · 4-가 더미 · 5-가 더미 외 1건."]);
});

test("재료 바뀜: 근거 파일을 AI 제외로 바꾸면 지움과 구분한 한 줄(다시 읽음 줄에는 넣지 않음), 지운 파일 줄 다음 · 안 바꾸면 알림 없음", () => {
  const files = [{ id: "f1", name: "더미 결과(이름 바꿈).hwpx", stamp: "v2#120", aiExcluded: true }];
  assert.deepEqual(changedLines(spec(), { ...same, files }), [
    "재료 바뀜: 근거 파일 1건이 지워졌습니다 — 「더미 공통.pdf」(다시 셀 때 그 파일의 숫자는 근거에서 빠짐).",
    "재료 바뀜: 근거 파일 1건이 AI 제외로 바뀌었습니다 — 「더미 결과(이름 바꿈).hwpx」(다음 요청에 넣지 않고, 다시 셀 때 그 파일의 숫자는 근거에서 빠짐).",
  ]);
  assert.deepEqual(changedLines(spec(), { ...same, files: same.files.map((f) => ({ ...f, aiExcluded: false })) }), []);
});

test("재료 바뀜: 근거 파일이 이 지표 범위에서 빠지면 한 줄(AI 제외 줄 다음·다시 읽음 줄에는 넣지 않음), AI 제외이기도 하면 AI 제외 줄에만 · 범위 안이면 알림 없음", () => {
  const files = [
    { id: "f1", name: "더미 결과.hwpx", stamp: "v2#120", outOfScope: true },
    { id: "f2", name: "더미 공통.pdf", stamp: "v1#50", outOfScope: true, aiExcluded: true },
  ];
  assert.deepEqual(changedLines(spec(), { ...same, files }), [
    "재료 바뀜: 근거 파일 1건이 AI 제외로 바뀌었습니다 — 「더미 공통.pdf」(다음 요청에 넣지 않고, 다시 셀 때 그 파일의 숫자는 근거에서 빠짐).",
    "재료 바뀜: 근거 파일 1건이 이 지표 범위에서 빠졌습니다 — 「더미 결과.hwpx」(다음 요청에 넣지 않고, 다시 셀 때 그 파일의 숫자는 근거에서 빠짐).",
  ]);
  assert.deepEqual(changedLines(spec(), { ...same, files: same.files.map((f) => ({ ...f, outOfScope: false })) }), []);
});

test("재료 바뀜: 참고 등급(초안을 막지 않음)", () => {
  assert.equal(warningLevel(`${CHANGED_HEAD}: 지표 작성 지침이 집필 뒤 바뀌었습니다.`), "info");
});

test("재료 바뀜: 평가내용별 대주제·쪽 — 쓸 때 기록(spec.ev.items)과 지금 값이 다르면 갈래마다 한 줄(쪽수 뒤·지침 앞), 기록이 없는 옛 초안·지금 값이 없으면 견주지 않음", () => {
  const items = evItemsMeta([
    { no: 1, pages: 3, themes: ["추진 배경", " 추진성과 ", ""] },
    { no: 2, pages: null, themes: [] },
  ]);
  assert.deepEqual(items, [{ no: 1, pages: 3, themes: ["추진 배경", "추진성과"] }, { no: 2, themes: [] }], "빈 대주제는 빼고 쪽이 없으면 열쇠 없음");
  const withItems = spec({ ev: { cards: [{ id: "c1", rev: 3 }, { id: "c2", rev: 0, evalNo: 2 }], pages: 6, guides: { kind: "aaaa1111", unit: "" }, items } } as Partial<ReportSectionSpec>);
  assert.deepEqual(changedLines(withItems, { ...same, items }), [], "같으면 없음");
  const now = evItemsMeta([
    { no: 1, pages: 2.5, themes: ["추진성과", "추진 배경"] },
    { no: 2, pages: 3, themes: ["새 대주제"] },
  ]);
  assert.deepEqual(changedLines(withItems, { ...same, pages: 5, guides: { kind: "bbbb2222", unit: "" }, items: now }), [
    "재료 바뀜: 배정 쪽수가 6쪽에서 5쪽으로 바뀌었습니다.",
    "재료 바뀜: 평가내용 1·2의 대주제가 집필 뒤 바뀌었습니다(구성안을 다시 짜면 새 대주제로 나눔).",
    "재료 바뀜: 평가내용별 쪽이 집필 뒤 바뀌었습니다 — 평가내용 1 3쪽 → 2.5쪽 · 평가내용 2 없음 → 3쪽.",
    "재료 바뀜: 평가구분 공통 지침이 집필 뒤 바뀌었습니다.",
  ]);
  // 순서만 바뀐 대주제도 바뀜, 이름 앞뒤 공백만 다른 것은 같음
  assert.equal(changedLines(withItems, { ...same, items: evItemsMeta([{ no: 1, pages: 3, themes: ["추진성과", "추진 배경"] }, { no: 2, pages: null, themes: [] }]) }).length, 1);
  assert.deepEqual(changedLines(withItems, { ...same, items: evItemsMeta([{ no: 1, pages: 3, themes: [" 추진 배경", "추진성과 "] }, { no: 2, pages: null, themes: [] }]) }), []);
  // 옛 초안(items 기록 없음)은 지금 값이 달라도 알리지 않음 · 지금 값을 못 읽었으면(items 없음) 견주지 않음 · 한쪽에만 있는 번호는 건너뜀
  assert.deepEqual(changedLines(spec(), { ...same, items: now }), []);
  assert.deepEqual(changedLines(withItems, same), []);
  assert.deepEqual(changedLines(withItems, { ...same, items: [{ no: 1, pages: 3, themes: ["추진 배경", "추진성과"] }, { no: 3, themes: ["x"] }] }), []);
  for (const l of changedLines(withItems, { ...same, items: now })) assert.equal(warningLevel(l), "info", l);
});

test("재료 바뀜: 집필 뒤 올린 파일(범위 안·숫자 근거·근거 목록 밖·초안 뒤) — 「자료 반영 고치기」 안내 한 줄, 참고 등급", () => {
  const uploads = [
    { id: "f1", name: "더미 결과.hwpx", createdAt: "2026-11-20T00:00:00Z", evidence: true }, // 근거 목록에 있음 — 뺌
    { id: "f3", name: "더미 새 실적.xlsx", createdAt: "2026-11-20T00:00:00Z", evidence: true },
    { id: "f4", name: "더미 계획.hwpx", createdAt: "2026-11-20T00:00:00Z", evidence: false }, // 숫자 근거 아님 — 뺌
    { id: "f5", name: "더미 옛 실적.pdf", createdAt: "2026-11-01T00:00:00Z", evidence: true }, // 초안 앞 — 뺌
  ];
  const lines = changedLines(spec(), { ...same, uploads, draftAt: "2026-11-10T00:00:00Z" });
  assert.deepEqual(lines, ["재료 바뀜: 집필 뒤 올린 파일 1건 — 「자료 반영 고치기」로 반영합니다: 「더미 새 실적.xlsx」."]);
  assert.ok(isUploadedLine(lines[0]));
  assert.equal(warningLevel(lines[0]), "info");
  assert.ok(!isUploadedLine("재료 바뀜: 근거 파일 1건이 지워졌습니다"));
  // 초안 시각이나 파일 목록이 없으면 그 갈래를 건너뜀
  assert.deepEqual(changedLines(spec(), { ...same, uploads }), []);
  assert.deepEqual(changedLines(spec(), { ...same, draftAt: "2026-11-10T00:00:00Z" }), []);
});

test("재료 바뀜: 쓸 때 남긴 숫자 근거 여부(evidence)가 지금 칸 판정과 다르면 한 줄(다시 읽음 줄 다음) — 근거 → 근거 아님 · 근거 아님 → 근거, 기록 없는 옛 초안은 알리지 않음, AI 제외 줄과 겹치면 그 줄만", () => {
  const recorded = spec({
    sources: [
      { kind: "eval", id: "f1", name: "더미 결과.hwpx", stamp: "v1#100", evidence: true },
      { kind: "eval", id: "f2", name: "더미 공통.pdf", stamp: "v1#50", evidence: false },
    ] as ReportSectionSpec["sources"],
  });
  const now = (e1: boolean, e2: boolean, over: Partial<UnitNow["files"][number]> = {}): UnitNow => ({ ...same, files: [{ ...same.files[0], evidence: e1, ...over }, { ...same.files[1], evidence: e2 }] });
  assert.deepEqual(changedLines(recorded, now(true, false)), [], "그대로면 알림 없음");
  assert.deepEqual(changedLines(recorded, now(false, false)), ["재료 바뀜: 근거 파일 1건의 숫자 근거 여부가 집필 뒤 바뀌었습니다(다시 셀 때 그 파일의 숫자가 근거에서 빠지거나 더해짐) — 「더미 결과.hwpx」(근거 → 근거 아님)."]);
  assert.deepEqual(changedLines(recorded, now(true, true)), ["재료 바뀜: 근거 파일 1건의 숫자 근거 여부가 집필 뒤 바뀌었습니다(다시 셀 때 그 파일의 숫자가 근거에서 빠지거나 더해짐) — 「더미 공통.pdf」(근거 아님 → 근거)."]);
  const both = changedLines(recorded, { ...now(false, true, { stamp: "v2#120" }) });
  assert.deepEqual(both, [
    "재료 바뀜: 근거 파일 1건을 집필 뒤 다시 읽었습니다 — 「더미 결과.hwpx」(읽은 글이 달라졌을 수 있음).",
    "재료 바뀜: 근거 파일 2건의 숫자 근거 여부가 집필 뒤 바뀌었습니다(다시 셀 때 그 파일의 숫자가 근거에서 빠지거나 더해짐) — 「더미 결과.hwpx」(근거 → 근거 아님) · 「더미 공통.pdf」(근거 아님 → 근거).",
  ]);
  assert.ok(both.every((l) => warningLevel(l) === "info"));
  // 기록 없는 옛 초안(spec() 기본 — evidence 없음)은 지금 값이 무엇이든 알리지 않음
  assert.deepEqual(changedLines(spec(), now(false, true)), []);
  // AI 제외로 바뀐 파일은 AI 제외 줄에만
  assert.deepEqual(changedLines(recorded, now(false, false, { aiExcluded: true })), ["재료 바뀜: 근거 파일 1건이 AI 제외로 바뀌었습니다 — 「더미 결과.hwpx」(다음 요청에 넣지 않고, 다시 셀 때 그 파일의 숫자는 근거에서 빠짐)."]);
});
