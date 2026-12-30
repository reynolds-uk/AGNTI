// The last good answer kept for each read-only screen: pure logic with no browser or storage globals.
import { clock } from "./dates.ts";

export const LAST_GOOD_KEY = "agnti.last-good.v1";
export const LAST_GOOD_MAX_CHARS = 200_000;
export const CONFIDENTIAL_ITEM_TEXT = "A confidential item";
export const LAST_GOOD_OFFLINE_WORDS = "You are offline.";

export type LastGoodKind = "today" | "work" | "projects" | "project" | "item";
export type LastGoodKey = "today" | "work" | "projects" | `project:${number}` | `item:${number}`;

export interface LastGoodEntry {
  key: LastGoodKey;
  savedAt: number;
  data: unknown;
}

export type LastGoodBook = Record<string, LastGoodEntry>;

export interface LastGoodStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LastGoodStoreOptions {
  now?: () => number;
  maxChars?: number;
}

export interface LastGoodStore {
  read(key: string): LastGoodEntry | null;
  keep(key: string, data: unknown, savedAt?: number): LastGoodEntry | null;
  clear(): void;
  clearKey(key: string): void;
  snapshot(): LastGoodBook;
}

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isPlainNumberOrInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function positiveId(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 1 ? value : null;
  }
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 1 ? n : null;
  }
  return null;
}

/** The key for one read-only screen, or null for anything else. */
export function lastGoodKey(kind: unknown, id?: unknown): LastGoodKey | null {
  if (kind === "today" || kind === "work" || kind === "projects") return kind;
  if (kind !== "project" && kind !== "item") return null;
  const n = positiveId(id);
  return n === null ? null : `${kind}:${n}`;
}

/** True only for keys of the read-only screens this model keeps. */
export function isLastGoodKey(value: unknown): value is LastGoodKey {
  if (typeof value !== "string") return false;
  if (value === "today" || value === "work" || value === "projects") return true;
  return /^(?:project|item):[1-9]\d*$/.test(value);
}

