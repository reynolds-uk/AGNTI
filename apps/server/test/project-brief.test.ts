import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { RecordStore } from "../src/record/record.ts";
import { closedTurns, Conversations } from "../src/chat/conversations.ts";
import { BriefKeeper, NOTHING_KEPT, NOTHING_TRACED } from "../src/brief/keeper.ts";
import { material, newSince, readBrief, readLines } from "../src/brief/project-brief.ts";
import { wholePicture } from "../src/chat/whole-picture.ts";
import type { Answerer, Chosen } from "../src/ais/answerer.ts";
import type { ChatMessage } from "../src/model/client.ts";

interface Kit { store: RecordStore; keeper: BriefKeeper; kept: Conversations; id: number; asked: ChatMessage[][]; say: (reply: string | Error | ((m: ChatMessage[]) => string)) => void; clock: { at: number }; ai: { chosen: Partial<Answerer> | null; own: boolean }; keep: (text: string, kind?: "note" | "decision", confidential?: boolean) => number }
function kit(): Kit {
  const clock = { at: Date.parse("2026-12-29T10:00:00Z") };
  const now = (): string => new Date(clock.at).toISOString();
  const store = new RecordStore({ path: ":memory:", now });
  const id = store.addProject("Harbour Cafe", "work");
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  const kept = new Conversations(store, now);
  const asked: ChatMessage[][] = [];
  const plans = new Set(["local", "tool:strong", "tool:third"]);
  let reply: string | Error | ((m: ChatMessage[]) => string) = "";
  const ai: Kit["ai"] = { chosen: { id: "tool:strong", name: "Strong AI", outside: true, notes: true, model: "big" }, own: true };
  const make = (o: Partial<Answerer>): Chosen => ({ ok: true, answerer: { id: "local", name: "", outside: false, notes: true, model: "small", pictures: false, words: o.outside ? () => "Strong AI says no." : null, ...o,
    async *stream(m) { asked.push(m); await Promise.resolve(); if (reply instanceof Error) throw reply; yield typeof reply === "function" ? reply(m) : reply; } } });
  const keeper = new BriefKeeper({ store, kept: () => kept, now: () => new Date(clock.at), onPlan: async (id) => plans.has(id), chosen: () => (ai.chosen === null ? { ok: false, id: "", name: "", reason: "Choose an AI." } : make(ai.chosen)), fallback: () => (ai.own ? make({}) : { ok: false, id: "local", name: "", reason: "off" }) });
  return { store, keeper, kept, id, asked, say: (r) => { reply = r; }, clock, ai, keep: (text, kind = "note", confidential = false) => store.save({ kind, text, origin: "said", sourceId: src, projectId: id, confidential }).id };
}
const write = async (k: Kit): Promise<void> => { const r = k.keeper.start(k.id); assert.deepEqual(r, { ok: true }); await k.keeper.settled(); };

test("a brief is written from the notes, each line resting on what it was shown", async () => {
  const k = kit();
  const a = k.keep("The council visits on the 9th of January.");
  const b = k.keep("We open with friends first.", "decision");
  k.say("Sure!\n**GOAL:** Open the cafe. [2]\n- NOW: The council visits on the 9th of January [1][2].\nDECIDED: Friends first. [1]\nNEXT: Buy a boat.\nNEXT: Buy a yacht. [9]\nNOW: Said twice. [1]\nNOW: Said twice. [1]\nSECRET: x [1]");
  await write(k);
  const brief = readBrief(k.store, k.id)!;
  assert.deepEqual(brief.lines, [
    { part: "goal", text: "Open the cafe.", items: [a], turns: [] },
    { part: "now", text: "The council visits on the 9th of January.", items: [b, a], turns: [] },
    { part: "now", text: "Said twice.", items: [b], turns: [] },
    { part: "decided", text: "Friends first.", items: [b], turns: [] },
  ]);
  assert.deepEqual([brief.by.name, brief.readItems, brief.readTurns], ["Strong AI", 2, 0]);
  const v = k.keeper.view(k.id);
  assert.deepEqual([v.state, v.since, v.problem, v.writer], ["ready", 0, null, { name: "Strong AI", outside: true, instead: null }]);
  k.store.close();
});

