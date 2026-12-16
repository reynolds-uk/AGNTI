import { test } from "node:test";
import assert from "node:assert/strict";
import { judge } from "../src/judge.ts";
import type { JudgeInput } from "../src/judge.ts";

function input(overrides: Partial<JudgeInput> = {}): JudgeInput {
  return {
    touched: ["packages/engines/src/judge.ts"],
    outside: [],
    frozen: [],
    commands: [{ cmd: "npm test", code: 0, timedOut: false }],
    timedOut: false,
    overBudget: false,
    ...overrides,
  };
}

test("a clean job passes with no reasons", () => {
  assert.deepEqual(judge(input()), { verdict: "passed", reasons: [] });
});

test("a job that ran past its time limit fails", () => {
  assert.deepEqual(judge(input({ timedOut: true })), {
    verdict: "failed",
    reasons: ["the job ran past its time limit"],
  });
});

test("a job over budget fails", () => {
  assert.deepEqual(judge(input({ overBudget: true })), {
    verdict: "failed",
    reasons: ["the job went over its budget"],
  });
});

test("a job that changed nothing fails", () => {
  assert.deepEqual(judge(input({ touched: [] })), {
    verdict: "failed",
    reasons: ["the engine changed nothing"],
  });
});

test("each outside file is a reason", () => {
  assert.deepEqual(judge(input({ outside: ["package.json", "README.md"] })), {
    verdict: "failed",
    reasons: [
      "changed a file it was not allowed to: package.json",
      "changed a file it was not allowed to: README.md",
    ],
  });
});

test("each frozen change is a reason", () => {
  assert.deepEqual(
    judge(
      input({
        frozen: [
          { path: "packages/engines/test/judge.test.ts", change: "changed" },
          { path: "packages/engines/test/old.test.ts", change: "removed" },
          { path: "packages/engines/test/new.test.ts", change: "added" },
        ],
      }),
    ),
    {
      verdict: "failed",
      reasons: [
        "a frozen test was changed: packages/engines/test/judge.test.ts",
        "a frozen test was removed: packages/engines/test/old.test.ts",
        "a frozen test was added: packages/engines/test/new.test.ts",
      ],
    },
  );
});

test("no commands run is a reason", () => {
  assert.deepEqual(judge(input({ commands: [] })), {
    verdict: "failed",
    reasons: ["no Done-when commands were run"],
  });
});

test("each failed command is a reason", () => {
  assert.deepEqual(
    judge(
      input({
        commands: [
          { cmd: "npm test", code: 1, timedOut: false },
          { cmd: "npm run build", code: null, timedOut: false },
        ],
      }),
    ),
    {
      verdict: "failed",
      reasons: ["failed: npm test", "failed: npm run build"],
    },
  );
});

test("a command that timed out is a reason", () => {
  assert.deepEqual(
    judge(input({ commands: [{ cmd: "npm test", code: null, timedOut: true }] })),
    {
      verdict: "failed",
      reasons: ["timed out: npm test"],
    },
  );
});

test("two reasons at once keep the rule order", () => {
  assert.deepEqual(
    judge(
      input({
        timedOut: true,
        outside: ["package.json"],
        commands: [{ cmd: "npm test", code: 2, timedOut: false }],
      }),
    ),
    {
      verdict: "failed",
      reasons: [
        "the job ran past its time limit",
        "changed a file it was not allowed to: package.json",
        "failed: npm test",
      ],
    },
  );
});
