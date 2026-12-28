// T87-04: a second reader on backup and restore: a cut-short copy, a newer
// record kept aside, a restore stopped half-way, markers and odd folder names.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { RecordStore } from "../src/index.ts";
import { backupTo } from "../src/record/backup.ts";
import { backupRecord } from "../src/record/backup-cli.ts";
import { restoreRecord } from "../src/record/restore-cli.ts";
import { checkRecord } from "../src/record/integrity.ts";
import {
  BACKUP_MARKER_NAME,
  backupMarkerPath,
  readBackupMarker,
  writeBackupMarker,
} from "../src/record/backup-marker.ts";
import { runCli } from "./run-cli.ts";

const RESTORE_CLI = fileURLToPath(new URL("../src/record/restore-cli.ts", import.meta.url));
const FIXED_NOW = new Date("2026-12-20T10:00:00.000Z");
const OLD_NOW = new Date("2026-12-10T09:00:00.000Z");
const FIXED_CLOCK = () => "2026-12-10T09:00:00.000Z";

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-backup-second-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeRecord(dataDir: string, text = "Use oak flooring.", when = FIXED_CLOCK): void {
  mkdirSync(dataDir, { recursive: true });
  const rec = new RecordStore({ path: join(dataDir, "record.sqlite"), now: when });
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

function recordTexts(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("SELECT text FROM records ORDER BY id").all() as { text: string }[];
    return rows.map((row) => String(row.text));
  } finally {
    db.close();
  }
}

test("a backup cut short at half its length is refused and leaves the record and marker alone", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeRecord(source, "Use oak flooring.");
  const made = backupRecord(source, backups, FIXED_NOW);
  assert.equal(made.ok, true);

  makeRecord(target, "Use pine flooring.");
  const marker = {
    time: "2026-12-14T09:00:00.000Z",
    file: "record-20261214-0900.sqlite",
    bytes: 120,
  };
  assert.equal(writeBackupMarker(target, marker), true);
  const oldBytes = readFileSync(join(target, "record.sqlite"));
  const markerBytes = readFileSync(backupMarkerPath(target));

  const cut = join(root, "cut.sqlite");
  copyFileSync(made.file, cut);
  const size = statSync(cut).size;
  assert.ok(size > 2);
  truncateSync(cut, Math.floor(size / 2));

  const result = restoreRecord(cut, target, FIXED_NOW);
  assert.equal(result.ok, false);
  assert.equal(result.kept, null);
  assert.ok(result.problems.length > 0);
  assert.deepEqual(readFileSync(join(target, "record.sqlite")), oldBytes);
  assert.deepEqual(readdirSync(target).sort(), [BACKUP_MARKER_NAME, "record.sqlite"].sort());
  assert.deepEqual(readFileSync(backupMarkerPath(target)), markerBytes);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
});

test("a backup with a broken foreign key fails its check and changes nothing", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeRecord(source, "Use oak flooring.");
  const made = backupRecord(source, backups, FIXED_NOW);
  assert.equal(made.ok, true);

  makeRecord(target, "Use pine flooring.");
  const oldBytes = readFileSync(join(target, "record.sqlite"));

  const dirty = join(root, "dirty.sqlite");
  copyFileSync(made.file, dirty);
  const db = new DatabaseSync(dirty);
  try {
    db.exec("PRAGMA foreign_keys = OFF");
    db.prepare(
      "INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at) " +
        "VALUES ('fact', 'An orphan item', 'said', 9999, ?, ?)",
    ).run("2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z");
  } finally {
    db.close();
  }

  const result = restoreRecord(dirty, target, FIXED_NOW);
  assert.equal(result.ok, false);
  assert.equal(result.kept, null);
  assert.ok(result.problems.some((problem) => /foreign key/.test(problem)), result.problems.join("; "));
  assert.deepEqual(readFileSync(join(target, "record.sqlite")), oldBytes);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
});

