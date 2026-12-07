// 평가구분 「한 권」 한글 내려받기 표지 없는 사본(kind-copy.ts) 시험 — 합성 초안만(기관 원문·실명 없음).
// 지키는 것: 묶음 = 지표마다 하나·지표 순서(sort, 같으면 지표 id), 묶음 = 지표 이름 띠 + 지표 하나 사본과 같은 본문(sectionBodyHtml(spec, [], { repeats: false }) 그대로) ·
// 초안 없는·모양 검사에 걸린 지표는 띠 + 자리만(빼지 않음)·그 수를 셈 · 검토 표지 없음 ·
// 판: 같은 재료 같은 값, 지표 하나의 초안 판·지표 추가·이름·순서가 바뀌면 다른 값, 초안 글만 바뀌고 판이 같으면 같은 값(판 = 지표별 판 묶음) ·
// 문서: CSP meta 맨 앞·판 meta·바깥 틀 표지(폭 = 쪽 본문)·묶음마다 break-before: page·글꼴 표지 스크립트

import assert from "node:assert/strict";
import { test } from "node:test";
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Block } from "../reports/blocks.ts";
import { REPORT_DOC_CSP_META } from "../reports/doc-csp.ts";
import { DRAFT_VERSION_META } from "../reports/dom-hwpx/policy.ts";
import { REPORT_DOC_SCRIPT, sectionBodyHtml } from "../reports/section-html.ts";
import { type KindCopyUnit, kindCopy, kindCopyDocument, kindCopyVersion, orderUnits, unitBand } from "./kind-copy.ts";
import { KIND_COPY_FRAME_ATTR } from "./kind-volume.ts";

const B = (kind: Block["kind"], label: string, over: Partial<Block> = {}): Block => ({ kind, label, title: "", variant: "", text: "", items: [], cells: [], rows: [], series: [], badge: "", ...over });
/** 지표 초안 꼴(경영관리와 같은 3단 — 평가내용 → 대주제 → 절) */
const spec = (id: string, title: string, text = "추진 내용 12건"): any => ({
  version: 3,
  card: { id: "", taskNo: id, title: "지표" },
  sub: { mark: "", title: "지표", markers: [] },
  business: { no: 0, name: "" },
  task: { no: id, title: "지표", bp: false },
  rows: [],
  blocks: [B("bullets", "추진내용", { items: [text] })],
  results: [],
  caption: "",
  module: 1,
  mg: { indicator: "지표", parts: [{ key: "1.1.가", evalNo: 1, evalTitle: "평가내용 1 제목", themeNo: 1, themeTitle: "대주제", mark: "가", title }], at: ["1.1.가"] },
});
const unit = (id: string, sort: number, draft: KindCopyUnit["draft"], over: Partial<KindCopyUnit> = {}): KindCopyUnit => ({ id, sort, officialNo: id.replace(/^SG-/, ""), name: `지표 ${id}`, draft, ...over });
const at = "2026-12-01T00:00:00+00:00";

const REVIEW_MARKS = [/k-unv/, /k-rep/, /href=/, /k-paper/];

