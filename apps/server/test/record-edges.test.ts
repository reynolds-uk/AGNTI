import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RecordStore, toFtsQuery } from "../src/record/record.ts";
import { MIGRATIONS } from "../src/record/schema.ts";
import type { SaveInput } from "../src/record/record.ts";

// A fixed clock keeps ordering and the Undo window predictable.
const NOW = "2026-12-16T12:00:00.000Z";
function open(now: () => string = () => NOW): RecordStore {
  return new RecordStore({ path: ":memory:", now });
}
function seed(rec: RecordStore) {
  const project = rec.addProject("Garden Room", "personal");
  const source = rec.addSource({
    kind: "conversation", title: "Chat", locator: "thread/7", content: "plain words",
  });
  return { project, source };
}
function base(sourceId: number): SaveInput {
  return { kind: "note", text: "a plain note", origin: "said", sourceId };
}
/** Asserts the call fails with a plain Error, never a type or binding crash. */
function plainError(fn: () => unknown, pattern: RegExp): void {
  assert.throws(fn, (e: unknown) => {
    assert.ok(e instanceof Error, `expected an Error, got ${String(e)}`);
    assert.notEqual(e.constructor.name, "TypeError");
    assert.match(e.message, pattern);
    return true;
  });
}

test("empty input gives no hits, no query and plain errors for missing record fields", () => {
  const rec = open();
  const { source } = seed(rec);
  assert.deepEqual(rec.search(""), []);
  assert.equal(toFtsQuery("", "AND"), null);
  assert.equal(toFtsQuery("   ", "OR"), null);
  assert.equal(rec.get(NaN), null);
  assert.deepEqual(rec.history(NaN), []);
  plainError(() => rec.save({ ...base(source), text: "" }), /text|CHECK/);
  plainError(() => rec.addProject(""), /name|CHECK/);
  plainError(() => rec.addSource({ kind: "file", title: "" }), /title|CHECK/);
  rec.close();
});

test("text at the 20,000 character limit is saved and one character past it is refused", () => {
  const rec = open();
  const { source } = seed(rec);
  const atLimit = "x".repeat(20000);
  const saved = rec.save({ ...base(source), text: atLimit });
  assert.equal(saved.text, atLimit);
  assert.equal(rec.get(saved.id)!.text, atLimit);
  assert.equal(rec.search("x".repeat(20)).length, 1);
  plainError(() => rec.save({ ...base(source), text: "x".repeat(20001) }), /20000|CHECK/);
  rec.close();
});

test("a passage at 5,000 characters is saved and one past it is refused", () => {
  const rec = open();
  const { source } = seed(rec);
  const passage = "p".repeat(5000);
  const saved = rec.save({
    ...base(source), origin: "checked", text: "checked item", passage,
  });
  assert.equal(saved.passage, passage);
  plainError(() => rec.save({
    ...base(source), origin: "checked", text: "too long", passage: "p".repeat(5001),
  }), /5000|CHECK/);
  rec.close();
});

test("project names and source titles stop at their largest allowed length", () => {
  const rec = open();
  const name = rec.addProject("n".repeat(200));
  assert.equal(rec.getProject(name)!.name, "n".repeat(200));
  plainError(() => rec.addProject("n".repeat(201)), /200|CHECK/);
  const title = rec.addSource({ kind: "file", title: "t".repeat(500) });
  const item = rec.save({ ...base(title), text: "sourced" });
  assert.equal(item.source.title, "t".repeat(500));
  plainError(() => rec.addSource({ kind: "file", title: "t".repeat(501) }), /500|CHECK/);
  rec.close();
});

// Fault: save silently coerced numbers into text and crashed on null input.
test("wrong types in save are refused without storing mangled values", () => {
  const rec = open();
  const { source } = seed(rec);
  const bad = [
    null,
    [],
    { ...base(source), text: 123 },
    { ...base(source), kind: 7 },
    { ...base(source), origin: {} },
    { ...base(source), sourceId: String(source) },
    { ...base(source), projectId: "1" },
    { ...base(source), confidential: "false" },
    { ...base(source), passage: 42 },
    { ...base(source), validFrom: 123 },
  ];
  for (const input of bad) {
    plainError(() => rec.save(input as SaveInput), /must be|not a known/);
  }
  assert.equal(rec.db.prepare("SELECT COUNT(*) AS n FROM records").get()!.n, 0);
  rec.close();
});

