import { test } from "node:test";
import assert from "node:assert/strict";
import { chatSettings } from "../src/chat/settings.ts";

const DEFAULTS = {
  baseUrl: "http://127.0.0.1:11434",
  model: "small-local",
  timeoutMs: 60_000,
  maxTokens: 800,
  contextWords: 600,
};

const on = (env: Record<string, unknown> = {}) =>
  chatSettings({ AGNTI_MODEL: "small-local", ...env });

function refuses(run: () => unknown, includes: string, excludes = ""): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.name, "Error");
    assert.equal(error.message.includes(includes), true);
    if (excludes) assert.equal(error.message.includes(excludes), false);
    return true;
  });
}

test("empty input and nothing named leaves chat off without reading other settings", () => {
  assert.equal(chatSettings({}), null);
  assert.equal(chatSettings(Object.create(null)), null);
  assert.equal(chatSettings({ AGNTI_MODEL: "" }), null);
  assert.equal(chatSettings({ AGNTI_MODEL: "   " }), null);
  assert.equal(chatSettings({ AGNTI_MODEL: null }), null);
  assert.equal(chatSettings({ AGNTI_MODEL: "   ", AGNTI_MODEL_URL: "not a url" }), null);
});

test("a model with nothing else set uses the safe local defaults", () => {
  assert.deepEqual(on(), DEFAULTS);
});

test("missing, blank and null optional settings fall back to their defaults", () => {
  assert.deepEqual(
    on({
      AGNTI_MODEL_URL: "   ",
      AGNTI_MODEL_TIMEOUT_MS: " \t\n ",
      AGNTI_MODEL_MAX_TOKENS: "",
      AGNTI_CONTEXT_WORDS: "  ",
    }),
    DEFAULTS,
  );
  assert.deepEqual(
    on({
      AGNTI_MODEL_URL: null,
      AGNTI_MODEL_TIMEOUT_MS: null,
      AGNTI_MODEL_MAX_TOKENS: null,
      AGNTI_CONTEXT_WORDS: null,
    }),
    DEFAULTS,
  );
});

test("each limit is allowed at its largest value and refused one past it", () => {
  assert.equal(on({ AGNTI_MODEL_TIMEOUT_MS: "300000" }).timeoutMs, 300_000);
  assert.equal(on({ AGNTI_MODEL_MAX_TOKENS: "4000" }).maxTokens, 4000);
  assert.equal(on({ AGNTI_CONTEXT_WORDS: "3000" }).contextWords, 3000);

  refuses(() => on({ AGNTI_MODEL_TIMEOUT_MS: "300001" }), "AGNTI_MODEL_TIMEOUT_MS");
  refuses(() => on({ AGNTI_MODEL_MAX_TOKENS: "4001" }), "AGNTI_MODEL_MAX_TOKENS");
  refuses(() => on({ AGNTI_CONTEXT_WORDS: "3001" }), "AGNTI_CONTEXT_WORDS");
});

test("a limit of zero, below its minimum, negative or typed as words is refused", () => {
  const bad: Record<string, string[]> = {
    AGNTI_MODEL_TIMEOUT_MS: ["0", "-1", "-1000", "999", "many", "words"],
    AGNTI_MODEL_MAX_TOKENS: ["0", "-1", "-1000", "15", "many", "words"],
    AGNTI_CONTEXT_WORDS: ["0", "-1", "-1000", "99", "many", "words"],
  };
  for (const [key, values] of Object.entries(bad)) {
    for (const value of values) refuses(() => on({ [key]: value }), key);
  }
});

test("a limit that is not plain whole digits is refused", () => {
  const keys = ["AGNTI_MODEL_TIMEOUT_MS", "AGNTI_MODEL_MAX_TOKENS", "AGNTI_CONTEXT_WORDS"];
  const bad = ["1.5", "1e3", "+1000", "1000ms", "10 00", "1,000", "0x10", "9".repeat(400)];
  for (const key of keys) {
    for (const value of bad) refuses(() => on({ [key]: value }), key);
  }
});

test("wrong value types are refused with plain errors instead of crashing", () => {
  const bad: unknown[] = [42, true, {}, [], ["x"], Symbol("x"), 1n, () => "x"];
  for (const value of bad) {
    refuses(() => chatSettings({ AGNTI_MODEL: value }), "AGNTI_MODEL");
    for (const key of [
      "AGNTI_MODEL_URL",
      "AGNTI_MODEL_TIMEOUT_MS",
      "AGNTI_MODEL_MAX_TOKENS",
      "AGNTI_CONTEXT_WORDS",
    ]) {
      refuses(() => on({ [key]: value }), key);
    }
  }
});

// Fault: null, primitive or revoked-proxy environments threw TypeError on property reads.
test("wrong environment shapes are either off or a plain error", () => {
  const shapes: unknown[] = [
    null,
    undefined,
    0,
    1n,
    true,
    "AGNTI_MODEL=small-local",
    Symbol("env"),
    [["AGNTI_MODEL", "small-local"]],
    new Map(),
  ];
  for (const env of shapes) assert.equal(chatSettings(env), null);

  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  refuses(() => chatSettings(proxy), "AGNTI_MODEL");
});

