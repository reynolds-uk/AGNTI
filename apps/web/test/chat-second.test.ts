// Who can be asked the same question too, what is said beside the answers, and an answer on its way to a note.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { anotherLabel, anotherLine, answersTo, insteadLabel, lessLine, limitSaid, onlyOne, othersFor, readOthers, readTold, shutWords, toldWords } from "../src/chat-second-model.ts";
import type { OtherAi } from "../src/chat-second-model.ts";
import { mergeSaid, readChat, saidOf } from "../src/chats-api.ts";
import type { KeptTurn } from "../src/chats-api.ts";
import { captureAnswerLines, captureRequestBody } from "../src/capture-model.ts";
import { askAnother } from "../src/chat-stream.ts";
import type { ChatEvent } from "../src/chat-stream.ts";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import { noteWords } from "../src/note-words.ts";
import { itemReaderView } from "../src/item-reader-model.ts";

const ai = (id: string, name: string, more: Partial<OtherAi> = {}): OtherAi => ({ id, name, notes: true, limit: 60_000, words: 200_000, pictures: true, web: false, ...more });
const LOCAL = ai("local", "Local AI", { limit: 8_000, words: 8_000 }), ONE = ai("tool:one", "One"), TWO = ai("tool:two", "Two", { web: true });
const turn = (id: number, more: Partial<KeptTurn> = {}): KeptTurn => ({ id, asked: "Which oven?", answer: "The small one.", state: "done", problem: null, at: "", project: null, unseen: false, sources: [], used: [], ai: "tool:one", by: { name: "One", notes: true }, ...more });
const second = (id: number, first: number, more: Partial<KeptTurn> = {}): KeptTurn => turn(id, { also: first, ai: "tool:two", by: { name: "Two", notes: false }, less: ["notes"], ...more });

test("those are offered that have not been asked and can take the question with all that went with it", () => {
  const all = [LOCAL, ONE, TWO];
  const ids = (answers: Said[]): string[] => othersFor(all, answers).map((a) => a.id);
  const first = saidOf(turn(1), 1);
  assert.deepEqual(ids([first]), ["local", "tool:two"]);
  assert.deepEqual(ids([first, saidOf(second(2, 1), 2)]), ["local"]);
  // One that failed keeps its place and its own Try again.
  assert.deepEqual(ids([first, saidOf(second(2, 1, { state: "failed", problem: "No." }), 2)]), ["local"]);
  assert.deepEqual(ids([saidOf(turn(1, { ai: "local", by: undefined }), 1)]), ["tool:one", "tool:two"]);
  assert.deepEqual(ids([{ ...first, text: "x".repeat(9_000) }]), ["tool:two"]);
  assert.deepEqual(ids([{ ...first, web: { id: "tool:one", name: "One" } }]), ["tool:two"]);
  assert.deepEqual(ids([{ ...first, turnId: undefined }]), [], "AGNTI does not know the question yet");
  assert.deepEqual(othersFor([ai("a", "A", { pictures: false })], [{ ...first, files: [{ n: 1, name: "a.png", picture: true }] }]), []);
});

test("one is named on the button, several and a file are asked about first, and it is said what goes", () => {
  assert.equal(anotherLabel([TWO], false), "Ask Two too");
  assert.equal(anotherLabel([LOCAL], false), "Ask the local AI too");
  for (const label of [anotherLabel([ONE, TWO], false), anotherLabel([TWO], true)]) assert.equal(label, "Ask another AI too");
  assert.equal(anotherLine({}), "It gets the same question, and not the answer you have.");
  assert.match(anotherLine({ files: [{ n: 1, name: "quote.pdf", picture: false }] }), /with quote\.pdf/);
  assert.match(anotherLine({ web: { id: "x", name: "X" } }), /on the web too, without your notes/);
});

test("it is said when the first AI was told more", () => {
  assert.equal(lessLine("One", []), null);
  assert.equal(lessLine("One", ["notes"]), "One could read them, so the two are not alike.");
  assert.equal(lessLine("One", ["mail", "calendar"]), "One was also told of your calendar and mail, so the two are not alike.");
  assert.equal(toldWords(["mail"]), "your mail");
  assert.deepEqual(readTold(["mail", "keys", 4]), ["mail"]);
  assert.deepEqual(readOthers([{ id: "a", name: "A" }, { id: "", name: "B" }, null]), [ai("a", "A", { limit: 0, words: 0, pictures: false })]);
});

test("a second opinion is read back with its place, and one on its way is not taken for the question itself", () => {
  const chat = readChat(JSON.parse(JSON.stringify({ id: "c", title: "t", turns: [turn(1), second(3, 1), turn(2, { asked: "And then?" })] })))!;
  let key = 10; const nextKey = (): number => ++key;
  const said = mergeSaid([], chat.turns, nextKey);
  assert.deepEqual(said.map((s) => s.also), [undefined, { first: 1, to: "tool:two", name: "Two" }, undefined]);
  assert.deepEqual(answersTo(said, said[0]!).map((s) => s.turnId), [1, 3]);
  assert.deepEqual(said[1]!.answer!.less, ["notes"]);
  // The line broke before its number came: it is the kept second opinion, and not the first question again.
  const waiting: Said = { ...saidOf(second(3, 1), 7), turnId: undefined, answer: { text: "", sources: [], used: [], writing: true, error: null } };
  const again = mergeSaid([{ ...saidOf(turn(1), 5) }, waiting], chat.turns, nextKey);
  assert.deepEqual(again.map((s) => s.key), [5, 7, again[2]!.key]);
  // And it is kept on the device whole.
  const held = new Map<string, string>(); const storage = { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => { held.set(k, v); } };
  createChatStore(storage).show("c1", said, null);
  assert.deepEqual(createChatStore(storage).get().said, JSON.parse(JSON.stringify(said)));
});

