import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/frame-data.ts";
import { frameCounts, frameModel } from "../src/frame-model.ts";
import type { FrameInput } from "../src/frame-model.ts";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const TODAY_FIELDS = ["approvals", "needsYou", "failed", "running", "stuck", "commitments"];
const APPROVAL_FIELDS = ["id", "jobTitle", "amountPence", "expiresAt"];
const COMMITMENT_FIELDS = ["id", "text", "due"];

const EXPECTED_COUNTS: Record<string, { today?: number; work?: number }> = {
  "Nothing waiting": {},
  "One due today": { today: 1 },
  "Three need you": { work: 3 },
  "Nine plus": { work: 12 },
  Error: {},
  Offline: {},
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing frame gallery state: ${name}`);
  return found;
}

function successfulBody(reply: Reply): Record<string, unknown> | null {
  if ("wait" in reply || "fail" in reply || reply.status >= 400) return null;
  return reply.body as Record<string, unknown>;
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(Object.keys(value as Record<string, unknown>).sort(), [...expected].sort(), label);
}

function countsFor(state: GalleryState) {
  const reply = state.replies["GET /api/today"];
  const body = successfulBody(reply);
  return body === null ? {} : frameCounts(body, new Date());
}

test("the frame gallery lists its states with plain notes and a Today reply each", () => {
  assert.equal(states.every((state) => state.surface === "Frame"), true);
  assert.ok(states.some((state) => state.state === "Three need you"));
  assert.deepEqual(states.map((state) => state.state), Object.keys(EXPECTED_COUNTS));
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.deepEqual(Object.keys(state.replies), ["GET /api/today"], state.state);
  }
});

test("every made-up Today reply holds only fields its reader knows and valid dates", () => {
  const now = Date.now();
  for (const state of states) {
    const reply = state.replies["GET /api/today"];
    if ("wait" in reply || "fail" in reply) continue;
    assert.equal(typeof reply.status, "number", state.state);
    if (reply.status >= 400) {
      exactKeys(reply.body, ["error"], state.state);
      const error = (reply.body as { error: unknown }).error;
      assert.equal(typeof error, "string", state.state);
      assert.ok(typeof error === "string" && error.length > 0, state.state);
      continue;
    }
    exactKeys(reply.body, TODAY_FIELDS, state.state);
    const body = reply.body as Record<string, unknown>;
    for (const listName of TODAY_FIELDS) {
      assert.ok(Array.isArray(body[listName]), `${state.state}: ${listName}`);
    }
    for (const value of body.approvals as unknown[]) {
      exactKeys(value, APPROVAL_FIELDS, state.state);
      const approval = value as Record<string, unknown>;
      assert.equal(typeof approval.id, "string", state.state);
      assert.equal(typeof approval.jobTitle, "string", state.state);
      assert.equal(typeof approval.amountPence, "number", state.state);
      assert.ok(Number.isFinite(Date.parse(approval.expiresAt as string)), state.state);
      assert.ok(Date.parse(approval.expiresAt as string) > now, state.state);
    }
    for (const value of body.needsYou as unknown[]) {
      exactKeys(value, ["id", "title"], state.state);
    }
    for (const value of body.running as unknown[]) {
      exactKeys(value, ["id", "title"], state.state);
    }
    for (const value of body.stuck as unknown[]) {
      exactKeys(value, ["id", "title", "minutes"], state.state);
    }
    for (const value of body.failed as unknown[]) {
      exactKeys(value, ["id", "title", "endedAt"], state.state);
    }
    for (const value of body.commitments as unknown[]) {
      exactKeys(value, COMMITMENT_FIELDS, state.state);
      const commitment = value as Record<string, unknown>;
      assert.equal(typeof commitment.text, "string", state.state);
      assert.doesNotMatch(commitment.text as string, /!/, state.state);
      if (commitment.due !== null) {
        assert.match(commitment.due as string, /^\d{4}-\d{2}-\d{2}$/, state.state);
      }
    }
  }
});

test("every frame state reaches its named count and badge through the frame model", () => {
  for (const state of states) {
    assert.deepEqual(countsFor(state), EXPECTED_COUNTS[state.state], state.state);
  }

  const three = countsFor(stateNamed("Three need you"));
  const input: FrameInput = {
    signedIn: true,
    tab: "today",
    phase: "online",
    toast: null,
    share: null,
    galleryAddress: "/today",
    counts: three,
  };
  const view = frameModel(input);
  assert.equal(view.kind, "app");
  if (view.kind !== "app") throw new Error("expected the app frame");
  const work = view.nav.find((item) => item.tab === "work");
  assert.equal(work?.badge, "3");
  assert.equal(work?.ariaLabel, "Work, 3 need you");

  const many = countsFor(stateNamed("Nine plus"));
  const manyView = frameModel({ ...input, counts: many });
  assert.equal(manyView.kind, "app");
  if (manyView.kind !== "app") throw new Error("expected the app frame");
  const manyWork = manyView.nav.find((item) => item.tab === "work");
  assert.equal(manyWork?.count, 12);
  assert.equal(manyWork?.badge, "9+");
  assert.equal(manyWork?.ariaLabel, "Work, 9+ need you");

  const one = frameModel({ ...input, counts: countsFor(stateNamed("One due today")) });
  assert.equal(one.kind, "app");
  if (one.kind !== "app") throw new Error("expected the app frame");
  const today = one.nav.find((item) => item.tab === "today");
  assert.equal(today?.badge, "1");
  assert.equal(today?.ariaLabel, "Today, 1 needs you, current tab");

  for (const name of ["Nothing waiting", "Error", "Offline"]) {
    const quiet = frameModel({ ...input, counts: countsFor(stateNamed(name)) });
    assert.equal(quiet.kind, "app");
    if (quiet.kind !== "app") throw new Error("expected the app frame");
    assert.equal(quiet.nav.every((item) => item.badge === null), true, name);
  }
});

test("the entries file draws the real app frame on phone and desk under the map for every state", () => {
  const path = fileURLToPath(new URL("../src/gallery/frame-entries.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /export const entries/);
  assert.match(source, /from "\.\.\/App\.tsx"/);
  assert.match(source, /<FramePreview\b/);
  assert.match(source, /counts=\{countsFor\(state\)\}/);
  assert.match(source, /from "\.\/frame-data\.ts"/);
  assert.match(source, /from "\.\.\/frame-model\.ts"/);
  assert.match(source, /frameMap\("phone"\)/);
  assert.match(source, /frameMap\("desk"\)/);
  assert.match(source, /accountSheetRows\(/);
  assert.match(source, /<FramePreview layout="phone"/);
  assert.match(source, /<FramePreview layout="desk"/);
  assert.match(source, /updated="Updated just now"/);
  assert.doesNotMatch(source, /from "\.\/(?!frame-data\.ts)[a-z-]+-data\.ts"/);
});

test("the app reads counts from the existing Today route without blocking and clears them on failure", () => {
  const path = fileURLToPath(new URL("../src/App.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /FRAME_COUNTS_REFRESH_MS/);
  assert.match(source, /getToday\(\)/);
  assert.match(source, /frameCounts\(today, new Date\(\)\)/);
  assert.match(source, /setInterval\(read, FRAME_COUNTS_REFRESH_MS\)/);
  assert.match(source, /visibilitychange/);
  assert.match(source, /setCounts\(\{\}\)/);
  assert.match(source, /aria-label=\{item\.ariaLabel\}/);
  assert.match(source, /item\.badge !== null/);
});
