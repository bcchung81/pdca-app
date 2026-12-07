import assert from "node:assert/strict";
import test from "node:test";
import { DESCRIBE_MARK } from "../ai/describe.ts";
import { MATERIAL_MAX_BYTES, materialNameProblem } from "../cards/limits.ts";
import { changedLines } from "./changed.ts";
import {
  AI_EXCLUDED_REASON,
  EVAL_DOC_TYPES,
  EVAL_DOC_TYPE_LABEL,
  EVAL_EDITION_MAX,
  EVAL_FILE_NOTES,
  EVAL_MATERIAL_MAX_BYTES,
  EVAL_MATERIAL_PATH,
  type EvalDocType,
  type EvalFileNote,
  SENSITIVE_MEANING,
  aiExcludedWarning,
  checkEvalMaterialFields,
  defaultEvidence,
  evalMaterialNameProblem,
  evalMaterialPath,
  evidenceAllowed,
  evidenceLockReason,
  fileNoteOf,
  fileNoteSection,
  isEvalMaterialPath,
  isScannedFile,
  materialIsEvidence,
  materialSizes,
  splitAiExcluded,
  stampChars,
  withStampChars,
} from "./files.ts";
import { warningLevel } from "../reports/warning-levels.ts";
import { EV_REQUEST_SECTIONS } from "./prompt-spec.ts";

const U1 = "0f8fad5b-d9cb-469f-a165-70867728950e";

test("자료 종류 7개 · 화면 이름은 번호 기호로 시작", () => {
  assert.deepEqual([...EVAL_DOC_TYPES], [1, 2, 3, 4, 5, 6, 7]);
  EVAL_DOC_TYPES.forEach((t, i) => assert.ok(EVAL_DOC_TYPE_LABEL[t].startsWith("①②③④⑤⑥⑦"[i])));
});

// 2026-12-07 그림 판독(사용자 결정 1): 스캔본·그림 파일도 숫자 근거를 켤 수 있음 — 판독 수치는 사람이 확인하기 전까지 「확인 전」(예전 시험: 스캔이면 종류와 관계없이 거절)
test("근거 규칙: ①④⑥만 켤 수 있고(기본 켬 — 스캔본·그림 파일도) ②③⑤⑦은 거절, 「AI에 보내지 않음」이면 거절", () => {
  const allowed = EVAL_DOC_TYPES.filter((t) => evidenceAllowed(t, false));
  assert.deepEqual(allowed, [1, 4, 6]);
  assert.deepEqual(EVAL_DOC_TYPES.filter((t) => evidenceAllowed(t, true)), [1, 4, 6], "스캔본도 종류대로");
  assert.deepEqual(EVAL_DOC_TYPES.filter((t) => evidenceAllowed(t, true, true)), [], "AI에 보내지 않음은 종류와 관계없이 거절");
  assert.deepEqual(EVAL_DOC_TYPES.filter((t) => defaultEvidence(t, false)), [1, 4, 6]);
  for (const t of EVAL_DOC_TYPES) {
    for (const scanned of [false, true]) {
      assert.equal(evidenceLockReason(t, scanned) === null, evidenceAllowed(t, scanned), `${t} 스캔 ${scanned}`);
      const r = checkEvalMaterialFields({ docType: t, isEvidence: true, evalNo: 0, edition: "", asOf: null }, { scanned, target: null });
      assert.equal(r.ok, evidenceAllowed(t, scanned), `근거 켜기 ${t} 스캔 ${scanned}`);
      // 근거를 끈 채로는 어느 종류든 등록됨
      assert.ok(checkEvalMaterialFields({ docType: t, isEvidence: false, evalNo: 0, edition: "", asOf: null }, { scanned, target: null }).ok);
    }
  }
  assert.equal(evidenceLockReason(1, true), null, "스캔본은 막지 않음");
  assert.match(evidenceLockReason(1, true, true)!, /AI에 보내지 않는/);
  assert.match(evidenceLockReason(7, false)!, /「⑦/);
});

test("스캔 판정: 사람이 스캔이라 했거나 이미지 파일", () => {
  assert.equal(isScannedFile("실적.pdf", false), false);
  assert.equal(isScannedFile("실적.pdf", true), true);
  assert.equal(isScannedFile("사진.PNG", false), true);
});

