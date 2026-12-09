// 평가구분 화면 흐름 통합(2026-11-26): 옛 설정 탭 주소 넘기기(순수)와, 설정이 평가구분 공통만 남았고 지표 설정 저장이 지침을 건드리지 않음(정적)

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { legacySettingsTarget } from "./legacy.ts";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const UID = "0b6f1c2e-1111-4a2b-9c3d-123456789abc";

test("옛 주소: ?tab=unit&open=X → 작업대 지표 설정 창, ?tab=match&open=X[&card=U] → 작업대 과제 매칭 창", () => {
  assert.equal(legacySettingsTarget({ tab: "unit", open: "SG-902" }), "/evals/SG-902?unit=1");
  assert.equal(legacySettingsTarget({ tab: "match", open: "SG-901" }), "/evals/SG-901?match=1");
  assert.equal(legacySettingsTarget({ tab: "match", open: "CE-5", card: UID }), `/evals/CE-5?match=1&card=${UID}`);
  assert.equal(legacySettingsTarget({ tab: "unit", open: "SG-902", card: UID }), "/evals/SG-902?unit=1", "지표 설정 창에는 card를 안 넘김");
  assert.equal(legacySettingsTarget({ tab: ["match", "unit"], open: ["SG-901"] }), "/evals/SG-901?match=1", "여러 값이면 첫째");
});

test("옛 주소: 지표 없는 탭은 지표 목록(/evals), 평가구분 탭·탭 없음은 넘기지 않음", () => {
  assert.equal(legacySettingsTarget({ tab: "unit" }), "/evals");
  assert.equal(legacySettingsTarget({ tab: "match" }), "/evals");
  assert.equal(legacySettingsTarget({ tab: "kind" }), null);
  assert.equal(legacySettingsTarget({}), null);
  assert.equal(legacySettingsTarget({ tab: "kind", open: "SG-901" }), null);
  assert.equal(legacySettingsTarget({ tab: "other", open: "SG-901" }), null);
});

test("옛 주소: 지표는 평가구분 지표 id 꼴만, card는 uuid 꼴만 받음 — 나머지는 버림", () => {
  for (const bad of ["", "MG-3", "BZ-1", "../x", "SG-1/../../x", "https://evil.example"]) {
    assert.equal(legacySettingsTarget({ tab: "unit", open: bad }), "/evals", bad);
    assert.equal(legacySettingsTarget({ tab: "match", open: bad, card: UID }), "/evals", bad);
  }
  for (const bad of ["u-c1", `${UID}&x=1`, "1-가"]) assert.equal(legacySettingsTarget({ tab: "match", open: "SG-901", card: bad }), "/evals/SG-901?match=1", bad);
});

test("옛 주소: 안전한 from은 이어 두고 앱 밖 주소는 버림", () => {
  assert.equal(legacySettingsTarget({ tab: "unit", open: "SG-902", from: "/evals" }), "/evals/SG-902?unit=1&from=%2Fevals");
  assert.equal(legacySettingsTarget({ tab: "unit", open: "SG-902", from: "//evil.example" }), "/evals/SG-902?unit=1");
});

test("설정 화면은 평가구분 공통만: 탭·지표 표·매칭 표·지표 설정 창이 없고, 옛 주소는 넘김", () => {
  const page = src("./page.tsx");
  for (const gone of ["LinkTabs", "MatchTable", "UnitPeek", "MatchPeek", "SlotList", "UnitSettingsForm", "tab=unit", "tab=match"]) assert.ok(!page.includes(gone), gone);
  assert.match(page, /legacySettingsTarget\(/);
  assert.match(page, /redirect\(moved\)/);
});

test("지표 설정 저장(saveUnitSettings)은 지침(guide)을 읽지도 보내지도 않음 — 지침은 saveUnitGuide만", () => {
  const actions = src("./actions.ts");
  const body = (name: string) => {
    const at = actions.indexOf(`export async function ${name}(`);
    const next = actions.indexOf("export async function", at + 1);
    return actions.slice(at, next === -1 ? undefined : actions.lastIndexOf("\n/**", next));
  };
  const unit = body("saveUnitSettings");
  assert.ok(unit.length > 100);
  assert.ok(!/guide/.test(unit), "saveUnitSettings 본문에 guide가 없음");
  // 2026-12-07(EVS F1): 평가내용 칸(evals)도 보냄 — 양식에 평가내용 칸이 있을 때만, 지침은 여전히 안 보냄
  assert.match(unit, /\.update\(\{ pages: pages\.value, item_notes: itemNotes, \.\.\.\(evals !== undefined \? \{ evals \} : \{\}\), updated_by/);
  assert.match(body("saveUnitGuide"), /\.update\(\{ guide: guide\.value, updated_by/);
  // 동시 편집: 불러올 때 지침 판(base)과 지금 글을 대조하고 updated_at 조건으로 update
  for (const name of ["saveUnitGuide", "saveKindGuide"]) {
    assert.match(body(name), /guideConflict\(str\(formData\.get\("base"\)\)/, name);
    assert.match(body(name), /\.eq\("updated_at", cur\.updated_at\)/, name);
  }
  const form = src("../../../../components/evals/settings-forms.tsx");
  const unitForm = form.slice(form.indexOf("export function UnitSettingsForm"), form.indexOf("export function UnitGuideForm"));
  assert.ok(!/GuideField|name="guide"/.test(unitForm), "지표 설정 양식에 지침 칸이 없음");
});

test("설정 양식은 양식 전체에 updatedAt key를 주지 않음 — 저장 결과 문구가 남도록 칸 묶음에만(version)", () => {
  const form = src("../../../../components/evals/settings-forms.tsx");
  for (const place of ["page.tsx", "../../../../components/evals/unit-peek.tsx", "../[unit]/page.tsx"]) {
    const text = src(place);
    assert.ok(!/<(Kind\w+Form|Unit\w+Form)[^>]*\bkey=/.test(text), `${place}: 설정 양식에 key를 주면 저장 뒤 다시 마운트돼 「저장했습니다」가 사라짐`);
  }
  assert.ok(/<GuideField key=\{version\}/.test(form) && /<GroupFields key=\{version\}/.test(form) && /<UnitSettingsFields key=\{version\}/.test(form));
});
