import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, toFtsQuery, TABLES } from "../src/index.ts";

// A clock that moves one minute per call, so dates are distinct and known.
function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}
const open = () => new RecordStore({ path: ":memory:", now: clock() });

function seed(rec: RecordStore) {
  const project = rec.addProject("Garden Room", "personal");
  const chat = rec.addSource({
    kind: "conversation", title: "Chat with Robin, 14th December",
    locator: "thread/42#m7", content: "Robin: let's use cedar cladding, not larch.",
  });
  return { project, chat };
}

test("PASS MARK: a decision saved is found again, with its source", () => {
  const rec = open();
  const { project, chat } = seed(rec);
  const saved = rec.save({
    kind: "decision", text: "Use cedar cladding for the garden room, not larch.",
    origin: "said", sourceId: chat, projectId: project,
    passage: "let's use cedar cladding, not larch",
  });

  const hits = rec.search("cedar cladding");
  assert.equal(hits.length, 1);
  const found = hits[0].item;
  assert.equal(found.id, saved.id);
  assert.equal(found.kind, "decision");
  assert.equal(found.origin, "said");
  assert.equal(found.source.title, "Chat with Robin, 14th December");
  assert.equal(found.source.locator, "thread/42#m7");
  assert.equal(found.source.contentHash?.length, 64);
  assert.equal(found.passage, "let's use cedar cladding, not larch");
  assert.ok(found.importedAt && found.validFrom && found.source.importedAt);
  rec.close();
});

test("full-text search finds other word forms, in any order", () => {
  const rec = open();
  const { chat } = seed(rec);
  rec.save({ kind: "decision", text: "The licence is Apache 2.0.", origin: "said", sourceId: chat });
  assert.equal(rec.search("licences").length, 1);
  assert.equal(rec.search("apache licence")[0].match, "words");
  assert.equal(rec.search("cladding").length, 0);
  rec.close();
});

test("the exact words rank first, then full-text", () => {
  const rec = open();
  const { chat } = seed(rec);
  const loose = rec.save({ kind: "note", text: "Budget for the room: about the deck and the roof.", origin: "said", sourceId: chat });
  const exact = rec.save({ kind: "fact", text: "The roof budget is fixed.", origin: "said", sourceId: chat });
  const hits = rec.search("roof budget");
  assert.deepEqual(hits.map((h) => [h.item.id, h.match]), [[exact.id, "exact"], [loose.id, "words"]]);
  rec.close();
});

test("supersede keeps the old item, hides it from search, and keeps the history", () => {
  const rec = open();
  const { chat } = seed(rec);
  const v1 = rec.save({ kind: "commitment", text: "Send the cladding quote by Friday.", origin: "said", sourceId: chat });
  const v2 = rec.supersede(v1.id, { kind: "commitment", text: "Send the cladding quote by Monday.", origin: "said", sourceId: chat });

  const old = rec.get(v1.id)!;
  assert.equal(old.text, "Send the cladding quote by Friday.");
  assert.equal(old.supersededBy, v2.id);
  assert.equal(old.validUntil, v2.validFrom);

  assert.deepEqual(rec.search("cladding quote").map((h) => h.item.id), [v2.id]);
  assert.deepEqual(rec.search("cladding quote", { includeSuperseded: true }).map((h) => h.item.id).sort(), [v1.id, v2.id]);

  const v3 = rec.supersede(v2.id, { kind: "commitment", text: "Quote sent.", origin: "checked", sourceId: chat, passage: "sent" });
  assert.deepEqual(rec.history(v2.id).map((i) => i.id), [v1.id, v2.id, v3.id]);
  assert.throws(() => rec.supersede(v1.id, { kind: "note", text: "x", origin: "said", sourceId: chat }), /already superseded/);
  rec.close();
});

test("the database refuses deletes and edits, whoever asks", () => {
  const rec = open();
  const { chat } = seed(rec);
  const item = rec.save({ kind: "fact", text: "The shed is 3 metres wide.", origin: "said", sourceId: chat });
  assert.throws(() => rec.db.prepare("DELETE FROM records WHERE id = ?").run(item.id), /never deleted/);
  assert.throws(() => rec.db.prepare("UPDATE records SET text = 'changed' WHERE id = ?").run(item.id), /does not change/);
  assert.throws(() => rec.db.prepare("UPDATE records SET origin = 'checked', passage = 'x' WHERE id = ?").run(item.id), /does not change/);
  assert.throws(() => rec.db.prepare("DELETE FROM sources WHERE id = ?").run(chat), /never deleted/);
  assert.equal(rec.get(item.id)!.text, "The shed is 3 metres wide.");
  rec.markChecked(item.id);
  assert.ok(rec.get(item.id)!.lastChecked);
  rec.close();
});

test("every item needs a known origin and a real source; checked needs a passage", () => {
  const rec = open();
  const { chat } = seed(rec);
  assert.throws(() => rec.save({ kind: "fact", text: "x", origin: "guessed" as never, sourceId: chat }));
  assert.throws(() => rec.save({ kind: "fact", text: "x", origin: "said", sourceId: 999 }));
  assert.throws(() => rec.save({ kind: "fact", text: "x", origin: "checked", sourceId: chat }));
  assert.throws(() => rec.save({ kind: "wish" as never, text: "x", origin: "said", sourceId: chat }));
  assert.throws(() => rec.save({ kind: "fact", text: "", origin: "said", sourceId: chat }));
  assert.ok(rec.save({ kind: "fact", text: "x", origin: "checked", sourceId: chat, passage: "x" }));
  rec.close();
});

