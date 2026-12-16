// Tests for the gateway's price table and cost calculation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPrices, cost } from "../src/prices.ts";

test("a good table is accepted and returned frozen", () => {
  const table = checkPrices({
    "small-model": { inPerMillion: 100, outPerMillion: 200 },
    "free-model": { inPerMillion: 0, outPerMillion: 0 },
  });
  assert.deepEqual(table, {
    "small-model": { inPerMillion: 100, outPerMillion: 200 },
    "free-model": { inPerMillion: 0, outPerMillion: 0 },
  });
  assert.equal(Object.isFrozen(table), true);
});

test("a missing price is refused", () => {
  assert.throws(() => checkPrices({ "small-model": { inPerMillion: 100 } }), /prices: small-model/);
  assert.throws(() => checkPrices({ "small-model": { outPerMillion: 100 } }), /prices: small-model/);
  assert.throws(() => checkPrices({ "small-model": {} }), /prices: small-model/);
  assert.throws(() => checkPrices({ "small-model": null }), /prices: small-model/);
});

test("a negative price is refused", () => {
  assert.throws(() => checkPrices({ "small-model": { inPerMillion: -1, outPerMillion: 100 } }), /prices: small-model/);
  assert.throws(() => checkPrices({ "small-model": { inPerMillion: 100, outPerMillion: -1 } }), /prices: small-model/);
});

test("a non-number or fractional price is refused", () => {
  assert.throws(() => checkPrices({ "small-model": { inPerMillion: "100", outPerMillion: 200 } }), /prices: small-model/);
  assert.throws(() => checkPrices({ "small-model": { inPerMillion: 100, outPerMillion: "200" } }), /prices: small-model/);
  assert.throws(() => checkPrices({ "small-model": { inPerMillion: 1.5, outPerMillion: 200 } }), /prices: small-model/);
  assert.throws(() => checkPrices({ "small-model": { inPerMillion: 100, outPerMillion: 2.5 } }), /prices: small-model/);
});

test("a table that is not an object is refused", () => {
  assert.throws(() => checkPrices(null), /prices: expected an object/);
  assert.throws(() => checkPrices(undefined), /prices: expected an object/);
  assert.throws(() => checkPrices("prices"), /prices: expected an object/);
  assert.throws(() => checkPrices(42), /prices: expected an object/);
  assert.throws(() => checkPrices([]), /prices: expected an object/);
});

test("cost is whole pence", () => {
  const p = { inPerMillion: 1_000, outPerMillion: 2_000 };
  // 1,000 input tokens at 1,000p per million is exactly 1p.
  assert.equal(cost(p, 1_000, 0), 1);
  // 500 output tokens at 2,000p per million is exactly 1p.
  assert.equal(cost(p, 0, 500), 1);
});

test("cost rounds up: a fraction of a penny is a penny", () => {
  // 1 token at 500,000p per million is 0.5p, which rounds up to 1p.
  assert.equal(cost({ inPerMillion: 500_000, outPerMillion: 0 }, 1, 0), 1);
  assert.equal(cost({ inPerMillion: 0, outPerMillion: 500_000 }, 0, 1), 1);
  // 1 token at 1,500,000p per million is 1.5p, which rounds up to 2p.
  assert.equal(cost({ inPerMillion: 1_500_000, outPerMillion: 0 }, 1, 0), 2);
  // 1 token at 100,000p per million is 0.1p, which rounds up to 1p, not down to 0p.
  assert.equal(cost({ inPerMillion: 100_000, outPerMillion: 0 }, 1, 0), 1);
});

test("cost for 0 tokens is 0", () => {
  const p = { inPerMillion: 1_000_000, outPerMillion: 1_000_000 };
  assert.equal(cost(p, 0, 0), 0);
  assert.equal(cost({ inPerMillion: 0, outPerMillion: 0 }, 0, 0), 0);
});

test("cost for a million tokens in and out", () => {
  const p = { inPerMillion: 150, outPerMillion: 300 };
  assert.equal(cost(p, 1_000_000, 0), 150);
  assert.equal(cost(p, 0, 1_000_000), 300);
  assert.equal(cost(p, 1_000_000, 1_000_000), 450);
});
