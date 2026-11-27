// ctx 실행기 DB 클라이언트: 서비스 키로 운영 DB를 읽기만 하고, 초안 표(card_report_drafts·eval_unit_drafts) 중 맡은 행은 프로세스 안 저장소(../ctx-store-core.ts)로.
//  - 그 밖의 표 쓰기는 던짐. 첨부 표(card_materials·report_materials·eval_materials)의 쓰기(읽은 글 채우기)는 쓰지 않고 지나감(그 글은 그 프로세스에서만 씀)
//  - rpc: eval_card_ledgers(서비스 키로 같은 행 — 권한 판정만 빠짐), mark_ai_request_phase(아무것도 안 함). 그 밖은 던짐
//  - rpc mg_biz_ref_texts(2026-11-27): 서비스 키로 같은 규칙(DB 함수는 auth.uid()로 권한을 봐서 서비스 키면 0행) — 붙임은 그 초안 spec.sources 중 그 카드 소속·읽은 글 있는 것.
//    CTX_BIZ_ALL_FILES=1이면 붙임 = 그 주요사업 카드 전용 자료 전부 + 그 보고서 추가자료 전부(「첨부를 넣어 다시 쓴 초안」 가정 — 측정 전용)
//  - CTX_STORE_FILE이 있으면 저장소가 바뀔 때마다 맡은 행 전부를 그 파일에 씀(지표 비교 실행 — data/evals/ctx/run/<팔>/<지표>-r<회차>.json)
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { appWriteHeaders } from "pdca-root:/lib/supabase/app-write.ts";
import { routeToStore, runOps, stampClock } from "../ctx-store-core.ts";
import { ctx } from "./state.mjs";

const STORE = { card_report_drafts: { keys: ["card_id", "year"], keyCol: "card_id" }, eval_unit_drafts: { keys: ["eval_unit_id", "year"], keyCol: "eval_unit_id" } };
const SILENT = new Set(["card_materials", "report_materials", "eval_materials"]);
/** 읽기만 하는 rpc(운영 DB에 그대로) — 쓰기 rpc는 위 두 개만 아무것도 안 하고 지나가고 나머지는 던짐 */
const READ_RPCS = new Set(["search_knowledge", "report_outline_context", "mg_biz_stale", "mg_biz_refs", "mg_biz_ref_texts", "eval_card_view"]);
const tables = Object.fromEntries(Object.entries(STORE).map(([t, s]) => [t, { keys: s.keys, rows: [], owned: new Set() }]));
const now = stampClock();

function persist() {
  const f = process.env.CTX_STORE_FILE;
  if (!f) return;
  writeFileSync(f, JSON.stringify(Object.fromEntries(Object.entries(tables).map(([t, x]) => [t, x.rows])), null, 1));
}

/** 실행기가 부름: 이 표의 이 열쇠 값을 저장소가 맡음(seed = 처음 행 — 운영 행을 읽어 넣거나 null이면 빈 채로) */
export const ctxStore = {
  own(table, key, seed = null) {
    const t = tables[table];
    t.owned.add(String(key));
    t.rows = t.rows.filter((r) => String(r[STORE[table].keyCol]) !== String(key));
    if (seed) t.rows.push({ ...seed });
    persist();
  },
  rows(table, key) {
    return tables[table].rows.filter((r) => String(r[STORE[table].keyCol]) === String(key));
  },
};

/** 질의 사슬을 기록했다가 await할 때 저장소 또는 운영 DB(같은 사슬 되풀이)로 */
function hybrid(t, realFrom) {
  const ops = [];
  const exec = () => {
    const s = STORE[t];
    if (routeToStore(ops, s.keyCol, tables[t].owned)) {
      const r = runOps(tables[t], ops, now);
      if (ops.some((o) => ["insert", "update", "upsert", "delete"].includes(o.m))) {
        ctx.writes.push(`${t}.${ops.find((o) => ["insert", "update", "upsert", "delete"].includes(o.m)).m}`);
        persist();
      }
      return Promise.resolve(r);
    }
    let q = realFrom(t);
    for (const o of ops) q = q[o.m](...o.a);
    return q;
  };
  const proxy = new Proxy({}, {
    get(_, prop) {
      if (prop === "then") return (res, rej) => exec().then(res, rej);
      if (prop === "catch") return (rej) => exec().catch(rej);
      if (prop === "finally") return (f) => exec().finally(f);
      return (...a) => {
        ops.push({ m: String(prop), a });
        return proxy;
      };
    },
  });
  return proxy;
}

