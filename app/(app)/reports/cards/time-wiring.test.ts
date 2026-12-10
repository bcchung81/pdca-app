// 시간 규칙 배선 시험(2026-12-10 X-04·X-01 — 정적, 줄 번호가 아니라 함수 이름·호출 모양에 묶음).
// ① AI 서버 액션(호출 기록을 여는 함수 — startAiJob·startAiRequest(s)·beginAi·beginAiBatch·beginJob·beginUnitAi·beginUnitJob)을 부르는 "use server" 모듈을
//    (app·components 안 import로 이어서) 쓰는 화면(page.tsx)은 maxDuration 800 — 함수 시간(800초)이 고치기 기한 690초·호출 마감 770초의 전제(lib/ai/fix-policy.ts·api-errors.ts).
//    새 화면이 AI 액션을 쓰기 시작하면 이 시험이 잡음. 예외는 아래 표(까닭 + 근거 단언).
// ② draft-write.ts의 분량 보강(runMgFill) 네 곳·주요사업 집필(callReportSectionFitted)은 서버 액션 진입 시각(p.entryAt)을 기한 기준점으로, Vercel 기한(fixDeadlineMs())을 넘김 —
//    첫 블록 어림(firstMs)은 1차 집필 호출 시간 그대로(진입부터가 아님).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

