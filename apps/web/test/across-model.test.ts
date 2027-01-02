import { test } from "node:test";
import assert from "node:assert/strict";
import { acrossWords, inOrder, needWords, nothingKept, parseAcross, readerWords, standLine, standsToday, toRead } from "../src/across-model.ts";
import type { StandView } from "../src/across-model.ts";
import { projectLines } from "../src/projects-model.ts";

const s = (id: number, more: Partial<StandView> = {}): StandView => ({ id, goal: null, now: null, stuck: null, next: null, clash: null, latest: null, due: 0, lastChanged: null, madeAt: null, since: 0, readable: true, ...more });
const mapOf = (...all: StandView[]): Map<number, StandView> => new Map(all.map((x) => [x.id, x]));

test("those that need the owner come first, then the stuck, then the one touched last", () => {
  const lines = projectLines(["Alder", "Birch", "Cedar", "Damson", "Elm"].map((name, i) => ({ id: i + 1, name, life: "work" as const, counts: { fact: 0, decision: 0, commitment: 0, note: 1 }, total: 1 })));
  const at = (d: number): string => `2026-12-${d}T10:00:00Z`;
  const got = inOrder(lines, mapOf(s(1, { lastChanged: at(20) }), s(2, { lastChanged: at(28) }), s(3, { stuck: "The glass.", lastChanged: at(10) }), s(4, { due: 1, lastChanged: at(11) }), s(5, { clash: "Two days.", lastChanged: at(12) })));
  assert.deepEqual(got.map((l) => l.title), ["Elm", "Damson", "Cedar", "Birch", "Alder"]);
  assert.deepEqual(inOrder(lines, new Map()).map((l) => l.title), ["Alder", "Birch", "Cedar", "Damson", "Elm"]);
});

test("the sentence over the list counts what needs the owner and what is stuck", () => {
  assert.equal(acrossWords([s(1, { due: 2 }), s(2, { clash: "x" }), s(3, { stuck: "x" })]), "Two of your three projects need you, and one is stuck.");
  assert.equal(acrossWords([s(1, { due: 1, stuck: "x" }), s(2)]), "One of your two projects needs you.");
  assert.equal(acrossWords([s(1, { stuck: "x" }), s(2, { stuck: "x" }), ...Array.from({ length: 10 }, (_, i) => s(i + 3))]), "Two of your 12 projects are stuck. None needs you today.");
  assert.equal(acrossWords([s(1, { stuck: "x" }), s(2, { stuck: "x" })]), "Both of your projects are stuck. None needs you today.");
  assert.equal(acrossWords([1, 2, 3, 4].map((i) => s(i, { stuck: "x" }))), "All four of your projects are stuck. None needs you today.");
  assert.equal(acrossWords([s(1, { madeAt: "x" }), s(2)]), "None of your projects needs you today.");
  assert.equal(acrossWords([s(1), s(2)]), "");
  assert.equal(acrossWords([s(1, { due: 1 })]), "");
});

test("a row says what is due and that two notes do not agree", () => {
  assert.equal(needWords(s(1, { due: 1 })), "1 promise is due");
  assert.equal(needWords(s(1, { due: 2, clash: "x" })), "2 promises are due. Two notes do not agree");
  assert.equal(needWords(undefined), "");
});

test("it says how many would be read, by whom, and where the notes go", () => {
  const stands = mapOf(s(1), s(2, { madeAt: "x", since: 3 }), s(3, { madeAt: "x" }), s(4, { readable: false }));
  assert.equal(toRead([...stands.values()]), 2);
  const base = { stands, writing: null, left: 0, off: null };
  assert.equal(readerWords({ ...base, writer: { name: "Harbour AI", outside: true, instead: null } }), "Two projects have something new. Harbour AI reads them, so their notes go to Harbour AI. Confidential notes are left out.");
  assert.equal(readerWords({ ...base, writer: { name: "Local AI", outside: false, instead: "Harbour AI" } }), "Two projects have something new. The local AI reads them, and nothing leaves your computer.");
  assert.equal(readerWords({ ...base, writer: null, off: "Choose an AI." }), "Choose an AI.");
  assert.equal(readerWords({ ...base, stands: mapOf(s(3, { madeAt: "x" })), writer: { name: "Harbour AI", outside: true, instead: null } }), "");
});

test("a reply is read with care", () => {
  assert.equal(parseAcross({ projects: 3 }), null);
  assert.equal(parseAcross(null), null);
  const v = parseAcross({ projects: [{ id: 4, now: "It goes on.", stuck: "", due: -2, clash: 7 }, { id: 0 }, "x"], writing: 4, left: 2, writer: { name: "Harbour AI", outside: true }, off: null })!;
  assert.deepEqual([...v.stands.keys()], [4]);
  assert.deepEqual([v.stands.get(4)!.now, v.stands.get(4)!.stuck, v.stands.get(4)!.due, v.stands.get(4)!.clash, v.writing, v.left, v.writer?.name], ["It goes on.", null, 0, null, 4, 2, "Harbour AI"]);
});

test("projects of which only the names are known are offered something to read, and no others are", () => {
  const of = (...all: StandView[]) => nothingKept({ stands: mapOf(...all) } as Parameters<typeof nothingKept>[0]);
  assert.deepEqual([of(), of(s(1), s(2)), of(s(1), s(2, { lastChanged: "2026-12-30T10:00:00Z" })), of(s(1, { madeAt: "2026-12-30T10:00:00Z" }))], [false, true, false, false]);
});

test("on Today each project has one line, and the one that asks for the owner stands first", () => {
  assert.deepEqual([standLine(s(1, { stuck: "a", next: "b", now: "c" })), standLine(s(1, { next: "b", now: "c" })), standLine(s(1, { goal: "d" })), standLine(s(1, { latest: "e" })), standLine(s(1)), standLine(undefined)],
    [{ word: "Stuck", text: "a" }, { word: "Next", text: "b" }, { word: "Now", text: "d" }, { word: "Last", text: "e" }, null, null]);
  const names = ["Alder", "Birch", "Cedar", "Damson", "Elm"].map((name, i) => ({ id: i + 1, name }));
  const view = { stands: mapOf(s(1, { now: "n" }), s(2, { next: "b" }), s(3, { stuck: "c" }), s(4, { due: 1 }), s(5)), writing: null, left: 0, writer: null, off: null };
  assert.deepEqual(standsToday(names, view).map((p) => [p.name, p.need, p.line?.word ?? null]), [["Damson", "1 promise is due", null], ["Cedar", "", "Stuck"], ["Birch", "", "Next"], ["Alder", "", "Now"]], "one of which nothing is known is left out");
});
