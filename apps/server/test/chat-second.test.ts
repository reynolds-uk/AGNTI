// A second opinion is asked as if nobody had answered yet, and an answer that is kept says who wrote it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { RecordStore } from "../src/record/record.ts";
import { correctItem } from "../src/record/correct-item.ts";
import { exportAll } from "../src/record/export-all.ts";
import { createChatState, handleChat, keptFor } from "../src/chat/route.ts";
import { chatRoute } from "../src/chat/routes.ts";
import { answerSource, ANSWER_GONE, closedNotes } from "../src/chat/keep.ts";
import type { TurnBy } from "../src/chat/conversations.ts";
import { material, saveBrief } from "../src/brief/project-brief.ts";
import { runTool } from "../src/mcp/tools.ts";
import { markPromiseDone } from "../src/record/promise-actions.ts";
import { lessThan } from "../src/chat/second.ts";
import { connected, lastFailed } from "../src/ais/answerer.ts";
import type { Answerer, Chosen } from "../src/ais/answerer.ts";
import type { Ais } from "../src/ais/store.ts";


/** The real day: Chat tells an AI what day it is by the clock. */
const NOW = new Date();
interface Line { type: string; [key: string]: any }

function kit() {
  const store = new RecordStore({ path: ":memory:", now: () => NOW.toISOString() });
  const src = store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
  const chat = createChatState({});
  const box = { chat: "tool:one", fail: null as string | null, blind: new Set<string>(), noPictures: new Set<string>() };
  const asked: { id: string; all: string; system: string; web: boolean | undefined }[] = [];
  const ai = (id: string, name: string): Answerer => ({
    id, name, outside: id !== "local", notes: !box.blind.has(id), web: id !== "tool:two", model: "big", pictures: !box.noPictures.has(id), words: () => "It did not work.",
    async *stream(messages, _signal, web) {
      asked.push({ id, all: JSON.stringify(messages), system: messages[0]!.content, web });
      if (box.fail === id) throw new Error("no");
      yield `ANSWER-OF-${name.toUpperCase()} says so [1].`;
    },
  });
  const names: Record<string, string> = { local: "", "tool:one": "One", "tool:two": "Two", "tool:three": "Three" };
  const named = (id: string): Chosen => (names[id] === undefined ? { ok: false, id, name: "Gone", reason: "It is not connected any more." } : { ok: true, answerer: ai(id, names[id]!) });
  chat.pick = () => named(box.chat);
  chat.named = named;
  const post = async (body: Record<string, unknown>): Promise<{ status: number; error: string; changed: boolean; lines: Line[] }> => {
    let status = 0; let text = "";
    const res = { headersSent: false, destroyed: false, writableEnded: false, on() {}, writeHead(s: number) { status = s; this.headersSent = true; }, write(t: string) { text += t; }, end(t = "") { text += t; this.writableEnded = true; } };
    await handleChat({ req: {} as IncomingMessage, store, chat }, { conversationId: "c1", ...body }, res as unknown as ServerResponse);
    const lines = text.trim().split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as Line);
    return { status, error: String(lines[0]?.error ?? ""), changed: lines[0]?.changed === true, lines };
  };
  // A question is known by the moment it was asked. A person never asks two in one millisecond, and a fast computer does.
  const later = async (): Promise<void> => { const t = Date.now(); while (Date.now() === t) await new Promise((ok) => setImmediate(ok)); };
  const ask = async (question: string, more: Record<string, unknown> = {}): Promise<number> => { await later(); return (await post({ question, ...more })).lines.find((l) => l.type === "turn")!.id; };
  const note = (text: string, projectId: number | null = null) => store.save({ kind: "note", text, origin: "said", sourceId: src, projectId }).id;
  const turns = (id = "c1") => keptFor(chat, store).turns(id);
  const screen = async (id = "c1") => ((await chatRoute({ store, chat }, "GET", `/api/chats/${id}`, new URLSearchParams(), async () => ({})))!.body as { turns: any[] }).turns;
  return { store, chat, box, asked, post, ask, note, turns, screen, last: () => asked.at(-1)! };
}

