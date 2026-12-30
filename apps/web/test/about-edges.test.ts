import assert from "node:assert/strict";
import test from "node:test";

import { aboutLine, isAboutReply } from "../src/about-model.ts";
import { getAbout } from "../src/about-api.ts";
import type { FetchLike } from "../src/about-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";

type Call = { url: string; init: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function reply(body: unknown, status = 200): { fetchFn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse(body, status);
  };
  return { fetchFn, calls };
}

function rawFetch(response: () => Response): FetchLike {
  return async () => response();
}

test("an empty or missing reply gives no line and is refused", () => {
  for (const empty of [undefined, null, {}, [], "", 0, false]) {
    assert.equal(isAboutReply(empty), false, JSON.stringify(empty));
    assert.equal(aboutLine(empty), null, JSON.stringify(empty));
  }
});

test("a release of exactly 40 allowed characters is accepted and shown", () => {
  const release = "a".repeat(40);
  assert.equal(isAboutReply({ release, schema: 9 }), true);
  assert.equal(aboutLine({ release, schema: 9 }), `Version ${release}, record schema 9`);

  const mixed = "AbCz09._-x".repeat(4);
  assert.equal(mixed.length, 40);
  assert.equal(isAboutReply({ release: mixed, schema: 1 }), true);
  assert.equal(aboutLine({ release: mixed, schema: 1 }), `Version ${mixed}, record schema 1`);
});

test("a release of 41 characters is refused and gives no line", () => {
  assert.equal(isAboutReply({ release: "a".repeat(41), schema: 9 }), false);
  assert.equal(aboutLine({ release: "a".repeat(41), schema: 9 }), null);
});

test("a release that is an empty string is refused and gives no line", () => {
  assert.equal(isAboutReply({ release: "", schema: 9 }), false);
  assert.equal(aboutLine({ release: "", schema: 9 }), null);
});

test("a release with quotes, emoji or non-English letters is refused", () => {
  for (const release of [
    `1.0"quote"`,
    `'1.0'`,
    "1.0 🚀",
    "café",
    "naïve",
    "日本語",
    "版本",
    "۱.۰",
  ]) {
    assert.equal(isAboutReply({ release, schema: 9 }), false, release);
    assert.equal(aboutLine({ release, schema: 9 }), null, release);
  }
});

test("a release with spaces or a trailing newline is refused", () => {
  for (const release of ["1 0", "1.0 ", " 1.0", "1.0\t", "1.0\n", "1.0\r\n"]) {
    assert.equal(isAboutReply({ release, schema: 9 }), false, JSON.stringify(release));
    assert.equal(aboutLine({ release, schema: 9 }), null, JSON.stringify(release));
  }
});

test("a release of the wrong type is refused", () => {
  for (const release of [7, true, {}, [], ["1.0"], new String("1.0"), { toString: () => "1.0" }]) {
    assert.equal(isAboutReply({ release, schema: 9 }), false, String(release));
    assert.equal(aboutLine({ release, schema: 9 }), null, String(release));
  }
});

test("wrong top-level shapes are refused", () => {
  for (const input of [
    "text",
    42,
    true,
    Symbol("x"),
    () => {},
    ["1.0", 9],
    { release: "1.0" },
    { schema: 9 },
    { release: { value: "1.0" }, schema: 9 },
    { release: "1.0", schema: { value: 9 } },
  ]) {
    assert.equal(isAboutReply(input), false, String(input));
    assert.equal(aboutLine(input), null, String(input));
  }
});

test("a schema that is not a whole number is refused", () => {
  for (const schema of [1.5, 0.1, NaN, Infinity, -Infinity]) {
    assert.equal(isAboutReply({ release: "1.0", schema }), false, String(schema));
    assert.equal(aboutLine({ release: "1.0", schema }), null, String(schema));
  }
});

test("a schema outside safe non-negative integers is refused", () => {
  for (const schema of [-1, -9, Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER, 1e21]) {
    assert.equal(isAboutReply({ release: "1.0", schema }), false, String(schema));
    assert.equal(aboutLine({ release: "1.0", schema }), null, String(schema));
  }
});

