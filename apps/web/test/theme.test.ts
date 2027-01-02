import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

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
let theme: typeof import("../src/theme.ts");

function installGlobals(): void {
  media = makeMedia(false);
  doc = makeDocument();
  storage = makeStorage();

  setGlobal("window", {
    matchMedia(query: string): FakeMedia {
      assert.equal(query, SYSTEM);
      return media;
    },
  });
  setGlobal("document", doc);
  setGlobal("localStorage", storage);
}

before(async () => {
  installGlobals();
  theme = await import("../src/theme.ts");
});

beforeEach(() => {
  installGlobals();
});

after(() => {
  restoreGlobals();
});

test("readChoice returns system when nothing is stored", () => {
  assert.equal(theme.readChoice(), "system");
});

test("readChoice returns each stored choice", () => {
  for (const choice of ["system", "light", "dark"] as const) {
    doc.documentElement.setAttribute("data-theme-choice", choice);
    assert.equal(theme.readChoice(), choice);
  }
});

test("readChoice falls back to system for a bad value", () => {
  doc.documentElement.setAttribute("data-theme-choice", "sepia");
  assert.equal(theme.readChoice(), "system");
});

test("readChoice still reads the choice when localStorage throws", () => {
  setGlobal("localStorage", makeThrowingStorage());
  doc.documentElement.setAttribute("data-theme-choice", "dark");
  assert.equal(theme.readChoice(), "dark");
});

test("applyChoice sets the light theme", () => {
  media.setDark(true);
  theme.applyChoice("light");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "light");
  assert.equal(doc.meta.getAttribute("content"), "#FDFCFB");
  assert.equal(storage.items.get("agnti.theme"), "light");
});

test("applyChoice sets the dark theme", () => {
  media.setDark(false);
  theme.applyChoice("dark");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "dark");
  assert.equal(doc.meta.getAttribute("content"), "#171615");
  assert.equal(storage.items.get("agnti.theme"), "dark");
});

test("applyChoice sets the system theme from the media match", () => {
  media.setDark(false);
  theme.applyChoice("system");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "system");
  assert.equal(doc.meta.getAttribute("content"), "#FDFCFB");
  assert.equal(storage.items.get("agnti.theme"), "system");

  media.setDark(true);
  theme.applyChoice("system");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "system");
  assert.equal(doc.meta.getAttribute("content"), "#171615");
  assert.equal(storage.items.get("agnti.theme"), "system");
});

test("applyChoice still paints when localStorage throws", () => {
  setGlobal("localStorage", makeThrowingStorage());
  assert.doesNotThrow(() => theme.applyChoice("dark"));
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "dark");
  assert.equal(doc.meta.getAttribute("content"), "#171615");
});

test("followSystem reacts to a media change and its stop function stops it", () => {
  media.setDark(false);
  theme.applyChoice("system");
  assert.equal(doc.documentElement.getAttribute("data-theme"), "light");

  const stop = theme.followSystem();
  assert.equal(media.listenerCount(), 1);

  media.setDark(true);
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "system");
  assert.equal(doc.meta.getAttribute("content"), "#171615");

  stop();
  assert.equal(media.listenerCount(), 0);

  media.setDark(false);
  assert.equal(doc.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(doc.documentElement.getAttribute("data-theme-choice"), "system");
  assert.equal(doc.meta.getAttribute("content"), "#171615");
});
