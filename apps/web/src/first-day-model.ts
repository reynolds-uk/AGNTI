// The start: what a new record offers first on Today, which of it is done, and when it leaves.
// Three ways to put something in (a note, notes you have, the sample), then a question.
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import type { DeviceStore } from "./device-store.ts";
import { chatStore } from "./chat-store.ts";
import { SAMPLE_LINE, SAMPLE_TITLE } from "./sample-model.ts";
import {
  START_ASK_LINE,
  START_ASK_TITLE,
  START_BRING_IN_LINE,
  START_BRING_IN_TITLE,
  START_NOTE_LINE,
  START_NOTE_TITLE,
  START_NO_MODEL_LINE,
} from "./start-words.ts";

/** Over the rows once something is kept; until then the welcome stands in its place. */
export const FIRST_DAY_TITLE = "Start here";
export const FIRST_DAY_WELCOME = "Welcome to AGNTI";
export const FIRST_DAY_LINE =
  "AGNTI keeps your notes, facts, decisions and promises on a machine you own, and AI can answer your questions from them.";
export const FIRST_DAY_OPTIONAL_LABEL = "Optional";

export type FirstDayAction = "capture" | "bring-in" | "sample" | "chat" | "system" | "passkey" | "calendar";
export type FirstDayKey = "first-note" | "bring-in" | "sample" | "first-question" | "passkey" | "calendar";

export interface FirstDayRow {
  key: FirstDayKey;
  title: string;
  /** What pressing the row does, or null while that is not known yet. */
  go: FirstDayAction | null;
  done: boolean;
  line?: string;
  /** Worth doing, and never waited for. */
  optional?: boolean;
}

/** What the server has reported. A missing fact is unknown, so its step is not done. */
export interface FirstDayFacts {
  hasAddedNotes?: boolean | null;
  hasBroughtNotes?: boolean | null;
  /** The sample was loaded, whether or not it has been taken out since. */
  hasSample?: boolean | null;
  hasAsked?: boolean | null;
  hasPasskey?: boolean | null;
  /** A calendar is connected. Left out while that is not known. */
  hasCalendar?: boolean | null;
}

/** What this device knows about itself: whether a chat model answers, and whether it can use a passkey. */
export interface FirstDayAbilities {
  canAsk?: boolean | null;
  canUsePasskey?: boolean | null;
}

/**
 * Reads a GET /api/first-day reply. The two oldest facts must be there; anything else
 * gives null so the first steps are left exactly as they were.
 */
export function firstDayFactsFromReply(value: unknown): FirstDayFacts | null {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (!Object.hasOwn(record, "hasAddedNotes") || !Object.hasOwn(record, "hasPasskey")) return null;
    const { hasAddedNotes, hasPasskey, hasBroughtNotes, hasSample } = record;
    if (typeof hasAddedNotes !== "boolean" || typeof hasPasskey !== "boolean") return null;
    return {
      hasAddedNotes,
      hasPasskey,
      ...(typeof hasBroughtNotes === "boolean" ? { hasBroughtNotes } : {}),
      ...(typeof hasSample === "boolean" ? { hasSample } : {}),
    };
  } catch {
    return null;
  }
}

function isKeptQuestion(turn: unknown): boolean {
  if (typeof turn !== "object" || turn === null || Array.isArray(turn)) return false;
  const record = turn as Record<string, unknown>;
  return record.asked === true && record.state === "kept";
}

/**
 * True when the conversation kept on this device has at least one question in it.
 * The server keeps no list of questions; Chat keeps its turns on this device only.
 */
export function deviceAskedQuestion(conversation: unknown = chatStore.get()): boolean {
  try {
    const said = Array.isArray(conversation)
      ? conversation
      : typeof conversation === "object" && conversation !== null
        ? (conversation as { said?: unknown }).said
        : null;
    return Array.isArray(said) && said.some(isKeptQuestion);
  } catch {
    return false;
  }
}

/** Reject null or undefined with a TypeError, and leave other non-objects with no facts. */
function readable(facts: FirstDayFacts): boolean {
  if (facts === null || facts === undefined) Object.hasOwn(facts, "hasAddedNotes");
  return typeof facts === "object" && !Array.isArray(facts);
}

function isYes(facts: FirstDayFacts, name: keyof FirstDayFacts): boolean {
  return Object.hasOwn(facts, name) && facts[name] === true;
}

