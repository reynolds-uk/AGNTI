import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { money } from "../src/dates.ts";
import { spendLineParts, spendSummary } from "../src/spend-model.ts";

function workSource(): string {
  return readFileSync(
    fileURLToPath(new URL("../src/screens/Work.tsx", import.meta.url)),
    "utf8",
  );
}

function spend(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    monthPence: 4200,
    jobs: 1,
    from: "2026-12-01",
    top: [],
    ceilingPence: null,
    ...overrides,
  };
}

test("Work draws the spending line as running text, not inside a flex or grid container", () => {
  const source = workSource();
  const marker = source.indexOf("spendLineParts(spend)");
  assert.ok(marker >= 0, "Work must draw the spending line from its parts");

  const start = source.lastIndexOf("{spend !== null && (", marker);
  assert.ok(start >= 0, "the spending line must sit in its own block");
  const end = source.indexOf("</button>", marker);
  assert.ok(end > marker, "the spending line must be drawn in its button");
  const region = source.slice(start, end + "</button>".length);

  const classStrings = [...region.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
  for (const classes of classStrings) {
    for (const token of classes.split(/\s+/)) {
      const base = token.split(":").pop() ?? "";
      assert.doesNotMatch(
        base,
        /^(?:inline-)?flex(?:-|$)|^grid(?:-|$)/,
        `the spending line is drawn inside a flex or grid container: ${token}`,
      );
    }
  }
});

test("every spending state joins its parts into one spaced sentence", () => {
  const cases = [
    { name: "nothing this month", value: spend({ monthPence: 0, jobs: 0 }), today: 0 },
    { name: "nothing today, no limit", value: spend({ monthPence: 2410 }), today: 0 },
    { name: "nothing today, with a limit", value: spend({ monthPence: 2410, ceilingPence: 3500 }), today: 0 },
    { name: "ordinary, no limit", value: spend({ monthPence: 2410 }), today: 890 },
    { name: "ordinary, under the limit", value: spend({ monthPence: 4200, ceilingPence: 5000 }), today: 4200 },
    { name: "near the limit", value: spend({ monthPence: 1600, ceilingPence: 2000 }), today: 500 },
    { name: "at the limit", value: spend({ monthPence: 2000, ceilingPence: 2000 }), today: 1500 },
    { name: "over the limit", value: spend({ monthPence: 2100, ceilingPence: 2000 }), today: 2100 },
  ];

  for (const entry of cases) {
    const summary = spendSummary(entry.value, entry.today);
    assert.ok(summary, entry.name);
    const joined = spendLineParts(summary).map((part) => part.text).join("");
    assert.equal(joined, summary.line, entry.name);
    assert.ok(joined.length > 0, entry.name);
    assert.doesNotMatch(joined, /[A-Za-z,]£/, `${entry.name}: a word touches an amount`);
    assert.doesNotMatch(joined, /£[\d,.]*[A-Za-z]/, `${entry.name}: an amount touches a word`);
    assert.doesNotMatch(joined, / {2,}/, `${entry.name}: doubled space`);
    assert.doesNotMatch(joined, /[a-z],[a-z]/i, `${entry.name}: a comma touches a word`);
  }

  const summary = spendSummary(spend({ monthPence: 4200, ceilingPence: 5000 }), 4200);
  assert.ok(summary);
  assert.equal(
    summary.line,
    `Spent ${money(4200)} today, ${money(4200)} this month, of ${money(5000)}`,
  );
});
