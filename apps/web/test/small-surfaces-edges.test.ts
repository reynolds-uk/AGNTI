import assert from "node:assert/strict";
import test from "node:test";

import {
  PASSKEY_DEFAULT_NAME,
  PASSKEY_NAME_ERROR,
  deviceWords,
  passkeyAnnouncement,
  passkeyNameError,
  passkeySurface,
  passkeyTitle,
} from "../src/device-words.ts";
import type { PasskeySurfaceInput, PasskeySurfaceState } from "../src/device-words.ts";
import {
  FEEDBACK_EMPTY_HINT,
  FEEDBACK_ERROR_FALLBACK,
  FEEDBACK_SENT_STATUS,
  FEEDBACK_SENDING_LABEL,
  checkFeedback,
  feedbackAnnouncement,
  feedbackSurface,
} from "../src/feedback-model.ts";
import type { FeedbackSurfaceInput, FeedbackSurfaceState } from "../src/feedback-model.ts";
import { sendFeedback } from "../src/feedback-api.ts";
import { onSignedOut } from "../src/signed-out.ts";

const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const DESK_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
const OTHER_UA = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36";

function passkeyInput(overrides: Partial<PasskeySurfaceInput> = {}): PasskeySurfaceInput {
  return {
    online: true,
    checking: false,
    available: true,
    name: PASSKEY_DEFAULT_NAME,
    saving: false,
    failure: null,
    done: false,
    userAgent: PHONE_UA,
    ...overrides,
  };
}

function feedbackInput(overrides: Partial<FeedbackSurfaceInput> = {}): FeedbackSurfaceInput {
  return {
    online: true,
    open: false,
    note: "",
    waiting: false,
    error: null,
    sent: false,
    ...overrides,
  };
}

test("empty and unknown device descriptions use the plain general sign-in", () => {
  for (const userAgent of ["", "   ", "unknown", "a watch with no name", "🙂"]) {
    assert.equal(deviceWords(userAgent), "your device's sign-in");
  }
});

test("a device the app can name still names it with emoji or non-English text around it", () => {
  assert.equal(deviceWords(`${PHONE_UA} 🙂`), "Face ID");
  assert.equal(deviceWords(`${DESK_UA} café`), "Touch ID");
  assert.equal(deviceWords(OTHER_UA), "your device's sign-in");
  assert.equal(deviceWords("café 日本語 🙂"), "your device's sign-in");
});

// Fault: a non-string device description was handed to the regular expression and threw on a symbol or broken stringifier; it now falls back to the general sign-in.
test("a wrong-typed device description falls back instead of throwing", () => {
  const values: unknown[] = [
    null,
    undefined,
    42,
    true,
    {},
    [],
    Symbol("x"),
    new String("iPhone"),
    { toString: () => { throw new Error("broken"); } },
  ];
  for (let i = 0; i < values.length; i += 1) {
    assert.equal(deviceWords(values[i] as string), "your device's sign-in", `value ${i}`);
  }
});

test("a passkey name is accepted from one to forty characters and refused past that", () => {
  assert.equal(passkeyNameError(""), PASSKEY_NAME_ERROR);
  assert.equal(passkeyNameError("   \n\t "), PASSKEY_NAME_ERROR);
  assert.equal(passkeyNameError("x"), null);
  assert.equal(passkeyNameError("x".repeat(40)), null);
  assert.equal(passkeyNameError("x".repeat(41)), PASSKEY_NAME_ERROR);
  assert.equal(passkeyNameError(`  ${"x".repeat(40)}  `), null);
  assert.equal(passkeyNameError(`  ${"x".repeat(41)}  `), PASSKEY_NAME_ERROR);
  assert.equal(passkeyNameError("🙂".repeat(20)), null);
  assert.equal(passkeyNameError(`"Kitchen" café 日本語 🙂`), null);
});

// Fault: a non-string passkey name was trimmed and threw; it is now refused with the plain name error.
test("a wrong-typed passkey name is refused without throwing", () => {
  const values: unknown[] = [
    null,
    undefined,
    7,
    true,
    {},
    [],
    Symbol("x"),
    { toString: () => { throw new Error("broken"); } },
  ];
  for (let i = 0; i < values.length; i += 1) {
    assert.equal(passkeyNameError(values[i] as string), PASSKEY_NAME_ERROR, `value ${i}`);
  }
});

