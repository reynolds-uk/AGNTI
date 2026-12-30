// Design pass for one answer in Chat: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the empty and error states to the design-system Empty and ErrorState (text-md body) and the offline notice to text-md; answer words already use text-md and citation and source labels stay metadata.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system components and tokens.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed offline Try again and This was wrong to disabled Buttons with the reason; source marks, Stop, Copy and This was wrong are quiet buttons with their states, and Try again shows loading at once.
// 5. Every surface state is designed and none is blank: loading skeleton, empty with a next step, one item, many items, error with Try again, and offline: changed by adding answerSurface and drawing every state from it.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: changed the sources list so each citation chip is at least 44 px wide; the other controls and gaps were already at least 44 px and 8 px.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes a sheet and focus returns; the sheet traps focus: met already; the answer has real buttons in reading order and no sheet of its own.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the answer and copy live regions and drawing the sources as a list; names were already there.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already; the answer is w-full inside Chat's list and Chat's page handles the phone safe areas.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: changed the first words to draw the loading skeleton at once; Try again already sets writing at once and Copy shows its pressed state at once.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the spinner uses motion-safe and the skeleton animation stops under reduced motion.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain loading, empty, offline and copy announcement words; citation dates stay through dates.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANSWER_EMPTY_BODY,
  ANSWER_EMPTY_TITLE,
  ANSWER_ERROR_TITLE,
  ANSWER_LOADING_LABEL,
  ANSWER_OFFLINE_BODY,
  ANSWER_OFFLINE_TITLE,
  ANSWER_OFFLINE_WHY,
  ANSWER_OFFLINE_WRITING,
  answerAnnouncement,
  answerSurface,
  usedSourceCount,
} from "../src/answer-state.ts";
import type { AnswerSurfaceInput } from "../src/answer-state.ts";
import { COPY_ANSWER_LABEL, copyAnnouncement, copyLabel, copyStateAfter } from "../src/copy-model.ts";

function input(overrides: Partial<AnswerSurfaceInput> = {}): AnswerSurfaceInput {
  return {
    online: true,
    text: "Yes [1].",
    sources: [{ n: 1 }],
    used: [1],
    writing: false,
    error: null,
    ...overrides,
  };
}

test("no words yet while writing is the loading state with its skeleton label", () => {
  for (const text of ["", "   ", "\t\n"]) {
    const state = answerSurface(input({ text, sources: [], used: [], writing: true }));
    assert.deepEqual(state, {
      kind: "loading",
      label: ANSWER_LOADING_LABEL,
      view: { kind: "thinking", words: "Thinking…" },
    });
    assert.equal(answerAnnouncement(state), ANSWER_LOADING_LABEL);
  }

  const partial = answerSurface(input({ text: "Yes", writing: true }));
  assert.deepEqual(partial, {
    kind: "loading",
    label: ANSWER_LOADING_LABEL,
    view: { kind: "writing", words: null },
  });
  assert.equal(answerAnnouncement(partial), ANSWER_LOADING_LABEL);
  assert.equal(ANSWER_LOADING_LABEL, "Writing the answer");
  assert.doesNotMatch(ANSWER_LOADING_LABEL, /!/);
});

test("an empty answer is the empty state with one sentence of words", () => {
  const state = answerSurface(input({ text: "", writing: false }));
  assert.deepEqual(state, {
    kind: "empty",
    title: ANSWER_EMPTY_TITLE,
    body: ANSWER_EMPTY_BODY,
  });
  assert.equal(ANSWER_EMPTY_TITLE, "No answer came back");
  assert.equal(ANSWER_EMPTY_BODY, "The model sent back an empty answer.");
  assert.equal(answerAnnouncement(state), "No answer came back.");
  assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
});

test("a failed answer is the error state with its plain reason and Try again", () => {
  const reason = "The model refused the request.";
  const state = answerSurface(input({ text: "", writing: false, error: reason }));
  assert.deepEqual(state, { kind: "error", title: ANSWER_ERROR_TITLE, reason });
  assert.equal(ANSWER_ERROR_TITLE, "Couldn't get an answer");
  assert.equal(answerAnnouncement(state), "");
  assert.equal(answerSurface(input({ text: "Yes", writing: true, error: reason })).kind, "error");
});

