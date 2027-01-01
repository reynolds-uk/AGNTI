import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readAis } from "../src/ais-api.ts";
import { markLetters, aiState, aiUsable, aloneWords, chatLine, costSentence, endsWords, factLines, matchModels, notesSentence, offersSignIn, triedWords } from "../src/ais-model.ts";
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

test("what a plan's rules say is said as far as it goes, and silence is never a yes", () => {
  const rule = (is: "yes" | "no" | "limited" | "not-said", words = "") => ({ is, words, page: null });
  assert.equal(aloneWords("Harbour", rule("not-said")), "Harbour does not say. That is for you to judge before you give it a standing job.");
  assert.equal(aloneWords("Harbour", rule("no", "Someone must be there.")), "Not allowed, so AGNTI gives it nothing to do by itself. Someone must be there.");
  const facts = MANY.ais.find((a) => a.facts !== undefined)!.facts!;
  assert.deepEqual(factLines("Harbour", { ...facts, gives: "", data: null }).map(([n]) => n), ["Price", "When it starts again", "When it is used up", "Work with nobody there", "Work for a business"]);
});

test("a model that ends says when, and what its maker names instead", () => {
  const now = new Date(2026, 11, 30);
  assert.match(endsWords("steady", { on: "2027-01-23", instead: ["northlight/deep"], page: null }, now), /^steady ends on .*23rd.* Its maker names deep instead\.$/);
  assert.match(endsWords("steady", { on: "2026-10-23", instead: [], page: null }, now), /^steady ended on .* Choose another model\.$/);
});

test("an AI at its limit is not called ready, and says when it is tried again", () => {
  const now = new Date(2026, 11, 30, 18, 50), until = (d: Date) => ({ ...MANY.ais[1], state: "ready" as const, resting: { since: now.toISOString(), until: d.toISOString() } });
  assert.deepEqual(aiState(until(new Date(2026, 11, 30, 19, 45)), now), { words: "At its limit. Next try 19:45", tone: "attention" });
  assert.equal(aiState(until(new Date(2027, 0, 4, 0, 5)), now).words, "At its limit. Next try 4th January");
  assert.equal(aiState(until(new Date(2026, 11, 30, 18, 0)), now).words, "Was at its limit");
});

test("two AIs whose names begin alike have different letters in the lists", () => {
  for (const [name, letters] of [["MoonTalk", "MT"], ["Marble", "Ma"], ["River AI", "RA"], ["my own", "My"], ["+", "+"], ["", ""]] as const) assert.equal(markLetters(name), letters, name);
});
