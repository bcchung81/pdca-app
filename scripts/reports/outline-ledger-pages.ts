// 경평 초안 목차·쪽 배정 운영 반영(2026-12-02 사용자 결정 — 주요사업 기본 쪽 배정 = 원장 [Np], 경영관리 본보고서 밖 카드):
//   node --conditions=react-server --env-file-if-exists=.env.local scripts/reports/outline-ledger-pages.ts [--year 2026] [--write]
// 기본은 드라이런: 바뀔 report_outline 행의 전후 값을 보여 주기만 합니다(DB 읽기만).
//  (a) 주요사업: 사업마다 지금 pages가 예전 기본값(실행과제 원장 메모를 뗀 글로 만든 buildOutline — splitBudget)과 모두 같으면(사람이 안 고침)
//      새 기본값(lib/reports/outline.ts buildOutline — 원장 [Np])으로 pages만 바꿈. 하나라도 다르거나 목차에 없는 과제가 있으면 그 사업은 건너뛰고 이유를 적음.
//  (b) 경영관리: 본보고서 밖 카드(lib/reports/mg-items.ts MG_OUTSIDE_REPORT) 행의 section·subsection·pages·included를 buildMgOutline 값으로(included false).
// section·subsection 글(주요사업)과 그 밖의 행은 건드리지 않습니다.
// --write: 바꾸기 전 원래 행을 ~/pdca-backups/<YYMMDD>-outline-ledger-pages/<연도>.json에 남긴 뒤, 행마다 updated_at 조건으로 씁니다(그사이 바뀐 행은 건너뜀).
// 필요한 환경변수(.env.local): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY

import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { MG_OUTSIDE_REPORT, reportCardsOf, reportUnitOf } from "../../lib/reports/mg-items.ts";
import { buildMgOutline } from "../../lib/reports/mg-page-plan.ts";
import { loadMgPageRefs } from "../../lib/reports/mg-queries.ts";
import { type OutlineCard, buildOutline, outlineMemo } from "../../lib/reports/outline.ts";
import { DEFAULT_TRACK, MGMT_TRACK } from "../../lib/tracks/index.ts";

const args = process.argv.slice(2);
const arg = (f: string) => (args.includes(f) ? args[args.indexOf(f) + 1] : null);
const WRITE = args.includes("--write");
const year = Number(arg("--year") ?? 2026);

interface CardRow {
  id: string;
  eval_unit_id: string;
  task_no: string;
  tb: string | null;
  et: string | null;
  etn: string | null;
}
interface OutlineDb {
  card_id: string;
  eval_unit_id: string;
  section: string;
  subsection: string | null;
  pages: number | string;
  included: boolean;
  updated_at: string;
}
type Change = { label: string; card_id: string; updatedAt: string; patch: Record<string, unknown>; before: Record<string, unknown>; detail: string };

