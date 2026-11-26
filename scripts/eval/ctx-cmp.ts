// 경평 초안(과제별) CLI 비교 묶음 도구(평가 전용·수동 실행 — 이 파일은 AI를 부르지 않음), 2026-11-26 맥락 전달 방식 개선 XMEAS.
// 생성은 기존 실행기 model-compare-run.ts(팔 app — 앱 흐름 그대로, smoke는 DB 읽기만)를 기준선 사본·지금 체크아웃에서 각각 돌리고, 심사는 judge-run.ts --judges claude를 그대로 씀.
// 이 도구는 그 사이를 이음:
//  plan    — 두 팔 생성 명령·심사 명령을 찍고 두 실행기의 --dry를 돌려 할 일을 보임(운영 선별 설정 KNOWLEDGE_SELECT=report,card·KNOWLEDGE_SELECT_TRACKS=주요사업,경영관리:card로 덮음)
//  merge   — 두 팔 결과(drafts·manifest)를 심사 회차 폴더 rep1~repN으로 묶음. 회차마다 초안 이름을 다르게 지어(해시) judge-run의 블라인드 번호·제시 순서가 회차마다 달라지게 함(judge-run.ts는 고치지 않음)
//  summary — 회차별 심사 답(judge/claude/<카드>.json)을 모아 카드별 두 팔 평균 점수·회차 맞춘 승패·대조군(같은 팔 두 회차) 흔들림과 결정론 지표(없는 숫자·경고·요청 글자)를 표로
// 실행:
//  node --env-file=.env.local scripts/eval/ctx-cmp.ts plan --base <기준선 사본> --cards <카드 id,…> [--runs 2] [--reps 3]
//  node scripts/eval/ctx-cmp.ts merge [--reps 3] [--from compare|run]   (compare = model-compare-run 결과 data/evals/ctx/cmp/{base,after}, run = ctx-run.ts 카드 모드 결과 data/evals/ctx/run/{base,after} → data/evals/ctx/cmp/round/rep<k>)
//  node scripts/eval/ctx-cmp.ts summary               (→ data/evals/ctx/cmp/round/summary.{json,md})
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blindId } from "./ctx-judge-core.ts";

