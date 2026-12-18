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

test("empty input fails with the two missing-work reasons", () => {
  assert.deepEqual(
    judge(
      input({
        touched: [],
        commands: [],
      }),
    ),
    {
      verdict: "failed",
      reasons: ["the engine changed nothing", "no Done-when commands were run"],
    },
  );
});

test("a single touched file and a single passing command is the boundary for passing", () => {
  assert.deepEqual(
    judge(
      input({
        touched: ["a"],
        commands: [{ cmd: "true", code: 0, timedOut: false }],
      }),
    ),
    { verdict: "passed", reasons: [] },
  );
});

test("every frozen change value is reported verbatim", () => {
  assert.deepEqual(
    judge(
      input({
        frozen: [
          { path: "test/a.test.ts", change: "changed" },
          { path: "test/b.test.ts", change: "removed" },
          { path: "test/c.test.ts", change: "added" },
        ],
      }),
    ),
    {
      verdict: "failed",
      reasons: [
        "a frozen test was changed: test/a.test.ts",
        "a frozen test was removed: test/b.test.ts",
        "a frozen test was added: test/c.test.ts",
      ],
    },
  );
});

test("outside files are reported in order, including duplicates", () => {
  assert.deepEqual(
    judge(
      input({
        outside: ["b.ts", "a.ts", "b.ts"],
      }),
    ),
    {
      verdict: "failed",
      reasons: [
        "changed a file it was not allowed to: b.ts",
        "changed a file it was not allowed to: a.ts",
        "changed a file it was not allowed to: b.ts",
      ],
    },
  );
});

test("a command that both timed out and has a non-zero code only reports timing out", () => {
  assert.deepEqual(
    judge(
      input({
        commands: [{ cmd: "npm test", code: 1, timedOut: true }],
      }),
    ),
    {
      verdict: "failed",
      reasons: ["timed out: npm test"],
    },
  );
});

test("a command with a null exit code and no timeout is reported as failed", () => {
  assert.deepEqual(
    judge(
      input({
        commands: [{ cmd: "npm run build:web", code: null, timedOut: false }],
      }),
    ),
    {
      verdict: "failed",
      reasons: ["failed: npm run build:web"],
    },
  );
});

test("commands are reported in their given order when repeated and mixed", () => {
  assert.deepEqual(
    judge(
      input({
        commands: [
          { cmd: "second", code: 2, timedOut: false },
          { cmd: "first", code: 0, timedOut: false },
          { cmd: "first", code: 0, timedOut: true },
          { cmd: "second", code: 2, timedOut: false },
        ],
      }),
    ),
    {
      verdict: "failed",
      reasons: ["failed: second", "timed out: first", "failed: second"],
    },
  );
});

test("all reasons appear in the fixed priority order", () => {
  assert.deepEqual(
    judge(
      input({
        timedOut: true,
        overBudget: true,
        touched: [],
        outside: ["x.ts"],
        frozen: [{ path: "test/f.test.ts", change: "changed" }],
        commands: [],
      }),
    ),
    {
      verdict: "failed",
      reasons: [
        "the job ran past its time limit",
        "the job went over its budget",
        "the engine changed nothing",
        "changed a file it was not allowed to: x.ts",
        "a frozen test was changed: test/f.test.ts",
        "no Done-when commands were run",
      ],
    },
  );
});

test("paths and command text with spaces, quotes, emoji and non-English letters are kept verbatim", () => {
  const path = 'packages/engines/src/日本語 "quoted" 🚀.ts';
  assert.deepEqual(
    judge(
      input({
        outside: [path],
        commands: [{ cmd: "echo 'héllo wörld' 🌍", code: 1, timedOut: false }],
      }),
    ),
    {
      verdict: "failed",
      reasons: [
        `changed a file it was not allowed to: ${path}`,
        "failed: echo 'héllo wörld' 🌍",
      ],
    },
  );
});

test("very long path and command are included in full", () => {
  const path = "a".repeat(10000);
  const cmd = "b".repeat(10000);
  const result = judge(
    input({
      outside: [path],
      commands: [{ cmd, code: 1, timedOut: false }],
    }),
  );
  assert.deepEqual(result.reasons, [
    `changed a file it was not allowed to: ${path}`,
    `failed: ${cmd}`,
  ]);
});

test("wrong runtime types that are falsy for flags are treated as false", () => {
  assert.deepEqual(
    judge(
      input({
        timedOut: null as unknown as boolean,
        overBudget: 0 as unknown as boolean,
      }),
    ),
    { verdict: "passed", reasons: [] },
  );
});

test("a null touched list throws a TypeError", () => {
  assert.throws(
    () => judge(input({ touched: null as unknown as string[] })),
    TypeError,
  );
});

test("the same call twice returns equal results", () => {
  const data = input({
    outside: ["x.ts", "y.ts"],
    frozen: [{ path: "test/f.test.ts", change: "removed" }],
    commands: [{ cmd: "npm test", code: 1, timedOut: false }],
  });
  assert.deepEqual(judge(data), judge(data));
});

test("judging does not change the input", () => {
  const data = input({
    outside: ["x.ts", "y.ts"],
    frozen: [{ path: "test/f.test.ts", change: "removed" }],
    commands: [{ cmd: "npm test", code: 1, timedOut: false }],
  });
  const before = structuredClone(data);
  judge(data);
  assert.deepEqual(data, before);
});
