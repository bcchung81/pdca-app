// 경영관리 경평 초안의 「주요사업 초안 참고」(순수 — 2026-11-12 사용자 결정): 사람이 고른 주요사업 경평 초안과 그 원장·붙임을 경영관리 초안(구성안·집필·분량 보강·블록 고치기)의 참고 자료로.
// 읽기는 lib/reports/mg-biz-queries.ts(DB 함수 mg_biz_ref_texts — 그 경영관리 카드를 읽을 수 있는 사람만), 여기서는 그 결과를 요청 자료·숫자 근거·초안 근거 목록으로 바꿈.
// - AI가 보는 글은 원문 그대로(원장 → 경평 초안 → 붙임, 주요사업마다). 이 경영관리 과제의 첨부와 섞이지 않게 docs는 MaterialDoc(kind card·report)이 아님 —
//   초안 근거 목록(spec.sources)에는 주요사업 하나당 biz 한 줄만 적고(붙임은 따로 적지 않음), 이 카드의 자료로 착각하지 않게 함(draft-sources.ts specSources·withFileSources)
// - 숫자 근거: 원장·붙임·초안 글 모두 인정(AI가 그림·스캔을 보고 적은 붙임 글은 인용 대조에만 — 2026-11-25). 단 그 주요사업 초안의 「없는 숫자」는 숫자 근거 글에서 가려 경영관리 초안에서도 「없는 숫자」로 남김.
//   없는 숫자는 저장값(card_report_drafts.unknown_numbers — 초안을 쓸 수 있는 사람이 앱 밖에서 비울 수 있음)만 믿지 않고 여기서 원장·붙임으로 다시 센 값과 합침
//   (2026-11-16 시큐어 코딩 2차 점검). 그 초안의 전년 절·실사 답변·연결 조각은 여기 없어 그것으로만 맞던 숫자도 가려짐 — 근거가 적을수록 더 가리는 안전한 쪽
// - 인용 대조: 초안 원문(가린 숫자가 든 구절도 원문에서 찾음)
// - 깨진 초안(앱 밖에서 바꿔 모양·크기가 맞지 않음, 풀다가 던짐)은 그 주요사업만 통째로 빼고 「읽을 수 없음」 경고(2026-11-17 3차 — 경영관리 화면·집필이 500이 되지 않게)

import { isDescribedText } from "../ai/describe.ts";
import { inspectionCardText } from "../ai/inspect.ts";
import { stripNeeds } from "./actuals.ts";
import { specIssue } from "./draft-recount.ts";
import type { BizRefText } from "./mg-biz-queries.ts";
import { type ReportFile, type ReportSource, readSection, recheckSection, sectionText } from "./section.ts";
import { sectionMarkdown } from "./section-md.ts";

/** AI에 넣을 주요사업 자료 하나(요청 「첨부 자료」 뒤에 이어 붙음 — relation이 문구를 가름) */
export interface BizDoc {
  /** 「<주요사업 카드 id>#card」·「#draft」·「#card:<자료 id>」·「#report:<자료 id>」 — 요청 안에서만 쓰는 열쇠(DB id 아님) */
  id: string;
  name: string;
  text: string;
  relation: Extract<ReportFile["relation"], "biz" | "biz-draft">;
  /** 그림 설명 붙임만 false(material-match.ts fileRelation과 같은 판정) */
  numberEvidence: boolean;
}

export interface BizMaterials {
  /** AI에 넣을 자료(원문 그대로) */
  docs: BizDoc[];
  /** 숫자 근거 글 — 초안 글은 그 초안의 없는 숫자를 가린 사본 */
  known: string;
  /** 인용 대조에만 더하는 글(초안 원문·그림 설명 붙임) */
  quote: string;
  /** 블록 고치기·분량 보강의 근거 글(「근거 — 첨부·전년 보고서 절·실사 답변」)에 붙일 원문 — 이름 머리 포함 */
  prompt: string;
  /** 초안 근거 목록(spec.sources)에 넣을 biz 항목(주요사업 하나당 한 줄) */
  sources: ReportSource[];
  /** 읽을 수 없어 통째로 뺀 주요사업 카드 id(초안 모양이 앱이 쓰는 꼴이 아니거나 글이 한도를 넘음·풀다가 던짐 — bizMissing 셋째 인자로 「읽을 수 없음」 경고) */
  broken: string[];
}

/** 가린 자리(숫자가 아님 — 숫자 대조에 안 잡힘) */
export const BIZ_MASK = "▒";

