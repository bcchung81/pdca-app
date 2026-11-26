// 숫자 근거 다시 세기 S1(수동 실행 전용 — 운영 DB 읽기만, AI 호출 없음, 보고만), 2026-11-26 맥락 전달 방식 개선 XMEAS.
// 저장된 경평 초안(card_report_drafts — 두 트랙)과 지표 초안(eval_unit_drafts)에 근거 정의 D0·D1·D2(scripts/eval/num-recount-core.ts)를 대어 「없는 숫자」 수 변화를 셈.
//  D0 = 지금 규칙(앱 loadDraftKnown·지표 evBuild와 같은 글 — 조각으로 나눠 다시 만든 D0가 앱 다시 세기와 같은지도 대조해 적음)
//  D1 = D0에서 뺌: 과제 대응표 자동 연결 조각(사람 확정 아닌 것 — 두 트랙), 경영관리 지표 공용 글 중 「구성안이 고른 평가내용(spec.mg.parts — '26 번호) 절」도
//       「확정 연결 조각」도 아닌 것(다른 평가내용 절·평가내용 번호 없는 장·핵심공통항목). 지표 초안은 D1 = D0(연결 조각·지표 공용 글이 없음)
//  D2 = D1 + 단위·같은 줄 낱말 조건(카드 글 숫자는 조건 없음)
// 산출(git 밖): <out>/recount.json(초안별 전부) · <out>/recount.md(트랙별 표) · <out>/sample30.md(D0 → D1·D2에서 없는 숫자로 바뀐 숫자 무작위 30개 — 초안 줄과 D0 출처 줄, 판정은 사람)
// 실행: node --env-file=.env.local scripts/eval/num-recount.ts --out data/evals/ctx/s1 [--cards <카드 id,…>] [--units <지표,…>] [--seed s1]
//   (스스로 ctx-hooks로 다시 띄움 — CTX_ROOT = 지금 체크아웃, 운영 선별 설정 KNOWLEDGE_SELECT=report,card·KNOWLEDGE_SELECT_TRACKS=주요사업,경영관리:card)
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Segment, type UnknownHit, contextJudge, keySet, occurrences, seededPick, setJudge, sourcesOf, twoDigitPass, unknownIn } from "./num-recount-core.ts";
import { spread } from "./ctx-size-core.ts";

const HERE = import.meta.dirname;
const ROOT = resolve(HERE, "../..");
const argv = process.argv.slice(2);
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const list = (n: string) => opt(n)?.split(",").map((s) => s.trim()).filter(Boolean);
const YEAR = 2026;

if (!argv.includes("--child")) {
  const out = opt("--out");
  if (!out) throw new Error("사용: num-recount.ts --out <폴더> [--cards …] [--units …] [--seed s1]");
  const env = { ...process.env, CTX_ROOT: ROOT, KNOWLEDGE_SELECT: "report,card", KNOWLEDGE_SELECT_TRACKS: "주요사업,경영관리:card" } as NodeJS.ProcessEnv;
  delete env.VERCEL;
  const r = spawnSync(process.execPath, ["--conditions=react-server", "--import", join(HERE, "ctx-hooks.mjs"), `--env-file=${join(ROOT, ".env.local")}`, join(HERE, "num-recount.ts"), "--child", ...argv], { cwd: ROOT, env, stdio: "inherit" });
  process.exit(r.status ?? 1);
}

interface DraftRow {
  id: string;
  track: "주요사업" | "경영관리" | "지표";
  unit: string;
  segments: number;
  dropped: number;
  integrity: { d0: number; app: number; same: boolean };
  d0: number;
  d1: number;
  d2: number;
  pass2: { card: number; d0: number; d1: number };
  newD1: Array<UnknownHit & { from: ReturnType<typeof sourcesOf> }>;
  newD2: Array<UnknownHit & { from: ReturnType<typeof sourcesOf> }>;
  note?: string;
}

