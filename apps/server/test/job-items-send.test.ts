// Sending a job that was given items, and settling it: the manifest it carries, the last check before
// anything leaves the Record machine, and what is kept when it finishes. The Workshop here is a fake
// that records exactly what it was sent; job-items-engine.test.ts uses the helper's real runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkManifest } from "../../../packages/shared/src/manifest.ts";
import { RecordStore } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { firstJobManifest } from "../src/jobs/first-job.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import type { Job } from "../src/jobs/jobs.ts";
import { ANSWER_EMPTY, ANSWER_TOO_LONG, answerOf, keepAnswer } from "../src/jobs/job-answer.ts";
import { fileNameFor, itemOfFileName } from "../src/jobs/job-files.ts";
import { manifestFor } from "../src/jobs/manifest-for.ts";
import { NotSent, tick } from "../src/jobs/runner.ts";
import type { RunnerDispatch, RunnerFile } from "../src/jobs/runner.ts";
import { dispatchFor, makeDispatchInput, runnerJobs } from "../src/jobs/runner-adapter.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { jobDetail, startRoute } from "../src/http/job-routes.ts";

const NOW = new Date("2026-12-28T15:00:00.000Z");
const SETTINGS = {
  adapter: { research: "research-adapter", build: "build-adapter" },
  adapterVersion: "1.63.0",
  models: ["local-model"],
  timeLimitSeconds: 900,
  now: NOW,
};
const SECRET_WORDS = "The alarm code is in the blue tin.";
const ANSWER = 'The roof is done.\n\n- The roof was repaired in May. [1]\n\nSources:\n1. item-1.md: "repaired in May"';

type Sent = { manifest: object; prompt: string; files?: RunnerFile[] };

class FakeWorkshop implements RunnerDispatch {
  sent: Sent[] = [];
  /** Every word that crossed to the workshop, as one text. */
  wire = "";
  state: "running" | "passed" | "failed" | "stopped" = "running";
  lastStep: string | null = null;
  reply: { verdict: string; reasons: string[]; pence: number; output?: string } | null = null;
  startError: Error | null = null;

