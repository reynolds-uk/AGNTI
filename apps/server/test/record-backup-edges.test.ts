import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { backupTo } from "../src/record/backup.ts";
import { checkRecord } from "../src/record/integrity.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open(prefix = "agnti-backup-edges-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const dataDir = join(dir, "data");
  const outDir = join(dir, "out");
  mkdirSync(dataDir);
  mkdirSync(outDir);
  const dbFile = join(dataDir, "record.sqlite");
  const store = new RecordStore({ path: dbFile, now: clock() });
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, dataDir, outDir, dbFile, store, done };
}

function plainError(pattern: RegExp): (error: unknown) => boolean {
  return (error) => {
    if (!(error instanceof Error) || error instanceof TypeError) return false;
    return pattern.test(error.message);
  };
}

function projectNames(file: string): string[] {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    return (copy.prepare("SELECT name FROM projects ORDER BY name").all() as { name: string }[])
      .map((row) => String(row.name));
  } finally {
    copy.close();
  }
}

test("an empty backup path is refused plainly and writes nothing", () => {
  const { outDir, store, done } = open();
  try {
    assert.throws(() => backupTo(store.db, ""), plainError(/absolute/));
    assert.throws(() => backupTo(store.db, "   "), plainError(/absolute/));
    assert.deepEqual(readdirSync(outDir), []);
  } finally {
    done();
  }
});

// Fault: a backup file name one past the filesystem limit surfaced a raw error.
test("a backup file name at the largest length works and one past it is refused plainly", () => {
  const { outDir, store, done } = open();
  try {
    store.addProject("Garden");
    const fits = `${"b".repeat(255 - ".sqlite".length)}.sqlite`;
    assert.equal(fits.length, 255);
    const good = join(outDir, fits);
    const result = backupTo(store.db, good);
    assert.ok(result.bytes > 0);
    assert.equal(existsSync(good), true);

    const tooLong = `${"b".repeat(256 - ".sqlite".length)}.sqlite`;
    assert.equal(tooLong.length, 256);
    assert.throws(
      () => backupTo(store.db, join(outDir, tooLong)),
      plainError(/too long/),
    );
    assert.deepEqual(readdirSync(outDir), [fits]);
  } finally {
    done();
  }
});

test("record text at the largest allowed length is backed up whole and one more character is refused", () => {
  const { outDir, store, done } = open();
  try {
    const sourceId = store.addSource({ kind: "person", title: "The owner" });
    const longest = "word ".repeat(4000);
    assert.equal(longest.length, 20000);
    assert.throws(
      () => store.save({
        kind: "note",
        text: `${longest}x`,
        origin: "said",
        sourceId,
      }),
      /CHECK|constraint|length/i,
    );

    store.save({ kind: "note", text: longest, origin: "said", sourceId });
    const file = join(outDir, "long.sqlite");
    backupTo(store.db, file);

    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      const row = copy.prepare("SELECT text FROM records").get() as { text: string };
      assert.equal(row.text, longest);
      assert.equal(checkRecord(copy).ok, true);
    } finally {
      copy.close();
    }
  } finally {
    done();
  }
});

// Fault: wrong path types threw a TypeError instead of a plain error.
test("wrong backup path types are refused plainly and nothing is written", () => {
  const { outDir, store, done } = open();
  try {
    const badPaths: unknown[] = [
      undefined, null, 42, true, {}, [], new String("copy.sqlite"),
      () => "copy.sqlite", 1n, Symbol("path"), { toString: () => join(outDir, "copy.sqlite") },
    ];
    for (const bad of badPaths) {
      assert.throws(
        () => backupTo(store.db, bad as string),
        plainError(/must be text/),
      );
    }
    assert.deepEqual(readdirSync(outDir), []);
  } finally {
    done();
  }
});

