// 평가구분 자료 파일의 절 나누기(순수) — 요청 때만, 모델이 읽는 글(자료 블록)을 지표에 맞게 줄임. 저장 파일·숫자 근거·인용 대조 글은 원문 그대로(known.ts).
// ① 절 머리 찾기(구조만): 마크다운 머리(#), 내용 행이 하나뿐인 마크다운 표(한글·PDF의 제목 상자), 짧은 단독 줄의 번호 표지(Ⅰ. · 1. · 가. · (1) · ①)와
//    꺾쇠·대괄호 표지(<…>·[…] — 머리로만 대조, 절 끝은 정하지 않음). HTML 표 안·목차 줄(점선)·긴 줄·문장 끝 줄은 머리가 아님.
// ② 머리 이름 대조: 같은 평가구분 지표들의 지표 이름·평가내용 제목·사업명과 공백·기호·괄호 속 글·숫자를 빼고 견줌(가장 긴 공통 부분이 머리의 80% 이상이고 이름 조각의 60% 이상).
//    두 지표 이상에 맞는 이름 조각은 대조에 쓰지 않음(구별이 안 됨). 문서·지표 이름 목록을 코드에 두지 않음(구조·이름 대조만 — 하드코딩 금지 원칙).
// ③ 절 = 맞은 머리부터 다음 같은 모양 머리·그 머리의 윗 단계 모양 머리·다음 맞은 머리 전까지. 같은 이름 머리가 뒤에 다시 나오면 앞의 것(목차 줄)은 절을 열지 않음.
// ④ 판정(못 맞추면 지금 그대로 — 통째): 한 머리가 두 지표에 맞으면 통째(모호), 이 지표와 맞는 절이 없으면 통째, 있으면 다른 지표 절만 뺌(어느 지표와도 안 맞는 절은 그대로).
//    사업 방식 지표의 평가내용 번호 0 지표 파일은 이 지표 평가내용 절이 둘 이상이면 평가내용 몫(요청 때의 가상 번호)으로 나눔 — 나머지는 번호 0(지표 공통).

/** 대조 대상 지표 하나(같은 평가구분·같은 해 활성 지표 — 지표 설정 보기에서) */
export interface EvSibling {
  id: string;
  name: string;
  evals: ReadonlyArray<{ no: number; title: string }>;
  itemNotes?: Readonly<Record<string, { title?: string } | undefined>>;
}

/** 이름 조각 하나 — evalNo 0 = 지표 이름 */
interface Target {
  unitId: string;
  evalNo: number;
  key: string;
}

/** 절 머리 한 줄 */
export interface FileHead {
  line: number;
  text: string;
  /** 모양(md2·box:roman·num:digit-dot·bracket·angle 등) — 같은 모양이면 같은 단계로 봄 */
  sig: string;
  /** 절 끝을 정하는 머리인가(꺾쇠·대괄호 표지는 아님 — 표 제목·캡션이 많음) */
  structural: boolean;
  /** 표 상자 머리의 칸(대조 때 칸마다도 봄) */
  cells?: string[];
}

/** 이 지표 몫으로 맞은 절 */
export interface FileSection {
  head: FileHead;
  /** 시작 줄(머리 줄) · 끝 줄(포함 안 함) */
  start: number;
  end: number;
  unitId: string;
  /** 맞은 평가내용 번호(지표 이름으로 맞으면 [0], 같은 지표 평가내용 여럿에 맞으면 그 번호들) */
  evalNos: number[];
}

const NAME_MIN = 6;
const HEAD_COVER = 0.8;
const KEY_COVER = 0.6;
const HEAD_MAX = 80;
const LINE_MAX = 60;

/** 괄호 속 글을 뺌(안쪽부터, 짝이 맞는 것만) */
function stripBrackets(s: string): string {
  let prev = "";
  let cur = s;
  while (prev !== cur) {
    prev = cur;
    cur = cur.replace(/\([^()]*\)|\[[^[\]]*\]|【[^【】]*】|〈[^〈〉]*〉|《[^《》]*》|<[^<>]*>/g, " ");
  }
  return cur;
}

/** 대조 열쇠: 괄호 속 글·앞 한글 번호 표지(가.)를 빼고 한글 음절·로마자만(공백·기호·숫자·로마 숫자 없음) */
export function nameKey(s: string): string {
  const t = stripBrackets(s.normalize("NFC").trim().replace(/^[가-하][.)]\s*/, ""));
  return t.toLowerCase().replace(/[^가-힣a-z]/g, "");
}

/** 나눈 조각 열쇠의 최소 길이(전체 이름보다 김 — 「계량 성과지표」 같은 갈래 낱말이 따로 맞지 않게) */
const PART_MIN = 8;

