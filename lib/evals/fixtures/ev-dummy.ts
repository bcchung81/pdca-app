// 평가구분 지표 재료 시험의 더미(공개 저장소 — 실제 지표·기관·과제 글 아님). unit-card·materials·known·plan-check 시험이 함께 씀
import type { EvalLedgerRow } from "../match.ts";
import type { EvFile } from "../known.ts";
import type { EvUnit } from "../unit-card.ts";

export const UNIT_C: EvUnit = {
  id: "SG-91",
  name: "더미 지표",
  pages: 4,
  evals: [
    { no: 1, title: "더미 평가내용 가", pages: 2, pagesRaw: "2쪽", themes: ["대주제 하나", "대주제 둘"], note: "", points: ["착안 하나", "착안 둘"] },
    { no: 2, title: "더미 평가내용 나", pages: 2, pagesRaw: "2쪽", themes: [], note: "비고", points: [] },
  ],
  itemMode: "criteria",
  planSubject: false,
  itemNotes: {},
};

export const UNIT_P: EvUnit = {
  ...UNIT_C,
  id: "SG-92",
  pages: 6,
  evals: [1, 2, 3].map((no) => ({ no, title: `과제 ${no}`, pages: 2, pagesRaw: "2쪽", themes: ["추진 배경", "추진 성과"], note: "", points: [] })),
  itemMode: "project",
  itemNotes: { "1": { title: "더미 사업 하나" }, "2": { title: "더미 사업 둘" } },
};

/** 주요사업 카드 양식 원장 */
export const BIZ_ROW: EvalLedgerRow = {
  id: "card-b1",
  uid: "00000000-0000-4000-8000-000000000001",
  task_no: "1-가",
  title: "더미 주요사업 과제",
  team_name: "가나기획팀",
  eval_unit_id: "BZ-1",
  data: {
    group: "주요사업0",
    taskNo: "1-가",
    title: "더미 주요사업 과제",
    overview: { cells: ["더미 과제 목적"] },
    act: { findings: ["∙ 지적사항 없음", "∙ 더미 지적 하나"], selfAssessment: ["∙ 자체평가 줄"] },
    plan: { lines: ["∙ 개선 계획 줄"] },
    do: { lines: ["∙ 상담회 운영 37회"], monthly: [{ period: "’26.3", items: ["∙ 참여 기업 412개사"] }] },
    check: { items: ["∙ 분기 점검 실시"] },
    kpi: { rows: [{ name: "더미 지표 건수", nameRaw: "더미 지표 건수", unit: "건", prev: "120", target: "150", expected: "" }] },
    outcome: { quantitative: ["∙ ’26년 성과 공동구매 58억원 달성"], qualitative: ["∙ 정성 성과 줄"] },
  },
  data_rev: 3,
  updated_at: "2026-10-01T09:00:00Z",
};

/** 경영관리 카드 양식 원장 */
export const MG_ROW: EvalLedgerRow = {
  id: "card-m1",
  uid: "00000000-0000-4000-8000-000000000002",
  task_no: "3-1",
  title: "더미 경영관리 과제",
  team_name: "다라운영팀",
  eval_unit_id: "MG-3",
  data: {
    group: "경영관리3",
    taskNo: "3-1",
    title: "더미 경영관리 과제",
    overview: { cells: [] },
    feedback: { rows: [{ self: ["∙ 자체평가 둘"], plan: ["∙ 개선방안 둘"] }] },
    findings: { rows: [{ finding: ["지적사항 없음"], plan: [] }] },
    do: { lines: ["□ 협력사 간담회 운영"], monthly: [{ period: "’26.5", items: ["∙ 간담회 참석 86명"] }] },
    kpi: { rows: [{ name: "-", prev: "", target: "" }] },
    outcome: { quantitative: ["∙ 결제 기간 4.2일 단축"], qualitative: [] },
  },
  data_rev: 0,
  updated_at: null,
};

export const file = (o: Partial<EvFile> & Pick<EvFile, "id" | "text">): EvFile => ({ name: `${o.id}.pdf`, docType: 1, isEvidence: true, scanned: false, unitId: "SG-91", evalNo: 0, ...o });