// Fault: addSource crashed with a TypeError on null and on non-text content.
test("missing fields in save and source input give plain errors", () => {
  const rec = open();
  const { source } = seed(rec);
  plainError(() => rec.save({} as SaveInput), /must be|not a known/);
  plainError(() => rec.save({ kind: "note", text: "x", origin: "said" } as SaveInput), /sourceId/);
  plainError(() => rec.save({ text: "x", origin: "said", sourceId: source } as SaveInput), /kind/);
  plainError(() => rec.save({ kind: "note", text: "x", sourceId: source } as SaveInput), /origin/);
  plainError(() => rec.save({
    ...base(source), origin: "checked",
  }), /passage|CHECK/);
  plainError(() => rec.addSource(null as never), /object/);
  plainError(() => rec.addSource({ kind: "file" } as never), /title/);
  plainError(() => rec.addSource({ title: "notes.md" } as never), /kind/);
  plainError(() => rec.addSource({ kind: "file", title: "notes.md", content: {} as never }), /content/);
  plainError(() => rec.addSource({ kind: "file", title: "notes.md", sourceDate: {} as never }), /date/);
  rec.close();
});

test("quotes, emoji and non-English letters survive a save and a search", () => {
  const rec = open();
  const { source } = seed(rec);
  const text = 'She said "café" — 任务 🍂 and \'yes\'.';
  const saved = rec.save({ ...base(source), text });
  assert.equal(rec.get(saved.id)!.text, text);
  assert.equal(rec.search("café")[0].item.id, saved.id);
  assert.equal(rec.search("任务")[0].item.id, saved.id);
  assert.equal(rec.search('"café"')[0].match, "exact");
  assert.equal(rec.search("🍂")[0].item.id, saved.id);
  assert.equal(toFtsQuery("Café, 任务 & 🍂", "AND"), '"café" AND "任务"');
  rec.close();
});

test("names like toString and __proto__ are treated as ordinary text, not object keys", () => {
  const rec = open();
  assert.equal(rec.getProject(rec.addProject("toString"))!.name, "toString");
  const protoProject = rec.addProject("__proto__");
  assert.equal(rec.getProject(protoProject)!.name, "__proto__");
  const source = rec.addSource({ kind: "person", title: "__proto__" });
  const saved = rec.save({ ...base(source), text: "toString is a name, __proto__ is a name" });
  assert.equal(saved.text, "toString is a name, __proto__ is a name");
  assert.equal(rec.search("toString")[0].item.id, saved.id);
  assert.equal(rec.search("__proto__")[0].item.id, saved.id);

  const tricky = JSON.parse(
    '{"kind":"note","text":"own key wins","origin":"said","sourceId":' + source +
    ',"toString":"hello","__proto__":{"polluted":true,"kind":"decision"}}',
  );
  assert.equal(rec.save(tricky).kind, "note");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  const inherited = JSON.parse('{"__proto__":{"kind":"decision","text":"sneaky","origin":"said","sourceId":' + source + '}}');
  plainError(() => rec.save(inherited), /must be|not a known/);
  rec.close();
});

test("search and query helpers give the same answer when called twice", () => {
  const rec = open();
  const { project, source } = seed(rec);
  const saved = rec.save({ ...base(source), text: "The roof uses cedar boards." });
  const first = rec.search("roof cedar");
  const second = rec.search("roof cedar");
  assert.deepEqual(first, second);
  assert.deepEqual(first.map((h) => [h.item.id, h.match]), [[saved.id, "words"]]);
  assert.deepEqual(rec.search("!!!"), []);
  assert.deepEqual(rec.search("!!!"), []);
  assert.equal(toFtsQuery("a AND b", "AND"), toFtsQuery("a AND b", "AND"));
  assert.deepEqual(rec.listProjectSummaries(), rec.listProjectSummaries());
  assert.deepEqual(rec.getProject(project), rec.getProject(project));
  rec.close();
});

