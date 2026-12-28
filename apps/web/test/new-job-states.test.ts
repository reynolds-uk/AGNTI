// Design pass for the New job sheet: one line for each of the twelve rules.
// 1. Spacing comes only from the 4 px scale through existing spacing classes; no arbitrary bracket values and no inline style: met already.
// 2. Type comes only from existing type classes; body text is never under 16 px on a phone: changed the failure state to the design-system ErrorState and offline notice, whose body text is text-md; field labels and their messages keep the design-system Field's type.
// 3. Radius and border come from tokens; colour comes from tokens only in Light and Dark, with no hex or named colour: met already through the design-system Sheet, Field, Button, Empty and ErrorState.
// 4. Every control has rest, hover, pressed, keyboard focus, disabled with a screen-reader reason, and waiting where it can wait: changed Start job to show its waiting ring and disable the fields at once during start, and to be disabled offline with a screen-reader reason; the money field shows its reason on blur.
// 5. Every surface state is designed and none is blank: loading waiting button and disabled fields, empty form with field reasons, error through ErrorState with Try again, offline through Empty with the disabled reason, ready form: changed by adding newJobSurface and drawing every state from it; one-item and many-item rows do not apply to a single form.
// 6. Touch targets are at least 44 px and nothing is closer than 8 px to another target: met already; fields and Button are h-tap, Segmented has its 8 px hit-area extension, and the sheet controls sit in gap-4 or gap-2 stacks.
// 7. Real controls only, reachable in reading order; Enter and Space act; Esc closes the sheet and focus returns; the sheet traps focus: met already through Sheet, Field, textarea, Segmented and Button; the budget asks for the phone's decimal number pad.
// 8. Every control has a name, status changes are announced through a live region, and lists are lists: changed by adding the newJobAnnouncement status region for loading and offline, with ErrorState's alert for a failed start; labels and descriptions were already there and this surface has no list.
// 9. On a desk the surface uses the width as its neighbours do; on a phone it respects the safe areas: met already; desk width comes from Sheet and the phone footer uses the sheet-foot safe-area padding.
// 10. Feedback within 100 ms of a tap shows pressed or waiting before the network answers: met already; starting sets the waiting state before awaiting the request, ErrorState's Try again does the same, and pressed uses the design-system Button's instant active style.
// 11. Motion only through the existing motion classes, and none when reduced motion is asked for: met already; the waiting Ring is motion-safe and no new animation was added.
// 12. Plain sentence-case words, no jargon or exclamation marks, the same word for the same thing, dates through dates.ts: changed by adding plain empty, loading, error and offline words; the sheet has no dates and keeps the existing field and button words.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NEW_JOB_EMPTY_BODY,
  NEW_JOB_EMPTY_TITLE,
  NEW_JOB_ERROR_REASON,
  NEW_JOB_ERROR_TITLE,
  NEW_JOB_LOADING_LABEL,
  NEW_JOB_LOADING_WHY,
  NEW_JOB_OFFLINE_BODY,
  NEW_JOB_OFFLINE_TITLE,
  NEW_JOB_OFFLINE_WHY,
  POUNDS_ERROR,
  checkNewJob,
  newJobAnnouncement,
  newJobSurface,
  poundsError,
} from "../src/new-job-model.ts";
import type { NewJobForm, NewJobSurfaceInput } from "../src/new-job-model.ts";

const good: NewJobForm = {
  title: "Check the plan",
  ask: "Summarise the open questions.",
  lane: "research",
  pounds: "12.5",
};

function input(overrides: Partial<NewJobSurfaceInput> = {}): NewJobSurfaceInput {
  return {
    online: true,
    starting: false,
    failure: null,
    form: good,
    ...overrides,
  };
}

