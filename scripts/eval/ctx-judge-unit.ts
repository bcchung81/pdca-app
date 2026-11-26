// 지표 초안 블라인드 쌍 심사(평가 전용·수동 실행 — --dry가 아니면 Claude CLI 호출이 나감), 2026-11-26 맥락 전달 방식 개선 XMEAS.
// 입력: ctx-run.ts 결과(data/evals/ctx/run/<팔>/<지표>-r<n>.md·.result.json). 쌍(scripts/eval/ctx-judge-core.ts planPairs — 팔 대 팔 회차별 + 대조군 같은 팔 두 회차)마다
// reps번(기본 3) 심사, 짝수 번째는 X·Y를 바꿔 제시. 루브릭 C2(평가기준25·지난 지적15·근거20·짜임·서사15·분량10·문장15).
// 묶음(심사자가 받는 글): 평가기준(criteria — 지표 설정·'25 지적, 운영 DB 읽기만) + X 원고·앱이 잰 사실 + Y 원고·사실. 팔 이름은 묶음에 없음(열쇠는 <회차>/_key.json).
// 산출: data/evals/ctx/judge/<회차>/<지표>/<쌍 해시>/rep<k>/{prompt.md, answer.json}, <회차>/summary.{json,md}. 이어 하기: answer.json이 있으면 건너뜀.
// 실행: node --conditions=react-server --env-file=.env.local scripts/eval/ctx-judge-unit.ts --round <이름> --arms <팔A>,<팔B> --units SG-4,… [--runs 2] [--reps 3] [--concurrency 2] [--dry] [--summary-only]
//   심사 모델: CTX_JUDGE_MODEL(기본 claude-opus-5-5)·CTX_JUDGE_EFFORT(기본 high) — judge-run.ts의 claude 심사자와 같음
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { runClaudeCli } from "../../lib/ai/cli.ts";
import { runPool } from "../../lib/ai/pool.ts";
import { C2_AXES, type Judged, type PairPlan, aggregate, blindId, checkJudge, judgeJsonSchema, planPairs, swapped } from "./ctx-judge-core.ts";

const REPO = resolve(import.meta.dirname, "../..");
const argv = process.argv.slice(2);
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const round = opt("--round");
const arms = (opt("--arms") ?? "").split(",").filter(Boolean);
const units = (opt("--units") ?? "").split(",").filter(Boolean);
if (!round || arms.length !== 2 || !units.length) throw new Error("사용: ctx-judge-unit.ts --round <이름> --arms <팔A>,<팔B> --units SG-4,… [--runs 2] [--reps 3] [--concurrency 2] [--dry] [--summary-only]");
const runs = Math.max(1, Number(opt("--runs") ?? 2) || 2);
const reps = Math.max(1, Number(opt("--reps") ?? 3) || 3);
const concurrency = Math.max(1, Number(opt("--concurrency") ?? 2) || 2);
const runDir = (arm: string) => join(REPO, "data/evals/ctx/run", arm);
const out = join(REPO, "data/evals/ctx/judge", round);
const MODEL = process.env.CTX_JUDGE_MODEL ?? "claude-opus-5-5";
const EFFORT = (process.env.CTX_JUDGE_EFFORT ?? "high") as "high";
const YEAR = 2026;

const RUBRIC = [
  "당신은 공공기관 경영평가(기관장평가·동반성장) 비계량 지표 보고서를 처음 읽는 평가위원입니다. 같은 재료로 만든 초안 X·Y를 평가기준에 비추어 채점합니다.",
  "초안이 어떻게 만들어졌는지는 알 수 없고, 알려고 하지 않습니다. 앱이 잰 사실(추정 쪽수·배정 대비, 「없는 숫자」 경고 수, 【확인】 자리 수, 경고 목록)은 참고로만 씁니다.",
  "",
  "채점(초안마다 100점, 정수):",
  `- 기준(${C2_AXES.기준}): 평가내용마다 착안사항에 답하는가, 평가위원이 찾는 논점이 앞에 있는가`,
  `- 지적(${C2_AXES.지적}): 평가기준의 '25 지적마다 조치 → 결과가 보이는가(지적이 없으면 전년 대비 개선)`,
  `- 근거(${C2_AXES.근거}): 숫자·사실이 근거로 보이는가, 계획을 실적처럼 쓰지 않았나, 시점이 맞나, 【확인】을 남발하지 않았나`,
  `- 짜임(${C2_AXES.짜임}): 대주제 흐름, 문제 → 활동 → 성과로 닫힘, 블록 모양이 내용에 맞는가`,
  `- 분량(${C2_AXES.분량}): 배정 쪽 대비 넘침·모자람, 평가내용별 배분`,
  `- 문장(${C2_AXES.문장}): 구체성(누가·무엇을·얼마나), 상투어·빈말 없음, 개조식 일관`,
  "",
  "답: drafts에 X·Y 하나씩(scores는 항목별 정수, total = 항목 합, decisive = 그 초안의 결정적 장단점 한 줄), winner = total이 큰 쪽(같으면 tie), confidence = 높음·보통·낮음.",
].join("\n");

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });

