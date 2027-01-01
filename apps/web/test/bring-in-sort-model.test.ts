// The steps of sorting notes into projects before they come in, and the words about them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeThem, sortByRules } from "../../../packages/shared/src/bring-in-sort.ts";
import type { Place, SortNote } from "../../../packages/shared/src/bring-in-sort.ts";
import * as S from "../src/bring-in-sort-model.ts";

const PROJECTS = [{ id: 1, name: "Harbour Cafe", life: "work" as const }, { id: 2, name: "Allotment", life: "personal" as const }];
const FILES = [{ name: "one.md", text: "" }, { name: "two.md", text: "" }];
const note = (text: string, line: number, more: Partial<SortNote> = {}): SortNote => ({ file: 0, line, text, heading: null, at: null, like: null, ...more });
const sorting = (...notes: SortNote[]) => sortByRules(FILES, notes, PROJECTS);
const many = (n: number) => sorting(...Array.from({ length: n }, (_, i) => note(`Thing ${i}`, i + 1)));
const cafe: Place = { name: "Harbour Cafe", life: "work" }, boats: Place = { name: "Boats", life: "personal" };
const OUT_BOTH: S.Keep = { same: false, near: false }, IN_BOTH: S.Keep = { same: true, near: true };
const placed = (s: ReturnType<typeof sorting>, keep: S.Keep = S.KEEP) => S.groupsOf(s, keep).map((g) => [g.home.name, g.notes.length]);

test("the AI is asked a few at a time, hears of the projects found so far, and the screen is told how far it is", async () => {
  const heard: string[][] = [], steps: string[] = [];
  const done = await S.askThem(many(45), FILES, async (projects, notes) => { heard.push(projects); assert.equal(notes[0]!.file, "one"); return notes.map((_, i) => (i % 2 === 0 ? cafe : boats)); }, (n, all) => steps.push(`${n}/${all}`), () => false);
  assert.deepEqual(heard, [["Harbour Cafe", "Allotment"], ["Harbour Cafe", "Allotment", "Boats"], ["Harbour Cafe", "Allotment", "Boats"]]);
  assert.deepEqual(steps, ["0/45", "20/45", "40/45", "45/45"]);
  assert.deepEqual([done.placed, done.problem, placed(done.sorting)], [45, null, [["Harbour Cafe", 23], ["Boats", 22]]]);
});

test("what it got to is kept when it is stopped or fails", async () => {
  let asked = 0;
  const failing = await S.askThem(many(45), FILES, async (_, notes) => { if (++asked === 2) throw new Error("It is off."); return notes.map(() => cafe); }, () => {}, () => false);
  assert.equal(failing.problem, "It is off.");
  assert.equal(S.openNotes(failing.sorting), 0, "the rest of the file goes with what was placed, because all of that agrees");
  let stop = false;
  const stopped = await S.askThem(many(45), FILES, async (_, notes) => { stop = true; return notes.map((_, i) => (i % 2 === 0 ? cafe : boats)); }, () => {}, () => stop);
  assert.deepEqual([stopped.problem, stopped.placed, S.openNotes(stopped.sorting)], [null, 20, 25]);
});

test("what could not be placed stands first, and each file is sent with the lines that go to that project", () => {
  const s = placeThem(sorting(note("a", 1), note("b", 2), note("c", 5, { file: 1 }), note("d", 9)), [0, 1, 2], [cafe, null, cafe]);
  const groups = S.groupsOf(s, S.KEEP);
  assert.deepEqual(groups.map((g) => [g.home.name, g.notes.length]), [["To sort", 2], ["Harbour Cafe", 2]]);
  assert.deepEqual(S.filesOf(groups[1]!, FILES).map((f) => [f.name, f.lines]), [["one.md", [1]], ["two.md", [5]]]);
});

test("the owner moves a note or a whole project, leaves one out, and names what is new", () => {
  let s = placeThem(sorting(note("a", 1), note("b", 2), note("c", 3)), [0, 1], [boats, boats]);
  s = S.move(s, { at: 1 }, "id:1");
  assert.deepEqual(placed(s), [["To sort", 1], ["Harbour Cafe", 1], ["Boats", 1]]);
  s = S.move(s, { from: S.TO_SORT.key }, S.OUT);
  assert.deepEqual(placed(s), [["Harbour Cafe", 1], ["Boats", 1]]);
  s = S.change(s, "new:boats", { name: "allotment", life: "work" });
  assert.equal(S.joins(s, s.homes.get("new:boats")!)?.name, "Allotment", "a name that is there already joins it");
  assert.equal(S.change(s, "id:1", { name: "x" }), s, "a project that is there is not renamed here");
  s = S.move(s, { from: "id:1" }, S.TO_SORT.key);
  assert.deepEqual(placed(s)[0], ["To sort", 1]);
  assert.equal(S.nameless(S.groupsOf(S.change(s, "new:boats", { name: " " }), S.KEEP)), true);
});

// Fault: six of six notes with a changed name, day or "done" stayed out as known, and only three of them were shown.
test("what says the same stays out, and what is only close comes in, until the owner says otherwise", () => {
  const like = (projectId: number, same: boolean) => ({ like: { projectId, text: "Shut on Mondays", same } });
  const s = sorting(note("Harbour Cafe is shut on Mondays", 1, like(1, true)), note("Harbour Cafe is shut on Fridays", 2, like(1, false)), note("The Allotment is wet", 3, like(1, true)));
  assert.deepEqual([S.likeNotes(s, true).length, S.likeNotes(s, false).length], [1, 1], "the same words in another project are another note");
  assert.deepEqual([placed(s), placed(s, OUT_BOTH), placed(s, IN_BOTH)], [[["Harbour Cafe", 1], ["Allotment", 1]], [["Allotment", 1]], [["Harbour Cafe", 2], ["Allotment", 1]]]);
});

