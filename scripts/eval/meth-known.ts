// 경평 초안 숫자 근거·인용 대조 집합 지문(수동 실행 전용 — 운영 DB 읽기만, AI 호출 없음), 2026-11-26 XMETH(경영관리 경평 초안에 작성 방법론 넣기).
// 화면이 부르는 prepareDraft(app/(app)/reports/cards/draft-prepare.ts)를 카드마다 그대로 돌려(scripts/eval/ctx-hooks.mjs — 로그인·DB 클라이언트만 바꿔 끼움)
// 숫자 근거 글(known)·인용 대조 글(quoteOnly)·숫자 집합(evidenceOf)·인용 대조 글 열쇠(hayKey)·과제 연결 조각(relevantRefs)·평가 관점·묶음 층별 조각 수·방법론 조각 자리를 지문(sha256 앞 16자)으로 남김.
// 기준선 사본과 지금 체크아웃에서 한 번씩 돌려 --cmp로 맞대면 방법론이 근거 집합을 바꾸지 않았는지 봄(방법론은 근거가 아님 — revision-note.ts METHOD_NOTE).
// 실행: node --env-file=.env.local scripts/eval/meth-known.ts --root <앱 코드 위치> --out <결과 json> [--cards <카드 id,…>]
//       node scripts/eval/meth-known.ts --cmp <기준선 json> <지금 json>
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

const HERE = import.meta.dirname;
const argv = process.argv.slice(2);
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const PROD_ENV = { KNOWLEDGE_SELECT: "report,card", KNOWLEDGE_SELECT_TRACKS: "주요사업,경영관리:card" };

interface Print {
  id: string;
  mg: boolean;
  error?: string;
  known?: string;
  quoteOnly?: string;
  promptKnown?: string | null;
  numbers?: string;
  numberCount?: number;
  hayKey?: string;
  relevant?: string[];
  lens?: string;
  layers?: number[];
  method?: string[];
}

if (argv.includes("--cmp")) cmp();
else if (argv.includes("--child")) await child();
else await parent();

async function parent() {
  const root = resolve(opt("--root") ?? "");
  const out = resolve(opt("--out") ?? "");
  if (!opt("--root") || !opt("--out") || !existsSync(join(root, "lib/ai/run.ts"))) throw new Error("사용: meth-known.ts --root <앱 코드 위치> --out <결과 json> [--cards …]");
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data: rows } = await db.from("cards").select("id").eq("status", "active").order("id");
  const pick = opt("--cards")?.split(",").map((s) => s.trim());
  const cards = (rows ?? []).map((r) => String(r.id)).filter((id) => !pick || pick.includes(id));
  const user = process.env.CTX_USER_ID ?? String((await db.from("profiles").select("id").eq("role", "admin").eq("active", true).order("created_at").limit(1)).data?.[0]?.id ?? "");
  if (!user) throw new Error("CTX_USER_ID가 없고 활성 관리자도 못 찾음");
  mkdirSync(dirname(out), { recursive: true });
  const job = `${out}.job.json`;
  writeFileSync(job, JSON.stringify({ cards, out }));
  const env: Record<string, string | undefined> = { ...process.env, ...PROD_ENV, CTX_ROOT: root, CTX_CAPTURE: "1", CTX_USER_ID: user, AI_PROVIDER: "api", ANTHROPIC_API_KEY: "sk-ctx-capture", ANTHROPIC_API_KEY_FALLBACK: "", ANTHROPIC_API_KEY_FALLBACK2: "", ANTHROPIC_BASE_URL: "http://127.0.0.1:9", CLAUDE_CLI_PATH: "/usr/bin/false" };
  delete env.VERCEL;
  const envFile = existsSync(join(root, ".env.local")) ? join(root, ".env.local") : join(HERE, "../../.env.local");
  console.log(`root ${root} · 카드 ${cards.length} · 결과 ${out}`);
  const code = await new Promise<number | null>((res) => {
    const c = spawn(process.execPath, ["--conditions=react-server", "--import", join(HERE, "ctx-hooks.mjs"), `--env-file=${envFile}`, join(HERE, "meth-known.ts"), "--child", job], { cwd: root, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "inherit", "inherit"] });
    c.on("close", res);
  });
  if (code !== 0) throw new Error(`자식 실패(exit ${code})`);
}