/** 평가기준(make-judge.ts와 같은 모양 — 지표 설정·'25 지적) */
async function criteria(u: string): Promise<string> {
  const kind = u.startsWith("SG-") ? "동반성장" : "기관장평가";
  const { data: us } = await db.from("eval_unit_settings").select("meta, evals, findings, pages").eq("eval_unit_id", u).eq("year", YEAR).single();
  const { data: unit } = await db.from("eval_units").select("name").eq("id", u).single();
  const meta = (us?.meta ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "object" ? JSON.stringify(v) : String(v));
  return [
    `# ${u} ${unit?.name ?? ""} — 평가기준`,
    "",
    `- 평가구분: ${kind} · 배정 ${us?.pages ?? "?"}쪽 · 배점·유형: ${[meta.score, meta.type, meta.method].filter(Boolean).map(str).join(" · ") || "—"}`,
    meta.planSubject ? "- 평가 대상: 실적이 아니라 계획서(계획의 합리성·적정성)" : "- 평가 대상: 실적",
    meta.definition ? `- 지표 정의: ${str(meta.definition)}` : "",
    "",
    "## 평가내용",
    ...((us?.evals ?? []) as Array<{ no: number; title: string; pages?: number; points?: unknown[]; note?: string }>).flatMap((e) => [`### ${e.no}. ${e.title} (${e.pages ?? "?"}쪽)`, ...(e.points ?? []).map((p) => `- ${typeof p === "string" ? p : ((p as { text?: string }).text ?? JSON.stringify(p))}`), e.note ? `- 비고: ${e.note}` : ""]),
    "",
    "## '25 득점·평가위원 지적",
    ...((us?.findings ?? []) as Array<{ type?: string; no?: number; text?: string }>).map((f) => `- [${f.type ?? ""}${f.no ? ` · 평가내용 ${f.no}` : ""}] ${String(f.text ?? "").replace(/\s+/g, " ")}`),
  ].filter((x) => x !== "").join("\n");
}

/** 한 초안의 원고·앱이 잰 사실(팔 이름 없음) */
function draftOf(s: PairPlan["left"], u: string): { md: string; facts: Record<string, unknown> } | null {
  const tag = `${u}-r${s.run}`;
  const md = join(runDir(s.arm), `${tag}.md`);
  const res = join(runDir(s.arm), `${tag}.result.json`);
  if (!existsSync(md) || !existsSync(res)) return null;
  const r = JSON.parse(readFileSync(res, "utf8"));
  if (!r.ok) return null;
  const m = r.metrics ?? {};
  return { md: readFileSync(md, "utf8"), facts: { 배정쪽: m.volume?.assigned, 추정쪽: m.volume?.est, 배정대비: m.volume?.ratio, 평가내용별: r.items, 없는숫자경고: m.unknown, 확인자리: m.confirmMarks, 자료필요_평가내용: m.needItems, 경고: r.warnings } };
}