/** app·components 안의 .ts·.tsx(시험 제외) */
function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(join(ROOT, p)).isDirectory()) return n === "node_modules" ? [] : sources(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}
/** 상대 import 대상(확장자 생략·index 포함) — 타입만 가져오는 줄(import type·export type)은 실행에 안 들어가 빼고, app·components 밖(lib 등)은 따라가지 않음 */
function imports(p: string): string[] {
  const src = read(p).replace(/^\s*(import|export) type\b[^;]*;/gm, "");
  const out: string[] = [];
  for (const m of src.matchAll(/(?:from|import\()\s*"(\.{1,2}\/[^"]+)"/g)) {
    const base = resolve(ROOT, dirname(p), m[1]);
    const hit = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((x) => base + x).find((f) => existsSync(f) && statSync(f).isFile());
    if (hit) {
      const rel = relative(ROOT, hit);
      if (rel.startsWith("app/") || rel.startsWith("components/")) out.push(rel);
    }
  }
  return out;
}
const AI_START = /\b(startAiJob|startAiRequests?|beginAi|beginAiBatch|beginJob|beginUnitAi|beginUnitJob)\(/;
/** 주석을 뺀 코드(설명 글 속 함수 이름은 호출이 아님) */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const FILES = [...sources("app"), ...sources("components")];
const aiActions = new Set(FILES.filter((f) => /^["']use server["'];?/m.test(read(f)) && AI_START.test(code(read(f)))));
const isAction = (f: string) => /^["']use server["'];?/m.test(read(f));
/** 따라가지 않는 부품(까닭 단언): 카드 편집기를 늘 보기 전용으로 그려 AI 검토 액션을 열지 않음(평가구분 과제 매칭 원장 보기·월간 점검 카드 보기) */
const READ_ONLY_VIA: Record<string, () => boolean> = {
  "components/workspace/card-split.tsx": () => /<CardEditor\b[^>]*\breadOnly\b/.test(read("components/workspace/card-split.tsx")),
};
/** 화면 → 그 화면이 (이어서) 쓰는 AI 액션 모듈 — 서버 액션 모듈 안의 import(서버끼리)는 따라가지 않음(화면이 부르는 액션이 아님) */
function aiOf(page: string): string[] {
  const seen = new Set<string>();
  const stack = [page];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    if (!isAction(f) && !READ_ONLY_VIA[f]) stack.push(...imports(f));
  }
  return [...seen].filter((f) => aiActions.has(f));
}
const maxDurationOf = (page: string) => Number(read(page).match(/^export const maxDuration = (\d+);/m)?.[1] ?? NaN);

/**
 * 예외 액션 모듈(까닭 + 근거 단언): 운영(Vercel)에서 AI를 부르지 않아 그 모듈만 쓰는 화면은 함수 기본 시간으로 둠. 근거가 사라지면(예: Vercel 거절을 지움) 시험이 실패해 예외가 썩지 않게 함.
 * 거절 자체는 F2 시험(X-05)이 지키고 여기서는 예외의 전제만 확인
 */
const PARTS = "app/(app)/reports/business/[unit]/parts/actions.ts";
const EXCEPT: Record<string, { why: string; holds: () => boolean }> = {
  // X-05(2026-12-10 사용자 결정): R5 「AI로 문장 채우기」(fillUnitPartsAi — 이 모듈의 유일한 AI 시작)는 로컬 CLI로만, 운영은 AI 전에 서버 거절
  [PARTS]: {
    why: "R5 AI는 Vercel에서 서버 거절(X-05)",
    holds: () => {
      const src = code(read(PARTS));
      const fn = /export async function fillUnitPartsAi[\s\S]*?\n\}/.exec(src)?.[0] ?? "";
      const ai = src.match(new RegExp(AI_START.source, "g")) ?? [];
      return fn.includes("process.env.VERCEL") && fn.indexOf("process.env.VERCEL") < fn.search(AI_START) && ai.length === (fn.match(new RegExp(AI_START.source, "g")) ?? []).length;
    },
  },
};

test("AI 액션을 쓰는 화면은 maxDuration 800(새 화면도 잡음) — 예외는 까닭이 지금도 맞을 때만", () => {
  const pages = FILES.filter((f) => f.startsWith("app/") && f.endsWith("/page.tsx"));
  const found = pages.map((p) => ({ p, ai: aiOf(p) })).filter((x) => x.ai.length);
  // 지금 AI 작업을 여는 화면 둘은 반드시 찾음(탐색이 망가지면 빈 목록으로 통과하지 않게)
  for (const must of ["app/(app)/reports/cards/[uid]/page.tsx", "app/(app)/evals/[unit]/page.tsx"]) assert.ok(found.some((x) => x.p === must), `탐색이 ${must}를 못 찾음`);
  for (const [f, holds] of Object.entries(READ_ONLY_VIA)) assert.ok(holds(), `${f}: 보기 전용이 아니게 됨 — 따라가지 않는 목록에서 빼세요`);
  for (const [a, e] of Object.entries(EXCEPT)) {
    assert.ok(aiActions.has(a), `예외 ${a}가 더는 AI를 시작하지 않음 — 예외를 지우세요`);
    assert.ok(e.holds(), `${a}: 예외 까닭(${e.why})이 더는 맞지 않음 — 그 모듈을 쓰는 화면에 maxDuration 800을 두거나 예외를 고치세요`);
  }
  for (const { p, ai } of found) {
    const need = ai.filter((a) => !EXCEPT[a]);
    if (need.length) assert.equal(maxDurationOf(p), 800, `${p}: AI 액션(${need.join(", ")})을 쓰는데 maxDuration이 800이 아님`);
  }
});

/** 함수 본문(이름으로 찾아 첫 줄부터 맨 앞 열의 닫는 괄호까지) */
function body(src: string, name: string): string {
  const i = src.search(new RegExp(`^(export )?async function ${name}\\(`, "m"));
  assert.ok(i >= 0, `함수 ${name} 없음`);
  return src.slice(i, src.indexOf("\n}\n", i));
}
/** 본문 안 호출 하나의 인자 글(괄호 짝으로) */
function callArgs(src: string, callee: string): string {
  const i = src.indexOf(`${callee}(`);
  assert.ok(i >= 0, `${callee} 호출 없음`);
  let depth = 0;
  for (let k = i + callee.length; k < src.length; k++) {
    if (src[k] === "(") depth++;
    else if (src[k] === ")" && --depth === 0) return src.slice(i + callee.length + 1, k);
  }
  throw new Error(`${callee} 괄호가 안 닫힘`);
}

const DW = read("app/(app)/reports/cards/draft-write.ts");

test("분량 보강 네 곳(경영관리 집필·지표 집필·경영관리 보강 다시·지표 보강 다시): 기한 기준점 = 서버 액션 진입(t0: p.entryAt) · Vercel 기한(deadlineMs: fixDeadlineMs())", () => {
  for (const fn of ["writeMgDraftWork", "writeUnitDraftWork", "fillMgAgainWork", "fillUnitAgainWork"]) {
    const args = callArgs(body(DW, fn), "runMgFill");
    assert.match(args, /\bt0: p\.entryAt\b/, `${fn}: runMgFill 기한 기준점이 진입 시각이 아님`);
    assert.match(args, /\bdeadlineMs: fixDeadlineMs\(\)/, `${fn}: runMgFill에 Vercel 기한(fixDeadlineMs())을 안 넘김`);
  }
});

test("분량 보강 첫 블록 어림(firstMs)은 1차 집필 호출 시간 — 진입부터 세지 않음(준비 시간만큼 부풀면 보강이 덜 돎)", () => {
  for (const fn of ["writeMgDraftWork", "writeUnitDraftWork"]) {
    const b = body(DW, fn);
    assert.match(b, /const t0 = Date\.now\(\);\n\s+try \{\n\s+const call = await callReportDraftMg\(/, `${fn}: t0가 1차 집필 호출 바로 앞이 아님`);
    assert.match(b, /const firstMs = Date\.now\(\) - t0;/, `${fn}: firstMs가 1차 집필 호출 시간이 아님`);
    assert.match(callArgs(b, "runMgFill"), /(^|[{,]\s*)firstMs(,|\s*})/, `${fn}: runMgFill에 firstMs를 그대로 넘기지 않음`);
  }
  for (const fn of ["fillMgAgainWork", "fillUnitAgainWork"]) assert.match(callArgs(body(DW, fn), "runMgFill"), /firstMs: FILL_AGAIN_FIRST_MS/, fn);
});

test("주요사업 집필(writeDraftWork)·경영관리·지표 집필: AI 입력에 진입 시각(entryAt: p.entryAt) — 자동 고치기 기한·호출 마감이 진입부터(lib/ai/run.ts)", () => {
  assert.match(callArgs(body(DW, "writeDraftWork"), "callReportSectionFitted"), /\bentryAt: p\.entryAt\b/);
  for (const fn of ["writeMgDraftWork", "writeUnitDraftWork"]) assert.match(callArgs(body(DW, fn), "callReportDraftMg"), /\bentryAt: p\.entryAt\b/, fn);
});

test("구성안만 쓰는 AI 저장(카드·지표)은 구성안 쪽 지문을 넘김(saveOutlineSide — X-03): 행 버전만 넘기면 본문 고침 한 번에 결과를 버림", () => {
  const OA = read("app/(app)/reports/cards/outline-actions.ts");
  const saves = [...OA.matchAll(/await (saveOutlineRow|saveUnitOutlineRow)\(([^;]*)\);/g)];
  assert.ok(saves.length >= 7, `AI 구성안 저장 ${saves.length}곳`);
  for (const m of saves) assert.match(m[2], /, (jp|p|o)\.outlineBase$|, at\.side$/, `${m[1]}(${m[2].slice(0, 60)}…): 구성안 지문을 안 넘김`);
  // 정의 한 문장 안(세미콜론까지)에서 saveOutlineSide를 부름
  assert.match(OA, /const saveOutlineRow = [^;]*saveOutlineSide\(/);
  assert.match(OA, /const saveUnitOutlineRow = [^;]*saveOutlineSide\(/);
});

test("여러 안 고르기(경영관리 절·지표 절): 만든 뒤 바뀐 것을 행 버전이 아니라 구성안 쪽 지문으로 판정(o.outlineBase !== at.side — 본문만 바뀌었으면 고를 수 있음, X-03)", () => {
  const OA = read("app/(app)/reports/cards/outline-actions.ts");
  for (const fn of ["adoptOutlineAlternative", "adoptUnitAlternative"]) {
    const b = body(OA, fn);
    assert.match(b, /const at = readAltsVersion\(raw\?\.version\);/, `${fn}: 여러 안 버전(행 버전|지문)을 안 읽음`);
    assert.match(b, /at\.side === null \? o\.version !== at\.base : o\.outlineBase !== at\.side/, `${fn}: 지문 비교가 아님(행 버전 비교로 되돌리면 본문 고침 한 번에 고르기가 막힘)`);
  }
});

test("작업 행 준비 ms(X-01 ③): 카드 beginJob·지표 beginUnitJob 둘 다 첫 행 끝맺기에 withPrep(started.reqs, p.entryAt)", () => {
  for (const [f, fn] of [["app/(app)/reports/cards/draft-prepare.ts", "beginJob"], ["app/(app)/evals/prepare-unit.ts", "beginUnitJob"]] as const) {
    assert.match(body(read(f), fn), /reqs: withPrep\(started\.reqs, p\.entryAt\)/, `${f} ${fn}: 작업 행에 준비 ms를 안 남김`);
  }
});