test("묶음: 지표마다 하나·지표 순서, 띠 + 지표 하나 사본과 같은 본문, 초안 없는·걸린 지표는 자리만", () => {
  const units = [
    unit("SG-3", 3, { spec: spec("SG-3", "셋째 절"), updatedAt: at }),
    unit("SG-1", 1, { spec: spec("SG-1", "첫 절"), updatedAt: at }),
    unit("SG-2", 2, null),
    unit("SG-10", 3, { spec: { ...spec("SG-10", "걸린 절"), results: "깨짐" }, updatedAt: at }),
  ];
  const copy = kindCopy(units);
  assert.equal(copy.groups.length, 4, "초안 없는 지표도 빼지 않음");
  assert.equal(copy.drafts, 2);
  assert.deepEqual(copy.missing, ["SG-2", "SG-10"]);
  assert.match(copy.groups[0], /ev-copy__band">1 지표 SG-1</);
  assert.match(copy.groups[1], /ev-copy__band">2 지표 SG-2</);
  assert.match(copy.groups[1], /ev-copy__none">초안 없음</);
  assert.match(copy.groups[0], /첫 절/);
  assert.match(copy.groups[2], /셋째 절/, "같은 sort면 지표 id 순서(SG-3 < SG-10)");
  assert.match(copy.groups[3], /ev-copy__none">초안을 그리지 못함</);
  // 본문은 지표 하나 사본(sectionDocument(spec, [], meta, { repeats: false }))과 같은 렌더러·인자
  assert.ok(copy.groups[0].includes(sectionBodyHtml(spec("SG-1", "첫 절"), [], { repeats: false })));
  for (const re of REVIEW_MARKS) assert.doesNotMatch(copy.groups.join(""), re, `사본에 ${re}`);
  assert.equal(kindCopy([unit("SG-1", 1, null)]).drafts, 0, "초안이 하나도 없으면 0(라우트가 404)");
});

test("순서·띠: sort, 같으면 지표 id(compareUnitId) · 공식 번호가 없으면 이름만", () => {
  const ids = orderUnits([unit("SG-10", 1, null), unit("SG-9", 1, null), unit("SG-2", 0, null)]).map((u) => u.id);
  assert.deepEqual(ids, ["SG-2", "SG-9", "SG-10"]);
  assert.equal(unitBand({ officialNo: "1-①", name: "추진계획" }), "1-① 추진계획");
  assert.equal(unitBand({ officialNo: null, name: "추진계획" }), "추진계획");
});

test("판: 지표별 판 묶음 — 같은 재료 같은 값, 초안 판·지표 추가·이름·순서가 바뀌면 다른 값", () => {
  const base = [unit("SG-1", 1, { spec: spec("SG-1", "첫 절"), updatedAt: at }), unit("SG-2", 2, null)];
  const v = kindCopyVersion(base);
  assert.match(v, /^ek1-[0-9a-f]{32}$/);
  assert.equal(kindCopy(base).version, v);
  assert.equal(kindCopyVersion([...base].reverse()), v, "넘긴 순서가 아니라 지표 순서로 셈");
  assert.notEqual(kindCopyVersion([unit("SG-1", 1, { spec: spec("SG-1", "첫 절"), updatedAt: "2026-12-02T00:00:00+00:00" }), base[1]]), v, "초안 판");
  assert.notEqual(kindCopyVersion([base[0], unit("SG-2", 2, { spec: null, updatedAt: at })]), v, "초안 행이 생김");
  assert.notEqual(kindCopyVersion([...base, unit("SG-3", 3, null)]), v, "지표 추가");
  assert.notEqual(kindCopyVersion([base[0], unit("SG-2", 2, null, { name: "새 이름" })]), v, "띠 글");
  assert.notEqual(kindCopyVersion([unit("SG-1", 3, base[0].draft), base[1]]), v, "순서");
  assert.equal(kindCopyVersion([unit("SG-1", 1, { spec: spec("SG-1", "다른 글"), updatedAt: at }), base[1]]), v, "판이 같으면 같은 값(판은 updated_at)");
});

test("문서: CSP meta 맨 앞·판 meta·바깥 틀 표지(폭 = 쪽 본문)·묶음마다 break-before: page·글꼴 표지 스크립트", () => {
  const copy = kindCopy([unit("SG-1", 1, { spec: spec("SG-1", "첫 절"), updatedAt: at })]);
  const doc = kindCopyDocument(copy, { title: "동반성장 <지표>" });
  assert.ok(doc.indexOf(REPORT_DOC_CSP_META) < doc.indexOf("<meta charset"), "CSP meta가 맨 앞");
  assert.ok(doc.includes(`<meta name="${DRAFT_VERSION_META}" content="${copy.version}">`));
  assert.ok(doc.includes(`<div class="ev-copy" ${KIND_COPY_FRAME_ATTR}>`));
  assert.match(doc, /\.kca-dg-doc \.ev-copy\{width:var\(--k-body-w\)\}/);
  assert.match(doc, /\.kca-dg-doc \.ev-copy__group\{break-before:page\}/);
  assert.ok(doc.includes(`<script>${REPORT_DOC_SCRIPT}</script>`));
  assert.ok(doc.includes("<title>동반성장 &lt;지표&gt;</title>"));
  assert.equal(doc.match(/<script>/g)?.length, 1, "인라인 스크립트는 하나(CSP 해시)");
});