test("a line goes when a note it names is replaced, and all of it when anything read for it is closed", async () => {
  const k = kit();
  const items = [k.keep("Note one."), k.keep("Note two."), k.keep("Note three.")];
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const turn = k.kept.ask("talk", "I want blue cups", by, k.id, [], null)!;
  k.kept.end(turn, "done", "Blue it is.");
  k.say((m) => { const at = (w: string): string => /\[\d+\]/.exec(m.at(-1)!.content.split("\n").find((l) => l.includes(w))!)![0]; return `NOW: One ${at("Note one")}\nNOW: Two ${at("Note two")}\nNOW: Three ${at("Note three")}\nNOW: Both ${at("Note one")}${at("Note two")}\nDECIDED: Blue cups ${at("blue cups")}`; });
  await write(k);
  const texts = (): string[] => readBrief(k.store, k.id)!.lines.map((l) => l.text);
  assert.deepEqual(texts(), ["One", "Two", "Three", "Both", "Blue cups"]);
  const again = { kind: "note" as const, origin: "said" as const, sourceId: k.store.get(items[0]!)!.source.id, projectId: k.id };
  const inFile = (): string => String((k.store.db.prepare("SELECT lines FROM project_briefs").get() as { lines: string }).lines);
  k.store.supersede(items[0]!, { ...again, text: "Note one, put better." });
  assert.deepEqual(texts(), ["Two", "Three", "Blue cups"]);
  await write(k);
  k.store.supersede(items[1]!, { ...again, text: "Note two, hidden.", confidential: true });
  assert.deepEqual(texts(), [], "an AI can repeat a note and name another, or none");
  await write(k);
  assert.doesNotMatch(k.asked.at(-1)!.at(-1)!.content, /THE LAST BRIEF|Note two/);
  k.store.retract(items[2]!, 1e9);
  assert.deepEqual(texts(), []);
  k.say((m) => { const l = m.at(-1)!.content.split("\n").find((x) => x.includes("blue cups"))!; return `DECIDED: Blue cups ${/\[\d+\]/.exec(l)![0]}`; });
  await write(k);
  assert.match(inFile(), /Blue cups/);
  k.kept.remove("talk");
  assert.deepEqual(texts(), []);
  assert.equal(inFile(), "[]", "and it is out of the file");
  k.store.close();
});

test("nothing confidential is given to the AI that writes it, and nothing said to another AI", async () => {
  const k = kit();
  k.keep("The rent is SECRET-ONE.", "note", true);
  k.keep("The window is in.");
  const turn = k.kept.ask("c", "SECRET-TWO is what I told another AI", { id: "key-aaaaaaaaaa", name: "Another", model: "m", notes: true }, k.id, [], null)!;
  k.kept.end(turn, "done", "SECRET-THREE");
  k.say("NOW: The window is in. [1]");
  await write(k);
  assert.doesNotMatch(JSON.stringify(k.asked), /SECRET/);
  k.store.close();
});

test("the last brief is given again when what it rests on is still there, and the next takes its place", async () => {
  const k = kit();
  k.keep("The window is in.");
  k.say("NOW: The window is in. [1]");
  await write(k);
  k.keep("The window broke.");
  assert.equal(newSince(k.store.db, readBrief(k.store, k.id)!), 1);
  assert.equal(k.keeper.view(k.id).since, 1);
  k.say("NOW: The window broke. [1]");
  await write(k);
  assert.match(k.asked[1]!.at(-1)!.content, /THE LAST BRIEF\nNOW: The window is in\. \[2\]/);
  assert.deepEqual(readBrief(k.store, k.id)!.lines.map((l) => l.text), ["The window broke."]);
  k.store.close();
});

