import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { RecordStore } from "../src/record/record.ts";
import { FeedbackStore } from "../src/record/feedback.ts";
import { runCli as run } from "./run-cli.ts";
import { dayKey } from "../../../packages/shared/src/day.ts";

const CLI = fileURLToPath(new URL("../src/record/feedback-cli.ts", import.meta.url));

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  return run(CLI, args);
}

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "agnti-feedback-edges-"));
}

test("an empty record prints the plain no-misses line and exits 0", () => {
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
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "# Miss list\n\nNo misses are recorded.\n");
    assert.ok(!result.stdout.includes(root));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("prints all 500 misses on one page without losing any", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const insert = store.db.prepare(
      "INSERT INTO feedback (kind, about, note, created_at) VALUES (?, ?, ?, ?)",
    );
    store.db.exec("BEGIN");
    for (let i = 0; i < 500; i++) {
      insert.run("answer", `question ${i}`, `note ${i}`, "2026-12-15T09:00:00.000Z");
    }
    store.db.exec("COMMIT");
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal((result.stdout.match(/^## /gm) ?? []).length, 500);
    assert.ok(result.stdout.includes("question 499"));
    assert.ok(result.stdout.includes("question 0"));
    assert.ok(result.stdout.indexOf("question 499") < result.stdout.indexOf("question 0"));
    assert.ok(!result.stdout.includes(root));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("a miss with no note still shows its question and answer, without a note line", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({
      kind: "answer",
      about: "Plain question",
      asked: "Plain question",
      answered: "Plain answer",
    });
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /What was asked: Plain question/);
    assert.match(result.stdout, /What was answered: Plain answer/);
    assert.ok(!/^- Note:/m.test(result.stdout));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("an answer of exactly 400 characters is kept whole and 401 is cut to 400", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({
      kind: "answer",
      about: "Exactly 400",
      asked: "Four hundred characters",
      answered: "b".repeat(400),
    });
    feedback.add({
      kind: "answer",
      about: "One over",
      asked: "Four hundred and one characters",
      answered: "c".repeat(401),
    });
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("b".repeat(400)));
    assert.ok(!result.stdout.includes("b".repeat(401)));
    assert.ok(result.stdout.includes("c".repeat(400)));
    assert.ok(!result.stdout.includes("c".repeat(401)));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

// Fault: cutting the answer at 400 UTF-16 units could split an emoji in half.
test("an answer cut at 400 characters keeps an emoji at the boundary whole", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({
      kind: "answer",
      about: "Emoji at the edge",
      asked: "Emoji at the edge",
      answered: "x".repeat(399) + "😀" + "TAIL",
    });
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("x".repeat(399) + "😀"));
    assert.ok(!result.stdout.includes("TAIL"));
    assert.ok(!result.stdout.includes("\uFFFD"));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

// Fault: Markdown in a miss could become a link, code span or layout on the page.
test("Markdown in a miss is shown as text and cannot break the page's layout", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({
      kind: "answer",
      about: "# Heading",
      asked: "# Heading",
      answered: "`code` | [click](https://example.com)",
      note: "*star* and <b>bold</b>",
      model: "m#1|2",
    });
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("- What was asked: \\# Heading"));
    assert.ok(result.stdout.includes(
      "- What was answered: \\`code\\` \\| \\[click\\]\\(https://example.com\\)",
    ));
    assert.ok(result.stdout.includes("- Note: \\*star\\* and \\<b\\>bold\\</b\\>"));
    assert.ok(result.stdout.includes("- Model: m\\#1\\|2"));
    assert.ok(!result.stdout.includes("[click](https://example.com)"));
    assert.ok(!result.stdout.includes("`code`"));
    const headings = result.stdout.split("\n").filter((line) => line.startsWith("# "));
    assert.deepEqual(headings, ["# Miss list"]);
    assert.equal((result.stdout.match(/^## /gm) ?? []).length, 1);
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("emoji and non-English text are kept whole", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    const asked = "東京の天気は晴れですか？ 😀";
    const answered = "نعم، الجواب صحيح — café ✓";
    feedback.add({
      kind: "answer",
      about: "Non-English and emoji",
      asked,
      answered,
      note: "日本語 و العربية 🎉",
    });
    store.close();
    store = null;

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(asked));
    assert.ok(result.stdout.includes(answered));
    assert.ok(result.stdout.includes("日本語 و العربية 🎉"));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("--since with a bad calendar date prints usage and exits 1", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    store.close();
    store = null;

    for (const day of ["2026-02-30", "2026-13-01", "15-12-2026"]) {
      const result = runCli(["--data", data, "--since", day]);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /usage:/);
      assert.ok(!result.stderr.includes(root));
    }
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("--since with a future date prints no misses and exits 0", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({ kind: "answer", about: "Existing miss", note: "something went wrong" });
    store.close();
    store = null;

    const result = runCli(["--data", data, "--since", "2099-01-01"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /No misses are recorded\./);
    assert.ok(!result.stdout.includes("Existing miss"));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("--since today keeps today's misses and leaves out yesterday's", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    const today = dayKey(new Date());
    const noon = new Date(`${today}T12:00:00`);
    let now = new Date(noon.getFullYear(), noon.getMonth(), noon.getDate() - 1, 12).toISOString();
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => now);
    feedback.add({ kind: "answer", about: "Yesterday question", note: "old miss" });
    now = new Date(`${today}T00:00:01`).toISOString();
    feedback.add({ kind: "answer", about: "Today question", note: "new miss" });
    store.close();
    store = null;

    const result = runCli(["--data", data, "--since", today]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes("Today question"));
    assert.ok(!result.stdout.includes("Yesterday question"));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("--out to a folder that does not exist fails without printing Markdown or a path", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({ kind: "answer", about: "Saved miss", note: "wrong answer" });
    store.close();
    store = null;

    const output = join(root, "missing-folder", "misses.md");
    const result = runCli(["--data", data, "--out", output]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /The output file could not be written\./);
    assert.ok(!result.stderr.includes(root));
    assert.equal(existsSync(output), false);
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

// Fault: --out used to overwrite an existing file without refusing.
test("--out refuses to overwrite an existing file and leaves it untouched", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const data = join(root, "data");
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({ kind: "answer", about: "Saved miss", note: "wrong answer" });
    store.close();
    store = null;

    const output = join(root, "existing.md");
    writeFileSync(output, "keep this file\n", "utf8");
    const result = runCli(["--data", data, "--out", output]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /The output file already exists\./);
    assert.equal(readFileSync(output, "utf8"), "keep this file\n");
    assert.ok(!result.stderr.includes(root));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("a record whose feedback table is from an older schema still prints its misses", () => {
  const root = tempRoot();
  try {
    const data = join(root, "data");
    mkdirSync(data);
    const db = new DatabaseSync(join(data, "record.sqlite"));
    try {
      db.exec(`
        CREATE TABLE feedback (
          id INTEGER PRIMARY KEY,
          kind TEXT NOT NULL,
          about TEXT,
          note TEXT,
          created_at TEXT NOT NULL,
          question TEXT,
          answer TEXT,
          model TEXT
        );
        INSERT INTO feedback (kind, about, note, created_at, question, answer, model)
        VALUES ('answer', 'Old about', 'Old note', '2026-12-14T09:00:00.000Z',
                'Old question', 'Old answer', 'old-model');
      `);
    } finally {
      db.close();
    }

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /## the 14th of December/);
    assert.match(result.stdout, /What was asked: Old question/);
    assert.match(result.stdout, /What was answered: Old answer/);
    assert.match(result.stdout, /Note: Old note/);
    assert.match(result.stdout, /Model: old-model/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Fault: an older feedback_context or jobs table without later columns made the read fail.
test("a record whose detail and jobs tables are from an older schema still prints", () => {
  const root = tempRoot();
  try {
    const data = join(root, "data");
    mkdirSync(data);
    const db = new DatabaseSync(join(data, "record.sqlite"));
    try {
      db.exec(`
        CREATE TABLE feedback (
          id INTEGER PRIMARY KEY,
          kind TEXT NOT NULL,
          about TEXT,
          note TEXT,
          created_at TEXT NOT NULL,
          closed_at TEXT
        );
        CREATE TABLE feedback_context (
          feedback_id INTEGER PRIMARY KEY,
          asked TEXT,
          answered TEXT
        );
        CREATE TABLE jobs (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          lane TEXT NOT NULL,
          status TEXT NOT NULL,
          budget_pence INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          verdict TEXT,
          last_step TEXT
        );
        INSERT INTO jobs (id, title, lane, status, budget_pence, created_at, verdict, last_step)
        VALUES ('job-7', 'Old job', 'research', 'passed', 0, '2026-12-14T08:00:00.000Z',
                'Old verdict', 'Old step');
      `);
      db.prepare(
        "INSERT INTO feedback (kind, about, note, created_at) VALUES (?, ?, ?, ?)",
      ).run("job", "Old job", "Old job note", "2026-12-14T09:00:00.000Z");
      db.prepare(
        "INSERT INTO feedback_context (feedback_id, asked, answered) VALUES (?, ?, ?)",
      ).run(1, "Old detail question", "Old detail answer");
    } finally {
      db.close();
    }

    const result = runCli(["--data", data]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /What was asked: Old detail question/);
    assert.match(result.stdout, /What was answered: Old detail answer/);
    assert.match(result.stdout, /Note: Old job note/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the data folder's path never appears in output or errors", () => {
  const root = tempRoot();
  let store: RecordStore | null = null;
  try {
    const marker = "private-data-folder-marker";
    const data = join(root, marker);
    mkdirSync(data);
    store = new RecordStore({ path: join(data, "record.sqlite") });
    const feedback = new FeedbackStore(store.db, () => "2026-12-15T09:00:00.000Z");
    feedback.add({ kind: "answer", about: "Saved miss", note: "wrong answer" });
    store.close();
    store = null;

    const normal = runCli(["--data", data]);
    assert.equal(normal.status, 0, normal.stderr);
    assert.ok(!normal.stdout.includes(root));
    assert.ok(!normal.stdout.includes(marker));
    assert.ok(!normal.stderr.includes(root));

    const missing = runCli(["--data", join(root, "absent-folder-marker")]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /The data folder does not exist\./);
    assert.ok(!missing.stderr.includes(root));
    assert.ok(!missing.stderr.includes("absent-folder-marker"));

    writeFileSync(join(data, "record.sqlite"), "not a database", "utf8");
    const broken = runCli(["--data", data]);
    assert.equal(broken.status, 1);
    assert.equal(broken.stdout, "");
    assert.match(broken.stderr, /The record could not be read\./);
    assert.ok(!broken.stderr.includes(root));
    assert.ok(!broken.stderr.includes(marker));

    const other = join(root, "other-data-folder-marker");
    mkdirSync(other);
    const emptyDb = new DatabaseSync(join(other, "record.sqlite"));
    try {
      emptyDb.exec("CREATE TABLE unrelated (id INTEGER PRIMARY KEY)");
    } finally {
      emptyDb.close();
    }
    const noFeedback = runCli(["--data", other]);
    assert.equal(noFeedback.status, 1);
    assert.equal(noFeedback.stdout, "");
    assert.match(noFeedback.stderr, /That record does not keep feedback\./);
    assert.ok(!noFeedback.stderr.includes(root));
    assert.ok(!noFeedback.stderr.includes("other-data-folder-marker"));
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});
