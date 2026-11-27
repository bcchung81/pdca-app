// 평가구분 지표 요청 크기 어림 검산(수동 실행 전용 — 운영 DB 읽기만, AI 호출 없음 — XFILE 계획 §4.3·§8.3).
// 어림(app/(app)/evals/estimate-load.ts readKindInputs → estimateKind — 화면 계기·올리기 검사와 같은 셈)과 ctx-size 측정값(서버 액션이 실제로 만든 요청 — scripts/eval/ctx-size.ts 결과 json)을 지표별로 견줌.
//  - 구성안: 측정된 지표 모두 |차| ≤ 600자(담당자 메모 몫). ctx-size 구성안은 범위에 든 파일 전부로 돌아 기본 어림과 같은 입력
//  - 집필(운영 구성안이 있는 지표): |차| ≤ 1% 또는 2,000자. ctx-size 집필은 저장된 구성안의 근거 파일로 돌아 그 파일만 넣은 어림과 견줌(기본 어림 = 범위 전부도 같이 적음).
//    --ctx-before-c: 그 ctx 결과가 ⑦ 집필 제외(XFILE C — lib/evals/materials.ts stage draft) 전 코드로 잰 것이면 어림에 ⑦ 본문 몫(같은 조립의 구성안 자료 블록 − 집필 자료 블록)을 더해 견줌
//  - PLAN_ALLOWANCE(구성안이 없을 때 집필 어림의 구성안 글 몫): 운영 구성안의 「승인된 구성안」 글 최대값 × 1.2 ≤ PLAN_ALLOWANCE
//  - 지표 지문(§8.3-4): 숫자 근거 세 벌(EvKnown — known·planKnown·ledgerTargets·quoteOnly)·엔진 숫자 대조 글(known)·지표 재료 카드의 sha256 앞 16자 — 통합 전후 같아야 함
// 읽기: 서비스 키(RLS 밖)로 읽고, 원장 rpc(eval_card_ledgers — 로그인 사용자의 권한을 봄)는 같은 행을 표에서 직접 읽어 흉내(scripts/eval/ctx-stubs/db.mjs와 같은 방법). 쓰기는 던짐.
//   운영 DB에 범위 칸(eval_materials.unit_ids — 20261127110000)이 아직 없으면 그 칸을 빼고 읽음(범위 = 올린 자리 — 옛 뜻과 같음)
// 실행: node --conditions=react-server --env-file=.env.local scripts/eval/est-check.ts [--ctx data/evals/ctx/xfile/s0-units-after.json]
//   [--ctx-before-c] [--fake data/evals/ctx/limit/fake10.json --fake-ctx data/evals/ctx/limit/fake10.json.out.json] [--out data/evals/ctx/xfile/est-check]
//   결과: <out>.md(요약 — 공개 저장소에 넣지 말 것, data/ 아래) + <out>.json. 기준을 못 맞추면 종료 코드 1
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { type SupabaseClient, createClient } from "@supabase/supabase-js";
import { type KindInputs, assembleUnit, estimateKind, readKindInputs } from "../../app/(app)/evals/estimate-load.ts";
import { PLAN_ALLOWANCE, type UnitEstimate } from "../../lib/evals/estimate.ts";
import { EVAL_KINDS, EVAL_YEAR, type EvalKind } from "../../lib/evals/kinds.ts";
import type { EvalLedgerRow } from "../../lib/evals/match.ts";
import { inScope } from "../../lib/evals/scope.ts";
import { appWriteHeaders } from "../../lib/supabase/app-write.ts";

