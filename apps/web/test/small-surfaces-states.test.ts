// Design pass for the passkey setup sheet and the "This was wrong" note: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already; the sheet and note use gap-4, gap-3 and gap-2 from the design-system spacing.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the passkey status, error and unavailable words and the feedback status, offline and error words to text-md, keeping the design-system Field and ErrorState type.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through Sheet, Field, Button, Empty, ErrorState and the text, surface and danger tokens.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed both surfaces to draw disabled reasons in the accessible name and added the offline, unavailable and busy states; Button, Field and Sheet already had every visual state.
// 5. Every surface state is designed and none is blank: loading skeleton or waiting ring, empty with one sentence and a next step, one item or filled note, error with a reason and Try again, and offline with the disabled reason: changed by adding passkeySurface and feedbackSurface and drawing every sheet and note view from them; a single form or optional note has no many-item list state.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through Button, Field, Empty's action and the sheet's Close icon button, with gap-2, gap-3 and gap-4 between controls.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already through Sheet, Field, Button and the design-system Empty action; the passkey sheet keeps its input first and the feedback note is a real field and buttons in reading order.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding passkeyAnnouncement and feedbackAnnouncement live regions for checking, saving, saved, sending, offline and unavailable states; errors use ErrorState's alert, labels were already there and neither surface has a list.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already; the passkey sheet is the design-system Sheet (side panel on desk, bottom sheet on phone with its safe-area spacer) and the feedback note sits w-full inside the answer or job sheet.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: met already; saving sets the waiting ring at once before awaiting onAdd, sending sets waiting before awaiting sendFeedback, and the design-system Button shows pressed at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the waiting Ring uses motion-safe and the skeleton and sheet animations stop under reduced motion.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain offline, checking, saving, error and sent words, keeping the device words in Face ID, Touch ID and your device's sign-in; neither surface has a date.

import test from "node:test";
import assert from "node:assert/strict";
import {
  PASSKEY_CHECKING_LABEL,
  PASSKEY_CHECKING_WHY,
  PASSKEY_DONE_ACTION,
  PASSKEY_NAME_ERROR,
  PASSKEY_NAME_LABEL,
  passkeyDefaultName,
  PASSKEY_OFFLINE_TITLE,
  PASSKEY_OFFLINE_WHY,
  PASSKEY_RETRY_LABEL,
  PASSKEY_UNAVAILABLE_ACTION,
  passkeyAnnouncement,
  passkeyNameError,
  passkeySurface,
} from "../src/device-words.ts";
import type { PasskeySurfaceInput, PasskeySurfaceState } from "../src/device-words.ts";
import {
  FEEDBACK_BUTTON_LABEL,
  FEEDBACK_CANCEL_LABEL,
  FEEDBACK_EMPTY_HINT,
  FEEDBACK_ERROR_FALLBACK,
  FEEDBACK_ERROR_TITLE,
  FEEDBACK_NOTE_LABEL,
  FEEDBACK_OFFLINE_BODY,
  FEEDBACK_OFFLINE_TITLE,
  FEEDBACK_OFFLINE_WHY,
  FEEDBACK_RETRY_LABEL,
  FEEDBACK_SEND_LABEL,
  FEEDBACK_SENDING_LABEL,
  FEEDBACK_SENDING_WHY,
  FEEDBACK_SENT_STATUS,
  FEEDBACK_SENT_WHY,
  feedbackAnnouncement,
  feedbackSurface,
} from "../src/feedback-model.ts";
import type { FeedbackSurfaceInput, FeedbackSurfaceState } from "../src/feedback-model.ts";

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36";

