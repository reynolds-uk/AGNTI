import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SEQUENCE_MS,
  SHORTCUTS,
  actionFor,
  isTypingTarget,
  matchShortcut,
  nextTab,
  shortcutKeys,
} from "../src/keys.ts";
import type { KeyPress, Shortcut, ShortcutContext, ShortcutId } from "../src/keys.ts";

const nothing = { id: null, pending: null };

test("an empty key or empty pending value never matches or starts a sequence", () => {
  assert.deepEqual(matchShortcut(null, { key: "" }, 100, 0), nothing);
  assert.deepEqual(matchShortcut("", { key: "t" }, 100, 0), nothing);
  assert.deepEqual(nextTab(null, "", 100, 0), { tab: null, pending: null });
  assert.equal(shortcutKeys({ id: "shortcuts", steps: [], description: "Empty" }), "");
});

test("G then T matches at the largest allowed gap and not one millisecond past it", () => {
  const first = matchShortcut(null, { key: "g" }, 1000, 0);
  assert.deepEqual(first, { id: null, pending: "g" });
  assert.deepEqual(
    matchShortcut(first.pending, { key: "t" }, 1000 + SEQUENCE_MS, 1000),
    { id: "today", pending: null },
  );
  assert.deepEqual(
    matchShortcut(first.pending, { key: "t" }, 1000 + SEQUENCE_MS + 1, 1000),
    nothing,
  );
});

// Fault: a second key stamped earlier than the first key matched a two-key shortcut because only the upper time bound was checked.
test("a two-key shortcut does not match when the second key is stamped before the first", () => {
  const first = matchShortcut(null, { key: "g" }, 1000, 0);
  assert.deepEqual(first, { id: null, pending: "g" });
  assert.deepEqual(
    matchShortcut(first.pending, { key: "t" }, 999, 1000),
    nothing,
  );
  const tabFirst = nextTab(null, "g", 1000, 0);
  assert.deepEqual(nextTab(tabFirst.pending, "t", 999, 1000), { tab: null, pending: null });
});

test("a two-key shortcut does not match when another key comes between its keys", () => {
  const first = matchShortcut(null, { key: "g" }, 100, 0);
  assert.deepEqual(first, { id: null, pending: "g" });
  const between = matchShortcut(first.pending, { key: "x" }, 200, 100);
  assert.deepEqual(between, nothing);
  assert.deepEqual(matchShortcut(between.pending, { key: "t" }, 300, 200), nothing);
});

test("no two shortcuts in the list share the same keys", () => {
  const seen = new Map<string, string>();
  for (const shortcut of SHORTCUTS) {
    assert.ok(shortcut.steps.length === 1 || shortcut.steps.length === 2, shortcut.id);
    for (const step of shortcut.steps) {
      assert.ok(step.key.length > 0, shortcut.id);
    }
    const signature = shortcut.steps
      .map((step) => `${step.mod === true ? "mod+" : ""}${step.key.toLowerCase()}`)
      .join(" ");
    const other = seen.get(signature);
    assert.equal(other, undefined, `${shortcut.id} shares ${signature} with ${other ?? ""}`);
    seen.set(signature, shortcut.id);
  }
});

test("shortcuts without the modifier are ignored with Ctrl or the command key held", () => {
  for (const key of ["g", "t", "c", "p", "w", "?"]) {
    assert.deepEqual(
      matchShortcut(null, { key, mod: true }, 100, 0),
      nothing,
      key,
    );
  }
  assert.deepEqual(matchShortcut("g", { key: "t", mod: true }, 200, 100), nothing);
  assert.deepEqual(matchShortcut(null, { key: "K", mod: false }, 100, 0), nothing);
  for (const key of ["k", "K"]) {
    assert.deepEqual(
      matchShortcut("g", { key, mod: true }, 200, 100),
      { id: "search", pending: null },
      key,
    );
  }
});

test("all shortcuts are ignored while Alt is held, including the modifier search", () => {
  for (const key of ["g", "t", "?", "k", "K"]) {
    assert.deepEqual(
      matchShortcut(null, { key, alt: true }, 100, 0),
      nothing,
      key,
    );
  }
  assert.deepEqual(matchShortcut(null, { key: "k", mod: true, alt: true }, 100, 0), nothing);
  assert.deepEqual(matchShortcut("g", { key: "t", alt: true }, 200, 100), nothing);
});

test("inputs, textareas, selects and editable elements are typing targets", () => {
  const targets: unknown[] = [
    { tagName: "INPUT" },
    { tagName: "input" },
    { tagName: "TEXTAREA" },
    { tagName: "select" },
    { isContentEditable: true },
    { contentEditable: "true" },
    { contentEditable: "" },
    { tagName: "SPAN", closest: (selector: string) => selector.includes("[contenteditable]") ? {} : null },
  ];
  for (const target of targets) {
    assert.equal(isTypingTarget(target), true, String(target));
  }
});