const outDir = resolve(opt("--out")!);
const R = (p: string) => import(`pdca-root:/${p}`);
const { ctxDb } = await import(new URL("./ctx-stubs/db.mjs", import.meta.url).href);
const db = ctxDb();
const [{ loadCardBundle }, { relevantRefs }, { loadLens }, { loadPriorSections }, rq, { recountUnknown, readDraftSpec }, sec, { mgSpecText }, { stripNeeds }, { evBuild }, { to26 }, { specSources }, { fileRelation }] = await Promise.all([
  R("lib/ai/context.ts"),
  R("lib/knowledge/bundle.ts"),
  R("lib/reports/lens-queries.ts"),
  R("lib/reports/prior-queries.ts"),
  R("lib/reports/draft-recount-queries.ts"),
  R("lib/reports/draft-recount.ts"),
  R("lib/reports/section.ts"),
  R("lib/reports/mg-draft.ts"),
  R("lib/reports/actuals.ts"),
  R("lib/evals/known.ts"),
  R("lib/reports/mg-items.ts"),
  R("lib/reports/draft-sources.ts"),
  R("lib/reports/material-match.ts"),
]);

/** 정의 셋을 한 초안에 */
function judge(id: string, track: DraftRow["track"], unit: string, text: string, cardKeys: Set<string>, segs: Segment[], app: string[], note?: string): DraftRow {
  const all = keySet(segs.map((s) => s.text).join("\n"), new Set(cardKeys));
  const kept = keySet(segs.filter((s) => !s.drop).map((s) => s.text).join("\n"), new Set(cardKeys));
  const d0 = unknownIn(text, setJudge(all));
  const d1 = unknownIn(text, setJudge(kept));
  const d2 = unknownIn(text, contextJudge(cardKeys, occurrences(segs)));
  const was = new Set(d0.map((h) => h.tok));
  const fresh = (hits: UnknownHit[]) => hits.filter((h) => !was.has(h.tok)).map((h) => ({ ...h, from: sourcesOf(segs, h.tok) }));
  const appSet = new Set(app);
  return {
    id,
    track,
    unit,
    segments: segs.length,
    dropped: segs.filter((s) => s.drop).length,
    integrity: { d0: d0.length, app: app.length, same: d0.length === app.length && d0.every((h) => appSet.has(h.tok)) },
    d0: d0.length,
    d1: d1.length,
    d2: d2.length,
    pass2: { card: twoDigitPass(cardKeys), d0: twoDigitPass(all), d1: twoDigitPass(kept) },
    newD1: fresh(d1),
    newD2: fresh(d2),
    ...(note ? { note } : {}),
  };
}

