import test from "node:test";
import assert from "node:assert/strict";
import type { Job } from "../src/jobs/jobs.ts";
import { makeDispatchInput } from "../src/jobs/runner-adapter.ts";
import { parseRules } from "../../../packages/shared/src/model-rules.ts";
import type { Rule } from "../../../packages/shared/src/model-rules.ts";

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "job-rules-1",
    title: "A job",
    lane: "research",
    status: "queued",
    projectId: null,
    model: null,
    ask: null,
    budgetPence: 150,
    spentPence: 0,
    lastStep: null,
    verdict: null,
    createdAt: "2026-01-01T09:00:00.000Z",
    startedAt: null,
    endedAt: null,
    ...overrides,
  };
}

const dispatchOptions = {
  adapter: { research: "research-adapter", build: "build-adapter" },
  adapterVersion: "1.0.0",
  models: ["alpha-1", "beta-2", "gamma-3"],
  timeLimitSeconds: 600,
  now: new Date("2026-01-01T09:00:00.000Z"),
};

function allowedModels(manifest: object): string[] {
  return (manifest as { modelRoute: { allowedModels: string[] } }).modelRoute
    .allowedModels;
}

function rulesFrom(text: string): Rule[] {
  const parsed = parseRules(text);
  assert.equal(parsed.ok, true);
  return parsed.ok ? parsed.rules : [];
}

test("a research job under the limit uses the matching model", () => {
  const job = makeJob({ lane: "research", budgetPence: 150 });
  const { manifest } = makeDispatchInput(job, {
    ...dispatchOptions,
    rules: rulesFrom("research jobs under £2 use alpha-1"),
  });

  assert.deepEqual(allowedModels(manifest), ["alpha-1"]);
});

test("a research job over the limit falls to the any rule", () => {
  const job = makeJob({ lane: "research", budgetPence: 300 });
  const { manifest } = makeDispatchInput(job, {
    ...dispatchOptions,
    rules: rulesFrom(
      "research jobs under £2 use alpha-1\nany jobs use beta-2",
    ),
  });

  assert.deepEqual(allowedModels(manifest), ["beta-2"]);
});

test("a build job with only a research rule keeps all allowed models", () => {
  const job = makeJob({ lane: "build", budgetPence: 150 });
  const { manifest } = makeDispatchInput(job, {
    ...dispatchOptions,
    rules: rulesFrom("research jobs under £2 use alpha-1"),
  });

  assert.deepEqual(allowedModels(manifest), ["alpha-1", "beta-2", "gamma-3"]);
});

test("a rule naming a model not allowed keeps all allowed models", () => {
  const job = makeJob({ lane: "research", budgetPence: 150 });
  const { manifest } = makeDispatchInput(job, {
    ...dispatchOptions,
    rules: rulesFrom("research jobs use gamma-3"),
    models: ["alpha-1", "beta-2"],
  });

  assert.deepEqual(allowedModels(manifest), ["alpha-1", "beta-2"]);
});

test("rule text with a bad line is rejected and no rules are used", () => {
  const parsed = parseRules("research jobs under £2 use alpha-1\nnot a rule");
  assert.equal(parsed.ok, false);

  const job = makeJob({ lane: "research", budgetPence: 150 });
  const rules = parsed.ok ? parsed.rules : undefined;
  const { manifest } = makeDispatchInput(job, {
    ...dispatchOptions,
    rules,
  });

  assert.deepEqual(allowedModels(manifest), ["alpha-1", "beta-2", "gamma-3"]);
});
