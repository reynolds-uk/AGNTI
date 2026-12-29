import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSpend, readLimit } from "../src/spend-model.ts";
import { priceWords, readTypedPrice } from "../src/ais-model.ts";

test("a limit is read as it is typed, or not at all", () => {
  assert.deepEqual(["20", "£20", " 12.50", "1,000", "0"].map(readLimit), [2000, 2000, 1250, 100_000, 0]);
  assert.deepEqual(["", "-5", "1000.01", "ten", "1.234", "20 pounds"].map(readLimit), [null, null, null, null, null, null]);
});

test("a price is two numbers, and is said back", () => {
  assert.deepEqual(readTypedPrice("$2.50", " 10"), { in: 2.5, out: 10 });
  assert.deepEqual(readTypedPrice("0,15", ".6"), { in: 0.15, out: 0.6 });
  for (const [a, b] of [["", "1"], ["1", "x"], ["-1", "1"], ["1", "10001"]] as const) assert.equal(readTypedPrice(a, b), null);
  assert.equal(priceWords({ in: 2.5, out: 10 }), "$2.50 for what is sent, $10 for what it writes");
  assert.equal(priceWords({ in: 0.075, out: 0.3 }), "$0.075 for what is sent, $0.30 for what it writes");
  assert.equal(priceWords({ in: 0, out: 0 }), "It costs nothing");
  assert.equal(priceWords(null), "Not said yet");
});

test("the month's figures hold what each AI cost, and an older server that does not say is still read", () => {
  const month = { monthPence: 5, jobs: 0, from: "2026-12-01", top: [], ceilingPence: 1000 };
  assert.deepEqual(parseSpend({ ...month, ais: [{ name: "Paid AI", pence: 5 }, { name: 3 }] })!.ais, [{ name: "Paid AI", pence: 5 }]);
  assert.deepEqual(parseSpend(month)!.ais, []);
});
