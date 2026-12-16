import { test } from "node:test";
import assert from "node:assert/strict";
import { Turns } from "../src/chat/turns.ts";

// A clock we move by hand, so idle times are exact.
function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    advance(ms: number) {
      t += ms;
    },
  };
}

const limits = { maxTurns: 3, idleMs: 60_000, maxConversations: 4 };

test("keeps only the most recent turns", () => {
  const turns = new Turns({ ...limits, maxTurns: 2 });
  turns.add("chat-1", { role: "user", content: "first" });
  turns.add("chat-1", { role: "assistant", content: "second" });
  turns.add("chat-1", { role: "user", content: "third" });

  assert.deepEqual(turns.get("chat-1"), [
    { role: "assistant", content: "second" },
    { role: "user", content: "third" },
  ]);
});

test("an unknown conversation has no turns", () => {
  const turns = new Turns(limits);
  assert.deepEqual(turns.get("chat-1"), []);
});

test("a conversation left idle is forgotten", () => {
  const c = clock();
  const turns = new Turns({ ...limits, now: c.now });
  turns.add("chat-1", { role: "user", content: "still there?" });

  // Reading it counts as touching it, so the idle time starts again.
  c.advance(limits.idleMs - 1);
  assert.equal(turns.get("chat-1").length, 1);

  c.advance(limits.idleMs);
  assert.deepEqual(turns.get("chat-1"), []);

  // Coming back after the idle time starts a fresh conversation.
  turns.add("chat-1", { role: "user", content: "back again" });
  assert.deepEqual(turns.get("chat-1"), [{ role: "user", content: "back again" }]);
});

test("adding to an idle conversation starts it fresh too", () => {
  const c = clock();
  const turns = new Turns({ ...limits, now: c.now });
  turns.add("chat-1", { role: "user", content: "before the break" });

  c.advance(limits.idleMs);
  turns.add("chat-1", { role: "assistant", content: "after the break" });

  assert.deepEqual(turns.get("chat-1"), [{ role: "assistant", content: "after the break" }]);
});

test("the least recently used conversation makes room for a new one", () => {
  const c = clock();
  const turns = new Turns({ ...limits, maxConversations: 2, now: c.now });

  turns.add("chat-a", { role: "user", content: "a" });
  c.advance(1);
  turns.add("chat-b", { role: "user", content: "b" });
  c.advance(1);
  turns.get("chat-a");
  c.advance(1);
  turns.add("chat-c", { role: "user", content: "c" });

  assert.deepEqual(turns.get("chat-a"), [{ role: "user", content: "a" }]);
  assert.deepEqual(turns.get("chat-b"), []);
  assert.deepEqual(turns.get("chat-c"), [{ role: "user", content: "c" }]);
});

test("get hands back a copy the caller can keep", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "user", content: "hello" });

  const first = turns.get("chat-1");
  first[0].content = "changed";
  first.push({ role: "assistant", content: "invented" });

  assert.deepEqual(turns.get("chat-1"), [{ role: "user", content: "hello" }]);
});

test("forget drops a conversation", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "user", content: "hello" });
  turns.forget("chat-1");
  assert.deepEqual(turns.get("chat-1"), []);
});

test("bad conversation ids throw", () => {
  const turns = new Turns(limits);
  const bad = ["", "x".repeat(65), "has space", "under_score", "dot.ted", "sla/sh", "émoji"];
  for (const id of bad) {
    assert.throws(() => turns.get(id), /conversation id/, id);
    assert.throws(() => turns.add(id, { role: "user", content: "hi" }), /conversation id/, id);
    assert.throws(() => turns.forget(id), /conversation id/, id);
  }

  const good = ["a", "A1", "chat-1", "x".repeat(64), "-lead", "trail-"];
  for (const id of good) {
    assert.deepEqual(turns.get(id), []);
  }
});
