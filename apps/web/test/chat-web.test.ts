// Looking on the web from Chat: who does it, what is said about it, and what the answer's pages are called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pagesIn, webAgain, webBy, webLine, webLook, webWhy } from "../src/chat-web-model.ts";
import { fetchChatStatus } from "../src/chat-status.ts";
import type { ChatStatus } from "../src/chat-status.ts";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import { mergeSaid, readChat } from "../src/chats-api.ts";
import { askChat } from "../src/chat-stream.ts";
import { addressShown } from "../src/link-words.ts";

const strong = { id: "tool:strong", name: "Strong", limit: 60_000 };
const status = (id: string, web = [strong]): ChatStatus => ({ on: true, id, model: "m", ai: { name: id === strong.id ? "Strong" : "Plain", outside: true, notes: true }, web });

test("the one that answers looks, and another only once the owner named it", () => {
  assert.deepEqual(webLook(status("tool:strong"), null), { kind: "ready", by: strong });
  const offer = webLook(status("tool:plain"), null);
  assert.deepEqual(offer, { kind: "offer", chosen: "Plain", others: [strong] });
  assert.equal(webWhy(offer), "Choose who looks on the web, or turn Web off");
  assert.deepEqual(webLook(status("tool:plain"), "tool:strong"), { kind: "ready", by: strong });
  assert.equal(webLook(status("tool:plain"), "tool:gone").kind, "offer");
});

test("nothing can be sent while it is not known who looks, and nothing is promised", () => {
  for (const s of [null, { on: "unknown", reason: "" } as ChatStatus, { on: false, reason: "" } as ChatStatus]) assert.notEqual(webWhy(webLook(s, "tool:strong")), null);
  assert.match(webWhy(webLook(status("tool:plain", []), null))!, /None of your AIs can look on the web/);
});

test("before and after, it says that the notes stay here, and in a project its name too", () => {
  const look = webLook(status("tool:strong"), null);
  assert.equal(webLine(look, false), "Strong looks on the web, without your notes.");
  assert.equal(webLine(look, true), "Strong looks on the web, without your notes or this project's name.");
  assert.equal(webBy("Strong", false), "Strong, on the web, without your notes");
  assert.equal(webBy("Strong", true), "Strong, on the web, without your notes or this project's name");
});

test("a new try goes to who answers now, or to the one it went to, or nowhere", () => {
  const other = { id: "tool:other", name: "Other" };
  assert.deepEqual(webAgain(status("tool:strong", [strong, other]), other), { id: "tool:strong", name: "Strong" });
  assert.deepEqual(webAgain(status("tool:plain", [strong, other]), other), other);
  assert.equal(webAgain(status("tool:plain", [strong]), other), null);
  assert.deepEqual(webAgain(null, other), other);
});

test("AGNTI's own list of who can look is read with care", async () => {
  const reply = (web: unknown) => fetchChatStatus((async () => new Response(JSON.stringify({ on: true, id: "local", model: "m", web }))) as typeof fetch);
  assert.deepEqual(await reply([strong, { id: 1 }, null, "x"]), { on: true, id: "local", model: "m", web: [strong] });
  assert.deepEqual(await reply("yes"), { on: true, id: "local", model: "m" });
});

test("what is sent says web and names the AI, and without the web says neither", async () => {
  const real = globalThis.fetch;
  const sent: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_: unknown, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(""); }) as typeof fetch;
  try {
    await askChat("q", "c", () => {}, undefined, 4, undefined, undefined, "tool:strong", true);
    await askChat("q", "c", () => {}, undefined, null, undefined, undefined, "tool:strong");
  } finally { globalThis.fetch = real; }
  assert.deepEqual(sent, [{ question: "q", conversationId: "c", web: true, to: "tool:strong", projectId: 4 }, { question: "q", conversationId: "c" }]);
});

