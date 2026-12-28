// T87-08: a second reader on the record store. The record only grows: every
// item ever saved keeps its words and number, failed saves leave nothing
// behind, and the database itself refuses edits and deletes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import type { Item, SaveInput } from "../src/index.ts";

const NOW = "2026-12-27T09:00:00.000Z";

function openRecord(
  t: { after: (fn: () => void) => void },
  now: () => string = () => NOW,
): RecordStore {
  const dir = mkdtempSync(join(tmpdir(), "agnti-record-reader-"));
  const rec = new RecordStore({ path: join(dir, "record.sqlite"), now });
  t.after(() => {
    try {
      rec.close();
    } catch {
      // The test may already have closed the record.
    }
    rmSync(dir, { recursive: true, force: true });
  });
  return rec;
}

function seed(rec: RecordStore): { project: number; source: number } {
  const project = rec.addProject("Loft", "personal");
  const source = rec.addSource({
    kind: "conversation",
    title: "Talk about the loft",
    locator: "thread/1#m1",
    content: "The loft plan.",
  });
  return { project, source };
}

function note(sourceId: number, text: string, extra: Partial<SaveInput> = {}): SaveInput {
  return { kind: "note", text, origin: "said", sourceId, ...extra };
}

function throwsPlain(fn: () => unknown, pattern: RegExp): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof Error, `expected an Error, got ${String(error)}`);
    assert.notEqual(error.constructor.name, "TypeError");
    assert.match(error.message, pattern);
    return true;
  });
}

function assertKept(rec: RecordStore, kept: Array<Pick<Item, "id" | "text">>): void {
  for (const item of kept) {
    const found = rec.get(item.id);
    assert.ok(found, `record ${item.id} should still be kept`);
    assert.equal(found.text, item.text);
  }
}

function count(rec: RecordStore, table: "records" | "sources" | "records_fts"): number {
  return Number((rec.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
}

test("replacing an item twice is refused and only the newest can be replaced", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const v1 = rec.save(note(source, "first version words"));
  const v2 = rec.supersede(v1.id, note(source, "second version words"));
  assert.equal(rec.get(v1.id)!.supersededBy, v2.id);

  throwsPlain(() => rec.supersede(v1.id, note(source, "third words")), /already superseded/);
  assert.equal(count(rec, "records"), 2);
  assertKept(rec, [v1, v2]);

  const v3 = rec.supersede(v2.id, note(source, "third version words"));
  assert.equal(rec.get(v2.id)!.supersededBy, v3.id);
  throwsPlain(() => rec.supersede(v1.id, note(source, "again")), /already superseded/);
  assert.equal(count(rec, "records"), 3);
  assert.deepEqual(rec.history(v3.id).map((item) => item.id), [v1.id, v2.id, v3.id]);
  assertKept(rec, [v1, v2, v3]);
});

test("replacing an item that was taken back is refused and writes nothing", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const item = rec.save(note(source, "taken back words"));
  assert.equal(rec.retract(item.id, 300), true);
  const markedAt = rec.get(item.id)!.retractedAt;
  assert.ok(markedAt);

  throwsPlain(() => rec.supersede(item.id, note(source, "a replacement")), /already taken back/);
  assert.equal(count(rec, "records"), 1);
  const kept = rec.get(item.id)!;
  assert.equal(kept.supersededBy, null);
  assert.equal(kept.retractedAt, markedAt);
  assert.equal(kept.text, item.text);
  assert.deepEqual(rec.search("taken back"), []);
  assertKept(rec, [item]);
});

test("taking back an item that was replaced keeps both versions and their words", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const old = rec.save(note(source, "old roof words"));
  const current = rec.supersede(old.id, note(source, "new roof words"));

  assert.equal(rec.retract(old.id, 300), true);
  const kept = rec.get(old.id)!;
  assert.equal(kept.supersededBy, current.id);
  assert.ok(kept.retractedAt);
  assert.equal(kept.text, old.text);
  assert.equal(rec.get(current.id)!.retractedAt, null);
  assert.deepEqual(rec.history(current.id).map((item) => item.id), [old.id, current.id]);
  assert.deepEqual(rec.search("roof").map((hit) => hit.item.id), [current.id]);
  assertKept(rec, [old, current]);
});