// Fault: an editable element whose contentEditable attribute is plaintext-only was treated as an ordinary element.
test("a plaintext-only contenteditable element is a typing target", () => {
  assert.equal(isTypingTarget({ contentEditable: "plaintext-only" }), true);
  assert.equal(isTypingTarget({ tagName: "DIV", contentEditable: "plaintext-only" }), true);
  assert.deepEqual(
    matchShortcut(null, { key: "?" }, 100, 0, {
      desk: true,
      typing: isTypingTarget({ contentEditable: "plaintext-only" }),
    }),
    nothing,
  );
});

test("ordinary elements and wrong shapes are not typing targets", () => {
  const targets: unknown[] = [
    null,
    undefined,
    false,
    0,
    42,
    "",
    "INPUT",
    [],
    {},
    () => undefined,
    { tagName: "BUTTON" },
    { tagName: "DIV" },
    { tagName: 42 },
    { isContentEditable: false },
    { isContentEditable: "true" },
    { contentEditable: "false" },
    { contentEditable: "inherit" },
    { closest: "not a function" },
    { closest: () => null },
  ];
  for (const target of targets) {
    assert.equal(isTypingTarget(target), false, String(target));
  }
});

test("? and G then T are ignored in inputs, textareas, selects and editable elements", () => {
  const targets: unknown[] = [
    { tagName: "INPUT" },
    { tagName: "TEXTAREA" },
    { tagName: "SELECT" },
    { contentEditable: "true" },
    { isContentEditable: true },
    { tagName: "SPAN", closest: (selector: string) => selector.includes("[contenteditable]") ? {} : null },
  ];
  for (const target of targets) {
    const typing = isTypingTarget(target);
    assert.equal(typing, true, String(target));
    assert.deepEqual(
      matchShortcut(null, { key: "?" }, 100, 0, { desk: true, typing }),
      nothing,
      String(target),
    );
    assert.deepEqual(
      matchShortcut(null, { key: "g" }, 100, 0, { desk: true, typing }),
      nothing,
      String(target),
    );
  }
});

test("only plain shortcuts are ignored while typing and the modifier search still works", () => {
  const context = { desk: true, typing: true };
  assert.deepEqual(matchShortcut("g", { key: "t" }, 200, 100, context), nothing);
  assert.deepEqual(
    matchShortcut(null, { key: "k", mod: true }, 100, 0, context),
    { id: "search", pending: null },
  );
  assert.deepEqual(
    matchShortcut(null, { key: "k", mod: true, alt: true }, 100, 0, context),
    nothing,
  );
});

test("keys with quotes, emoji and non-English letters match literally and do not throw", () => {
  const keys = ["'", '"', "😀", "é", "É", "ß", "中", "İ", "\\", "\n", "e\u0301"];
  for (const key of keys) {
    assert.deepEqual(matchShortcut(null, { key }, 100, 0), nothing, JSON.stringify(key));
    assert.deepEqual(matchShortcut("g", { key }, 200, 100), nothing, JSON.stringify(key));
    assert.deepEqual(nextTab(null, key, 100, 0), { tab: null, pending: null }, JSON.stringify(key));
  }
  const custom: Shortcut = {
    id: "shortcuts",
    steps: [{ key: "é" }, { key: "😀" }, { key: "'" }],
    description: "Special keys",
  };
  assert.equal(shortcutKeys(custom), "É then 😀 then '");
});

test("a very long key string is ignored without changing the list", () => {
  const long = "k".repeat(100000);
  assert.deepEqual(matchShortcut(null, { key: long }, 100, 0), nothing);
  assert.deepEqual(matchShortcut("g", { key: long }, 200, 100), nothing);
});

test("repeated calls give the same answer and leave the shortcut list unchanged", () => {
  const before = JSON.stringify(SHORTCUTS);
  for (let i = 0; i < 25; i += 1) {
    assert.deepEqual(matchShortcut(null, { key: "g" }, 1000, 0), { id: null, pending: "g" });
    assert.deepEqual(matchShortcut("g", { key: "w" }, 1500, 1000), { id: "work", pending: null });
    assert.deepEqual(nextTab("g", "p", 1500, 1000), { tab: "projects", pending: null });
    assert.equal(shortcutKeys(SHORTCUTS[0]!), "⌘K or Ctrl+K");
  }
  assert.equal(JSON.stringify(SHORTCUTS), before);
});

