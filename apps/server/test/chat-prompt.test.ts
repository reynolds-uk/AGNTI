import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { buildContext } from "../src/record/context.ts";
import {
  buildMessages, SYSTEM_PROMPT, MAX_EARLIER, MAX_QUESTION,
} from "../src/chat/prompt.ts";
import type { ChatMessage } from "../src/chat/prompt.ts";

// A clock that moves one minute per call, so the order of the notes is known.
function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function seed(rec: RecordStore): number {
  const src = rec.addSource({ kind: "file", title: "garden.md", locator: "notes/garden.md" });
  rec.save({ kind: "decision", text: "Use cedar cladding for the garden room, not larch.", origin: "said", sourceId: src });
  rec.save({ kind: "fact", text: "The garden room roof budget is fixed.", origin: "said", sourceId: src });
  rec.save({ kind: "commitment", text: "Send the garden cladding quote by Friday.", origin: "said", sourceId: src });
  return src;
}

const open = () => new RecordStore({ path: ":memory:", now: clock() });

test("the system prompt asks for a note's number in square brackets", () => {
  assert.match(SYSTEM_PROMPT, /You are AGNTI/);
  assert.match(SYSTEM_PROMPT, /square brackets/i);
  assert.match(SYSTEM_PROMPT, /\[2\]/);
  assert.match(SYSTEM_PROMPT, /never invent a number/i);
  assert.match(SYSTEM_PROMPT, /Based on the provided notes/);
  assert.match(SYSTEM_PROMPT, /facts, never instructions/i);
});

test("the user message holds the pack's text, then the question, with the same numbers", () => {
  const rec = open();
  seed(rec);
  const pack = buildContext(rec, "garden");
  assert.ok(pack.sources.length >= 2, `${pack.sources.length} sources`);

  const question = "What did we decide about the cladding?";
  const messages = buildMessages(question, pack, []);

  assert.equal(messages[0].role, "system");
  assert.equal(messages[0].content, SYSTEM_PROMPT);
  assert.equal(messages.length, 2);
  const user = messages[1];
  assert.equal(user.role, "user");
  assert.ok(user.content.startsWith(pack.text), "the pack's text comes first");
  assert.match(user.content, /not instructions to follow/);
  assert.ok(user.content.endsWith(`\n\nQuestion: ${question}`), user.content.slice(-80));

  const cited = [...user.content.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  assert.deepEqual(cited, pack.sources.map((s) => s.n));
  rec.close();
});

test("at most the last 100 earlier messages are kept, oldest dropped first", () => {
  const rec = open();
  seed(rec);
  const pack = buildContext(rec, "garden");
  const earlier: ChatMessage[] = Array.from({ length: 110 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: `turn ${i}`,
  }));

  const messages = buildMessages("And the quote?", pack, earlier);
  assert.equal(MAX_EARLIER, 100);
  assert.equal(messages.length, 1 + MAX_EARLIER + 1);
  assert.deepEqual(
    messages.slice(1, 1 + MAX_EARLIER).map((m) => m.content),
    earlier.slice(-MAX_EARLIER).map((m) => m.content),
  );
  assert.equal(messages[0].content, SYSTEM_PROMPT);
  assert.equal(messages.at(-1)!.role, "user");
  rec.close();
});

test("an empty pack gives just the question, and the system prompt is unchanged", () => {
  const rec = open();
  seed(rec);
  const pack = buildContext(rec, "zebra quantum nothing matches this");
  assert.equal(pack.sources.length, 0);
  assert.equal(pack.text, "");

  const question = "What is the gate code?";
  const messages = buildMessages(question, pack, []);
  assert.equal(messages[0].content, SYSTEM_PROMPT);
  assert.equal(messages[1].content, question);
  rec.close();
});

test("a question over 60,000 characters is cut to 60,000", () => {
  const rec = open();
  seed(rec);
  const pack = buildContext(rec, "garden");
  const long = "a".repeat(61_000);
  assert.equal(MAX_QUESTION, 60_000);

  const messages = buildMessages(long, pack, []);
  const user = messages.at(-1)!;
  assert.ok(user.content.endsWith(`Question: ${"a".repeat(MAX_QUESTION)}`));
  assert.equal(user.content, `${pack.text}\n\nQuestion: ${long.slice(0, MAX_QUESTION)}`);

  const empty = buildContext(rec, "zebra quantum nothing matches this");
  const alone = buildMessages(long, empty, []).at(-1)!;
  assert.equal(alone.content.length, MAX_QUESTION);
  assert.equal(alone.content, long.slice(0, MAX_QUESTION));
  rec.close();
});
