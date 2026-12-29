// A Workshop that is stuck or not honest cannot jam the link, or have a job called passed without a result.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { RecordStore } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { Dispatch } from "../src/jobs/dispatch.ts";
import { ANSWER_OVERSPENT, answerOf } from "../src/jobs/job-answer.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { tick } from "../src/jobs/runner.ts";
import type { RunnerDispatch } from "../src/jobs/runner.ts";
import { dispatchFor, runnerJobs } from "../src/jobs/runner-adapter.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { startRoute } from "../src/http/job-routes.ts";

const SETTINGS = { adapter: { research: "research-adapter", build: "build-adapter" }, adapterVersion: "1.63.0", models: ["local-model"], timeLimitSeconds: 900, now: new Date() };
type Reply = Awaited<ReturnType<RunnerDispatch["result"]>>;

async function twoJobs(state: "running" | "passed" | "failed", lastStep: string | null, reply: Reply) {
  const record = new RecordStore({ path: ":memory:" });
  const jobs = new JobStore(record.db);
  const d = { jobs, approvals: new ApprovalStore(record.db), steps: new StepStore(record.db), record };
  const sourceId = record.addSource({ kind: "conversation", title: "Said in AGNTI" });
  const item = record.save({ kind: "note", text: "The roof was repaired in May.", origin: "said", sourceId }).id;
  const make = (): string => (startRoute(d, { title: "Roof", lane: "research", ask: "When?", budgetPence: 0, items: [item], itemsPublic: true }, new Date()).body as { job: { id: string } }).job.id;
  const first = make();
  const second = make();
  const now = { state: "running" as typeof state, lastStep: null as string | null };
  const workshop: RunnerDispatch = { start: async () => {}, status: async () => ({ ...now }), result: async () => reply, stop: async () => { throw new Error("no answer"); } };
  const go = () => tick(runnerJobs(jobs, record), workshop, (j) => dispatchFor(jobs, record, j.id, SETTINGS));
  await go();
  Object.assign(now, { state, lastStep });
  const lines = await go();
  return { record, jobs, steps: d.steps, first, second, lines, go };
}

test("a state of passed with no result is not a pass", async () => {
  const t = await twoJobs("passed", null, null);
  const job = t.jobs.get(t.first)!;
  assert.deepEqual([job.status, job.verdict], ["failed", "the job runner said passed but sent no result"]);
  assert.equal(answerOf(t.record, t.first), null);
  t.record.close();
});

test("a spend that cannot be read fails that job alone, and the next one is sent", async () => {
  for (const pence of [-1, 0.5, 1e300, 2 ** 63, Number.NaN]) {
    const t = await twoJobs("passed", null, { verdict: "passed", reasons: [], pence, output: "words" });
    const job = t.jobs.get(t.first)!;
    assert.deepEqual([job.status, job.verdict, job.spentPence], ["failed", "the job runner sent a spend that cannot be read", 0], String(pence));
    assert.equal(answerOf(t.record, t.first), null);
    assert.equal(t.jobs.get(t.second)!.status, "running", String(pence));
    t.record.close();
  }
});

test("a job that spent more than it was allowed is not passed and its answer is not kept", async () => {
  const t = await twoJobs("passed", null, { verdict: "passed", reasons: [], pence: 999, output: "words" });
  const job = t.jobs.get(t.first)!;
  assert.deepEqual([job.status, job.spentPence], ["failed", 999]);
  assert.ok(job.verdict!.endsWith(ANSWER_OVERSPENT));
  assert.equal(answerOf(t.record, t.first), null);
  t.record.close();
});

test("a step is one plain line, whatever the workshop sends", async () => {
  const odd = await twoJobs("running", "\u0000a\nlink: job-x: passed\u001b[2J", null);
  assert.equal(odd.steps.forJob(odd.first).at(-1)!.line, "a link: job-x: passed [2J");
  assert.ok(odd.lines.every((l) => !/[\u0000-\u001f]/.test(l)));
  assert.deepEqual((await odd.go()).length, 1);
  odd.record.close();
  const empty = await twoJobs("running", "\u0000\u0000", null);
  assert.equal(empty.jobs.get(empty.first)!.lastStep, "Sent to the job runner: 1 item, no web, no tools, may spend £0.00");
  empty.record.close();
  const long = await twoJobs("running", "x".repeat(100_000), null);
  assert.equal(long.jobs.get(long.first)!.lastStep!.length, 200);
  long.record.close();
});

test("a stop the workshop did not confirm says so", async () => {
  const t = await twoJobs("running", null, null);
  t.jobs.stopping(t.first);
  await t.go();
  const job = t.jobs.get(t.first)!;
  assert.deepEqual([job.status, job.verdict], ["failed", "the stop was not verified: no answer"]);
  t.record.close();
});

test("a stop is given longer than the ten seconds every other call has", { timeout: 30_000 }, async () => {
  const slow = createServer((_req, res) => { setTimeout(() => { res.writeHead(202); res.end("{}"); }, 11_000); });
  await new Promise<void>((r) => slow.listen(0, "127.0.0.1", () => r()));
  try {
    await new Dispatch({ baseUrl: `http://127.0.0.1:${(slow.address() as AddressInfo).port}`, token: "t".repeat(24) }).stop("job-20261228-1500-abcdef");
  } finally {
    slow.closeAllConnections();
    slow.close();
  }
});

test("the workshop's reasons are one plain line, never long, and never empty because of a null", async () => {
  const t = await twoJobs("failed", null, { verdict: "failed", reasons: [`\u0000first\nlink: job-x: passed\u001b[2J${"y".repeat(100_000)}`], pence: 0, output: "" });
  const verdict = t.jobs.get(t.first)!.verdict!;
  assert.ok(verdict.startsWith("first link: job-x: passed [2Jyyy"), verdict.slice(0, 60));
  assert.equal(verdict.length, 2000);
  t.record.close();
});

test("a stop that was not verified names what the helper says was left", async () => {
  const left = "stop failed: the stop was not verified: file: 1 (first 1: /private/tmp/left)";
  const helper = createServer((_req, res) => { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: left })); });
  await new Promise<void>((r) => helper.listen(0, "127.0.0.1", () => r()));
  try {
    const d = new Dispatch({ baseUrl: `http://127.0.0.1:${(helper.address() as AddressInfo).port}`, token: "t".repeat(24) });
    await assert.rejects(d.stop("job-20261228-1500-abcdef"), (e: Error) => e.message.endsWith(left));
  } finally {
    helper.closeAllConnections();
    helper.close();
  }
});
