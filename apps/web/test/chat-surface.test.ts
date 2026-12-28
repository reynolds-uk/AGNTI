// Design pass for the Chat conversation and composer: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline JSX style: changed the user bubble's bracketed max width to the form-width token and moved the composer's padding and height limit to spacing classes, keeping its existing measured height for growth.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the offline note, status line, kind menu and turn status line to text-md on a phone; kept the kind tag as metadata.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system components and token colours.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed New conversation, Send, Undo and Retry to carry their disabled reasons, gave Undo a waiting ring and Retry a button state, and left the design-system controls and kind menu with every state.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with one sentence and Start typing, one turn, many turns, error with Try again, and offline with its reason and disabled network controls: changed by adding chatSurface and drawing every state from it.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: changed the text area to min-h-tap, the send button to size-tap on a phone, and the kind menu row gap to 8 px; buttons and gaps were already at least 44 px and 8 px.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a menu and focus returns; lists are lists: changed the kind menu to close on Tab too and return focus to its trigger on Esc; controls were already real buttons and inputs.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the chatAnnouncement live region and offline reasons in control names; lists stay ordered lists and controls already had names.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already through Page and the composer's existing phone safe-area and keyboard rules.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed Undo to show its waiting ring at once and Retry status to show the skeleton at once; a new turn and the send button's pressed state were already immediate.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; no new animation was added and the existing transitions use the motion tokens.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain loading, error, empty, offline and disabled-reason words; no date is shown on this surface.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_BLANK_ASK_WHY,
  CHAT_BLANK_KEEP_WHY,
  CHAT_EMPTY_ACTION,
  CHAT_EMPTY_BODY,
  CHAT_EMPTY_TITLE,
  CHAT_ERROR_REASON,
  CHAT_ERROR_TITLE,
  CHAT_LOADING_LABEL,
  CHAT_NEW_WHY,
  CHAT_OFFLINE_BODY,
  CHAT_OFFLINE_TITLE,
  CHAT_OFFLINE_WHY,
  CHAT_RETRY_LABEL,
  chatAnnouncement,
  chatSendWhy,
  chatSurface,
} from "../src/chat-status.ts";
import type { ChatSurfaceInput } from "../src/chat-status.ts";
import type { Said } from "../src/chat-store.ts";

function said(overrides: Partial<Said> & Pick<Said, "key">): Said {
  return { text: "a note", kind: "note", state: "kept", ...overrides };
}

function input(overrides: Partial<ChatSurfaceInput> = {}): ChatSurfaceInput {
  return {
    online: true,
    status: { on: true, model: "a model" },
    said: [],
    offWords: null,
    ...overrides,
  };
}

test("before the status check answers the surface is loading with a sized skeleton", () => {
  const state = chatSurface(input({ status: null }));
  assert.equal(state.kind, "loading");
  if (state.kind !== "loading") throw new Error("expected loading");
  assert.equal(state.label, CHAT_LOADING_LABEL);
  assert.equal(state.label, "Loading chat");
  assert.equal(state.rows, 1);
  assert.equal(chatAnnouncement(state), CHAT_LOADING_LABEL);

  const many = chatSurface(input({
    status: null,
    said: [said({ key: 1 }), said({ key: 2 }), said({ key: 3 }), said({ key: 4 })],
  }));
  assert.equal(many.kind, "loading");
  if (many.kind !== "loading") throw new Error("expected loading");
  assert.equal(many.rows, 3);
});

test("a status check that cannot be read is the error state with its plain reason and Try again", () => {
  const reason = "The Record machine did not answer.";
  const state = chatSurface(input({ status: { on: "unknown", reason } }));
  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, CHAT_ERROR_TITLE);
  assert.equal(CHAT_ERROR_TITLE, "Couldn't check Chat");
  assert.equal(state.reason, reason);
  assert.equal(chatAnnouncement(state), "");
  assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);

  const fallback = chatSurface(input({ status: { on: "unknown", reason: "" } }));
  assert.equal(fallback.kind, "error");
  if (fallback.kind !== "error") throw new Error("expected error");
  assert.equal(fallback.reason, CHAT_ERROR_REASON);
  assert.equal(CHAT_RETRY_LABEL, "Try again");
});

test("no turns is the empty state with one sentence and Start typing as the next step", () => {
  const state = chatSurface(input());
  assert.deepEqual(state, {
    kind: "empty",
    title: CHAT_EMPTY_TITLE,
    body: CHAT_EMPTY_BODY,
    action: CHAT_EMPTY_ACTION,
    line: null,
  });
  assert.equal(state.title, "Ask, or tell me something to keep");
  assert.equal(state.action, "Start typing");
  assert.match(state.body, /^[A-Z][^.!?]*\.$/);
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  assert.equal(chatAnnouncement(state), "No turns yet.");

  const off = chatSurface(input({
    status: { on: false, reason: "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434." },
  }));
  assert.equal(off.kind, "empty");
  if (off.kind !== "empty") throw new Error("expected empty");
  assert.equal(off.line, "Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434.");
  assert.equal(chatAnnouncement(off), "No turns yet. Chat needs a model server running on this machine, with one of its models chosen. AGNTI looks for it at http://127.0.0.1:11434.");
});

