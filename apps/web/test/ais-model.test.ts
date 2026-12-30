import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readAis } from "../src/ais-api.ts";
import { aiUsable, chatLine, costSentence, matchModels, notesSentence, offersSignIn, triedWords } from "../src/ais-model.ts";
import { FIRST_DAY, LOCAL, MANY, states } from "../src/gallery/ais-data.ts";
import { fetchChatStatus } from "../src/chat-status.ts";
import { takeEvents } from "../src/chat-stream.ts";

test("a reply that is not one is refused, and doubt about the notes is never shown as private", () => {
  assert.deepEqual(readAis(JSON.parse(JSON.stringify(MANY))), MANY);
  for (const bad of [null, {}, { chat: "local" }, { chat: "local", ais: [{ id: "x" }] }, { chat: "local", ais: [{ ...LOCAL, state: "new" }] }]) assert.equal(readAis(bad), null);
  const doubt = readAis({ ...MANY, ais: [{ ...MANY.ais[1], notes: "maybe", outside: 1 }] })!.ais[0];
  assert.equal(doubt.notes, true);
  assert.equal(doubt.outside, true);
});

test("Everyday chat says who answers and what it may see", () => {
  assert.equal(chatLine(MANY), "Northlight, can't see your notes");
  assert.equal(chatLine({ ...MANY, chat: "gone" }), "Nobody yet. Choose one.");
  assert.equal(chatLine({ ...FIRST_DAY, ais: FIRST_DAY.ais.map((a) => ({ ...a, state: "off" as const })) }), "Nobody yet. Choose one.");
  assert.match(notesSentence({ ...MANY.ais[1], notes: true }), /confidential never are/);
  assert.match(costSentence({ ...MANY.ais[1], billed: "use" }), /bills you for each use/);
});

test("only an AI that could answer can be chosen", () => {
  assert.deepEqual(MANY.ais.filter(aiUsable).map((a) => a.name), ["Local AI", "Northlight", "Saltmarsh"]);
});

test("models are found by any of their words, with the one in use on top", () => {
  assert.deepEqual(matchModels(["a-large", "b-small", "c-large"], "", "c-large").shown, ["c-large", "a-large", "b-small"]);
  assert.deepEqual(matchModels(["a-large", "b-small", "c-large"], "LARGE c").shown, ["c-large"]);
  assert.equal(matchModels(Array.from({ length: 100 }, (_, i) => `m${i}`), "").more, 40);
});

test("what was tried is said in seconds, or in the reason", () => {
  assert.equal(triedWords({ at: "", ok: true, ms: 2140, words: "" }), "It answered in 2.1 seconds.");
  assert.equal(triedWords({ at: "", ok: true, ms: 14_600, words: "" }), "It answered in 15 seconds.");
  assert.equal(triedWords({ at: "", ok: false, ms: null, words: "It refused the key." }), "It refused the key.");
});

test("Chat learns who answers from its status and from each answer", async () => {
  const status = await fetchChatStatus((async () => new Response(JSON.stringify({ on: true, model: "m", ai: { name: "Northlight" } }), { status: 200 })) as typeof fetch);
  assert.deepEqual(status, { on: true, model: "m", ai: { name: "Northlight", outside: true, notes: true } });
  assert.deepEqual(takeEvents('{"type":"by","name":"Northlight","outside":true,"notes":false}\n').events, [{ type: "by", name: "Northlight", notes: false }]);
});

test("the gallery's states are all different", () => {
  assert.equal(new Set(states.map((s) => s.state)).size, states.length);
});

test("the wider area a button is pressed by is placed from that button, on every screen", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.btn \{ position: relative; \}/);
  assert.match(css, /\.btn::before \{ content: ''; position: absolute; inset: -4px; \}/);
});

test("a tool that cannot say whether it is signed in shows how to, until it has answered", () => {
  const command = { how: "command", command: "tool login" } as const, code = { how: "code" } as const;
  for (const state of ["untried", "failing", "sign-in"] as const) assert.equal(offersSignIn({ state, signIn: command }), true, state);
  for (const state of ["ready", "not-installed", "off", "needs-model"] as const) assert.equal(offersSignIn({ state, signIn: command }), false, state);
  assert.deepEqual([offersSignIn({ state: "sign-in", signIn: code }), offersSignIn({ state: "untried", signIn: code }), offersSignIn({ state: "sign-in", signIn: null })], [true, false, false]);
});
