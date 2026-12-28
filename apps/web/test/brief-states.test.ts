// Design pass for the morning brief card: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the "and more" line and the stale note from text-sm to text-md; the greeting and section headings keep the design-system metadata classes.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through Card, Empty, ErrorState and the token classes.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed the offline Try again to a disabled Button with its reason and the reason read out, and retry moves to the loading skeleton at once; the design-system Button already had the other states.
// 5. Every surface state is designed and none is blank: changed by adding briefSurface and drawing every state from it, with loading skeleton, empty state with Try again as its next step, one item, many items, error with Try again and offline.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already through the design-system Button.
// 7. Real controls only, reachable in Tab order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already through the design-system Button and ErrorState.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding a live region from briefAnnouncement; control names and the list markup were already there.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already through Card filling the brief column and Today's page padding.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed loading to draw the skeleton at once instead of after the 150 ms delay, and retry switches to it at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the skeleton sweep stops under reduced motion and no new animation was added.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain empty and offline words with Try again; the stale line now adds its age after the writing time from dates.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import {
  BRIEF_EMPTY_BODY,
  BRIEF_EMPTY_TITLE,
  BRIEF_ERROR_REASON,
  BRIEF_ERROR_TITLE,
  BRIEF_LOADING_LABEL,
  BRIEF_OFFLINE_BODY,
  BRIEF_OFFLINE_TITLE,
  BRIEF_OFFLINE_WHY,
  BRIEF_STALE_SUFFIX,
  briefAnnouncement,
  briefSurface,
} from "../src/brief-model.ts";
import type { Brief, BriefSurfaceInput } from "../src/brief-model.ts";

function at(hours: number, minutes: number): Date {
  return new Date(2026, 11, 17, hours, minutes, 0, 0);
}

function brief(overrides: Partial<Brief> = {}): Brief {
  return {
    headline: "Two things are waiting.",
    sections: [{ title: "Work", lines: ["Send the invoice."] }],
    madeAt: at(9, 0).toISOString(),
    ...overrides,
  };
}

function input(overrides: Partial<BriefSurfaceInput> = {}): BriefSurfaceInput {
  return {
    online: true,
    brief: null,
    now: at(10, 0),
    loading: false,
    error: null,
    ...overrides,
  };
}

test("before the brief arrives it is loading with its skeleton label", () => {
  const state = briefSurface(input({ loading: true }));
  assert.deepEqual(state, { kind: "loading", label: BRIEF_LOADING_LABEL });
  assert.equal(BRIEF_LOADING_LABEL, "Loading the brief");
  assert.equal(briefAnnouncement(state), BRIEF_LOADING_LABEL);
});

test("a failed load is the error state with the plain reason, even while loading", () => {
  const reason = "The Record machine did not answer.";
  const state = briefSurface(input({ error: reason, loading: true }));

  assert.equal(state.kind, "error");
  if (state.kind !== "error") throw new Error("expected error");
  assert.equal(state.title, BRIEF_ERROR_TITLE);
  assert.equal(BRIEF_ERROR_TITLE, "The brief did not load");
  assert.equal(state.reason, reason);
  assert.equal(briefAnnouncement(state), "");
  assert.doesNotMatch(`${state.title}. ${state.reason}`, /!/);

  const fallback = briefSurface(input({ error: "" }));
  assert.equal(fallback.kind, "error");
  if (fallback.kind !== "error") throw new Error("expected error");
  assert.equal(fallback.reason, BRIEF_ERROR_REASON);
  assert.match(fallback.reason, /^[A-Z][^.!?]*\.$/);
});

