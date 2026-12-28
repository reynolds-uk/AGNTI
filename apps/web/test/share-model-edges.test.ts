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

const EMPTY_STATE = {
  kind: "empty",
  title: SHARE_EMPTY_TITLE,
  body: SHARE_EMPTY_BODY,
};
const BLANK_WORDS = { title: "", text: "", url: "" };

test("empty input in any shape is the nothing to keep state without throwing", () => {
  const shapes: unknown[] = [
    undefined,
    null,
    "",
    "   ",
    0,
    true,
    Symbol("share"),
    () => "words",
    {},
    [],
    new Map(),
    Object.create(null),
  ];
  for (let index = 0; index < shapes.length; index += 1) {
    assert.deepEqual(shareState(shapes[index]), EMPTY_STATE, `shape ${index}`);
  }
});

test("wrong-typed fields and wrong top-level shapes are treated as empty or missing", () => {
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
    text: Symbol("words"),
    url: true,
  }), EMPTY_STATE);
  const shapes: unknown[] = [
    new Number(7),
    new String("words"),
    /words/,
    new Set(["words"]),
    7n,
    new Date(0),
  ];
  for (let index = 0; index < shapes.length; index += 1) {
    assert.deepEqual(shareState(shapes[index]), EMPTY_STATE, `shape ${index}`);
  }
});

test("missing fields are read as empty while the fields that are present still count", () => {
  assert.deepEqual(shareState({ title: "Only title" }), {
    kind: "ready",
    text: "Only title",
    source: null,
  });
  assert.deepEqual(shareState({ text: "Only words" }), {
    kind: "ready",
    text: "Only words",
    source: null,
  });
  assert.deepEqual(shareState({
    title: "Title with address",
    url: "https://example.com/page",
  }), {
    kind: "ready",
    text: "Title with address",
    source: "https://example.com/page",
  });
  assert.deepEqual(shareState({
    text: "Words with unsafe address",
    url: "javascript:alert(1)",
  }), {
    kind: "ready",
    text: "Words with unsafe address",
    source: null,
  });
});

test("a share with only an address uses it for both the words and the source", () => {
  const address = "https://example.com/only";
  assert.deepEqual(shareState({ url: address }), {
    kind: "ready",
    text: address,
    source: address,
  });
  assert.deepEqual(shareState({ text: `  ${address}  ` }), {
    kind: "ready",
    text: address,
    source: address,
  });
});

test("the largest allowed text is ready and one character past it is too long", () => {
  const exact = "a".repeat(SHARE_LIMIT);
  assert.deepEqual(shareState({ text: exact }), {
    kind: "ready",
    text: exact,
    source: null,
  });
  const over = "a".repeat(SHARE_LIMIT + 1);
  assert.deepEqual(shareState({ text: over, url: "https://example.com/long" }), {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
    source: "https://example.com/long",
  });
});

test("the limit counts emoji and non-English letters as single characters", () => {
  const emojiAtLimit = "🙂".repeat(SHARE_LIMIT);
  const emojiOver = "🙂".repeat(SHARE_LIMIT + 1);
  const accentedAtLimit = "é".repeat(SHARE_LIMIT);
  assert.equal(shareState({ text: emojiAtLimit }).kind, "ready");
  assert.equal(shareState({ text: emojiOver }).kind, "too-long");
  assert.equal(shareState({ text: accentedAtLimit }).kind, "ready");
  assert.equal(shareState({ text: `${accentedAtLimit}é` }).kind, "too-long");
});

test("a text of 50,000 characters is too long with the plain reason and limit", () => {
  const long = "word ".repeat(10000);
  assert.equal(long.length, 50000);
  assert.deepEqual(shareState({
    title: "Page",
    text: long,
    url: "https://example.com/page",
  }), {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
    source: "https://example.com/page",
  });
  assert.deepEqual(shareCheck(long), {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
  });
});