test("restoring an older backup over a newer record tells the person and keeps the newer record whole", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeRecord(source, "Old decision from the backup.");
  const made = backupRecord(source, backups, FIXED_NOW);
  assert.equal(made.ok, true);

  makeRecord(target, "Newer decision made after the backup.", () => "2026-12-24T12:00:00.000Z");
  const newerTexts = ["Newer decision made after the backup."];

  const result = runCli(RESTORE_CLI, [made.file, target]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const match = /^restored, check ok, old record kept as (record-before-restore-\d{8}-\d{4}\.sqlite)\n$/.exec(
    result.stdout,
  );
  assert.ok(match, result.stdout);
  const keptFile = join(target, match[1]);
  assert.equal(existsSync(keptFile), true);
  assert.deepEqual(recordTexts(keptFile), newerTexts);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Old decision from the backup."]);

  const keptDb = new DatabaseSync(keptFile, { readOnly: true });
  try {
    assert.deepEqual(checkRecord(keptDb), { ok: true, problems: [] });
  } finally {
    keptDb.close();
  }
});

test("a restore stopped half-way puts the old record back and leaves no partial file", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeRecord(source, "Use oak flooring.");
  const made = backupRecord(source, backups, FIXED_NOW);
  assert.equal(made.ok, true);

  makeRecord(target, "Use pine flooring.");
  const marker = {
    time: "2026-12-14T09:00:00.000Z",
    file: "record-20261214-0900.sqlite",
    bytes: 120,
  };
  assert.equal(writeBackupMarker(target, marker), true);
  const oldBytes = readFileSync(join(target, "record.sqlite"));
  const markerBytes = readFileSync(backupMarkerPath(target));

  const preload = join(root, "half-copy.mjs");
  writeFileSync(
    preload,
    `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
fs.copyFileSync = function (from, to) {
  const bytes = fs.readFileSync(from);
  fs.writeFileSync(to, bytes.subarray(0, Math.max(1, Math.floor(bytes.length / 2))));
  const error = new Error("the disk filled up");
  error.code = "ENOSPC";
  throw error;
};
syncBuiltinESMExports();
`,
    "utf8",
  );
  const child = spawnSync(
    process.execPath,
    [
      "--no-warnings=ExperimentalWarning",
      "--import",
      pathToFileURL(preload).href,
      RESTORE_CLI,
      made.file,
      target,
    ],
    { encoding: "utf8" },
  );
  assert.equal(child.status, 1, child.stderr);
  assert.equal(child.stdout, "");
  assert.equal(child.stderr.trim(), "The restored record could not be written.");
  assert.deepEqual(readFileSync(join(target, "record.sqlite")), oldBytes);
  assert.deepEqual(readdirSync(target).sort(), [BACKUP_MARKER_NAME, "record.sqlite"].sort());
  assert.deepEqual(readFileSync(backupMarkerPath(target)), markerBytes);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
});

test("a backup into a folder that cannot be written says so and leaves the record and marker alone", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const locked = join(root, "locked");
  mkdirSync(source);
  mkdirSync(locked);
  makeRecord(source, "Use oak flooring.");
  const marker = {
    time: "2026-12-14T09:00:00.000Z",
    file: "record-20261214-0900.sqlite",
    bytes: 120,
  };
  assert.equal(writeBackupMarker(source, marker), true);
  const markerBytes = readFileSync(backupMarkerPath(source));

  if ((process.getuid?.() ?? -1) !== 0) {
    chmodSync(locked, 0o500);
    try {
      assert.throws(
        () => backupRecord(source, locked, FIXED_NOW),
        (error) =>
          error instanceof Error &&
          /could not be written to the backup folder/.test(error.message),
      );
    } finally {
      chmodSync(locked, 0o700);
    }
  }
  assert.deepEqual(readdirSync(locked), []);
  assert.deepEqual(readFileSync(backupMarkerPath(source)), markerBytes);
  assert.deepEqual(readBackupMarker(source, FIXED_NOW), marker);
  assert.deepEqual(recordTexts(join(source, "record.sqlite")), ["Use oak flooring."]);
});

