import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/change-open-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getFactoryChange, putFactoryMark } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import { REVIEW_MARKS, changeFiles, changeNote, changeSummary } from "../src/change-review-model.ts";
import { finishReviewMark, initialReviewMarks, startReviewMark } from "../src/change-open-model.ts";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const STATE_NAMES = [
  "Loading",
  "A small change",
  "Many files",
  "Too large to show whole",
  "No such change",
  "Reviewing changes is not set up",
  "The server could not be reached",
  "Marked looks right with a note",
  "A mark being kept",
  "A mark kept",
  "A mark refused",
  "Keeping marks not set up",
];

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing change open gallery state: ${name}`);
  return found;
}

function standIn(state: GalleryState): FetchLike {
  return (url, init) => fetchFromGallery(state.replies, url, init);
}

async function outcome(promise: Promise<unknown>): Promise<string> {
  return Promise.race([
    promise.then(() => "settled", () => "rejected"),
    Promise.resolve("pending"),
  ]);
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

test("the change open gallery lists its twelve named states with plain notes and one lead", () => {
  assert.equal(states.every((state) => state.surface === "Opening a change"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A small change");

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.doesNotMatch(state.note ?? "", /\n/, state.state);
    assert.ok(state.task.trim().length > 0, state.state);
    const expectedReplies = [`GET /api/factory/changes/${state.task}`];
    if (state.choose !== undefined) {
      expectedReplies.push(`PUT /api/factory/changes/${state.task}/mark`);
    }
    assert.deepEqual(
      Object.keys(state.replies).sort(),
      expectedReplies.sort(),
      state.state,
    );
  }

  const pictures = states.map((state) => JSON.stringify({
    task: state.task,
    replies: state.replies,
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("every change open reply is the one the sheet's reader expects", () => {
  for (const state of states) {
    const reply = state.replies[`GET /api/factory/changes/${state.task}`];
    assert.ok(reply, state.state);
    if ("wait" in reply) {
      exactKeys(reply, ["wait"], state.state);
      assert.equal(reply.wait, true, state.state);
    } else if ("fail" in reply) {
      exactKeys(reply, ["fail"], state.state);
      assert.equal(reply.fail, true, state.state);
    } else {
      assert.equal(Number.isInteger(reply.status), true, state.state);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], state.state);
        const reason = (reply.body as { error: unknown }).error;
        assert.equal(typeof reason, "string", state.state);
        assert.ok(typeof reason === "string" && reason.trim().length > 0, state.state);
        assert.doesNotMatch(String(reason), /!/, state.state);
      } else {
        assert.equal(reply.status, 200, state.state);
        const body = reply.body as Record<string, unknown>;
        const expectedKeys = ["task", "tooLarge", "diff"];
        if ("mark" in body) expectedKeys.push("mark", "note", "markedAt");
        exactKeys(reply.body, expectedKeys, state.state);
        assert.equal(body.task, state.task, state.state);
        assert.equal(typeof body.tooLarge, "boolean", state.state);
        exactKeys(body.diff, ["files", "added", "removed", "cut"], state.state);
        if ("mark" in body) {
          assert.equal(
            body.mark === null || REVIEW_MARKS.some((option) => option.id === body.mark),
            true,
            state.state,
          );
          assert.equal(typeof body.note, "string", state.state);
          assert.equal(
            body.markedAt === null
              || (typeof body.markedAt === "string" && Number.isFinite(Date.parse(body.markedAt))),
            true,
            state.state,
          );
        }
      }
    }

    const markReply = state.replies[`PUT /api/factory/changes/${state.task}/mark`];
    if (state.choose === undefined) {
      assert.equal(markReply, undefined, state.state);
      continue;
    }
    assert.equal(REVIEW_MARKS.some((option) => option.id === state.choose), true, state.state);
    assert.ok(markReply, state.state);
    if ("wait" in markReply) {
      exactKeys(markReply, ["wait"], state.state);
      assert.equal(markReply.wait, true, state.state);
    } else if ("fail" in markReply) {
      exactKeys(markReply, ["fail"], state.state);
      assert.equal(markReply.fail, true, state.state);
    } else if (markReply.status >= 400) {
      exactKeys(markReply.body, ["error"], state.state);
      const reason = (markReply.body as { error: unknown }).error;
      assert.equal(typeof reason, "string", state.state);
      assert.ok(typeof reason === "string" && reason.trim().length > 0, state.state);
      assert.doesNotMatch(String(reason), /!/, state.state);
    } else {
      assert.equal(markReply.status, 200, state.state);
      exactKeys(markReply.body, ["task", "mark", "note", "markedAt"], state.state);
      const kept = markReply.body as Record<string, unknown>;
      assert.equal(kept.task, state.task, state.state);
      assert.equal(
        kept.mark === null || REVIEW_MARKS.some((option) => option.id === kept.mark),
        true,
        state.state,
      );
      assert.equal(typeof kept.note, "string", state.state);
      assert.equal(
        kept.markedAt === null
          || (typeof kept.markedAt === "string" && Number.isFinite(Date.parse(kept.markedAt))),
        true,
        state.state,
      );
    }
  }
});

test("the loading reply leaves the sheet loading because the reply has not come", async () => {
  const state = stateNamed("Loading");
  const reply = state.replies[`GET /api/factory/changes/${state.task}`];
  assert.equal("wait" in reply, true);
  const result = await outcome(getFactoryChange(state.task, standIn(state)));
  assert.equal(result, "pending");
});

test("the small change reply reaches the review screen with one open file", async () => {
  const state = stateNamed("A small change");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected an opened change");
  assert.equal(result.task, "quote-total");
  assert.equal(result.tooLarge, false);
  const files = changeFiles(result.diff);
  assert.equal(files.length, 1);
  assert.equal(files[0]?.open, true);
  assert.equal(files[0]?.hunks.length, 2);
  assert.equal(changeSummary(result.diff), "1 file changed: 4 lines added, 2 removed.");
  assert.equal(changeNote(result.diff), null);
});

test("the many files reply reaches the review screen with eight folded files", async () => {
  const state = stateNamed("Many files");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected an opened change");
  assert.equal(result.tooLarge, false);
  const files = changeFiles(result.diff);
  assert.equal(result.diff.files.length, 8);
  assert.equal(files.length, 8);
  assert.equal(files.every((file) => !file.open), true);
  assert.match(changeSummary(result.diff), /^8 files changed:/);
  assert.equal(changeNote(result.diff), null);
});

test("the too large reply carries a cut diff with the whole-change and file notes", async () => {
  const state = stateNamed("Too large to show whole");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected an opened change");
  assert.equal(result.tooLarge, true);
  assert.equal(result.diff.cut, true);
  assert.ok(changeNote(result.diff));
  assert.equal(changeFiles(result.diff)[0]?.note, "Too long to show whole. This is the first part.");
});

test("the missing, not set up and unreachable replies reach their named states", async () => {
  const missing = stateNamed("No such change");
  assert.deepEqual(
    await getFactoryChange(missing.task, standIn(missing)),
    { kind: "not-found" },
  );

  const unset = stateNamed("Reviewing changes is not set up");
  assert.deepEqual(
    await getFactoryChange(unset.task, standIn(unset)),
    { kind: "not-set-up" },
  );

  const unreachable = stateNamed("The server could not be reached");
  assert.deepEqual(
    await getFactoryChange(unreachable.task, standIn(unreachable)),
    { kind: "failed", reason: "The server could not be reached." },
  );
});

test("the marked change arrives with Looks right and its note", async () => {
  const state = stateNamed("Marked looks right with a note");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected a marked change");
  assert.equal(result.mark, "looks-right");
  assert.equal(result.note, "The rounding matches the quote.");
  assert.equal(result.markedAt, "2026-12-20T10:00:00.000Z");
  const marks = initialReviewMarks(result);
  assert.equal(marks.mark, "looks-right");
  assert.equal(marks.note, "The rounding matches the quote.");
  assert.equal(marks.saving, false);
  assert.equal(marks.unset, false);
});

test("a mark being kept stays saving while the reply has not come", async () => {
  const state = stateNamed("A mark being kept");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected an opened change");
  const sending = startReviewMark(initialReviewMarks(result), state.choose ?? "looks-right", "");
  assert.equal(sending.saving, true);
  assert.equal(sending.mark, "looks-right");
  const pending = putFactoryMark(state.task, sending.mark, sending.note, standIn(state));
  assert.equal(await outcome(pending), "pending");
});

test("a kept reply gives back the mark and note the server kept", async () => {
  const state = stateNamed("A mark kept");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected an opened change");
  const live = initialReviewMarks(result);
  assert.equal(live.note, "The rounding matches the quote.");
  const sending = startReviewMark(live, state.choose ?? "looks-right", live.note);
  assert.equal(sending.saving, true);
  const reply = await putFactoryMark(state.task, sending.mark, sending.note, standIn(state));
  assert.equal(reply.kind, "kept");
  if (reply.kind !== "kept") throw new Error("expected a kept mark");
  assert.equal(reply.mark, "looks-right");
  assert.equal(reply.note, "The rounding matches the quote.");
  const done = finishReviewMark(sending, reply);
  assert.equal(done.saving, false);
  assert.equal(done.problem, null);
  assert.equal(done.mark, "looks-right");
  assert.equal(done.note, "The rounding matches the quote.");
});

test("a refused mark shows the server's words and goes back to what was kept", async () => {
  const state = stateNamed("A mark refused");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected an opened change");
  const sending = startReviewMark(initialReviewMarks(result), state.choose ?? "looks-right", "");
  const reply = await putFactoryMark(state.task, sending.mark, sending.note, standIn(state));
  assert.equal(reply.kind, "failed");
  if (reply.kind !== "failed") throw new Error("expected a refused mark");
  assert.equal(reply.reason, "The mark could not be kept.");
  const failed = finishReviewMark(sending, reply);
  assert.equal(failed.saving, false);
  assert.equal(failed.problem, reply.reason);
  assert.equal(failed.mark, null);
  assert.equal(failed.unset, false);
});

test("the change is still read when keeping marks is not set up, and the sheet says so", async () => {
  const state = stateNamed("Keeping marks not set up");
  const result = await getFactoryChange(state.task, standIn(state));
  assert.equal(result.kind, "ok");
  if (result.kind !== "ok") throw new Error("expected a readable change");
  assert.equal(changeFiles(result.diff).length, 1);
  const sending = startReviewMark(initialReviewMarks(result), state.choose ?? "looks-right", "");
  const reply = await putFactoryMark(state.task, sending.mark, sending.note, standIn(state));
  assert.equal(reply.kind, "not-set-up");
  const unset = finishReviewMark(sending, reply);
  assert.equal(unset.saving, false);
  assert.equal(unset.problem, null);
  assert.equal(unset.unset, true);
  assert.equal(unset.mark, null);
  assert.equal(startReviewMark(unset, "looks-right", ""), unset);
});

test("the entries draw the real change open sheet from the data", () => {
  const entries = readFileSync(
    fileURLToPath(new URL("../src/gallery/change-open-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(entries, /from "\.\.\/change-open\.tsx"/);
  assert.match(entries, /from "\.\/change-open-data\.ts"/);
  assert.match(entries, /export const entries = states\.map/);
  assert.match(entries, /<ChangeOpenSheet\b/);
  assert.match(entries, /open\b/);
  assert.match(entries, /task=\{state\.task\}/);
  assert.match(entries, /onClose=\{/);
  assert.match(entries, /function AutoMark\b/);
  assert.match(entries, /role="radio"/);
  assert.match(entries, /state\.choose/);
  assert.doesNotMatch(entries, /ChangeReview|makeDiff|makeFile/);
});