test("an address inside the text with words after it is removed and the words stay", () => {
  assert.deepEqual(shareState({
    text: "Before https://example.com/page after words",
  }), {
    kind: "ready",
    text: "Before after words",
    source: "https://example.com/page",
  });
});

test("two addresses keep the first as the source and leave the second in the words", () => {
  assert.deepEqual(shareState({
    text: "See https://example.com/one then https://example.com/two now",
  }), {
    kind: "ready",
    text: "See then https://example.com/two now",
    source: "https://example.com/one",
  });
});

test("addresses that are not http or https never become the source and stay as plain words", () => {
  const bad = [
    "javascript:alert(1)",
    "data:text/html,hello",
    "ftp://example.com/file",
    "mailto:hello",
    "//example.com/page",
    "file:///tmp/x",
    "not a url",
    "https://",
    "http://",
    "https://[",
  ];
  for (const address of bad) {
    assert.deepEqual(shareState({ title: "Plain title", url: address }), {
      kind: "ready",
      text: "Plain title",
      source: null,
    }, address);
    assert.deepEqual(shareState({ text: address }), {
      kind: "ready",
      text: address,
      source: null,
    }, address);
  }
  assert.deepEqual(shareState({ url: "javascript:alert(1)" }), EMPTY_STATE);
  assert.deepEqual(shareState({ url: "data:text/html,hello" }), EMPTY_STATE);
});

test("text with quotes, emoji and non-English letters is kept whole", () => {
  const text = '  He said "café" 🚀 日本語 — naïve résumé  ';
  assert.deepEqual(shareState({ text }), {
    kind: "ready",
    text: 'He said "café" 🚀 日本語 — naïve résumé',
    source: null,
  });
  const title = '  « Le toit » — "日本語" 🙂  ';
  assert.deepEqual(shareState({ title }), {
    kind: "ready",
    text: '« Le toit » — "日本語" 🙂',
    source: null,
  });
});

test("right-to-left marks and invisible characters in ordinary words are kept", () => {
  const text = "a\u200Fb\u202Ec\u200Bd\u2066e\u2069f\u00ADg\uFEFFh";
  assert.deepEqual(shareState({ text }), {
    kind: "ready",
    text,
    source: null,
  });
  assert.deepEqual(shareState({ title: text, text: "   " }), {
    kind: "ready",
    text,
    source: null,
  });
  assert.doesNotThrow(() => shareState({ text: "\u200B\u200F\u202E\u2060" }));
});

// Fault: right-to-left marks and invisible characters next to an address were kept as part of the source; they now stay out of the address.
test("right-to-left marks and invisible characters do not become part of a source", () => {
  const address = "https://example.com/page";
  assert.deepEqual(shareState({ text: `hello ${address}\u202E after` }), {
    kind: "ready",
    text: "hello after",
    source: address,
  });
  assert.deepEqual(shareState({ text: `hello ${address}\u200B\u2066 after` }), {
    kind: "ready",
    text: "hello after",
    source: address,
  });
  assert.deepEqual(shareState({ text: `hello ${address}\u0000 after` }), {
    kind: "ready",
    text: "hello after",
    source: address,
  });
  assert.deepEqual(shareState({ text: "hello https://exa\u200Bmple.com/page after" }), {
    kind: "ready",
    text: "hello https://exa\u200Bmple.com/page after",
    source: null,
  });
  assert.deepEqual(shareState({ title: "Kept", url: `${address}\u202E` }), {
    kind: "ready",
    text: "Kept",
    source: null,
  });
});

// Fault: fields inherited through the prototype chain were read as shared words; only the input's own fields now count.
test("fields reached through the prototype chain are ignored", () => {
  const inherited = Object.create({
    title: "Inherited title",
    text: "Inherited words",
    url: "https://example.com/inherited",
  });
  assert.deepEqual(shareState(inherited), EMPTY_STATE);

  const mixed = Object.assign(Object.create({
    text: "Inherited words",
    url: "https://example.com/inherited",
  }), { title: "Own title" });
  assert.deepEqual(shareState(mixed), {
    kind: "ready",
    text: "Own title",
    source: null,
  });

  const parsed: unknown = JSON.parse(
    '{"__proto__":{"title":"Polluted","text":"Polluted","url":"https://example.com/polluted"}}',
  );
  assert.deepEqual(shareState(parsed), EMPTY_STATE);
});

