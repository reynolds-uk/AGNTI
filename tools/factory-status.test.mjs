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

function diffFile(path, addedLines = 0, removedLines = 0, extra = "") {
  const lines = [`diff --git a/${path} b/${path}`];
  if (extra) lines.push(extra);
  lines.push(`--- a/${path}`, `+++ b/${path}`);
  const oldCount = Math.max(removedLines, 1);
  const newCount = Math.max(addedLines, 1);
  lines.push(`@@ -1,${oldCount} +1,${newCount} @@`);
  for (let i = 0; i < removedLines; i++) lines.push(`-old line ${i}`);
  for (let i = 0; i < addedLines; i++) lines.push(`+new line ${i}`);
  return lines.join("\n") + "\n";
}

test("waiting counts a new file, a deleted file, a rename, a binary file and several files", () => {
  const chain = [
    "20:01 chain + T60-01-new (abc123, full check passed)",
    "20:02 chain + T60-02-deleted (def456, full check passed)",
    "20:03 chain + T60-03-rename (ghi789, full check passed)",
    "20:04 chain + T60-04-binary (jkl012, full check passed)",
    "20:05 chain + T60-05-many (mno345, full check passed)",
    "20:06 not a chain line",
  ].join("\n") + "\n";
  const diffs = {
    "T60-01-new": [
      "diff --git a/apps/server/src/new.ts b/apps/server/src/new.ts",
      "new file mode 100644",
      "index 0000000..1111111",
      "--- /dev/null",
      "+++ b/apps/server/src/new.ts",
      "@@ -0,0 +1,2 @@",
      "+const a = 1;",
      "+const b = 2;",
    ].join("\n") + "\n",
    "T60-02-deleted": [
      "diff --git a/old.txt b/old.txt",
      "deleted file mode 100644",
      "--- a/old.txt",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-one",
      "-two",
    ].join("\n") + "\n",
    "T60-03-rename": [
      "diff --git a/old-name.ts b/new-name.ts",
      "similarity index 100%",
      "rename from old-name.ts",
      "rename to new-name.ts",
    ].join("\n") + "\n",
    "T60-04-binary": [
      "diff --git a/assets/logo.png b/assets/logo.png",
      "new file mode 100644",
      "index 0000000..1111111",
      "Binary files /dev/null and b/assets/logo.png differ",
    ].join("\n") + "\n",
    "T60-05-many": diffFile("apps/web/a.tsx", 3, 1, "index 1..2 100644") + diffFile("apps/server/b.ts", 2, 4),
  };
  const status = buildStatus({ ledgerText: ledger(), now: NOW, chainText: chain, diffTexts: diffs });
  assert.equal(status.waiting.total, 5);
  assert.deepEqual(status.waiting.changes.map((change) => [
    change.task,
    change.at,
    change.files,
    change.added,
    change.removed,
    change.paths,
    change.closed,
  ]), [
    ["T60-01-new", "20:01", 1, 2, 0, ["apps/server/src/new.ts"], false],
    ["T60-02-deleted", "20:02", 1, 0, 2, ["old.txt"], false],
    ["T60-03-rename", "20:03", 1, 0, 0, ["new-name.ts"], false],
    ["T60-04-binary", "20:04", 1, 0, 0, ["assets/logo.png"], false],
    ["T60-05-many", "20:05", 2, 5, 5, ["apps/web/a.tsx", "apps/server/b.ts"], false],
  ]);
  assert.equal(status.waiting.files, 6);
  assert.equal(status.waiting.added, 7);
  assert.equal(status.waiting.removed, 7);
});