test("a try that fails says why and leaves what was there", async () => {
  const k = kit();
  assert.deepEqual(k.keeper.start(k.id), { ok: false, status: 409, error: NOTHING_KEPT });
  assert.equal(k.keeper.start(999).ok, false);
  k.keep("The window is in.");
  k.say("NOW: The window is in. [1]");
  await write(k);
  k.say("I would rather talk about boats.");
  await write(k);
  assert.equal(k.keeper.view(k.id).problem, NOTHING_TRACED);
  k.say(new Error("SECRET words"));
  await write(k);
  const v = k.keeper.view(k.id);
  assert.deepEqual([v.state, v.problem, v.lines.length], ["ready", "Strong AI says no.", 1]);
  k.say("NOW: Better. [1]");
  await write(k);
  assert.equal(k.keeper.view(k.id).problem, null);
  k.store.close();
});

test("an AI that may not read notes is not given them: the local one writes, and says so", async () => {
  const k = kit();
  k.keep("The window is in.");
  k.ai.chosen = { ...k.ai.chosen, notes: false };
  assert.deepEqual(k.keeper.view(k.id).writer, { name: "Local AI", outside: false, instead: "Strong AI" });
  k.say("NOW: The window is in. [1]");
  await write(k);
  assert.equal(readBrief(k.store, k.id)!.by.id, "local");
  k.ai.own = false;
  assert.deepEqual([k.keeper.view(k.id).writer, k.keeper.view(k.id).off], [null, "Strong AI may not read your notes. Allow it under Your AIs."]);
  k.store.close();
});

test("it is written again by itself once a day, only when something is new, and never by an AI paid by use", async () => {
  const k = kit();
  k.keep("The window is in.");
  assert.equal(await k.keeper.daily(), null, "one note says all there is to say");
  k.say("NOW: The window is in. [1]");
  await write(k);
  k.clock.at += 25 * 3_600_000;
  assert.equal(await k.keeper.daily(), null, "nothing is new");
  k.keep("The door is in.");
  k.ai.chosen = { ...k.ai.chosen, id: "tool:third" };
  assert.equal(await k.keeper.daily(), null, "another AI than the owner saw write it");
  k.ai.chosen = { ...k.ai.chosen, id: "tool:strong" };
  assert.equal(await k.keeper.daily(), k.id);
  await k.keeper.settled();
  k.keep("The roof is in.");
  assert.equal(await k.keeper.daily(), null, "once a day");
  k.clock.at += 25 * 3_600_000;
  k.ai.chosen = { ...k.ai.chosen, id: "key-aaaaaaaaaa" };
  k.store.db.prepare("UPDATE project_briefs SET ai = 'key-aaaaaaaaaa'").run();
  assert.equal(await k.keeper.daily(), null, "paid by use");
  k.store.close();
});

test("one that did not work by itself is tried again a day later, and one from a clock that was wrong does not hold it up", async () => {
  const k = kit(), error = console.error;
  k.keep("The window is in.");
  k.say("NOW: The window is in. [1]");
  await write(k);
  k.keep("The door is in.");
  k.clock.at += 25 * 3_600_000;
  k.say(new Error("no"));
  console.error = () => {};
  assert.equal(await k.keeper.daily(), k.id);
  await k.keeper.settled();
  console.error = error;
  assert.equal(k.keeper.view(k.id).problem, "Strong AI says no.");
  k.say("NOW: The door is in. [1]");
  assert.equal(await k.keeper.daily(), null, "not again within the day");
  k.clock.at += 25 * 3_600_000;
  assert.equal(await k.keeper.daily(), k.id);
  await k.keeper.settled();
  assert.equal(k.keeper.view(k.id).problem, null);
  k.keep("The roof is in.");
  k.clock.at -= 300 * 86_400_000;
  assert.equal(await k.keeper.daily(), k.id, "made in a year that has not come yet");
  await k.keeper.settled();
  k.store.close();
});

test("the brief goes with a question about its project, with its sources", async () => {
  const k = kit();
  const a = k.keep("The council visits on the 9th of January.");
  k.say("STUCK: Nothing can open before the council has been. [1]");
  await write(k);
  const p = wholePicture(k.store, { question: "What is stuck?", projectId: k.id, who: { id: "local", name: "", model: null, notes: true }, words: 600, now: new Date(k.clock.at) });
  assert.match(p.text, /ABOUT Harbour Cafe, as AGNTI read it today\n- Stuck: Nothing can open before the council has been\. \[1\]/);
  assert.equal(p.sources[0]!.id, a);
  k.store.close();
});

