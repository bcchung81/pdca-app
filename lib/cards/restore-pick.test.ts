// 구역 되살리기 화면 도우미(components/cards/restore-pick.ts) — 기본 선택·고른 것 → RestorePick·확인 창 글·이력 칩.
// pnpm test가 components/를 돌지 않아 여기 둠(lib/nav/nav-items.test.ts와 같은 방식). 더미 미리보기만 씀(실제 카드·기관 글 없음)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  CHIP_MAX,
  EMPTY_PICK,
  allPick,
  blockText,
  chipRow,
  defaultPick,
  keptNote,
  pickCount,
  pickLabels,
  pickWithin,
  restoreAsk,
  restoreButtonLabel,
  restoreIntro,
  restoreRowLabels,
  toggleBlock,
  toggleBox,
  touchedTag,
} from "../../components/cards/restore-pick.ts";
import type { RestoreBlock, RestorePreview } from "./restore-types.ts";

const change = (n: number) => ({ path: `p.${n}`, section: "구역", before: `지금 ${n}`, after: `그때 ${n}` });

/** 더미 미리보기: 바꾼 구역 하나(do)·안 바꾼 구역 하나(check)·잠긴 고정 구역(act, 바꿈)·월별 실적(상자 셋 — 바꾼 것 하나·없어진 것 하나·안 바꾼 것 하나) */
const BLOCKS: RestoreBlock[] = [
  { key: "act", label: "[Act] 지적사항", state: "locked", touched: true, changes: [change(1)], more: 0 },
  { key: "do", label: "[Do] 추진내용", state: "ready", touched: true, changes: [change(2), change(3)], more: 0 },
  {
    key: "monthly",
    label: "▣ 월별 실적",
    state: "ready",
    touched: true,
    changes: [],
    more: 0,
    boxes: [
      { id: "3월#0", period: "3월", state: "changed", touched: true, changes: [change(4)], more: 0 },
      { id: "4월#0", period: "4월", state: "missing", touched: false, changes: [change(5)], more: 0 },
      { id: "6월#0", period: "6월", state: "changed", touched: false, changes: [change(6)], more: 0 },
    ],
    kept: ["7월"],
  },
  { key: "check", label: "[Check] 점검", state: "ready", touched: false, changes: [change(7)], more: 3 },
];
const PREVIEW: Extract<RestorePreview, { ok: true }> = { ok: true, expect: { target: "draft", rev: 4 }, at: "2026-11-26 14:05", summary: "작성본 채우기: a.hwp ([Do] 추진내용)", month: "11월", blocks: BLOCKS };

test("기본 선택은 그 기록이 바꾼 고를 수 있는 구역·상자만 — 잠긴 구역·안 바꾼 구역·상자는 빠짐", () => {
  assert.deepEqual(defaultPick(BLOCKS), { blocks: ["do"], boxes: ["3월#0"] });
});

test("바꾼 구역이 하나도 없으면 빈 선택(아무것도 체크 안 함)", () => {
  const none = BLOCKS.map((b) => ({ ...b, touched: false, boxes: b.boxes?.map((x) => ({ ...x, touched: false })) }));
  assert.deepEqual(defaultPick(none), EMPTY_PICK);
  assert.equal(pickCount(defaultPick(none)), 0);
});

test("월별 실적은 blocks에 넣지 않고 boxes(상자 열쇠)로만 — 전체 선택은 고를 수 있는 구역 + 모든 상자, 잠긴 구역 제외", () => {
  const all = allPick(BLOCKS);
  assert.deepEqual(all, { blocks: ["do", "check"], boxes: ["3월#0", "4월#0", "6월#0"] });
  assert.ok(!all.blocks.includes("monthly"));
  assert.ok(!all.blocks.includes("act"));
  assert.equal(pickCount(all), 5);
  // 잠긴 월별(있을 수 있다면)도 상자를 안 줌
  assert.deepEqual(allPick([{ ...BLOCKS[2], state: "locked" }]), EMPTY_PICK);
});

