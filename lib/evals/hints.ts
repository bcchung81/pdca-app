// 평가구분 지표 구성안의 도식·틀 후보 신호 재료(순수 — 2026-12-09). 구성안 요청(app/(app)/reports/cards/outline-actions.ts callUnitOutline)과 요청 크기 어림(lib/evals/estimate.ts)이 같은 함수를 써야 어림 = 실제 요청.
// 예전에는 엔진 첨부(공통 파일 먼저·원문 통째)로 후보를 골라 기관장평가 9개 지표가 공통 파일 「평가단 질의응답(발췌)」 하나로 같은 후보(qa·case·band)를 받았고,
// 원장의 목표 표지 줄(「’25년 … → ’26년 목표 …」)이 막대 표 신호가 됐음(SG-9). 그래서 신호 글만 이렇게 바꿈(숫자 근거·인용 대조·모델이 읽는 자료 블록 글은 그대로):
// ① 이 지표 파일(평가내용 번호 있는 것) → 지표 공통(eval_no 0) → 평가구분 공통 파일 순 ② 다른 지표 절을 뺀 글(evModelText — 자료 블록과 같은 몫)
// ③ 카드 글 + 파일 글을 도식 후보 상한(HINT_TEXT_MAX)까지만 — 틀 후보(story-hints-mg.ts)도 같은 글을 받아 같은 상한 ④ 원장 카드의 목표·기대성과 표지(EV_TARGET_MARK·EV_EXPECTED_MARK)가 든 글은 뺌.
// 숫자 근거가 아닌 파일은 지금처럼 신호에 쓰지 않음(section.ts hintSource와 같은 거르기).

import { inspectionCardText } from "../ai/inspect.ts";
import type { LooseJson } from "../loose-json.ts";
import { HINT_TEXT_MAX } from "../reports/diagram-hints.ts";
import type { ReportFile } from "../reports/section.ts";
import type { EvFileView } from "./file-sections.ts";
import { type EvFile, evNumberEvidence } from "./known.ts";
import { evModelText } from "./materials.ts";
import { EV_EXPECTED_MARK, EV_TARGET_MARK } from "./unit-card.ts";

/** 목표·기대성과 표지가 든 글을 비운 카드(빈 글은 카드 글 줄에 안 나옴) */
function unmarked(v: LooseJson): LooseJson {
  if (typeof v === "string") return v.includes(EV_TARGET_MARK) || v.includes(EV_EXPECTED_MARK) ? "" : v;
  if (Array.isArray(v)) return v.map(unmarked);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unmarked(x as LooseJson)]));
  return v;
}

/** 신호 순서: 이 지표 평가내용 파일 0 → 지표 공통 1 → 평가구분 공통 2 */
const rank = (f: EvFile) => (f.unitId === null ? 2 : (f.evalNo ?? 0) === 0 ? 1 : 0);

/**
 * 도식 후보(sectionHints)·틀 후보에 넘길 카드와 파일. files = 요청 순서 파일(evOrderFiles), views = 요청 때 절 나누기(evFileViews).
 * 파일 글은 카드 글과 이어 HINT_TEXT_MAX를 넘지 않게 앞에서부터 자름(sectionHints가 카드 글 뒤에 줄바꿈으로 이음)
 */
export function evHintInput(x: { card: LooseJson; files: readonly EvFile[]; views: ReadonlyMap<string, EvFileView> }): { card: LooseJson; files: ReportFile[] } {
  const card = unmarked(x.card);
  let left = HINT_TEXT_MAX - inspectionCardText(card).length;
  const files: ReportFile[] = [];
  const ordered = x.files.filter(evNumberEvidence).sort((a, b) => rank(a) - rank(b));
  for (const f of ordered) {
    left -= 1;
    if (left <= 0) break;
    const text = evModelText(f, x.views.get(f.id)).slice(0, left);
    left -= text.length;
    files.push({ name: f.name, text, relation: "card", numberEvidence: true });
  }
  return { card, files };
}