// Fault: wrong database shapes threw a TypeError instead of a plain error.
test("wrong database shapes are refused plainly before a backup is made", () => {
  const { outDir, store, done } = open();
  try {
    const badDbs: unknown[] = [
      undefined, null, 42, true, {}, [], () => {}, new String("database"),
      { prepare: () => ({}), exec: 42 },
      { prepare: 42, exec: () => {} },
      {
        get prepare() {
          throw new Error("cannot read the database");
        },
        exec: () => {},
      },
    ];
    for (let i = 0; i < badDbs.length; i++) {
      assert.throws(
        () => backupTo(badDbs[i] as DatabaseSync, join(outDir, `bad-${i}.sqlite`)),
        plainError(/not available/),
      );
    }
    assert.deepEqual(readdirSync(outDir), []);
  } finally {
    done();
  }
});

test("a backup with missing arguments is refused plainly", () => {
  const { outDir, store, done } = open();
  try {
    assert.throws(
      () => (backupTo as (db: DatabaseSync, file?: string) => { bytes: number })(store.db),
      plainError(/must be text/),
    );
    assert.throws(
      () => backupTo(undefined as unknown as DatabaseSync, join(outDir, "copy.sqlite")),
      plainError(/not available/),
    );
    assert.throws(
      () => (backupTo as (...args: unknown[]) => { bytes: number })(),
      plainError(/not available/),
    );
    assert.deepEqual(readdirSync(outDir), []);
  } finally {
    done();
  }
});

// Fault: a NUL byte in the path surfaced a raw filesystem error.
test("a backup path with a NUL byte or the wrong suffix is refused plainly", () => {
  const { outDir, store, done } = open();
  try {
    assert.throws(
      () => backupTo(store.db, join(outDir, "copy\0.sqlite")),
      plainError(/not valid/),
    );
    assert.throws(
      () => backupTo(store.db, join(outDir, "copy.db")),
      plainError(/end in \.sqlite/),
    );
    assert.throws(
      () => backupTo(store.db, join(outDir, "copy.SQLITE")),
      plainError(/end in \.sqlite/),
    );
    assert.deepEqual(readdirSync(outDir), []);
  } finally {
    done();
  }
});

test("a missing backup folder or a path through a file is refused plainly", () => {
  const { outDir, store, done } = open();
  try {
    assert.throws(
      () => backupTo(store.db, join(outDir, "missing", "copy.sqlite")),
      plainError(/does not exist/),
    );
    const blocker = join(outDir, "blocker");
    writeFileSync(blocker, "keep");
    assert.throws(
      () => backupTo(store.db, join(blocker, "copy.sqlite")),
      plainError(/does not exist/),
    );
    assert.equal(readFileSync(blocker, "utf8"), "keep");
    assert.deepEqual(readdirSync(outDir), ["blocker"]);
  } finally {
    done();
  }
});

// Fault: an unwritable folder surfaced a raw SQLite error instead of a plain one.
test("a backup into a folder that cannot be written is refused plainly and leaves nothing behind", () => {
  const { dir, store, done } = open();
  try {
    if ((process.getuid?.() ?? -1) !== 0) {
      const locked = join(dir, "locked");
      mkdirSync(locked);
      chmodSync(locked, 0o500);
      try {
        assert.throws(
          () => backupTo(store.db, join(locked, "copy.sqlite")),
          plainError(/could not be written/),
        );
        assert.deepEqual(readdirSync(locked), []);
      } finally {
        chmodSync(locked, 0o700);
      }
    }
  } finally {
    done();
  }
});

// Fault: a full disk surfaced a raw SQLite error and could leave a partial file behind.
test("a backup when the disk is full is refused plainly and leaves no copy behind", () => {
  const { outDir, store, done } = open();
  try {
    const fakeDb = {
      prepare() {
        return {
          run() {
            throw new Error("database or disk is full");
          },
        };
      },
      exec() {
        const scratch = readdirSync(outDir).find((name) => name.startsWith(".agnti-backup-"));
        if (scratch) {
          writeFileSync(join(outDir, scratch, "record.sqlite"), "partial");
        }
        throw new Error("database or disk is full");
      },
    } as unknown as DatabaseSync;

    assert.throws(
      () => backupTo(fakeDb, join(outDir, "full.sqlite")),
      plainError(/could not be written/),
    );
    assert.deepEqual(readdirSync(outDir), []);
    assert.equal(existsSync(join(outDir, "full.sqlite")), false);
  } finally {
    done();
  }
});

