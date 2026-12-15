// The price table: pence per million tokens, input and output, per model.
// Pinned in config. A model with no price is refused.

export interface Price { inPerMillion: number; outPerMillion: number }
export type PriceTable = Readonly<Record<string, Price>>;

export function checkPrices(table: unknown): PriceTable {
  if (!table || typeof table !== "object" || Array.isArray(table)) throw new Error("prices: expected an object");
  for (const [model, p] of Object.entries(table as Record<string, Price>)) {
    const ok = p && Number.isInteger(p.inPerMillion) && Number.isInteger(p.outPerMillion)
      && p.inPerMillion >= 0 && p.outPerMillion >= 0;
    if (!ok) throw new Error(`prices: ${model} needs whole, non-negative pence per million tokens`);
  }
  return Object.freeze({ ...(table as Record<string, Price>) });
}

/** Cost in pence, rounded up: a fraction of a penny is a penny. */
export const cost = (p: Price, inTokens: number, outTokens: number): number =>
  Math.ceil((inTokens * p.inPerMillion + outTokens * p.outPerMillion) / 1_000_000);