// Fault: passkeyTitle threw on non-string words; it now gives empty safety for anything it cannot title.
test("passkey titles capitalise plain words and handle empty or wrong input safely", () => {
  assert.equal(passkeyTitle("your device's sign-in"), "Your device's sign-in");
  assert.equal(passkeyTitle("face ID"), "Face ID");
  assert.equal(passkeyTitle(""), "");
  assert.equal(passkeyTitle("🙂 phone"), "🙂 phone");
  assert.equal(passkeyTitle("éclair"), "Éclair");
  for (const value of [null, undefined, 42, {}, [], Symbol("x")]) {
    assert.equal(passkeyTitle(value as string), "");
  }
});

// Fault: a passkey surface input missing its failure field treated undefined as a failure; missing failure now means no failure.
test("a passkey surface with a missing failure field is ready rather than failed", () => {
  const withoutFailure = {
    online: true,
    checking: false,
    available: true,
    name: "This phone",
    saving: false,
    done: false,
    userAgent: PHONE_UA,
  } as unknown as PasskeySurfaceInput;
  const state = passkeySurface(withoutFailure);
  assert.equal(state.kind, "ready");
  assert.equal(state.words, "Face ID");
});

// Fault: wrong-shaped passkey surface inputs and non-string fields threw; they now answer with a safe designed state.
test("wrong-shaped passkey surface inputs answer with safe states and never throw", () => {
  for (const value of [null, undefined, "text", 42, Symbol("x"), [], true]) {
    const state = passkeySurface(value as unknown as PasskeySurfaceInput);
    assert.equal(state.kind, "offline");
    assert.equal(state.words, "your device's sign-in");
    assert.equal(state.action, "Close");
  }
  const missingFields = passkeySurface({ online: true } as unknown as PasskeySurfaceInput);
  assert.equal(missingFields.kind, "empty");
  assert.equal(missingFields.title, "Can't use your device's sign-in");

  const wrongTypes = passkeySurface(
    passkeyInput({
      name: 42 as unknown as string,
      userAgent: Symbol("x") as unknown as string,
    }),
  );
  assert.equal(wrongTypes.kind, "ready");
  assert.equal(wrongTypes.words, "your device's sign-in");
  assert.equal(wrongTypes.kind === "ready" && wrongTypes.nameError, PASSKEY_NAME_ERROR);
  assert.equal(wrongTypes.kind === "ready" && wrongTypes.canSubmit, false);

  const looseTyped = passkeySurface({
    online: "yes",
    checking: true,
    available: true,
    name: "This phone",
    saving: false,
    failure: null,
    done: false,
    userAgent: PHONE_UA,
  } as unknown as PasskeySurfaceInput);
  assert.equal(looseTyped.kind, "offline");
});

// Fault: a non-string or whitespace failure was trimmed and threw or gave blank words; it now gives a plain reason.
test("every passkey failure path gives a plain reason and keeps the name error", () => {
  for (const failure of ["", "   ", "\n\t"]) {
    const state = passkeySurface(passkeyInput({ failure }));
    assert.equal(state.kind, "error");
    assert.equal(state.reason, "Could not add Face ID.");
    assert.equal(state.nameError, null);
    assert.equal(state.canSubmit, true);
  }

  const trimmed = passkeySurface(passkeyInput({ failure: "  Try again later.  " }));
  assert.equal(trimmed.kind === "error" && trimmed.reason, "Try again later.");

  for (const failure of [42, true, {}, [], { toString: () => { throw new Error("broken"); } }]) {
    const state = passkeySurface(passkeyInput({ failure: failure as unknown as string }));
    assert.equal(state.kind, "error");
    assert.equal(state.reason, "Could not add Face ID.");
    assert.equal(passkeyAnnouncement(state), "");
  }

  const invalidName = passkeySurface(passkeyInput({ failure: "No.", name: "" }));
  assert.equal(invalidName.kind, "error");
  assert.equal(invalidName.nameError, PASSKEY_NAME_ERROR);
  assert.equal(invalidName.canSubmit, false);
});