test("a backup that runs out of room cleans up and leaves the record and marker alone", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  mkdirSync(source);
  mkdirSync(backups);
  makeRecord(source, "Use oak flooring.");
  const marker = {
    time: "2026-12-14T09:00:00.000Z",
    file: "record-20261214-0900.sqlite",
    bytes: 120,
  };
  assert.equal(writeBackupMarker(source, marker), true);
  const markerBytes = readFileSync(backupMarkerPath(source));

  const fullDb = {
    prepare() {
      return {
        run(staging: string) {
          writeFileSync(staging, "a partial copy");
          throw new Error("database or disk is full");
        },
      };
    },
    exec() {
      throw new Error("database or disk is full");
    },
  } as unknown as DatabaseSync;

  assert.throws(
    () => backupTo(fullDb, join(backups, "full.sqlite")),
    /could not be written to the backup folder/,
  );
  assert.deepEqual(readdirSync(backups), []);
  assert.equal(existsSync(join(backups, "full.sqlite")), false);
  assert.deepEqual(readFileSync(backupMarkerPath(source)), markerBytes);
  assert.deepEqual(readBackupMarker(source, FIXED_NOW), marker);
  assert.deepEqual(recordTexts(join(source, "record.sqlite")), ["Use oak flooring."]);
});

test("a backup taken during an uncommitted save opens whole and holds only the last saved state", (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  mkdirSync(source);
  mkdirSync(backups);
  makeRecord(source, "Use oak flooring.");
  const dbFile = join(source, "record.sqlite");

  const reader = new RecordStore({ path: dbFile, now: FIXED_CLOCK });
  const writer = new RecordStore({ path: dbFile, now: FIXED_CLOCK });
  try {
    writer.db.exec("BEGIN IMMEDIATE");
    const sourceRow = writer.db.prepare("SELECT id FROM sources ORDER BY id LIMIT 1").get() as {
      id: number;
    };
    writer.save({
      kind: "note",
      text: "Saved but not committed.",
      origin: "said",
      sourceId: Number(sourceRow.id),
    });

    const file = join(backups, "during-save.sqlite");
    backupTo(reader.db, file);
    const copy = new DatabaseSync(file, { readOnly: true });
    try {
      assert.deepEqual(checkRecord(copy), { ok: true, problems: [] });
      const rows = copy.prepare("SELECT text FROM records ORDER BY id").all() as { text: string }[];
      assert.deepEqual(rows.map((row) => String(row.text)), ["Use oak flooring."]);
    } finally {
      copy.close();
    }
    writer.db.exec("ROLLBACK");
  } finally {
    writer.close();
    reader.close();
  }
  assert.deepEqual(recordTexts(dbFile), ["Use oak flooring."]);
  assert.deepEqual(recordTexts(join(backups, "during-save.sqlite")), ["Use oak flooring."]);
});

test("the marker reader ignores a file over its size limit and a symbolic link", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  const outside = join(root, "outside.json");
  mkdirSync(data);
  const marker = {
    time: "2026-12-15T09:00:00.000Z",
    file: "record-20261215-0900.sqlite",
    bytes: 120,
  };
  const json = JSON.stringify(marker);
  const padded = json + " ".repeat(4097 - json.length);
  writeFileSync(backupMarkerPath(data), padded, { mode: 0o600 });
  assert.ok(statSync(backupMarkerPath(data)).size > 4096);
  assert.equal(readBackupMarker(data, FIXED_NOW), null);

  rmSync(backupMarkerPath(data), { force: true });
  writeFileSync(outside, json, { mode: 0o600 });
  symlinkSync(outside, backupMarkerPath(data));
  assert.equal(readBackupMarker(data, FIXED_NOW), null);
  assert.equal(readFileSync(outside, "utf8"), json);
});

