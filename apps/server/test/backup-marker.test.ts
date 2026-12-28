import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { RecordStore, startServer } from "../src/index.ts";
import {
  BACKUP_MARKER_NAME,
  backupMarkerPath,
  readBackupMarker,
  writeBackupMarker,
} from "../src/record/backup-marker.ts";
import { buildStatus } from "../src/settings/status.ts";
import { runCli } from "./run-cli.ts";
import { MIGRATIONS } from "../src/record/schema.ts";

const BACKUP_CLI = fileURLToPath(new URL("../src/record/backup-cli.ts", import.meta.url));
const RESTORE_CLI = fileURLToPath(new URL("../src/record/restore-cli.ts", import.meta.url));
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-backup-marker-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeRecord(dataDir: string, text = "Use oak flooring."): void {
  const rec = new RecordStore({ path: join(dataDir, "record.sqlite") });
  try {
    const project = rec.addProject("Garden Room", "personal");
    const source = rec.addSource({
      kind: "conversation",
      title: "Chat note",
      locator: "thread/1#m1",
      content: text,
    });
    rec.save({
      kind: "decision",
      text,
      origin: "said",
      sourceId: source,
      projectId: project,
      passage: text,
    });
  } finally {
    rec.close();
  }
}

function backupViaCli(dataDir: string, backupDir: string): { stdout: string; name: string; file: string } {
  const run = runCli(BACKUP_CLI, [dataDir, backupDir]);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
  const match = /^backed up: (record-\d{8}-\d{4}\.sqlite), \d+ KB, check ok$/m.exec(run.stdout);
  assert.ok(match, run.stdout);
  return { stdout: run.stdout, name: match[1], file: join(backupDir, match[1]) };
}

async function signIn(url: string, dataDir: string): Promise<string> {
  const code = readFileSync(join(dataDir, "sign-in-code.txt"), "utf8").trim();
  const reply = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(reply.status, 200);
  await reply.text();
  return (reply.headers.get("set-cookie") ?? "").split(";")[0];
}

async function getSystem(url: string, cookie: string): Promise<{ status: { lastBackup: string | null } }> {
  const reply = await fetch(`${url}/api/system`, { headers: { cookie } });
  assert.equal(reply.status, 200);
  return await reply.json() as { status: { lastBackup: string | null } };
}

test("the backup command writes a marker beside the record with mode 600, its file name and size", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(data);
  mkdirSync(backups);
  makeRecord(data);

  const before = Date.now();
  const { name, file } = backupViaCli(data, backups);
  const after = Date.now();

  const markerFile = backupMarkerPath(data);
  assert.equal(existsSync(markerFile), true);
  assert.equal(statSync(markerFile).mode & 0o777, 0o600);
  const raw = readFileSync(markerFile, "utf8");
  assert.equal(raw.includes(root), false, "the marker holds no full path");

  const parsed = JSON.parse(raw) as { time: string; file: string; bytes: number };
  assert.equal(parsed.file, name);
  assert.equal(parsed.bytes, statSync(file).size);
  const at = Date.parse(parsed.time);
  assert.ok(at >= before - 1000 && at <= after + 1000, parsed.time);

  assert.deepEqual(readBackupMarker(data, new Date(after + 1000)), {
    time: parsed.time,
    file: name,
    bytes: parsed.bytes,
  });
  assert.deepEqual(readdirSync(data).sort(), ["record.sqlite", BACKUP_MARKER_NAME].sort());
});

