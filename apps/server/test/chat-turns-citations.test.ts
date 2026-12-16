import { test } from "node:test";
import assert from "node:assert/strict";
import { Turns } from "../src/chat/turns.ts";

const limits = { maxTurns: 10, idleMs: 60_000, maxConversations: 4 };

test("an assistant turn loses its citation numbers and the space before them", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "assistant", content: "Yes [1]. Also [2, 3]." });
  assert.deepEqual(turns.get("chat-1"), [{ role: "assistant", content: "Yes. Also." }]);
});

test("adjacent citations at the start are all removed", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "assistant", content: "[1][2] start" });
  assert.deepEqual(turns.get("chat-1"), [{ role: "assistant", content: " start" }]);
});

test("a citation inside backticks is kept", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "assistant", content: "See `item [1]` here [2]." });
  assert.deepEqual(turns.get("chat-1"), [{ role: "assistant", content: "See `item [1]` here." }]);
});

test("a user turn is stored as given", () => {
  const turns = new Turns(limits);
  turns.add("chat-1", { role: "user", content: "What is [1]?" });
  assert.deepEqual(turns.get("chat-1"), [{ role: "user", content: "What is [1]?" }]);
});