// Fault: search crashed on wrong option types and bound non-numeric limits directly.
test("wrong types in lookups and options never crash the record", () => {
  const rec = open();
  const { project, source } = seed(rec);
  const item = rec.save({ ...base(source), text: "needle in the record", projectId: project });
  assert.deepEqual(rec.search(null as never), []);
  assert.deepEqual(rec.search(42 as never), []);
  assert.equal(rec.search("needle", null as never).length, 1);
  assert.equal(rec.search("needle", { limit: NaN }).length, 1);
  assert.equal(rec.search("needle", { limit: {} as never }).length, 1);
  assert.deepEqual(rec.search("needle", { projectId: {} as never }), []);
  assert.deepEqual(rec.search("needle", { projectId: NaN }), []);
  assert.equal(rec.get({} as never), null);
  assert.equal(rec.get(Symbol("id") as never), null);
  assert.deepEqual(rec.history({} as never), []);
  assert.deepEqual(rec.listProjectItems(NaN), []);
  assert.equal(rec.listProjectItems(project, null as never).length, 1);
  assert.equal(rec.getProject({} as never), null);
  assert.doesNotThrow(() => rec.markChecked({} as never));
  assert.equal(rec.markChecked(item.id), undefined);
  assert.equal(toFtsQuery(null as never, "AND"), null);
  plainError(() => rec.retract({} as never, 300), /no record/);
  plainError(() => rec.supersede({} as never, base(source)), /no record/);
  plainError(() => rec.supersede(Symbol("old") as never, base(source)), /no record/);
  rec.close();
});

// Fault: an invalid undo window let retract take an item back anyway.
test("an invalid undo window never takes an item back", () => {
  const rec = open();
  const { source } = seed(rec);
  const item = rec.save({ ...base(source), text: "Keep this one" });
  for (const window of [NaN, undefined, -1, Infinity]) {
    assert.equal(rec.retract(item.id, window as number), false);
    assert.equal(rec.get(item.id)!.retractedAt, null);
  }
  assert.equal(rec.search("Keep this one").length, 1);
  assert.equal(rec.retract(item.id, 300), true);
  rec.close();
});

test("two saves in the same millisecond are both kept, newest first", () => {
  const rec = open();
  const { project, source } = seed(rec);
  const first = rec.save({ ...base(source), text: "Same moment", projectId: project });
  const second = rec.save({ ...base(source), text: "Same moment", projectId: project });
  assert.notEqual(first.id, second.id);
  assert.equal(first.importedAt, second.importedAt);
  assert.deepEqual(rec.listProjectItems(project).map((i) => i.id), [second.id, first.id]);
  assert.deepEqual(rec.search("Same moment").map((h) => h.item.id), [second.id, first.id]);
  assert.equal(rec.search("Same moment")[0].match, "exact");
  rec.close();
});

test("undo is idempotent and leaves the item marked and out of search", () => {
  const rec = open();
  const { source } = seed(rec);
  const item = rec.save({ ...base(source), text: "Paint the fence" });
  assert.equal(rec.retract(item.id, 300), true);
  const markedAt = rec.get(item.id)!.retractedAt;
  assert.ok(markedAt);
  assert.equal(rec.retract(item.id, 300), true);
  assert.equal(rec.retract(item.id, 0), true);
  assert.equal(rec.get(item.id)!.retractedAt, markedAt);
  assert.equal(rec.search("fence").length, 0);
  assert.equal(rec.search("fence", { includeSuperseded: true }).length, 0);
  plainError(
    () => rec.db.prepare("UPDATE records SET retracted_at = NULL WHERE id = ?").run(item.id),
    /already taken back/,
  );
  rec.close();
});

test("undo past the window is refused and keeps the item searchable", () => {
  let t = Date.parse(NOW);
  const rec = open(() => new Date((t += 60_000)).toISOString());
  const { source } = seed(rec);
  const item = rec.save({ ...base(source), text: "Order more mulch" });
  assert.equal(rec.retract(item.id, 30), false);
  assert.equal(rec.get(item.id)!.retractedAt, null);
  assert.equal(rec.search("mulch").length, 1);
  rec.close();
});

