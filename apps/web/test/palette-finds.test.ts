// The find box finds notes and conversations as the words are typed, offers to keep what is told, and knows every project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { freshList } from "../src/fresh-list.ts";
import { PALETTE_ASK_ROW_ID, PALETTE_SEARCH_ROW_ID, paletteLooksFor, paletteRows } from "../src/palette-model.ts";
import type { PaletteFound } from "../src/palette-model.ts";
import { paletteProjectsLoader } from "../src/palette-projects-model.ts";

const found: PaletteFound = {
  query: "roof",
  notes: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, text: `Roof note ${i + 1}`, where: "Note" })),
  chats: Array.from({ length: 5 }, (_, i) => ({ id: `c${i + 1}`, title: `About the roof ${i + 1}`, line: "1 question" })),
};

test("what was found stands at the end, so that nothing moves under the owner's hand", () => {
  const before = paletteRows("roof").map((r) => r.id), after = paletteRows("roof", { found });
  assert.deepEqual(after.slice(0, before.length).map((r) => r.id), before);
  const more = after.slice(before.length);
  assert.deepEqual(more.map((r) => r.group), [...Array(5).fill("In your notes"), ...Array(3).fill("Conversations")]);
  assert.deepEqual([more[0]!.action, more[5]!.action], [{ type: "item", id: 1 }, { type: "conversation", id: "c1" }]);
});

test("an answer to other words than those that stand there now is not shown", () => {
  assert.equal(paletteRows("roofs", { found }).some((r) => r.group === "In your notes"), false);
});

test("what is told can be kept with one press, and is not looked for", () => {
  const rows = paletteRows("remind me to call the bank by friday");
  assert.deepEqual(rows.map((r) => r.id), ["keep", PALETTE_ASK_ROW_ID, PALETTE_SEARCH_ROW_ID]);
  assert.deepEqual(rows[0]!.action, { type: "capture", text: "Call the bank by friday", kind: "commitment" });
  assert.equal(paletteLooksFor("remind me to call the bank by friday"), null);
  assert.equal(paletteLooksFor("r"), null);
  assert.equal(paletteLooksFor("!!"), null);
  assert.equal(paletteLooksFor("  roof   tiles "), "roof tiles");
});

// Fault: the box read the first eight projects once, so a ninth, or one added later, could never be found.
test("every project can be found by its name, and one added later too", async () => {
  const projects = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `Project ${i + 1}`, life: "work" }));
  const list = paletteProjectsLoader(async () => ({ projects }));
  assert.equal((await list.load()).length, 12);
  projects.push({ id: 13, name: "Lighthouse", life: "work" });
  assert.equal(paletteRows("lighthouse", { projects: await list.load() })[0]?.id, "project-13");
  assert.equal(list.kept().length, 13, "and it is there at once the next time");
});

test("a list that cannot be read again keeps what it had", async () => {
  let works = true;
  const list = freshList<number>(async () => { if (!works) throw new Error("offline"); return [1, 2]; }, (r) => r as number[]);
  assert.deepEqual(await list.load(), [1, 2]);
  works = false;
  assert.deepEqual(await list.load(), [1, 2]);
});
