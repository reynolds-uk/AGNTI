// Tests for the tiny reference factory: its output keeps Contract 1.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const FACTORY = fileURLToPath(new URL("./factory-reference.mjs", import.meta.url));
const CONFORMANCE = fileURLToPath(new URL("./factory-conformance.mjs", import.meta.url));

function git(args, cwd) {
  return spawnSync("git", args, { cwd, encoding: "utf8" });
}

const GIT_OK = (() => {
  const probe = spawnSync("git", ["--version"], { encoding: "utf8" });
  return !probe.error && probe.status === 0;
})();

function shellQuote(value) {
  return "'" + String(value).split("'").join("'\\''") + "'";
}

function writeScript(dir, name, lines) {
  const path = join(dir, name);
  writeFileSync(path, lines.join("\n") + "\n");
  return shellQuote(process.execPath) + " " + shellQuote(path);
}

const EDIT_LINES = [
  'import { appendFileSync, existsSync } from "node:fs";',
  'import { basename, join } from "node:path";',
  'const task = process.env.AGNTI_TASK_FILE ?? "";',
  'if (task === "" || !existsSync(task)) process.exit(4);',
  'appendFileSync(join(process.cwd(), "note.txt"), "edited for " + basename(task) + "\\n");',
  'if (process.env.AGNTI_REF_MARKER) appendFileSync(process.env.AGNTI_REF_MARKER, "ran\\n");',
];

function taskText(id, title) {
  return [
    `# ${id}: ${title}`,
    "",
    "A short task.",
    "",
    "**May touch:** `note.txt`",
    "",
    "**Done when:**",
    "```",
    "test -f note.txt",
    "```",
    "",
  ].join("\n");
}

function writeTask(world, filename, id, title) {
  writeFileSync(join(world.tasks, filename), taskText(id, title));
}

function makeWorld() {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-reference-"));
  const shared = join(temp, "shared");
  const tasks = join(shared, "tasks");
  mkdirSync(tasks, { recursive: true });
  const repo = join(temp, "repo");
  mkdirSync(repo);
  const init = git(["init", "-q"], repo);
  assert.equal(init.status, 0, init.stderr);
  writeFileSync(join(repo, "note.txt"), "the first line\n");
  writeFileSync(join(repo, "README.md"), "# Sample\n");
  const add = git(["add", "-A"], repo);
  assert.equal(add.status, 0, add.stderr);
  const commit = git([
    "-c", "user.name=Factory Tester",
    "-c", "user.email=factory@example.test",
    "-c", "commit.gpgsign=false", "commit", "-q", "-m", "Initial",
  ], repo);
  assert.equal(commit.status, 0, commit.stderr);
  const head = git(["rev-parse", "HEAD"], repo).stdout.trim();
  return { temp, shared, tasks, repo, head };
}

function runFactory(world, command, env = {}) {
  return spawnSync(process.execPath, [
    FACTORY, "--dir", world.shared, "--repo", world.repo, "--run", command,
  ], { encoding: "utf8", env: { ...process.env, ...env } });
}

function runConformance(shared) {
  return spawnSync(process.execPath, [CONFORMANCE, "--dir", shared], { encoding: "utf8" });
}

function readStatus(world) {
  return JSON.parse(readFileSync(join(world.shared, "factory-status.json"), "utf8"));
}

function assertRepoUnchanged(world) {
  const head = git(["rev-parse", "HEAD"], world.repo);
  assert.equal(head.status, 0, head.stderr);
  assert.equal(head.stdout.trim(), world.head);
  const status = git(["status", "--porcelain"], world.repo);
  assert.equal(status.status, 0, status.stderr);
  assert.equal(status.stdout, "");
  assert.equal(readFileSync(join(world.repo, "note.txt"), "utf8"), "the first line\n");
}

test("a passing task writes a diff, an order line and a status that conforms", (t) => {
  if (!GIT_OK) {
    t.skip("git is not available");
    return;
  }
  const world = makeWorld();
  try {
    writeTask(world, "T53-01-edit-note.md", "T53-01", "Edit the note");
    const marker = join(world.temp, "marker.txt");
    const command = writeScript(world.temp, "edit.mjs", EDIT_LINES);
    const result = runFactory(world, command, { AGNTI_REF_MARKER: marker });
    assert.equal(result.status, 0, result.stderr);

    const diff = readFileSync(join(world.shared, "changes", "T53-01-edit-note.diff"), "utf8");
    assert.match(diff, /^diff --git a\/note\.txt b\/note\.txt/m);
    assert.match(diff, /\+edited for T53-01-edit-note\.md/);
    const order = readFileSync(join(world.shared, "changes", "order.txt"), "utf8");
    assert.match(order, /^\d{2}:\d{2} chain \+ T53-01-edit-note\b/m);
    assert.equal(readStatus(world).tasks.find((task) => task.id === "T53-01").state, "passed");
    assert.equal(readFileSync(marker, "utf8"), "ran\n");

    const checked = runConformance(world.shared);
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    assert.match(checked.stdout, /Conforms to contract 1/);
    assertRepoUnchanged(world);
  } finally {
    rmSync(world.temp, { recursive: true, force: true });
  }
});

