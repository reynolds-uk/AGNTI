import test from "node:test";
import assert from "node:assert/strict";
import {
  OTHER_LINE,
  TOO_MANY_LINE,
  UNREACHABLE_LINE,
  WRONG_CODE_LINE,
  signInButtonDisabled,
  signInDisabledReason,
  signInFailure,
  signInReplyFailure,
  tooManyWords,
} from "../src/sign-in-model.ts";
import { api } from "../src/api.ts";

test("an empty or whitespace-only code keeps the button off and asks for the code", () => {
  for (const code of ["", " ", "   ", "\t", "\n\r", " \u00a0 "]) {
    assert.equal(signInButtonDisabled({ code, busy: false }), true, JSON.stringify(code));
    assert.equal(signInDisabledReason({ code, busy: false }), "Enter the sign-in code first.", JSON.stringify(code));
  }
});

test("a busy try keeps the button off and says to wait for it", () => {
  for (const code of ["", "ABCDE", "   "]) {
    assert.equal(signInButtonDisabled({ code, busy: true }), true, JSON.stringify(code));
    assert.equal(signInDisabledReason({ code, busy: true }), "Signing in. Wait for this try to finish.");
  }
});

test("a full 20-letter code and text past that length both count as entered", () => {
  for (const code of ["ABCDE12345FGHIJ67890", "ABCDE12345FGHIJ678901", `  ${"A".repeat(5000)}  `]) {
    assert.equal(signInButtonDisabled({ code, busy: false }), false);
    assert.equal(signInDisabledReason({ code, busy: false }), null);
  }
});

test("quotes, emoji and non-English letters count as a typed code", () => {
  for (const code of ['"code"', "🙂", "日本語", "Résumé", "  'ok' — café  "]) {
    assert.equal(signInButtonDisabled({ code, busy: false }), false, code);
    assert.equal(signInDisabledReason({ code, busy: false }), null, code);
  }
});

test("calling the failure functions again gives the same answer", () => {
  const replies = [
    { status: 401, error: "that code is not right" },
    { status: 429, error: "too many tries; wait 20 seconds" },
    { status: 500, error: "boom" },
  ];
  for (const reply of replies) {
    const before = { ...reply };
    const first = signInReplyFailure(reply);
    const second = signInReplyFailure(reply);
    assert.deepEqual(second, first);
    assert.deepEqual(reply, before);
  }
  const error = Object.assign(new Error("too many tries; wait 30 seconds"), { status: 429 });
  assert.deepEqual(signInFailure(error), signInFailure(error));
});

test("a 401 reply gives the wrong-code line and never the server's text", () => {
  const rawTexts = [
    "that code is not right",
    'code "Résumé" 🙂 日本語 was refused',
    "<script>alert(1)</script>",
    "wait 45 seconds",
    "",
    null,
  ];
  for (const error of rawTexts) {
    const failure = signInReplyFailure({ status: 401, error });
    assert.deepEqual(failure, { kind: "wrong-code", words: WRONG_CODE_LINE, clearCode: true });
    if (typeof error === "string" && error.length > 0) {
      assert.equal(failure.words.includes(error), false);
    }
  }
});

test("a 429 reply gives the waiting line without clearing the field", () => {
  for (const error of ["too many tries; wait a minute", "too many tries", 'raw "text" 🙂 日本語', "", null, undefined]) {
    const failure = signInReplyFailure({ status: 429, error });
    assert.deepEqual(failure, { kind: "too-many", words: TOO_MANY_LINE, clearCode: false });
  }
});

test("a wait stated in the error text sets the line in seconds or minutes", () => {
  assert.equal(
    signInReplyFailure({ status: 429, error: "too many tries; wait 45 seconds" }).words,
    "Too many tries. Wait 45 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "wait 1 second" }).words,
    "Too many tries. Wait 1 second, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "wait for 2 minutes" }).words,
    "Too many tries. Wait 2 minutes, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "wait a second" }).words,
    "Too many tries. Wait 1 second, then try again.",
  );
  assert.equal(signInReplyFailure({ status: 429, error: "wait for a minute" }).words, TOO_MANY_LINE);
  assert.equal(
    signInReplyFailure({ status: 429, error: "wait 45 secs" }).words,
    "Too many tries. Wait 45 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "wait 5 mins" }).words,
    "Too many tries. Wait 5 minutes, then try again.",
  );
});

