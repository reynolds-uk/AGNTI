import test from "node:test";
import assert from "node:assert/strict";
import { checkNewJob, newJobCapLine } from "../src/new-job-model.ts";

const good = { title: "Check the plan", ask: "Summarise the open questions.", lane: "build" as const, pounds: "12.5" };

test("a good form becomes the request body", () => {
  const result = checkNewJob({ ...good, title: "  Check the plan  ", ask: "  Summarise the open questions.  " });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.body, {
    title: "Check the plan",
    lane: "build",
    ask: "Summarise the open questions.",
    budgetPence: 1250,
  });
});

test("empty pounds means no budget", () => {
  for (const pounds of ["", "   "]) {
    const result = checkNewJob({ ...good, pounds });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.body.budgetPence, 0);
  }
});

test("pounds are parsed to whole pence", () => {
  const cases: [string, number][] = [["12.5", 1250], ["0.1", 10], ["50", 5000], ["50.00", 5000], ["0", 0]];
  for (const [pounds, pence] of cases) {
    const result = checkNewJob({ ...good, pounds });
    assert.equal(result.ok, true, pounds);
    if (result.ok) assert.equal(result.body.budgetPence, pence, pounds);
  }
});

test("amounts outside £0 to £50 or with too many decimals are refused", () => {
  for (const pounds of ["50.01", "-1", "1.234", "abc"]) {
    const result = checkNewJob({ ...good, pounds });
    assert.equal(result.ok, false, pounds);
    if (!result.ok) assert.equal(result.errors.pounds, "Enter an amount from £0 to £50.", pounds);
  }
});

test("the spend cap is written in plain money", () => {
  assert.equal(newJobCapLine(""), "Stops at £0.00.");
  assert.equal(newJobCapLine("0"), "Stops at £0.00.");
  assert.equal(newJobCapLine("12.5"), "Stops at £12.50.");
  assert.equal(newJobCapLine(" 50 "), "Stops at £50.00.");
  for (const bad of ["50.01", "-1", "abc"]) {
    assert.equal(newJobCapLine(bad), null, bad);
  }
  assert.equal(newJobCapLine(12 as unknown as string), null);
});

test("text errors are reported", () => {
  const emptyTitle = checkNewJob({ ...good, title: "   " });
  assert.equal(emptyTitle.ok, false);
  if (!emptyTitle.ok) assert.equal(emptyTitle.errors.title, "Give it a short title.");

  const longTitle = checkNewJob({ ...good, title: "x".repeat(121) });
  assert.equal(longTitle.ok, false);
  if (!longTitle.ok) assert.equal(longTitle.errors.title, "Keep the title under 120 characters.");

  const emptyAsk = checkNewJob({ ...good, ask: "  " });
  assert.equal(emptyAsk.ok, false);
  if (!emptyAsk.ok) assert.equal(emptyAsk.errors.ask, "Say what the job should do.");

  const longAsk = checkNewJob({ ...good, ask: "x".repeat(4001) });
  assert.equal(longAsk.ok, false);
  if (!longAsk.ok) assert.equal(longAsk.errors.ask, "Say what the job should do.");
});

test("research on the web asks for a question alone, and carries no note even when some were chosen", () => {
  const note = { id: 4, title: "t", kindWords: "Note", chars: 5, problem: null };
  const form = { title: "", ask: "What does a heat pump cost?", lane: "research" as const, pounds: "", reads: "web" as const, notes: [note], notesPublic: true };
  assert.deepEqual(checkNewJob(form), { ok: true, body: { title: "What does a heat pump cost?", lane: "research", ask: "What does a heat pump cost?", budgetPence: 0, web: true } });
  assert.equal(checkNewJob({ ...form, ask: "" }).ok, false);
  const { reads: _reads, ...left } = form;
  const notes = checkNewJob(left);
  assert.ok(notes.ok && notes.body.web === undefined && notes.body.items?.length === 1, "without that choice it reads notes");
});
