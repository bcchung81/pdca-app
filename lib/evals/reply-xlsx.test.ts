import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { loadKordocChunks, type SourceBlock } from "../knowledge/source.ts";
import { EvalLoadSchema, checkLoad } from "./load.ts";
import { REPLY_SHEETS, ReplyFormatError, cellText, readParts, readRanges, readScore, replyToLoad } from "./reply-xlsx.ts";

// 더미 회신 양식(가짜 지표·값)을 openpyxl로 만들어 kordoc 4.15.3으로 읽은 블록 흐름 — 시트 이름·머리글은 실제 양식 문구
const FIXTURE = loadKordocChunks(JSON.parse(readFileSync(new URL("./fixtures/reply-dummy.chunks.json", import.meta.url), "utf8")));
const blocks = () => FIXTURE.map((b) => ({ ...b }));
/** 어떤 시트 표 글의 일부를 바꾼 블록 흐름 */
const patched = (from: string, to: string): SourceBlock[] => {
  let n = 0;
  const out = blocks().map((b) => (b.text.includes(from) ? (n++, { ...b, text: b.text.replace(from, to) }) : b));
  assert.equal(n, 1, `고정물에 「${from}」이 한 번만 있어야 함`);
  return out;
};
const errors = <T extends { level: string }>(issues: T[]) => issues.filter((x) => x.level === "error");

test("더미 회신 → 적재 JSON: 동반성장만 — 작성 대상 3개, 아니오 1개 건너뜀, 오류 없음, 스키마·자체 검산 통과", () => {
  const { json, issues } = replyToLoad(blocks(), { kind: "동반성장" });
  assert.deepEqual(errors(issues), []);
  EvalLoadSchema.parse(json);
  assert.deepEqual(checkLoad(json), []);
  assert.deepEqual(json.kinds.map((k) => k.kind), ["동반성장"]);
  assert.deepEqual(json.units.map((u) => u.id), ["SG-1", "SG-2", "SG-4"]);
  assert.deepEqual(json.skippedUnits, [{ id: "SG-3", kind: "동반성장", no: 3, name: "더미 지표 다", reason: "보고서 작성 대상 아님(아니오)" }]);
  // 다른 평가구분 줄은 하나도 안 들어옴
  assert.ok(json.actuals.every((a) => a.kind === "동반성장"));
  assert.ok(json.materials.every((m) => m.kind === "동반성장"));
  assert.deepEqual(json.managers.map((m) => m.name), ["가나다", "라마바"]);
});

test("「(예)」 줄은 어느 시트에서도 읽지 않음", () => {
  const { json } = replyToLoad(blocks());
  const all = JSON.stringify(json);
  assert.ok(!all.includes("○○○○"), "예시 지표·평가내용");
  assert.ok(!all.includes("S2_○○집계"), "예시 실적표");
  assert.ok(!all.includes("S공통_더미지침"), "예시 자료 목록");
  assert.ok(!all.includes("○○○@"), "예시 명단");
  assert.ok(!all.includes("실적 요약표"), "예시 본문 밖 장");
});

test("보고서 작성 대상이 빈 줄(미회신)·아니오 줄은 건너뜀 목록으로만(적재하지 않음)", () => {
  const { json } = replyToLoad(blocks());
  assert.deepEqual(json.units.map((u) => u.id), ["CE-1", "SG-1", "SG-2", "SG-4"]);
  assert.deepEqual(json.skippedUnits.map((s) => [s.id, s.reason]), [
    ["CE-2", "보고서 작성 대상 칸이 빔(미회신)"],
    ["SG-3", "보고서 작성 대상 아님(아니오)"],
  ]);
  // 건너뛴 지표의 평가의견은 넣지 않고 경고, 실적표 줄은 남김(내보내기는 작성 대상만)
  assert.ok(!json.findings.some((f) => f.unit === "SG-3"));
  assert.ok(json.actuals.some((a) => a.unit === "SG-3"));
});

test("머리글이 한 글자만 달라도 시트·열을 적고 멈춤", () => {
  assert.throws(() => replyToLoad(patched("| 할당 쪽수 |", "| 할당쪽수 |")), (e: Error) => e instanceof ReplyFormatError && /붙임1-나/.test(e.message) && /3번째 열/.test(e.message));
  assert.throws(() => replyToLoad(patched("| 동반성장평가 | 적는 법 |", "| 동반성장 | 적는 법 |")), (e: Error) => e instanceof ReplyFormatError && /붙임3-가/.test(e.message));
});