const asked = (key: number, web: boolean, more: Partial<Said> = {}): Said => ({ key, text: "q", kind: "note", state: "kept", asked: true, answer: { text: "a", sources: [], used: [], writing: false, error: null }, ...(web ? { web: { id: "tool:strong", name: "Strong" } } : {}), ...more });

test("the switch stays with its conversation, survives a closed app, and a new conversation starts with it off", () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  const store = createChatStore(storage);
  const first = store.get().conversationId;
  assert.equal(store.get().web, undefined);
  store.set((s) => ({ ...s, web: true }));
  assert.equal(createChatStore(storage).get().web, true);
  store.newConversation();
  assert.equal(store.get().web, undefined);
  store.show(first, [asked(1, false)], null);
  assert.equal(store.get().web, true, "as it was left here, whatever was asked last");
  store.show("elsewhere", [asked(1, false), asked(2, true)], null);
  assert.equal(store.get().web, true, "left on another device: as the last question was");
  store.show("elsewhere-2", [asked(1, true), asked(2, false)], null);
  assert.equal(store.get().web, undefined);
  store.show("standing-1", [asked(1, true)], null);
  assert.equal(store.get().web, undefined, "nobody turned it on for a standing job");
});

test("a turn from AGNTI says that it was looked up, also on another device and while it is written", () => {
  const turn = { id: 3, asked: "q", answer: "", state: "writing", problem: null, at: "", project: null, unseen: false, sources: [], used: [], by: { name: "Strong", notes: false, web: true, id: "tool:strong" } };
  const chat = readChat({ id: "c", title: "t", turns: [turn] })!;
  // The same words were asked here twice: once of the notes, once of the web. The kept one is the second.
  const waiting = { text: "", sources: [], used: [], writing: true, error: null };
  const merged = mergeSaid([asked(1, false, { answer: { ...waiting, writing: false, error: "lost" } }), asked(2, true, { answer: waiting })], chat.turns, () => 9);
  assert.deepEqual(merged.map((s) => [s.key, s.turnId, s.web?.id]), [[2, 3, "tool:strong"], [1, undefined, undefined]].reverse());
  assert.deepEqual(merged.find((s) => s.turnId === 3)!.answer!.by, { name: "Strong", notes: false });
});

test("the pages of an answer, each once, in order, by the name the answer gave", () => {
  const pages = pagesIn([
    "Prices fell ([its menu](https://www.example.com/menu)). See https://example.org/a/b?c=1.",
    "", "- [1](https://example.net/x)", "- again [menu](https://www.example.com/menu/#top)", "",
    "| a | b |", "|---|---|", "| [In a table](https://example.edu/t) | x |", "",
    "```", "https://not.example/code", "```", "`https://not.example/ticks`", "[mail](mailto:a@example.com) [bad](javascript:alert(1))",
  ].join("\n"));
  assert.deepEqual(pages.map((p) => [p.name, p.site, p.rest]), [
    ["its menu", "example.com", "/menu"], ["example.org", "example.org", "/a/b?c=1"], ["example.net", "example.net", "/x"], ["In a table", "example.edu", "/t"],
  ]);
  assert.deepEqual(pagesIn("Nothing was found."), []);
});

test("in a web answer the site stands beside a link; one that leads on to elsewhere is shown whole", () => {
  assert.equal(addressShown("its menu", "https://www.example.com/a/very/long/one?x=1", true), "example.com");
  assert.equal(addressShown("example.com", "https://www.example.com/a", true), "");
  assert.equal(addressShown("example.com.au", "https://example.com/a", true), "example.com", "another place, by its look the same");
  for (const on of ["https://example.com/go?to=https://bad.example", "https://example.com/go?to=https%3A%2F%2Fbad.example", "https://example.com//bad.example/x"]) assert.equal(addressShown("menu", on, true), on);
  assert.equal(addressShown("its menu", "https://example.com/a?x=1"), "https://example.com/a?x=1", "with notes in play, always the whole of it");
});
