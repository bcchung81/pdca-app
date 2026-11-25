// 지표 초안 화면·내려받기의 순수 부분 — 읽기 전용 판정·초안 상태·분량 한 줄·더보기 메뉴·근거 재료·한글 내려받기 왕복(판형 없음/있음)·카드 내려받기 주소 불변.

import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { parse, validateHwpx } from "kordoc";
import { draftHrefs } from "../../../../components/evals/unit-hrefs.ts";
import type { EvalMaterialItem } from "../../../../components/evals/file-row";
import { AI_EXCLUDED_REASON } from "../../../../lib/evals/files.ts";
import { gongmunOverride, pageDefOf, readPageFormat } from "../../../../lib/evals/page-format.ts";
import { draftToKcaHwpx } from "../../../../lib/hwpx/generate.ts";
import type { Block } from "../../../../lib/reports/blocks.ts";
import { sectionMarkdown } from "../../../../lib/reports/section-md.ts";
import type { ReportSectionSpec } from "../../../../lib/reports/section.ts";
import { CONFIRMED_NOTE, VIEWER_NOTE, draftStateOf, guideHrefs, sourceFilesOfUnit, unitMenuOf, unitUiState, usedOfUnit, volumeLine } from "./derive.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const block = (b: Partial<Block> & Pick<Block, "kind">): Block => ({ label: "", title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", ...b });
const parts = [
  { key: "1.1.가", evalNo: 1, evalTitle: "더미 평가내용", themeNo: 1, themeTitle: "더미 대주제", mark: "가", title: "더미 절", story: "" as const, why: "" },
];
const spec = (extra: Partial<ReportSectionSpec> = {}): ReportSectionSpec => ({
  version: 3,
  card: { id: "경영관리0/SG-3", taskNo: "SG-3", title: "더미 지표" },
  business: { no: 1, name: "더미 지표" },
  task: { no: "SG-3", title: "더미 지표", bp: false },
  sub: { mark: "가", title: "더미 지표", markers: [] },
  rows: [],
  results: [],
  caption: "",
  blocks: [block({ kind: "bullets", label: "추진내용", items: ["가나기획팀이 더미 사업을 120건 운영함"] })],
  story: "",
  module: 1,
  mg: { indicator: "더미 지표", parts, at: ["1.1.가"] },
  ...extra,
});

test("읽기 전용 판정: 성과관리팀(보기만)·확정 중은 쓰기 단추가 없고, 평가담당·관리자는 확정 전에만 쓰기, 확정·풀기는 집필본·확정 여부에 따라", () => {
  assert.deepEqual(unitUiState({ canManage: false, confirmed: false, hasSpec: true }), { canWrite: false, canConfirm: false, canUnlock: false, note: VIEWER_NOTE });
  assert.deepEqual(unitUiState({ canManage: false, confirmed: true, hasSpec: true }), { canWrite: false, canConfirm: false, canUnlock: false, note: VIEWER_NOTE }, "성과관리팀은 확정을 풀 수도 없음");
  assert.deepEqual(unitUiState({ canManage: true, confirmed: false, hasSpec: true }), { canWrite: true, canConfirm: true, canUnlock: false, note: null });
  assert.deepEqual(unitUiState({ canManage: true, confirmed: false, hasSpec: false }), { canWrite: true, canConfirm: false, canUnlock: false, note: null }, "구성안만 있으면 확정 단추 없음(DB도 집필본이 있어야 확정)");
  assert.deepEqual(unitUiState({ canManage: true, confirmed: true, hasSpec: true }), { canWrite: false, canConfirm: false, canUnlock: true, note: CONFIRMED_NOTE });
});

test("초안 상태: 확정 > 집필 > 구성안 > 없음", () => {
  assert.equal(draftStateOf(null), "none");
  assert.equal(draftStateOf({ confirmed_at: null, has_spec: false, outline_status: null }), "none");
  assert.equal(draftStateOf({ confirmed_at: null, has_spec: false, outline_status: "draft" }), "outline");
  assert.equal(draftStateOf({ confirmed_at: null, has_spec: true, outline_status: "approved" }), "draft");
  assert.equal(draftStateOf({ confirmed_at: "2026-11-23T00:00:00Z", has_spec: true, outline_status: "approved" }), "confirmed");
});