const argv = process.argv.slice(2);
const opt = (n: string, d?: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const OUTLINE_TOL = 600;
const BEFORE_C = argv.includes("--ctx-before-c");
const DRAFT_TOL = (actual: number) => Math.max(2_000, Math.round(actual * 0.01));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

interface CtxUnit {
  id: string;
  actions: Record<string, { requests: Array<{ total: number }>; error: string | null; skipped?: string }>;
}
const ctxTotals = (path: string | undefined) => {
  if (!path) return new Map<string, { outline: number | null; draft: number | null }>();
  const j = JSON.parse(readFileSync(path, "utf8")) as { units: CtxUnit[] };
  return new Map(j.units.map((u) => [u.id, { outline: u.actions.outline?.requests[0]?.total ?? null, draft: u.actions.draft?.requests[0]?.total ?? null }]));
};

/** 서비스 키 클라이언트(읽기만) — 원장 rpc 흉내·범위 칸 없음 대응·쓰기 막기 */
async function readOnlyDb(): Promise<{ db: SupabaseClient; ledgers: (ids: string[]) => Promise<EvalLedgerRow[]>; scopeColumn: boolean }> {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { global: { headers: appWriteHeaders() }, auth: { persistSession: false, autoRefreshToken: false } });
  const probe = await db.from("eval_materials").select("unit_ids").limit(1);
  const scopeColumn = !probe.error;
  const realFrom = db.from.bind(db);
  db.from = ((t: string) => {
    const b = realFrom(t);
    for (const m of ["insert", "update", "upsert", "delete"] as const)
      (b as unknown as Record<string, unknown>)[m] = () => {
        throw new Error(`est-check: 읽기 전용(${t}.${m})`);
      };
    if (t === "eval_materials" && !scopeColumn) {
      const select = b.select.bind(b);
      (b as unknown as { select: (c?: string) => unknown }).select = (c?: string) => select(c?.replace(/,\s*unit_ids\b/, ""));
    }
    return b;
  }) as typeof db.from;
  const ledgers = async (ids: string[]): Promise<EvalLedgerRow[]> => {
    if (!ids.length) return [];
    const { data: units, error: ue } = await realFrom("eval_units").select("id").in("track", ["주요사업", "경영관리"]);
    if (ue) throw new Error(ue.message);
    const { data, error } = await realFrom("cards").select("id, uid, task_no, title, eval_unit_id, data, data_rev, updated_at, team_id").eq("status", "active").in("eval_unit_id", (units ?? []).map((u) => u.id)).in("id", ids);
    if (error) throw new Error(error.message);
    const { data: teams } = await realFrom("teams").select("id, name");
    const tn = new Map((teams ?? []).map((x) => [x.id, x.name as string]));
    return (data ?? []).map((c) => ({ id: c.id, uid: String(c.uid), task_no: c.task_no, title: c.title, team_name: tn.get(c.team_id) ?? null, eval_unit_id: c.eval_unit_id, data: c.data, data_rev: c.data_rev, updated_at: c.updated_at }));
  };
  db.rpc = ((fn: string, args?: { p_ids?: string[] }) => {
    if (fn !== "eval_card_ledgers") throw new Error(`est-check: 예상 밖 rpc ${fn}`);
    return ledgers(args?.p_ids ?? []).then((data) => ({ data, error: null }), (e: Error) => ({ data: null, error: { message: e.message } }));
  }) as unknown as typeof db.rpc;
  return { db, ledgers, scopeColumn };
}

interface Row {
  unit: string;
  files: number;
  unread: number;
  outline: number;
  outlineReal: number | null;
  outlineDiff: number | null;
  draft: number;
  draftPlanned: number | null;
  draftReal: number | null;
  draftDiff: number | null;
  /** 집필 근거 파일 중 ⑦ 본문 몫(구성안 자료 블록 − 집필 자료 블록 — C로 집필 요청에서 빠진 글자) */
  peerChars: number | null;
  planChars: number | null;
  total: number;
  level: UnitEstimate["level"];
  parts: UnitEstimate["parts"];
  ms: number;
  print: { k: string; known: string; card: string };
}

