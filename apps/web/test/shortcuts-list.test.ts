import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ALL_SHORTCUTS,
  SHORTCUTS,
  actionFor,
  isTypingTarget,
  matchShortcut,
  shortcutKeys,
} from "../src/keys.ts";
import type { Shortcut } from "../src/keys.ts";

function drive(shortcut: Shortcut): string | null {
  let pending: string | null = null;
  let prevAt = 0;
  let id: string | null = null;
  shortcut.steps.forEach((step, index) => {
    const at = (index + 1) * 100;
    const match = matchShortcut(
      pending,
      { key: step.key, mod: step.mod === true },
      at,
      prevAt,
    );
    pending = match.pending;
    if (match.pending) prevAt = at;
    if (match.id) id = match.id;
  });
  return id;
}

test("every shortcut in the list is handled, and the handler only returns listed shortcuts", () => {
  const ids = new Set(SHORTCUTS.map((shortcut) => shortcut.id));
  assert.equal(ids.size, SHORTCUTS.length);
  for (const shortcut of SHORTCUTS) {
    assert.equal(drive(shortcut), shortcut.id, shortcut.id);
    const action = actionFor(shortcut.id);
    if (shortcut.id === "search") {
      assert.deepEqual(action, { type: "search" });
    } else if (shortcut.id === "beside" || shortcut.id === "side") {
      assert.deepEqual(action, { type: shortcut.id });
    } else if (shortcut.id === "shortcuts") {
      assert.deepEqual(action, { type: "shortcuts" });
    } else {
      assert.deepEqual(action, { type: "tab", tab: shortcut.id });
    }
  }
  for (const key of ["a", "x", "t", "k", "g", "?"]) {
    const match = matchShortcut(null, { key }, 100, 0);
    assert.ok(match.id === null || ids.has(match.id), key);
  }
});

test("? shows keyboard shortcuts on a desk only", () => {
  assert.deepEqual(
    matchShortcut(null, { key: "?" }, 100, 0, { desk: true }),
    { id: "shortcuts", pending: null },
  );
  assert.deepEqual(
    matchShortcut(null, { key: "?" }, 100, 0, { desk: false }),
    { id: null, pending: null },
  );
});

test("? is ignored while typing in an input, a textarea or an editable element", () => {
  const targets: unknown[] = [
    { tagName: "INPUT" },
    { tagName: "input", type: "text" },
    { tagName: "TEXTAREA" },
    { isContentEditable: true },
    { contentEditable: "true" },
    { tagName: "SPAN", closest: (selector: string) => selector.includes("[contenteditable]") ? {} : null },
  ];
  for (const target of targets) {
    assert.equal(isTypingTarget(target), true);
    assert.deepEqual(
      matchShortcut(null, { key: "?" }, 100, 0, { desk: true, typing: isTypingTarget(target) }),
      { id: null, pending: null },
    );
  }
  assert.equal(isTypingTarget({ tagName: "BUTTON" }), false);
  assert.equal(isTypingTarget(null), false);
});

test("shortcut descriptions are non-empty and in sentence case", () => {
  for (const shortcut of SHORTCUTS) {
    assert.ok(shortcut.description.trim().length > 0, shortcut.id);
    assert.match(shortcut.description, /^[A-Z][^A-Z]*$/, shortcut.id);
    assert.doesNotMatch(shortcut.description, /\.$/, shortcut.id);
  }
});

test("the shortcut keys and descriptions are readable", () => {
  for (const shortcut of SHORTCUTS) {
    assert.ok(shortcutKeys(shortcut).length > 0, shortcut.id);
  }
  assert.equal(shortcutKeys(SHORTCUTS.find((shortcut) => shortcut.id === "search")!), "⌘K or Ctrl+K");
  assert.equal(shortcutKeys(SHORTCUTS.find((shortcut) => shortcut.id === "today")!), "G then T");
  assert.equal(shortcutKeys(SHORTCUTS.find((shortcut) => shortcut.id === "shortcuts")!), "?");
});

test("the guide gives every shortcut, and the sheet has a place for each", () => {
  const at = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
  const page = at("../../../docs/guide/desk.md").split("## Keys")[1]!.replaceAll("**", "");
  const sheet = at("../src/shortcuts-sheet.tsx");
  for (const shortcut of ALL_SHORTCUTS) {
    const last = shortcutKeys(shortcut).split(" ").at(-1)!;
    assert.match(page, new RegExp(`(?:^|[\\s|])${last.replace(/[?+]/g, "\\$&")}(?=[\\s,|])`, "m"), `the guide does not give ${shortcut.id}`);
    assert.ok(sheet.includes(`"${shortcut.id}"`), `the sheet does not show ${shortcut.id}`);
  }
});
