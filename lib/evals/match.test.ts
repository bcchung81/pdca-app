import assert from "node:assert/strict";
import { test } from "node:test";
import { type EvalLedgerRow, type MatchUnit, MATCH_STOPWORDS, MATCH_TOP, matchWords, recommendCards } from "./match.ts";

// 더미 원장(공개 저장소 — 실제 과제·기관 글 아님). 주요사업·경영관리 카드 양식 하나씩 섞음 — 주요사업 묶음은 사업 사전에 없는 번호(사전의 사업 이름이 글에 끼지 않게)
const biz = (id: string, title: string, lines: string[]): EvalLedgerRow => ({
  id,
  uid: `00000000-0000-4000-8000-${id.padStart(12, "0")}`,
  task_no: id,
  title,
  team_name: "가나기획팀",
  eval_unit_id: "BZ-1",
  data: { group: "주요사업0", taskNo: id, title, do: { lines }, outcome: { quantitative: [], qualitative: [] } },
  data_rev: 1,
  updated_at: "2026-10-01T00:00:00Z",
});
const mg = (id: string, title: string, lines: string[]): EvalLedgerRow => ({
  ...biz(id, title, lines),
  eval_unit_id: "MG-3",
  data: { group: "경영관리3", taskNo: id, title, do: { lines }, outcome: { quantitative: lines, qualitative: [] } },
});

const LEDGERS = [
  biz("1-가", "더미 판로 지원 확대", ["중소기업 판로 상담회 운영", "온라인 기획전 개최"]),
  biz("1-나", "더미 시험 장비 고도화", ["시험 장비 교체", "측정 정확도 개선"]),
  mg("3-1", "더미 상생 협력 문화 확산", ["협력사 상생 간담회", "판로 상담회 공동 개최"]),
  biz("2-가", "더미 결제 환경 개선", ["대금 지급 기간 단축", "협력사 결제 상담"]),
];

const criteria: MatchUnit = {
  name: "더미 판로지원",
  definition: "중소기업 판로 확대 노력",
  evals: [{ no: 1, title: "판로 상담회 운영", pages: 2, pagesRaw: "2", themes: [], note: "", points: ["온라인 기획전"] }],
  itemMode: "criteria",
  itemNotes: {},
};

test("추천 낱말: 두 글자 이상·끝 조사 뗌·숫자만은 뺌·중복 없음", () => {
  assert.deepEqual(matchWords("동반성장을 위한 상생 협력 2026 상생"), ["동반성장", "위한", "상생", "협력"]);
});

test("추천: 같은 입력이면 같은 순서(원장 순서를 바꿔도), 점수 큰 순·같으면 과제 id 순, 겹침 없는 원장은 빠짐", () => {
  const a = recommendCards({ unit: criteria, ledgers: LEDGERS });
  const b = recommendCards({ unit: criteria, ledgers: [...LEDGERS].reverse() });
  assert.deepEqual(a, b);
  assert.equal(a.length, 1);
  assert.equal(a[0].evalNo, 0);
  const ids = a[0].candidates.map((c) => c.id);
  assert.equal(ids[0], "1-가"); // 과제명·칸 글에 판로·온라인·기획전·중소기업
  assert.ok(!ids.includes("1-나"), "겹친 낱말이 없는 원장은 후보가 아님");
  assert.deepEqual(a[0].candidates.map((c) => c.rank), a[0].candidates.map((_, i) => i + 1));
  for (let i = 1; i < a[0].candidates.length; i++) assert.ok(a[0].candidates[i - 1].score >= a[0].candidates[i].score);
  const top = a[0].candidates[0];
  assert.ok(top.words.includes("판로"));
  assert.match(top.why, /^겹친 낱말 \d+개\(.+\) — 과제명에 \d+개$/);
});

test("추천: 상한(기본 MATCH_TOP, top 인자)", () => {
  const many = Array.from({ length: MATCH_TOP + 5 }, (_, i) => biz(`9-${String(i).padStart(2, "0")}`, "더미 판로 과제", ["판로 상담회"]));
  // 「판로」가 원장 25%를 넘으면 일반 낱말로 빠지므로 무관한 원장을 채워 비율을 낮춤
  const filler = Array.from({ length: 60 }, (_, i) => biz(`7-${String(i).padStart(2, "0")}`, "더미 무관 과제", [`무관내용${i}번`]));
  const all = [...many, ...LEDGERS, ...filler];
  assert.equal(recommendCards({ unit: criteria, ledgers: all })[0].candidates.length, MATCH_TOP);
  assert.equal(recommendCards({ unit: criteria, ledgers: all, top: 3 })[0].candidates.length, 3);
  // 모든 원장에 다 있는 낱말만 겹치면 후보가 아님
  assert.equal(recommendCards({ unit: criteria, ledgers: many })[0].candidates.length, 0);
});

