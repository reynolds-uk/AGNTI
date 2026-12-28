import test from "node:test";
import assert from "node:assert/strict";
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
import type { NewJobForm, NewJobSurfaceInput, NewJobSurfaceState } from "../src/new-job-model.ts";

const good: NewJobForm = {
  title: "Check the plan",
  ask: "Summarise the open questions.",
  lane: "build",
  pounds: "12.5",
};

// Research needs a note and the person's word before it can start, so a lane that falls back to it is given both.
const note = { id: 12, title: "The boiler was fitted in 2014.", kindWords: "Fact", chars: 30, problem: null };

function input(overrides: Partial<NewJobSurfaceInput> = {}): NewJobSurfaceInput {
  return {
    online: true,
    starting: false,
    failure: null,
    form: good,
    ...overrides,
  };
}

test("an empty form is refused with plain reasons and draws the empty state", () => {
  const empty: NewJobForm = { title: "", ask: "", lane: "build", pounds: "" };
  assert.deepEqual(checkNewJob(empty), {
    ok: false,
    errors: {
      title: "Give it a short title.",
      ask: "Say what the job should do.",
    },
  });
  const state = newJobSurface(input({ form: empty }));
  assert.deepEqual(state, {
    kind: "empty",
    title: NEW_JOB_EMPTY_TITLE,
    body: NEW_JOB_EMPTY_BODY,
  });
  assert.equal(newJobAnnouncement(state), "");
});

test("the largest allowed title and ask are accepted and one past each is refused", () => {
  const maxTitle = "t".repeat(120);
  const maxAsk = "a".repeat(4000);
  const accepted = checkNewJob({ ...good, title: `  ${maxTitle}  `, ask: `  ${maxAsk}  ` });
  assert.equal(accepted.ok, true);
  if (accepted.ok) {
    assert.equal(accepted.body.title.length, 120);
    assert.equal(accepted.body.ask.length, 4000);
    assert.equal(accepted.body.budgetPence, 1250);
  }

  assert.deepEqual(checkNewJob({ ...good, title: "t".repeat(121) }), {
    ok: false,
    errors: { title: "Keep the title under 120 characters." },
  });
  assert.deepEqual(checkNewJob({ ...good, ask: "a".repeat(4001) }), {
    ok: false,
    errors: { ask: "Say what the job should do." },
  });
  assert.deepEqual(checkNewJob({ ...good, title: "t".repeat(121), ask: "a".repeat(4001) }), {
    ok: false,
    errors: {
      title: "Keep the title under 120 characters.",
      ask: "Say what the job should do.",
    },
  });
});

test("a title or an ask made only of spaces is refused with a plain reason before anything is sent", () => {
  for (const blank of [" ", "   ", " \t\n ", "\u00a0"]) {
    assert.deepEqual(checkNewJob({ ...good, title: blank }), {
      ok: false,
      errors: { title: "Give it a short title." },
    });
    assert.deepEqual(checkNewJob({ ...good, ask: blank }), {
      ok: false,
      errors: { ask: "Say what the job should do." },
    });
    const state = newJobSurface(input({ form: { ...good, title: blank } }));
    assert.equal(state.kind, "empty", JSON.stringify(blank));
    if (state.kind === "empty") {
      assert.equal(state.title, NEW_JOB_EMPTY_TITLE);
      assert.equal(state.body, NEW_JOB_EMPTY_BODY);
    }
  }
});

test("wrong types and wrong shapes for the form are refused with a plain TypeError", () => {
  for (const bad of [null, undefined, [], "form", 42, true]) {
    assert.throws(() => checkNewJob(bad as unknown as NewJobForm), TypeError);
  }
  assert.throws(() => checkNewJob({ ...good, title: undefined } as unknown as NewJobForm), TypeError);
  assert.throws(() => checkNewJob({ ...good, ask: 5 } as unknown as NewJobForm), TypeError);
  assert.throws(() => checkNewJob({ ...good, pounds: 12 } as unknown as NewJobForm), TypeError);
  assert.throws(
    () => checkNewJob({ ...good, title: { toString: () => "x" } } as unknown as NewJobForm),
    TypeError,
  );
});

