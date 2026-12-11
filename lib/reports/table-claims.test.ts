// 표 칸 대조(lib/reports/table-claims.ts) 시험: 재료 글의 「’25 실적 → ’26 목표: 이름 X→Y」·「이름 ’25 실적 X」가 첨부 HTML 표의 같은 행 그 열 값과 다르면 잡음(EB#1 — 목표 칸 값을 실적으로 읽은 재료가 「원문 확인」을 받던 회귀).
// 가짜 표·가짜 숫자만 씀.

import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanMaterials } from "./composition.ts";
import { sourceKey } from "./section.ts";
import { colSpecOf, tableClaims, tableMisreads, tableRows } from "./table-claims.ts";

// 3단 머리(묶음 머리 「성과목표」 · ‘25년 colspan · 계획/실적) — 열: 단위 | ‘23 실적 | ‘24 실적 | ‘25 계획 | ‘25 실적 | 달성률 | ‘26 계획 | 근거
const TABLE = `<table>
<tr><th rowspan="3">세부지표</th><th colspan="8">성과목표</th></tr>
<tr><td rowspan="2">단위</td><td rowspan="2">‘23년 실적</td><td rowspan="2">‘24년 실적</td><td colspan="3">‘25년</td><td rowspan="2">‘26년 계획</td><td rowspan="2">목표설정 근거</td></tr>
<tr><td>계획㉮</td><td>실적㉯</td><td>달성률(%)</td></tr>
<tr><td>가상 수출 지원 실적</td><td>개사</td><td>30</td><td>35</td><td>37</td><td>41</td><td>111%</td><td>41</td><td>• 3개년 평균(36개사) 상향</td></tr>
<tr><td>가상 상생 결제액</td><td>백만원</td><td>-</td><td>12</td><td>15</td><td>1,234</td><td>8227%</td><td>1,240</td><td>-</td></tr>
<tr><td>가상 창업 지원</td><td>개사</td><td>37</td><td>20</td><td>22</td><td>24</td><td>109%</td><td>25</td><td>-</td></tr>
</table>`;
const rows = tableRows(`머리 글\n\n${TABLE}\n\n꼬리 글`);

test("열 머리: 아래 칸부터 시점이 나온 칸까지 — 묶음 머리 「성과목표」가 실적 열을 목표로 바꾸지 않음", () => {
  assert.deepEqual(colSpecOf("성과목표", "‘25년", "실적㉯"), { year: 25, kind: "실적" });
  assert.deepEqual(colSpecOf("성과목표", "‘25년", "계획㉮"), { year: 25, kind: "목표" });
  assert.equal(colSpecOf("성과목표", "‘25년", "달성률(%)"), null, "구분 없는 열");
  assert.equal(colSpecOf("성과목표", "목표설정 근거"), null, "시점 없는 열");
  assert.deepEqual(colSpecOf("2026년 목표"), { year: 26, kind: "목표" });
  const r = rows.find((x) => x.key.includes(sourceKey("가상 수출")))!;
  assert.equal(r.cols.get("25:목표")?.value, 37);
  assert.equal(r.cols.get("25:실적")?.value, 41);
  assert.equal(r.cols.get("26:목표")?.value, 41);
});

test("재료 글 두 모양: 머리 「’25 실적 → ’26 목표:」 + 「이름 X→Y」, 「이름 ’25 실적 X」", () => {
  const a = tableClaims("’25 실적 → ’26 목표(계획): 가상 수출 37→41개사(평균 36개사), 가상 상생 결제액 1,234→1,240백만원");
  assert.deepEqual(a.map((c) => [c.label.trim(), c.col.year, c.col.kind, c.value]), [
    ["가상 수출", 25, "실적", 37],
    ["가상 수출", 26, "목표", 41],
    ["가상 상생 결제액", 25, "실적", 1234],
    ["가상 상생 결제액", 26, "목표", 1240],
  ]);
  assert.deepEqual(tableClaims("가상 수출 ’25 실적 37개사").map((c) => [c.label.trim(), c.value]), [["가상 수출", 37]]);
  assert.deepEqual(tableClaims("가상 수출 37개사 지원"), [], "시점·구분을 말하지 않은 수치는 대조하지 않음");
});

test("열 오독: 목표 칸 값을 실적으로 읽으면 잡고, 맞게 읽으면 조용함", () => {
  assert.deepEqual(tableMisreads("’25 실적 → ’26 목표: 가상 수출 37→41개사", rows), ["「가상 수출 ’25 실적 37」: 같은 행 ’25 실적 칸은 41"]);
  assert.deepEqual(tableMisreads("’25 실적 → ’26 목표: 가상 수출 41→41개사, 가상 상생 결제액 1,234→1,240백만원", rows), []);
  assert.deepEqual(tableMisreads("가상 수출 ’25 실적 37개사", rows).length, 1);
});