  async start(manifest: object, prompt: string, files?: RunnerFile[]) {
    this.wire += JSON.stringify({ manifest, prompt, files });
    if (this.startError) throw this.startError;
    this.sent.push(files === undefined ? { manifest, prompt } : { manifest, prompt, files });
  }
  async status(id: string) {
    this.wire += id;
    return { state: this.state, lastStep: this.lastStep };
  }
  async result(id: string) {
    this.wire += id;
    return this.reply;
  }
  async stop(id: string) {
    this.wire += id;
  }
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-items-send-"));
  let at = NOW.getTime();
  const now = () => new Date((at += 1000)).toISOString();
  const record = new RecordStore({ path: join(dir, "record.sqlite"), now });
  const jobs = new JobStore(record.db, now);
  const approvals = new ApprovalStore(record.db, now);
  const steps = new StepStore(record.db, now);
  const source = record.addSource({ kind: "conversation", title: "Said in AGNTI" });
  const note = (text: string, confidential = false) =>
    record.save({ kind: "note", text, origin: "said", sourceId: source, confidential }).id;
  const d = { jobs, approvals, steps, record };
  const workshop = new FakeWorkshop();
  const make = (job: { id: string }) => dispatchFor(jobs, record, job.id, SETTINGS);
  return {
    record, jobs, steps, source, note, d, workshop,
    start(items: number[], ask = "What is left to do on the house?"): string {
      const r = startRoute(d, { title: "House", lane: "research", ask, budgetPence: 0, items, itemsPublic: true }, NOW);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return (r.body as { job: { id: string } }).job.id;
    },
    tick: () => tick(runnerJobs(jobs, record), workshop, make),
    lines: (id: string) => steps.forJob(id).map((s) => s.line),
    count: (table: "records" | "sources") => Number((record.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n),
    done: () => { record.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}

test("the manifest for a job given items is the first job's: the gateway door only, no tools, no authority, a budget of 0", () => {
  const job = { id: "job-20261228-1500-abcdef", lane: "research" as const, budgetPence: 0, fromItems: true };
  const m = manifestFor(job, { adapter: "research-adapter", adapterVersion: "1.63.0", models: ["local-model"], timeLimitSeconds: 900, now: NOW });
  assert.equal(checkManifest(m).ok, true);
  assert.equal(m.environment.network, "gateway", "no web search");
  assert.deepEqual(m.authority.tools, [], "no tools");
  assert.deepEqual(m.authority, { read: [], write: [], tools: [], mayAskFor: [] });
  assert.deepEqual(m.budget, { currency: "GBP", limitMinor: 0 });
  assert.deepEqual(m.modelRoute, { allowedModels: ["local-model"] });

  // The same manifest first-job.ts sends, but for the deadline (the server allows ten minutes, the command five).
  const first = firstJobManifest({ jobId: job.id, adapter: "research-adapter", version: "1.63.0", models: ["local-model"], timeLimitSeconds: 900, now: NOW });
  assert.deepEqual({ ...m, deadline: "" }, { ...first, deadline: "" });

  // It cannot be made with a budget, or for a build job.
  assert.throws(() => manifestFor({ ...job, budgetPence: 1 }, { ...SETTINGS, adapter: "research-adapter" }), /spends nothing/);
  assert.throws(() => manifestFor({ ...job, lane: "build" }, { ...SETTINGS, adapter: "research-adapter" }), /only a research job/);

  // A research job that was given nothing keeps the manifest it always had (web research, not run today).
  const old = manifestFor({ id: job.id, lane: "research", budgetPence: 0 }, { ...SETTINGS, adapter: "research-adapter" });
  assert.equal(old.environment.network, "gateway-and-search");
});

test("what is sent for a job given items: the question alone on one line, the files, and a note of what left", () => {
  const job = { id: "job-20261228-1500-abcdef", title: "House", lane: "research", ask: "  What is left to do?\nAnd by when?", budgetPence: 0 } as Job;
  const files = [{ name: "item-1.md", text: "The roof was repaired in May." }];
  const input = makeDispatchInput(job, SETTINGS, files);
  assert.equal(input.prompt, "What is left to do? And by when?");
  assert.deepEqual(input.files, files);
  assert.equal((input.manifest as { environment: { network: string } }).environment.network, "gateway");
  // Without files the same job is the old kind, with the web research prompt.
  const old = makeDispatchInput(job, SETTINGS);
  assert.equal(old.files, undefined);
  assert.match(old.prompt, /^# Research/);
  assert.equal(fileNameFor(12), "item-12.md");
  assert.equal(itemOfFileName("item-12.md"), 12);
  assert.equal(itemOfFileName("item-0.md"), null);
  assert.equal(itemOfFileName("notes.md"), null);
});

test("a queued job given items is sent with its files, read from the record at that moment", async () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    const secret = t.note(SECRET_WORDS, true);
    const b = t.note("The boiler has about five years left.");
    const id = t.start([a, b]);
    assert.equal(t.workshop.sent.length, 0, "making the job sends nothing");

    const lines = await t.tick();
    assert.deepEqual(lines, [`${id}: started`]);
    assert.equal(t.workshop.sent.length, 1);
    const sent = t.workshop.sent[0];
    assert.deepEqual(sent.files, [
      { name: `item-${a}.md`, text: "The roof was repaired in May." },
      { name: `item-${b}.md`, text: "The boiler has about five years left." },
    ]);
    assert.equal(sent.prompt, "What is left to do on the house?");
    const m = sent.manifest as { jobId: string; environment: { network: string }; authority: { tools: unknown[] }; budget: { limitMinor: number } };
    assert.equal(m.jobId, id);
    assert.equal(m.environment.network, "gateway");
    assert.deepEqual(m.authority.tools, []);
    assert.equal(m.budget.limitMinor, 0);
    assert.equal(t.workshop.wire.includes("blue tin"), false, "a confidential item is in nothing that crossed");
    assert.ok(secret > 0);
    assert.equal(t.jobs.get(id)!.status, "running");
    assert.deepEqual(t.lines(id), [
      `Given 2 items you said are public: ${a}, ${b}`,
      "Sent to the job runner: 2 items, no web, no tools, may spend £0.00",
    ]);
  } finally {
    t.done();
  }
});

test("an item above the open level is refused at the last moment, before anything is sent", async () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    const secret = t.note(SECRET_WORDS, true);
    // As if a fault elsewhere had let a confidential item onto a job: the row is written directly.
    t.jobs.create({ id: "job-20261228-1500-leak22", title: "House", lane: "research", ask: "What is left?", budgetPence: 0, givenItems: [a, secret] });

    const lines = await t.tick();
    const reason = `not sent: item ${secret} is confidential: a confidential item never leaves this machine`;
    assert.deepEqual(lines, [`job-20261228-1500-leak22: failed: ${reason}`]);
    assert.equal(t.workshop.sent.length, 0);
    assert.equal(t.workshop.wire, "", "the workshop was never called: not even the open item was sent");
    const job = t.jobs.get("job-20261228-1500-leak22")!;
    assert.equal(job.status, "failed");
    assert.equal(job.verdict, reason);
    assert.equal(job.startedAt, null, "it never started");
    assert.equal(lines.join("\n").includes("blue tin"), false);
  } finally {
    t.done();
  }
});

