// 「AI로 문장 채우기」는 로컬 CLI로만(2026-12-10 결정) — 운영(Vercel)은 서버가 AI를 부르기 전에 거절하고 화면은 단추를 안 그림
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const DIR = "app/(app)/reports/business/[unit]/parts";

test("카드 밖 부분 AI 채우기: VERCEL이면 역할 확인 바로 뒤, AI 호출 전에 거절하고 화면에는 서버 판정으로 단추를 숨김", () => {
  const src = read(`${DIR}/actions.ts`);
  const body = src.slice(src.indexOf("export async function fillUnitPartsAi("));
  const refuse = body.search(/if \(process\.env\.VERCEL\) return \{ ok: false/);
  assert.ok(refuse > body.indexOf('atLeast(w.me.role, "pmo")'), "맨 앞 가드 뒤에 거절 줄");
  for (const later of ["loadUnitMaterials(", "startAiRequest(", "callReportUnitMg("]) assert.ok(refuse < body.indexOf(later), `${later}보다 먼저`);
  assert.match(read(`${DIR}/page.tsx`), /aiEnabled=\{!process\.env\.VERCEL\}/);
  assert.match(read("components/reports/unit-parts-workspace.tsx"), /const canAi = props\.aiEnabled &&/);
});