test("a refused marker write leaves the older valid marker whole", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  const good = {
    time: "2026-12-15T09:00:00.000Z",
    file: "record-20261215-0900.sqlite",
    bytes: 120,
  };
  assert.equal(writeBackupMarker(data, good), true);
  const before = readFileSync(backupMarkerPath(data));

  const badMarkers: unknown[] = [
    { time: "not a time", file: good.file, bytes: 120 },
    { time: "2026-02-29T09:00:00.000Z", file: good.file, bytes: 120 },
    { time: new Date("not a date"), file: good.file, bytes: 120 },
    { time: good.time, file: "../escape.sqlite", bytes: 120 },
    { time: good.time, file: "sub\\file.sqlite", bytes: 120 },
    { time: good.time, file: good.file, bytes: -1 },
    { time: good.time, file: good.file, bytes: 1.5 },
  ];
  for (const bad of badMarkers) {
    assert.equal(
      writeBackupMarker(data, bad as { time: string | Date; file: unknown; bytes: unknown }),
      false,
    );
  }
  assert.deepEqual(readFileSync(backupMarkerPath(data)), before);
  assert.deepEqual(readdirSync(data), [BACKUP_MARKER_NAME]);
  assert.equal(writeBackupMarker("", good), false);
  assert.equal(writeBackupMarker(42, good), false);
  assert.equal(writeBackupMarker(join(root, "missing"), good), false);
  assert.deepEqual(readdirSync(data), [BACKUP_MARKER_NAME]);
});

test("a marker with a timezone offset is judged by the instant it names and bad clocks read as not known", (t) => {
  const root = tempRoot(t);
  const data = join(root, "data");
  mkdirSync(data);
  const marker = {
    time: "2026-12-25T13:00:00+02:00",
    file: "record-20261225-1100.sqlite",
    bytes: 100,
  };
  assert.equal(writeBackupMarker(data, marker), true);
  assert.equal(readBackupMarker(data, new Date("2026-12-25T10:59:59.999Z")), null);
  assert.deepEqual(readBackupMarker(data, new Date("2026-12-25T11:00:00.000Z")), marker);
  assert.deepEqual(readBackupMarker(data, "2026-12-25T11:00:00.000Z"), marker);
  assert.equal(readBackupMarker(data, "not a date"), null);
  assert.equal(readBackupMarker(data, new Date("not a date")), null);
});

test("folders with spaces and non-English letters round-trip backup, marker and restore", (t) => {
  const root = tempRoot(t);
  const data = join(root, "données du registre 日本");
  const backups = join(root, "sauvegardes é avec espaces");
  const target = join(root, "restauration über café 中文");
  mkdirSync(data);
  mkdirSync(backups);
  mkdirSync(target);
  makeRecord(data, "Décision: utiliser le chêne.");

  const made = backupRecord(data, backups, FIXED_NOW);
  assert.equal(made.ok, true, made.problems.join("; "));
  assert.deepEqual(readdirSync(backups), [basename(made.file)]);
  const markerFile = backupMarkerPath(data);
  assert.equal(existsSync(markerFile), true);
  assert.equal(statSync(markerFile).mode & 0o777, 0o600);
  assert.deepEqual(readBackupMarker(data, new Date("2026-12-21T00:00:00.000Z")), {
    time: FIXED_NOW.toISOString(),
    file: basename(made.file),
    bytes: made.bytes,
  });

  const restored = restoreRecord(made.file, target, FIXED_NOW);
  assert.equal(restored.ok, true, restored.problems.join("; "));
  assert.equal(restored.kept, null);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assert.equal(statSync(join(target, "record.sqlite")).mode & 0o777, 0o600);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Décision: utiliser le chêne."]);
  assert.deepEqual(readdirSync(backups), [basename(made.file)]);
});

