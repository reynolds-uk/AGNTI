import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_STEPS, MOST_NAMES, addNames, chosenAi, connectSteps, connectWord, inOrder, isConnected, namesTyped, readyLine, rememberStart, startAiLine, startSeen, startSteps } from "../src/start-model.ts";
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

test("the bar at the top shows every step from the start", () => {
  for (const chosen of [null, { kind: "local" as const }, { kind: "tool" as const }]) for (const s of startSteps(chosen)) assert.ok(ALL_STEPS.includes(s));
});

test("each AI says what AGNTI found, or what it takes", () => {
  const tool = MANY.ais.find((a) => a.kind === "tool")!, off = { ...LOCAL, state: "off" as const, model: null, program: "Modelbox" };
  assert.equal(startAiLine({ ...off, found: "nothing" }), "Free and private. Not set up on this computer yet");
  assert.equal(startAiLine({ ...off, found: "closed" }), "Free. Modelbox is on this computer, and closed");
  assert.equal(startAiLine({ ...off, found: "no-model" }), "Free. Modelbox is running here, and needs a model");
  assert.equal(startAiLine({ ...off, found: "models" }), "Free. Modelbox is running here: choose one of its models");
  assert.equal(startAiLine({ ...off, installing: true }), "Being set up");
  assert.equal(startAiLine({ ...tool, state: "sign-in" }), "Its program is here. Sign in with the plan you pay for");
  assert.equal(startAiLine({ ...tool, state: "not-installed" }), "Uses the plan you already pay for");
  assert.equal(startAiLine({ ...tool, state: "not-installed", installing: true }), "Installing");
  assert.equal(startAiLine({ ...tool, state: "failing" }), "It did not answer");
  assert.deepEqual([connectWord({ ...off, found: "nothing" }), connectWord({ ...off, found: "models" }), connectWord({ ...tool, state: "not-installed" }), connectWord({ ...tool, state: "sign-in" }), connectWord({ ...tool, state: "failing" })], ["Set up", "Choose", "Connect", "Sign in", "Look"]);
});

test("one that was asked and did not answer is never said to be connected", () => {
  const tool = { ...MANY.ais.find((a) => a.kind === "tool")!, signsOut: true, resting: undefined };
  assert.equal(isConnected({ ...tool, state: "ready" }), true);
  assert.equal(isConnected({ ...tool, state: "failing" }), false);
  assert.equal(isConnected({ ...tool, state: "sign-in" }), false);
  assert.equal(isConnected({ ...tool, state: "untried", signsOut: false, signIn: { how: "paste", command: "x" } }), false, "nor one that can't say whether anybody is signed in");
  assert.deepEqual(readyLine({ ...tool, state: "failing" }, false), { words: "It did not answer", bad: true });
  assert.deepEqual(readyLine({ ...tool, state: "failing" }, true).bad, false, "while it is asked again, nothing is wrong yet");
  assert.match(readyLine({ ...tool, state: "ready", tried: { at: "2026-12-31T13:00:00Z", ok: true, ms: 4100, words: "" } }, false).words, /4\.1 seconds/);
  assert.match(readyLine({ ...tool, state: "untried", billed: "plan" }, false).words, /Signed in already/);
});

test("the way to a company's AI is shown whole, with what is done", () => {
  const tool = { ...MANY.ais.find((a) => a.kind === "tool")!, needsModel: false };
  const at = (o: object, trying = false) => connectSteps({ ...tool, ...o }, trying).map((s) => (s.done ? "x" : s.now ? "o" : ".")).join("");
  assert.deepEqual([at({ state: "not-installed" }), at({ state: "sign-in" }), at({ state: "failing" }), at({ state: "untried" }, true)], ["o..", "xo.", "xxo", "xxo"]);
  assert.equal(at({ state: "needs-model", needsModel: true }), "xxo.");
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
