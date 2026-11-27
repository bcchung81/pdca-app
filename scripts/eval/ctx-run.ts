// 지표 초안 CLI 비교 실행기(평가 전용·수동 실행), 2026-11-26 맥락 전달 방식 개선 XMEAS — data/evals/cmp/run/run-unit.ts와 같은 흐름이되 운영 eval_unit_drafts에 쓰지 않음.
// 화면이 부르는 서버 액션 그대로(scripts/eval/ctx-hooks.mjs — 로그인·호출 기록·DB 클라이언트만 바꿔 끼움): 구성안 만들기(지표·공통 파일 전부) → 그 구성안 그대로 승인 → 집필·분량 보강.
//  - 초안 표 쓰기·읽기는 프로세스 안 저장소 + 파일 data/evals/ctx/run/<팔>/<지표>-r<회차>.json(운영 DB는 읽기만, 다른 표 쓰기는 던짐). 행은 빈 채로 시작(두 팔이 같은 출발점)
//  - --root로 코드 위치(기준선 사본·지금 체크아웃)를 고름. 지표·회차마다 따로 프로세스라 같은 지표의 두 팔이 동시에 돌아도 섞이지 않음
//  - AI는 로컬 Claude CLI(AI_PROVIDER=cli — API 키는 자식 환경에서 지움). 호출 기록(ai_requests)은 가짜(프로세스 안)
//  - 산출(지표·회차마다): <지표>-r<n>.json(저장소 행) · <지표>-r<n>.md(개조식 원고 — 심사 묶음 재료) · <지표>-r<n>.result.json(결정론 지표·호출 기록·메시지) · prompts/<지표>-r<n>-NN.prompt.md·answer.json
//  - 이어 하기: result.json이 ok면 건너뜀. 실패는 ok:false로 남기고 다음으로(--retry로 실패만 다시)
//  - 카드 id(주요사업N/N-가·경영관리N/N-M)도 받음(--cards): 서버 액션 그대로 구성안 → 승인 → 집필, 초안 행(card_report_drafts)은 저장소 — smoke(model-compare-run)와 달리 app/(app)/reports/cards/draft-prepare.ts의 변경도 반영됨
// 실행: node --env-file=.env.local scripts/eval/ctx-run.ts --root <앱 코드 위치> --arm <팔 이름> --units SG-4,SG-2,… [--cards 주요사업1/1-가,…] [--runs 2] [--concurrency 2] [--retry] [--dry] [--dry --capture]
//   --dry: 할 일·이미 있는 것·명령만. --dry --capture: AI 없이 붙잡기 모드로 구성안 요청까지만 돌려 배선 확인(요청 크기만 찍음 — 결과 파일은 _capture/에)
//   --replay <기록 접두>(배선 시험 전용, AI 호출 없음): CLI 대신 예전 실행의 답 기록(<접두>-NN.answer.json)을 차례로 돌려줘 저장소·승인·보강·지표까지 끝까지 돌려 봄
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runPool } from "../../lib/ai/pool.ts";
import { unitMetrics } from "./ctx-unit-metrics-core.ts";