test("waiting marks closed places, keeps eight paths, skips missing diffs and keeps the newest 400", () => {
  const closedDiff = diffFile("apps/gateway/index.ts", 1, 0) + diffFile("package.json", 1, 1);
  const openDiff = ["tools/a.mjs", "packages/x/b.ts", "docs/c.md", "apps/d.ts", "packs/e.md", "deploy/f", "README.md", "apps/web/g.tsx", "apps/web/h.tsx"]
    .map((path) => diffFile(path, 1, 0)).join("");
  const chainLines = [
    "19:00 chain + T61-01-closed (aaa, full check passed)",
    "19:01 chain + T61-02-open (bbb, full check passed)",
    "19:02 chain + T61-03-missing (ccc, full check passed)",
  ];
  const diffs = {
    "T61-01-closed": closedDiff,
    "T61-02-open": openDiff,
  };
  const status = buildStatus({
    ledgerText: ledger(),
    now: NOW,
    chainText: chainLines.join("\n") + "\n",
    diffTexts: diffs,
  });
  assert.equal(status.waiting.total, 2);
  assert.equal(status.waiting.changes[0].closed, true);
  assert.equal(status.waiting.changes[1].closed, false);
  assert.equal(status.waiting.changes[1].files, 9);
  assert.equal(status.waiting.changes[1].paths.length, 8);
  assert.equal(status.waiting.changes[1].paths[7], "apps/web/g.tsx");

  const manyChain = [];
  const manyDiffs = new Map();
  for (let i = 1; i <= 405; i++) {
    const task = `T62-${String(i).padStart(3, "0")}`;
    manyChain.push(`20:00 chain + ${task} (id, full check passed)`);
    manyDiffs.set(task, diffFile(`tools/file-${i}.txt`, 1, 0));
  }
  const many = buildStatus({
    ledgerText: ledger(),
    now: NOW,
    chainText: manyChain.join("\n") + "\n",
    diffTexts: manyDiffs,
  });
  assert.equal(many.waiting.total, 405);
  assert.equal(many.waiting.changes.length, 400);
  assert.equal(many.waiting.changes[0].task, "T62-006");
  assert.equal(many.waiting.changes[399].task, "T62-405");
  assert.equal(many.waiting.files, 405);
  assert.equal(many.waiting.added, 405);
});

test("needsYou lists the four reasons newest first, skips waiting, running and later passes, and carries no model or path", () => {
  const model = "vendor/model-marker";
  const reason = "private-folder-marker/model-output-marker";
  const status = buildStatus({
    ledgerText: ledger(
      datedLine("2026-12-19T09:00:00Z", "T70-01-fail-all", "FAIL", { model }),
      datedLine("2026-12-19T09:01:00Z", "T70-01-fail-all", "FAIL", { model: "vendor/other" }),
      datedLine("2026-12-19T09:02:00Z", "T70-02-pass-then-skip", "PASS", { model }),
      datedLine("2026-12-19T09:03:00Z", "T70-02-pass-then-skip", "SKIPPED", { model, reason }),
      datedLine("2026-12-19T09:04:00Z", "T70-03-time-limit", "STOPPED", { model }),
      datedLine("2026-12-19T09:05:00Z", "T70-03-time-limit", "STOPPED", { model: "vendor/other" }),
      datedLine("2026-12-19T09:06:00Z", "T70-05-passed", "PASS", { model }),
      datedLine("2026-12-19T09:07:00Z", "T70-06-fail-then-pass", "FAIL", { model }),
      datedLine("2026-12-19T09:08:00Z", "T70-06-fail-then-pass", "PASS", { model }),
      datedLine("2026-12-19T09:09:00Z", "T70-07-one-model-passed", "FAIL", { model }),
      datedLine("2026-12-19T09:10:00Z", "T70-07-one-model-passed", "PASS", { model: "vendor/other" }),
      datedLine("2026-12-19T09:11:00Z", "T70-09-fail-then-heat", "FAIL", { model }),
      datedLine("2026-12-19T09:12:00Z", "T70-09-fail-then-heat", "HEAT", { model }),
      datedLine("2026-12-19T09:13:00Z", "T70-09-fail-then-heat", "NOT TRIED", { model }),
      datedLine("2026-12-19T09:14:00Z", "T70-10-running", "RUNNING", { model }),
    ),
    taskFiles: [
      taskFile("T70-01", "Fail all", "fail-all"),
      taskFile("T70-02", "Pass then skip", "pass-then-skip"),
      taskFile("T70-03", "Time limit", "time-limit"),
      { name: "HOLD-T70-04-later.md", firstLine: "# T70-04: Later" },
      taskFile("T70-05", "Passed", "passed"),
      taskFile("T70-06", "Fail then pass", "fail-then-pass"),
      taskFile("T70-07", "One model passed", "one-model-passed"),
      taskFile("T70-08", "Heat only", "heat-only"),
      taskFile("T70-09", "Fail then heat", "fail-then-heat"),
      taskFile("T70-10", "Running", "running"),
    ],
    now: NOW,
  });
  assert.deepEqual(status.needsYou, [
    { task: "T70-04", reason: "held", at: NOW.toISOString() },
    { task: "T70-09", reason: "failed-every-try", at: "2026-12-19T09:11:00Z" },
    { task: "T70-03", reason: "stopped-by-the-time-limit", at: "2026-12-19T09:05:00Z" },
    { task: "T70-02", reason: "refused-when-joined", at: "2026-12-19T09:03:00Z" },
    { task: "T70-01", reason: "failed-every-try", at: "2026-12-19T09:01:00Z" },
  ]);
  const text = JSON.stringify(status.needsYou);
  assert.equal(text.includes(model), false);
  assert.equal(text.includes("model-output-marker"), false);
  assert.equal(text.includes("private-folder-marker"), false);
  assert.equal(status.idleSince, undefined);
  assert.equal(status.running.length, 1);
});