async function ledgers(db, ids) {
  const { data: units, error: ue } = await db.from("eval_units").select("id").in("track", ["주요사업", "경영관리"]);
  if (ue) return { data: null, error: ue };
  let q = db.from("cards").select("id, uid, task_no, title, eval_unit_id, data, data_rev, updated_at, team_id").eq("status", "active").in("eval_unit_id", (units ?? []).map((u) => u.id));
  if (ids) q = q.in("id", ids);
  const { data, error } = await q;
  if (error) return { data: null, error };
  const { data: teams } = await db.from("teams").select("id, name");
  const tn = new Map((teams ?? []).map((x) => [x.id, x.name]));
  const lead = (s) => { const m = /^\d+/.exec(s ?? ""); return m ? Number(m[0]) : Infinity; };
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const rows = (data ?? []).map((c) => ({ id: c.id, uid: String(c.uid), task_no: c.task_no, title: c.title, team_name: tn.get(c.team_id) ?? null, eval_unit_id: c.eval_unit_id, data: c.data, data_rev: c.data_rev, updated_at: c.updated_at }));
  rows.sort((a, b) => cmp(String(a.data?.group ?? ""), String(b.data?.group ?? "")) || lead(a.task_no) - lead(b.task_no) || cmp(a.task_no, b.task_no) || cmp(a.id, b.id));
  return { data: rows, error: null };
}

/**
 * 측정 전용 「확정 매칭」 가정(2026-11-27 컨텍스트 한도 점검): CTX_FAKE_MATCHES = JSON 파일 {"<지표 id>": ["<cards.id>", …], "*": [...]}.
 * eval_unit_cards 읽기를 그 목록(status confirmed, eval_no 0 = 지표 전체)으로 바꿔 돌려줌 — 운영 DB에는 쓰지 않음. 쓰기 사슬은 던짐
 */
function fakeMatches(path) {
  const spec = JSON.parse(readFileSync(path, "utf8"));
  const ops = [];
  const exec = () => {
    if (ops.some((o) => ["insert", "update", "upsert", "delete"].includes(o.m))) return Promise.reject(new Error("ctx: 가정 매칭 표에 쓰기"));
    const unit = ops.find((o) => o.m === "eq" && o.a[0] === "eval_unit_id")?.a[1];
    const ids = (unit && spec[unit]) || spec["*"] || [];
    return Promise.resolve({ data: ids.map((id) => ({ card_id: id, eval_unit_id: unit ?? null, eval_no: 0, status: "confirmed", method: "human" })), error: null });
  };
  const proxy = new Proxy({}, {
    get(_, prop) {
      if (prop === "then") return (res, rej) => exec().then(res, rej);
      if (prop === "catch") return (rej) => exec().catch(rej);
      if (prop === "finally") return (f) => exec().finally(f);
      return (...a) => {
        ops.push({ m: String(prop), a });
        return proxy;
      };
    },
  });
  return proxy;
}

let client = null;
let rawFrom = null;
/** 실행기가 운영 행을 읽을 때(저장소를 거치지 않음 — 읽기만) */
export function ctxRealFrom(t) {
  ctxDb();
  return rawFrom(t);
}
/** 실행기 공용 클라이언트(서버 createClient·작업 클라이언트·사용자 조회가 모두 이것) */
export function ctxDb() {
  if (client) return client;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { global: { headers: appWriteHeaders() }, auth: { persistSession: false, autoRefreshToken: false } });
  const realFrom = db.from.bind(db);
  rawFrom = (t) => {
    const b = realFrom(t);
    for (const m of ["insert", "update", "upsert", "delete"]) b[m] = () => { throw new Error(`ctx: 읽기 전용(${t}.${m})`); };
    return b;
  };
  const rpc = db.rpc.bind(db);
  db.rpc = (fn, args) => {
    ctx.rpcs.push(fn);
    if (fn === "eval_card_ledgers") return ledgers(db, args?.p_ids ?? null);
    if (fn === "mg_biz_ref_texts") return bizRefTexts(args ?? {});
    if (fn === "mark_ai_request_phase" || fn === "eval_unit_draft_edit_add") return Promise.resolve({ data: null, error: null });
    if (READ_RPCS.has(fn)) return rpc(fn, args);
    throw new Error(`ctx: 예상 밖 rpc ${fn}(운영 DB 쓰기를 막으려고 멈춤)`);
  };
  db.from = (t) => {
    if (STORE[t]) return hybrid(t, realFrom);
    if (t === "eval_unit_cards" && process.env.CTX_FAKE_MATCHES) return fakeMatches(process.env.CTX_FAKE_MATCHES);
    const b = realFrom(t);
    for (const m of ["insert", "update", "upsert", "delete"]) {
      b[m] = () => {
        if (!SILENT.has(t)) throw new Error(`ctx: 허용 밖 쓰기 ${t}.${m}(운영 DB 쓰기를 막으려고 멈춤)`);
        ctx.skipped.push(`${t}.${m}`);
        const done = Promise.resolve({ data: null, error: null, count: null, status: 204, statusText: "skipped" });
        const p = new Proxy({}, { get: (_, prop) => (prop === "then" ? done.then.bind(done) : () => p) });
        return p;
      };
    }
    return b;
  };
  client = db;
  return db;
}