test("an item replaced or taken back after the job was made stops the job; the newer words are not sent in its place", async () => {
  const t = open();
  try {
    const a = t.note("The boiler has two years left.");
    const b = t.note("A slip of the thumb.");
    const first = t.start([a]);
    t.record.supersede(a, { kind: "note", text: "The boiler has five years left.", origin: "said", sourceId: t.source });
    await t.tick();
    assert.equal(t.jobs.get(first)!.status, "failed");
    assert.equal(t.jobs.get(first)!.verdict, `not sent: item ${a} has been replaced by a newer version: choose the current one`);

    const second = t.start([b]);
    assert.equal(t.record.retract(b, 300), true);
    await t.tick();
    assert.equal(t.jobs.get(second)!.verdict, `not sent: item ${b} was taken back: it cannot be sent`);
    assert.equal(t.workshop.wire, "");

    // A list that cannot be read is a refusal too, never "this job was given nothing".
    assert.throws(() => dispatchFor(t.jobs, t.record, "job-none", SETTINGS), /no job job-none/);
    t.record.db.prepare("INSERT INTO jobs (id, title, lane, status, budget_pence, created_at, given_items) VALUES ('job-20261228-1500-brokn2', 't', 'research', 'queued', 0, ?, '[1,')").run(NOW.toISOString());
    assert.throws(() => dispatchFor(t.jobs, t.record, "job-20261228-1500-brokn2", SETTINGS), (e: unknown) => e instanceof NotSent && /cannot be read/.test(e.message));
    t.record.db.prepare("INSERT INTO jobs (id, title, lane, status, budget_pence, created_at, given_items) VALUES ('job-20261228-1500-budgt2', 't', 'research', 'queued', 5, ?, ?)").run(NOW.toISOString(), `[${a}]`);
    assert.throws(() => dispatchFor(t.jobs, t.record, "job-20261228-1500-budgt2", SETTINGS), (e: unknown) => e instanceof NotSent && /spends nothing/.test(e.message));
  } finally {
    t.done();
  }
});