test("one turn is the one-item state and keeps its status line", () => {
  const only = said({ key: 1, text: "The roof is booked for the 5th." });
  const state = chatSurface(input({
    said: [only],
    status: { on: false, reason: "Chat is switched off." },
  }));
  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.said, [only]);
  assert.equal(state.line, "Chat is switched off.");
  assert.equal(chatAnnouncement(state), "Conversation loaded. Chat is switched off.");
});

test("two or more turns are the many-items state in order", () => {
  const turns = [
    said({ key: 1, text: "first" }),
    said({ key: 2, text: "second" }),
    said({ key: 3, text: "third" }),
  ];
  const state = chatSurface(input({ said: turns }));
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.said, turns);
  assert.deepEqual(state.said.map((entry) => entry.key), [1, 2, 3]);
  assert.equal(state.line, null);
  assert.equal(chatAnnouncement(state), "Conversation loaded.");

  const offWords = chatSurface(input({ said: turns, offWords: "The model is off." }));
  assert.equal(offWords.kind, "many");
  if (offWords.kind !== "many") throw new Error("expected many");
  assert.equal(offWords.line, "The model is off.");
});

test("offline wins over every input and says so with the reason network controls are disabled", () => {
  const sample = [said({ key: 1, text: "kept words" })];
  const cases: Partial<ChatSurfaceInput>[] = [
    { status: null },
    { status: { on: "unknown", reason: "Network is down." } },
    { status: { on: false, reason: "Chat is switched off." } },
    { said: [] },
    { said: sample },
    { said: [said({ key: 1 }), said({ key: 2 })] },
    { offWords: "The model is off." },
  ];

  for (const change of cases) {
    const state = chatSurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, CHAT_OFFLINE_TITLE);
    assert.equal(state.body, CHAT_OFFLINE_BODY);
    assert.equal(state.why, CHAT_OFFLINE_WHY);
    assert.equal(state.title, "You're offline");
    assert.equal(state.why, "You're offline");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
    assert.equal(chatAnnouncement(state), "You're offline.");
    if ("said" in change && change.said !== undefined) {
      assert.deepEqual(state.said, change.said);
    }
  }
});

test("loading moves to each other state and back", () => {
  const one = said({ key: 1, text: "first" });
  const two = [one, said({ key: 2, text: "second" })];
  const loading = chatSurface(input({ status: null }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<ChatSurfaceInput>, string]> = [
    ["error", { status: { on: "unknown", reason: "Network is down." } }, "error"],
    ["empty", { status: { on: false, reason: "Chat is switched off." }, said: [] }, "empty"],
    ["one", { status: { on: true, model: "a model" }, said: [one] }, "one"],
    ["many", { status: { on: true, model: "a model" }, said: two }, "many"],
    ["offline", { online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = chatSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = chatSurface(input({ status: null, said: two }));
  assert.equal(backToLoading.kind, "loading");
});

test("Send has a plain reason when offline or blank and no reason when ready", () => {
  assert.equal(chatSendWhy(false, "", null), CHAT_OFFLINE_WHY);
  assert.equal(chatSendWhy(false, "hello", "note"), CHAT_OFFLINE_WHY);
  assert.equal(chatSendWhy(true, "", null), CHAT_BLANK_ASK_WHY);
  assert.equal(chatSendWhy(true, "   ", null), CHAT_BLANK_ASK_WHY);
  assert.equal(chatSendWhy(true, "", "note"), CHAT_BLANK_KEEP_WHY);
  assert.equal(chatSendWhy(true, "hello", null), null);
  assert.equal(chatSendWhy(true, "hello", "decision"), null);
  assert.equal(CHAT_NEW_WHY, "No turns to clear");
  assert.doesNotMatch([
    CHAT_BLANK_ASK_WHY,
    CHAT_BLANK_KEEP_WHY,
    CHAT_NEW_WHY,
    CHAT_OFFLINE_BODY,
    CHAT_EMPTY_BODY,
    CHAT_ERROR_TITLE,
    CHAT_RETRY_LABEL,
  ].join(" "), /!/);
});

test("the surface is pure and leaves its input unchanged", () => {
  const sample = input({
    status: { on: false, reason: "Chat is switched off." },
    said: [
      said({ key: 1, text: "kept words" }),
      said({ key: 2, text: "another note", kind: "decision" }),
    ],
  });
  const snapshot = structuredClone(sample);
  const first = chatSurface(sample);
  const second = chatSurface(sample);
  assert.deepEqual(first, second);
  assert.deepEqual(sample, snapshot);
});
