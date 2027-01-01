import { test } from "node:test";
import assert from "node:assert/strict";
import { mayBuildFrom, saidBefore } from "../src/said-before.ts";
import { addPart, branchFirst, fromNotes, hasPart, sentWords } from "../src/building-model.ts";
import type { Reply, Said } from "../src/chat-store.ts";

const reply = (text: string, more: Partial<Reply> = {}): Reply => ({ text, sources: [], used: [], writing: false, error: null, ...more });
const turn = (key: number, text: string, answer?: Reply, more: Partial<Said> = {}): Said => ({ key, text, kind: "note", state: "kept", asked: true, ...(answer === undefined ? {} : { answer }), ...more });
const outside = { name: "Northlight", notes: false, id: "tool:northlight" };
const THREE = "Here are three:\n\n1. Bread by eight\n2. Baked **here**, every day\n3. Your corner bakery\n\n## Why\n\nThe second says what you do.";

test("the headline that was chosen and the owner's own condition both reach the box, and only they", () => {
  const said = [turn(1, "Three headlines for the shop?", reply(THREE, { by: outside })), turn(2, "The second. Leave mobile navigation alone.", reply("Good choice.", { by: outside }))];
  const before = saidBefore(said, "Local AI", 2);
  assert.deepEqual(before.map((s) => s.key), [2, 1], "the newest first");
  assert.deepEqual(before[1]!.parts, ["Bread by eight", "Baked here, every day", "Your corner bakery", "The second says what you do."]);
  const box = addPart(said[1]!.text, before[1]!.parts[1]!);
  assert.equal(box, "The second. Leave mobile navigation alone.\n\nBaked here, every day");
  assert.equal(addPart(box, "Baked here, every day"), box, "once is enough");
  assert.equal(hasPart(box.replace("Baked here, every day", ""), "Baked here, every day"), false, "what is taken out is out");
  assert.equal(addPart("  ", "A"), "A");
});

test("words that came of a mail, a file, or a note that was closed since are not offered", () => {
  const good = reply("Words.", { by: outside });
  assert.equal(mayBuildFrom(turn(1, "a", good)), true);
  for (const bad of [turn(1, "a", good, { closed: true }), turn(1, "a", good, { files: [] }), turn(1, "a", good, { picked: { kind: "mail", id: "1" } as never }), turn(1, "a", reply("x", { told: [{}] as never })),
    turn(1, "a", reply("x", { writing: true })), turn(1, "a", reply("x", { error: "No." })), turn(1, "a", reply(" ")), turn(1, "a")]) assert.equal(mayBuildFrom(bad), false, JSON.stringify(bad));
});

// Fault: the answer to a question with a file was held back, and the next one, which quoted the file, was offered.
test("nothing said after a file, a mail or an event in the same conversation is offered", () => {
  const good = (k: number, more = {}): Said => turn(k, "a", reply(`Answer ${k}.`, { by: outside }), more);
  assert.deepEqual(saidBefore([good(1), good(2, { files: [] }), good(3), good(4)], "Local AI").map((s) => s.key), [1]);
});

test("only the last three answers, and none that came after the one it is asked from", () => {
  const said = [1, 2, 3, 4, 5].map((n) => turn(n, "a", reply(`Answer ${n}.`, { by: outside })));
  assert.deepEqual(saidBefore(said, "Local AI", 4).map((s) => s.key), [4, 3, 2]);
  assert.deepEqual(saidBefore(said, "Local AI").map((s) => s.key), [5, 4, 3]);
  assert.deepEqual(saidBefore(said, "Local AI", 99), []);
});

test("it is said when words that came out of the notes go to a builder", () => {
  const said = saidBefore([turn(1, "a", reply("The rent is late.", { by: { ...outside, notes: true } })), turn(2, "b", reply("Paint it blue."))], "Local AI");
  assert.deepEqual(said.map((s) => [s.by, s.notes]), [["Local AI", true], ["Northlight", true]]);
  const ai = { id: "a", name: "Northlight", company: "North", model: null, why: null };
  assert.equal(fromNotes("Do it.\n\nThe rent is late.", said), true);
  assert.equal(fromNotes("Do it.", said), false);
  assert.match(sentWords(ai, true), /came from your notes/);
  assert.match(sentWords(ai), /none of your notes/);
});

test("the first change to a project is tried on a branch, unless it may not go anywhere", () => {
  assert.deepEqual([branchFirst({ first: true, problems: [] }), branchFirst({ first: false, problems: [] }), branchFirst({ first: true, problems: ["x"] })], [true, false, false]);
});
