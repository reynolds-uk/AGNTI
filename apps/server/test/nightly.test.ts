import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readBackupMarker, writeBackupMarker } from "../src/record/backup-marker.ts";
import { lastNightly, NightlyBackup, NIGHTS_KEPT } from "../src/record/nightly.ts";
import { RecordStore } from "../src/record/record.ts";

function kit(at: Date) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-nightly-")), box = { now: at, busy: false };
  const store = new RecordStore({ path: join(dir, "record.sqlite") }), src = store.addSource({ kind: "conversation", title: "Said", content: "x" });
  const note = (text: string): void => { store.save({ kind: "note", text, origin: "said", sourceId: src, projectId: null, confidential: false }); };
  note("The kitchen is finished.");
  const nightly = new NightlyBackup({ dataDir: dir, now: () => box.now, busy: () => box.busy, begun: () => at.getTime() }), folder = join(dir, "backups");
  return { dir, box, store, note, nightly, folder, there: () => (existsSync(folder) ? readdirSync(folder).sort() : []), done: () => { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const at = (day: number, hour: number, minute = 0): Date => new Date(2027, 0, day, hour, minute);

test("every night one whole copy is made, and the last seven are kept", async () => {
  const k = kit(at(4, 15));
  assert.equal(await k.nightly.tick(), null, "not on the first afternoon");
  k.box.now = at(5, 3, 59);
  assert.equal(await k.nightly.tick(), null);
  k.box.now = at(5, 4);
  k.box.busy = true;
  assert.equal(await k.nightly.tick(), null, "an answer that is being written is not held up");
  k.box.busy = false;
  assert.equal(await k.nightly.tick(), "nightly-20270105-0400.sqlite");
  assert.equal(await k.nightly.tick(), null, "once a night");
  const copy = new DatabaseSync(join(k.folder, "nightly-20270105-0400.sqlite"), { readOnly: true });
  assert.equal((copy.prepare("SELECT text FROM records").get() as { text: string }).text, "The kitchen is finished.");
  copy.close();
  if (process.platform !== "win32") assert.deepEqual([statSync(k.folder).mode & 0o777, statSync(join(k.folder, k.there()[0]!)).mode & 0o777], [0o700, 0o600]);
  assert.equal(lastNightly(k.dir, k.box.now.getTime()), k.box.now.toISOString());
  assert.equal(readBackupMarker(k.dir, k.box.now), null, "it does not pass for a backup of the owner's own");
  // Something of the owner's in the same folder is never taken away, and neither is what their own command made there.
  for (const name of ["before-the-move.sqlite", "record-20260101-0230.sqlite"]) writeFileSync(join(k.folder, name), "x");
  writeFileSync(join(k.folder, "nightly-20310101-0400.sqlite"), "made while the clock was wrong");
  for (let day = 6; day < 16; day++) { k.box.now = at(day, 4); await k.nightly.tick(); }
  assert.equal(k.there().filter((n) => n.startsWith("nightly-")).length, NIGHTS_KEPT);
  assert.deepEqual([k.there()[0], k.there()[1], k.there().at(-2), k.there().at(-1)], ["before-the-move.sqlite", "nightly-20270109-0400.sqlite", "nightly-20270115-0400.sqlite", "record-20260101-0230.sqlite"]);
  k.done();
});

test("the owner's own backup every night does not stand in for it, and nothing of it hides when that one stops", async () => {
  const k = kit(at(4, 9)), own = at(4, 2, 30).toISOString();
  writeBackupMarker(k.dir, { time: own, file: "record-20270104-0230.sqlite", bytes: 1 });
  for (let day = 5; day < 9; day++) { k.box.now = at(day, 4); assert.notEqual(await k.nightly.tick(), null); }
  assert.equal(readBackupMarker(k.dir, k.box.now)?.time, own);
  k.done();
});

test("AGNTI that is started every morning and stopped every evening makes it too", async () => {
  const k = kit(at(4, 9));
  const made: (string | null)[] = [];
  for (let day = 4; day < 8; day++) for (const hour of [9, 13, 18]) { k.box.now = at(day, hour); made.push(await new NightlyBackup({ dataDir: k.dir, now: () => k.box.now, busy: () => false, begun: () => at(4, 9).getTime() }).tick()); }
  assert.deepEqual(made.filter((m) => m !== null), ["nightly-20270105-0900.sqlite", "nightly-20270107-0900.sqlite"]);
  k.done();
});

test("a clock that jumps back for one night costs no good copy", async () => {
  const k = kit(at(4, 9));
  for (let day = 5; day < 12; day++) { k.box.now = at(day, 4); await k.nightly.tick(); }
  k.box.now = new Date(2020, 0, 1, 4);
  assert.equal(await k.nightly.tick(), "nightly-20200101-0400.sqlite");
  assert.equal(k.there().length, 8);
  k.box.now = at(12, 4);
  await k.nightly.tick();
  assert.deepEqual([k.there().length, k.there()[0]], [7, "nightly-20270106-0400.sqlite"]);
  k.done();
});

test("a computer that sleeps at night makes it by day", async () => {
  const k = kit(at(4, 9));
  k.box.now = at(5, 8); assert.equal(await k.nightly.tick(), null);
  k.box.now = at(5, 9); assert.equal(await k.nightly.tick(), "nightly-20270105-0900.sqlite");
  k.box.now = at(6, 9); assert.equal(await k.nightly.tick(), null);
  k.box.now = at(6, 21); assert.equal(await k.nightly.tick(), "nightly-20270106-2100.sqlite");
  k.done();
});

test("one that can't be made is tried again an hour later, and takes no older one away", { skip: process.getuid?.() === 0 }, async () => {
  const k = kit(at(4, 9));
  mkdirSync(k.folder); writeFileSync(join(k.folder, "nightly-20270101-0400.sqlite"), "old"); chmodSync(k.folder, 0o500);
  k.box.now = at(6, 4);
  await assert.rejects(k.nightly.tick());
  assert.equal(await k.nightly.tick(), null, "not again at once");
  chmodSync(k.folder, 0o700);
  k.box.now = at(6, 5);
  assert.equal(await k.nightly.tick(), "nightly-20270106-0500.sqlite");
  assert.equal(k.there().length, 2);
  k.done();
});