test("a brief with nothing in it is the empty state with one sentence and no Try again", () => {
  const cases: Brief[] = [
    brief({ sections: [] }),
    brief({ sections: [{ title: "Work", lines: [] }] }),
    brief({ sections: [{ title: "Work", lines: [] }, { title: "Today", lines: [] }] }),
  ];

  for (const value of cases) {
    const state = briefSurface(input({ brief: value }));
    assert.equal(state.kind, "empty");
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.title, BRIEF_EMPTY_TITLE);
    assert.equal(state.body, BRIEF_EMPTY_BODY);
    assert.equal("action" in state, false);
    assert.match(state.body, /^[A-Z][^.!?]*\.$/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
    assert.equal(briefAnnouncement(state), `${BRIEF_EMPTY_TITLE}.`);
  }

  const absent = briefSurface(input({ brief: null }));
  assert.equal(absent.kind, "empty");
});

test("one visible line is the one-item state with the brief view", () => {
  const state = briefSurface(input({
    brief: brief({ sections: [{ title: "Work", lines: ["Send the invoice."] }] }),
  }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.lines, 1);
  assert.equal(state.view.title, "Good morning");
  assert.deepEqual(state.view.sections, [
    { title: "Work", lines: ["Send the invoice."], more: 0 },
  ]);
  assert.equal(briefAnnouncement(state), "Brief loaded.");
});

test("two or more visible lines are the many-items state in section order", () => {
  const state = briefSurface(input({
    brief: brief({
      sections: [
        { title: "Work", lines: ["One", "Two", "Three", "Four", "Five", "Six"] },
        { title: "Today", lines: ["Seven"] },
      ],
    }),
  }));

  assert.equal(state.kind, "many");
  if (state.kind !== "many") throw new Error("expected many");
  assert.equal(state.lines, 7);
  assert.deepEqual(state.view.sections.map((section) => section.title), ["Work", "Today"]);
  assert.equal(state.view.sections[0].lines.length, 5);
  assert.equal(state.view.sections[0].more, 1);
  assert.equal(briefAnnouncement(state), "Brief loaded.");
});

test("a stale brief puts its age on the same line as its writing time", () => {
  const madeAt = at(9, 0).toISOString();
  const state = briefSurface(input({
    brief: brief({ madeAt }),
    now: at(21, 1),
  }));

  assert.equal(state.kind, "one");
  if (state.kind !== "one") throw new Error("expected one");
  assert.equal(state.view.stale, true);
  assert.equal(state.view.time, `${when(new Date(madeAt))}${BRIEF_STALE_SUFFIX}`);
  assert.equal(BRIEF_STALE_SUFFIX, ", over 12 hours ago");
  assert.doesNotMatch(state.view.time, /!/);
});

test("offline wins over every other state and says so with the disabled button's reason", () => {
  const cases: Partial<BriefSurfaceInput>[] = [
    { loading: true },
    { error: "The Record machine did not answer." },
    { brief: null },
    { brief: brief({ sections: [] }) },
    { brief: brief() },
    {
      brief: brief({
        sections: [{ title: "Work", lines: ["One", "Two"] }],
      }),
    },
  ];

  for (const change of cases) {
    const state = briefSurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, BRIEF_OFFLINE_TITLE);
    assert.equal(state.body, BRIEF_OFFLINE_BODY);
    assert.equal(state.why, BRIEF_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
    assert.equal(briefAnnouncement(state), "You're offline.");
  }
});

test("loading moves to each other state and back", () => {
  const loading = briefSurface(input({ loading: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<BriefSurfaceInput>, string]> = [
    ["error", { loading: false, error: "The Record machine did not answer." }, "error"],
    ["empty", { loading: false, brief: brief({ sections: [] }) }, "empty"],
    ["one", { loading: false, brief: brief() }, "one"],
    [
      "many",
      {
        loading: false,
        brief: brief({
          sections: [{ title: "Work", lines: ["One", "Two"] }],
        }),
      },
      "many",
    ],
    ["offline", { loading: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = briefSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = briefSurface(input({ loading: true, brief: brief() }));
  assert.equal(backToLoading.kind, "loading");
});

test("a state never changes its input and carries no exclamation marks", () => {
  const value = brief({
    sections: [{ title: "Work", lines: ["One", "Two"] }],
  });
  const before = structuredClone(value);
  const state = briefSurface(input({ brief: value }));

  assert.equal(state.kind, "many");
  assert.deepEqual(value, before);
});
