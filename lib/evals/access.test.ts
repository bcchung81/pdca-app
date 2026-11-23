import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { AppRole } from "../auth/access.ts";
import { canManageEval, canReadEval } from "./access.ts";

const ROLES: AppRole[] = ["dept_user", "pmo", "admin"];

test("쓰기 판정: 역할 3 × 평가담당 유무 × 팀 유무 — 관리자는 늘, 성과관리팀은 평가담당일 때만, 부서 담당자는 평가담당 + 팀", () => {
  for (const role of ROLES) {
    for (const assigned of [false, true]) {
      for (const hasTeam of [false, true]) {
        const want = role === "admin" ? true : role === "pmo" ? assigned : assigned && hasTeam;
        assert.equal(canManageEval({ role, hasTeam }, assigned), want, `${role} 평가담당=${assigned} 팀=${hasTeam}`);
      }
    }
  }
});

test("쓰기 판정: 성과관리팀은 평가담당이 아니면 쓰지 못함(보기만)", () => {
  assert.equal(canManageEval({ role: "pmo", hasTeam: true }, false), false);
  assert.equal(canManageEval({ role: "pmo", hasTeam: false }, false), false);
});

test("보기 판정: 보이는 평가구분이 아니면 누구도 못 보고, 부서 담당자는 평가담당일 때만", () => {
  for (const role of ROLES) for (const assigned of [false, true]) assert.equal(canReadEval({ role, hasTeam: true }, assigned, false), false);
  assert.equal(canReadEval({ role: "admin", hasTeam: false }, false, true), true);
  assert.equal(canReadEval({ role: "pmo", hasTeam: false }, false, true), true);
  assert.equal(canReadEval({ role: "dept_user", hasTeam: true }, false, true), false);
  assert.equal(canReadEval({ role: "dept_user", hasTeam: true }, true, true), true);
  assert.equal(canReadEval({ role: "dept_user", hasTeam: false }, true, true), false);
});

// ── 쓰기 액션 가드 정적 시험(app/(app)/evals 폴더 전체 — 회차 3·4에 생기는 액션 파일도 걸림) ──────────────────────

const EVALS_DIR = join(import.meta.dirname, "..", "..", "app", "(app)", "evals");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** "use server" 파일의 내보낸 함수 이름과 본문(다음 export 앞까지) */
function exportedActions(src: string): Array<{ name: string; body: string }> {
  const heads = [...src.matchAll(/^export\s+(?:async\s+function\s+(\w+)|const\s+(\w+)\s*=\s*async)/gm)];
  return heads.map((m, i) => ({ name: m[1] ?? m[2], body: src.slice(m.index, heads[i + 1]?.index ?? src.length) }));
}

const actionFiles = walk(EVALS_DIR).filter((f) => /\.tsx?$/.test(f) && /^\s*["']use server["']/.test(readFileSync(f, "utf8")));

test("평가구분 서버 액션 파일이 있고 설정 화면 액션이 들어 있음", () => {
  assert.ok(actionFiles.some((f) => f.endsWith(join("settings", "actions.ts"))));
});

test("평가구분 서버 액션: 내보낸 함수마다 맨 앞 previewWriteBlocked → requireEvalManager, requireAtLeast로 판정하지 않음", () => {
  let n = 0;
  for (const file of actionFiles) {
    const src = readFileSync(file, "utf8");
    assert.ok(!/requireAtLeast\(/.test(src), `${file}: requireAtLeast로 쓰기를 판정하지 않음(성과관리팀은 보기만)`);
    for (const a of exportedActions(src)) {
      n++;
      const pw = a.body.indexOf("previewWriteBlocked()");
      const em = a.body.indexOf("requireEvalManager(");
      assert.ok(pw >= 0, `${file} ${a.name}: previewWriteBlocked를 안 부름`);
      assert.ok(em >= 0, `${file} ${a.name}: requireEvalManager를 안 부름`);
      assert.ok(pw < em, `${file} ${a.name}: previewWriteBlocked가 requireEvalManager보다 앞이어야 함`);
      const firstDb = a.body.search(/createClient\(|createAdminClient\(|\.from\(/);
      assert.ok(firstDb < 0 || em < firstDb, `${file} ${a.name}: 사용자 확인 전에 DB를 부름`);
    }
  }
  assert.ok(n >= 2, "설정 화면 액션 2개 이상");
});
