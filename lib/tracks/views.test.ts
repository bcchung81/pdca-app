// 머리띠 보기(lib/tracks/views.ts) 시험 — 막는 회귀: 평가구분 보기를 더하면서 지표가 없는(보이는 평가구분이 빈) 지금 운영에서
// 트랙 결정·머리띠 조건·메뉴·첫 화면이 바뀌는 것(구현계획 §3.1 불변 조건, §7.2 「보기 불변」).

import assert from "node:assert/strict";
import { test } from "node:test";
import { navSectionsFor } from "../../components/shell/nav-items.ts";
import { type AppRole, homeFor } from "../auth/access.ts";
import type { EvalKind } from "../evals/kinds.ts";
import { type TrackId, resolveTrack } from "./index.ts";
import { CARD_TRACK_ONLY_MSG, VIEW_ORDER, cardTrackOf, isCardView, parseView, resolveView, visibleViews } from "./views.ts";

const ROLES: AppRole[] = ["dept_user", "pmo", "admin"];
const COOKIES = [undefined, "주요사업", "경영관리", "기관장평가", "동반성장", "<script>"];
/** 카드 트랙 집합 × getTrack이 resolveTrack에 넘기는 집합(성과관리팀·관리자는 빈 집합 — lib/tracks/current.ts deptTracks) */
const CARD_SETS: Array<{ name: string; cardTracks: ReadonlySet<TrackId> | "all"; dept: ReadonlySet<TrackId> }> = [
  { name: "없음", cardTracks: new Set(), dept: new Set() },
  { name: "주요사업만", cardTracks: new Set(["주요사업"]), dept: new Set(["주요사업"]) },
  { name: "경영관리만", cardTracks: new Set(["경영관리"]), dept: new Set(["경영관리"]) },
  { name: "둘 다", cardTracks: new Set(["주요사업", "경영관리"]), dept: new Set(["주요사업", "경영관리"]) },
  { name: "all", cardTracks: "all", dept: new Set() },
];
const NONE = new Set<EvalKind>();

test("보기 네 값: 순서는 경영관리·주요사업·기관장평가·동반성장, 모르는 값은 null", () => {
  assert.deepEqual(VIEW_ORDER, ["경영관리", "주요사업", "기관장평가", "동반성장"]);
  for (const v of VIEW_ORDER) assert.equal(parseView(v), v);
  for (const v of [undefined, null, "", "가점", "동반 성장", "<script>"]) assert.equal(parseView(v), null, String(v));
  assert.deepEqual(VIEW_ORDER.map(isCardView), [true, true, false, false]);
  assert.deepEqual(VIEW_ORDER.map(cardTrackOf), ["경영관리", "주요사업", null, null]);
  assert.ok(CARD_TRACK_ONLY_MSG.includes("과제 트랙"));
});

test("불변(전수): 보이는 평가구분이 없으면 resolveView = resolveTrack, 머리띠는 두 카드 트랙이 다 보일 때만, 메뉴·첫 화면은 인자 없는 호출과 같음", () => {
  let n = 0;
  for (const { name, cardTracks, dept } of CARD_SETS) {
    const views = visibleViews({ cardTracks, evalKinds: NONE });
    assert.ok(views.every(isCardView), `${name}: 평가구분 보기 없음`);
    const both = cardTracks === "all" || (cardTracks.has("주요사업") && cardTracks.has("경영관리"));
    assert.equal(views.length >= 2, both, `${name}: 머리띠 조건(전: 두 트랙 과제가 다 보임)`);
    for (const cookie of COOKIES) {
      const view = resolveView(cookie, views);
      assert.equal(view, resolveTrack(cookie, dept), `${name} · 쿠키 ${cookie}`);
      for (const role of ROLES) {
        assert.deepEqual(navSectionsFor(role, view), navSectionsFor(role), `${name} · 쿠키 ${cookie} · ${role} 메뉴`);
        assert.equal(homeFor(role, view), homeFor(role), `${name} · 쿠키 ${cookie} · ${role} 첫 화면`);
        n++;
      }
    }
  }
  assert.equal(n, 5 * 6 * 3);
});

