// Which project a note of an import belongs to, as far as its words say so. All names here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alike, headingIn, matchName, nameAndLife, namedIn, nameKey, placeThem, sameName, settle, sortByRules, toAsk } from "../src/bring-in-sort.ts";
import type { Home, SortNote } from "../src/bring-in-sort.ts";

const PROJECTS = [{ id: 1, name: "Harbour Cafe", life: "work" as const }, { id: 2, name: "Tilly", life: "personal" as const }];
/** The list items of a file, as the server sends them. */
const notesOf = (text: string, file = 0, heading: string | null = null): SortNote[] =>
  text.split("\n").flatMap((l, i) => (l.startsWith("- ") ? [{ file, line: i + 1, text: l.slice(2), heading, at: null, like: null }] : []));
const sort = (text: string, name = "notes.md", projects = PROJECTS) => sortByRules([{ name, text }], notesOf(text), projects);
const where = (s: ReturnType<typeof sort>) => s.notes.map((n) => (n.home === null ? null : s.homes.get(n.home)!.name));

test("a name is the same with other capitals, other marks and as an address", () => {
  for (const other of ["harbour cafe", "Harbour-Cafe", "HarbourCafe", "The Harbour Cafe", "harbourcafe.co.uk", "Harbour Cafe (harbourcafe.co.uk)", "Project: Harbour Cafe"]) assert.ok(sameName("Harbour Cafe", other), other);
  assert.ok(!sameName("Harbour Cafe", "Harbour"));
  assert.ok(!sameName("Cafe 1", "Cafe 2"));
  assert.notEqual(nameKey("!!"), "", "a name of marks alone is still a name");
  assert.deepEqual(nameAndLife("Allotment (Personal)"), { name: "Allotment", life: "personal" });
  assert.deepEqual(nameAndLife("Shop (north side)"), { name: "Shop (north side)", life: null });
});

test("the standard file says by its headings which project each note is for, and which part of life", () => {
  const s = sort("# harbourcafe.co.uk (work)\n## Decisions\n- No delivery before April.\n# Allotment (personal)\n## Facts\n- The Harbour Cafe buys the beans.\n# About me (personal)\n- I like tables.\n");
  assert.deepEqual(where(s), ["Harbour Cafe", "Allotment", "About me"]);
  assert.deepEqual([...s.homes.values()].map((h) => [h.name, h.id, h.life]), [["Harbour Cafe", 1, "work"], ["Tilly", 2, "personal"], ["Allotment", null, "personal"], ["About me", null, "personal"]]);
  assert.deepEqual(toAsk(s.notes), []);
});

test("the headings of any other file make no projects, and one that names a project counts", () => {
  const s = sort("# Ideas\n- Paint the door.\n# Harbour Cafe\n- Paint the door there too.\n## Prices\n- Two pounds.\n# Lists\n- Milk.\n");
  assert.deepEqual(where(s), [null, "Harbour Cafe", "Harbour Cafe", null]);
  assert.equal(s.homes.size, 2);
  assert.deepEqual(where(sort("```\n# Harbour Cafe\n```\n- Milk.")), [null], "what stands in code is no heading");
});

test("a note or a file name that names one project goes there, and one that names two is asked about", () => {
  assert.deepEqual(where(sort("- Harbour Cafe opens at eight.\n- Harbour Cafe lends Tilly a table.\n- Call Martin.")), ["Harbour Cafe", null, null]);
  assert.deepEqual(where(sort("- Opens at eight.", "harbour-cafe_notes.md")), ["Harbour Cafe"]);
  const homes: Home[] = [{ key: "harbour", id: 1, name: "Harbour", life: "work" }, { key: "harbourcafe", id: 2, name: "Harbour Cafe", life: "work" }, { key: "route", id: 3, name: "Route", life: "work" }];
  assert.equal(namedIn("Harbour Cafe is shut", homes), "harbourcafe", "the longer name is the one that is meant");
  assert.equal(namedIn("the route to market", homes), null, "an ordinary word is no name without its capital");
  assert.equal(namedIn("Routes and Harbours", homes), null, "nor is a part of a word");
});

test("where the record has a note already wins over all else, and a pasted part goes to its own name", () => {
  const text = "# Harbour Cafe\n- a\n";
  const s = sortByRules([{ name: "x.md", text }], notesOf(text).map((n) => ({ ...n, at: 2 })), PROJECTS);
  assert.deepEqual(where(s), ["Tilly"]);
  const named = sortByRules([{ name: "x.md", text: "- Harbour Cafe and more" }], notesOf("- Harbour Cafe and more"), PROJECTS, [{ name: "Boats", life: "personal" }]);
  assert.deepEqual(where(named), ["Boats"]);
});

test("an AI is asked twenty at a time, and a project that it finds is known to the next question", () => {
  const text = Array.from({ length: 45 }, (_, i) => `- Note ${i}`).join("\n"), s = sort(text);
  assert.deepEqual(toAsk(s.notes).map((r) => r.length), [20, 20, 5]);
  const next = placeThem(s, toAsk(s.notes)[0]!, [{ name: "Boats", life: "work" }, null, { name: "harbour cafe", life: "personal" }]);
  assert.deepEqual(where(next).slice(0, 3), ["Boats", null, "Harbour Cafe"]);
  assert.equal(next.homes.get("id:1")!.life, "work", "what the AI says does not change a project that is there");
  assert.equal(s.notes[0]!.home, null, "the first list is left as it was");
});