test("the ? shortcut is desk only while the other shortcuts work in both layouts", () => {
  assert.deepEqual(matchShortcut(null, { key: "?" }, 100, 0, { desk: false }), nothing);
  assert.deepEqual(matchShortcut(null, { key: "g" }, 100, 0, { desk: false }), { id: null, pending: "g" });
  assert.deepEqual(matchShortcut("g", { key: "t" }, 200, 100, { desk: false }), { id: "today", pending: null });
  assert.deepEqual(matchShortcut(null, { key: "k", mod: true }, 100, 0, { desk: false }), { id: "search", pending: null });
});

test("nextTab follows G then a screen key in either letter case and ignores other keys", () => {
  const first = nextTab(null, "G", 100, 0);
  assert.deepEqual(first, { tab: null, pending: "g" });
  assert.deepEqual(nextTab(first.pending, "C", 200, 100), { tab: "chat", pending: null });
  assert.deepEqual(nextTab("G", "t", 200, 100), { tab: "today", pending: null });
  assert.deepEqual(nextTab("g", "p", 200, 100), { tab: "projects", pending: null });
  assert.deepEqual(nextTab("g", "w", 200, 100), { tab: "work", pending: null });
  assert.deepEqual(nextTab("g", "?", 200, 100), { tab: null, pending: null });
});

test("wrong top-level types and shapes throw a type error", () => {
  assert.throws(() => matchShortcut(null, null as unknown as KeyPress, 100, 0), TypeError);
  assert.throws(() => matchShortcut(null, "g" as unknown as KeyPress, 100, 0), TypeError);
  assert.throws(() => matchShortcut(null, [] as unknown as KeyPress, 100, 0), TypeError);
  assert.throws(() => matchShortcut(5 as unknown as string, { key: "t" }, 100, 0), TypeError);
  assert.throws(() => matchShortcut(null, { key: "t" }, 100, 0, null as unknown as ShortcutContext), TypeError);
  assert.throws(() => nextTab(null, null as unknown as string, 100, 0), TypeError);
  assert.throws(() => shortcutKeys(null as unknown as Shortcut), TypeError);
  assert.throws(() => shortcutKeys([] as unknown as Shortcut), TypeError);
  assert.throws(() => shortcutKeys({} as unknown as Shortcut), TypeError);
  assert.throws(
    () => shortcutKeys({ id: "shortcuts", steps: "g t", description: "x" } as unknown as Shortcut),
    TypeError,
  );
});

// Fault: a shortcut step with a numeric key or a string modifier was silently coerced into display text instead of being rejected.
test("malformed shortcut steps throw a type error instead of being coerced", () => {
  const malformed: unknown[] = [
    { steps: [null] },
    { steps: [[]] },
    { steps: [{}] },
    { steps: [{ key: 5 }] },
    { steps: [{ key: "" }] },
    { steps: [{ key: null }] },
    { steps: [{ key: "g", mod: "yes" }] },
    { steps: [{ key: "k", mod: 1 }] },
  ];
  for (const shortcut of malformed) {
    assert.throws(
      () => shortcutKeys(shortcut as Shortcut),
      TypeError,
      JSON.stringify(shortcut),
    );
  }
});

// Fault: wrong flag and time types were silently ignored or coerced instead of being rejected.
test("wrong key press, flag, time and context shapes throw a type error", () => {
  const presses: unknown[] = [
    {},
    { key: null },
    { key: 7 },
    { key: ["g"] },
    { key: "g", mod: "true" },
    { key: "g", alt: 1 },
  ];
  for (const press of presses) {
    assert.throws(
      () => matchShortcut(null, press as KeyPress, 100, 0),
      TypeError,
      JSON.stringify(press),
    );
  }
  const contexts: unknown[] = [
    { desk: "true" },
    { typing: 1 },
    { desk: null },
    [],
  ];
  for (const context of contexts) {
    assert.throws(
      () => matchShortcut(null, { key: "g" }, 100, 0, context as ShortcutContext),
      TypeError,
      JSON.stringify(context),
    );
  }
  for (const time of [NaN, Infinity, -Infinity, "100", null, undefined]) {
    assert.throws(() => matchShortcut(null, { key: "g" }, time as number, 0), TypeError, String(time));
    assert.throws(() => matchShortcut(null, { key: "g" }, 100, time as number), TypeError, String(time));
  }
});

// Fault: an unknown shortcut id was returned unchanged instead of being rejected, so a bogus action could pass through.
test("actionFor rejects an unknown shortcut id with a type error", () => {
  const badIds: unknown[] = ["", "nope", "SEARCH", null, undefined, 7, {}];
  for (const bad of badIds) {
    assert.throws(() => actionFor(bad as ShortcutId), TypeError, String(bad));
  }
});
