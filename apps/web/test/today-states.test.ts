// Design pass for Today, the brief, what needs you and the Start here rows: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: changed the desk grid template from a bracketed arbitrary value to a flex row using the form-width token; spacing stays in existing classes.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: met already, using the design-system page, list, empty and error components.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the offline Try again to a disabled Button with its reason, and the brief retry shows its loading skeleton at once; rows and the sheet already had every state.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error, offline: changed by adding todaySurface and todayBriefState, drawing every state from them, adding the offline state and Open Work as the empty state's next step.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through ListRow, Button, the 24 px and 32 px gaps and the design-system sheet.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes the sheet and focus returns; the sheet traps focus: met already through ListRow buttons, Button and PasskeySetupSheet's Sheet.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the live-region announcement; names, list labels and list markup were already there.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: changed the brief column to the form-width token in a flex row, keeping Page's phone safe-area padding.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed the lines and brief to draw their skeleton at once instead of after the 150 ms delay, and retry moves to loading at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain offline and empty words with Open Work as the next step; dates stay in the model through dates.ts.

import test from "node:test";
import assert from "node:assert/strict";
import {
  TODAY_BRIEF_ERROR_TITLE,
  TODAY_BRIEF_LOADING_LABEL,
  TODAY_EMPTY_ACTION,
  TODAY_EMPTY_BODY,
  TODAY_EMPTY_TITLE,
  TODAY_ERROR_TITLE,
  TODAY_LOADING_LABEL,
  TODAY_OFFLINE_BODY,
  TODAY_OFFLINE_TITLE,
  TODAY_OFFLINE_WHY,
  TODAY_RETRY_LABEL,
  todayAnnouncement,
  todaySurface,
} from "../src/today-model.ts";
import type { TodayLine, TodaySurfaceInput } from "../src/today-model.ts";
import type { Brief } from "../src/brief-model.ts";
import type { FirstDayRow } from "../src/first-day-model.ts";

const FIRST_ROW: FirstDayRow = {
  key: "first-question",
  title: "Ask a question",
  go: "chat",
  done: false,
  next: true,
};

const BRIEF: Brief = {
  headline: "Two things are waiting.",
  sections: [{ title: "Today", lines: ["Send invoice is due."] }],
  madeAt: "2026-12-23T08:00:00.000Z",
};

function line(n: number): TodayLine {
  return { key: `line:${n}`, rank: n, words: `Job ${n} needs you`, go: "work" };
}

function input(overrides: Partial<TodaySurfaceInput> = {}): TodaySurfaceInput {
  return {
    online: true,
    loading: false,
    error: null,
    lines: [],
    startHereRows: [],
    brief: null,
    briefLoading: false,
    briefError: null,
    ...overrides,
  };
}

test("no lines yet while online is loading, even before the loading flag is set", () => {
  const beforeStart = todaySurface(input({ lines: null }));
  assert.equal(beforeStart.kind, "loading");
  if (beforeStart.kind !== "loading") throw new Error("expected loading");
  assert.equal(beforeStart.label, TODAY_LOADING_LABEL);
  assert.equal(TODAY_LOADING_LABEL, "Loading Today");

  const loading = todaySurface(input({ loading: true, lines: null }));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, TODAY_LOADING_LABEL);
});

test("a failed load is the error state with the plain reason, even while loading", () => {
  const reason = "The Record machine did not answer.";
  const state = todaySurface(input({ error: reason, loading: true, lines: null }));

  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, TODAY_ERROR_TITLE);
  assert.equal(TODAY_ERROR_TITLE, "Couldn't load Today");
  assert.equal(state.reason, reason);
  assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);
});

test("no lines is the empty state with one sentence and Open Work as its next step", () => {
  const state = todaySurface(input({ lines: [], startHereRows: [FIRST_ROW] }));

  assert.equal(state.kind, "empty");
  if (state.kind !== "empty") throw new Error("expected empty");
  assert.equal(state.title, TODAY_EMPTY_TITLE);
  assert.equal(state.body, TODAY_EMPTY_BODY);
  assert.equal(TODAY_EMPTY_ACTION, "Open Work");
  assert.match(state.body, /^[A-Z][^.!?]*\.$/);
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  assert.deepEqual(state.startHereRows, [FIRST_ROW]);
});