/** section.ts numberTokens와 같은 숫자 조각(자리까지 — 가리기용) */
const NUM_RE = /(?<![’'\d.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(%|퍼센트|배)?/g;
/** section.ts numKey와 같은 열쇠 */
const numKey = (tok: string) => tok.replace(/,/g, "").replace(/\s+/g, "").replace(/퍼센트/, "%");

/** 글에서 unknown(그 초안의 없는 숫자)과 같은 숫자 조각만 가림 — 다른 숫자의 일부(「12」 속 「1,234」 등)는 안 건드림 */
export function maskNumbers(text: string, unknown: readonly string[]): string {
  const bad = new Set(unknown.map((t) => numKey(t.trim())).filter(Boolean));
  if (!bad.size) return text;
  return text.replace(NUM_RE, (m) => (bad.has(numKey(m.trim())) ? `${BIZ_MASK}${m.slice(m.trimEnd().length)}` : m));
}

/** 주요사업 초안 → 읽기 좋은 글(개조식 마크다운 — 한글 내려받기와 같은 풀이). 못 풀면 글 모음 */
function draftText(spec: NonNullable<ReturnType<typeof readSection>>): string {
  try {
    const md = sectionMarkdown(spec).md.trim();
    if (md) return md;
  } catch {
    // 옛 판 초안 등 — 글 모음으로
  }
  return sectionText(spec);
}

/** 주요사업 자료인가(relation biz·biz-draft) */
export const isBizFile = (f: { relation?: string }) => f.relation === "biz" || f.relation === "biz-draft";

/**
 * 신호 계산(이야기 틀 후보·도식 후보 등)에 쓰는 첨부 — 주요사업 자료를 뺌(이 카드 글·이 카드 첨부만, 주요사업 초안 낱말이 경영관리 후보에 섞이지 않게).
 * AI에 보여 주는 첨부 목록·재료 번호([첨부 N])에는 쓰지 않음(그쪽은 전체 그대로)
 */
export const withoutBizFiles = <T extends { relation?: string }>(files: readonly T[]): T[] => files.filter((f) => !isBizFile(f));

/** 초안 근거 목록 이름 */
export const bizSourceName = (taskId: string) => `${taskId} 경평 초안`;

/**
 * 주요사업 초안의 없는 숫자 = 저장값 ∪ 원장(카드 글)·붙임 글(그림 설명 붙임은 빼고)만으로 다시 센 값(저장 경로와 같은 recheckSection — 주요사업 초안). 저장값을 비워도 다시 센 숫자는 가려지고,
 * 원장·붙임 숫자 두 개로 셈한 값(합·차·증감률 — number-calc.ts)은 근거로 남음. 붙임의 확인 전 그림 판독 구간에만 있는 숫자(imagePending)도 가림(2026-12-07 —
 * 주요사업 초안 글을 거쳐 근거가 되지 않게: 붙임 글은 구간째 경영관리 근거 글에 들어가 경영관리 초안에서도 「확인 전」으로 셈. 붙임은 DB 함수가 확인 없이 주므로 구간은 모두 확인 전)
 */
export function bizUnknown(spec: NonNullable<ReturnType<typeof readSection>>, ref: Pick<BizRefText, "data" | "unknownNumbers" | "files">): string[] {
  const fresh = recheckSection(spec, ref.data as Parameters<typeof recheckSection>[1], ref.files.filter((f) => !isDescribedText(f.text)).map((f) => f.text).join("\n"));
  return [...new Set([...ref.unknownNumbers, ...fresh.unknownNumbers, ...fresh.imagePending])];
}

/** 주요사업 하나의 자료(원장 → 경평 초안 → 붙임). 초안이 앱이 쓰는 꼴이 아니면 null(통째로 뺌) — 풀다가 던지면 부르는 쪽이 같은 처리 */
function bizRefMaterials(ref: BizRefText): { docs: BizDoc[]; known: string[]; quote: string[]; source: ReportSource } | null {
  const label = [ref.taskId, ref.title].filter(Boolean).join(" ");
  const docs: BizDoc[] = [];
  const known: string[] = [];
  const quote: string[] = [];
  const spec = readSection(ref.spec);
  // 다른 팀이 앱 밖에서 바꿀 수 있는 초안 — 모양·크기가 맞지 않으면 다시 세지도 넣지도 않음(draft-recount.ts specIssue, 2026-11-17 3차)
  if (spec && specIssue(spec)) return null;
  const ledger = inspectionCardText(ref.data);
  if (ledger.trim()) {
    docs.push({ id: `${ref.cardId}#card`, name: `${label} — 원장`, text: ledger, relation: "biz", numberEvidence: true });
    known.push(ledger);
  }
  if (spec) {
    const text = draftText(spec);
    docs.push({ id: `${ref.cardId}#draft`, name: `${label} — 경평 초안`, text, relation: "biz-draft", numberEvidence: true });
    // 숫자 근거 = 그 초안의 숫자 대조와 같은 글(【확인】 자리표시를 걷은 sectionText(spec, true)) − 그 초안의 없는 숫자(저장값 ∪ 원장·붙임으로 다시 센 값)
    known.push(maskNumbers(stripNeeds(sectionText(spec, true)), bizUnknown(spec, ref)));
    quote.push(text);
  }
  for (const f of ref.files) {
    if (!f.text.trim()) continue;
    docs.push({ id: `${ref.cardId}#${f.kind}:${f.id}`, name: `${label} — 붙임 ${f.name}`, text: f.text, relation: "biz", numberEvidence: !isDescribedText(f.text) });
    (isDescribedText(f.text) ? quote : known).push(f.text);
  }
  return { docs, known, quote, source: { kind: "biz", id: ref.cardId, name: bizSourceName(ref.taskId), stamp: ref.stamp, at: ref.updatedAt } };
}

/**
 * 읽은 주요사업 초안들 → 요청 자료·숫자 근거·인용 대조 글·초안 근거 목록. 하나가 깨져(모양·크기·풀다가 던짐) 읽을 수 없으면 그 주요사업만 통째로 빼고(원장·붙임 포함)
 * broken에 적음 — 경영관리 화면·집필이 다른 팀 초안 하나 때문에 멈추지 않게(부르는 쪽은 bizMissing(…, broken)으로 「읽을 수 없음」 경고)
 */
export function bizMaterials(refs: readonly BizRefText[]): BizMaterials {
  const docs: BizDoc[] = [];
  const known: string[] = [];
  const quote: string[] = [];
  const sources: ReportSource[] = [];
  const broken: string[] = [];
  for (const ref of refs) {
    let one: ReturnType<typeof bizRefMaterials>;
    try {
      one = bizRefMaterials(ref);
    } catch {
      one = null;
    }
    if (!one) {
      broken.push(ref.cardId);
      continue;
    }
    docs.push(...one.docs);
    known.push(...one.known);
    quote.push(...one.quote);
    sources.push(one.source);
  }
  return { docs, known: known.join("\n"), quote: quote.join("\n"), prompt: docs.map((d) => `[주요사업 자료] ${d.name}\n${d.text}`).join("\n\n"), sources, broken };
}

/** 주요사업 카드 id(「주요사업9/9-가」) → 표기(「주요사업9 9-가」 — biz-links.ts bizTaskId와 같은 모양). 모양이 다르면 id 그대로 */
export const bizIdLabel = (id: string) => (/^주요사업\d+\/\d{1,2}-[가-힣]$/.test(id) ? id.replace("/", " ") : id);

/**
 * 고른 주요사업 중 읽지 못한 것(권한 없음·초안 없음·보관) — 초안 경고(「「주요사업9 9-가 경평 초안」(찾을 수 없음)」).
 * broken = 읽었지만 깨져 뺀 것(bizMaterials) — 같은 모양으로 「(읽을 수 없음)」
 */
export function bizMissing(want: readonly string[], refs: readonly Pick<BizRefText, "cardId">[], broken: readonly string[] = []): string[] {
  const got = new Set(refs.map((r) => r.cardId));
  const bad = new Set(broken);
  return [...new Set(want)].filter((id) => !got.has(id) || bad.has(id)).map((id) => `「${bizSourceName(bizIdLabel(id))}」(${bad.has(id) ? "읽을 수 없음" : "찾을 수 없음"})`);
}

/**
 * 블록 고치기로 새로 고른 주요사업 초안을 쓰면 초안 근거 목록에도 더함(첨부 뒤 — 이미 있는 주요사업은 그때 지문 그대로: 나머지 블록은 그때 초안으로 쓴 것).
 * 새 항목이 없으면 같은 배열
 */
export function withBizSources<T extends { kind: string; id: string; name: string }>(sources: T[] | undefined, biz: readonly ReportSource[]): T[] | undefined {
  const s = sources ?? [];
  const have = new Set(s.filter((x) => x.kind === "biz").map((x) => x.id));
  const extra = biz.filter((b) => !have.has(b.id)).map((b) => ({ ...b }) as unknown as T);
  if (!extra.length) return sources;
  const lastFile = s.reduce((at, x, i) => (x.kind === "card" || x.kind === "report" || x.kind === "biz" ? i : at), -1);
  return [...s.slice(0, lastFile + 1), ...extra, ...s.slice(lastFile + 1)];
}
