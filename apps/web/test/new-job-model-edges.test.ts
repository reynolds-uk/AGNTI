import test from "node:test";
import assert from "node:assert/strict";
import { checkNewJob } from "../src/new-job-model.ts";
import type { NewJobForm } from "../src/new-job-model.ts";

const good: NewJobForm = {
  title: "Check the plan",
  ask: "Summarise the open questions.",
  lane: "research",
  pounds: "12.5",
};

test("a title of exactly 120 characters is accepted", () => {
  const result = checkNewJob({ ...good, title: "x".repeat(120) });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.body.title.length, 120);
});

test("a title of 121 characters is rejected with the length message", () => {
  const result = checkNewJob({ ...good, title: "x".repeat(121) });
  assert.deepEqual(result, { ok: false, errors: { title: "Keep the title under 120 characters." } });
});

test("spaces around a 120 character title are trimmed before the length check", () => {
  const result = checkNewJob({ ...good, title: `  ${"x".repeat(120)}  ` });
  assert.equal(result.ok, true);
});

test("a whitespace-only title is rejected as missing", () => {
  const result = checkNewJob({ ...good, title: " \t\n " });
  assert.deepEqual(result, { ok: false, errors: { title: "Give it a short title." } });
});

test("an ask of exactly 4000 characters is accepted", () => {
  const result = checkNewJob({ ...good, ask: "a".repeat(4000) });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.body.ask.length, 4000);
});

test("an ask of 4001 characters is rejected", () => {
  const result = checkNewJob({ ...good, ask: "a".repeat(4001) });
  assert.deepEqual(result, { ok: false, errors: { ask: "Say what the job should do." } });
});

test("a whitespace-only ask is rejected", () => {
  const result = checkNewJob({ ...good, ask: "   " });
  assert.deepEqual(result, { ok: false, errors: { ask: "Say what the job should do." } });
});

test("leading zeros, spaces and a missing whole part are parsed to pence", () => {
  const expected: [string, number][] = [
    [".5", 50],
    [".01", 1],
    [" 0.10 ", 10],
    ["00.50", 50],
  ];
  for (const [pounds, pence] of expected) {
    const result = checkNewJob({ ...good, pounds });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.body.budgetPence, pence);
  }
});

test("amounts just above the limit and malformed amounts are rejected", () => {
  const rejected = ["50.01", "50.001", "1.001", "51", "-1", "1e2", ".", "1.", " 50.01 "];
  const result = checkNewJob({ ...good, pounds: rejected[0] });
  assert.deepEqual(result, { ok: false, errors: { pounds: "Enter an amount from £0 to £50." } });
  for (const pounds of rejected) {
    assert.equal(checkNewJob({ ...good, pounds }).ok, false, pounds);
  }
});

test("an amount too large to be a safe integer is rejected", () => {
  const result = checkNewJob({ ...good, pounds: "99999999999999999999" });
  assert.deepEqual(result, { ok: false, errors: { pounds: "Enter an amount from £0 to £50." } });
});

test("quotes, emoji and non-English letters are kept in title and ask", () => {
  const title = `  "Plan" — 'Q3' 🚀 東京  `;
  const ask = `  Résumé, naïve café — こんにちは 👍🏽  `;
  const result = checkNewJob({ ...good, title, ask });
  assert.deepEqual(result, {
    ok: true,
    body: {
      title: `"Plan" — 'Q3' 🚀 東京`,
      lane: "research",
      ask: "Résumé, naïve café — こんにちは 👍🏽",
      budgetPence: 1250,
    },
  });
});

test("very long input is rejected rather than crashing", () => {
  const result = checkNewJob({ ...good, title: "t".repeat(100000), ask: "a".repeat(100000) });
  assert.deepEqual(result, {
    ok: false,
    errors: {
      title: "Keep the title under 120 characters.",
      ask: "Say what the job should do.",
    },
  });
});

test("all three invalid fields are reported together", () => {
  const result = checkNewJob({ title: " ", ask: "", lane: "build", pounds: "abc" });
  assert.deepEqual(result, {
    ok: false,
    errors: {
      title: "Give it a short title.",
      ask: "Say what the job should do.",
      pounds: "Enter an amount from £0 to £50.",
    },
  });
});

test("the same form gives the same answer twice and is not mutated", () => {
  const form: NewJobForm = { title: "  Build it  ", ask: "  Make the page.  ", lane: "build", pounds: " 7.05 " };
  const first = checkNewJob(form);
  const second = checkNewJob(form);
  assert.deepEqual(first, second);
  assert.deepEqual(form, { title: "  Build it  ", ask: "  Make the page.  ", lane: "build", pounds: " 7.05 " });
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.body.budgetPence, 705);
});

test("null, missing fields and arrays throw a TypeError", () => {
  assert.throws(() => checkNewJob(null as unknown as NewJobForm), TypeError);
  assert.throws(() => checkNewJob({ ...good, title: undefined } as unknown as NewJobForm), TypeError);
  assert.throws(() => checkNewJob([] as unknown as NewJobForm), TypeError);
});

test("a number where text is expected throws a TypeError", () => {
  assert.throws(() => checkNewJob({ ...good, pounds: 12 as unknown as string }), TypeError);
  assert.throws(() => checkNewJob({ ...good, ask: 5 as unknown as string }), TypeError);
});
