// Design pass for the sign-in screen: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already, with the offline notice using gap-2, px-3 and py-2 and the screen gaining pb-16 for phone bottom clearance.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: met already; the subtitle and the offline notice use text-md, and field labels and messages stay the design-system Field's own type.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system Field, Button and surface tokens.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the button's off and waiting state to come from signInSurface, adding the offline disabled reason and keeping the design-system Field and Button states.
// 5. Every surface state is designed and none is blank: loading waiting button, empty code field with its reason, error with one of the four plain lines, ready with the code entered, and offline with a notice and the disabled reason: changed by adding signInSurface and drawing the screen from it; the screen is one form, not a list, so one-item and many-item rows do not apply and a one-letter or long code is the ready state.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already; the Field and Button are h-tap and the form gap is 24 px.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already through the real input and submit Button in reading order, with failures returning focus to the field and no sheet on this screen.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the signInAnnouncement status region for loading and offline, keeping the alert for each failure line and the Field's label.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: changed by adding pb-16 bottom clearance on a phone; the desk stays centred at max-w-form and the top padding was already pt-16.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: met already; submit sets busy at once so the button shows its waiting Ring before the request answers.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the waiting Ring is motion-safe and colour transitions use the duration tokens that stop under reduced motion.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding the plain offline words and live labels; the four failure lines stay plain and there are no dates on this screen.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OTHER_LINE,
  SIGN_IN_BUSY_WHY,
  SIGN_IN_BUTTON_LABEL,
  SIGN_IN_EMPTY_WHY,
  SIGN_IN_HINT_ID,
  SIGN_IN_LOADING_LABEL,
  SIGN_IN_OFFLINE_BODY,
  SIGN_IN_OFFLINE_TITLE,
  SIGN_IN_OFFLINE_WHY,
  TOO_MANY_LINE,
  UNREACHABLE_LINE,
  WRONG_CODE_LINE,
  signInAnnouncement,
  signInButton,
  signInButtonDisabled,
  signInDisabledReason,
  signInFailure,
  signInSurface,
} from "../src/sign-in-model.ts";
import type { SignInFailure, SignInSurfaceInput } from "../src/sign-in-model.ts";

function input(overrides: Partial<SignInSurfaceInput> = {}): SignInSurfaceInput {
  return {
    online: true,
    code: "ABCDE-FGHIJ-KLMNO-PQRST",
    busy: false,
    failure: null,
    ...overrides,
  };
}

const WRONG = signInFailure(Object.assign(new Error("that code is not right"), { status: 401 }));
const TOO_MANY = signInFailure(Object.assign(new Error("too many tries; wait a minute"), { status: 429 }));
const UNREACHABLE = signInFailure(new TypeError("Failed to fetch"));
const OTHER = signInFailure(Object.assign(new Error("error 500"), { status: 500 }));

test("a try in flight is the loading state and announces itself", () => {
  const state = signInSurface(input({ busy: true }));
  assert.deepEqual(state, {
    kind: "loading",
    label: SIGN_IN_LOADING_LABEL,
    why: SIGN_IN_BUSY_WHY,
  });
  assert.equal(SIGN_IN_LOADING_LABEL, "Signing in");
  assert.equal(SIGN_IN_BUSY_WHY, "Signing in. Wait for this try to finish.");
  assert.equal(signInAnnouncement(state), SIGN_IN_LOADING_LABEL);
  assert.doesNotMatch(`${state.label}. ${state.why}`, /!/);

  for (const empty of ["", "   "]) {
    const stillLoading = signInSurface(input({ code: empty, busy: true }));
    assert.equal(stillLoading.kind, "loading");
  }
});

