// The search sheet's words, view state and last search. No React here, so the rules can be tested on their own.
import { recentDay, when } from "./dates.ts";
import { countWords } from "./count-words.ts";
import { onSignedOut } from "./signed-out.ts";
import type { Hit, Kind } from "./api.ts";

export const SEARCH_ERROR_TITLE = "Couldn't search your record";
export const SEARCH_EMPTY_TITLE = "Nothing found";
export const SEARCH_EMPTY_BODY = "Try fewer words, or ask in Chat.";
export const SEARCH_ONE_LETTER_BODY = "Type at least two letters.";
export const SEARCH_LOADING_LABEL = "Searching your record";
export const SEARCH_OFFLINE_TITLE = "You're offline";
export const SEARCH_OFFLINE_BODY =
  "Search can't run until you're back online. What you type stays here.";
export const SEARCH_OFFLINE_WHY = "You're offline";
export const SEARCH_BLANK_WHY = "Type what you're looking for";

const KIND_WORDS: Record<Kind, string> = {
  note: "Note",
  decision: "Decision",
  fact: "Fact",
  commitment: "Promise",
};

export function kindWords(kind: Kind): string {
  return Object.hasOwn(KIND_WORDS, kind) ? KIND_WORDS[kind] : "Note";
}

/** "1 result", "3 results", and "5 of 20 results" when narrowed, with what narrows it when given. */
export function foundWords(count: number, total: number = count, narrowing = ""): string {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const all = Number.isFinite(total) ? Math.max(n, Math.max(0, Math.floor(total))) : n;
  const base = n === all ? countWords(all, "result", "results") : `${n} of ${all} results`;
  const where = typeof narrowing === "string" ? narrowing.trim() : "";
  return where === "" ? base : `${base} in ${where}`;
}

export interface TextPart {
  text: string;
  match: boolean;
}

/** Small letters without accents, so that "cafe" is found in "Café". */
function plainLetters(words: string): string {
  return words.toLowerCase().normalize("NFD").replace(/[\u0300-\u0331]/g, "");
}

