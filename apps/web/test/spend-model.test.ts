import test from "node:test";
import assert from "node:assert/strict";
import { money } from "../src/dates.ts";
import {
  parseSpend,
  spendLineParts,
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
  const summary = spendSummary(spend({ monthPence: 0, jobs: 0, top: [] }), 0);
  assert.ok(summary);
  assert.equal(summary.line, "Nothing spent this month");
  assert.equal(summary.tone, "ordinary");
  assert.equal(summary.monthPence, 0);
  assert.equal(summary.todayPence, 0);
  assert.deepEqual(summary.top, []);

  const withLimit = spendSummary(
    spend({ monthPence: 0, jobs: 0, top: [], ceilingPence: 3500 }),
    0,
  );
  assert.ok(withLimit);
  assert.equal(withLimit.line, "Nothing spent this month");
});

test("no monthly limit writes today and the month in one line", () => {
  const summary = spendSummary(spend({ monthPence: 2410, jobs: 2, top: [] }), 890);
  assert.ok(summary);
  assert.equal(
    summary.line,
    `Spent ${money(890)} today, ${money(2410)} this month`,
  );
  assert.equal(summary.tone, "ordinary");
  assert.equal(summary.todayPence, 890);
});

test("a monthly limit adds the limit after the month's amount", () => {
  const summary = spendSummary(
    spend({ monthPence: 2410, jobs: 2, top: [], ceilingPence: 3500 }),
    890,
  );
  assert.ok(summary);
  assert.equal(
    summary.line,
    `Spent ${money(890)} today, ${money(2410)} this month, of ${money(3500)}`,
  );
  assert.equal(summary.tone, "ordinary");
});

test("nothing spent today says so and keeps the month's amount", () => {
  const noLimit = spendSummary(spend({ monthPence: 2410 }), 0);
  assert.ok(noLimit);
  assert.equal(
    noLimit.line,
    `Nothing spent today, ${money(2410)} this month`,
  );

  const withLimit = spendSummary(
    spend({ monthPence: 2410, ceilingPence: 3500 }),
    0,
  );
  assert.ok(withLimit);
  assert.equal(
    withLimit.line,
    `Nothing spent today, ${money(2410)} this month, of ${money(3500)}`,
  );
});

test("a monthly limit under 80% is ordinary and from 80% the tone is warning", () => {
  const under = spendSummary(spend({ monthPence: 320, ceilingPence: 2000 }), 90);
  assert.ok(under);
  assert.equal(
    under.line,
    `Spent ${money(90)} today, ${money(320)} this month, of ${money(2000)}`,
  );
  assert.equal(under.tone, "ordinary");

  const justUnder = spendSummary(spend({ monthPence: 1599, ceilingPence: 2000 }), 500);
  assert.ok(justUnder);
  assert.equal(justUnder.tone, "ordinary");

  const at80 = spendSummary(spend({ monthPence: 1600, ceilingPence: 2000 }), 500);
  assert.ok(at80);
  assert.equal(at80.tone, "warning");
  assert.equal(
    at80.line,
    `Spent ${money(500)} today, ${money(1600)} this month, of ${money(2000)}`,
  );

  const above80 = spendSummary(spend({ monthPence: 1999, ceilingPence: 2000 }), 500);
  assert.ok(above80);
  assert.equal(above80.tone, "warning");
});

test("at or over the limit the tone is danger", () => {
  const atLimit = spendSummary(spend({ monthPence: 2000, ceilingPence: 2000 }), 1500);
  assert.ok(atLimit);
  assert.equal(atLimit.tone, "danger");
  assert.equal(
    atLimit.line,
    `Spent ${money(1500)} today, ${money(2000)} this month, of ${money(2000)}`,
  );

  const over = spendSummary(spend({ monthPence: 2100, ceilingPence: 2000 }), 2100);
  assert.ok(over);
  assert.equal(over.tone, "danger");
  assert.equal(
    over.line,
    `Spent ${money(2100)} today, ${money(2100)} this month, of ${money(2000)}`,
  );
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
    assert.equal(spendSummary(value, 890), null, JSON.stringify(value));
  }

  const missing = spend();
  delete missing.ceilingPence;
  assert.equal(spendSummary(missing), null);
});

test("pence is never shown as a fraction of a penny", () => {
  const invalid = spend({ monthPence: 320.4 });
  assert.equal(spendSummary(invalid, 100), null);

  const one = spendSummary(spend({ monthPence: 1, top: [] }), 1);
  assert.ok(one);
  assert.equal(one.line, `Spent ${money(1)} today, ${money(1)} this month`);
  assert.doesNotMatch(one.line, /\.\d{3,}/);

  const odd = spendSummary(spend({ monthPence: 1234, top: [] }), 0);
  assert.ok(odd);
  assert.equal(odd.line, `Nothing spent today, ${money(1234)} this month`);
});

test("the figures in the line are separate parts that join to one sentence", () => {
  const summary = spendSummary(
    spend({ monthPence: 2410, ceilingPence: 3500 }),
    890,
  );
  assert.ok(summary);
  const parts = spendLineParts(summary);
  assert.equal(parts.map((part) => part.text).join(""), summary.line);
  assert.deepEqual(
    parts.filter((part) => part.figure).map((part) => part.text),
    [money(890), money(2410), money(3500)],
  );

  const quiet = spendSummary(
    spend({ monthPence: 2410, ceilingPence: 3500 }),
    0,
  );
  assert.ok(quiet);
  const quietParts = spendLineParts(quiet);
  assert.equal(quietParts.map((part) => part.text).join(""), quiet.line);
  assert.deepEqual(
    quietParts.filter((part) => part.figure).map((part) => part.text),
    [money(2410), money(3500)],
  );
});

test("the top list keeps up to three jobs as sent and the jobs line counts plainly", () => {
  const top = [
    { id: "job-a", title: "First", spentPence: 300 },
    { id: "job-b", title: "Second", spentPence: 200 },
    { id: "job-c", title: "Third", spentPence: 100 },
  ];
  const summary = spendSummary(spend({ monthPence: 600, jobs: 5, top }), 600);
  assert.ok(summary);
  assert.deepEqual(summary.top, top);

  assert.equal(spentJobsLine(0), "No jobs spent anything this month");
  assert.equal(spentJobsLine(1), "1 job spent something this month");
  assert.equal(spentJobsLine(4), "4 jobs spent something this month");
  assert.equal(spentJobsLine(-1), "");
});
