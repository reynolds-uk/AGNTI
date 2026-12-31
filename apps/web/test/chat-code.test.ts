// A question about a project's code, on the screen: whose code, who is shown it, and what is said before it goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BuildingView } from "../src/building-model.ts";
import { codeAgain, codeAis, codeBy, codeLine, codeLook, codeWhy, projectOfCode } from "../src/chat-code-model.ts";
import { othersFor } from "../src/chat-second-model.ts";
import type { ChatStatus } from "../src/chat-status.ts";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import { askChat } from "../src/chat-stream.ts";
import { mergeSaid, readChat } from "../src/chats-api.ts";

const ai = (id: string, name: string, code = true, notes = true) => ({ id, name, notes, limit: 60_000, words: 200_000, pictures: true, web: false, ...(code ? { code } : {}) });
const status = (id: string): ChatStatus => ({ on: true, id, model: "m", ai: { name: id === "tool:strong" ? "Strong" : "Plain", outside: true, notes: true }, ais: [ai("tool:strong", "Strong"), ai("tool:shy", "Shy", true, false), ai("tool:plain", "Plain", false), ai("tool:shut", "Shut")] });
const shop = { id: 1, name: "Shop" }, blog = { id: 2, name: "Blog" };
const view = (...projects: { id: number; name: string }[]): Pick<BuildingView, "code" | "ais"> => ({
  code: projects.map((project) => ({ project, repo: `you/${project.name.toLowerCase()}`, branch: "main", private: true, checks: null })),
  ais: [["tool:strong", null], ["tool:shy", null], ["tool:shut", "It is signed out."], ["tool:maker", null]].map(([id, why]) => ({ id: id!, name: id!, company: "", model: null, why: why ?? null })),
});

test("only an AI that answers questions and can be kept to the code reads it, and what it is shown is said first", () => {
  assert.deepEqual(codeAis(status("tool:strong"), view(shop)).map((a) => a.id), ["tool:strong", "tool:shy"], "not one that only builds, nor one that can't just now");
  const ready = codeLook(status("tool:strong"), view(shop), shop, null);
  assert.equal(codeLine(ready), "Strong is shown the code of you/shop and your notes on this project. It changes nothing.");
  assert.equal(codeWhy(ready), null);
  assert.match(codeLine(codeLook(status("tool:strong"), view(shop), shop, "tool:shy")), /^Shy is shown the code of you\/shop, and none of your notes\./);
  const offer = codeLook(status("tool:plain"), view(shop), shop, null);
  assert.deepEqual([offer.kind, codeWhy(offer)], ["offer", "Choose who reads the code, or turn Code off"]);
  assert.equal(codeBy("Shy", false), "Shy, from the project's code, without your notes");
});

test("nothing is sent until it is known whose code it is", () => {
  assert.deepEqual(projectOfCode(view(shop), null), shop, "the only one there is");
  assert.equal(projectOfCode(view(shop, blog), null), null);
  const which = codeLook(status("tool:strong"), view(shop, blog), null, null);
  assert.deepEqual([which.kind === "which" && which.others, codeLine(which)], [[shop, blog], "Whose code is it about?"]);
  for (const look of [which, codeLook(status("tool:strong"), view(shop), blog, null), codeLook(status("tool:strong"), view(), null, null), codeLook(null, view(shop), shop, null), codeLook(status("tool:strong"), null, shop, null)]) assert.notEqual(codeWhy(look), null, look.kind);
  assert.equal(codeLine(codeLook(status("tool:strong"), view(shop), blog, null)), "Blog has no code here yet.");
});

test("tried again it goes to the same AI and to no other", () => {
  assert.deepEqual(codeAgain(status("tool:plain"), view(shop), { id: "tool:shy", name: "Shy" }), { id: "tool:shy", name: "Shy" });
  assert.equal(codeAgain(status("tool:plain"), view(shop), { id: "tool:shut", name: "Shut" }), null);
});

test("Code is sent with who was named, is remembered with the conversation, and is never on beside Web", async () => {
  const sent: any[] = [], was = globalThis.fetch;
  globalThis.fetch = (async (_: unknown, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{"type":"done","used":[]}\n', { status: 200 }); }) as typeof fetch;
  try { await askChat("q", "c", () => {}, undefined, 1, undefined, undefined, "tool:strong", false, undefined, true); } finally { globalThis.fetch = was; }
  assert.deepEqual(sent, [{ question: "q", conversationId: "c", code: true, to: "tool:strong", projectId: 1 }]);
  const kept = new Map<string, string>(), storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  const store = createChatStore(storage);
  store.set((s) => ({ ...s, code: true, project: shop }));
  assert.deepEqual([createChatStore(storage).get().code, createChatStore(storage).get().web], [true, undefined]);
  const turn = { id: 3, asked: "q", answer: "a", state: "done", problem: null, at: "", project: shop, unseen: false, sources: [], used: [], ai: "tool:strong", by: { name: "Strong", notes: true, code: true, id: "tool:strong" } };
  const said = mergeSaid([], readChat({ id: "c", title: "t", turns: [turn] })!.turns, () => 1);
  assert.deepEqual(said[0]!.code, { id: "tool:strong", name: "Strong" });
  store.show("other", [], null);
  assert.equal(store.get().code, undefined);
  store.show("c", said, shop);
  assert.deepEqual([store.get().code, store.get().web], [true, undefined], "as its last question was");
});

test("a second opinion on the code is asked only of an AI that can read it", () => {
  const s = status("tool:strong");
  assert.ok(s.on === true);
  const first: Said = { key: 1, text: "q", kind: "note", state: "kept", asked: true, turnId: 3, code: { id: "tool:strong", name: "Strong" }, answer: { text: "a", sources: [], used: [], writing: false, error: null, by: { name: "Strong", notes: true, id: "tool:strong" } } };
  assert.deepEqual(othersFor(s.ais!, [first]).map((a) => a.id), ["tool:shy", "tool:shut"]);
});
