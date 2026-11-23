// 회신 엑셀(기관장평가·동반성장평가 자료 회신 양식) → 적재 JSON(순수). 계획 §4.6(P16).
// 입력: kordoc이 xlsx를 읽은 블록 흐름 — 시트마다 「## 시트 이름」 블록 + 파이프 표 1개(첫 줄 = 머리글). 파일 읽기는 scripts/evals/load.ts.
// 시트 이름·머리글은 요청서 표 머리와 글자 대조(REPLY_SHEETS — 양식 문구)하고, 다르면 어느 시트·어느 열인지 적고 던집니다.
// 「(예)」 줄은 건너뜁니다. 붙임1-가 「보고서 작성 대상」이 빈 줄·「아니오」 줄은 skippedUnits(적재하지 않음, P13).
// 값은 원문 글과 파생 값을 함께 두고, 파생을 못 하면 null + 경고, 뜻을 정할 수 없으면 오류로 남깁니다(추측하지 않음).

import type { SourceBlock } from "../knowledge/source.ts";
import { parsePipeTable } from "../knowledge/table.ts";
import { EVAL_KINDS, EVAL_YEAR, type EvalKind } from "./kinds.ts";
import { type EvalLoad, type EvalLoadKind, type EvalLoadUnit, LOAD_VERSION, type LoadIssue, criteriaOf, unitIdOf } from "./load.ts";
import { PAPER_MM, type PageFormat } from "./page-format.ts";

/** 시트 이름 → 머리글(요청서 표 머리, 2026-11-18 회신 양식). 「작성 안내」 시트는 읽지 않음 */
export const REPLY_SHEETS = {
  "붙임1-가": ["평가구분", "순번", "상위 묶음(영역·성과목표·단위지표)", "공식 지표 번호", "지표명(2026)", "전년 지표명(바뀐 경우)·신설", "계량 / 비계량 / 혼합", "보고서 작성 대상", "우선 작성"],
  "붙임1-나": ["평가구분", "순번", "할당 쪽수", "쪽수 근거(규정 / 내부 배정 / 전년 기준)", "지표 안 구분별 쪽(있으면)", "전년(2025) 보고서의 해당 쪽(PDF 뷰어 쪽 번호)", "전년 쪽수"],
  "붙임1-다": ["평가구분", "순번", "평가방법", "배점(혼합은 계 ○ + 비 ○)", "지표정의(편람·지침 문구)", "착안사항·등급 기준 위치(문서명·판·쪽)", "실적 소관 부서", "참고 과제(선택)"],
  "붙임2": ["평가구분", "순번(붙임1)", "평가내용 번호", "평가내용(편람·지침 문구 그대로)", "쪽 수(선택, 합 = 할당 쪽수)", "전년 보고서의 대주제 제목(있으면, ; 로 구분)", "비고"],
  "붙임3-가": ["항목", "기관장 평가", "동반성장평가", "적는 법"],
  "붙임3-나": ["평가구분", "장(표) 이름", "2025 보고서에 있었음(○/×)", "2026에도 씀(○/×/미정)", "단위(지표마다 / 해당 지표만(순번) / 보고서에 한 번)", "쪽수(지표당 또는 전체)", "지표별 할당 쪽수에 포함(○/×)"],
  "붙임4": ["평가구분", "순번(붙임1)", "실적 항목(계량·세부·보조지표)", "단위", "측정산식", "극성(높을수록 / 낮을수록)", "'24 실적(경영계약만)", "'25 실적", "'26 목표", "'26 실적", "실적 기준일", "잠정 / 확정", "출처 파일(붙임7 이름)"],
  "붙임5": ["평가구분", "대상(공통 / 순번)", "평가 관점(평가위원이 볼 점)", "강조할 내용", "꼭 넣을 내용", "피할 표현·주의할 점", "참고 사례(선택: 기관·연도·쪽)"],
  "붙임6": ["이름", "로그인 메일(기관 메일)", "본부", "소속 팀(조직도 정식 이름, 약칭 금지)", "TF 등 겸임 조직(있으면)", "맡을 평가구분(기관장 / 동반성장 / 둘 다)", "비고"],
  "붙임7": ["파일 이름", "평가구분", "대상(공통 / 순번)", "자료 종류(아래 ①~⑦)", "실적 근거(예 / 아니오)", "작성일·판", "실적 기준일", "원본 / 스캔", "외부 AI 입력(가 / 불가)", "민감도(일반 / 민감)", "비고(여러 지표에 쓰면 순번)"],
  "붙임8": ["평가구분", "순번(붙임1)", "지적 번호", "구분(점수·등급 / 평가위원 의견 / 지적)", "내용(원문 그대로)", "2026 조치 상태(완료 / 진행 / 계획)", "근거 파일(붙임7 이름)"],
  "붙임9": ["자료(성과관리팀 보유)", "보유 판", "확인할 내용", "지금도 맞음(○ / ×)", "×이면 바뀐 내용·새 파일 이름"],
} as const;
export type ReplySheet = keyof typeof REPLY_SHEETS;
/** 읽지 않는 시트(작성 안내) */
export const REPLY_IGNORED_SHEETS = ["작성 안내"] as const;

