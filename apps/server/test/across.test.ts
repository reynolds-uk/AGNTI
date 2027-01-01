import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { Conversations } from "../src/chat/conversations.ts";
import { BriefKeeper } from "../src/brief/keeper.ts";
import { across } from "../src/brief/across.ts";
import type { Answerer, Chosen } from "../src/ais/answerer.ts";

const NOW = new Date("2026-12-29T10:00:00Z");
function kit() {
  const now = (): string => NOW.toISOString();
  const store = new RecordStore({ path: ":memory:", now });
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  const kept = new Conversations(store, now);
  const asked: string[] = [];
  const box = { say: "NOW: It goes on. [1]\nSTUCK: The glass. [1]\nNEXT: Fit it. [1]\nCLASH: Two days. [1]" as string | Error, ai: "tool:strong", hold: null as Promise<void> | null };
  const chosen = (): Chosen => ({ ok: true, answerer: { id: box.ai, name: "Strong AI", outside: true, notes: true, model: "big", pictures: false, words: () => "Strong AI says no.",
    async *stream(m) { asked.push(/The project is (.*?)\./.exec(m.at(-1)!.content)![1]!); await box.hold; if (box.say instanceof Error) throw box.say; yield box.say; } } satisfies Answerer });
  const keeper = new BriefKeeper({ store, kept: () => kept, now: () => NOW, onPlan: async () => true, chosen, fallback: chosen });
  const note = (projectId: number, text: string, kind: "note" | "commitment" = "note", confidential = false): number => store.save({ kind, text, origin: "said", sourceId: src, projectId, confidential }).id;
  return { store, keeper, asked, box, note, stand: (id: number) => across(store, NOW).find((p) => p.id === id)! };
}

test("every project is written one after another, and only where something is new", async () => {
  const k = kit();
  const ids = ["Cafe", "Guide", "Wall", "Empty"].map((n) => k.store.addProject(n, "work"));
  for (const id of ids.slice(0, 3)) k.note(id, "The window is in.");
  assert.deepEqual(k.keeper.startAll(ids), { ok: true, asked: 3 });
  assert.equal(k.keeper.state().left, 3);
  await k.keeper.settled();
  assert.deepEqual(k.asked, ["Cafe", "Guide", "Wall"]);
  assert.deepEqual([k.keeper.state().writing, k.keeper.state().left], [null, 0]);
  const s = k.stand(ids[0]!);
  assert.deepEqual([s.now, s.stuck, s.next, s.clash, s.since, s.readable], ["It goes on.", "The glass.", "Fit it.", "Two days.", 0, true]);
  assert.deepEqual([k.stand(ids[3]!).now, k.stand(ids[3]!).readable], [null, false]);
  k.note(ids[1]!, "The cover is red.");
  assert.deepEqual(k.keeper.startAll(ids), { ok: true, asked: 1 });
  await k.keeper.settled();
  assert.deepEqual(k.asked, ["Cafe", "Guide", "Wall", "Guide"]);
  k.store.close();
});

test("asked again while they are written, what is new since goes to the end of the line, once", async () => {
  const k = kit();
  const ids = ["Cafe", "Guide", "Wall"].map((n) => k.store.addProject(n, "work"));
  for (const id of ids.slice(0, 2)) k.note(id, "The window is in.");
  let go = (): void => {};
  k.box.hold = new Promise((ok) => { go = ok; });
  k.keeper.startAll(ids);
  k.note(ids[2]!, "The bricks came.");
  assert.deepEqual(k.keeper.startAll(ids), { ok: true, asked: 2 });
  assert.deepEqual(k.keeper.startAll(ids), { ok: true, asked: 2 });
  go();
  await k.keeper.settled();
  assert.deepEqual(k.asked, ["Cafe", "Guide", "Wall"]);
  k.store.close();
});

test("when the AI cannot answer for one, or another AI is chosen, the rest are not asked for", async () => {
  const k = kit();
  const ids = ["Cafe", "Guide", "Wall"].map((n) => k.store.addProject(n, "work"));
  for (const id of ids) k.note(id, "The window is in.");
  k.box.say = new Error("no");
  k.keeper.startAll(ids);
  await k.keeper.settled();
  assert.deepEqual(k.asked, ["Cafe"]);
  assert.equal(k.keeper.view(ids[0]!).problem, "Strong AI says no.");
  k.box.say = "NOW: It goes on. [1]";
  let go = (): void => {};
  k.box.hold = new Promise((ok) => { go = ok; });
  k.keeper.startAll(ids);
  k.box.ai = "key-aaaaaaaaaa";
  go();
  await k.keeper.settled();
  assert.deepEqual(k.asked, ["Cafe", "Cafe"]);
  k.store.close();
});

test("a second press while they are being written asks for nothing twice, and stopping ends it", async () => {
  const k = kit();
  const ids = ["Cafe", "Guide"].map((n) => k.store.addProject(n, "work"));
  for (const id of ids) k.note(id, "The window is in.");
  let go = (): void => {};
  k.box.hold = new Promise((ok) => { go = ok; });
  k.keeper.startAll(ids);
  k.keeper.startAll(ids);
  assert.equal(k.keeper.state().left, 2);
  k.keeper.stop();
  go();
  await k.keeper.settled();
  assert.deepEqual(k.asked, ["Cafe"]);
  assert.equal(k.stand(ids[0]!).now, null);
  k.store.close();
});

test("what is due is counted, and nothing private is shown", async () => {
  const k = kit();
  const id = k.store.addProject("Cafe", "work");
  k.note(id, "Call the glazier today", "commitment");
  k.note(id, "Send the bill by the 5th of January", "commitment");
  k.note(id, "Pay SECRET today", "commitment", true);
  assert.equal(k.stand(id).due, 1);
  for (let i = 0; i < 40; i++) k.note(id, `Think about chair ${i}`, "commitment");
  assert.equal(k.stand(id).due, 1, "newer promises without a day do not push it out");
  const secret = k.note(id, "The rent is SECRET.");
  k.box.say = "NOW: The rent is SECRET. [1]";
  k.keeper.startAll([id]);
  await k.keeper.settled();
  assert.equal(k.stand(id).now, "The rent is SECRET.");
  k.store.supersede(secret, { kind: "note", text: "The rent is SECRET.", origin: "said", sourceId: k.store.get(secret)!.source.id, projectId: id, confidential: true });
  assert.doesNotMatch(JSON.stringify(across(k.store, NOW)), /SECRET/);
  k.store.close();
});

test("before any AI has read it, a project says what was kept last and which promise comes first", async () => {
  const k = kit();
  const cafe = k.store.addProject("Cafe", "work"), empty = k.store.addProject("Empty", "work");
  k.note(cafe, "The window is in.");
  k.note(cafe, "The secret supplier is Bolt.", "note", true);
  k.note(cafe, "Pay the glazier by 9th January", "commitment");
  k.note(cafe, "Order the sign by 2nd January", "commitment");
  assert.deepEqual([k.stand(cafe).latest, k.stand(cafe).next, k.stand(cafe).now], ["The window is in.", "Order the sign by 2nd January", null]);
  assert.deepEqual([k.stand(empty).latest, k.stand(empty).next], [null, null]);
  k.keeper.startAll([cafe]);
  await k.keeper.settled();
  assert.deepEqual([k.stand(cafe).latest, k.stand(cafe).next], [null, "Fit it."], "what was read stands in its place");
  k.store.close();
});