async function checkKind(inputs: KindInputs, ctx: ReturnType<typeof ctxTotals>): Promise<Row[]> {
  const t0 = Date.now();
  const { before } = estimateKind(inputs);
  const ms = Date.now() - t0;
  return before.map((e) => {
    const id = e.unitId;
    const made = assembleUnit(inputs, inputs.mats, id)!;
    const plan = inputs.plans.get(id) ?? null;
    // ctx-size 집필과 같은 입력: 저장된 구성안 근거 파일만(범위 밖·근거 밖 파일은 이 지표 요청에 안 듦)
    let draftPlanned: number | null = null;
    let planChars: number | null = null;
    let peerChars: number | null = null;
    if (plan?.mg) {
      const src = new Set([...(plan.sources?.eval ?? []), ...(plan.sources?.card ?? []), ...(plan.sources?.report ?? [])]);
      const picked = { ...inputs, mats: inputs.mats.filter((m) => src.has(m.id) || !inScope(m.scope, id)) };
      draftPlanned = estimateKind(picked, undefined, [id]).before[0].draft;
      const bare = estimateKind({ ...picked, plans: new Map() }, undefined, [id]).before[0].draft;
      planChars = draftPlanned - bare + PLAN_ALLOWANCE;
      const pa = assembleUnit(picked, picked.mats, id)!.a;
      peerChars = pa.engine.materials!(pa.draftFiles, pa.mg.evals).length - pa.engineDraft.materials!(pa.draftFiles, pa.mg.evals).length;
    }
    const real = ctx.get(id);
    return {
      unit: id,
      files: Object.keys(e.files).length,
      unread: e.unread,
      outline: e.outline,
      outlineReal: real?.outline ?? null,
      outlineDiff: real?.outline != null ? e.outline - real.outline : null,
      draft: e.draft,
      draftPlanned,
      draftReal: real?.draft ?? null,
      draftDiff: real?.draft != null && draftPlanned != null ? draftPlanned + (BEFORE_C ? (peerChars ?? 0) : 0) - real.draft : null,
      peerChars,
      planChars,
      total: e.total,
      level: e.level,
      parts: e.parts,
      ms: Math.round(ms / before.length),
      print: { k: sha(JSON.stringify(made.a.k)), known: sha(made.a.known), card: sha(JSON.stringify(made.a.card)) },
    };
  });
}

/** 가짜 확정 매칭(측정용 — ctx-size CTX_FAKE_MATCHES와 같은 파일): 지표마다 그 목록(없으면 "*")을 지표 전체(0) 확정으로 */
async function withFake(inputs: KindInputs, spec: Record<string, string[]>, ledgers: (ids: string[]) => Promise<EvalLedgerRow[]>): Promise<KindInputs> {
  const matches = new Map(inputs.units.map((u) => [u.view.id, (spec[u.view.id] ?? spec["*"] ?? []).map((card_id) => ({ card_id, eval_no: 0, status: "confirmed" }))]));
  const ids = [...new Set([...matches.values()].flat().map((m) => m.card_id))];
  return { ...inputs, matches, ledgerRows: await ledgers(ids) };
}

const man = (n: number | null) => (n == null ? "—" : `${(n / 10_000).toFixed(1)}만`);
const signed = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : ""}${n}`);

function table(title: string, rows: Row[]): string[] {
  return [
    `### ${title}`,
    "",
    `| 지표 | 파일 | 안 읽힘 | 구성안 어림 | 구성안 실제 | 차 | 집필 어림(근거 파일) | ⑦ 몫 | 집필 실제 | 차${BEFORE_C ? "(어림+⑦ 몫)" : ""} | 집필 어림(범위 전부) | 구성안 글 | 계기 | 풀이(고정·공통·지표·원장) | 지문(k·known·card) |`,
    "|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|---|",
    ...rows.map((r) => `| ${r.unit} | ${r.files} | ${r.unread} | ${r.outline} | ${r.outlineReal ?? "—"} | ${signed(r.outlineDiff)} | ${r.draftPlanned ?? "—"} | ${r.peerChars ?? "—"} | ${r.draftReal ?? "—"} | ${signed(r.draftDiff)} | ${r.draft} | ${r.planChars ?? "—"} | ${man(r.total)} (${r.level}) | ${[r.parts.fixed, r.parts.common, r.parts.own, r.parts.ledgers].map(man).join(" · ")} | ${r.print.k} · ${r.print.known} · ${r.print.card} |`),
    "",
  ];
}

