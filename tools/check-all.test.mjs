// Tests for the one command that runs every standing check and prints one table.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_TIMEOUT_MS,
  countFindings,
  formatTable,
  parseArgs,
  runChecks,
  runCli,
} from "./check-all.mjs";

function workspace(scripts) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-check-all-"));
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

function tool(dir, name, extra = {}) {
  return { name, script: join(dir, `${name}.mjs`), args: [], ...extra };
}

test("all passing tools make one passed row each and exit 0", () => {
  const dir = workspace({
    "one.mjs": 'console.log("0 findings");\n',
    "two.mjs": 'console.log("2 findings");\n',
  });
  try {
    const result = runChecks({
      root: dir,
      tools: [tool(dir, "one"), tool(dir, "two")],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.tools.map((row) => row.status), ["passed", "passed"]);
    assert.deepEqual(result.tools.map((row) => row.findings), [0, 2]);
    assert.equal(result.totals.passed, 2);
    assert.equal(result.totals.failed, 0);
    assert.equal(result.totals.findings, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one failing tool fails the run and keeps its count and exit code", () => {
  const dir = workspace({
    "good.mjs": 'console.log("0 findings");\n',
    "bad.mjs": 'console.log("2 findings");\nprocess.exit(1);\n',
  });
  try {
    const result = runChecks({
      root: dir,
      tools: [tool(dir, "good"), tool(dir, "bad")],
    });
    assert.equal(result.ok, false);
    const bad = result.tools.find((row) => row.name === "bad");
    assert.equal(bad.status, "failed");
    assert.equal(bad.exitCode, 1);
    assert.equal(bad.findings, 2);
    assert.equal(bad.lastLine, "2 findings");
    assert.equal(result.totals.failed, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing tool script is skipped with what is missing, not failed", () => {
  const dir = workspace({});
  try {
    const result = runChecks({
      root: dir,
      tools: [{ name: "gone", script: join(dir, "gone.mjs"), args: [] }],
    });
    assert.equal(result.ok, true);
    assert.equal(result.tools[0].status, "skipped");
    assert.match(result.tools[0].lastLine, /^skipped: /);
    assert.match(result.tools[0].lastLine, /gone\.mjs not found/);
    assert.equal(result.totals.skipped, 1);
    assert.equal(result.totals.failed, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a tool that needs a missing path is skipped until the path exists", () => {
  const dir = workspace({ "size.mjs": 'console.log("js 10 KB");\n' });
  try {
    const entry = tool(dir, "size", {
      requires: { path: "apps/web/dist/assets", missing: "the built web app (run npm run build:web)" },
    });
    const missing = runChecks({ root: dir, tools: [entry] });
    assert.equal(missing.ok, true);
    assert.equal(missing.tools[0].status, "skipped");
    assert.equal(missing.tools[0].lastLine, "skipped: the built web app (run npm run build:web)");

    mkdirSync(join(dir, "apps", "web", "dist", "assets"), { recursive: true });
    const present = runChecks({ root: dir, tools: [entry] });
    assert.equal(present.tools[0].status, "passed");
    assert.equal(present.tools[0].lastLine, "js 10 KB");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a hanging tool stops at the time limit and fails", () => {
  const dir = workspace({ "slow.mjs": "setInterval(() => {}, 1000);\n" });
  try {
    const result = runChecks({
      root: dir,
      tools: [tool(dir, "slow")],
      timeoutMs: 150,
    });
    assert.equal(result.ok, false);
    assert.equal(result.tools[0].status, "failed");
    assert.equal(result.tools[0].exitCode, null);
    assert.match(result.tools[0].lastLine, /^timed out after /);
    assert.ok(result.tools[0].seconds >= 0.1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--only runs one named tool and skips the rest", () => {
  const dir = workspace({
    "good.mjs": 'console.log("0 findings");\n',
    "bad.mjs": 'console.log("1 finding");\nprocess.exit(1);\n',
  });
  try {
    const out = [];
    const err = [];
    const code = runCli(["--only", "good"], {
      root: dir,
      tools: [tool(dir, "good"), tool(dir, "bad")],
      write: (text) => out.push(text),
      writeErr: (text) => err.push(text),
    });
    assert.equal(code, 0);
    const text = out.join("");
    assert.match(text, /\bgood\b/);
    assert.doesNotMatch(text, /\bbad\b/);
    assert.match(text, /totals: 1 tool, 1 passed, 0 failed, 0 skipped/);
    assert.equal(err.join(""), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--only with an unknown name writes an error and exits 1", () => {
  const dir = workspace({ "good.mjs": 'console.log("0 findings");\n' });
  try {
    const out = [];
    const err = [];
    const code = runCli(["--only", "nope"], {
      root: dir,
      tools: [tool(dir, "good")],
      write: (text) => out.push(text),
      writeErr: (text) => err.push(text),
    });
    assert.equal(code, 1);
    assert.equal(out.join(""), "");
    assert.match(err.join(""), /no tool named nope/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--json prints the same rows and totals as JSON", () => {
  const dir = workspace({ "good.mjs": 'console.log("0 findings");\n' });
  try {
    const out = [];
    const code = runCli(["--json"], {
      root: dir,
      tools: [tool(dir, "good")],
      write: (text) => out.push(text),
    });
    assert.equal(code, 0);
    const parsed = JSON.parse(out.join(""));
    assert.equal(parsed.ok, true);
    assert.equal(parsed.tools.length, 1);
    assert.equal(parsed.tools[0].name, "good");
    assert.equal(parsed.tools[0].status, "passed");
    assert.equal(parsed.tools[0].findings, 0);
    assert.equal(typeof parsed.tools[0].seconds, "number");
    assert.equal(parsed.tools[0].lastLine, "0 findings");
    assert.equal(parsed.totals.passed, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a tool that prints nothing is passed with an empty last line", () => {
  const dir = workspace({ "quiet.mjs": "// says nothing\n" });
  try {
    const result = runChecks({ root: dir, tools: [tool(dir, "quiet")] });
    assert.equal(result.ok, true);
    assert.equal(result.tools[0].status, "passed");
    assert.equal(result.tools[0].lastLine, "");
    assert.equal(result.tools[0].findings, 0);
    const table = formatTable(result);
    assert.match(table, /\bquiet\b/);
    assert.match(table, /totals: 1 tool, 1 passed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failing tool with only stderr keeps its last stderr line", () => {
  const dir = workspace({
    "loud.mjs": 'console.error("could not read the source folder");\nprocess.exit(1);\n',
  });
  try {
    const result = runChecks({ root: dir, tools: [tool(dir, "loud")] });
    assert.equal(result.tools[0].status, "failed");
    assert.equal(result.tools[0].lastLine, "could not read the source folder");
    assert.equal(result.tools[0].findings, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the table has one row per tool and a totals line with findings and seconds", () => {
  const dir = workspace({
    "one.mjs": 'console.log("1 finding");\n',
    "two.mjs": 'console.log("0 findings");\n',
  });
  try {
    const result = runChecks({ root: dir, tools: [tool(dir, "one"), tool(dir, "two")] });
    const lines = formatTable(result).trimEnd().split("\n");
    assert.match(lines[0], /^tool\s+status\s+findings\s+seconds\s+last line/);
    assert.match(lines.find((line) => line.startsWith("one ")), /^one\s+passed\s+1\s+\d+\.\d{2}\s+1 finding$/);
    assert.match(lines.find((line) => line.startsWith("two ")), /^two\s+passed\s+0\s+\d+\.\d{2}\s+0 findings$/);
    assert.match(lines.at(-1), /^totals: 2 tools, 2 passed, 0 failed, 0 skipped, 1 finding, \d+\.\d{2} seconds$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("finding counts come from the last line forms the tools use", () => {
  assert.equal(countFindings("0 findings"), 0);
  assert.equal(countFindings("1 finding"), 1);
  assert.equal(countFindings("3 broken links"), 3);
  assert.equal(countFindings("2 missing commands"), 2);
  assert.equal(countFindings("js 10 KB"), 0);
  assert.equal(countFindings(""), 0);
});

test("argument parsing reads --only, --json and --timeout and refuses bad input", () => {
  assert.deepEqual(parseArgs([]), { only: null, json: false });
  assert.deepEqual(parseArgs(["--only", "docs-links", "--json"]), { only: "docs-links", json: true });
  assert.deepEqual(parseArgs(["--timeout", "5"]), { only: null, json: false, timeoutMs: 5000 });
  assert.equal(parseArgs(["--timeout", "0"]), null);
  assert.equal(parseArgs(["--nope"]), null);
  assert.equal(DEFAULT_TIMEOUT_MS, 120 * 1000);
});
