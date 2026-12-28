// Tests for the tool that checks whether a factory folder keeps Contract 1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CONFORMANCE = fileURLToPath(new URL("./factory-conformance.mjs", import.meta.url));
const STATUS = fileURLToPath(new URL("./factory-status.mjs", import.meta.url));

const TASK_NAME = "T53-01-conforms.md";
const DIFF_NAME = "T53-01-conforms.diff";
const ORDER = "20:03 chain + T53-01-conforms (abc123, full check passed)\n";

function taskText(extra = "") {
  return [
    "# T53-01: A task that conforms",
    "",
    "A small task.",
    "",
    "**May touch:** `tools/example.mjs`",
    "",
    "**Done when:**",
    "```",
    "node --test tools/example.test.mjs",
    "```",
    "",
  ].join("\n") + extra;
}

function diffText(path = "tools/example.mjs") {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1 +1 @@",
    "-old line",
    "+new line",
    "",
  ].join("\n");
}

function runConformance(dir, extra = []) {
  return spawnSync(process.execPath, [CONFORMANCE, "--dir", dir, ...extra], { encoding: "utf8" });
}

function ruleLine(output, rule) {
  return output.split(/\r?\n/).find((line) => line.startsWith(`${rule}:`)) ?? "";
}

function makeConforming() {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-conformance-"));
  const dir = join(temp, "factory");
  const tasks = join(dir, "tasks");
  const changes = join(dir, "changes");
  mkdirSync(tasks, { recursive: true });
  mkdirSync(changes, { recursive: true });
  writeFileSync(join(tasks, TASK_NAME), taskText());
  writeFileSync(join(tasks, "_common.md"), "# Common: shared rules\n");
  writeFileSync(join(tasks, "README.md"), "# README: about this folder\n");
  writeFileSync(join(changes, DIFF_NAME), diffText());
  writeFileSync(join(changes, "order.txt"), ORDER);

  const ledger = join(temp, "ledger.txt");
  const header = "time|task|model|result|model seconds|tokens|reason|run folder";
  writeFileSync(ledger, [
    header,
    "21:07|T53-01-conforms|vendor/model|PASS|10|input 10 output 5||run/folder",
    "",
  ].join("\n"));
  const built = spawnSync(process.execPath, [
    STATUS, "--ledger", ledger, "--tasks", tasks, "--out", join(dir, "factory-status.json"),
    "--loop", "paused",
  ], { encoding: "utf8" });
  assert.equal(built.status, 0, built.stderr);
  return { temp, dir };
}

test("a conforming folder reports six ok rules and exit 0", () => {
  const { temp, dir } = makeConforming();
  try {
    const result = runConformance(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const lines = result.stdout.trim().split(/\r?\n/);
    for (const rule of [
      "status file", "task files", "diff files", "order file", "absolute paths", "key-looking lines",
    ]) {
      assert.equal(ruleLine(result.stdout, rule), `${rule}: ok`);
    }
    assert.equal(lines[lines.length - 1], "Conforms to contract 1");

    const jsonResult = runConformance(dir, ["--json"]);
    assert.equal(jsonResult.status, 0, jsonResult.stderr);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.contract, 1);
    assert.equal(report.conforms, true);
    assert.equal(report.failed, 0);
    assert.equal(report.rules.length, 6);
    assert.ok(report.rules.every((item) => item.ok && item.message === "ok"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a missing folder is a plain one-line error with exit 2", () => {
  const missing = join(tmpdir(), `agnti-factory-conformance-missing-${process.pid}-${Date.now()}`);
  const result = runConformance(missing);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  const lines = result.stderr.trim().split(/\r?\n/);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].startsWith("factory-conformance:"));
});

test("a broken status file fails the status rule and names the file", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(join(dir, "factory-status.json"), JSON.stringify({ updatedAt: "2026-12-25T10:00:00Z" }));
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "status file");
    assert.ok(line.includes("factory-status.json"), line);
    assert.notEqual(line, "status file: ok");
    assert.equal(ruleLine(result.stdout, "task files"), "task files: ok");
    assert.match(result.stdout, /Does not conform to contract 1: 1 rule failed/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a task without a done-when fenced block fails the task rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(
      join(dir, "tasks", TASK_NAME),
      taskText().replace("**Done when:**\n```\nnode --test tools/example.test.mjs\n```\n", "**Done when:**\n"),
    );
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "task files");
    assert.ok(line.includes(`tasks/${TASK_NAME}`), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "diff files"), "diff files: ok");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a diff that does not start like a unified diff fails the diff rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(join(dir, "changes", DIFF_NAME), "not a diff at all\n");
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "diff files");
    assert.ok(line.includes(`changes/${DIFF_NAME}`), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "order file"), "order file: ok");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a diff naming a path outside the repository fails the diff rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(join(dir, "changes", DIFF_NAME), diffText("../outside.mjs"));
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "diff files");
    assert.ok(line.includes(`changes/${DIFF_NAME}`), line);
    assert.ok(!line.endsWith(": ok"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("an order file naming a change without a diff fails the order rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(
      join(dir, "changes", "order.txt"),
      "20:04 chain + T53-02-ghost (def456, full check passed)\n",
    );
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "order file");
    assert.ok(line.includes("changes/order.txt"), line);
    assert.ok(line.includes("T53-02-ghost"), line);
    assert.ok(!line.endsWith(": ok"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("an absolute path outside the folder fails the absolute path rule", () => {
  const { temp, dir } = makeConforming();
  try {
    const outside = `/${"var"}/outside/file.txt`;
    writeFileSync(join(dir, "notes.txt"), `see ${outside}\n`);
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "absolute paths");
    assert.ok(line.includes("notes.txt"), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "key-looking lines"), "key-looking lines: ok");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a line that looks like a key fails the key rule", () => {
  const { temp, dir } = makeConforming();
  try {
    const name = "to" + "ken";
    const value = "A".repeat(24);
    writeFileSync(join(dir, "notes.txt"), `${name} = ${value}\n`);
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "key-looking lines");
    assert.ok(line.includes("notes.txt"), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "absolute paths"), "absolute paths: ok");

    const jsonResult = runConformance(dir, ["--json"]);
    assert.equal(jsonResult.status, 1);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.conforms, false);
    assert.equal(report.failed, 1);
    const keyRule = report.rules.find((item) => item.rule === "key-looking lines");
    assert.equal(keyRule.ok, false);
    assert.ok(keyRule.message.includes("notes.txt"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("the ledger and status tool output in a conforming folder carry no outside path", () => {
  const { temp, dir } = makeConforming();
  try {
    const statusText = readFileSync(join(dir, "factory-status.json"), "utf8");
    assert.equal(statusText.includes(dirname(dir)), false);
    const result = runConformance(dir);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
