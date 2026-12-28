import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { when } from "../src/dates.ts";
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
import type { Brief, BriefSurfaceInput, BriefSurfaceState } from "../src/brief-model.ts";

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

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(
    Object.keys(value as Record<string, unknown>).sort(),
    [...expected].sort(),
    label,
  );
}

const EXPECTED_KINDS: Record<string, BriefSurfaceState["kind"]> = {
  Loading: "loading",
  "None yet": "empty",
  "A short brief": "one",
  "A long brief": "many",
  Error: "error",
  Offline: "offline",
};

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
  assert.equal(surface.view.time, when(new Date("2026-12-24T08:00:00.000Z")));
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
  assert.equal(
    surface.view.time,
    `${when(new Date("2026-12-23T08:00:00.000Z"))}, over 12 hours ago`,
  );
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

// Signed out, nothing found and something waiting for a yes are not separate states of the brief card: its model has only loading, empty, one, many, error and offline, and a waiting approval or a long line sits inside the many state.
test("the brief gallery has all six kinds, one lead, unique names, plain notes and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
  }

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A long brief");

  const kinds = new Set<BriefSurfaceState["kind"]>();
  for (const state of states) {
    const reply = state.replies["GET /api/brief"];
    const surface = briefSurface(inputFor(reply));
    kinds.add(surface.kind);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }
  assert.deepEqual(
    [...kinds].sort(),
    ["empty", "error", "loading", "many", "offline", "one"],
  );

  const many = briefSurface(inputFor(stateNamed("A long brief").replies["GET /api/brief"]));
  assert.equal(many.kind, "many");
  if (many.kind !== "many") throw new Error("expected many");
  assert.ok(many.lines >= 8, "the many brief must be long enough to scroll on a phone");

  const pictures = states.map((state) => JSON.stringify(
    Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  ));
  assert.equal(new Set(pictures).size, states.length);
});

test("every brief reply holds only fields its reader knows and every field it needs", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  let sawMoney = false;

  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      const label = `${state.state}: ${key}`;
      if ("wait" in reply) {
        exactKeys(reply, ["wait"], label);
        assert.equal(reply.wait, true, label);
        continue;
      }
      if ("fail" in reply) {
        exactKeys(reply, ["fail"], label);
        assert.equal(reply.fail, true, label);
        continue;
      }
      assert.equal(Number.isInteger(reply.status), true, label);
      assert.ok(reply.status >= 200 && reply.status <= 599, label);
      if (reply.status >= 400) {
        exactKeys(reply.body, ["error"], label);
        const reason = (reply.body as { error: unknown }).error;
        assert.equal(typeof reason, "string", label);
        assert.ok(typeof reason === "string" && reason.trim().length > 0, label);
        assert.doesNotMatch(String(reason), /!/, label);
        continue;
      }
      assert.equal(reply.status, 200, label);
      exactKeys(reply.body, ["headline", "sections", "madeAt"], label);
      const body = reply.body as Record<string, unknown>;
      assert.equal(typeof body.headline, "string", label);
      assert.doesNotMatch(String(body.headline), /!/, label);
      assert.equal(typeof body.madeAt, "string", label);
      assert.match(String(body.madeAt), iso, label);
      const madeAt = Date.parse(String(body.madeAt));
      assert.ok(Number.isFinite(madeAt) && madeAt >= from && madeAt <= to, label);
      assert.ok(Array.isArray(body.sections), label);
      for (const value of body.sections as unknown[]) {
        exactKeys(value, ["title", "lines"], label);
        const section = value as Record<string, unknown>;
        assert.equal(typeof section.title, "string", label);
        assert.ok(typeof section.title === "string" && section.title.length > 0, label);
        assert.ok(Array.isArray(section.lines), label);
        for (const line of section.lines as unknown[]) {
          assert.equal(typeof line, "string", label);
          assert.ok(typeof line === "string" && line.length > 0, label);
          assert.doesNotMatch(line, /!/, label);
          assert.doesNotMatch(line, /\$/, label);
          if (/£/.test(line)) {
            sawMoney = true;
            assert.match(line, /£\d+(?:\.\d{2})?/, label);
          }
        }
      }
    }
  }
  assert.equal(sawMoney, true, "the made-up brief should show money in pounds");
});

test("the error state's brief card has a way to try again", () => {
  const entries = readFileSync(new URL("../src/gallery/brief-entries.tsx", import.meta.url), "utf8");
  assert.match(entries, /<BriefCard[\s\S]*?onRetry=\{/);
  const card = readFileSync(new URL("../src/brief.tsx", import.meta.url), "utf8");
  assert.match(card, /<ErrorState[\s\S]*?onRetry=\{onRetry\}/);
});