test("what is confidential in the record already is counted, and no AI is asked about it", async () => {
  const s = sorting(note("My results", 1, { closed: true }), note("b", 2));
  let told: string[] = [];
  await S.askThem(s, FILES, async (_, notes) => { told = notes.map((n) => n.text); return [null]; }, () => {}, () => false);
  assert.deepEqual([told, S.openNotes(s)], [["b"], 1]);
  assert.match(S.closedWords(s)!, /One|one of them/);
  assert.equal(S.closedWords(many(2)), null);
  assert.deepEqual([S.questionsWords(20), S.questionsWords(5_000)], [null, "That is about 250 questions."]);
  assert.equal(S.readWords(["Your local AI", "Big AI"]), "When this is on, no AI sees them from now on. To sort them, your local AI and Big AI read how each one begins.");
});

test("sorting is offered where there is something to sort", () => {
  assert.equal(S.worthSorting(many(3), true), false);
  assert.equal(S.worthSorting(many(4), true), true);
  assert.equal(S.worthSorting(many(40), false), false, "with no AI to ask, the plain list with one project is quicker");
  assert.equal(S.worthSorting(sorting(note("Harbour Cafe", 1), note("The Allotment", 2)), false), true);
  assert.equal(S.onlyHome(sorting(note("Harbour Cafe", 1)))?.id, 1);
  assert.equal(S.onlyHome(sorting(note("Harbour Cafe", 1), note("x", 2))), null);
});

test("the words say how many come in, who placed them and what is new", () => {
  const s = placeThem(sorting(note("a", 1), note("Harbour Cafe", 2)), [0], [boats]), groups = S.groupsOf(s, S.KEEP), none = new Map();
  assert.equal(S.sortedWords(groups, none), "2 notes for 2 projects");
  const report = (notes: number, already: number) => [{ name: "one.md", notes, already, leftOut: 0, tooLong: 0, why: null }];
  assert.equal(S.sortedWords(groups, new Map([["new:boats", report(0, 1)], ["id:1", report(1, 0)]])), "1 note for 1 project");
  assert.equal(S.sortedWords(groups, new Map([["new:boats", report(0, 1)], ["id:1", report(0, 1)]])), "Nothing new to bring in");
  assert.equal(S.groupLine(groups.find((g) => g.home.key === "new:boats")!, null, report(0, 1)), "New, Personal, 1 note already here");
  assert.equal(S.groupLine(groups.find((g) => g.home.id === 1)!, null, []), "You have this project");
  assert.equal(S.howSorted(sorting(note("a", 1))), S.SORT_LOOK);
});

// Fault: after a second AI took the seven that the local one left, the sheet said that the second had placed all twenty.
test("each AI gets the number that it placed itself", async () => {
  const first = await S.askThem(sorting(...["a", "b", "c", "d"].map((t, i) => note(t, i + 1, { file: i % 2 }))), FILES, async () => [cafe, { name: "Allotment", life: "personal" }, null, null], () => {}, () => false, { id: "local", name: "Local AI", outside: false });
  assert.equal(S.howSorted(first.sorting).split(". ")[0], "Your local AI placed 2 of them");
  const then = await S.askThem({ ...first.sorting, notes: first.sorting.notes.map((n) => (n.why === "ai" ? n : { ...n, home: null, why: null })) }, FILES, async (_, notes) => notes.map(() => cafe), () => {}, () => false, { id: "x", name: "Big AI", outside: true });
  assert.equal(S.howSorted(then.sorting).split(". ")[0], "Your local AI placed 2 of them and Big AI placed 2");
});

test("the owner makes a new project for notes that nobody could place, and it waits for its name", async () => {
  const one = S.moveToNew(sorting(note("a", 1), note("b", 2), note("c", 3)), { at: 1 });
  let groups = S.groupsOf(one.sorting, S.KEEP);
  assert.deepEqual([groups.map((g) => g.notes.length), S.nameless(groups)], [[2, 1], true]);
  const two = S.moveToNew(one.sorting, { from: S.TO_SORT.key });
  assert.notEqual(two.key, one.key);
  let told: string[] = [];
  await S.askThem({ ...one.sorting }, FILES, async (projects, notes) => { told = projects; return notes.map(() => null); }, () => {}, () => false);
  assert.deepEqual(told, ["Harbour Cafe", "Allotment"], "an AI is not told of a project without a name");
  const named = S.change(S.change(two.sorting, one.key, { name: "Loft conversion " }), two.key, { name: "loft conversion" });
  groups = S.groupsOf(named, S.KEEP);
  assert.equal(S.nameless(groups), false);
  assert.equal(new Set(groups.map((g) => S.savedName(groups, g.home))).size, 1, "two that are named alike are saved as one project");
  assert.deepEqual(S.groupsOf(S.change(one.sorting, one.key, { name: "Zoo" }), S.KEEP).map((g) => g.home.key), S.groupsOf(one.sorting, S.KEEP).map((g) => g.home.key), "typing a name moves nothing");
});
