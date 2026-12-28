import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/guard-data.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

const EXPECTED_KINDS: Record<string, string> = {
  "Screen breaks": "failure",
  "Unknown address": "not-found",
};

const EXPECTED_REPLIES: Record<string, string[]> = {
  "Screen breaks": [],
  "Unknown address": [],
};

test("the gallery lists When something breaks with plain notes and the replies each screen asks for", () => {
  assert.equal(states.every((state) => state.surface === "When something breaks"), true);
  assert.deepEqual(states.map((state) => state.state), ["Screen breaks", "Unknown address"]);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.deepEqual(
      Object.keys(state.replies).sort(),
      [...(EXPECTED_REPLIES[state.state] ?? [])].sort(),
      state.state,
    );
  }
});

test("the guard entries draw the real guard and unknown-address page inside the frame", () => {
  const entries = source("gallery/guard-entries.tsx");
  assert.match(entries, /export const entries/);
  assert.match(entries, /from "\.\/guard-data\.ts"/);
  assert.match(entries, /from "\.\.\/screen-guard\.tsx"/);
  assert.match(entries, /import \{ FramePreview \} from "\.\.\/frame-preview\.tsx"/);
  assert.match(entries, /import \{ NotFoundScreen \} from "\.\.\/frame-parts\.tsx"/);
  assert.match(entries, /import \{ NOT_FOUND_TITLE \} from "\.\.\/route-model\.ts"/);
  assert.match(entries, /function BrokenScreen\(\): ReactNode \{\s*throw new Error/);
  assert.match(entries, /<ScreenGuard onToday=\{\(\) => undefined\}>/);
  assert.match(entries, /<BrokenScreen \/>/);
  assert.match(entries, /<NotFoundScreen onToday=\{\(\) => undefined\} \/>/);
  assert.match(entries, /<FramePreview tab="today"/);
  assert.match(entries, /state\.state === "Unknown address"/);
  assert.doesNotMatch(entries, /from "\.\/(?!guard-data\.ts)[a-z-]+-data\.ts"/);
});

test("the gallery finds the new entries file and the route model names the page", () => {
  const index = source("gallery/index.tsx");
  assert.match(index, /import\.meta\.glob<[^>]*>\("\.\/\*-entries\.tsx"/);
  assert.match(source("gallery/guard-data.ts"), /surface: "When something breaks"/);
});

// Loading, empty, one item, many items and offline cannot happen on When something breaks: the screen guard and the not-found page read nothing from the network and show no list. Signed out, something waiting for a yes, a long name that must wrap and a very large number cannot happen either: signing out leaves for the Sign in surface, and the panel and not-found page have fixed words, no approvals and no counts; a screen that draws again after Try again is the ordinary screen, and breaking again draws the same calm panel.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Screen breaks");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  assert.ok(kinds.has("failure"), "a failure with a way to try again");
  assert.ok(kinds.has("not-found"), "an address the app does not know");
  assert.match(source("screen-guard.tsx"), /view\.tryAgainLabel/);
  for (const special of ["Unknown address"]) {
    assert.ok(names.includes(special), special);
  }

  for (const state of states) {
    assert.deepEqual(
      Object.keys(state.replies).sort(),
      [...(EXPECTED_REPLIES[state.state] ?? [])].sort(),
      state.state,
    );
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    kind: EXPECTED_KINDS[state.state],
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
  }));
  assert.equal(new Set(pictures).size, states.length);
});
