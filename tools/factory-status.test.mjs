// Tests for the desk tool that builds the factory status file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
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
    running: [],
    queue: {
      tasks: [{ id: "T22-01", title: "Chat keeps its conversation" }],
      rest: 0,
    },
    recent: [],
    held: [],
    heatStopsToday: 0,
    passesAllTime: 0,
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

function datedLine(time, task, result, extra = {}) {
  const model = extra.model ?? "vendor/model";
  const seconds = extra.seconds ?? "10";
  const tokens = extra.tokens ?? "input 10 output 5";
  const reason = extra.reason ?? "";
  const folder = extra.folder ?? join(tmpdir(), "run-folder");
  return `${time}|${task}|${model}|${result}|${seconds}|${tokens}|${reason}|${folder}`;
}

test("a real ledger with heat stops and retries keeps states, recent results and trimmed reasons", () => {
  const homePath = join(homedir(), "work", "project", "src", "file.ts");
  const longReason = `${homePath} ${"x".repeat(240)}`;
  const ledgerText = ledger(
    datedLine("2026-12-19T09:00:00Z", "T51-01-first", "PASS"),
    datedLine("2026-12-19T09:05:00Z", "T51-02-second", "FAIL", { reason: `${homePath}: expected true` }),
    datedLine("2026-12-19T09:10:00Z", "T51-03-third", "HEAT", { reason: "heat limit" }),
    datedLine("2026-12-19T09:11:00Z", "T51-03-third", "NOT TRIED", { reason: "after heat" }),
    datedLine("2026-12-19T09:12:00Z", "T51-02-second", "ERROR", { reason: "model stopped" }),
    datedLine("2026-12-19T09:13:00Z", "T51-02-second", "STOPPED", { reason: "stopped by hand" }),
    datedLine("2026-12-19T09:15:00Z", "T51-02-second", "PASS"),
    datedLine("2026-12-19T09:20:00Z", "T51-04-fourth", "FAIL", { reason: longReason }),
    datedLine("2026-12-19T09:25:00Z", "T51-05-fifth", "PASS"),
    datedLine("2026-12-19T09:26:00Z", "T51-05-fifth", "FAIL", { reason: "later fail" }),
    datedLine("2026-12-18T09:30:00Z", "T51-03-third", "HEAT"),
    datedLine("09:31", "T51-03-third", "HEAT"),
    datedLine("2026-12-19T09:32:00Z", "T51-09-gone", "PASS"),
  );
  const status = buildStatus({
    ledgerText,
    taskFiles: [
      taskFile("T51-01", "First task", "first"),
      taskFile("T51-02", "Second task", "second"),
      taskFile("T51-03", "Third task", "third"),
      taskFile("T51-04", "Fourth task", "fourth"),
      taskFile("T51-05", "Fifth task", "fifth"),
    ],
    loop: "running",
    now: NOW,
  });

  const states = new Map(status.tasks.map((task) => [task.id, task.state]));
  assert.deepEqual(
    ["T51-01", "T51-02", "T51-03", "T51-04", "T51-05"].map((id) => states.get(id)),
    ["passed", "passed", "waiting", "failed", "passed"],
  );
  assert.deepEqual(status.today, { passed: 3, failed: 1 });
  assert.equal(status.passesAllTime, 4);
  assert.equal(status.heatStopsToday, 2);
  assert.deepEqual(status.queue, {
    tasks: [{ id: "T51-03", title: "Third task" }],
    rest: 0,
  });

  assert.deepEqual(status.recent.map((entry) => [entry.task, entry.passed]), [
    ["T51-01", true],
    ["T51-02", false],
    ["T51-02", false],
    ["T51-02", false],
    ["T51-02", true],
    ["T51-04", false],
    ["T51-05", true],
    ["T51-05", false],
    ["T51-09", true],
  ]);
  assert.equal("reason" in status.recent[0], false);
  const trimmed = status.recent[1].reason;
  assert.ok(trimmed.includes("src/file.ts"));
  assert.equal(trimmed.includes(homedir()), false);
  const long = status.recent[5].reason;
  assert.equal(long.length, 160);
  assert.equal(long.includes(homedir()), false);
});

