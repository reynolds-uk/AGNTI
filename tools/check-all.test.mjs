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

test("all passing tools make one passed row each with seconds and exit 0", () => {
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
    assert.equal(result.totals.notPresent, 0);
    assert.equal(result.totals.findings, 2);
    const table = formatTable(result);
    assert.match(table, /^one\s+passed\s+0\s+\d+\.\d{2}\s+0 findings$/m);
    assert.match(table, /^two\s+passed\s+2\s+\d+\.\d{2}\s+2 findings$/m);
    assert.match(table, /^totals: 2 tools, 2 passed, 0 failed, 0 not present, 2 findings, \d+\.\d{2} seconds$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one failing tool fails the run and shows its full output after the summary", () => {
  const dir = workspace({
    "good.mjs": 'console.log("0 findings");\n',
    "bad.mjs": [
      'console.log("first line of the problem");',
      'console.error("second line of the problem");',
      'console.log("2 findings");',
      "process.exit(1);",
      "",
    ].join("\n"),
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

    const table = formatTable(result);
    const summaryAt = table.indexOf("totals:");
    const firstAt = table.indexOf("first line of the problem");
    const secondAt = table.indexOf("second line of the problem");
    assert.ok(summaryAt !== -1 && firstAt > summaryAt && secondAt > summaryAt);
    assert.match(table, /--- bad ---/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing tool script is reported as not present, not failed", () => {
  const dir = workspace({});
  try {
    const result = runChecks({
      root: dir,
      tools: [{ name: "gone", script: join(dir, "gone.mjs"), args: [] }],
    });
    assert.equal(result.ok, true);
    assert.equal(result.tools[0].status, "not present");
    assert.match(result.tools[0].lastLine, /^not present: /);
    assert.match(result.tools[0].lastLine, /gone\.mjs not found/);
    assert.equal(result.totals.notPresent, 1);
    assert.equal(result.totals.failed, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a tool that needs a missing path is not present until the path exists", () => {
  const dir = workspace({ "size.mjs": 'console.log("js 10 KB");\n' });
  try {
    const entry = tool(dir, "size", {
      requires: { path: "apps/web/dist/assets", missing: "the built web app (run npm run build:web)" },
    });
    const missing = runChecks({ root: dir, tools: [entry] });
    assert.equal(missing.ok, true);
    assert.equal(missing.tools[0].status, "not present");
    assert.equal(missing.tools[0].lastLine, "not present: the built web app (run npm run build:web)");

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

test("--only runs one named tool, --list names them without running any", () => {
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
    assert.match(text, /totals: 1 tool, 1 passed, 0 failed, 0 not present/);
    assert.equal(err.join(""), "");

    const listed = [];
    const listCode = runCli(["--list"], {
      root: dir,
      tools: [tool(dir, "good"), tool(dir, "bad")],
      write: (text) => listed.push(text),
    });
    assert.equal(listCode, 0);
    assert.equal(listed.join(""), "good\nbad\n");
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

test("a flagged note in a check's test drops --strict until the note is gone", () => {
  const dir = workspace({
    "contrast.mjs": [
      'const strict = process.argv.includes("--strict");',
      'console.log(strict ? "strict" : "loose");',
      "process.exit(strict ? 1 : 0);",
      "",
    ].join("\n"),
    "contrast.test.mjs": "// Flagged: border on surface is under its mark\n",
  });
  try {
    const entry = {
      name: "contrast",
      script: join(dir, "contrast.mjs"),
      args: ["--strict"],
      strictWhenNotFlagged: true,
    };
    const flagged = runChecks({ root: dir, tools: [entry] });
    assert.equal(flagged.ok, true);
    assert.equal(flagged.tools[0].lastLine, "loose");

    writeFileSync(join(dir, "contrast.test.mjs"), "// no note today\n");
    const unflagged = runChecks({ root: dir, tools: [entry] });
    assert.equal(unflagged.ok, false);
    assert.equal(unflagged.tools[0].lastLine, "strict");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("argument parsing reads --only, --json, --list and --timeout and refuses bad input", () => {
  assert.deepEqual(parseArgs([]), { only: null, json: false });
  assert.deepEqual(parseArgs(["--only", "docs-links", "--json"]), { only: "docs-links", json: true });
  assert.deepEqual(parseArgs(["--list"]), { only: null, json: false, list: true });
  assert.deepEqual(parseArgs(["--timeout", "5"]), { only: null, json: false, timeoutMs: 5000 });
  assert.equal(parseArgs(["--timeout", "0"]), null);
  assert.equal(parseArgs(["--nope"]), null);
  assert.equal(DEFAULT_TIMEOUT_MS, 120 * 1000);
  assert.equal(countFindings("0 findings"), 0);
  assert.equal(countFindings("1 finding"), 1);
  assert.equal(countFindings("3 broken links"), 3);
  assert.equal(countFindings("2 missing commands"), 2);
  assert.equal(countFindings("js 10 KB"), 0);
});
