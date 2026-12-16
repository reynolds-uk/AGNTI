import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeEvent, ERROR_WORDS } from "../src/chat/events.ts";
import type { ChatEvent } from "../src/chat/events.ts";

const events: ChatEvent[] = [
  { type: "sources", sources: [{ n: 1, id: "rec_1", kind: "decision", text: "Use cedar." }] },
  { type: "delta", text: "Cedar is the choice. " },
  { type: "done", used: [1, 3] },
  { type: "error", kind: "unreachable", message: "The model is not running." },
];

test("every event encodes to one line ending in a newline", () => {
  for (const e of events) {
    const line = encodeEvent(e);
    assert.ok(line.endsWith("\n"), e.type);
    assert.equal(line.split("\n").length, 2, `${e.type} is one line plus the end`);
    assert.deepEqual(JSON.parse(line), e);
  }
});

test("a delta with newlines and quotes stays on one line and reads back the same", () => {
  const text = 'First line\nSecond line, said "Robin".\r\nThird, with a tab\there.';
  const line = encodeEvent({ type: "delta", text });
  assert.equal(line.split("\n").length, 2, "no raw newline inside the line");
  assert.equal(JSON.parse(line).text, text);
});

test("the sources line comes first and holds the items as given", () => {
  const sources = [
    { n: 1, id: "rec_1", kind: "decision", text: "Use cedar.", origin: "said" },
    { n: 2, id: "rec_2", kind: "note", text: "Budget is fixed.", origin: "checked" },
  ];
  const [first] = encodeEvent({ type: "sources", sources }).split("\n");
  const parsed = JSON.parse(first);
  assert.equal(parsed.type, "sources");
  assert.deepEqual(parsed.sources, sources);
});

test("every error kind has plain words, and no other kinds exist", () => {
  const kinds = ["off", "unreachable", "timeout", "refused", "bad-reply", "busy"] as const;
  assert.deepEqual(Object.keys(ERROR_WORDS).sort(), [...kinds].sort());
  for (const kind of kinds) {
    const words = ERROR_WORDS[kind];
    assert.equal(typeof words, "string", kind);
    assert.ok(words.length > 0, kind);
    assert.match(words, /^[A-Z]/, kind);
    assert.match(words, /[.!]$/, kind);
    assert.equal(encodeEvent({ type: "error", kind, message: words }), JSON.stringify({ type: "error", kind, message: words }) + "\n");
  }
});