test("wait words among quotes, emoji and other languages are still read as a wait", () => {
  assert.equal(
    signInReplyFailure({ status: 429, error: "«wait 10 seconds» 🙂 日本語" }).words,
    "Too many tries. Wait 10 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "too many tries; wait 2 secs, please" }).words,
    "Too many tries. Wait 2 seconds, then try again.",
  );
  assert.equal(signInReplyFailure({ status: 429, error: "wait one minute" }).words, TOO_MANY_LINE);
});

test("a numeric retry-after sets the wait and rounds fractions up to whole seconds", () => {
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: 30 }).words,
    "Too many tries. Wait 30 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: 0.5 }).words,
    "Too many tries. Wait 1 second, then try again.",
  );
  assert.equal(signInReplyFailure({ status: 429, retryAfter: 59.1 }).words, TOO_MANY_LINE);
  assert.equal(signInReplyFailure({ status: 429, retryAfter: 60 }).words, TOO_MANY_LINE);
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: 120 }).words,
    "Too many tries. Wait 2 minutes, then try again.",
  );
});

test("a retry-after given as text is read as a number or as words", () => {
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: " 30 " }).words,
    "Too many tries. Wait 30 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: "45.2" }).words,
    "Too many tries. Wait 46 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: "wait 15 seconds" }).words,
    "Too many tries. Wait 15 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: "wait 3 minutes" }).words,
    "Too many tries. Wait 3 minutes, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: "later", error: "wait 25 seconds" }).words,
    "Too many tries. Wait 25 seconds, then try again.",
  );
});

test("a wait of zero is ignored and the line falls back to a minute", () => {
  assert.equal(signInReplyFailure({ status: 429, retryAfter: 0, error: "too many tries" }).words, TOO_MANY_LINE);
  assert.equal(signInReplyFailure({ status: 429, retryAfter: "0", error: "too many tries" }).words, TOO_MANY_LINE);
  assert.equal(signInReplyFailure({ status: 429, retryAfter: "0.0", error: "too many tries" }).words, TOO_MANY_LINE);
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: 0, error: "wait 20 seconds" }).words,
    "Too many tries. Wait 20 seconds, then try again.",
  );
  assert.equal(tooManyWords(0), TOO_MANY_LINE);
});

test("a negative wait is ignored and never shown", () => {
  for (const retryAfter of [-1, -30, -0.5, "-5", "-999"]) {
    const failure = signInReplyFailure({ status: 429, retryAfter, error: "too many tries" });
    assert.equal(failure.words, TOO_MANY_LINE, String(retryAfter));
  }
  assert.equal(tooManyWords(-1), TOO_MANY_LINE);
  assert.equal(tooManyWords(-60), TOO_MANY_LINE);
  assert.equal(signInReplyFailure({ status: 429, error: "wait -5 seconds" }).words, TOO_MANY_LINE);
});

test("the longest wait accepted is one hour and one second past it says a minute", () => {
  assert.equal(
    signInReplyFailure({ status: 429, retryAfter: 3600 }).words,
    "Too many tries. Wait 60 minutes, then try again.",
  );
  assert.equal(tooManyWords(3600), "Too many tries. Wait 60 minutes, then try again.");
  assert.equal(signInReplyFailure({ status: 429, retryAfter: 3601 }).words, TOO_MANY_LINE);
  assert.equal(signInReplyFailure({ status: 429, retryAfter: "3601" }).words, TOO_MANY_LINE);
  assert.equal(tooManyWords(3601), TOO_MANY_LINE);
  assert.equal(
    signInReplyFailure({ status: 429, error: "wait 60 minutes" }).words,
    "Too many tries. Wait 60 minutes, then try again.",
  );
  assert.equal(signInReplyFailure({ status: 429, error: "wait 61 minutes" }).words, TOO_MANY_LINE);
});