const rows: DraftRow[] = [];
const pickCards = list("--cards");
const { data: drafts } = await db.from("card_report_drafts").select("card_id, spec, outline").eq("year", YEAR).not("spec", "is", null);
for (const d of drafts ?? []) {
  if (pickCards && !pickCards.includes(String(d.card_id))) continue;
  const { data: card } = await db.from("cards").select("id, eval_unit_id, team_id, data, status").eq("id", d.card_id).single();
  if (!card || card.status !== "active") continue;
  const spec = readDraftSpec(d.spec).spec;
  if (!spec) continue;
  const mg = String(card.eval_unit_id).startsWith("MG-");
  const ref = { id: card.id, evalUnitId: card.eval_unit_id, data: card.data };
  const app = recountUnknown(spec, card.data, (await rq.loadDraftKnown(db, card, spec, YEAR)).known) as string[];
  const src = specSources(spec.sources, spec.priorKeys);
  const segs: Segment[] = [];
  // 첨부(카드 전용 자료·연결 확정 추가자료 — 숫자 근거인 것만, 앱 loadFiles와 같은 조건)
  const ids = { card: [...new Set<string>(src.card)], report: [...new Set<string>(src.report)] };
  if (ids.card.length) {
    const { data: m } = await db.from("card_materials").select("id, file_name, parsed_text, parse_status").eq("card_id", card.id).in("id", ids.card);
    for (const r of m ?? []) if (r.parse_status !== "failed" && typeof r.parsed_text === "string" && fileRelation({ id: String(r.id), kind: "card", text: r.parsed_text }, new Set()).numberEvidence) segs.push({ label: `첨부 ${r.file_name}`, kind: "file", text: r.parsed_text });
  }
  let note = "";
  if (ids.report.length) note += `보고서 추가자료 ${ids.report.length}건(D0 대조에 차이가 나면 이것) `;
  if (!mg) {
    const sections = await loadPriorSections(db, card.eval_unit_id);
    for (const key of [...new Set<string>(src.prior ?? [])].slice(0, 2)) {
      const s = sections.find((x: { key: string }) => x.key === key);
      if (s) segs.push({ label: `전년 절 ${key}`, kind: "prior", text: s.text });
    }
  }
  for (const l of await loadLens(db, ref)) if (l.group === "survey") segs.push({ label: `실사 ${l.key}`, kind: "survey", text: l.text });
  const kb = await loadCardBundle(db, ref, "report");
  const { data: scope } = await db.from("card_knowledge_scope").select("chunk_key, status").eq("card_id", card.id);
  const confirmed = new Set((scope ?? []).filter((s: { status: string }) => s.status === "confirmed").map((s: { chunk_key: string }) => s.chunk_key));
  for (const r of relevantRefs(kb)) if ((sec.LINKED_NUMBER_TYPES as string[]).includes(r.unitType)) segs.push({ label: `연결 ${r.key}`, kind: confirmed.has(r.key) ? "linked-confirmed" : "linked-auto", text: r.text, drop: !confirmed.has(r.key) });
  if (mg) {
    const plan = new Set<number>((spec.mg?.parts ?? []).map((p: { evalNo: number }) => p.evalNo));
    const [{ data: rep }, { data: core }] = await Promise.all([
      db.from("knowledge_chunks").select("chunk_key, text, meta").like("doc_id", "rpt25-mg-%").eq("business", card.eval_unit_id),
      db.from("knowledge_chunks").select("chunk_key, text").eq("unit_type", "core_item").eq("business", card.eval_unit_id),
    ]);
    for (const c of rep ?? []) {
      const n = Number(c.meta?.eval_no);
      const in26 = Number.isInteger(n) && n > 0 ? plan.has(to26(card.eval_unit_id, n)) : false;
      segs.push({ label: `지표 2025 ${c.chunk_key}`, kind: Number.isInteger(n) && n > 0 ? (in26 ? "mg-report-plan" : "mg-report-other") : "mg-report-noeval", text: String(c.text ?? ""), drop: !in26 && !confirmed.has(c.chunk_key) });
    }
    for (const c of core ?? []) segs.push({ label: `핵심공통항목 ${c.chunk_key}`, kind: "mg-core", text: String(c.text ?? ""), drop: !confirmed.has(c.chunk_key) });
    if (src.biz?.length) note += `주요사업 초안 참고 ${src.biz.length}건(조각 나누기에 없음 — D0 대조 차이) `;
  }
  const text = stripNeeds(mg ? mgSpecText(spec, true) : sec.sectionText(spec, true));
  rows.push(judge(card.id, mg ? "경영관리" : "주요사업", card.eval_unit_id, text, sec.cardNumbers(card.data), segs, app, note.trim() || undefined));
  console.log(`[s1] ${card.id} D0 ${rows.at(-1)!.d0}(앱 ${app.length}) D1 ${rows.at(-1)!.d1} D2 ${rows.at(-1)!.d2}`);
}

const pickUnits = list("--units");
const { data: udrafts } = await db.from("eval_unit_drafts").select("eval_unit_id, spec").eq("year", YEAR).not("spec", "is", null);
for (const d of udrafts ?? []) {
  if (pickUnits && !pickUnits.includes(String(d.eval_unit_id))) continue;
  const spec = readDraftSpec(d.spec).spec;
  if (!spec) continue;
  const inputs = await rq.loadUnitRecountInputs(db, d.eval_unit_id, spec, YEAR);
  const made = evBuild(inputs);
  const app = recountUnknown(spec, made.card, made.known) as string[];
  const segs: Segment[] = [];
  let rest = made.known as string;
  for (const f of inputs.files as Array<{ name: string; text: string; docType: number; isEvidence: boolean }>) {
    if (!f.text || !rest.includes(f.text)) continue;
    segs.push({ label: `자료 ${f.name}`, kind: f.isEvidence ? `ev-file-${f.docType}` : `plan-file-${f.docType}`, text: f.text });
    rest = rest.replace(f.text, "");
  }
  if (rest.trim()) segs.push({ label: "원장·실사(파일 밖 근거 글)", kind: "ledger", text: rest });
  const text = stripNeeds(mgSpecText(spec, true));
  rows.push(judge(d.eval_unit_id, "지표", d.eval_unit_id, text, sec.cardNumbers(made.card), segs, app));
  console.log(`[s1] ${d.eval_unit_id} D0 ${rows.at(-1)!.d0}(앱 ${app.length}) D1 ${rows.at(-1)!.d1} D2 ${rows.at(-1)!.d2}`);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "recount.json"), JSON.stringify({ at: new Date().toISOString(), rows }, null, 1));

