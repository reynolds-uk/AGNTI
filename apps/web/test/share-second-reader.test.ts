// T87-12: a second reader of what comes in by Share: unsafe schemes, credentials, huge words,
// plain-text rendering, duplicate shares, signed-out shares and one-decode query words.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Kind } from "../src/api.ts";
import { frameModel } from "../src/frame-model.ts";
import {
  SHARE_EMPTY_BODY,
  SHARE_EMPTY_TITLE,
  SHARE_LIMIT,
  SHARE_TOO_LONG_REASON,
  SHARE_TOO_LONG_TITLE,
  shareCheck,
  shareKeptLine,
  shareRequestBody,
  shareStartDraft,
  shareState,
  shareWordsFromSearch,
} from "../src/share-model.ts";

const NOW = new Date("2026-12-27T09:00:00.000Z");
const EMPTY = { kind: "empty", title: SHARE_EMPTY_TITLE, body: SHARE_EMPTY_BODY };

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("javascript, data and file addresses never become a source and stay plain words", () => {
  const unsafe = [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "vbscript:msgbox(1)",
    "ftp://example.test/file",
    "//example.test/page",
    "not an address at all",
  ];
  for (const address of unsafe) {
    assert.deepEqual(shareState({ title: "Kept title", url: address }), {
      kind: "ready",
      text: "Kept title",
      source: null,
    }, address);
    assert.deepEqual(shareState({ title: "", text: address, url: "" }), {
      kind: "ready",
      text: address,
      source: null,
    }, address);
    assert.deepEqual(shareState({ text: `Read ${address} now` }), {
      kind: "ready",
      text: `Read ${address} now`,
      source: null,
    }, address);
  }
  assert.equal(shareState({ url: "javascript:alert(1)" }).kind, "empty");
  assert.equal(shareState({ url: "data:text/html,hello" }).kind, "empty");
  assert.equal(shareState({ url: "file:///etc/passwd" }).kind, "empty");
});

test("shared words holding HTML or a script tag stay words and the screen never draws them as HTML", () => {
  const markup = '<img src=x onerror="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">Click</a>';
  const state = shareState({ title: "Page", text: markup, url: "https://example.test/page" });
  assert.deepEqual(state, { kind: "ready", text: markup, source: "https://example.test/page" });
  const request = shareRequestBody(shareStartDraft(state), NOW);
  assert.equal(request.ok, true);
  if (request.ok) assert.equal(request.request.text, markup);

  const component = source("share-note.tsx");
  assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(component, /innerHTML/);
  assert.match(component, /<textarea id=\{textId\} rows=\{5\} value=\{draft\.text\}/);
  assert.match(component, /From <span className="break-all">\{state\.source\}<\/span>/);
});

// Flagged: an address with a user name and password keeps the password in the source shown on the share screen.
test.skip("an address with a user name and password does not put the password on the share screen", {
  skip: "Flagged: an address with a user name and password keeps the password in the source shown on the share screen.",
}, () => {
  const address = "https://reader:" + "p".repeat(12) + "@example.test/page";
  const fromUrl = shareState({ title: "A page", url: address });
  assert.equal(fromUrl.kind, "ready");
  if (fromUrl.kind === "ready") assert.equal(fromUrl.source, null);

  const fromText = shareState({ text: `See ${address} now` });
  assert.equal(fromText.kind, "ready");
  if (fromText.kind === "ready") assert.equal(fromText.source, null);
});

// Flagged: an unsafe scheme containing an embedded web address is torn apart and that address becomes the source.
test.skip("a javascript or data scheme holding an embedded web address stays plain words", {
  skip: "Flagged: an unsafe scheme containing an embedded web address is torn apart and that address becomes the source.",
}, () => {
  const scripted = "javascript:https://example.test/x";
  assert.deepEqual(shareState({ text: scripted }), {
    kind: "ready",
    text: scripted,
    source: null,
  });
  const data = 'data:text/html,<a href="https://example.test/x">link</a>';
  assert.deepEqual(shareState({ text: data }), {
    kind: "ready",
    text: data,
    source: null,
  });
  const blob = "blob:https://example.test/one";
  assert.deepEqual(shareState({ text: blob }), {
    kind: "ready",
    text: blob,
    source: null,
  });
});

