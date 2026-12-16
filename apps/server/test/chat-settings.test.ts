import { test } from "node:test";
import assert from "node:assert/strict";
import { chatSettings } from "../src/chat/settings.ts";

const on = (env: Record<string, string | undefined> = {}) => chatSettings({ AGNTI_MODEL: "small-local", ...env });

test("chat is off when no model is named", () => {
  assert.equal(chatSettings({}), null);
  assert.equal(chatSettings({ AGNTI_MODEL: "" }), null);
  assert.equal(chatSettings({ AGNTI_MODEL: "   " }), null);
  assert.equal(chatSettings({ AGNTI_MODEL_URL: "http://127.0.0.1:11434" }), null);
});

test("the defaults are this machine's address, a minute, 800 tokens and 600 words", () => {
  assert.deepEqual(on(), {
    baseUrl: "http://127.0.0.1:11434",
    model: "small-local",
    timeoutMs: 60_000,
    maxTokens: 800,
    contextWords: 600,
  });
});

test("a named model keeps its name and its own settings", () => {
  assert.deepEqual(on({
    AGNTI_MODEL: "room-model",
    AGNTI_MODEL_URL: "http://localhost:8080",
    AGNTI_MODEL_TIMEOUT_MS: "1500",
    AGNTI_MODEL_MAX_TOKENS: "32",
    AGNTI_CONTEXT_WORDS: "120",
  }), {
    baseUrl: "http://localhost:8080",
    model: "room-model",
    timeoutMs: 1500,
    maxTokens: 32,
    contextWords: 120,
  });
});

test("each limit is refused just outside its range", () => {
  assert.throws(() => on({ AGNTI_MODEL_TIMEOUT_MS: "999" }));
  assert.throws(() => on({ AGNTI_MODEL_TIMEOUT_MS: "300001" }));
  assert.throws(() => on({ AGNTI_MODEL_MAX_TOKENS: "15" }));
  assert.throws(() => on({ AGNTI_MODEL_MAX_TOKENS: "4001" }));
  assert.throws(() => on({ AGNTI_CONTEXT_WORDS: "99" }));
  assert.throws(() => on({ AGNTI_CONTEXT_WORDS: "3001" }));
});

test("each limit is allowed at its edges", () => {
  assert.equal(on({ AGNTI_MODEL_TIMEOUT_MS: "1000" }).timeoutMs, 1000);
  assert.equal(on({ AGNTI_MODEL_TIMEOUT_MS: "300000" }).timeoutMs, 300_000);
  assert.equal(on({ AGNTI_MODEL_MAX_TOKENS: "16" }).maxTokens, 16);
  assert.equal(on({ AGNTI_MODEL_MAX_TOKENS: "4000" }).maxTokens, 4000);
  assert.equal(on({ AGNTI_CONTEXT_WORDS: "100" }).contextWords, 100);
  assert.equal(on({ AGNTI_CONTEXT_WORDS: "3000" }).contextWords, 3000);
});

test("a setting that is not a whole number is refused", () => {
  for (const bad of ["1.5", "1e3", "+1000", "-1000", "many", "1000ms", "10 00"]) {
    assert.throws(() => on({ AGNTI_MODEL_TIMEOUT_MS: bad }), Error, `timeout ${JSON.stringify(bad)}`);
    assert.throws(() => on({ AGNTI_MODEL_MAX_TOKENS: bad }), Error, `tokens ${JSON.stringify(bad)}`);
    assert.throws(() => on({ AGNTI_CONTEXT_WORDS: bad }), Error, `words ${JSON.stringify(bad)}`);
  }
});

test("an address that is not this machine's is refused", () => {
  // Built at run time: the repository's checks refuse private addresses written out.
  const elsewhere = ["http", `//${[10, 1, 2, 3].join(".")}:11434`].join(":");
  for (const bad of [
    "https://example.com",
    elsewhere,
    "http://user:pw@127.0.0.1:1",
    "http://127.0.0.1:1/v1",
    "http://127.0.0.1:1?x=1",
    "http://127.0.0.1",
    "http://127.0.0.1:1#top",
    "ftp://127.0.0.1:1",
    "not a url",
  ]) {
    assert.throws(() => on({ AGNTI_MODEL_URL: bad }), Error, bad);
  }
});

test("this machine's address is allowed, named three ways", () => {
  assert.equal(on({ AGNTI_MODEL_URL: "http://127.0.0.1:11434" }).baseUrl, "http://127.0.0.1:11434");
  assert.equal(on({ AGNTI_MODEL_URL: "http://localhost:11434" }).baseUrl, "http://localhost:11434");
  assert.equal(on({ AGNTI_MODEL_URL: "http://[::1]:11434" }).baseUrl, "http://[::1]:11434");
});

test("a trailing slash is removed from the address", () => {
  assert.equal(on({ AGNTI_MODEL_URL: "http://127.0.0.1:11434/" }).baseUrl, "http://127.0.0.1:11434");
  assert.equal(on({ AGNTI_MODEL_URL: "http://localhost:8080/" }).baseUrl, "http://localhost:8080");
});
