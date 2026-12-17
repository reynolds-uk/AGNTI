import test from "node:test";
import assert from "node:assert/strict";
import { dryRunner } from "../src/dry-runner.ts";

test("dry runner reports steps in order and passes", async () => {
  const seen: string[] = [];
  const runner = dryRunner({ stepMs: 5 });

  const result = await runner.start({ jobId: "job-pass" }, "brief", (line) => {
    seen.push(line);
  });

  assert.deepEqual(seen, ["read the brief", "worked", "checked"]);
  assert.equal(result.verdict, "passed");
  assert.deepEqual(result.reasons, []);
  assert.equal(result.pence, 0);
});

test("dry runner fails when asked to fail", async () => {
  const runner = dryRunner({ stepMs: 5, fail: true });

  const result = await runner.start({ jobId: "job-fail" }, "brief", () => {});

  assert.equal(result.verdict, "failed");
  assert.deepEqual(result.reasons, ["dry run asked to fail"]);
  assert.equal(result.pence, 0);
});

test("dry runner stops part-way and resolves as failed", async () => {
  const seen: string[] = [];
  const runner = dryRunner({ stepMs: 50 });
  let noteFirst: (() => void) | undefined;
  const firstStep = new Promise<void>((resolve) => {
    noteFirst = resolve;
  });

  const running = runner.start({ jobId: "job-stop" }, "brief", (line) => {
    seen.push(line);
    if (seen.length === 1) noteFirst?.();
  });

  await firstStep;
  await runner.stop("job-stop");
  const result = await running;

  assert.deepEqual(seen, ["read the brief"]);
  assert.equal(result.verdict, "failed");
  assert.deepEqual(result.reasons, ["stopped"]);
  assert.equal(result.output, `dry run: ${"brief".length} characters of prompt`);
  assert.equal(result.pence, 0);

  await runner.stop("unknown-job");
});

test("dry runner output does not contain the prompt", async () => {
  const prompt = "the brief mentions a hidden plan";
  const runner = dryRunner({ stepMs: 1 });

  const result = await runner.start({ jobId: "job-output" }, prompt, () => {});

  assert.equal(result.output, `dry run: ${prompt.length} characters of prompt`);
  assert.equal(result.output.includes(prompt), false);
  assert.equal(result.output.includes("hidden plan"), false);
});