test("starting is the loading state with its plain waiting words", () => {
  const state = newJobSurface(input({ starting: true }));
  assert.deepEqual(state, {
    kind: "loading",
    label: NEW_JOB_LOADING_LABEL,
    why: NEW_JOB_LOADING_WHY,
  });
  assert.equal(NEW_JOB_LOADING_LABEL, "Starting the job");
  assert.equal(newJobAnnouncement(state), NEW_JOB_LOADING_LABEL);
  assert.doesNotMatch(`${state.label}. ${state.why}`, /!/);
});

test("a failed start is the error state with the plain reason or its fallback", () => {
  const reason = "The Record machine did not answer.";
  const failed = newJobSurface(input({ failure: reason }));
  assert.deepEqual(failed, { kind: "error", title: NEW_JOB_ERROR_TITLE, reason });
  assert.equal(NEW_JOB_ERROR_TITLE, "Couldn't start the job");
  assert.doesNotMatch(`${failed.kind === "error" ? failed.title : ""}. ${reason}`, /!/);

  for (const empty of ["", "   "]) {
    const fallback = newJobSurface(input({ failure: empty }));
    assert.equal(fallback.kind, "error");
    if (fallback.kind !== "error") throw new Error("expected error");
    assert.equal(fallback.reason, NEW_JOB_ERROR_REASON);
    assert.match(fallback.reason, /^[A-Z][^.!?]*\.$/);
  }
  assert.equal(newJobAnnouncement(failed), "");
});

