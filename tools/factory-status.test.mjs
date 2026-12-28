// Tests for the desk tool that builds the factory status file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildStatus } from "./factory-status.mjs";

const HEADER = "time|task|model|result|model seconds|tokens|reason|run folder";
const NOW = new Date("2026-12-19T10:00:00Z");
const TOOL = fileURLToPath(new URL("./factory-status.mjs", import.meta.url));

function ledger(...lines) {
  return [HEADER, ...lines].join("\n") + "\n";
}

function line(task, result, extra = {}) {
  const model = extra.model ?? "vendor/model";
  const seconds = extra.seconds ?? "10";
  const tokens = extra.tokens ?? "input 10 output 5";
  const reason = extra.reason ?? "";
  const folder = extra.folder ?? join(tmpdir(), "run-folder");
  return `21:07|${task}|${model}|${result}|${seconds}|${tokens}|${reason}|${folder}`;
}

function taskFile(id, title, slug = "a-task") {
  return { name: `${id}-${slug}.md`, firstLine: `# ${id}: ${title}` };
}

test("empty ledger leaves a task waiting with zero counts", () => {
  const status = buildStatus({
    ledgerText: HEADER + "\n",
    taskFiles: [taskFile("T22-01", "Chat keeps its conversation", "chat-keeps-conversation")],
    loop: "running",
    now: NOW,
  });
  assert.deepEqual(status, {
    updatedAt: "2026-12-19T10:00:00.000Z",
    loop: "running",
    today: { passed: 0, failed: 0 },
    tasks: [{ id: "T22-01", title: "Chat keeps its conversation", state: "waiting" }],
  });
});

test("PASS after FAIL is passed and counts once", () => {
  const status = buildStatus({
    ledgerText: ledger(
      line("T22-01-chat-keeps-conversation", "FAIL"),
      line("T22-01-chat-keeps-conversation", "PASS"),
    ),
    taskFiles: [taskFile("T22-01", "Chat keeps its conversation", "chat-keeps-conversation")],
    loop: "running",
    now: NOW,
  });
  assert.equal(status.tasks[0].state, "passed");
  assert.deepEqual(status.today, { passed: 1, failed: 0 });
});

test("FAIL after PASS is still passed", () => {
  const status = buildStatus({
    ledgerText: ledger(
      line("T22-02-other-task", "PASS"),
      line("T22-02-other-task", "FAIL"),
    ),
    taskFiles: [taskFile("T22-02", "Another task", "other-task")],
    now: NOW,
  });
  assert.equal(status.tasks[0].state, "passed");
  assert.deepEqual(status.today, { passed: 1, failed: 0 });
});

test("SKIPPED only is failed", () => {
  const status = buildStatus({
    ledgerText: ledger(line("T22-03-skip-me", "SKIPPED")),
    taskFiles: [taskFile("T22-03", "Skip me", "skip-me")],
    now: NOW,
  });
  assert.equal(status.tasks[0].state, "failed");
  assert.deepEqual(status.today, { passed: 0, failed: 1 });
});

test("a HOLD- file is held", () => {
  const status = buildStatus({
    ledgerText: HEADER + "\n",
    taskFiles: [{ name: "HOLD-T22-05-do-later.md", firstLine: "# T22-05: Do later" }],
    now: NOW,
  });
  assert.deepEqual(status.tasks, [{ id: "T22-05", title: "Do later", state: "held" }]);
});

test("_common.md and README.md are left out", () => {
  const status = buildStatus({
    ledgerText: HEADER + "\n",
    taskFiles: [
      { name: "_common.md", firstLine: "# Common: shared rules" },
      { name: "README.md", firstLine: "# README: about this folder" },
      taskFile("T22-01", "Chat keeps its conversation", "chat-keeps-conversation"),
    ],
    now: NOW,
  });
  assert.deepEqual(status.tasks.map((task) => task.id), ["T22-01"]);
});

test("a title over 120 characters is cut to 120", () => {
  const long = "a".repeat(150);
  const status = buildStatus({
    ledgerText: HEADER + "\n",
    taskFiles: [taskFile("T22-01", long, "long-title")],
    now: NOW,
  });
  assert.equal(status.tasks[0].title.length, 120);
  assert.equal(status.tasks[0].title, "a".repeat(120));
});

test("over 200 tasks keeps the last 200 sorted by id", () => {
  const taskFiles = [];
  for (let i = 0; i < 205; i++) {
    const id = `T22-${String(i).padStart(3, "0")}`;
    taskFiles.push(taskFile(id, `Task ${i}`, `task-${i}`));
  }
  const status = buildStatus({ ledgerText: HEADER + "\n", taskFiles, now: NOW });
  assert.equal(status.tasks.length, 200);
  assert.equal(status.tasks[0].id, "T22-005");
  assert.equal(status.tasks[199].id, "T22-204");
});

test("the command writes a parsed status file with no path or ledger details", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-status-"));
  try {
    const ledgerPath = join(dir, "ledger.txt");
    const tasksFolder = join(dir, "tasks");
    const outPath = join(dir, "status.json");
    mkdirSync(tasksFolder);
    const model = "vendor/model-marker";
    const reason = "reason-marker-xyz";
    const runFolder = "/run-folder-marker-xyz";
    const tokens = "input 9160 output 1030";
    writeFileSync(ledgerPath, ledger(
      line("T22-01-chat-keeps-conversation", "PASS", { model, tokens, reason, folder: runFolder }),
    ));
    writeFileSync(join(tasksFolder, "T22-01-chat-keeps-conversation.md"), "# T22-01: Chat keeps its conversation\n");
    writeFileSync(join(tasksFolder, "HOLD-T22-02-do-later.md"), "# T22-02: Do later\n");
    writeFileSync(join(tasksFolder, "_common.md"), "# Common: shared rules\n");
    writeFileSync(join(tasksFolder, "README.md"), "# README: about this folder\n");

    const result = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath, "--loop", "paused",
    ], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);

    const text = readFileSync(outPath, "utf8");
    const status = JSON.parse(text);
    assert.equal(status.loop, "paused");
    assert.equal(typeof status.updatedAt, "string");
    assert.ok(!Number.isNaN(Date.parse(status.updatedAt)));
    assert.deepEqual(status.today, { passed: 1, failed: 0 });
    assert.deepEqual(status.tasks, [
      { id: "T22-01", title: "Chat keeps its conversation", state: "passed" },
      { id: "T22-02", title: "Do later", state: "held" },
    ]);
    for (const marker of [dir, model, reason, runFolder, "9160", "1030"]) {
      assert.equal(text.includes(marker), false, `output mentions ${marker}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing ledger exits 1 and writes nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-status-"));
  try {
    const tasksFolder = join(dir, "tasks");
    const outPath = join(dir, "status.json");
    mkdirSync(tasksFolder);
    writeFileSync(join(tasksFolder, "T22-01-chat-keeps-conversation.md"), "# T22-01: Chat keeps its conversation\n");

    const result = spawnSync(process.execPath, [
      TOOL, "--ledger", join(dir, "missing-ledger.txt"), "--tasks", tasksFolder, "--out", outPath,
    ], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.trim().length > 0);
    assert.equal(existsSync(outPath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