test("needsYou keeps the newest 30 and leaves the field out when nothing needs a person", () => {
  const lines = [];
  const taskFiles = [];
  for (let i = 0; i < 35; i++) {
    const id = `T71-${String(i).padStart(3, "0")}`;
    const time = new Date(Date.parse("2026-12-19T09:00:00Z") + i * 1000).toISOString();
    lines.push(datedLine(time, `${id}-task-${i}`, "FAIL"));
    taskFiles.push(taskFile(id, `Task ${i}`, `task-${i}`));
  }
  const status = buildStatus({ ledgerText: ledger(...lines), taskFiles, now: NOW });
  assert.equal(status.needsYou.length, 30);
  assert.equal(status.needsYou[0].task, "T71-034");
  assert.equal(status.needsYou[29].task, "T71-005");
  assert.equal(status.needsYou[0].at, "2026-12-19T09:00:34.000Z");

  const clean = buildStatus({
    ledgerText: ledger(datedLine("2026-12-19T09:00:00Z", "T72-01-passed", "PASS")),
    taskFiles: [taskFile("T72-01", "Passed", "passed")],
    now: NOW,
  });
  assert.equal("needsYou" in clean, false);
});

test("idleSince is the last counted result time only when nothing runs and nothing waits", () => {
  const passed = taskFile("T73-01", "Passed", "passed");
  const ledgerText = ledger(
    datedLine("2026-12-19T09:00:00Z", "T73-01-passed", "PASS"),
    datedLine("2026-12-19T09:40:00Z", "T73-01-passed", "HEAT"),
    datedLine("2026-12-19T09:50:00Z", "T73-01-passed", "NOT TRIED"),
  );
  const idle = buildStatus({ ledgerText, taskFiles: [passed], loop: "paused", now: NOW });
  assert.equal(idle.idleSince, "2026-12-19T09:00:00Z");

  const waiting = buildStatus({
    ledgerText,
    taskFiles: [passed, taskFile("T73-02", "Waiting", "waiting")],
    now: NOW,
  });
  assert.equal("idleSince" in waiting, false);

  const running = buildStatus({
    ledgerText: ledger(datedLine("2026-12-19T09:00:00Z", "T73-01-passed", "RUNNING")),
    taskFiles: [passed],
    now: NOW,
  });
  assert.equal("idleSince" in running, false);

  const empty = buildStatus({
    ledgerText: HEADER + "\n",
    taskFiles: [taskFile("T73-03", "Held later", "later")].map((file) => ({
      name: `HOLD-${file.name}`,
      firstLine: file.firstLine,
    })),
    now: NOW,
  });
  assert.equal("idleSince" in empty, false);

  const heldWithResult = buildStatus({
    ledgerText: ledger(datedLine("2026-12-19T09:15:00Z", "T73-04-held", "PASS")),
    taskFiles: [{ name: "HOLD-T73-04-held.md", firstLine: "# T73-04: Held" }],
    now: NOW,
  });
  assert.equal(heldWithResult.idleSince, "2026-12-19T09:15:00Z");
  assert.equal("needsYou" in heldWithResult, false);
});

test("waiting or running is not listed in needsYou even with an earlier failure, and a HOLD- failure is held", () => {
  const status = buildStatus({
    ledgerText: ledger(
      datedLine("2026-12-19T09:00:00Z", "T74-01-running-later", "FAIL"),
      datedLine("2026-12-19T09:01:00Z", "T74-01-running-later", "RUNNING"),
      datedLine("2026-12-19T09:02:00Z", "T74-02-held-failed", "FAIL"),
    ),
    taskFiles: [
      taskFile("T74-01", "Running later", "running-later"),
      { name: "HOLD-T74-02-held-failed.md", firstLine: "# T74-02: Held failed" },
      taskFile("T74-03", "Waiting", "waiting"),
    ],
    now: NOW,
  });
  assert.deepEqual(status.needsYou, [
    { task: "T74-02", reason: "held", at: "2026-12-19T09:02:00Z" },
  ]);
});