/** 이름 → 조각 열쇠: 전체 + 줄표·쌍점으로 나눈 부분 + 그 부분을 숫자가 든 낱말(「1-A」 같은 번호)에서 다시 나눈 부분 */
function keysOf(s: string): string[] {
  const parts = s.split(/\s[—–-]\s|[—–]|:/).flatMap((p) => [p, ...p.split(/\s*\S*\d\S*\s*/)]);
  const keys = [nameKey(s), ...parts.map(nameKey).filter((k) => k.length >= PART_MIN)];
  return [...new Set(keys.filter((k) => k.length >= NAME_MIN))];
}

/** 대조 대상: 지표 이름(0)·평가내용 제목·사업명(그 번호). 두 지표 이상에 같은 열쇠가 있으면 뺌 */
export function evTargets(sibs: readonly EvSibling[]): Target[] {
  const raw: Target[] = [];
  for (const u of sibs) {
    for (const key of keysOf(u.name)) raw.push({ unitId: u.id, evalNo: 0, key });
    for (const e of u.evals) for (const key of keysOf(e.title)) raw.push({ unitId: u.id, evalNo: e.no, key });
    for (const [no, n] of Object.entries(u.itemNotes ?? {})) if (n?.title?.trim()) for (const key of keysOf(n.title)) raw.push({ unitId: u.id, evalNo: Number(no), key });
  }
  const owners = new Map<string, Set<string>>();
  for (const t of raw) owners.set(t.key, (owners.get(t.key) ?? new Set()).add(t.unitId));
  return raw.filter((t) => owners.get(t.key)!.size === 1);
}

/** 가장 긴 공통 부분 길이 */
function commonRun(a: string, b: string): number {
  let best = 0;
  let prev = new Uint16Array(b.length + 1);
  let cur = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : 0;
      if (cur[j] > best) best = cur[j];
    }
    [prev, cur] = [cur, prev];
    cur.fill(0);
  }
  return best;
}

const bigrams = (s: string) => {
  const out = new Set<string>();
  for (let i = 0; i + 1 < s.length; i++) out.add(s.slice(i, i + 2));
  return out;
};

/** 머리 글 하나가 열쇠에 맞는가 */
function keyMatches(head: string, key: string, keyGrams: Set<string>): boolean {
  if (head.length < NAME_MIN) return false;
  const need = Math.max(NAME_MIN, Math.ceil(head.length * HEAD_COVER), Math.ceil(key.length * KEY_COVER));
  let shared = 0;
  for (let i = 0; i + 1 < head.length; i++) if (keyGrams.has(head.slice(i, i + 2))) shared++;
  if (shared < need - 1) return false;
  return commonRun(head, key) >= need;
}

const SEP_ROW = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;
const cellsOf = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.replace(/<br\s*\/?>/gi, " ").trim());

/** 번호 표지 모양(없으면 null) */
function numberSig(s: string): string | null {
  if (/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+[.)]?\s*\S/.test(s)) return "num:roman";
  if (/^\d{1,2}\.\s+\S/.test(s)) return "num:digit-dot";
  if (/^\d{1,2}\)\s*\S/.test(s)) return "num:digit-paren";
  if (/^\(\d{1,2}\)\.?\s*\S/.test(s)) return "num:paren-digit";
  if (/^[가-하]\.\s*\S/.test(s)) return "num:hangul-dot";
  if (/^[가-하]\)\s*\S/.test(s)) return "num:hangul-paren";
  if (/^[①-⑳]\s*\S/.test(s)) return "num:circled";
  return null;
}

/** 표 상자 첫 칸의 표지 모양 */
function boxSig(first: string): string {
  if (/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.?$/.test(first)) return "box:roman";
  if (/^\d{1,2}\.?$/.test(first)) return "box:digit";
  if (/^[가-하]\.?$/.test(first)) return "box:hangul";
  return "box:text";
}

/** 목차 점선·문장 끝 줄은 머리가 아님 */
const notHeadLine = (s: string) => /[·.…]{4,}|…{2,}/.test(s) || /(다|음|함|임|요)[.]?$/.test(s);

