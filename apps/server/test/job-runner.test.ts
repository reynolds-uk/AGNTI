import { test } from "node:test";
import assert from "node:assert/strict";
import { ANSWERS_STEP, SILENT_STEP, tick } from "../src/jobs/runner.ts";
import type { RunnerDispatch, RunnerJobs } from "../src/jobs/runner.ts";

type QueuedJob = { id: string; title: string; lane: "research" | "build"; budgetPence: number };
type StepState = { state: "running" | "passed" | "failed" | "stopped"; lastStep: string | null };
type ResultState = { verdict: "passed" | "failed"; reasons: string[]; pence: number };

class FakeJobs implements RunnerJobs {
  queued: QueuedJob[];
  active: { id: string; status: string }[];
  started: string[] = [];
  steps: { id: string; line: string }[] = [];
  spends: { id: string; pence: number }[] = [];
  finished: { id: string; status: "passed" | "failed" | "stopped"; verdict: string | null }[] = [];

  constructor(queued: QueuedJob[] = [], active: { id: string; status: string }[] = []) {
    this.queued = queued.map((q) => ({ ...q }));
    this.active = active.map((a) => ({ ...a }));
  }

  listQueued() {
    return this.queued.map((q) => ({ ...q }));
  }

  start(id: string) {
    this.started.push(id);
    const i = this.queued.findIndex((q) => q.id === id);
    if (i >= 0) {
      this.queued.splice(i, 1);
      this.active.push({ id, status: "running" });
    }
  }

  step(id: string, line: string) {
    this.steps.push({ id, line });
  }

  spend(id: string, pence: number) {
    this.spends.push({ id, pence });
  }

  finish(id: string, status: "passed" | "failed" | "stopped", verdict: string | null) {
    this.finished.push({ id, status, verdict });
    const i = this.active.findIndex((a) => a.id === id);
    if (i >= 0) this.active.splice(i, 1);
  }

  running() {
    return this.active.map((a) => ({ ...a }));
  }
}

class FakeDispatch implements RunnerDispatch {
  started: { manifest: object; prompt: string }[] = [];
  stops: string[] = [];
  statuses = new Map<string, StepState>();
  results = new Map<string, ResultState>();
  startErrors = new Map<string, string>();
  statusErrors = new Map<string, string>();
  resultErrors = new Map<string, string>();
  stopErrors = new Map<string, string>();

  async start(manifest: object, prompt: string) {
    const id = (manifest as { jobId?: string }).jobId ?? "";
    const error = this.startErrors.get(id);
    if (error) throw new Error(error);
    this.started.push({ manifest, prompt });
  }

  async status(id: string) {
    const error = this.statusErrors.get(id);
    if (error) throw new Error(error);
    return this.statuses.get(id) ?? { state: "running", lastStep: null };
  }

  async result(id: string) {
    const error = this.resultErrors.get(id);
    if (error) throw new Error(error);
    return this.results.get(id) ?? null;
  }

  async stop(id: string) {
    const error = this.stopErrors.get(id);
    if (error) throw new Error(error);
    this.stops.push(id);
  }
}

function queued(id: string, title = id, lane: "research" | "build" = "research"): QueuedJob {
  return { id, title, lane, budgetPence: 500 };
}

function make(job: QueuedJob) {
  return { manifest: { jobId: job.id, title: job.title }, prompt: `Do ${job.title}` };
}

test("a queued job is started", async () => {
  const jobs = new FakeJobs([queued("j1", "Research suppliers")]);
  const dispatch = new FakeDispatch();

  const lines = await tick(jobs, dispatch, make);

  assert.deepEqual(jobs.started, ["j1"]);
  assert.equal(dispatch.started.length, 1);
  assert.deepEqual(dispatch.started[0].manifest, { jobId: "j1", title: "Research suppliers" });
  assert.equal(dispatch.started[0].prompt, "Do Research suppliers");
  assert.ok(lines.some((line) => line.includes("j1")));
});