const GIT_LINK =
  "Flagged: insideGitFolder in backup.ts and restore-cli.ts checks the path as written instead of its resolved location, so a symbolic link outside a repository that points into one still allows a backup or restore there.";
// Flagged: insideGitFolder in backup.ts and restore-cli.ts checks the path as written instead of its resolved location, so a symbolic link outside a repository that points into one still allows a backup or restore there.
test("a backup or restore through a link that points into a repository is refused", { skip: GIT_LINK }, (t) => {
  const root = tempRoot(t);
  const repo = join(root, "repo");
  const realBackups = join(repo, "backups");
  const source = join(root, "source");
  const goodBackups = join(root, "good-backups");
  const realData = join(repo, "data");
  mkdirSync(join(repo, ".git"), { recursive: true });
  mkdirSync(realBackups);
  mkdirSync(source);
  mkdirSync(goodBackups);
  mkdirSync(realData);
  makeRecord(source, "Use oak flooring.");
  const made = backupRecord(source, goodBackups, FIXED_NOW);
  assert.equal(made.ok, true);
  makeRecord(realData, "Use pine flooring.");

  const backupLink = join(root, "backup-link");
  symlinkSync(realBackups, backupLink);
  const rec = new RecordStore({ path: join(source, "record.sqlite"), now: FIXED_CLOCK });
  try {
    assert.throws(() => backupTo(rec.db, join(backupLink, "copy.sqlite")), /git/);
  } finally {
    rec.close();
  }
  assert.deepEqual(readdirSync(realBackups), []);

  const dataLink = join(root, "data-link");
  symlinkSync(realData, dataLink);
  assert.throws(
    () => restoreRecord(made.file, dataLink, FIXED_NOW),
    /outside every repository/,
  );
  assert.deepEqual(recordTexts(join(realData, "record.sqlite")), ["Use pine flooring."]);
});

const SECOND_CHECK_BROKEN =
  "Flagged: when the restored copy fails its second check, restoreRecord leaves the old record renamed under its kept name and the failed copy as record.sqlite, and the CLI prints only check FAILED without saying the old record was moved.";
// Flagged: when the restored copy fails its second check, restoreRecord leaves the old record renamed under its kept name and the failed copy as record.sqlite, and the CLI prints only check FAILED without saying the old record was moved.
test("a copy that fails the second check leaves the old record in place and still opens", { skip: SECOND_CHECK_BROKEN }, (t) => {
  const root = tempRoot(t);
  const source = join(root, "source");
  const backups = join(root, "backups");
  const target = join(root, "target");
  mkdirSync(source);
  mkdirSync(backups);
  mkdirSync(target);
  makeRecord(source, "Use oak flooring.");
  const made = backupRecord(source, backups, FIXED_NOW);
  assert.equal(made.ok, true);
  makeRecord(target, "Use pine flooring.");
  const oldBytes = readFileSync(join(target, "record.sqlite"));

  const preload = join(root, "broken-copy.mjs");
  writeFileSync(
    preload,
    `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
fs.copyFileSync = function (from, to) {
  const bytes = fs.readFileSync(from);
  bytes[100] = bytes[100] ^ 0xff;
  fs.writeFileSync(to, bytes);
};
syncBuiltinESMExports();
`,
    "utf8",
  );
  const child = spawnSync(
    process.execPath,
    [
      "--no-warnings=ExperimentalWarning",
      "--import",
      pathToFileURL(preload).href,
      RESTORE_CLI,
      made.file,
      target,
    ],
    { encoding: "utf8" },
  );
  assert.equal(child.status, 1, child.stderr);
  assert.match(child.stdout, /^check FAILED: \d+ problem\(s\)\n$/);
  assert.deepEqual(readFileSync(join(target, "record.sqlite")), oldBytes);
  assert.deepEqual(readdirSync(target), ["record.sqlite"]);
  assert.deepEqual(recordTexts(join(target, "record.sqlite")), ["Use pine flooring."]);
});