test("at the end a project for one note alone is not made, and a note goes with the rest of its heading", () => {
  const text = "- a\n- b\n- c\n- d\n- e", one = sortByRules([{ name: "n.md", text }], notesOf(text, 0, "Plans"), PROJECTS);
  const two = settle(placeThem(one, [0, 1, 2, 3, 4], [{ name: "Tilly", life: "work" }, { name: "Tilly", life: "work" }, { name: "Tilly", life: "work" }, { name: "Tilly", life: "work" }, { name: "Odd", life: "work" }]));
  assert.deepEqual(where(two), ["Tilly", "Tilly", "Tilly", "Tilly", "Tilly"]);
  assert.equal(two.notes[4]!.why, "around");
  const mixed = settle(placeThem(one, [0, 1, 2, 3, 4], [{ name: "Tilly", life: "work" }, { name: "Harbour Cafe", life: "work" }, null, { name: "About me", life: "personal" }, null]));
  assert.deepEqual(where(mixed), ["Tilly", "Harbour Cafe", null, "About me", null], "where they do not agree, the owner says");
});

test("a heading of any length is read at once", () => {
  const at = Date.now();
  headingIn(`# ${"#".repeat(200_000)}`); sort(`# ${"( ".repeat(50_000)}\n- a`);
  assert.ok(Date.now() - at < 2_000);
});

test("what says the same as a note that is there goes beside it, unless its heading says otherwise", () => {
  const like = { projectId: 2, text: "Nine talks", same: true };
  const text = "- There are nine talks.\n# Harbour Cafe\n- There are nine talks.";
  assert.deepEqual(where(sortByRules([{ name: "n.md", text }], notesOf(text).map((n) => ({ ...n, like })), PROJECTS)), ["Tilly", "Harbour Cafe"]);
});

test("the example in the guide is read the way the guide says", async () => {
  const { readFile } = await import("node:fs/promises");
  const text = /```markdown\n([\s\S]*?)```/.exec(await readFile(new URL("../../../docs/guide/bring-in.md", import.meta.url), "utf8"))![1]!;
  const s = sortByRules([{ name: "my-notes.md", text }], notesOf(text), []);
  assert.deepEqual(where(s), ["Harbour Cafe", "Harbour Cafe", "Harbour Cafe", "Harbour Cafe", "Harbour Cafe", "About me"]);
  assert.deepEqual([...s.homes.values()].map((h) => h.life), ["work", "personal"]);
});

// Fault: the notes of "Audit (Bolt)" went into "Audit (Acme)", because both names gave one key and only the first got a place.
test("two projects with names alike stay two, and a name that could be either is left to the owner", () => {
  for (const [a, b] of [["Audit (Acme)", "Audit (Bolt)"], ["Acme.com", "Acme.org"], ["Flat (London)", "Flat (Leeds)"], ["Budget 1.5", "Budget 15"], ["C++ course", "C course"], ["C# course", "C course"], ["Harbour Cafe", "Harbour Cafe (Leeds)"]] as const) {
    assert.ok(!sameName(a, b) && !alike(a, b), `${a}, ${b}`);
    const projects = [{ id: 1, name: a, life: "work" as const }, { id: 2, name: b, life: "work" as const }];
    const text = `# ${b} (work)\n- one\n# ${a} (work)\n- two\n`;
    assert.deepEqual(where(sort(text, "x.md", projects)), [b, a], "by its heading");
    assert.deepEqual(where(sortByRules([{ name: "x.md", text: "- one\n- two" }], notesOf("- one\n- two").map((n, i) => ({ ...n, at: 2 - i })), projects)), [b, a], "where the record has them");
    const asked = placeThem(sort("- one\n- two", "x.md", projects), [0, 1], [{ name: b, life: "work" }, { name: a, life: "work" }]);
    assert.deepEqual(where(asked), [b, a], "by what an AI says");
    assert.deepEqual(where(sort(text, "x.md", [])), [b, a], "two new ones");
  }
  const flats = [{ id: 1, name: "Flat (London)", life: "work" as const }, { id: 2, name: "Flat (Leeds)", life: "work" as const }];
  assert.deepEqual(where(sort("# Flat (work)\n- one\n- Flat needs paint", "x.md", flats)), ["Flat", "Flat"]);
  assert.deepEqual(where(placeThem(sort("- one", "x.md", flats), [0], [{ name: "Flat", life: "work" }])), [null], "an AI that does not say which");
  assert.deepEqual(where(placeThem(sort("- one", "x.md", flats.slice(0, 1)), [0], [{ name: "Flat", life: "work" }])), ["Flat (London)"], "there is only one that it can mean");
  assert.deepEqual(where(sort("- The Flat in Leeds needs paint.\n- Flat needs paint.", "x.md", flats)), ["Flat (Leeds)", null]);
  assert.deepEqual(matchName("acme", [{ name: "Acme.com" }, { name: "Acme.org" }]), { one: null, several: true });
  assert.equal(matchName("St Johns", [{ name: "St. Johns" }, { name: "St Johns" }]).one?.name, "St Johns", "the exact name comes first");
});
