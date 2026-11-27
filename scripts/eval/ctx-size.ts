// 요청 크기 스냅샷 S0(수동 실행 전용 — 운영 DB 읽기만, AI 호출 없음), 2026-11-26 맥락 전달 방식 개선 XMEAS.
// 화면이 부르는 서버 액션을 그대로 돌리되(scripts/eval/ctx-hooks.mjs — 로그인·호출 기록·DB 쓰기만 바꿔 끼움) Anthropic SDK 호출을 붙잡아 실제로 보낼 요청(시스템·공통 지식 덩이·요청 글·캐시 표지)을 잼.
// 운영 설정으로 덮음: AI_PROVIDER=api(구조화 요청 모양 — 붙잡기 스텁이 네트워크 전에 멈춤), KNOWLEDGE_SELECT=report,card, KNOWLEDGE_SELECT_TRACKS=주요사업,경영관리:card.
// 안전: API 키는 가짜(sk-ctx-capture)·주소는 127.0.0.1:9·CLI 경로는 /usr/bin/false — 붙잡기가 빠져도 밖으로 나가지 않음. 초안 표 쓰기는 프로세스 안 저장소, 그 밖 표 쓰기는 던짐.
// 무엇을 재는가(카드 — 활성 카드 전부, 화면 기본값):
//  - 작성지원 4종(개선 제안·실적 발굴·실적 반영·보완 점검): runCardAssist(카드 전용 자료 전부, 실적 반영은 자리 글 2천 자 붙여넣기, 보완 점검은 점검표가 없으면 AI 안 부름)
//  - 질문: runCardChat(첫 질문 — 앞 대화 없음)
//  - 경평 구성안: runReportOutline(카드 전용 자료·같은 보고서 추가자료 전부, 전년 절 자동) — 초안 행은 빈 채로
//  - 경평 집필 첫 요청: approveReportOutline — 운영의 저장된 구성안을 저장소에 넣고(구성안이 없으면 건너뜀) 첫 집필 요청만(고치기 없음)
//  - 경평 블록 고치기 한 번(1번 블록 — 운영 초안이 있을 때, 2026-11-26 XMETH): runDraftBlockEdit
//  - 요청마다 hash = 붙잡은 요청 전체(JSON)의 sha256 앞 16자 — 전후 「바이트까지 같음」 판정(ctx-size-diff.ts)
// 지표(평가구분 — eval_unit_settings 2026 전부): 구성안(지표·공통 파일 전부) · 집필 첫 요청(운영 구성안이 있을 때) · 블록 고치기 한 번(1번 블록 — 운영 초안이 있을 때)
//  · 분량 보강 블록(운영 초안에 runMgFill을 그대로 — 블록마다 요청 하나, 보강 사유가 없으면 0개)
// 실행(지금 체크아웃 또는 기준선 사본): node --env-file=.env.local scripts/eval/ctx-size.ts --root <앱 코드 위치> --out data/evals/ctx/s0/<이름>.json
//   [--cards <카드 id,…>] [--units <지표,…>] [--only cards|units] [--shards 4] [--raw-cards <카드 id·지표,…>] [--dry]
//   [--cli] [--pick] [--biz <주요사업 카드 id,…>]
//   --cli(2026-11-27): API 경로 대신 CLI 경로(AI_PROVIDER=cli)로 — CLI에 넘길 시스템·요청 글을 붙잡고 CLI는 부르지 않음(ctx-stubs/cli.mjs CTX_CLI_CAPTURE). CLI는 공통 지식 덩이를 요청 글 앞에 이어 붙이므로 「공유 ①②③」 칸은 0이고 전체에 들어감
//   --pick: 집필·블록 고치기에도 화면처럼 카드 전용 자료·보고서 추가자료 전부를 고름(기본은 운영에 저장된 근거만 — 11-27 운영 구성안·초안은 근거 파일 0건)
//   --biz: 경영관리 카드의 구성안·집필·블록 고치기에 이 주요사업 초안들을 「주요사업 초안 참고」로 고름
//   CTX_USER_ID(환경변수)가 없으면 가장 먼저 만든 활성 관리자(지표 쓰기 권한 판정 — 관리자면 됨). 결과: <out>(카드·지표별 전부) + <out의 .md>(요약 — 공개 저장소에 넣지 말 것, data/ 아래에 둠)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { type RequestSize, measureRequest, spread } from "./ctx-size-core.ts";

