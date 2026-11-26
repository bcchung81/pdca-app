// 요청 크기 스냅샷 S0 전후 비교(수동 실행 — 파일만 읽음), 2026-11-26 XMEAS. ctx-size.ts 결과 두 개(기준선·지금)를 카드·지표 × 요청별로 맞대어
// 전체 글자 변화(중앙·최소·최대 — 같은 대상끼리 뺀 값), 바뀐 대상 수, 요청 전체가 바이트까지 같은 대상 수(hash — 두 결과 다 있을 때, 없으면 「—」), 캐시 접두 해시가 같은 대상 수, 부분별 중앙 변화를 표로 냄.
// 실행: node scripts/eval/ctx-size-diff.ts data/evals/ctx/s0/base.json data/evals/ctx/s0/after.json [> data/evals/ctx/s0/diff.md]
import { readFileSync } from "node:fs";
import { spread } from "./ctx-size-core.ts";

type Req = { total: number; hash?: string; parts: Record<string, number>; shared: number[]; cache: { prefixHash: string; before: number } };
type Subject = { id: string; mg?: boolean; kind?: string; actions: Record<string, { requests: Req[] }> };
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")) as { root: string; cards: Subject[]; units: Subject[] });
if (!a || !b) throw new Error("사용: ctx-size-diff.ts <기준선 json> <지금 json>");
const man = (n: number) => `${n >= 0 ? "+" : ""}${(n / 10_000).toFixed(2)}만`;
const lines = [`# S0 전후 비교`, "", `- 전: \`${a.root}\``, `- 후: \`${b.root}\``, "", "| 묶음 | 요청 | 맞댄 대상 | 바뀐 대상 | 전체 변화 중앙 (최소 · 최대) | 전체 중앙 전 → 후 | 요청 바이트 같음 | 캐시 접두 같음 | 부분별 중앙 변화(0 아닌 것) |", "|---|---|---|---|---|---|---|---|---|"];
const groups: Array<[string, Subject[], Subject[]]> = [
  ["주요사업", a.cards.filter((c) => !c.mg), b.cards.filter((c) => !c.mg)],
  ["경영관리", a.cards.filter((c) => c.mg), b.cards.filter((c) => c.mg)],
  ["동반성장", a.units.filter((u) => u.kind === "동반성장"), b.units.filter((u) => u.kind === "동반성장")],
  ["기관장평가", a.units.filter((u) => u.kind === "기관장평가"), b.units.filter((u) => u.kind === "기관장평가")],
];
for (const [label, xs, ys] of groups) {
  const feats = [...new Set(xs.flatMap((x) => Object.keys(x.actions)))];
  for (const f of feats) {
    const pairs = xs.flatMap((x) => {
      const y = ys.find((s) => s.id === x.id);
      const rx = x.actions[f]?.requests ?? [];
      const ry = y?.actions[f]?.requests ?? [];
      return rx.slice(0, ry.length).map((r, i) => [r, ry[i]] as const);
    });
    if (!pairs.length) continue;
    const d = spread(pairs.map(([p, q]) => q.total - p.total))!;
    const parts = Object.keys(pairs[0][0].parts).flatMap((k) => {
      const m = spread(pairs.map(([p, q]) => (q.parts[k] ?? 0) - (p.parts[k] ?? 0)))!.median;
      return m ? [`${k} ${man(m)}`] : [];
    });
    const sh = spread(pairs.map(([p, q]) => q.shared.reduce((s, n) => s + n, 0) - p.shared.reduce((s, n) => s + n, 0)))!.median;
    if (sh) parts.unshift(`공유 ${man(sh)}`);
    const hashed = pairs.every(([p, q]) => p.hash && q.hash);
    const same = hashed ? `${pairs.filter(([p, q]) => p.hash === q.hash).length}/${pairs.length}` : "—";
    lines.push(`| ${label} | ${f} | ${pairs.length} | ${pairs.filter(([p, q]) => p.total !== q.total).length} | ${man(d.median)} (${man(d.min)} · ${man(d.max)}) | ${(spread(pairs.map(([p]) => p.total))!.median / 10_000).toFixed(1)}만 → ${(spread(pairs.map(([, q]) => q.total))!.median / 10_000).toFixed(1)}만 | ${same} | ${pairs.filter(([p, q]) => p.cache.prefixHash === q.cache.prefixHash).length}/${pairs.length} | ${parts.join(" · ") || "—"} |`);
  }
}
console.log(lines.join("\n"));
