// The Projects screen: the list of projects with their counts, and one project's items.
import { recentDay } from "./dates.ts";
import { kindWords } from "./search-model.ts";
import type { Kind } from "./api.ts";

export type ProjectCounts = {
  fact: number;
  decision: number;
  commitment: number;
  note: number;
};

export type ProjectSummary = {
  id: number;
  name: string;
  life: "work" | "personal";
  counts: ProjectCounts;
  total: number;
};

export type ProjectItem = {
  id: number;
  kind: Kind;
  text: string;
  importedAt: string;
  source: { title: string; locator?: string | null; kind?: string };
};

export const PROJECTS_LOADING_LABEL = "Loading projects";
export const PROJECTS_ERROR_TITLE = "Couldn't load your projects";
export const PROJECTS_ERROR_REASON = "The projects could not be loaded.";
export const PROJECTS_EMPTY_TITLE = "No projects yet";
export const PROJECTS_EMPTY_BODY =
  "Add the things you are working on; the record keeps each one apart.";
export const PROJECTS_EMPTY_ACTION = "Add a project";
export const PROJECTS_OFFLINE_TITLE = "You're offline";
export const PROJECTS_OFFLINE_BODY = "Projects can't be reloaded until you're back online.";
export const PROJECTS_OFFLINE_WHY = "You're offline";
export const PROJECTS_RETRY_LABEL = "Try again";
export const PROJECTS_ADD_NAME_WHY = "Enter a name first";
export const PROJECTS_ADD_OFFLINE_BODY = "A project can't be added until you're back online.";
export const PROJECTS_ADDED = "Project added.";

export const PROJECT_DETAIL_LOADING_LABEL = "Loading project items";
export const PROJECT_DETAIL_ERROR_TITLE = "Couldn't load the project";
export const PROJECT_DETAIL_ERROR_REASON = "The project's items could not be loaded.";
export const PROJECT_DETAIL_EMPTY_TITLE = "No items yet";
export const PROJECT_DETAIL_EMPTY_BODY = "Items that belong to this project show here.";
export const PROJECT_DETAIL_EMPTY_ACTION = "Close";
export const PROJECT_DETAIL_OFFLINE_TITLE = "You're offline";
export const PROJECT_DETAIL_OFFLINE_BODY =
  "A project's items can't be reloaded until you're back online.";
export const PROJECT_DETAIL_OFFLINE_WHY = "You're offline";
export const PROJECT_DETAIL_RETRY_LABEL = "Try again";

const COUNT_ORDER: (keyof ProjectCounts)[] = ["fact", "decision", "commitment", "note"];
const COUNT_WORDS: Record<keyof ProjectCounts, [string, string]> = {
  fact: ["fact", "facts"],
  decision: ["decision", "decisions"],
  commitment: ["promise", "promises"],
  note: ["note", "notes"],
};

function countWords(n: number, one: string, many: string): string {
  const safe = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  return `${safe} ${safe === 1 ? one : many}`;
}

export function itemCountWords(total: number): string {
  return countWords(total, "item", "items");
}

export function lifeWords(life: ProjectSummary["life"]): string {
  return life === "personal" ? "Personal" : "Work";
}

export type ProjectLine = {
  key: string;
  id: number;
  title: string;
  line: string;
  project: ProjectSummary;
};

export function projectLines(projects: ProjectSummary[]): ProjectLine[] {
  return projects.map((project) => ({
    key: `project:${project.id}`,
    id: project.id,
    title: project.name,
    line: `${lifeWords(project.life)} · ${itemCountWords(project.total)}`,
    project,
  }));
}

/** The counts by kind in one plain line, or "No items yet." when the project is empty. */
export function projectCountsLine(project: Pick<ProjectSummary, "counts" | "total">): string {
  const total = Number.isFinite(project.total) ? Math.max(0, Math.floor(project.total)) : 0;
  if (total === 0) return "No items yet.";
  const parts = COUNT_ORDER
    .filter((kind) => (project.counts[kind] ?? 0) > 0)
    .map((kind) => {
      const [one, many] = COUNT_WORDS[kind];
      return countWords(project.counts[kind], one, many);
    });
  if (parts.length === 0) return itemCountWords(total);
  return `${itemCountWords(total)}: ${parts.join(", ")}`;
}