/** 절 머리 찾기(구조만) */
export function fileHeads(text: string): FileHead[] {
  const lines = text.split("\n");
  const out: FileHead[] = [];
  let html = 0;
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const s = raw.trim();
    const inHtml = html > 0 || /^<table/i.test(s);
    html = Math.max(0, html + (raw.match(/<table/gi)?.length ?? 0) - (raw.match(/<\/table>/gi)?.length ?? 0));
    if (inHtml || !s) {
      i++;
      continue;
    }
    if (s.startsWith("|")) {
      // 마크다운 표 묶음: 내용 행이 하나뿐이면 제목 상자
      let j = i;
      const rows: Array<{ line: number; cells: string[] }> = [];
      while (j < lines.length && lines[j].trim().startsWith("|")) {
        const r = lines[j].trim();
        if (!SEP_ROW.test(r)) {
          const cells = cellsOf(r).filter(Boolean);
          if (cells.length) rows.push({ line: j, cells });
        }
        j++;
      }
      if (rows.length === 1) {
        const t = rows[0].cells.join(" ");
        if (t.length <= HEAD_MAX && !notHeadLine(t)) out.push({ line: rows[0].line, text: t, sig: boxSig(rows[0].cells[0]), structural: true, cells: rows[0].cells });
      }
      i = j;
      continue;
    }
    const md = /^(#{1,6})\s+(.+)$/.exec(s);
    if (md) {
      const t = md[2].trim();
      if (t.length <= HEAD_MAX && !/[·.…]{4,}/.test(t)) out.push({ line: i, text: t, sig: `md${md[1].length}`, structural: true });
    } else if (s.length <= LINE_MAX && !notHeadLine(s)) {
      const num = numberSig(s);
      if (num) out.push({ line: i, text: s, sig: num, structural: true });
      else if (/^\[[^\]]{1,30}\]\s*\S/.test(s)) out.push({ line: i, text: s, sig: "bracket", structural: false });
      else if (/^[<〈《【][^<>〈〉《》【】]{2,60}[>〉》】]$/.test(s)) out.push({ line: i, text: s, sig: "angle", structural: false });
    }
    i++;
  }
  return out;
}

/** 머리 하나가 맞는 (지표 → 평가내용 번호들). 칸 머리는 칸마다도 봄 */
function headTargets(h: FileHead, targets: readonly Target[], grams: Map<string, Set<string>>): Map<string, Set<number>> {
  const texts = [h.text, ...(h.cells && h.cells.length > 1 ? h.cells : [])].map(nameKey).filter((k) => k.length >= NAME_MIN);
  const out = new Map<string, Set<number>>();
  for (const t of targets) {
    if (texts.some((k) => keyMatches(k, t.key, grams.get(t.key)!))) out.set(t.unitId, (out.get(t.unitId) ?? new Set()).add(t.evalNo));
  }
  return out;
}

const mdLevel = (sig: string) => (/^md\d$/.test(sig) ? Number(sig.slice(2)) : null);

/** 파일 글의 맞은 절들. 한 머리가 두 지표 이상에 맞으면 ambiguous에 그 머리 */
export function fileSections(text: string, targets: readonly Target[]): { sections: FileSection[]; ambiguous: FileHead | null; lines: number } {
  const heads = fileHeads(text);
  const lines = text.split("\n").length;
  const grams = new Map(targets.map((t) => [t.key, bigrams(t.key)]));
  const hits = heads.map((h) => headTargets(h, targets, grams));
  // 목차: 같은 이름(열쇠)의 머리가 뒤에 다시 나오면 앞의 것은 절을 열지 않음(목차 줄이 본문 장 전체를 다른 지표 절로 삼키지 않게)
  const keys = heads.map((h) => nameKey(h.text));
  hits.forEach((m, i) => {
    if (m.size && keys[i].length >= NAME_MIN && keys.indexOf(keys[i], i + 1) > i) hits[i] = new Map();
  });
  const amb = hits.findIndex((m) => m.size > 1);
  if (amb >= 0) return { sections: [], ambiguous: heads[amb], lines };
  const matched = new Set(hits.flatMap((m, i) => (m.size ? [i] : [])));
  const sections: FileSection[] = [];
  for (const i of matched) {
    const h = heads[i];
    // 윗 단계: 앞 같은 모양 머리(있으면 그 앞)보다 앞에 있는 가장 가까운 다른 모양 구조 머리
    let prevSame = -1;
    for (let k = i - 1; k >= 0; k--) if (heads[k].sig === h.sig) { prevSame = k; break; }
    let parent: FileHead | null = null;
    for (let k = (prevSame >= 0 ? prevSame : i) - 1; k >= 0; k--) if (heads[k].structural && heads[k].sig !== h.sig) { parent = heads[k]; break; }
    const lv = mdLevel(h.sig);
    let end = lines;
    for (let k = i + 1; k < heads.length; k++) {
      const n = heads[k];
      const nl = mdLevel(n.sig);
      if (n.sig === h.sig || (parent && n.sig === parent.sig) || matched.has(k) || (lv !== null && nl !== null && nl <= lv)) {
        end = n.line;
        break;
      }
    }
    const [unitId, nos] = [...hits[i]][0];
    sections.push({ head: h, start: h.line, end, unitId, evalNos: [...nos].sort((a, b) => a - b) });
  }
  return { sections, ambiguous: null, lines };
}

