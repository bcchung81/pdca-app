// 「올릴 자료」 안내(lib/evals/upload-needs.ts): 빈칸 줄·평가내용별 항목·「올림」 판정·할 일 묶음 값·주소 도우미
import assert from "node:assert/strict";
import { test } from "node:test";
import { type UploadNeedFile, type UploadNeedsInput, needAnchor, needUploadHref, readNeedPreset, unitNeedsOf, uploadNeeds } from "./upload-needs.ts";

const file = (o: Partial<UploadNeedFile> = {}): UploadNeedFile => ({ id: "f1", name: "더미 실적.hwpx", docType: 1, evidence: true, asOf: "2026-09-30", createdAt: "2026-11-01T00:00:00Z", evalNo: 0, scope: ["CE-91"], ...o });
const base = (o: Partial<UploadNeedsInput> = {}): UploadNeedsInput => ({
  unitId: "CE-91",
  year: 2026,
  evals: [
    { no: 1, title: "더미 평가내용 하나" },
    { no: 2, title: "더미 평가내용 둘" },
  ],
  coverage: [],
  outlineWarnings: [],
  todos: [],
  files: [file()],
  period: { from: "2026-01-01", to: "2026-12-31" },
  matched: 2,
  draftAt: "2026-11-10T00:00:00Z",
  ...o,
});

test("올릴 자료: 빈 곳이 없으면 빈칸 줄·항목 없음", () => {
  assert.deepEqual(uploadNeeds(base()), { gaps: [], items: [] });
});

test("올릴 자료: 빈칸 줄 — 기간 안 숫자 근거 0개 · ① 기준일이 실적 기간 밖 · 확정 매칭 0건(이 순서, 해당할 때만)", () => {
  const off = uploadNeeds(base({ files: [file({ asOf: "2025-12-31", name: "더미 25년 실적.xlsx" })], matched: 0 }));
  assert.deepEqual(off.gaps, ["’26 실적 근거 파일 0개", "① 실적 파일 1개의 기준일이 실적 기간(2026-01-01~2026-12-31) 밖(예: ’25) — 「더미 25년 실적.xlsx」", "확정 매칭 0건"]);
  // 숫자 근거가 아닌 파일·범위 밖 파일은 세지 않음, 기준일이 없으면 기간 안으로 봄
  assert.deepEqual(uploadNeeds(base({ files: [file({ evidence: false }), file({ id: "f2", scope: ["CE-92"] })] })).gaps, ["’26 실적 근거 파일 0개"]);
  assert.deepEqual(uploadNeeds(base({ files: [file({ asOf: null })] })).gaps, []);
  // 공통 파일(scope null)은 범위 안
  assert.deepEqual(uploadNeeds(base({ files: [file({ scope: null })] })).gaps, []);
  // 실적 기간을 모르면 기준일 판정을 하지 않음
  assert.deepEqual(uploadNeeds(base({ files: [file({ asOf: "2025-12-31" })], period: null })).gaps, []);
  assert.deepEqual(uploadNeeds(base({ files: [file({ asOf: "2025-12-31" })], period: { from: null, to: null } })).gaps, []);
});

test("올릴 자료: 평가내용별 항목 — coverage 자료 필요 · 구성안 경고(「 · 」로 나눠 평가내용 머리) · 【확인】 수, 번호 순(지표 전체는 끝)", () => {
  const r = uploadNeeds(
    base({
      coverage: [
        { item: 2, point: 1, state: "자료 필요", why: "’26 실적 결과보고 없음" },
        { item: 1, state: "씀", why: "절 있음" },
      ],
      outlineWarnings: ["판면: 넘침", "자료 필요 3건: 평가내용 1 ’26 이사회 참석률 · 재해 훈련 실적 · 평가내용 2 ’26 실적 결과보고 없음"],
      todos: [
        { evalNo: 2, evalTitle: "더미 평가내용 둘", places: [{ needs: ["【확인: a】", "【확인: b】"] }, { needs: ["【확인: c】"] }] },
        { evalNo: 3, evalTitle: "설정에 없는 평가내용", places: [{ needs: ["【확인: d】"] }] },
        { evalNo: null, evalTitle: "", places: [{ needs: [] }] },
      ],
    }),
  );
  assert.deepEqual(r.items, [
    { evalNo: 1, title: "더미 평가내용 하나", needs: ["평가내용 1 ’26 이사회 참석률"], blocked: 0, uploaded: false },
    { evalNo: 2, title: "더미 평가내용 둘", needs: ["착안사항 1: ’26 실적 결과보고 없음", "평가내용 2 ’26 실적 결과보고 없음"], blocked: 3, uploaded: false },
    { evalNo: 3, title: "설정에 없는 평가내용", needs: [], blocked: 1, uploaded: false },
    { evalNo: null, title: "지표 전체", needs: ["재해 훈련 실적"], blocked: 0, uploaded: false },
  ]);
  // 같은 입력이면 같은 출력
  assert.deepEqual(uploadNeeds(base({ outlineWarnings: ["자료 필요 1건: 평가내용 1 x"] })), uploadNeeds(base({ outlineWarnings: ["자료 필요 1건: 평가내용 1 x"] })));
});