test("only the number of the answer and the AI are sent, and never the words of either", async () => {
  const was = globalThis.fetch; const sent: unknown[] = []; const heard: ChatEvent[] = [];
  globalThis.fetch = (async (_: unknown, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{"type":"turn","id":9,"unseen":false,"less":["notes"]}\n{"type":"by","id":"tool:two","name":"Two","notes":false}\n'); }) as typeof fetch;
  try { await askAnother("c1", 4, "tool:two", (e) => heard.push(e)); await askAnother("c1", 4, "tool:two", () => {}, undefined, 9); } finally { globalThis.fetch = was; }
  assert.deepEqual(sent, [{ conversationId: "c1", also: 4, to: "tool:two" }, { conversationId: "c1", also: 4, to: "tool:two", instead: 9 }]);
  assert.deepEqual(heard, [{ type: "turn", id: 9, unseen: false, less: ["notes"] }, { type: "by", id: "tool:two", name: "Two", notes: false }]);
});

test("an answer becomes the plain words of a note, without source numbers and marks", () => {
  assert.equal(noteWords("**Take the small one** [1], and *soon* [2, 3].\n\n## Why\n\n- It fits [1]\n- See [the shop](https://shop.example/a)\n\n1. Ring\n2. Pay", 3),
    "Take the small one, and soon.\n\nWhy\n\n- It fits\n- See the shop (https://shop.example/a)\n\n1. Ring\n2. Pay");
  assert.equal(noteWords("| Oven | Price |\n|---|---|\n| Small | £2,800 [1] |", 1), "Small, Price: £2,800");
  assert.equal(noteWords("```\na[1] = 2\n```", 1), "a[1] = 2");
  // An AI that was given no notes means its own numbers.
  assert.equal(noteWords("See [1].", 0), "See [1].");
});

test("a kept answer says who wrote it, who may read it, and goes with its place", () => {
  assert.deepEqual(captureAnswerLines({ by: "One", told: [], closed: false }), ["One wrote this, and the note will say so. Cut it to what matters."]);
  assert.match(captureAnswerLines({ by: "One", told: ["mail"], closed: false })[1]!, /told of your mail\. As a note, any AI that may read your notes can read this, unless you make it confidential/);
  assert.equal(captureAnswerLines({ by: "One", told: ["mail"], closed: true }).length, 1);
  const body = { text: "Take it", kind: "note" as const, projectId: null, projectName: "", from: { conversationId: "c1", turnId: 4 } };
  assert.deepEqual(captureRequestBody(body), { text: "Take it", kind: "note", from: { conversationId: "c1", turnId: 4 } });
  const sheet = readFileSync(fileURLToPath(new URL("../src/capture.tsx", import.meta.url)), "utf8");
  assert.match(sheet, /const keepOnDevice = initialDraft === undefined && answer === undefined;/, "the words of an answer are not written to the device as a draft");
  assert.match(sheet, /if \(!keepOnDevice\) return;\s*saveCaptureDraft\(draft\);/);
});

test("a note that was kept from an answer says an AI wrote it, and leads back to the conversation", () => {
  const source = { id: 1, kind: "conversation", title: "One, in “Which oven?”", locator: "/chat/c1", sourceDate: null, importedAt: "2026-12-29T10:00:00.000Z" };
  const view = itemReaderView({ item: { id: 2, kind: "note", text: "Take it", origin: "inferred", passage: null, importedAt: "2026-12-29T10:00:00.000Z", source } } as never);
  assert.deepEqual([view.source.originWords, view.source.chat, view.source.locator, view.source.title], ["An AI wrote it", "/chat/c1", null, "One, in “Which oven?”"]);
});

test("at a limit the AI that can answer now is offered by name, and one that is at its own limit stands last and says so", () => {
  const soon = new Date(Date.now() + 3_600_000), shutOne = ai("tool:two", "Two", { opens: soon.toISOString() });
  const first = { key: 1, text: "Which oven?", kind: "note", state: "kept", asked: true, turnId: 1, answer: { text: "", sources: [], used: [], writing: false, error: "One's limit is reached. It opens at 19:11.", by: { name: "One", notes: true, id: "tool:one" } } } as Said;
  const others = othersFor([shutOne, LOCAL], [first]);
  assert.deepEqual(others.map((a) => a.id), ["local", "tool:two"]);
  assert.equal(onlyOne(others)?.id, "local");
  assert.equal(insteadLabel(others), "Ask the local AI instead");
  assert.equal(insteadLabel([LOCAL, TWO]), "Ask another AI instead");
  assert.match(shutWords(shutOne), /^At its limit\. AGNTI tries it again (?:at|tomorrow at) \d\d:\d\d$/);
  assert.deepEqual([limitSaid(first.answer!.error), limitSaid("One says a limit has been reached. Try again later."), limitSaid("One could not be reached."), limitSaid(null)], [true, true, false, false]);
  assert.equal(readOthers([{ id: "a", name: "A", opens: "soon" }])[0]!.opens, undefined);
});