export async function assertNotPaused() {
  const { data } = await ctxDb().from("app_switches").select("is_on").eq("name", "ai_paused").maybeSingle();
  if (data?.is_on) throw new Error("관리자가 AI를 멈춤(ai_paused) — 실행 중단");
}

/** 가짜 AI 호출 기록(운영 ai_requests에 쓰지 않음) */
export async function fakeReq(feature, mode) {
  if (process.env.CTX_CAPTURE !== "1") await assertNotPaused();
  const c = { id: ++ctx.seq, feature, mode, at: Date.now() };
  ctx.calls.push(c);
  return { ok: true, id: c.id, finish: async (f) => { if (c.status) return; c.ms = Date.now() - c.at; Object.assign(c, { status: f.status, model: f.model, usage: f.usage, timings: f.timings, error: f.error }); } };
}

/** mg_biz_ref_texts 흉내(supabase/migrations/20261112100000_mg_biz_refs.sql — 권한 판정만 빠짐, 지문은 JSON 글 md5 대신 길이 표지) */
async function bizRefTexts({ p_card_id, p_year, p_biz_ids }) {
  const ids = Array.isArray(p_biz_ids) ? p_biz_ids : [];
  if (!p_card_id || !ids.length || ids.length > 30) return { data: [], error: null };
  const { data: me } = await rawFrom("cards").select("id, eval_unit_id, status").eq("id", p_card_id).maybeSingle();
  if (!me || me.status !== "active" || !String(me.eval_unit_id).startsWith("MG-")) return { data: [], error: null };
  const { data: bs } = await rawFrom("cards").select("id, eval_unit_id, team_id, status, task_no, title, data").in("id", ids);
  const all = process.env.CTX_BIZ_ALL_FILES === "1";
  const out = [];
  for (const b of bs ?? []) {
    if (b.status !== "active" || String(b.eval_unit_id).startsWith("MG-")) continue;
    const { data: d } = await rawFrom("card_report_drafts").select("spec, updated_at, unknown_numbers").eq("card_id", b.id).eq("year", p_year).maybeSingle();
    if (!d || !d.spec || typeof d.spec !== "object" || Array.isArray(d.spec)) continue;
    const { data: team } = b.team_id ? await rawFrom("teams").select("name").eq("id", b.team_id).maybeSingle() : { data: null };
    const { data: rep } = await rawFrom("reports").select("id").eq("eval_unit_id", b.eval_unit_id).eq("team_id", b.team_id).eq("year", p_year).maybeSingle();
    const { data: cms } = await rawFrom("card_materials").select("id, file_name, parsed_text, created_at").eq("card_id", b.id).order("created_at");
    const { data: rms } = rep ? await rawFrom("report_materials").select("id, file_name, parsed_text, created_at").eq("report_id", rep.id).order("created_at") : { data: [] };
    const src = Array.isArray(d.spec.sources) ? d.spec.sources.filter((s) => s && (s.kind === "card" || s.kind === "report")) : [];
    const pickOf = (kind, rows) => (all ? rows : src.filter((s) => s.kind === kind).map((s) => rows.find((r) => String(r.id) === String(s.id))).filter(Boolean));
    const files = [...pickOf("card", cms ?? []).map((m) => ({ kind: "card", m })), ...pickOf("report", rms ?? []).map((m) => ({ kind: "report", m }))]
      .filter((x) => x.m.parsed_text)
      .map((x) => ({ kind: x.kind, id: String(x.m.id), name: x.m.file_name, text: x.m.parsed_text }));
    out.push({ biz_card_id: b.id, group_name: b.data?.group ?? null, task_no: b.task_no, title: b.title, team_name: team?.name ?? null, data: b.data, spec: d.spec, stamp: `ctx-${JSON.stringify(d.spec).length}`, updated_at: d.updated_at, unknown_numbers: d.unknown_numbers ?? [], files });
  }
  return { data: out, error: null };
}