test("요청 때 근거: 칸·종류·AI 제외가 막거나 읽은 글이 옛 그림 설명이면 근거 아님 — 스캔본·판독 구간 글은 근거(구간 수치는 확인 전)", () => {
  const row = { doc_type: 1, is_evidence: true, scanned: false, parsed_text: "실적 120건" };
  assert.equal(materialIsEvidence(row), true);
  assert.equal(materialIsEvidence({ ...row, parsed_text: null }), true, "아직 안 읽은 글은 칸대로(읽은 뒤 다시 판정)");
  assert.equal(materialIsEvidence({ ...row, is_evidence: false }), false);
  assert.equal(materialIsEvidence({ ...row, scanned: true }), true, "스캔본(2026-12-07 그림 판독 — 예전엔 거짓)");
  assert.equal(materialIsEvidence({ ...row, ai_excluded: true }), false);
  assert.equal(materialIsEvidence({ ...row, scanned: true, parsed_text: "[그림 판독 0123456789abcdef · 스캔 문서 — AI가 그림을 보고 적은 글입니다. 사람이 확인하기 전 수치는 「확인 전」입니다]\n120건\n[/그림 판독 0123456789abcdef]" }), true, "판독 구간 글");
  assert.equal(materialIsEvidence({ ...row, doc_type: 3 }), false, "DB 값이 어긋나도 ③은 근거 아님");
  assert.equal(materialIsEvidence({ ...row, doc_type: 9 }), false, "모르는 종류");
  assert.equal(materialIsEvidence({ ...row, parsed_text: `${DESCRIBE_MARK} — AI가 스캔한 문서 쪽을 보고 적은 글입니다]\n120건` }), false, "옛 그림 설명 글(describe-1 — 다시 읽힐 때까지)");
});

test("표지 표: 종류 × planSubject 전 조합(근거 여부와 따로)", () => {
  const expect: Record<EvalDocType, [EvalFileNote | null, EvalFileNote | null]> = {
    1: [null, null],
    2: ["standard", "standard"],
    3: ["plan", "planSubject"],
    4: ["prior", "prior"],
    5: ["review", "review"],
    6: [null, null],
    7: ["peer", "peer"],
  };
  for (const t of EVAL_DOC_TYPES) {
    assert.deepEqual([fileNoteOf(t, { planSubject: false }), fileNoteOf(t, { planSubject: true })], expect[t], `종류 ${t}`);
  }
  // planSubject가 아닌 지표에서는 어느 종류도 「평가 대상 계획」이 아님
  assert.ok(EVAL_DOC_TYPES.every((t) => fileNoteOf(t, { planSubject: false }) !== "planSubject"));
});

test("표지: 근거를 끈 ①④⑥은 「참고 — 숫자 근거 아님」, 근거인 것·②③⑤⑦은 예전 표 그대로(회차 3 결정)", () => {
  for (const planSubject of [false, true]) {
    for (const t of [1, 4, 6] as const) assert.equal(fileNoteOf(t, { planSubject, evidence: false }), "reference", `종류 ${t}`);
    for (const t of EVAL_DOC_TYPES) {
      if (t === 1 || t === 4 || t === 6) assert.equal(fileNoteOf(t, { planSubject, evidence: true }), fileNoteOf(t, { planSubject }), `근거 ${t}`);
      else assert.equal(fileNoteOf(t, { planSubject, evidence: false }), fileNoteOf(t, { planSubject }), `근거 아닌 종류 ${t}`);
    }
  }
});

test("표지 절 이름은 -ev 프롬프트 명세에 모두 있음", () => {
  for (const n of EVAL_FILE_NOTES) assert.ok((EV_REQUEST_SECTIONS as readonly string[]).includes(fileNoteSection(n)), n);
});

test("저장 경로: 평가구분 영문 이름/지표 id 또는 common/uuid.확장자 — ASCII·정규식 통과", () => {
  const a = evalMaterialPath("동반성장", "SG-3", U1, ".PDF");
  assert.equal(a, `sg/SG-3/${U1}.pdf`);
  const b = evalMaterialPath("기관장평가", null, U1, "hwpx");
  assert.equal(b, `ce/common/${U1}.hwpx`);
  for (const p of [a, b]) {
    assert.match(p, /^[\x21-\x7e]+$/, "ASCII만(한글 없음)");
    assert.match(p, EVAL_MATERIAL_PATH);
  }
  assert.throws(() => evalMaterialPath("동반성장", "CE-1", U1, ".pdf"), /동반성장 지표가 아닙니다/);
  assert.throws(() => evalMaterialPath("동반성장", "BZ-1", U1, ".pdf"));
  assert.throws(() => evalMaterialPath("동반성장", "SG-1", "가나다", ".pdf"));
  assert.throws(() => evalMaterialPath("동반성장", "SG-1", U1, ""));
  assert.throws(() => evalMaterialPath("동반성장", "SG-1", U1, ".한글"));
});

