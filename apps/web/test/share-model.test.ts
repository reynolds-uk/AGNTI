import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SHARE_EMPTY_BODY,
  SHARE_EMPTY_TITLE,
  SHARE_LIMIT,
  SHARE_TOO_LONG_REASON,
  SHARE_TOO_LONG_TITLE,
  shareCheck,
  shareState,
  shareWordsFromSearch,
} from "../src/share-model.ts";

test("selected text wins over the title and the shared address is the source", () => {
  const state = shareState({
    title: "Garden notes",
    text: "  Plant tomatoes by the shed.  ",
    url: "https://example.com/garden",
  });
  assert.deepEqual(state, {
    kind: "ready",
    text: "Plant tomatoes by the shed.",
    source: "https://example.com/garden",
  });
});

test("the title is kept when there is no selected text", () => {
  const state = shareState({
    title: "  A page about larch cladding  ",
    text: "   ",
    url: "https://example.com/cladding",
  });
  assert.deepEqual(state, {
    kind: "ready",
    text: "A page about larch cladding",
    source: "https://example.com/cladding",
  });
});

test("an address inside the text becomes the source and is left out of the kept text", () => {
  const state = shareState({
    title: "Roof notes",
    text: "The roof is larch.\n\nhttps://example.com/roof",
    url: "",
  });
  assert.deepEqual(state, {
    kind: "ready",
    text: "The roof is larch.",
    source: "https://example.com/roof",
  });
});

test("the address parameter wins over an address inside the text", () => {
  const state = shareState({
    title: "Roof notes",
    text: "Selected line https://example.com/in-text",
    url: "https://example.com/canonical",
  });
  assert.deepEqual(state, {
    kind: "ready",
    text: "Selected line",
    source: "https://example.com/canonical",
  });
});

test("trailing punctuation on an address in text is not part of the source", () => {
  const state = shareState({
    text: "Read the post: https://example.com/post.",
  });
  assert.deepEqual(state, {
    kind: "ready",
    text: "Read the post:",
    source: "https://example.com/post",
  });
});

test("an address with a query and balanced brackets keeps its whole source", () => {
  const address = "https://example.com/wiki/Garden_(plan)?season=spring&bed=raised";
  const state = shareState({
    text: `A line about beds ${address}`,
  });
  assert.deepEqual(state, {
    kind: "ready",
    text: "A line about beds",
    source: address,
  });
});

test("a bare address with no title or selected text is both the text and the source", () => {
  const address = "https://example.com/page";
  assert.deepEqual(shareState({ url: address }), {
    kind: "ready",
    text: address,
    source: address,
  });
  assert.deepEqual(shareState({ text: `${address}.` }), {
    kind: "ready",
    text: address,
    source: address,
  });
});

test("unsafe or malformed addresses are ignored and never become the source", () => {
  const bad = [
    "javascript:alert(1)",
    "data:text/html,hello",
    "ftp://example.com/file",
    "https://",
    "not a url",
    "//example.com/page",
  ];
  for (const url of bad) {
    assert.deepEqual(shareState({ title: "A note", url }), {
      kind: "ready",
      text: "A note",
      source: null,
    });
  }
  const malformedInText = shareState({ text: "Selected words https://" });
  assert.deepEqual(malformedInText, {
    kind: "ready",
    text: "Selected words https://",
    source: null,
  });
});

test("empty words in any shape are the nothing to keep state without throwing", () => {
  const shapes: unknown[] = [
    {},
    { title: "", text: "", url: "" },
    { title: "   ", text: "\n\t", url: "  " },
    null,
    undefined,
    0,
    true,
    "words",
    [],
    [{ title: "words" }],
    Symbol("words"),
    () => "words",
    Object.create(null),
  ];
  for (const shape of shapes) {
    assert.deepEqual(shareState(shape), {
      kind: "empty",
      title: SHARE_EMPTY_TITLE,
      body: SHARE_EMPTY_BODY,
    });
  }
  const throwing = {
    get title(): string { throw new Error("blocked"); },
    get text(): string { throw new Error("blocked"); },
    get url(): string { throw new Error("blocked"); },
  };
  assert.doesNotThrow(() => {
    assert.equal(shareState(throwing).kind, "empty");
  });
});

test("wrong-typed fields are treated as missing without throwing", () => {
  assert.deepEqual(shareState({
    title: "Kept title",
    text: 42,
    url: ["https://example.com/page"],
  }), {
    kind: "ready",
    text: "Kept title",
    source: null,
  });
  assert.deepEqual(shareState({
    title: { toString: () => { throw new Error("blocked"); } },
    text: Symbol("text"),
    url: true,
  }), {
    kind: "empty",
    title: SHARE_EMPTY_TITLE,
    body: SHARE_EMPTY_BODY,
  });
});

