import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  SEQUENCE_MS,
  SHORTCUTS,
  actionFor,
  isTypingTarget,
  matchShortcut,
  nextTab,
  shortcutKeys,
  shortcutRows,
  shortcutsSurface,
} from "../src/keys.ts";
import type { KeyPress, Shortcut, ShortcutContext, ShortcutId } from "../src/keys.ts";
import * as theme from "../src/theme.ts";
import type { ThemeChoice } from "../src/theme.ts";

const nothing = { id: null, pending: null };
const SYSTEM = "(prefers-color-scheme: dark)";

type Listener = () => void;

interface FakeMedia {
  readonly matches: boolean;
  addEventListener(type: string, listener: Listener): void;
  removeEventListener(type: string, listener: Listener): void;
  setDark(dark: boolean): void;
  listenerCount(): number;
}

function makeMedia(initialDark: boolean): FakeMedia {
  let dark = initialDark;
  const listeners = new Set<Listener>();
  return {
    get matches(): boolean {
      return dark;
    },
    addEventListener(type: string, listener: Listener): void {
      if (type === "change") listeners.add(listener);
    },
    removeEventListener(type: string, listener: Listener): void {
      if (type === "change") listeners.delete(listener);
    },
    setDark(value: boolean): void {
      dark = value;
      for (const listener of [...listeners]) listener();
    },
    listenerCount(): number {
      return listeners.size;
    },
  };
}

function makeDocument() {
  const rootAttributes = new Map<string, string>();
  const metaAttributes = new Map<string, string>();
  const meta = {
    getAttribute(name: string): string | null {
      return metaAttributes.get(name) ?? null;
    },
    setAttribute(name: string, value: string): void {
      metaAttributes.set(name, value);
    },
  };
  const documentElement = {
    getAttribute(name: string): string | null {
      return rootAttributes.get(name) ?? null;
    },
    setAttribute(name: string, value: string): void {
      rootAttributes.set(name, value);
    },
  };
  return {
    documentElement,
    meta,
    querySelectorAll(selector: string) {
      return selector === 'meta[name="theme-color"]' ? [meta] : [];
    },
  };
}

function makeStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem(key: string): string | null {
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      items.set(key, value);
    },
  };
}

function makeThrowingStorage() {
  return {
    getItem(_key: string): string | null {
      throw new Error("storage unavailable");
    },
    setItem(_key: string, _value: string): void {
      throw new Error("storage unavailable");
    },
  };
}

const savedGlobals = new Map<string, PropertyDescriptor | undefined>();