test("the second AI is sent exactly what it would have been sent had it been asked first", async () => {
  const words = "What does the front window cost?";
  const make = () => { const k = kit(); const p = k.store.addProject("Harbour Cafe", "work"); k.note("The front window costs 1,200 pounds.", p); return { k, p }; };
  // One conversation where Two is asked first, and one where it is asked second.
  const alone = make(); alone.k.box.chat = "tool:two"; await alone.k.ask(words, { projectId: alone.p });
  const { k, p } = make(); const first = await k.ask(words, { projectId: p });
  const r = await k.post({ also: first, to: "tool:two" });
  assert.equal(r.status, 200);
  assert.equal(k.last().id, "tool:two");
  assert.equal(k.last().all, alone.k.last().all);
  assert.doesNotMatch(k.last().all, /ANSWER-OF-ONE/);
  const [a, b] = k.turns();
  assert.deepEqual([b!.also, b!.asked, b!.projectId, b!.by.id, b!.state], [a!.id, words, p, "tool:two", "done"]);
});

test("neither what was said after the question nor the first answer is told, whoever is asked, also the local AI", async () => {
  const k = kit();
  await k.ask("An older question");
  const first = await k.ask("Which oven?");
  await k.ask("A later question");
  for (const to of ["local", "tool:two", "tool:three"]) {
    assert.equal((await k.post({ also: first, to })).status, 200, to);
    assert.doesNotMatch(k.last().all, /A later question/, to);
    assert.equal(k.last().all.split("Which oven?").length, 2, `${to} is asked once`);
  }
  // The local AI may read what was said before. The others may not: it was said by another.
  assert.match(k.asked.find((a) => a.id === "local")!.all, /An older question/);
  assert.doesNotMatch(k.asked.find((a) => a.id === "tool:two")!.all, /older question|ANSWER-OF/);
  assert.deepEqual(k.turns().map((t) => t.asked), ["An older question", "Which oven?", "Which oven?", "Which oven?", "Which oven?", "A later question"], "they stand under the answer they go with");
  // The number of questions is the number the owner asked.
  assert.equal(keptFor(k.chat, k.store).list().chats[0]!.turns, 3);
});

test("the next question goes to the AI chosen for the conversation, which is shown its own answer and not the other's", async () => {
  const k = kit();
  const first = await k.ask("Which oven?");
  await k.post({ also: first, to: "tool:two" });
  const next = await k.post({ question: "And what does it cost?" });
  assert.equal(k.last().id, "tool:one");
  assert.match(k.last().all, /ANSWER-OF-ONE/);
  assert.doesNotMatch(k.last().all, /ANSWER-OF-TWO/);
  assert.equal(next.lines[0]!.unseen, false, "it saw its own answer, so nothing is said of what it did not see");
  k.box.chat = "tool:two"; await k.ask("And the size?");
  assert.match(k.last().all, /ANSWER-OF-TWO/);
  k.box.chat = "tool:three";
  assert.equal((await k.post({ question: "And the colour?" })).lines[0]!.unseen, true);
});

test("an AI that may not read the notes gets none, and that is said beside its answer on every device", async () => {
  const k = kit(); k.note("SECRET: the oven is for the cafe."); k.box.blind.add("tool:two");
  const first = await k.ask("Which oven?");
  assert.match(k.last().all, /SECRET/);
  const r = await k.post({ also: first, to: "tool:two" });
  assert.doesNotMatch(k.last().all, /SECRET/);
  assert.deepEqual(r.lines[0]!.less, ["notes"]);
  assert.deepEqual(r.lines.find((l) => l.type === "sources")!.sources, []);
  const [a, b] = await k.screen();
  assert.equal(a.less, undefined);
  assert.deepEqual([b.also, b.less, b.ai], [a.id, ["notes"], "tool:two"]);
  const none = { calendars: [] as string[] }, by = { id: "x", name: "X", model: null, notes: true };
  assert.deepEqual(lessThan({ by, calendars: ["cal-a", "mbx-a"] }, { by, ...none }), ["calendar", "mail"]);
  assert.deepEqual(lessThan({ by, calendars: ["cal-a"] }, { by, calendars: ["cal-a"] }), []);
  assert.deepEqual(lessThan({ by: { ...by, notes: false }, ...none }, { by, calendars: ["mbx-a"] }), []);
});

test("what went with the question goes to the second AI too, and one that can't take it is not sent it", async () => {
  const k = kit();
  const first = await k.ask("What does it say?", { files: [{ name: "quote.txt", words: "FILE-WORDS" }], to: "tool:one" });
  await k.post({ also: first, to: "tool:two" });
  assert.match(k.last().all, /FILE-WORDS/);
  assert.equal(k.turns()[1]!.files[0]!.name, "quote.txt");
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]).toString("base64");
  const shown = await k.ask("What is this?", { files: [{ name: "a.png", picture: png }], to: "tool:one" });
  k.box.noPictures.add("tool:two");
  const n = k.asked.length;
  assert.equal((await k.post({ also: shown, to: "tool:two" })).status, 400);
  assert.equal(k.asked.length, n);
});