// 2026-12-07: 사업명이 빈 슬롯도 평가내용 제목·착안사항·지표 이름·정의로 후보를 냄(예전엔 후보 0 — 운영 사업 방식 지표 추천 0건, UX 검토 VR 제안 1). 추천일 뿐 확정은 사람
test("추천(사업 방식): 평가내용 슬롯마다 따로, 사업명이 빈 슬롯은 평가내용 제목으로 추천(business null), 번호 0 슬롯은 만들지 않음", () => {
  const project: MatchUnit = {
    name: "더미 창의 지표",
    definition: "",
    evals: [
      { no: 1, title: "과제 1", pages: 2, pagesRaw: "2", themes: [], note: "", points: [] },
      { no: 2, title: "과제 2", pages: 2, pagesRaw: "2", themes: [], note: "", points: [] },
      { no: 3, title: "시험 장비 교체", pages: 2, pagesRaw: "2", themes: [], note: "", points: ["측정 정확도"] },
    ],
    itemMode: "project",
    itemNotes: { "1": { title: "결제 환경 개선" }, "2": { title: "상생 협력 간담회" }, "3": { memo: "사업 미정" } },
  };
  const slots = recommendCards({ unit: project, ledgers: LEDGERS });
  assert.deepEqual(slots.map((s) => [s.evalNo, s.business]), [[1, "결제 환경 개선"], [2, "상생 협력 간담회"], [3, null]]);
  assert.equal(slots[0].candidates[0].id, "2-가");
  assert.equal(slots[1].candidates[0].id, "3-1");
  assert.equal(slots[2].candidates[0].id, "1-나");
  assert.ok(slots[2].candidates[0].words.includes("장비"));
  assert.ok(slots[2].candidates.length <= MATCH_TOP);
  assert.deepEqual(recommendCards({ unit: project, ledgers: [...LEDGERS].reverse() }), slots);
});

// 일반 낱말 걸러내기 — 더미 원장 12장
const crowd = (extra: Array<EvalLedgerRow>) => [
  ...Array.from({ length: 10 }, (_, i) => biz(`8-${String(i).padStart(2, "0")}`, `더미 일반 과제 ${i}`, ["추진계획 수립 체계 구축 고려 여부 점검", `고유항목${i}번 운영`])),
  ...extra,
];
const generic: MatchUnit = { name: "더미 판로지원", definition: "추진계획 수립 체계 구축 등에 고려 여부 포함", evals: [], itemMode: "criteria", itemNotes: {} };

test("추천: 흔한 낱말(원장 25% 넘게)만 겹친 원장은 후보가 아님", () => {
  const slots = recommendCards({ unit: generic, ledgers: crowd([biz("9-가", "더미 협력 과제", ["다른 내용"])]) });
  assert.deepEqual(slots[0].candidates, []);
});

test("추천: 기능어(MATCH_STOPWORDS)는 겹친 낱말에 안 나옴", () => {
  const ledgers = crowd([biz("9-가", "더미 판로 과제", ["판로 상담 등에 고려 여부 포함"])]);
  const slots = recommendCards({ unit: { ...generic, definition: "판로 상담 등에 고려 여부 포함 위한 관련" }, ledgers });
  const c = slots[0].candidates[0];
  assert.equal(c.id, "9-가");
  assert.deepEqual(c.words.filter((w) => MATCH_STOPWORDS.has(w)), []);
  assert.ok(c.words.includes("판로"));
});

test("추천: 배점 조각(「3.0점」→「0점」)은 겹친 낱말에 안 나옴", () => {
  const ledgers = [biz("9-가", "더미 판로 과제", ["판로 상담 0점 배점"]), biz("9-나", "더미 다른 과제", ["내용"]), biz("9-다", "더미 또 다른", ["내용"])];
  const unit: MatchUnit = { ...generic, definition: "판로 상담 (3.0점)" };
  assert.ok(!recommendCards({ unit, ledgers })[0].candidates[0].words.includes("0점"));
});

test("추천: 긴 원장이 겹친 낱말 수만으로 앞서지 않음(길이 보정)", () => {
  const fillers = Array.from({ length: 8 }, (_, i) => `채움${i}번내용`);
  const longLines = ["판로 상담회 온라인 기획전", ...Array.from({ length: 60 }, (_, i) => `긴원장 별개 문장 항목${i}번 설명 내용`)];
  const ledgers = [biz("1-긴", "더미 긴 과제", longLines), biz("1-짧", "더미 짧은 과제", ["판로 상담회 온라인 기획전"]), ...fillers.map((f, i) => biz(`7-${i}`, "더미 채움", [f]))];
  const c = recommendCards({ unit: criteria, ledgers })[0].candidates;
  assert.equal(c[0].id, "1-짧");
  assert.ok(c.findIndex((x) => x.id === "1-긴") > 0);
});

test("추천: 흔한 낱말을 빼도 결정론(원장 순서 무관)", () => {
  const ledgers = crowd([biz("9-가", "더미 판로 과제", ["판로 상담"])]);
  const u = { ...generic, definition: "판로 상담 추진계획" };
  assert.deepEqual(recommendCards({ unit: u, ledgers }), recommendCards({ unit: u, ledgers: [...ledgers].reverse() }));
});
