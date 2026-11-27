// 평가구분 자료 파일 중복 합치기(2026-11-27 XFILE 계획 §9 · §14 Q7) — 같은 평가구분·연도에 같은 파일을 지표마다 따로 올린 것을 한 행 + 범위(unit_ids)로 합침.
// **운영 DB·저장소에 씀(--write일 때만).** 기본은 드라이런(읽기만 — 묶음별 표). 운영 관리 명령이라 DB_TARGET 보호 대상이 아님(storage:prune-orphans와 같음).
//
//   node --conditions=react-server --env-file-if-exists=.env.local scripts/evals/merge-materials.ts [--kind 기관장평가|동반성장] [--group <묶음 열쇠> | --all] [--write]
//     묶음 열쇠: sha256이 같은 묶음은 sha 앞 8자, 읽은 글만 같은 묶음은 t-<글 sha 앞 8자>. --all은 sha256 묶음만(글만 같은 묶음은 표를 보고 --group으로 하나씩)
//     --write는 --group 또는 --all과 함께만. 범위 칸(20261127110000)이 운영에 없으면 쓰지 않음
//
// 묶기: ① sha256이 같은 행 ② sha256은 달라도 읽은 글(parsed_text)이 글자까지 같은 행(따로 표시). 파일 이름으로는 묶지 않음(운영 묶음은 이름이 다 다름).
// 건너뜀(목록만): 묶음 안에서 자료 종류·근거·스캔·AI 제외·판·기준일이 다르거나, 평가내용 번호가 0이 아닌 행이 있거나(번호는 지표 하나 전용 — §14 Q3),
//   어느 행이든 확정된 지표 초안의 근거(eval_material_locked와 같은 판정 — 지우기 트리거가 서비스 키도 막음 → 확정을 푼 뒤 다시).
// 남길 행 = 가장 먼저 올린 행(올린 자리·저장 경로 그대로), 새 범위 = 묶음 행들 범위(lib/evals/scope.ts scopeOfRow)의 합집합 — 공통이 하나라도 있으면 공통.
// --write 순서(묶음마다, 실패하면 멈춤): 백업(~/pdca-backups/<YYMMDD>-xfile-merge/ — 대상 자료 행·지표 초안 행 JSON) → 남길 행 unit_ids →
//   지표 초안 근거 id 바꿔 적기(spec.sources[].id · outline.sources의 배열들 — 안 바꾸면 그 초안에 「근거 파일이 지워졌습니다」가 뜨고 인용 대조에서 빠짐) → 나머지 행 삭제 → 저장소 파일 삭제.
//   초안을 바꿔 적으면 updated_at이 바뀌어 열린 화면이 한 번 「그사이 바뀜」을 받고 판 기록 트리거가 한 판을 남김. 지난 판(eval_unit_draft_versions)의 id는 바꾸지 않음.
// 합친 뒤 지표별 요청 크기는 전후 같아야 함(지표마다 한 벌씩 들어가던 것을 한 벌이 나눠 씀) — est-check로 확인.
// 필요한 환경변수: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type EvalKind, EVAL_KINDS, isEvalKind } from "../../lib/evals/kinds.ts";
import { type EvScope, scopeColumn, scopeOfRow } from "../../lib/evals/scope.ts";
import { removeObjects } from "../../lib/storage/remove.ts";
import { createAdminClient } from "../../lib/supabase/admin.ts";

const USAGE = "사용법: node --conditions=react-server --env-file-if-exists=.env.local scripts/evals/merge-materials.ts [--kind 기관장평가|동반성장] [--group <묶음 열쇠> | --all] [--write]";
const argv = process.argv.slice(2);
const value = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const write = argv.includes("--write");
const all = argv.includes("--all");
const groupArg = value("--group");
const kindArg = value("--kind");
const unknown = argv.find((a, i) => !["--write", "--all", "--group", "--kind"].includes(a) && !["--group", "--kind"].includes(argv[i - 1]));
if (unknown !== undefined || (kindArg !== undefined && !isEvalKind(kindArg)) || (write && !all && !groupArg) || (all && groupArg)) {
  console.error(USAGE);
  process.exit(1);
}
const kinds: EvalKind[] = kindArg && isEvalKind(kindArg) ? [kindArg] : [...EVAL_KINDS];

interface Row {
  id: string;
  kind: EvalKind;
  year: number;
  eval_unit_id: string | null;
  unit_ids: string[] | null;
  eval_no: number;
  doc_type: number;
  is_evidence: boolean;
  scanned: boolean;
  ai_excluded: boolean;
  edition: string | null;
  as_of: string | null;
  sha256: string | null;
  parsed_text: string | null;
  parsed_chars: number | null;
  storage_path: string;
  file_name: string;
  created_at: string;
}
interface Draft {
  eval_unit_id: string;
  year: number;
  confirmed_at: string | null;
  spec: { sources?: Array<{ id?: unknown }> } | null;
  outline: { sources?: Record<string, unknown> } | null;
}
interface Group {
  key: string;
  type: "sha256" | "글만 같음";
  rows: Row[];
  keep: Row;
  drop: Row[];
  scope: EvScope;
  drafts: Draft[];
  skip: string | null;
}

