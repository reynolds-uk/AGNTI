import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { recordHealth } from "../src/record/health.ts";
import { MIGRATIONS, TABLES } from "../src/record/schema.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function tempDir(label: string): string {
  return mkdtempSync(join(tmpdir(), `agnti-health-${label}-`));
}

function open() {
  const dir = tempDir("store");
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, store, done };
}

function zeroRows(): Record<string, number> {
  return Object.fromEntries(TABLES.map((name) => [name, 0]));
}

// Fault: counting a missing table threw "no such table" instead of answering; a missing table now stays at zero while the check names it.
test("an empty in-memory database reports version zero and every table missing without throwing", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const health = recordHealth(db);
    assert.equal(health.schema, 0);
    assert.equal(health.ok, false);
    assert.deepEqual(Object.keys(health.rows).sort(), [...TABLES].sort());
    for (const name of TABLES) {
      assert.equal(health.rows[name], 0);
    }
    assert.deepEqual(health.problems, [
      ...TABLES.map((name) => `table ${name} is missing`),
      `database version is 0, expected ${MIGRATIONS.length}`,
    ]);
  } finally {
    db.close();
  }
});

// Fault: an empty database file threw on the first count query instead of returning a plain unhealthy answer.
test("an empty record file reports its version and every missing table", () => {
  const dir = tempDir("empty-file");
  const path = join(dir, "record.sqlite");
  writeFileSync(path, "");
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(path);
    const health = recordHealth(db);
    assert.equal(health.schema, 0);
    assert.equal(health.ok, false);
    for (const name of TABLES) {
      assert.equal(health.rows[name], 0);
      assert.ok(health.problems.includes(`table ${name} is missing`), `${name} should be reported missing`);
    }
    assert.ok(health.problems.includes(`database version is 0, expected ${MIGRATIONS.length}`));
    assert.equal(JSON.stringify(health).includes(dir), false);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Fault: dropping one table made the health check throw instead of keeping the other counts and reporting the missing table.
test("a missing table is reported as the only problem while the other counts remain", () => {
  const { store, done } = open();
  try {
    store.addProject("Garden Room", "personal");
    store.db.exec("DROP TABLE feedback");
    const health = recordHealth(store.db);
    assert.equal(health.ok, false);
    assert.equal(health.schema, MIGRATIONS.length);
    assert.equal(health.rows.projects, 1);
    assert.equal(health.rows.feedback, 0);
    assert.deepEqual(health.problems, ["table feedback is missing"]);
  } finally {
    done();
  }
});

// Fault: a file that is not a database threw instead of answering with a plain problem that hides the file path.
test("a record file that is not a database answers safely without its path or bytes", () => {
  const dir = tempDir("not-db");
  const path = join(dir, "record.sqlite");
  writeFileSync(path, "ordinary words, not a database");
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(path);
    const health = recordHealth(db);
    assert.equal(health.schema, -1);
    assert.equal(health.ok, false);
    assert.deepEqual(health.rows, zeroRows());
    assert.deepEqual(health.problems, ["the record is not a database"]);
    const body = JSON.stringify(health);
    assert.equal(body.includes(dir), false);
    assert.equal(body.includes("ordinary words"), false);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Fault: a handle whose file could not be opened threw its raw error instead of a plain safe problem.
test("a record whose file cannot be opened reports a plain safety message without the raw detail", () => {
  const fake = {
    prepare() {
      throw new Error("unable to open database file: keep-this-detail-out");
    },
  } as unknown as DatabaseSync;
  const health = recordHealth(fake);
  assert.deepEqual(health, {
    schema: -1,
    rows: zeroRows(),
    ok: false,
    problems: ["the record could not be opened"],
  });
  assert.equal(JSON.stringify(health).includes("keep-this-detail-out"), false);
});

test("a record from a newer schema is counted and reported with the expected version", () => {
  const { store, done } = open();
  try {
    store.db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    const health = recordHealth(store.db);
    assert.equal(health.schema, MIGRATIONS.length + 1);
    assert.equal(health.ok, false);
    assert.deepEqual(health.rows, zeroRows());
    assert.deepEqual(health.problems, [
      `database version is ${MIGRATIONS.length + 1}, expected ${MIGRATIONS.length}`,
    ]);
  } finally {
    done();
  }
});

// Fault: a locked record made the health check throw "database is locked" instead of answering with a plain problem.
test("a locked record answers with a plain locked problem and zero counts", () => {
  const dir = tempDir("locked");
  const path = join(dir, "record.sqlite");
  let first: DatabaseSync | null = null;
  let second: DatabaseSync | null = null;
  try {
    first = new DatabaseSync(path);
    for (const sql of MIGRATIONS) first.exec(sql);
    first.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    first.exec("PRAGMA busy_timeout = 0");

    second = new DatabaseSync(path);
    second.exec("PRAGMA busy_timeout = 0");
    second.exec("BEGIN EXCLUSIVE");

    const health = recordHealth(first);
    assert.equal(health.schema, -1);
    assert.equal(health.ok, false);
    assert.deepEqual(health.rows, zeroRows());
    assert.deepEqual(health.problems, ["the record is locked"]);
  } finally {
    if (second) {
      try {
        second.exec("ROLLBACK");
      } catch {
        /* already rolled back */
      }
      second.close();
    }
    first?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Fault: a null, primitive or wrong-shaped handle threw a TypeError instead of returning a plain unhealthy answer.
test("null, primitive and wrong-shaped handles answer safely instead of throwing", () => {
  const inputs: unknown[] = [null, undefined, 42, "record", true, {}, [], () => {}];
  for (const value of inputs) {
    const health = recordHealth(value as DatabaseSync);
    assert.deepEqual(health, {
      schema: -1,
      rows: zeroRows(),
      ok: false,
      problems: ["the record could not be read"],
    });
  }
});

test("rows missing every field fall back to version minus one, zero counts and plain problems", () => {
  const fake = {
    prepare(sql: string) {
      return {
        get() {
          return {};
        },
        all() {
          return sql.includes("integrity_check") ? [{ integrity_check: "ok" }] : [];
        },
      };
    },
  } as unknown as DatabaseSync;
  const health = recordHealth(fake);
  assert.equal(health.schema, -1);
  assert.equal(health.ok, false);
  assert.deepEqual(Object.keys(health.rows).sort(), [...TABLES].sort());
  for (const name of TABLES) {
    assert.equal(health.rows[name], 0);
  }
  assert.ok(health.problems.length > 0);
});

test("wrong-shaped version and count values give safe numbers and a plain problem", () => {
  const badCount = {
    prepare(sql: string) {
      if (sql === "PRAGMA user_version") {
        return { get: () => ({ user_version: MIGRATIONS.length }), all: () => [] };
      }
      if (sql.startsWith("SELECT count")) {
        return { get: () => ({ count: "many" }), all: () => [] };
      }
      if (sql.includes("integrity_check")) {
        return { get: () => ({}), all: () => [{ integrity_check: "ok" }] };
      }
      if (sql.includes("foreign_key_check")) {
        return { get: () => ({}), all: () => [] };
      }
      if (sql.includes("sqlite_master")) {
        return { get: () => ({}), all: () => TABLES.map((name) => ({ name })) };
      }
      return { get: () => undefined, all: () => [] };
    },
  } as unknown as DatabaseSync;
  const health = recordHealth(badCount);
  assert.equal(health.schema, MIGRATIONS.length);
  assert.equal(health.ok, false);
  assert.deepEqual(health.rows, zeroRows());
  assert.ok(health.problems.includes("the record could not be read"));

  const badVersion = {
    prepare(sql: string) {
      if (sql === "PRAGMA user_version") {
        return { get: () => ({ user_version: "not-a-number" }), all: () => [] };
      }
      if (sql.startsWith("SELECT count")) {
        return { get: () => ({ count: 0 }), all: () => [] };
      }
      if (sql.includes("integrity_check")) {
        return { get: () => ({}), all: () => [{ integrity_check: "ok" }] };
      }
      if (sql.includes("foreign_key_check")) {
        return { get: () => ({}), all: () => [] };
      }
      if (sql.includes("sqlite_master")) {
        return { get: () => ({}), all: () => TABLES.map((name) => ({ name })) };
      }
      return { get: () => undefined, all: () => [] };
    },
  } as unknown as DatabaseSync;
  const other = recordHealth(badVersion);
  assert.equal(other.schema, -1);
  assert.equal(other.ok, false);
  assert.deepEqual(other.rows, zeroRows());
});

// Fault: errors thrown while reading the record escaped the health check instead of becoming fixed plain problem lines.
test("every read error becomes a plain problem and never echoes the raw error text", () => {
  const cases: [unknown, string][] = [
    [new Error("unable to open database file: hide-a"), "the record could not be opened"],
    [new Error("database is locked: hide-b"), "the record is locked"],
    [new Error("file is not a database: hide-c"), "the record is not a database"],
    [new Error("database disk image is malformed: hide-d"), "the record is damaged"],
    [new Error("readonly database: hide-e"), "the record is read-only"],
    [new Error("internal sqlite detail: hide-f"), "the record could not be read"],
    ["raw string detail: hide-g", "the record could not be read"],
    [{ toString() { throw new Error("hide-h"); } }, "the record could not be read"],
  ];
  for (const [thrown, expected] of cases) {
    const fake = {
      prepare() {
        throw thrown;
      },
    } as unknown as DatabaseSync;
    const health = recordHealth(fake);
    assert.equal(health.schema, -1);
    assert.equal(health.ok, false);
    assert.deepEqual(health.rows, zeroRows());
    assert.deepEqual(health.problems, [expected]);
    const body = JSON.stringify(health);
    assert.equal(/hide-[a-h]/.test(body), false);
  }
});

// Fault: a failure inside the integrity check escaped the health check instead of returning a plain damaged answer.
test("a failure inside the record check answers with a plain problem and keeps safe counts", () => {
  const fake = {
    prepare(sql: string) {
      if (sql === "PRAGMA user_version") {
        return { get: () => ({ user_version: MIGRATIONS.length }), all: () => [] };
      }
      if (sql.startsWith("SELECT count")) {
        return { get: () => ({ count: 1 }), all: () => [] };
      }
      if (sql.includes("integrity_check")) {
        return {
          get: () => ({}),
          all: () => {
            throw new Error("database disk image is malformed");
          },
        };
      }
      return { get: () => undefined, all: () => [] };
    },
  } as unknown as DatabaseSync;
  const health = recordHealth(fake);
  assert.equal(health.schema, MIGRATIONS.length);
  assert.equal(health.ok, false);
  assert.deepEqual(health.rows, Object.fromEntries(TABLES.map((name) => [name, 1])));
  assert.deepEqual(health.problems, ["the record is damaged"]);
});

test("a project name of exactly 200 characters is accepted and 201 is refused", () => {
  const { store, done } = open();
  try {
    store.addProject("p".repeat(200), "work");
    assert.equal(recordHealth(store.db).rows.projects, 1);
    assert.throws(() => store.addProject("p".repeat(201), "work"), /CHECK|constraint/i);
    const health = recordHealth(store.db);
    assert.equal(health.ok, true);
    assert.equal(health.rows.projects, 1);
  } finally {
    done();
  }
});

test("record text of exactly 20,000 characters is accepted and 20,001 is refused", () => {
  const { store, done } = open();
  try {
    const source = store.addSource({ kind: "conversation", title: "Long note", locator: "thread/1" });
    const base = {
      kind: "decision" as const,
      origin: "said" as const,
      sourceId: source,
      text: "t".repeat(20_000),
    };
    store.save(base);
    assert.equal(recordHealth(store.db).rows.records, 1);
    assert.throws(() => store.save({ ...base, text: "t".repeat(20_001) }), /CHECK|constraint/i);
    const health = recordHealth(store.db);
    assert.equal(health.ok, true);
    assert.equal(health.rows.records, 1);
  } finally {
    done();
  }
});

test("source title of 500 and passage of 5,000 are accepted while one past each is refused", () => {
  const { store, done } = open();
  try {
    const source = store.addSource({ kind: "file", title: "s".repeat(500) });
    assert.throws(() => store.addSource({ kind: "file", title: "s".repeat(501) }), /CHECK|constraint/i);
    const base = {
      kind: "fact" as const,
      origin: "said" as const,
      sourceId: source,
      text: "short fact",
      passage: "g".repeat(5_000),
    };
    store.save(base);
    assert.throws(() => store.save({ ...base, passage: "g".repeat(5_001) }), /CHECK|constraint/i);
    const health = recordHealth(store.db);
    assert.equal(health.ok, true);
    assert.equal(health.rows.sources, 1);
    assert.equal(health.rows.records, 1);
  } finally {
    done();
  }
});

test("quotes, emoji and non-English letters are counted but never echoed in the answer", () => {
  const { dir, store, done } = open();
  try {
    const project = store.addProject('Café "Haus" 😀 — 花园', "personal");
    const source = store.addSource({
      kind: "conversation",
      title: 'Заметка "quoted" 🚀 日本語',
      locator: "thread/7#m2",
      content: 'They said "don\'t" 👋 你好',
    });
    store.save({
      kind: "note",
      text: 'Quote: "she said «café»" — 😀 花园 日本語',
      origin: "said",
      sourceId: source,
      projectId: project,
      passage: "«café» 😀",
    });
    const health = recordHealth(store.db);
    assert.equal(health.ok, true);
    assert.equal(health.rows.projects, 1);
    assert.equal(health.rows.sources, 1);
    assert.equal(health.rows.records, 1);
    const body = JSON.stringify(health);
    for (const hidden of ["Café", "Haus", "😀", "花园", "日本語", "quoted", "Заметка", "«café»", "she said", dir]) {
      assert.equal(body.includes(hidden), false, `health should not contain ${hidden}`);
    }
  } finally {
    done();
  }
});

test("extra tables named after prototype words do not change the health answer", () => {
  const { store, done } = open();
  try {
    for (const name of ["__proto__", "toString", "constructor", "hasOwnProperty"]) {
      store.db.exec(`CREATE TABLE "${name}" (id INTEGER)`);
      store.db.exec(`INSERT INTO "${name}" (id) VALUES (1)`);
    }
    const health = recordHealth(store.db);
    assert.equal(health.ok, true);
    assert.deepEqual(Object.keys(health.rows).sort(), [...TABLES].sort());
    for (const name of ["__proto__", "toString", "constructor", "hasOwnProperty"]) {
      assert.equal(Object.prototype.hasOwnProperty.call(health.rows, name), false);
    }
    assert.deepEqual(health.problems, []);
  } finally {
    done();
  }
});

test("calling the health check twice on an unhealthy record gives the same answer", () => {
  const { store, done } = open();
  try {
    store.addProject("Repeat", "work");
    store.db.exec("DROP TABLE feedback");
    const first = recordHealth(store.db);
    const second = recordHealth(store.db);
    assert.equal(first.ok, false);
    assert.deepEqual(second, first);
    assert.notEqual(second.rows, first.rows);
    assert.notEqual(second.problems, first.problems);
  } finally {
    done();
  }
});

test("an unhealthy answer never holds the record's path or any saved words", () => {
  const { dir, store, done } = open();
  try {
    const project = store.addProject("Hidden Project", "work");
    const source = store.addSource({
      kind: "conversation",
      title: "Private notes",
      locator: "thread/9",
      content: "marigold-731 and other words",
    });
    store.save({
      kind: "note",
      text: "The words that must not leave: marigold-731",
      origin: "said",
      sourceId: source,
      projectId: project,
    });
    store.db.exec("PRAGMA user_version = 99");
    const health = recordHealth(store.db);
    assert.equal(health.ok, false);
    assert.ok(health.problems.length > 0);
    const body = JSON.stringify(health);
    for (const hidden of ["marigold-731", "Hidden Project", "Private notes", "thread/9", dir]) {
      assert.equal(body.includes(hidden), false, `health should not contain ${hidden}`);
    }
  } finally {
    done();
  }
});
