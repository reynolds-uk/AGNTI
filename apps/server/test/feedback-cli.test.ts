import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/record/record.ts";
import { FeedbackStore } from "../src/record/feedback.ts";
import { JobStore } from "../src/jobs/jobs.ts";

const CLI = fileURLToPath(new URL("../src/record/feedback-cli.ts", import.meta.url));

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

const tempRoot = () => mkdtempSync(join(tmpdir(), "agnti-miss-list-"));

test("prints every miss newest first with its date, question, answer cut to 400 characters, note and model", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    let now = "2026-12-14T09:00:00.000Z";
    const feedback = new FeedbackStore(store.db, () => now);

    const older = feedback.add({
      kind: "answer",
      about: "What did we decide about the roof?",
      asked: "What did we decide about the roof?",
      answered: "a".repeat(450),
      note: "The figure was wrong.",
      model: "small-local-model",
    });
    feedback.close(older.id);

    now = "2026-12-15T09:00:00.000Z";
    feedback.add({
      kind: "screen",
      about: "Today screen",
      note: "The count did not match.",
    });
    writeFileSync(join(data, "sign-in-code.txt"), "sign-in-words-9876", "utf8");
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    const out = result.stdout;
    assert.match(out, /^# Miss list/m);
    assert.match(out, /## the 15th of December/);
    assert.match(out, /## the 14th of December/);
    assert.ok(out.indexOf("## the 15th of December") < out.indexOf("## the 14th of December"));
    assert.match(out, /What was asked: What did we decide about the roof\?/);
    assert.ok(out.includes("a".repeat(400)));
    assert.ok(!out.includes("a".repeat(401)));
    assert.match(out, /Note: The figure was wrong\./);
    assert.match(out, /Model: small-local-model/);
    assert.match(out, /Note: The count did not match\./);
    assert.ok(!out.includes(root));
    assert.ok(!out.includes("<folder>"));
    assert.ok(!out.includes("sign-in-words-9876"));
    assert.equal(result.stderr, "");
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("a job's miss shows what the record knows: ask, verdict and model", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    const now = "2026-12-15T09:00:00.000Z";
    store = new RecordStore({ path: join(data, "record.sqlite"), now: () => now });
    const jobs = new JobStore(store.db, () => now);
    const job = jobs.create({
      id: "job-1",
      title: "Check cedar prices",
      lane: "research",
      budgetPence: 0,
      ask: "Find cedar prices from the three suppliers.",
      model: "local-job-model",
    });
    jobs.finish(job.id, "passed", "Three prices found.");
    const feedback = new FeedbackStore(store.db, () => now);
    feedback.add({ kind: "job", about: job.title, note: "The middle price was missing." });
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /What was asked: Find cedar prices from the three suppliers\./);
    assert.match(result.stdout, /What was answered: Three prices found\./);
    assert.match(result.stdout, /Model: local-job-model/);
    assert.match(result.stdout, /Note: The middle price was missing\./);
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("--since keeps misses from that day onward and --out writes the same Markdown", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    const output = join(root, "misses.md");
    store = new RecordStore({ path: join(data, "record.sqlite") });
    let now = "2026-12-14T09:00:00.000Z";
    const feedback = new FeedbackStore(store.db, () => now);
    feedback.add({ kind: "answer", about: "Old question", note: "old miss" });
    now = "2026-12-15T09:00:00.000Z";
    feedback.add({ kind: "answer", about: "New question", note: "new miss" });
    store.close();
    store = null;

    const all = runCli(["--data", data, "--since", "2026-12-15", "--out", output]);
    assert.equal(all.status, 0, all.stderr);
    assert.match(all.stdout, /New question/);
    assert.doesNotMatch(all.stdout, /Old question/);
    assert.equal(readFileSync(output, "utf8"), all.stdout);

    const none = runCli(["--data", data, "--since", "2026-12-16"]);
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /No misses are recorded\./);
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing folder or a folder with no record gives a plain message and exit 1", () => {
  const root = tempRoot();
  try {
    const missing = join(root, "missing");
    const missingRun = runCli(["--data", missing]);
    assert.equal(missingRun.status, 1);
    assert.match(missingRun.stderr, /The data folder does not exist\./);
    assert.ok(!missingRun.stderr.includes(root));
    assert.equal(missingRun.stdout, "");

    const empty = join(root, "empty");
    mkdirSync(empty);
    const emptyRun = runCli(["--data", empty]);
    assert.equal(emptyRun.status, 1);
    assert.match(emptyRun.stderr, /There is no record in that folder\./);
    assert.ok(!emptyRun.stderr.includes(root));
    assert.equal(emptyRun.stdout, "");

    const bad = runCli(["--data", empty, "--since", "2026-13-40"]);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /usage:/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an empty record has no misses and exits 0", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    store.close();
    store = null;
    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /No misses are recorded\./);
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});
