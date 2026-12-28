import { test } from "node:test";
import assert from "node:assert/strict";
import { Turns } from "../src/chat/turns.ts";

function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    advance(ms: number) {
      t += ms;
    },
  };
}

const limits = { maxTurns: 8, idleMs: 60_000, maxConversations: 4 };

test("an empty conversation holds no turns", () => {
  const turns = new Turns(limits);
  assert.deepEqual(turns.get("empty-chat"), []);
});

test("a turn with empty text is kept as an empty string", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "user", content: "" });
  assert.deepEqual(turns.get("chat-1"), [{ role: "user", content: "" }]);
});

test("a conversation id of 64 characters is accepted and 65 is refused", () => {
  const turns = new Turns(limits);
  const longest = "a".repeat(64);
  const tooLong = "a".repeat(65);
  turns.add(longest, { role: "user", content: "at the edge" });
  assert.deepEqual(turns.get(longest), [{ role: "user", content: "at the edge" }]);
  assert.throws(() => turns.get(tooLong), /conversation id/);
  assert.throws(() => turns.add(tooLong, { role: "user", content: "over" }), /conversation id/);
  assert.throws(() => turns.forget(tooLong), /conversation id/);
});

// Fault: malformed turns used to be stored or crash with a TypeError instead of a plain error.
test("an unknown role is refused with a plain error", () => {
  const turns = new Turns(limits);
  for (const role of ["system", "tool", "", "USER", "constructor", "__proto__"]) {
    assert.throws(
      () => turns.add("chat-1", { role, content: "hi" } as never),
      /turn must have a role/,
      String(role),
    );
  }
  assert.deepEqual(turns.get("chat-1"), []);
});

test("a turn that is not a plain object is refused with a plain error", () => {
  const turns = new Turns(limits);
  for (const bad of [null, undefined, "hi", 42, true, ["user", "hi"]]) {
    assert.throws(() => turns.add("chat-1", bad as never), /turn must have a role/);
  }
  assert.deepEqual(turns.get("chat-1"), []);
});

test("missing fields or wrong content types are refused with a plain error", () => {
  const turns = new Turns(limits);
  const bad = [
    {},
    { role: "user" },
    { content: "hi" },
    { role: "assistant" },
    { role: "user", content: undefined },
    { role: "user", content: null },
    { role: "user", content: 42 },
    { role: "assistant", content: { text: "hi" } },
  ];
  for (const turn of bad) {
    assert.throws(() => turns.add("chat-1", turn as never), /turn must have a role/);
  }
  assert.deepEqual(turns.get("chat-1"), []);
});

test("wrong types for conversation ids are refused with a plain error", () => {
  const turns = new Turns(limits);
  for (const id of [null, undefined, 42, true, {}, [], Symbol("id")]) {
    assert.throws(() => turns.get(id as never), /conversation id/);
    assert.throws(() => turns.add(id as never, { role: "user", content: "hi" }), /conversation id/);
    assert.throws(() => turns.forget(id as never), /conversation id/);
  }
});

test("text with quotes, emoji and non-English letters survives unchanged", () => {
  const turns = new Turns(limits);
  const text = `He said "don't" — café, 日本語, 😀 and \`code [1]\``;
  turns.add("chat-1", { role: "user", content: text });
  assert.deepEqual(turns.get("chat-1"), [{ role: "user", content: text }]);
});

test("names such as toString and __proto__ do not confuse the key map", () => {
  const turns = new Turns(limits);
  turns.add("toString", { role: "user", content: "t" });
  turns.add("constructor", { role: "assistant", content: "c" });
  assert.deepEqual(turns.get("toString"), [{ role: "user", content: "t" }]);
  assert.deepEqual(turns.get("constructor"), [{ role: "assistant", content: "c" }]);
  assert.throws(() => turns.add("__proto__", { role: "user", content: "p" }), /conversation id/);
  assert.throws(() => turns.get("__proto__"), /conversation id/);
  assert.deepEqual(turns.get("toString"), [{ role: "user", content: "t" }]);
  assert.deepEqual(turns.get("constructor"), [{ role: "assistant", content: "c" }]);
});