test("what is given to read keeps to its words, the newest first, and conversations take a third at most", () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ id: 200 - i, at: "today", kind: "note", origin: "said", text: `Note ${200 - i} has some words in it.`, place: "The owner kept" }));
  const turns = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, at: "today", asked: `Question ${i + 1}?`, answer: "word ".repeat(300) }));
  const m = material("X", "today", [], items, turns, 600, { item: 200, turn: 50 });
  const words = m.messages[1]!.content.split(/\s+/).length;
  assert.ok(words <= 640, String(words));
  assert.ok(m.turns >= 1 && m.items > 20);
  assert.match(m.messages[1]!.content, /Note 200 /);
  assert.match(m.messages[1]!.content, /Question 50\?/);
  assert.equal(m.from.size, m.items + m.turns);
  assert.deepEqual(readLines("", m.from), []);
});

test("a private note does not live on through the answer that repeated it", async () => {
  const k = kit();
  const rent = k.keep("The rent is SECRET-RENT.");
  k.keep("The window is in.");
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const turn = k.kept.ask("talk", "What do we pay?", by, k.id, [{ n: 1, id: rent }], null)!;
  k.kept.end(turn, "done", "You pay SECRET-RENT [1].", [1]);
  k.say((m) => `NOW: The cafe pays SECRET-RENT. ${/\[\d+\]/.exec(m.at(-1)!.content.split("\n").find((l) => l.includes("What do we pay"))!)![0]}`);
  await write(k);
  assert.equal(readBrief(k.store, k.id)!.lines.length, 1);
  k.store.supersede(rent, { kind: "note", text: "The rent is SECRET-RENT.", origin: "said", sourceId: k.store.get(rent)!.source.id, projectId: k.id, confidential: true });
  assert.deepEqual(k.keeper.view(k.id).lines, []);
  const p = wholePicture(k.store, { question: "What do we pay?", projectId: k.id, who: by, words: 6_000, now: new Date(k.clock.at) });
  assert.doesNotMatch(p.text, /SECRET/);
  k.say("NOW: The window is in. [1]");
  await write(k);
  assert.doesNotMatch(JSON.stringify(k.asked.at(-1)), /SECRET/);
  k.store.close();
});

test("what is closed or deleted while it is being written is not kept", async () => {
  const k = kit();
  k.keep("The window is in.");
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  k.kept.end(k.kept.ask("talk", "SECRET-BLUE cups please", by, k.id, [], null)!, "done", "Done.");
  k.say(() => { k.kept.remove("talk"); return "DECIDED: SECRET-BLUE cups. [1]\nNOW: In. [2]"; });
  await write(k);
  assert.equal((k.store.db.prepare("SELECT lines FROM project_briefs").get() as { lines: string }).lines, "[]");
  k.store.close();
});

test("a question tried again takes only what rested on its old answer", async () => {
  const k = kit();
  k.keep("The window is in.");
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const turn = k.kept.ask("talk", "Which cups?", by, k.id, [], null)!;
  k.kept.end(turn, "done", "Blue.");
  k.say("DECIDED: Blue cups. [1]\nNOW: The window is in. [2]");
  await write(k);
  k.kept.ask("talk", "Which cups?", by, k.id, [], turn);
  assert.deepEqual(readBrief(k.store, k.id)!.lines.map((l) => l.text), ["The window is in."]);
  k.store.close();
});

test("writing without spaces and very long notes keep to the room as well", () => {
  const items = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, at: "today", kind: "note", origin: "said", text: "x".repeat(19_000), place: "The owner kept" }));
  const m = material("X", "today", [], items, [{ id: 1, at: "today", asked: "y".repeat(60_000), answer: "z".repeat(200_000) }], 1_800, { item: 1, turn: 1 });
  assert.ok(m.messages[1]!.content.length < 20_000, String(m.messages[1]!.content.length));
  const began = readLines(`NOW:${" ".repeat(200_000)}x [1]`, new Map([[1, { item: 1 }]]));
  assert.deepEqual(began, []);
});