test("체크 켜고 끄기 — 다른 쪽(구역·상자)은 그대로, 입력을 고치지 않음", () => {
  const base = defaultPick(BLOCKS);
  const a = toggleBlock(base, "check");
  assert.deepEqual(a, { blocks: ["do", "check"], boxes: ["3월#0"] });
  assert.deepEqual(toggleBlock(a, "do"), { blocks: ["check"], boxes: ["3월#0"] });
  assert.deepEqual(toggleBox(base, "4월#0"), { blocks: ["do"], boxes: ["3월#0", "4월#0"] });
  assert.deepEqual(toggleBox(base, "3월#0"), { blocks: ["do"], boxes: [] });
  assert.deepEqual(base, { blocks: ["do"], boxes: ["3월#0"] });
});

test("다시 불러온 목록에서 고를 수 없게 된 구역·상자는 선택에서 빠짐(낡음 뒤·실행 직전 확인)", () => {
  const pick = { blocks: ["do" as const, "check" as const], boxes: ["3월#0", "4월#0"] };
  assert.deepEqual(pickWithin(pick, BLOCKS), pick);
  // check가 지금과 같아져 목록에서 빠지고, 4월 상자가 없어지고, do가 잠김
  const after: RestoreBlock[] = [{ ...BLOCKS[1], state: "locked" }, { ...BLOCKS[2], boxes: BLOCKS[2].boxes?.filter((x) => x.id !== "4월#0") }];
  const kept = pickWithin(pick, after);
  assert.deepEqual(kept, { blocks: [], boxes: ["3월#0"] });
  assert.notEqual(pickCount(kept), pickCount(pick));
});

test("고른 구역 이름은 미리보기 순서(카드 양식 순서), 월별은 「▣ 월별 실적(3월·4월)」", () => {
  assert.deepEqual(pickLabels(BLOCKS, { blocks: ["check", "do"], boxes: ["4월#0", "3월#0"] }), ["[Do] 추진내용", "▣ 월별 실적(3월·4월)", "[Check] 점검"]);
  assert.deepEqual(pickLabels(BLOCKS, { blocks: ["do"], boxes: [] }), ["[Do] 추진내용"]);
  assert.deepEqual(pickLabels(BLOCKS, EMPTY_PICK), []);
});

test("확인 창·주 단추·안내 글이 대상(작성 중 작성본 / 새 작성본)에 따라 바뀜", () => {
  const labels = ["[Do] 추진내용", "▣ 월별 실적(3월·4월)"];
  const d = restoreAsk("draft", labels);
  assert.equal(d.title, "고른 구역을 그때 내용으로 되살릴까요?");
  assert.deepEqual(d.body, ["[Do] 추진내용 · ▣ 월별 실적(3월·4월)", "지금 작성 중인 작성본의 이 구역만 바뀝니다. 원장은 그대로입니다.", "되살린 일도 작성본 기록에 남아 다시 되돌릴 수 있습니다."]);
  const n = restoreAsk("new", labels);
  assert.equal(n.title, "고른 구역으로 새 작성본을 시작할까요?");
  assert.deepEqual(n.body.slice(1), ["지금 원장 내용에 이 구역만 그때 내용으로 넣은 작성본을 만듭니다.", "확인한 뒤 「확정(원장 반영)」을 눌러야 원장에 반영됩니다."]);
  assert.notEqual(d.confirmLabel, n.confirmLabel);

  assert.equal(restoreButtonLabel("draft", 3), "고른 구역을 작성본에 되살리기(3)");
  assert.equal(restoreButtonLabel("new", 1), "고른 구역으로 새 작성본 시작(1)");

  assert.equal(
    restoreIntro("draft", PREVIEW, "before"),
    "2026-11-26 14:05 「작성본 채우기: a.hwp ([Do] 추진내용)」 전 내용과 지금 작성본이 다른 구역입니다. 고른 구역만 그때 내용으로 바뀌고 원장은 그대로입니다.",
  );
  assert.equal(
    restoreIntro("new", PREVIEW, "after"),
    "2026-11-26 14:05 「작성본 채우기: a.hwp ([Do] 추진내용)」 직후 내용과 지금 원장이 다른 구역입니다. 고른 구역만 그때 내용으로 넣은 새 작성본을 시작합니다. 원장에는 「확정(원장 반영)」을 눌러야 반영됩니다.",
  );
});