test("supersede of a superseded item is refused with a plain error", () => {
  const rec = open();
  const { source } = seed(rec);
  const v1 = rec.save({ ...base(source), text: "Send by Friday" });
  const v2 = rec.supersede(v1.id, { ...base(source), text: "Send by Monday" });
  assert.equal(rec.get(v1.id)!.supersededBy, v2.id);
  assert.equal(rec.get(v1.id)!.validUntil, v2.validFrom);
  plainError(() => rec.supersede(v1.id, { ...base(source), text: "Send by Tuesday" }), /already superseded/);
  assert.deepEqual(rec.history(v2.id).map((i) => i.id), [v1.id, v2.id]);
  assert.equal(rec.db.prepare("SELECT COUNT(*) AS n FROM records").get()!.n, 2);
  rec.close();
});

// Fault: supersede accepted an item the owner had already taken back with Undo.
test("supersede of an undone item is refused with a plain error", () => {
  const rec = open();
  const { source } = seed(rec);
  const item = rec.save({ ...base(source), text: "Take this back" });
  assert.equal(rec.retract(item.id, 300), true);
  plainError(() => rec.supersede(item.id, { ...base(source), text: "Replacement" }), /already taken back/);
  assert.equal(rec.get(item.id)!.supersededBy, null);
  assert.equal(rec.db.prepare("SELECT COUNT(*) AS n FROM records").get()!.n, 1);
  rec.close();
});

test("every missing record and project gives a plain error or an empty answer", () => {
  const rec = open();
  const { source } = seed(rec);
  plainError(() => rec.supersede(99999, base(source)), /no record 99999/);
  plainError(() => rec.retract(99999, 300), /no record 99999/);
  plainError(() => rec.save({ ...base(source), projectId: 99999 }), /FOREIGN KEY|constraint/);
  plainError(() => rec.save({ ...base(source), sourceId: 99999 }), /FOREIGN KEY|constraint/);
  assert.equal(rec.getProject(99999), null);
  assert.deepEqual(rec.listProjectItems(99999), []);
  assert.deepEqual(rec.search("anything", { projectId: 99999 }), []);
  assert.equal(rec.get(99999), null);
  assert.deepEqual(rec.history(99999), []);
  rec.close();
});

test("text of only spaces is stored as written and never turns up in search", () => {
  const rec = open();
  const { source } = seed(rec);
  const blank = rec.save({ ...base(source), text: "   " });
  assert.equal(blank.text, "   ");
  assert.equal(rec.get(blank.id)!.text, "   ");
  assert.deepEqual(rec.search(""), []);
  assert.deepEqual(rec.search("   "), []);
  assert.equal(toFtsQuery("   ", "AND"), null);
  rec.close();
});

test("the database's quotes, wildcards and query words are stored and found as text", () => {
  const rec = open();
  const { source } = seed(rec);
  const text = "100% _ \\ 'single' \"double\" * AND OR NEAR(a b) col:umn";
  const saved = rec.save({ ...base(source), text });
  assert.equal(rec.get(saved.id)!.text, text);
  for (const q of ["100%", "_", "\\", "'single'", '"double"', "*", "AND", "OR", "NEAR(a b)", "col:umn", "'; DROP TABLE records; --"]) {
    assert.doesNotThrow(() => rec.search(q), q);
  }
  for (const q of ["100%", "_ \\", "100% _", "'single'", '"double"', "* AND", "NEAR(a b)"]) {
    assert.equal(rec.search(q)[0].item.id, saved.id, q);
    assert.equal(rec.search(q)[0].match, "exact", q);
  }
  // A single character is too short to search on its own.
  assert.deepEqual(rec.search("_"), []);
  assert.deepEqual(rec.search("\\"), []);
  assert.equal(rec.db.prepare("SELECT COUNT(*) AS n FROM records").get()!.n, 1);
  rec.close();
});

test("supersede carries the project forward and hides the old version from search", () => {
  const rec = open();
  const { project, source } = seed(rec);
  const v1 = rec.save({ ...base(source), text: "Cedar cladding", projectId: project });
  const v2 = rec.supersede(v1.id, { ...base(source), text: "Larch cladding" });
  assert.equal(v2.projectId, project);
  assert.equal(rec.getProject(project)!.total, 1);
  assert.deepEqual(rec.search("cladding").map((h) => h.item.id), [v2.id]);
  assert.deepEqual(rec.search("cladding", { includeSuperseded: true }).map((h) => h.item.id), [v2.id, v1.id]);
  assert.deepEqual(rec.history(v1.id).map((i) => i.id), [v1.id, v2.id]);
  assert.doesNotThrow(() => rec.markChecked(v2.id));
  assert.ok(rec.get(v2.id)!.lastChecked);
  rec.close();
});