test("missing form fields are refused and an unknown lane falls back to research", () => {
  assert.throws(
    () => checkNewJob({ title: "Check", ask: "Do it", lane: "build" } as unknown as NewJobForm),
    TypeError,
  );
  assert.throws(
    () => checkNewJob({ ask: "Do it", lane: "build", pounds: "1" } as unknown as NewJobForm),
    TypeError,
  );
  assert.throws(
    () => checkNewJob({ title: "Check", lane: "build", pounds: "1" } as unknown as NewJobForm),
    TypeError,
  );
  const noLane = checkNewJob({ title: "Check", ask: "Do it", pounds: "1", notes: [note], notesPublic: true } as unknown as NewJobForm);
  assert.equal(noLane.ok, true);
  if (noLane.ok) assert.equal(noLane.body.lane, "research");
  assert.equal(checkNewJob({ ...good, lane: "build" }).ok, true);
});

test("quotes, emoji and non-English letters are kept in the title, ask and refusal reason", () => {
  const title = `  "Plan" — 'Q3' 🚀 東京  `;
  const ask = `  Résumé, naïve café — こんにちは 👍🏽  `;
  assert.deepEqual(checkNewJob({ ...good, title, ask }), {
    ok: true,
    body: {
      title: `"Plan" — 'Q3' 🚀 東京`,
      lane: "build",
      ask: "Résumé, naïve café — こんにちは 👍🏽",
      budgetPence: 1250,
    },
  });
  const reason = `  «Le serveur» n'a pas répondu — 回答なし 🙂  `;
  const state = newJobSurface(input({ failure: reason }));
  assert.equal(state.kind, "error");
  if (state.kind === "error") assert.equal(state.reason, reason.trim());
});

test("a budget of zero is allowed while negative amounts, words and notation are refused", () => {
  const zero = checkNewJob({ ...good, pounds: "0" });
  assert.equal(zero.ok, true);
  if (zero.ok) assert.equal(zero.body.budgetPence, 0);
  for (const pounds of ["-1", "-0.01", "-50", "ten", "fifty", "0 pounds", "five", "1e2", "£5"]) {
    assert.deepEqual(checkNewJob({ ...good, pounds }), {
      ok: false,
      errors: { pounds: POUNDS_ERROR },
    }, pounds);
    assert.equal(poundsError(pounds), POUNDS_ERROR, pounds);
  }
});

test("amounts with pence are parsed to whole pence and too many decimals are refused", () => {
  const accepted: [string, number][] = [
    [".5", 50],
    [".01", 1],
    ["0.1", 10],
    ["12.5", 1250],
    ["12.50", 1250],
    [" 7.05 ", 705],
    ["00.50", 50],
    ["50", 5000],
    ["50.00", 5000],
  ];
  for (const [pounds, pence] of accepted) {
    const result = checkNewJob({ ...good, pounds });
    assert.equal(result.ok, true, pounds);
    if (result.ok) assert.equal(result.body.budgetPence, pence, pounds);
    assert.equal(poundsError(pounds), undefined, pounds);
  }
  for (const pounds of ["1.234", "1.001", ".123", "50.001", "0.000"]) {
    assert.deepEqual(checkNewJob({ ...good, pounds }), {
      ok: false,
      errors: { pounds: POUNDS_ERROR },
    }, pounds);
  }
});

test("a budget just over fifty pounds and huge amounts are refused with the plain pounds reason", () => {
  for (const pounds of ["50.01", "50.1", "51", "100", "99999999999999999999"]) {
    assert.deepEqual(checkNewJob({ ...good, pounds }), {
      ok: false,
      errors: { pounds: POUNDS_ERROR },
    }, pounds);
    assert.equal(poundsError(pounds), POUNDS_ERROR, pounds);
  }
  assert.equal(POUNDS_ERROR, "Enter an amount from £0 to £50.");
});

test("every form error path is reported together as plain sentence-case words", () => {
  assert.deepEqual(checkNewJob({ title: " ", ask: "", lane: "build", pounds: "abc" }), {
    ok: false,
    errors: {
      title: "Give it a short title.",
      ask: "Say what the job should do.",
      pounds: POUNDS_ERROR,
    },
  });
  for (const words of [
    "Give it a short title.",
    "Keep the title under 120 characters.",
    "Say what the job should do.",
    POUNDS_ERROR,
  ]) {
    assert.match(words, /^[A-Z].*\.$/);
    assert.doesNotMatch(words, /!/);
  }
});

