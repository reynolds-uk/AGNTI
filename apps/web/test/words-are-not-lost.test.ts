// What was typed is not lost by another screen, a closed app or a session that was ended on another device, and the device keeps
// nothing of it past a sign-out.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { CHAT_BOX_KEY, leaveChatBox, readChatBox, writeChatBox } from "../src/chat-box.ts";
import type { Said } from "../src/chat-store.ts";
import { forgetWords, heldWords, holdWords, wordsHeld } from "../src/typed-words.ts";

const device = () => { const items = new Map<string, string>(); return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v); }, removeItem: (k: string) => { items.delete(k); } }; };
const asked = (key: number, text: string, more: Partial<Said> = {}): Said => ({ key, text, kind: "note", state: "kept", asked: true, answer: { text: "", sources: [], used: [], writing: true, error: null }, ...more });
beforeEach(forgetWords);

test("what is in Chat's box is there again, in this page and in the next one", () => {
  const d = device();
  writeChatBox({ text: "When does the lease end?", kind: null }, d);
  assert.equal(readChatBox(d).text, "When does the lease end?");
  forgetWords();
  assert.equal(readChatBox(d).text, "When does the lease end?");
  writeChatBox({ text: "Ring the glazier", kind: "commitment" }, d);
  forgetWords();
  assert.deepEqual(readChatBox(d), { text: "Ring the glazier", kind: "commitment" });
  writeChatBox({ text: "  ", kind: null }, d);
  assert.equal(d.items.has(CHAT_BOX_KEY), false);
  assert.equal(wordsHeld(), false);
});

test("a session that ends takes the box off the device, and the open page gives back what was typed and what was on its way", () => {
  const d = device();
  writeChatBox({ text: "And the deposit?", kind: null }, d);
  leaveChatBox([asked(1, "Already answered", { turnId: 4 }), asked(2, "When does the lease end?"), { key: 3, text: "A note that was not kept", kind: "note", state: "failed" }, { key: 4, text: "A kept note", kind: "note", state: "kept" }], d);
  assert.equal(d.items.size, 0);
  assert.equal(wordsHeld(), true);
  assert.equal(readChatBox(d).text, "And the deposit?\n\nWhen does the lease end?\n\nA note that was not kept");
  // Told twice, as when several calls fail together.
  leaveChatBox([], d);
  assert.match(readChatBox(d).text, /lease end/);
  forgetWords();
  assert.equal(readChatBox(d).text, "");
});

test("a note on its way comes back as the kind it was", () => {
  leaveChatBox([{ key: 1, text: "Open on the 9th", kind: "decision", state: "sending" }], device());
  assert.deepEqual(readChatBox(null), { text: "Open on the 9th", kind: "decision" });
});

test("broken or blocked storage costs nothing but the next page", () => {
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); } };
  writeChatBox({ text: "Still here", kind: null }, blocked);
  assert.equal(readChatBox(blocked).text, "Still here");
  forgetWords();
  const d = device(); d.items.set(CHAT_BOX_KEY, "{not json");
  assert.deepEqual(readChatBox(d), { text: "", kind: null });
});

test("blank words are let go of", () => {
  holdWords("correct:3", "New words");
  assert.equal(heldWords("correct:3"), "New words");
  holdWords("correct:3", " \n");
  assert.equal(wordsHeld(), false);
});

test("a question on its way about a mail comes back with the mail", () => {
  forgetWords();
  leaveChatBox([{ key: 1, text: "Draft an answer to Ann", kind: "note", state: "kept", asked: true, picked: { kind: "mail", id: "mail-ab12" } }], device());
  assert.deepEqual(readChatBox(null).picked, { kind: "mail", id: "mail-ab12", words: "Draft an answer to Ann" });
  forgetWords();
});