const { db, ledgers, scopeColumn } = await readOnlyDb();
const ctx = ctxTotals(resolve(opt("--ctx", "data/evals/ctx/xfile/s0-units-after.json")!));
const fakePath = opt("--fake");
const fakeCtx = ctxTotals(opt("--fake-ctx") ? resolve(opt("--fake-ctx")!) : undefined);
const out = resolve(opt("--out", "data/evals/ctx/xfile/est-check")!);
const all: Record<string, Row[]> = {};
const fails: string[] = [];
const loadMs: Record<string, number> = {};
for (const kind of EVAL_KINDS as readonly EvalKind[]) {
  const t0 = Date.now();
  const inputs = await readKindInputs(db, kind, EVAL_YEAR);
  if (!inputs) throw new Error(`${kind}: 어림 재료를 읽지 못함`);
  loadMs[kind] = Date.now() - t0;
  all[kind] = await checkKind(inputs, ctx);
  if (fakePath) all[`${kind} · 가짜 매칭`] = await checkKind(await withFake(inputs, JSON.parse(readFileSync(resolve(fakePath), "utf8")), ledgers), fakeCtx);
}
const rows = Object.values(all).flat();
for (const r of rows) {
  if (r.outlineDiff != null && Math.abs(r.outlineDiff) > OUTLINE_TOL) fails.push(`${r.unit} 구성안 차 ${r.outlineDiff}(기준 ±${OUTLINE_TOL})`);
  if (r.draftDiff != null && r.draftReal != null && Math.abs(r.draftDiff) > DRAFT_TOL(r.draftReal)) fails.push(`${r.unit} 집필 차 ${r.draftDiff}(기준 ±${DRAFT_TOL(r.draftReal)})`);
}
const planMax = Math.max(0, ...rows.flatMap((r) => (r.planChars == null ? [] : [r.planChars])));
if (planMax * 1.2 > PLAN_ALLOWANCE) fails.push(`구성안 글 최대 ${planMax} × 1.2 = ${Math.round(planMax * 1.2)} > PLAN_ALLOWANCE ${PLAN_ALLOWANCE}`);
const md = [
  `# 요청 크기 어림 검산 — ${new Date().toISOString()}`,
  "",
  `- 기준: 구성안 |차| ≤ ${OUTLINE_TOL}자 · 집필 |차| ≤ 1% 또는 2,000자 · 구성안 글 최대 × 1.2 ≤ PLAN_ALLOWANCE(${PLAN_ALLOWANCE}) — 실제 = ctx-size 결과(${opt("--ctx", "data/evals/ctx/xfile/s0-units-after.json")}${fakePath ? ` · 가짜 매칭 ${opt("--fake-ctx")}` : ""})`,
  `- 범위 칸(unit_ids): ${scopeColumn ? "있음" : "운영 DB에 아직 없음 — 올린 자리로 셈(옛 뜻)"} · 읽기+셈 시간: ${Object.entries(loadMs).map(([k, v]) => `${k} 읽기 ${v}ms`).join(" · ")} · 지표당 셈 ${Object.entries(all).map(([k, v]) => `${k} ${v[0]?.ms ?? 0}ms`).join(" · ")}`,
  `- 구성안 글(운영 구성안의 「승인된 구성안」) 최대 ${planMax}자 → 최대 × 1.2 = ${Math.round(planMax * 1.2)}${BEFORE_C ? " · 집필 실제는 ⑦ 집필 제외(C) 전 코드로 잰 값 — 어림에 ⑦ 몫을 더해 견줌" : ""}`,
  `- 결과: ${fails.length ? `실패 ${fails.length}건 — ${fails.join(" / ")}` : "통과"}`,
  "",
  ...Object.entries(all).flatMap(([k, v]) => table(k, v)),
].join("\n");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(`${out}.json`, JSON.stringify({ at: new Date().toISOString(), scopeColumn, planMax, fails, loadMs, kinds: all }, null, 1));
writeFileSync(`${out}.md`, md);
console.log(md);
process.exit(fails.length ? 1 : 0);