/** Splits words into plain and matching parts for the query's words. */
export function markWords(text: string, query: string): TextPart[] {
  const source = typeof text === "string" ? text : "";
  if (source === "") return [];
  const entered = typeof query === "string" ? query : "";
  const terms = [...new Set(plainLetters(entered).match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, 16);
  if (terms.length === 0) return [{ text: source, match: false }];
  const parts: TextPart[] = [];
  let at = 0;
  for (const word of source.matchAll(/[\p{L}\p{N}]+/gu)) {
    const token = plainLetters(word[0]);
    if (!terms.some((term) => token.startsWith(term))) continue;
    const start = word.index ?? 0;
    if (start > at) parts.push({ text: source.slice(at, start), match: false });
    parts.push({ text: word[0], match: true });
    at = start + word[0].length;
  }
  if (at < source.length) parts.push({ text: source.slice(at), match: false });
  return parts.length > 0 ? parts : [{ text: source, match: false }];
}

/** A row has room for two lines: what it shows of a long text begins a little before the first word that was looked for. */
function shownPart(text: string, query: string): string {
  const parts = markWords(text, query);
  const first = parts.findIndex((part) => part.match);
  const at = first === 1 ? parts[0]!.text.length : 0;
  const space = text.indexOf(" ", at - 40);
  const from = at <= 60 ? 0 : space === -1 || space >= at ? at : space + 1;
  return `${from === 0 ? "" : "…"}${text.slice(from, from + 300)}`;
}

export interface SearchResult {
  id: number;
  kind: Kind;
  kindWords: string;
  text: string;
  textParts: TextPart[];
  sourceTitle: string;
  sourceParts: TextPart[];
  saidAt: string;
  dateWords: string;
  dateLine: string;
  quietLine: string;
  label: string;
}

// A source title is `<pack name>/<file path>`. Prefer the file path recorded on
// the item's passage so a pack name with a slash is not cut short; fall back to
// the first slash.
function pathFromPassage(passage: unknown): string | null {
  // The headings an item stands under follow the file's name.
  const place = typeof passage === "string" ? /^(.*?)(?: › .*)?:\d+$/s.exec(passage) : null;
  return place === null || place[1] === "" ? null : place[1]!;
}

/** Where a row says an item came from. A pack's item names its file: the pack's own name can be a whole sentence. */
export function sourceWords(source: unknown): string {
  if (typeof source !== "object" || source === null) return "";
  const { kind, title } = source as { kind?: unknown; title?: unknown };
  if (typeof title !== "string") return "";
  if (kind !== "pack") return title;
  const file = title.slice(title.lastIndexOf("/") + 1).trim();
  return file === "" ? title : file;
}

/** The kind word a row shows: a pack item shows its pack's name instead. */
function resultKindWords(item: Hit["item"]): string {
  const source = item.source;
  if (source && source.kind === "pack" && typeof source.title === "string") {
    const filePath = pathFromPassage(item.passage);
    let name: string;
    if (filePath !== null && filePath.length > 0) {
      const suffix = `/${filePath}`;
      if (source.title.length > suffix.length && source.title.endsWith(suffix)) {
        name = source.title.slice(0, -suffix.length).trim();
      } else {
        const cut = source.title.indexOf("/");
        name = (cut >= 0 ? source.title.slice(0, cut) : source.title).trim();
      }
    } else {
      const cut = source.title.indexOf("/");
      name = (cut >= 0 ? source.title.slice(0, cut) : source.title).trim();
    }
    if (name !== "") return name;
  }
  return kindWords(item.kind);
}

/** What one result row shows: its kind, words, date, where it came from, and its screen-reader name. */
export function resultView(hit: Hit, now: Date = new Date(), query = ""): SearchResult {
  const item = hit.item;
  const rawDate = item.importedAt;
  const at = typeof rawDate === "string" ? new Date(rawDate) : new Date(NaN);
  const validDate = !Number.isNaN(at.getTime());
  const text = shownPart(typeof item.text === "string" ? item.text : "", query);
  const sourceTitle = sourceWords(item.source);
  const kindLabel = resultKindWords(item);
  const dateWords = validDate ? recentDay(at, now) : "";
  const dateLine = dateWords === "" ? "" : `Added ${dateWords}`;
  const quietLine = [sourceTitle, dateLine].filter((part) => part.trim() !== "").join(" · ");
  return {
    id: item.id,
    kind: item.kind,
    kindWords: kindLabel,
    text,
    textParts: markWords(text, query),
    sourceTitle,
    sourceParts: markWords(sourceTitle, query),
    saidAt: validDate ? when(at) : "not known",
    dateWords,
    dateLine,
    quietLine,
    label: [kindLabel, dateLine, text, sourceTitle].filter((part) => part !== "").join(", "),
  };
}

export const SEARCH_PROJECTS_TITLE = "Projects";
export const SEARCH_PROJECTS_MAX = 3;

/** The part of a projects list reply Search reads: a project's number, name and, when given, its life. */
export interface SearchProjectInput {
  id: number;
  name: string;
  life?: string | null;
}

export interface SearchProjectResult {
  id: number;
  name: string;
  /** "Work", "Personal", or empty when the projects list did not say. */
  lifeWords: string;
  /** The screen-reader name, starting with "Project" and the project's name. */
  label: string;
}

function projectLifeWords(life: unknown): string {
  if (life === "personal") return "Personal";
  if (life === "work") return "Work";
  return "";
}

/** Projects whose name holds the whole query, ignoring capitals, at most three and never a chosen filter. */
export function matchingProjects(
  query: string,
  projects: readonly SearchProjectInput[] = [],
  chosenProjects: readonly number[] = [],
): SearchProjectResult[] {
  const plain = (words: string): string => plainLetters(words).replace(/[‘’]/g, "'");
  const needle = typeof query === "string" ? plain(query.trim()) : "";
  if ([...needle].length < 2) return [];
  const chosen = new Set(Array.isArray(chosenProjects) ? chosenProjects : []);
  const out: SearchProjectResult[] = [];
  const seen = new Set<number>();
  for (const project of Array.isArray(projects) ? projects : []) {
    if (!project || typeof project.id !== "number" || !Number.isSafeInteger(project.id) || project.id < 1) continue;
    if (chosen.has(project.id) || seen.has(project.id)) continue;
    const name = typeof project.name === "string" ? project.name.trim() : "";
    if (name === "" || !plain(name).includes(needle)) continue;
    seen.add(project.id);
    const lifeWords = projectLifeWords(project.life);
    out.push({
      id: project.id,
      name,
      lifeWords,
      label: ["Project", name, lifeWords].filter((part) => part !== "").join(", "),
    });
    if (out.length >= SEARCH_PROJECTS_MAX) break;
  }
  return out;
}

export interface SearchGroup {
  key: string;
  title: string;
  count: number;
  results: SearchResult[];
}

/** Results grouped by the kind word they show, in first-seen order, each with its true count. */
export function searchGroups(results: readonly SearchResult[]): SearchGroup[] {
  const order: string[] = [];
  const byTitle = new Map<string, SearchResult[]>();
  for (const result of results) {
    const title = result.kindWords;
    const found = byTitle.get(title);
    if (found) found.push(result);
    else {
      byTitle.set(title, [result]);
      order.push(title);
    }
  }
  return order.map((title) => {
    const rows = byTitle.get(title) ?? [];
    return { key: title, title, count: rows.length, results: rows };
  });
}

export interface LastSearch {
  query: string;
  hits: Hit[];
  /** Others were found than these. */
  more?: boolean;
}

export interface SearchState {
  query: string;
  hits: Hit[] | null;
  loading: boolean;
  error: string | null;
  /** The words that were last asked for. The box may hold others by now. */
  asked?: string;
  more?: boolean;
}

export const SEARCH_QUERY_MAX = 200;

export type SearchAction =
  | { type: "query"; value: string }
  | { type: "start" }
  | { type: "found"; hits: Hit[]; more?: boolean; asked?: string }
  | { type: "failed"; error: string };

export function initialSearchState(last: LastSearch | null = null): SearchState {
  return {
    query: last?.query ?? "",
    hits: last?.hits ?? null,
    loading: false,
    error: null,
    ...(last ? { asked: last.query, more: last.more === true } : {}),
  };
}

export function searchReducer(state: SearchState, action: SearchAction): SearchState {
  switch (action.type) {
    case "query": {
      if (typeof action.value !== "string") return state;
      return { ...state, query: [...action.value].slice(0, SEARCH_QUERY_MAX).join("") };
    }
    case "start":
      return { ...state, loading: true, error: null, asked: state.query.trim() };
    case "found":
      return { ...state, hits: action.hits, more: action.more === true, loading: false, error: null, ...(action.asked === undefined ? {} : { asked: action.asked }) };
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
  | {
    kind: "found";
    count: string;
    results: SearchResult[];
    groups: SearchGroup[];
    projects: SearchProjectResult[];
  };

export function searchView(
  state: SearchState,
  now: Date = new Date(),
  total?: number,
  projects: readonly SearchProjectInput[] = [],
  chosenProjects: readonly number[] = [],
): SearchView {
  if (state.loading) return { kind: "loading" };
  if (state.error !== null) return { kind: "error", title: SEARCH_ERROR_TITLE, reason: state.error };
  if (state.hits === null) return { kind: "idle" };
  const asked = state.asked ?? state.query;
  const found = matchingProjects(asked, projects, chosenProjects);
  if (state.hits.length === 0) {
    if (found.length === 0) return { kind: "empty", title: SEARCH_EMPTY_TITLE, body: /^\p{ASCII}$/u.test(asked) ? SEARCH_ONE_LETTER_BODY : SEARCH_EMPTY_BODY };
    return {
      kind: "found",
      count: foundWords(0, total ?? 0),
      results: [],
      groups: [],
      projects: found,
    };
  }
  const results = state.hits.map((hit) => resultView(hit, now, asked));
  return {
    kind: "found",
    count: `${state.more === true ? "The first " : ""}${foundWords(results.length, total ?? results.length)}`,
    results,
    groups: searchGroups(results),
    projects: found,
  };
}

export interface SearchSurfaceInput {
  online: boolean;
  state: SearchState;
  now?: Date;
  total?: number;
  projects?: readonly SearchProjectInput[];
  chosenProjects?: readonly number[];
}

export type SearchSurfaceState =
  | { kind: "idle" }
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string }
  | {
    kind: "one";
    count: string;
    results: SearchResult[];
    groups: SearchGroup[];
    projects: SearchProjectResult[];
  }
  | {
    kind: "many";
    count: string;
    results: SearchResult[];
    groups: SearchGroup[];
    projects: SearchProjectResult[];
  };

/** Which designed state the Search surface is in for any online setting and search state. */
export function searchSurface(input: SearchSurfaceInput): SearchSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: SEARCH_OFFLINE_TITLE,
      body: SEARCH_OFFLINE_BODY,
      why: SEARCH_OFFLINE_WHY,
    };
  }
  const view = searchView(
    input.state,
    input.now,
    input.total,
    input.projects,
    input.chosenProjects,
  );
  switch (view.kind) {
    case "idle":
      return { kind: "idle" };
    case "loading":
      return { kind: "loading", label: SEARCH_LOADING_LABEL };
    case "error":
      return { kind: "error", title: view.title, reason: view.reason };
    case "empty":
      return { kind: "empty", title: view.title, body: view.body };
    case "found":
      return view.results.length === 1
        ? {
          kind: "one",
          count: view.count,
          results: view.results,
          groups: view.groups,
          projects: view.projects,
        }
        : {
          kind: "many",
          count: view.count,
          results: view.results,
          groups: view.groups,
          projects: view.projects,
        };
  }
}

