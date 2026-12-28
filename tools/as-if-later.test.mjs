// Tests for the tool that runs a test command as if the machine's clock were ahead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./as-if-later.mjs", import.meta.url));
const SHIM = fileURLToPath(new URL("./as-if-later-shim.mjs", import.meta.url));

function tempDir() {
  return mkdtempSync(join(tmpdir(), "agnti-as-if-later-"));
}

function runTool(args, env = {}) {
  return spawnSync(process.execPath, [TOOL, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

function testCommand(file) {
  return [process.execPath, "--test", "--test-reporter=tap", file];
}

function writeYearFixture(file, year) {
  writeFileSync(file, [
    'import { test } from "node:test";',
    'import assert from "node:assert/strict";',
    `const written = ${year};`,
    'test("the year is the written year", () => {',
    "  const now = new Date();",
    "  const firstOfJanuary = now.getMonth() === 0 && now.getDate() === 1 && now.getFullYear() === written + 1;",
    "  assert.ok(now.getFullYear() === written || firstOfJanuary);",
    "});",
    'test("the date it is given is unchanged", () => {',
    '  assert.equal(new Date("2024-03-05T12:00:00Z").getFullYear(), 2024);',
    "});",
    "",
  ].join("\n"));
}

test("a year written into the file is named at 370 days and not at 1", () => {
  const dir = tempDir();
  try {
    const file = join(dir, "year.test.mjs");
    writeYearFixture(file, new Date().getFullYear());
    const result = runTool(["--days", "1,370", "--", ...testCommand(file)]);
    assert.equal(result.status, 1, result.stderr);
    const lines = result.stdout.split(/\r?\n/);
    assert.ok(lines.some((line) => line.trim() === "the year is the written year"));
    assert.match(result.stdout, /370 days ahead:\n  the year is the written year/);
    assert.doesNotMatch(result.stdout, /1 day ahead:\n  the year is the written year/);
    assert.ok(!result.stdout.includes("the date it is given is unchanged"));
    assert.equal(lines.at(-2), "1 tests depend on the date.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a test that passes its own date in is never named", () => {
  const dir = tempDir();
  try {
    const file = join(dir, "own-date.test.mjs");
    writeFileSync(file, [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'test("uses the date it passes in", () => {',
      '  assert.equal(new Date("2025-12-31T23:00:00Z").getUTCFullYear(), 2025);',
      "});",
      "",
    ].join("\n"));
    const result = runTool(["--days", "1,7,370", "--", ...testCommand(file)]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /No test depends on the date\.\n$/);
    assert.ok(!result.stdout.includes("uses the date it passes in"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the default days are 1, 7 and 370", () => {
  const dir = tempDir();
  try {
    const file = join(dir, "own-date.test.mjs");
    writeFileSync(file, [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'test("uses the date it passes in", () => {',
      '  assert.equal(new Date("2025-12-31T23:00:00Z").getUTCFullYear(), 2025);',
      "});",
      "",
    ].join("\n"));
    const result = runTool(["--", ...testCommand(file)]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^1 day ahead: no test fails$/m);
    assert.match(result.stdout, /^7 days ahead: no test fails$/m);
    assert.match(result.stdout, /^370 days ahead: no test fails$/m);
    assert.match(result.stdout, /No test depends on the date\.\n$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a command that already fails with no shift exits 2", () => {
  const dir = tempDir();
  try {
    const file = join(dir, "fails.test.mjs");
    writeFileSync(file, [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'test("fails either way", () => {',
      "  assert.equal(1, 2);",
      "});",
      "",
    ].join("\n"));
    const result = runTool(["--", ...testCommand(file)]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /failed with no shift/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("NODE_OPTIONS that is already set is kept", () => {
  const dir = tempDir();
  try {
    const file = join(dir, "options.test.mjs");
    writeFileSync(file, [
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      'test("keeps the node options", () => {',
      '  const options = process.env.NODE_OPTIONS ?? "";',
      '  assert.ok(options.includes("--no-warnings"));',
      '  if (process.env.SHIFT_DAYS) assert.ok(options.includes("as-if-later-shim.mjs"));',
      "});",
      "",
    ].join("\n"));
    const result = runTool(["--days", "1", "--", ...testCommand(file)], {
      NODE_OPTIONS: "--no-warnings",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /No test depends on the date\.\n$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the shim shifts new Date() and leaves a date it is given unchanged", () => {
  const dir = tempDir();
  try {
    const file = join(dir, "check.mjs");
    writeFileSync(file, [
      "const shifted = new Date();",
      "const fixed = new Date(0);",
      "process.stdout.write(JSON.stringify({",
      "  isDate: shifted instanceof Date && fixed instanceof Date,",
      "  now: shifted.getTime(),",
      "  fixed: fixed.getTime(),",
      '  parsed: Date.parse("2020-01-01T00:00:00Z"),',
      "  utc: Date.UTC(2020, 0, 1),",
      "}));",
      "",
    ].join("\n"));
    const days = 2;
    const before = Date.now();
    const result = spawnSync(process.execPath, [file], {
      encoding: "utf8",
      env: {
        ...process.env,
        SHIFT_DAYS: String(days),
        NODE_OPTIONS: `--import ${SHIM}`,
      },
    });
    const after = Date.now();
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    const shift = days * 86400000;
    assert.equal(data.isDate, true);
    assert.equal(data.fixed, 0);
    assert.equal(data.parsed, Date.parse("2020-01-01T00:00:00Z"));
    assert.equal(data.utc, Date.UTC(2020, 0, 1));
    assert.ok(data.now - before >= shift);
    assert.ok(data.now - after <= shift);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