// Fault: a copy that was not written surfaced a raw chmod error instead of a plain one.
test("a database that leaves no copy is refused plainly and leaves nothing behind", () => {
  const { outDir, store, done } = open();
  try {
    const emptyDb = {
      prepare() {
        return { run() {} };
      },
      exec() {},
    } as unknown as DatabaseSync;

    assert.throws(
      () => backupTo(emptyDb, join(outDir, "nothing.sqlite")),
      plainError(/could not be secured/),
    );
    assert.deepEqual(readdirSync(outDir), []);
  } finally {
    done();
  }
});

// Fault: a closed record surfaced a raw SQLite error instead of a plain one.
test("a closed record is refused plainly and writes nothing", () => {
  const { dir, outDir, done } = open();
  let closed: RecordStore | null = null;
  try {
    closed = new RecordStore({ path: join(dir, "closed.sqlite"), now: clock() });
    closed.close();
    assert.throws(
      () => backupTo(closed!.db, join(outDir, "closed-copy.sqlite")),
      plainError(/could not be written/),
    );
    assert.deepEqual(readdirSync(outDir), []);
  } finally {
    if (closed !== null) {
      try {
        closed.close();
      } catch {
        // The record was already closed for the test.
      }
    }
    done();
  }
});

test("an existing backup file, folder or broken link is refused and left untouched", () => {
  const { dir, outDir, store, done } = open();
  try {
    const existing = join(outDir, "existing.sqlite");
    writeFileSync(existing, "keep this");
    assert.throws(
      () => backupTo(store.db, existing),
      plainError(/already exists/),
    );
    assert.equal(readFileSync(existing, "utf8"), "keep this");

    const folder = join(outDir, "folder.sqlite");
    mkdirSync(folder);
    assert.throws(
      () => backupTo(store.db, folder),
      plainError(/already exists/),
    );
    assert.equal(statSync(folder).isDirectory(), true);

    const link = join(outDir, "link.sqlite");
    symlinkSync(join(dir, "nowhere.sqlite"), link);
    assert.throws(
      () => backupTo(store.db, link),
      plainError(/already exists/),
    );
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.equal(existsSync(join(dir, "nowhere.sqlite")), false);
  } finally {
    done();
  }
});

// Fault: a file created during the copy could be overwritten by VACUUM INTO instead of being refused.
test("a target file created while a backup is being written is never overwritten", () => {
  const { outDir, done } = open();
  try {
    const target = join(outDir, "raced.sqlite");
    const racingDb = {
      prepare() {
        return {
          run(staging: string) {
            writeFileSync(staging, "copy");
            writeFileSync(target, "keep");
            return {};
          },
        };
      },
      exec() {
        throw new Error("not used");
      },
    } as unknown as DatabaseSync;

    assert.throws(
      () => backupTo(racingDb, target),
      plainError(/already exists/),
    );
    assert.equal(readFileSync(target, "utf8"), "keep");
    assert.deepEqual(readdirSync(outDir), ["raced.sqlite"]);
  } finally {
    done();
  }
});

test("a backup refuses a folder inside git itself, a parent and a .git file", () => {
  const { dir, store, done } = open();
  try {
    const repo = join(dir, "repo");
    const nested = join(repo, "nested");
    mkdirSync(nested, { recursive: true });
    mkdirSync(join(repo, ".git"));
    assert.throws(
      () => backupTo(store.db, join(repo, "copy.sqlite")),
      plainError(/git/),
    );
    assert.throws(
      () => backupTo(store.db, join(nested, "copy.sqlite")),
      plainError(/git/),
    );
    assert.equal(existsSync(join(repo, "copy.sqlite")), false);
    assert.equal(existsSync(join(nested, "copy.sqlite")), false);

    const worktree = join(dir, "worktree");
    mkdirSync(worktree);
    writeFileSync(join(worktree, ".git"), "gitdir: elsewhere\n");
    assert.throws(
      () => backupTo(store.db, join(worktree, "copy.sqlite")),
      plainError(/git/),
    );
    assert.equal(existsSync(join(worktree, "copy.sqlite")), false);
  } finally {
    done();
  }
});