// Fault: prototype names such as toString and __proto__ passed through an unknown lane and an unknown announcement kind; they now fall back to research or an empty announcement.
test("names such as toString and __proto__ stay as plain text or fall back safely", () => {
  const names = ["toString", "__proto__", "constructor", "hasOwnProperty", "valueOf"];
  for (const name of names) {
    const lane = name as unknown as NewJobForm["lane"];
    const checked = checkNewJob({ ...good, lane, notes: [note], notesPublic: true });
    assert.equal(checked.ok, true, name);
    if (checked.ok) assert.equal(checked.body.lane, "research", name);
    const state = newJobSurface(input({ form: { ...good, lane, notes: [note], notesPublic: true } }));
    assert.equal(state.kind, "ready", name);
    if (state.kind === "ready") assert.equal(state.body.lane, "research", name);
    assert.equal(newJobAnnouncement({ kind: name } as unknown as NewJobSurfaceState), "", name);
  }
  const text = checkNewJob({ ...good, title: "__proto__", ask: "toString" });
  assert.equal(text.ok, true);
  if (text.ok) {
    assert.equal(text.body.title, "__proto__");
    assert.equal(text.body.ask, "toString");
  }
});

test("repeated calls give the same answer and never change the form or input", () => {
  const form: NewJobForm = {
    title: "  Build it  ",
    ask: "  Make the page.  ",
    lane: "build",
    pounds: " 7.05 ",
  };
  const formCopy = structuredClone(form);
  const first = checkNewJob(form);
  const second = checkNewJob(form);
  assert.deepEqual(first, second);
  assert.deepEqual(form, formCopy);
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.body.budgetPence, 705);

  const surfaceInput = input({ form });
  const surfaceCopy = structuredClone(surfaceInput);
  const firstState = newJobSurface(surfaceInput);
  const secondState = newJobSurface(surfaceInput);
  assert.deepEqual(firstState, secondState);
  assert.deepEqual(surfaceInput, surfaceCopy);
  assert.equal(newJobAnnouncement(firstState), newJobAnnouncement(secondState));
});

test("starting twice stays in the loading state until the request settles", () => {
  const whileStarting = input({ form: good, starting: true });
  const first = newJobSurface(whileStarting);
  const second = newJobSurface(whileStarting);
  assert.deepEqual(first, {
    kind: "loading",
    label: NEW_JOB_LOADING_LABEL,
    why: NEW_JOB_LOADING_WHY,
  });
  assert.deepEqual(second, first);
  assert.equal(newJobAnnouncement(first), NEW_JOB_LOADING_LABEL);
  assert.equal(newJobAnnouncement(second), NEW_JOB_LOADING_LABEL);

  const stillStarting = newJobSurface(input({ form: good, starting: true, failure: "Network is down." }));
  assert.equal(stillStarting.kind, "loading");
  const settled = newJobSurface(input({ form: good, starting: false, failure: null }));
  assert.equal(settled.kind, "ready");
});

test("a server refusal is the error state with its plain reason and no live announcement", () => {
  const reason = "The Record machine refused the job.";
  const refused = newJobSurface(input({ failure: reason }));
  assert.deepEqual(refused, {
    kind: "error",
    title: NEW_JOB_ERROR_TITLE,
    reason,
  });
  assert.equal(NEW_JOB_ERROR_TITLE, "Couldn't start the job");
  assert.equal(newJobAnnouncement(refused), "");
  assert.doesNotMatch(`${NEW_JOB_ERROR_TITLE}. ${reason}`, /!/);
});

test("an offline surface wins over every other state and announces that it is offline", () => {
  const forms: NewJobForm[] = [
    good,
    { title: "", ask: "", lane: "build", pounds: "" },
  ];
  for (const form of forms) {
    for (const extra of [
      { starting: false, failure: null },
      { starting: true, failure: null },
      { starting: false, failure: "Network is down." },
      { starting: true, failure: "Network is down." },
    ]) {
      const state = newJobSurface(input({ online: false, form, ...extra }));
      assert.deepEqual(state, {
        kind: "offline",
        title: NEW_JOB_OFFLINE_TITLE,
        body: NEW_JOB_OFFLINE_BODY,
        why: NEW_JOB_OFFLINE_WHY,
      });
      assert.equal(newJobAnnouncement(state), "You're offline.");
    }
  }
});

// Fault: a failure reason that was not text made the surface throw on trim; it now falls back to the plain reason or trims the text.
test("every surface error path gives a plain reason instead of throwing", () => {
  const reason = "The Record machine did not answer.";
  for (const failure of [reason, `  ${reason}  `]) {
    const state = newJobSurface(input({ failure }));
    assert.deepEqual(state, { kind: "error", title: NEW_JOB_ERROR_TITLE, reason });
  }
  const fallbacks: unknown[] = ["", "   ", 42, {}, [], false, true, { message: reason }];
  for (const failure of fallbacks) {
    const state = newJobSurface(input({ failure: failure as unknown as string | null }));
    assert.equal(state.kind, "error", String(failure));
    if (state.kind !== "error") throw new Error("expected error");
    assert.equal(state.title, NEW_JOB_ERROR_TITLE);
    assert.equal(state.reason, NEW_JOB_ERROR_REASON);
    assert.match(state.reason, /^[A-Z].*\.$/);
    assert.doesNotMatch(state.reason, /!/);
    assert.equal(newJobAnnouncement(state), "");
  }
  const none = newJobSurface(input({ failure: undefined as unknown as string | null }));
  assert.equal(none.kind, "ready");
});