/** Why Find is disabled, or null when it can run. */
export function searchFindReason(state: SearchState, online: boolean): string | null {
  if (!online) return SEARCH_OFFLINE_WHY;
  if (state.query.trim() === "") return SEARCH_BLANK_WHY;
  return null;
}

/** What the live region says when the Search surface changes state. Errors are alerts. */
export function searchAnnouncement(state: SearchSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return "Nothing found.";
    case "one":
    case "many":
      return `${state.count} found.`;
    case "idle":
    case "error":
      return "";
  }
}

type SearchStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "agnti.search.v1";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHit(value: unknown): value is Hit {
  if (!isObject(value) || !isObject(value.item)) return false;
  const item = value.item;
  return (value.match === "exact" || value.match === "words")
    && typeof item.id === "number"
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

function isConfidentialHit(hit: Hit): boolean {
  return (hit?.item as { confidential?: unknown } | undefined)?.confidential === true;
}

/** Keeps the last search for this visit. A confidential item's words are never written: that result is left out. */
export function createSearchStore(storage: SearchStorage | null) {
  const clear = (): void => {
    if (!storage) return;
    try {
      storage.removeItem(KEY);
    } catch {
      // no storage
    }
  };
  return {
    read(): LastSearch | null {
      if (!storage) return null;
      try {
        const raw = storage.getItem(KEY);
        if (raw === null) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!isLastSearch(parsed)) return null;
        // An older version of the app wrote this one: take it out of the browser instead of showing it.
        if (parsed.hits.some(isConfidentialHit)) {
          clear();
          return null;
        }
        return { query: parsed.query, hits: parsed.hits, ...(parsed.more === true ? { more: true } : {}) };
      } catch {
        return null;
      }
    },
    save(query: string, hits: Hit[], more = false): void {
      if (!storage) return;
      try {
        const open = hits.filter((hit) => !isConfidentialHit(hit));
        // With every result left out, an empty list would say "Nothing found", which is not true.
        if (open.length === 0 && hits.length > 0) {
          clear();
          return;
        }
        storage.setItem(KEY, JSON.stringify({ query, hits: open, ...(more ? { more } : {}) }));
      } catch {
        // A full or blocked session store must not break search.
      }
    },
    clear,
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

// The last search and its results never stay in the browser past a sign-out.
onSignedOut(() => {
  searchStore.clear();
});