test("a running job's step is copied", async () => {
  const jobs = new FakeJobs([], [{ id: "j1", status: "running" }]);
  const dispatch = new FakeDispatch();
  dispatch.statuses.set("j1", { state: "running", lastStep: "Reading the first page" });

  const lines = await tick(jobs, dispatch, make);

  assert.deepEqual(jobs.steps, [{ id: "j1", line: "Reading the first page" }]);
  assert.equal(jobs.finished.length, 0);
  assert.equal(jobs.spends.length, 0);
  assert.ok(lines.some((line) => line.includes("Reading the first page")));
});

test("a finished job is settled with its spend and verdict", async () => {
  const jobs = new FakeJobs([], [{ id: "j1", status: "running" }]);
  const dispatch = new FakeDispatch();
  dispatch.statuses.set("j1", { state: "passed", lastStep: "Checking the result" });
  dispatch.results.set("j1", {
    verdict: "passed",
    reasons: ["Two suppliers found", "Price is good"],
    pence: 120,
  });

  await tick(jobs, dispatch, make);

  assert.deepEqual(jobs.steps, [{ id: "j1", line: "Checking the result" }]);
  assert.deepEqual(jobs.spends, [{ id: "j1", pence: 120 }]);
  assert.deepEqual(jobs.finished, [
    { id: "j1", status: "passed", verdict: "Two suppliers found; Price is good" },
  ]);
});

test("maxRunning is kept", async () => {
  const jobs = new FakeJobs([queued("q1"), queued("q2"), queued("q3")]);
  const dispatch = new FakeDispatch();

  await tick(jobs, dispatch, make, 2);

  assert.deepEqual(jobs.started, ["q1", "q2"]);
  assert.deepEqual(
    dispatch.started.map((s) => (s.manifest as { jobId: string }).jobId),
    ["q1", "q2"],
  );
  assert.deepEqual(jobs.listQueued().map((q) => q.id), ["q3"]);
});

test("a stopping job is stopped", async () => {
  const jobs = new FakeJobs([], [{ id: "j1", status: "stopping" }]);
  const dispatch = new FakeDispatch();

  await tick(jobs, dispatch, make);

  assert.deepEqual(dispatch.stops, ["j1"]);
  assert.deepEqual(jobs.finished, [{ id: "j1", status: "stopped", verdict: null }]);
});

test("one failing dispatch does not stop the others", async () => {
  const jobs = new FakeJobs([queued("q1"), queued("q2")]);
  const dispatch = new FakeDispatch();
  dispatch.startErrors.set("q1", "no route to the workshop");

  await tick(jobs, dispatch, make, 2);

  assert.deepEqual(jobs.finished, [
    { id: "q1", status: "failed", verdict: "the job runner could not be reached: no route to the workshop" },
  ]);
  assert.deepEqual(
    dispatch.started.map((s) => (s.manifest as { jobId: string }).jobId),
    ["q2"],
  );
  assert.deepEqual(jobs.started, ["q1", "q2"]);

  const runningJobs = new FakeJobs([], [
    { id: "r1", status: "running" },
    { id: "r2", status: "running" },
  ]);
  const second = new FakeDispatch();
  second.statusErrors.set("r1", "status timed out");
  second.statuses.set("r2", { state: "running", lastStep: "Working" });

  await tick(runningJobs, second, make, 2);

  assert.deepEqual(runningJobs.finished, [
    { id: "r1", status: "failed", verdict: "the job runner could not be reached: status timed out" },
  ]);
  assert.deepEqual(runningJobs.steps, [{ id: "r2", line: "Working" }]);
});

