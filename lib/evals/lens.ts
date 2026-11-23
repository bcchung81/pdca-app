// 평가구분 지표의 「평가 기준·평가위원 관점」(순수) — 지표 설정의 지표정의·평가내용·배점·평가기준과 전년('25) 평가의견 줄을 경영관리 경로의 LensRef 모양으로(계획 §4.5·§4.7④).
// 요청 글 자리(lens.*)와 인용 대조(quoteOnly)는 경영관리 경로 그대로. 공통 지식 조각을 읽지 않음(D8). 평가의견 속 수치는 숫자 근거가 아님(lib/evals/known.ts).
// '25와 '26의 세부지표 번호가 달라도(통합·번호 이동) 옮겨 읽지 않음 — 의견은 지표(순번) 단위, 머리말은 「'25 평가의견」뿐.

import { LENS_GROUPS, type LensGroup, type LensRef } from "../reports/lens.ts";
import type { UnitSettingsView } from "./settings.ts";

/** 묶음마다 조각 수·글자 상한(평가구분 값 — 경영관리 LENS_LIMITS는 그대로). 넘치는 조각은 순서대로 뺌(자르지 않음 — evalLensDropped로 셈) */
export const EV_LENS_LIMITS: Record<LensGroup, { items: number; chars: number }> = {
  criteria: { items: 12, chars: 12_000 },
  critiques: { items: 30, chars: 24_000 },
  survey: { items: 0, chars: 0 },
  peers: { items: 0, chars: 0 },
};
/** 평가의견 한 줄이 이보다 길면 문단에서 나눔(문단 하나가 더 길어도 자르지 않음) */
export const EV_LENS_PER_CHUNK = 2_500;

/** 평가의견 한 줄(eval_unit_settings.findings · eval_kind_settings.meta.findings — lib/evals/load.ts FindingSchema에서 kind·unit을 뺀 것) */
export interface EvFinding {
  no: number | null;
  /** 구분(점수·등급 / 평가위원 의견 / 지적) */
  type: string;
  text: string;
  /** 2026 조치 상태(완료·진행·계획) */
  state: string | null;
}

/** jsonb 평가의견 배열 읽기(모르는 모양은 건너뜀) */
export function readFindings(json: unknown): EvFinding[] {
  return (Array.isArray(json) ? json : []).flatMap((f): EvFinding[] => {
    if (!f || typeof f !== "object") return [];
    const o = f as Record<string, unknown>;
    const text = typeof o.text === "string" ? o.text.trim() : "";
    if (!text) return [];
    return [{ no: typeof o.no === "number" ? o.no : null, type: typeof o.type === "string" ? o.type.trim() : "", text, state: typeof o.state === "string" && o.state.trim() ? o.state.trim() : null }];
  });
}

/** 점수·등급 줄(조각이 아니라 머리말에 붙임) */
const isScore = (f: EvFinding) => /점수|등급/.test(f.type);

/** 긴 글을 문단에서 나눔: 빈 줄 문단(없으면 줄) 단위로 모아 max 안팎 — 문단 하나가 max보다 길면 그 문단만 한 조각(자르지 않음) */
export function splitParagraphs(text: string, max = EV_LENS_PER_CHUNK): string[] {
  if (text.length <= max) return [text];
  const blocks = text.includes("\n\n") ? text.split(/\n\s*\n/) : text.split("\n");
  const sep = text.includes("\n\n") ? "\n\n" : "\n";
  const out: string[] = [];
  let cur = "";
  for (const b of blocks.map((x) => x.trim()).filter(Boolean)) {
    if (cur && cur.length + sep.length + b.length > max) {
      out.push(cur);
      cur = b;
    } else cur = cur ? `${cur}${sep}${b}` : b;
  }
  if (cur) out.push(cur);
  return out;
}

