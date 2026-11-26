// 측정·비교 실행기(ctx-*)의 프로세스 안 표 저장소 — 순수(입출력 없음), 2026-11-26 맥락 전달 방식 개선 XMEAS.
// 서버 액션을 그대로 돌리되 초안 표(card_report_drafts·eval_unit_drafts) 쓰기를 운영 DB가 아니라 이 저장소로 보냄(scripts/eval/ctx-stubs/db.mjs).
// supabase 질의 사슬(select·eq·update·insert·maybeSingle …)을 호출 목록(Op[])으로 받아 이 저장소에서 풀이함. 앱이 쓰는 모양만 받음:
//  - 거르기: eq·neq·is·in·not(열, "is", null)·gt·gte·lt·lte / 정렬 order(열, {ascending}) / limit / single·maybeSingle
//  - 쓰기: insert(행|행들)·update(고칠 칸)·upsert(행, {onConflict})·delete, 뒤에 select(열)가 오면 바뀐 행을 돌려줌
//  - 열 고르기: 「열」·「별칭:열」·「열->a->>b」(JSON 경로). 묶어 읽기(「표!inner(…)」)는 저장소에서 풀지 않음(그 칸은 빠짐)
// 어느 질의를 저장소로 보낼지는 routeToStore: 쓰기는 늘, 읽기는 열쇠 열을 eq로 「맡은 값」에 묶을 때만(다른 과제 초안 읽기는 운영 DB 그대로).

export type Row = Record<string, unknown>;
export interface Op {
  m: string;
  a: unknown[];
}
export interface StoreTable {
  /** 행을 가르는 열(card_id·year 등) */
  keys: string[];
  rows: Row[];
}
export interface StoreResult {
  data: unknown;
  error: { code?: string; message: string } | null;
  count: number | null;
  status: number;
  statusText: string;
}

const MUTATIONS = new Set(["insert", "update", "upsert", "delete"]);
const FILTERS = new Set(["eq", "neq", "is", "in", "not", "gt", "gte", "lt", "lte"]);

/** 맨 위 쉼표로 나눔(괄호 안 쉼표는 그대로) */
export function splitCols(sel: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of sel) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** 「a->b->>c」 경로 값(->>는 글로) */
function pathValue(row: Row, expr: string): unknown {
  const parts = expr.split(/(->>|->)/);
  let v: unknown = row[parts[0].trim()];
  for (let i = 1; i < parts.length; i += 2) {
    const key = parts[i + 1]?.trim() ?? "";
    v = v && typeof v === "object" ? (v as Row)[key] : undefined;
    if (parts[i] === "->>" && v !== undefined && v !== null) v = typeof v === "string" ? v : JSON.stringify(v);
  }
  return v ?? null;
}

/** 고른 열만(* 또는 빈 값이면 행 전부). 묶어 읽기 칸은 뺌 */
export function project(row: Row, sel: string | undefined): Row {
  if (!sel || sel.trim() === "*") return { ...row };
  const out: Row = {};
  for (const item of splitCols(sel)) {
    if (item.includes("(")) continue;
    const m = /^([\w]+)\s*:\s*(.+)$/.exec(item);
    const alias = m ? m[1] : item.split(/->>|->/).at(-1)!.trim();
    const expr = m ? m[2] : item;
    out[alias] = expr.includes("->") ? pathValue(row, expr) : (row[expr.trim()] ?? null);
  }
  return out;
}

const same = (a: unknown, b: unknown) => String(a) === String(b);

function passes(row: Row, op: Op): boolean {
  const [col, v, w] = op.a as [string, unknown, unknown];
  const x = row[col];
  switch (op.m) {
    case "eq":
      return x !== null && x !== undefined && same(x, v);
    case "neq":
      return !(x !== null && x !== undefined && same(x, v));
    case "is":
      return v === null ? x === null || x === undefined : x === v;
    case "in":
      return (v as unknown[]).some((y) => same(x, y));
    case "not":
      // not(열, "is", null)만
      return v === "is" && w === null ? x !== null && x !== undefined : true;
    case "gt":
      return String(x) > String(v);
    case "gte":
      return String(x) >= String(v);
    case "lt":
      return String(x) < String(v);
    case "lte":
      return String(x) <= String(v);
  }
  return true;
}