const HERE = import.meta.dirname;
const REPO = resolve(HERE, "../..");
const argv = process.argv.slice(2);
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const YEAR = 2026;
const CHILD_TIMEOUT_MS = 90 * 60_000;
/** 파일 이름 조각(카드 id의 「/」 → 「_」 — model-compare-run·judge-run과 같은 규칙) */
const tagOf = (subject: string) => subject.replace(/\//g, "_");
const PROD_ENV = { KNOWLEDGE_SELECT: "report,card", KNOWLEDGE_SELECT_TRACKS: "주요사업,경영관리:card" };

if (argv.includes("--child")) await child();
else await parent();

async function parent() {
  const root = resolve(opt("--root") ?? "");
  const arm = opt("--arm");
  // 지표 id(SG-·CE-)와 카드 id(주요사업N/N-가·경영관리N/N-M)를 함께 받음
  const units = [...(opt("--units") ?? "").split(","), ...(opt("--cards") ?? "").split(",")].map((s) => s.trim()).filter(Boolean);
  if (!opt("--root") || !arm || !units.length || !/^[\w.-]+$/.test(arm)) throw new Error("사용: ctx-run.ts --root <앱 코드 위치> --arm <팔 이름(영문·숫자)> --units SG-4,… [--cards 카드 id,…] [--runs 2] [--concurrency 2] [--retry] [--dry] [--dry --capture]");
  if (!existsSync(join(root, "lib/ai/run.ts"))) throw new Error(`앱 코드가 아님: ${root}`);
  const runs = Math.max(1, Number(opt("--runs") ?? 2) || 2);
  const concurrency = Math.max(1, Number(opt("--concurrency") ?? 2) || 2);
  const capture = argv.includes("--capture");
  const dir = join(REPO, "data/evals/ctx/run", arm, capture ? "_capture" : "");
  const tasks = units.flatMap((u) => Array.from({ length: runs }, (_, i) => ({ unit: u, run: i + 1, tag: `${tagOf(u)}-r${i + 1}` })));
  const okOf = (t: { tag: string }) => {
    const f = join(dir, `${t.tag}.result.json`);
    return existsSync(f) ? Boolean(JSON.parse(readFileSync(f, "utf8")).ok) : null;
  };
  const user = process.env.CTX_USER_ID ?? (await firstAdmin());
  console.log(`팔 ${arm} · root ${root} · 지표 ${units.length} × 회차 ${runs} = ${tasks.length}건(끝남 ${tasks.filter((t) => okOf(t)).length}) · 동시 ${concurrency} · 결과 ${dir}`);
  if (argv.includes("--dry") && !capture) {
    for (const t of tasks) console.log(`  ${t.tag}${okOf(t) ? " (끝남 — 건너뜀)" : okOf(t) === false ? " (실패 — --retry면 다시)" : ""}`);
    console.log(`자식: cwd=${root} AI_PROVIDER=cli CTX_ROOT=${root} node --conditions=react-server --import ${join(HERE, "ctx-hooks.mjs")} --env-file=<.env.local> ${join(HERE, "ctx-run.ts")} --child <지표> <회차>`);
    console.log("CLI 호출 어림: 지표·회차당 구성안 1 + 집필 1 + 보강 블록 0~15(지표 1쪽 이하는 라운드 1)");
    return;
  }
  mkdirSync(join(dir, "prompts"), { recursive: true });
  const todo = tasks.filter((t) => !okOf(t) && (argv.includes("--retry") || okOf(t) === null || capture));
  await runPool(todo, concurrency, async (t) => {
    const t0 = Date.now();
    console.log(`[${new Date().toISOString().slice(11, 19)}] 시작 ${t.tag}`);
    const env: Record<string, string | undefined> = { ...process.env, ...PROD_ENV, CTX_ROOT: root, CTX_USER_ID: user, CTX_STORE_FILE: join(dir, `${t.tag}.json`), CTX_PROMPT_DIR: join(dir, "prompts"), CTX_TAG: t.tag, ANTHROPIC_API_KEY: "", ANTHROPIC_API_KEY_FALLBACK: "", ANTHROPIC_API_KEY_FALLBACK2: "" };
    if (capture) Object.assign(env, { CTX_CAPTURE: "1", AI_PROVIDER: "api", ANTHROPIC_API_KEY: "sk-ctx-capture", ANTHROPIC_BASE_URL: "http://127.0.0.1:9", CLAUDE_CLI_PATH: "/usr/bin/false" });
    else env.AI_PROVIDER = "cli";
    // 배선 시험(AI 호출 없음): --replay <기록 접두>면 CLI 대신 기록한 답을 차례로(scripts/eval/ctx-stubs/cli.mjs)
    if (opt("--replay")) Object.assign(env, { CTX_REPLAY: resolve(opt("--replay")!), CLAUDE_CLI_PATH: "/usr/bin/false" });
    delete env.VERCEL;
    const envFile = existsSync(join(root, ".env.local")) ? join(root, ".env.local") : join(REPO, ".env.local");
    const code = await new Promise<number | null>((res) => {
      const c = spawn(process.execPath, ["--conditions=react-server", "--import", join(HERE, "ctx-hooks.mjs"), `--env-file=${envFile}`, join(HERE, "ctx-run.ts"), "--child", t.unit, String(t.run), dir, arm, root], { cwd: root, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
      let tail = "";
      const keep = (b: Buffer) => (tail = (tail + b.toString()).slice(-3000));
      c.stdout.on("data", keep);
      c.stderr.on("data", keep);
      const timer = setTimeout(() => c.kill("SIGTERM"), CHILD_TIMEOUT_MS);
      c.on("close", (code) => {
        clearTimeout(timer);
        writeFileSync(join(dir, `${t.tag}.log`), tail);
        res(code);
      });
    });
    const r = existsSync(join(dir, `${t.tag}.result.json`)) ? JSON.parse(readFileSync(join(dir, `${t.tag}.result.json`), "utf8")) : null;
    console.log(`[${new Date().toISOString().slice(11, 19)}] ${r?.ok ? "끝" : "실패"} ${t.tag} · ${Math.round((Date.now() - t0) / 1000)}초 · exit ${code}${r?.metrics ? ` · 없는 숫자 ${r.metrics.unknown} · 분량 ${r.metrics.volume.ratio} · 입력 ${r.metrics.input.chars}자/${r.metrics.input.calls}호출` : ""}${r?.capture ? ` · 붙잡은 요청 ${r.capture.join(", ")}자` : ""}${r?.error ? ` · ${String(r.error).slice(0, 200)}` : ""}`);
  });
}

async function firstAdmin(): Promise<string> {
  const { createClient } = await import("@supabase/supabase-js");
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data } = await db.from("profiles").select("id").eq("role", "admin").eq("active", true).order("created_at").limit(1);
  if (!data?.[0]) throw new Error("활성 관리자 없음 — CTX_USER_ID를 주세요");
  return String(data[0].id);
}

async function child() {
  const [unit, runStr, dir, arm, root] = argv.slice(argv.indexOf("--child") + 1);
  const tag = `${tagOf(unit)}-r${runStr}`;
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY_FALLBACK", "ANTHROPIC_API_KEY_FALLBACK2"]) if (process.env.CTX_CAPTURE !== "1") delete process.env[k];
  if (process.env.CTX_CAPTURE !== "1" && (process.env.AI_PROVIDER !== "cli" || process.env.VERCEL)) throw new Error("로컬 CLI 경로만");
  const R = (p: string) => import(`pdca-root:/${p}`);
  const stub = (p: string) => import(new URL(`./ctx-stubs/${p}`, import.meta.url).href);
  const [{ ctx, drain }, { ctxDb, ctxStore }] = await Promise.all([stub("state.mjs"), stub("db.mjs")]);
  const db = ctxDb();
  const out: Record<string, unknown> = { unit, run: Number(runStr), arm, root, startedAt: new Date().toISOString(), ok: false };
  const save = () => writeFileSync(join(dir, `${tag}.result.json`), JSON.stringify(out, null, 1));
  try {
    if (unit.includes("/")) {
      await cardFlow();
      out.calls = ctx.calls;
      out.cli = ctx.cli;
      out.writes = ctx.writes;
      out.rpcs = [...new Set(ctx.rpcs)];
      out.endedAt = new Date().toISOString();
      save();
      process.exit(0);
    }
    const { unitKey } = await R("lib/evals/subject.ts");
    const outlineA = await R("app/(app)/reports/cards/outline-actions.ts");
    const kind = unit.startsWith("SG-") ? "동반성장" : "기관장평가";
    const key = unitKey(unit);
    // 범위(unit_ids — 2026-11-27 XFILE)에 이 지표가 든 파일 = card 자리, 평가구분 공통 = report 자리. 범위가 없으면(null) 예전과 같은 결과
    const { scopeOfRow, unitIdFor } = await R("lib/evals/scope.ts");
    const { data: rows, error: matErr } = await db.from("eval_materials").select("id, eval_unit_id, unit_ids").eq("kind", kind).eq("year", YEAR);
    if (matErr) throw new Error(`자료 파일 목록을 읽지 못함: ${matErr.message}`);
    const mats = (rows ?? []).map((m: { id: unknown; eval_unit_id: string | null; unit_ids?: string[] | null }) => ({ id: String(m.id), at: unitIdFor(scopeOfRow(m), unit) })).filter((m: { at: unknown }) => m.at !== undefined);
    const sources = { card: mats.filter((m: { at: unknown }) => m.at !== null).map((m: { id: string }) => m.id), report: mats.filter((m: { at: unknown }) => m.at === null).map((m: { id: string }) => m.id) };
    ctxStore.own("eval_unit_drafts", unit, null);
    let t = Date.now();
    out.outlineStart = await outlineA.runReportOutline(key, sources);
    out.outlineResult = (await drain()).map((j: { result?: unknown }) => j.result);
    out.outlineMs = Date.now() - t;
    if (process.env.CTX_CAPTURE === "1") {
      out.capture = ctx.captures.map((c: { params: { system: Array<{ text: string }>; messages: Array<{ content: Array<{ text?: string }> }> } }) => c.params.system.reduce((n, b) => n + b.text.length, 0) + c.params.messages[0].content.reduce((n, b) => n + (b.text ?? "").length, 0));
      out.ok = ctx.captures.length > 0;
      out.writes = ctx.writes;
      save();
      process.exit(0);
    }
    let row = ctxStore.rows("eval_unit_drafts", unit)[0] ?? null;
    if (!row?.outline) throw new Error(`구성안이 저장되지 않음: ${JSON.stringify(out.outlineResult).slice(0, 300)}`);
    t = Date.now();
    out.writeStart = await outlineA.approveReportOutline(key);
    out.writeResult = (await drain()).map((j: { result?: unknown }) => j.result);
    out.writeMs = Date.now() - t;
    row = ctxStore.rows("eval_unit_drafts", unit)[0] ?? null;
    const [{ readSection }, { sectionMarkdown }, { mgSpecHeight }, { PAGE_MM }] = await Promise.all([R("lib/reports/section.ts"), R("lib/reports/section-md.ts"), R("lib/reports/business-layout.ts"), R("lib/reports/fit.ts")]);
    const spec = readSection(row?.spec);
    const { data: us } = await db.from("eval_unit_settings").select("pages, evals").eq("eval_unit_id", unit).eq("year", YEAR).single();
    const evals = ((us?.evals ?? []) as Array<{ no: number; pages?: number }>).map((e) => ({ no: e.no, pages: e.pages }));
    let est: number | null = null;
    let items: Array<{ no: number; pages?: number; est: number | null }> = evals.map((e) => ({ ...e, est: null }));
    if (spec) {
      const page = spec.mg?.pageMm || PAGE_MM.height;
      est = Math.round((mgSpecHeight(spec) / page) * 100) / 100;
      items = evals.map((e) => {
        const parts = (spec.mg?.parts ?? []).filter((p: { evalNo: number }) => p.evalNo === e.no);
        if (!parts.length || !spec.mg) return { ...e, est: null };
        const keys = new Set(parts.map((p: { key: string }) => p.key));
        const idx = (spec.mg.at as string[]).flatMap((k, i) => (keys.has(k) ? [i] : []));
        const sub = { ...spec, blocks: idx.map((i) => (spec.blocks ?? [])[i]), mg: { ...spec.mg, parts, at: idx.map((i) => spec.mg.at[i]) } };
        return { ...e, est: Math.round((mgSpecHeight(sub) / page) * 100) / 100 };
      });
      writeFileSync(join(dir, `${tag}.md`), sectionMarkdown(spec).md);
    }
    out.metrics = unitMetrics(row, { evals, assigned: us?.pages != null ? Number(us.pages) : null, est, items, cli: ctx.cli });
    out.items = items;
    out.warnings = row?.warnings ?? [];
    out.outlineWarnings = row?.outline_warnings ?? [];
    out.unknown = row?.unknown_numbers ?? [];
    out.model = row?.model ?? null;
    out.ok = Boolean(spec);
    if (!spec) out.error = `초안이 저장되지 않음: ${JSON.stringify(out.writeResult).slice(0, 300)}`;
  } catch (e) {
    out.error = String((e as Error)?.stack ?? e).slice(0, 2000);
  }
  out.calls = ctx.calls;
  out.cli = ctx.cli;
  out.writes = ctx.writes;
  out.rpcs = [...new Set(ctx.rpcs)];
  out.endedAt = new Date().toISOString();
  save();
  process.exit(0);

  /**
   * 카드 경평 초안(두 트랙): 구성안 만들기(카드 전용 자료·같은 보고서 추가자료 전부 — 화면 기본값) → 그 구성안 그대로 승인 → 집필(주요사업은 자동 고치기, 경영관리는 분량 보강).
   * 초안 행(card_report_drafts)은 저장소 — 형제 초안 읽기는 운영 DB 그대로. 산출은 judge-run 묶음 재료와 같은 모양(<태그>.html·.html.json·.html.meta.json)도 씀(ctx-cmp.ts merge --from run)
   */
  async function cardFlow() {
    const outlineA = await R("app/(app)/reports/cards/outline-actions.ts");
    const { data: card } = await db.from("cards").select("id, uid, eval_unit_id, team_id").eq("id", unit).single();
    const uid = String(card.uid);
    const { data: m } = await db.from("card_materials").select("id").eq("card_id", unit);
    const { data: report } = await db.from("reports").select("id").eq("eval_unit_id", card.eval_unit_id).eq("team_id", card.team_id).eq("year", YEAR).maybeSingle();
    const { data: rm } = report ? await db.from("report_materials").select("id").eq("report_id", report.id) : { data: [] };
    const sources = { card: (m ?? []).map((x: { id: unknown }) => String(x.id)), report: (rm ?? []).map((x: { id: unknown }) => String(x.id)) };
    ctxStore.own("card_report_drafts", unit, null);
    let t = Date.now();
    out.outlineStart = await outlineA.runReportOutline(uid, sources);
    out.outlineResult = (await drain()).map((j: { result?: unknown }) => j.result);
    out.outlineMs = Date.now() - t;
    if (process.env.CTX_CAPTURE === "1") {
      out.capture = ctx.captures.map((c: { params: { system: Array<{ text: string }>; messages: Array<{ content: Array<{ text?: string }> }> } }) => c.params.system.reduce((n, b) => n + b.text.length, 0) + c.params.messages[0].content.reduce((n, b) => n + (b.text ?? "").length, 0));
      out.ok = ctx.captures.length > 0;
      return;
    }
    let row = ctxStore.rows("card_report_drafts", unit)[0] ?? null;
    if (!row?.outline) throw new Error(`구성안이 저장되지 않음: ${JSON.stringify(out.outlineResult).slice(0, 300)}`);
    const firstCli = ctx.cli.length;
    t = Date.now();
    out.writeStart = await outlineA.approveReportOutline(uid);
    out.writeResult = (await drain()).map((j: { result?: unknown }) => j.result);
    out.writeMs = Date.now() - t;
    row = ctxStore.rows("card_report_drafts", unit)[0] ?? null;
    const [{ readSection }, { sectionMarkdown }, { sectionDocument }] = await Promise.all([R("lib/reports/section.ts"), R("lib/reports/section-md.ts"), R("lib/reports/section-html.ts")]);
    const spec = readSection(row?.spec);
    out.metrics = unitMetrics(row, { evals: [], assigned: null, est: null, items: [], cli: ctx.cli });
    out.warnings = row?.warnings ?? [];
    out.outlineWarnings = row?.outline_warnings ?? [];
    out.unknown = row?.unknown_numbers ?? [];
    out.model = row?.model ?? null;
    out.ok = Boolean(spec);
    if (!spec) {
      out.error = `초안이 저장되지 않음: ${JSON.stringify(out.writeResult).slice(0, 300)}`;
      return;
    }
    const base = join(dir, `${tag}.html`);
    writeFileSync(base, sectionDocument(spec, row.unknown_numbers ?? [], { year: YEAR, generatedAt: new Date().toISOString(), model: String(row.model ?? "") }));
    writeFileSync(`${base}.json`, JSON.stringify(spec, null, 1));
    const chars = (xs: Array<{ chars: number }>) => xs.reduce((n, c) => n + c.chars, 0);
    writeFileSync(`${base}.meta.json`, JSON.stringify({ warnings: out.warnings, unknownNumbers: out.unknown, outlineWarnings: out.outlineWarnings, model: row.model ?? null, request: { outline: { total: chars(ctx.cli.slice(0, firstCli)) }, draft: { total: ctx.cli[firstCli]?.chars ?? 0, calls: ctx.cli.length - firstCli } } }, null, 1));
    writeFileSync(join(dir, `${tag}.md`), sectionMarkdown(spec).md);
  }
}