const show = (v: unknown) => (v === null ? "null" : typeof v === "string" ? `「${v}」` : String(v));

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SECRET_KEY가 필요합니다(.env.local)");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  console.log(`목차·쪽 배정 ${year} · ${WRITE ? "쓰기" : "드라이런(읽기만)"}`);

  const cardsOf = async (track: string) => {
    const { data, error } = await db.from("cards").select("id, eval_unit_id, task_no, tb:data->>targetBusiness, et:data->>executionTask, etn:data->>executionTaskNo, unit:eval_units!inner(track)").eq("status", "active").eq("unit.track", track);
    if (error) throw new Error(`카드 읽기 실패: ${error.message}`);
    return (data ?? []) as unknown as CardRow[];
  };
  const [bizCards, mgCards, outline] = await Promise.all([
    cardsOf(DEFAULT_TRACK.id),
    cardsOf(MGMT_TRACK.id),
    db.from("report_outline").select("card_id, eval_unit_id, section, subsection, pages, included, updated_at").eq("year", year),
  ]);
  if (outline.error) throw new Error(`report_outline 읽기 실패: ${outline.error.message}`);
  const have = new Map(((outline.data ?? []) as OutlineDb[]).map((r) => [String(r.card_id), r]));
  const taskOf = new Map([...bizCards, ...mgCards].map((c) => [String(c.id), c.task_no]));
  const changes: Change[] = [];

  // (a) 주요사업
  const toCard = (c: CardRow, strip: boolean): OutlineCard => ({ id: String(c.id), evalUnitId: c.eval_unit_id, taskNo: c.task_no, targetBusiness: c.tb ?? "", executionTask: strip ? outlineMemo((c.et ?? "").trim()).name : (c.et ?? ""), executionTaskNo: c.etn ?? "" });
  console.log("\n(a) 주요사업 — 기본 쪽 배정을 원장 [Np]로");
  for (const unit of [...new Set(bizCards.map((c) => c.eval_unit_id))].sort()) {
    const list = bizCards.filter((c) => c.eval_unit_id === unit);
    const before = buildOutline(list.map((c) => toCard(c, true)));
    const after = new Map(buildOutline(list.map((c) => toCard(c, false))).map((r) => [r.card_id, r.pages]));
    const missing = before.filter((r) => !have.has(r.card_id));
    const edited = before.filter((r) => have.has(r.card_id) && Number(have.get(r.card_id)!.pages) !== r.pages);
    const ledger = list.filter((c) => outlineMemo((c.et ?? "").trim()).pages !== null).length;
    const sum = (xs: number[]) => xs.reduce((n, v) => n + v, 0);
    console.log(`  ${unit}: 과제 ${list.length}개(원장 [Np] 있는 과제 ${ledger}개) · 예전 기본 합 ${sum(before.map((r) => r.pages))}쪽 → 새 기본 합 ${sum([...after.values()])}쪽`);
    if (missing.length) {
      console.log(`    건너뜀: 목차에 없는 과제 ${missing.length}개(${missing.map((r) => taskOf.get(r.card_id)).join("·")}) — 목차를 먼저 맞춘 뒤 다시`);
      continue;
    }
    if (edited.length) {
      console.log(`    건너뜀: 사람이 고친 쪽 배정 ${edited.length}곳 — ${edited.map((r) => `${taskOf.get(r.card_id)} 지금 ${Number(have.get(r.card_id)!.pages)}쪽(예전 기본 ${r.pages}쪽)`).join(" · ")}`);
      continue;
    }
    for (const r of before) {
      const now = have.get(r.card_id)!;
      const next = after.get(r.card_id)!;
      if (Number(now.pages) === next) continue;
      changes.push({ label: `${unit} ${taskOf.get(r.card_id)}`, card_id: r.card_id, updatedAt: now.updated_at, patch: { pages: next }, before: { pages: Number(now.pages) }, detail: `pages ${Number(now.pages)} → ${next}  (${outlineMemo(now.subsection ?? "").name || now.section})` });
    }
  }

  // (b) 경영관리 본보고서 밖 카드
  console.log("\n(b) 경영관리 — 본보고서 밖 카드");
  const outside = mgCards.filter((c) => MG_OUTSIDE_REPORT[c.task_no]);
  const refs = outside.length ? await loadMgPageRefs(db) : new Map();
  for (const c of outside) {
    // 경평 보고서 지표(옮긴 카드는 옮긴 지표 — reportUnitOf, 2026-12-08)
    const unit = reportUnitOf(c);
    const plan = buildMgOutline(unit, refs.get(unit) ?? { total: 0, body: 0, common: 0, content: 0, evals: [] }, reportCardsOf(unit, mgCards).map((x) => ({ id: String(x.id), taskNo: x.task_no })));
    const row = plan.rows.find((r) => r.card_id === String(c.id))!;
    const now = have.get(String(c.id));
    if (!now) {
      console.log(`  ${unit} ${c.task_no}: 목차 행 없음 — 쓰지 않음(「빠진 과제 넣기」가 included false로 넣음)`);
      continue;
    }
    const want = { section: row.section, subsection: row.subsection, pages: row.pages, included: row.included ?? true };
    const cur = { section: now.section, subsection: now.subsection, pages: Number(now.pages), included: now.included };
    const diff = (Object.keys(want) as Array<keyof typeof want>).filter((k) => want[k] !== cur[k]);
    if (!diff.length) {
      console.log(`  ${unit} ${c.task_no}: 이미 같음`);
      continue;
    }
    changes.push({ label: `${unit} ${c.task_no}`, card_id: String(c.id), updatedAt: now.updated_at, patch: Object.fromEntries(diff.map((k) => [k, want[k]])), before: Object.fromEntries(diff.map((k) => [k, cur[k]])), detail: diff.map((k) => `${k} ${show(cur[k])} → ${show(want[k])}`).join(" · ") });
  }

  console.log(`\n바뀌는 행 ${changes.length}개`);
  for (const c of changes) console.log(`  [${c.label}] ${c.detail}`);
  if (!WRITE) {
    console.log("\n드라이런 — 쓰지 않았습니다. 확인 뒤 --write로 다시 실행하세요.");
    return;
  }
  if (!changes.length) return;
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const dir = join(homedir(), "pdca-backups", `${stamp}-outline-ledger-pages`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${year}.json`);
  writeFileSync(file, JSON.stringify({ year, at: new Date().toISOString(), rows: changes.map((c) => ({ card_id: c.card_id, year, updated_at: c.updatedAt, before: c.before, patch: c.patch })) }, null, 1));
  console.log(`\n백업: ${file}`);
  let ok = 0;
  for (const c of changes) {
    const { data, error } = await db.from("report_outline").update(c.patch).eq("card_id", c.card_id).eq("year", year).eq("updated_at", c.updatedAt).select("card_id");
    if (error) console.log(`  실패 [${c.label}]: ${error.message}`);
    else if (!data?.length) console.log(`  건너뜀 [${c.label}]: 그사이 바뀜(updated_at 다름) — 다시 드라이런`);
    else ok += 1;
  }
  console.log(`썼습니다: ${ok}/${changes.length}행`);
  if (ok !== changes.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