// Fault: passkeyAnnouncement threw on null and returned undefined for an unknown kind; it now always returns plain text.
test("passkey announcements are safe for null and unknown shapes", () => {
  for (const state of [null, undefined, {}, [], "offline", 42]) {
    assert.equal(passkeyAnnouncement(state as unknown as PasskeySurfaceState), "");
  }
  assert.equal(
    passkeyAnnouncement({ kind: "other" } as unknown as PasskeySurfaceState),
    "",
  );
  assert.equal(
    passkeyAnnouncement({ kind: "loading" } as unknown as PasskeySurfaceState),
    "",
  );
  assert.equal(
    passkeyAnnouncement({ kind: "empty" } as unknown as PasskeySurfaceState),
    "",
  );
  assert.equal(
    passkeyAnnouncement({ kind: "done" } as unknown as PasskeySurfaceState),
    "",
  );

  const offline = passkeySurface(passkeyInput({ online: false }));
  const done = passkeySurface(passkeyInput({ done: true }));
  const empty = passkeySurface(passkeyInput({ available: false }));
  const loading = passkeySurface(passkeyInput({ saving: true }));
  assert.equal(passkeyAnnouncement(offline), "You're offline.");
  assert.equal(passkeyAnnouncement(done), done.kind === "done" ? done.status : "");
  assert.equal(passkeyAnnouncement(empty), "Can't use Face ID.");
  assert.equal(passkeyAnnouncement(loading), "Setting up Face ID");
});

test("feedback check accepts the three kinds and refuses prototype-like names as keys", () => {
  for (const kind of ["answer", "job", "screen"]) {
    assert.deepEqual(checkFeedback({ kind, about: "", note: "" }), {
      ok: true,
      body: { kind },
    });
  }
  for (const kind of [
    "toString",
    "__proto__",
    "constructor",
    "hasOwnProperty",
    "valueOf",
    "Answer",
    "",
    " answer",
    "screen ",
  ]) {
    assert.deepEqual(checkFeedback({ kind, about: "a", note: "b" }), {
      ok: false,
      error: "Pick answer, job or screen.",
    });
  }
  for (const kind of [null, undefined, 42, true, {}, [], Symbol("x")]) {
    assert.deepEqual(
      checkFeedback({ kind: kind as string, about: "a", note: "b" }),
      { ok: false, error: "Pick answer, job or screen." },
    );
  }

  const clean = Object.create(null) as { kind: string; about: string; note: string };
  clean.kind = "job";
  clean.about = "about";
  clean.note = "note";
  assert.deepEqual(checkFeedback(clean), {
    ok: true,
    body: { kind: "job", about: "about", note: "note" },
  });

  const extra = { kind: "answer", about: "a", note: "b", toString: "not a function" };
  assert.deepEqual(checkFeedback(extra), {
    ok: true,
    body: { kind: "answer", about: "a", note: "b" },
  });
});

test("feedback check trims text and keeps quotes, emoji and non-English letters", () => {
  const input = {
    kind: "screen",
    about: '  "Résumé" — 日本語  ',
    note: "  it's wrong 🙂  ",
  };
  const snapshot = { ...input };
  assert.deepEqual(checkFeedback(input), {
    ok: true,
    body: {
      kind: "screen",
      about: '"Résumé" — 日本語',
      note: "it's wrong 🙂",
    },
  });
  assert.deepEqual(input, snapshot);
});

test("feedback of only spaces is empty and is left out of the sent body", () => {
  for (const about of ["", "   ", "\n\t\r "]) {
    for (const note of ["", "   ", "\n\t\r "]) {
      assert.deepEqual(checkFeedback({ kind: "answer", about, note }), {
        ok: true,
        body: { kind: "answer" },
      });
    }
  }
  const open = feedbackSurface(feedbackInput({ open: true, note: " \t\n " }));
  assert.equal(open.kind, "empty");
  assert.equal(open.kind === "empty" && open.hint, FEEDBACK_EMPTY_HINT);
});