test("구분 없는 전년 값(메인 10 — 「해외판로 개척 지원 ’25 46개사 → ’26 목표 51개사」): 실적으로 보되 같은 행 그 시점 목표 칸 값과 같고 실적 칸과 다를 때만", () => {
  const claim = (s: string) => tableClaims(s).filter((c) => c.implicit).map((c) => [c.label.trim(), c.col.year, c.col.kind, c.value]);
  assert.deepEqual(claim("가상 수출 ’25 37개사 → ’26 목표 41개사"), [["가상 수출", 25, "실적", 37]], "→ 뒤 「’26 목표」는 지금 규칙(구분 있음)");
  assert.deepEqual(tableMisreads("가상 수출 ’25 37개사 → ’26 목표 41개사", rows), ["「가상 수출 ’25 37」(구분 없음 — 실적으로 봄): 같은 행 ’25 실적 칸은 41, 37은 ’25 목표 칸 값"]);
  assert.deepEqual(tableMisreads("가상 수출 ’25 41개사 → ’26 목표 41개사", rows), [], "실적 칸과 같음");
  assert.deepEqual(tableMisreads("가상 수출 ’25 35개사 → ’26 목표 41개사", rows), [], "목표 칸이 아닌 다른 칸 값(’24 실적)은 구분 없는 값에선 안 봄");
  assert.deepEqual(tableMisreads("가상 수출 ’24 37개사 → ’26 목표 41개사", rows), [], "’24는 목표 칸이 없음");
  assert.deepEqual(claim("가상 수출 ’25 37개사"), [], "더 늦은 시점이 없으면 안 봄");
  assert.deepEqual(claim("가상 수출 ’25년 3월 37개사 → ’26 목표 41개사"), [], "날짜(3월)는 값이 아님");
});

test("거짓 양성 막기: 다른 행에만 있는 값·행을 못 고름·열 머리 없는 표·같은 값이 두 칸", () => {
  // 37은 「가상 창업」 행 ‘23 실적에도 있지만 「가상 수출」 행 판정은 그 행만 봄 → 행에 값이 있으니 오독. 반대로 행에 아예 없는 값은 오독이 아님(지어낸 값은 없는 숫자 검사 몫)
  assert.deepEqual(tableMisreads("가상 수출 ’25 실적 99개사", rows), []);
  assert.deepEqual(tableMisreads("전혀 다른 사업 ’25 실적 37개사", rows), [], "이름이 맞는 행이 없음");
  const plain = tableRows("<table><tr><td>가상 수출</td><td>37</td><td>41</td></tr></table>");
  assert.deepEqual(tableMisreads("가상 수출 ’25 실적 37개사", plain), [], "열 머리 없는 표");
  // ‘26 계획과 ‘25 실적이 둘 다 41 — 41을 ’26 목표로 읽어도, ’25 실적으로 읽어도 맞음
  assert.deepEqual(tableMisreads("’25 실적 → ’26 목표: 가상 수출 41→41개사", rows), []);
  const blank = tableRows(TABLE.replace("<td>41</td><td>111%</td>", "<td>-</td><td>111%</td>"));
  assert.deepEqual(tableMisreads("가상 수출 ’25 실적 37개사", blank), [], "그 열이 비면(-) 판정하지 않음");
  // 같은 행 % 칸(달성률 109%)과 값이 겹쳐도 재료 값에 %가 없으면 열 오독이 아님(FX P6), %가 붙으면 그대로 봄
  assert.deepEqual(tableMisreads("가상 창업 지원 ’25 실적 109개사", rows), []);
  assert.equal(tableMisreads("가상 창업 지원 ’25 실적 109%", rows).length, 1);
});

test("cleanMaterials: 표 칸이 다른 재료는 「원문 확인」을 주지 않고 따로 경고(구절 못 찾음 경고와 겹치지 않음)", () => {
  const files = [{ name: "가상 계획서.pdf", text: TABLE }];
  const quote = "가상 수출 지원 실적 개사";
  const hayKey = sourceKey(TABLE.replace(/<[^>]+>/g, " "));
  const raw = [
    { id: "m1", kind: "figure", text: "’25 실적 → ’26 목표: 가상 수출 37→41개사", when: "’25", source: "첨부 1", quote },
    { id: "m2", kind: "figure", text: "’25 실적 → ’26 목표: 가상 상생 결제액 1,234→1,240백만원", when: "’25", source: "첨부 1", quote },
  ] as never;
  const { materials, warnings } = cleanMaterials(raw, hayKey, new Set(["37", "41", "1234", "1240"]), 20, files);
  assert.equal(materials.find((m) => m.id === "m1")?.found, false);
  assert.equal(materials.find((m) => m.id === "m2")?.found, true);
  assert.deepEqual(warnings.filter((w) => w.includes("표 칸이 다름")), ["재료: 표 칸이 다름 — m1 「가상 수출 ’25 실적 37」: 같은 행 ’25 실적 칸은 41 — 원문 표의 그 칸 값으로 고치거나 이 재료를 쓰지 않습니다."]);
  assert.ok(!warnings.some((w) => w.includes("구절을 찾지 못한")), "같은 재료를 두 번 경고하지 않음");
  assert.deepEqual(cleanMaterials(raw, hayKey, new Set(), 20, []).materials.map((m) => m.found), [true, true], "첨부 표가 없으면 예전 그대로");
});

test("행 고르기: 이름 낱말의 절반 미만만 겹친 남의 행은 고르지 않음(2026-12-11 SG-1 3차 — 「실증 지원 예산 ’25 20」이 「지원」만 겹친 창업 행의 ’25 계획 칸과 같아 열 오독으로 잡힘)", () => {
  assert.deepEqual(tableMisreads("과제: 실증 지원 예산 ’25 22 → ’26 150백만원", rows), [], "「지원」 하나만 겹침(1/3) — 같은 행이 아님");
  assert.equal(tableMisreads("가상 창업 지원 ’25 22 → ’26 25개사", rows).length, 1, "이름이 맞는 행이면 그대로 잡음(’25 계획 22 ≠ 실적 24)");
});