// Fault: a throwing getter on env escaped as its own error instead of a plain message.
test("a throwing reader gives a plain error naming the setting", () => {
  const modelEnv = {
    get AGNTI_MODEL(): string {
      throw new Error("internal boom");
    },
  };
  refuses(() => chatSettings(modelEnv), "AGNTI_MODEL", "internal boom");

  const urlEnv = {
    AGNTI_MODEL: "small-local",
    get AGNTI_MODEL_URL(): string {
      throw new Error("internal boom");
    },
  };
  refuses(() => chatSettings(urlEnv), "AGNTI_MODEL_URL", "internal boom");

  const limitEnv = {
    AGNTI_MODEL: "small-local",
    get AGNTI_MODEL_TIMEOUT_MS(): string {
      throw new Error("internal boom");
    },
  };
  refuses(() => chatSettings(limitEnv), "AGNTI_MODEL_TIMEOUT_MS", "internal boom");
});

test("names such as toString and __proto__ as keys neither leak nor pollute", () => {
  const inherited = Object.create({ AGNTI_MODEL: "inherited" }) as Record<string, unknown>;
  inherited.toString = "not a model";
  assert.equal(chatSettings(inherited), null);

  const parsed = JSON.parse(
    '{"__proto__":{"AGNTI_MODEL":"polluted"},"toString":"not a model","constructor":"no"}',
  );
  assert.equal(chatSettings(parsed), null);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  assert.equal(on({ AGNTI_MODEL: "toString" }).model, "toString");
  assert.equal(on({ AGNTI_MODEL: "__proto__" }).model, "__proto__");
  assert.equal(({} as Record<string, unknown>).AGNTI_MODEL, undefined);
});

test("model names with quotes, emoji and non-English letters are kept intact", () => {
  const name = 'modèle "café" — 日本語 🙂 Привет';
  assert.equal(on({ AGNTI_MODEL: name }).model, name);
});

test("spaces around every setting are trimmed before use", () => {
  const got = on({
    AGNTI_MODEL: "  room-model  ",
    AGNTI_MODEL_URL: " \thttp://localhost:8080/  ",
    AGNTI_MODEL_TIMEOUT_MS: " 1500 ",
    AGNTI_MODEL_MAX_TOKENS: "\n32\t",
    AGNTI_CONTEXT_WORDS: " 120 ",
  });
  assert.deepEqual(got, {
    baseUrl: "http://localhost:8080",
    model: "room-model",
    timeoutMs: 1500,
    maxTokens: 32,
    contextWords: 120,
  });
});

test("a model address that is not a web address is refused plainly", () => {
  for (const bad of [
    "not a url",
    "://",
    "http://",
    "http://127.0.0.1:abc",
    "http://[::1",
    "http://127.0.0.1:65536",
  ]) {
    refuses(() => on({ AGNTI_MODEL_URL: bad }), "AGNTI_MODEL_URL");
  }
});

test("every refused part of a model address gives a plain error", () => {
  const bad = [
    "https://127.0.0.1:11434",
    "ftp://127.0.0.1:11434",
    "http://example.com:11434",
    "http://user:pw@127.0.0.1:11434",
    "http://127.0.0.1:11434/v1",
    "http://127.0.0.1:11434//",
    "http://127.0.0.1:11434?x=1",
    "http://127.0.0.1:11434#top",
  ];
  for (const address of bad) refuses(() => on({ AGNTI_MODEL_URL: address }), "AGNTI_MODEL_URL");
});

// Fault: URL drops the default port 80, so a valid address with :80 was refused as missing a port.
test("a named port is accepted at every edge, including the default port 80", () => {
  assert.equal(on({ AGNTI_MODEL_URL: "http://127.0.0.1:80" }).baseUrl, "http://127.0.0.1");
  assert.equal(on({ AGNTI_MODEL_URL: "http://localhost:80/" }).baseUrl, "http://localhost");
  assert.equal(on({ AGNTI_MODEL_URL: "http://[::1]:80" }).baseUrl, "http://[::1]");
  assert.equal(on({ AGNTI_MODEL_URL: "http://127.0.0.1:1" }).baseUrl, "http://127.0.0.1:1");
  assert.equal(
    on({ AGNTI_MODEL_URL: "http://127.0.0.1:65535" }).baseUrl,
    "http://127.0.0.1:65535",
  );

  refuses(() => on({ AGNTI_MODEL_URL: "http://127.0.0.1:0" }), "AGNTI_MODEL_URL");
  refuses(() => on({ AGNTI_MODEL_URL: "http://127.0.0.1" }), "AGNTI_MODEL_URL");
  refuses(() => on({ AGNTI_MODEL_URL: "http://127.0.0.1:" }), "AGNTI_MODEL_URL");
  refuses(() => on({ AGNTI_MODEL_URL: "http://127.0.0.1:65536" }), "AGNTI_MODEL_URL");
});

test("repeated calls give the same answer and do not share or change the result", () => {
  const env = {
    AGNTI_MODEL: "small-local",
    AGNTI_MODEL_URL: "http://localhost:8080",
  };
  const first = chatSettings(env);
  const second = chatSettings(env);
  assert.deepEqual(first, second);
  assert.notEqual(first, second);

  first!.model = "changed";
  first!.maxTokens = 1;
  assert.deepEqual(chatSettings(env), second);
  assert.equal(env.AGNTI_MODEL, "small-local");
});