function putOwn(target: AnyRecord, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

function scrubValue(
  value: unknown,
  active: WeakSet<object>,
  done: WeakMap<object, unknown>,
): unknown {
  if (Array.isArray(value)) {
    if (active.has(value)) return null;
    const known = done.get(value);
    if (known !== undefined) return known;
    active.add(value);
    const out = value.map((entry) => scrubValue(entry, active, done));
    active.delete(value);
    done.set(value, out);
    return out;
  }
  if (!isRecord(value)) return value;
  if (active.has(value)) return null;
  const known = done.get(value);
  if (known !== undefined) return known;

  active.add(value);
  const childItem = isRecord(value.item) ? value.item : null;
  const confidential = value.confidential === true
    || (childItem !== null && childItem.confidential === true);
  const out: AnyRecord = {};
  for (const [key, child] of Object.entries(value)) {
    if (confidential && (key === "text" || key === "title") && typeof child === "string") {
      putOwn(out, key, key === "text" || child.trim() !== "" ? CONFIDENTIAL_ITEM_TEXT : child);
    } else if (confidential && key === "passage" && child !== null && child !== undefined) {
      putOwn(out, key, null);
    } else {
      putOwn(out, key, scrubValue(child, active, done));
    }
  }
  active.delete(value);
  done.set(value, out);
  return out;
}

/** A copy of screen data with a confidential item's text and passage replaced before it is kept. */
export function scrubLastGoodData(value: unknown): unknown {
  return scrubValue(value, new WeakSet<object>(), new WeakMap<object, unknown>());
}

/** This device has a line, and AGNTI does not answer: it may be starting again. */
export const LAST_GOOD_AWAY_WORDS = "AGNTI can't be reached.";
const why = (): string => (typeof navigator !== "undefined" && navigator.onLine === true ? LAST_GOOD_AWAY_WORDS : LAST_GOOD_OFFLINE_WORDS);

/** The quiet line under a kept answer: "As of 14:20. You are offline." */
export function staleWords(savedAt: unknown): string {
  const at = typeof savedAt === "number"
    ? new Date(savedAt)
    : typeof savedAt === "string"
      ? new Date(savedAt)
      : savedAt instanceof Date
        ? savedAt
        : null;
  const time = at !== null && Number.isFinite(at.getTime()) ? clock(at) : "";
  return time === "" ? why() : `As of ${time}. ${why()}`;
}

export const lastGoodLine = staleWords;
export const staleLine = staleWords;

const OFFLINE_FAILURES = [
  /^you're offline/i,
  /^you are offline/i,
  /can't reach agnti/i,
  /could not reach/i,
  /took too long to answer/i,
  /failed to fetch/i,
  /networkerror/i,
  /network request failed/i,
  /load failed/i,
  /request could not be sent/i,
  /unable to connect/i,
  /offline/i,
];

/** True when a read failed because the device is offline or the Record machine cannot be reached. */
export function isOfflineFailure(cause: unknown, browserOnline = true): boolean {
  if (browserOnline === false) return true;
  let message = "";
  if (cause instanceof Error) message = cause.message;
  else if (typeof cause === "string") message = cause;
  else if (typeof cause === "object" && cause !== null && "message" in cause) {
    const raw = (cause as { message?: unknown }).message;
    if (typeof raw === "string") message = raw;
  }
  const clean = message.trim();
  if (clean === "") return false;
  return OFFLINE_FAILURES.some((pattern) => pattern.test(clean));
}

function parseRaw(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  if (raw.trim() === "") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function cleanEntry(key: string, value: unknown): LastGoodEntry | null {
  if (!isLastGoodKey(key) || !isRecord(value)) return null;
  if (value.key !== key) return null;
  if (!isPlainNumberOrInteger(value.savedAt) || value.savedAt < 0) return null;
  if (!Object.hasOwn(value, "data")) return null;
  return {
    key,
    savedAt: value.savedAt,
    data: scrubLastGoodData(value.data),
  };
}

/** Read the stored book; bad JSON, unknown keys and wrong shapes are left out, and a book over the limit is ignored whole. */
export function decodeLastGood(raw: unknown): LastGoodBook {
  if (typeof raw === "string" && raw.length > LAST_GOOD_MAX_CHARS) return {};
  const parsed = parseRaw(raw);
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.entries)) return {};
  const out: LastGoodBook = {};
  for (const [key, value] of Object.entries(parsed.entries)) {
    if (!isLastGoodKey(key)) continue;
    const entry = cleanEntry(key, value);
    if (entry === null) continue;
    const serialized = encodeLastGood({ [key]: entry });
    if (serialized === null || serialized.length > LAST_GOOD_MAX_CHARS) continue;
    putOwn(out, key, entry);
  }
  return entrySize(out) <= LAST_GOOD_MAX_CHARS ? out : {};
}

/** The stored text for a book, or null when it cannot be serialized. */
export function encodeLastGood(book: LastGoodBook): string | null {
  try {
    return JSON.stringify({ version: 1, entries: book });
  } catch {
    return null;
  }
}

export function getLastGood(book: unknown, key: unknown): LastGoodEntry | null {
  if (!isLastGoodKey(key) || !isRecord(book)) return null;
  if (!Object.hasOwn(book, key)) return null;
  const entry = cleanEntry(key, book[key]);
  return entry;
}

function entrySize(book: LastGoodBook): number {
  const serialized = encodeLastGood(book);
  return serialized === null ? Number.POSITIVE_INFINITY : serialized.length;
}

/**
 * Put one answer into the book without mutating it. It is refused if it cannot fit on its own,
 * and the oldest other answers are dropped when room is needed.
 */