test("a refused task without an earlier pass is a plain failure, and a later pass clears the refusal", () => {
  const status = buildStatus({
    ledgerText: ledger(
      datedLine("2026-12-19T09:00:00Z", "T75-01-skipped-only", "SKIPPED"),
      datedLine("2026-12-19T09:01:00Z", "T75-02-skip-then-pass", "PASS"),
      datedLine("2026-12-19T09:02:00Z", "T75-02-skip-then-pass", "SKIPPED"),
      datedLine("2026-12-19T09:03:00Z", "T75-02-skip-then-pass", "PASS"),
    ),
    taskFiles: [
      taskFile("T75-01", "Skipped only", "skipped-only"),
      taskFile("T75-02", "Skip then pass", "skip-then-pass"),
    ],
    now: NOW,
  });
  assert.deepEqual(status.needsYou, [
    { task: "T75-01", reason: "failed-every-try", at: "2026-12-19T09:00:00Z" },
  ]);
});

test("the command writes idleSince and needsYou without any path or model output", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-status-"));
  try {
    const ledgerPath = join(dir, "ledger.txt");
    const tasksFolder = join(dir, "tasks");
    const outPath = join(dir, "status.json");
    mkdirSync(tasksFolder);
    const model = "vendor/model-marker";
    const runFolder = "/run-folder-marker-xyz";
    writeFileSync(ledgerPath, ledger(
      datedLine("2026-12-19T09:00:00Z", "T76-01-failed", "FAIL", { model, folder: runFolder }),
    ));
    writeFileSync(join(tasksFolder, "T76-01-failed.md"), "# T76-01: Failed\n");

    const result = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath,
    ], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const text = readFileSync(outPath, "utf8");
    const status = JSON.parse(text);
    assert.equal(status.idleSince, "2026-12-19T09:00:00Z");
    assert.deepEqual(status.needsYou, [
      { task: "T76-01", reason: "failed-every-try", at: "2026-12-19T09:00:00Z" },
    ]);
    for (const marker of [dir, model, runFolder]) {
      assert.equal(text.includes(marker), false, `output mentions ${marker}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the command writes waiting from --patches and --chain without any diff text or absolute path", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-status-"));
  try {
    const ledgerPath = join(dir, "ledger.txt");
    const tasksFolder = join(dir, "tasks");
    const patchesFolder = join(dir, "patches");
    const chainPath = join(dir, "chain.txt");
    const outPath = join(dir, "status.json");
    mkdirSync(tasksFolder);
    mkdirSync(patchesFolder);
    writeFileSync(ledgerPath, ledger());
    writeFileSync(chainPath, [
      "20:03 chain + T63-01-waiting (abc123, full check passed)",
      "20:04 chain + T63-02-missing (def456, full check passed)",
    ].join("\n") + "\n");
    const marker = "diff-content-marker-xyz";
    writeFileSync(join(patchesFolder, "T63-01-waiting.diff"), [
      "diff --git a/apps/helper/run.sh b/apps/helper/run.sh",
      "--- a/apps/helper/run.sh",
      "+++ b/apps/helper/run.sh",
      "@@ -1 +1 @@",
      `-${marker}`,
      `+${marker}-changed`,
    ].join("\n") + "\n");

    const without = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath,
    ], { encoding: "utf8" });
    assert.equal(without.status, 0, without.stderr);
    assert.equal("waiting" in JSON.parse(readFileSync(outPath, "utf8")), false);

    const withBoth = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath,
      "--patches", patchesFolder, "--chain", chainPath,
    ], { encoding: "utf8" });
    assert.equal(withBoth.status, 0, withBoth.stderr);
    const text = readFileSync(outPath, "utf8");
    const status = JSON.parse(text);
    assert.deepEqual(status.waiting, {
      total: 1,
      files: 1,
      added: 1,
      removed: 1,
      changes: [{
        task: "T63-01-waiting",
        at: "20:03",
        files: 1,
        added: 1,
        removed: 1,
        paths: ["apps/helper/run.sh"],
        closed: true,
      }],
    });
    assert.equal(text.includes(marker), false);
    assert.equal(text.includes(dir), false);

    const missingPool = spawnSync(process.execPath, [
      TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath,
      "--patches", join(dir, "missing"), "--chain", chainPath,
    ], { encoding: "utf8" });
    assert.equal(missingPool.status, 1);
    assert.ok(missingPool.stderr.trim().length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