const db = createAdminClient();
const host = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host;
  } catch {
    return "(알 수 없음)";
  }
})();
const COLS = "id, kind, year, eval_unit_id, eval_no, doc_type, is_evidence, scanned, ai_excluded, edition, as_of, sha256, parsed_text, parsed_chars, storage_path, file_name, created_at";
const sha8 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);
const SAME = ["doc_type", "is_evidence", "scanned", "ai_excluded", "edition", "as_of"] as const;

/** 초안이 근거로 적은 자료 id(spec.sources 원소 id · outline.sources의 배열 — eval_material_locked와 같은 자리) */
function draftIds(d: Draft): Set<string> {
  const ids = new Set<string>();
  for (const s of Array.isArray(d.spec?.sources) ? d.spec.sources : []) if (typeof s?.id === "string") ids.add(s.id);
  const o = d.outline?.sources;
  if (o && typeof o === "object") for (const v of Object.values(o)) if (Array.isArray(v)) for (const id of v) if (typeof id === "string") ids.add(id);
  return ids;
}

/** 근거 id 바꿔 적기(지울 id → 남길 id, 같은 자리에 두 번이면 하나만) */
function rewriteDraft(d: Draft, to: string, from: ReadonlySet<string>): Pick<Draft, "spec" | "outline"> {
  const swap = (id: unknown) => (typeof id === "string" && from.has(id) ? to : id);
  const spec = d.spec && Array.isArray(d.spec.sources) ? { ...d.spec, sources: d.spec.sources.map((s) => ({ ...s, id: swap(s.id) })).filter((s, i, a) => a.findIndex((x) => x.id === s.id) === i) } : d.spec;
  const o = d.outline?.sources;
  const outline = d.outline && o && typeof o === "object" ? { ...d.outline, sources: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? [...new Set(v.map(swap))] : v])) } : d.outline;
  return { spec, outline };
}

/** 묶음 하나 판정: 남길 행·지울 행·새 범위·바꿔 적을 초안·건너뛸 까닭 */
function planGroup(key: string, type: Group["type"], rows: Row[], drafts: Draft[]): Group {
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const [keep, ...drop] = sorted;
  const scopes = sorted.map((r) => scopeOfRow(r));
  const scope: EvScope = scopes.some((s) => s === null) ? null : scopeColumn(scopes.flatMap((s) => s ?? []));
  const ids = new Set(sorted.map((r) => r.id));
  const dropIds = new Set(drop.map((r) => r.id));
  const touching = drafts.filter((d) => d.year === keep.year && [...draftIds(d)].some((id) => dropIds.has(id)));
  const diff = SAME.filter((c) => new Set(sorted.map((r) => String(r[c] ?? ""))).size > 1);
  const locked = drafts.some((d) => d.confirmed_at && [...draftIds(d)].some((id) => ids.has(id)));
  const skip = diff.length ? `칸이 다름(${diff.join("·")})` : sorted.some((r) => r.eval_no !== 0) ? "평가내용 번호가 있음" : locked ? "확정된 지표 초안의 근거 — 확정을 푼 뒤 다시" : null;
  return { key, type, rows: sorted, keep, drop, scope, drafts: touching, skip };
}

/** 한 평가구분의 묶음(sha256 → 글만 같음 순) */
function groupsOf(rows: Row[], drafts: Draft[]): Group[] {
  const out: Group[] = [];
  const bySha = new Map<string, Row[]>();
  for (const r of rows) if (r.sha256) bySha.set(`${r.year}|${r.sha256}`, [...(bySha.get(`${r.year}|${r.sha256}`) ?? []), r]);
  for (const [k, rs] of bySha) if (rs.length > 1) out.push(planGroup(k.split("|")[1].slice(0, 8), "sha256", rs, drafts));
  const byText = new Map<string, Row[]>();
  for (const r of rows) if (r.parsed_text) byText.set(`${r.year}|${sha8(r.parsed_text)}`, [...(byText.get(`${r.year}|${sha8(r.parsed_text)}`) ?? []), r]);
  for (const [k, rs] of byText) if (new Set(rs.map((r) => r.sha256 ?? r.id)).size > 1) out.push(planGroup(`t-${k.split("|")[1]}`, "글만 같음", rs, drafts));
  return out;
}

const scopeText = (s: EvScope) => (s === null ? "공통" : s.join("·"));
const rowText = (r: Row) => `${r.file_name}(${r.eval_unit_id ?? "공통 자리"}${r.unit_ids ? ` · 범위 ${scopeText(scopeOfRow(r))}` : ""})`;