test("a failed backup leaves an older marker alone", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  const otherBackups = join(root, "other-backups");
  mkdirSync(data);
  mkdirSync(backups);
  mkdirSync(otherBackups);
  makeRecord(data);

  backupViaCli(data, backups);
  const markerFile = backupMarkerPath(data);
  const before = readFileSync(markerFile);

  const missingFolder = runCli(BACKUP_CLI, [data, join(root, "missing-backups")]);
  assert.equal(missingFolder.status, 1);
  assert.deepEqual(readFileSync(markerFile), before);

  const db = new DatabaseSync(join(data, "record.sqlite"));
  try {
    db.exec("DROP TABLE feedback");
  } finally {
    db.close();
  }
  const failedCheck = runCli(BACKUP_CLI, [data, otherBackups]);
  assert.equal(failedCheck.status, 1);
  assert.match(failedCheck.stdout, /check FAILED: \d+ problem\(s\)/);
  assert.deepEqual(readFileSync(markerFile), before);
});

test("a backup whose check fails writes no marker when there was none", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(data);
  mkdirSync(backups);
  const db = new DatabaseSync(join(data, "record.sqlite"));
  try {
    // An empty file that claims the current schema: it opens without a migration and has no tables,
    // so the copy's check fails. (It used to claim 9, which only worked while the newest migration
    // made a table of its own and touched no other.)
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  } finally {
    db.close();
  }

  const run = runCli(BACKUP_CLI, [data, backups]);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /check FAILED: \d+ problem\(s\)/);
  assert.equal(existsSync(backupMarkerPath(data)), false);
  assert.deepEqual(readdirSync(data), ["record.sqlite"]);
});

test("the marker reader treats missing, unreadable and malformed markers as not known", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  const now = new Date("2026-12-25T12:00:00.000Z");

  assert.equal(readBackupMarker(join(root, "missing"), now), null);
  assert.equal(readBackupMarker(data, now), null);
  assert.equal(readBackupMarker(undefined, now), null);
  assert.equal(readBackupMarker("", now), null);
  assert.equal(readBackupMarker(42, now), null);

  const markerFile = backupMarkerPath(data);
  const good = { time: "2026-12-15T09:00:00.000Z", file: "record-20261215-0900.sqlite", bytes: 120 };
  const badValues: unknown[] = [
    "not json",
    JSON.stringify([]),
    JSON.stringify({ ...good, file: join(root, "record-20261215-0900.sqlite") }),
    JSON.stringify({ ...good, file: "sub/record-20261215-0900.sqlite" }),
    JSON.stringify({ ...good, bytes: -1 }),
    JSON.stringify({ ...good, bytes: "120" }),
    JSON.stringify({ ...good, time: "2026-02-31T09:00:00.000Z" }),
    JSON.stringify({ ...good, time: "yesterday" }),
    JSON.stringify({ file: good.file, bytes: good.bytes }),
    JSON.stringify({ ...good, extra: "ignored" }).slice(0, 8),
  ];
  for (const value of badValues) {
    writeFileSync(markerFile, String(value), { mode: 0o600 });
    assert.equal(readBackupMarker(data, now), null, String(value));
  }

  rmSync(markerFile, { force: true });
  mkdirSync(markerFile);
  assert.equal(readBackupMarker(data, now), null, "a folder in place of the marker");
  rmSync(markerFile, { recursive: true, force: true });

  writeFileSync(markerFile, JSON.stringify(good), { mode: 0o600 });
  if ((process.getuid?.() ?? -1) !== 0) {
    chmodSync(markerFile, 0o000);
    try {
      assert.equal(readBackupMarker(data, now), null, "an unreadable marker");
    } finally {
      chmodSync(markerFile, 0o600);
    }
  }
  assert.deepEqual(readBackupMarker(data, now), good);
});

test("a marker dated in the future reads as not known until that time passes", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  const markers = [
    { time: "2026-12-15T09:00:00.000Z", file: "record-20261215-0900.sqlite", bytes: 120 },
  ];
  assert.equal(writeBackupMarker(data, markers[0]), true);

  assert.equal(readBackupMarker(data, new Date("2026-12-15T08:59:59.999Z")), null);
  assert.deepEqual(readBackupMarker(data, new Date("2026-12-15T09:00:00.000Z")), markers[0]);
  assert.deepEqual(readBackupMarker(data, new Date("2026-12-16T09:00:00.000Z")), markers[0]);
});