function passkeyInput(overrides: Partial<PasskeySurfaceInput> = {}): PasskeySurfaceInput {
  return {
    online: true,
    checking: false,
    available: true,
    name: "This phone",
    saving: false,
    failure: null,
    done: false,
    userAgent: IPHONE_UA,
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

function passkeyWords(state: PasskeySurfaceState): string {
  switch (state.kind) {
    case "offline":
      return `${state.title}. ${state.body}. ${state.why}. ${state.action}. ${state.setup}`;
    case "loading":
      return `${state.label}. ${state.why}. ${state.action}. ${state.status}`;
    case "error":
      return `${state.title}. ${state.reason}. ${state.retryLabel}. ${state.action}. ${state.status}`;
    case "empty":
      return `${state.title}. ${state.body}. ${state.action}. ${state.why}. ${state.setup}`;
    case "ready":
      return `${state.title}. ${state.status}. ${state.action}`;
    case "done":
      return `${state.title}. ${state.status}. ${state.action}`;
  }
}

function feedbackWords(state: FeedbackSurfaceState): string {
  switch (state.kind) {
    case "offline":
      return `${state.title}. ${state.body}. ${state.why}`;
    case "loading":
      return `${state.label}. ${state.why}`;
    case "error":
      return `${state.title}. ${state.reason}. ${state.retryLabel}`;
    case "empty":
      return state.hint ?? "No note yet";
    case "one":
      return state.note;
    case "sent":
      return `${state.status} ${state.why}`;
  }
}

test("the passkey sheet is loading while checking and while saving", () => {
  const checking = passkeySurface(passkeyInput({ checking: true, available: false }));
  assert.equal(checking.kind, "loading");
  if (checking.kind !== "loading") throw new Error("expected loading");
  assert.equal(checking.phase, "checking");
  assert.equal(checking.label, PASSKEY_CHECKING_LABEL);
  assert.equal(checking.label, "Checking this browser");
  assert.equal(checking.why, PASSKEY_CHECKING_WHY);
  assert.equal(passkeyAnnouncement(checking), PASSKEY_CHECKING_LABEL);
  assert.doesNotMatch(`${checking.label}. ${checking.why}`, /!/);

  const saving = passkeySurface(passkeyInput({ saving: true }));
  assert.equal(saving.kind, "loading");
  if (saving.kind !== "loading") throw new Error("expected loading");
  assert.equal(saving.phase, "saving");
  assert.equal(saving.label, "Setting up Face ID");
  assert.equal(saving.why, "Setting up Face ID. Wait for it to finish.");
  assert.equal(saving.action, "Set up Face ID");
  assert.equal(passkeyAnnouncement(saving), "Setting up Face ID");
});

test("the passkey sheet words follow the device in the title, button and status line", () => {
  const iphone = passkeySurface(passkeyInput({ userAgent: IPHONE_UA }));
  const mac = passkeySurface(passkeyInput({ userAgent: MAC_UA }));
  const other = passkeySurface(passkeyInput({ userAgent: ANDROID_UA }));
  for (const state of [iphone, mac, other]) {
    assert.equal(state.kind, "ready");
  }
  assert.equal(iphone.kind === "ready" && iphone.title, "Face ID");
  assert.equal(iphone.kind === "ready" && iphone.action, "Set up Face ID");
  assert.equal(
    iphone.kind === "ready" && iphone.status,
    "Signs you in, and is asked for when you approve a spend.",
  );
  assert.equal(mac.kind === "ready" && mac.title, "Touch ID");
  assert.equal(mac.kind === "ready" && mac.action, "Set up Touch ID");
  assert.equal(
    mac.kind === "ready" && mac.status,
    "Signs you in, and is asked for when you approve a spend.",
  );
  assert.equal(other.kind === "ready" && other.title, "Your device's sign-in");
  assert.equal(other.kind === "ready" && other.action, "Set up your device's sign-in");
  assert.equal(
    other.kind === "ready" && other.status,
    "Signs you in, and is asked for when you approve a spend.",
  );
});

test("passkey offline wins over every state and says so with the disabled reason", () => {
  const cases: Partial<PasskeySurfaceInput>[] = [
    { checking: true, available: false },
    { saving: true },
    { failure: "Could not add this Face ID" },
    { done: true },
    { available: false },
    { name: "" },
    {},
  ];
  for (const change of cases) {
    const state = passkeySurface(passkeyInput({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, PASSKEY_OFFLINE_TITLE);
    assert.equal(state.title, "You're offline");
    assert.equal(state.why, PASSKEY_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.match(state.body, /back online/);
    assert.equal(state.action, PASSKEY_UNAVAILABLE_ACTION);
    assert.equal(state.setup, "Set up Face ID");
    assert.equal(passkeyAnnouncement(state), "You're offline.");
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("a browser that cannot use the passkey is the empty state with one sentence and a next step", () => {
  const state = passkeySurface(passkeyInput({ available: false }));
  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, "Can't use Face ID");
  assert.equal(
    state.body,
    "This browser can't use Face ID. The sign-in code works here, and approvals go through without it.",
  );
  assert.equal(state.action, PASSKEY_UNAVAILABLE_ACTION);
  assert.equal(state.action, "Close");
  assert.equal(state.why, "This browser cannot use Face ID.");
  assert.equal(state.setup, "Set up Face ID");
  assert.equal(passkeyAnnouncement(state), "Can't use Face ID.");
  assert.doesNotMatch(`${state.title}. ${state.body}. ${state.why}`, /!/);

  const android = passkeySurface(passkeyInput({ available: false, userAgent: ANDROID_UA }));
  assert.equal(android.kind, "empty");
  assert.equal(
    android.kind === "empty" && android.title,
    "Can't use your device's sign-in",
  );
});

test("a failed save is the error state with the plain reason and Try again", () => {
  const state = passkeySurface(passkeyInput({ failure: "Could not add this Face ID" }));
  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, "Couldn't set up Face ID");
  assert.equal(state.reason, "Could not add this Face ID");
  assert.equal(state.retryLabel, PASSKEY_RETRY_LABEL);
  assert.equal(state.retryLabel, "Try again");
  assert.equal(state.nameError, null);
  assert.equal(passkeyAnnouncement(state), "");
  assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);

  for (const empty of ["", "   "]) {
    const fallback = passkeySurface(passkeyInput({ failure: empty }));
    assert.equal(fallback.kind, "error");
    if (fallback.kind !== "error") throw new Error("expected error");
    assert.equal(fallback.reason, "Could not add Face ID.");
    assert.match(fallback.reason, /^[A-Z][^.!?]*\.$/);
  }

  const spaced = passkeySurface(passkeyInput({ failure: "  Try again later.  " }));
  assert.equal(spaced.kind === "error" && spaced.reason, "Try again later.");
});

test("the passkey form is ready with a valid name and names the limit when it is not", () => {
  const ready = passkeySurface(passkeyInput({ name: "  Kitchen phone  " }));
  assert.equal(ready.kind, "ready");
  if (ready.kind !== "ready") throw new Error("expected ready");
  assert.equal(ready.nameError, null);
  assert.equal(ready.canSubmit, true);
  assert.equal(ready.title, "Face ID");
  assert.equal(ready.action, "Set up Face ID");
  assert.equal(ready.status, "Signs you in, and is asked for when you approve a spend.");
  assert.equal(passkeyAnnouncement(ready), "");

  assert.equal(PASSKEY_NAME_LABEL, "Name for this device");
  assert.deepEqual(["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "Mozilla/5.0 (Linux; Android 15)", ""].map(passkeyDefaultName),
    ["iPhone", "iPad", "Mac", "Android phone", "This device"]);
  assert.equal(PASSKEY_NAME_ERROR, "Enter a name from 1 to 40 characters.");
  for (const name of ["", "   ", "x".repeat(41)]) {
    const invalid = passkeySurface(passkeyInput({ name }));
    assert.equal(invalid.kind, "ready");
    if (invalid.kind !== "ready") throw new Error("expected ready");
    assert.equal(invalid.nameError, PASSKEY_NAME_ERROR);
    assert.equal(invalid.canSubmit, false);
    assert.equal(passkeyNameError(name), PASSKEY_NAME_ERROR);
  }
  assert.equal(passkeyNameError(` ${"x".repeat(40)} `), null);
  assert.equal(passkeyNameError("x"), null);
});

test("a saved passkey is the done state with its status sentence", () => {
  const state = passkeySurface(passkeyInput({ done: true }));
  assert.equal(state.kind, "done");
  if (state.kind !== "done") throw new Error("expected done");
  assert.equal(state.title, "Face ID");
  assert.equal(state.action, PASSKEY_DONE_ACTION);
  assert.equal(state.action, "Done");
  assert.equal(
    state.status,
    "Face ID is set up. It signs you in, and is asked for when you approve a spend.",
  );
  assert.equal(passkeyAnnouncement(state), state.status);
  assert.doesNotMatch(state.status, /!/);
});

test("passkey loading moves to each other state and back", () => {
  const loading = passkeySurface(passkeyInput({ checking: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<PasskeySurfaceInput>, string]> = [
    ["error", { checking: false, failure: "Could not add this Face ID" }, "error"],
    ["empty", { checking: false, available: false }, "empty"],
    ["ready", { checking: false, name: "This phone" }, "ready"],
    ["done", { checking: false, done: true }, "done"],
    ["offline", { checking: false, online: false }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    const state = passkeySurface(passkeyInput(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = passkeySurface(passkeyInput({ saving: true, failure: "Could not add this Face ID" }));
  assert.equal(backToLoading.kind, "loading");
  if (backToLoading.kind !== "loading") throw new Error("expected loading");
  assert.equal(backToLoading.phase, "saving");
  assert.equal(backToLoading.phase === "checking", false);
});

test("the feedback note is loading while sending and says so", () => {
  const state = feedbackSurface(feedbackInput({ open: true, note: "The total was wrong", waiting: true }));
  assert.equal(state.kind, "loading");
  if (state.kind !== "loading") throw new Error("expected loading");
  assert.equal(state.label, FEEDBACK_SENDING_LABEL);
  assert.equal(state.label, "Sending the note");
  assert.equal(state.why, FEEDBACK_SENDING_WHY);
  assert.equal(state.open, true);
  assert.equal(feedbackAnnouncement(state), FEEDBACK_SENDING_LABEL);
  assert.doesNotMatch(`${state.label}. ${state.why}`, /!/);
});

test("feedback offline wins over every other state and says so with the disabled reason", () => {
  const cases: Partial<FeedbackSurfaceInput>[] = [
    { waiting: true },
    { error: "Could not send that." },
    { open: true, note: "wrong" },
    { sent: true },
    {},
  ];
  for (const change of cases) {
    const state = feedbackSurface(feedbackInput({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, FEEDBACK_OFFLINE_TITLE);
    assert.equal(state.title, "You're offline");
    assert.equal(state.body, FEEDBACK_OFFLINE_BODY);
    assert.match(state.body, /back online/);
    assert.equal(state.why, FEEDBACK_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.equal(state.open, change.open ?? false);
    assert.equal(state.sent, change.sent ?? false);
    assert.equal(
      feedbackAnnouncement(state),
      change.sent ? FEEDBACK_SENT_STATUS : "You're offline.",
    );
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("a failed feedback send is the error state with the plain reason and Try again", () => {
  const state = feedbackSurface(feedbackInput({ error: "Keep the note under 500 characters." }));
  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, FEEDBACK_ERROR_TITLE);
  assert.equal(state.title, "Couldn't send that");
  assert.equal(state.reason, "Keep the note under 500 characters.");
  assert.equal(state.retryLabel, FEEDBACK_RETRY_LABEL);
  assert.equal(state.retryLabel, "Try again");
  assert.equal(state.open, true);
  assert.equal(feedbackAnnouncement(state), "");
  assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);

  for (const empty of ["", "   "]) {
    const fallback = feedbackSurface(feedbackInput({ error: empty }));
    assert.equal(fallback.kind, "error");
    if (fallback.kind !== "error") throw new Error("expected error");
    assert.equal(fallback.reason, FEEDBACK_ERROR_FALLBACK);
    assert.equal(fallback.reason, "Could not send that.");
    assert.match(fallback.reason, /^[A-Z][^.!?]*\.$/);
  }
});

test("feedback is empty while closed or without a note, and one note when a note is typed", () => {
  const closed = feedbackSurface(feedbackInput({ open: false }));
  assert.equal(closed.kind, "empty");
  if (closed.kind !== "empty") throw new Error("expected empty");
  assert.equal(closed.open, false);
  assert.equal(closed.hint, null);
  assert.equal(feedbackAnnouncement(closed), "");

  for (const note of ["", "   ", "\n\t"]) {
    const open = feedbackSurface(feedbackInput({ open: true, note }));
    assert.equal(open.kind, "empty");
    if (open.kind !== "empty") throw new Error("expected empty");
    assert.equal(open.open, true);
    assert.equal(open.hint, FEEDBACK_EMPTY_HINT);
    assert.equal(open.hint, "Add a note, or send it with no note.");
    assert.doesNotMatch(`${open.hint}`, /!/);
  }

  const one = feedbackSurface(feedbackInput({ open: true, note: "  the total is wrong  " }));
  assert.equal(one.kind, "one");
  if (one.kind !== "one") throw new Error("expected one");
  assert.equal(one.note, "the total is wrong");
  assert.equal(one.open, true);
  assert.equal(feedbackAnnouncement(one), "");

  assert.equal(FEEDBACK_BUTTON_LABEL, "This was wrong");
  assert.equal(FEEDBACK_NOTE_LABEL, "What was wrong? (optional)");
  assert.equal(FEEDBACK_SEND_LABEL, "Send");
  assert.equal(FEEDBACK_CANCEL_LABEL, "Cancel");
});

test("a sent feedback note is the sent state with its status sentence", () => {
  const state = feedbackSurface(feedbackInput({ sent: true, open: true, note: "wrong" }));
  assert.equal(state.kind, "sent");
  if (state.kind !== "sent") throw new Error("expected sent");
  assert.equal(state.status, FEEDBACK_SENT_STATUS);
  assert.equal(state.status, "Thanks. You find it under Marked wrong.");
  assert.equal(state.why, FEEDBACK_SENT_WHY);
  assert.equal(state.why, "This note is already sent.");
  assert.equal(feedbackAnnouncement(state), state.status);
  assert.doesNotMatch(`${state.status} ${state.why}`, /!/);

  const sentOverError = feedbackSurface(feedbackInput({ sent: true, error: "Could not send that." }));
  assert.equal(sentOverError.kind, "sent");
});

test("feedback loading moves to each other state and back", () => {
  const loading = feedbackSurface(feedbackInput({ waiting: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<FeedbackSurfaceInput>, string]> = [
    ["error", { waiting: false, error: "Could not send that." }, "error"],
    ["empty", { waiting: false, open: true, note: "" }, "empty"],
    ["one", { waiting: false, open: true, note: "the total was wrong" }, "one"],
    ["sent", { waiting: false, sent: true }, "sent"],
    ["offline", { waiting: false, online: false }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    const state = feedbackSurface(feedbackInput(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = feedbackSurface(feedbackInput({ waiting: true, error: "Could not send that.", sent: true }));
  assert.equal(backToLoading.kind, "loading");
});

test("each surface state carries plain words without exclamation marks and leaves its input alone", () => {
  const passkeyStates: PasskeySurfaceState[] = [
    passkeySurface(passkeyInput({ checking: true })),
    passkeySurface(passkeyInput({ saving: true })),
    passkeySurface(passkeyInput()),
    passkeySurface(passkeyInput({ failure: "Could not add this Face ID" })),
    passkeySurface(passkeyInput({ available: false })),
    passkeySurface(passkeyInput({ done: true })),
    passkeySurface(passkeyInput({ online: false })),
  ];
  for (const state of passkeyStates) {
    const words = passkeyWords(state);
    assert.ok(words.length > 0);
    assert.doesNotMatch(words, /!/);
  }

  const feedbackStates: FeedbackSurfaceState[] = [
    feedbackSurface(feedbackInput({ waiting: true })),
    feedbackSurface(feedbackInput({ error: "Could not send that." })),
    feedbackSurface(feedbackInput()),
    feedbackSurface(feedbackInput({ open: true })),
    feedbackSurface(feedbackInput({ open: true, note: "the total was wrong" })),
    feedbackSurface(feedbackInput({ sent: true })),
    feedbackSurface(feedbackInput({ online: false })),
  ];
  for (const state of feedbackStates) {
    const words = feedbackWords(state);
    assert.ok(words.length > 0);
    assert.doesNotMatch(words, /!/);
  }

  const pInput = passkeyInput({ name: "  Kitchen phone  " });
  const pSnapshot = { ...pInput };
  assert.deepEqual(passkeySurface(pInput), passkeySurface(pInput));
  assert.deepEqual(pInput, pSnapshot);

  const fInput = feedbackInput({ open: true, note: "  the total was wrong  " });
  const fSnapshot = { ...fInput };
  assert.deepEqual(feedbackSurface(fInput), feedbackSurface(fInput));
  assert.deepEqual(fInput, fSnapshot);
});
