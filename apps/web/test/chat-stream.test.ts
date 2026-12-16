import { test } from "node:test";
import assert from "node:assert/strict";
import { takeEvents } from "../src/chat-stream.ts";

test("a whole line gives its event", () => {
  const { events, rest } = takeEvents('{"type":"delta","text":"hello"}\n');
  assert.deepEqual(events, [{ type: "delta", text: "hello" }]);
  assert.equal(rest, "");
});

test("a line split in two calls waits for its newline", () => {
  const first = takeEvents('{"type":"delta","text":"hel');
  assert.deepEqual(first.events, []);
  assert.equal(first.rest, '{"type":"delta","text":"hel');

  const second = takeEvents(first.rest + 'lo"}\n');
  assert.deepEqual(second.events, [{ type: "delta", text: "hello" }]);
  assert.equal(second.rest, "");
});

test("two lines in one chunk give two events", () => {
  const { events, rest } = takeEvents(
    '{"type":"sources","sources":[]}\n{"type":"done","used":[1,3]}\n',
  );
  assert.deepEqual(events, [
    { type: "sources", sources: [] },
    { type: "done", used: [1, 3] },
  ]);
  assert.equal(rest, "");
});

test("a bad line is skipped", () => {
  const { events, rest } = takeEvents('not json\n{"type":"delta","text":"ok"}\n');
  assert.deepEqual(events, [{ type: "delta", text: "ok" }]);
  assert.equal(rest, "");
});

test("an empty buffer has nothing to give", () => {
  assert.deepEqual(takeEvents(""), { events: [], rest: "" });
});