/** True once the record holds something of the person's own, kept or brought in, and a question was asked. */
export function firstDayFinished(facts: FirstDayFacts): boolean {
  if (!readable(facts)) return false;
  return (isYes(facts, "hasAddedNotes") || isYes(facts, "hasBroughtNotes")) && isYes(facts, "hasAsked");
}

/** True while nothing at all has been done, when the start is a welcome. */
export function firstDayUntouched(facts: FirstDayFacts): boolean {
  return readable(facts)
    && !(["hasAddedNotes", "hasBroughtNotes", "hasSample", "hasAsked"] as const).some((name) => isYes(facts, name));
}

/** The three ways to put something in, in the order a person would want them. */
export function putInRows(facts: FirstDayFacts = {}): FirstDayRow[] {
  return [
    { key: "bring-in", title: START_BRING_IN_TITLE, line: START_BRING_IN_LINE, go: "bring-in", done: isYes(facts, "hasBroughtNotes") },
    { key: "first-note", title: START_NOTE_TITLE, line: START_NOTE_LINE, go: "capture", done: isYes(facts, "hasAddedNotes") },
    { key: "sample", title: SAMPLE_TITLE, line: SAMPLE_LINE, go: "sample", done: isYes(facts, "hasSample") },
  ];
}

/** Everything the start offers. A question is offered as doable only when a chat model answers. */
export function firstDayRows(facts: FirstDayFacts, { canAsk = null, canUsePasskey = null }: FirstDayAbilities = {}): FirstDayRow[] {
  if (!readable(facts)) return [];
  const hasPasskey = isYes(facts, "hasPasskey");
  return [
    ...putInRows(facts),
    {
      key: "first-question",
      title: START_ASK_TITLE,
      ...(canAsk === null ? {} : { line: canAsk ? START_ASK_LINE : START_NO_MODEL_LINE }),
      go: canAsk === null ? null : canAsk ? "chat" : "system",
      done: isYes(facts, "hasAsked"),
    },
    ...(canUsePasskey === true || hasPasskey
      ? [{ key: "passkey" as const, title: "Set up Face ID or Touch ID", go: "passkey" as const, done: hasPasskey, optional: true }]
      : []),
    ...(typeof facts.hasCalendar === "boolean"
      ? [{ key: "calendar" as const, title: "Connect your mail and calendar", go: "calendar" as const, done: facts.hasCalendar, optional: true }]
      : []),
  ];
}

export const FIRST_DAY_DONE_LINE = "The first steps are done. Today will show what needs you.";
export const FIRST_DAY_HIDE_LABEL = "Hide";
export const FIRST_DAY_KEPT_KEY = "agnti.first-day.v1";
export const FIRST_DAY_HIDDEN = "hidden";

export type FirstDayWelcome = "rows" | "done" | "hidden";

function dayKey(now: Date): string {
  const day = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

function isDayKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/**
 * What the welcome shows on this device: the rows, the calm done line on the
 * day the start finished, or nothing once hidden or the next day.
 */
export function firstDayWelcome(
  facts: FirstDayFacts,
  kept: unknown = null,
  now: Date = new Date(),
): FirstDayWelcome {
  const stored = typeof kept === "string" ? kept.trim() : "";
  if (stored === FIRST_DAY_HIDDEN) return "hidden";
  const today = dayKey(now);
  if (isDayKey(stored) && stored < today) return "hidden";
  return firstDayFinished(facts) ? "done" : "rows";
}

/** What this device remembers about the welcome, best effort. */
export function readFirstDayKept(store?: DeviceStore | null): string | null {
  return readDeviceItem(FIRST_DAY_KEPT_KEY, store);
}

/** Hide the welcome on this device for good. */
export function writeFirstDayHidden(store?: DeviceStore | null): void {
  writeDeviceItem(FIRST_DAY_KEPT_KEY, FIRST_DAY_HIDDEN, store);
}

/** Remember the day the calmer done line was shown, so it goes the next day. */
export function rememberFirstDayDone(now: Date = new Date(), store?: DeviceStore | null): void {
  const kept = readDeviceItem(FIRST_DAY_KEPT_KEY, store);
  if (kept === FIRST_DAY_HIDDEN || isDayKey(kept)) return;
  writeDeviceItem(FIRST_DAY_KEPT_KEY, dayKey(now), store);
}
