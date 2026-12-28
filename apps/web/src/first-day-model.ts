// T26-05: the Start here group Today shows until a new record has its first things set up.
// T65-01: the steps now say which are done and which one comes next.
// T65-02: the welcome shows progress, then one calm line before it goes.
// T66-40: the optional passkey row says so, apart from the three the count includes.
// T66-60: the group names itself and its count, so it never reads as System's set-up checklist.
import { readDeviceItem, writeDeviceItem } from "./device-store.ts";
import type { DeviceStore } from "./device-store.ts";
import { chatStore } from "./chat-store.ts";

export const FIRST_DAY_TITLE = "Start here";
export const FIRST_DAY_OPTIONAL_LABEL = "Optional";
export const FIRST_DAY_LINE = "These are the first things to try in AGNTI. They are a short list of their own.";
export const FIRST_DAY_SETUP_LINE = "Setting up the machine AGNTI runs on is a separate list, kept in System.";
export const FIRST_DAY_SETUP_LABEL = "Open the set-up checklist";
/** The command that loads a pack; the server lists packs and has nothing that loads one. */
export const SAMPLE_PROJECT_COMMAND = "node apps/server/src/packs/cli.ts";
export const SAMPLE_PROJECT_LINE =
  "Made-up notes to try things with. They are loaded with a command on the Record machine, not from this screen. "
  + `The command is ${SAMPLE_PROJECT_COMMAND} and this row opens the instructions.`;

export type FirstDayAction = "capture" | "chat" | "packs" | "passkey";

export interface FirstDayRow {
  key: "first-note" | "sample-pack" | "first-question" | "passkey";
  title: string;
  go: FirstDayAction;
  done: boolean;
  next: boolean;
  line?: string;
  /** The passkey step is worth doing but not counted as required. */
  optional?: boolean;
}

/** What the server has reported. A missing fact is unknown, so its step is not done. */
export interface FirstDayFacts {
  hasNotes?: boolean | null;
  hasAddedNotes?: boolean | null;
  hasPacks?: boolean | null;
  hasQuestions?: boolean | null;
  hasAsked?: boolean | null;
  hasPasskey?: boolean | null;
}

/**
 * Reads a GET /api/first-day reply. Both booleans must be there; anything else
 * gives null so the first-day steps are left exactly as they were.
 */
export function firstDayFactsFromReply(value: unknown): FirstDayFacts | null {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (!Object.hasOwn(record, "hasAddedNotes") || !Object.hasOwn(record, "hasPasskey")) return null;
    const hasAddedNotes = record.hasAddedNotes;
    const hasPasskey = record.hasPasskey;
    if (typeof hasAddedNotes !== "boolean" || typeof hasPasskey !== "boolean") return null;
    return { hasAddedNotes, hasPasskey };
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

interface FirstDayStep {
  key: FirstDayRow["key"];
  title: string;
  go: FirstDayAction;
  line?: string;
  optional?: boolean;
  facts: readonly (keyof FirstDayFacts)[];
}

const FIRST_NOTE: FirstDayStep = {
  key: "first-note",
  title: "Add your first note",
  go: "capture",
  facts: ["hasNotes", "hasAddedNotes"],
};

const SAMPLE_PROJECT: FirstDayStep = {
  key: "sample-pack",
  title: "Load the sample project",
  go: "packs",
  line: SAMPLE_PROJECT_LINE,
  facts: ["hasPacks"],
};

const FIRST_QUESTION: FirstDayStep = {
  key: "first-question",
  title: "Ask a question",
  go: "chat",
  facts: ["hasQuestions", "hasAsked"],
};

const PASSKEY: FirstDayStep = {
  key: "passkey",
  title: "Set up Face ID or Touch ID",
  go: "passkey",
  optional: true,
  facts: ["hasPasskey"],
};

const THREE_STEPS: readonly FirstDayStep[] = [FIRST_NOTE, SAMPLE_PROJECT, FIRST_QUESTION];
const ALL_STEPS: readonly FirstDayStep[] = [...THREE_STEPS, PASSKEY];

/** Reject null or undefined with a TypeError, and leave other non-objects with no facts. */
function readable(facts: FirstDayFacts): boolean {
  if (facts === null || facts === undefined) Object.hasOwn(facts, "hasNotes");
  return typeof facts === "object" && !Array.isArray(facts);
}

function isDone(facts: FirstDayFacts, names: readonly (keyof FirstDayFacts)[]): boolean {
  return names.some((name) => Object.hasOwn(facts, name) && facts[name] === true);
}

/** True when the first three steps are done; the passkey step is not required. */
export function firstDayFinished(facts: FirstDayFacts): boolean {
  if (!readable(facts)) return false;
  return THREE_STEPS.every((step) => isDone(facts, step.facts));
}

/** Rows in the order to do them, with the first step that is not done marked next. */
export function firstDayRows(facts: FirstDayFacts): FirstDayRow[] {
  if (!readable(facts)) return [];

  // Older callers that pass only the pack fact still get the single original row.
  const ownKeys = Object.keys(facts);
  if (ownKeys.length === 1 && ownKeys[0] === "hasPacks" && facts.hasPacks === false) {
    return [{
      key: "sample-pack",
      title: "Load the sample pack",
      go: "packs",
      done: false,
      next: true,
      line: SAMPLE_PROJECT_LINE,
    }];
  }

  const rows: FirstDayRow[] = ALL_STEPS.map((step) => ({
    key: step.key,
    title: step.title,
    go: step.go,
    done: isDone(facts, step.facts),
    next: false,
    ...(step.line === undefined ? {} : { line: step.line }),
    ...(step.optional ? { optional: true } : {}),
  }));
  const nextIndex = rows.findIndex((row) => !row.done);
  if (nextIndex >= 0) rows[nextIndex].next = true;
  return rows;
}

export const FIRST_DAY_COUNT = 3;
export const FIRST_DAY_DONE_LINE = "The first steps are done. Today will show what needs you.";
export const FIRST_DAY_HIDE_LABEL = "Hide";
export const FIRST_DAY_KEPT_KEY = "agnti.first-day.v1";
export const FIRST_DAY_HIDDEN = "hidden";

export type FirstDayWelcome = "rows" | "done" | "hidden";

/** How many of the three steps are done; the passkey step does not count. */
export function firstDayDone(facts: FirstDayFacts): number {
  if (!readable(facts)) return 0;
  return THREE_STEPS.filter((step) => isDone(facts, step.facts)).length;
}

/** The progress line above the rows, naming what it counts: "1 of 3 first steps done". */
export function firstDayProgress(facts: FirstDayFacts): string {
  return `${firstDayDone(facts)} of ${FIRST_DAY_COUNT} first steps done`;
}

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
 * day the three steps finished, or nothing once hidden or the next day.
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