test("시트가 없거나 모르는 시트가 있으면 멈춤", () => {
  assert.throws(() => replyToLoad(blocks().filter((b) => b.text !== "## 붙임9")), ReplyFormatError);
  assert.throws(() => replyToLoad(patched("## 붙임9", "## 붙임10")), /양식에 없는 시트 「붙임10」/);
});

test("자체 검산: 평가내용 쪽 합이 할당 쪽수와 다르면 오류", () => {
  const { json, issues } = replyToLoad(patched("| 더미 평가내용 가 | 4쪽 |", "| 더미 평가내용 가 | 3쪽 |"), { kind: "동반성장" });
  assert.deepEqual(errors(issues), []);
  assert.deepEqual(errors(checkLoad(json)).map((x) => [x.where, x.message]), [["SG-1", "평가내용 쪽 합 3 ≠ 할당 쪽수 4"]]);
});

test("자체 검산: 구분별 쪽 합·순번 겹침·순번 아님·모르는 작성 대상 값·1-가에 없는 순번", () => {
  assert.match(errors(checkLoad(replyToLoad(patched("| ① 2 + ② 2 |", "| ① 2 + ② 1 |"), { kind: "동반성장" }).json))[0].message, /구분별 쪽 합 3 ≠ 할당 쪽수 4/);
  const dup = replyToLoad(patched("| 동반성장 | 4 | 추진실적 | 4 |", "| 동반성장 | 2 | 추진실적 | 4 |"), { kind: "동반성장" });
  assert.ok(errors(dup.issues).some((x) => /순번 2이 두 번/.test(x.message)));
  const nan = replyToLoad(patched("| 동반성장 | 4 | 추진실적 | 4 |", "| 동반성장 | 넷 | 추진실적 | 4 |"), { kind: "동반성장" });
  assert.ok(errors(nan.issues).some((x) => /순번이 숫자가 아닙니다/.test(x.message)));
  const yn = replyToLoad(patched("| 혼합 | 예 | ○ |", "| 혼합 | 글쎄 | ○ |"), { kind: "동반성장" });
  assert.ok(errors(yn.issues).some((x) => /보고서 작성 대상 「글쎄」/.test(x.message)));
  const orphan = replyToLoad(patched("| 동반성장 | 4 | 1 | 더미 평가내용 라 하나 |", "| 동반성장 | 8 | 1 | 더미 평가내용 라 하나 |"), { kind: "동반성장" });
  assert.ok(errors(orphan.issues).some((x) => /순번 8이 붙임1-가에 없습니다/.test(x.message)));
});

test("파생 값: 쪽·배점·구분별 쪽·전년 쪽·날짜·판형·본문 밖 장(P12)", () => {
  const { json, issues } = replyToLoad(blocks());
  const sg = json.kinds.find((k) => k.kind === "동반성장")!;
  assert.deepEqual(sg.period, { raw: "2026.1.1.~2026.12.31.(더미)", from: "2026-01-01", to: "2026-12-31" });
  assert.deepEqual([sg.asOf.date, sg.submitDue.date, sg.draftDue.date], ["2026-10-31", "2027-01-20", "2026-12-15"]);
  assert.deepEqual(sg.pageFormat, { paper: { name: "A4", widthMm: 210, heightMm: 297 } });
  assert.deepEqual(sg.totalPagesLimit, { raw: "60쪽 이내(더미)", value: 60 });
  assert.equal(sg.guide, "평가 관점: 더미 관점\n강조할 내용: 더미 강조");
  const ce = json.kinds.find((k) => k.kind === "기관장평가")!;
  assert.equal(ce.asOf.date, null, "날짜가 둘이면 정하지 않음");
  assert.deepEqual(ce.pageFormat, {}, "A4로 시작하지 않으면 원문만");
  assert.ok(issues.some((x) => x.level === "warn" && /판형을 읽지 못해/.test(x.message)));

  const [ce1, sg1, sg2, sg4] = json.units;
  // 할당 포함(○)·2026 사용(○)·지표마다 0.5쪽을 본문 쪽에서 뺌 / 2026 사용 미정이면 빼지 않음
  assert.deepEqual([sg1.pagesAssigned, sg1.pages, sg2.pages, sg4.pages, ce1.pages], [4, 3.5, 3.5, 1.5, 3]);
  assert.ok(issues.some((x) => x.where === "CE-1" && /미정/.test(x.message)));
  assert.deepEqual(sg1.score, { raw: "계 1.5 + 비 4", quant: 1.5, qual: 4 });
  assert.deepEqual(sg2.score, { raw: "비 5(과제당 2.5)", quant: null, qual: 5 });
  assert.deepEqual(ce1.score, { raw: "4점", quant: null, qual: 4 });
  assert.deepEqual(sg2.parts.items, [{ name: "①", pages: 2 }, { name: "②", pages: 2 }]);
  assert.equal(sg1.parts.items, null);
  assert.deepEqual(ce1.prior, { raw: "3~5, 41", ranges: [[3, 5], [41, 41]], pages: 3 });
  assert.deepEqual(sg1.prior, { raw: "더미 보고서 1~4쪽", ranges: null, pages: 4 });
  assert.deepEqual([sg2.prev, sg2.name2025, sg4.name2025], [{ raw: "신설", isNew: true }, null, "('25) 더미 옛 이름"]);
  assert.deepEqual(sg1.cards, ["경영관리7/7-1", "주요사업9/9-9"]);
  assert.equal(sg1.definition, "◇ 더미 기준 A (2.0점)\n- 더미 세부\n◇ 더미 기준 B (2.0점)");
  assert.equal(sg1.guide, "강조할 내용: 더미 강조 하나\n꼭 넣을 내용: 더미 꼭 넣을 것");
  assert.deepEqual(sg1.evals[0].themes, ["사업개요", "추진내용 및 실적", "추진성과", "향후계획"]);
  // 덮어쓰기 파일 칸은 기본값
  assert.deepEqual([sg1.itemMode, sg1.planSubject], ["criteria", false]);
});