test("a running job outlives a moment of silence, and not a long one, and a no still fails it at once", async () => {
  const silent = (kind: string) => Object.assign(new Error("helper is unreachable"), { kind });
  let error: Error | null = silent("unreachable");
  let clock = 1000;
  const d = new FakeDispatch();
  const status = d.status.bind(d);
  d.status = async (id: string) => { if (error !== null) throw error; return status(id); };
  d.statuses.set("r1", { state: "running", lastStep: "Reading" });
  const jobs = new FakeJobs([{ id: "q1", title: "Next", lane: "research", budgetPence: 0 }], [{ id: "r1", status: "running" }]);
  const patience = { since: new Map<string, number>(), ms: 90_000, now: () => clock };
  const go = () => tick(jobs, d, make, 1, patience);

  await go();
  clock += 60_000;
  error = silent("timeout");
  await go();
  assert.deepEqual(jobs.finished, []);
  assert.deepEqual(jobs.started, [], "the job still holds its place");
  assert.deepEqual(jobs.steps, [{ id: "r1", line: SILENT_STEP }], "said once");

  error = null;
  await go();
  assert.equal(patience.since.size, 0, "an answer starts the count again");
  error = silent("unreachable");
  await go();
  clock += 89_999;
  await go();
  assert.deepEqual(jobs.finished, []);
  clock += 1;
  await go();
  assert.deepEqual(jobs.finished.map((f) => [f.id, f.status, f.verdict]), [["r1", "failed", "the job runner could not be reached: helper is unreachable"]]);

  const refused = new FakeJobs([], [{ id: "r2", status: "running" }]);
  error = silent("refused");
  await tick(refused, d, make, 1, patience);
  assert.equal(refused.finished.length, 1);
});

test("a finished job whose result is lost on the way is asked for again, and its answer is not lost", async () => {
  const d = new FakeDispatch();
  d.statuses.set("r1", { state: "passed", lastStep: "Checked" });
  d.results.set("r1", { verdict: "passed", reasons: [], pence: 0 });
  const result = d.result.bind(d);
  let lost = true;
  d.result = async (id: string) => { if (lost) throw Object.assign(new Error("helper connection was lost"), { kind: "unreachable" }); return result(id); };
  const jobs = new FakeJobs([], [{ id: "r1", status: "running" }]);
  const patience = { since: new Map<string, number>(), ms: 90_000, now: () => 5 };
  await tick(jobs, d, make, 1, patience);
  assert.deepEqual(jobs.finished, []);
  lost = false;
  await tick(jobs, d, make, 1, patience);
  assert.deepEqual(jobs.finished.map((f) => f.status), ["passed"]);
});

test("an answer after a long silence leaves the whole time for the result, and a result that never comes still ends", async () => {
  let clock = 0;
  let quiet = true;
  const lost = () => Object.assign(new Error("helper connection was lost"), { kind: "unreachable" });
  const d = new FakeDispatch();
  d.statuses.set("r1", { state: "passed", lastStep: null });
  const status = d.status.bind(d);
  d.status = async (id: string) => { if (quiet) throw lost(); return status(id); };
  d.result = async () => { throw lost(); };
  const jobs = new FakeJobs([], [{ id: "r1", status: "running" }]);
  const patience = { since: new Map<string, number>(), ms: 90_000, now: () => clock };
  const go = () => tick(jobs, d, make, 1, patience);
  await go();
  clock = 85_000;
  quiet = false;
  await go();
  clock = 95_000;
  await go();
  assert.deepEqual(jobs.finished, []);
  assert.ok(jobs.steps.some((x) => x.line === ANSWERS_STEP));
  clock = 175_000;
  await go();
  assert.deepEqual(jobs.finished.map((f) => f.status), ["failed"]);
  await go();
  assert.equal(patience.since.size, 0);
});

test("a stop pressed while the workshop is silent is tried again, and never called done without its answer", async () => {
  let clock = 0;
  let quiet = true;
  const d = new FakeDispatch();
  d.stop = async (id: string) => { if (quiet) throw Object.assign(new Error("helper is unreachable"), { kind: "unreachable" }); d.stops.push(id); };
  const jobs = new FakeJobs([{ id: "q1", title: "Next", lane: "research", budgetPence: 0 }], [{ id: "r1", status: "stopping" }]);
  const patience = { since: new Map<string, number>(), ms: 90_000, now: () => clock };
  await tick(jobs, d, make, 1, patience);
  assert.deepEqual([jobs.finished, jobs.started], [[], []]);
  quiet = false;
  await tick(jobs, d, make, 1, patience);
  assert.deepEqual(jobs.finished[0], { id: "r1", status: "stopped", verdict: null });
  const never = new FakeJobs([], [{ id: "r2", status: "stopping" }]);
  quiet = true;
  await tick(never, d, make, 1, patience);
  clock = 90_000;
  await tick(never, d, make, 1, patience);
  assert.equal(never.finished[0].verdict, "the stop was not verified: helper is unreachable");
});
