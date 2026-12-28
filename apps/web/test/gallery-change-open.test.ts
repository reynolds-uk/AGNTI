import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/change-open-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { getFactoryChange } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import { changeFiles, changeNote, changeSummary } from "../src/change-review-model.ts";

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

test("the change open gallery lists its seven named states with plain notes and one lead", () => {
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
    assert.deepEqual(
      Object.keys(state.replies),
      [`GET /api/factory/changes/${state.task}`],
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
      continue;
    }
    if ("fail" in reply) {
      exactKeys(reply, ["fail"], state.state);
      assert.equal(reply.fail, true, state.state);
      continue;
    }
    assert.equal(Number.isInteger(reply.status), true, state.state);
    if (reply.status >= 400) {
      exactKeys(reply.body, ["error"], state.state);
      const reason = (reply.body as { error: unknown }).error;
      assert.equal(typeof reason, "string", state.state);
      assert.ok(typeof reason === "string" && reason.trim().length > 0, state.state);
      assert.doesNotMatch(String(reason), /!/, state.state);
      continue;
    }
    assert.equal(reply.status, 200, state.state);
    exactKeys(reply.body, ["task", "tooLarge", "diff"], state.state);
    const body = reply.body as Record<string, unknown>;
    assert.equal(body.task, state.task, state.state);
    assert.equal(typeof body.tooLarge, "boolean", state.state);
    exactKeys(body.diff, ["files", "added", "removed", "cut"], state.state);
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
  assert.equal(changeFiles(result.diff)[0]?.note, "Too long to show whole.");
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
  assert.doesNotMatch(entries, /ChangeReview|makeDiff|makeFile/);
});