test("a backup copies quotes, emoji and non-English letters exactly with missing fields left null", () => {
  const { outDir, store, done } = open();
  try {
    const project = store.addProject("Café \"Garden\" 日本");
    const source = store.addSource({
      kind: "conversation",
      title: "Talk on 15th — Привет 🚀",
      locator: "thread/7#m2",
    });
    const fancy = "It's \"quoted\": 🚀 café, 日本語, العربية, Привет, Ελληνικά\nsecond line";
    store.save({ kind: "fact", text: fancy, origin: "said", sourceId: source, projectId: project });
    store.save({ kind: "note", text: "Minimal row", origin: "said", sourceId: source });

    const file = join(outDir, "unicode.sqlite");
    backupTo(store.db, file);

    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      assert.equal(checkRecord(copy).ok, true);
      const rows = copy.prepare(
        "SELECT r.text, r.project_id, r.passage, r.event_date, p.name AS project_name, s.title AS source_title " +
        "FROM records r JOIN sources s ON s.id = r.source_id LEFT JOIN projects p ON p.id = r.project_id ORDER BY r.id",
      ).all() as {
        text: string;
        project_id: number | null;
        passage: string | null;
        event_date: string | null;
        project_name: string | null;
        source_title: string;
      }[];
      assert.equal(rows.length, 2);
      assert.equal(rows[0].text, fancy);
      assert.equal(rows[0].project_name, "Café \"Garden\" 日本");
      assert.equal(rows[0].source_title, "Talk on 15th — Привет 🚀");
      assert.equal(rows[1].text, "Minimal row");
      assert.equal(rows[1].project_id, null);
      assert.equal(rows[1].passage, null);
      assert.equal(rows[1].event_date, null);
      assert.equal(rows[1].project_name, null);
    } finally {
      copy.close();
    }
  } finally {
    done();
  }
});

test("project names such as toString and __proto__ are kept as keys", () => {
  const { outDir, store, done } = open();
  try {
    const names = ["__proto__", "toString", "constructor", "hasOwnProperty", "valueOf"];
    const source = store.addSource({ kind: "person", title: "The owner" });
    for (const name of names) {
      const project = store.addProject(name);
      store.save({
        kind: "note",
        text: `Note for ${name}`,
        origin: "said",
        sourceId: source,
        projectId: project,
      });
    }

    const file = join(outDir, "keys.sqlite");
    backupTo(store.db, file);
    assert.deepEqual(projectNames(file), [...names].sort());

    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      assert.equal(checkRecord(copy).ok, true);
      const count = copy.prepare("SELECT count(*) AS n FROM records").get() as { n: number };
      assert.equal(Number(count.n), names.length);
      const texts = copy.prepare("SELECT text FROM records ORDER BY text").all() as { text: string }[];
      assert.deepEqual(
        texts.map((row) => row.text),
        names.map((name) => `Note for ${name}`).sort(),
      );
    } finally {
      copy.close();
    }
  } finally {
    done();
  }
});

test("repeated backups from the same record give the same answer and never overwrite", () => {
  const { outDir, store, done } = open();
  try {
    const project = store.addProject("Garden");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "decision",
      text: "Use cedar.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });

    const firstFile = join(outDir, "first.sqlite");
    const secondFile = join(outDir, "second.sqlite");
    const first = backupTo(store.db, firstFile);
    const second = backupTo(store.db, secondFile);
    assert.equal(first.bytes, second.bytes);
    assert.ok(first.bytes > 0);
    assert.equal(statSync(firstFile).mode & 0o777, 0o600);
    assert.equal(statSync(secondFile).mode & 0o777, 0o600);
    assert.deepEqual(projectNames(firstFile), projectNames(secondFile));

    const before = readFileSync(firstFile);
    assert.throws(() => backupTo(store.db, firstFile), plainError(/already exists/));
    assert.deepEqual(readFileSync(firstFile), before);
  } finally {
    done();
  }
});