test("a passed job's answer is kept as one item with the job as its source", async () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    const id = t.start([a]);
    await t.tick();
    const before = t.count("records");
    t.workshop.state = "passed";
    t.workshop.lastStep = "checked: passed";
    t.workshop.reply = { verdict: "passed", reasons: [], pence: 0, output: ANSWER };

    const lines = await t.tick();
    const kept = answerOf(t.record, id)!;
    assert.deepEqual(lines, [`${id}: step: checked: passed`, `${id}: answer kept as item ${kept.id}`, `${id}: passed`]);
    assert.equal(t.count("records"), before + 1);
    assert.equal(kept.text, ANSWER);
    assert.equal(kept.kind, "note");
    assert.equal(kept.origin, "inferred", "a model wrote it: it is not what the owner said, and its claims are not checked facts");
    assert.equal(kept.confidential, false);
    assert.deepEqual(
      { kind: kept.source.kind, title: kept.source.title, locator: kept.source.locator },
      { kind: "job", title: "Job: House", locator: `job:${id}` },
    );
    assert.equal(typeof kept.source.contentHash, "string");

    const job = t.jobs.get(id)!;
    assert.equal(job.status, "passed");
    assert.equal(job.lastStep, `Kept the checked answer in the record as item ${kept.id}`);
    const detail = jobDetail(t.d, id).body as { job: { result?: string }; answerItemId: number | null };
    assert.equal(detail.job.result, ANSWER);
    assert.equal(detail.answerItemId, kept.id);

    // Asked again for the same job, nothing new is kept.
    assert.equal(keepAnswer(t.record, t.jobs, id, "Something else entirely."), kept.id);
    assert.equal(t.count("records"), before + 1);
    assert.equal(answerOf(t.record, id)!.text, ANSWER);
    // And the record's own rules hold for it: it cannot be changed or deleted.
    assert.throws(() => t.record.db.prepare("DELETE FROM records WHERE id = ?").run(kept.id), /never deleted/);
    assert.throws(() => t.record.db.prepare("UPDATE records SET text = 'x' WHERE id = ?").run(kept.id), /does not change/);
  } finally {
    t.done();
  }
});

test("a failed job's answer is not kept, whatever the workshop sent back with it", async () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    const cases: [FakeWorkshop["state"], string, string][] = [
      ["failed", "failed", "source 1 quote does not appear in its page"],
      ["stopped", "failed", "stopped"],
      // The workshop's state and its verdict must both say passed, exactly.
      ["failed", "passed", "the job runner's state and its verdict did not agree"],
      ["passed", "Passed", "the job runner's state and its verdict did not agree"],
      ["passed", "needs-you", "the job runner's state and its verdict did not agree"],
      ["passed", "failed", "the job runner's state and its verdict did not agree"],
    ];
    for (const [state, verdict, expected] of cases) {
      const id = t.start([a]);
      await t.tick();
      const records = t.count("records");
      const sources = t.count("sources");
      t.workshop.state = state;
      t.workshop.reply = { verdict, reasons: expected === "the job runner's state and its verdict did not agree" ? [] : [expected], pence: 0, output: "A confident answer that was not checked." };
      await t.tick();
      const job = t.jobs.get(id)!;
      assert.equal(job.status, "failed", `${state}/${verdict}`);
      assert.equal(job.verdict, expected, `${state}/${verdict}`);
      assert.equal(answerOf(t.record, id), null);
      assert.equal(t.count("records"), records, "no item was added");
      assert.equal(t.count("sources"), sources, "and no source");
      const detail = jobDetail(t.d, id).body as { job: Record<string, unknown>; answerItemId: unknown };
      assert.equal("result" in detail.job, false);
      assert.equal(detail.answerItemId, null);
      t.workshop.state = "running";
      t.workshop.reply = null;
    }
  } finally {
    t.done();
  }
});