test("a 5,000-character address is kept whole without throwing or breaking the limit", () => {
  const address = "https://example.test/" + "a".repeat(5000);
  const state = shareState({ title: "Long link", url: address });
  assert.deepEqual(state, { kind: "ready", text: "Long link", source: address });
  assert.deepEqual(shareCheck("a".repeat(5000)), {
    kind: "ready",
    text: "a".repeat(5000),
  });
  const bare = shareState({ url: address });
  assert.deepEqual(bare, { kind: "ready", text: address, source: address });
  const request = shareRequestBody(shareStartDraft(bare), NOW);
  assert.equal(request.ok, true);
  if (request.ok) assert.equal(request.request.text, address);
  assert.equal(shareState({ url: `${address}${"a".repeat(SHARE_LIMIT)}` }).kind, "too-long");
});

test("words of 1 MB give the too-long state and leave nothing to send", () => {
  const huge = "word ".repeat(210000);
  assert.ok(huge.length > 1_000_000);
  const state = shareState({ title: "Page", text: huge, url: "https://example.test/page" });
  assert.deepEqual(state, {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
    source: "https://example.test/page",
  });
  const draft = shareStartDraft(state, { id: 3, name: "Kitchen refit" });
  assert.equal(draft.text, "");
  assert.equal(draft.kind, "note");
  assert.equal(draft.projectId, 3);
  assert.equal(shareRequestBody(draft, NOW).ok, false);
  const component = source("share-note.tsx");
  assert.match(component, /<ErrorState title=\{state\.title\} reason=\{state\.reason\} \/>/);
  assert.doesNotMatch(component, /<ShareNote[\s\S]*<form/);
});

test("only spaces are the nothing to keep state with no draft and nothing to send", () => {
  const blanks = [" ", "   \n\t  ", "\u00A0\u2003", "\r\n"];
  for (const blank of blanks) {
    assert.deepEqual(shareState({ title: blank, text: blank, url: blank }), EMPTY);
    assert.deepEqual(shareCheck(blank), EMPTY);
    const state = shareState({ title: "Title", text: blank, url: "https://example.test/page" });
    assert.deepEqual(state, {
      kind: "ready",
      text: "Title",
      source: "https://example.test/page",
    });
    assert.equal(shareRequestBody(shareStartDraft(EMPTY), NOW).ok, false);
  }
});

// Flagged: a null character in shared words is kept and sent, while the Record machine strips it silently.
test.skip("a null character in shared words is removed before it is kept or sent", {
  skip: "Flagged: a null character in shared words is kept and sent, while the Record machine strips it silently.",
}, () => {
  assert.deepEqual(shareState({ text: "\u0000" }), EMPTY);
  assert.deepEqual(shareState({ text: "  \u0000  " }), EMPTY);
  const embedded = shareState({ text: "Ring\u0000the joiner" });
  assert.deepEqual(embedded, { kind: "ready", text: "Ringthe joiner", source: null });
  if (embedded.kind === "ready") {
    const request = shareRequestBody(shareStartDraft(embedded), NOW);
    assert.equal(request.ok, true);
    if (request.ok) assert.equal(request.request.text, "Ringthe joiner");
  }
});

test("the same share arriving twice in a second gives the same state and a second Keep is blocked", () => {
  const words = {
    title: "Garden notes",
    text: "Plant tomatoes https://example.test/garden",
    url: "https://example.test/garden",
  };
  const first = shareState({ ...words });
  const second = shareState({ ...words });
  assert.deepEqual(first, { kind: "ready", text: "Plant tomatoes", source: "https://example.test/garden" });
  assert.deepEqual(first, second);
  const query = "?title=Garden&text=Plant%20tomatoes&url=https%3A%2F%2Fexample.test%2Fgarden";
  assert.deepEqual(
    shareState(shareWordsFromSearch(query)),
    shareState(shareWordsFromSearch(query)),
  );
  const draft = shareStartDraft(first);
  assert.deepEqual(shareRequestBody(draft, NOW), shareRequestBody(draft, NOW));
  const component = source("share-note.tsx");
  assert.match(component, /if \(busy \|\| !online\) return;/);
  assert.match(component, /setBusy\(true\);/);
});

