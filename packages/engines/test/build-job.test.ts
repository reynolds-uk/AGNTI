import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runBuildJob, type BuildJobDeps, type BuildJobInput } from "../src/build-job.ts";

function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-build-"));
  mkdirSync(join(root, "test"), { recursive: true });
  return root;
}

function diff(...paths: string[]): string {
  return paths
    .map((path) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+new\n`)
    .join("");
}

function baseInput(root: string): BuildJobInput {
  return {
    root,
    prompt: "do the task",
    mayTouch: ["src/allowed.ts"],
    frozenTests: ["test/frozen.test.ts"],
    doneWhen: ["npm test", "npm run build"],
  };
}

test("a clean pass returns passed with the touched files and patch", async () => {
  const root = makeRoot();
  try {
    writeFileSync(join(root, "test/frozen.test.ts"), "frozen");
    const patch = diff("src/allowed.ts");
    const calls: string[] = [];
    const deps: BuildJobDeps = {
      async runEngine(prompt) {
        calls.push(`engine:${prompt}`);
        return { timedOut: false, overBudget: false };
      },
      async patch() {
        calls.push("patch");
        return patch;
      },
      async run(cmd) {
        calls.push(`run:${cmd}`);
        return { code: 0, timedOut: false };
      },
    };

    const result = await runBuildJob(baseInput(root), deps);

    assert.equal(result.verdict, "passed");
    assert.deepEqual(result.reasons, []);
    assert.deepEqual(result.touched, ["src/allowed.ts"]);
    assert.equal(result.patch, patch);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("editing a frozen test fails with that reason", async () => {
  const root = makeRoot();
  try {
    const frozenPath = join(root, "test/frozen.test.ts");
    writeFileSync(frozenPath, "frozen");
    const deps: BuildJobDeps = {
      async runEngine() {
        appendFileSync(frozenPath, " changed");
        return { timedOut: false, overBudget: false };
      },
      async patch() {
        return diff("src/allowed.ts");
      },
      async run() {
        return { code: 0, timedOut: false };
      },
    };

    const result = await runBuildJob(baseInput(root), deps);

    assert.equal(result.verdict, "failed");
    assert.ok(result.reasons.includes("a frozen test was changed: test/frozen.test.ts"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a touched file outside May touch fails", async () => {
  const root = makeRoot();
  try {
    writeFileSync(join(root, "test/frozen.test.ts"), "frozen");
    const deps: BuildJobDeps = {
      async runEngine() {
        return { timedOut: false, overBudget: false };
      },
      async patch() {
        return diff("src/allowed.ts", "src/other.ts");
      },
      async run() {
        return { code: 0, timedOut: false };
      },
    };

    const result = await runBuildJob(baseInput(root), deps);

    assert.equal(result.verdict, "failed");
    assert.deepEqual(result.reasons, ["changed a file it was not allowed to: src/other.ts"]);
    assert.deepEqual(result.touched, ["src/allowed.ts", "src/other.ts"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a failing command fails and all commands still run", async () => {
  const root = makeRoot();
  try {
    writeFileSync(join(root, "test/frozen.test.ts"), "frozen");
    const ran: string[] = [];
    const deps: BuildJobDeps = {
      async runEngine() {
        return { timedOut: false, overBudget: false };
      },
      async patch() {
        return diff("src/allowed.ts");
      },
      async run(cmd) {
        ran.push(cmd);
        return { code: cmd === "npm test" ? 1 : 0, timedOut: false };
      },
    };

    const result = await runBuildJob(baseInput(root), deps);

    assert.equal(result.verdict, "failed");
    assert.deepEqual(result.reasons, ["failed: npm test"]);
    assert.deepEqual(ran, ["npm test", "npm run build"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a timed-out engine runs no commands and fails", async () => {
  const root = makeRoot();
  try {
    writeFileSync(join(root, "test/frozen.test.ts"), "frozen");
    const ran: string[] = [];
    const deps: BuildJobDeps = {
      async runEngine() {
        return { timedOut: true, overBudget: false };
      },
      async patch() {
        return diff("src/allowed.ts");
      },
      async run(cmd) {
        ran.push(cmd);
        return { code: 0, timedOut: false };
      },
    };

    const result = await runBuildJob(baseInput(root), deps);

    assert.equal(result.verdict, "failed");
    assert.ok(result.reasons.includes("the job ran past its time limit"));
    assert.deepEqual(ran, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("calls happen in order: engine, patch, then each command", async () => {
  const root = makeRoot();
  try {
    writeFileSync(join(root, "test/frozen.test.ts"), "frozen");
    const calls: string[] = [];
    const deps: BuildJobDeps = {
      async runEngine() {
        calls.push("runEngine");
        return { timedOut: false, overBudget: false };
      },
      async patch() {
        calls.push("patch");
        return diff("src/allowed.ts");
      },
      async run(cmd) {
        calls.push(`run:${cmd}`);
        return { code: 0, timedOut: false };
      },
    };

    const result = await runBuildJob(baseInput(root), deps);

    assert.equal(result.verdict, "passed");
    assert.deepEqual(calls, ["runEngine", "patch", "run:npm test", "run:npm run build"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