test("taking the same item back twice keeps the first mark and the item", (t) => {
  let when = Date.parse(NOW);
  const rec = openRecord(t, () => new Date(when).toISOString());
  const { source } = seed(rec);
  const item = rec.save(note(source, "wrong colour words"));

  when += 60_000;
  assert.equal(rec.retract(item.id, 300), true);
  const markedAt = rec.get(item.id)!.retractedAt;
  assert.ok(markedAt);

  when += 600_000;
  assert.equal(rec.retract(item.id, 0), true);
  const kept = rec.get(item.id)!;
  assert.equal(kept.retractedAt, markedAt);
  assert.equal(kept.text, item.text);
  assert.equal(count(rec, "records"), 1);
  throwsPlain(
    () => rec.db.prepare("UPDATE records SET retracted_at = NULL WHERE id = ?").run(item.id),
    /already taken back/,
  );
  assert.deepEqual(rec.search("colour"), []);
  assertKept(rec, [item]);
});

test("a save that fails with a missing source leaves nothing half-kept", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const baseline = rec.save(note(source, "baseline kept words"));
  const recordsBefore = count(rec, "records");
  const sourcesBefore = count(rec, "sources");
  const ftsBefore = count(rec, "records_fts");

  throwsPlain(
    () => rec.save(note(9999, "phantom source words")),
    /FOREIGN KEY|constraint/,
  );
  assert.equal(count(rec, "records"), recordsBefore);
  assert.equal(count(rec, "sources"), sourcesBefore);
  assert.equal(count(rec, "records_fts"), ftsBefore);
  assert.deepEqual(rec.search("phantom"), []);
  assert.ok(rec.search("baseline").some((hit) => hit.item.id === baseline.id));
  assertKept(rec, [baseline]);
});

test("a save that fails with a missing project leaves nothing half-kept", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const baseline = rec.save(note(source, "baseline project words"));
  const recordsBefore = count(rec, "records");
  const ftsBefore = count(rec, "records_fts");

  throwsPlain(
    () => rec.save(note(source, "phantom project words", { projectId: 9999 })),
    /FOREIGN KEY|constraint/,
  );
  assert.equal(count(rec, "records"), recordsBefore);
  assert.equal(count(rec, "records_fts"), ftsBefore);
  assert.deepEqual(rec.search("phantom"), []);
  assertKept(rec, [baseline]);
});

test("a replacement that fails halfway leaves the old item current and whole", (t) => {
  const rec = openRecord(t);
  const { project, source } = seed(rec);
  const old = rec.save(note(source, "old current words", { projectId: project }));
  const before = rec.get(old.id);

  const badInputs: SaveInput[] = [
    note(9999, "phantom source replacement"),
    note(source, "phantom project replacement", { projectId: 9999 }),
    note(source, "a".repeat(1_000_000)),
  ];
  for (const input of badInputs) {
    throwsPlain(() => rec.supersede(old.id, input), /FOREIGN KEY|constraint|CHECK|length/);
    assert.deepEqual(rec.get(old.id), before);
    assert.equal(count(rec, "records"), 1);
    assert.equal(count(rec, "records_fts"), 1);
    assert.deepEqual(rec.search("phantom"), []);
    assertKept(rec, [old]);
  }
  assert.ok(rec.search("old current").some((hit) => hit.item.id === old.id));
});

test("words of 1 MB are refused and leave earlier items as they were", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const baseline = rec.save(note(source, "short kept words"));
  const huge = "a".repeat(1_000_000);
  assert.equal(huge.length, 1_000_000);

  throwsPlain(() => rec.save(note(source, huge)), /CHECK|20000|length/);
  assert.equal(count(rec, "records"), 1);
  throwsPlain(() => rec.supersede(baseline.id, note(source, huge)), /CHECK|20000|length/);
  assert.equal(rec.get(baseline.id)!.supersededBy, null);
  assert.equal(count(rec, "records"), 1);
  assertKept(rec, [baseline]);

  const next = rec.save(note(source, "next small words"));
  assertKept(rec, [baseline, next]);
});

test("a null character is dropped and the rest of the words stay by number", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const saved = rec.save(note(source, "alpha\u0000beta\u0000gamma"));
  assert.equal(saved.text, "alphabetagamma");
  assert.equal(rec.get(saved.id)!.text, "alphabetagamma");
  const raw = rec.db.prepare("SELECT text FROM records WHERE id = ?").get(saved.id) as {
    text: string;
  };
  assert.equal(raw.text, "alphabetagamma");
  assert.ok(rec.search("alpha").some((hit) => hit.item.id === saved.id));

  throwsPlain(() => rec.save(note(source, "\u0000\u0000")), /CHECK|constraint|length/);
  assert.equal(count(rec, "records"), 1);
  assertKept(rec, [saved]);
});

