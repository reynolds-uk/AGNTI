import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_SHORTCUTS, CAPTURE_SHORTCUT, SHORTCUTS, SOURCES_KEY, SOURCES_SHORTCUT, actionFor, matchShortcut, nextTab, shortcutKeys } from "../src/keys.ts";

test("g then t gives today", () => {
  const first = nextTab(null, "g", 100, 0);
  assert.deepEqual(first, { tab: null, pending: "g" });
  assert.deepEqual(nextTab(first.pending, "t", 200, 100), { tab: "today", pending: null });
});

test("G then W gives work", () => {
  const first = nextTab(null, "G", 100, 0);
  assert.deepEqual(first, { tab: null, pending: "g" });
  assert.deepEqual(nextTab(first.pending, "W", 200, 100), { tab: "work", pending: null });
});

test("g then x gives nothing", () => {
  const first = nextTab(null, "g", 100, 0);
  assert.deepEqual(nextTab(first.pending, "x", 200, 100), { tab: null, pending: null });
});

test("g then t after 1200 ms gives nothing", () => {
  const first = nextTab(null, "g", 100, 0);
  assert.deepEqual(nextTab(first.pending, "t", 1300, 100), { tab: null, pending: null });
});

test("t alone gives nothing", () => {
  assert.deepEqual(nextTab(null, "t", 100, 0), { tab: null, pending: null });
});

test("modifier K opens the command palette and the shortcut is listed", () => {
  assert.deepEqual(matchShortcut(null, { key: "k", mod: true }, 100, 0), { id: "search", pending: null });
  assert.deepEqual(matchShortcut(null, { key: "K", mod: true }, 100, 0), { id: "search", pending: null });
  assert.deepEqual(actionFor("search"), { type: "search" });
  const listed = SHORTCUTS.find((shortcut) => shortcut.id === "search");
  assert.ok(listed);
  assert.equal(shortcutKeys(listed), "⌘K or Ctrl+K");
  assert.equal(listed.description, "Open the command palette");
  assert.equal(listed.deskOnly, undefined);
  assert.deepEqual(
    matchShortcut(null, { key: "k", mod: true }, 100, 0, { typing: true }),
    { id: "search", pending: null },
  );
});

test("modifier other keys do nothing", () => {
  assert.deepEqual(matchShortcut(null, { key: "t", mod: true }, 100, 0), { id: null, pending: null });
  assert.deepEqual(matchShortcut(null, { key: "?", mod: true }, 100, 0), { id: null, pending: null });
});

test("alt keys do nothing", () => {
  assert.deepEqual(matchShortcut(null, { key: "?", alt: true }, 100, 0), { id: null, pending: null });
});

test("g then a screen key matches the shortcut in the list", () => {
  const first = matchShortcut(null, { key: "g" }, 100, 0);
  assert.deepEqual(first, { id: null, pending: "g" });
  assert.deepEqual(matchShortcut(first.pending, { key: "c" }, 200, 100), { id: "chat", pending: null });
  assert.deepEqual(matchShortcut(first.pending, { key: "p" }, 200, 100), { id: "projects", pending: null });
});

test("g then a screen key after the time window does nothing", () => {
  const first = matchShortcut(null, { key: "g" }, 100, 0);
  assert.deepEqual(matchShortcut(first.pending, { key: "w" }, 1200, 100), { id: null, pending: null });
});

test("tab actions map back to their screen", () => {
  assert.deepEqual(actionFor("today"), { type: "tab", tab: "today" });
  assert.deepEqual(actionFor("chat"), { type: "tab", tab: "chat" });
  assert.deepEqual(actionFor("projects"), { type: "tab", tab: "projects" });
  assert.deepEqual(actionFor("work"), { type: "tab", tab: "work" });
});

test("n opens Add a note on a desk only, with no modifiers or typing", () => {
  assert.deepEqual(matchShortcut(null, { key: "n" }, 100, 0), { id: "capture", pending: null });
  assert.deepEqual(matchShortcut(null, { key: "N" }, 100, 0), { id: "capture", pending: null });
  assert.deepEqual(matchShortcut(null, { key: "n" }, 100, 0, { desk: false }), { id: null, pending: null });
  assert.deepEqual(matchShortcut(null, { key: "n" }, 100, 0, { typing: true }), { id: null, pending: null });
  assert.deepEqual(matchShortcut(null, { key: "n", mod: true }, 100, 0), { id: null, pending: null });
  assert.deepEqual(matchShortcut(null, { key: "n", alt: true }, 100, 0), { id: null, pending: null });
  assert.deepEqual(matchShortcut(null, { key: "n", repeat: true }, 100, 0), { id: null, pending: null });
  assert.deepEqual(actionFor("capture"), { type: "capture" });
  assert.equal(CAPTURE_SHORTCUT.description, "Add a note");
  assert.equal(CAPTURE_SHORTCUT.deskOnly, true);
  assert.equal(shortcutKeys(CAPTURE_SHORTCUT), "N");
  assert.equal(ALL_SHORTCUTS.includes(CAPTURE_SHORTCUT), true);
});

test("s goes to the sources on a desk and its own shortcut is listed", () => {
  assert.equal(SOURCES_KEY, "s");
  assert.equal(SOURCES_SHORTCUT.id, "sources");
  assert.equal(SOURCES_SHORTCUT.description, "Go to the sources");
  assert.equal(SOURCES_SHORTCUT.deskOnly, true);
  assert.equal(shortcutKeys(SOURCES_SHORTCUT), "S");
  assert.equal(ALL_SHORTCUTS.includes(SOURCES_SHORTCUT), true);
  assert.deepEqual(actionFor("sources"), { type: "sources" });
});