/** 평가 관점에 쓰는 지표 설정 */
export type EvLensUnit = Pick<UnitSettingsView, "id" | "name" | "definition" | "method" | "scoreRaw" | "evals"> & {
  /** eval_unit_settings.findings(jsonb) */
  findings: unknown;
};

/** 평가 관점에 쓰는 평가구분 설정 — eval_kind_settings.meta.findings(평가구분 공통 평가의견) */
export interface EvLensKind {
  findings: unknown;
}

function critiqueRefs(unitId: string, scope: string, where: string, findings: EvFinding[]): LensRef[] {
  const scores = findings.filter(isScore).map((f) => f.text.replace(/\s+/g, " "));
  const head = [`'25 평가의견 · ${where}`, ...scores].join(" · ");
  return findings
    .filter((f) => !isScore(f))
    .flatMap((f, i) => {
      const parts = splitParagraphs(f.text);
      const name = `${f.type || "평가위원 의견"}${f.no !== null ? ` ${f.no}` : ` ${i + 1}`}`;
      return parts.map((text, k): LensRef => ({
        group: "critiques",
        key: `ev/${unitId}/critiques/${scope}/${f.no ?? `r${i + 1}`}${parts.length > 1 ? `/${k + 1}` : ""}`,
        title: parts.length > 1 ? `${name} (${k + 1}/${parts.length})` : name,
        where: f.state ? `${head} · 2026 조치 ${f.state}` : head,
        text,
      }));
    });
}

function build(unit: EvLensUnit, kind: EvLensKind): { refs: LensRef[]; dropped: number } {
  const criteria: LensRef[] = [];
  const def = [unit.definition.trim(), unit.method.trim() ? `평가방법: ${unit.method.trim()}` : ""].filter(Boolean).join("\n");
  if (def) criteria.push({ group: "criteria", key: `ev/${unit.id}/criteria/def`, title: "지표정의", where: [unit.name, unit.scoreRaw.trim() ? `배점 ${unit.scoreRaw.trim()}` : ""].filter(Boolean).join(" · "), text: def });
  for (const e of unit.evals) {
    const text = [...e.points.map((p) => `- ${p}`), e.note.trim()].filter(Boolean).join("\n");
    if (text) criteria.push({ group: "criteria", key: `ev/${unit.id}/criteria/${e.no}`, title: `평가내용 ${e.no}. ${e.title}`, where: "", text });
  }
  const critiques = [...critiqueRefs(unit.id, "unit", unit.name, readFindings(unit.findings)), ...critiqueRefs(unit.id, "kind", "평가구분 공통", readFindings(kind.findings))];
  const refs: LensRef[] = [];
  let dropped = 0;
  const byGroup: Record<LensGroup, LensRef[]> = { criteria, critiques, survey: [], peers: [] };
  for (const g of LENS_GROUPS) {
    const lim = EV_LENS_LIMITS[g];
    let used = 0;
    let n = 0;
    for (const x of byGroup[g]) {
      if (n < lim.items && (n === 0 || used + x.text.length <= lim.chars)) {
        refs.push(x);
        used += x.text.length;
        n += 1;
      } else dropped += 1;
    }
  }
  return { refs, dropped };
}

/**
 * 평가 관점 조각(Prepared.lens 자리): 평가 기준(지표정의·평가방법·배점, 평가내용마다 착안사항 줄) → 전년 평가의견(지표 줄 → 평가구분 공통 줄, 점수·등급 줄은 조각이 아니라 머리말).
 * 묶음 상한 EV_LENS_LIMITS 밖은 순서대로 뺌. 같은 입력이면 같은 조각
 */
export function evalLens(unit: EvLensUnit, kind: EvLensKind): LensRef[] {
  return build(unit, kind).refs;
}

/** 상한 때문에 뺀 조각 수(화면·초안 경고용) */
export function evalLensDropped(unit: EvLensUnit, kind: EvLensKind): number {
  return build(unit, kind).dropped;
}