test("행 단추·딱지 글 — 작성본 기록은 「기록」, 원장 이력은 「수정」", () => {
  assert.deepEqual(restoreRowLabels("draft"), { before: "이 기록 전 내용에서 되살리기", after: "이 기록 직후 내용에서 되살리기" });
  assert.deepEqual(restoreRowLabels("ledger"), { before: "이 수정 전 내용에서 되살리기", after: "이 수정 직후 내용에서 되살리기" });
  assert.equal(touchedTag("draft"), "이 기록이 바꿈");
  assert.equal(touchedTag("ledger"), "이 수정이 바꿈");
  assert.equal(keptNote(["5월", "6월"]), "그 뒤에 생긴 상자(5월·6월)는 그대로 둡니다.");
});

test("이력 행 칩 — 서버 이름 그대로, 월별은 상자 기간을 괄호로, 4개 넘으면 「외 N」, 없으면 빈 줄", () => {
  assert.equal(blockText("▣ 월별 실적", ["3월", "4월"]), "▣ 월별 실적(3월·4월)");
  assert.equal(blockText("[Do] 추진내용"), "[Do] 추진내용");
  assert.equal(blockText("▣ 월별 실적", []), "▣ 월별 실적");
  const five = ["a", "b", "c", "d", "e"].map((k) => ({ key: "do" as const, label: `구역 ${k}` }));
  assert.equal(CHIP_MAX, 4);
  assert.deepEqual(chipRow(five), { shown: ["구역 a", "구역 b", "구역 c", "구역 d"], rest: 1 });
  assert.deepEqual(chipRow(five.slice(0, 4)), { shown: ["구역 a", "구역 b", "구역 c", "구역 d"], rest: 0 });
  assert.deepEqual(chipRow([{ key: "monthly", label: "▣ 월별 실적", boxes: ["3월"] }]), { shown: ["▣ 월별 실적(3월)"], rest: 0 });
  assert.deepEqual(chipRow([]), { shown: [], rest: 0 });
});

const ROOT = resolve(import.meta.dirname, "../..");
const src = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
const SCREEN = ["components/cards/history-panel.tsx", "components/cards/restore-picker.tsx", "components/cards/restore-pick.ts", "components/cards/card-workspace-body.tsx"];

test("화면 파일은 구역 정의(sync.ts)·구역 판정(blocks.ts)을 값으로 가져오지 않음 — 클라이언트 묶음에 렌더러가 들어가지 않게(import type만)", () => {
  for (const f of SCREEN) {
    for (const line of src(f).split("\n")) {
      if (!/from "[^"]*lib\/cards\/(hwp\/sync|blocks)(\.ts)?"/.test(line)) continue;
      assert.match(line, /^import type /, `${f}: ${line}`);
    }
  }
});

// 옛 작성본 통째 되돌리기의 이름(액션·결과·표시·prop·확인값) — 글자 그대로 적지 않음(통합 때 저장소 전체 옛 이름 검사에 이 시험 파일이 걸리지 않게)
const OLD_NAMES = new RegExp([`restore${"Draft"}Edit`, `Draft${"Restore"}(Mark|Result|Block)`, `draft${"Restore"}\\b`, `draft${"Rev"}`].join("|"));

test("화면은 옛 작성본 통째 되돌리기를 쓰지 않고 새 액션(previewCardRestore·restoreCardBlocks)으로만 되살림", () => {
  assert.ok(OLD_NAMES.test("const draft" + "Rev = 1"), "옛 이름 정규식이 비지 않음");
  for (const f of SCREEN) assert.doesNotMatch(src(f), OLD_NAMES, f);
  const picker = src("components/cards/restore-picker.tsx");
  assert.match(picker, /previewCardRestore\(uid, source\)/);
  assert.match(picker, /restoreCardBlocks\(uid, source, chosen, fresh\.expect\)/);
  // 실행 순서: 확인 → flush → 미리보기 다시 → 실행
  const run = picker.slice(picker.indexOf("const run = "));
  const at = (s: string) => run.indexOf(s);
  assert.ok(at("ask(") < at("await flush()") && at("await flush()") < at("const fresh = await previewCardRestore") && at("const fresh") < at("await restoreCardBlocks"), "확인 → flush → 미리보기 → 실행 순서");
  // 되살리기 단추는 휴대폰 폭에서 안 그림
  assert.match(src("components/cards/history-panel.tsx"), /className=\{T\.deskOnlyWrap\}/);
});