test("a backup is checked before it is called good and leaves no scratch files", () => {
  const { outDir, store, done } = open();
  try {
    const project = store.addProject("Garden");
    const source = store.addSource({ kind: "conversation", title: "A talk" });
    store.save({
      kind: "fact",
      text: "The garden faces south.",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    const version = store.schemaVersion();
    const file = join(outDir, "copy.sqlite");
    const result = backupTo(store.db, file);

    assert.deepEqual(readdirSync(outDir), ["copy.sqlite"]);
    assert.equal(statSync(file).size, result.bytes);
    assert.equal(statSync(file).mode & 0o777, 0o600);

    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      const checked = checkRecord(copy);
      assert.deepEqual(checked, { ok: true, problems: [] });
      const row = copy.prepare("PRAGMA user_version").get() as { user_version: number };
      assert.equal(Number(row.user_version), version);
      const value = copy.prepare("SELECT text FROM records").get() as { text: string };
      assert.equal(value.text, "The garden faces south.");
    } finally {
      copy.close();
    }

    const still = store.db.prepare("SELECT text FROM records").get() as { text: string };
    assert.equal(still.text, "The garden faces south.");
  } finally {
    done();
  }
});

test("a record with zero rows backs up to a sound empty record", () => {
  const { outDir, store, done } = open();
  try {
    const file = join(outDir, "empty.sqlite");
    const result = backupTo(store.db, file);
    assert.ok(result.bytes > 0);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(outDir), ["empty.sqlite"]);

    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      assert.equal(checkRecord(copy).ok, true);
      for (const table of ["projects", "sources", "records"]) {
        const row = copy.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number };
        assert.equal(Number(row.n), 0);
      }
    } finally {
      copy.close();
    }
  } finally {
    done();
  }
});

test("a backup while the record is being written holds the last complete state", () => {
  const { dbFile, outDir, store, done } = open();
  let writer: RecordStore | null = null;
  try {
    store.addProject("Before");
    writer = new RecordStore({ path: dbFile, now: clock() });
    writer.db.exec("BEGIN IMMEDIATE");
    writer.addProject("During write");

    const first = join(outDir, "before-commit.sqlite");
    backupTo(store.db, first);
    assert.deepEqual(projectNames(first), ["Before"]);

    const firstCopy = new DatabaseSync(first, { readOnly: true });
    try {
      assert.equal(checkRecord(firstCopy).ok, true);
    } finally {
      firstCopy.close();
    }

    writer.db.exec("COMMIT");
    const second = join(outDir, "after-commit.sqlite");
    backupTo(store.db, second);
    assert.deepEqual(projectNames(second), ["Before", "During write"]);

    const secondCopy = new DatabaseSync(second, { readOnly: true });
    try {
      assert.equal(checkRecord(secondCopy).ok, true);
    } finally {
      secondCopy.close();
    }
  } finally {
    if (writer !== null) writer.close();
    done();
  }
});

test("two backups started at once both complete and the same target is never overwritten", async () => {
  const { outDir, store, done } = open();
  try {
    store.addProject("Garden");
    const one = join(outDir, "one.sqlite");
    const two = join(outDir, "two.sqlite");
    const [first, second] = await Promise.all([
      Promise.resolve().then(() => backupTo(store.db, one)),
      Promise.resolve().then(() => backupTo(store.db, two)),
    ]);
    assert.ok(first.bytes > 0);
    assert.equal(first.bytes, second.bytes);
    assert.deepEqual(projectNames(one), ["Garden"]);
    assert.deepEqual(projectNames(two), ["Garden"]);

    const shared = join(outDir, "shared.sqlite");
    const outcomes = await Promise.allSettled([
      Promise.resolve().then(() => backupTo(store.db, shared)),
      Promise.resolve().then(() => backupTo(store.db, shared)),
    ]);
    const kept = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const refused = outcomes.filter((outcome) => outcome.status === "rejected");
    assert.equal(kept.length, 1);
    assert.equal(refused.length, 1);
    const failure = refused[0] as PromiseRejectedResult;
    assert.equal(plainError(/already exists/)(failure.reason), true);
    assert.deepEqual(projectNames(shared), ["Garden"]);
  } finally {
    done();
  }
});
