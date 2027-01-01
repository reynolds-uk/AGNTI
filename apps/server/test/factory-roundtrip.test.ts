// Round-trip checks: what tools/factory-status.mjs writes, apps/server/src/factory/status.ts reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  buildStatus,
  FACTORY_LOOPS as toolLoops,
  FACTORY_TASK_STATES as toolStates,
  MAX_TASKS as toolMaxTasks,
  MAX_TITLE as toolMaxTitle,
} from "../../../tools/factory-status.mjs";
import {
  checkFactoryStatus,
  FACTORY_LOOPS as readerLoops,
  FACTORY_TASK_STATES as readerStates,
  MAX_TASKS as readerMaxTasks,
  MAX_TITLE as readerMaxTitle,
  readFactoryStatus,
} from "../src/factory/status.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const TOOL = join(ROOT, "tools/factory-status.mjs");
const DOCS_PATH = join(ROOT, "docs/FACTORY.md");
const docsText = readFileSync(DOCS_PATH, "utf8");
const HEADER = "time|task|model|result|model seconds|tokens|reason|run folder";
const NOW = new Date("2026-12-19T10:00:00Z");

const exampleBlock = /```json\s*\n([\s\S]*?)```/.exec(docsText);
if (exampleBlock === null) assert.fail("the factory file docs page has no JSON example");
const example = JSON.parse(exampleBlock[1]) as {
  updatedAt: string;
  loop: string;
  today: { passed: number; failed: number };
  tasks: Array<{ id: string; title: string; state: string }>;
};

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-roundtrip-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function readThroughReader(
  t: { after: (fn: () => void) => void },
  status: unknown,
) {
  const dir = tempDir(t);
  const file = join(dir, "status.json");
  writeFileSync(file, JSON.stringify(status));
  const result = readFactoryStatus(file);
  assert.equal(result.on, true);
  if (!result.on || !("status" in result)) assert.fail("expected a status reply");
  return result.status;
}

function ledger(...lines: string[]): string {
  return [HEADER, ...lines].join("\n") + "\n";
}

function ledgerLine(task: string, result: string): string {
  return `21:07|${task}|vendor/model|${result}|10|input 10 output 5||/run-folder`;
}

