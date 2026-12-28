// The questions an empty Chat offers from the record: their reply reader and designed states.
// No React here, so the rules can be tested on their own.
import { signedOut } from "./signed-out.ts";

export interface ChatSuggestion {
  text: string;
  about: string;
}

export const CHAT_SUGGESTIONS_LINE = "Ask about your record";
export const CHAT_SUGGESTIONS_MAX = 4;
export const CHAT_SUGGESTIONS_LOADING_LABEL = "Loading questions about your record";
export const CHAT_SUGGESTIONS_ERROR_LINE = "Couldn't load questions from your record.";
export const CHAT_SUGGESTIONS_RETRY_LABEL = "Try again";
export const CHAT_SUGGESTIONS_PROJECTS_LABEL = "Projects";
export const CHAT_SUGGESTIONS_PROJECTS_HREF = "/projects";
export const CHAT_SUGGESTIONS_NONE_BEFORE = "Keep a note in Chat, or open ";
export const CHAT_SUGGESTIONS_NONE_AFTER =
  " to add a project and see questions about your record.";
export const CHAT_SUGGESTIONS_NONE_LINE =
  `${CHAT_SUGGESTIONS_NONE_BEFORE}${CHAT_SUGGESTIONS_PROJECTS_LABEL}${CHAT_SUGGESTIONS_NONE_AFTER}`;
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

/** GETs /api/chat/suggestions and returns its list; any failure gives the plain error reason. Never throws. */
export async function fetchChatSuggestions(
  fetchFn: typeof fetch = fetch,
): Promise<ChatSuggestionsStatus> {
  try {
    const res = await fetchFn("/api/chat/suggestions", {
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
      before: string;
      linkLabel: string;
      linkHref: string;
      after: string;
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
    return {
      kind: "empty",
      line: CHAT_SUGGESTIONS_NONE_LINE,
      before: CHAT_SUGGESTIONS_NONE_BEFORE,
      linkLabel: CHAT_SUGGESTIONS_PROJECTS_LABEL,
      linkHref: CHAT_SUGGESTIONS_PROJECTS_HREF,
      after: CHAT_SUGGESTIONS_NONE_AFTER,
    };
  }
  return suggestions.length === 1
    ? { kind: "one", line: CHAT_SUGGESTIONS_LINE, suggestions }
    : { kind: "many", line: CHAT_SUGGESTIONS_LINE, suggestions };
}

/** Another name for the same surface reader. */
export const suggestionsSurface = chatSuggestionsSurface;