test("feedback about stops at 120 and note stops at 500 after trimming", () => {
  assert.equal(checkFeedback({ kind: "answer", about: "a".repeat(120), note: "" }).ok, true);
  assert.deepEqual(checkFeedback({ kind: "answer", about: "a".repeat(121), note: "" }), {
    ok: false,
    error: "Keep the about under 120 characters.",
  });
  assert.equal(checkFeedback({ kind: "answer", about: `  ${"a".repeat(120)}  `, note: "" }).ok, true);
  assert.equal(checkFeedback({ kind: "answer", about: `  ${"a".repeat(121)}  `, note: "" }).ok, false);

  assert.equal(checkFeedback({ kind: "job", about: "", note: "n".repeat(500) }).ok, true);
  assert.deepEqual(checkFeedback({ kind: "job", about: "", note: "n".repeat(501) }), {
    ok: false,
    error: "Keep the note under 500 characters.",
  });
  assert.equal(checkFeedback({ kind: "job", about: "", note: `  ${"n".repeat(500)}  ` }).ok, true);
  assert.equal(checkFeedback({ kind: "job", about: "", note: `  ${"n".repeat(501)}  ` }).ok, false);

  assert.equal(checkFeedback({ kind: "screen", about: "", note: "🙂".repeat(250) }).ok, true);
  assert.equal(checkFeedback({ kind: "screen", about: "", note: `${"🙂".repeat(250)}a` }).ok, false);
});

// Fault: checkFeedback threw on a null or primitive input instead of returning a plain refusal.
test("feedback check answers wrong top-level shapes and missing kinds with a plain error", () => {
  for (const value of [null, undefined, "answer", 42, true, Symbol("x"), [], () => {}]) {
    assert.deepEqual(checkFeedback(value as unknown as { kind: string; about: string; note: string }), {
      ok: false,
      error: "Pick answer, job or screen.",
    });
  }
  assert.deepEqual(checkFeedback({} as unknown as { kind: string; about: string; note: string }), {
    ok: false,
    error: "Pick answer, job or screen.",
  });
});

// Fault: checkFeedback threw when about or note had a non-text type; it now returns a plain refusal.
test("feedback check refuses wrong field types without throwing", () => {
  const wrong: unknown[] = [
    null,
    42,
    true,
    {},
    [],
    Symbol("x"),
    { toString: () => { throw new Error("broken"); } },
  ];
  for (const value of wrong) {
    assert.deepEqual(
      checkFeedback({ kind: "answer", about: value as string, note: "" }),
      { ok: false, error: "Enter the about and note as text." },
    );
    assert.deepEqual(
      checkFeedback({ kind: "answer", about: "", note: value as string }),
      { ok: false, error: "Enter the about and note as text." },
    );
  }
});

// Fault: feedbackSurface threw on null input and on non-string error or note values; it now falls back safely.
test("wrong-shaped feedback surface inputs answer with safe states and never throw", () => {
  for (const value of [null, undefined, "text", 42, Symbol("x"), [], true]) {
    const state = feedbackSurface(value as unknown as FeedbackSurfaceInput);
    assert.equal(state.kind, "offline");
    assert.equal(state.open, false);
    assert.equal(state.sent, false);
  }

  const wrongTypes = feedbackSurface({
    online: "yes",
    open: "yes",
    note: 42,
    waiting: "yes",
    error: { toString: () => { throw new Error("broken"); } },
    sent: 1,
  } as unknown as FeedbackSurfaceInput);
  assert.equal(wrongTypes.kind, "offline");
  assert.equal(wrongTypes.open, false);
  assert.equal(wrongTypes.sent, false);

  const badError = feedbackSurface(feedbackInput({
    online: true,
    error: 42 as unknown as string,
  }));
  assert.equal(badError.kind, "error");
  assert.equal(badError.kind === "error" && badError.reason, FEEDBACK_ERROR_FALLBACK);

  const badNote = feedbackSurface(feedbackInput({
    online: true,
    open: true,
    note: 42 as unknown as string,
  }));
  assert.equal(badNote.kind, "empty");
  assert.equal(badNote.kind === "empty" && badNote.open, true);
  assert.equal(badNote.kind === "empty" && badNote.hint, FEEDBACK_EMPTY_HINT);
});

