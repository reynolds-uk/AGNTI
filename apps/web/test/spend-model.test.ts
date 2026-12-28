import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSpend,
  spendSummary,
  spentJobsLine,
} from "../src/spend-model.ts";

function spend(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    monthPence: 320,
    jobs: 1,
    from: "2026-12-01",
    top: [{ id: "job-1", title: "Check the roof quote", spentPence: 320 }],
    ceilingPence: null,
    ...overrides,
  };
}

test("nothing spent this month is a plain line with no tone", () => {
  const summary = spendSummary(spend({ monthPence: 0, jobs: 0, top: [] }));
  assert.ok(summary);
  assert.equal(summary.line, "Nothing spent this month");
  assert.equal(summary.tone, "ordinary");
  assert.equal(summary.monthPence, 0);
  assert.deepEqual(summary.top, []);
});

test("no monthly limit writes the spend alone in pounds", () => {
  const summary = spendSummary(spend());
  assert.ok(summary);
  assert.equal(summary.line, "Spent £3.20 this month");
  assert.equal(summary.tone, "ordinary");
});

test("a monthly limit writes both amounts and is ordinary under 80%", () => {
  const summary = spendSummary(spend({ monthPence: 320, ceilingPence: 2000 }));
  assert.ok(summary);
  assert.equal(summary.line, "Spent £3.20 of £20.00 this month");
  assert.equal(summary.tone, "ordinary");

  const justUnder = spendSummary(spend({ monthPence: 1599, ceilingPence: 2000 }));
  assert.ok(justUnder);
  assert.equal(justUnder.tone, "ordinary");
});

test("from 80% of the limit the tone is warning", () => {
  const at80 = spendSummary(spend({ monthPence: 1600, ceilingPence: 2000 }));
  assert.ok(at80);
  assert.equal(at80.tone, "warning");
  assert.equal(at80.line, "Spent £16.00 of £20.00 this month");

  const above80 = spendSummary(spend({ monthPence: 1999, ceilingPence: 2000 }));
  assert.ok(above80);
  assert.equal(above80.tone, "warning");
});

test("at or over the limit the tone is danger", () => {
  const atLimit = spendSummary(spend({ monthPence: 2000, ceilingPence: 2000 }));
  assert.ok(atLimit);
  assert.equal(atLimit.tone, "danger");
  assert.equal(atLimit.line, "Spent £20.00 of £20.00 this month");

  const over = spendSummary(spend({ monthPence: 2100, ceilingPence: 2000 }));
  assert.ok(over);
  assert.equal(over.tone, "danger");
  assert.equal(over.line, "Spent £21.00 of £20.00 this month");
});

test("a wrong shape gives no line at all", () => {
  const bad: unknown[] = [
    null,
    undefined,
    42,
    "spent",
    [],
    spend({ monthPence: "320" }),
    spend({ monthPence: -1 }),
    spend({ monthPence: 320.5 }),
    spend({ monthPence: Number.NaN }),
    spend({ monthPence: Number.POSITIVE_INFINITY }),
    spend({ jobs: -1 }),
    spend({ jobs: 1.5 }),
    spend({ jobs: "1" }),
    spend({ from: "" }),
    spend({ from: "26 December 2026" }),
    spend({ top: "none" }),
    spend({ top: [{ id: "job-1", title: "Check", spentPence: 1.5 }] }),
    spend({ top: [{ id: "", title: "Check", spentPence: 1 }] }),
    spend({ top: [{ id: "job-1", spentPence: 1 }] }),
    spend({
      top: [
        { id: "a", title: "A", spentPence: 1 },
        { id: "b", title: "B", spentPence: 1 },
        { id: "c", title: "C", spentPence: 1 },
        { id: "d", title: "D", spentPence: 1 },
      ],
    }),
    spend({ ceilingPence: "2000" }),
    spend({ ceilingPence: 2000.5 }),
    spend({ ceilingPence: -1 }),
  ];
  for (const value of bad) {
    assert.equal(parseSpend(value), null, JSON.stringify(value));
    assert.equal(spendSummary(value), null, JSON.stringify(value));
  }

  const missing = spend();
  delete missing.ceilingPence;
  assert.equal(spendSummary(missing), null);
});

test("pence is never shown as a fraction of a penny", () => {
  const invalid = spend({ monthPence: 320.4 });
  assert.equal(spendSummary(invalid), null);

  const one = spendSummary(spend({ monthPence: 1, top: [] }));
  assert.ok(one);
  assert.equal(one.line, "Spent £0.01 this month");
  assert.doesNotMatch(one.line, /\.\d{3,}/);

  const odd = spendSummary(spend({ monthPence: 1234, top: [] }));
  assert.ok(odd);
  assert.equal(odd.line, "Spent £12.34 this month");
});

test("the top list keeps up to three jobs as sent and the jobs line counts plainly", () => {
  const top = [
    { id: "job-a", title: "First", spentPence: 300 },
    { id: "job-b", title: "Second", spentPence: 200 },
    { id: "job-c", title: "Third", spentPence: 100 },
  ];
  const summary = spendSummary(spend({ monthPence: 600, jobs: 5, top }));
  assert.ok(summary);
  assert.deepEqual(summary.top, top);

  assert.equal(spentJobsLine(0), "No jobs spent anything this month");
  assert.equal(spentJobsLine(1), "1 job spent something this month");
  assert.equal(spentJobsLine(4), "4 jobs spent something this month");
  assert.equal(spentJobsLine(-1), "");
});