function setGlobal(name: string, value: unknown): void {
  if (!savedGlobals.has(name)) {
    savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

function restoreGlobals(): void {
  for (const [name, descriptor] of savedGlobals) {
    if (descriptor) {
      Object.defineProperty(globalThis, name, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }
  savedGlobals.clear();
}

let media = makeMedia(false);
let doc = makeDocument();
let storage = makeStorage();

function installGlobals(): void {
  media = makeMedia(false);
  doc = makeDocument();
  storage = makeStorage();
  setGlobal("window", {
    matchMedia(query: string) {
      assert.equal(query, SYSTEM);
      return media;
    },
  });
  setGlobal("document", doc);
  setGlobal("localStorage", storage);
}

beforeEach(() => {
  installGlobals();
});

after(() => {
  restoreGlobals();
});

function throwsPlainTypeError(fn: () => unknown, label: string): void {
  assert.throws(
    fn,
    (error: unknown) => {
      assert.ok(error instanceof TypeError, label);
      assert.equal(typeof error.message, "string", label);
      assert.ok(error.message.length > 0, label);
      assert.doesNotMatch(error.message, /\n/, label);
      return true;
    },
    label,
  );
}

test("empty keys, empty pending text and empty shortcut steps do nothing", () => {
  assert.deepEqual(matchShortcut(null, { key: "" }, 100, 0), nothing);
  assert.deepEqual(matchShortcut("g", { key: "" }, 200, 100), nothing);
  assert.deepEqual(matchShortcut("", { key: "t" }, 200, 100), nothing);
  assert.deepEqual(nextTab(null, "", 100, 0), { tab: null, pending: null });
  assert.equal(shortcutKeys({ id: "shortcuts", steps: [], description: "Empty" }), "");
  assert.deepEqual(shortcutRows([]), []);
});

test("G then a screen key matches at the largest gap and not one millisecond past it", () => {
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

test("wrong types, wrong shapes and missing fields throw a plain type error", () => {
  const badPresses: unknown[] = [
    null,
    undefined,
    "g",
    [],
    {},
    { key: null },
    { key: 7 },
    { key: ["g"] },
    { key: "g", mod: "yes" },
    { key: "g", alt: 1 },
    { key: "g", repeat: "true" },
  ];
  for (const press of badPresses) {
    throwsPlainTypeError(
      () => matchShortcut(null, press as KeyPress, 100, 0),
      JSON.stringify(press),
    );
  }
  for (const prev of [undefined, 5, {}, []]) {
    throwsPlainTypeError(
      () => matchShortcut(prev as unknown as string, { key: "g" }, 100, 0),
      String(prev),
    );
  }
  for (const badTime of [NaN, Infinity, -Infinity, "100", null, undefined]) {
    throwsPlainTypeError(
      () => matchShortcut(null, { key: "g" }, badTime as number, 0),
      String(badTime),
    );
    throwsPlainTypeError(
      () => matchShortcut(null, { key: "g" }, 100, badTime as number),
      String(badTime),
    );
  }
  for (const context of [null, [], { desk: "true" }, { desk: null }, { typing: 1 }]) {
    throwsPlainTypeError(
      () => matchShortcut(null, { key: "g" }, 100, 0, context as ShortcutContext),
      JSON.stringify(context),
    );
  }
  for (const id of ["", "SEARCH", "toString", "__proto__", null, undefined, 7, {}]) {
    throwsPlainTypeError(
      () => actionFor(id as ShortcutId),
      `actionFor(${String(id)})`,
    );
  }
  const sparseSteps = new Array(1);
  const badShortcuts: unknown[] = [
    null,
    undefined,
    [],
    {},
    { steps: "g t" },
    { steps: null },
    { steps: [null] },
    { steps: [[]] },
    { steps: [{}] },
    { steps: [{ key: 5 }] },
    { steps: [{ key: "" }] },
    { steps: [{ key: "g", mod: "yes" }] },
    { steps: [{ key: "g", mod: 1 }] },
    { steps: sparseSteps },
  ];
  for (const shortcut of badShortcuts) {
    throwsPlainTypeError(
      () => shortcutKeys(shortcut as Shortcut),
      String(shortcut),
    );
  }
});

test("shortcut keys show quotes, emoji and non-English letters without throwing", () => {
  const custom: Shortcut = {
    id: "shortcuts",
    steps: [
      { key: "'" },
      { key: '"' },
      { key: "😀" },
      { key: "é" },
      { key: "中" },
      { key: "ß" },
      { key: "e\u0301" },
    ],
    description: "Special keys",
  };
  assert.equal(shortcutKeys(custom), `' then " then 😀 then É then 中 then SS then e\u0301`);
  for (const key of ["'", '"', "😀", "é", "É", "中", "ß", "\\", "\n", "e\u0301"]) {
    assert.deepEqual(matchShortcut(null, { key }, 100, 0), nothing, key);
    assert.deepEqual(matchShortcut("g", { key }, 200, 100), nothing, key);
    assert.deepEqual(nextTab(null, key, 100, 0), { tab: null, pending: null }, key);
  }
});

test("names like toString, constructor and __proto__ used as keys stay plain text", () => {
  const names = ["toString", "__proto__", "constructor", "valueOf", "hasOwnProperty"];
  for (const name of names) {
    assert.deepEqual(matchShortcut(null, { key: name }, 100, 0), nothing, name);
    assert.deepEqual(matchShortcut("g", { key: name }, 200, 100), nothing, name);
    assert.deepEqual(matchShortcut(name, { key: "t" }, 200, 100), nothing, name);
    assert.deepEqual(nextTab(null, name, 100, 0), { tab: null, pending: null }, name);
    const custom: Shortcut = {
      id: "shortcuts",
      steps: [{ key: name }],
      description: "Named key",
    };
    assert.equal(shortcutKeys(custom), name, name);
    assert.equal(isTypingTarget({ tagName: name }), false, name);
  }
  throwsPlainTypeError(() => actionFor("__proto__" as ShortcutId), "__proto__");
  assert.equal((Object.prototype as Record<string, unknown>).polluted, undefined);
});

test("repeated calls give the same answer and leave the shortcut list unchanged", () => {
  const snapshot = JSON.stringify(SHORTCUTS);
  for (let i = 0; i < 25; i += 1) {
    assert.deepEqual(matchShortcut(null, { key: "g" }, 1000, 0), { id: null, pending: "g" });
    assert.deepEqual(matchShortcut("g", { key: "w" }, 1500, 1000), { id: "work", pending: null });
    assert.deepEqual(nextTab("g", "p", 1500, 1000), { tab: "projects", pending: null });
    assert.equal(shortcutKeys(SHORTCUTS[0]!), "⌘K or Ctrl+K");
    assert.deepEqual(actionFor("shortcuts"), { type: "shortcuts" });
    assert.deepEqual(shortcutRows(SHORTCUTS), shortcutRows(SHORTCUTS));
    assert.equal(shortcutsSurface({ online: true, loading: false, error: null, shortcuts: SHORTCUTS }).kind, "many");
  }
  assert.equal(JSON.stringify(SHORTCUTS), snapshot);
});

test("a shortcut pressed while typing in a field is ignored", () => {
  const targets: unknown[] = [
    { tagName: "INPUT" },
    { tagName: "textarea" },
    { tagName: "SELECT" },
    { contentEditable: "true" },
    { contentEditable: "plaintext-only" },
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
    assert.deepEqual(
      matchShortcut("g", { key: "t" }, 200, 100, { desk: true, typing }),
      nothing,
      String(target),
    );
    assert.deepEqual(
      matchShortcut(null, { key: "k", mod: true }, 100, 0, { desk: true, typing }),
      { id: "search", pending: null },
      String(target),
    );
  }
  assert.equal(isTypingTarget({ tagName: "BUTTON" }), false);
  assert.deepEqual(matchShortcut(null, { key: "?" }, 100, 0, { desk: true, typing: false }), {
    id: "shortcuts",
    pending: null,
  });
});

test("keys held with Ctrl, Alt or Command are left to the browser except search", () => {
  for (const key of ["g", "t", "c", "p", "w", "?", "x", "a"]) {
    assert.deepEqual(matchShortcut(null, { key, mod: true }, 100, 0), nothing, key);
  }
  assert.deepEqual(matchShortcut(null, { key: "k", mod: true }, 100, 0), {
    id: "search",
    pending: null,
  });
  assert.deepEqual(matchShortcut(null, { key: "K", mod: true }, 100, 0), {
    id: "search",
    pending: null,
  });
  for (const key of ["g", "t", "?", "k", "K"]) {
    assert.deepEqual(matchShortcut(null, { key, alt: true }, 100, 0), nothing, key);
  }
  assert.deepEqual(matchShortcut(null, { key: "k", mod: true, alt: true }, 100, 0), nothing);
  assert.deepEqual(matchShortcut("g", { key: "t", mod: true }, 200, 100), nothing);
});

test("a layout where ? needs Shift still matches when the browser reports the question mark key", () => {
  const shifted = { key: "?", shift: true } as unknown as KeyPress;
  assert.deepEqual(matchShortcut(null, shifted, 100, 0, { desk: true }), {
    id: "shortcuts",
    pending: null,
  });
  assert.deepEqual(nextTab(null, "?", 100, 0), { tab: null, pending: null });
  assert.deepEqual(matchShortcut(null, shifted, 100, 0, { desk: false }), nothing);
  assert.deepEqual(matchShortcut(null, shifted, 100, 0, { desk: true, typing: true }), nothing);
});

// Fault: a key held down sent repeated keydown events that fired the shortcut again and again.
test("a key held down does not fire a shortcut again on repeated key presses", () => {
  assert.deepEqual(matchShortcut(null, { key: "?", repeat: true }, 100, 0), nothing);
  assert.deepEqual(matchShortcut(null, { key: "k", mod: true, repeat: true }, 100, 0), nothing);
  assert.deepEqual(matchShortcut(null, { key: "?", repeat: false }, 100, 0), {
    id: "shortcuts",
    pending: null,
  });

  const first = matchShortcut(null, { key: "g" }, 100, 0);
  assert.deepEqual(first, { id: null, pending: "g" });
  assert.deepEqual(matchShortcut("g", { key: "g", repeat: true }, 200, 100), {
    id: null,
    pending: "g",
  });
  assert.deepEqual(matchShortcut("g", { key: "t" }, 300, 100), { id: "today", pending: null });
});

test("very long key text is handled without throwing or changing the list", () => {
  const before = JSON.stringify(SHORTCUTS);
  const long = "k".repeat(100_000);
  assert.deepEqual(matchShortcut(null, { key: long }, 100, 0), nothing);
  assert.deepEqual(matchShortcut("g", { key: long }, 200, 100), nothing);
  assert.equal(shortcutKeys({ id: "shortcuts", steps: [{ key: long }], description: "Long" }), long);
  assert.equal(JSON.stringify(SHORTCUTS), before);
});

// Fault: applyChoice painted an unknown stored choice straight into the page instead of falling back to System.
test("a stored theme that is not Light, Dark or System falls back to System", () => {
  for (const bad of ["sepia", "", "LIGHT", "Dark", "toString", "__proto__", "x".repeat(10_000)]) {
    doc.documentElement.setAttribute("data-theme-choice", bad);
    assert.equal(theme.readChoice(), "system", bad);
  }
  for (const good of ["system", "light", "dark"] as const) {
    doc.documentElement.setAttribute("data-theme-choice", good);
    assert.equal(theme.readChoice(), good, good);
  }

  media.setDark(true);
  assert.doesNotThrow(() => theme.applyChoice("sepia" as ThemeChoice));
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "system");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.meta.getAttribute("content"), "#121212");
  assert.equal(storage.items.get("agnti.theme"), "system");
});

test("storage that refuses still lets the theme be applied and read", () => {
  setGlobal("localStorage", makeThrowingStorage());
  assert.doesNotThrow(() => theme.applyChoice("dark"));
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "dark");
  assert.equal(doc.meta.getAttribute("content"), "#121212");
  assert.equal(theme.readChoice(), "dark");

  setGlobal("localStorage", undefined);
  assert.doesNotThrow(() => theme.applyChoice("light"));
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "light");
  assert.equal(doc.meta.getAttribute("content"), "#FFFFFF");
});

test("the system changing its theme while the app is open repaints only while System is chosen", () => {
  media.setDark(false);
  theme.applyChoice("light");
  const stop = theme.followSystem();
  assert.equal(media.listenerCount(), 1);

  media.setDark(true);
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "light");
  assert.equal(doc.meta.getAttribute("content"), "#FFFFFF");

  theme.applyChoice("system");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "system");
  assert.equal(doc.meta.getAttribute("content"), "#121212");

  media.setDark(false);
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "system");
  assert.equal(doc.meta.getAttribute("content"), "#FFFFFF");

  stop();
  stop();
  assert.equal(media.listenerCount(), 0);
  media.setDark(true);
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
});

test("repeated theme reads and applies give the same answer and a missing meta tag is safe", () => {
  doc.querySelectorAll = () => [];
  for (let i = 0; i < 20; i += 1) {
    assert.doesNotThrow(() => theme.applyChoice("dark"));
    assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
    assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "dark");
    assert.equal(theme.readChoice(), "dark");
  }
  assert.doesNotThrow(() => theme.applyChoice("system"));
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
  assert.equal(theme.readChoice(), "system");
});