// Fault: a feedback surface input missing its error field treated undefined as a server error; missing error now means no error.
test("a feedback surface with a missing error field shows the typed note", () => {
  const withoutError = {
    online: true,
    open: true,
    note: "the total was wrong",
    waiting: false,
    sent: false,
  } as unknown as FeedbackSurfaceInput;
  const state = feedbackSurface(withoutError);
  assert.equal(state.kind, "one");
  assert.equal(state.kind === "one" && state.note, "the total was wrong");
  assert.equal(state.kind === "one" && state.open, true);
});

test("every feedback error path uses the plain server words or the fallback", () => {
  for (const error of ["", "   ", "\n\t"]) {
    const state = feedbackSurface(feedbackInput({ error }));
    assert.equal(state.kind, "error");
    assert.equal(state.kind === "error" && state.reason, FEEDBACK_ERROR_FALLBACK);
    assert.equal(state.kind === "error" && state.open, true);
  }
  const trimmed = feedbackSurface(feedbackInput({ error: "  Keep the note under 500 characters.  " }));
  assert.equal(
    trimmed.kind === "error" && trimmed.reason,
    "Keep the note under 500 characters.",
  );
  for (const error of [42, true, {}, [], { toString: () => { throw new Error("broken"); } }]) {
    const state = feedbackSurface(feedbackInput({ error: error as unknown as string }));
    assert.equal(state.kind, "error");
    assert.equal(state.kind === "error" && state.reason, FEEDBACK_ERROR_FALLBACK);
  }
});

// Fault: feedbackAnnouncement threw on null and returned undefined for an unknown kind; it now always returns plain text.
test("feedback announcements are safe for null and unknown shapes", () => {
  for (const state of [null, undefined, {}, [], "offline", 42]) {
    assert.equal(feedbackAnnouncement(state as unknown as FeedbackSurfaceState), "");
  }
  assert.equal(
    feedbackAnnouncement({ kind: "other" } as unknown as FeedbackSurfaceState),
    "",
  );
  assert.equal(
    feedbackAnnouncement({ kind: "loading" } as unknown as FeedbackSurfaceState),
    "",
  );
  assert.equal(
    feedbackAnnouncement({ kind: "sent" } as unknown as FeedbackSurfaceState),
    "",
  );
  const loading = feedbackSurface(feedbackInput({ waiting: true }));
  const offline = feedbackSurface(feedbackInput({ online: false }));
  const offlineSent = feedbackSurface(feedbackInput({ online: false, sent: true }));
  const sent = feedbackSurface(feedbackInput({ sent: true }));
  assert.equal(feedbackAnnouncement(loading), FEEDBACK_SENDING_LABEL);
  assert.equal(feedbackAnnouncement(offline), "You're offline.");
  assert.equal(feedbackAnnouncement(offlineSent), FEEDBACK_SENT_STATUS);
  assert.equal(feedbackAnnouncement(sent), FEEDBACK_SENT_STATUS);
});

test("feedback offline wins over every other state and stays offline on wrong field types", () => {
  const state = feedbackSurface(feedbackInput({
    online: false,
    open: true,
    note: "wrong",
    waiting: true,
    error: "Could not send that.",
    sent: true,
  }));
  assert.equal(state.kind, "offline");
  assert.equal(state.open, true);
  assert.equal(state.sent, true);
  assert.equal(feedbackAnnouncement(state), FEEDBACK_SENT_STATUS);

  const loose = feedbackSurface({
    online: false,
    open: "yes",
    note: "wrong",
    waiting: 1,
    error: "Could not send that.",
    sent: "yes",
  } as unknown as FeedbackSurfaceInput);
  assert.equal(loose.kind, "offline");
  assert.equal(loose.open, false);
  assert.equal(loose.sent, false);
  assert.equal(feedbackAnnouncement(loose), "You're offline.");
});

