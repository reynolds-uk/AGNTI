// A research job that reads the web: what is asked for, what leaves this machine, and what is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { WEB_NOT_ITEMS, WEB_NO_SPEND, WEB_QUESTION, WEB_RESEARCH_ONLY, WEB_TRUE, checkStart, startJob } from "../src/jobs/start.ts";
import { WEB_CHOSEN_LINE, WEB_SENT_LINE } from "../src/jobs/job-files.ts";
import { answerOf } from "../src/jobs/job-answer.ts";
import { dispatchFor, runnerJobs } from "../src/jobs/runner-adapter.ts";
import { tick } from "../src/jobs/runner.ts";
import { Dispatch } from "../src/jobs/dispatch.ts";
import { jobDetail, startRoute } from "../src/http/job-routes.ts";

const NOW = new Date("2026-12-28T21:00:00.000Z");
const ASK = { title: "Pumps", lane: "research", ask: "What does a heat pump cost?", budgetPence: 0, web: true };
const ANSWER = 'About £9,000.\n\n- It costs that. [1]\n\nSources:\n1. What it costs, https://pumps.example.org/cost: "about nine thousand pounds"';
const SETTINGS = { adapter: { research: "research-adapter", build: "build-adapter" }, adapterVersion: "1.63.0", models: ["local-model"], timeLimitSeconds: 900, now: NOW };

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-web-"));
  const record = new RecordStore({ path: join(dir, "record.sqlite") });
  const jobs = new JobStore(record.db);
  const steps = new StepStore(record.db);
  const d = { jobs, approvals: new ApprovalStore(record.db), steps, record };
  const sent: unknown[][] = [];
  const workshop = {
    state: "running" as "running" | "passed" | "failed",
    async start(...args: unknown[]) { sent.push(args); },
    async status() { return { state: this.state, lastStep: null }; },
    async result() { return { verdict: this.state, reasons: [], pence: 0, output: ANSWER }; },
    async stop() {},
  };
  return { record, jobs, steps, d, sent, workshop, tick: () => tick(runnerJobs(jobs, record), workshop, (j) => dispatchFor(jobs, record, j.id, SETTINGS)), done: () => { record.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test("the web is asked for by name, for research at £0, and never with items", () => {
  assert.deepEqual(checkStart({ ...ASK, ask: " What? " }), { ok: true, input: { title: "Pumps", lane: "research", ask: "What?", budgetPence: 0, web: true } });
  for (const [over, error] of [
    [{ web: false }, WEB_TRUE], [{ web: "yes" }, WEB_TRUE], [{ lane: "build" }, WEB_RESEARCH_ONLY], [{ items: [1], itemsPublic: true }, WEB_NOT_ITEMS], [{ itemsPublic: true }, WEB_NOT_ITEMS],
    [{ budgetPence: 1 }, WEB_NO_SPEND], [{ ask: "One\ntwo" }, WEB_QUESTION], [{ ask: "x".repeat(501) }, WEB_QUESTION], [{ ask: "  " }, WEB_QUESTION],
  ] as const) assert.deepEqual(checkStart({ ...ASK, ...over }), { ok: false, error }, JSON.stringify(over));
});

test("only the question leaves; the answer that passed is kept, with the pages it names", async () => {
  const t = open();
  try {
    t.record.save({ kind: "note", text: "The spare key is in the blue tin.", origin: "said", sourceId: t.record.addSource({ kind: "conversation", title: "Said" }), confidential: false });
    const r = startRoute(t.d, ASK, NOW);
    assert.equal(r.status, 201);
    const id = (r.body as { job: { id: string } }).job.id;
    await t.tick();
    assert.equal(t.sent.length, 1);
    const [manifest, prompt, files, web] = t.sent[0] as [any, string, unknown, unknown];
    assert.deepEqual([prompt, files, web], ["What does a heat pump cost?", undefined, true]);
    assert.equal(manifest.environment.network, "gateway", "the job itself is given no way to search");
    assert.deepEqual(manifest.authority, { read: [], write: [], tools: [], mayAskFor: [] });
    assert.equal(manifest.budget.limitMinor, 0);
    assert.doesNotMatch(JSON.stringify(t.sent), /blue tin/);
    assert.deepEqual(t.steps.forJob(id).map((s) => s.line), [WEB_CHOSEN_LINE, WEB_SENT_LINE]);
    t.workshop.state = "passed";
    await t.tick();
    const detail = jobDetail(t.d, id).body as any;
    assert.equal(detail.web, true);
    assert.equal(detail.given, undefined);
    assert.equal(detail.job.result, ANSWER);
    assert.equal(detail.answerItemId, answerOf(t.record, id)!.id);
    assert.equal(answerOf(t.record, id)!.origin, "inferred");
    assert.throws(() => t.record.db.prepare("UPDATE jobs SET reads_web = 0 WHERE id = ?").run(id), /does not change/);
  } finally { t.done(); }
});

test("a job made without that choice is never sent to the web, and one that failed keeps nothing", async () => {
  const t = open();
  try {
    t.jobs.create({ id: "job-20261228-2100-plain2", title: "Old", lane: "research", ask: "Find three.", budgetPence: 0 });
    await t.tick();
    assert.equal(t.sent[0][3], undefined);
    t.workshop.state = "failed";
    await t.tick();
    const { web: _web, ...plain } = ASK;
    assert.throws(() => t.jobs.create({ id: "job-20261228-2100-both22", title: "t", lane: "research", budgetPence: 0, givenItems: [1], readsWeb: true }), /never both/);
    assert.throws(() => startJob(t.jobs, t.d.approvals, { ...plain, lane: "research", budgetPence: 5, web: true }, NOW), /spends nothing/);
    const id = (startRoute(t.d, ASK, NOW).body as { job: { id: string } }).job.id;
    t.workshop.state = "running";
    await t.tick();
    t.workshop.state = "failed";
    await t.tick();
    assert.equal(t.jobs.get(id)!.status, "failed");
    assert.equal(answerOf(t.record, id), null);
  } finally { t.done(); }
});

test("the link says web only when the job reads it", async () => {
  const bodies: unknown[] = [];
  const d = new Dispatch({ baseUrl: "https://workshop.example.org", token: "t".repeat(24) }, async (_u, init) => { bodies.push(JSON.parse(String(init?.body))); return new Response("", { status: 202 }); });
  await d.start({}, "q");
  await d.start({}, "q", undefined, true);
  await d.start({}, "q", [{ name: "a", text: "b" }]);
  assert.deepEqual(bodies, [{ manifest: {}, prompt: "q" }, { manifest: {}, prompt: "q", web: true }, { manifest: {}, prompt: "q", files: [{ name: "a", text: "b" }] }]);
});
