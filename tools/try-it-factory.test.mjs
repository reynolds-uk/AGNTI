// Tests for the made-up factory files the try-it demo writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkFactoryStatus } from "../apps/server/src/factory/status.ts";
import { parseDiff } from "../apps/server/src/factory/parse-diff.ts";
import { demoFactory, demoDeskTwo, writeDemoFactory } from "./try-it-factory.mjs";

const NOW = new Date("2026-12-24T10:00:00.000Z");
const DIFF_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}\.diff$/;
const CONFORMANCE = fileURLToPath(new URL("./factory-conformance.mjs", import.meta.url));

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

test("the demo also makes desk-two in a factories folder named by the environment", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-try-it-factory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const written = writeDemoFactory(dir, NOW);
  assert.equal(written.factories, join(dir, "factories"));
  assert.equal(written.env.AGNTI_FACTORIES, written.factories);
  assert.equal(written.env.AGNTI_FACTORY_FILE, written.file);
  assert.equal(written.deskTwo.file, join(dir, "factories", "desk-two", "factory-status.json"));
  assert.equal(written.deskTwo.inbox, join(dir, "factories", "desk-two", "inbox"));
  assert.equal(written.deskTwo.changes, join(dir, "factories", "desk-two", "changes"));

  const checked = checkFactoryStatus(JSON.parse(readFileSync(written.deskTwo.file, "utf8")));
  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  const status = checked.status;
  assert.equal(status.updatedAt, NOW.toISOString());
  assert.equal(status.waiting.total, 2);
  assert.equal(status.waiting.changes.length, 2);
  assert.equal(status.tasks.filter((task) => task.state === "running").length, 1);
  for (const change of status.waiting.changes) {
    assert.match(change.task, /^TA-/);
    assert.equal(change.closed, false);
    assert.ok(change.paths.every((path) => path.startsWith("shed-notes/")));
  }

  const files = readdirSync(written.deskTwo.changes).sort();
  assert.equal(files.length, 2);
  assert.deepEqual(files, status.waiting.changes.map((change) => `${change.task}.diff`).sort());
  assert.deepEqual(readdirSync(written.deskTwo.inbox), []);

  const first = demoFactory(NOW).status;
  assert.equal(demoDeskTwo(NOW).status.tasks.length > 0, true);
  assert.notDeepEqual(
    status.tasks.map((task) => task.id),
    first.tasks.map((task) => task.id),
    "the second factory holds different made-up work",
  );
  assert.notDeepEqual(
    status.tasks.map((task) => task.title),
    first.tasks.map((task) => task.title),
  );

  const result = spawnSync(process.execPath, [CONFORMANCE, "--dir", join(dir, "factories", "desk-two")], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Conforms to contract 1/);
  const all = spawnSync(process.execPath, [CONFORMANCE, "--all", written.factories], {
    encoding: "utf8",
  });
  assert.equal(all.status, 0, all.stdout + all.stderr);
  assert.match(all.stdout, /== desk-two ==/);
});