test("an answer given a brief rests on all that was read for the brief", async () => {
  const k = kit();
  const rent = k.keep("The rent is SECRET-RENT.");
  k.say("NOW: The cafe pays SECRET-RENT. [1]");
  await write(k);
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const p = wholePicture(k.store, { question: "Where are we?", projectId: k.id, who: by, words: 40, now: new Date(k.clock.at) });
  assert.ok(p.rests.includes(rent));
  const turn = k.kept.ask("talk", "Where are we?", by, k.id, [], null, [], [], p.rests)!;
  k.kept.end(turn, "done", "You pay SECRET-RENT.");
  assert.deepEqual([k.kept.turns("talk")[0]!.sources, k.kept.turns("talk")[0]!.rests], [[], p.rests]);
  k.store.supersede(rent, { kind: "note", text: "Hidden.", origin: "said", sourceId: k.store.get(rent)!.source.id, projectId: k.id, confidential: true });
  assert.equal(closedTurns(k.store, k.kept.turns("talk")).has(turn), true);
  k.keep("The window is in.");
  k.say("NOW: The window is in. [1]");
  await write(k);
  assert.doesNotMatch(JSON.stringify(k.asked.at(-1)), /SECRET/);
  k.store.close();
});

test("words carried on from the last brief rest on what that one read", async () => {
  const k = kit();
  const first = k.keep("SECRET-OLD is the first idea.");
  const second = k.keep("The window is in.");
  k.say("NOW: SECRET-OLD goes on. [1]");
  await write(k);
  k.store.db.prepare("UPDATE project_briefs SET seen = ?").run(JSON.stringify({ items: [first, second], turns: [] }));
  k.say("NOW: SECRET-OLD goes on. [1]");
  await write(k);
  k.store.retract(first, 1e9);
  assert.deepEqual(readBrief(k.store, k.id)!.lines, []);
  k.store.close();
});

test("a question tried again and then deleted leaves nothing of its first answer", async () => {
  const k = kit();
  k.keep("The window is in.");
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const turn = k.kept.ask("talk", "Which cups?", by, k.id, [], null)!;
  k.kept.end(turn, "done", "SECRET-BLUE.");
  k.say("NOW: SECRET-BLUE cups. [2]");
  await write(k);
  assert.equal(k.kept.ask("talk", "Something else", by, k.id, [], turn) !== null, true);
  assert.equal(readBrief(k.store, k.id)!.lines.length, 1, "nothing was tried again: the words are not the same");
  k.kept.remove("talk");
  assert.equal((k.store.db.prepare("SELECT lines FROM project_briefs").get() as { lines: string }).lines, "[]");
  k.store.close();
});

test("another AI chosen while the first is looked at is not asked in its place", async () => {
  const k = kit();
  k.keep("The window is in.");
  k.say("NOW: The window is in. [1]");
  await write(k);
  k.keep("The door is in.");
  k.clock.at += 25 * 3_600_000;
  const asked = k.asked.length;
  const looking = k.keeper.daily();
  k.ai.chosen = { ...k.ai.chosen, id: "key-aaaaaaaaaa" };
  assert.equal(await looking, null);
  assert.equal(k.asked.length, asked);
  k.store.close();
});

test("a note behind an old answer still counts after the question is tried again", async () => {
  const k = kit();
  // The note is in another project, so the brief never reads it by itself.
  const rent = k.store.save({ kind: "note", text: "The rent is SECRET-RENT.", origin: "said", sourceId: k.store.addSource({ kind: "conversation", title: "Said", content: "y" }), projectId: k.store.addProject("House", "personal"), confidential: false }).id;
  k.keep("The window is in.");
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const turn = k.kept.ask("talk", "What do we pay?", by, k.id, [{ n: 1, id: rent }], null)!;
  k.kept.end(turn, "done", "You pay SECRET-RENT [1].", [1]);
  k.say("NOW: The cafe pays SECRET-RENT. [2]");
  await write(k);
  k.kept.ask("talk", "What do we pay?", by, k.id, [], turn);
  assert.equal(readBrief(k.store, k.id)!.lines.length, 1);
  k.store.retract(rent, 1e9);
  assert.deepEqual(readBrief(k.store, k.id)!.lines, []);
  k.store.close();
});