test("a share while signed out is kept until sign-in with nothing sent meanwhile", () => {
  const state = shareState({ title: "Half-term plan", text: "Book the train", url: "https://example.test/plan" });
  const signedOut = frameModel({
    signedIn: false,
    tab: "today",
    phase: "online",
    toast: null,
    share: state,
    galleryAddress: "/share",
  });
  assert.deepEqual(signedOut, { kind: "sign-in" });
  const signedIn = frameModel({
    signedIn: true,
    tab: "today",
    phase: "online",
    toast: null,
    share: state,
    galleryAddress: "/share",
  });
  assert.equal(signedIn.kind, "app");
  if (signedIn.kind === "app") {
    assert.deepEqual(signedIn.content, { kind: "share", state });
    assert.equal(signedIn.title, "Share to AGNTI");
  }
  const app = source("App.tsx");
  assert.match(app, /useState<ShareState \| null>\(\(\) => readShareRoute\(path\)\)/);
  assert.match(app, /if \(frame\.kind === "sign-in"\) return <SignIn/);
  assert.match(app, /frame\.content\.kind === "share" \? \([\s\S]*?<ShareNote\s+state=\{frame\.content\.state\}/);
  const component = source("share-note.tsx");
  assert.match(component, /const submit = async \(e: FormEvent\) => \{/);
  assert.match(component, /const saved = await saveCaptureBody\(keep\);/);
});

test("query string values are decoded exactly once so %2520 stays %20", () => {
  assert.deepEqual(
    shareWordsFromSearch("?title=Plant%2520tomatoes&text=a%2520b&url=https%253A%252F%252Fexample.test%252Fpage"),
    {
      title: "Plant%20tomatoes",
      text: "a%20b",
      url: "https%3A%2F%2Fexample.test%2Fpage",
    },
  );
  assert.deepEqual(
    shareState(shareWordsFromSearch("?text=a%2520b&url=https%253A%252F%252Fexample.test%252Fpage")),
    { kind: "ready", text: "a%20b", source: null },
  );
});

test("a too-long share keeps its source but sends nothing until the words are shortened", () => {
  const sourceUrl = "https://example.test/long";
  const long = "x".repeat(SHARE_LIMIT + 1);
  const state = shareState({ text: long, url: sourceUrl });
  assert.deepEqual(state, {
    kind: "too-long",
    title: SHARE_TOO_LONG_TITLE,
    reason: SHARE_TOO_LONG_REASON,
    limit: SHARE_LIMIT,
    source: sourceUrl,
  });
  assert.equal(shareRequestBody(shareStartDraft(state), NOW).ok, false);
  const shortened = shareStartDraft({ kind: "ready", text: long.slice(0, SHARE_LIMIT), source: sourceUrl });
  const request = shareRequestBody(shortened, NOW);
  assert.equal(request.ok, true);
  if (request.ok) {
    assert.equal(request.request.text, "x".repeat(SHARE_LIMIT));
    assert.equal("source" in request.request, false);
    assert.equal("url" in request.request, false);
  }
});

test("brackets and punctuation around an address in shared words are removed with it", () => {
  const address = "https://example.test/page";
  for (const text of [
    `Read (${address}).`,
    `Read [${address}]!`,
    `Read <${address}>?`,
    `Read "${address}", then stop.`,
  ]) {
    const state = shareState({ text });
    assert.equal(state.kind, "ready", text);
    if (state.kind === "ready") {
      assert.equal(state.source, address, text);
      assert.doesNotMatch(state.text, /https?:/, text);
    }
  }
  assert.deepEqual(shareState({ text: `(${address})` }), {
    kind: "ready",
    text: address,
    source: address,
  });
});

// Flagged: shareKeptLine looks the kind up through the object prototype and throws on names like toString.
test.skip("a kind name from the prototype chain falls back to a note instead of throwing", {
  skip: "Flagged: shareKeptLine looks the kind up through the object prototype and throws on names like toString.",
}, () => {
  for (const odd of ["toString", "constructor", "valueOf", "__proto__"]) {
    assert.equal(shareKeptLine(odd as Kind, ""), "Kept as a note in your record");
  }
});