test("confidential, undone and superseded items stay out of counts unless asked for", () => {
  const rec = open();
  const { project, source } = seed(rec);
  const secret = rec.save({ ...base(source), text: "Gate code", projectId: project, confidential: true });
  const undone = rec.save({ ...base(source), text: "Wrong address", projectId: project });
  const old = rec.save({ ...base(source), text: "Old plan", projectId: project });
  const current = rec.supersede(old.id, { ...base(source), text: "New plan", projectId: project });
  assert.equal(rec.retract(undone.id, 300), true);
  assert.deepEqual(rec.listProjectSummaries()[0].counts, {
    fact: 0, decision: 0, commitment: 0, note: 1,
  });
  assert.equal(rec.getProject(project)!.total, 1);
  assert.deepEqual(rec.listProjectItems(project).map((i) => i.id), [current.id]);
  assert.equal(rec.search("Gate code").length, 0);
  assert.equal(rec.search("Gate code", { includeConfidential: true })[0].item.id, secret.id);
  assert.equal(rec.search("Wrong address").length, 0);
  assert.deepEqual(rec.search("Old plan").map((h) => [h.item.id, h.match]), [[current.id, "words"]]);
  assert.deepEqual(rec.search("Old plan", { includeSuperseded: true }).map((h) => h.item.id), [old.id]);
  assert.equal(rec.search("plan", { includeSuperseded: true }).length, 2);
  rec.close();
});

test("the record refuses deletes and edits of saved items", () => {
  const rec = open();
  const { source } = seed(rec);
  const item = rec.save({ ...base(source), text: "The shed is 3 metres wide" });
  plainError(() => rec.db.prepare("DELETE FROM records WHERE id = ?").run(item.id), /never deleted/);
  plainError(() => rec.db.prepare("UPDATE records SET text = 'changed' WHERE id = ?").run(item.id), /does not change/);
  plainError(() => rec.db.prepare("UPDATE records SET superseded_by = ? WHERE id = ?").run(item.id + 1, item.id), /constraint/);
  plainError(() => rec.db.prepare("DELETE FROM sources WHERE id = ?").run(source), /never deleted/);
  rec.close();
});

test("a record made by a newer version is refused with a plain error", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-record-edges-"));
  const path = join(dir, "record.sqlite");
  try {
    const setup = new DatabaseSync(path);
    setup.exec("PRAGMA user_version = " + (MIGRATIONS.length + 1));
    setup.close();
    plainError(() => new RecordStore({ path }), /newer AGNTI/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("twenty thousand rows keep list and search fast, complete and within the limits", () => {
  const rec = open();
  const { project, source } = seed(rec);
  const insert = rec.db.prepare(
    "INSERT INTO records (project_id, kind, text, origin, source_id, valid_from, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  rec.db.exec("BEGIN IMMEDIATE");
  for (let i = 0; i < 20000; i++) {
    insert.run(project, "note", `needle note number ${i}`, "said", source, NOW, NOW);
  }
  rec.db.exec("COMMIT");

  const t0 = Date.now();
  const items = rec.listProjectItems(project);
  const listMs = Date.now() - t0;
  assert.equal(items.length, 20000);
  assert.equal(rec.getProject(project)!.total, 20000);
  assert.ok(listMs < 10000, `listing 20,000 rows took ${listMs} ms`);

  const t1 = Date.now();
  const hits = rec.search("needle");
  const searchMs = Date.now() - t1;
  assert.equal(hits.length, 20);
  assert.ok(searchMs < 5000, `searching 20,000 rows took ${searchMs} ms`);
  assert.equal(rec.search("needle", { limit: 5000 }).length, 200);
  assert.equal(rec.search("needle", { limit: 0 }).length, 1);
  assert.equal(rec.search("needle", { limit: -5 }).length, 1);
  rec.close();
});