/** 줄의 평가구분 칸 글 → 평가구분 */
export const REPLY_KIND_LABEL: Record<string, EvalKind> = { 기관장: "기관장평가", 동반성장: "동반성장" };
/** 붙임3-가 세로 표의 평가구분 열 머리 */
export const REPLY_KIND_COLUMN: Record<EvalKind, string> = { 기관장평가: "기관장 평가", 동반성장: "동반성장평가" };
/** 붙임3-가 항목(왼쪽 열) → 적재 JSON 칸. 「회신 담당자」 줄은 개인 연락처라 읽지 않음 */
export const REPLY_KIND_ITEMS = {
  period: "실적 대상 기간",
  asOf: "실적 기준일(집계 마감)",
  due: "보고서 제출 기한 / 초안 필요 시점",
  owner: "평가 주관 기관",
  basisDocs: "적용 기준 문서와 판",
  held: "2026년도 평가 시행 여부",
  reportUnit: "보고서 단위·편철",
  pageSize: "판형",
  totalPagesLimit: "보고서 전체 쪽수 한도",
  unitPagesRule: "지표별 쪽수 규정",
  template: "작성 서식",
  typography: "본문 글자·줄 규정",
} as const;
const CONTACT_ITEM = "회신 담당자";
/** 붙임7 아래 「자료 종류 설명」 범례 — 여기서부터는 자료 줄이 아님 */
const MATERIAL_LEGEND = "자료 종류 설명";
const EXAMPLE = "(예)";

/** 시트·머리글이 양식과 다름 — 적재를 멈춤 */
export class ReplyFormatError extends Error {}