test("착안사항(◇ 줄): 평가내용 1개면 전부, 수가 같으면 차례로, 다르면 비우고 경고", () => {
  const { json, issues } = replyToLoad(blocks());
  const by = (id: string) => json.units.find((u) => u.id === id)!.evals.map((e) => e.points);
  assert.deepEqual(by("SG-1"), [["더미 기준 A (2.0점)", "더미 기준 B (2.0점)"]]);
  assert.deepEqual(by("SG-4"), [["더미 라 기준 하나"], ["더미 라 기준 둘"]]);
  assert.deepEqual(by("SG-2"), [[], []]);
  assert.ok(issues.some((x) => x.where === "SG-2" && /나눌 근거가 없어/.test(x.message)));
});

test("평가의견(붙임8): 「공통」 줄은 평가구분 쪽(unit null), 지적 번호 「—」는 null", () => {
  const { json } = replyToLoad(blocks(), { kind: "동반성장" });
  assert.deepEqual(json.findings.map((f) => [f.unit, f.no, f.type]), [
    [null, null, "점수·등급"],
    ["SG-1", null, "점수·등급"],
    ["SG-1", 1, "평가위원 의견"],
    ["SG-2", 1, "지적"],
  ]);
});

test("칸 글: kordoc 마크다운 탈출·<br>을 원문으로", () => {
  assert.equal(cellText("S2\\_○○집계.xlsx"), "S2_○○집계.xlsx");
  assert.equal(cellText("2026.1.1.\\~2026.12.31."), "2026.1.1.~2026.12.31.");
  assert.equal(cellText("\\* 참고<br>◦ 둘째 줄 "), "* 참고\n◦ 둘째 줄");
  assert.equal(readScore("계 3", "혼합").quant, 3);
  assert.equal(readScore("3점", "혼합").ok, false);
  assert.equal(readParts("—"), null);
  assert.equal(readParts("부문A 반"), undefined);
  assert.equal(readRanges("7~11쪽")?.[0][1], 11);
});

test("머리글 상수는 시트 12개", () => {
  assert.equal(Object.keys(REPLY_SHEETS).length, 12);
});

const REAL = "data/evals/sg/reply-sg-2026-11-23.xlsx";
test("실제 회신 파일(동반성장): 오류 없이 바뀌고 자체 검산 통과(값은 시험에 적지 않음)", { skip: !existsSync(REAL) && "data/evals/sg 회신 xlsx 없음(git 밖)" }, async () => {
  const { blocksToChunks, parse } = await import("kordoc");
  const res = await parse(readFileSync(REAL), { images: false });
  assert.ok(res.success);
  const { json, issues } = replyToLoad(loadKordocChunks(blocksToChunks(res.blocks)), { kind: "동반성장" });
  assert.deepEqual(errors(issues), []);
  EvalLoadSchema.parse(json);
  assert.deepEqual(errors(checkLoad(json)), []);
  assert.ok(json.units.length > 0);
});