test("names such as toString and __proto__ used as keys do not become words or fields", () => {
  const parsed: unknown = JSON.parse(
    '{"toString":"plain","__proto__":"plain","constructor":"plain","title":"Real title"}',
  );
  assert.deepEqual(shareState(parsed), {
    kind: "ready",
    text: "Real title",
    source: null,
  });
  assert.deepEqual(shareState({
    toString: "plain",
    constructor: "plain",
    valueOf: "plain",
  }), EMPTY_STATE);
  assert.deepEqual(
    shareWordsFromSearch("?toString=one&__proto__=two&constructor=three"),
    BLANK_WORDS,
  );
  assert.deepEqual(
    shareState(new URLSearchParams("toString=one&__proto__=two&constructor=three")),
    EMPTY_STATE,
  );
});

test("repeated calls give the same answer and leave the input unchanged", () => {
  const input = Object.freeze({
    title: "Garden notes",
    text: "Plant tomatoes https://example.com/garden",
    url: "https://example.com/shared",
  });
  const snapshot = { ...input };
  const first = shareState(input);
  const second = shareState(input);
  const third = shareState(input);
  assert.deepEqual(first, {
    kind: "ready",
    text: "Plant tomatoes",
    source: "https://example.com/shared",
  });
  assert.deepEqual(first, second);
  assert.deepEqual(second, third);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(
    shareWordsFromSearch("?title=x"),
    shareWordsFromSearch("?title=x"),
  );
  assert.deepEqual(shareCheck("  words  "), shareCheck("  words  "));
});

test("the same share arriving twice gives the same state", () => {
  const share = {
    title: "Notes",
    text: "Keep the words https://example.com/page",
    url: "https://example.com/page",
  };
  const first = shareState({ ...share });
  const second = shareState({ ...share });
  assert.deepEqual(first, {
    kind: "ready",
    text: "Keep the words",
    source: "https://example.com/page",
  });
  assert.deepEqual(first, second);

  const query = "?title=Garden&text=Plant%20tomatoes&url=https%3A%2F%2Fexample.com%2Fgarden";
  assert.deepEqual(
    shareState(shareWordsFromSearch(query)),
    shareState(shareWordsFromSearch(query)),
  );
});

test("a field getter that throws is read as missing without throwing", () => {
  const throwing = {
    get title(): string { throw new Error("blocked"); },
    get text(): string { throw new Error("blocked"); },
    get url(): string { throw new Error("blocked"); },
  };
  assert.deepEqual(shareState(throwing), EMPTY_STATE);

  const partial = {
    get title(): string { throw new Error("blocked"); },
    text: "Kept words",
    url: "https://example.com/kept",
  };
  assert.deepEqual(shareState(partial), {
    kind: "ready",
    text: "Kept words",
    source: "https://example.com/kept",
  });
});

test("an object that throws while checked as query words is read as a plain object", () => {
  const tricky = new Proxy({ title: "Plain title" } as Record<string, unknown>, {
    getPrototypeOf() { throw new Error("blocked"); },
  });
  assert.deepEqual(shareState(tricky), {
    kind: "ready",
    text: "Plain title",
    source: null,
  });

  const params = new URLSearchParams({ title: "Real title", text: "Real words" });
  Object.defineProperty(params, "get", {
    get() { throw new Error("blocked"); },
  });
  assert.deepEqual(shareState(params), EMPTY_STATE);
});

// Fault: a URLSearchParams lookup that returned a non-text value threw while looking for an address; missing or wrong-typed values now count as empty.
test("a URLSearchParams whose lookup returns wrong types is read as missing words", () => {
  const params = new URLSearchParams({ title: "Real title", text: "Real words" });
  Object.defineProperty(params, "get", {
    value: () => 42,
  });
  assert.deepEqual(shareState(params), EMPTY_STATE);
});