async function child() {
  const job = JSON.parse(readFileSync(argv[argv.indexOf("--child") + 1], "utf8")) as { cards: string[]; out: string };
  const R = (p: string) => import(`pdca-root:/${p}`);
  const { ctxDb } = await import(new URL("./ctx-stubs/db.mjs", import.meta.url).href);
  const prep = await R("app/(app)/reports/cards/draft-prepare.ts");
  const { relevantRefs } = await R("lib/knowledge/bundle.ts");
  const { evidenceOf } = await R("lib/reports/section.ts");
  const db = ctxDb();
  const out: Print[] = [];
  for (const id of job.cards) {
    const { data: card } = await db.from("cards").select("id, uid, eval_unit_id, team_id").eq("id", id).single();
    const mg = String(card.eval_unit_id).startsWith("MG-");
    const { data: mats } = await db.from("card_materials").select("id").eq("card_id", id);
    const { data: report } = await db.from("reports").select("id").eq("eval_unit_id", card.eval_unit_id).eq("team_id", card.team_id).eq("year", 2026).maybeSingle();
    const { data: rmats } = report ? await db.from("report_materials").select("id").eq("report_id", report.id) : { data: [] };
    const sources = { card: (mats ?? []).map((m: { id: unknown }) => String(m.id)), report: (rmats ?? []).map((m: { id: unknown }) => String(m.id)) };
    try {
      const p = await prep.prepareDraft(String(card.uid), sources);
      if (!p.ok) {
        out.push({ id, mg, error: p.message });
        continue;
      }
      const ev = evidenceOf(p.card.data, p.known, p.quoteOnly) as { hayKey: string; known: Set<string> };
      const layers = p.kb.layers as Array<{ id: string; refs: Array<{ key: string; where?: string }> }>;
      out.push({
        id,
        mg,
        known: sha(p.known),
        quoteOnly: sha(p.quoteOnly),
        promptKnown: p.promptKnown ? sha(p.promptKnown) : null,
        numbers: sha([...ev.known].sort().join("\n")),
        numberCount: ev.known.size,
        hayKey: sha(ev.hayKey),
        relevant: (relevantRefs(p.kb) as Array<{ key: string }>).map((r) => r.key),
        lens: sha(JSON.stringify(p.lens)),
        layers: layers.map((l) => l.refs.length),
        method: layers.flatMap((l) => l.refs.filter((r) => (r.where ?? "").includes("작성 방법론 자료")).map((r) => `${l.id}:${r.key}`)),
      });
    } catch (e) {
      out.push({ id, mg, error: String((e as Error)?.message ?? e).slice(0, 300) });
    }
    console.log(`[known] ${id} ${out.at(-1)?.error ? `오류 ${out.at(-1)?.error}` : `숫자 ${out.at(-1)?.numberCount} · 방법론 ${out.at(-1)?.method?.length}`}`);
  }
  writeFileSync(job.out, JSON.stringify(out, null, 1));
  process.exit(0);
}

function cmp() {
  const [fa, fb] = argv.slice(argv.indexOf("--cmp") + 1);
  const [a, b] = [fa, fb].map((f) => JSON.parse(readFileSync(f, "utf8")) as Print[]);
  const fields = ["known", "quoteOnly", "promptKnown", "numbers", "hayKey", "relevant", "lens"] as const;
  const lines = ["| 트랙 | 카드 | 오류(전·후) | " + fields.map((f) => `${f} 같음`).join(" | ") + " | 방법론 조각 전 → 후 | 층별 조각 수 전 → 후(바뀐 카드) |", `|---|---|---|${fields.map(() => "---|").join("")}---|---|`];
  for (const mg of [false, true]) {
    const xs = a.filter((x) => x.mg === mg);
    const pairs = xs.map((x) => [x, b.find((y) => y.id === x.id)] as const).filter((p): p is readonly [Print, Print] => Boolean(p[1]));
    const ok = pairs.filter(([x, y]) => !x.error && !y.error);
    const same = (f: (typeof fields)[number]) => `${ok.filter(([x, y]) => JSON.stringify(x[f]) === JSON.stringify(y[f])).length}/${ok.length}`;
    const meth = (side: 0 | 1) => [...new Set(ok.map((p) => p[side].method?.length ?? 0))].join("·");
    const layerChange = [...new Set(ok.filter(([x, y]) => JSON.stringify(x.layers) !== JSON.stringify(y.layers)).map(([x, y]) => `${x.layers?.join("/")} → ${y.layers?.join("/")}`))];
    lines.push(`| ${mg ? "경영관리" : "주요사업"} | ${pairs.length} | ${pairs.filter(([x]) => x.error).length}·${pairs.filter(([, y]) => y.error).length} | ${fields.map(same).join(" | ")} | ${meth(0)} → ${meth(1)} | ${ok.filter(([x, y]) => JSON.stringify(x.layers) !== JSON.stringify(y.layers)).length}장(${layerChange.slice(0, 3).join(", ")}${layerChange.length > 3 ? " …" : ""}) |`);
  }
  const errs = [...a, ...b].filter((x) => x.error).map((x) => `- ${x.id}: ${x.error}`);
  console.log([`# 숫자 근거·인용 대조 집합 전후 비교`, "", `- 전: \`${fa}\``, `- 후: \`${fb}\``, "", ...lines, ...(errs.length ? ["", "오류", ...errs] : [])].join("\n"));
}