test("offline wins and says so with the reason the button is disabled", () => {
  const states = [
    signInSurface(input({ online: false })),
    signInSurface(input({ online: false, busy: true })),
    signInSurface(input({ online: false, failure: WRONG })),
    signInSurface(input({ online: false, code: "", busy: true, failure: OTHER })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, SIGN_IN_OFFLINE_TITLE);
    assert.equal(state.body, SIGN_IN_OFFLINE_BODY);
    assert.equal(state.why, SIGN_IN_OFFLINE_WHY);
    assert.equal(state.title, "You're offline");
    assert.equal(state.why, "You're offline");
    assert.equal(state.body, "Sign-in can't be tried until you're back online.");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }

  assert.equal(signInButtonDisabled({ code: "ABCDE", busy: false, online: false }), true);
  assert.equal(signInDisabledReason({ code: "ABCDE", busy: false, online: false }), "You're offline");
  assert.equal(signInAnnouncement(signInSurface(input({ online: false }))), "You're offline.");
});

test("an empty code is the empty state and asks for the code", () => {
  for (const code of ["", " ", "   ", "\t", "\n"]) {
    const state = signInSurface(input({ code }));
    assert.deepEqual(state, { kind: "empty", why: SIGN_IN_EMPTY_WHY });
    assert.equal(state.kind === "empty" ? state.why : "", "Enter the sign-in code first.");
    assert.equal(signInButtonDisabled({ code, busy: false, online: true }), true);
    assert.equal(signInDisabledReason({ code, busy: false, online: true }), SIGN_IN_EMPTY_WHY);
    assert.equal(signInAnnouncement(state), "");
  }
});

test("a one-letter code and a long code are both the ready state", () => {
  for (const code of ["A", "  ABCDE  ", "A".repeat(5000)]) {
    const state = signInSurface(input({ code }));
    assert.deepEqual(state, { kind: "ready", why: null });
    assert.equal(signInButtonDisabled({ code, busy: false, online: true }), false);
    assert.equal(signInDisabledReason({ code, busy: false, online: true }), null);
    assert.equal(signInAnnouncement(state), "");
  }
});

test("each of the four failure lines is the error state with its plain words", () => {
  const cases: Array<[SignInFailure, string, string | null]> = [
    [WRONG, WRONG_CODE_LINE, SIGN_IN_EMPTY_WHY],
    [TOO_MANY, TOO_MANY_LINE, null],
    [UNREACHABLE, UNREACHABLE_LINE, null],
    [OTHER, OTHER_LINE, null],
  ];
  for (const [failure, line, why] of cases) {
    const code = failure.clearCode ? "" : "ABCDE";
    const state = signInSurface(input({ code, failure }));
    assert.equal(state.kind, "error");
    if (state.kind !== "error") throw new Error("expected error");
    assert.deepEqual(state.failure, failure);
    assert.equal(state.failure.words, line);
    assert.equal(state.failure.words, failure.words);
    assert.equal(state.why, why);
    assert.doesNotMatch(state.failure.words, /!/);
    assert.equal(signInAnnouncement(state), "");
  }
});