test("one line is the one-item state and keeps the Start here rows", () => {
  const only = line(1);
  const state = todaySurface(input({ lines: [only], startHereRows: [FIRST_ROW] }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.deepEqual(state.lines, [only]);
  assert.deepEqual(state.startHereRows, [FIRST_ROW]);
});

test("two or more lines are the many-items state in order", () => {
  const lines = [line(1), line(2), line(3)];
  const state = todaySurface(input({ lines, startHereRows: [FIRST_ROW] }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.deepEqual(state.lines, lines);
  assert.equal(state.startHereRows.length, 1);
});

test("offline wins over every other state and says so with the disabled button's reason", () => {
  const cases: Partial<TodaySurfaceInput>[] = [
    { lines: null, loading: true },
    { error: "Network is down." },
    { lines: [] },
    { lines: [line(1)] },
    { lines: [line(1), line(2)] },
    { lines: [line(1)], brief: BRIEF, startHereRows: [FIRST_ROW] },
  ];

  for (const change of cases) {
    const state = todaySurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, TODAY_OFFLINE_TITLE);
    assert.equal(state.body, TODAY_OFFLINE_BODY);
    assert.equal(state.why, TODAY_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.equal(TODAY_RETRY_LABEL, "Try again");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }
});

test("loading moves to each other state and back", () => {
  const loading = todaySurface(input({ loading: true, lines: null }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<TodaySurfaceInput>, string]> = [
    ["error", { loading: false, error: "Network is down." }, "error"],
    ["empty", { loading: false, lines: [] }, "empty"],
    ["one", { loading: false, lines: [line(1)] }, "one"],
    ["many", { loading: false, lines: [line(1), line(2)] }, "many"],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = todaySurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = todaySurface(input({ loading: true, lines: [line(1)] }));
  assert.equal(backToLoading.kind, "loading");
});

test("the brief has its own loading, error, ready and absent states inside the same state", () => {
  const loading = todaySurface(input({ lines: null, briefLoading: true }));
  assert.equal(loading.kind, "loading");
  if (loading.kind === "offline") throw new Error("expected online state");
  assert.deepEqual(loading.brief, { kind: "loading", label: TODAY_BRIEF_LOADING_LABEL });
  assert.equal(TODAY_BRIEF_LOADING_LABEL, "Loading the brief");

  const failed = todaySurface(input({ lines: [line(1)], briefError: "Network is down." }));
  if (failed.kind === "offline") throw new Error("expected online state");
  assert.deepEqual(failed.brief, {
    kind: "error",
    title: TODAY_BRIEF_ERROR_TITLE,
    reason: "Network is down.",
  });
  assert.equal(TODAY_BRIEF_ERROR_TITLE, "The brief did not load");

  const ready = todaySurface(input({ lines: [line(1)], brief: BRIEF }));
  if (ready.kind === "offline") throw new Error("expected online state");
  assert.deepEqual(ready.brief, { kind: "ready", brief: BRIEF });

  const none = todaySurface(input({ lines: [line(1)] }));
  if (none.kind === "offline") throw new Error("expected online state");
  assert.deepEqual(none.brief, { kind: "none" });

  const offline = todaySurface(input({ online: false, brief: BRIEF }));
  assert.equal(offline.kind, "offline");
});

test("the live region announces loading, loaded, empty and offline, leaving errors to alerts", () => {
  assert.equal(
    todayAnnouncement(todaySurface(input({ loading: true, lines: null }))),
    TODAY_LOADING_LABEL,
  );
  assert.equal(todayAnnouncement(todaySurface(input({ lines: [] }))), "Nothing needs you.");
  assert.equal(todayAnnouncement(todaySurface(input({ lines: [line(1)] }))), "Today loaded.");
  assert.equal(todayAnnouncement(todaySurface(input({ lines: [line(1), line(2)] }))), "Today loaded.");
  assert.equal(todayAnnouncement(todaySurface(input({ online: false }))), "You're offline.");
  assert.equal(todayAnnouncement(todaySurface(input({ error: "No answer." }))), "");
});

test("a state never changes its input and carries no empty words", () => {
  const lines = [line(2), line(1)];
  const rows = [FIRST_ROW];
  const snapshot = { lines: lines.map((entry) => ({ ...entry })), rows: rows.map((entry) => ({ ...entry })) };
  const state = todaySurface(input({ lines, startHereRows: rows, brief: BRIEF }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.ok(state.lines.every((entry) => entry.words.length > 0));
  assert.ok(state.startHereRows.every((entry) => entry.title.length > 0));
  assert.deepEqual(lines, snapshot.lines);
  assert.deepEqual(rows, snapshot.rows);
});