/** 이 질의를 저장소에서 풀까 — 쓰기는 늘, 읽기는 열쇠 열 eq가 맡은 값일 때만 */
export function routeToStore(ops: readonly Op[], keyCol: string, owned: ReadonlySet<string>): boolean {
  if (ops.some((o) => MUTATIONS.has(o.m))) return true;
  return ops.some((o) => o.m === "eq" && o.a[0] === keyCol && owned.has(String(o.a[1])));
}

const ok = (data: unknown, status = 200): StoreResult => ({ data, error: null, count: null, status, statusText: "OK" });
const fail = (code: string, message: string, status = 400): StoreResult => ({ data: null, error: { code, message }, count: null, status, statusText: "Error" });

/** 질의 사슬 하나를 저장소에서 풀이(t.rows를 고침). now = 저장 시각(늘 커지는 값 — updated_at) */
export function runOps(t: StoreTable, ops: readonly Op[], now: () => string): StoreResult {
  const filters = ops.filter((o) => FILTERS.has(o.m));
  const sel = [...ops].reverse().find((o) => o.m === "select");
  const selCols = sel ? (sel.a[0] as string | undefined) : undefined;
  const single = ops.find((o) => o.m === "single" || o.m === "maybeSingle")?.m;
  const mut = ops.find((o) => MUTATIONS.has(o.m));
  const match = (r: Row) => filters.every((f) => passes(r, f));
  const keyOf = (r: Row) => t.keys.map((k) => String(r[k])).join("\u0000");
  let touched: Row[] = [];
  if (mut?.m === "insert" || mut?.m === "upsert") {
    const input = (Array.isArray(mut.a[0]) ? mut.a[0] : [mut.a[0]]) as Row[];
    for (const r of input) {
      const hit = t.rows.find((x) => keyOf(x) === keyOf(r));
      if (hit && mut.m === "insert") return fail("23505", `duplicate key value violates unique constraint (${t.keys.join(",")})`, 409);
      const stamp = now();
      if (hit) {
        Object.assign(hit, r, { updated_at: stamp });
        touched.push(hit);
      } else {
        const row = { ...r, created_at: r.created_at ?? stamp, updated_at: stamp };
        t.rows.push(row);
        touched.push(row);
      }
    }
  } else if (mut?.m === "update") {
    const patch = mut.a[0] as Row;
    const stamp = now();
    touched = t.rows.filter(match);
    for (const r of touched) Object.assign(r, patch, { updated_at: stamp });
  } else if (mut?.m === "delete") {
    touched = t.rows.filter(match);
    t.rows = t.rows.filter((r) => !touched.includes(r));
  } else {
    touched = t.rows.filter(match);
    const order = ops.filter((o) => o.m === "order");
    for (const o of [...order].reverse()) {
      const [col, opt] = o.a as [string, { ascending?: boolean } | undefined];
      const dir = opt?.ascending === false ? -1 : 1;
      touched = [...touched].sort((a, b) => (String(a[col]) < String(b[col]) ? -dir : String(a[col]) > String(b[col]) ? dir : 0));
    }
    const limit = ops.find((o) => o.m === "limit");
    if (limit) touched = touched.slice(0, Number(limit.a[0]));
  }
  // 쓰기 뒤 select가 없으면 data 없음(PostgREST 기본 — return=minimal)
  if (mut && !sel) return ok(null, mut.m === "insert" ? 201 : 204);
  const rows = touched.map((r) => project(r, selCols));
  if (single) {
    if (rows.length > 1) return fail("PGRST116", "JSON object requested, multiple (or no) rows returned", 406);
    if (!rows.length) return single === "single" ? fail("PGRST116", "JSON object requested, multiple (or no) rows returned", 406) : ok(null);
    return ok(rows[0]);
  }
  return ok(rows, mut?.m === "insert" ? 201 : 200);
}

/** 늘 커지는 ISO 시각(같은 밀리초에 여러 번 저장해도 다른 값 — 버전 조건 저장의 updated_at) */
export function stampClock(start = Date.now()): () => string {
  let last = start;
  return () => {
    last = Math.max(last + 1, Date.now());
    return new Date(last).toISOString();
  };
}