test("a huge wait is never shown as a huge or scientific number", () => {
  const rawWaits = [Number.MAX_VALUE, 1e21, 1e308, Infinity, -Infinity, "9".repeat(400), `1${"0".repeat(30)}`];
  for (const raw of rawWaits) {
    const words = signInReplyFailure({ status: 429, retryAfter: raw }).words;
    assert.equal(words, TOO_MANY_LINE, String(raw));
    assert.doesNotMatch(words, /e\+|\d{4,}/);
  }
  for (const raw of ["wait 999999999999 seconds", "wait 999999999999 minutes"]) {
    const words = signInReplyFailure({ status: 429, error: raw }).words;
    assert.equal(words, TOO_MANY_LINE, raw);
    assert.doesNotMatch(words, /\d{4,}/);
  }
  for (const value of [Number.MAX_VALUE, 1e21, Infinity, NaN]) {
    assert.equal(tooManyWords(value), TOO_MANY_LINE, String(value));
  }
});

test("a retry-after of the wrong type is ignored", () => {
  const badValues: unknown[] = [{}, [], true, false, Symbol("wait"), () => 30, new Date(0), "many", "NaN", "1e3"];
  for (const bad of badValues) {
    const reply = { status: 429, retryAfter: bad as number };
    assert.equal(signInReplyFailure(reply).words, TOO_MANY_LINE, String(bad));
  }
});

// Fault: a 429 reply whose error was not a string (a symbol threw, a function was read as text) did not fall back to the plain waiting line.
test("a 429 reply whose error field is the wrong type still shows the waiting line", () => {
  for (const error of [Symbol("boom"), 42, true, {}, [], () => "wait 30 seconds"]) {
    const reply = { status: 429, error: error as string };
    assert.equal(signInReplyFailure(reply).words, TOO_MANY_LINE, String(error));
  }
});

// Fault: signInReplyFailure threw when given a reply that was not an object instead of returning the general line.
test("a reply that is not an object gives the general line instead of throwing", () => {
  for (const bad of [null, undefined, "429", 429, true, []]) {
    assert.deepEqual(signInReplyFailure(bad as never), {
      kind: "other",
      words: OTHER_LINE,
      clearCode: false,
    });
  }
});

test("every status the sign-in route can send maps to the right plain line", () => {
  assert.deepEqual(signInReplyFailure({ status: 200, error: "signedIn true raw" }), {
    kind: "other",
    words: OTHER_LINE,
    clearCode: false,
  });
  for (const status of [400, 403, 404, 500, 503]) {
    const failure = signInReplyFailure({ status, error: "raw server text wait 45 seconds" });
    assert.deepEqual(failure, { kind: "other", words: OTHER_LINE, clearCode: false }, String(status));
    assert.equal(failure.words.includes("raw server text"), false);
  }
  assert.deepEqual(signInReplyFailure({ status: 401, error: "that code is not right" }), {
    kind: "wrong-code",
    words: WRONG_CODE_LINE,
    clearCode: true,
  });
  assert.deepEqual(signInReplyFailure({ status: 429, error: "too many tries; wait a minute" }), {
    kind: "too-many",
    words: TOO_MANY_LINE,
    clearCode: false,
  });
});

test("a status the route never sends gives the general line", () => {
  for (const status of [0, -1, 401.5, 418, 302, 599, NaN, Infinity]) {
    const failure = signInReplyFailure({ status, error: "wait 45 seconds" });
    assert.deepEqual(failure, { kind: "other", words: OTHER_LINE, clearCode: false }, String(status));
  }
});

test("signInFailure reads every reply status and wait field from an error", () => {
  const wrong = Object.assign(new Error("raw"), { status: 401 });
  assert.deepEqual(signInFailure(wrong), { kind: "wrong-code", words: WRONG_CODE_LINE, clearCode: true });

  const limited = Object.assign(new Error("raw"), { status: 429, retryAfter: 25 });
  assert.equal(signInFailure(limited).words, "Too many tries. Wait 25 seconds, then try again.");

  const viaSeconds = Object.assign(new Error("raw"), { status: 429, retryAfterSeconds: 35 });
  assert.equal(signInFailure(viaSeconds).words, "Too many tries. Wait 35 seconds, then try again.");

  const nullFirst = Object.assign(new Error("raw"), { status: 429, retryAfter: null, retryAfterSeconds: 40 });
  assert.equal(signInFailure(nullFirst).words, "Too many tries. Wait 40 seconds, then try again.");

  const fromText = Object.assign(new Error("too many tries; wait 2 minutes"), { status: 429 });
  assert.equal(signInFailure(fromText).words, "Too many tries. Wait 2 minutes, then try again.");

  for (const status of [400, 403, 500]) {
    const failure = signInFailure(Object.assign(new Error("raw"), { status }));
    assert.deepEqual(failure, { kind: "other", words: OTHER_LINE, clearCode: false }, String(status));
  }
});