test("exactly the limit is ready and one character past is too long with the limit", () => {
  assert.equal(SHARE_LIMIT, 20000);
  const exact = "a".repeat(SHARE_LIMIT);
  assert.deepEqual(shareState({ text: exact }), {
    kind: "ready",
    text: exact,
    source: null,
  });
  const over = "a".repeat(SHARE_LIMIT + 1);
  const state = shareState({ text: over, url: "https://example.com/long" });
  assert.equal(state.kind, "too-long");
  if (state.kind !== "too-long") throw new Error("expected too-long");
  assert.equal(state.limit, SHARE_LIMIT);
  assert.equal(state.title, SHARE_TOO_LONG_TITLE);
  assert.equal(state.reason, SHARE_TOO_LONG_REASON);
  assert.equal(state.source, "https://example.com/long");
  assert.match(state.reason, /20,000/);
});

test("the limit counts characters rather than UTF-16 code units", () => {
  const exact = "🙂".repeat(SHARE_LIMIT);
  assert.equal(exact.length, SHARE_LIMIT * 2);
  assert.equal(shareState({ text: exact }).kind, "ready");
  const over = "🙂".repeat(SHARE_LIMIT + 1);
  assert.equal(shareState({ text: over }).kind, "too-long");
});

test("trimming happens before the limit and emptiness checks", () => {
  const exact = "a".repeat(SHARE_LIMIT);
  const state = shareState({ text: `  ${exact}  ` });
  assert.deepEqual(state, { kind: "ready", text: exact, source: null });
  assert.equal(shareState({ text: `  ${exact}  `, title: "x".repeat(SHARE_LIMIT + 1) }).kind, "ready");
  assert.equal(shareState({ title: "  " + "x".repeat(SHARE_LIMIT + 1) }).kind, "too-long");
});

test("an enormous shared text is a plain too-long state and never throws", () => {
  const enormous = "word ".repeat(60000);
  assert.doesNotThrow(() => {
    const state = shareState({ title: "Page", text: enormous, url: "https://example.com/page" });
    assert.equal(state.kind, "too-long");
    if (state.kind === "too-long") {
      assert.equal(state.limit, SHARE_LIMIT);
      assert.equal(state.source, "https://example.com/page");
    }
  });
});

test("shareWordsFromSearch reads and decodes the three query words", () => {
  assert.deepEqual(
    shareWordsFromSearch("?title=Garden+notes&text=Plant%20tomatoes%0Aby%20the%20shed&url=https%3A%2F%2Fexample.com%2Fgarden"),
    {
      title: "Garden notes",
      text: "Plant tomatoes\nby the shed",
      url: "https://example.com/garden",
    },
  );
  assert.deepEqual(shareWordsFromSearch("title=Only+title"), {
    title: "Only title",
    text: "",
    url: "",
  });
});

test("shareWordsFromSearch gives blank words for missing, wrong or malformed query input", () => {
  const blanks = { title: "", text: "", url: "" };
  for (const input of [null, undefined, 42, true, {}, [], Symbol("query"), () => "?title=x"]) {
    assert.deepEqual(shareWordsFromSearch(input), blanks);
  }
  assert.deepEqual(shareWordsFromSearch(""), blanks);
  assert.deepEqual(shareWordsFromSearch("?"), blanks);
  const malformed = shareWordsFromSearch("?title=%E0%A4%A");
  assert.equal(typeof malformed.title, "string");
  assert.equal(malformed.text, "");
  assert.equal(malformed.url, "");
});

test("shareState accepts a URLSearchParams input as well as a plain object", () => {
  const params = new URLSearchParams({
    title: "A shared page",
    text: "Selected words",
    url: "https://example.com/page",
  });
  assert.deepEqual(shareState(params), {
    kind: "ready",
    text: "Selected words",
    source: "https://example.com/page",
  });
});

test("shareCheck checks an edited draft with the same empty, too-long and ready states", () => {
  assert.deepEqual(shareCheck("   "), {
    kind: "empty",
    title: SHARE_EMPTY_TITLE,
    body: SHARE_EMPTY_BODY,
  });
  assert.deepEqual(shareCheck(null), {
    kind: "empty",
    title: SHARE_EMPTY_TITLE,
    body: SHARE_EMPTY_BODY,
  });
  assert.deepEqual(shareCheck("  words to keep  "), {
    kind: "ready",
    text: "words to keep",
  });
  const over = shareCheck("x".repeat(SHARE_LIMIT + 1));
  assert.deepEqual(over, {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
  });
});

test("the model words are plain sentence case with the limit and no exclamation marks", () => {
  const words = [
    SHARE_EMPTY_TITLE,
    SHARE_EMPTY_BODY,
    SHARE_TOO_LONG_TITLE,
    SHARE_TOO_LONG_REASON,
  ];
  for (const line of words) {
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /!/);
  }
  assert.equal(SHARE_TOO_LONG_TITLE, "Too much to keep");
  assert.match(SHARE_TOO_LONG_REASON, /20,000 characters/);
});

test("repeated calls and odd text never mutate or throw", () => {
  const input = Object.freeze({
    title: "Title",
    text: "Words https://example.com/page",
    url: "https://example.com/other",
  });
  const before = { ...input };
  const first = shareState(input);
  const second = shareState(input);
  assert.deepEqual(first, second);
  assert.deepEqual(input, before);
  for (const text of ["\u0000", "\uD800", "a".repeat(10) + "\n\n", "😀".repeat(3)]) {
    assert.doesNotThrow(() => shareState({ text }));
  }
});