test("repeated calls give the same answer without sharing arrays", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "assistant", content: "ok [1]" });
  const first = turns.get("chat-1");
  const second = turns.get("chat-1");
  assert.deepEqual(first, [{ role: "assistant", content: "ok" }]);
  assert.deepEqual(second, [{ role: "assistant", content: "ok" }]);
  assert.notEqual(first, second);
  assert.notEqual(first[0], second[0]);
});

test("a limit of zero turns keeps nothing", () => {
  const turns = new Turns({ ...limits, maxTurns: 0 });
  turns.add("chat-1", { role: "user", content: "dropped" });
  assert.deepEqual(turns.get("chat-1"), []);
});

test("a limit of 2,000 turns keeps the newest 2,000", () => {
  const turns = new Turns({ ...limits, maxTurns: 2_000 });
  for (let i = 0; i < 2_001; i++) {
    turns.add("chat-1", { role: i % 2 === 0 ? "user" : "assistant", content: `turn ${i}` });
  }
  const kept = turns.get("chat-1");
  assert.equal(kept.length, 2_000);
  assert.deepEqual(kept[0], { role: "assistant", content: "turn 1" });
  assert.deepEqual(kept[1_999], { role: "user", content: "turn 2000" });
});

test("two turns added at one time stay in order", () => {
  const c = clock();
  const turns = new Turns({ ...limits, now: c.now });
  turns.add("chat-1", { role: "user", content: "first" });
  turns.add("chat-1", { role: "assistant", content: "second" });
  assert.deepEqual(turns.get("chat-1"), [
    { role: "user", content: "first" },
    { role: "assistant", content: "second" },
  ]);
});

test("turns that arrive in an unexpected order are kept as they arrived", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "assistant", content: "second" });
  turns.add("chat-1", { role: "user", content: "first" });
  turns.add("chat-1", { role: "assistant", content: "third" });
  assert.deepEqual(turns.get("chat-1"), [
    { role: "assistant", content: "second" },
    { role: "user", content: "first" },
    { role: "assistant", content: "third" },
  ]);
});

test("interleaved conversations do not mix their turns", () => {
  const turns = new Turns(limits);
  turns.add("chat-a", { role: "user", content: "a1" });
  turns.add("chat-b", { role: "user", content: "b1" });
  turns.add("chat-a", { role: "assistant", content: "a2" });
  turns.add("chat-b", { role: "assistant", content: "b2" });
  assert.deepEqual(turns.get("chat-a"), [
    { role: "user", content: "a1" },
    { role: "assistant", content: "a2" },
  ]);
  assert.deepEqual(turns.get("chat-b"), [
    { role: "user", content: "b1" },
    { role: "assistant", content: "b2" },
  ]);
});

test("a conversation exactly at the idle limit is already gone", () => {
  const c = clock();
  const turns = new Turns({ ...limits, now: c.now });
  turns.add("chat-1", { role: "user", content: "waiting" });
  c.advance(limits.idleMs);
  assert.deepEqual(turns.get("chat-1"), []);
});

test("adding a bad turn leaves an existing conversation unchanged", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "user", content: "kept" });
  assert.throws(() => turns.add("chat-1", { role: "system", content: "x" } as never), /turn must/);
  assert.deepEqual(turns.get("chat-1"), [{ role: "user", content: "kept" }]);
});

test("the least recently used tie is dropped first at a shared time", () => {
  const c = clock();
  const turns = new Turns({ ...limits, maxConversations: 2, maxTurns: 2, now: c.now });
  turns.add("chat-a", { role: "user", content: "a" });
  turns.add("chat-b", { role: "user", content: "b" });
  turns.add("chat-c", { role: "user", content: "c" });
  assert.deepEqual(turns.get("chat-a"), []);
  assert.deepEqual(turns.get("chat-b"), [{ role: "user", content: "b" }]);
  assert.deepEqual(turns.get("chat-c"), [{ role: "user", content: "c" }]);
});
