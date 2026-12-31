import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { LOOKUPS, MIGRATIONS, TABLES } from "../src/record/schema.ts";
import { checkRecord } from "../src/record/integrity.ts";
import { recordHealth } from "../src/record/health.ts";

const NOW = "2026-12-24T09:00:00.000Z";

type Value = string | number | bigint | Uint8Array | null;

function tempDir(label: string): string {
  return mkdtempSync(join(tmpdir(), `agnti-schema-${label}-`));
}

function openFresh(path: string): RecordStore {
  return new RecordStore({ path, now: () => NOW });
}

function run(db: DatabaseSync, sql: string, ...args: Value[]): void {
  db.prepare(sql).run(...args);
}

function refused(action: () => void, label?: string): void {
  assert.throws(
    action,
    (error: unknown) => {
      const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;
      if (error instanceof TypeError && code === "ERR_INVALID_ARG_TYPE") return true;
      return error instanceof Error && code === "ERR_SQLITE_ERROR";
    },
    label,
  );
}

function one(db: DatabaseSync, sql: string, ...args: Value[]): Record<string, unknown> | undefined {
  return db.prepare(sql).get(...args) as Record<string, unknown> | undefined;
}

function count(db: DatabaseSync, table: string): number {
  const quoted = `"${table.replaceAll('"', '""')}"`;
  return Number(one(db, `SELECT count(*) AS c FROM ${quoted}`)!.c);
}

function quote(table: string): string {
  return `"${table.replaceAll('"', '""')}"`;
}

function schemaDump(db: DatabaseSync): unknown[] {
  return db.prepare(
    "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name, tbl_name",
  ).all();
}

function tablesIn(db: DatabaseSync): string[] {
  const rows = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'records_fts_%' ORDER BY name",
  ).all() as { name: string }[];
  return rows.map((row) => row.name);
}

function triggersIn(db: DatabaseSync): string[] {
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all() as { name: string }[];
  return rows.map((row) => row.name);
}

function buildAtVersion(path: string, version: number): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  for (let v = 0; v < version; v += 1) {
    db.exec(MIGRATIONS[v]);
  }
  db.exec(`PRAGMA user_version = ${version}`);
  return db;
}

function stepOnce(db: DatabaseSync, from: number): void {
  db.exec(MIGRATIONS[from]);
  db.exec(`PRAGMA user_version = ${from + 1}`);
}

function seedAtVersion(db: DatabaseSync, text = "Use cedar cladding"): void {
  run(db, "INSERT INTO projects (name, life, created_at) VALUES ('Garden Room', 'personal', ?)", NOW);
  const sourceId = Number(
    db.prepare("INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', 'Chat about cedar', ?)").run(NOW).lastInsertRowid,
  );
  run(
    db,
    "INSERT INTO records (kind, text, origin, source_id, passage, valid_from, imported_at) VALUES ('decision', ?, 'said', ?, 'use cedar', ?, ?)",
    text, sourceId, NOW, NOW,
  );
  assert.equal(sourceId, 1);
}

function seedAllTables(db: DatabaseSync): Record<string, number> {
  const project = Number(db.prepare("INSERT INTO projects (name, created_at) VALUES ('Garden Room', ?)").run(NOW).lastInsertRowid);
  const source = Number(db.prepare("INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', 'Chat', ?)").run(NOW).lastInsertRowid);
  const item = Number(
    db.prepare("INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', 'Cedar cladding', 'said', ?, ?, ?)")
      .run(source, NOW, NOW).lastInsertRowid,
  );
  run(db, "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('job-1', 'Check quotes', 'research', 'queued', 100, ?)", NOW);
  run(
    db,
    "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('appr-1', 'job-1', 'spend', 50, 'Quote', 'waiting', ?, ?)",
    NOW, NOW,
  );
  run(db, "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES ('pk-1', '{}', 0, 'Desk key', ?)", NOW);
  const feedback = Number(
    db.prepare("INSERT INTO feedback (kind, about, note, created_at) VALUES ('answer', 'quote', 'wrong', ?)").run(NOW).lastInsertRowid,
  );
  run(
    db,
    "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('Daily quotes', 'research', 'Check quotes', 100, 'daily 06:30', ?, ?)",
    NOW, NOW,
  );
  const step = Number(db.prepare("INSERT INTO job_steps (job_id, at, line) VALUES ('job-1', ?, 'Started')").run(NOW).lastInsertRowid);
  return { project, source, item, feedback, step };
}