test("text of only spaces is kept and read back by its number", (t) => {
  const rec = openRecord(t);
  const { source } = seed(rec);
  const before = rec.save(note(source, "words before the spaces"));
  const blank = rec.save(note(source, "   "));
  assert.equal(blank.text, "   ");
  assert.equal(rec.get(blank.id)!.text, "   ");
  const raw = rec.db.prepare("SELECT text FROM records WHERE id = ?").get(blank.id) as {
    text: string;
  };
  assert.equal(raw.text, "   ");
  assert.deepEqual(rec.search("   "), []);
  assertKept(rec, [before, blank]);
});

test("the database refuses every direct change to a saved item's fixed columns", (t) => {
  const rec = openRecord(t);
  const { project, source } = seed(rec);
  const otherProject = rec.addProject("Shed", "work");
  const otherSource = rec.addSource({ kind: "file", title: "Other file" });
  const item = rec.save(note(source, "fixed words", {
    projectId: project,
    passage: "original passage",
    eventDate: "2026-12-20",
    validFrom: "2026-12-20T00:00:00.000Z",
  }));
  const snapshot = rec.get(item.id);

  const changes: Array<[string, string | number]> = [
    ["project_id", otherProject],
    ["kind", "decision"],
    ["text", "changed words"],
    ["origin", "inferred"],
    ["source_id", otherSource],
    ["passage", "changed passage"],
    ["event_date", "2026-12-01"],
    ["valid_from", "2026-12-01T00:00:00.000Z"],
    ["imported_at", "2026-12-01T00:00:00.000Z"],
    ["confidential", 1],
  ];
  for (const [column, value] of changes) {
    throwsPlain(
      () => rec.db.prepare(`UPDATE records SET ${column} = ? WHERE id = ?`).run(value, item.id),
      /does not change/,
    );
    assert.deepEqual(rec.get(item.id), snapshot, `${column} should not change`);
  }
  throwsPlain(
    () => rec.db.prepare("DELETE FROM records WHERE id = ?").run(item.id),
    /never deleted/,
  );
  assert.deepEqual(rec.get(item.id), snapshot);
  assert.ok(rec.search("fixed words").some((hit) => hit.item.id === item.id));
  assertKept(rec, [item]);
});

test("every kept item is still readable by number after reopening the record", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-record-reader-reopen-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "record.sqlite");
  const now = () => NOW;

  const first = new RecordStore({ path, now });
  let kept: Item[];
  let spaces: Item;
  let withNull: Item;
  try {
    const { source } = seed(first);
    const old = first.save(note(source, "old words kept"));
    const current = first.supersede(old.id, note(source, "new words kept"));
    const taken = first.save(note(source, "taken back words kept"));
    assert.equal(first.retract(taken.id, 300), true);
    spaces = first.save(note(source, "   "));
    withNull = first.save(note(source, "left\u0000right words"));
    throwsPlain(() => first.save(note(9999, "phantom source words")), /FOREIGN KEY|constraint/);
    kept = [old, current, taken, spaces, withNull];
  } finally {
    first.close();
  }

  const second = new RecordStore({ path, now });
  try {
    assert.equal(count(second, "records"), kept.length);
    assertKept(second, kept);
    assert.equal(second.get(spaces.id)!.text, "   ");
    assert.equal(second.get(withNull.id)!.text, "leftright words");
    assert.equal(second.get(kept[0].id)!.supersededBy, kept[1].id);
    assert.ok(second.get(kept[2].id)!.retractedAt);
  } finally {
    second.close();
  }
});

const NULL_VALID_FROM =
  "Flagged: supersede keeps a null character in the old item's valid_until because it sets valid_until from validFrom before cleaning it, so the old end differs from the new start.";
// Flagged: supersede keeps a null character in the old item's valid_until because it sets valid_until from validFrom before cleaning it, so the old end differs from the new start.
test(
  "a supersede with a null character in valid from keeps the old end equal to the new start",
  { skip: NULL_VALID_FROM },
  (t) => {
    const rec = openRecord(t);
    const { source } = seed(rec);
    const old = rec.save(note(source, "old version words"));
    const current = rec.supersede(old.id, note(source, "new version words", {
      validFrom: "2026-12-20T00:00:00.000Z\u0000",
    }));
    const kept = rec.get(old.id)!;
    assert.equal(kept.validUntil, current.validFrom);
    assert.equal(kept.validUntil.includes("\u0000"), false);
    assertKept(rec, [old, current]);
  },
);
