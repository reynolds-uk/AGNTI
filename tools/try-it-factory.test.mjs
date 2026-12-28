// Tests for the made-up factory files the try-it demo writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFactoryStatus } from "../apps/server/src/factory/status.ts";
import { parseDiff } from "../apps/server/src/factory/parse-diff.ts";
import { demoFactory, writeDemoFactory } from "./try-it-factory.mjs";

const NOW = new Date("2026-12-24T10:00:00.000Z");
const DIFF_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}\.diff$/;

test("the demo factory writes a status that passes the server check and holds the story", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-try-it-factory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const written = writeDemoFactory(dir, NOW);
  const checked = checkFactoryStatus(JSON.parse(readFileSync(written.file, "utf8")));
  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  const status = checked.status;

  assert.equal(status.updatedAt, NOW.toISOString());
  assert.equal(status.loop, "running");
  assert.equal(status.running.length, 1);
  assert.equal(status.tasks.filter((task) => task.state === "running").length, 1);
  assert.equal(status.running[0].task, status.tasks.find((task) => task.state === "running").id);
  assert.equal(status.queue.tasks.length, 4);
  assert.equal(status.queue.rest, 0);
  assert.equal(status.tasks.filter((task) => task.state === "waiting").length, 4);
  assert.equal(status.recent.length, 6);
  assert.equal(status.recent.filter((item) => item.passed).length, 5);
  assert.equal(status.recent.filter((item) => !item.passed).length, 1);
  assert.ok(status.needsYou.length === 1);
  assert.equal(status.needsYou[0].reason, "failed-every-try");
  assert.deepEqual(status.today, { passed: 5, failed: 1 });
  assert.equal(status.waiting.total, 3);
  assert.equal(status.waiting.changes.length, 3);
  for (const change of status.waiting.changes) {
    assert.match(change.task, /^TA-/);
    assert.equal(change.closed, false);
    assert.ok(change.paths.every((path) => path.startsWith("demo-notes/")));
  }
  for (const task of status.tasks) assert.match(task.id, /^TA-/);

  const files = readdirSync(written.changes).sort();
  assert.equal(files.length, 3);
  for (const name of files) {
    assert.match(name, DIFF_NAME);
  }
  assert.deepEqual(
    files,
    status.waiting.changes.map((change) => `${change.task}.diff`).sort(),
  );
  assert.deepEqual(readdirSync(written.inbox), []);
});

test("each waiting diff is a small true git diff of made-up files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-try-it-factory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const written = writeDemoFactory(dir, NOW);
  const status = demoFactory(NOW).status;
  const diffs = new Map();
  for (const name of readdirSync(written.changes)) {
    const text = readFileSync(join(written.changes, name), "utf8");
    const lines = text.trimEnd().split("\n");
    assert.ok(lines.length >= 10 && lines.length <= 40, `${name} has ${lines.length} lines`);
    const parsed = parseDiff(text);
    diffs.set(name.slice(0, -".diff".length), parsed);
  }

  const changes = [...diffs.values()];
  assert.ok(
    changes.some((diff) => diff.files.length === 2 && diff.files.every((file) => file.change === "changed")),
    "one change touches two files",
  );
  const added = changes.find((diff) => diff.files.length === 1 && diff.files[0].change === "new");
  assert.ok(added, "one change adds a new file");
  const renamed = changes.find((diff) => diff.files.length === 1 && diff.files[0].change === "renamed");
  assert.ok(renamed, "one change renames a file");
  assert.notEqual(renamed.files[0].oldPath, renamed.files[0].path);

  for (const change of status.waiting.changes) {
    const parsed = diffs.get(change.task);
    assert.ok(parsed, change.task);
    assert.equal(change.files, parsed.files.length);
    assert.equal(change.added, parsed.added);
    assert.equal(change.removed, parsed.removed);
    assert.deepEqual(
      change.paths,
      parsed.files.map((file) => file.path),
    );
  }
});
