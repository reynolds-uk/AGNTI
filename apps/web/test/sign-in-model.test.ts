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

test("a wrong code gives its own line and clears the field", () => {
  assert.deepEqual(signInReplyFailure({ status: 401, error: "that code is not right" }), {
    kind: "wrong-code",
    words: WRONG_CODE_LINE,
    clearCode: true,
  });
  assert.equal(WRONG_CODE_LINE, "That code isn't right. Check it and try again.");
});

test("too many tries gives the waiting line without clearing the field", () => {
  assert.deepEqual(signInReplyFailure({ status: 429, error: "too many tries; wait a minute" }), {
    kind: "too-many",
    words: TOO_MANY_LINE,
    clearCode: false,
  });
  assert.equal(TOO_MANY_LINE, "Too many tries. Wait a minute, then try again.");
});

test("a reply with a wait time uses the server's wait", () => {
  assert.equal(
    signInReplyFailure({ status: 429, error: "too many tries; wait 45 seconds" }).words,
    "Too many tries. Wait 45 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "too many tries", retryAfter: 30 }).words,
    "Too many tries. Wait 30 seconds, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "too many tries; wait 2 minutes" }).words,
    "Too many tries. Wait 2 minutes, then try again.",
  );
  assert.equal(
    signInReplyFailure({ status: 429, error: "too many tries", retryAfter: 60 }).words,
    TOO_MANY_LINE,
  );
  assert.equal(tooManyWords(1), "Too many tries. Wait 1 second, then try again.");
});

test("a network failure says the server can't be reached", () => {
  assert.deepEqual(signInFailure(new TypeError("Failed to fetch")), {
    kind: "unreachable",
    words: UNREACHABLE_LINE,
    clearCode: false,
  });
  assert.equal(UNREACHABLE_LINE, "Can't reach your AGNTI. Check you're on your private network.");
});

test("an unknown status gives the general line", () => {
  assert.deepEqual(signInFailure(Object.assign(new Error("error 500"), { status: 500 })), {
    kind: "other",
    words: OTHER_LINE,
    clearCode: false,
  });
  assert.equal(OTHER_LINE, "Sign-in didn't work. Try again.");
});

test("signInFailure reads a server error's status and wait", () => {
  const wrong = Object.assign(new Error("that code is not right"), { status: 401 });
  assert.deepEqual(signInFailure(wrong), {
    kind: "wrong-code",
    words: WRONG_CODE_LINE,
    clearCode: true,
  });
  const wait = Object.assign(new Error("too many tries; wait 20 seconds"), { status: 429 });
  assert.equal(signInFailure(wait).words, "Too many tries. Wait 20 seconds, then try again.");
});

test("the button is off while busy or the field is empty, with a reason", () => {
  assert.equal(signInButtonDisabled({ code: "", busy: false }), true);
  assert.equal(signInDisabledReason({ code: "", busy: false }), "Enter the sign-in code first.");
  assert.equal(signInButtonDisabled({ code: "   ", busy: false }), true);
  assert.equal(signInDisabledReason({ code: "   ", busy: false }), "Enter the sign-in code first.");

  assert.equal(signInButtonDisabled({ code: "ABCDE", busy: false }), false);
  assert.equal(signInDisabledReason({ code: "ABCDE", busy: false }), null);

  assert.equal(signInButtonDisabled({ code: "ABCDE", busy: true }), true);
  assert.equal(signInDisabledReason({ code: "ABCDE", busy: true }), "Signing in. Wait for this try to finish.");
  assert.equal(signInButtonDisabled({ code: "", busy: true }), true);
  assert.equal(signInDisabledReason({ code: "", busy: true }), "Signing in. Wait for this try to finish.");
});