test("the largest safe schema is accepted and shown in the line", () => {
  const schema = Number.MAX_SAFE_INTEGER;
  assert.equal(isAboutReply({ release: null, schema }), true);
  assert.equal(aboutLine({ release: null, schema }), `Version not set, record schema ${schema}`);
});

test("a schema of the wrong type is refused", () => {
  for (const schema of ["9", true, null, undefined, {}, [], 9n, new Number(9)]) {
    assert.equal(isAboutReply({ release: "1.0", schema }), false, String(schema));
    assert.equal(aboutLine({ release: "1.0", schema }), null, String(schema));
  }
});

test("a schema of zero is accepted and shown as record zero", () => {
  assert.equal(isAboutReply({ release: "1.0", schema: 0 }), true);
  assert.equal(aboutLine({ release: "1.0", schema: 0 }), "Version 1.0, record schema 0");
});

test("extra fields in a valid reply do not change the version line", () => {
  const input = { release: "2026.12.19", schema: 9, extra: "ignored" };
  assert.equal(isAboutReply(input), true);
  assert.equal(aboutLine(input), "Version 2026.12.19, record schema 9");
});

test("repeated calls give the same answer and leave the reply unchanged", () => {
  const input = { release: "2026.12.19", schema: 9 };
  const snapshot = { ...input };
  const firstLine = aboutLine(input);
  const secondLine = aboutLine(input);
  assert.equal(firstLine, secondLine);
  assert.deepEqual(input, snapshot);
  assert.equal(isAboutReply(input), isAboutReply(input));
});

test("getAbout accepts a reply with a 40-character release and the largest schema", async () => {
  const release = "a".repeat(40);
  const { fetchFn, calls } = reply({ release, schema: Number.MAX_SAFE_INTEGER });
  const result = await getAbout(fetchFn);
  assert.deepEqual(result, { release, schema: Number.MAX_SAFE_INTEGER });
  assert.equal(calls.length, 1);
});

test("getAbout accepts a 299 reply as success", async () => {
  const { fetchFn } = reply({ release: null, schema: 0 }, 299);
  const result = await getAbout(fetchFn);
  assert.deepEqual(result, { release: null, schema: 0 });
});

test("getAbout sends GET with same-origin credentials and no body or headers", async () => {
  const { fetchFn, calls } = reply({ release: "2026.12.19", schema: 9 });
  await getAbout(fetchFn);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/about");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.headers, undefined);
});

test("getAbout drops extra fields from a valid reply", async () => {
  const { fetchFn } = reply({ release: "2026.12.19", schema: 9, extra: "ignored" });
  const result = await getAbout(fetchFn);
  assert.deepEqual(result, { release: "2026.12.19", schema: 9 });
  assert.deepEqual(Object.keys(result).sort(), ["release", "schema"]);
});

test("getAbout rejects an empty 200 or 204 response body as unreadable", async () => {
  await assert.rejects(getAbout(rawFetch(() => new Response(null, { status: 200 }))), {
    message: UNREADABLE,
  });
  await assert.rejects(getAbout(rawFetch(() => new Response(null, { status: 204 }))), {
    message: UNREADABLE,
  });
});

test("getAbout rejects a reply that is not JSON as unreadable", async () => {
  await assert.rejects(
    getAbout(rawFetch(() => new Response("<html>ok</html>", { status: 200 }))),
    { message: UNREADABLE },
  );
});

test("getAbout rejects a top-level reply that is not an object", async () => {
  for (const body of [[], null, "text", 42, true]) {
    await assert.rejects(getAbout(reply(body).fetchFn), { message: UNREADABLE }, JSON.stringify(body));
  }
});

test("getAbout rejects an empty release string as unreadable", async () => {
  await assert.rejects(getAbout(reply({ release: "", schema: 9 }).fetchFn), {
    message: UNREADABLE,
  });
});

test("getAbout rejects a release longer than 40 characters as unreadable", async () => {
  await assert.rejects(getAbout(reply({ release: "a".repeat(41), schema: 9 }).fetchFn), {
    message: UNREADABLE,
  });
});