const plans = planPairs(units, arms[0], arms[1], runs);
const key: Record<string, PairPlan> = {};
interface Task {
  plan: PairPlan;
  rep: number;
  dir: string;
  prompt: string;
}
const tasks: Task[] = [];
const missing: string[] = [];
const crit = new Map<string, string>();
for (const p of plans) {
  const l = draftOf(p.left, p.unit);
  const r = draftOf(p.right, p.unit);
  if (!l || !r) {
    missing.push(`${p.unit} ${p.id}`);
    continue;
  }
  if (!crit.has(p.unit)) crit.set(p.unit, await criteria(p.unit));
  const hid = blindId(`${round}:${p.unit}:${p.id}`);
  key[`${p.unit}/${hid}`] = p;
  for (let rep = 1; rep <= reps; rep++) {
    const [x, y] = swapped(rep) ? [r, l] : [l, r];
    const prompt = [crit.get(p.unit), "", "---", "# 초안 X", "", x.md, "", "## X — 앱이 잰 사실", "```json", JSON.stringify(x.facts, null, 1), "```", "", "---", "# 초안 Y", "", y.md, "", "## Y — 앱이 잰 사실", "```json", JSON.stringify(y.facts, null, 1), "```"].join("\n");
    tasks.push({ plan: p, rep, dir: join(out, p.unit, hid, `rep${rep}`), prompt });
  }
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "_key.json"), JSON.stringify(key, null, 1));
for (const t of tasks) {
  mkdirSync(t.dir, { recursive: true });
  writeFileSync(join(t.dir, "prompt.md"), t.prompt);
}
const done = (t: Task) => existsSync(join(t.dir, "answer.json"));
console.log(`회차 ${round} · 팔 ${arms.join(" 대 ")} · 지표 ${units.length} · 쌍 ${plans.length - missing.length}(초안 없음 ${missing.length}) × ${reps}번 = 심사 ${tasks.length}건(끝남 ${tasks.filter(done).length}) · 모델 ${MODEL} ${EFFORT} · 묶음 ${out}`);
if (missing.length) console.log(`  초안 없음(ctx-run 먼저): ${missing.join(", ")}`);
if (argv.includes("--dry")) {
  const sizes = tasks.map((t) => t.prompt.length).sort((a, b) => a - b);
  if (sizes.length) console.log(`  묶음 글 ${sizes[0]}~${sizes.at(-1)}자(시스템 ${RUBRIC.length}자 별도) — CLI 호출 ${tasks.filter((t) => !done(t)).length}회 예정`);
  process.exit(0);
}

if (!argv.includes("--summary-only")) {
  await runPool(tasks.filter((t) => !done(t)), concurrency, async (t) => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const t0 = Date.now();
      try {
        const res = await runClaudeCli({ system: RUBRIC, prompt: t.prompt, schema: judgeJsonSchema(), model: MODEL, effort: EFFORT, timeoutMs: 20 * 60_000 });
        const c = checkJudge(res.output);
        if (c.ok) {
          writeFileSync(join(t.dir, "answer.json"), JSON.stringify({ ...c.value, _meta: { model: res.model, usage: res.usage, ms: Date.now() - t0, attempt } }, null, 1));
          console.log(`완료 ${t.plan.unit} ${t.dir.split("/").slice(-2).join("/")} (${Math.round((Date.now() - t0) / 1000)}초)`);
          return;
        }
        console.log(`답 검사 실패 ${t.dir}: ${c.errors.join(" / ")}`);
      } catch (e) {
        console.log(`실패 ${t.dir} (시도 ${attempt}): ${String((e as Error)?.message ?? e).slice(0, 300)}`);
      }
    }
  });
}

const judged: Judged[] = tasks.filter(done).map((t) => ({ plan: t.plan, rep: t.rep, answer: JSON.parse(readFileSync(join(t.dir, "answer.json"), "utf8")) }));
const agg = aggregate(judged);
writeFileSync(join(out, "summary.json"), JSON.stringify({ round, arms, reps, judged: judged.length, ...agg }, null, 1));
const md = [
  `# 지표 블라인드 쌍 심사 — ${round} (${arms[0]} 대 ${arms[1]}, 쌍마다 ${reps}번·짝수 번째는 X·Y 바꿈)`,
  "",
  `- 심사 ${judged.length}/${tasks.length}건 · 제시 순서 효과: X가 이긴 비율 ${agg.xWinRate ?? "—"}(0.5에서 멀면 순서가 판정을 흔듦)`,
  "",
  `| 지표 | 팔 쌍 심사 수 | ${arms[0]} 승 | ${arms[1]} 승 | 무 | 평균 차(${arms[0]} − ${arms[1]}) | 대조군 평균 절대차 | 대조군 승자 뒤집힘 |`,
  "|---|---|---|---|---|---|---|---|",
  ...agg.rows.map((r) => `| ${r.unit} | ${r.n} | ${r.leftWins} | ${r.rightWins} | ${r.ties} | ${r.meanDiff ?? "—"} | ${r.control.meanAbsDiff ?? "—"} | ${r.control.flips}/${r.control.n ? r.control.n / reps : 0} |`),
  "",
  "읽는 법: 팔 쌍 평균 차가 대조군 평균 절대차(같은 팔 두 회차의 흔들림)보다 작으면 잡음과 구별되지 않습니다.",
].join("\n");
writeFileSync(join(out, "summary.md"), md + "\n");
console.log(md);