test("등록 경로 검사: 그 평가구분·그 대상 자리에 서버가 만든 꼴만", () => {
  const p = evalMaterialPath("동반성장", "SG-1", U1, ".pdf");
  assert.equal(isEvalMaterialPath("동반성장", "SG-1", p), true);
  assert.equal(isEvalMaterialPath("동반성장", "SG-2", p), false, "다른 지표 자리");
  assert.equal(isEvalMaterialPath("동반성장", null, p), false, "공통 자리");
  assert.equal(isEvalMaterialPath("기관장평가", "SG-1", p), false, "다른 평가구분");
  assert.equal(isEvalMaterialPath("동반성장", null, `sg/common/${U1}.pdf`), true);
  for (const bad of [`sg/SG-1/../SG-2/${U1}.pdf`, `sg/SG-1/${U1}`, `sg/SG-1/${U1}.pdf/x`, `sg/SG-1/가${U1}.pdf`, `ce/SG-1/${U1}.pdf`]) {
    assert.equal(isEvalMaterialPath("동반성장", "SG-1", bad), false, bad);
  }
});

test("받는 파일: 카드 전용 자료와 같은 형식·크기", () => {
  assert.equal(EVAL_MATERIAL_MAX_BYTES, MATERIAL_MAX_BYTES);
  for (const n of ["a.pdf", "a.hwp", "a.exe", "a"]) assert.equal(evalMaterialNameProblem(n), materialNameProblem(n));
});

test("칸 검사: 평가내용 번호는 사업 방식 지표의 지표 파일만, 판 길이·기준일 날짜", () => {
  const base = { docType: 1, isEvidence: true, evalNo: 0, edition: " 2026.3. ", asOf: "2026-06-30" };
  const project = { itemMode: "project" as const, evalCount: 4 };
  const ok = checkEvalMaterialFields(base, { scanned: false, target: project });
  assert.deepEqual(ok, { ok: true, value: { doc_type: 1, is_evidence: true, eval_no: 0, edition: "2026.3.", as_of: "2026-06-30" } });
  assert.ok(checkEvalMaterialFields({ ...base, evalNo: 4 }, { scanned: false, target: project }).ok);
  assert.equal(checkEvalMaterialFields({ ...base, evalNo: 5 }, { scanned: false, target: project }).ok, false);
  assert.equal(checkEvalMaterialFields({ ...base, evalNo: 1 }, { scanned: false, target: { itemMode: "criteria", evalCount: 2 } }).ok, false);
  assert.equal(checkEvalMaterialFields({ ...base, evalNo: 1 }, { scanned: false, target: null }).ok, false, "공통 파일");
  assert.equal(checkEvalMaterialFields({ ...base, evalNo: -1 }, { scanned: false, target: project }).ok, false);
  assert.equal(checkEvalMaterialFields({ ...base, evalNo: 1.5 }, { scanned: false, target: project }).ok, false);
  assert.equal(checkEvalMaterialFields({ ...base, docType: 8 }, { scanned: false, target: null }).ok, false);
  assert.equal(checkEvalMaterialFields({ ...base, edition: "가".repeat(EVAL_EDITION_MAX + 1) }, { scanned: false, target: null }).ok, false);
  assert.equal(checkEvalMaterialFields({ ...base, asOf: "2026-02-30" }, { scanned: false, target: null }).ok, false);
  assert.equal(checkEvalMaterialFields({ ...base, asOf: "6월 말" }, { scanned: false, target: null }).ok, false);
  const blank = checkEvalMaterialFields({ ...base, edition: "  ", asOf: " " }, { scanned: false, target: null });
  assert.ok(blank.ok && blank.value.edition === null && blank.value.as_of === null);
});

test("칸 검사: 평가내용 번호는 범위가 지표 하나일 때만(여러 지표 범위면 거절 — 0은 됨), 범위 수를 안 주면 예전 판정 그대로", () => {
  const base = { docType: 1, isEvidence: true, evalNo: 2, edition: "", asOf: null };
  const project = { itemMode: "project" as const, evalCount: 4 };
  assert.ok(checkEvalMaterialFields(base, { scanned: false, target: project, units: 1 }).ok, "지표 하나");
  assert.ok(checkEvalMaterialFields(base, { scanned: false, target: project }).ok, "범위 수 없음 = 예전");
  const multi = checkEvalMaterialFields(base, { scanned: false, target: project, units: 3 });
  assert.ok(!multi.ok && /여러 지표에 쓰는 파일은 평가내용을 고르지 않습니다/.test(multi.message));
  assert.ok(checkEvalMaterialFields({ ...base, evalNo: 0 }, { scanned: false, target: null, units: 3 }).ok, "여러 지표 범위 + 지표 전체(0)");
  const common = checkEvalMaterialFields(base, { scanned: false, target: null, units: 0 });
  assert.ok(!common.ok && /평가구분 공통 파일은 평가내용을 고르지 않습니다/.test(common.message));
});

