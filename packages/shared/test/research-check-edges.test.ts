import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSources } from "../src/research-check.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

const source = (over: Partial<{
  n: number;
  url: string;
  title: string;
  retrievedAt: string;
  quote: string;
}> = {}) => ({
  n: 1,
  url: "https://example.com/a",
  title: "Page A",
  retrievedAt: "2000-01-01T00:00:00.000Z",
  quote: "the quote",
  ...over,
});

test("empty result gives no findings", () => {
  assert.deepEqual(checkSources({ answer: "", claims: [], sources: [] }, {}), []);
});

test("a result with no answer field is checked the same", () => {
  const noAnswer = {
    claims: [],
    sources: [],
  } as unknown as Parameters<typeof checkSources>[0];
  assert.deepEqual(checkSources(noAnswer, {}), []);
});

test("two sources with the same number fail", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [
      source({ n: 1, url: "https://example.com/a" }),
      source({ n: 1, url: "https://example.com/b" }),
    ],
  };
  const pages = {
    "https://example.com/a": "the quote",
    "https://example.com/b": "the quote",
  };
  const f = checkSources(r, pages);
  assert.deepEqual(f, [
    { level: "fail", what: "more than one source has number 1" },
  ]);
});

test("two sources with the same url fail", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1, 2] }],
    sources: [
      source({ n: 1, url: "https://example.com/same" }),
      source({ n: 2, url: "https://example.com/same" }),
    ],
  };
  const f = checkSources(r, { "https://example.com/same": "the quote" });
  assert.deepEqual(f, [
    {
      level: "fail",
      what: "more than one source has url https://example.com/same",
    },
  ]);
});

test("a claim citing the same source twice gives no finding", () => {
  const r = {
    answer: "a",
    claims: [{ text: "a", sources: [1, 1] }],
    sources: [source()],
  };
  assert.deepEqual(checkSources(r, { "https://example.com/a": "the quote" }), []);
});

test("a claim with no sources warns with its text", () => {
  const r = {
    answer: "",
    claims: [{ text: "nothing backs this", sources: [] }],
    sources: [],
  };
  assert.deepEqual(checkSources(r, {}), [
    { level: "warn", what: "claim has no sources: nothing backs this" },
  ]);
});

test("a claim with spaces, quotes and emoji keeps its text in the finding", () => {
  const text = 'She said "hello" — 👋';
  const r = {
    answer: "",
    claims: [{ text, sources: [] }],
    sources: [],
  };
  assert.deepEqual(checkSources(r, {}), [
    { level: "warn", what: `claim has no sources: ${text}` },
  ]);
});

test("a source whose page is missing fails", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [source()],
  };
  assert.deepEqual(checkSources(r, {}), [
    {
      level: "fail",
      what: "source 1 has no fetched page for https://example.com/a",
    },
  ]);
});

test("an empty page is present and fails only on the quote", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [source()],
  };
  assert.deepEqual(checkSources(r, { "https://example.com/a": "" }), [
    {
      level: "fail",
      what: "source 1 quote does not appear in its page",
    },
  ]);
});

test("an empty quote appears in an empty page", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [source({ quote: "" })],
  };
  assert.deepEqual(checkSources(r, { "https://example.com/a": "" }), []);
});

test("quote matching normalizes case, whitespace, curly quotes and dashes", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [
      source({
        quote: '  HE SAID "IT\'S FINE" - THEN\nLEFT  ',
      }),
    ],
  };
  const pages = {
    "https://example.com/a":
      'He said “it’s fine” — then left.',
  };
  assert.deepEqual(checkSources(r, pages), []);
});

test("emoji and non-English letters are matched as written", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [source({ quote: "café ☕ 日本語" })],
  };
  const pages = {
    "https://example.com/a": "Menu: café ☕ 日本語 available",
  };
  assert.deepEqual(checkSources(r, pages), []);
});

test("a very long quote is checked against a very long page", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [source({ quote: "needle" })],
  };
  const pages = {
    "https://example.com/a": `${"a".repeat(50000)} needle ${"b".repeat(50000)}`,
  };
  assert.deepEqual(checkSources(r, pages), []);
});

test("an uncited source warns", () => {
  const r = {
    answer: "",
    claims: [],
    sources: [source()],
  };
  assert.deepEqual(checkSources(r, { "https://example.com/a": "the quote" }), [
    { level: "warn", what: "source 1 is not cited by any claim" },
  ]);
});

test("a retrieval date in the future warns", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [
      source({
        retrievedAt: new Date(Date.now() + 2 * DAY_MS).toISOString(),
      }),
    ],
  };
  assert.deepEqual(checkSources(r, { "https://example.com/a": "the quote" }), [
    { level: "warn", what: "source 1 was retrieved in the future" },
  ]);
});

test("an invalid retrieval date is ignored", () => {
  const r = {
    answer: "",
    claims: [{ text: "a", sources: [1] }],
    sources: [source({ retrievedAt: "not a date" })],
  };
  assert.deepEqual(checkSources(r, { "https://example.com/a": "the quote" }), []);
});

test("repeated calls on the same input give the same findings", () => {
  const r = {
    answer: "",
    claims: [
      { text: "one", sources: [1, 3] },
      { text: "two", sources: [] },
    ],
    sources: [
      source({ n: 1, url: "https://example.com/a" }),
      source({ n: 1, url: "https://example.com/a" }),
    ],
  };
  const pages = { "https://example.com/a": "the quote" };
  const first = checkSources(r, pages);
  const second = checkSources(r, pages);
  assert.deepEqual(first, second);
  assert.ok(first.length > 0);
});
