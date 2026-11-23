// 카드 트랙 화면의 맨 앞 가드 정적 시험 — 막는 회귀: 머리띠에서 평가구분(기관장평가·동반성장)을 고른 채 카드 화면·내려받기·일괄 쓰기를 부르면
// getTrack()이 조용히 주요사업으로 떨어져 주요사업 내용을 그리거나(화면) 주요사업 과제를 일괄로 바꾸는 것(액션). 새 파일이 getTrack()을 부르기 시작하면 이 목록에 넣고 가드를 달아야 통과
// (구현계획 docs/plan/동반성장-비계량-구현계획-2026-11-23.md §3.1·§7.2 「가드 정적 시험」).

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");

/** getTrack()의 정의(current.ts)와 부서 화면 범위(scope.ts — 가드한 부서 화면에서만 불림)는 빼고 셈 */
const EXCLUDED = new Set(["lib/tracks/current.ts", "lib/auth/scope.ts"]);

type Kind = "page" | "route" | "action" | "layout";
const GUARDED: Record<string, Kind> = {
  "app/(app)/cards/page.tsx": "page",
  "app/(app)/dashboard/page.tsx": "page",
  "app/(app)/inspections/page.tsx": "page",
  "app/(app)/inspections/summary/page.tsx": "page",
  "app/(app)/knowledge/page.tsx": "page",
  "app/(app)/my/page.tsx": "page",
  "app/(app)/my/inspections/page.tsx": "page",
  "app/(app)/my/report/page.tsx": "page",
  "app/(app)/reports/page.tsx": "page",
  "app/(app)/reports/business/page.tsx": "page",
  "app/(app)/reports/cards/page.tsx": "page",
  "app/(app)/reports/outline/page.tsx": "page",
  "app/(app)/cards/export/route.ts": "route",
  "app/(app)/inspections/export/route.ts": "route",
  "app/(app)/inspections/summary/md/route.ts": "route",
  "app/(app)/cards/actions.ts": "action",
  "app/(app)/inspections/actions.ts": "action",
  "app/(app)/reports/actions.ts": "action",
  "app/(app)/layout.tsx": "layout",
};

const CALL = "getTrack(";
const PAGE_GUARD = /if \(!\(await getCardTrack\(\)\)\) return <CardTrackOnly title="[^"]+" \/>;/;
const ROUTE_GUARD = 'if (!(await getCardTrack())) return new Response("Not Found", { status: 404 });';
const ACTION_GUARD = "if (!(await getCardTrack())) return { ok: false, message: CARD_TRACK_ONLY_MSG };";

function sources(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") ? [] : sources(rel);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [relative(root, join(root, rel))] : [];
  });
}

const callers = ["app", "lib", "components"].flatMap(sources).filter((f) => !EXCLUDED.has(f) && readFileSync(join(root, f), "utf8").includes(CALL));
const count = (s: string, needle: string) => s.split(needle).length - 1;

test("getTrack()을 부르는 파일 = 가드 목록(정의·부서 범위 제외) — 페이지 12 · 라우트 3 · 액션 3 · 레이아웃 1, 호출 20곳", () => {
  assert.deepEqual([...callers].sort(), Object.keys(GUARDED).sort(), "목록 밖에서 getTrack()을 부르면 가드를 달고 이 목록에 넣음");
  const kinds = Object.values(GUARDED);
  assert.deepEqual(["page", "route", "action", "layout"].map((k) => kinds.filter((x) => x === k).length), [12, 3, 3, 1]);
  const calls = callers.reduce((n, f) => n + count(readFileSync(join(root, f), "utf8"), CALL), 0);
  assert.equal(calls, 20);
});

test("페이지: getTrack()보다 앞에서 평가구분 보기면 안내 화면(CardTrackOnly)", () => {
  for (const [f, kind] of Object.entries(GUARDED)) {
    if (kind !== "page") continue;
    const src = readFileSync(join(root, f), "utf8");
    const m = PAGE_GUARD.exec(src);
    assert.ok(m, `${f}: 안내 가드`);
    assert.ok(m.index < src.indexOf(CALL), `${f}: 가드가 getTrack()보다 앞`);
    assert.match(src, /import \{ CardTrackOnly \} from "[./]+components\/shell\/track-gate";/, `${f}: 안내 부품 import`);
  }
});

test("내려받기 라우트: getTrack()보다 앞에서 평가구분 보기면 404", () => {
  for (const [f, kind] of Object.entries(GUARDED)) {
    if (kind !== "route") continue;
    const src = readFileSync(join(root, f), "utf8");
    const at = src.indexOf(ROUTE_GUARD);
    assert.ok(at >= 0 && at < src.indexOf(CALL), `${f}: 404 가드가 getTrack()보다 앞`);
  }
});

test("서버 액션: getTrack()을 부르는 함수마다 그보다 앞에서 거절 메시지(일괄 쓰기가 주요사업으로 떨어지지 않게) — 4곳", () => {
  let guarded = 0;
  for (const [f, kind] of Object.entries(GUARDED)) {
    if (kind !== "action") continue;
    const src = readFileSync(join(root, f), "utf8");
    // 내보낸 함수 단위로 자름 — 한 함수 안의 getTrack() 호출마다 그 함수 머리와 호출 사이에 가드가 있어야 함
    for (const body of src.split(/\nexport async function /).slice(1)) {
      for (let at = body.indexOf(CALL); at >= 0; at = body.indexOf(CALL, at + 1)) {
        assert.ok(body.slice(0, at).includes(ACTION_GUARD), `${f} ${body.slice(0, body.indexOf("("))}: 거절 가드가 getTrack()보다 앞`);
        guarded++;
      }
    }
    assert.match(src, /import \{ CARD_TRACK_ONLY_MSG \} from "[./]+lib\/tracks\/views\.ts";/, `${f}: 안내 문구 import`);
  }
  assert.equal(guarded, 4, "setFixedLock · sendAllDrafts · prepareReports · buildReportOutline");
});

test("레이아웃: 보기(getView)로 머리띠·메뉴·첫 화면을 정하고, 평가구분 보기면 카드 트랙 배지를 세지 않음", () => {
  const src = readFileSync(join(root, "app/(app)/layout.tsx"), "utf8");
  assert.ok(src.includes("await getView()") || src.includes("getView(),"), "getView");
  assert.ok(src.includes("const cardTrack = cardTrackOf(view);"));
  assert.ok(src.includes("cardTrack ? navBadges(user, track) :"), "평가구분 보기면 배지 없음");
  assert.ok(src.includes("navSectionsFor(user.role, view)"));
  assert.ok(src.includes("homeFor(user.role, view)"));
  assert.ok(src.includes("views.length >= 2 && <TrackSwitch"), "머리띠는 보이는 보기 둘 이상일 때만");
});
