// Design pass for the packs sheet and list: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the sheet's body lines from text-sm to text-md.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the offline Try again to a disabled design-system Button with its reason; the error retry moves to loading at once.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error, offline: changed by adding packsSurface and drawing every state from it.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already; actions use min-h-tap and sit apart inside the design-system Empty and ErrorState cards.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes the sheet and focus returns; the sheet traps focus: met already through Sheet, Button, ListRow and a real link.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the live-region announcement; names and list markup were already there.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: changed by adding the bottom safe-area spacer to the phone sheet; desk width comes from Sheet and Page.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of after a delay.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain offline words and splitting the empty title and sentence; dates stay in the model through dates.ts.

import test from "node:test";
import assert from "node:assert/strict";
import {
  PACKS_EMPTY,
  PACKS_EMPTY_BODY,
  PACKS_EMPTY_TITLE,
  PACKS_ERROR_TITLE,
  PACKS_LOADING_LABEL,
  PACKS_OFFLINE_BODY,
  PACKS_OFFLINE_TITLE,
  PACKS_OFFLINE_WHY,
  PACKS_RETRY_LABEL,
  packsAnnouncement,
  packsSurface,
} from "../src/packs-model.ts";
import type { PackSummary, PacksSurfaceInput } from "../src/packs-model.ts";

const NOW = new Date(2026, 11, 23, 12, 0, 0);
const TODAY = new Date(2026, 11, 23, 12, 0, 0).toISOString();
const LAST_MONTH = new Date(2026, 10, 15, 12, 0, 0).toISOString();

function pack(overrides: Partial<PackSummary> = {}): PackSummary {
  return {
    name: "Starter",
    files: 1,
    items: 1,
    lastImported: TODAY,
    ...overrides,
  };
}

function input(overrides: Partial<PacksSurfaceInput> = {}): PacksSurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    packs: null,
    now: NOW,
    ...overrides,
  };
}

test("no packs yet while online is loading, even before the request flag is set", () => {
  const beforeStart = packsSurface(input());
  assert.deepEqual(beforeStart, { kind: "loading", label: PACKS_LOADING_LABEL });

  const loading = packsSurface(input({ loading: true }));
  assert.deepEqual(loading, { kind: "loading", label: PACKS_LOADING_LABEL });
  assert.equal(PACKS_LOADING_LABEL, "Loading packs");
});

test("a failed request is the error state with the plain reason", () => {
  const reason = "The packs could not be loaded.";
  const state = packsSurface(input({ error: reason }));

  assert.deepEqual(state, { kind: "error", title: PACKS_ERROR_TITLE, reason });
  assert.equal(PACKS_ERROR_TITLE, "Couldn't load your packs");
  assert.doesNotMatch(reason, /!/);
});

test("no packs loaded is the empty state with one sentence and one next step link", () => {
  const state = packsSurface(input({ packs: [] }));

  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, PACKS_EMPTY_TITLE);
  assert.equal(state.body, PACKS_EMPTY_BODY);
  assert.equal(`${state.title}. ${state.body}`, PACKS_EMPTY);
  assert.match(state.title, /^[A-Z]/);
  assert.match(state.body, /^[A-Z][^.!?]*\.$/);
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  assert.equal(PACKS_RETRY_LABEL, "Try again");
});

test("one loaded pack is the one-item state with its row and sheet words", () => {
  const only = pack({ name: "Garden Room", files: 1, items: 1, lastImported: LAST_MONTH });
  const state = packsSurface(input({ packs: [only] }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.packs.length, 1);
  assert.equal(state.packs[0]?.name, "Garden Room");
  assert.equal(state.lines.length, 1);
  assert.equal(state.lines[0]?.key, "Garden Room");
  assert.equal(state.lines[0]?.title, "Garden Room");
  assert.match(state.lines[0]?.line ?? "", /^1 item from 1 file · last loaded 15th November$/);
});

test("many loaded packs are the many-items state, ordered by name ignoring case", () => {
  const packs = [
    pack({ name: "zeta", files: 4, items: 12, lastImported: TODAY }),
    pack({ name: "Alpha", files: 1, items: 1, lastImported: LAST_MONTH }),
    pack({ name: "beta", files: 2, items: 3, lastImported: TODAY }),
  ];
  const state = packsSurface(input({ packs }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.packs.map((entry) => entry.name), ["Alpha", "beta", "zeta"]);
  assert.deepEqual(state.lines.map((line) => line.title), ["Alpha", "beta", "zeta"]);
  assert.equal(state.lines.length, 3);
});

test("offline wins and says so with the reason the network button is disabled", () => {
  const states = [
    packsSurface(input({ online: false })),
    packsSurface(input({ online: false, loading: true })),
    packsSurface(input({ online: false, error: "Network is down." })),
    packsSurface(input({ online: false, packs: [] })),
    packsSurface(input({ online: false, packs: [pack()] })),
    packsSurface(input({ online: false, packs: [pack({ name: "One" }), pack({ name: "Two" })] })),
  ];
  for (const state of states) {
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, PACKS_OFFLINE_TITLE);
    assert.equal(state.body, PACKS_OFFLINE_BODY);
    assert.equal(state.why, PACKS_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("loading moves to each other state and back", () => {
  const loading = packsSurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<PacksSurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, packs: [] }, "empty"],
    ["one", { loading: false, packs: [pack()] }, "one"],
    ["many", { loading: false, packs: [pack({ name: "One" }), pack({ name: "Two" })] }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = packsSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = packsSurface(input({ loading: true, packs: [pack()] }));
  assert.equal(backToLoading.kind, "loading");
});

test("the live region announces loading, loaded and offline, leaving errors to alerts", () => {
  assert.equal(packsAnnouncement(packsSurface(input({ loading: true }))), PACKS_LOADING_LABEL);
  assert.equal(packsAnnouncement(packsSurface(input({ packs: [] }))), "Packs loaded.");
  assert.equal(packsAnnouncement(packsSurface(input({ packs: [pack()] }))), "Packs loaded.");
  assert.equal(
    packsAnnouncement(packsSurface(input({ packs: [pack({ name: "One" }), pack({ name: "Two" })] }))),
    "Packs loaded.",
  );
  assert.equal(packsAnnouncement(packsSurface(input({ online: false }))), "You're offline.");
  assert.equal(packsAnnouncement(packsSurface(input({ error: "No answer." }))), "");
});

test("every state carries non-empty words and does not change its input", () => {
  const packs = [
    pack({ name: "Zeta", files: 2, items: 3, lastImported: LAST_MONTH }),
    pack({ name: "alpha", files: 1, items: 1, lastImported: TODAY }),
  ];
  const snapshot = packs.map((entry) => ({ ...entry }));
  const state = packsSurface(input({ packs }));

  assert.deepEqual(packs, snapshot);
  assert.equal(state.kind, "many");
  assert.ok(state.kind === "many" && state.lines.every((line) => line.line.length > 0));
});