test("a second opinion on an answer from the web is looked up too, without the notes, and only by one that can", async () => {
  const k = kit(); k.note("SECRET: the oven is for the cafe.");
  const first = await k.ask("Which oven is cheapest now?", { web: true, to: "tool:one" });
  const no = await k.post({ also: first, to: "tool:two" });
  assert.deepEqual([no.status, no.changed], [409, true]);
  assert.match(no.error, /can't look on the web/);
  await k.post({ also: first, to: "tool:three" });
  assert.equal(k.last().web, true);
  assert.doesNotMatch(k.last().all, /SECRET|ANSWER-OF/);
  assert.equal(k.turns()[1]!.by.web, true);
});

test("one that fails says so and is tried again in its own place, and the first answer stays", async () => {
  const k = kit(); k.box.fail = "tool:two";
  const first = await k.ask("Which oven?");
  await k.ask("Another question");
  const r = await k.post({ also: first, to: "tool:two" });
  assert.equal(r.lines.at(-1)!.type, "error");
  const failed = k.turns()[1]!;
  assert.deepEqual([failed.state, failed.also], ["failed", first]);
  k.box.fail = null;
  await k.post({ also: first, to: "tool:two", instead: failed.id });
  assert.deepEqual(k.turns().map((t) => [t.also, t.state]), [[null, "done"], [first, "done"], [null, "done"]]);
  assert.match(k.turns()[0]!.answer, /ANSWER-OF-ONE/);
  // It answered, so it is not asked again, and a good answer is not taken away for a new try.
  const twice = await k.post({ also: first, to: "tool:two" });
  assert.deepEqual([twice.status, twice.changed], [409, true]);
  // A second opinion that was asked for since does not keep an older failed question from being tried again.
  k.box.fail = "tool:one";
  const last = await k.ask("A question that fails");
  k.box.fail = null;
  await k.post({ also: first, to: "tool:three" });
  await k.ask("A question that fails", { instead: last });
  assert.equal(k.turns().filter((t) => t.asked === "A question that fails").length, 1);
});

test("a question one AI could not answer can go to another, and one that is gone can't", async () => {
  const k = kit(); k.box.fail = "tool:one";
  const failed = await k.ask("Which oven?");
  const n = k.asked.length;
  assert.deepEqual([(await k.post({ also: 999, to: "tool:two" })).status, k.asked.length], [409, n]);
  const instead = await k.post({ also: failed, to: "tool:two" });
  assert.deepEqual([instead.status, k.last().id, k.turns().at(-1)!.answer], [200, "tool:two", "ANSWER-OF-TWO says so."]);
  const kept = k.turns().filter((t) => t.state === "writing"); assert.equal(kept.length, 0);
  k.box.fail = null; const good = await k.ask("Which oven, then?"); const m = k.asked.length;
  assert.equal((await k.post({ also: good, to: "tool:gone" })).status, 409);
  assert.equal((await k.post({ also: good, to: "tool:two", conversationId: "c2" })).status, 409);
  for (const more of [{ question: "Another" }, { web: true }, { files: [] }, { projectId: 1 }, { also: "1" }, { to: undefined }, { also: -1 }]) assert.equal((await k.post({ also: good, to: "tool:two", ...more })).status, 400, JSON.stringify(more));
  assert.equal(k.asked.length, m);
});

test("a second opinion on a standing job's answer is told what the job tells its own AI", async () => {
  const k = kit();
  k.chat.standingWords = (id, q) => (id === "c1" && q === "What changed?" ? "THIS IS A STANDING JOB" : undefined);
  await k.post({ also: await k.ask("What changed?"), to: "tool:two" });
  assert.match(k.last().system, /THIS IS A STANDING JOB/);
  await k.post({ also: await k.ask("Something else"), to: "tool:two" });
  assert.doesNotMatch(k.last().all, /STANDING/);
});

test("AIs are offered when they are connected, and not when the last try failed", () => {
  const ais: Ais = { version: 1, chat: "local", tools: { a: { name: "A", model: null, notes: true, tried: { at: "", ok: false, ms: null, words: "" } }, b: { name: "B", model: null, notes: true, tried: null } }, keyed: [] };
  const named = (id: string): Chosen => (id === "local" ? { ok: false, id, name: "", reason: "" } : { ok: true, answerer: { id, name: "" } as Answerer });
  assert.deepEqual(connected(ais, named).map((a) => a.id), ["tool:a", "tool:b"]);
  assert.deepEqual(["local", "tool:a", "tool:b"].map((id) => lastFailed(ais, id)), [false, true, false]);
});

test("an answer that is kept names its AI and its conversation, and is as confidential as what it rests on", async () => {
  const k = kit(); const id = k.note("The oven is for the cafe.");
  const turnId = await k.ask("Which oven?");
  const kept = keptFor(k.chat, k.store);
  const from = answerSource(k.store, kept, { conversationId: "c1", turnId });
  assert.deepEqual(from, { ok: true, closed: false, source: { kind: "conversation", title: "One, in “Which oven?”", locator: "/chat/c1", sourceDate: k.turns()[0]!.askedAt } });
  const item = k.store.save({ kind: "note", text: "Buy the small one", origin: "inferred", sourceId: k.store.addSource((from as { source: any }).source) });
  // Mending its words does not make them the owner's.
  const mended = correctItem(k.store, item.id, "Buy the small one.", undefined);
  assert.equal(mended.status, 201);
  const now = (mended.body as { item: typeof item }).item;
  assert.deepEqual([now.origin, now.source.title], ["inferred", "One, in “Which oven?”"]);
  // The note it rests on is taken back: what was made of it is kept from every AI.
  k.store.retract(id, 300);
  assert.equal((answerSource(k.store, kept, { conversationId: "c1", turnId }) as { closed: boolean }).closed, true);
  for (const bad of [null, "c1", { conversationId: "c1" }, { conversationId: "c1", turnId, name: "Me" }]) assert.equal((answerSource(k.store, kept, bad) as { status: number }).status, 400);
  assert.deepEqual(answerSource(k.store, kept, { conversationId: "c2", turnId }), { ok: false, status: 409, error: ANSWER_GONE });
});

test("what is taken out says that a second AI was asked the same", async () => {
  const k = kit();
  await k.post({ also: await k.ask("Which oven?"), to: "tool:two" });
  const root = mkdtempSync(join(tmpdir(), "agnti-second-"));
  try {
    exportAll(k.store, join(root, "out"));
    const words = readFileSync(join(root, "out", "conversations.md"), "utf8");
    assert.equal(words.split("> Which oven?").length, 2);
    assert.match(words, /The same question, put to another AI:\n\nTwo, the \d+(st|nd|rd|th)/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const TWO: TurnBy = { id: "tool:two", name: "Two", model: "big", notes: true };

test("a second AI is not told the first answer by way of a note kept from it, or of a brief made with it in view", async () => {
  const k = kit(), p = k.store.addProject("Harbour Cafe", "work"), first0 = k.note("The oven is for the cafe.", p);
  const before = await k.ask("Which colours do we have?", { projectId: p }), first = await k.ask("Which oven?", { projectId: p });
  const keep = (turnId: number, text: string, kind: "note" | "commitment" = "note"): number => {
    const from = answerSource(k.store, keptFor(k.chat, k.store), { conversationId: "c1", turnId }); assert.ok(from.ok);
    return k.store.save({ kind, text, origin: "inferred", sourceId: k.store.addSource(from.source), projectId: p }).id;
  };
  keep(first, "KEPT-FIRST: buy the blue oven");
  markPromiseDone(k.store, keep(first, "KEPT-PROMISE: order the oven", "commitment"), 300);
  keep(before, "KEPT-BEFORE: the oven comes in blue");
  saveBrief(k.store, p, { id: "local", name: "", model: null }, [{ part: "now", text: "BRIEF-OF-FIRST: a blue oven", items: [first0], turns: [] }],
    material("x", "today", [], [], [{ id: first, at: "today", asked: "Which oven?", answer: "Blue." }], 1_000, { item: first0, turn: first }), NOW.toISOString());
  for (const to of ["local", "tool:two"]) {
    assert.equal((await k.post({ also: first, to })).status, 200);
    assert.doesNotMatch(k.last().all, /KEPT-FIRST|KEPT-PROMISE|BRIEF-OF-FIRST/, to);
    assert.match(k.last().all, /KEPT-BEFORE/, "what was there before the question is told");
  }
  k.box.chat = "local"; await k.ask("What now, with the oven?", { projectId: p });
  assert.match(k.last().all, /KEPT-FIRST/, "any other question has it");
  assert.match(k.last().all, /BRIEF-OF-FIRST/);
});

test("a second opinion stays one when the first answer is tried again", async () => {
  const k = kit(), old = await k.ask("Which window?");
  await k.post({ also: old, to: "tool:two" });
  const first = await k.ask("Which window?", { instead: old });
  assert.deepEqual(k.turns().map((t) => [t.by.id, t.also]), [["tool:one", null], ["tool:two", first]], "it stands after the new answer");
  for (const to of ["local", "tool:three"]) { await k.post({ also: first, to }); assert.doesNotMatch(k.last().all, /ANSWER-OF/, to); }
  assert.equal((await k.post({ also: first, to: "tool:two" })).changed, true, "it has answered this question");
  const l = kit(), one = await l.ask("Which window?");
  await l.post({ also: one, to: "tool:two" });
  l.box.chat = "local"; await l.ask("Which window?", { instead: one });
  assert.doesNotMatch(l.last().all, /ANSWER-OF/, "nor is it told to the one that tries again");
});

test("a note kept from an answer that rests on a note taken back since is not told to an AI of a company", async () => {
  const k = kit(), p = k.store.addProject("Harbour Cafe", "work"), secret = k.note("The lawyer said SECRET-7.", p);
  const keep = async (conversationId: string, text: string): Promise<number> => {
    const turnId = await k.ask("What about the lawyer?", { projectId: p, conversationId });
    const from = answerSource(k.store, keptFor(k.chat, k.store), { conversationId, turnId }); assert.ok(from.ok);
    return k.store.save({ kind: "note", text, origin: "inferred", sourceId: k.store.addSource(from.source), projectId: p }).id;
  };
  const one = await keep("c1", "The lawyer: your note says KEPT-SECRET-7.");
  assert.equal(closedNotes(k.store).size, 0);
  k.store.retract(secret, 1e9);
  const two = await (async () => { k.box.chat = "local"; const id = await keep("c2", "The lawyer, once more: KEPT-AGAIN-7."); k.box.chat = "tool:one"; return id; })();
  assert.deepEqual([...closedNotes(k.store)].sort(), [one, two], "also what was kept from an answer that had it in view");
  await k.ask("What about the lawyer?", { projectId: p, conversationId: "c3" });
  assert.doesNotMatch(k.last().all, /KEPT-|SECRET/);
  assert.doesNotMatch(JSON.stringify(runTool(k.store, "all", "search_record", { query: "lawyer" })), /KEPT-|SECRET/);
  assert.doesNotMatch(JSON.stringify(runTool(k.store, "all", "recent_items", {})), /KEPT-|SECRET/);
  assert.equal((runTool(k.store, "all", "read_item", { id: one }) as { isError: boolean }).isError, true);
  k.box.chat = "local"; await k.ask("What about the lawyer?", { projectId: p, conversationId: "c4" });
  assert.match(k.last().all, /KEPT-SECRET-7/, "the local AI is on this computer");
  k.store.close();
});

test("another app is told who wrote a note, and never what a conversation is called", async () => {
  const k = kit(), p = k.store.addProject("Harbour Cafe", "work"); k.note("My own words on the oven.", p);
  const turnId = await k.ask("Is my daughter's illness PRIVATE-TITLE serious?"), from = answerSource(k.store, keptFor(k.chat, k.store), { conversationId: "c1", turnId }); assert.ok(from.ok);
  const id = k.store.save({ kind: "commitment", text: "Buy the blue oven", origin: "inferred", sourceId: k.store.addSource(from.source), projectId: p }).id;
  const done = (markPromiseDone(k.store, id, 300).body as { item: { id: number; origin: string } }).item;
  assert.equal(done.origin, "inferred");
  const job = k.store.save({ kind: "note", text: "Three ovens compared", origin: "inferred", sourceId: k.store.addSource({ kind: "job", title: "Job: PRIVATE-JOB" }), projectId: p }).id;
  for (const [name, args] of [["search_record", { query: "oven ovens" }], ["recent_items", { project: p }], ["read_item", { id }], ["read_item", { id: job }]] as const) {
    const { text, structured } = runTool(k.store, "all", name, args) as { text: string; structured: any };
    assert.doesNotMatch(text + JSON.stringify(structured), /PRIVATE/, name);
    for (const i of structured.items ?? [structured.item]) assert.equal(i.writtenBy, i.id === id || i.id === done.id ? "Written by One and kept by the owner" : i.id === job ? "The result of a job, written by an AI" : "Said by the owner");
  }
  assert.match((runTool(k.store, "all", "read_item", { id }) as { text: string }).text, /^#\d+ · promise · Harbour Cafe · kept \S+ · Written by One and kept by the owner\n/);
  await k.ask("Is the blue oven done?", { conversationId: "c2" });
  assert.match(k.last().all, /Written by One and kept by the owner, today:\\n\[\d+\] \(fact, inferred\) Marked done: Buy the blue oven/);
  k.store.close();
});