test("분량 한 줄: 배정 쪽 기준(어림 / 배정), 판형이 있으면 「A4 기준」 + 출처·확인일 title, 집필본·쪽수가 없으면 없음", () => {
  assert.equal(volumeLine(null, 6, null), null);
  assert.equal(volumeLine(spec(), null, null), null);
  const plain = volumeLine(spec(), 6, null);
  assert.ok(plain && /^어림 [0-9.]+쪽 \/ 배정 6쪽$/.test(plain.text), plain?.text);
  assert.equal(plain.off, true, "한 블록뿐이라 6쪽 배정의 25% 밖(적음)");
  const fmt = readPageFormat({ paper: { name: "A4", widthMm: 210, heightMm: 297 }, margins: { top: 20, bottom: 20, left: 20, right: 20 }, body: { pt: 12, lineSpacingPct: 160 }, source: "더미 지침", asOf: "2026-11-01" });
  const withFmt = volumeLine(spec(), 6, fmt);
  assert.ok(withFmt?.text.startsWith("A4 기준 어림"), withFmt?.text);
  assert.match(withFmt?.title ?? "", /더미 지침/);
  assert.match(withFmt?.title ?? "", /2026-11-01/);
});

test("더보기 메뉴: 개조식 원고가 첫째, 화면 그대로(dom)는 판이 있을 때 둘째 — 지표 열쇠·실패 대체는 개조식, 카드 보기·보고서·사업 조판 항목은 없음", () => {
  const m = unitMenuOf({ unitId: "SG-3", hasSpec: true, version: "2026-11-23T00:00:00Z", guideHref: "/evals/SG-3?guide=1", settingsHref: "/evals/settings?tab=unit&open=SG-3" });
  assert.deepEqual(m.map((x) => x.label), ["HWPX(개조식)", "HWPX(화면 그대로)", "지표 작성 지침 보기", "지표 설정", "글꼴 안내"]);
  assert.equal(m[2].href, "/evals/SG-3?guide=1");
  assert.equal(m[0].href, "/evals/SG-3/hwpx");
  assert.equal(m[0].download, true);
  assert.equal(m[1].dom?.uid, "unit:SG-3");
  assert.equal(m[1].dom?.limitMm, null);
  assert.equal(m[1].dom?.fallback.href, "/evals/SG-3/hwpx");
  assert.deepEqual(unitMenuOf({ unitId: "SG-3", hasSpec: false, version: null, guideHref: "/g", settingsHref: "/x" }).map((x) => x.label), ["지표 작성 지침 보기", "지표 설정", "글꼴 안내"]);
  assert.deepEqual(unitMenuOf({ unitId: "SG-3", hasSpec: true, version: null, guideHref: "/g", settingsHref: "/x" }).map((x) => x.label), ["HWPX(개조식)", "지표 작성 지침 보기", "지표 설정", "글꼴 안내"], "초안 판이 없으면 화면 그대로 항목 없음");
});

test("지표 작성 지침 옆 창 주소: 같은 화면 ?guide=1, 돌아갈 주소(from)는 열 때·닫을 때 모두 이어 둠(앱 밖 주소는 버림)", () => {
  assert.deepEqual(guideHrefs("SG-3", null), { open: "/evals/SG-3?guide=1", close: "/evals/SG-3" });
  assert.deepEqual(guideHrefs("SG-3", "/evals?x=1"), { open: "/evals/SG-3?guide=1&from=%2Fevals%3Fx%3D1", close: "/evals/SG-3?from=%2Fevals%3Fx%3D1" });
  assert.deepEqual(guideHrefs("CE-5", "//evil.example"), { open: "/evals/CE-5?guide=1", close: "/evals/CE-5" });
});

test("한글 내려받기 주소: 카드(uuid)는 예전 /reports/cards/<uid>/… 그대로, 지표 열쇠는 /evals/<id>/…, 지표 꼴이 아닌 열쇠는 카드 쪽(전과 같음)", () => {
  const uid = "3f2b8c1e-5a4d-4e7a-9c3b-0a1b2c3d4e5f";
  assert.deepEqual(draftHrefs(uid), { copy: `/reports/cards/${uid}/html?for=hwpx`, post: `/reports/cards/${uid}/hwpx` });
  assert.deepEqual(draftHrefs("unit:SG-3"), { copy: "/evals/SG-3/html?for=hwpx", post: "/evals/SG-3/hwpx" });
  assert.deepEqual(draftHrefs("unit:MG-3"), { copy: "/reports/cards/unit:MG-3/html?for=hwpx", post: "/reports/cards/unit:MG-3/hwpx" });
});

const item = (id: string, unitId: string | null, extra: Partial<EvalMaterialItem> = {}): EvalMaterialItem => ({
  id,
  unitId,
  fileName: `${id}.pdf`,
  bytes: 1000,
  docType: 1,
  isEvidence: true,
  evidenceEffective: true,
  evalNo: 0,
  edition: null,
  asOf: null,
  scanned: false,
  sensitive: false,
  aiExcluded: false,
  parseStatus: "parsed",
  parseError: null,
  chars: 500,
  createdAt: "2026-11-01T00:00:00Z",
  url: null,
  ...extra,
});

