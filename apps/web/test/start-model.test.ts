import { test } from "node:test";
import assert from "node:assert/strict";
import { MOST_NAMES, addNames, chosenAi, inOrder, namesTyped, rememberStart, startAiLine, startSeen, startSteps } from "../src/start-model.ts";
import { FIRST_DAY, LOCAL, MANY } from "../src/gallery/ais-data.ts";

test("only an AI outside the owner's computer is asked about the notes", () => {
  assert.deepEqual(startSteps(null), ["who", "what", "next"]);
  assert.deepEqual(startSteps({ kind: "local" }), ["who", "what", "next"]);
  assert.deepEqual(startSteps({ kind: "tool" }), ["who", "read", "what", "next"]);
});

test("nobody is said to answer until one can", () => {
  assert.equal(chosenAi(null), null);
  assert.equal(chosenAi({ ...FIRST_DAY, chat: "local", ais: [{ ...LOCAL, state: "off" }] }), null);
  assert.equal(chosenAi(MANY)?.id, MANY.chat);
});

test("a list pasted from anywhere becomes names: no marks, nothing twice, nothing that is there already", () => {
  assert.deepEqual(namesTyped("- Harbour Cafe\n* The lease,\n\n3. Field guide\n 2) Boat\nharbour cafe\n", ["boat"]), ["Harbour Cafe", "The lease", "Field guide"]);
  assert.deepEqual(namesTyped("3rd Avenue\n-10 degrees"), ["3rd Avenue", "-10 degrees"], "a name that begins with a number or a dash stays whole");
  assert.equal(namesTyped(Array.from({ length: 50 }, (_, i) => `n${i}`).join("\n")).length, MOST_NAMES);
  assert.deepEqual([addNames(0), addNames(1), addNames(4)], ["Go on", "Add it, and go on", "Add all 4, and go on"]);
});

test("each AI says what it takes", () => {
  const tool = MANY.ais.find((a) => a.kind === "tool")!;
  assert.equal(startAiLine({ ...LOCAL, state: "off" }), "Free, on the computer AGNTI runs on. It needs a model first");
  assert.equal(startAiLine({ ...tool, state: "sign-in" }), "Uses the plan you already pay for");
  assert.equal(startAiLine({ ...tool, state: "ready", billed: "use" }), "Billed for each use");
  assert.equal(startAiLine({ ...tool, state: "not-installed", installing: true }), "Installing");
});

test("it opens by itself once on a device", () => {
  const kept = new Map<string, string>();
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  assert.equal(startSeen(store), false);
  rememberStart(store);
  assert.equal(startSeen(store), true);
});

test("what works already stands first, and a plan before the computer's own AI", () => {
  const tool = MANY.ais.find((a) => a.kind === "tool")!, off = { ...LOCAL, state: "off" as const }, not = { ...tool, id: "tool:not", state: "sign-in" as const }, yes = { ...tool, id: "tool:yes", state: "ready" as const };
  assert.deepEqual(inOrder([off, not, yes]).map((a) => a.id), ["tool:yes", "tool:not", LOCAL.id]);
  assert.deepEqual(inOrder([{ ...LOCAL, state: "ready" }, not]).map((a) => a.id), [LOCAL.id, "tool:not"], "and the computer's own, when it is the one that works");
});