test("feedback sent twice gives the same answer and a sent note wins over errors", () => {
  const input = feedbackInput({ online: true, sent: true, open: true, note: "wrong" });
  const first = feedbackSurface(input);
  const second = feedbackSurface(input);
  assert.deepEqual(first, second);
  assert.equal(first.kind, "sent");
  assert.equal(first.kind === "sent" && first.status, FEEDBACK_SENT_STATUS);

  const overError = feedbackSurface(feedbackInput({
    online: true,
    sent: true,
    error: "Could not send that.",
  }));
  assert.equal(overError.kind, "sent");
});

test("repeated calls give the same answers and leave every input object unchanged", () => {
  const pInput = passkeyInput({ name: "  Kitchen phone  ", userAgent: PHONE_UA });
  const pSnapshot = { ...pInput };
  assert.deepEqual(passkeySurface(pInput), passkeySurface(pInput));
  assert.deepEqual(pInput, pSnapshot);

  const fInput = feedbackInput({ open: true, note: "  the total was wrong  " });
  const fSnapshot = { ...fInput };
  assert.deepEqual(feedbackSurface(fInput), feedbackSurface(fInput));
  assert.deepEqual(fInput, fSnapshot);

  const cInput = { kind: "answer", about: "  the total  ", note: "  was wrong  " };
  const cSnapshot = { ...cInput };
  assert.deepEqual(checkFeedback(cInput), checkFeedback(cInput));
  assert.deepEqual(cInput, cSnapshot);

  assert.equal(deviceWords(PHONE_UA), deviceWords(PHONE_UA));
  assert.equal(passkeyNameError("Kitchen phone"), passkeyNameError("Kitchen phone"));
});

test("a refusal from the server becomes a plain error and does not sign out", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const withWords = async (): Promise<Response> =>
      new Response(JSON.stringify({ error: "That answer was already sent." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    await assert.rejects(sendFeedback({ kind: "answer", about: "answer-3" }, withWords), {
      message: "That answer was already sent.",
    });

    const withEmptyWords = async (): Promise<Response> =>
      new Response(JSON.stringify({ error: "" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    await assert.rejects(sendFeedback({ kind: "screen", note: "wrong" }, withEmptyWords), {
      message: "Could not send that.",
    });

    const withBrokenBody = async (): Promise<Response> =>
      new Response("<html>not json</html>", { status: 500 });
    await assert.rejects(sendFeedback({ kind: "job", note: "wrong" }, withBrokenBody), {
      message: "Could not send that.",
    });

    assert.equal(signedOutCalls, 0);
    const surface = feedbackSurface(feedbackInput({
      error: "That answer was already sent.",
    }));
    assert.equal(surface.kind, "error");
    assert.equal(
      surface.kind === "error" && surface.reason,
      "That answer was already sent.",
    );
  } finally {
    off();
  }
});

test("feedback sent twice through the client sends the same note each time", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ id: "fb-1" }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };
  const body = { kind: "answer" as const, about: "answer-12", note: "Still wrong." };
  await sendFeedback(body, fetchFn);
  await sendFeedback(body, fetchFn);

  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((call) => JSON.parse(call.init.body as string)), [body, body]);
  assert.deepEqual(calls[0], calls[1]);
});

test("an offline send rejects with its own plain error and the surface stays offline", async () => {
  let signedOutCalls = 0;
  const off = onSignedOut(() => {
    signedOutCalls += 1;
  });
  try {
    const offlineFetch = async (): Promise<Response> => {
      throw new Error("The Record machine did not answer.");
    };
    await assert.rejects(sendFeedback({ kind: "job", about: "job-9" }, offlineFetch), {
      message: "The Record machine did not answer.",
    });
    assert.equal(signedOutCalls, 0);

    const surface = feedbackSurface(feedbackInput({
      online: false,
      open: true,
      note: "wrong",
      waiting: false,
    }));
    assert.equal(surface.kind, "offline");
    assert.equal(surface.kind === "offline" && surface.title, "You're offline");
    assert.equal(surface.kind === "offline" && surface.body, "A note can't be sent until you're back online.");
  } finally {
    off();
  }
});
