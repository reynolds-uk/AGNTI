import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { againStates, forms, presses, starts, states } from "../src/gallery/new-job-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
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
  QUESTION_BLANK,
  checkNewJob,
  newJobSurface,
} from "../src/new-job-model.ts";
import type { NewJobForm, NewJobSurfaceState } from "../src/new-job-model.ts";
import { NOTES_MISSING } from "../src/job-notes-model.ts";
import { startJob } from "../src/work-api.ts";
import type { FetchLike, StartJobBody } from "../src/work-api.ts";
import { JOB_STARTERS, starterForm } from "../src/job-starters.ts";

type GalleryState = (typeof states)[number];
type Replies = GalleryState["replies"];
type Reply = Replies[string];

const REQUIRED_STATES = [
  "Choosing a starter",
  "Starter chosen",
  "Empty",
  "Filled in and ready",
  "Notes chosen, not said public",
  "Refused, not said public",
  "Refused, no notes",
  "Notes changed, switch off again",
  "Ten notes chosen",
  "Question over the limit",
  "Refused, a note was replaced",
  "Started again",
  "Build job with a spend cap",
  "Long titles",
  "Title over the limit",
  "One item",
  "Title of only spaces",
  "Missing what to do",
  "Budget over the limit",
  "Sending",
  "Refused by the server",
  "Offline",
];

const EXPECTED_KINDS: Record<string, NewJobSurfaceState["kind"]> = {
  "Choosing a starter": "empty",
  // Research can't start without notes, and the starter's question still has its blank.
  "Starter chosen": "empty",
  "Notes chosen, not said public": "empty",
  "Refused, not said public": "empty",
  "Refused, no notes": "empty",
  "Notes changed, switch off again": "empty",
  "Ten notes chosen": "empty",
  "Question over the limit": "empty",
  "Refused, a note was replaced": "error",
  "Started again": "empty",
  "Build job with a spend cap": "ready",
  Empty: "empty",
  "Filled in and ready": "ready",
  "Long titles": "ready",
  "Title over the limit": "empty",
  "One item": "ready",
  "Title of only spaces": "empty",
  "Missing what to do": "empty",
  "Budget over the limit": "empty",
  Sending: "loading",
  "Refused by the server": "error",
  Offline: "offline",
};

const JOB_FIELDS = [
  "id",
  "title",
  "lane",
  "status",
  "projectId",
  "model",
  "ask",
  "budgetPence",
  "spentPence",
  "lastStep",
  "verdict",
  "createdAt",
  "startedAt",
  "endedAt",
];

