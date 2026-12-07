import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { yearActuals } from "./actuals.ts";
import { CARD_PART_COLS, cardParts } from "./card-slim.ts";
import { crossCardDuplicates } from "./cross-card.ts";

const SEED = new URL("../../seed/cards/260916/biz-260916.json", import.meta.url);

/** CARD_PART_COLS를 PostgREST처럼 풀기: 「이름:data->a->b」 */
const pick = (data: unknown) =>
  Object.fromEntries(
    CARD_PART_COLS.split(", ").map((c) => {
      const [name, path] = c.split(":");
      return [name, path.split("->").slice(1).reduce<unknown>((o, k) => (o as Record<string, unknown> | null | undefined)?.[k] ?? null, data)];
    }),
  );

test("필요한 구역만 읽어도 올해 실적·중복 후보가 카드 전체와 같음", { skip: !existsSync(SEED) && "seed/cards/260916 없음" }, () => {
  const raw = JSON.parse(readFileSync(SEED, "utf8"));
  const cards: unknown[] = Array.isArray(raw) ? raw : raw.cards;
  assert.ok(cards.length > 50);
  const input = (data: unknown, i: number) => ({ id: String(i), taskNo: String(i), data });
  for (const data of cards) {
    const slim = cardParts(pick(data));
    for (const wide of [false, true]) assert.deepEqual(yearActuals(slim, "2026-12-01", { wide }), yearActuals(data, "2026-12-01", { wide }));
  }
  assert.deepEqual(crossCardDuplicates(cards.map((d, i) => input(cardParts(pick(d)), i))), crossCardDuplicates(cards.map(input)));
});