/** 요청 때 파일 한 벌의 보기 — 모델이 읽는 글(평가내용 몫별) */
export interface EvFileView {
  /** 몫별 글(evalNo = 가상 평가내용 번호, 나누지 않으면 파일 번호 하나). 나눈 파일은 번호 0 몫이 맨 앞(빈 글이어도 둠) */
  parts: Array<{ evalNo: number; text: string }>;
  /** 평가내용 몫으로 나눴는가 */
  split: boolean;
  /** 뺀 다른 지표 절(지표 id · 글자 수 · 머리) */
  removed: Array<{ unitId: string; chars: number; head: string }>;
  /** 통째로 둔 까닭(줄인 게 없으면) — ambiguous: 한 머리가 두 지표에 맞음 · no-own: 다른 지표 절만 있음 · none: 맞은 절 없음 */
  whole?: "ambiguous" | "no-own" | "none";
  /** 맞은 이 지표 절 머리(매칭표) */
  own: Array<{ head: string; evalNos: number[] }>;
}

/**
 * 파일 한 벌을 이 지표 요청 몫으로. file.unitId null = 평가구분 공통 파일. split = 사업 방식 지표의 평가내용 번호 0 지표 파일이면 평가내용 몫으로 나눔(이 지표 평가내용 절이 둘 이상일 때)
 */
export function evFileView(file: { text: string; unitId: string | null; evalNo?: number }, unit: { id: string; itemMode: "criteria" | "project" }, targets: readonly Target[]): EvFileView {
  const no = file.evalNo ?? 0;
  const whole = (why: EvFileView["whole"], own: EvFileView["own"] = []): EvFileView => ({ parts: [{ evalNo: no, text: file.text }], split: false, removed: [], whole: why, own });
  const { sections, ambiguous } = fileSections(file.text, targets);
  if (ambiguous) return whole("ambiguous");
  const mine = sections.filter((s) => s.unitId === unit.id);
  const others = sections.filter((s) => s.unitId !== unit.id);
  const own = mine.map((s) => ({ head: s.head.text, evalNos: s.evalNos }));
  if (!mine.length) return whole(others.length ? "no-own" : "none");
  const lines = file.text.split("\n");
  const drop = new Set<number>();
  for (const s of others) for (let k = s.start; k < s.end; k++) drop.add(k);
  const removed = others.map((s) => ({ unitId: s.unitId, chars: lines.slice(s.start, s.end).join("\n").length, head: s.head.text }));
  const itemOf = (s: FileSection) => (s.evalNos.length === 1 && s.evalNos[0] >= 1 ? s.evalNos[0] : 0);
  const split = file.unitId === unit.id && no === 0 && unit.itemMode === "project" && new Set(mine.map(itemOf).filter((x) => x >= 1)).size >= 2;
  if (!split) return { parts: [{ evalNo: no, text: lines.filter((_, k) => !drop.has(k)).join("\n") }], split: false, removed, own };
  const lineItem = new Map<number, number>();
  for (const s of mine) for (let k = s.start; k < s.end; k++) lineItem.set(k, itemOf(s));
  const buckets = new Map<number, string[]>([[0, []]]);
  lines.forEach((l, k) => {
    if (drop.has(k)) return;
    const it = lineItem.get(k) ?? 0;
    buckets.set(it, [...(buckets.get(it) ?? []), l]);
  });
  const parts = [...buckets].sort((a, b) => a[0] - b[0]).map(([evalNo, ls]) => ({ evalNo, text: ls.join("\n") }));
  return { parts, split: true, removed, own };
}

/** 파일들의 보기(파일 id → 보기). 대조 대상 지표가 없으면 빈 지도(전부 통째 — 지금 그대로) */
export function evFileViews(files: ReadonlyArray<{ id: string; text: string; unitId: string | null; evalNo?: number }>, unit: { id: string; itemMode: "criteria" | "project" }, sibs: readonly EvSibling[]): Map<string, EvFileView> {
  if (!sibs.some((s) => s.id === unit.id)) return new Map();
  const targets = evTargets(sibs);
  return new Map(files.map((f) => [f.id, evFileView(f, unit, targets)]));
}

/** 보기 → 몫마다 가상 파일(같은 id, 글 = 몫 글, 평가내용 번호 = 몫 번호). 보기가 없는 파일은 그대로 — 「자료 필요」 판정·다른 사업의 숫자 묶음이 씀 */
export function evViewFiles<F extends { id: string; text: string; evalNo?: number }>(files: readonly F[], views: ReadonlyMap<string, EvFileView>): F[] {
  return files.flatMap((f) => {
    const v = views.get(f.id);
    if (!v) return [f];
    return v.parts.map((p) => ({ ...f, text: p.text, evalNo: p.evalNo }));
  });
}
