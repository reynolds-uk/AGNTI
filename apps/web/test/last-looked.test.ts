import test from "node:test";
import assert from "node:assert/strict";
import { ACTIVITY_DAY_MS, LAST_LOOKED_KEY, readLastLooked, writeLastLooked } from "../src/last-looked.ts";

function memoryStore(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    values,
  };
}

const brokenStore = {
  getItem: () => { throw new Error("storage off"); },
  setItem: () => { throw new Error("storage off"); },
};

const NOW = new Date(2026, 11, 25, 12, 0, 0);

test("last looked is kept on the device and falls back to 24 hours without it", () => {
  const empty = memoryStore();
  assert.equal(readLastLooked(NOW, empty), new Date(NOW.getTime() - ACTIVITY_DAY_MS).toISOString());

  writeLastLooked(NOW, empty);
  assert.equal(empty.values.get(LAST_LOOKED_KEY), NOW.toISOString());
  assert.equal(readLastLooked(new Date(2026, 11, 26, 9, 0, 0), empty), NOW.toISOString());

  const junk = memoryStore({ [LAST_LOOKED_KEY]: "yesterday" });
  assert.equal(readLastLooked(NOW, junk), new Date(NOW.getTime() - ACTIVITY_DAY_MS).toISOString());
});

test("storage that throws never breaks reading or writing last looked", () => {
  assert.equal(readLastLooked(NOW, brokenStore), new Date(NOW.getTime() - ACTIVITY_DAY_MS).toISOString());
  assert.doesNotThrow(() => writeLastLooked(NOW, brokenStore));
});
