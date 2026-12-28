import test from "node:test";
import assert from "node:assert/strict";
import { states } from "../src/gallery/brief-data.ts";
import {
  BRIEF_EMPTY_TITLE,
  BRIEF_ERROR_TITLE,
  BRIEF_LOADING_LABEL,
  BRIEF_OFFLINE_BODY,
  BRIEF_OFFLINE_TITLE,
  BRIEF_OFFLINE_WHY,
  briefSurface,
} from "../src/brief-model.ts";
import type { Brief, BriefSurfaceInput } from "../src/brief-model.ts";

type Reply = (typeof states)[number]["replies"][string];

const NOW = new Date("2026-12-24T10:00:00.000Z");

function inputFor(reply: Reply): BriefSurfaceInput {
  if ("wait" in reply) {
    return { online: true, brief: null, now: NOW, loading: true, error: null };
  }
  if ("fail" in reply) {
    return { online: false, brief: null, now: NOW, loading: false, error: null };
  }
  if (reply.status >= 400) {
    const body = reply.body as { error?: string } | null;
    return {
      online: true,
      brief: null,
      now: NOW,
      loading: false,
      error: body?.error ?? "The brief could not be loaded.",
    };
  }
  return { online: true, brief: reply.body as Brief, now: NOW, loading: false, error: null };
}

function stateNamed(name: string): (typeof states)[number] {
  const found = states.find((item) => item.state === name);
  if (!found) throw new Error(`missing brief gallery state: ${name}`);
  return found;
}

test("the brief surface lists all six made-up states", () => {
  assert.equal(states.every((item) => item.surface === "Brief"), true);
  assert.deepEqual(
    states.map((item) => item.state),
    ["Loading", "None yet", "A short brief", "A long brief", "Error", "Offline"],
  );
});

test("every brief state carries a method, a space and a path prefix reply", () => {
  for (const state of states) {
    const keys = Object.keys(state.replies);
    assert.deepEqual(keys, ["GET /api/brief"], state.state);
  }
});

test("the loading reply passes through the brief model as the loading state", () => {
  const reply = stateNamed("Loading").replies["GET /api/brief"];
  const surface = briefSurface(inputFor(reply));
  assert.equal(surface.kind, "loading");
  if (surface.kind !== "loading") throw new Error("expected loading");
  assert.equal(surface.label, BRIEF_LOADING_LABEL);
});

test("the none yet reply passes through the brief model as the empty state", () => {
  const reply = stateNamed("None yet").replies["GET /api/brief"];
  const surface = briefSurface(inputFor(reply));
  assert.equal(surface.kind, "empty");
  if (surface.kind !== "empty") throw new Error("expected empty");
  assert.equal(surface.title, BRIEF_EMPTY_TITLE);
});

test("the short brief reply passes through the brief model as the one-line state", () => {
  const reply = stateNamed("A short brief").replies["GET /api/brief"];
  const surface = briefSurface(inputFor(reply));
  assert.equal(surface.kind, "one");
  if (surface.kind !== "one") throw new Error("expected one");
  assert.equal(surface.lines, 1);
  assert.equal(surface.view.headline, "One thing needs you today.");
  assert.equal(surface.view.stale, false);
});

test("the long brief reply passes through the brief model as the many-lines state", () => {
  const reply = stateNamed("A long brief").replies["GET /api/brief"];
  const surface = briefSurface(inputFor(reply));
  assert.equal(surface.kind, "many");
  if (surface.kind !== "many") throw new Error("expected many");
  assert.equal(surface.lines, 10);
  assert.equal(surface.view.sections.length, 2);
  assert.equal(surface.view.sections[0].lines.length, 5);
  assert.equal(surface.view.sections[0].more, 2);
  assert.equal(surface.view.stale, true);
});

test("the error reply passes through the brief model as the error state", () => {
  const reply = stateNamed("Error").replies["GET /api/brief"];
  const surface = briefSurface(inputFor(reply));
  assert.equal(surface.kind, "error");
  if (surface.kind !== "error") throw new Error("expected error");
  assert.equal(surface.title, BRIEF_ERROR_TITLE);
  assert.equal(surface.reason, "The brief could not be loaded.");
});

test("the offline reply passes through the brief model as the offline state", () => {
  const reply = stateNamed("Offline").replies["GET /api/brief"];
  assert.equal("fail" in reply, true);
  const surface = briefSurface(inputFor(reply));
  assert.equal(surface.kind, "offline");
  if (surface.kind !== "offline") throw new Error("expected offline");
  assert.equal(surface.title, BRIEF_OFFLINE_TITLE);
  assert.equal(surface.body, BRIEF_OFFLINE_BODY);
  assert.equal(surface.why, BRIEF_OFFLINE_WHY);
});