test("a failing command leaves no diff and writes a failed status entry", (t) => {
  if (!GIT_OK) {
    t.skip("git is not available");
    return;
  }
  const world = makeWorld();
  try {
    writeTask(world, "T53-02-fail-task.md", "T53-02", "Fail the task");
    const command = writeScript(world.temp, "fail.mjs", ["process.exit(3);"]);
    const result = runFactory(world, command);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(world.shared, "changes", "T53-02-fail-task.diff")), false);
    assert.equal(existsSync(join(world.shared, "changes", "order.txt")), false);
    const status = readStatus(world);
    assert.equal(status.tasks.find((task) => task.id === "T53-02").state, "failed");
    const recent = status.recent.find((item) => item.task === "T53-02");
    assert.ok(recent, "a recent failure is listed");
    assert.equal(recent.passed, false);
    assert.match(recent.reason, /exited with code 3/);
    assertRepoUnchanged(world);
  } finally {
    rmSync(world.temp, { recursive: true, force: true });
  }
});

test("a held task is skipped and shown as held", (t) => {
  if (!GIT_OK) {
    t.skip("git is not available");
    return;
  }
  const world = makeWorld();
  try {
    writeTask(world, "HOLD-T53-03-hold-later.md", "T53-03", "Hold later");
    const marker = join(world.temp, "marker.txt");
    const command = writeScript(world.temp, "edit.mjs", EDIT_LINES);
    const result = runFactory(world, command, { AGNTI_REF_MARKER: marker });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(join(world.shared, "changes", "HOLD-T53-03-hold-later.diff")), false);
    assert.equal(readStatus(world).tasks.find((task) => task.id === "T53-03").state, "held");
    assertRepoUnchanged(world);
  } finally {
    rmSync(world.temp, { recursive: true, force: true });
  }
});

test("a task file missing a marked line is refused without running", (t) => {
  if (!GIT_OK) {
    t.skip("git is not available");
    return;
  }
  const world = makeWorld();
  try {
    writeFileSync(
      join(world.tasks, "T53-04-no-may.md"),
      "# T53-04: Missing may touch\n\n**Done when:**\n```\ntest -f note.txt\n```\n",
    );
    writeFileSync(
      join(world.tasks, "T53-05-no-done.md"),
      "# T53-05: Missing done when\n\n**May touch:** `note.txt`\n",
    );
    const marker = join(world.temp, "marker.txt");
    const command = writeScript(world.temp, "edit.mjs", EDIT_LINES);
    const result = runFactory(world, command, { AGNTI_REF_MARKER: marker });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(join(world.shared, "changes", "T53-04-no-may.diff")), false);
    assert.equal(existsSync(join(world.shared, "changes", "T53-05-no-done.diff")), false);
    const status = readStatus(world);
    assert.equal(status.tasks.find((task) => task.id === "T53-04").state, "failed");
    assert.equal(status.tasks.find((task) => task.id === "T53-05").state, "failed");
    assert.equal(status.tasks.length, 2);
    assertRepoUnchanged(world);
  } finally {
    rmSync(world.temp, { recursive: true, force: true });
  }
});

test("a task already passed is not run again", (t) => {
  if (!GIT_OK) {
    t.skip("git is not available");
    return;
  }
  const world = makeWorld();
  try {
    writeTask(world, "T53-06-once.md", "T53-06", "Run once");
    const marker = join(world.temp, "marker.txt");
    const command = writeScript(world.temp, "edit.mjs", EDIT_LINES);
    const first = runFactory(world, command, { AGNTI_REF_MARKER: marker });
    assert.equal(first.status, 0, first.stderr);
    const firstDiff = readFileSync(join(world.shared, "changes", "T53-06-once.diff"), "utf8");
    const firstOrder = readFileSync(join(world.shared, "changes", "order.txt"), "utf8");

    const second = runFactory(world, command, { AGNTI_REF_MARKER: marker });
    assert.equal(second.status, 0, second.stderr);
    assert.equal(readFileSync(marker, "utf8"), "ran\n");
    assert.equal(readFileSync(join(world.shared, "changes", "T53-06-once.diff"), "utf8"), firstDiff);
    assert.equal(readFileSync(join(world.shared, "changes", "order.txt"), "utf8"), firstOrder);
    assertRepoUnchanged(world);
  } finally {
    rmSync(world.temp, { recursive: true, force: true });
  }
});

test("links out of the shared folder are never followed", (t) => {
  if (!GIT_OK) {
    t.skip("git is not available");
    return;
  }
  const world = makeWorld();
  try {
    const outsideTask = join(world.temp, "outside-task.md");
    writeFileSync(outsideTask, taskText("T53-07-linked", "Linked task"));
    const linkedTask = join(world.tasks, "T53-07-linked.md");
    symlinkSync(outsideTask, linkedTask);
    const marker = join(world.temp, "marker.txt");
    const command = writeScript(world.temp, "edit.mjs", EDIT_LINES);
    const result = runFactory(world, command, { AGNTI_REF_MARKER: marker });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(join(world.shared, "changes", "T53-07-linked.diff")), false);
    assert.equal(readFileSync(outsideTask, "utf8"), taskText("T53-07-linked", "Linked task"));

    const outsideChanges = join(world.temp, "outside-changes");
    mkdirSync(outsideChanges);
    const shared2 = join(world.temp, "shared2");
    mkdirSync(join(shared2, "tasks"), { recursive: true });
    writeTask({ tasks: join(shared2, "tasks") }, "T53-08-edit.md", "T53-08", "Edit");
    symlinkSync(outsideChanges, join(shared2, "changes"), "dir");
    const refused = runFactory({ shared: shared2, repo: world.repo }, command);
    assert.notEqual(refused.status, 0);
    assert.deepEqual(readdirSync(outsideChanges), []);
    assertRepoUnchanged(world);
  } finally {
    rmSync(world.temp, { recursive: true, force: true });
  }
});