test("the System route reports the last backup from the marker and /api/health is unchanged", async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const backups = join(root, "backups");
  mkdirSync(backups);
  const server = await startServer({ dataDir: data, port: 0 });
  try {
    const cookie = await signIn(server.url, data);
    const first = await getSystem(server.url, cookie);
    assert.equal(first.status.lastBackup, null);

    backupViaCli(data, backups);
    const marker = readBackupMarker(data, new Date(Date.now() + 1000));
    assert.ok(marker);

    const second = await getSystem(server.url, cookie);
    assert.equal(second.status.lastBackup, marker.time);

    const healthReply = await fetch(`${server.url}/api/health`);
    assert.equal(healthReply.status, 200);
    const health = await healthReply.json() as Record<string, unknown>;
    assert.deepEqual(Object.keys(health).sort(), ["ok", "record", "schema"]);
    assert.equal("lastBackup" in health, false);
  } finally {
    await server.close();
  }
});

test("System status ignores a future or malformed marker", async (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  makeRecord(data);
  const store = new RecordStore({ path: join(data, "record.sqlite") });
  try {
    const base = {
      release: null,
      startedAt: "2026-12-24T08:00:00.000Z",
      db: store.db,
      chat: null,
      link: null,
      jobs: { list: (_filter: "running") => [] },
      noticesConfigured: false,
      factoryFile: null,
      dataDir: data,
      workers: [],
    };
    const marker = { time: "2026-12-24T09:00:00.000Z", file: "record-20261224-0900.sqlite", bytes: 120 };
    assert.equal(writeBackupMarker(data, marker), true);

    const known = await buildStatus({
      ...base,
      clock: () => Date.parse("2026-12-24T10:00:00.000Z"),
    });
    assert.equal(known.lastBackup, marker.time);

    const future = await buildStatus({
      ...base,
      clock: () => Date.parse("2026-12-24T08:59:59.000Z"),
    });
    assert.equal(future.lastBackup, null);

    writeFileSync(backupMarkerPath(data), "{broken", { mode: 0o600 });
    const malformed = await buildStatus({
      ...base,
      clock: () => Date.parse("2026-12-24T10:00:00.000Z"),
    });
    assert.equal(malformed.lastBackup, null);
  } finally {
    store.close();
  }
});

test("restoring a record removes an old marker and never carries it over as new", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeRecord(source, "Use oak flooring.");
  makeRecord(target, "Use pine flooring.");

  const { file } = backupViaCli(source, backups);
  assert.equal(writeBackupMarker(target, {
    time: "2026-12-14T09:00:00.000Z",
    file: "record-20261214-0900.sqlite",
    bytes: 1,
  }), true);
  const stale = readFileSync(backupMarkerPath(target));
  const now = new Date("2026-12-25T12:00:00.000Z");

  const bogus = join(root, "bogus.sqlite");
  writeFileSync(bogus, "not a database");
  const refused = runCli(RESTORE_CLI, [bogus, target]);
  assert.equal(refused.status, 1);
  assert.deepEqual(readFileSync(backupMarkerPath(target)), stale);

  const restoreRun = runCli(RESTORE_CLI, [file, target]);
  assert.equal(restoreRun.status, 0, restoreRun.stderr);
  assert.equal(existsSync(backupMarkerPath(target)), false);
  assert.equal(readBackupMarker(target, now), null);
  assert.equal(existsSync(backupMarkerPath(source)), true, "the source marker is left alone");
  const names = readdirSync(target);
  assert.equal(names.includes(BACKUP_MARKER_NAME), false);
  assert.ok(names.some((name) => name.startsWith("record-before-restore-")));

  const db = new DatabaseSync(join(target, "record.sqlite"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT text FROM records ORDER BY id").all() as { text: string }[];
    assert.deepEqual(rows.map((row) => String(row.text)), ["Use oak flooring."]);
  } finally {
    db.close();
  }
});
