// The search sheet's words, view state and last search. No React here, so the rules can be tested on their own.
import { when } from "./dates.ts";
import type { Hit, Kind } from "./api.ts";

export const SEARCH_ERROR_TITLE = "Couldn't search your record";
export const SEARCH_EMPTY_TITLE = "Nothing found";
export const SEARCH_EMPTY_BODY =
  "Try fewer words, or the words you used when you said it. You can ask in Chat instead.";

const KIND_WORDS: Record<Kind, string> = {
  note: "Note",
  decision: "Decision",
  fact: "Fact",
  commitment: "Promise",
};

export function kindWords(kind: Kind): string {
  return Object.hasOwn(KIND_WORDS, kind) ? KIND_WORDS[kind] : "Note";
}

/** "1 note", "3 notes". */
export function foundWords(count: number): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return `${n} ${n === 1 ? "note" : "notes"}`;
}

export interface SearchResult {
  id: number;
  kind: Kind;
  kindWords: string;
  text: string;
  sourceTitle: string;
  saidAt: string;
}

/** What one result card shows: its kind, words, when it was said, and where it came from. */
export function resultView(hit: Hit): SearchResult {
  const item = hit.item;
  const at = new Date(item.importedAt);
  return {
    id: item.id,
    kind: item.kind,
    kindWords: kindWords(item.kind),
    text: typeof item.text === "string" ? item.text : "",
    sourceTitle: typeof item.source?.title === "string" ? item.source.title : "",
    saidAt: Number.isNaN(at.getTime()) ? "not known" : when(at),
  };
}

export interface LastSearch {
  query: string;
  hits: Hit[];
}

export interface SearchState {
  query: string;
  hits: Hit[] | null;
  loading: boolean;
  error: string | null;
}

export const SEARCH_QUERY_MAX = 200;

export type SearchAction =
  | { type: "query"; value: string }
  | { type: "start" }
  | { type: "found"; hits: Hit[] }
  | { type: "failed"; error: string };

export function initialSearchState(last: LastSearch | null = null): SearchState {
  return {
    query: last?.query ?? "",
    hits: last?.hits ?? null,
    loading: false,
    error: null,
  };
}

export function searchReducer(state: SearchState, action: SearchAction): SearchState {
  switch (action.type) {
    case "query": {
      if (typeof action.value !== "string") return state;
      return { ...state, query: [...action.value].slice(0, SEARCH_QUERY_MAX).join("") };
    }
    case "start":
      return { ...state, loading: true, error: null };
    case "found":
      return { ...state, hits: action.hits, loading: false, error: null };
    case "failed":
      return { ...state, loading: false, error: action.error };
    default:
      return state;
  }
}

export type SearchView =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string }
  | { kind: "found"; count: string; results: SearchResult[] };

export function searchView(state: SearchState): SearchView {
  if (state.loading) return { kind: "loading" };
  if (state.error !== null) return { kind: "error", title: SEARCH_ERROR_TITLE, reason: state.error };
  if (state.hits === null) return { kind: "idle" };
  if (state.hits.length === 0) return { kind: "empty", title: SEARCH_EMPTY_TITLE, body: SEARCH_EMPTY_BODY };
  return {
    kind: "found",
    count: foundWords(state.hits.length),
    results: state.hits.map(resultView),
  };
}

type SearchStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "agnti.search.v1";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHit(value: unknown): value is Hit {
  if (!isObject(value) || !isObject(value.item)) return false;
  const item = value.item;
  return typeof item.id === "number"
    && typeof item.kind === "string"
    && Object.hasOwn(KIND_WORDS, item.kind)
    && typeof item.text === "string"
    && typeof item.importedAt === "string"
    && isObject(item.source)
    && typeof item.source.title === "string";
}

function isLastSearch(value: unknown): value is LastSearch {
  return isObject(value)
    && typeof value.query === "string"
    && [...value.query].length <= SEARCH_QUERY_MAX
    && Array.isArray(value.hits)
    && value.hits.every(isHit);
}

export function createSearchStore(storage: SearchStorage | null) {
  return {
    read(): LastSearch | null {
      if (!storage) return null;
      try {
        const raw = storage.getItem(KEY);
        if (raw === null) return null;
        const parsed: unknown = JSON.parse(raw);
        return isLastSearch(parsed) ? { query: parsed.query, hits: parsed.hits } : null;
      } catch {
        return null;
      }
    },
    save(query: string, hits: Hit[]): void {
      if (!storage) return;
      try {
        storage.setItem(KEY, JSON.stringify({ query, hits }));
      } catch {
        // A full or blocked session store must not break search.
      }
    },
    clear(): void {
      if (!storage) return;
      try {
        storage.removeItem(KEY);
      } catch {
        // no storage
      }
    },
  };
}

function browserSession(): SearchStorage | null {
  try {
    if (typeof window === "undefined" || typeof sessionStorage === "undefined") return null;
    sessionStorage.getItem(KEY);
    return sessionStorage;
  } catch {
    return null;
  }
}

export const searchStore = createSearchStore(browserSession());