test("a brand-new file gets every table, the search table and all the guards", () => {
  const dir = tempDir("fresh");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    assert.equal(store.schemaVersion(), MIGRATIONS.length);
    assert.deepEqual(tablesIn(store.db), [...TABLES].sort());
    assert.deepEqual(checkRecord(store.db), { ok: true, problems: [] });
    assert.deepEqual(triggersIn(store.db), [
      "approvals_answered_fixed",
      "approvals_never_deleted",
      "feedback_never_deleted",
      "job_steps_never_changed",
      "job_steps_never_deleted",
      "jobs_given_fixed",
      "jobs_never_deleted",
      "jobs_unpassed_once",
      "jobs_web_fixed",
      "passkeys_never_deleted",
      "records_fts_insert",
      "records_never_deleted",
      "records_retract_once",
      "records_supersede_once",
      "records_words_fixed",
      "schedules_never_deleted",
      "sources_never_deleted",
    ]);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an empty database at version zero reaches the current shape without throwing", () => {
  const dir = tempDir("empty");
  const path = join(dir, "record.sqlite");
  try {
    const blank = new DatabaseSync(path);
    blank.close();

    const store = openFresh(path);
    assert.equal(store.schemaVersion(), MIGRATIONS.length);
    assert.deepEqual(tablesIn(store.db), [...TABLES].sort());
    assert.deepEqual(checkRecord(store.db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every older schema number reaches the same shape one step at a time or all at once", () => {
  for (let version = 0; version < MIGRATIONS.length; version += 1) {
    const dir = tempDir(`shape-${version}`);
    const allAtOnce = join(dir, "together.sqlite");
    const oneStep = join(dir, "stepped.sqlite");
    let store: RecordStore | null = null;
    let stepped: DatabaseSync | null = null;
    try {
      const a = buildAtVersion(allAtOnce, version);
      const b = buildAtVersion(oneStep, version);
      if (version >= 1) {
        seedAtVersion(a);
        seedAtVersion(b);
      }
      a.close();
      b.close();

      store = openFresh(allAtOnce);
      stepped = new DatabaseSync(oneStep);
      for (let v = version; v < MIGRATIONS.length; v += 1) {
        stepOnce(stepped, v);
      }
      stepped.exec(LOOKUPS); // No step: every start sees to them.

      assert.equal(store.schemaVersion(), Number(one(stepped, "PRAGMA user_version")!.user_version));
      assert.deepEqual(schemaDump(store.db), schemaDump(stepped));
      assert.deepEqual(checkRecord(store.db), { ok: true, problems: [] });
      assert.deepEqual(checkRecord(stepped), { ok: true, problems: [] });
      if (version >= 1) {
        assert.equal(count(store.db, "records"), 1);
        assert.equal(count(stepped, "records"), 1);
        assert.equal(one(store.db, "SELECT text FROM records WHERE id = 1")!.text, "Use cedar cladding");
        assert.equal(one(stepped, "SELECT text FROM records WHERE id = 1")!.text, "Use cedar cladding");
      }
      stepped.close();
      stepped = null;
      store.close();
      store = null;

      const reference = new DatabaseSync(allAtOnce);
      const reopened = openFresh(oneStep);
      assert.equal(reopened.schemaVersion(), MIGRATIONS.length);
      assert.deepEqual(schemaDump(reopened.db), schemaDump(reference));
      reopened.close();
      reference.close();
    } finally {
      store?.close();
      stepped?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("stepping through each migration keeps the version and the saved words at every stop", () => {
  const dir = tempDir("stops");
  const path = join(dir, "record.sqlite");
  let db: DatabaseSync | null = null;
  try {
    db = buildAtVersion(path, 1);
    seedAtVersion(db, "Keep \"cedar\" cladding 花园 😀");
    for (let v = 1; v < MIGRATIONS.length; v += 1) {
      stepOnce(db, v);
      assert.equal(Number(one(db, "PRAGMA user_version")!.user_version), v + 1);
      assert.equal(
        one(db, "SELECT text FROM records WHERE id = 1")!.text,
        "Keep \"cedar\" cladding 花园 😀",
      );
      const hits = db.prepare("SELECT rowid FROM records_fts WHERE records_fts MATCH 'cedar'").all();
      assert.equal(hits.length, 1);
    }
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a record from a newer schema is refused plainly and nothing is changed", () => {
  const dir = tempDir("newer");
  const path = join(dir, "record.sqlite");
  try {
    const first = openFresh(path);
    first.addProject("Garden Room", "personal");
    first.close();

    const bump = new DatabaseSync(path);
    bump.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    const before = schemaDump(bump);
    const projectBefore = one(bump, "SELECT * FROM projects");
    bump.close();

    assert.throws(() => openFresh(path), /newer AGNTI/);

    const after = new DatabaseSync(path);
    assert.equal(Number(one(after, "PRAGMA user_version")!.user_version), MIGRATIONS.length + 1);
    assert.deepEqual(schemaDump(after), before);
    assert.deepEqual(one(after, "SELECT * FROM projects"), projectBefore);
    assert.deepEqual(checkRecord(after).problems, [
      `database version is ${MIGRATIONS.length + 1}, expected ${MIGRATIONS.length}`,
    ]);
    after.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a move stopped halfway leaves the record exactly as it was", () => {
  for (const version of [2, 3]) {
    const dir = tempDir(`halt-${version}`);
    const path = join(dir, "record.sqlite");
    let db: DatabaseSync | null = null;
    try {
      db = buildAtVersion(path, version);
      if (version >= 1) seedAtVersion(db);
      const clash = version === 2 ? "jobs" : "approvals";
      run(db, `CREATE TABLE ${clash} (id INTEGER)`);
      const before = schemaDump(db);
      const rowsBefore = one(db, "SELECT * FROM records");
      db.close();
      db = null;

      assert.throws(() => openFresh(path), /already exists/);

      db = new DatabaseSync(path);
      assert.equal(Number(one(db, "PRAGMA user_version")!.user_version), version);
      assert.deepEqual(schemaDump(db), before);
      assert.deepEqual(one(db, "SELECT * FROM records"), rowsBefore);
      assert.equal(one(db, "SELECT * FROM projects")!.name, "Garden Room");
      assert.equal(rowsBefore!.text, "Use cedar cladding");
      assert.equal(tablesIn(db).includes(clash === "jobs" ? "approvals" : "passkeys"), false);
    } finally {
      db?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("running the move twice leaves the schema and the rows alone", () => {
  const dir = tempDir("twice");
  const path = join(dir, "record.sqlite");
  try {
    const store = openFresh(path);
    const { chat } = (() => {
      const project = store.addProject("Garden Room", "personal");
      const source = store.addSource({ kind: "conversation", title: "Chat", content: "Use cedar" });
      store.save({ kind: "decision", text: "Use cedar cladding", origin: "said", sourceId: source, projectId: project });
      return { chat: source };
    })();
    const before = schemaDump(store.db);
    (store as unknown as { migrate(): void }).migrate();
    assert.deepEqual(schemaDump(store.db), before);
    assert.equal(store.schemaVersion(), MIGRATIONS.length);
    assert.equal(store.search("cedar")[0].item.source.id, chat);
    store.close();

    const again = openFresh(path);
    assert.deepEqual(schemaDump(again.db), before);
    assert.equal(again.schemaVersion(), MIGRATIONS.length);
    assert.equal(again.search("cedar").length, 1);
    assert.deepEqual(checkRecord(again.db), { ok: true, problems: [] });
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("empty words and checked titles are refused while unconstrained text stays empty", () => {
  const dir = tempDir("empty-values");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const source = Number(db.prepare("INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', 'Chat', ?)").run(NOW).lastInsertRowid);
    run(db, "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('job-1', 'Check quotes', 'research', 'queued', 100, ?)", NOW);

    const attempts: [string, string, Value[]][] = [
      ["project name", "INSERT INTO projects (name, created_at) VALUES (?, ?)", ["", NOW]],
      ["source title", "INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', ?, ?)", ["", NOW]],
      ["record text", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', ?, 'said', ?, ?, ?)", ["", source, NOW, NOW]],
      ["record passage", "INSERT INTO records (kind, text, origin, source_id, passage, valid_from, imported_at) VALUES ('checked', 'check', 'checked', ?, ?, ?, ?)", [source, "", NOW, NOW]],
      ["feedback kind", "INSERT INTO feedback (kind, created_at) VALUES (?, ?)", ["", NOW]],
      ["schedule title", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES (?, 'research', 'ask', 0, 'daily 06:30', ?, ?)", ["", NOW, NOW]],
      ["schedule ask", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('Title', 'research', ?, 0, 'daily 06:30', ?, ?)", ["", NOW, NOW]],
      ["schedule rule", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('Title', 'research', 'ask', 0, ?, ?, ?)", ["", NOW, NOW]],
      ["step line", "INSERT INTO job_steps (job_id, at, line) VALUES ('job-1', ?, ?)", [NOW, ""]],
    ];

    for (const [label, sql, args] of attempts) {
      assert.throws(() => run(db, sql, ...args), /constraint failed/, label);
    }
    run(db, "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('', '', 'research', 'queued', 0, ?)", NOW);
    assert.equal(one(db, "SELECT title FROM jobs WHERE id = ''")!.title, "");
    run(db, "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('', '', 'spend', 1, '', 'waiting', ?, ?)", NOW, NOW);
    assert.equal(one(db, "SELECT reason FROM approvals WHERE id = ''")!.reason, "");
    run(db, "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES ('', '', 0, '', ?)", NOW);
    assert.equal(one(db, "SELECT name FROM passkeys WHERE credential_id = ''")!.name, "");
    assert.equal(count(db, "projects"), 0);
    assert.equal(count(db, "records"), 0);
    assert.equal(count(db, "approvals"), 1);
    assert.equal(count(db, "passkeys"), 1);
    assert.equal(count(db, "feedback"), 0);
    assert.equal(count(db, "schedules"), 0);
    assert.equal(count(db, "job_steps"), 0);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the longest allowed words, titles and passages fit, and one character more is refused", () => {
  const dir = tempDir("limits");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const source = Number(db.prepare("INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', 'Chat', ?)").run(NOW).lastInsertRowid);
    run(db, "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('job-1', 'Check quotes', 'research', 'queued', 100, ?)", NOW);

    const limits: [string, string, string, Value[], number][] = [
      ["project name", "projects", "INSERT INTO projects (name, created_at) VALUES (?, ?)", [NOW], 200],
      ["source title", "sources", "INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', ?, ?)", [NOW], 500],
      ["record text", "records", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', ?, 'said', ?, ?, ?)", [source, NOW, NOW], 20000],
      ["record passage", "records", "INSERT INTO records (kind, text, origin, passage, source_id, valid_from, imported_at) VALUES ('note', 'check', 'checked', ?, ?, ?, ?)", [source, NOW, NOW], 5000],
      ["feedback about", "feedback", "INSERT INTO feedback (kind, about, created_at) VALUES ('answer', ?, ?)", [NOW], 120],
      ["feedback note", "feedback", "INSERT INTO feedback (kind, note, created_at) VALUES ('answer', ?, ?)", [NOW], 500],
      ["schedule title", "schedules", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES (?, 'research', 'ask', 0, 'daily 06:30', ?, ?)", [NOW, NOW], 120],
      ["schedule ask", "schedules", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('Title', 'research', ?, 0, 'daily 06:30', ?, ?)", [NOW, NOW], 4000],
      ["schedule rule", "schedules", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('Title', 'research', 'ask', 0, ?, ?, ?)", [NOW, NOW], 40],
      ["step line", "job_steps", "INSERT INTO job_steps (job_id, line, at) VALUES ('job-1', ?, ?)", [NOW], 300],
    ];

    for (const [label, table, sql, trailing, max] of limits) {
      const before = count(db, table);
      run(db, sql, "x".repeat(max), ...trailing);
      assert.equal(count(db, table), before + 1, `${label} accepts ${max}`);
      assert.throws(() => run(db, sql, "x".repeat(max + 1), ...trailing), /CHECK constraint failed/, `${label} refuses ${max + 1}`);
    }
    assert.equal(count(db, "records"), 2);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A wrong type may be refused while binding (ERR_INVALID_ARG_TYPE) or by the strict table, depending on the Node version, so both refusals are accepted.
test("wrong types and wrong shapes are refused by the strict tables", () => {
  const dir = tempDir("types");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const source = Number(db.prepare("INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', 'Chat', ?)").run(NOW).lastInsertRowid);

    run(db, "INSERT INTO projects (name, created_at) VALUES (?, ?)", 42, NOW);
    assert.equal(one(db, "SELECT name FROM projects")!.name, "42.0");

    const attempts: [string, string, Value[]][] = [
      ["a blob for a title", "INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', ?, ?)", [new Uint8Array([65, 66]), NOW]],
      ["null for record text", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', ?, 'said', ?, ?, ?)", [null, source, NOW, NOW]],
      ["text for a source id", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', 'a', 'said', ?, ?, ?)", ["one", NOW, NOW]],
      ["a boolean for a life", "INSERT INTO projects (name, life, created_at) VALUES ('Garden', ?, ?)", [true as unknown as Value, NOW]],
      ["text for a budget", "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('j1', 't', 'research', 'queued', ?, ?)", ["lots", NOW]],
      ["a symbol for a name", "INSERT INTO projects (name, created_at) VALUES (?, ?)", [Symbol("name") as unknown as Value, NOW]],
      ["an object for a count", "INSERT INTO passkeys (credential_id, public_key_jwk, name, created_at, sign_count) VALUES ('pk', '{}', 'Desk key', ?, ?)", [NOW, {} as unknown as Value]],
      ["a fraction for a count", "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES ('pk', '{}', ?, 'Desk key', ?)", [1.5, NOW]],
      ["infinity for a budget", "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('j1', 't', 'research', 'queued', ?, ?)", [Infinity, NOW]],
      ["an array for a name", "INSERT INTO projects (created_at, name) VALUES (?, ?)", [NOW, ["Garden"] as unknown as Value]],
    ];

    for (const [label, sql, args] of attempts) {
      refused(() => run(db, sql, ...args), label);
    }
    assert.equal(count(db, "projects"), 1);
    assert.equal(count(db, "sources"), 1);
    assert.equal(count(db, "records"), 0);
    assert.equal(count(db, "jobs"), 0);
    assert.equal(count(db, "passkeys"), 0);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("missing required fields are refused with plain constraint errors", () => {
  const dir = tempDir("missing");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const source = Number(db.prepare("INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', 'Chat', ?)").run(NOW).lastInsertRowid);
    run(db, "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('job-1', 'Check quotes', 'research', 'queued', 100, ?)", NOW);

    const attempts: [string, string, Value[]][] = [
      ["empty project row", "INSERT INTO projects DEFAULT VALUES", []],
      ["project without a name", "INSERT INTO projects (life, created_at) VALUES ('work', ?)", [NOW]],
      ["project without a timestamp", "INSERT INTO projects (name) VALUES ('Garden Room')", []],
      ["source without a kind", "INSERT INTO sources (title, imported_at) VALUES ('Chat', ?)", [NOW]],
      ["source without a timestamp", "INSERT INTO sources (kind, title) VALUES ('conversation', 'Chat')", []],
      ["record without text", "INSERT INTO records (kind, origin, source_id, valid_from, imported_at) VALUES ('note', 'said', ?, ?, ?)", [source, NOW, NOW]],
      ["record without an origin", "INSERT INTO records (kind, text, source_id, valid_from, imported_at) VALUES ('note', 'a', ?, ?, ?)", [source, NOW, NOW]],
      ["record without a source", "INSERT INTO records (kind, text, origin, valid_from, imported_at) VALUES ('note', 'a', 'said', ?, ?)", [NOW, NOW]],
      ["record without a start date", "INSERT INTO records (kind, text, origin, source_id, imported_at) VALUES ('note', 'a', 'said', ?, ?)", [source, NOW]],
      ["job without a status", "INSERT INTO jobs (id, title, lane, budget_pence, created_at) VALUES ('j2', 't', 'research', 0, ?)", [NOW]],
      ["job without a budget", "INSERT INTO jobs (id, title, lane, status, created_at) VALUES ('j2', 't', 'research', 'queued', ?)", [NOW]],
      ["job without a timestamp", "INSERT INTO jobs (id, title, lane, status, budget_pence) VALUES ('j2', 't', 'research', 'queued', 0)", []],
      ["approval without an amount", "INSERT INTO approvals (id, job_id, kind, reason, state, created_at, expires_at) VALUES ('a', 'job-1', 'spend', 'why', 'waiting', ?, ?)", [NOW, NOW]],
      ["approval without an expiry", "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at) VALUES ('a', 'job-1', 'spend', 1, 'why', 'waiting', ?)", [NOW]],
      ["passkey without a key", "INSERT INTO passkeys (credential_id, sign_count, name, created_at) VALUES ('pk', 0, 'Desk key', ?)", [NOW]],
      ["feedback without a kind", "INSERT INTO feedback (created_at) VALUES (?)", [NOW]],
      ["schedule without a rule", "INSERT INTO schedules (title, lane, ask, budget_pence, next_run_at, created_at) VALUES ('t', 'research', 'ask', 0, ?, ?)", [NOW, NOW]],
      ["step without a line", "INSERT INTO job_steps (job_id, at) VALUES ('job-1', ?)", [NOW]],
    ];

    for (const [label, sql, args] of attempts) {
      assert.throws(() => run(db, sql, ...args), /NOT NULL constraint failed/, label);
    }
    assert.equal(count(db, "projects"), 0);
    assert.equal(count(db, "records"), 0);
    assert.equal(count(db, "jobs"), 1);
    assert.equal(count(db, "approvals"), 0);
    assert.equal(count(db, "feedback"), 0);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("quotes, emoji and non-English letters are kept exactly and stay searchable", () => {
  const dir = tempDir("unicode");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const tricky = [
      'Café "Haus" 😀 — 花园',
      "'; DROP TABLE records; --",
      "it's a 'quoted' note with '' doubled quotes",
      "Ωμέγα Привет مرحبا 日本語",
      '100% (net) AND NEAR(a b) * _ \\',
    ];
    run(db, "INSERT INTO projects (name, created_at) VALUES (?, ?)", tricky[0], NOW);
    run(db, "INSERT INTO sources (kind, title, locator, imported_at) VALUES ('file', ?, ?, ?)", tricky[1], tricky[2], NOW);
    run(
      db,
      "INSERT INTO records (kind, text, origin, source_id, passage, valid_from, imported_at) VALUES ('decision', ?, 'checked', 1, ?, ?, ?)",
      tricky[0], tricky[3], NOW, NOW,
    );
    run(db, "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES (?, ?, 'research', 'queued', 0, ?)", tricky[1], tricky[2], NOW);
    run(db, "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES (?, ?, 'spend', 1, ?, 'waiting', ?, ?)", tricky[0], tricky[1], tricky[3], NOW, NOW);
    run(db, "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES (?, '{}', 0, ?, ?)", tricky[2], tricky[0], NOW);
    run(db, "INSERT INTO feedback (kind, about, note, created_at) VALUES ('answer', ?, ?, ?)", tricky[0], tricky[1], NOW);
    run(db, "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES (?, 'research', ?, 0, ?, ?, ?)", tricky[0], tricky[3], "daily 06:30", NOW, NOW);
    run(db, "INSERT INTO job_steps (job_id, at, line) VALUES (?, ?, ?)", tricky[1], NOW, tricky[4]);

    assert.equal(one(db, "SELECT name FROM projects")!.name, tricky[0]);
    assert.equal(one(db, "SELECT title, locator FROM sources")!.title, tricky[1]);
    assert.equal(one(db, "SELECT locator FROM sources")!.locator, tricky[2]);
    assert.equal(one(db, "SELECT text, passage FROM records")!.text, tricky[0]);
    assert.equal(one(db, "SELECT passage FROM records")!.passage, tricky[3]);
    assert.equal(one(db, "SELECT title FROM jobs")!.title, tricky[2]);
    assert.equal(one(db, "SELECT reason FROM approvals")!.reason, tricky[3]);
    assert.equal(one(db, "SELECT name FROM passkeys")!.name, tricky[0]);
    assert.equal(one(db, "SELECT note FROM feedback")!.note, tricky[1]);
    assert.equal(one(db, "SELECT ask FROM schedules")!.ask, tricky[3]);
    assert.equal(one(db, "SELECT line FROM job_steps")!.line, tricky[4]);

    assert.equal(store.search("花园")[0].item.text, tricky[0]);
    assert.equal(store.search("花园")[0].item.passage, tricky[3]);
    assert.equal(one(db, "SELECT count(*) AS c FROM records_fts")!.c, 1);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("names like toString and __proto__ work as ordinary keys", () => {
  const keys = ["toString", "__proto__", "constructor", "hasOwnProperty", "valueOf"];
  const dir = tempDir("proto");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    for (const key of keys) {
      assert.equal(TABLES.includes(key as never), false, key);
    }
    for (const table of TABLES) {
      assert.match(table, /^[a-z_][a-z0-9_]*$/);
    }

    for (const key of keys) {
      run(db, "INSERT INTO projects (name, created_at) VALUES (?, ?)", key, NOW);
      run(db, "INSERT INTO sources (kind, title, imported_at) VALUES ('conversation', ?, ?)", key, NOW);
      run(db, "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', ?, 'said', 1, ?, ?)", key, NOW, NOW);
      run(db, "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES (?, 't', 'research', 'queued', 0, ?)", key, NOW);
      run(db, "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES (?, ?, 'spend', 1, 'why', 'waiting', ?, ?)", key, key, NOW, NOW);
      run(db, "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES (?, '{}', 0, ?, ?)", key, key, NOW);
      run(db, "INSERT INTO feedback (kind, about, created_at) VALUES ('answer', ?, ?)", key, NOW);
      run(db, "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES (?, 'research', 'ask', 0, 'daily 06:30', ?, ?)", key, NOW, NOW);
      run(db, "INSERT INTO job_steps (job_id, at, line) VALUES (?, ?, ?)", key, NOW, key);
    }

    const projects = new Map(store.listProjects().map((p) => [p.name, p]));
    const names = new Set<string>();
    for (const key of keys) {
      assert.equal(projects.has(key), true, key);
      names.add(String(one(db, "SELECT name FROM projects WHERE name = ?", key)!.name));
      assert.equal(one(db, "SELECT title FROM sources WHERE title = ?", key)!.title, key);
      assert.equal(one(db, "SELECT text FROM records WHERE text = ?", key)!.text, key);
      assert.equal(one(db, "SELECT title FROM jobs WHERE id = ?", key)!.title, "t");
      assert.equal(one(db, "SELECT reason FROM approvals WHERE id = ?", key)!.reason, "why");
      assert.equal(one(db, "SELECT name FROM passkeys WHERE credential_id = ?", key)!.name, key);
      assert.equal(one(db, "SELECT about FROM feedback WHERE about = ?", key)!.about, key);
      assert.equal(one(db, "SELECT title FROM schedules WHERE title = ?", key)!.title, key);
      assert.equal(one(db, "SELECT line FROM job_steps WHERE job_id = ?", key)!.line, key);
    }
    assert.equal(names.size, keys.length);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("repeated reads of the same database give the same answer", () => {
  const dir = tempDir("repeated");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    seedAllTables(store.db);
    store.db.exec("DROP TABLE feedback");
    const firstCheck = checkRecord(store.db);
    const firstHealth = recordHealth(store.db);
    const firstDump = schemaDump(store.db);
    for (let i = 0; i < 3; i += 1) {
      assert.deepEqual(checkRecord(store.db), firstCheck);
      assert.deepEqual(recordHealth(store.db), firstHealth);
      assert.deepEqual(schemaDump(store.db), firstDump);
    }
    assert.deepEqual(firstCheck.problems, ["table feedback is missing"]);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every delete guard stops the delete and keeps the row", () => {
  const dir = tempDir("deletes");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const ids = seedAllTables(db);
    const targets: [string, string, string][] = [
      ["records", "id", String(ids.item)],
      ["sources", "id", String(ids.source)],
      ["jobs", "id", "'job-1'"],
      ["approvals", "id", "'appr-1'"],
      ["passkeys", "credential_id", "'pk-1'"],
      ["feedback", "id", String(ids.feedback)],
      ["schedules", "id", "1"],
      ["job_steps", "id", String(ids.step)],
    ];
    for (const [table, column, key] of targets) {
      assert.throws(() => run(db, `DELETE FROM ${quote(table)} WHERE ${quote(column)} = ${key}`), /never deleted/, table);
      assert.equal(count(db, table), 1, table);
    }
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every edit guard stops the change and keeps the saved words", () => {
  const dir = tempDir("edits");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const ids = seedAllTables(db);
    const before = one(db, "SELECT * FROM records WHERE id = ?", ids.item);

    const protectedColumns: [string, Value][] = [
      ["project_id", 999],
      ["kind", "fact"],
      ["text", "changed"],
      ["origin", "inferred"],
      ["source_id", 999],
      ["passage", "changed"],
      ["event_date", "2026-12-25"],
      ["valid_from", "2026-12-25"],
      ["imported_at", "2026-12-25"],
      ["confidential", 1],
    ];
    for (const [column, value] of protectedColumns) {
      assert.throws(
        () => run(db, `UPDATE records SET ${quote(column)} = ? WHERE id = ?`, value, ids.item),
        /a saved record does not change/,
        column,
      );
      assert.deepEqual(one(db, "SELECT * FROM records WHERE id = ?", ids.item), before);
    }

    const replacement = Number(
      db.prepare("INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', 'replacement', 'said', ?, ?, ?)")
        .run(ids.source, NOW, NOW).lastInsertRowid,
    );
    run(db, "UPDATE records SET superseded_by = ? WHERE id = ?", replacement, ids.item);
    assert.throws(
      () => run(db, "UPDATE records SET superseded_by = NULL WHERE id = ?", ids.item),
      /this record is already superseded/,
    );
    run(db, "UPDATE records SET retracted_at = ? WHERE id = ?", NOW, ids.item);
    assert.throws(
      () => run(db, "UPDATE records SET retracted_at = NULL WHERE id = ?", ids.item),
      /this record is already taken back/,
    );
    run(db, "UPDATE approvals SET state = 'approved', answered_at = ?, answered_how = 'yes' WHERE id = 'appr-1'", NOW);
    assert.throws(
      () => run(db, "UPDATE approvals SET state = 'declined' WHERE id = 'appr-1'"),
      /an answered approval does not change/,
    );
    for (const column of ["job_id", "at", "line"]) {
      assert.throws(
        () => run(db, `UPDATE job_steps SET ${quote(column)} = ? WHERE id = ?`, column === "job_id" ? "other" : "changed", ids.step),
        /job steps never change/,
        column,
      );
    }
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unknown kinds, origins, states, lanes, flags and negative money are refused", () => {
  const dir = tempDir("checks");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    const db = store.db;
    const ids = seedAllTables(db);
    const baseline = schemaDump(db);

    const attempts: [string, string, Value[]][] = [
      ["project life", "INSERT INTO projects (name, life, created_at) VALUES ('Other', 'hobby', ?)", [NOW]],
      ["source kind", "INSERT INTO sources (kind, title, imported_at) VALUES ('guess', 'Chat', ?)", [NOW]],
      ["short hash", "INSERT INTO sources (kind, title, content_hash, imported_at) VALUES ('file', 'f', ?, ?)", ["x".repeat(63), NOW]],
      ["long hash", "INSERT INTO sources (kind, title, content_hash, imported_at) VALUES ('file', 'f', ?, ?)", ["x".repeat(65), NOW]],
      ["record kind", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('wish', 'a', 'said', ?, ?, ?)", [ids.source, NOW, NOW]],
      ["record origin", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', 'a', 'guessed', ?, ?, ?)", [ids.source, NOW, NOW]],
      ["checked without a passage", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', 'a', 'checked', ?, ?, ?)", [ids.source, NOW, NOW]],
      ["self supersede", "INSERT INTO records (id, kind, text, origin, source_id, valid_from, imported_at, superseded_by) VALUES (99, 'note', 'a', 'said', ?, ?, ?, 99)", [ids.source, NOW, NOW]],
      ["confidential flag", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at, confidential) VALUES ('note', 'a', 'said', ?, ?, ?, 2)", [ids.source, NOW, NOW]],
      ["job lane", "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('j2', 't', 'other', 'queued', 0, ?)", [NOW]],
      ["job status", "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('j2', 't', 'research', 'paused', 0, ?)", [NOW]],
      ["negative job budget", "INSERT INTO jobs (id, title, lane, status, budget_pence, created_at) VALUES ('j2', 't', 'research', 'queued', -1, ?)", [NOW]],
      ["negative job spend", "INSERT INTO jobs (id, title, lane, status, budget_pence, spent_pence, created_at) VALUES ('j2', 't', 'research', 'queued', 0, -1, ?)", [NOW]],
      ["approval kind", "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('a', 'job-1', 'refund', 1, 'why', 'waiting', ?, ?)", [NOW, NOW]],
      ["approval state", "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('a', 'job-1', 'spend', 1, 'why', 'maybe', ?, ?)", [NOW, NOW]],
      ["zero approval amount", "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('a', 'job-1', 'spend', 0, 'why', 'waiting', ?, ?)", [NOW, NOW]],
      ["negative approval amount", "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('a', 'job-1', 'spend', -5, 'why', 'waiting', ?, ?)", [NOW, NOW]],
      ["negative sign count", "INSERT INTO passkeys (credential_id, public_key_jwk, sign_count, name, created_at) VALUES ('pk2', '{}', -1, 'Desk key', ?)", [NOW]],
      ["feedback kind", "INSERT INTO feedback (kind, created_at) VALUES ('screen ', ?)", [NOW]],
      ["schedule lane", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('t', 'ops', 'ask', 0, 'daily 06:30', ?, ?)", [NOW, NOW]],
      ["negative schedule budget", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, next_run_at, created_at) VALUES ('t', 'research', 'ask', -1, 'daily 06:30', ?, ?)", [NOW, NOW]],
      ["schedule paused flag", "INSERT INTO schedules (title, lane, ask, budget_pence, rule, paused, next_run_at, created_at) VALUES ('t', 'research', 'ask', 0, 'daily 06:30', 2, ?, ?)", [NOW, NOW]],
      ["record source foreign key", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) VALUES ('note', 'a', 'said', 999, ?, ?)", [NOW, NOW]],
      ["record project foreign key", "INSERT INTO records (kind, text, origin, source_id, project_id, valid_from, imported_at) VALUES ('note', 'a', 'said', ?, 999, ?, ?)", [ids.source, NOW, NOW]],
      ["record supersede foreign key", "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at, superseded_by) VALUES ('note', 'a', 'said', ?, ?, ?, 999)", [ids.source, NOW, NOW]],
      ["job project foreign key", "INSERT INTO jobs (id, title, lane, status, project_id, budget_pence, created_at) VALUES ('j2', 't', 'research', 'queued', 999, 0, ?)", [NOW]],
      ["approval job foreign key", "INSERT INTO approvals (id, job_id, kind, amount_pence, reason, state, created_at, expires_at) VALUES ('a', 'missing', 'spend', 1, 'why', 'waiting', ?, ?)", [NOW, NOW]],
      ["step job foreign key", "INSERT INTO job_steps (job_id, at, line) VALUES ('missing', ?, 'line')", [NOW]],
    ];

    for (const [label, sql, args] of attempts) {
      assert.throws(() => run(db, sql, ...args), /constraint failed/i, label);
    }
    run(
      db,
      "INSERT INTO sources (kind, title, content_hash, imported_at) VALUES ('file', 'hash is fine', ?, ?)",
      "x".repeat(64), NOW,
    );
    assert.equal(count(db, "sources"), 2);
    assert.deepEqual(schemaDump(db), baseline);
    assert.deepEqual(checkRecord(db), { ok: true, problems: [] });
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("search still finds a saved record after a move from every older schema", () => {
  const text = 'Use "cedar" cladding 花园 😀';
  for (let version = 1; version < MIGRATIONS.length; version += 1) {
    const dir = tempDir(`search-${version}`);
    const path = join(dir, "record.sqlite");
    let db: DatabaseSync | null = null;
    let store: RecordStore | null = null;
    try {
      db = buildAtVersion(path, version);
      seedAtVersion(db, text);
      db.close();
      db = null;

      store = openFresh(path);
      assert.equal(store.schemaVersion(), MIGRATIONS.length);
      const hits = store.search("cedar");
      assert.equal(hits.length, 1, `version ${version}`);
      assert.equal(hits[0].item.text, text);
      assert.equal(hits[0].item.passage, "use cedar");
      assert.equal(count(store.db, "records_fts"), 1);
      assert.deepEqual(checkRecord(store.db), { ok: true, problems: [] });
    } finally {
      store?.close();
      db?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("the schema lists its tables once, inside the budget, and never repeats a migration", () => {
  const dir = tempDir("inventory");
  try {
    const store = openFresh(join(dir, "record.sqlite"));
    assert.equal(TABLES.length, new Set(TABLES).size);
    assert.ok(TABLES.length <= 17);
    assert.equal(MIGRATIONS.length, new Set(MIGRATIONS).size);
    assert.ok(MIGRATIONS.length > 0);
    for (const sql of MIGRATIONS) {
      assert.equal(typeof sql, "string");
      assert.ok(sql.trim().length > 0);
      assert.ok(sql.includes(";"));
    }
    assert.deepEqual(tablesIn(store.db), [...TABLES].sort());
    assert.equal(count(store.db, "records_fts"), 0);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a file that is not a record is refused without adding tables", () => {
  const dir = tempDir("not-a-record");
  const path = join(dir, "record.sqlite");
  try {
    writeFileSync(path, "ordinary words, not a database");
    assert.throws(() => openFresh(path), /not a database/i);
    const db = new DatabaseSync(path);
    try {
      assert.throws(() => one(db, "PRAGMA user_version"), /not a database/i);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
