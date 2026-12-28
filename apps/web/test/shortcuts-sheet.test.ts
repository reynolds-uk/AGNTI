// Design pass for the keyboard shortcuts sheet: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: changed the old key cap spacing into existing min-h, px and py classes, with no brackets or inline style.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the phone key caps from text-xs to text-md, keeping text-sm on desk; descriptions stay text-md.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already, using rounded-inner, border-border and surface tokens.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the offline Try again to a disabled design-system Button with its reason read by a screen reader; the error Retry uses ErrorState's design-system Button and loading draws at once.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error, offline: changed by adding shortcutsSurface and drawing every state from it.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through Sheet's 44 px Close button and design-system Buttons; the rows are read-only list content.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes the sheet and focus returns; the sheet traps focus: met already through Sheet and design-system Buttons.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the live-region announcement; the close button, list label and kbd elements were already named.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: changed by adding the bottom safe-area spacer on phones; desk width and scrolling come from Sheet.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of after a delay; buttons already show pressed at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already through Sheet and the existing motion classes.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain loading, error, empty, offline and live-region words with no exclamation marks; the sheet has no dates.

import test from "node:test";
import assert from "node:assert/strict";
import {
  SHORTCUTS,
  SHORTCUTS_EMPTY_ACTION,
  SHORTCUTS_EMPTY_BODY,
  SHORTCUTS_EMPTY_TITLE,
  SHORTCUTS_ERROR_TITLE,
  SHORTCUTS_LOADING_LABEL,
  SHORTCUTS_OFFLINE_BODY,
  SHORTCUTS_OFFLINE_TITLE,
  SHORTCUTS_OFFLINE_WHY,
  SHORTCUTS_RETRY_LABEL,
  shortcutKeys,
  shortcutRows,
  shortcutsAnnouncement,
  shortcutsSurface,
} from "../src/keys.ts";
import type { Shortcut, ShortcutsSurfaceInput } from "../src/keys.ts";

function shortcut(overrides: Partial<Shortcut> = {}): Shortcut {
  return {
    id: "today",
    steps: [{ key: "g" }, { key: "t" }],
    description: "Go to today",
    ...overrides,
  };
}

function input(overrides: Partial<ShortcutsSurfaceInput> = {}): ShortcutsSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    shortcuts: SHORTCUTS,
    ...overrides,
  };
}

test("no shortcuts yet while online is loading, even before the request flag is set", () => {
  const beforeStart = shortcutsSurface(input({ shortcuts: null }));
  assert.equal(beforeStart.kind, "loading");
  if (beforeStart.kind !== "loading") throw new Error("expected loading");
  assert.equal(beforeStart.label, SHORTCUTS_LOADING_LABEL);
  assert.equal(SHORTCUTS_LOADING_LABEL, "Loading keyboard shortcuts");
  assert.equal(beforeStart.rows, SHORTCUTS.length);

  const loading = shortcutsSurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.rows, SHORTCUTS.length);
});

test("a failed load is the error state with the plain reason", () => {
  const reason = "The shortcuts could not be read.";
  const state = shortcutsSurface(input({ error: reason }));

  assert.deepEqual(state, { kind: "error", title: SHORTCUTS_ERROR_TITLE, reason });
  assert.equal(SHORTCUTS_ERROR_TITLE, "Couldn't load keyboard shortcuts");
  assert.doesNotMatch(`${state.kind === "error" ? state.title : ""}. ${reason}`, /!/);
});

test("no shortcuts is the empty state with one sentence and one next step", () => {
  const state = shortcutsSurface(input({ shortcuts: [] }));

  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, SHORTCUTS_EMPTY_TITLE);
  assert.equal(state.body, SHORTCUTS_EMPTY_BODY);
  assert.equal(state.action, SHORTCUTS_EMPTY_ACTION);
  assert.equal(SHORTCUTS_EMPTY_ACTION, "Close");
  assert.match(state.body, /^[A-Z][^.!?]*\.$/);
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
});

test("one shortcut is the one-item state with its key cap words and description", () => {
  const only = shortcut({ id: "search", steps: [{ key: "k", mod: true }], description: "Find in your record" });
  const state = shortcutsSurface(input({ shortcuts: [only] }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.rows, [{
    id: "search",
    keys: shortcutKeys(only),
    description: "Find in your record",
  }]);
});

test("many shortcuts are the many-items state in list order", () => {
  const state = shortcutsSurface(input());

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.rows, shortcutRows(SHORTCUTS));
  assert.deepEqual(state.rows.map((row) => row.id), SHORTCUTS.map((entry) => entry.id));
  assert.equal(state.rows[0]?.keys, "⌘K or Ctrl+K");
  assert.equal(state.rows[1]?.keys, "G then T");
});

test("offline wins and says so with the reason the network button is disabled", () => {
  const states = [
    shortcutsSurface(input({ online: false, shortcuts: null })),
    shortcutsSurface(input({ online: false, loading: true })),
    shortcutsSurface(input({ online: false, error: "Network is down." })),
    shortcutsSurface(input({ online: false, shortcuts: [] })),
    shortcutsSurface(input({ online: false, shortcuts: [shortcut()] })),
    shortcutsSurface(input({ online: false })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, SHORTCUTS_OFFLINE_TITLE);
    assert.equal(state.body, SHORTCUTS_OFFLINE_BODY);
    assert.equal(state.why, SHORTCUTS_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.equal(SHORTCUTS_RETRY_LABEL, "Try again");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("loading moves to each other state and back", () => {
  const loading = shortcutsSurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<ShortcutsSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, shortcuts: [] }, "empty"],
    ["one", { loading: false, shortcuts: [shortcut()] }, "one"],
    ["many", { loading: false, shortcuts: [shortcut({ id: "today" }), shortcut({ id: "chat", description: "Go to chat" })] }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = shortcutsSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = shortcutsSurface(input({ loading: true, shortcuts: [shortcut()] }));
  assert.equal(backToLoading.kind, "loading");
});

test("the live region announces loading, loaded, empty and offline, leaving errors to alerts", () => {
  assert.equal(shortcutsAnnouncement(shortcutsSurface(input({ loading: true }))), SHORTCUTS_LOADING_LABEL);
  assert.equal(shortcutsAnnouncement(shortcutsSurface(input({ shortcuts: [] }))), "No keyboard shortcuts.");
  assert.equal(shortcutsAnnouncement(shortcutsSurface(input({ shortcuts: [shortcut()] }))), "Keyboard shortcuts loaded.");
  assert.equal(shortcutsAnnouncement(shortcutsSurface(input())), "Keyboard shortcuts loaded.");
  assert.equal(shortcutsAnnouncement(shortcutsSurface(input({ online: false }))), "You're offline.");
  assert.equal(shortcutsAnnouncement(shortcutsSurface(input({ error: "No answer." }))), "");
});

test("every state carries non-empty words and does not change its input", () => {
  const shortcuts = [shortcut(), shortcut({ id: "chat", description: "Go to chat" })];
  const snapshot = shortcuts.map((entry) => ({ ...entry, steps: entry.steps.map((step) => ({ ...step })) }));
  const state = shortcutsSurface(input({ shortcuts }));

  assert.deepEqual(shortcuts, snapshot);
  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.ok(state.rows.every((row) => row.keys.length > 0 && row.description.length > 0));
});