test("인자 없는 메뉴·첫 화면은 평가구분 작업 전과 같음(2026-11-23 출력 못박음)", () => {
  const before = {"dept_user":[{"id":"dept","title":"내 업무","items":[{"href":"/my","label":"내 과제","icon":"mytasks","tabs":[{"href":"/my","label":"과제"},{"href":"/my/inspections","label":"점검 결과"}]},{"href":"/my/report","label":"경평 초안","icon":"draft","also":["/reports"]},{"href":"/knowledge","label":"공통 지식","icon":"book"}]}],"pmo":[{"id":"pmo","title":"성과관리팀","items":[{"href":"/dashboard","label":"현황","icon":"home"},{"href":"/cards","label":"과제 원장","icon":"ledger","tabs":[{"href":"/cards","label":"원장"},{"href":"/cards/import","label":"현행화"},{"href":"/cards/archive","label":"보관함"}]},{"href":"/inspections","label":"월간 점검","icon":"inspect","tabs":[{"href":"/inspections","label":"점검"},{"href":"/inspections/summary","label":"취합 보고"}]},{"href":"/reports","label":"경평 초안","icon":"report","tabs":[{"href":"/reports","label":"보고서 현황"},{"href":"/reports/cards","label":"과제별 초안"},{"href":"/reports/outline","label":"목차·쪽 배정"},{"href":"/reports/business","label":"사업 조판"}]},{"href":"/knowledge","label":"공통 지식","icon":"book","tabs":[{"href":"/knowledge","label":"검색"},{"href":"/links","label":"지적·과제 연결"}]},{"href":"/users","label":"사용자","icon":"users","tabs":[{"href":"/users","label":"사용자·담당 과제"},{"href":"/users/import","label":"일괄 등록"}]}]},{"id":"dept","title":"부서 화면","items":[{"href":"/my","label":"부서 화면 보기","icon":"mytasks","tabs":[{"href":"/my","label":"과제"},{"href":"/my/inspections","label":"점검 결과"},{"href":"/my/report","label":"경평 초안"}]}]},{"id":"admin","title":"관리","items":[{"href":"/admin/usage","label":"관리","icon":"usage","tabs":[{"href":"/admin/usage","label":"AI 사용량"},{"href":"/admin/access-events","label":"권한 변경 기록"},{"href":"/admin/library","label":"공통 자료·틀"}]}]}],"admin":[{"id":"pmo","title":"성과관리팀","items":[{"href":"/dashboard","label":"현황","icon":"home"},{"href":"/cards","label":"과제 원장","icon":"ledger","tabs":[{"href":"/cards","label":"원장"},{"href":"/cards/import","label":"현행화"},{"href":"/cards/archive","label":"보관함"}]},{"href":"/inspections","label":"월간 점검","icon":"inspect","tabs":[{"href":"/inspections","label":"점검"},{"href":"/inspections/summary","label":"취합 보고"}]},{"href":"/reports","label":"경평 초안","icon":"report","tabs":[{"href":"/reports","label":"보고서 현황"},{"href":"/reports/cards","label":"과제별 초안"},{"href":"/reports/outline","label":"목차·쪽 배정"},{"href":"/reports/business","label":"사업 조판"}]},{"href":"/knowledge","label":"공통 지식","icon":"book","tabs":[{"href":"/knowledge","label":"검색"},{"href":"/links","label":"지적·과제 연결"}]},{"href":"/users","label":"사용자","icon":"users","tabs":[{"href":"/users","label":"사용자·담당 과제"},{"href":"/users/import","label":"일괄 등록"}]}]},{"id":"dept","title":"부서 화면","items":[{"href":"/my","label":"부서 화면 보기","icon":"mytasks","tabs":[{"href":"/my","label":"과제"},{"href":"/my/inspections","label":"점검 결과"},{"href":"/my/report","label":"경평 초안"}]}]},{"id":"admin","title":"관리","items":[{"href":"/admin/usage","label":"관리","icon":"usage","tabs":[{"href":"/admin/usage","label":"AI 사용량"},{"href":"/admin/access-log","label":"접속 기록","min":"admin"},{"href":"/admin/access-events","label":"권한 변경 기록"},{"href":"/admin/library","label":"공통 자료·틀"}]}]}]};
  for (const role of ROLES) assert.deepEqual(JSON.parse(JSON.stringify(navSectionsFor(role))), (before as Record<string, unknown>)[role], role);
  assert.equal(homeFor("dept_user"), "/my");
  assert.equal(homeFor("pmo"), "/dashboard");
  assert.equal(homeFor("admin"), "/dashboard");
});