test("loading moves to each other state and back", () => {
  const loading = signInSurface(input({ busy: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<SignInSurfaceInput>, string]> = [
    ["error", { busy: false, failure: OTHER }, "error"],
    ["empty", { busy: false, code: "", failure: null }, "empty"],
    ["ready", { busy: false, code: "ABCDE", failure: null }, "ready"],
    ["offline", { busy: false, online: false, failure: null }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    const state = signInSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = signInSurface(input({ busy: true, code: "", failure: WRONG }));
  assert.equal(backToLoading.kind, "loading");
});

test("every state carries plain words and leaves its input alone", () => {
  const failures = [WRONG, TOO_MANY, UNREACHABLE, OTHER];
  for (const failure of failures) {
    const before = { ...failure };
    const stateInput = input({ failure });
    const snapshot = { ...stateInput };
    signInSurface(stateInput);
    assert.deepEqual(stateInput, snapshot);
    assert.deepEqual(failure, before);
  }

  const states = [
    signInSurface(input({ online: false })),
    signInSurface(input({ busy: true })),
    signInSurface(input({ code: "", failure: WRONG })),
    signInSurface(input({ code: "" })),
    signInSurface(input({ code: "ABCDE" })),
  ];
  for (const state of states) {
    const words = state.kind === "offline"
      ? `${state.title}. ${state.body}. ${state.why}`
      : state.kind === "loading"
        ? `${state.label}. ${state.why}`
        : state.kind === "error"
          ? state.failure.words
          : state.kind === "empty"
            ? state.why
            : "Ready";
    assert.ok(words.length > 0);
    assert.doesNotMatch(words, /!/);
  }
});

test("the button helpers keep their existing reasons and add the offline one", () => {
  assert.equal(signInDisabledReason({ code: "", busy: false }), SIGN_IN_EMPTY_WHY);
  assert.equal(signInDisabledReason({ code: "ABCDE", busy: true }), SIGN_IN_BUSY_WHY);
  assert.equal(signInButtonDisabled({ code: "ABCDE", busy: false }), false);
  assert.equal(signInButtonDisabled({ code: "ABCDE", busy: false, online: true }), false);
  assert.equal(signInButtonDisabled({ code: "ABCDE", busy: false, online: false }), true);
});

test("the button names its visible words and ties the hint only while it cannot be used", () => {
  assert.equal(SIGN_IN_BUTTON_LABEL, "Sign in");
  assert.equal(SIGN_IN_HINT_ID, "sign-in-hint");

  const ready = signInButton(signInSurface(input({ code: "ABCDE" })));
  assert.deepEqual(ready, {
    label: "Sign in",
    hint: null,
    describedBy: undefined,
    waiting: false,
    disabled: false,
  });
  assert.equal(ready.label.includes(SIGN_IN_EMPTY_WHY), false);

  const empty = signInButton(signInSurface(input({ code: "" })));
  assert.equal(empty.label, "Sign in");
  assert.equal(empty.hint, "Enter the sign-in code first.");
  assert.equal(empty.describedBy, "sign-in-hint");
  assert.equal(empty.disabled, true);
  assert.equal(empty.waiting, false);
  assert.equal(empty.label.includes(empty.hint ?? ""), false);

  const failedButTyped = signInButton(signInSurface(input({ code: "ABCDE", failure: TOO_MANY })));
  assert.equal(failedButTyped.hint, null);
  assert.equal(failedButTyped.describedBy, undefined);
  assert.equal(failedButTyped.disabled, false);

  const cleared = signInButton(signInSurface(input({ code: "", failure: WRONG })));
  assert.equal(cleared.hint, "Enter the sign-in code first.");
  assert.equal(cleared.describedBy, "sign-in-hint");
  assert.equal(cleared.disabled, true);
});

test("the waiting and offline states keep the visible words and tie their own hint", () => {
  const waiting = signInButton(signInSurface(input({ busy: true })));
  assert.equal(waiting.label, "Sign in");
  assert.equal(waiting.hint, SIGN_IN_BUSY_WHY);
  assert.equal(waiting.describedBy, SIGN_IN_HINT_ID);
  assert.equal(waiting.waiting, true);
  assert.equal(waiting.disabled, true);

  const offline = signInButton(signInSurface(input({ online: false })));
  assert.equal(offline.label, "Sign in");
  assert.equal(offline.hint, SIGN_IN_OFFLINE_WHY);
  assert.equal(offline.describedBy, SIGN_IN_HINT_ID);
  assert.equal(offline.waiting, false);
  assert.equal(offline.disabled, true);
});

test("the sign-in screen draws the hint as its own line and keeps the button name to its words", () => {
  const source = readFileSync(new URL("../src/screens/SignIn.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /aria-label="Enter the sign-in code first/);
  assert.doesNotMatch(source, /aria-label=/);
  assert.match(source, /aria-describedby=\{button\.describedBy\}/);
  assert.match(source, /\{button\.hint && <p id=\{SIGN_IN_HINT_ID\}/);
  assert.match(source, /\{button\.label\}/);
});
