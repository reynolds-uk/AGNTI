// Narrowing search results and the last five searches on this device. No React here, so the rules can be tested on their own.
import type { Hit, Kind, Project } from "./api.ts";
import { foundWords } from "./search-model.ts";
import { onSignedOut } from "./signed-out.ts";

export interface SearchFilterSelection {
  kinds: Kind[];
  projects: number[];
}

export const NO_FILTERS: SearchFilterSelection = { kinds: [], projects: [] };

export const KIND_FILTER_LABELS: readonly { kind: Kind; label: string }[] = [
  { kind: "note", label: "Notes" },
  { kind: "decision", label: "Decisions" },
  { kind: "commitment", label: "Promises" },
  { kind: "fact", label: "Sources" },
];

export interface KindChipView {
  kind: Kind;
  label: string;
  count: number;
  selected: boolean;
}

export interface ProjectChipView {
  id: number;
  name: string;
  count: number;
  selected: boolean;
}

function isKind(value: unknown): value is Kind {
  return value === "fact" || value === "decision" || value === "commitment" || value === "note";
}

function projectIdOf(hit: Hit): number | null {
  try {
    const raw = (hit?.item as unknown as { projectId?: unknown } | null)?.projectId;
    return typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  } catch {
    return null;
  }
}

function isProjectId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** The distinct project numbers in the hits, in first-seen order. */
export function projectIdsIn(hits: readonly Hit[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const hit of hits) {
    const id = projectIdOf(hit);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** The four kind chips, each with the true number of matching hits for the present words. */
export function kindChips(
  hits: readonly Hit[],
  selection: SearchFilterSelection = NO_FILTERS,
): KindChipView[] {
  const counts: Record<Kind, number> = { note: 0, decision: 0, commitment: 0, fact: 0 };
  for (const hit of hits) {
    const kind = hit?.item?.kind;
    if (isKind(kind)) counts[kind] += 1;
  }
  const chosen = new Set(Array.isArray(selection.kinds) ? selection.kinds : []);
  return KIND_FILTER_LABELS.map(({ kind, label }) => ({
    kind,
    label,
    count: counts[kind],
    selected: chosen.has(kind),
  }));
}

/** Project chips appear only once the hits span more than one project. */
export function projectChips(
  hits: readonly Hit[],
  projects: readonly Pick<Project, "id" | "name">[] = [],
  selection: SearchFilterSelection = NO_FILTERS,
): ProjectChipView[] {
  const ids = projectIdsIn(hits);
  if (ids.length <= 1) return [];
  const counts = new Map<number, number>();
  for (const hit of hits) {
    const id = projectIdOf(hit);
    if (id === null) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const names = new Map<number, string>();
  for (const project of projects) {
    if (typeof project?.id === "number" && typeof project?.name === "string" && project.name.trim() !== "") {
      names.set(project.id, project.name.trim());
    }
  }
  const chosen = new Set(Array.isArray(selection.projects) ? selection.projects : []);
  return ids.map((id) => ({
    id,
    name: names.get(id) ?? `Project ${id}`,
    count: counts.get(id) ?? 0,
    selected: chosen.has(id),
  })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name) || a.id - b.id);
}

export interface ProjectControlView {
  /** "Project" until one is chosen, then the chosen project's name. */
  label: string;
  selected: boolean;
  selectedId: number | null;
  /** The projects with results, most results first. */
  options: ProjectChipView[];
  clearLabel: string;
  visible: boolean;
}

export interface FilterRowView {
  kinds: KindChipView[];
  project: ProjectControlView;
  count: string;
}

/** The one row of search filters: chosen kind chips first, then the others, one project control and the count line. */
export function projectControl(
  hits: readonly Hit[],
  projects: readonly Pick<Project, "id" | "name">[] = [],
  selection: SearchFilterSelection = NO_FILTERS,
): ProjectControlView {
  const options = projectChips(hits, projects, selection);
  const chosen = Array.isArray(selection.projects) ? selection.projects : [];
  const selectedId = chosen.find((id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0) ?? null;
  let label = "Project";
  if (selectedId !== null) {
    const named = projects.find((project) => project?.id === selectedId && typeof project?.name === "string"
      && project.name.trim() !== "");
    const option = options.find((item) => item.id === selectedId);
    label = option?.name ?? named?.name.trim() ?? `Project ${selectedId}`;
  }
  return {
    label,
    selected: selectedId !== null,
    selectedId,
    options,
    clearLabel: "Clear project",
    visible: selectedId !== null || options.length > 1,
  };
}

/** Plain words for what narrows a search, project first then kinds, such as "Kitchen refit, decisions". */
export function narrowingWords(
  selection: SearchFilterSelection,
  projects: readonly Pick<Project, "id" | "name">[] = [],
): string {
  const kinds = Array.isArray(selection.kinds) ? selection.kinds : [];
  const chosenProjects = Array.isArray(selection.projects) ? selection.projects : [];
  const kindWords = KIND_FILTER_LABELS
    .filter((option) => kinds.includes(option.kind))
    .map((option) => option.label.toLowerCase());
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const projectWords = chosenProjects.map((id) => {
    const name = names.get(id);
    return typeof name === "string" && name.trim() !== "" ? name.trim() : `project ${id}`;
  });
  return [...projectWords, ...kindWords].join(", ");
}

export function filterRow(
  hits: readonly Hit[],
  projects: readonly Pick<Project, "id" | "name">[] = [],
  selection: SearchFilterSelection = NO_FILTERS,
): FilterRowView {
  const narrowed = applySearchFilters(hits, selection);
  const chips = kindChips(hits, selection);
  return {
    kinds: [...chips.filter((chip) => chip.selected), ...chips.filter((chip) => !chip.selected)],
    project: projectControl(hits, projects, selection),
    count: foundWords(narrowed.length, hits.length, narrowingWords(selection, projects)),
  };
}

/** Choosing one project replaces any earlier choice. */
export function chooseProjectFilter(selection: SearchFilterSelection, id: number): SearchFilterSelection {
  const valid = typeof id === "number" && Number.isSafeInteger(id) && id > 0;
  return {
    kinds: [...selection.kinds],
    projects: valid ? [id] : [],
  };
}

export function clearProjectFilter(selection: SearchFilterSelection): SearchFilterSelection {
  return {
    kinds: [...selection.kinds],
    projects: [],
  };
}

/** The hits left after applying the chosen kinds and projects, in the same order. */
export function applySearchFilters(
  hits: readonly Hit[],
  selection: SearchFilterSelection = NO_FILTERS,
): Hit[] {
  const kinds = new Set(Array.isArray(selection.kinds) ? selection.kinds : []);
  const projects = new Set(Array.isArray(selection.projects) ? selection.projects : []);
  return hits.filter((hit) => {
    const kind = hit?.item?.kind;
    if (kinds.size > 0 && !kinds.has(kind)) return false;
    if (projects.size > 0) {
      const id = projectIdOf(hit);
      if (id === null || !projects.has(id)) return false;
    }
    return true;
  });
}

export function toggleKindFilter(selection: SearchFilterSelection, kind: Kind): SearchFilterSelection {
  const kinds = new Set(selection.kinds);
  if (kinds.has(kind)) kinds.delete(kind);
  else kinds.add(kind);
  return {
    kinds: KIND_FILTER_LABELS.map((option) => option.kind).filter((option) => kinds.has(option)),
    projects: [...selection.projects],
  };
}

/** Adds or removes one project; anything but a positive whole number changes nothing and is never kept. */
export function toggleProjectFilter(selection: SearchFilterSelection, id: number): SearchFilterSelection {
  const projects = new Set(selection.projects.filter(isProjectId));
  if (projects.has(id)) projects.delete(id);
  else if (isProjectId(id)) projects.add(id);
  return {
    kinds: [...selection.kinds],
    projects: [...projects],
  };
}

/** Plain words for the present narrowing, such as "Narrowed to decisions". */
export function narrowedWords(
  selection: SearchFilterSelection,
  projects: readonly Pick<Project, "id" | "name">[] = [],
): string {
  const kindWords = KIND_FILTER_LABELS
    .filter((option) => selection.kinds.includes(option.kind))
    .map((option) => option.label.toLowerCase());
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const projectWords = selection.projects.map((id) => {
    const name = names.get(id);
    return typeof name === "string" && name.trim() !== "" ? name.trim() : `project ${id}`;
  });
  if (kindWords.length === 0 && projectWords.length === 0) return "";
  if (projectWords.length === 0) return `Narrowed to ${kindWords.join(" and ")}`;
  if (kindWords.length === 0) return `Narrowed to ${projectWords.join(" and ")}`;
  return `Narrowed to ${kindWords.join(" and ")} in ${projectWords.join(" and ")}`;
}

/** The search address for words and an optional project, matching what the server accepts. */
export function searchAddress(query: string, projectId?: number | null): string {
  const words = typeof query === "string" ? query : "";
  const base = `/api/search?q=${encodeURIComponent(words)}`;
  if (typeof projectId === "number" && Number.isSafeInteger(projectId) && projectId > 0) {
    return `${base}&project=${projectId}`;
  }
  return base;
}

export const RECENT_SEARCH_MAX = 5;
export const RECENT_SEARCH_LABEL = "Recent searches";
export const RECENT_CLEAR_LABEL = "Clear";

const RECENT_KEY = "agnti.search.recent.v1";

type RecentStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function cleanRecent(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const text = entry.trim();
    if (text === "") continue;
    if (out.some((seen) => seen.toLowerCase() === text.toLowerCase())) continue;
    out.push(text);
    if (out.length >= RECENT_SEARCH_MAX) break;
  }
  return out;
}

export function createRecentSearchStore(storage: RecentStorage | null) {
  const read = (): string[] => {
    if (!storage) return [];
    try {
      const raw = storage.getItem(RECENT_KEY);
      if (raw === null) return [];
      return cleanRecent(JSON.parse(raw));
    } catch {
      return [];
    }
  };
  const write = (list: string[]): void => {
    if (!storage) return;
    try {
      storage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_SEARCH_MAX)));
    } catch {
      // A full or blocked device store must not break search.
    }
  };
  return {
    read,
    add(query: string): string[] {
      if (!storage) return [];
      const text = typeof query === "string" ? query.trim() : "";
      if (text === "") return read();
      const next = [
        text,
        ...read().filter((seen) => seen.toLowerCase() !== text.toLowerCase()),
      ].slice(0, RECENT_SEARCH_MAX);
      write(next);
      return next;
    },
    clear(): void {
      if (!storage) return;
      try {
        storage.removeItem(RECENT_KEY);
      } catch {
        // no storage
      }
    },
  };
}

function browserDevice(): RecentStorage | null {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return null;
    localStorage.getItem(RECENT_KEY);
    return localStorage;
  } catch {
    return null;
  }
}

export const recentSearchStore = createRecentSearchStore(browserDevice());

// The recent searches never stay on this device past a sign-out.
onSignedOut(() => {
  recentSearchStore.clear();
});
