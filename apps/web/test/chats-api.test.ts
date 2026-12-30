// Kept conversations in the app: what is read, how it is put together with what only this device knows, and the words.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chatGroups, chatsApi, mergeSaid, NoSuchChat, readChat, readChatList, saidOf, STOPPED } from "../src/chats-api.ts";
import type { ChatLine, KeptTurn } from "../src/chats-api.ts";
import { chatLineWords, deleteWords, nameProblem } from "../src/chats-model.ts";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import { chatTooLongLine } from "../src/chat-status.ts";
import { addressShown } from "../src/link-words.ts";

const turn = (id: number, over: Partial<KeptTurn> = {}): KeptTurn => ({
  id, asked: `q${id}`, answer: `a${id}`, state: "done", problem: null, at: "2026-12-20T09:00:00.000Z", project: null, unseen: false, sources: [], used: [], ...over,
});
const note = (key: number): Said => ({ key, text: `note ${key}`, kind: "note", state: "kept" });
const question = (key: number, turnId?: number): Said => ({
  key, text: `q${key}`, kind: "note", state: "kept", asked: true, ...(turnId === undefined ? {} : { turnId }),
  answer: { text: "", sources: [], used: [], writing: true, error: null },
});

test("a kept conversation is read, and one with a part that makes no sense is refused whole", () => {
  const source = { n: 1, id: 4, kind: "note", text: "x", origin: "said", passage: null, at: "2026-12-20T09:00:00.000Z", source: { title: "Said", locator: null, kind: "conversation" } };
  const chat = readChat({ id: "c", title: "T", turns: [{ ...turn(1), closed: true, sources: [source], used: [1, "2"], by: { name: "Harbour", notes: false } }] })!;
  assert.deepEqual(chat.turns[0]!.used, [1]);
  assert.deepEqual(chat.turns[0]!.by, { name: "Harbour", notes: false });
  assert.equal(chat.turns[0]!.closed, true);
  assert.equal(saidOf(chat.turns[0]!, 1).closed, true);
  assert.equal(readChat({ id: "c", title: "T", turns: [{ ...turn(1), sources: [{ n: 0 }] }] }), null);
  assert.equal(readChat({ id: "c", title: "T", turns: [{ ...turn(1), state: "odd" }] }), null);
  assert.equal(readChat(null), null);
  assert.deepEqual(readChatList({ chats: [{ id: "c", title: "T", lastAt: "x", turns: 2, found: "" }] }), { chats: [{ id: "c", title: "T", lastAt: "x", turns: 2, found: null }], more: false });
  assert.equal(readChatList({ chats: [{ id: "../x", title: "T", lastAt: "x" }] }), null);
});

test("how a turn ended is said, and only when there is something to say", () => {
  assert.equal(saidOf(turn(1), 1).answer!.error, null);
  assert.equal(saidOf(turn(1, { state: "stopped" }), 1).answer!.error, null);
  assert.equal(saidOf(turn(1, { state: "stopped", answer: " " }), 1).answer!.error, STOPPED);
  assert.equal(saidOf(turn(1, { state: "failed", problem: "It broke." }), 1).answer!.error, "It broke.");
  assert.equal(saidOf(turn(1, { state: "writing" }), 1).answer!.writing, true);
  assert.equal(saidOf(turn(1, { project: { id: 2, name: "P" } }), 1).askedInProject, true);
});

test("notes and unsent questions keep their place when the kept conversation is read again", () => {
  let next = 100;
  const here = [note(1), question(2, 11), note(3), question(4, 12), question(5), note(6)];
  const merged = mergeSaid(here, [turn(11), turn(12), turn(13)], () => next++);
  assert.deepEqual(merged.map((s) => [s.key, s.turnId ?? null]), [[1, null], [2, 11], [3, null], [4, 12], [5, null], [6, null], [100, 13]]);
  assert.equal(merged[1]!.answer!.text, "a11");
  // A turn taken away for a new try leaves no gap, and what followed it stays.
  assert.deepEqual(mergeSaid(here, [turn(11)], () => next++).map((s) => s.key), [1, 2, 3, 5, 6]);
});

test("a question that got there before the line broke is not shown twice, and keeps its place", () => {
  let next = 100;
  const here = [question(1, 11), question(2), note(3)];
  const merged = mergeSaid(here, [turn(11), turn(12, { asked: "q2" })], () => next++);
  assert.deepEqual(merged.map((s) => [s.key, s.turnId ?? null]), [[1, 11], [2, 12], [3, null]]);
  // The same words asked twice are two questions, and it is the newer one whose number never came.
  assert.deepEqual(mergeSaid([question(1)], [turn(5, { asked: "q1" }), turn(6, { asked: "q1" })], () => next++).map((s) => [s.key, s.turnId]), [[100, 5], [1, 6]]);
  // One that was answered on this device before conversations were kept is not taken for it.
  const old: Said = { ...question(1), answer: { text: "from before", sources: [], used: [], writing: false, error: null } };
  const both = mergeSaid([old, { ...question(2), text: "q1" }], [turn(7, { asked: "q1" })], () => next++);
  assert.deepEqual(both.map((s) => [s.key, s.turnId ?? null, s.answer!.text]), [[1, null, "from before"], [2, 7, "a7"]]);
});

