// The questions an empty Chat offers from the record: their reply reader and designed states.
// No React here, so the rules can be tested on their own.
import { signedOut } from "./signed-out.ts";
import { putInRows } from "./first-day-model.ts";
import type { FirstDayRow } from "./first-day-model.ts";

export interface ChatSuggestion {
  text: string;
  about: string;
}

export const CHAT_SUGGESTIONS_LINE = "Ask about your notes";
export const CHAT_SUGGESTIONS_MAX = 4;
export const CHAT_SUGGESTIONS_LOADING_LABEL = "Loading questions about your record";
export const CHAT_SUGGESTIONS_ERROR_LINE = "Couldn't load questions from your record.";
export const CHAT_SUGGESTIONS_RETRY_LABEL = "Try again";
export const CHAT_EMPTY_RECORD_LINE = "AGNTI knows nothing about your work yet. These are ways to tell it.";

/** Offered first about everything: it needs no name, and it is what most people come for. */
export const CHAT_FIRST_QUESTION: ChatSuggestion = { text: "What needs me this week?", about: "Everything" };
export const withFirstQuestion = (from: readonly ChatSuggestion[]): ChatSuggestion[] =>
  (from.length === 0 ? [] : [CHAT_FIRST_QUESTION, ...from].slice(0, CHAT_SUGGESTIONS_MAX));

/** The start's own rows, so Chat offers the same three ways to put something in. */
export type ChatRecordRow = FirstDayRow;

export type ChatRecordGuide =
  | { kind: "empty"; line: string; rows: ChatRecordRow[] }
  | { kind: "items" }
  | { kind: "unknown" };

/** The state of a Chat with nothing said yet: an empty record offers the start's rows, a record with items does not. */
export function chatRecordGuide(record: unknown): ChatRecordGuide {
  if (record === "empty") {
    return {
      kind: "empty",
      line: CHAT_EMPTY_RECORD_LINE,
      rows: putInRows(),
    };
  }
  if (record === "items") return { kind: "items" };
  return { kind: "unknown" };
}
export const CHAT_SUGGESTIONS_OFFLINE_LINE =
  "Questions from your record can't be loaded until you're back online.";
export const CHAT_SUGGESTIONS_OFFLINE_WHY = "You're offline";

type AnyRecord = Record<string, unknown>;

function isObject(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(value: AnyRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function safeSuggestion(value: unknown): ChatSuggestion | null {
  if (!isObject(value)) return null;
  if (!own(value, "text") || !own(value, "about")) return null;
  const text = value.text;
  const about = value.about;
  if (typeof text !== "string" || text.trim() === "") return null;
  if (typeof about !== "string" || about.trim() === "") return null;
  return { text, about };
}

/** Reads GET /api/chat/suggestions, keeping at most four valid suggestions. */
export function parseChatSuggestions(value: unknown): ChatSuggestion[] | null {
  if (!isObject(value) || !own(value, "suggestions")) return null;
  const raw = value.suggestions;
  if (!Array.isArray(raw)) return null;
  const suggestions: ChatSuggestion[] = [];
  const count = Math.min(raw.length, CHAT_SUGGESTIONS_MAX);
  for (let i = 0; i < count; i += 1) {
    const suggestion = safeSuggestion(raw[i]);
    if (suggestion === null) return null;
    suggestions.push(suggestion);
  }
  return suggestions;
}

export type ChatSuggestionsStatus =
  | { kind: "ready"; suggestions: ChatSuggestion[] }
  | { kind: "error"; reason: string };

function positiveProject(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** GETs /api/chat/suggestions, narrowed to a project when a positive whole number is given; any failure gives the plain error reason. Never throws. */
export function fetchChatSuggestions(fetchFn?: typeof fetch): Promise<ChatSuggestionsStatus>;
export function fetchChatSuggestions(
  project?: number | null,
  fetchFn?: typeof fetch,
): Promise<ChatSuggestionsStatus>;
export async function fetchChatSuggestions(
  project?: number | null | typeof fetch,
  fetchFn: typeof fetch = fetch,
): Promise<ChatSuggestionsStatus> {
  try {
    const only = typeof project === "function" ? null : positiveProject(project);
    const target = typeof project === "function" ? project : fetchFn;
    const path = only === null ? "/api/chat/suggestions" : `/api/chat/suggestions?project=${only}`;
    const res = await target(path, {
      method: "GET",
      credentials: "same-origin",
    });
    if (res.status === 401) signedOut();
    if (res.status !== 200) return { kind: "error", reason: CHAT_SUGGESTIONS_ERROR_LINE };
    const body: unknown = await res.json();
    const suggestions = parseChatSuggestions(body);
    if (suggestions === null) return { kind: "error", reason: CHAT_SUGGESTIONS_ERROR_LINE };
    return { kind: "ready", suggestions };
  } catch {
    return { kind: "error", reason: CHAT_SUGGESTIONS_ERROR_LINE };
  }
}

export interface ChatSuggestionsSurfaceInput {
  online: boolean;
  loading?: boolean;
  error?: string | null;
  suggestions?: ChatSuggestion[] | null;
}

export type ChatSuggestionsSurface =
  | { kind: "offline"; line: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; line: string; retry: string }
  | {
      kind: "empty";
      line: string;
      rows: ChatRecordRow[];
    }
  | { kind: "one"; line: string; suggestions: ChatSuggestion[] }
  | { kind: "many"; line: string; suggestions: ChatSuggestion[] };

/** Which designed state the suggestions block under an empty Chat is in for any input. */
export function chatSuggestionsSurface(
  input: ChatSuggestionsSurfaceInput,
): ChatSuggestionsSurface {
  const value: unknown = input;
  if (!isObject(value)) {
    return {
      kind: "error",
      line: CHAT_SUGGESTIONS_ERROR_LINE,
      retry: CHAT_SUGGESTIONS_RETRY_LABEL,
    };
  }
  if (value.online !== true) {
    return {
      kind: "offline",
      line: CHAT_SUGGESTIONS_OFFLINE_LINE,
      why: CHAT_SUGGESTIONS_OFFLINE_WHY,
    };
  }
  const error = value.error;
  if (typeof error === "string" && error.trim() !== "") {
    return {
      kind: "error",
      line: error.trim(),
      retry: CHAT_SUGGESTIONS_RETRY_LABEL,
    };
  }
  const raw = value.suggestions;
  if (Boolean(value.loading) || raw === null || raw === undefined) {
    return { kind: "loading", label: CHAT_SUGGESTIONS_LOADING_LABEL };
  }
  if (!Array.isArray(raw)) {
    return {
      kind: "error",
      line: CHAT_SUGGESTIONS_ERROR_LINE,
      retry: CHAT_SUGGESTIONS_RETRY_LABEL,
    };
  }
  const suggestions: ChatSuggestion[] = [];
  for (const entry of raw.slice(0, CHAT_SUGGESTIONS_MAX)) {
    const suggestion = safeSuggestion(entry);
    if (suggestion !== null) suggestions.push(suggestion);
  }
  if (suggestions.length === 0) {
    const guide = chatRecordGuide("empty");
    return {
      kind: "empty",
      line: CHAT_EMPTY_RECORD_LINE,
      rows: guide.kind === "empty" ? guide.rows : [],
    };
  }
  return suggestions.length === 1
    ? { kind: "one", line: CHAT_SUGGESTIONS_LINE, suggestions }
    : { kind: "many", line: CHAT_SUGGESTIONS_LINE, suggestions };
}

/** Another name for the same surface reader. */
export const suggestionsSurface = chatSuggestionsSurface;