function stateNamed(name: string): GalleryState {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing new-job gallery state: ${name}`);
  return found;
}

function formFor(state: GalleryState): NewJobForm {
  const form = forms[state.state];
  if (!form) throw new Error(`missing new-job gallery form: ${state.state}`);
  return form;
}

/** The form after the gallery's own presses: the only way it can say the notes are public. */
function pressedForm(state: GalleryState): NewJobForm {
  const list = presses[state.state] ?? [];
  return { ...formFor(state), notesPublic: list.length > 0 && list[list.length - 1] === "say-public" };
}

function standIn(replies: Replies): FetchLike {
  return (url, init) => fetchFromGallery(replies, url, init);
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

function requestBody(form: NewJobForm): StartJobBody {
  const checked = checkNewJob({ ...form, notesPublic: true });
  if (checked.ok) return checked.body;
  return {
    title: form.title.trim() || "A draft title",
    lane: form.lane,
    ask: form.ask.trim() || "A draft ask.",
    budgetPence: 0,
  };
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

async function surfaceFor(state: GalleryState): Promise<NewJobSurfaceState> {
  const form = pressedForm(state);
  const failure = starts[state.state]?.failure;
  if (failure) return newJobSurface({ online: true, starting: false, failure, form });
  const reply = state.replies["POST /api/jobs"];
  if (!reply) throw new Error(`missing reply: ${state.state}`);
  if (Object.values(state.replies).some((item) => "fail" in item)) {
    return newJobSurface({ online: false, starting: false, failure: null, form });
  }
  if ("wait" in reply) {
    return newJobSurface({ online: true, starting: true, failure: null, form });
  }
  const checked = checkNewJob(form);
  if (!checked.ok) {
    return newJobSurface({ online: true, starting: false, failure: null, form });
  }
  try {
    await startJob(checked.body, standIn(state.replies));
    return newJobSurface({ online: true, starting: false, failure: null, form });
  } catch (error) {
    const reason = error instanceof Error && error.message ? error.message : null;
    return newJobSurface({ online: true, starting: false, failure: reason, form });
  }
}

test("the new-job gallery lists the named states with plain notes and reply keys", () => {
  assert.ok(states.length >= REQUIRED_STATES.length);
  assert.equal(states.every((state) => state.surface === "New job sheet"), true);
  const names = states.map((state) => state.state);
  for (const required of REQUIRED_STATES) {
    assert.ok(names.includes(required), required);
  }
  for (const state of states) {
    assert.ok(typeof state.note === "string" && state.note.length > 0, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.deepEqual(
      // The whole notes behind the rows, by number, come with the search that finds them.
      Object.keys(state.replies).filter((key) => !key.startsWith("GET /api/records/")),
      formFor(state).lane === "research" && (formFor(state).notes?.length ?? 0) > 0
        || ["Starter chosen", "Refused, no notes"].includes(state.state)
        ? ["POST /api/jobs", "GET /api/search"]
        : ["POST /api/jobs"],
      state.state,
    );
    const form = formFor(state);
    assert.equal(typeof form.title, "string", state.state);
    assert.equal(typeof form.ask, "string", state.state);
    assert.equal(typeof form.pounds, "string", state.state);
    assert.ok(form.lane === "research" || form.lane === "build", state.state);
  }
});

test("every reply has only the fields the start-job reader knows and the fields it needs", () => {
  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if (key === "GET /api/search" || key.startsWith("GET /api/records/")) {
        assert.equal("status" in reply && reply.status, 200, label);
        continue;
      }
      if ("wait" in reply || "fail" in reply) continue;
      assert.equal(typeof reply.status, "number", label);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], label);
        const reason = (reply.body as { error: unknown }).error;
        assert.equal(typeof reason, "string", label);
        assert.ok(typeof reason === "string" && reason.length > 0, label);
        assert.doesNotMatch(String(reason), /!/, label);
        continue;
      }
      assert.equal(reply.status, 201, label);
      exactKeys(reply.body, ["job", "approvalId"], label);
      const body = reply.body as { job: unknown; approvalId: unknown };
      assert.ok(
        body.approvalId === null || typeof body.approvalId === "string",
        label,
      );
      exactKeys(body.job, JOB_FIELDS, label);
      const job = body.job as Record<string, unknown>;
      assert.equal(typeof job.id, "string", label);
      assert.equal(typeof job.title, "string", label);
      assert.equal(typeof job.lane, "string", label);
      assert.equal(typeof job.status, "string", label);
      assert.equal(typeof job.ask, "string", label);
      assert.equal(typeof job.budgetPence, "number", label);
      assert.equal(typeof job.createdAt, "string", label);
    }
  }
});

test("the start-job reader reads every reply with a stand-in fetch built from the replies", async () => {
  for (const state of states) {
    const reply = state.replies["POST /api/jobs"];
    if (!reply) throw new Error(`missing reply: ${state.state}`);
    const body = requestBody(formFor(state));
    const fetchFn = standIn(state.replies);
    if ("wait" in reply) {
      assert.equal(await outcome(startJob(body, fetchFn)), "pending", state.state);
      continue;
    }
    if ("fail" in reply) {
      await assert.rejects(startJob(body, fetchFn), (error: unknown) => {
        assert.equal(error instanceof TypeError, true, state.state);
        return true;
      });
      continue;
    }
    if (reply.status >= 400) {
      const reason = (reply.body as { error: string }).error;
      await assert.rejects(startJob(body, fetchFn), (error: unknown) => {
        assert.equal(error instanceof Error, true, state.state);
        assert.equal((error as Error).message, reason, state.state);
        return true;
      });
      continue;
    }
    const loaded = await startJob(body, fetchFn);
    assert.deepEqual(loaded, reply.body, state.state);
  }
});

test("each state's replies, online flag and made-up form reach the state it is named for", async () => {
  for (const state of states) {
    assert.ok(Object.hasOwn(EXPECTED_KINDS, state.state), state.state);
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }
});

test("the refused forms give their plain reasons and the ready, sending, error and offline words", async () => {
  const empty = await surfaceFor(stateNamed("Empty"));
  assert.equal(empty.kind, "empty");
  if (empty.kind !== "empty") throw new Error("expected empty");
  assert.equal(empty.title, NEW_JOB_EMPTY_TITLE);
  assert.equal(empty.body, NEW_JOB_EMPTY_BODY);

  const spacesForm = formFor(stateNamed("Title of only spaces"));
  assert.equal(spacesForm.title.trim(), "");
  const spaces = checkNewJob(spacesForm);
  assert.equal(spaces.ok, false);
  if (!spaces.ok) assert.equal(spaces.errors.title, "Give it a short title.");
  const spacesReply = stateNamed("Title of only spaces").replies["POST /api/jobs"];
  assert.ok("status" in spacesReply && spacesReply.status >= 400);
  if (!("status" in spacesReply)) throw new Error("expected a reply");
  assert.deepEqual(spacesReply.body, { error: "Give it a short title." });

  const overTitleForm = formFor(stateNamed("Title over the limit"));
  assert.ok(overTitleForm.title.length > 120);
  const overTitle = checkNewJob(overTitleForm);
  assert.equal(overTitle.ok, false);
  if (!overTitle.ok) assert.equal(overTitle.errors.title, "Keep the title under 120 characters.");
  const overTitleReply = stateNamed("Title over the limit").replies["POST /api/jobs"];
  assert.ok("status" in overTitleReply && overTitleReply.status >= 400);
  if (!("status" in overTitleReply)) throw new Error("expected a reply");
  assert.deepEqual(overTitleReply.body, { error: "Keep the title under 120 characters." });

  const missingAskForm = formFor(stateNamed("Missing what to do"));
  assert.equal(missingAskForm.title.trim().length > 0, true);
  assert.equal(missingAskForm.ask.trim(), "");
  const missingAsk = checkNewJob(missingAskForm);
  assert.equal(missingAsk.ok, false);
  if (!missingAsk.ok) assert.equal(missingAsk.errors.ask, "Say what the job should do.");
  const missingAskReply = stateNamed("Missing what to do").replies["POST /api/jobs"];
  assert.ok("status" in missingAskReply && missingAskReply.status >= 400);
  if (!("status" in missingAskReply)) throw new Error("expected a reply");
  assert.deepEqual(missingAskReply.body, { error: "Say what the job should do." });

  const overForm = formFor(stateNamed("Budget over the limit"));
  const over = checkNewJob(overForm);
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.errors.pounds, POUNDS_ERROR);
  assert.equal(POUNDS_ERROR, "Enter an amount from £0 to £50.");
  const overReply = stateNamed("Budget over the limit").replies["POST /api/jobs"];
  assert.ok("status" in overReply && overReply.status >= 400);
  if (!("status" in overReply)) throw new Error("expected a reply");
  assert.deepEqual(overReply.body, { error: POUNDS_ERROR });

  const readyForm = pressedForm(stateNamed("Filled in and ready"));
  const readyCheck = checkNewJob(readyForm);
  assert.equal(readyCheck.ok, true);
  const ready = await surfaceFor(stateNamed("Filled in and ready"));
  assert.equal(ready.kind, "ready");
  if (readyCheck.ok && ready.kind === "ready") assert.deepEqual(ready.body, readyCheck.body);

  const sending = await surfaceFor(stateNamed("Sending"));
  assert.equal(sending.kind, "loading");
  if (sending.kind !== "loading") throw new Error("expected loading");
  assert.equal(sending.label, NEW_JOB_LOADING_LABEL);
  assert.equal(sending.why, NEW_JOB_LOADING_WHY);

  const refusedReply = stateNamed("Refused by the server").replies["POST /api/jobs"];
  assert.ok("status" in refusedReply && refusedReply.status >= 400);
  if (!("status" in refusedReply)) throw new Error("expected a reply");
  const refusedReason = (refusedReply.body as { error: string }).error;
  const refused = await surfaceFor(stateNamed("Refused by the server"));
  assert.equal(refused.kind, "error");
  if (refused.kind !== "error") throw new Error("expected error");
  assert.equal(refused.title, NEW_JOB_ERROR_TITLE);
  assert.equal(refused.reason, refusedReason);
  assert.notEqual(refused.reason, NEW_JOB_ERROR_REASON);

  const offline = await surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.title, NEW_JOB_OFFLINE_TITLE);
  assert.equal(offline.body, NEW_JOB_OFFLINE_BODY);
  assert.equal(offline.why, NEW_JOB_OFFLINE_WHY);
});

test("every gallery state starts on the step its name needs with its own values and condition", () => {
  const seen = new Set<string>();
  for (const state of states) {
    const start = starts[state.state];
    assert.ok(start, state.state);
    assert.equal(
      start.step,
      state.state === "Choosing a starter" ? "choose" : "edit",
      state.state,
    );
    assert.deepEqual(start.form, formFor(state), state.state);
    const picture = JSON.stringify(start);
    assert.equal(seen.has(picture), false, `two states pass the same start: ${state.state}`);
    seen.add(picture);
  }

  for (const name of [
    "Title over the limit",
    "Title of only spaces",
    "Missing what to do",
    "Budget over the limit",
  ]) {
    const checked = checkNewJob(formFor(stateNamed(name)));
    assert.equal(checked.ok, false, name);
    if (!checked.ok) assert.deepEqual(starts[name]?.errors, checked.errors, name);
  }
  for (const name of ["Refused, not said public", "Refused, no notes"]) {
    const checked = checkNewJob(formFor(stateNamed(name)));
    assert.equal(checked.ok, false, name);
    if (!checked.ok) assert.deepEqual(starts[name]?.errors, checked.errors, name);
  }
  for (const name of ["Filled in and ready", "Long titles", "One item"]) {
    assert.equal(starts[name]?.errors, undefined, name);
  }
  assert.equal(starts.Sending?.waiting, true);
  const refusedReply = stateNamed("Refused by the server").replies["POST /api/jobs"];
  assert.ok("status" in refusedReply && refusedReply.status >= 400);
  if (!("status" in refusedReply)) throw new Error("expected a reply");
  assert.equal(
    starts["Refused by the server"]?.failure,
    (refusedReply.body as { error: string }).error,
  );
  assert.equal(starts.Offline?.step, "edit");
});

test("the gallery opens on the starters and has a chosen starter that fills the form", () => {
  const choosing = stateNamed("Choosing a starter");
  assert.equal(checkNewJob(formFor(choosing)).ok, false);
  assert.ok(JOB_STARTERS.length > 0);

  const chosen = stateNamed("Starter chosen");
  assert.deepEqual(formFor(chosen), starterForm(JOB_STARTERS[0]));
  const checked = checkNewJob(formFor(chosen));
  assert.equal(checked.ok, false);
  if (!checked.ok) assert.deepEqual(checked.errors, { ask: QUESTION_BLANK, notes: NOTES_MISSING });
});

test("the gallery has a long-titles state and a single-item state", () => {
  const long = stateNamed("Long titles");
  const longForm = formFor(long);
  assert.ok(longForm.title.length > 60);
  assert.ok(longForm.ask.length > 60);
  assert.equal(checkNewJob(longForm).ok, true);
  const longReply = long.replies["POST /api/jobs"];
  assert.ok("status" in longReply && longReply.status === 201);
  if (!("status" in longReply)) throw new Error("expected a reply");
  const longJob = (longReply.body as { job: { title: string; ask: string } }).job;
  assert.equal(longJob.title, longForm.title);
  assert.equal(longJob.ask, longForm.ask);

  const one = stateNamed("One item");
  const oneForm = formFor(one);
  assert.equal(oneForm.lane, "research");
  assert.equal(oneForm.pounds, "0");
  assert.equal(oneForm.notes?.length, 1);
  assert.equal(checkNewJob(pressedForm(one)).ok, true);
  const oneReply = one.replies["POST /api/jobs"];
  assert.ok("status" in oneReply && oneReply.status === 201);
  if (!("status" in oneReply)) throw new Error("expected a reply");
  const body = oneReply.body as { job: { title: string; status: string }; approvalId: string | null };
  assert.equal(body.job.status, "queued");
  assert.equal(body.approvalId, null);
});

test("no gallery state opens with the switch on: a picture of it on is made by pressing it", () => {
  for (const state of states) {
    assert.equal("notesPublic" in formFor(state), false, state.state);
    assert.equal("notesPublic" in (starts[state.state]?.form ?? {}), false, state.state);
    const notes = formFor(state).notes ?? [];
    if (notes.length > 0) assert.equal(checkNewJob(formFor(state)).ok, false, `${state.state} must wait for the press`);
  }
  assert.deepEqual(presses["Filled in and ready"], ["say-public"]);
  for (const name of Object.keys(presses)) assert.ok(states.some((state) => state.state === name), name);
  for (const name of againStates) assert.ok(states.some((state) => state.state === name), name);
  const entries = readFileSync(new URL("../src/gallery/new-job-entries.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(entries, /notesPublic|saidPublic/);
});

test("the build reply carries a made-up job dated near the 20th of December 2026 and believable words", () => {
  const state = stateNamed("Build job with a spend cap");
  const reply = state.replies["POST /api/jobs"];
  assert.ok("status" in reply && reply.status === 201);
  if (!("status" in reply)) throw new Error("expected a reply");
  const body = reply.body as {
    job: {
      id: string;
      title: string;
      lane: string;
      status: string;
      ask: string;
      budgetPence: number;
      spentPence: number;
      lastStep: string | null;
      verdict: string | null;
      createdAt: string;
      startedAt: string | null;
      endedAt: string | null;
    };
    approvalId: string | null;
  };
  assert.equal(body.approvalId, `${body.job.id}-spend`);
  assert.equal(body.job.status, "needs-you");
  assert.equal(body.job.lane, "build");
  assert.equal(body.job.budgetPence, 1800);
  assert.equal(body.job.spentPence, 0);
  assert.equal(body.job.lastStep, "Waiting for your yes to spend");
  assert.equal(body.job.verdict, null);
  assert.equal(body.job.startedAt, null);
  assert.equal(body.job.endedAt, null);
  assert.match(body.job.createdAt, /^2026-12-20T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(Math.abs(Date.parse(body.job.createdAt) - Date.parse("2026-12-20T12:00:00.000Z")) < 7 * 24 * 60 * 60 * 1000);
  assert.ok(body.job.title.length > 0);
  assert.ok(body.job.ask.length > 0);
  assert.doesNotMatch(`${body.job.title} ${body.job.ask}`, /!/);
  assert.match(body.job.title, /oak flooring/i);

  for (const form of Object.values(forms)) {
    assert.doesNotMatch(`${form.title} ${form.ask}`, /!/);
  }
});

test("every made-up date is an ISO string near the 20th of December 2026", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  for (const state of states) {
    const reply = state.replies["POST /api/jobs"];
    if (!reply || "wait" in reply || "fail" in reply || reply.status >= 400) continue;
    const job = (reply.body as { job: Record<string, unknown> }).job;
    for (const field of ["createdAt", "startedAt", "endedAt"]) {
      const stamp = job[field];
      if (stamp === null) continue;
      assert.equal(typeof stamp, "string", `${state.state}: ${field}`);
      assert.match(String(stamp), iso, `${state.state}: ${field}`);
      const time = Date.parse(String(stamp));
      assert.equal(Number.isFinite(time), true, `${state.state}: ${field}`);
      assert.ok(time >= from && time <= to, `${state.state}: ${field} is not near the 20th of December 2026`);
    }
  }
});

// Many items, nothing found, signed out, something waiting for a yes and a very large number cannot happen on the New job sheet: it fills in one job at a time with a fixed short starter list and no job list, search or approvals, signing out leaves for the Sign in screen, and the budget stops at £50.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Filled in and ready");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "error", "offline", "ready"]) {
    assert.ok(kinds.has(kind as NewJobSurfaceState["kind"]), kind);
  }
  for (const special of [
    "Choosing a starter",
    "Starter chosen",
    "Long titles",
    "Title over the limit",
    "One item",
    "Title of only spaces",
    "Missing what to do",
    "Budget over the limit",
    "Refused by the server",
  ]) {
    assert.ok(names.includes(special), special);
  }

  for (const state of states) {
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
    form: formFor(state),
  }));
  assert.equal(new Set(pictures).size, states.length);
});
