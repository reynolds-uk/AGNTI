// Keeps the last good answer for each read-only screen on this device.
// No React here; the pure bookkeeping lives in last-good-model.ts.
import {
  LAST_GOOD_KEY,
  createLastGoodStore,
  lastGoodKey,
} from "./last-good-model.ts";
import type {
  LastGoodEntry,
  LastGoodKind,
  LastGoodStorage,
} from "./last-good-model.ts";
import { onSignedOut } from "./signed-out.ts";

export * from "./last-good-model.ts";

function deviceStorage(): LastGoodStorage | null {
  try {
    let found: unknown;
    if (typeof window === "undefined") {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
      if (!descriptor || !("value" in descriptor)) return null;
      found = descriptor.value;
    } else {
      found = (globalThis as { localStorage?: unknown }).localStorage;
    }
    if (!found || typeof found !== "object") return null;
    const store = found as Partial<LastGoodStorage>;
    if (typeof store.getItem !== "function" || typeof store.setItem !== "function"
      || typeof store.removeItem !== "function") {
      return null;
    }
    store.getItem.call(store, LAST_GOOD_KEY);
    return store as LastGoodStorage;
  } catch {
    return null;
  }
}

export const lastGood = createLastGoodStore(deviceStorage());

export function readLastGood(kind: LastGoodKind, id?: number | string): LastGoodEntry | null {
  const key = lastGoodKey(kind, id);
  return key === null ? null : lastGood.read(key);
}

export function keepLastGood(
  kind: LastGoodKind,
  data: unknown,
  id?: number | string,
  savedAt?: number,
): LastGoodEntry | null {
  const key = lastGoodKey(kind, id);
  return key === null ? null : lastGood.keep(key, data, savedAt);
}

export function clearLastGood(): void {
  lastGood.clear();
}

onSignedOut(() => {
  lastGood.clear();
});