async function main() {
  const probe = await db.from("eval_materials").select("id, unit_ids").limit(1);
  const hasUnitIds = !probe.error;
  if (probe.error && probe.error.code !== "42703") throw new Error(`범위 칸 확인: ${probe.error.message}`);
  console.log(`DB ${host}${write ? " · --write(씀)" : " · 드라이런(쓰지 않음)"} · 범위 칸 ${hasUnitIds ? "있음" : "없음(20261127110000 반영 전 — 모든 행을 예전 뜻으로 봄)"}`);
  if (write && !hasUnitIds) throw new Error("범위 칸(unit_ids)이 없어 쓰지 않습니다 — pnpm db:push 뒤에 다시");
  const { data: draftRows, error: de } = await db.from("eval_unit_drafts").select("eval_unit_id, year, confirmed_at, spec, outline");
  if (de) throw new Error(`지표 초안 읽기: ${de.message}`);
  const drafts = (draftRows ?? []) as Draft[];
  const groups: Group[] = [];
  for (const kind of kinds) {
    const { data, error } = await db.from("eval_materials").select(hasUnitIds ? `${COLS}, unit_ids` : COLS).eq("kind", kind).order("created_at");
    if (error) throw new Error(`${kind} 자료 읽기: ${error.message}`);
    const rows = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, unit_ids: hasUnitIds ? r.unit_ids : null, eval_no: Number(r.eval_no ?? 0) }));
    const gs = groupsOf(rows, drafts);
    groups.push(...gs);
    console.log(`\n## ${kind} — 자료 ${rows.length}개, 묶음 ${gs.length}개\n`);
    console.log("| 묶음 | 종류 | 행 | 남길 행 | 지울 행 | 새 범위 | 바꿔 적을 초안 | 줄어드는 글자 | 판정 |");
    console.log("|---|---|---|---|---|---|---|---|---|");
    for (const g of gs) {
      const saved = g.drop.reduce((n, r) => n + Number(r.parsed_chars ?? 0), 0);
      console.log(`| ${g.key} | ${g.type} | ${g.rows.length} | ${rowText(g.keep)} | ${g.drop.map(rowText).join("<br>")} | ${scopeText(g.scope)} | ${g.drafts.map((d) => d.eval_unit_id).join("·") || "—"} | ${saved.toLocaleString("ko-KR")} | ${g.skip ?? "합침"} |`);
    }
  }
  const ok = groups.filter((g) => !g.skip);
  const shaOk = ok.filter((g) => g.type === "sha256");
  console.log(`\n합칠 수 있는 묶음 ${ok.length}개(sha256 ${shaOk.length} · 글만 같음 ${ok.length - shaOk.length}) — sha256 묶음만 합치면 ${shaOk.reduce((n, g) => n + g.drop.length, 0)}행·${shaOk.reduce((n, g) => n + g.drop.reduce((m, r) => m + Number(r.parsed_chars ?? 0), 0), 0).toLocaleString("ko-KR")}자 줄어듦`);
  if (!write) return;

  const pick = all ? shaOk : groups.filter((g) => g.key === groupArg);
  if (!pick.length) throw new Error(`쓸 묶음이 없습니다: ${groupArg ?? "--all"}`);
  const skipped = pick.filter((g) => g.skip);
  if (skipped.length) throw new Error(`건너뛰는 묶음이라 쓰지 않습니다: ${skipped.map((g) => `${g.key}(${g.skip})`).join(", ")}`);
  const day = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const dir = join(homedir(), "pdca-backups", `${day}-xfile-merge`);
  mkdirSync(dir, { recursive: true });
  for (const g of pick) {
    writeFileSync(join(dir, `${g.key}.json`), JSON.stringify({ at: new Date().toISOString(), rows: g.rows, drafts: g.drafts }, null, 1));
    const keep = await db.from("eval_materials").update({ unit_ids: scopeColumn(g.scope) }).eq("id", g.keep.id).select("id");
    if (keep.error || !keep.data?.length) throw new Error(`${g.key} 범위 쓰기: ${keep.error?.message ?? "0행"}`);
    const from = new Set(g.drop.map((r) => r.id));
    for (const d of g.drafts) {
      const w = await db.from("eval_unit_drafts").update(rewriteDraft(d, g.keep.id, from)).eq("eval_unit_id", d.eval_unit_id).eq("year", d.year).select("eval_unit_id");
      if (w.error || !w.data?.length) throw new Error(`${g.key} 초안 ${d.eval_unit_id} 바꿔 적기: ${w.error?.message ?? "0행"}`);
    }
    const del = await db.from("eval_materials").delete().in("id", [...from]).select("id");
    if (del.error || del.data?.length !== from.size) throw new Error(`${g.key} 행 지우기: ${del.error?.message ?? `${del.data?.length ?? 0}/${from.size}행`}`);
    const removed = await removeObjects(db, "eval-materials", g.drop.map((r) => r.storage_path), "merge-materials");
    console.log(`${g.key}: 남김 ${g.keep.id} · 범위 ${scopeText(g.scope)} · 초안 ${g.drafts.length}건 바꿔 적음 · 행 ${from.size}개·파일 ${removed}개 지움`);
  }
  console.log(`백업: ${dir}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