test("a passed check with nothing to keep is not called passed", async () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    for (const [output, why] of [["  \n ", ANSWER_EMPTY], [undefined, ANSWER_EMPTY], ["x".repeat(20_001), ANSWER_TOO_LONG]] as const) {
      const id = t.start([a]);
      await t.tick();
      t.workshop.state = "passed";
      t.workshop.reply = { verdict: "passed", reasons: [], pence: 0, ...(output === undefined ? {} : { output }) };
      await t.tick();
      const job = t.jobs.get(id)!;
      assert.equal(job.status, "failed");
      assert.equal(job.verdict, `the check passed but the answer was not kept in the record: ${why}`);
      assert.equal(answerOf(t.record, id), null);
      t.workshop.state = "running";
      t.workshop.reply = null;
    }
    // Characters that are not text are dropped; the words are kept.
    const id = t.start([a]);
    await t.tick();
    t.workshop.state = "passed";
    t.workshop.reply = { verdict: "passed", reasons: [], pence: 0, output: "The roof\u0000 is\u001b[31m done.\n" };
    await t.tick();
    assert.equal(answerOf(t.record, id)!.text, "The roof is[31m done.");
  } finally {
    t.done();
  }
});

test("a passed job that was given nothing keeps no item: no check this server knows of stands behind it", async () => {
  const t = open();
  try {
    t.jobs.create({ id: "job-20261228-1500-plain2", title: "Suppliers", lane: "research", ask: "Find three.", budgetPence: 0 });
    await t.tick();
    assert.equal(t.workshop.sent[0].files, undefined);
    assert.equal((t.workshop.sent[0].manifest as { environment: { network: string } }).environment.network, "gateway-and-search");
    const records = t.count("records");
    t.workshop.state = "passed";
    t.workshop.reply = { verdict: "passed", reasons: ["done"], pence: 0, output: "dry run: 300 characters of prompt" };
    await t.tick();
    assert.equal(t.jobs.get("job-20261228-1500-plain2")!.status, "passed");
    assert.equal(t.count("records"), records);
    assert.equal(keepAnswer(t.record, t.jobs, "job-20261228-1500-plain2", "anything"), null);
    assert.deepEqual(Object.keys(jobDetail(t.d, "job-20261228-1500-plain2").body).sort(), ["approvals", "job", "steps"]);
  } finally {
    t.done();
  }
});

test("the workshop's empty first report is no step, and a line it repeats is kept once", async () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    const id = t.start([a]);
    await t.tick();
    // Until a job's first step the helper reports an empty line. Before this change that stopped every tick.
    t.workshop.lastStep = "";
    assert.deepEqual(await t.tick(), []);
    t.workshop.lastStep = "   ";
    assert.deepEqual(await t.tick(), []);
    t.workshop.lastStep = "the engine started";
    await t.tick();
    await t.tick();
    await t.tick();
    t.workshop.lastStep = "writing the answer";
    await t.tick();
    await t.tick();
    assert.deepEqual(t.lines(id).slice(2), ["the engine started", "writing the answer"]);
    assert.equal(t.jobs.get(id)!.status, "running");
  } finally {
    t.done();
  }
});

test("a door that answers no is reported as a refusal, not as a workshop that could not be reached", async () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    const id = t.start([a]);
    t.workshop.startError = Object.assign(new Error("helper rejected the request (HTTP 400): files: send 1 to 10 files"), { kind: "rejected" });
    await t.tick();
    assert.equal(t.jobs.get(id)!.verdict, "the job runner refused the job: helper rejected the request (HTTP 400): files: send 1 to 10 files");

    const other = t.start([a]);
    t.workshop.startError = Object.assign(new Error("helper is unreachable"), { kind: "unreachable" });
    await t.tick();
    assert.equal(t.jobs.get(other)!.verdict, "the job runner could not be reached: helper is unreachable");
    assert.equal(t.jobs.get(other)!.status, "failed");
    assert.equal(answerOf(t.record, other), null);
  } finally {
    t.done();
  }
});

test("any other fault while a job's input is made still stops the tick and leaves the job queued, as before", async () => {
  const t = open();
  try {
    t.jobs.create({ id: "job-20261228-1500-fault2", title: "t", lane: "research", budgetPence: 0 });
    await assert.rejects(
      tick(runnerJobs(t.jobs, t.record), t.workshop, () => { throw new Error("a fault in the settings"); }),
      /a fault in the settings/,
    );
    assert.equal(t.jobs.get("job-20261228-1500-fault2")!.status, "queued");
  } finally {
    t.done();
  }
});