test("재료 크기 어림: 지표마다 공통 + 그 지표 파일, 안 읽은 파일은 수만", () => {
  const sizes = materialSizes(
    [
      { eval_unit_id: null, parsed_chars: 1000 },
      { eval_unit_id: null, parsed_chars: null },
      { eval_unit_id: "SG-1", parsed_chars: 200 },
      { eval_unit_id: "SG-1", parsed_chars: 300 },
      { eval_unit_id: "SG-2", parsed_chars: null },
      { eval_unit_id: "SG-9", parsed_chars: 5 },
    ],
    ["SG-1", "SG-2", "SG-3"],
  );
  assert.deepEqual(sizes, {
    "SG-1": { common: 1000, unit: 500, total: 1500, unread: 1 },
    "SG-2": { common: 1000, unit: 0, total: 1000, unread: 2 },
    "SG-3": { common: 1000, unit: 0, total: 1000, unread: 1 },
  });
});

test("AI에 보내지 않음: 종류·스캔과 관계없이 근거를 켤 수 없고(이유 글), 끈 채로는 등록됨 — 안 켜면 예전 판정 그대로", () => {
  for (const t of EVAL_DOC_TYPES) {
    for (const scanned of [false, true]) {
      assert.equal(evidenceAllowed(t, scanned, true), false, `${t} ${scanned}`);
      assert.equal(evidenceAllowed(t, scanned, false), evidenceAllowed(t, scanned));
      assert.equal(evidenceLockReason(t, scanned, false), evidenceLockReason(t, scanned));
      const f = { docType: t, isEvidence: true, evalNo: 0, edition: "", asOf: null };
      const on = checkEvalMaterialFields(f, { scanned, aiExcluded: true, target: null });
      assert.ok(!on.ok && /AI에 보내지 않는 파일/.test(on.message));
      assert.ok(checkEvalMaterialFields({ ...f, isEvidence: false }, { scanned, aiExcluded: true, target: null }).ok);
    }
  }
  assert.equal(materialIsEvidence({ doc_type: 1, is_evidence: true, scanned: false, ai_excluded: true, parsed_text: "실적 120건" }), false, "DB 값이 어긋나도 근거 아님");
  assert.equal(materialIsEvidence({ doc_type: 1, is_evidence: true, scanned: false, ai_excluded: false, parsed_text: "실적 120건" }), true);
});

test("AI에 보내지 않음: 가르기(순서 그대로 · 켠 파일이 없으면 받은 목록), 초안 경고는 참고 등급", () => {
  const rows = [{ id: "a", ai_excluded: false }, { id: "b", ai_excluded: true }, { id: "c" }, { id: "d", ai_excluded: null }];
  assert.deepEqual(splitAiExcluded<{ id: string; ai_excluded?: boolean | null }>(rows), { use: [rows[0], rows[2], rows[3]], excluded: [rows[1]] });
  const plain = [{ id: "a", ai_excluded: false }];
  assert.deepEqual(splitAiExcluded(plain), { use: plain, excluded: [] });
  const w = aiExcludedWarning(["가.pdf", "나.hwpx"]);
  assert.match(w, /^재료: AI에 보내지 않는 파일 2건을 빼고 썼습니다 — 「가\.pdf」 · 「나\.hwpx」/);
  assert.equal(warningLevel(w), "info");
  assert.match(AI_EXCLUDED_REASON, /숫자 근거에 넣지 않고/);
  assert.match(SENSITIVE_MEANING, /표시만/);
});

test("읽은 판 대조(2026-12-07 그림 판독): 글자 수만 견줌 — 파서 판을 올렸거나 판독 보류 꼬리가 붙어도 같은 글이면 「다시 읽음」 없음, 글자 수가 다르면 있음", () => {
  assert.equal(stampChars("kordoc-4.15.3/att-2+describe-1#1234"), "1234");
  assert.equal(stampChars("#"), "");
  const spec = { sources: [{ kind: "eval", id: "f1", name: "a.pdf", stamp: "kordoc-4.15.3/att-2+describe-1#1234" }, { kind: "card", id: "c", name: "b" }], ev: { cards: [] } } as unknown as Parameters<typeof changedLines>[0];
  const now = (stamp: string) => ({ files: [{ id: "f1", name: "a.pdf", stamp: stampChars(stamp) }], ledgers: [], pages: null, guides: { kind: "", unit: "" } });
  assert.deepEqual(changedLines(withStampChars(spec), now("kordoc-4.15.3/att-3+describe-2+pending-images#1234")), [], "판만 바뀜");
  assert.match(changedLines(withStampChars(spec), now("kordoc-4.15.3/att-3+describe-2#1500")).join("\n"), /다시 읽었습니다/, "글이 바뀜(그림 판독 구간을 끼움)");
  assert.deepEqual(withStampChars(spec).sources?.map((s) => (s as { stamp?: string }).stamp), ["1234", undefined], "카드 근거는 그대로");
});