const REPO = resolve(import.meta.dirname, "../..");
const CMP = join(REPO, "data/evals/ctx/cmp");
const ROUND = join(CMP, "round");
const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const reps = Math.max(1, Number(opt("--reps") ?? 3) || 3);
const PROD = "KNOWLEDGE_SELECT=report,card KNOWLEDGE_SELECT_TRACKS=주요사업,경영관리:card";
const cardTag = (c: string) => c.replace(/\//g, "_");

interface Entry {
  name: string;
  arm: string;
  card: string;
  run: number;
  ok: boolean;
  unknownNumbers?: string[];
  warnings?: string[];
  request?: { outline?: { total?: number } | null; draft?: { total?: number } | null } | null;
  tokens?: Record<string, number>;
}

if (cmd === "plan") {
  const base = resolve(opt("--base") ?? "");
  const cards = opt("--cards");
  const runs = opt("--runs") ?? "2";
  if (!opt("--base") || !cards) throw new Error("사용: ctx-cmp.ts plan --base <기준선 사본> --cards <카드 id,…> [--runs 2] [--reps 3]");
  const gen = (root: string, arm: string) => `cd ${root} && ${PROD} node --env-file-if-exists=.env.local scripts/eval/model-compare-run.ts --out ${join(CMP, arm)} --cards ${cards} --arms app --runs ${runs} --concurrency 2`;
  console.log("# 1) 생성(두 팔 — 서로 다른 폴더라 동시에 돌려도 됨, 이어 하기 됨)");
  console.log(gen(base, "base"));
  console.log(gen(REPO, "after"));
  console.log(`#    (서버 경로 그대로 — draft-prepare.ts 변경까지 반영하려면 대신: node --env-file=.env.local scripts/eval/ctx-run.ts --root <팔 코드> --arm <base|after> --cards ${cards} --runs ${runs}, 묶기는 merge --from run)`);
  console.log(`# 2) 묶기\nnode scripts/eval/ctx-cmp.ts merge --reps ${reps}`);
  console.log(`# 3) 심사(회차마다 — 카드 수 × 회차 = CLI 호출)`);
  for (let k = 1; k <= reps; k++) console.log(`node --conditions=react-server --env-file=.env.local scripts/eval/judge-run.ts --round ${join(ROUND, `rep${k}`)} --judges claude --concurrency 2`);
  console.log("# 4) 모으기\nnode scripts/eval/ctx-cmp.ts summary");
  for (const [root, arm] of [[base, "base"], [REPO, "after"]]) {
    const r = spawnSync("zsh", ["-c", `${gen(root, arm)} --dry`], { encoding: "utf8" });
    console.log(`\n## ${arm} --dry (exit ${r.status})\n${(r.stdout + r.stderr).trim().split("\n").slice(0, 40).join("\n")}`);
  }
} else if (cmd === "merge") {
  const all: Array<Entry & { dir: string }> = [];
  const from = opt("--from") ?? "compare";
  for (const arm of ["base", "after"]) {
    if (from === "run") {
      // ctx-run.ts 카드 모드 결과(data/evals/ctx/run/<팔>/<카드 태그>-r<n>.html·.html.json·.html.meta.json·.result.json)
      const dir = join(REPO, "data/evals/ctx/run", arm);
      for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith(".result.json")) : []) {
        const r = JSON.parse(readFileSync(join(dir, f), "utf8"));
        if (!r.ok || !String(r.unit).includes("/")) continue;
        const name = f.slice(0, -".result.json".length);
        const meta = existsSync(join(dir, `${name}.html.meta.json`)) ? JSON.parse(readFileSync(join(dir, `${name}.html.meta.json`), "utf8")) : {};
        all.push({ name, arm, card: r.unit, run: r.run, ok: true, unknownNumbers: r.unknown, warnings: r.warnings, request: meta.request ?? null, dir });
      }
      continue;
    }
    const f = join(CMP, arm, "manifest.json");
    if (!existsSync(f)) throw new Error(`생성 결과 없음: ${f}`);
    for (const d of JSON.parse(readFileSync(f, "utf8")).drafts as Entry[]) if (d.ok) all.push({ ...d, arm, dir: join(CMP, arm, "drafts") });
  }
  if (!all.length) throw new Error("묶을 초안이 없음");
  for (let k = 1; k <= reps; k++) {
    const dir = join(ROUND, `rep${k}`);
    mkdirSync(join(dir, "drafts"), { recursive: true });
    const drafts = all.map((d) => {
      const name = `d${blindId(`rep${k}:${d.arm}:${d.card}:${d.run}`)}__${cardTag(d.card)}__${d.run}`;
      for (const ext of [".html", ".html.json", ".html.meta.json"]) {
        const src = join(d.dir, `${d.name}${ext}`);
        const dst = join(dir, "drafts", `${name}${ext}`);
        if (existsSync(src) && !existsSync(dst)) symlinkSync(src, dst);
      }
      return { name, arm: d.arm, card: d.card, run: d.run, ok: true, unknownNumbers: d.unknownNumbers, warnings: d.warnings, request: d.request, source: d.name };
    });
    writeFileSync(join(dir, "manifest.json"), JSON.stringify({ round: `rep${k}`, createdAt: new Date().toISOString(), arms: [{ id: "base" }, { id: "after" }], drafts }, null, 1));
    console.log(`rep${k}: 초안 ${drafts.length}건 → ${dir}`);
  }
} else if (cmd === "summary") {
  type Score = { arm: string; run: number; overall: number; rank: number };
  const byCard = new Map<string, Array<{ rep: number; scores: Score[] }>>();
  const metrics = new Map<string, Entry[]>();
  for (let k = 1; k <= reps; k++) {
    const dir = join(ROUND, `rep${k}`);
    if (!existsSync(join(dir, "judge-key.json"))) continue;
    const man = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).drafts as Entry[];
    const of = new Map(man.map((d) => [d.name, d]));
    if (k === 1) for (const d of man) metrics.set(d.card, [...(metrics.get(d.card) ?? []), d]);
    const key = JSON.parse(readFileSync(join(dir, "judge-key.json"), "utf8")) as Record<string, string>;
    for (const card of new Set(man.map((d) => d.card))) {
      const f = join(dir, "judge", "claude", `${cardTag(card)}.json`);
      if (!existsSync(f)) continue;
      const a = JSON.parse(readFileSync(f, "utf8")) as { drafts: Array<{ id: string; overall: number }>; ranking: string[] };
      const scores = a.drafts.map((x) => ({ arm: of.get(key[x.id])!.arm, run: of.get(key[x.id])!.run, overall: x.overall, rank: a.ranking.indexOf(x.id) + 1 }));
      byCard.set(card, [...(byCard.get(card) ?? []), { rep: k, scores }]);
    }
  }
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
  const rows = [...new Set([...byCard.keys(), ...metrics.keys()])].sort().map((card) => {
    const js = byCard.get(card) ?? [];
    const flat = js.flatMap((j) => j.scores);
    const at = (arm: string, run: number) => js.map((j) => j.scores.find((s) => s.arm === arm && s.run === run)?.overall).filter((v): v is number => v !== undefined);
    const wins = js.flatMap((j) => [1, 2].map((r) => {
      const b = j.scores.find((s) => s.arm === "base" && s.run === r);
      const a = j.scores.find((s) => s.arm === "after" && s.run === r);
      return a && b ? Math.sign(a.overall - b.overall) : null;
    })).filter((v): v is number => v !== null);
    const ctl = (arm: string) => mean(js.map((j) => {
      const x = j.scores.find((s) => s.arm === arm && s.run === 1);
      const y = j.scores.find((s) => s.arm === arm && s.run === 2);
      return x && y ? Math.abs(x.overall - y.overall) : NaN;
    }).filter((v) => !Number.isNaN(v)));
    const m = (arm: string, f: (e: Entry) => number) => mean((metrics.get(card) ?? []).filter((e) => e.arm === arm).map(f));
    return {
      card,
      reps: js.length,
      base: mean(flat.filter((s) => s.arm === "base").map((s) => s.overall)),
      after: mean(flat.filter((s) => s.arm === "after").map((s) => s.overall)),
      afterWins: wins.filter((w) => w > 0).length,
      baseWins: wins.filter((w) => w < 0).length,
      ties: wins.filter((w) => w === 0).length,
      control: { base: ctl("base"), after: ctl("after") },
      perRun: { base1: mean(at("base", 1)), base2: mean(at("base", 2)), after1: mean(at("after", 1)), after2: mean(at("after", 2)) },
      det: {
        unknown: { base: m("base", (e) => e.unknownNumbers?.length ?? 0), after: m("after", (e) => e.unknownNumbers?.length ?? 0) },
        warnings: { base: m("base", (e) => e.warnings?.length ?? 0), after: m("after", (e) => e.warnings?.length ?? 0) },
        draftChars: { base: m("base", (e) => e.request?.draft?.total ?? 0), after: m("after", (e) => e.request?.draft?.total ?? 0) },
      },
    };
  });
  writeFileSync(join(ROUND, "summary.json"), JSON.stringify({ reps, rows }, null, 1));
  const md = [
    `# 경평 초안 쌍 비교(기준선 base 대 지금 after) — 심사 ${reps}회차(회차마다 블라인드 번호·제시 순서 다름)`,
    "",
    "| 카드 | 심사 회차 | 평균 점수 base · after | 회차 맞춘 승 after · base · 무 | 대조군 |r1−r2| base · after | 없는 숫자 base · after | 경고 수 base · after | 집필 요청 글자 base · after |",
    "|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.card} | ${r.reps} | ${r.base ?? "—"} · ${r.after ?? "—"} | ${r.afterWins} · ${r.baseWins} · ${r.ties} | ${r.control.base ?? "—"} · ${r.control.after ?? "—"} | ${r.det.unknown.base ?? "—"} · ${r.det.unknown.after ?? "—"} | ${r.det.warnings.base ?? "—"} · ${r.det.warnings.after ?? "—"} | ${r.det.draftChars.base ?? "—"} · ${r.det.draftChars.after ?? "—"} |`),
    "",
    "읽는 법: base·after 평균 차가 대조군(같은 팔 두 회차) 차보다 작으면 잡음과 구별되지 않습니다. 점수는 judge-run 루브릭의 overall(0~10).",
  ].join("\n");
  writeFileSync(join(ROUND, "summary.md"), md + "\n");
  console.log(md);
} else throw new Error("명령: plan | merge | summary");