test("an incomplete or invalid form is the empty state with one sentence and a next step", () => {
  const cases: NewJobForm[] = [
    { title: "", ask: "", lane: "research", pounds: "" },
    { title: "Only a title", ask: "  ", lane: "build", pounds: "0" },
    { title: "Bad money", ask: "Do the work.", lane: "research", pounds: "50.01" },
  ];
  for (const form of cases) {
    const state = newJobSurface(input({ form }));
    assert.equal(state.kind, "empty");
    if (state.kind !== "empty") throw new Error("expected empty");
    assert.equal(state.title, NEW_JOB_EMPTY_TITLE);
    assert.equal(state.body, NEW_JOB_EMPTY_BODY);
    assert.match(state.title, /^[A-Z]/);
    assert.match(state.body, /^[A-Z][^.!?]*\.$/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
    assert.equal(newJobAnnouncement(state), "");
  }
});

test("a valid form is the ready state with the body sent to the Record", () => {
  const state = newJobSurface(input());
  assert.deepEqual(state, {
    kind: "ready",
    body: {
      title: "Check the plan",
      lane: "research",
      ask: "Summarise the open questions.",
      budgetPence: 1250,
    },
  });
  assert.equal(newJobAnnouncement(state), "");

  const build = newJobSurface(input({ form: { ...good, lane: "build", pounds: "" } }));
  assert.equal(build.kind, "ready");
  if (build.kind !== "ready") throw new Error("expected ready");
  assert.equal(build.body.lane, "build");
  assert.equal(build.body.budgetPence, 0);
});

test("offline wins over every other state and says so with the button's disabled reason", () => {
  const cases: Partial<NewJobSurfaceInput>[] = [
    { starting: true },
    { failure: "Network is down." },
    { form: { title: "", ask: "", lane: "research", pounds: "" } },
    { form: good },
  ];
  for (const change of cases) {
    const state = newJobSurface(input({ ...change, online: false }));
    assert.equal(state.kind, "offline");
    if (state.kind !== "offline") throw new Error("expected offline");
    assert.equal(state.title, NEW_JOB_OFFLINE_TITLE);
    assert.equal(state.body, NEW_JOB_OFFLINE_BODY);
    assert.equal(state.why, NEW_JOB_OFFLINE_WHY);
    assert.equal(state.why, "You're offline");
    assert.match(state.body, /online/);
    assert.doesNotMatch(`${state.title}. ${state.body}`, /!/);
    assert.equal(newJobAnnouncement(state), "You're offline.");
  }
});

test("loading moves to each other state and back", () => {
  const loading = newJobSurface(input({ starting: true }));
  assert.equal(loading.kind, "loading");

  const cases: Array<[string, Partial<NewJobSurfaceInput>, string]> = [
    ["error", { starting: false, failure: "Network is down." }, "error"],
    ["empty", { starting: false, form: { title: "", ask: "", lane: "research", pounds: "" } }, "empty"],
    ["ready", { starting: false, form: good }, "ready"],
    ["offline", { starting: false, online: false }, "offline"],
  ];
  for (const [name, change, kind] of cases) {
    const state = newJobSurface(input(change));
    assert.equal(state.kind, kind, `${loading.kind} to ${name}`);
  }

  const backToLoading = newJobSurface(input({ starting: true, failure: "Network is down.", form: good }));
  assert.equal(backToLoading.kind, "loading");
});

test("money accepts only valid pounds and pence and says why otherwise", () => {
  for (const text of ["", "0", "12.5", "50", "50.00", ".5", " 0.10 "]) {
    assert.equal(poundsError(text), undefined, text);
  }
  for (const text of ["-1", "50.01", "1.234", "abc", "£1"]) {
    assert.equal(poundsError(text), POUNDS_ERROR, text);
    assert.equal(POUNDS_ERROR, "Enter an amount from £0 to £50.");
  }
  const checked = checkNewJob({ ...good, pounds: "50.01" });
  assert.equal(checked.ok, false);
  if (!checked.ok) assert.equal(checked.errors.pounds, POUNDS_ERROR);
});

function sourceOf(name: string): string {
  return readFileSync(new URL(`../src/${name}.tsx`, import.meta.url), "utf8");
}

test("the new job sheet lists its design fixes at the top in at most eight lines", () => {
  const lines = sourceOf("new-job").split("\n").slice(0, 12).filter((line) => line.startsWith("// Design:"));
  assert.ok(lines.length >= 1);
  assert.ok(lines.length <= 8);
});

test("the offline state is one quiet row rather than a large card with its own button", () => {
  const source = sourceOf("new-job");
  assert.doesNotMatch(source, /<Empty\b/);
  assert.match(source, /\{state\.kind === "offline" && \([\s\S]*?<ListGroup label="New job">[\s\S]*?<ListRow[\s\S]*?line=\{state\.body\}/);
  assert.match(source, /className="line-clamp-2 whitespace-normal break-words"/);
});

test("the kind of work has a visible label above its options", () => {
  const source = sourceOf("new-job");
  assert.match(source, />Kind of work<\/span>/);
  assert.match(source, /<Segmented label="Kind of work"/);
});

test("the spend cap shows in plain money under its field and there is one primary button", () => {
  const source = sourceOf("new-job");
  assert.match(source, /newJobCapLine\(pounds\)/);
  assert.match(source, /\{capLine && <p className="text-md text-text-secondary">\{capLine\}<\/p>\}/);
  assert.match(source, /<Button wide waiting=\{starting\} disabled=\{state\.kind === "offline"\}/);
  assert.doesNotMatch(source, /<Button look="primary"/);
});

test("the sheet opens on the starters, with Start from nothing as a quiet last row", () => {
  const source = sourceOf("new-job");
  assert.match(source, /useState<"choose" \| "edit">\(initial\?\.step \?\? "choose"\)/);
  assert.match(source, /initial\?: NewJobStart/);
  assert.match(source, /<ListGroup label="Starters">/);
  assert.match(source, /JOB_STARTERS\.map\(/);
  assert.match(source, /<Button look="quiet" wide onClick=\{startFromNothing\}>Start from nothing<\/Button>/);
  assert.match(source, /starterFill\(starter\)/);
  assert.match(source, /setSelectionRange\(target\.start, target\.end\)/);
});

test("the surface does not change the form it is given", () => {
  const form: NewJobForm = { ...good };
  const snapshot = { ...form };
  const state = newJobSurface(input({ form }));
  assert.equal(state.kind, "ready");
  assert.deepEqual(form, snapshot);
});