function docsLoopValues(): string[] {
  const row = /^\| `loop` \| yes \| One of ([^|]+?)\.? \|/m.exec(docsText);
  assert.ok(row, "the docs page has no loop allowed-values row");
  return [...row[1].matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

function docsStateValues(): string[] {
  const phrase = /`state` \(one of ([^)]+)\)/.exec(docsText);
  assert.ok(phrase, "the docs page has no state allowed-values list");
  return [...phrase[1].matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

test("the desk tool's command writes a file the server reads with the same counts and states", (t) => {
  const dir = tempDir(t);
  const ledgerPath = join(dir, "ledger.txt");
  const tasksFolder = join(dir, "tasks");
  const outPath = join(dir, "status.json");
  mkdirSync(tasksFolder);

  const longTitle = "Long title " + "x".repeat(150);
  const taskFiles: Array<{ name: string; firstLine: string }> = [];
  for (let i = 0; i < 205; i++) {
    const id = `T25-${String(i).padStart(3, "0")}`;
    let fileName = `${id}-task-${i}.md`;
    let title = `Task ${i}`;
    if (i === 6) title = longTitle;
    if (i === 12) {
      fileName = `HOLD-${id}-held-task.md`;
      title = "Held task";
    }
    const firstLine = `# ${id}: ${title}`;
    writeFileSync(join(tasksFolder, fileName), `${firstLine}\n`);
    taskFiles.push({ name: fileName, firstLine });
  }

  const ledgerText = ledger(
    ledgerLine("T25-010-passed-task", "PASS"),
    ledgerLine("T25-011-failed-task", "FAIL"),
  );
  writeFileSync(ledgerPath, ledgerText);

  const run = spawnSync(process.execPath, [
    TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath, "--loop", "running",
  ], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);

  const expected = buildStatus({ ledgerText, taskFiles, loop: "running", now: NOW });
  const written = JSON.parse(readFileSync(outPath, "utf8"));
  assert.equal(written.loop, "running");
  assert.equal(typeof written.updatedAt, "string");
  assert.ok(!Number.isNaN(Date.parse(written.updatedAt)));
  assert.deepEqual(written.today, expected.today);
  assert.deepEqual(written.tasks, expected.tasks);

  const read = readFactoryStatus(outPath);
  assert.equal(read.on, true);
  assert.equal("problem" in read, false);
  if (!read.on || !("status" in read)) assert.fail("expected a status reply");

  assert.deepEqual(read.status, written);
  assert.deepEqual(read.status.today, expected.today);
  assert.deepEqual(read.status.tasks, expected.tasks);
  assert.deepEqual(read.status.today, { passed: 1, failed: 1 });
  assert.equal(read.status.tasks.length, 200);

  const byId = new Map(read.status.tasks.map((task) => [task.id, task]));
  assert.equal(byId.get("T25-010")?.state, "passed");
  assert.equal(byId.get("T25-011")?.state, "failed");
  assert.equal(byId.get("T25-012")?.state, "held");
  assert.equal(byId.get("T25-013")?.state, "waiting");
  assert.equal(byId.get("T25-006")?.title.length, 120);
  assert.equal(byId.has("T25-000"), false);
});

test("updatedAt is named the same and tool and docs use a timestamp the reader accepts", () => {
  const status = buildStatus({ now: NOW });
  assert.deepEqual(Object.keys(status).sort(), [
    "heatStopsToday",
    "held",
    "loop",
    "passesAllTime",
    "queue",
    "recent",
    "running",
    "tasks",
    "today",
    "updatedAt",
  ]);
  assert.match(status.updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(docsText.includes("| `updatedAt` |"));
  assert.ok("updatedAt" in example);
  assert.match(example.updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  assert.equal(checkFactoryStatus(example).ok, true);
  assert.equal(checkFactoryStatus(status).ok, true);
});

test("loop has the same field name and allowed values in the tool, reader and docs", (t) => {
  const values = docsLoopValues();
  assert.deepEqual(values, ["running", "paused", "stopped"]);
  assert.deepEqual([...toolLoops], values);
  assert.deepEqual([...readerLoops], values);
  assert.ok(docsText.includes("| `loop` |"));
  assert.ok("loop" in example);

  for (const loop of values) {
    const status = buildStatus({ loop, now: NOW });
    assert.equal(status.loop, loop);
    const read = readThroughReader(t, status);
    assert.equal(read.loop, loop);
  }

  const bad = checkFactoryStatus({ ...buildStatus({ now: NOW }), loop: "mystery" });
  assert.equal(bad.ok, false);
});

test("today.passed is named the same and the reader returns the tool's count", (t) => {
  assert.match(docsText, /^\| `today` \|.*`passed` and `failed`/m);
  assert.ok("passed" in example.today);
  assert.deepEqual(Object.keys(buildStatus({ now: NOW }).today).sort(), ["failed", "passed"]);

  const status = buildStatus({
    ledgerText: ledger(ledgerLine("T25-01-passed-task", "PASS")),
    taskFiles: [{ name: "T25-01-passed-task.md", firstLine: "# T25-01: Passed task" }],
    now: NOW,
  });
  assert.equal(status.today.passed, 1);
  const read = readThroughReader(t, status);
  assert.equal(read.today.passed, 1);
});

test("today.failed is named the same and the reader returns the tool's count", (t) => {
  assert.match(docsText, /^\| `today` \|.*`passed` and `failed`/m);
  assert.ok("failed" in example.today);
  assert.deepEqual(Object.keys(buildStatus({ now: NOW }).today).sort(), ["failed", "passed"]);

  const status = buildStatus({
    ledgerText: ledger(ledgerLine("T25-02-failed-task", "FAIL")),
    taskFiles: [{ name: "T25-02-failed-task.md", firstLine: "# T25-02: Failed task" }],
    now: NOW,
  });
  assert.equal(status.today.failed, 1);
  const read = readThroughReader(t, status);
  assert.equal(read.today.failed, 1);
});

test("tasks is named the same and both sides keep the 200 limit and the same task fields", (t) => {
  assert.ok(docsText.includes("| `tasks` |"));
  assert.ok(/^\| `tasks` \|.*at most 200\b/m.test(docsText));
  assert.equal(toolMaxTasks, 200);
  assert.equal(readerMaxTasks, 200);
  assert.ok("tasks" in example);

  const taskFiles = Array.from({ length: 205 }, (_, i) => ({
    name: `T25-${String(i).padStart(3, "0")}-task.md`,
    firstLine: `# T25-${String(i).padStart(3, "0")}: Task ${i}`,
  }));
  const status = buildStatus({ taskFiles, now: NOW });
  assert.equal(status.tasks.length, 200);
  const read = readThroughReader(t, status);
  assert.equal(read.tasks.length, 200);
  assert.deepEqual(read.tasks, status.tasks);

  const names = Object.keys(status.tasks[0]).sort();
  assert.deepEqual(names, ["id", "state", "title"]);
  assert.deepEqual(Object.keys(example.tasks[0]).sort(), names);
});

test("task id is named the same and both sides require non-empty text", (t) => {
  assert.ok(docsText.includes("`id`"));
  assert.ok("id" in example.tasks[0]);

  const status = buildStatus({
    taskFiles: [{ name: "T25-01-a-task.md", firstLine: "# T25-01: A task" }],
    now: NOW,
  });
  assert.equal(typeof status.tasks[0].id, "string");
  assert.equal(status.tasks[0].id, "T25-01");
  const read = readThroughReader(t, status);
  assert.equal(read.tasks[0].id, "T25-01");

  const blank = buildStatus({
    taskFiles: [{ name: " .md", firstLine: "# : Blank id" }],
    now: NOW,
  });
  assert.equal(blank.tasks.length, 0);

  const bad = checkFactoryStatus({
    ...status,
    tasks: [{ ...status.tasks[0], id: "   " }],
  });
  assert.equal(bad.ok, false);
});

test("task title is named the same and both sides use the 120 character limit", (t) => {
  assert.ok(docsText.includes("`title`"));
  assert.ok(/\bat most 120 characters\b/.test(docsText));
  assert.ok("title" in example.tasks[0]);
  assert.equal(toolMaxTitle, 120);
  assert.equal(readerMaxTitle, 120);

  const status = buildStatus({
    taskFiles: [{ name: "T25-01-long-task.md", firstLine: `# T25-01: ${"x".repeat(150)}` }],
    now: NOW,
  });
  assert.equal(status.tasks[0].title, "x".repeat(120));
  const read = readThroughReader(t, status);
  assert.equal(read.tasks[0].title, "x".repeat(120));

  const bad = checkFactoryStatus({
    ...status,
    tasks: [{ ...status.tasks[0], title: "x".repeat(121) }],
  });
  assert.equal(bad.ok, false);
});

test("task state is named the same and tool, reader and docs allow the same values", (t) => {
  const values = docsStateValues();
  assert.deepEqual(values, ["waiting", "running", "passed", "failed", "held"]);
  assert.deepEqual([...toolStates], values);
  assert.deepEqual([...readerStates], values);
  assert.ok(docsText.includes("`state`"));
  assert.ok("state" in example.tasks[0]);

  const cases = [
    { state: "waiting", ledgerText: ledger(), name: "T25-01-task.md" },
    { state: "running", ledgerText: ledger(ledgerLine("T25-01-task", "RUNNING")), name: "T25-01-task.md" },
    { state: "passed", ledgerText: ledger(ledgerLine("T25-01-task", "PASS")), name: "T25-01-task.md" },
    { state: "failed", ledgerText: ledger(ledgerLine("T25-01-task", "FAIL")), name: "T25-01-task.md" },
    { state: "held", ledgerText: ledger(), name: "HOLD-T25-01-task.md" },
  ];
  for (const item of cases) {
    const status = buildStatus({
      ledgerText: item.ledgerText,
      taskFiles: [{ name: item.name, firstLine: "# T25-01: A task" }],
      now: NOW,
    });
    assert.equal(status.tasks[0].state, item.state);
    const read = readThroughReader(t, status);
    assert.equal(read.tasks[0].state, item.state);
  }

  const bad = checkFactoryStatus({
    ...buildStatus({ now: NOW }),
    tasks: [{ id: "T25-01", title: "Task", state: "asleep" }],
  });
  assert.equal(bad.ok, false);
});