// Fault: a malformed form or missing surface fields made newJobSurface throw; it now falls back to the guarded offline, empty or ready state.
test("malformed surface input falls back to a plain safe state without throwing", () => {
  for (const bad of [null, undefined, [], 42, "new job", true]) {
    const state = newJobSurface(bad as unknown as NewJobSurfaceInput);
    assert.equal(state.kind, "offline", String(bad));
    if (state.kind === "offline") {
      assert.equal(state.title, NEW_JOB_OFFLINE_TITLE);
      assert.equal(state.body, NEW_JOB_OFFLINE_BODY);
      assert.equal(state.why, NEW_JOB_OFFLINE_WHY);
    }
  }
  const missingOnline = newJobSurface({
    starting: false,
    failure: null,
    form: good,
  } as unknown as NewJobSurfaceInput);
  assert.equal(missingOnline.kind, "offline");
  const wrongOnline = newJobSurface(input({ online: "yes" as unknown as boolean }));
  assert.equal(wrongOnline.kind, "offline");

  const missingForm = newJobSurface({
    online: true,
    starting: false,
    failure: null,
  } as unknown as NewJobSurfaceInput);
  assert.equal(missingForm.kind, "empty");
  const wrongFormFields = newJobSurface(input({
    form: {
      title: 42,
      ask: ["do it"],
      lane: "toString",
      pounds: {},
    } as unknown as NewJobForm,
  }));
  assert.equal(wrongFormFields.kind, "empty");
  const badStarting = newJobSurface(input({ starting: "yes" as unknown as boolean }));
  assert.equal(badStarting.kind, "loading");
  if (badStarting.kind === "loading") assert.equal(badStarting.label, NEW_JOB_LOADING_LABEL);
});

// Fault: poundsError threw on a value that was not text; it now returns the plain refusal reason.
test("poundsError answers wrong types with the plain reason instead of throwing", () => {
  for (const bad of [null, undefined, 0, 12.5, {}, [], true]) {
    assert.equal(poundsError(bad as unknown as string), POUNDS_ERROR, String(bad));
  }
  assert.equal(poundsError(""), undefined);
  assert.equal(poundsError("12.5"), undefined);
});

// Fault: an unknown, missing or prototype-named state kind made the announcement undefined or throw; it now returns an empty plain string.
test("newJobAnnouncement gives an empty string for malformed or unknown state kinds", () => {
  const badStates: unknown[] = [
    null,
    undefined,
    [],
    42,
    "offline",
    {},
    { kind: "unknown" },
    { kind: "toString" },
    { kind: "__proto__" },
    { kind: "constructor" },
  ];
  for (const bad of badStates) {
    assert.equal(newJobAnnouncement(bad as unknown as NewJobSurfaceState), "", String(bad));
  }
  assert.equal(
    newJobAnnouncement({ kind: "loading" } as unknown as NewJobSurfaceState),
    NEW_JOB_LOADING_LABEL,
  );
  assert.equal(
    newJobAnnouncement({ kind: "loading", label: "", why: "" } as unknown as NewJobSurfaceState),
    NEW_JOB_LOADING_LABEL,
  );
  assert.equal(
    newJobAnnouncement({ kind: "offline" } as unknown as NewJobSurfaceState),
    "You're offline.",
  );
  for (const kind of ["error", "empty", "ready"] as const) {
    assert.equal(newJobAnnouncement({ kind } as unknown as NewJobSurfaceState), "");
  }
});

test("a valid form becomes the ready body with its lane and trimmed text", () => {
  const ready = newJobSurface(input());
  assert.deepEqual(ready, {
    kind: "ready",
    body: {
      title: "Check the plan",
      lane: "build",
      ask: "Summarise the open questions.",
      budgetPence: 1250,
    },
  });
  assert.equal(newJobAnnouncement(ready), "");
  const build = newJobSurface(input({ form: { ...good, lane: "build", pounds: "50" } }));
  assert.equal(build.kind, "ready");
  if (build.kind === "ready") {
    assert.equal(build.body.lane, "build");
    assert.equal(build.body.budgetPence, 5000);
  }
});
