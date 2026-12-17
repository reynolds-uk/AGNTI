import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkBuildSpec } from "../../shared/src/build-spec.ts";
import { runBuildJob, type BuildJobDeps } from "../src/build-job.ts";
import { buildPrompt } from "../src/build-prompt.ts";
import { buildReport } from "../src/build-report.ts";

const allowedPath = "src/allowed.ts";
const frozenPath = "test/frozen.test.ts";

function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-"));
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "test"), { recursive: true });
  writeFileSync(join(root, frozenPath), "frozen test\n");
  return root;
}

function smallDiff(path: string): string {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1 @@\n+export const value = 1;\n`;
}

function rawSpec() {
  return {
    specVersion: 1,
    jobId: "journey-build",
    title: "Add the allowed module",
    goal: "Create src/allowed.ts with a small exported value.",
    mayTouch: [allowedPath],
    frozenTests: [frozenPath],
    doneWhen: ["npm test"],
    timeLimitSeconds: 120,
    budgetMinor: 50,
  };
}

test("a build job runs from spec to a passed report", async () => {
  const root = makeRoot();
  try {
    const checked = checkBuildSpec(rawSpec());
    assert.equal(checked.ok, true);
    if (!checked.ok) return;
    const spec = checked.spec;
    const prompt = buildPrompt(spec);
    assert.match(prompt, /^# Add the allowed module/);

    const deps: BuildJobDeps = {
      async runEngine() {
        writeFileSync(join(root, allowedPath), "export const value = 1;\n");
        return { timedOut: false, overBudget: false };
      },
      async patch() {
        return smallDiff(allowedPath);
      },
      async run() {
        return { code: 0, timedOut: false };
      },
    };

    const result = await runBuildJob({
      root,
      prompt,
      mayTouch: spec.mayTouch,
      frozenTests: spec.frozenTests,
      doneWhen: spec.doneWhen,
    }, deps);

    assert.equal(result.verdict, "passed");
    assert.deepEqual(result.touched, [allowedPath]);

    const report = buildReport({
      title: spec.title,
      verdict: result.verdict,
      reasons: result.reasons,
      touched: result.touched,
      outside: [],
      frozen: [],
      commands: spec.doneWhen.map((cmd) => ({ cmd, code: 0, timedOut: false })),
      spentPence: 10,
      budgetPence: spec.budgetMinor,
      startedAt: "2026-12-17T10:00:00.000Z",
      endedAt: "2026-12-17T10:01:00.000Z",
    });

    assert.match(report, /\*\*Passed\*\*/);
    assert.ok(report.includes(`\`${allowedPath}\``));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a build job that edits the frozen test fails and the report says why", async () => {
  const root = makeRoot();
  try {
    const checked = checkBuildSpec(rawSpec());
    assert.equal(checked.ok, true);
    if (!checked.ok) return;
    const spec = checked.spec;
    const prompt = buildPrompt(spec);

    const deps: BuildJobDeps = {
      async runEngine() {
        writeFileSync(join(root, allowedPath), "export const value = 1;\n");
        appendFileSync(join(root, frozenPath), "edited by the engine\n");
        return { timedOut: false, overBudget: false };
      },
      async patch() {
        return smallDiff(allowedPath);
      },
      async run() {
        return { code: 0, timedOut: false };
      },
    };

    const result = await runBuildJob({
      root,
      prompt,
      mayTouch: spec.mayTouch,
      frozenTests: spec.frozenTests,
      doneWhen: spec.doneWhen,
    }, deps);

    assert.equal(result.verdict, "failed");
    assert.ok(result.reasons.includes(`a frozen test was changed: ${frozenPath}`));

    const report = buildReport({
      title: spec.title,
      verdict: result.verdict,
      reasons: result.reasons,
      touched: result.touched,
      outside: [],
      frozen: [{ path: frozenPath, change: "changed" }],
      commands: spec.doneWhen.map((cmd) => ({ cmd, code: 0, timedOut: false })),
      spentPence: 10,
      budgetPence: spec.budgetMinor,
      startedAt: "2026-12-17T10:00:00.000Z",
      endedAt: "2026-12-17T10:01:00.000Z",
    });

    assert.match(report, /\*\*Failed\*\*/);
    assert.match(report, /## Why\n- a frozen test was changed: test\/frozen\.test\.ts/);
    assert.match(report, /## Fixed tests\n- `test\/frozen\.test\.ts`: changed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