test("getAbout rejects a schema that is not a whole number as unreadable", async () => {
  for (const schema of [1.5, NaN, Infinity, -1, "9"]) {
    await assert.rejects(
      getAbout(reply({ release: "1.0", schema }).fetchFn),
      { message: UNREADABLE },
      String(schema),
    );
  }
});

test("getAbout on a 300 reply throws the server error words", async () => {
  const { fetchFn } = reply({ error: "Moved." }, 300);
  await assert.rejects(getAbout(fetchFn), { message: "Moved." });
});

test("getAbout on a 401 with error words signs out once and throws them", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn } = reply({ error: "Please sign in again." }, 401);
    await assert.rejects(getAbout(fetchFn), { message: "Please sign in again." });
    assert.equal(signedOutCalls, 1);
  } finally {
    off();
  }
});

test("getAbout on a 401 with an unreadable body signs out and uses the status fallback", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const fetchFn = rawFetch(() => new Response("not json", { status: 401 }));
    await assert.rejects(getAbout(fetchFn), { message: "You're signed out. Sign in again to continue." });
    assert.equal(signedOutCalls, 1);
  } finally {
    off();
  }
});

test("getAbout signs out on every repeated 401 and throws each time", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn, calls } = reply({ error: "sign in first" }, 401);
    await assert.rejects(getAbout(fetchFn), { message: "You're signed out. Sign in again to continue." });
    await assert.rejects(getAbout(fetchFn), { message: "You're signed out. Sign in again to continue." });
    assert.equal(signedOutCalls, 2);
    assert.equal(calls.length, 2);
  } finally {
    off();
  }
});

test("getAbout on a 500 throws the error words and does not sign out", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const { fetchFn } = reply({ error: "Something broke." }, 500);
    await assert.rejects(getAbout(fetchFn), { message: "Something broke." });
    assert.equal(signedOutCalls, 0);
  } finally {
    off();
  }
});

test("getAbout on a non-401 error with an empty error string uses the status fallback", async () => {
  const { fetchFn } = reply({ error: "" }, 400);
  await assert.rejects(getAbout(fetchFn), { message: "Something went wrong in AGNTI. Try again in a moment." });
});

test("getAbout on a non-401 error with a non-string error value uses the status fallback", async () => {
  const { fetchFn } = reply({ error: 42 }, 404);
  await assert.rejects(getAbout(fetchFn), { message: "That is not here any more. Go back and look again." });
});

test("getAbout on a non-401 error with an array body uses the status fallback", async () => {
  const { fetchFn } = reply(["oops"], 422);
  await assert.rejects(getAbout(fetchFn), { message: "Something went wrong in AGNTI. Try again in a moment." });
});

test("getAbout on a non-401 error with an unreadable body uses the status fallback", async () => {
  const fetchFn = rawFetch(() => new Response("not json", { status: 503 }));
  await assert.rejects(getAbout(fetchFn), { message: "AGNTI is not answering just now. Its computer may be starting. Try again in a minute." });
});

test("a failed fetch rejects with its own error and signs nobody out", async () => {
  const reason = "AGNTI did not answer. Try again.";
  const fetchFn: FetchLike = async () => {
    throw new Error(reason);
  };
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    await assert.rejects(getAbout(fetchFn), { message: reason });
    assert.equal(signedOutCalls, 0);
  } finally {
    off();
  }
});

test("repeated getAbout calls read the route each time and give equal results", async () => {
  const { fetchFn, calls } = reply({ release: "2026.12.19", schema: 9 });
  const first = await getAbout(fetchFn);
  const second = await getAbout(fetchFn);
  assert.deepEqual(first, second);
  assert.notEqual(first, second);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
});

test("getAbout without a fetch function uses globalThis.fetch and restores it", async () => {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  try {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return jsonResponse({ release: "2026.12.19", schema: 9 });
    }) as typeof fetch;
    const result = await getAbout();
    assert.deepEqual(result, { release: "2026.12.19", schema: 9 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/about");
    assert.equal(calls[0].init.method, "GET");
  } finally {
    globalThis.fetch = original;
  }
});
