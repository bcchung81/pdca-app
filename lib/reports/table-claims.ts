// 표 칸 대조(결정론, 2026-12-11 — EB#1): 재료 글이 「’25 실적 46」·「’25 실적 → ’26 목표: 해외판로 46→51개사」처럼 시점·구분(실적/목표)을 말한 수치를
// 첨부 HTML 표의 같은 행 그 열 값과 견줌. 열 머리가 없는 표·행을 못 고른 수치·그 열이 비었거나 같은 값인 수치는 건드리지 않음(거짓 양성 막기). 입출력 없음.
import { parseChunkBlocks, type RichCell } from "../knowledge/rich-text.ts";
import { sourceKey } from "./section.ts";

export interface ColSpec {
  year: number;
  kind: "실적" | "목표";
}

const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;
const ARROW = /→|->|⇒/;
const toNum = (s: string) => Number(s.replace(/,/g, ""));
const colName = (c: ColSpec) => `’${String(c.year).padStart(2, "0")} ${c.kind}`;
const isNumCell = (s: string) => /^[-+]?\d[\d,]*(?:\.\d+)?\s*%?$/.test(s.trim());

/**
 * 머리 글(위 → 아래 칸 글들)의 시점(’25·‘25년·2025년)과 구분(실적 / 목표·계획). 아래 칸부터 읽어 시점이 처음 나온 칸에서 멈춤 —
 * 구분은 그 칸이나 그 아래 칸 것만(위의 묶음 머리 「성과목표」가 「’25년 / 실적」 열을 목표로 만들지 않게). 한 칸에 시점 둘·구분 둘이면 모름
 */