// 요약
const med = (xs: number[]) => spread(xs)?.median ?? 0;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const lines: string[] = [`# 숫자 근거 다시 세기 S1 — ${new Date().toISOString()}`, "", "정의: D0 지금 규칙 · D1 자동 연결 조각과 고르지 않은 평가내용의 지표 공용 글 뺌 · D2 D1 + 단위·같은 줄 낱말 조건(카드 숫자는 조건 없음). 두 자리 정수 통과율 = 10~99 중 근거 열쇠에 든 비율.", ""];
lines.push("| 트랙 | 초안 | D0 대조(앱과 같음) | 없는 숫자 합 D0 → D1 → D2 | 초안당 중앙 D0 · D1 · D2 | 두 자리 통과율 중앙 카드만 · D0 · D1 |", "|---|---|---|---|---|---|");
for (const t of ["주요사업", "경영관리", "지표"] as const) {
  const rs = rows.filter((r) => r.track === t);
  if (!rs.length) continue;
  lines.push(`| ${t} | ${rs.length} | ${rs.filter((r) => r.integrity.same).length}/${rs.length} | ${sum(rs.map((r) => r.d0))} → ${sum(rs.map((r) => r.d1))} → ${sum(rs.map((r) => r.d2))} | ${med(rs.map((r) => r.d0))} · ${med(rs.map((r) => r.d1))} · ${med(rs.map((r) => r.d2))} | ${med(rs.map((r) => r.pass2.card))} · ${med(rs.map((r) => r.pass2.d0))} · ${med(rs.map((r) => r.pass2.d1))} |`);
}
// D1에서 새로 없는 숫자가 된 숫자의 D0 출처 종류
const kinds = new Map<string, number>();
for (const r of rows) for (const h of r.newD1) for (const k of new Set(h.from.map((f) => f.kind))) kinds.set(k, (kinds.get(k) ?? 0) + 1);
lines.push("", "D1에서 새로 「없는 숫자」가 된 숫자의 D0 출처 종류(한 숫자가 여러 종류면 각각 셈): " + ([...kinds.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ") || "없음"));
lines.push("", "## 초안별", "", "| 초안 | 트랙 | 조각(뺀 것) | D0(앱) | D1 | D2 | 통과율 카드 · D0 · D1 | 메모 |", "|---|---|---|---|---|---|---|---|");
for (const r of rows) lines.push(`| ${r.id} | ${r.track} | ${r.segments}(${r.dropped}) | ${r.d0}(${r.integrity.app}${r.integrity.same ? "" : " ≠"}) | ${r.d1} | ${r.d2} | ${r.pass2.card} · ${r.pass2.d0} · ${r.pass2.d1} | ${r.note ?? ""} |`);
writeFileSync(join(outDir, "recount.md"), lines.join("\n") + "\n");

// 표본 30
const pool = rows.flatMap((r) => {
  const d1 = new Set(r.newD1.map((h) => h.tok));
  const byTok = new Map<string, { r: DraftRow; h: DraftRow["newD1"][number]; defs: string[] }>();
  for (const h of r.newD1) byTok.set(h.tok, { r, h, defs: ["D1", ...(r.newD2.some((x) => x.tok === h.tok) ? ["D2"] : [])] });
  for (const h of r.newD2) if (!d1.has(h.tok)) byTok.set(h.tok, { r, h, defs: ["D2"] });
  return [...byTok.values()];
});
const sample = seededPick(pool, 30, opt("--seed") ?? "s1");
const sm = [`# S1 표본 30 — D0에서는 근거였는데 D1·D2에서 「없는 숫자」가 된 숫자(전체 ${pool.length}개 중 씨앗 ${opt("--seed") ?? "s1"})`, "", "판정 칸: 「다른 과제 숫자(빼야 맞음)」 / 「이 과제 숫자(빼면 오탐)」 / 「모름」. 판정은 메인이 합니다.", ""];
sample.forEach(({ r, h, defs }, i) => {
  sm.push(`## ${i + 1}. ${r.id} — 「${h.tok}」 (${defs.join("·")}에서 없는 숫자)`, "", `- 초안 줄: ${h.line.trim().slice(0, 400)}`, ...h.from.map((f) => `- D0 출처(${f.kind}) ${f.label}: ${f.line}`), "- 판정: ", "");
});
writeFileSync(join(outDir, "sample30.md"), sm.join("\n"));
console.log(`끝 · 초안 ${rows.length} · ${outDir}`);
process.exit(0);