export function putLastGood(
  book: LastGoodBook,
  key: string,
  data: unknown,
  savedAt: number,
  maxChars: number = LAST_GOOD_MAX_CHARS,
): LastGoodBook {
  if (!isLastGoodKey(key)) return book;
  if (!isPlainNumberOrInteger(savedAt) || savedAt < 0) return book;
  if (data === undefined) return book;
  const limit = isPlainNumberOrInteger(maxChars) && maxChars > 0
    ? Math.floor(maxChars)
    : LAST_GOOD_MAX_CHARS;

  let clean: unknown;
  try {
    const text = JSON.stringify(scrubLastGoodData(data));
    if (text === undefined) return book;
    clean = JSON.parse(text);
  } catch {
    return book;
  }
  const entry: LastGoodEntry = { key, savedAt, data: clean };
  const alone: LastGoodBook = {};
  putOwn(alone, key, entry);
  const single = encodeLastGood(alone);
  if (single === null || single.length > limit) return book;

  const next: LastGoodBook = {};
  for (const [oldKey, oldValue] of Object.entries(book)) {
    if (isLastGoodKey(oldKey) && oldKey !== key) putOwn(next, oldKey, oldValue);
  }
  putOwn(next, key, entry);
  if (entrySize(next) <= limit) return next;

  const oldestFirst = Object.values(next)
    .filter((item) => item.key !== key)
    .sort((a, b) => a.savedAt - b.savedAt || a.key.localeCompare(b.key));
  let trimmed = next;
  for (const old of oldestFirst) {
    trimmed = dropLastGood(trimmed, old.key);
    if (entrySize(trimmed) <= limit) return trimmed;
  }
  return book;
}

export function dropLastGood(book: LastGoodBook, key: string): LastGoodBook {
  if (!isLastGoodKey(key) || !Object.hasOwn(book, key)) return book;
  const next: LastGoodBook = {};
  for (const [oldKey, oldValue] of Object.entries(book)) {
    if (oldKey !== key && isLastGoodKey(oldKey)) putOwn(next, oldKey, oldValue);
  }
  return next;
}

function loadBook(storage: LastGoodStorage | null): LastGoodBook {
  if (!storage) return {};
  try {
    return decodeLastGood(storage.getItem(LAST_GOOD_KEY));
  } catch {
    return {};
  }
}

/** A store over one device's storage; every storage call is best effort and never throws. */
export function createLastGoodStore(
  storage: LastGoodStorage | null,
  options: LastGoodStoreOptions = {},
): LastGoodStore {
  const requested = options.now;
  const clockFn = typeof requested === "function" ? requested : () => Date.now();
  const maxChars = isPlainNumberOrInteger(options.maxChars) && (options.maxChars as number) > 0
    ? Math.floor(options.maxChars as number)
    : LAST_GOOD_MAX_CHARS;
  let book = loadBook(storage);

  const persist = () => {
    if (!storage) return;
    try {
      const text = encodeLastGood(book);
      if (text !== null) storage.setItem(LAST_GOOD_KEY, text);
    } catch {
      // A full or blocked storage leaves the answer for this visit.
    }
  };

  return {
    read(key: string): LastGoodEntry | null {
      return getLastGood(book, key);
    },
    keep(key: string, data: unknown, savedAt?: number): LastGoodEntry | null {
      let at = savedAt;
      if (!isPlainNumberOrInteger(at)) {
        try {
          at = clockFn();
        } catch {
          at = Date.now();
        }
      }
      if (!isPlainNumberOrInteger(at)) return null;
      const next = putLastGood(book, key, data, at, maxChars);
      if (next === book) return null;
      book = next;
      persist();
      return getLastGood(book, key);
    },
    clear(): void {
      book = {};
      if (!storage) return;
      try {
        storage.removeItem(LAST_GOOD_KEY);
      } catch {
        // Nothing to clear when storage is blocked.
      }
    },
    clearKey(key: string): void {
      const next = dropLastGood(book, key);
      if (next === book) return;
      book = next;
      persist();
    },
    snapshot(): LastGoodBook {
      return book;
    },
  };
}
