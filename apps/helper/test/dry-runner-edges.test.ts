import test from "node:test";
import assert from "node:assert/strict";
import { dryRunner } from "../src/dry-runner.ts";

test("empty steps list passes without calling onStep", async () => {
  const seen: string[] = [];
  const runner = dryRunner({ steps: [], stepMs: 1 });

  const result = await runner.start({ jobId: "edge-empty-steps" }, "brief", (line) => {
    seen.push(line);
  });

  assert.deepEqual(seen, []);
  assert.equal(result.verdict, "passed");
  assert.deepEqual(result.reasons, []);
});

test("empty prompt reports zero characters", async () => {
  const runner = dryRunner({ steps: [], stepMs: 1 });

  const result = await runner.start({ jobId: "edge-empty-prompt" }, "", () => {});

  assert.equal(result.output, "dry run: 0 characters of prompt");
});

test("fail still fails when there are no steps", async () => {
  const runner = dryRunner({ steps: [], stepMs: 1, fail: true });

  const result = await runner.start({ jobId: "edge-fail-empty" }, "brief", () => {});

  assert.deepEqual(result.reasons, ["dry run asked to fail"]);
});

test("custom steps with repeats are reported in the given order", async () => {
  const seen: string[] = [];
  const runner = dryRunner({ steps: ["second", "first", "second"], stepMs: 1 });

  const result = await runner.start({ jobId: "edge-repeat" }, "brief", (line) => {
    seen.push(line);
  });

  assert.deepEqual(seen, ["second", "first", "second"]);
  assert.equal(result.verdict, "passed");
});

test("redirect on a running job adds a step line", async () => {
  const seen: string[] = [];
  const runner = dryRunner({ steps: ["only"], stepMs: 1 });

  const result = await runner.start({ jobId: "edge-redirect" }, "brief", (line) => {
    seen.push(line);
    if (line === "only") void runner.redirect("edge-redirect", "more detail");
  });

  assert.deepEqual(seen, ["only", "took a new instruction"]);
  assert.equal(result.verdict, "passed");
});

test("redirect on an unknown or finished job does nothing", async () => {
  const seen: string[] = [];
  const runner = dryRunner({ steps: [], stepMs: 1 });

  await runner.redirect("edge-no-such-job", "late");
  const result = await runner.start({ jobId: "edge-finished" }, "brief", (line) => {
    seen.push(line);
  });
  await runner.redirect("edge-finished", "after finish");

  assert.equal(result.verdict, "passed");
  assert.deepEqual(seen, []);
});

test("stopping one job leaves a concurrent job running", async () => {
  const runner = dryRunner({ steps: ["one", "two"], stepMs: 5 });

  const first = runner.start({ jobId: "edge-job-a" }, "brief", () => {});
  await runner.stop("edge-job-a");
  const resultA = await first;

  const seenB: string[] = [];
  const resultB = await runner.start({ jobId: "edge-job-b" }, "brief", (line) => {
    seenB.push(line);
  });

  assert.equal(resultA.verdict, "failed");
  assert.equal(resultB.verdict, "passed");
  assert.deepEqual(seenB, ["one", "two"]);
});

test("the same call twice gives the same result", async () => {
  const runner = dryRunner({ steps: ["a", "b"], stepMs: 1 });

  const first = await runner.start({ jobId: "edge-same" }, "same brief", () => {});
  const second = await runner.start({ jobId: "edge-same" }, "same brief", () => {});

  assert.deepEqual(second, first);
});

test("prompt with emoji, quotes and non-English letters counts code units", async () => {
  const prompt = "café 😀 \"quotes\" 日本語";
  const runner = dryRunner({ steps: [], stepMs: 1 });

  const result = await runner.start({ jobId: "edge-unicode" }, prompt, () => {});

  assert.equal(result.output, "dry run: 20 characters of prompt");
});

test("very long prompt is reported by length only", async () => {
  const prompt = "x".repeat(50000);
  const runner = dryRunner({ steps: [], stepMs: 1 });

  const result = await runner.start({ jobId: "edge-long" }, prompt, () => {});

  assert.equal(result.output, "dry run: 50000 characters of prompt");
});

test("stopping a finished job does not change its result", async () => {
  const runner = dryRunner({ steps: [], stepMs: 1 });
  const result = await runner.start({ jobId: "edge-stop-done" }, "brief", () => {});

  await runner.stop("edge-stop-done");

  assert.equal(result.verdict, "passed");
  assert.deepEqual(result.reasons, []);
});

test("fail option waits for all custom steps before failing", async () => {
  const seen: string[] = [];
  const runner = dryRunner({ steps: ["a", "b", "c"], stepMs: 1, fail: true });

  const result = await runner.start({ jobId: "edge-fail-steps" }, "brief", (line) => {
    seen.push(line);
  });

  assert.deepEqual(seen, ["a", "b", "c"]);
  assert.equal(result.verdict, "failed");
});