test("올릴 자료: 「올림」 = 초안 뒤 올린 숫자 근거 파일이 그 평가내용(또는 지표 전체 번호 0)에 있음 — 초안 시각이 없으면 판정 안 함", () => {
  const todos = [
    { evalNo: 1, evalTitle: "", places: [{ needs: ["【확인: a】"] }] },
    { evalNo: 2, evalTitle: "", places: [{ needs: ["【확인: b】"] }] },
  ];
  const one = uploadNeeds(base({ todos, files: [file({ evalNo: 2, createdAt: "2026-11-11T00:00:00Z" })] }));
  assert.deepEqual(one.items.map((x) => [x.evalNo, x.uploaded]), [[1, false], [2, true]]);
  const all = uploadNeeds(base({ todos, files: [file({ evalNo: 0, createdAt: "2026-11-11T00:00:00Z" })] }));
  assert.deepEqual(all.items.map((x) => x.uploaded), [true, true]);
  const before = uploadNeeds(base({ todos, files: [file({ evalNo: 0, createdAt: "2026-11-09T00:00:00Z" })] }));
  assert.deepEqual(before.items.map((x) => x.uploaded), [false, false]);
  const notEvidence = uploadNeeds(base({ todos, files: [file({ evidence: false, createdAt: "2026-11-11T00:00:00Z" }), file({ id: "f2" })] }));
  assert.deepEqual(notEvidence.items.map((x) => x.uploaded), [false, false]);
  const noDraft = uploadNeeds(base({ todos, draftAt: null, files: [file({ createdAt: "2026-11-11T00:00:00Z" })] }));
  assert.deepEqual(noDraft.items.map((x) => x.uploaded), [false, false]);
});

test("올릴 자료: 할 일 묶음 값(TodoInput.unitNeeds)·자료 창 주소 도우미", () => {
  const r = uploadNeeds(base({ coverage: [{ item: 1, state: "자료 필요", why: "가" }], outlineWarnings: ["자료 필요 1건: 평가내용 1 나"], todos: [{ evalNo: 1, evalTitle: "", places: [{ needs: ["【확인: a】"] }] }] }));
  assert.deepEqual(
    unitNeedsOf(r, (n) => `/evals/CE-91?files=1#${needAnchor(n)}`),
    [{ evalNo: 1, title: "더미 평가내용 하나", blocked: 1, need: "가 · 평가내용 1 나", href: "/evals/CE-91?files=1#need-1" }],
  );
  assert.equal(needAnchor(null), "need-all");
  assert.equal(needUploadHref("/evals/CE-91?files=1", 2), "/evals/CE-91?files=1&need=2#upload");
  assert.equal(needUploadHref("/evals/CE-91?files=1#need-1", null), "/evals/CE-91?files=1&need=0#upload");
  assert.equal(needUploadHref("/evals/CE-91", 1), "/evals/CE-91?need=1#upload");
  assert.deepEqual(readNeedPreset("3"), { evalNo: 3 });
  assert.equal(readNeedPreset(undefined), null);
  assert.equal(readNeedPreset(["1"]), null);
  assert.equal(readNeedPreset("x"), null);
});