/** kordoc 파이프 칸 글 → 원문 글: 마크다운 탈출(\~ \_ \*) 풀기, <br> → 줄바꿈 */
export function cellText(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\\([\\`*_{}\[\]()#+\-.!|~<>])/g, "$1")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .trim();
}

/** 블록 흐름 → 시트 이름 → 표(머리 줄 + 자료 줄). 이름·머리글을 대조하고 다르면 던짐 */
export function readReplySheets(blocks: SourceBlock[]): Record<ReplySheet, string[][]> {
  const out: Partial<Record<ReplySheet, string[][]>> = {};
  let sheet: string | null = null;
  for (const b of blocks) {
    const text = b.text.trim();
    if (text.startsWith("#")) {
      sheet = text.replace(/^#+\s*/, "").trim();
      if (!(sheet in REPLY_SHEETS) && !(REPLY_IGNORED_SHEETS as readonly string[]).includes(sheet)) throw new ReplyFormatError(`양식에 없는 시트 「${sheet}」 — 회신 양식이 바뀌었는지 확인하세요`);
      continue;
    }
    if (sheet === null || !(sheet in REPLY_SHEETS)) continue;
    const name = sheet as ReplySheet;
    if (out[name]) throw new ReplyFormatError(`시트 「${name}」에 표가 둘 이상입니다`);
    if (text.startsWith("<table")) throw new ReplyFormatError(`시트 「${name}」 표에 병합 칸이 있습니다(kordoc이 HTML 표로 냄) — 양식 그대로인지 확인하세요`);
    const rows = parsePipeTable(text).rows.map((r) => r.map(cellText));
    const want = REPLY_SHEETS[name] as readonly string[];
    const head = rows[0] ?? [];
    for (let i = 0; i < Math.max(want.length, head.length); i++) {
      if (head[i] !== want[i]) throw new ReplyFormatError(`시트 「${name}」 ${i + 1}번째 열 머리글이 양식과 다릅니다: 「${head[i] ?? "(없음)"}」 ≠ 「${want[i] ?? "(없음)"}」`);
    }
    rows.slice(1).forEach((r, i) => {
      if (r.length !== want.length) throw new ReplyFormatError(`시트 「${name}」 ${i + 2}번째 줄 칸 수가 ${r.length}개입니다(${want.length}개여야 함)`);
    });
    out[name] = rows;
    sheet = null;
  }
  for (const name of Object.keys(REPLY_SHEETS) as ReplySheet[]) if (!out[name]) throw new ReplyFormatError(`시트 「${name}」를 찾지 못했습니다`);
  return out as Record<ReplySheet, string[][]>;
}

// ---------------------------------------------------------------------------
// 파생 값 읽기(못 읽으면 null)

/** 「6」·「6쪽」 → 6 */
export function readPages(raw: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*쪽?$/.exec(raw.trim());
  return m ? Number(m[1]) : null;
}
const blank = (s: string) => s === "" || /^[—–-]+$/.test(s);
const orNull = (s: string) => (blank(s) ? null : s);

/** 글 안의 완전한 날짜(YYYY.M.D. 또는 YYYY-MM-DD)들 */
function datesIn(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/(\d{4})\s*[.-]\s*(\d{1,2})\s*[.-]\s*(\d{1,2})(?!\d)/g)) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    out.push(`${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return out;
}
/** 날짜가 딱 하나면 그 날짜, 없거나 둘 이상이면 null(둘 이상이면 경고) */
function oneDate(raw: string, where: string, issues: LoadIssue[]) {
  const ds = [...new Set(datesIn(raw))];
  if (ds.length > 1) issues.push({ level: "warn", where, message: "날짜가 둘 이상이라 하나로 정하지 않음(원문만 둠)" });
  return { raw, date: ds.length === 1 ? ds[0] : null };
}

/** 배점 「계 1.5 + 비 10」 → 두 숫자. 「3점」처럼 하나면 지표 종류로 계·비를 정하고, 혼합이면 정하지 않음 */
export function readScore(raw: string, type: string): { quant: number | null; qual: number | null; ok: boolean } {
  const ms = [...raw.matchAll(/(계|비)\s*(\d+(?:\.\d+)?)/g)];
  if (ms.length) {
    const quant = ms.filter((m) => m[1] === "계");
    const qual = ms.filter((m) => m[1] === "비");
    if (quant.length > 1 || qual.length > 1) return { quant: null, qual: null, ok: false };
    return { quant: quant.length ? Number(quant[0][2]) : null, qual: qual.length ? Number(qual[0][2]) : null, ok: true };
  }
  const one = /^(\d+(?:\.\d+)?)\s*점?$/.exec(raw.trim());
  if (one && type === "계량") return { quant: Number(one[1]), qual: null, ok: true };
  if (one && type === "비계량") return { quant: null, qual: Number(one[1]), ok: true };
  return { quant: null, qual: null, ok: false };
}

/** 「③ 2 + ④ 2」 → [{③,2},{④,2}]. 「—」·빈칸 → null(구분 없음), 못 읽으면 undefined */
export function readParts(raw: string): Array<{ name: string; pages: number }> | null | undefined {
  if (blank(raw)) return null;
  const items = raw.split("+").map((s) => /^(.*\S)\s+(\d+(?:\.\d+)?)\s*쪽?$/.exec(s.trim()));
  if (items.some((m) => !m)) return undefined;
  return items.map((m) => ({ name: m![1], pages: Number(m![2]) }));
}

/** 「7~11」·「3~5, 41」처럼 쪽 범위만 적힌 글 → 범위들. 다른 글이 섞이면 null(원문만) */
export function readRanges(raw: string): Array<[number, number]> | null {
  if (!/^\s*\d+(\s*~\s*\d+)?(\s*,\s*\d+(\s*~\s*\d+)?)*\s*쪽?\s*$/.test(raw)) return null;
  return raw
    .replace(/쪽/g, "")
    .split(",")
    .map((s) => s.split("~").map((x) => Number(x.trim())))
    .map((p) => [p[0], p[1] ?? p[0]] as [number, number]);
}

const CIRCLED = "①②③④⑤⑥⑦";

// ---------------------------------------------------------------------------

export interface ReplyOptions {
  /** 이 평가구분만 읽음(없으면 둘 다) */
  kind?: EvalKind;
}

/**
 * 회신 블록 → 적재 JSON + 문제 목록. 시트·머리글이 다르면 ReplyFormatError를 던짐.
 * 오류(level error)가 있는 지표는 빼고 나머지를 돌려줌 — 부르는 쪽이 오류가 하나라도 있으면 멈춤.
 * itemMode·planSubject·판형 여백·글자는 회신에 칸이 없어 기본값(criteria·false·용지만) — 덮어쓰기 파일(mergeOverrides)로 채움
 */
export function replyToLoad(blocks: SourceBlock[], opts: ReplyOptions = {}): { json: EvalLoad; issues: LoadIssue[] } {
  const S = readReplySheets(blocks);
  const issues: LoadIssue[] = [];
  const err = (where: string, message: string) => issues.push({ level: "error", where, message });
  const warn = (where: string, message: string) => issues.push({ level: "warn", where, message });
  const kinds: EvalKind[] = opts.kind ? [opts.kind] : [...EVAL_KINDS];

  /** 자료 줄(머리 뺌) — 「(예)」·빈 줄을 거르고, 평가구분 칸이 있는 시트는 그 평가구분만 */
  const dataRows = (name: ReplySheet, kindCol: number | null = 0) => {
    const out: Array<{ row: string[]; kind: EvalKind | null; at: string }> = [];
    S[name].slice(1).forEach((row, i) => {
      const at = `${name} ${i + 2}번째 줄`;
      if (row.every((c) => c === "")) return;
      if (row[0].startsWith(EXAMPLE)) return;
      if (kindCol === null) return void out.push({ row, kind: null, at });
      const k = REPLY_KIND_LABEL[row[kindCol]];
      if (!k) return void err(at, `평가구분 「${row[kindCol]}」을 모릅니다(기관장·동반성장)`);
      if (kinds.includes(k)) out.push({ row, kind: k, at });
    });
    return out;
  };
  const noOf = (raw: string, at: string) => {
    if (!/^\d+$/.test(raw)) {
      err(at, `순번이 숫자가 아닙니다: 「${raw}」`);
      return null;
    }
    return Number(raw);
  };

  // 붙임1-가 — 지표 목록과 작성 대상
  type Head = { kind: EvalKind; no: number; id: string; row: string[]; at: string };
  const heads: Head[] = [];
  const skipped: EvalLoad["skippedUnits"] = [];
  const seen = new Set<string>();
  for (const { row, kind, at } of dataRows("붙임1-가")) {
    const no = noOf(row[1], at);
    if (no === null) continue;
    const id = unitIdOf(kind!, no);
    if (seen.has(id)) {
      err(at, `${kind} 순번 ${no}이 두 번 나옵니다`);
      continue;
    }
    seen.add(id);
    const write = row[7];
    if (write === "" || write.startsWith("아니오")) {
      skipped.push({ id, kind: kind!, no, name: row[4], reason: write === "" ? "보고서 작성 대상 칸이 빔(미회신)" : "보고서 작성 대상 아님(아니오)" });
      continue;
    }
    if (!write.startsWith("예")) {
      err(at, `보고서 작성 대상 「${write}」을 모릅니다(예·아니오)`);
      continue;
    }
    heads.push({ kind: kind!, no, id, row, at });
  }
  const skippedIds = new Set(skipped.map((s) => s.id));
  /** 다른 시트 줄의 (평가구분, 순번) → 작성 대상 지표. 건너뛴 지표면 null(조용히), 1-가에 없으면 오류 */
  const headOf = (kind: EvalKind, raw: string, at: string): Head | null => {
    const no = noOf(raw, at);
    if (no === null) return null;
    const id = unitIdOf(kind, no);
    if (skippedIds.has(id)) return null;
    const h = heads.find((x) => x.id === id);
    if (!h && !seen.has(id)) err(at, `${kind} 순번 ${no}이 붙임1-가에 없습니다`);
    return h ?? null;
  };
  const oneRow = (name: ReplySheet, h: Head) => {
    const rows = dataRows(name).filter((r) => r.kind === h.kind && r.row[1] === String(h.no));
    if (rows.length > 1) err(h.id, `${name}에 ${h.id} 줄이 ${rows.length}개입니다`);
    if (!rows.length) err(h.id, `${name}에 ${h.id} 줄이 없습니다`);
    return rows.length === 1 ? rows[0].row : null;
  };
  for (const name of ["붙임1-나", "붙임1-다", "붙임2", "붙임4", "붙임8"] as const) {
    for (const { row, kind, at } of dataRows(name)) if (row[1] !== "공통" || name !== "붙임8") headOf(kind!, row[1], at);
  }

  // 붙임3-가(세로 표) · 3-나 · 5 — 평가구분 칸
  const items = new Map(S["붙임3-가"].slice(1).map((r) => [r[0], r]));
  for (const label of [...Object.values(REPLY_KIND_ITEMS), CONTACT_ITEM]) if (!items.has(label)) throw new ReplyFormatError(`시트 「붙임3-가」에 항목 「${label}」 줄이 없습니다`);
  const guides = dataRows("붙임5");
  const guideText = (row: string[]) => {
    const parts = REPLY_SHEETS["붙임5"].slice(2).map((h, i) => [h.replace(/\(.*$/, "").trim(), row[i + 2]] as const).filter(([, v]) => v !== "");
    return parts.length ? parts.map(([h, v]) => `${h}: ${v}`).join("\n") : null;
  };
  const guideFor = (kind: EvalKind, target: string) => {
    const rows = guides.filter((g) => g.kind === kind && g.row[1] === target);
    if (rows.length > 1) err(`붙임5 ${kind} ${target}`, "같은 대상 줄이 둘 이상입니다");
    return rows.length ? guideText(rows[0].row) : null;
  };
  for (const g of guides) if (g.row[1] !== "공통") headOf(g.kind!, g.row[1], g.at);

  const kindEntries: EvalLoadKind[] = kinds.map((kind) => {
    const col = (REPLY_SHEETS["붙임3-가"] as readonly string[]).indexOf(REPLY_KIND_COLUMN[kind]);
    const v = (label: string) => items.get(label)![col];
    const I = REPLY_KIND_ITEMS;
    const where = `붙임3-가 ${kind}`;
    const periodRaw = v(I.period);
    const [pFrom, pTo] = periodRaw.split("~");
    const dueRaw = v(I.due);
    const cut = dueRaw.indexOf(" / ");
    const [dueA, dueB] = cut >= 0 ? [dueRaw.slice(0, cut), dueRaw.slice(cut + 3)] : [dueRaw, ""];
    const sizeRaw = v(I.pageSize);
    let pageFormat: PageFormat = {};
    if (sizeRaw.startsWith("A4")) pageFormat = { paper: { name: "A4", ...PAPER_MM.A4 } };
    else if (sizeRaw) warn(where, "판형을 읽지 못해 원문만 둠(덮어쓰기 파일의 pageFormat으로 채움)");
    const limitM = /^(\d+)\s*쪽/.exec(v(I.totalPagesLimit));
    const extraChapters = dataRows("붙임3-나")
      .filter((r) => r.kind === kind)
      .map(({ row }) => ({
        name: row[1],
        in2025: row[2] === "○" ? true : row[2] === "×" ? false : null,
        in2026: row[3],
        scope: row[4],
        pages: { raw: row[5], value: (/^(\d+(?:\.\d+)?)/.exec(row[5]) ?? [])[1] !== undefined ? Number(/^(\d+(?:\.\d+)?)/.exec(row[5])![1]) : null },
        counted: row[6] === "○" ? true : row[6] === "×" ? false : null,
      }));
    return {
      kind,
      period: { raw: periodRaw, from: pTo !== undefined ? (datesIn(pFrom)[0] ?? null) : null, to: pTo !== undefined ? (datesIn(pTo)[0] ?? null) : null },
      asOf: oneDate(v(I.asOf), `${where} 실적 기준일`, issues),
      submitDue: oneDate(dueA.trim(), `${where} 제출 기한`, issues),
      draftDue: oneDate(dueB.trim(), `${where} 초안 필요 시점`, issues),
      owner: v(I.owner),
      basisDocs: v(I.basisDocs),
      held: v(I.held),
      reportUnit: v(I.reportUnit),
      pageSize: sizeRaw,
      pageFormat,
      totalPagesLimit: { raw: v(I.totalPagesLimit), value: limitM ? Number(limitM[1]) : null },
      unitPagesRule: v(I.unitPagesRule),
      template: v(I.template),
      typography: v(I.typography),
      extraChapters,
      guide: guideFor(kind, "공통"),
    };
  });

  // 지표 — 붙임1-나·1-다·2를 모음
  const units: EvalLoadUnit[] = [];
  for (const h of heads) {
    const before = issues.filter((x) => x.level === "error").length;
    const b = oneRow("붙임1-나", h);
    const c = oneRow("붙임1-다", h);
    const evalRows = dataRows("붙임2").filter((r) => r.kind === h.kind && r.row[1] === String(h.no));
    if (!evalRows.length) err(h.id, "붙임2에 평가내용 줄이 없습니다");
    const [, , group, officialNo, name, prevRaw, type, , pri] = h.row;
    if (!name) err(h.id, "지표명이 비었습니다");
    if (!["계량", "비계량", "혼합"].includes(type)) err(h.id, `계량 / 비계량 / 혼합 칸 「${type}」을 모릅니다`);
    if (pri !== "" && pri !== "○") err(h.id, `우선 작성 칸 「${pri}」을 모릅니다(○ 또는 빈칸)`);
    if (!b || !c || !evalRows.length) continue;

    const pagesAssigned = readPages(b[2]);
    if (pagesAssigned === null || pagesAssigned <= 0) err(h.id, `할당 쪽수 「${b[2]}」을 읽지 못했습니다`);
    if (!["규정", "내부 배정", "전년 기준"].includes(b[3])) err(h.id, `쪽수 근거 「${b[3]}」을 모릅니다`);
    const parts = readParts(b[4]);
    if (parts === undefined) warn(h.id, "지표 안 구분별 쪽을 읽지 못해 원문만 둠");
    const priorPages = blank(b[6]) ? null : readPages(b[6]);
    if (!blank(b[6]) && priorPages === null) warn(h.id, `전년 쪽수 「${b[6]}」을 읽지 못해 원문만 둠`);

    const score = readScore(c[3], type);
    if (!score.ok) warn(h.id, `배점 「${c[3]}」에서 계·비 숫자를 정하지 못해 원문만 둠`);
    const cards = c[7].split(/[\s,;·]+/).filter(Boolean);
    for (const card of cards) if (!/^(주요사업|경영관리)\d+\/\d+-[0-9A-Za-z가-힣]+$/.test(card)) err(h.id, `참고 과제 「${card}」가 과제번호 꼴(경영관리7/7-1)이 아닙니다`);

    // 평가내용 + 착안사항(◇ 줄): 평가내용이 하나면 ◇ 전부, ◇ 수 = 평가내용 수면 차례로 하나씩, 그 밖은 비움(나눌 근거 없음).
    // ◇ 한 줄 + 평가내용 여럿은 덮어쓰기에서 사업 방식(itemMode project)이면 덮어쓰기를 합친 뒤 평가내용마다 넣음(load.ts spreadProjectPoints)
    const definition = c[4];
    const crit = criteriaOf(definition);
    const evals = evalRows.map(({ row, at }) => {
      const no = /^\d+$/.test(row[2]) ? Number(row[2]) : (err(at, `평가내용 번호 「${row[2]}」가 숫자가 아닙니다`), 0);
      const pages = blank(row[4]) ? null : readPages(row[4]);
      if (!blank(row[4]) && pages === null) warn(at, `평가내용 쪽 「${row[4]}」을 읽지 못해 원문만 둠`);
      if (!row[3]) err(at, "평가내용 글이 비었습니다");
      return { no, title: row[3], pages, pagesRaw: row[4], themes: row[5].split(/[;；]/).map((s) => s.trim()).filter(Boolean), note: row[6], points: [] as string[] };
    }).sort((x, y) => x.no - y.no);
    if (evals.length === 1) evals[0].points = crit;
    else if (crit.length === evals.length) evals.forEach((e, i) => (e.points = [crit[i]]));
    else if (crit.length) warn(h.id, `지표정의의 평가기준(◇ ${crit.length}줄)을 평가내용 ${evals.length}개에 나눌 근거가 없어 착안사항을 비워 둠${crit.length === 1 ? "(덮어쓰기에서 사업 방식이면 평가내용마다 넣음)" : ""}`);

    // 본문 쪽(P12): 할당 쪽 − 「할당에 포함(○)」이고 2026에도 쓰는(○) 본문 밖 장 중 이 지표에 붙는 것
    const kindEntry = kindEntries.find((k) => k.kind === h.kind)!;
    let pages = pagesAssigned ?? 0;
    for (const ch of kindEntry.extraChapters) {
      if (ch.counted !== true) continue;
      const only = /^해당 지표만\(([^)]*)\)/.exec(ch.scope);
      const applies = ch.scope === "지표마다" || (only !== null && only[1].split(/[·,\s]+/).includes(String(h.no)));
      if (!applies) {
        if (ch.scope !== "지표마다" && !only) warn(`붙임3-나 ${h.kind}`, `「${ch.name}」은 할당에 포함(○)인데 단위가 「${ch.scope}」라 어느 지표에서 뺄지 정하지 않음`);
        continue;
      }
      if (ch.in2026 !== "○") {
        warn(h.id, `「${ch.name}」(할당 포함)의 2026 사용이 「${ch.in2026}」이라 본문 쪽에서 빼지 않음`);
        continue;
      }
      if (ch.pages.value === null) {
        err(h.id, `「${ch.name}」(할당 포함) 쪽수 「${ch.pages.raw}」을 읽지 못했습니다`);
        continue;
      }
      pages -= ch.pages.value;
    }
    if (pagesAssigned !== null && pages <= 0) err(h.id, `본문 쪽이 ${pages}쪽입니다(할당 ${pagesAssigned}쪽에서 본문 밖 장을 뺀 값)`);

    if (issues.filter((x) => x.level === "error").length > before) continue;
    units.push({
      id: h.id,
      kind: h.kind,
      no: h.no,
      group,
      officialNo: orNull(officialNo),
      name,
      prev: { raw: prevRaw, isNew: prevRaw === "신설" },
      name2025: prevRaw === "" || /^[—–-]/.test(prevRaw) || prevRaw.startsWith("신설") ? null : prevRaw,
      type: type as EvalLoadUnit["type"],
      priority: pri === "○",
      pagesAssigned: pagesAssigned!,
      pagesBasis: b[3] as EvalLoadUnit["pagesBasis"],
      pages: Math.round(pages * 1000) / 1000,
      parts: { raw: b[4], items: parts ?? null },
      prior: { raw: b[5], ranges: readRanges(b[5]), pages: priorPages },
      method: c[2],
      score: { raw: c[3], quant: score.quant, qual: score.qual },
      definition,
      criteriaAt: c[5],
      owners: c[6],
      cards: [...new Set(cards)],
      evals,
      guide: guideFor(h.kind, String(h.no)),
      sort: h.no,
      itemMode: "criteria",
      planSubject: false,
    });
  }

  // 붙임8 → findings(지표 줄 + 「공통」 줄)
  const findings: EvalLoad["findings"] = [];
  for (const { row, kind, at } of dataRows("붙임8")) {
    let unit: string | null = null;
    if (row[1] !== "공통") {
      const no = noOf(row[1], at);
      if (no === null) continue;
      unit = unitIdOf(kind!, no);
      if (skippedIds.has(unit)) {
        warn(at, `작성 대상이 아닌 ${unit}의 평가의견 — 적재하지 않음`);
        continue;
      }
      if (!units.some((u) => u.id === unit)) continue; // 1-가에 없는 순번은 위에서 오류
    }
    const no = blank(row[2]) ? null : /^\d+$/.test(row[2]) ? Number(row[2]) : (err(at, `지적 번호 「${row[2]}」가 숫자가 아닙니다`), null);
    if (!row[4]) warn(at, "내용 칸이 빈 줄 — 적재하지 않음");
    else findings.push({ kind: kind!, unit, no, type: row[3], text: row[4], state: orNull(row[5]), evidenceFile: orNull(row[6]) });
  }

  // 붙임4 → actuals(작성 대상이 아닌 지표 줄도 둠 — 내보내기는 작성 대상만)
  const actuals: EvalLoad["actuals"] = [];
  for (const { row, kind, at } of dataRows("붙임4")) {
    const no = noOf(row[1], at);
    if (no === null || !seen.has(unitIdOf(kind!, no))) continue;
    if (!row[2]) {
      warn(at, "실적 항목이 빈 줄 — 건너뜀");
      continue;
    }
    actuals.push({
      kind: kind!,
      unit: unitIdOf(kind!, no),
      item: row[2],
      unitOf: orNull(row[3]),
      formula: orNull(row[4]),
      polarity: orNull(row[5]),
      y24: orNull(row[6]),
      y25: orNull(row[7]),
      target26: orNull(row[8]),
      actual26: orNull(row[9]),
      asOf: oneDate(row[10], `${at} 실적 기준일`, issues),
      status: orNull(row[11]),
      sourceFile: orNull(row[12]),
    });
  }

  // 붙임7 → materials(대조용 — 범례 줄 앞까지). 평가구분 칸이 다른 시트와 같은 이름을 씀
  const materials: EvalLoad["materials"] = [];
  const legendAt = S["붙임7"].findIndex((r) => r[0] === MATERIAL_LEGEND);
  S["붙임7"].slice(1, legendAt < 0 ? undefined : legendAt).forEach((row, i) => {
    const at = `붙임7 ${i + 2}번째 줄`;
    if (row.every((c) => c === "") || row[0].startsWith(EXAMPLE)) return;
    const kind = REPLY_KIND_LABEL[row[1]] ?? null;
    if (!kind) warn(at, `평가구분 「${row[1]}」을 모름 — 대조표에 평가구분 없이 둠`);
    if (kind && !kinds.includes(kind)) return;
    const unitNo = /^\d+$/.test(row[2]) ? Number(row[2]) : null;
    if (row[2] !== "공통" && unitNo === null) warn(at, `대상 「${row[2]}」을 지표 하나로 정하지 못함(대조표에 원문만)`);
    const type = CIRCLED.indexOf(row[3]) + 1 || null;
    if (!type) warn(at, `자료 종류 「${row[3]}」을 모름`);
    materials.push({
      file: row[0],
      kind,
      kindRaw: row[1],
      unit: kind && unitNo !== null ? unitIdOf(kind, unitNo) : null,
      unitRaw: row[2],
      type,
      evidence: row[4] === "예" ? true : row[4] === "아니오" ? false : null,
      edition: row[5],
      asOf: oneDate(row[6], `${at} 실적 기준일`, issues),
      source: row[7],
      ai: row[8],
      sensitive: row[9] === "민감" ? true : row[9] === "일반" ? false : null,
      note: row[10],
    });
  });

  // 붙임6 → managers(대조용 — DB에 넣지 않음)
  const managers: EvalLoad["managers"] = [];
  for (const { row, at } of dataRows("붙임6", null)) {
    const want = row[5] === "둘 다" ? [...EVAL_KINDS] : REPLY_KIND_LABEL[row[5]] ? [REPLY_KIND_LABEL[row[5]]] : null;
    if (!want) {
      err(at, `맡을 평가구분 「${row[5]}」을 모릅니다(기관장·동반성장·둘 다)`);
      continue;
    }
    if (!want.some((k) => kinds.includes(k))) continue;
    managers.push({ name: row[0], email: row[1], hq: row[2], team: row[3], tf: row[4], kinds: want, note: row[6] });
  }

  // 같은 줄을 여러 번 훑으며 같은 문제가 겹쳐 쌓이므로 한 번씩만
  const uniq = [...new Map(issues.map((x) => [`${x.level}|${x.where}|${x.message}`, x])).values()];
  return {
    json: { version: LOAD_VERSION, year: EVAL_YEAR, kinds: kindEntries, units, skippedUnits: skipped, findings, actuals, materials, managers },
    issues: uniq,
  };
}