test("confidential items are left out unless asked for", () => {
  const rec = open();
  const { chat } = seed(rec);
  rec.save({ kind: "fact", text: "The gate code changes monthly.", origin: "said", sourceId: chat, confidential: true });
  assert.equal(rec.search("gate code").length, 0);
  assert.equal(rec.search("gate code", { includeConfidential: true }).length, 1);
  rec.close();
});

test("search is limited to one project when asked", () => {
  const rec = open();
  const { project, chat } = seed(rec);
  const other = rec.addProject("Website");
  rec.save({ kind: "note", text: "Pick a colour.", origin: "said", sourceId: chat, projectId: project });
  rec.save({ kind: "note", text: "Pick a colour scheme.", origin: "said", sourceId: chat, projectId: other });
  assert.equal(rec.search("colour", { projectId: other }).length, 1);
  rec.close();
});

test("search text is never treated as query syntax", () => {
  const rec = open();
  const { chat } = seed(rec);
  rec.save({ kind: "note", text: "Rates: 100% (net) of the NEAR total.", origin: "said", sourceId: chat });
  for (const q of ['"', "AND (", "NEAR(a b)", "*", "%", "_", "100%", "rates OR", "col:umn", "'; DROP TABLE records; --"]) {
    assert.doesNotThrow(() => rec.search(q), q);
  }
  assert.equal(rec.search("100% (net)")[0].match, "exact");
  assert.equal(toFtsQuery("a AND b", "AND"), '"a" AND "and" AND "b"');
  assert.equal(toFtsQuery("!!!", "AND"), null);
  rec.close();
});

test("a file-backed record survives closing and reopening", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-record-"));
  const path = join(dir, "record.sqlite");
  const a = new RecordStore({ path, now: clock() });
  const src = a.addSource({ kind: "file", title: "notes.md" });
  a.save({ kind: "decision", text: "Keep backups for 90 days.", origin: "said", sourceId: src });
  a.close();
  const b = new RecordStore({ path });
  assert.equal(b.schemaVersion(), 18);
  assert.equal(b.search("backups")[0].item.source.title, "notes.md");
  b.close();
  rmSync(dir, { recursive: true, force: true });
});

test("the record stays inside the table budget", () => {
  const rec = open();
  const tables = rec.db.prepare(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'records_fts_%' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).all().map((r) => (r as { name: string }).name);
  assert.deepEqual(tables, [...TABLES].sort());
  assert.ok(tables.length <= 16);
  rec.close();
});

test("Undo takes an item back within the window: kept, marked, left out of search", () => {
  const rec = open();
  const { chat } = seed(rec);
  const item = rec.save({ kind: "note", text: "Paint the fence green.", origin: "said", sourceId: chat });
  assert.equal(rec.retract(item.id, 300), true);
  assert.equal(rec.search("fence").length, 0);
  assert.ok(rec.get(item.id)!.retractedAt, "kept and marked");
  assert.throws(() => rec.db.prepare("UPDATE records SET retracted_at = NULL WHERE id = ?").run(item.id), /already taken back/);
  assert.throws(() => rec.db.prepare("DELETE FROM records WHERE id = ?").run(item.id), /never deleted/);
});

test("Undo is refused once the window has passed", () => {
  const rec = open(); // the test clock moves a minute per reading
  const { chat } = seed(rec);
  const item = rec.save({ kind: "note", text: "Order more mulch.", origin: "said", sourceId: chat });
  assert.equal(rec.retract(item.id, 30), false);
  assert.equal(rec.search("mulch").length, 1);
});

test("one character finds a note where one character is a word or a sign, and a letter of the alphabet does not flood", () => {
  const rec = open();
  const src = rec.addSource({ kind: "conversation", title: "Chat" });
  const ids = ["黒猫を飼っている", "The rent is €900", "Plan B is the barge"].map((text) => rec.save({ kind: "note", text, origin: "said", sourceId: src }).id);
  const found = (q: string) => rec.search(q).map((h) => h.item.id);
  assert.deepEqual(found("猫"), [ids[0]]);
  assert.deepEqual(found("€"), [ids[1]]);
  assert.deepEqual(found("b"), [ids[2]]);
  assert.deepEqual(found("t"), []);
  assert.deepEqual(found("%"), []);
  assert.deepEqual(found(" "), []);
  rec.close();
});

test("a word is found however its accents are written", () => {
  const rec = open();
  const src = rec.addSource({ kind: "conversation", title: "Chat" });
  const save = (text: string) => rec.save({ kind: "note", text, origin: "said", sourceId: src }).id;
  const [city, sent, word] = [save("istanbul is nice"), save("My résumé was sent"), save("यह हिन्दी में है")];
  const found = (q: string) => rec.search(q).map((h) => h.item.id);
  assert.deepEqual(found("İstanbul"), [city]);
  assert.deepEqual(found("résumé sent".normalize("NFD")), [sent]);
  assert.deepEqual(found("है हिन्दी"), [word]);
  rec.close();
});

test("the best match comes first, the newest among equals, and another project's notes do not use up the places", () => {
  const rec = open();
  const src = rec.addSource({ kind: "conversation", title: "Chat" });
  const [here, there] = [rec.addProject("Here"), rec.addProject("There")];
  const save = (text: string, projectId: number) => rec.save({ kind: "note", text, origin: "said", sourceId: src, projectId }).id;
  const close = save("The surgery roofs", here);
  const same = [save("Roofs and a surgery by the sea in a town that has a long name and more besides", here), save("Roofs and a surgery by the sea in a town that has a long name and more besides", here)];
  rec.db.exec("BEGIN");
  for (let i = 0; i < 5_001; i++) save(`Surgery ${i} with a roof`, there);
  rec.db.exec("COMMIT");
  assert.deepEqual(rec.search("roof surgery", { projectId: here }).map((h) => h.item.id), [close, same[1], same[0]]);
  rec.close();
});
