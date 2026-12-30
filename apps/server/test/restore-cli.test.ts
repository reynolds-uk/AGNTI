import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { backupRecord } from "../src/record/backup-cli.ts";
import { restoreRecord } from "../src/record/restore-cli.ts";
import { RecordStore, startServer } from "../src/index.ts";
import { PasskeyStore } from "../src/auth/passkeys.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

function makeRecord(dataDir: string, text: string): void {
  const rec = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const chat = rec.addSource({
      kind: "conversation",
      title: "Chat note",
      locator: "thread/1#m1",
      content: text,
    });
    rec.save({
      kind: "decision",
      text,
      origin: "said",
      sourceId: chat,
      passage: text,
    });
  } finally {
    rec.close();
  }
}

function decisionTexts(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("SELECT text FROM records ORDER BY id").all() as { text: string }[];
    return rows.map((row) => String(row.text));
  } finally {
    db.close();
  }
}

const tempRoot = () => mkdtempSync(join(tmpdir(), "agnti-restore-"));

test("restores a backup into an empty folder with file mode 600", () => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    const target = join(root, "data");
    mkdirSync(source);
    mkdirSync(backups);
    mkdirSync(target);
    makeRecord(source, "Use oak flooring.");

    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
    assert.equal(backup.ok, true);

    const result = restoreRecord(backup.file, target, new Date("2026-12-16T10:00:00Z"));
    assert.deepEqual(result, { ok: true, kept: null, problems: [] });

    const restored = join(target, "record.sqlite");
    assert.equal(existsSync(restored), true);
    assert.equal(statSync(restored).mode & 0o777, 0o600);
    assert.deepEqual(decisionTexts(restored), ["Use oak flooring."]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("restoring over an existing record renames it and keeps it beside the new one", () => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    const target = join(root, "data");
    mkdirSync(source);
    mkdirSync(backups);
    mkdirSync(target);
    makeRecord(source, "Use oak flooring.");
    makeRecord(target, "Use pine flooring.");

    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
    assert.equal(backup.ok, true);

    const now = new Date("2026-12-15T09:00:00Z");
    const result = restoreRecord(backup.file, target, now);
    const expectedKept = "record-before-restore-20261215-0900.sqlite";
    assert.deepEqual(result, { ok: true, kept: expectedKept, problems: [] });

    const keptFile = join(target, expectedKept);
    assert.equal(existsSync(keptFile), true);
    assert.deepEqual(decisionTexts(join(target, "record.sqlite")), ["Use oak flooring."]);
    assert.deepEqual(decisionTexts(keptFile), ["Use pine flooring."]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("refuses while a program has the record open", (t) => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    const target = join(root, "data");
    mkdirSync(source);
    mkdirSync(backups);
    mkdirSync(target);
    makeRecord(source, "Use oak flooring.");
    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
    makeRecord(target, "Use pine flooring.");
    const open = new DatabaseSync(join(target, "record.sqlite"));
    open.prepare("SELECT COUNT(*) FROM records").get();
    t.after(() => open.close());

    assert.throws(
      () => restoreRecord(backup.file, target, new Date("2026-12-16T10:00:00Z")),
      /Stop the server first/,
    );
    assert.deepEqual(decisionTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("refuses a data folder inside a repository", () => {
  const root = tempRoot();
  try {
    const source = join(root, "source");
    const backups = join(root, "backups");
    mkdirSync(source);
    mkdirSync(backups);
    makeRecord(source, "Use oak flooring.");
    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));

    const repo = join(root, "repo");
    const target = join(repo, "data");
    mkdirSync(repo);
    mkdirSync(join(repo, ".git"));
    mkdirSync(target);

    assert.throws(
      () => restoreRecord(backup.file, target, new Date("2026-12-16T10:00:00Z")),
      /must be outside every repository/,
    );
    assert.equal(existsSync(join(target, "record.sqlite")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a backup that is not a database is refused and leaves the data folder unchanged", () => {
  const root = tempRoot();
  try {
    const target = join(root, "data");
    mkdirSync(target);
    const bogus = join(root, "bogus.sqlite");
    writeFileSync(bogus, "this is not a database");

    let threw = false;
    let result: ReturnType<typeof restoreRecord> | null = null;
    try {
      result = restoreRecord(bogus, target, new Date("2026-12-16T10:00:00Z"));
    } catch {
      threw = true;
    }
    assert.ok(threw || (result !== null && result.ok === false));
    assert.deepEqual(readdirSync(target), []);

    const badExtension = join(root, "notes.txt");
    writeFileSync(badExtension, "text");
    assert.throws(() => restoreRecord(badExtension, target, new Date("2026-12-16T10:00:00Z")));
    assert.deepEqual(readdirSync(target), []);
    assert.equal(readFileSync(bogus, "utf8"), "this is not a database");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a restored copy that fails its check is taken away, and the old record is put back", () => {
  const root = tempRoot();
  try {
    for (const old of [true, false]) {
      const [source, backups, target] = ["source", "backups", "data"].map((name) => join(root, `${name}-${old}`)) as [string, string, string];
      for (const dir of [source, backups, target]) mkdirSync(dir);
      makeRecord(source, "Use oak flooring.");
      if (old) makeRecord(target, "Use pine flooring.");
      writeFileSync(join(target, "sessions.json"), "{}");
      const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
      const result = restoreRecord(backup.file, target, new Date("2026-12-16T10:00:00Z"), (from, to) => { writeFileSync(to, readFileSync(from).subarray(0, 5000)); });
      assert.equal(result.ok, false);
      assert.equal(result.kept, null);
      assert.ok(result.problems.length > 0);
      assert.deepEqual(readdirSync(target).sort(), old ? ["record.sqlite", "sessions.json"] : ["sessions.json"]);
      if (old) assert.deepEqual(decisionTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a Face ID that was taken away since the backup does not come back with it", async () => {
  const root = tempRoot();
  try {
    const [data, backups] = [join(root, "data"), join(root, "backups")];
    mkdirSync(backups);
    let s = await startServer({ dataDir: data, port: 0 });
    new PasskeyStore(s.store.db).add({ credentialId: "lost-phone", publicKeyJwk: "{}", signCount: 0, name: "Lost phone" });
    await s.close();
    const backup = backupRecord(data, backups, new Date("2026-12-15T09:00:00Z"));
    s = await startServer({ dataDir: data, port: 0 });
    new PasskeyStore(s.store.db).retire("lost-phone");
    await s.close();
    assert.equal(restoreRecord(backup.file, data, new Date("2026-12-16T10:00:00Z")).ok, true);
    s = await startServer({ dataDir: data, port: 0 });
    assert.deepEqual(new PasskeyStore(s.store.db).active(), []);
    await s.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("after a hard stop a damaged record is restored over, and everything of it is kept", async () => {
  const root = tempRoot();
  try {
    const [data, backups] = [join(root, "data"), join(root, "backups")];
    for (const dir of [data, backups]) mkdirSync(dir);
    makeRecord(data, "Use oak flooring.");
    const backup = backupRecord(data, backups, new Date("2026-12-15T09:00:00Z"));
    const file = join(data, "record.sqlite");
    const other = spawn(process.execPath, ["--no-warnings", "-e", `const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(${JSON.stringify(file)}); db.exec("INSERT INTO projects (name, created_at) VALUES ('Written last', 'x')"); console.log("up"); setInterval(() => db, 1000);`], { stdio: ["ignore", "pipe", "inherit"] });
    await new Promise((ok) => other.stdout.once("data", ok));
    const damaged = Buffer.concat([Buffer.alloc(12_288, 0x41), readFileSync(file).subarray(12_288)]);
    writeFileSync(file, damaged);
    assert.throws(() => restoreRecord(backup.file, data, new Date("2026-12-16T10:00:00Z")), /Stop the server first/);
    assert.deepEqual(readFileSync(file), damaged, "asking changed nothing");
    const gone = new Promise((ok) => other.once("exit", ok));
    other.kill("SIGKILL");
    await gone;
    const log = readFileSync(`${file}-wal`);
    assert.ok(log.length > 0);
    const kept = "record-before-restore-20261216-1000.sqlite";
    assert.deepEqual(restoreRecord(backup.file, data, new Date("2026-12-16T10:00:00Z")), { ok: true, kept, problems: [] });
    assert.deepEqual(readdirSync(data).sort(), ["record.sqlite", kept, `${kept}-shm`, `${kept}-wal`].sort());
    assert.deepEqual([readFileSync(join(data, kept)), readFileSync(join(data, `${kept}-wal`))], [damaged, log]);
    assert.deepEqual(decisionTexts(file), ["Use oak flooring."]);
    const s = await startServer({ dataDir: data, port: 0 });
    assert.deepEqual(s.store.listProjects(), [], "what was in the old log is not in the restored record");
    await s.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a restore that fails puts the old record back with its log", () => {
  const root = tempRoot();
  try {
    const [source, backups, data] = ["source", "backups", "data"].map((name) => join(root, name)) as [string, string, string];
    for (const dir of [source, backups, data]) mkdirSync(dir);
    makeRecord(source, "Use oak flooring.");
    makeRecord(data, "Use pine flooring.");
    writeFileSync(join(data, "record.sqlite-wal"), "left behind");
    const backup = backupRecord(source, backups, new Date("2026-12-15T09:00:00Z"));
    assert.throws(() => restoreRecord(backup.file, data, new Date("2026-12-16T10:00:00Z"), () => { throw new Error("no room"); }), /could not be written/);
    assert.deepEqual(readdirSync(data).sort(), ["record.sqlite", "record.sqlite-wal"]);
    assert.equal(readFileSync(join(data, "record.sqlite-wal"), "utf8"), "left behind");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