const HERE = import.meta.dirname;
const argv = process.argv.slice(2);
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const list = (n: string) => opt(n)?.split(",").map((s) => s.trim()).filter(Boolean);
const YEAR = 2026;
/** 실적 반영 붙여넣기 자리 글(약 2천 자 — 같은 글을 기준선·지금 두 팔에 똑같이) */
const REFLECT_NOTE = `이번 달 실적 자료(측정용 자리 글)\n${"가나다라마바사아자차 ".repeat(180)}`;
const QUESTION = "이 과제의 다음 달 보완 방향을 알려 주세요.";
const BLOCK_REQUEST = "문장을 더 간결하게 다듬어 주세요.";
/** 운영(Vercel) 설정 — 로컬 .env.local의 옛 값을 덮음 */
const PROD_ENV = { KNOWLEDGE_SELECT: "report,card", KNOWLEDGE_SELECT_TRACKS: "주요사업,경영관리:card" };

interface ActResult {
  ms: number;
  message: string | null;
  jobs: Array<string | null>;
  error: string | null;
  skipped?: string;
  requests: Array<RequestSize & { model?: string; max_tokens?: number; effort?: string | null; hash: string; layers: unknown }>;
}
interface CardOut {
  id: string;
  unit: string;
  mg: boolean;
  files: number;
  actions: Record<string, ActResult>;
}
interface UnitOut {
  id: string;
  kind: string;
  files: number;
  actions: Record<string, ActResult>;
}

if (argv.includes("--child")) await child();
else await parent();