test("보이는 보기: 카드 트랙 ∪ 보이는 평가구분, 늘 VIEW_ORDER 순", () => {
  const sg = new Set<EvalKind>(["동반성장"]);
  assert.deepEqual(visibleViews({ cardTracks: "all", evalKinds: sg }), ["경영관리", "주요사업", "동반성장"]);
  assert.deepEqual(visibleViews({ cardTracks: "all", evalKinds: new Set(["동반성장", "기관장평가"]) }), VIEW_ORDER);
  assert.deepEqual(visibleViews({ cardTracks: new Set(["주요사업"]), evalKinds: sg }), ["주요사업", "동반성장"]);
  assert.deepEqual(visibleViews({ cardTracks: new Set(), evalKinds: sg }), ["동반성장"], "과제 담당 없는 평가담당");
  assert.deepEqual(visibleViews({ cardTracks: new Set(), evalKinds: NONE }), []);
});

test("보기 결정: 고른 값이 보이면 그대로, 안 보이는 평가구분은 카드 트랙으로, 카드 트랙이 없으면 첫 보기", () => {
  const all = visibleViews({ cardTracks: "all", evalKinds: new Set(["동반성장"]) });
  assert.equal(resolveView("동반성장", all), "동반성장");
  assert.equal(resolveView("기관장평가", all), "주요사업", "지표가 없는 평가구분은 안 보임 → 기본 트랙");
  assert.equal(resolveView("경영관리", all), "경영관리");
  assert.equal(resolveView(undefined, all), "주요사업");
  const sgOnly = visibleViews({ cardTracks: new Set(), evalKinds: new Set(["동반성장"]) });
  for (const c of COOKIES) assert.equal(resolveView(c, sgOnly), "동반성장", `평가담당만 · 쿠키 ${c}`);
  const mgSg = visibleViews({ cardTracks: new Set(["경영관리"]), evalKinds: new Set(["동반성장"]) });
  assert.equal(resolveView(undefined, mgSg), "경영관리", "주요사업이 안 보이면 VIEW_ORDER 첫 값");
  assert.equal(resolveView("기관장평가", mgSg), "경영관리");
  assert.equal(resolveView("동반성장", mgSg), "동반성장");
});

test("평가구분 보기의 메뉴·첫 화면: 지표 초안·설정, 성과관리팀·관리자는 사용자·관리 메뉴 유지", () => {
  for (const kind of ["기관장평가", "동반성장"] as const) {
    const dept = navSectionsFor("dept_user", kind);
    assert.deepEqual(dept.map((s) => s.id), ["eval"]);
    assert.equal(dept[0].title, kind);
    assert.deepEqual(dept[0].items.map((i) => [i.href, i.label]), [["/evals", "지표 초안"], ["/evals/settings", "설정"]]);
    for (const role of ["pmo", "admin"] as const) {
      const s = navSectionsFor(role, kind);
      assert.deepEqual(s.map((x) => x.id), ["eval", "pmo", "admin"]);
      assert.deepEqual(s[1].items.map((i) => i.href), ["/users"]);
      assert.deepEqual(s[2], navSectionsFor(role).find((x) => x.id === "admin"), "관리 메뉴는 카드 트랙과 같음");
      assert.equal(s.flatMap((x) => x.items).some((i) => ["/cards", "/inspections", "/reports", "/my", "/knowledge"].includes(i.href)), false, "카드 화면 메뉴 없음");
    }
    for (const role of ROLES) assert.equal(homeFor(role, kind), "/evals");
  }
});