export function colSpecOf(...texts: string[]): ColSpec | null {
  let kind: ColSpec["kind"] | undefined;
  for (const t of [...texts].reverse()) {
    const done = /실적/.test(t);
    const plan = /목표|계획/.test(t);
    if (done && plan) return null;
    kind ??= done ? "실적" : plan ? "목표" : undefined;
    const years = new Set([...t.matchAll(/[’‘'`]\s?(\d{2})(?!\d)|20(\d{2})\s*년/g)].map((m) => Number(m[1] ?? m[2])));
    if (years.size > 1) return null;
    if (years.size === 1) return kind ? { year: [...years][0], kind } : null;
  }
  return null;
}

export interface TableRow {
  /** 행 이름 칸(첫 시점 열 왼쪽 칸들)의 sourceKey */
  key: string;
  /** 시점·구분 열 값(「시점:구분」 → 칸 글·수) */
  cols: Map<string, { text: string; value: number }>;
  /** 행의 숫자 칸 값 전부 */
  nums: number[];
  /** 그중 % 없는 칸 값 */
  plain: number[];
}

const specKey = (c: ColSpec) => `${c.year}:${c.kind}`;

/** 병합 칸을 펼친 격자(같은 칸이 걸친 자리마다 같은 객체) */
function grid(rows: RichCell[][]): RichCell[][] {
  const g: RichCell[][] = [];
  rows.forEach((row, r) => {
    g[r] ??= [];
    let c = 0;
    for (const cell of row) {
      while (g[r][c]) c++;
      for (let dr = 0; dr < cell.rowspan; dr++) for (let dc = 0; dc < cell.colspan; dc++) (g[r + dr] ??= [])[c + dc] = cell;
      c += cell.colspan;
    }
  });
  return g.slice(0, rows.length);
}

/** 글 속 HTML 표 → 열 머리에 시점·구분이 있는 자료 행들. 머리 행 = 숫자만 든 칸이 처음 나오는 행 앞까지 */
export function tableRows(text: string): TableRow[] {
  const out: TableRow[] = [];
  for (const b of parseChunkBlocks(text)) {
    if (b.kind !== "table") continue;
    const g = grid(b.rows);
    const heads = g.findIndex((row) => row.some((cell) => cell && isNumCell(cell.text)));
    if (heads <= 0) continue;
    const width = Math.max(...g.map((row) => row.length));
    const specs = Array.from({ length: width }, (_, c) => colSpecOf(...[...new Set(g.slice(0, heads).map((row) => row[c]).filter(Boolean))].map((x) => x.text)));
    const first = specs.findIndex(Boolean);
    if (first < 0) continue;
    for (const row of g.slice(heads)) {
      const cols = new Map<string, { text: string; value: number }>();
      specs.forEach((s, c) => {
        const t = row[c]?.text ?? "";
        const n = new RegExp(NUM).exec(t);
        if (s && n && !cols.has(specKey(s))) cols.set(specKey(s), { text: t.replace(/\s+/g, " ").trim(), value: toNum(n[0]) });
      });
      const cells = [...new Set(row)].filter((cell) => cell && isNumCell(cell.text));
      const nums = cells.map((cell) => toNum(cell.text.replace(/%/, "")));
      const plain = cells.filter((cell) => !cell.text.includes("%")).map((cell) => toNum(cell.text));
      out.push({ key: sourceKey([...new Set(row.slice(0, first))].filter(Boolean).map((x) => x.text).join(" ")), cols, nums, plain });
    }
  }
  return out;
}

export interface TableClaim {
  label: string;
  col: ColSpec;
  value: number;
  raw: string;
  /** 재료 글에서 값 바로 뒤에 %가 붙었나 */
  pct: boolean;
  /** 구분(실적·목표) 없이 시점만 붙은 값을 실적으로 본 것 — 판정은 더 좁게(tableMisreads) */
  implicit?: true;
}

/** 재료 글 → 시점·구분을 말한 수치. 「P1 → P2: 이름 X→Y, …」(앞 머리에 시점·구분 둘)와 「이름 ’25 실적 X」 두 모양만 */
const pctAt = (s: string, end: number) => /^\s*%/.test(s.slice(end));

export function tableClaims(text: string): TableClaim[] {
  const out: TableClaim[] = [];
  const t = text.replace(/\([^()]*\)/g, "");
  const head = /^(.*?)[:：]\s*(.*)$/.exec(t);
  const sides = head ? head[1].split(ARROW).map((s) => colSpecOf(s)) : [];
  if (head && sides.length === 2 && sides[0] && sides[1]) {
    for (const raw of head[2].split(/[,，;]\s+|\s\/\s/)) {
      const item = raw.trim();
      const m = new RegExp(`^(.*?)(${NUM})[^\\d→]*?(?:→|->|⇒)\\s*(${NUM})`).exec(item);
      if (!m) continue;
      out.push({ label: m[1], col: sides[0], value: toNum(m[2]), raw: m[2], pct: pctAt(item, m[1].length + m[2].length) }, { label: m[1], col: sides[1], value: toNum(m[3]), raw: m[3], pct: pctAt(item, m[0].length) });
    }
  }
  for (const m of t.matchAll(new RegExp(`((?:[’‘'\`]\\s?\\d{2}|20\\d{2}\\s*년)\\s*년?\\s*(?:실적|목표|계획))\\s*[은는:]?\\s*(${NUM})`, "g"))) {
    const col = colSpecOf(m[1]);
    if (col) out.push({ label: t.slice(0, m.index).split(/[,;:：→]/).pop() ?? "", col, value: toNum(m[2]), raw: m[2], pct: pctAt(t, m.index + m[0].length) });
  }
  // 구분 없는 시점 값(「이름 ’25 46개사 → ’26 목표 51개사」, 2026-12-11 메인 10): 같은 글에 더 늦은 시점이 있으면 그 앞 시점 값은 실적으로 봄.
  // shortcut: 평가 연도 대신 「같은 글의 가장 늦은 시점」을 씀(cleanMaterials가 연도를 모름) — 늦은 시점이 없는 「’25 46개사」 홀로는 안 봄, 연도를 넘기게 되면 바꿈
  const years = (s: string) => [...s.matchAll(/[’‘'`]\s?(\d{2})(?!\d)|20(\d{2})\s*년/g)].map((m) => Number(m[1] ?? m[2]));
  const latest = Math.max(0, ...years(t));
  for (const m of t.matchAll(new RegExp(`((?:[’‘'\`]\\s?\\d{2}(?!\\d)|20\\d{2}\\s*년))\\s*년?\\s*(${NUM})(?![\\d.,]|\\s*(?:월|일|분기|년|~))`, "g"))) {
    const year = years(m[1])[0];
    if (year < latest) out.push({ label: t.slice(0, m.index).split(/[,;:：→]/).pop() ?? "", col: { year, kind: "실적" }, value: toNum(m[2]), raw: m[2], pct: pctAt(t, m.index + m[0].length), implicit: true });
  }
  return out;
}

/**
 * 재료 글의 시점·구분 수치가 표의 같은 행 그 열 값과 다른 것 → 경고 글(「이름 ’25 실적 46」: 같은 행 ’25 실적 칸은 51).
 * 행 고르기: 이름 낱말(2자 이상)이 가장 많이 든 행들 — 이름 낱말의 절반 이상이 든 행만(「지원」 하나만 겹친 남의 행을 고르지 않음, 2026-12-11 SG-1 3차 「실증 지원 예산」). 그 행들 중 하나라도 그 열 값이 같으면 맞음, 그 열 값이 있고 같은 행 다른 숫자 칸에 이 값이 있을 때만 다름(열 오독)
 */
export function tableMisreads(text: string, rows: readonly TableRow[]): string[] {
  if (!rows.length) return [];
  const out: string[] = [];
  for (const c of tableClaims(text)) {
    const words = c.label.split(/[\s·,/]+/).map(sourceKey).filter((w) => w.length >= 2 && !/^(?:실적|목표|계획|\d+)$/.test(w));
    if (!words.length) continue;
    const score = rows.map((r) => words.filter((w) => r.key.includes(w)).length);
    const top = Math.max(...score);
    if (!top || top * 2 < words.length) continue;
    const best = rows.filter((_, i) => score[i] === top);
    const k = specKey(c.col);
    if (best.some((r) => r.cols.get(k)?.value === c.value)) continue;
    // 재료 값에 %가 없으면 같은 행 % 칸(달성률 등)과 겹쳐도 열 오독으로 보지 않음(FX P6)
    // 구분 없는 값은 같은 행에 그 시점 실적·목표 칸이 둘 다 있고 목표 칸 값과 같을 때만(실적 칸과 다름은 위에서 거름)
    const plan = `${c.col.year}:목표`;
    const hit = best.find((r) => r.cols.has(k) && (c.implicit ? r.cols.get(plan)?.value === c.value : (c.pct ? r.nums : r.plain).includes(c.value)));
    if (hit && c.implicit) out.push(`「${c.label.trim()} ’${c.col.year} ${c.raw}」(구분 없음 — 실적으로 봄): 같은 행 ${colName(c.col)} 칸은 ${hit.cols.get(k)!.text}, ${c.raw}은 ${colName({ ...c.col, kind: "목표" })} 칸 값`);
    else if (hit) out.push(`「${c.label.trim()} ${colName(c.col)} ${c.raw}」: 같은 행 ${colName(c.col)} 칸은 ${hit.cols.get(k)!.text}`);
  }
  return out;
}
