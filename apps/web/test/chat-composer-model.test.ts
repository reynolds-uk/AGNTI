// T66-08: the composer rests as one row and opens its kinds row for any one of three reasons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHAT_COMPOSER_HINT, composerOpen } from "../src/chat-composer-model.ts";
import type { Kind } from "../src/api.ts";

const KINDS: Kind[] = ["note", "decision", "fact", "commitment"];

test("the composer opens on focus alone, with no words and no kind", () => {
  assert.equal(composerOpen({ focused: true, text: "", kind: null }), true);
  assert.equal(composerOpen({ focused: true, text: "   \t\n", kind: null }), true);
});

test("the composer opens on words alone, without focus and with no kind", () => {
  assert.equal(composerOpen({ focused: false, text: "x", kind: null }), true);
  assert.equal(composerOpen({ focused: false, text: "  hello  ", kind: null }), true);
});

test("the composer opens on a chosen kind alone, with no focus and no words", () => {
  for (const kind of KINDS) {
    assert.equal(composerOpen({ focused: false, text: "", kind }), true, kind);
  }
});

test("the composer stays at rest when it is unfocused, empty and has no kind", () => {
  assert.equal(composerOpen({ focused: false, text: "", kind: null }), false);
});

test("only white space counts as empty for the composer", () => {
  for (const text of [" ", "   ", "\t", "\n", " \t\n\r ", "\u00a0", "\u2003"]) {
    assert.equal(composerOpen({ focused: false, text, kind: null }), false, JSON.stringify(text));
  }
  assert.equal(composerOpen({ focused: false, text: " a ", kind: null }), true);
});

test("the same input gives the same answer and leaves it unchanged", () => {
  const input = { focused: false, text: "a question", kind: null };
  const snapshot = { ...input };
  assert.equal(composerOpen(input), true);
  assert.equal(composerOpen(input), true);
  assert.deepEqual(input, snapshot);
});

test("the composer hint fits one line on a phone and is not empty", () => {
  assert.ok(CHAT_COMPOSER_HINT.length > 0);
  assert.ok(CHAT_COMPOSER_HINT.length <= 22, `hint is ${CHAT_COMPOSER_HINT.length} characters`);
});
