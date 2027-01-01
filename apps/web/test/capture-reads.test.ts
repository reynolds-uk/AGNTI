// Add a note reads the kind, the day and the project out of the words, and leaves alone what the owner chose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyCaptureDraft, readDraft, withStart } from "../src/capture-model.ts";
import { toldToKeep } from "../src/told-model.ts";

const PROJECTS = [{ id: 1, name: "Harbour Cafe" }, { id: 2, name: "Boat" }], NONE = { kind: false, project: false };
const read = (text: string, chosen = NONE, rest: { id: number; name: string } | null = null) => { const r = readDraft({ ...emptyCaptureDraft(rest), text }, chosen, PROJECTS, rest); return [r.draft.kind, r.draft.projectName]; };

test("the words give the kind and the project", () => {
  assert.deepEqual(read("I will pay the Harbour Cafe rent by Friday"), ["promise", "Harbour Cafe"]);
  assert.deepEqual(read("We decided to paint the boat blue"), ["decision", "Boat"]);
  assert.deepEqual(read("The engine is loud"), ["note", ""]);
});
test("what is typed here is said, not asked: a thing to do on a day is a promise, and what is settled a decision", () => {
  for (const said of ["Call Sam on Monday", "Ring the joiner by Friday", "Need to send the form tomorrow", "must pay the rent by Friday", "Send the lease to Ana by the 9th"]) assert.equal(read(said)[0], "promise", said);
  for (const said of ["Decided to use oak for the door", "Went with oak", "Agreed with Sam to split the cost", "Decision: no lift"]) assert.equal(read(said)[0], "decision", said);
  for (const said of ["Call Sam", "Book club moved to Friday", "The bank is closed on Monday", "Sam agreed to the price", "Friday was busy"]) assert.equal(read(said)[0], "note", said);
});
test("a promise without a day stays a note, because it could not be saved", () => {
  assert.deepEqual(read("I will look at the engine"), ["note", ""]);
});
test("a name taken out again gives the project back that was there", () => {
  assert.deepEqual(read("The boat is blue", NONE, PROJECTS[0]), ["note", "Boat"]);
  assert.deepEqual(read("The van is blue", NONE, PROJECTS[0]), ["note", "Harbour Cafe"]);
});
test("what the owner chose is never changed", () => {
  const draft = { ...emptyCaptureDraft(PROJECTS[1]), kind: "fact" as const, text: "I will pay the Harbour Cafe rent by Friday" };
  assert.deepEqual(readDraft(draft, { kind: true, project: true }, PROJECTS, null).draft, draft);
});
test("words from the find box go under a draft that waits, and never in its place", () => {
  const waiting = { ...emptyCaptureDraft(), text: "Half a thought" }, start = { text: "Call the bank", kind: "commitment" as const };
  assert.equal(withStart(waiting, start).text, "Half a thought\nCall the bank");
  assert.equal(withStart(withStart(waiting, start), start).text, "Half a thought\nCall the bank");
  assert.equal(withStart(emptyCaptureDraft(), start).text, "Call the bank");
});
test("a reminder is kept as a promise in its own words, and a question is not one", () => {
  for (const [said, kept] of [["Remind me to call the bank by Friday", "Call the bank by Friday"], ["Can you remind me to water the plants tomorrow?", "Water the plants tomorrow"], ["don't let me forget to send the lease", "Send the lease"]] as const) assert.deepEqual(toldToKeep(said), { text: kept, kind: "commitment" }, said);
  for (const said of ["Remind me what we decided", "remind me about the lease terms", "Remind me", "What should I do today"]) assert.equal(toldToKeep(said), null, said);
  assert.deepEqual(toldToKeep("The landlord said yes to the sign."), { text: "The landlord said yes to the sign.", kind: "note" });
});
test("a note begun from the top of any page is for the project that is in view, and for none after it is left", () => {
  const at = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
  assert.match(at("App.tsx"), /const openCapture = \(project: CaptureProject \| null = inView\.current/);
  assert.match(at("App.tsx"), /onShown=\{\(project\) => \{ inView\.current = project; \}\}/);
  assert.match(at("project-page.tsx"), /return \(\) => onShown\?\.\(null\);/);
});