test("a turn that rests on a closed note is never on the device, and a copy that cannot be renewed is taken off", () => {
  const memory = new Map<string, string>();
  let full = false;
  const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error("full"); memory.set(k, v); }, removeItem: (k: string) => { memory.delete(k); } };
  const store = createChatStore(storage);
  store.set((s) => ({ ...s, said: [saidOf(turn(1), 1), saidOf(turn(2, { answer: "hush", closed: true }), 2)] }));
  assert.match([...memory.values()][0]!, /"a1"/);
  assert.doesNotMatch([...memory.values()][0]!, /hush/);
  // Words that stream in are shown at once and written with the next change.
  store.flow((s) => ({ ...s, said: [...s.said, saidOf(turn(3, { answer: "flowing" }), 3)] }));
  assert.equal(store.get().said.length, 3);
  assert.doesNotMatch([...memory.values()][0]!, /flowing/);
  const again = createChatStore(storage).get();
  assert.equal(again.partial, true, "so the rest is read from AGNTI, even when nothing is left on the device");
  full = true;
  store.set((s) => ({ ...s }));
  assert.equal(memory.size, 0);
});

test("an answer AGNTI goes on with is not called cut off when the app opens again", () => {
  const memory = new Map<string, string>();
  const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, v); }, removeItem: (k: string) => { memory.delete(k); } };
  const first = createChatStore(storage);
  first.set((s) => ({ ...s, said: [question(1, 11), question(2)] }));
  const again = createChatStore(storage).get().said;
  assert.equal(again[0]!.answer!.writing, true);
  assert.equal(again[0]!.answer!.error, null);
  assert.equal(again[1]!.answer!.writing, false);
  assert.match(again[1]!.answer!.error!, /cut off/);
});

test("another conversation takes the place of this one, on the device too", () => {
  const memory = new Map<string, string>();
  const store = createChatStore({ getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => { memory.set(k, v); }, removeItem: (k) => { memory.delete(k); } });
  const control = new AbortController();
  store.controls.set(1, control);
  store.show("other", [saidOf(turn(3), 1)], { id: 2, name: "P" });
  assert.equal(control.signal.aborted, true);
  assert.equal(store.get().conversationId, "other");
  assert.deepEqual(store.get().project, { id: 2, name: "P" });
  assert.match([...memory.values()][0]!, /"a3"/);
});

test("conversations stand under the day or month they were last used in", () => {
  const now = new Date(2026, 11, 29, 10);
  const at = (d: Date): ChatLine => ({ id: String(d.getTime()), title: "T", lastAt: d.toISOString(), turns: 1, found: null });
  const groups = chatGroups([at(new Date(2026, 11, 29, 9)), at(new Date(2026, 11, 29, 0, 1)), at(new Date(2026, 11, 28, 23, 59)), at(new Date(2026, 11, 24)), at(new Date(2026, 11, 2)), at(new Date(2026, 10, 30)), at(new Date(2025, 11, 30))], now);
  assert.deepEqual(groups.map((g) => [g.label, g.chats.length]), [["Today", 2], ["Yesterday", 1], ["The last seven days", 1], ["December", 1], ["November", 1], ["December 2025", 1]]);
  assert.equal(chatLineWords(at(new Date(2026, 11, 29, 9, 5)), now), "09:05 · 1 question");
  assert.equal(chatLineWords({ ...at(new Date(2026, 11, 2)), turns: 3 }, now), "the 2nd · 3 questions");
  assert.equal(chatLineWords({ ...at(now), found: "…words…" }, now), "…words…");
});

test("the calls carry the app's header, and a conversation that is gone is told apart from a failure", async () => {
  const real = globalThis.fetch;
  const seen: { path: string; init: RequestInit }[] = [];
  let reply = new Response(JSON.stringify({ chats: [], more: false }));
  globalThis.fetch = (async (path: string, init: RequestInit) => { seen.push({ path, init }); return reply; }) as typeof fetch;
  try {
    await chatsApi.list("a b&c", "2026-12-20T09:00:00.000Z");
    assert.equal(seen[0]!.path, "/api/chats?q=a+b%26c&before=2026-12-20T09%3A00%3A00.000Z");
    assert.equal((seen[0]!.init.headers as Record<string, string>)["X-AGNTI"], "1");
    reply = new Response(JSON.stringify({ error: "no such conversation" }), { status: 404 });
    await assert.rejects(chatsApi.open("x"), NoSuchChat);
    reply = new Response("broken", { status: 500 });
    await assert.rejects(chatsApi.remove("x"), (e: Error) => !(e instanceof NoSuchChat) && /^Something went wrong in AGNTI\. Try again/.test(e.message));
    reply = new Response("{}");
    await assert.rejects(chatsApi.open("x"), /could not be read/);
  } finally { globalThis.fetch = real; }
});

test("what is said before deleting, about a name, and about a question that is too long", () => {
  assert.match(deleteWords({ id: "c", title: "Roof", lastAt: "", turns: 1, found: null }), /“Roof” goes from every device.*A backup made before now still holds it\./);
  assert.equal(nameProblem(""), "Give it a name");
  assert.equal(nameProblem("🙂".repeat(120)), null);
  assert.equal(nameProblem("x".repeat(121)), "Keep the name to 120 characters");
  assert.equal(chatTooLongLine("x".repeat(8_000), 8_000, true), null);
  assert.equal(chatTooLongLine("x".repeat(9_000), 8_000, true), "9,000 characters. The local AI takes 8,000: choose another AI, or make it shorter.");
  assert.equal(chatTooLongLine("x".repeat(60_001), 60_000, false), "60,001 characters. The most is 60,000: make it shorter.");
});

test("beside a link stands the whole address it goes to, unless its words say so already", () => {
  const long = "https://example.com/a?note=the+key+is+under+the+mat";
  assert.equal(addressShown("the page", long), long);
  assert.equal(addressShown("example.com/a", "https://example.com/a"), "");
  assert.equal(addressShown("your bank", "https://elsewhere.example/"), "https://elsewhere.example/");
  assert.equal(addressShown("write", "mailto:a.b@example.com"), "a.b@example.com");
});
