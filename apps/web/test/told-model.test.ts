import { test } from "node:test";
import assert from "node:assert/strict";
import { isKeptSaid, projectSaid, rememberKeptSaid, toldKind } from "../src/told-model.ts";

test("what is told is offered to be kept, as what it is", () => {
  for (const [said, kind] of [
    ["The landlord said yes to the sign.", "note"],
    ["Harbour Cafe opens on the 10th of January", "note"],
    ["Rent is £900 a month from March.", "note"],
    ["It’s the glazier who holds us up", "note"],
    ["We have decided to open without delivery.", "decision"],
    ["I'm going with the cheaper cups, because they're here in three days", "decision"],
    ["I'll answer the landlord by the 5th of January", "commitment"],
    ["The sign is agreed. We need to tell the glazier by Friday.", "commitment"],
    ["Ines left the company, and Tom has her work now", "note"],
  ] as const) assert.equal(toldKind(said), kind, said);
});

test("a question, a request or a few words are not", () => {
  for (const said of [
    "What should I look at first?", "What needs me this week", "where did we get to on the cafe", "Write a mail to the landlord about the sign", "Summarise the project Harbour Cafe in five lines",
    "Can you check the lease", "ok, and what about the glazier", "Thanks, that is great", "shorter please", "More on the second point", "Yes", "Go on", "The sign is agreed. Write to the glazier.",
    "I want you to look at the lease", "Let's think about the second workshop", "harbour cafe", "", "   ", "Is the sign agreed", "Compare the two cup makers", "please tell me who is waiting",
    "The council visits on the 9th, are we ready?", `The lease is long. ${"Word ".repeat(200)}`,
  ]) assert.equal(toldKind(said), null, said);
});

test("it goes to the project it names, when it names one", () => {
  const all = [{ name: "Harbour Cafe" }, { name: "Harbour Cafe garden" }, { name: "Field guide" }, { name: "AI" }];
  assert.equal(projectSaid(all, "The sign for harbour cafe is agreed")?.name, "Harbour Cafe");
  assert.equal(projectSaid(all, "The Harbour Cafe garden has a wall now")?.name, "Harbour Cafe garden");
  assert.equal(projectSaid(all, "The field guide waits for Harbour Cafe"), null);
  assert.equal(projectSaid(all, "The AI is slow today"), null);
});

test("what was kept is not offered again on this device", () => {
  const kept = new Map<string, string>(), store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  assert.equal(isKeptSaid(4, store), false);
  rememberKeptSaid(4, true, store);
  assert.equal(isKeptSaid(4, store), true);
  rememberKeptSaid(4, false, store);
  assert.equal(isKeptSaid(4, store), false);
  kept.set("agnti.kept-said.v1", "{broken");
  assert.equal(isKeptSaid(4, store), false);
});
