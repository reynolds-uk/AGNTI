import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { makeDispatchInput, runnerJobs } from "../src/jobs/runner-adapter.ts";
import { RESULT_INSTRUCTION } from "../../../packages/engines/src/result.ts";
import { parseRules } from "../../../packages/shared/src/model-rules.ts";
import type { Rule } from "../../../packages/shared/src/model-rules.ts";

function withStore(fn: (store: JobStore) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "agnti-runner-adapter-"));
  const record = new RecordStore({ path: join(dir, "record.db") });
  try {
    const letClock = { at: Date.parse("2026-01-01T09:00:00.000Z") };
    const store = new JobStore(record.db, () => {
      letClock.at += 1000;
      return new Date(letClock.at).toISOString();
    });
    fn(store);
  } finally {
    record.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const dispatchOptions = {
  adapter: { research: "research-adapter", build: "build-adapter" },
  adapterVersion: "1.0.0",
  models: ["model-a"],
  timeLimitSeconds: 600,
  now: new Date("2026-01-01T09:00:00.000Z"),
};

test("queued jobs come oldest first", () => {
  withStore((store) => {
    store.create({ id: "j1", title: "First", lane: "research", budgetPence: 100 });
    store.create({ id: "j2", title: "Second", lane: "build", budgetPence: 200 });
    store.create({ id: "j3", title: "Third", lane: "research", budgetPence: 300 });

    const queued = runnerJobs(store).listQueued();
    assert.deepEqual(
      queued.map((job) => job.id),
      ["j1", "j2", "j3"],
    );
    assert.deepEqual(queued[0], {
      id: "j1",
      title: "First",
      lane: "research",
      budgetPence: 100,
    });
  });
});

test("running keeps running and stopping only", () => {
  withStore((store) => {
    store.create({ id: "q1", title: "Queued", lane: "research", budgetPence: 100 });
    store.create({ id: "r1", title: "Running", lane: "research", budgetPence: 100 });
    store.start("r1");
    store.create({ id: "s1", title: "Stopping", lane: "build", budgetPence: 100 });
    store.stopping("s1");
    store.create({ id: "f1", title: "Finished", lane: "build", budgetPence: 100 });
    store.finish("f1", "passed", null);

    const running = runnerJobs(store).running();
    assert.deepEqual(
      running.map((job) => job.id).sort(),
      ["r1", "s1"],
    );
    assert.deepEqual(
      running.map((job) => job.status).sort(),
      ["running", "stopping"],
    );
  });
});

test("a research job's prompt holds the ask and its manifest follows the lane", () => {
  withStore((store) => {
    const job = store.create({
      id: "research-job-1",
      title: "Research title",
      lane: "research",
      budgetPence: 500,
      ask: "How does the tide work?",
    });
    const { manifest, prompt } = makeDispatchInput(job, dispatchOptions);

    assert.ok(prompt.includes("How does the tide work?"));
    assert.match(prompt, /^# Research/);
    assert.equal((manifest as { engine: { adapter: string } }).engine.adapter, "research-adapter");
  });
});

test("a build job's prompt starts with its title and ends with the result instruction", () => {
  withStore((store) => {
    const job = store.create({
      id: "build-job-1",
      title: "Build a table",
      lane: "build",
      budgetPence: 500,
      ask: "Make it from oak.",
    });
    const { manifest, prompt } = makeDispatchInput(job, dispatchOptions);

    assert.ok(prompt.startsWith("# Build a table"));
    assert.ok(prompt.includes("Make it from oak."));
    assert.ok(prompt.endsWith(RESULT_INSTRUCTION));
    assert.equal((manifest as { engine: { adapter: string } }).engine.adapter, "build-adapter");
  });
});

function allowedModels(manifest: object): string[] {
  return (manifest as { modelRoute: { allowedModels: string[] } }).modelRoute.allowedModels;
}

function rulesFrom(text: string): Rule[] {
  const parsed = parseRules(text);
  assert.equal(parsed.ok, true);
  return parsed.ok ? parsed.rules : [];
}

test("a matching rule narrows the allowed models to one", () => {
  withStore((store) => {
    const job = store.create({
      id: "rule-match-1",
      title: "Research title",
      lane: "research",
      budgetPence: 150,
    });
    const { manifest } = makeDispatchInput(job, {
      ...dispatchOptions,
      models: ["model-a", "model-b"],
      rules: rulesFrom("research jobs under £2 use model-b"),
    });

    assert.deepEqual(allowedModels(manifest), ["model-b"]);
  });
});

test("a rule naming a model that is not allowed changes nothing", () => {
  withStore((store) => {
    const job = store.create({
      id: "rule-unknown-1",
      title: "Research title",
      lane: "research",
      budgetPence: 150,
    });
    const { manifest } = makeDispatchInput(job, {
      ...dispatchOptions,
      models: ["model-a"],
      rules: rulesFrom("research jobs use model-b"),
    });

    assert.deepEqual(allowedModels(manifest), ["model-a"]);
  });
});

test("no rules leaves the allowed models unchanged", () => {
  withStore((store) => {
    const job = store.create({
      id: "rule-none-1",
      title: "Research title",
      lane: "research",
      budgetPence: 150,
    });
    const { manifest } = makeDispatchInput(job, {
      ...dispatchOptions,
      models: ["model-a", "model-b"],
    });

    assert.deepEqual(allowedModels(manifest), ["model-a", "model-b"]);
  });
});

test("a budget limit that the job meets does not match", () => {
  withStore((store) => {
    const job = store.create({
      id: "rule-budget-1",
      title: "Research title",
      lane: "research",
      budgetPence: 200,
    });
    const { manifest } = makeDispatchInput(job, {
      ...dispatchOptions,
      models: ["model-a", "model-b"],
      rules: rulesFrom("research jobs under £2 use model-b"),
    });

    assert.deepEqual(allowedModels(manifest), ["model-a", "model-b"]);
  });
});