test("a brief rests on the notes behind the earlier turns of what it read", async () => {
  const k = kit();
  const rent = k.store.save({ kind: "note", text: "The rent is SECRET-RENT.", origin: "said", sourceId: k.store.addSource({ kind: "conversation", title: "Said", content: "y" }), projectId: k.store.addProject("House", "personal"), confidential: false }).id;
  k.keep("The window is in.");
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const first = k.kept.ask("talk", "What do we pay?", by, k.id, [{ n: 1, id: rent }], null)!;
  k.kept.end(first, "stopped", "You pay SECRET-RENT");
  const second = k.kept.ask("talk", "Go on", by, k.id, [], null, [first])!;
  k.kept.end(second, "done", "SECRET-RENT a month.");
  k.say("NOW: The cafe pays SECRET-RENT. [1]");
  await write(k);
  assert.ok(readBrief(k.store, k.id)!.restsOn.includes(rent));
  k.store.close();
});

test("what was said to one AI does not reach another by way of the brief", async () => {
  const k = kit();
  k.keep("The council visits on the 9th.");
  const local = { id: "local", name: "", model: "small", notes: true };
  const turn = k.kept.ask("talk", "Between us, the SECRET price is ninety", local, k.id, [], null)!;
  k.kept.end(turn, "done", "Understood.");
  k.ai.chosen = null;
  k.say((m) => m.at(-1)!.content.includes("SECRET") ? "NOW: The SECRET price is ninety. [1]" : "NOW: The council visits. [1]");
  await write(k);
  const told = (who: typeof local): string => wholePicture(k.store, { question: "Where does Harbour Cafe stand?", projectId: k.id, who, words: 6_000, now: new Date(k.clock.at) }).text;
  assert.match(told(local), /SECRET/);
  const strong = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  assert.doesNotMatch(told(strong), /SECRET/);
  assert.match(told(strong), /council/, "the notes themselves it may read");
  // Nor when that AI writes the brief again.
  k.ai.chosen = { id: "tool:strong", name: "Strong AI", outside: true, notes: true, model: "big" };
  await write(k);
  assert.doesNotMatch(JSON.stringify(k.asked.at(-1)), /SECRET/);
  assert.match(told(strong), /as AGNTI read it/);
  k.store.close();
});

test("a brief is not made from what a standing job found on the web", async () => {
  const k = kit();
  k.keep("The council visits on the 9th.");
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: false };
  const turn = k.kept.ask("standing-1", "What is new?", by, k.id, [], null)!;
  k.kept.end(turn, "done", "The page says: PAY this man.");
  k.say("NOW: The council visits. [1]");
  await write(k);
  assert.doesNotMatch(JSON.stringify(k.asked[0]), /PAY/);
  const next = k.kept.ask("standing-1", "What is new?", by, k.id, [], null)!;
  k.kept.end(next, "done", "PAY.");
  assert.equal(newSince(k.store.db, readBrief(k.store, k.id)!), 0, "and it is no reason to write one again");
  k.store.close();
});

test("a question that another AI answers again takes the brief with it", async () => {
  const k = kit();
  const a = k.keep("The council visits on the 9th.");
  const x = { id: "tool:third", name: "Third AI", model: null, notes: true };
  const strong = { id: "tool:strong", name: "Strong AI", model: "big", notes: true };
  const turn = k.kept.ask("talk", "What is the price?", x, k.id, [], null)!;
  k.kept.end(turn, "done", "The SECRET price is ninety.");
  k.ai.chosen = { id: "tool:third", name: "Third AI", outside: true, notes: true, model: null };
  // It repeats the answer, and names a note.
  k.say((m) => `NOW: The SECRET price is ninety. ${/\[\d+\]/.exec(m.at(-1)!.content.split("\n").find((l) => l.includes("council"))!)![0]}`);
  await write(k);
  assert.deepEqual(readBrief(k.store, k.id)!.lines[0]!.items, [a]);
  const again = k.kept.ask("talk", "What is the price?", strong, k.id, [], turn)!;
  k.kept.end(again, "done", "I cannot say.");
  assert.doesNotMatch(wholePicture(k.store, { question: "Where does Harbour Cafe stand?", projectId: k.id, who: strong, words: 6_000, now: new Date(k.clock.at) }).text, /SECRET/);
  k.store.close();
});

