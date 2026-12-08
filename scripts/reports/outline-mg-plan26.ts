// 경영관리 경평 초안 목차·쪽 배정을 '26 작성분량 연계표로 다시 만듭니다(2026-12-08 사용자 결정 — 참고 카드 제외, 기본 카드만 100%):
//   node --conditions=react-server --env-file-if-exists=.env.local scripts/reports/outline-mg-plan26.ts [--year 2026] [--write]
// 기본은 드라이런(DB 읽기만): 그 해 경영관리 활성 카드로 buildMgOutline 행(lib/reports/mg-page-plan.ts — 쪽 기준은 loadMgPageRefs, 연계표 lib/reports/mg-plan26.ts)을 만들어
// 지금 report_outline 행과 전후(section·subsection·pages·included·sort)를 보여 주고, 기대값(data/reports/261208/expected-outline-basic.json — git 밖)과
// 카드별 쪽·평가내용·본보고서 밖·카드 없는 평가내용·옮긴 카드(movedFrom·movedOut)가 모두 같은지 대조합니다(다르거나 기대값이 없으면 종료 코드 1, --write도 하지 않음).
// 카드는 경평 보고서 지표로 묶습니다(lib/reports/mg-items.ts reportUnitOf — 옮긴 카드 11-3은 MG-9 목차, 2026-12-08). 행의 eval_unit_id도 그 지표로 고칩니다.
// --write: 바꾸기 전 원래 행을 ~/pdca-backups/<YYMMDD>-outline-mg-plan26/<연도>.json에 남긴 뒤 행마다 updated_at 조건으로 고치고(그사이 바뀐 행은 건너뜀),
// 목차에 없는 카드는 새 행으로 넣습니다. 주요사업 행은 건드리지 않습니다.
// 필요한 환경변수(.env.local): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { reportCardsOf, reportUnitOf } from "../../lib/reports/mg-items.ts";
import { buildMgOutline, evalNoOf } from "../../lib/reports/mg-page-plan.ts";
import { loadMgPageRefs } from "../../lib/reports/mg-queries.ts";
import type { OutlineRow } from "../../lib/reports/outline.ts";
import { MGMT_TRACK } from "../../lib/tracks/index.ts";

const args = process.argv.slice(2);
const arg = (f: string) => (args.includes(f) ? args[args.indexOf(f) + 1] : null);
const WRITE = args.includes("--write");
const year = Number(arg("--year") ?? 2026);
const EXPECTED = resolve(import.meta.dirname, "../../data/reports/261208/expected-outline-basic.json");

interface OutlineDb {
  card_id: string;
  eval_unit_id: string;
  section: string;
  subsection: string | null;
  pages: number | string;
  included: boolean;
  sort: number;
  updated_at: string;
}
interface ExpUnit {
  cards: Array<{ taskNo: string; evals: number[]; pages: number; movedFrom?: string }>;
  noBasic: string[];
  orphanEvals: number[];
  movedOut?: string[];
}
const FIELDS = ["eval_unit_id", "section", "subsection", "pages", "included", "sort"] as const;
type Want = Record<(typeof FIELDS)[number], string | number | boolean | null>;