// ───────────── 부모: 목록·나누기·자식 띄우기·합치기 ─────────────
async function parent() {
  const root = resolve(opt("--root") ?? "");
  const out = resolve(opt("--out") ?? "");
  if (!opt("--root") || !opt("--out")) throw new Error("사용: ctx-size.ts --root <앱 코드 위치> --out <결과 json> [--cards …] [--units …] [--only cards|units] [--shards 4] [--raw-cards …] [--dry]");
  if (!existsSync(join(root, "lib/ai/run.ts"))) throw new Error(`앱 코드가 아님: ${root}`);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const only = opt("--only");
  const { data: cardRows } = only === "units" ? { data: [] } : await db.from("cards").select("id").eq("status", "active").order("id");
  const pickCards = list("--cards");
  const cards = (cardRows ?? []).map((c) => String(c.id)).filter((id) => !pickCards || pickCards.includes(id));
  const { data: unitRows } = only === "cards" ? { data: [] } : await db.from("eval_unit_settings").select("eval_unit_id").eq("year", YEAR).order("eval_unit_id");
  const pickUnits = list("--units");
  const units = (unitRows ?? []).map((u) => String(u.eval_unit_id)).filter((id) => !pickUnits || pickUnits.includes(id));
  let user = process.env.CTX_USER_ID;
  if (!user) {
    const { data: admins } = await db.from("profiles").select("id").eq("role", "admin").eq("active", true).order("created_at").limit(1);
    user = admins?.[0]?.id;
  }
  if (!user) throw new Error("CTX_USER_ID가 없고 활성 관리자도 못 찾음");
  const shards = Math.max(1, Number(opt("--shards") ?? 4) || 4);
  const cli = argv.includes("--cli");
  const pickAll = argv.includes("--pick");
  const biz = list("--biz") ?? [];
  const jobs: Array<{ name: string; cards: string[]; units: string[] }> = [];
  for (let i = 0; i < shards; i++) jobs.push({ name: `c${i}`, cards: cards.filter((_, k) => k % shards === i), units: [] });
  if (units.length) jobs.push({ name: "u", cards: [], units });
  const partDir = `${out}.parts`;
  console.log(`root ${root} · 카드 ${cards.length} · 지표 ${units.length} · 자식 ${jobs.filter((j) => j.cards.length || j.units.length).length} · 결과 ${out}`);
  if (argv.includes("--dry")) {
    for (const j of jobs) console.log(`  ${j.name}: 카드 ${j.cards.length}(${j.cards.slice(0, 3).join(", ")}…) 지표 ${j.units.join(",")}`);
    console.log(`자식: cwd=${root} node --conditions=react-server --import ${join(HERE, "ctx-hooks.mjs")} --env-file=${join(root, ".env.local")} ${join(HERE, "ctx-size.ts")} --child <작업 파일>`);
    console.log(`덮는 환경: CTX_CAPTURE=1${cli ? " CTX_CLI_CAPTURE=1 AI_PROVIDER=cli" : " AI_PROVIDER=api"} ANTHROPIC_API_KEY=sk-ctx-capture ANTHROPIC_BASE_URL=http://127.0.0.1:9 CLAUDE_CLI_PATH=/usr/bin/false ${Object.entries(PROD_ENV).map(([k, v]) => `${k}=${v}`).join(" ")}`);
    return;
  }
  mkdirSync(partDir, { recursive: true });
  const raw = list("--raw-cards") ?? [];
  const t0 = Date.now();
  await Promise.all(
    jobs
      .filter((j) => j.cards.length || j.units.length)
      .map(
        (j) =>
          new Promise<void>((res, rej) => {
            const jobFile = join(partDir, `${j.name}.job.json`);
            writeFileSync(jobFile, JSON.stringify({ ...j, raw, rawDir: `${out}.raw`, out: join(partDir, `${j.name}.json`), pick: pickAll, biz }));
            // --cli: CLI 경로(CTX_CLI_CAPTURE — CLI 대신 붙잡기). API 붙잡기 스텁(CTX_CAPTURE)·가짜 키·막힌 주소·CLI 경로 /usr/bin/false는 안전장치로 그대로
            const env: Record<string, string | undefined> = { ...process.env, ...PROD_ENV, CTX_ROOT: root, CTX_CAPTURE: "1", ...(cli ? { CTX_CLI_CAPTURE: "1" } : {}), CTX_USER_ID: user, AI_PROVIDER: cli ? "cli" : "api", ANTHROPIC_API_KEY: "sk-ctx-capture", ANTHROPIC_API_KEY_FALLBACK: "", ANTHROPIC_API_KEY_FALLBACK2: "", ANTHROPIC_BASE_URL: "http://127.0.0.1:9", CLAUDE_CLI_PATH: "/usr/bin/false" };
            delete env.VERCEL;
            const envFile = existsSync(join(root, ".env.local")) ? join(root, ".env.local") : join(HERE, "../../.env.local");
            const c = spawn(process.execPath, ["--conditions=react-server", "--import", join(HERE, "ctx-hooks.mjs"), `--env-file=${envFile}`, join(HERE, "ctx-size.ts"), "--child", jobFile], { cwd: root, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
            let tail = "";
            const log = (b: Buffer) => {
              tail = (tail + b.toString()).slice(-4000);
              for (const line of b.toString().split("\n")) if (line.startsWith("[ctx]")) console.log(`${j.name} ${line}`);
            };
            c.stdout.on("data", log);
            c.stderr.on("data", (b: Buffer) => (tail = (tail + b.toString()).slice(-4000)));
            c.on("close", (code) => (code === 0 ? res() : rej(new Error(`자식 ${j.name} 실패(exit ${code}): ${tail.slice(-1500)}`))));
          }),
      ),
  );
  const parts = jobs.filter((j) => j.cards.length || j.units.length).map((j) => JSON.parse(readFileSync(join(partDir, `${j.name}.json`), "utf8")) as { cards: CardOut[]; units: UnitOut[] });
  const result = { root, at: new Date().toISOString(), env: PROD_ENV, path: cli ? "cli" : "api", pick: pickAll, biz, user, ms: Date.now() - t0, cards: parts.flatMap((p) => p.cards).sort((a, b) => a.id.localeCompare(b.id)), units: parts.flatMap((p) => p.units).sort((a, b) => a.id.localeCompare(b.id)) };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(result, null, 1));
  writeFileSync(out.replace(/\.json$/, ".md"), summary(result));
  console.log(`끝 · ${Math.round(result.ms / 1000)}초 · ${out}`);
}

/** 요약 md: 기능 × 트랙별 전체·부분 크기(최소·중앙·최대)와 캐시 앞뒤 */
function summary(r: { root: string; at: string; path?: string; pick?: boolean; biz?: string[]; cards: CardOut[]; units: UnitOut[] }): string {
  const man = (n: number) => (n === 0 ? "0" : `${(n / 10_000).toFixed(1)}만`);
  const fmt = (s: ReturnType<typeof spread>) => (s ? `${man(s.min)} · ${man(s.median)} · ${man(s.max)}` : "—");
  const first = (a?: ActResult) => a?.requests[0];
  const rows: string[] = [];
  const line = (label: string, reqs: Array<ActResult["requests"][number]>, miss: number) => {
    const g = (f: (x: ActResult["requests"][number]) => number) => fmt(spread(reqs.map(f)));
    rows.push(`| ${label} | ${reqs.length}${miss ? ` (없음 ${miss})` : ""} | ${g((x) => x.total)} | ${g((x) => x.system)} | ${g((x) => x.shared.reduce((a, b) => a + b, 0))} | ${g((x) => x.parts.card)} | ${g((x) => x.parts.attachment + x.parts.file)} | ${g((x) => x.parts.known)} | ${g((x) => x.parts.kbSource)} | ${g((x) => x.parts.guide)} | ${g((x) => x.parts.rest)} | ${g((x) => x.cache.before)} | ${g((x) => x.cache.after)} |`);
  };
  const head = "| 요청 | 건수 | 전체 | 시스템 | 공유 ①②③ | 카드 | 첨부 | known | 요청 안 근거 조각 | 지침 | 나머지 | 캐시 앞 | 캐시 뒤 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|";
  const features = ["assist.improve", "assist.discover", "assist.reflect", "assist.followup", "chat", "outline", "draft", "block"];
  for (const mg of [false, true]) {
    const cs = r.cards.filter((c) => c.mg === mg);
    if (!cs.length) continue;
    rows.push(`\n### ${mg ? "경영관리" : "주요사업"} 카드 ${cs.length}장 (최소 · 중앙 · 최대, 글자)\n`, head);
    for (const f of features) {
      const reqs = cs.map((c) => first(c.actions[f])).filter((x): x is NonNullable<typeof x> => Boolean(x));
      line(f, reqs, cs.length - reqs.length);
    }
  }
  if (r.units.length) {
    rows.push(`\n### 지표 ${r.units.length}개 (최소 · 중앙 · 최대, 글자)\n`, head);
    for (const kind of ["동반성장", "기관장평가"]) {
      const us = r.units.filter((u) => u.kind === kind);
      for (const f of ["outline", "draft", "block", "fill"]) {
        const reqs = f === "fill" ? us.flatMap((u) => u.actions.fill?.requests ?? []) : us.map((u) => first(u.actions[f])).filter((x): x is NonNullable<typeof x> => Boolean(x));
        line(`${kind} ${f}`, reqs, f === "fill" ? 0 : us.length - reqs.length);
      }
    }
  }
  const sel = r.cards.map((c) => (first(c.actions["assist.improve"])?.layers as { select?: boolean } | undefined)?.select);
  return [
    `# 요청 크기 스냅샷 S0 — ${r.at}`,
    "",
    `- 코드: \`${r.root}\` · 운영 설정 ${Object.entries(PROD_ENV).map(([k, v]) => `${k}=${v}`).join(" · ")} · AI 호출 없음(${r.path === "cli" ? "CLI 경로 — CLI에 넘길 글을 붙잡음, CLI는 안 부름. 공유 덩이는 요청 글 앞에 붙어 「공유」 칸 0" : "요청을 SDK 앞에서 붙잡음"})`,
    `- 근거 고르기: 집필·블록 ${r.pick ? "카드 전용 자료·보고서 추가자료 전부(--pick)" : "운영에 저장된 근거만"} · 경영관리 주요사업 초안 참고 ${r.biz?.length ? r.biz.join(", ") : "없음"}`,
    `- 전체 = 시스템 + 공유 덩이 + 요청 글(+끝부분). 「첨부」= <attachment>·카드 전용 자료 <source file:N>, 「known」= 블록 요청의 숫자 근거 글, 「캐시 앞」= 마지막 캐시 표지까지`,
    `- 작성지원 개선 제안 기준 선별 켜짐 ${sel.filter(Boolean).length}/${sel.length}장. 「없음」= 그 요청을 만들지 않음(점검표 없음·운영 구성안/초안 없음 등 — 카드·지표별 메시지는 json)`,
    ...rows,
    "",
  ].join("\n");
}

// ───────────── 자식: 서버 액션 돌리고 붙잡기 ─────────────
async function child() {
  const job = JSON.parse(readFileSync(argv[argv.indexOf("--child") + 1], "utf8")) as { cards: string[]; units: string[]; raw: string[]; rawDir: string; out: string; pick?: boolean; biz?: string[] };
  const R = (p: string) => import(`pdca-root:/${p}`);
  const stub = (p: string) => import(new URL(`./ctx-stubs/${p}`, import.meta.url).href);
  const [{ ctx, drain }, { ctxDb, ctxStore, ctxRealFrom }] = await Promise.all([stub("state.mjs"), stub("db.mjs")]);
  const cardsA = await R("app/(app)/cards/actions.ts");
  const outlineA = await R("app/(app)/reports/cards/outline-actions.ts");
  const editA = await R("app/(app)/reports/cards/edit-actions.ts");
  const db = ctxDb();
  const short = (s: unknown) => (typeof s === "string" ? s.slice(0, 300) : s == null ? null : String(s).slice(0, 300));
  const strip = (row: Record<string, unknown> | null) => (row ? { ...row, confirmed_at: null, confirmed_by: null } : null);

  async function act(tag: string, fn: () => Promise<unknown>, o: { block?: boolean } = {}): Promise<ActResult> {
    const c0 = ctx.captures.length;
    const s0 = ctx.shared.length;
    const g0 = ctx.guides.length;
    const t0 = Date.now();
    let message: string | null = null;
    let error: string | null = null;
    let jobs: Array<string | null> = [];
    try {
      const r = (await fn()) as { message?: string; status?: string } | null;
      message = short(r?.message ?? r?.status ?? null);
      jobs = ((await drain()) as Array<{ result?: { message?: string } }>).map((j) => short(j.result?.message ?? null));
    } catch (e) {
      error = short((e as Error)?.message ?? e);
      await drain().catch(() => []);
    }
    const caps = ctx.captures.slice(c0) as Array<{ params: Parameters<typeof measureRequest>[0] & { model?: string; max_tokens?: number; effort?: string | null } }>;
    const shared = ctx.shared.slice(s0) as Array<{ blocks: number[] }>;
    const guides = ctx.guides.slice(g0) as string[];
    if (job.raw.some((x) => tag.startsWith(`${x}/`)) && caps.length) {
      mkdirSync(job.rawDir, { recursive: true });
      caps.forEach((c, i) => writeFileSync(join(job.rawDir, `${tag.replaceAll("/", "_")}-${i + 1}.json`), JSON.stringify(c.params)));
    }
    const requests = caps.map((c) => {
      const content = Array.isArray(c.params.messages?.[0]?.content) ? (c.params.messages[0].content as Array<{ type: string; text?: string }>) : [];
      const lens = content.filter((b) => b.type === "text").map((b) => (b.text ?? "").length);
      // 이 요청의 공유 덩이 = 길이가 요청 앞 블록과 같은 sharedTexts 기록(없으면 0개 — 지표·블록 요청)
      const rec = [...shared].reverse().find((s) => s.blocks.length && s.blocks.length < lens.length && s.blocks.every((n, i) => n === lens[i]));
      return { model: c.params.model, max_tokens: c.params.max_tokens, effort: c.params.effort, hash: createHash("sha256").update(JSON.stringify(c.params)).digest("hex").slice(0, 16), ...measureRequest(c.params, { sharedCount: rec ? rec.blocks.length : 0, guides, block: o.block }), layers: rec ?? null };
    });
    console.log(`[ctx] ${tag} 요청 ${requests.length}${requests[0] ? ` · ${requests[0].total}자` : ""}${error ? ` · 오류 ${error.slice(0, 80)}` : !requests.length ? ` · ${(jobs[0] ?? message ?? "").slice(0, 80)}` : ""}`);
    return { ms: Date.now() - t0, message, jobs, error, requests };
  }

  const cards: CardOut[] = [];
  for (const id of job.cards) {
    const { data: card } = await db.from("cards").select("id, uid, eval_unit_id, team_id, data").eq("id", id).single();
    const uid = String(card.uid);
    const mg = String(card.eval_unit_id).startsWith("MG-");
    const { data: mats } = await db.from("card_materials").select("id").eq("card_id", id);
    const { data: report } = await db.from("reports").select("id").eq("eval_unit_id", card.eval_unit_id).eq("team_id", card.team_id).eq("year", YEAR).maybeSingle();
    const { data: rmats } = report ? await db.from("report_materials").select("id").eq("report_id", report.id) : { data: [] };
    const bizIds = mg ? (job.biz ?? []) : [];
    const sources = { card: (mats ?? []).map((m: { id: unknown }) => String(m.id)), report: (rmats ?? []).map((m: { id: unknown }) => String(m.id)), ...(bizIds.length ? { biz: bizIds } : {}) };
    // --pick·--biz: 집필·블록에도 화면처럼 고른 근거(저장된 근거 ∪ 지금 고른 것 — draft-sources.ts mergeSources)
    const pick = job.pick || bizIds.length ? { card: job.pick ? sources.card : [], report: job.pick ? sources.report : [], ...(bizIds.length ? { biz: bizIds } : {}) } : undefined;
    const out: CardOut = { id, unit: card.eval_unit_id, mg, files: sources.card.length + sources.report.length, actions: {} };
    for (const mode of ["improve", "discover", "reflect", "followup"]) {
      const fd = new FormData();
      fd.set("uid", uid);
      fd.set("mode", mode);
      fd.set("note", mode === "reflect" ? REFLECT_NOTE : "");
      out.actions[`assist.${mode}`] = await act(`${id}/assist.${mode}`, () => cardsA.runCardAssist({ status: "idle" }, fd));
    }
    out.actions.chat = await act(`${id}/chat`, () => cardsA.runCardChat(uid, QUESTION, [], null));
    ctxStore.own("card_report_drafts", id, null);
    out.actions.outline = await act(`${id}/outline`, () => outlineA.runReportOutline(uid, sources));
    const { data: real } = await ctxRealFrom("card_report_drafts").select("*").eq("card_id", id).eq("year", YEAR).maybeSingle();
    if (real?.outline) {
      ctxStore.own("card_report_drafts", id, strip(real));
      out.actions.draft = await act(`${id}/draft`, () => outlineA.approveReportOutline(uid, pick ? { pick } : undefined));
    } else out.actions.draft = { ms: 0, message: null, jobs: [], error: null, skipped: "운영 구성안 없음", requests: [] };
    if (real?.spec) {
      ctxStore.own("card_report_drafts", id, strip(real));
      out.actions.block = await act(`${id}/block`, () => editA.runDraftBlockEdit(uid, { blockIndex: 0, kind: "edit", request: BLOCK_REQUEST, quote: "", version: real.updated_at, ...(pick ? { pick } : {}) }), { block: true });
    } else out.actions.block = { ms: 0, message: null, jobs: [], error: null, skipped: "운영 초안 없음", requests: [] };
    cards.push(out);
  }

  const units: UnitOut[] = [];
  if (job.units.length) {
    const { unitKey } = await R("lib/evals/subject.ts");
    const editA = await R("app/(app)/reports/cards/edit-actions.ts");
    const prep = await R("app/(app)/evals/prepare-unit.ts");
    const { runMgFill } = await R("lib/reports/mg-fill.ts");
    const { callReportBlock } = await R("lib/ai/run.ts");
    const { evFillVolume } = await R("lib/evals/engine.ts");
    const { evItemPages } = await R("lib/evals/unit-card.ts");
    const { readSection } = await R("lib/reports/section.ts");
    const { readComposition } = await R("lib/reports/composition.ts");
    const { scopeOfRow, unitIdFor } = await R("lib/evals/scope.ts");
    for (const id of job.units) {
      const kind = id.startsWith("SG-") ? "동반성장" : "기관장평가";
      const key = unitKey(id);
      // 범위(unit_ids — 2026-11-27 XFILE)에 이 지표가 든 파일 = card 자리, 평가구분 공통 = report 자리(지표 화면 근거 자료 창과 같은 자리). 범위가 없으면(null) 예전과 같은 결과
      const { data: rows, error: matErr } = await db.from("eval_materials").select("id, eval_unit_id, unit_ids").eq("kind", kind).eq("year", YEAR);
      if (matErr) throw new Error(`자료 파일 목록을 읽지 못함(${id}): ${matErr.message}`);
      const mats = (rows ?? []).map((m: { id: unknown; eval_unit_id: string | null; unit_ids?: string[] | null }) => ({ id: String(m.id), at: unitIdFor(scopeOfRow(m), id) })).filter((m: { at: unknown }) => m.at !== undefined);
      const sources = { card: mats.filter((m: { at: unknown }) => m.at !== null).map((m: { id: string }) => m.id), report: mats.filter((m: { at: unknown }) => m.at === null).map((m: { id: string }) => m.id) };
      const out: UnitOut = { id, kind, files: sources.card.length + sources.report.length, actions: {} };
      ctxStore.own("eval_unit_drafts", id, null);
      out.actions.outline = await act(`${id}/outline`, () => outlineA.runReportOutline(key, sources));
      const { data: real } = await ctxRealFrom("eval_unit_drafts").select("*").eq("eval_unit_id", id).eq("year", YEAR).maybeSingle();
      const none = (why: string): ActResult => ({ ms: 0, message: null, jobs: [], error: null, skipped: why, requests: [] });
      if (real?.outline) {
        ctxStore.own("eval_unit_drafts", id, strip(real));
        out.actions.draft = await act(`${id}/draft`, () => outlineA.approveReportOutline(key));
      } else out.actions.draft = none("운영 구성안 없음");
      if (real?.spec) {
        ctxStore.own("eval_unit_drafts", id, strip(real));
        out.actions.block = await act(`${id}/block`, () => editA.runDraftBlockEdit(key, { blockIndex: 0, kind: "edit", request: BLOCK_REQUEST, quote: "", version: real.updated_at }), { block: true });
        out.actions.fill = await act(
          `${id}/fill`,
          async () => {
            const plan = readComposition(real.outline);
            const p = await prep.prepareUnitDraft(id, prep.unitOutlineSources ? prep.unitOutlineSources(plan) : undefined, { readOnly: true });
            if (!p.ok) return { message: p.message };
            const spec = readSection(real.spec);
            const fillIn = { card: p.card.data, known: p.known, quoteOnly: p.quoteOnly, year: p.year, today: p.actuals.today, closed: [], plan, dropped: [], refs: [], volume: evFillVolume(evItemPages(p.unit.view), p.unit.view.pagesBasis), ...(p.unit.min ? { rounds: p.unit.min.fillRounds } : {}), subject: "unit" };
            const call = async (prompt: string) => {
              try {
                await callReportBlock({ kind: "edit", prompt, mg: true, sets: p.unit.engine.sets });
              } catch {
                // 붙잡기 스텁이 던짐 — 요청만 남김
              }
              return { ok: false, stop: false, message: "ctx 붙잡기" };
            };
            const run = await runMgFill(spec, fillIn, { prompts: p.unit.engine.sets.block.prompts, call, t0: Date.now(), firstMs: 1, deadlineMs: Infinity, lead: p.unit.fillLead });
            return { message: run ? `보강 라운드 ${run.rounds.length} · 되살리기 ${run.missing.length}` : "보강 사유 없음" };
          },
          { block: true },
        );
      } else {
        out.actions.block = none("운영 초안 없음");
        out.actions.fill = none("운영 초안 없음");
      }
      units.push(out);
    }
  }
  writeFileSync(job.out, JSON.stringify({ cards, units }));
  process.exit(0);
}
