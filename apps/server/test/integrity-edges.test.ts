import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { checkRecord } from "../src/record/integrity.ts";
import { MIGRATIONS, TABLES } from "../src/record/schema.ts";

const FIXED_NOW = "2026-12-16T09:00:00Z";

function tempDir(label: string): string {
  return mkdtempSync(join(tmpdir(), `agnti-integrity-${label}-`));
}

function openMigrated(dir: string): DatabaseSync {
  const path = join(dir, "record.sqlite");
  const store = new RecordStore({ path, now: () => FIXED_NOW });
  store.close();
  return new DatabaseSync(path);
}

test("an empty database reports version 0 and every table missing", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const result = checkRecord(db);
    assert.deepEqual(result, {
      ok: false,
      problems: [
        `database version is 0, expected ${MIGRATIONS.length}`,
        ...TABLES.map((name) => `table ${name} is missing`),
      ],
    });
  } finally {
    db.close();
  }
});

test("a freshly migrated record with no rows is sound", () => {
  const dir = tempDir("sound");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a version just below expected reports only the version problem", () => {
  const dir = tempDir("below");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length - 1}`);
    assert.deepEqual(checkRecord(db), {
      ok: false,
      problems: [
        `database version is ${MIGRATIONS.length - 1}, expected ${MIGRATIONS.length}`,
      ],
    });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a version just above expected reports only the version problem", () => {
  const dir = tempDir("above");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    assert.deepEqual(checkRecord(db), {
      ok: false,
      problems: [
        `database version is ${MIGRATIONS.length + 1}, expected ${MIGRATIONS.length}`,
      ],
    });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a negative version is reported as it was stored", () => {
  const dir = tempDir("negative");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec("PRAGMA user_version = -1");
    assert.deepEqual(checkRecord(db), {
      ok: false,
      problems: [`database version is -1, expected ${MIGRATIONS.length}`],
    });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one dropped table is reported as the only problem", () => {
  const dir = tempDir("one-missing");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec("DROP TABLE feedback");
    assert.deepEqual(checkRecord(db), {
      ok: false,
      problems: ["table feedback is missing"],
    });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("several missing tables are listed in schema order regardless of drop order", () => {
  const dir = tempDir("many-missing");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    const dropped = ["job_steps", "feedback", "passkeys"];
    for (const name of dropped) {
      db.exec(`DROP TABLE ${name}`);
    }
    assert.deepEqual(checkRecord(db), {
      ok: false,
      problems: TABLES.filter((name) => dropped.includes(name)).map(
        (name) => `table ${name} is missing`,
      ),
    });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one foreign key violation is reported with a singular row count", () => {
  const dir = tempDir("fk-one");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec(
      "INSERT INTO jobs (id, title, lane, status, project_id, budget_pence, created_at) " +
        "VALUES ('j1', 't', 'research', 'queued', 999999, 0, 'now')",
    );
    assert.deepEqual(checkRecord(db), {
      ok: false,
      problems: ["foreign key problem in jobs: 1 row"],
    });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("two foreign key violations in the same table use a plural row count", () => {
  const dir = tempDir("fk-two");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec("PRAGMA foreign_keys = OFF");
    for (const id of ["j1", "j2"]) {
      db.exec(
        "INSERT INTO jobs (id, title, lane, status, project_id, budget_pence, created_at) " +
          `VALUES ('${id}', 't', 'research', 'queued', 999999, 0, 'now')`,
      );
    }
    assert.deepEqual(checkRecord(db), {
      ok: false,
      problems: ["foreign key problem in jobs: 2 rows"],
    });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("calling the check twice gives the same answer", () => {
  const dir = tempDir("twice");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec("DROP TABLE feedback");
    const first = checkRecord(db);
    const second = checkRecord(db);
    assert.deepEqual(second, first);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("passing null instead of a database throws a TypeError", () => {
  assert.throws(
    () => checkRecord(null as unknown as DatabaseSync),
    TypeError,
  );
});

test("passing a number instead of a database throws a TypeError", () => {
  assert.throws(
    () => checkRecord(42 as unknown as DatabaseSync),
    TypeError,
  );
});

test("spaces, quotes, emoji and non-English letters in stored text stay sound", () => {
  const dir = tempDir("text");
  let db: DatabaseSync | null = null;
  try {
    const path = join(dir, "record.sqlite");
    const store = new RecordStore({ path, now: () => FIXED_NOW });
    store.addProject("Café \"Haus\" 😀 — 花园", "personal");
    store.close();
    db = new DatabaseSync(path);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("very long stored text stays sound", () => {
  const dir = tempDir("long");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    const body = "x".repeat(50_000);
    db.exec(`CREATE TABLE notes (body TEXT)`);
    db.exec(`INSERT INTO notes (body) VALUES ('${body}')`);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an extra table with a quoted, spaced, Unicode name does not affect the result", () => {
  const dir = tempDir("extra");
  let db: DatabaseSync | null = null;
  try {
    db = openMigrated(dir);
    db.exec(`CREATE TABLE "weird table 😀 ""quoted""" (id INTEGER)`);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