test("a finished answer is one state with zero or one source and many with two or more", () => {
  const noSources = answerSurface(input({ text: "Nothing to cite.", sources: [], used: [] }));
  assert.deepEqual(noSources, {
    kind: "one",
    view: { kind: "done", words: null },
    sourceCount: 0,
  });

  const one = answerSurface(input({ sources: [{ n: 1 }, { n: 2 }], used: [1] }));
  assert.deepEqual(one, {
    kind: "one",
    view: { kind: "done", words: null },
    sourceCount: 1,
  });

  const many = answerSurface(input({
    sources: [{ n: 1 }, { n: 2 }, { n: 3 }],
    used: [3, 1, 3],
  }));
  assert.deepEqual(many, {
    kind: "many",
    view: { kind: "done", words: null },
    sourceCount: 2,
  });

  assert.equal(usedSourceCount([{ n: 1 }, { n: 2 }], [2, 2, 9]), 1);
  assert.equal(answerAnnouncement(one), "Answer ready.");
  assert.equal(answerAnnouncement(many), "Answer ready.");
});

test("offline wins for every input and says so with the reason the buttons are disabled", () => {
  const offlineInputs = [
    input({ online: false }),
    input({ online: false, text: "", sources: [], used: [], writing: true }),
    input({ online: false, text: "Yes", writing: true }),
    input({ online: false, text: "", writing: false, error: "Network is down." }),
    input({ online: false, text: "", sources: [], used: [], writing: false }),
    input({ online: false, sources: [{ n: 1 }, { n: 2 }], used: [1, 2] }),
  ];

  for (const item of offlineInputs) {
    const state = answerSurface(item);
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, ANSWER_OFFLINE_TITLE);
    // One that was being written goes on in AGNTI. Nothing else can be asked for.
    assert.equal(state.body, item.writing ? ANSWER_OFFLINE_WRITING : ANSWER_OFFLINE_BODY);
    assert.equal(state.why, ANSWER_OFFLINE_WHY);
    assert.equal(state.title, "You're offline");
    assert.equal(state.why, "You're offline");
    assert.match(state.body, /online/);
    assert.equal(answerAnnouncement(state), "You're offline.");
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
  }

  const done = answerSurface(input({ online: false, sources: [{ n: 1 }, { n: 2 }], used: [1, 2] }));
  assert.equal(done.kind, "offline");
  assert.equal(done.kind === "offline" && done.view.kind, "done");
  assert.equal(done.kind === "offline" && done.sourceCount, 2);
});

test("loading moves to each other state and back", () => {
  const loading = answerSurface(input({ text: "", sources: [], used: [], writing: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<AnswerSurfaceInput>, string]> = [
    ["error", { writing: false, error: "Network is down." }, "error"],
    ["empty", { writing: false, text: "" }, "empty"],
    ["one", { writing: false, text: "Yes [1].", sources: [{ n: 1 }], used: [1] }, "one"],
    ["many", { writing: false, text: "Yes [1][2].", sources: [{ n: 1 }, { n: 2 }], used: [1, 2] }, "many"],
    ["offline", { writing: false, online: false }, "offline"],
  ];

  for (const [name, change, kind] of cases) {
    const state = answerSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const back = answerSurface(input({ text: "Yes", writing: true }));
  assert.equal(back.kind, "loading");
});

test("copy's three states keep their words and announce them without exclamation marks", () => {
  assert.equal(COPY_ANSWER_LABEL, "Copy answer");
  assert.equal(copyLabel("idle"), "Copy");
  assert.equal(copyLabel("copied"), "Copied");
  assert.equal(copyLabel("failed"), "Couldn't copy");
  assert.equal(copyAnnouncement("idle"), "");
  assert.equal(copyAnnouncement("copied"), "Copied.");
  assert.equal(copyAnnouncement("failed"), "Couldn't copy.");
  assert.equal(copyStateAfter(true), "copied");
  assert.equal(copyStateAfter(false), "failed");
  assert.equal(copyAnnouncement(copyStateAfter(true)), "Copied.");
  assert.equal(copyAnnouncement(copyStateAfter(false)), "Couldn't copy.");
  assert.doesNotMatch(
    `${copyLabel("copied")}. ${copyLabel("failed")} ${copyAnnouncement("copied")} ${copyAnnouncement("failed")}`,
    /!/,
  );
});

test("the surface is pure and leaves its input unchanged", () => {
  const sample = input({ sources: [{ n: 2 }, { n: 1 }], used: [2, 1] });
  const snapshot = structuredClone(sample);
  const first = answerSurface(sample);
  const second = answerSurface(sample);
  assert.deepEqual(first, second);
  assert.deepEqual(sample, snapshot);
});