test("a thrown value with no finite status says the server can't be reached", () => {
  const failures: unknown[] = [
    new TypeError("Failed to fetch"),
    null,
    undefined,
    "offline",
    42,
    true,
    [],
    {},
    { status: "401" },
    { status: NaN },
    { status: Infinity },
    { status: -Infinity },
    { message: "offline" },
  ];
  for (const error of failures) {
    assert.deepEqual(signInFailure(error), {
      kind: "unreachable",
      words: UNREACHABLE_LINE,
      clearCode: false,
    }, String(error));
  }
});

test("an error whose status is text is treated as unreachable, not as a server reply", () => {
  const error = Object.assign(new Error("wait 45 seconds"), { status: "429", retryAfter: 45 });
  assert.deepEqual(signInFailure(error), {
    kind: "unreachable",
    words: UNREACHABLE_LINE,
    clearCode: false,
  });
});

test("a 429 error with non-text or wrong wait fields still gives the plain waiting line", () => {
  const cases = [
    { status: 429, error: Symbol("wait"), message: Symbol("too many") },
    { status: 429, message: "too many tries", retryAfter: Symbol("30") },
    { status: 429, message: "too many tries", retryAfter: {}, retryAfterSeconds: [] },
    { status: 429, message: 42, retryAfter: true },
  ];
  for (const extra of cases) {
    const error = Object.assign(new Error("ignored"), extra);
    assert.equal(signInFailure(error).words, TOO_MANY_LINE, String(extra.status));
  }
});

test("a sign-in reply whose body is not JSON gives a plain line and never the raw body", async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response("not json 🙂 wait 45 seconds", { status: 500 })) as typeof fetch;
    let caught: unknown;
    try { await api.signIn("ABCDE"); } catch (e) { caught = e; }
    assert.deepEqual(signInFailure(caught), { kind: "other", words: OTHER_LINE, clearCode: false });

    globalThis.fetch = (async () => new Response("not json", { status: 401 })) as typeof fetch;
    caught = undefined;
    try { await api.signIn("ABCDE"); } catch (e) { caught = e; }
    assert.deepEqual(signInFailure(caught), { kind: "wrong-code", words: WRONG_CODE_LINE, clearCode: true });

    globalThis.fetch = (async () => new Response("not json", { status: 429 })) as typeof fetch;
    caught = undefined;
    try { await api.signIn("ABCDE"); } catch (e) { caught = e; }
    assert.equal(signInFailure(caught).words, TOO_MANY_LINE);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("no failure line ever repeats a server's raw error text", () => {
  const raw = 'server raw "Résumé" 🙂 日本語 <b>wait 45 seconds</b>';
  const failures = [
    signInReplyFailure({ status: 401, error: raw }),
    signInReplyFailure({ status: 429, error: raw }),
    signInReplyFailure({ status: 403, error: raw }),
    signInFailure(Object.assign(new Error(raw), { status: 500 })),
    signInFailure(Object.assign(new Error(raw), { status: 401 })),
    signInFailure(Object.assign(new Error(raw), { status: 429 })),
  ];
  for (const failure of failures) {
    assert.equal(failure.words.includes(raw), false);
    assert.equal(failure.words.includes("server raw"), false);
    assert.equal(failure.words.includes("日本語"), false);
    assert.equal(failure.words.includes("<b>"), false);
  }
});

test("tooManyWords writes plain seconds or minutes for tiny and fractional waits", () => {
  assert.equal(tooManyWords(), TOO_MANY_LINE);
  assert.equal(tooManyWords(null), TOO_MANY_LINE);
  assert.equal(tooManyWords(0.1), "Too many tries. Wait 1 second, then try again.");
  assert.equal(tooManyWords(1.2), "Too many tries. Wait 2 seconds, then try again.");
  assert.equal(tooManyWords(59.2), TOO_MANY_LINE);
  assert.equal(tooManyWords(60.1), "Too many tries. Wait 61 seconds, then try again.");
  assert.equal(tooManyWords(180), "Too many tries. Wait 3 minutes, then try again.");
  assert.equal(tooManyWords(NaN), TOO_MANY_LINE);
  assert.equal(tooManyWords(Infinity), TOO_MANY_LINE);
});
