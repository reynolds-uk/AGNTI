import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../src/build-report.ts";
import type { ReportInput } from "../src/build-report.ts";

function minimal(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    title: "T",
    verdict: "passed",
    reasons: [],
    touched: [],
    outside: [],
    frozen: [],
    commands: [],
    spentPence: 0,
    budgetPence: 0,
    startedAt: "s",
    endedAt: "e",
    ...overrides,
  };
}

test("empty input renders every empty section", () => {
  const out = buildReport({
    title: "",
    verdict: "passed",
    reasons: [],
    touched: [],
    outside: [],
    frozen: [],
    commands: [],
    spentPence: 0,
    budgetPence: 0,
    startedAt: "",
    endedAt: "",
  });
  assert.equal(
    out,
    "# \n\n**Passed**\n\n## Files changed\nNone changed.\n\n## Fixed tests\nNone changed.\n\n## Checks\nNone run.\n\n## Cost\n0p of 0p\n\n## Time\n to ",
  );
});

test("a failed report with no reasons says None given", () => {
  const out = buildReport(minimal({ verdict: "failed" }));
  assert.match(out, /\*\*Failed\*\*\n\n## Why\nNone given\.\n\n## Files changed/);
});

test("a passed report with one reason keeps the Why section", () => {
  const out = buildReport(minimal({ reasons: ["because"] }));
  assert.match(out, /\*\*Passed\*\*\n\n## Why\n- because\n\n## Files changed/);
});

test("one touched path listed in outside is marked not allowed", () => {
  const out = buildReport(minimal({ touched: ["src/a.ts"], outside: ["src/a.ts"] }));
  assert.ok(out.includes("## Files changed\n- `src/a.ts` (not allowed)\n\n## Fixed tests"));
});

test("commands cover timed out, code 0, non-zero and null codes", () => {
  const out = buildReport(minimal({
    commands: [
      { cmd: "slow", code: 0, timedOut: true },
      { cmd: "ok", code: 0, timedOut: false },
      { cmd: "bad", code: 2, timedOut: false },
      { cmd: "killed", code: null, timedOut: false },
    ],
  }));
  assert.ok(out.includes(
    "## Checks\n- `slow`: timed out\n- `ok`: passed\n- `bad`: failed (2)\n- `killed`: failed (null)\n\n## Cost",
  ));
});

test("a null title is rendered as the text null", () => {
  const out = buildReport(minimal({ title: null as unknown as string }));
  assert.equal(out.split("\n")[0], "# null");
});

test("a number where reason text is expected is rendered as its digits", () => {
  const out = buildReport(minimal({ reasons: [42 as unknown as string] }));
  assert.match(out, /## Why\n- 42\n/);
});

test("a null outside list marks nothing as not allowed", () => {
  const out = buildReport(minimal({
    touched: ["src/a.ts"],
    outside: null as unknown as string[],
  }));
  assert.match(out, /## Files changed\n- `src\/a\.ts`\n\n/);
});

test("an array where a command object is expected throws a TypeError", () => {
  assert.throws(
    () => buildReport(minimal({ commands: ["npm test"] as unknown as ReportInput["commands"] })),
    TypeError,
  );
});

test("spaces, quotes, backticks, emoji and non-English letters are kept", () => {
  const out = buildReport(minimal({
    touched: [
      "folder with spaces/文件-🌈.ts",
      "tick`path.ts",
      "quote\"and's.ts",
    ],
    outside: ["folder with spaces/文件-🌈.ts", "tick`path.ts"],
  }));
  assert.ok(out.includes(
    "## Files changed\n- `folder with spaces/文件-🌈.ts` (not allowed)\n- `tick'path.ts` (not allowed)\n- `quote\"and's.ts`\n\n## Fixed tests",
  ));
});

test("very long title, reason and path are kept whole", () => {
  const title = "T".repeat(10000);
  const reason = "r".repeat(20000);
  const path = "p".repeat(30000) + ".ts";
  const out = buildReport(minimal({
    title,
    reasons: [reason],
    touched: [path],
  }));
  assert.ok(
    out.startsWith(`# ${title}\n\n**Passed**\n\n## Why\n- ${reason}\n`)
      && out.includes(`## Files changed\n- \`${path}\`\n\n`),
  );
});

test("repeated and out-of-order paths keep their order and marks", () => {
  const out = buildReport(minimal({
    touched: ["b.ts", "a.ts", "b.ts"],
    outside: ["a.ts"],
  }));
  assert.ok(out.includes(
    "## Files changed\n- `b.ts`\n- `a.ts` (not allowed)\n- `b.ts`\n\n## Fixed tests",
  ));
});

test("frozen paths and command names replace backticks while frozen changes stay raw", () => {
  const out = buildReport(minimal({
    frozen: [{ path: "t`est/a.ts", change: "changed `x` to `y`" }],
    commands: [{ cmd: "run`it", code: 0, timedOut: false }],
  }));
  assert.ok(out.includes(
    "## Fixed tests\n- `t'est/a.ts`: changed `x` to `y`\n\n## Checks\n- `run'it`: passed\n",
  ));
});

test("cost shows zero and spending over budget as given", () => {
  const zero = buildReport(minimal({ spentPence: 0, budgetPence: 0 }));
  const over = buildReport(minimal({ spentPence: 150, budgetPence: 100 }));
  const decimal = buildReport(minimal({ spentPence: 0.5, budgetPence: 1.25 }));
  assert.ok(
    zero.includes("## Cost\n0p of 0p")
      && over.includes("## Cost\n150p of 100p")
      && decimal.includes("## Cost\n0.5p of 1.25p"),
  );
});

test("the same input twice gives the same answer and is not mutated", () => {
  const input = minimal({
    reasons: ["one"],
    touched: ["a.ts"],
    outside: ["a.ts"],
    frozen: [{ path: "f.ts", change: "changed" }],
    commands: [{ cmd: "npm test", code: 1, timedOut: false }],
    spentPence: 5,
    budgetPence: 10,
  });
  const snapshot = structuredClone(input);
  const first = buildReport(input);
  const second = buildReport(input);
  assert.equal(first, second);
  assert.deepEqual(input, snapshot);
});