test("근거 재료: 이 지표 파일은 cardFiles, 평가구분 공통은 reportFiles(다른 지표 파일은 안 보임), 읽기 실패 파일은 고를 수 없음, 지난 초안이 쓴 자료만 used에", () => {
  const items = [item("a", "SG-3"), item("b", null), item("c", "SG-4"), item("d", "SG-3", { parseStatus: "failed", parseError: "읽지 못함" })];
  const f = sourceFilesOfUnit(items, "SG-3");
  assert.deepEqual(f.cardFiles.map((x) => x.id), ["a", "d"]);
  assert.deepEqual(f.reportFiles.map((x) => x.id), ["b"]);
  assert.equal(f.cardFiles[1].attachable, false);
  assert.equal(usedOfUnit(null, "t", f), null);
  assert.equal(usedOfUnit(spec(), "t", f), null, "근거 목록(sources)이 없으면 null — 모두 넣음");
  const used = usedOfUnit(spec({ sources: [{ kind: "eval", id: "a", name: "a.pdf" }, { kind: "eval", id: "b", name: "b.pdf" }, { kind: "eval", id: "zzz", name: "다른 지표 파일" }] as any }), "2026-11-23T00:00:00Z", f);
  assert.deepEqual(used, { card: ["a"], report: ["b"], at: "2026-11-23T00:00:00Z" });
});

test("근거 재료: 「AI에 보내지 않음」 파일은 고를 수 없고 이유가 보임(지표·공통 모두), 민감 표시는 그대로 고름 — 켠 파일이 없으면 지금과 같음", () => {
  const f = sourceFilesOfUnit([item("a", "SG-3", { aiExcluded: true, isEvidence: false }), item("b", null, { aiExcluded: true, parseStatus: "failed", parseError: "읽지 못함" }), item("c", "SG-3", { sensitive: true })], "SG-3");
  assert.deepEqual(f.cardFiles.map((x) => [x.id, x.attachable, x.parseError]), [["a", false, AI_EXCLUDED_REASON], ["c", true, null]]);
  assert.deepEqual(f.reportFiles.map((x) => [x.id, x.attachable, x.parseError]), [["b", false, AI_EXCLUDED_REASON]]);
  const plain = sourceFilesOfUnit([item("a", "SG-3")], "SG-3").cardFiles[0];
  assert.deepEqual(plain, { id: "a", fileName: "a.pdf", bytes: 1000, url: null, createdAt: "2026-11-01T00:00:00Z", attachable: true, parseError: null, chars: 500 });
});

/** HWPX 안 첫 구역 XML(여백 값 확인용) */
async function sectionXml(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  return zip.file("Contents/section0.xml")!.async("string");
}

test("지표 초안 → 개조식 원고 → 한글 파일 → 다시 읽기: 판형 없음(KCA 그대로)과 판형 있음(여백·글자 덮어씀) 둘 다 글이 남고 validateHwpx 통과", async () => {
  const s = spec();
  const { md, warnings } = sectionMarkdown(s);
  assert.deepEqual(warnings, []);
  assert.match(md, /더미 사업을 120건 운영함/);

  const plain = await draftToKcaHwpx(md, gongmunOverride({}));
  const fmt = readPageFormat({ paper: { name: "A4", widthMm: 210, heightMm: 297 }, margins: { top: 20, bottom: 20, left: 30, right: 30, header: 10, footer: 10 }, body: { pt: 12, lineSpacingPct: 160 } });
  assert.ok(gongmunOverride(fmt) && pageDefOf(fmt), "판형 값이 있으면 덮어쓰기·쪽 정의가 나옴");
  const custom = await draftToKcaHwpx(md, gongmunOverride(fmt));
  for (const bytes of [plain.bytes, custom.bytes]) {
    const v: any = await (validateHwpx as any)(Buffer.from(bytes));
    assert.equal(v.ok, true, JSON.stringify(v.issues));
    const back: any = await parse(Buffer.from(bytes));
    assert.ok(back.success);
    assert.ok(back.markdown.includes("더미 사업을 120건 운영함"), "되읽은 글에 본문이 남음");
  }
  assert.notEqual(await sectionXml(plain.bytes), await sectionXml(custom.bytes), "판형이 있으면 쪽 설정·글자 크기가 달라짐");
  const again = await draftToKcaHwpx(md, gongmunOverride({}));
  assert.equal(await sectionXml(again.bytes), await sectionXml(plain.bytes), "판형이 없으면 늘 같은 출력(KCA 양식 그대로)");
});
