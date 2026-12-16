import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../src/build-report.ts";
import type { ReportInput } from "../src/build-report.ts";

function report(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    title: "Fix the parser",
    verdict: "passed",
    reasons: [],
    touched: ["packages/parser/src/parse.ts", "packages/parser/test/parse.test.ts"],
    outside: [],
    frozen: [{ path: "packages/parser/test/contract.test.ts", change: "changed" }],
    commands: [
      { cmd: "npm test", code: 0, timedOut: false },
      { cmd: "npm run build", code: 0, timedOut: false },
    ],
    spentPence: 12,
    budgetPence: 100,
    startedAt: "2026-12-16T10:00:00.000Z",
    endedAt: "2026-12-16T10:05:00.000Z",
    ...overrides,
  };
}

test("a passed report leaves out Why when there are no reasons", () => {
  const out = buildReport(report());
  assert.match(out, /^# Fix the parser\n\n\*\*Passed\*\*\n\n## Files changed/);
  assert.doesNotMatch(out, /## Why/);
  assert.match(out, /## Cost\n12p of 100p/);
  assert.match(out, /## Time\n2026-12-16T10:00:00\.000Z to 2026-12-16T10:05:00\.000Z/);
});

test("a failed report lists its reasons and failed commands", () => {
  const out = buildReport(report({
    verdict: "failed",
    reasons: ["The parser still throws on empty input.", "A fixed test changed."],
    commands: [
      { cmd: "npm test", code: 1, timedOut: false },
      { cmd: "npm run build", code: null, timedOut: true },
    ],
  }));
  assert.match(out, /\*\*Failed\*\*/);
  assert.match(out, /## Why\n- The parser still throws on empty input\.\n- A fixed test changed\./);
  assert.match(out, /- `npm test`: failed \(1\)/);
  assert.match(out, /- `npm run build`: timed out/);
  assert.match(out, /## Fixed tests\n- `packages\/parser\/test\/contract\.test\.ts`: changed/);
});

test("a file outside May touch is marked", () => {
  const out = buildReport(report({
    touched: ["packages/parser/src/parse.ts", "secret/other.ts"],
    outside: ["secret/other.ts"],
  }));
  assert.match(out, /- `packages\/parser\/src\/parse\.ts`\n- `secret\/other\.ts` \(not allowed\)/);
});

test("a command holding a backtick keeps its code span intact", () => {
  const out = buildReport(report({
    commands: [{ cmd: "echo `date`", code: 0, timedOut: false }],
  }));
  assert.match(out, /- `echo 'date'`: passed/);
});

test("sections appear in order", () => {
  const out = buildReport(report({
    verdict: "failed",
    reasons: ["Something went wrong."],
  }));
  const headings = out.split("\n").filter((line) => line.startsWith("#") || line.startsWith("**"));
  assert.deepEqual(headings, [
    "# Fix the parser",
    "**Failed**",
    "## Why",
    "## Files changed",
    "## Fixed tests",
    "## Checks",
    "## Cost",
    "## Time",
  ]);
});

test("no fixed tests changed reads None changed.", () => {
  const out = buildReport(report({ frozen: [] }));
  assert.match(out, /## Fixed tests\nNone changed\./);
});