export interface ProjectItemView {
  id: number;
  kind: Kind;
  kindWords: string;
  text: string;
  sourceTitle: string;
  dateWords: string;
  label: string;
}

export function projectItemView(item: ProjectItem, now: Date): ProjectItemView {
  const at = new Date(item.importedAt);
  const validDate = !Number.isNaN(at.getTime());
  const kindLabel = kindWords(item.kind);
  const dateWords = validDate ? recentDay(at, now) : "";
  const sourceTitle = item.source?.title ?? "";
  return {
    id: item.id,
    kind: item.kind,
    kindWords: kindLabel,
    text: item.text,
    sourceTitle,
    dateWords,
    label: [kindLabel, dateWords, item.text, sourceTitle].filter((part) => part !== "").join(", "),
  };
}

export interface ProjectsSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  projects: ProjectSummary[] | null;
}

export type ProjectsSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string; action: string }
  | { kind: "one"; projects: ProjectSummary[]; lines: ProjectLine[] }
  | { kind: "many"; projects: ProjectSummary[]; lines: ProjectLine[] };

/** Which designed state the list of projects is in for any input. Offline wins over all else. */
export function projectsSurface(input: ProjectsSurfaceInput): ProjectsSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: PROJECTS_OFFLINE_TITLE,
      body: PROJECTS_OFFLINE_BODY,
      why: PROJECTS_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return {
      kind: "error",
      title: PROJECTS_ERROR_TITLE,
      reason: input.error.trim() === "" ? PROJECTS_ERROR_REASON : input.error,
    };
  }
  if (input.loading || input.projects === null) {
    return { kind: "loading", label: PROJECTS_LOADING_LABEL };
  }
  const projects = input.projects.slice();
  if (projects.length === 0) {
    return {
      kind: "empty",
      title: PROJECTS_EMPTY_TITLE,
      body: PROJECTS_EMPTY_BODY,
      action: PROJECTS_EMPTY_ACTION,
    };
  }
  const lines = projectLines(projects);
  return projects.length === 1
    ? { kind: "one", projects, lines }
    : { kind: "many", projects, lines };
}

/** What the live region says when the Projects list changes state. Errors are alerts. */
export function projectsAnnouncement(state: ProjectsSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return `${state.title}.`;
    case "one":
    case "many":
      return "Projects loaded.";
    case "error":
      return "";
  }
}

export interface ProjectDetailSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  project: ProjectSummary | null;
  items: ProjectItem[] | null;
  now: Date;
}

export type ProjectDetailSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; project: ProjectSummary; title: string; body: string; action: string }
  | { kind: "one"; project: ProjectSummary; countsLine: string; items: ProjectItemView[] }
  | { kind: "many"; project: ProjectSummary; countsLine: string; items: ProjectItemView[] };

/** Which designed state one project's panel is in for any input. Offline wins over all else. */
export function projectDetailSurface(input: ProjectDetailSurfaceInput): ProjectDetailSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: PROJECT_DETAIL_OFFLINE_TITLE,
      body: PROJECT_DETAIL_OFFLINE_BODY,
      why: PROJECT_DETAIL_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return {
      kind: "error",
      title: PROJECT_DETAIL_ERROR_TITLE,
      reason: input.error.trim() === "" ? PROJECT_DETAIL_ERROR_REASON : input.error,
    };
  }
  if (input.loading || input.project === null || input.items === null) {
    return { kind: "loading", label: PROJECT_DETAIL_LOADING_LABEL };
  }
  const project = input.project;
  const items = input.items;
  if (items.length === 0) {
    return {
      kind: "empty",
      project,
      title: PROJECT_DETAIL_EMPTY_TITLE,
      body: PROJECT_DETAIL_EMPTY_BODY,
      action: PROJECT_DETAIL_EMPTY_ACTION,
    };
  }
  const views = items.map((item) => projectItemView(item, input.now));
  const countsLine = projectCountsLine(project);
  return views.length === 1
    ? { kind: "one", project, countsLine, items: views }
    : { kind: "many", project, countsLine, items: views };
}

/** What the live region says when a project's panel changes state. Errors are alerts. */
export function projectDetailAnnouncement(state: ProjectDetailSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return `${state.title}.`;
    case "one":
    case "many":
      return "Project loaded.";
    case "error":
      return "";
  }
}