// Fault: a query parser that threw or returned wrong-typed values could surface those values or fail to give plain words; it now always gives strings.
test("a query parser that throws or returns wrong types gives blank words", () => {
  const holder = globalThis as unknown as { URLSearchParams: unknown };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "URLSearchParams");
  try {
    Object.defineProperty(holder, "URLSearchParams", {
      configurable: true,
      writable: true,
      value: class {
        constructor() { throw new Error("blocked"); }
      },
    });
    assert.deepEqual(shareWordsFromSearch("?title=words"), BLANK_WORDS);

    Object.defineProperty(holder, "URLSearchParams", {
      configurable: true,
      writable: true,
      value: class {
        get() { return 42; }
      },
    });
    assert.deepEqual(shareWordsFromSearch("?title=words"), BLANK_WORDS);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "URLSearchParams", descriptor);
  }
});

test("a malformed address the URL reader refuses stays plain text", () => {
  assert.deepEqual(shareState({ text: "bad https://[ after" }), {
    kind: "ready",
    text: "bad https://[ after",
    source: null,
  });
  assert.deepEqual(shareState({ title: "Kept", url: "https://[" }), {
    kind: "ready",
    text: "Kept",
    source: null,
  });
});

// Fault: brackets or quotes around an address were removed on one side only and left stray marks in the note; both sides now go with the address.
test("brackets and quotes around an address go away with it", () => {
  const address = "https://example.com/page";
  const cases: Array<[string, string]> = [
    [`See (${address}) now`, "See now"],
    [`See [${address}] now`, "See now"],
    [`See {${address}} now`, "See now"],
    [`See <${address}> now`, "See now"],
    [`See "${address}" now`, "See now"],
    [`See '${address}' now`, "See now"],
    [`See \u201C${address}\u201D now`, "See now"],
    [`(${address})`, address],
  ];
  for (const [text, kept] of cases) {
    assert.deepEqual(shareState({ text }), {
      kind: "ready",
      text: kept,
      source: address,
    }, text);
  }
});

test("doubly encoded query words are decoded exactly once", () => {
  assert.deepEqual(
    shareWordsFromSearch(
      "?title=Plant%2520tomatoes&text=a%2526b&url=https%253A%252F%252Fexample.com%252Fpage",
    ),
    {
      title: "Plant%20tomatoes",
      text: "a%26b",
      url: "https%3A%2F%2Fexample.com%2Fpage",
    },
  );
  assert.deepEqual(shareState(shareWordsFromSearch("?text=a%2520b")), {
    kind: "ready",
    text: "a%20b",
    source: null,
  });
});

test("broken percent encoding in query words becomes replacement text without throwing", () => {
  const words = shareWordsFromSearch("?title=%E0%A4%A&text=%&url=%FF");
  assert.deepEqual(words, {
    title: "\uFFFD%A",
    text: "%",
    url: "\uFFFD",
  });
  assert.deepEqual(shareState(words), {
    kind: "ready",
    text: "%",
    source: null,
  });
  assert.doesNotThrow(() => shareWordsFromSearch("?title=\uD800&text=%E0%A4%A"));
});

test("shareCheck trims, accepts the limit, and refuses empty or too-long input plainly", () => {
  assert.deepEqual(shareCheck(null), EMPTY_STATE);
  assert.deepEqual(shareCheck(42), EMPTY_STATE);
  assert.deepEqual(shareCheck("   "), EMPTY_STATE);
  assert.deepEqual(shareCheck("  words  "), {
    kind: "ready",
    text: "words",
  });
  const atLimit = "a".repeat(SHARE_LIMIT);
  assert.deepEqual(shareCheck(atLimit), {
    kind: "ready",
    text: atLimit,
  });
  assert.deepEqual(shareCheck(`${atLimit}a`), {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
  });
});