test("HEAT and NOT TRIED are never failures while STOPPED is, and recent keeps the last 30 tries", () => {
  const lines = [
    "09:00|T52-01-heat|vendor/model|HEAT|0||heat|/run",
    "09:01|T52-02-not-tried|vendor/model|NOT TRIED|0||not tried|/run",
    "09:02|T52-03-stopped|vendor/model|STOPPED|5||stopped|/run",
  ];
  for (let i = 1; i <= 35; i++) {
    const id = `T52-${String(i + 10).padStart(2, "0")}-try-${i}`;
    lines.push(datedLine(`2026-12-19T09:${String(i).padStart(2, "0")}:00Z`, id, "PASS"));
  }
  const status = buildStatus({
    ledgerText: ledger(...lines),
    taskFiles: [
      taskFile("T52-01", "Heat only", "heat"),
      taskFile("T52-02", "Not tried only", "not-tried"),
      taskFile("T52-03", "Stopped only", "stopped"),
    ],
    now: NOW,
  });
  const states = new Map(status.tasks.map((task) => [task.id, task.state]));
  assert.equal(states.get("T52-01"), "waiting");
  assert.equal(states.get("T52-02"), "waiting");
  assert.equal(states.get("T52-03"), "failed");
  assert.deepEqual(status.today, { passed: 0, failed: 1 });
  assert.equal(status.heatStopsToday, 1);
  assert.equal(status.recent.length, 30);
  assert.deepEqual(status.recent[0], {
    task: "T52-16",
    passed: true,
    when: "2026-12-19T09:06:00Z",
  });
  assert.equal(status.recent[29].task, "T52-45");
  assert.equal(status.passesAllTime, 35);
});

test("running lanes are bounded, queue keeps the first 50 waiting with the rest count, and held lists HOLD files", () => {
  const taskFiles = [];
  for (let i = 0; i < 60; i++) {
    const id = `T53-${String(i).padStart(3, "0")}`;
    taskFiles.push(taskFile(id, `Waiting ${i}`, `waiting-${i}`));
  }
  taskFiles.push({ name: "HOLD-T53-900-later.md", firstLine: "# T53-900: Later" });
  const lines = [];
  for (let i = 0; i < 20; i++) {
    const id = `T54-${String(i).padStart(2, "0")}`;
    lines.push(datedLine("2026-12-19T09:00:00Z", `${id}-running`, "RUNNING", { seconds: String(i * 10) }));
  }
  const status = buildStatus({
    ledgerText: ledger(...lines),
    taskFiles,
    now: NOW,
  });
  assert.equal(status.running.length, 16);
  assert.deepEqual(status.running[0], { lane: 1, task: "T54-00", seconds: 0 });
  assert.deepEqual(status.running[15], { lane: 16, task: "T54-15", seconds: 150 });
  assert.equal(status.queue.tasks.length, 50);
  assert.equal(status.queue.tasks[0].id, "T53-000");
  assert.equal(status.queue.tasks[49].id, "T53-049");
  assert.equal(status.queue.rest, 10);
  assert.deepEqual(status.held, [{ id: "T53-900", title: "Later" }]);
});

test("usage reads week and month percents from the last line and the command writes --usage", () => {
  const parsed = buildStatus({
    ledgerText: ledger(),
    now: NOW,
    usageText: "week 10% month 4%\n2026-12-19 week: 42% month: 17.5%\n\n",
  });
  assert.deepEqual(parsed.usage, { week: 42, month: 17.5 });
  const plain = buildStatus({ ledgerText: ledger(), now: NOW, usageText: "2026-12-19, 42%, 17%" });
  assert.deepEqual(plain.usage, { week: 42, month: 17 });
  const bad = buildStatus({ ledgerText: ledger(), now: NOW, usageText: "no percents here" });
  assert.equal("usage" in bad, false);

  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-status-"));
  try {
    const ledgerPath = join(dir, "ledger.txt");
    const tasksFolder = join(dir, "tasks");
    const usagePath = join(dir, "usage.txt");
    const outPath = join(dir, "status.json");
    mkdirSync(tasksFolder);
    writeFileSync(ledgerPath, ledger(line("T55-01-usage-task", "PASS")));
    writeFileSync(join(tasksFolder, "T55-01-usage-task.md"), "# T55-01: Usage task\n");
    writeFileSync(usagePath, "old week 1% month 1%\nweek 55% month 23%\n");

    const withoutUsage = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath,
    ], { encoding: "utf8" });
    assert.equal(withoutUsage.status, 0, withoutUsage.stderr);
    assert.equal("usage" in JSON.parse(readFileSync(outPath, "utf8")), false);

    const withUsage = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath, "--usage", usagePath,
    ], { encoding: "utf8" });
    assert.equal(withUsage.status, 0, withUsage.stderr);
    assert.deepEqual(JSON.parse(readFileSync(outPath, "utf8")).usage, { week: 55, month: 23 });

    writeFileSync(outPath, "untouched");
    const missingUsage = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath,
      "--usage", join(dir, "missing-usage.txt"),
    ], { encoding: "utf8" });
    assert.equal(missingUsage.status, 1);
    assert.ok(missingUsage.stderr.trim().length > 0);
    assert.equal(readFileSync(outPath, "utf8"), "untouched");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