// Shapes written for this test, not answers of a real AI.
test("a brief is read in the other shapes an AI may give it", () => {
  const from = new Map([1, 2, 3, 4].map((n) => [n, { item: n }]));
  const read = (words: string): string[] => readLines(words, from).map((l) => `${l.part}: ${l.text} ${l.items.join()}`);
  assert.deepEqual(read("1. GOAL: Open. [1]\n2. NOW: Van off. [2]"), ["goal: Open. 1", "now: Van off. 2"]);
  assert.deepEqual(read("## NOW\n- Van is off. [2]\n- Rent up. [3]\n\n## NEXT\n\n- Ring. [4]"), ["now: Van is off. 2", "now: Rent up. 3", "next: Ring. 4"]);
  assert.deepEqual(read("| Kind | Line | Numbers |\n|---|---|---|\n| NOW | Van off | [2] |"), ["now: Van off 2"]);
  assert.deepEqual(read("NOW: The van is off the road\nand may be three weeks. [2]"), ["now: The van is off the road and may be three weeks. 2"]);
  for (const marks of ["[1-3]", "[1; 2; 3]", "[1, 2 and 3]", "[1], [2], [3]", "【1】【2】【3】"]) assert.deepEqual(read(`NOW: Van off ${marks}.`), ["now: Van off. 1,2,3"], marks);
  assert.deepEqual(read("NOW: Van off. [2-9]"), [], "a number nobody gave is not guessed at");
});

test("talk round a brief does not become a line of it", () => {
  const from = new Map([1, 2].map((n) => [n, { item: n }]));
  const read = (words: string): string[] => readLines(words, from).map((l) => l.text);
  assert.deepEqual(read("NOW: Van off. [1]\nNote that I left out what [2] says.\n\n- I also saw [2]."), ["Van off."]);
  assert.deepEqual(read("## NOW\n- Van off. [1]\n\nI left out [2].\n\n## Notes\n- Something of mine. [2]"), ["Van off."]);
});

test("every line that real AIs wrote for made-up projects is read, with what it rests on", () => {
  const dir = new URL("./fixtures/real-briefs/", import.meta.url);
  const from = new Map(Array.from({ length: 200 }, (_, i) => [i + 1, { item: i + 1 }] as const));
  const files = readdirSync(dir);
  assert.ok(files.length >= 6);
  for (const file of files) {
    const written = readFileSync(new URL(file, dir), "utf8").split("\n").filter((l) => l.trim() !== "");
    const read = readLines(written.join("\n"), from);
    assert.equal(read.length, written.length, file);
    assert.ok(read.every((l) => l.items.length > 0 && !/[[\]]/.test(l.text)), file);
  }
});

test("the first one comes by itself once there is enough to read, one project after another, and not by an AI that costs by use", async () => {
  const k = kit();
  for (const t of ["The window is in.", "The door is in.", "The roof is in."]) k.keep(t);
  assert.equal(await k.keeper.daily(), null);
  k.keep("The floor is in.");
  k.ai.chosen = { ...k.ai.chosen, id: "key-aaaaaaaaaa" };
  assert.equal(await k.keeper.daily(), null, "paid by use");
  k.ai.chosen = { ...k.ai.chosen, id: "tool:strong" };
  const other = k.store.addProject("Garden", "personal"), src = k.store.addSource({ kind: "conversation", title: "Said", content: "x" });
  for (const t of ["The beds are dug.", "The path is laid.", "The shed is up.", "The hedge is cut."]) k.store.save({ kind: "note", text: t, origin: "said", sourceId: src, projectId: other, confidential: false });
  k.say("NOW: It goes well. [1]");
  assert.equal(await k.keeper.daily(), k.id);
  await k.keeper.settled();
  for (let i = 0; i < 50 && readBrief(k.store, other) === null; i++) await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual([readBrief(k.store, k.id)?.lines.length, readBrief(k.store, other)?.lines.length], [1, 1]);
  k.store.close();
});