const show = (v: unknown) => (v === null ? "null" : typeof v === "string" ? `「${v}」` : String(v));
/** 목차 행의 평가내용(1단 첫 번호, 2단 「걸침」이면 그 번호들 — unit-parts-mg.ts cardEvals와 같은 읽기) */
const evalsOf = (r: { section: string; subsection: string | null }) => {
  const span = /^평가내용\s*([\d·,\s]+)에 걸침/.exec(r.subsection ?? "");
  if (span) return span[1].split(/[·,\s]+/).map(Number).filter((n) => n > 0);
  const n = evalNoOf(r.section);
  return n ? [n] : [];
};

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SECRET_KEY가 필요합니다(.env.local)");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  console.log(`경영관리 목차·쪽 배정 '26 연계표 ${year} · ${WRITE ? "쓰기" : "드라이런(읽기만)"}`);

  const [cards, outline, refs] = await Promise.all([
    db.from("cards").select("id, eval_unit_id, task_no, unit:eval_units!inner(track)").eq("status", "active").eq("unit.track", MGMT_TRACK.id),
    db.from("report_outline").select("card_id, eval_unit_id, section, subsection, pages, included, sort, updated_at").eq("year", year),
    loadMgPageRefs(db),
  ]);
  if (cards.error) throw new Error(`카드 읽기 실패: ${cards.error.message}`);
  if (outline.error) throw new Error(`report_outline 읽기 실패: ${outline.error.message}`);
  const mgCards = (cards.data ?? []).map((c) => ({ id: String(c.id), eval_unit_id: String(c.eval_unit_id), task_no: String(c.task_no ?? ""), taskNo: String(c.task_no ?? "") }));
  const have = new Map(((outline.data ?? []) as OutlineDb[]).map((r) => [String(r.card_id), r]));
  const taskOf = new Map(mgCards.map((c) => [c.id, c.taskNo]));

  const exp = existsSync(EXPECTED) ? (JSON.parse(readFileSync(EXPECTED, "utf8")).units as Record<string, ExpUnit>) : null;
  const mismatch: string[] = [];
  if (!exp) mismatch.push(`기대값 파일 없음(${EXPECTED})`);

  type Change = { label: string; card_id: string; updatedAt: string | null; row: OutlineRow; patch: Partial<Want>; before: Partial<Want> | null; detail: string };
  const changes: Change[] = [];
  const units = [...new Set(mgCards.map((c) => reportUnitOf(c)))].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  for (const unit of units) {
    const list = reportCardsOf(unit, mgCards);
    const ref = refs.get(unit);
    if (!ref) {
      mismatch.push(`${unit}: 쪽 기준 없음(2025 보고서 조각 rpt25-mg)`);
      continue;
    }
    const plan = buildMgOutline(unit, ref, list.map((c) => ({ id: c.id, taskNo: c.taskNo })));
    const inc = plan.rows.filter((r) => r.included !== false);
    const total = inc.reduce((n, r) => n + r.pages, 0);
    console.log(`\n${unit}: 총량 ${ref.volume ?? "?"}쪽 = 내용 장 ${ref.content} + 평가내용 ${ref.body} · 카드 ${list.length}장 배정 합 ${total}쪽${plan.orphan.length ? ` · 카드 없는 평가내용 ${plan.orphan.map((e) => `${e.no}(${e.pages}쪽)`).join("·")}` : ""}`);
    for (const r of plan.rows) {
      const want: Want = { eval_unit_id: r.eval_unit_id, section: r.section, subsection: r.subsection, pages: r.pages, included: r.included ?? true, sort: r.sort };
      const now = have.get(r.card_id);
      const label = `${unit} ${taskOf.get(r.card_id)}`;
      if (!now) {
        changes.push({ label, card_id: r.card_id, updatedAt: null, row: r, patch: want, before: null, detail: `새 행: ${FIELDS.map((k) => `${k} ${show(want[k])}`).join(" · ")}` });
        continue;
      }
      const cur: Want = { eval_unit_id: now.eval_unit_id, section: now.section, subsection: now.subsection, pages: Number(now.pages), included: now.included, sort: now.sort };
      const diff = FIELDS.filter((k) => want[k] !== cur[k]);
      if (diff.length) changes.push({ label, card_id: r.card_id, updatedAt: now.updated_at, row: r, patch: Object.fromEntries(diff.map((k) => [k, want[k]])), before: Object.fromEntries(diff.map((k) => [k, cur[k]])), detail: diff.map((k) => `${k} ${show(cur[k])} → ${show(want[k])}`).join(" · ") });
    }
    // 기대값 대조
    const e = exp?.[unit];
    if (!exp) continue;
    if (!e) {
      mismatch.push(`${unit}: 기대값에 지표 없음`);
      continue;
    }
    const fromOf = new Map(list.map((c) => [c.id, c.eval_unit_id]));
    const got = inc.map((r) => ({ taskNo: taskOf.get(r.card_id)!, evals: evalsOf(r), pages: r.pages, from: fromOf.get(r.card_id)! }));
    for (const w of e.cards) {
      const g = got.find((x) => x.taskNo === w.taskNo);
      const from = g && g.from !== unit ? g.from : undefined;
      if (!g) mismatch.push(`${unit} ${w.taskNo}: 목차(넣음)에 없음 — 기대 ${w.pages}쪽`);
      else if (g.pages !== w.pages || g.evals.join(",") !== w.evals.join(",") || from !== w.movedFrom) mismatch.push(`${unit} ${w.taskNo}: ${g.pages}쪽·평가내용 ${g.evals.join("·")}${from ? `·${from}에서 옮김` : ""} ≠ 기대 ${w.pages}쪽·${w.evals.join("·")}${w.movedFrom ? `·${w.movedFrom}에서 옮김` : ""}`);
    }
    const movedOut = mgCards.filter((c) => c.eval_unit_id === unit && reportUnitOf(c) !== unit).map((c) => c.taskNo);
    if (movedOut.join(",") !== (e.movedOut ?? []).join(",")) mismatch.push(`${unit} 옮겨 간 카드: ${movedOut.join("·") || "없음"} ≠ 기대 ${(e.movedOut ?? []).join("·") || "없음"}`);
    for (const g of got) if (!e.cards.some((w) => w.taskNo === g.taskNo)) mismatch.push(`${unit} ${g.taskNo}: 기대값에 없는 카드가 목차에 들어감`);
    const out = plan.rows.filter((r) => r.included === false).map((r) => taskOf.get(r.card_id)!);
    if (out.join(",") !== e.noBasic.join(",")) mismatch.push(`${unit} 본보고서 밖: ${out.join("·") || "없음"} ≠ 기대 ${e.noBasic.join("·") || "없음"}`);
    if (plan.orphan.map((x) => x.no).join(",") !== e.orphanEvals.join(",")) mismatch.push(`${unit} 카드 없는 평가내용: ${plan.orphan.map((x) => x.no).join("·") || "없음"} ≠ 기대 ${e.orphanEvals.join("·") || "없음"}`);
  }
  if (exp) for (const u of Object.keys(exp)) if (!units.includes(u)) mismatch.push(`${u}: 기대값에 있는데 활성 카드 없음`);

  console.log(`\n바뀌는 행 ${changes.length}개(새 행 ${changes.filter((c) => !c.before).length})`);
  for (const c of changes) console.log(`  [${c.label}] ${c.detail}`);
  const checked = exp ? Object.values(exp).reduce((n, u) => n + u.cards.length + u.noBasic.length, 0) : 0;
  if (mismatch.length) {
    console.log(`\n기대값 대조: 다름 ${mismatch.length}건`);
    for (const m of mismatch) console.log(`  ${m}`);
    process.exitCode = 1;
    if (WRITE) console.log("\n기대값과 달라 쓰지 않았습니다.");
    return;
  }
  console.log(`\n기대값 대조: 카드 ${checked}장 모두 같음(쪽·평가내용·본보고서 밖·카드 없는 평가내용·옮긴 카드)`);
  if (!WRITE) {
    console.log("\n드라이런 — 쓰지 않았습니다. 확인 뒤 --write로 다시 실행하세요.");
    return;
  }
  if (!changes.length) return;
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const dir = join(homedir(), "pdca-backups", `${stamp}-outline-mg-plan26`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${year}.json`);
  writeFileSync(file, JSON.stringify({ year, at: new Date().toISOString(), rows: changes.map((c) => ({ card_id: c.card_id, year, updated_at: c.updatedAt, before: c.before ? have.get(c.card_id) : null, patch: c.patch })) }, null, 1));
  console.log(`\n백업: ${file}`);
  let ok = 0;
  for (const c of changes) {
    const { data, error } = c.before
      ? await db.from("report_outline").update(c.patch).eq("card_id", c.card_id).eq("year", year).eq("updated_at", c.updatedAt!).select("card_id")
      : await db.from("report_outline").insert({ ...c.row, included: c.row.included ?? true, year }).select("card_id");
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
