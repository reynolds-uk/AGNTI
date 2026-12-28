// The Projects screen: the list of projects with their counts, and one project's items.
import { recentDay } from "./dates.ts";
import { countWords } from "./count-words.ts";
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
  /** When the project's current items last changed, when the record sends it. */
  lastChanged?: string;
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
export const PROJECTS_BAD_DATA_REASON =
  "The projects reply from the Record machine could not be read.";
export const PROJECTS_EMPTY_TITLE = "No projects yet";
export const PROJECTS_EMPTY_BODY = "A project keeps one thing you are working on apart from the rest.";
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
export const PROJECT_DETAIL_BAD_DATA_REASON =
  "The project reply from the Record machine could not be read.";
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

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function countOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

function safeCounts(value: unknown): ProjectCounts {
  const counts = isRecord(value) ? value : {};
  return {
    fact: countOf(counts.fact),
    decision: countOf(counts.decision),
    commitment: countOf(counts.commitment),
    note: countOf(counts.note),
  };
}

function safeTotal(value: unknown, counts: ProjectCounts): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  return counts.fact + counts.decision + counts.commitment + counts.note;
}

function safeKind(value: unknown): Kind {
  return value === "fact" || value === "decision" || value === "commitment" || value === "note"
    ? value
    : "note";
}

function changedText(record: AnyRecord): string {
  for (const key of ["lastChanged", "changedAt", "updatedAt"] as const) {
    const raw = record[key];
    if (typeof raw === "string" && raw.trim() !== "") {
      const at = new Date(raw);
      if (!Number.isNaN(at.getTime())) return raw;
    }
  }
  return "";
}

function safeProject(value: unknown): ProjectSummary | null {
  if (!isRecord(value)) return null;
  const counts = safeCounts(value.counts);
  const project: ProjectSummary = {
    id: typeof value.id === "number" && Number.isFinite(value.id) ? value.id : 0,
    name: textOf(value.name),
    life: value.life === "personal" ? "personal" : "work",
    counts,
    total: safeTotal(value.total, counts),
  };
  const lastChanged = changedText(value);
  if (lastChanged !== "") project.lastChanged = lastChanged;
  return project;
}

export function itemCountWords(total: number): string {
  return countWords(total, "item", "items");
}

export function lifeWords(life: ProjectSummary["life"]): string {
  return life === "personal" ? "Personal" : "Work";
}

/** A plain line saying when the project last changed, or that the record did not say. */
export function lastChangedWords(project: Pick<ProjectSummary, "lastChanged">, now: Date = new Date()): string {
  const raw = project && typeof project === "object" ? project.lastChanged : undefined;
  if (typeof raw !== "string" || raw.trim() === "") return "last changed not known";
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return "last changed not known";
  const day = at && now instanceof Date && !Number.isNaN(now.getTime())
    ? recentDay(at, now)
    : recentDay(at);
  return day === "" ? "last changed not known" : `last changed ${day}`;
}

export type ProjectLine = {
  key: string;
  id: number;
  title: string;
  line: string;
  project: ProjectSummary;
};

export type ProjectGroup = {
  key: ProjectSummary["life"];
  title: string;
  count: number;
  lines: ProjectLine[];
};

export function projectLines(projects: ProjectSummary[], now: Date = new Date()): ProjectLine[] {
  if (!Array.isArray(projects)) throw new TypeError("projects must be a list");
  const anchor = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const lines: ProjectLine[] = [];
  for (const entry of projects) {
    const project = safeProject(entry);
    if (project === null) continue;
    lines.push({
      key: `project:${project.id}`,
      id: project.id,
      title: project.name,
      // The day it changed is said when the record gives one, and nothing in its place when it does not.
      line: project.lastChanged === undefined
        ? itemCountWords(project.total)
        : `${itemCountWords(project.total)} · ${lastChangedWords(project, anchor)}`,
      project,
    });
  }
  return lines;
}

/** The project rows split into Work and Personal groups, each with its true row count. */
export function projectGroups(lines: ProjectLine[]): ProjectGroup[] {
  if (!Array.isArray(lines)) return [];
  const groups: ProjectGroup[] = [];
  for (const life of ["work", "personal"] as const) {
    const groupLines = lines.filter((line) => line.project.life === life);
    if (groupLines.length === 0) continue;
    groups.push({
      key: life,
      title: lifeWords(life),
      count: groupLines.length,
      lines: groupLines,
    });
  }
  return groups;
}

/** The counts by kind in one plain line, or "No items yet." when the project is empty. */
export function projectCountsLine(project: Pick<ProjectSummary, "counts" | "total">): string {
  if (!isRecord(project)) throw new TypeError("project must be an object");
  const counts = safeCounts(project.counts);
  const total = safeTotal(project.total, counts);
  if (total === 0) return countWords(total, "item", "items", "No items yet.");
  const parts = COUNT_ORDER
    .filter((kind) => counts[kind] > 0)
    .map((kind) => {
      const [one, many] = COUNT_WORDS[kind];
      return countWords(counts[kind], one, many);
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
  dateLine: string;
  label: string;
}

export function projectItemView(item: ProjectItem, now: Date): ProjectItemView {
  if (!isRecord(item)) throw new TypeError("project item must be an object");
  const rawDate = item.importedAt;
  const at = typeof rawDate === "string" ? new Date(rawDate) : new Date(NaN);
  const validDate = !Number.isNaN(at.getTime());
  const validNow = now instanceof Date && !Number.isNaN(now.getTime());
  const kind = safeKind(item.kind);
  const kindLabel = kindWords(kind);
  const dateWords = validDate && validNow ? recentDay(at, now) : "";
  const dateLine = dateWords === "" ? "" : `Added ${dateWords}`;
  const source = isRecord(item.source) ? item.source : null;
  const sourceTitle = textOf(source?.title);
  const text = textOf(item.text);
  return {
    id: typeof item.id === "number" && Number.isFinite(item.id) ? item.id : 0,
    kind,
    kindWords: kindLabel,
    text,
    sourceTitle,
    dateWords,
    dateLine,
    label: [kindLabel, dateLine, text, sourceTitle].filter((part) => part !== "").join(", "),
  };
}

export interface ProjectsSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  projects: ProjectSummary[] | null;
  now?: Date;
}

export type ProjectsSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string; action: string }
  | { kind: "one"; projects: ProjectSummary[]; lines: ProjectLine[]; groups: ProjectGroup[] }
  | { kind: "many"; projects: ProjectSummary[]; lines: ProjectLine[]; groups: ProjectGroup[] };

/** Which designed state the list of projects is in for any input. Offline wins over all else. */
export function projectsSurface(input: ProjectsSurfaceInput): ProjectsSurfaceState {
  const value: unknown = input;
  if (!isRecord(value)) throw new TypeError("projects surface input must be an object");
  if (value.online !== true) {
    return {
      kind: "offline",
      title: PROJECTS_OFFLINE_TITLE,
      body: PROJECTS_OFFLINE_BODY,
      why: PROJECTS_OFFLINE_WHY,
    };
  }
  if (value.error !== null && value.error !== undefined) {
    const reason = typeof value.error === "string" && value.error.trim() !== ""
      ? value.error
      : PROJECTS_ERROR_REASON;
    return {
      kind: "error",
      title: PROJECTS_ERROR_TITLE,
      reason,
    };
  }
  if (
    Boolean(value.loading) ||
    value.projects === null ||
    value.projects === undefined
  ) {
    return { kind: "loading", label: PROJECTS_LOADING_LABEL };
  }
  if (!Array.isArray(value.projects)) {
    return { kind: "error", title: PROJECTS_ERROR_TITLE, reason: PROJECTS_BAD_DATA_REASON };
  }
  const projects: ProjectSummary[] = [];
  for (const entry of value.projects) {
    const project = safeProject(entry);
    if (project !== null) projects.push(project);
  }
  if (projects.length === 0) {
    return {
      kind: "empty",
      title: PROJECTS_EMPTY_TITLE,
      body: PROJECTS_EMPTY_BODY,
      action: PROJECTS_EMPTY_ACTION,
    };
  }
  const now = value.now instanceof Date ? value.now : new Date();
  const lines = projectLines(projects, now);
  const groups = projectGroups(lines);
  return projects.length === 1
    ? { kind: "one", projects, lines, groups }
    : { kind: "many", projects, lines, groups };
}

/** What the live region says when the Projects list changes state. Errors are alerts. */
export function projectsAnnouncement(state: ProjectsSurfaceState): string {
  const value: unknown = state;
  if (!isRecord(value)) return "";
  switch (value.kind) {
    case "loading":
      return typeof value.label === "string" && value.label.length > 0
        ? value.label
        : PROJECTS_LOADING_LABEL;
    case "offline":
      return "You're offline.";
    case "empty":
      return typeof value.title === "string" && value.title.length > 0
        ? `${value.title}.`
        : "";
    case "one":
    case "many":
      return "Projects loaded.";
    case "error":
      return "";
    default:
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
  const value: unknown = input;
  if (!isRecord(value)) throw new TypeError("project detail surface input must be an object");
  if (value.online !== true) {
    return {
      kind: "offline",
      title: PROJECT_DETAIL_OFFLINE_TITLE,
      body: PROJECT_DETAIL_OFFLINE_BODY,
      why: PROJECT_DETAIL_OFFLINE_WHY,
    };
  }
  if (value.error !== null && value.error !== undefined) {
    const reason = typeof value.error === "string" && value.error.trim() !== ""
      ? value.error
      : PROJECT_DETAIL_ERROR_REASON;
    return {
      kind: "error",
      title: PROJECT_DETAIL_ERROR_TITLE,
      reason,
    };
  }
  if (
    Boolean(value.loading) ||
    value.project === null ||
    value.project === undefined ||
    value.items === null ||
    value.items === undefined
  ) {
    return { kind: "loading", label: PROJECT_DETAIL_LOADING_LABEL };
  }
  const project = safeProject(value.project);
  if (project === null || !Array.isArray(value.items)) {
    return {
      kind: "error",
      title: PROJECT_DETAIL_ERROR_TITLE,
      reason: PROJECT_DETAIL_BAD_DATA_REASON,
    };
  }
  const views: ProjectItemView[] = [];
  for (const entry of value.items) {
    if (!isRecord(entry)) continue;
    views.push(projectItemView(entry as unknown as ProjectItem, value.now as Date));
  }
  if (views.length === 0) {
    return {
      kind: "empty",
      project,
      title: PROJECT_DETAIL_EMPTY_TITLE,
      body: PROJECT_DETAIL_EMPTY_BODY,
      action: PROJECT_DETAIL_EMPTY_ACTION,
    };
  }
  const countsLine = projectCountsLine(project);
  return views.length === 1
    ? { kind: "one", project, countsLine, items: views }
    : { kind: "many", project, countsLine, items: views };
}

/** What the live region says when a project's panel changes state. Errors are alerts. */
export function projectDetailAnnouncement(state: ProjectDetailSurfaceState): string {
  const value: unknown = state;
  if (!isRecord(value)) return "";
  switch (value.kind) {
    case "loading":
      return typeof value.label === "string" && value.label.length > 0
        ? value.label
        : PROJECT_DETAIL_LOADING_LABEL;
    case "offline":
      return "You're offline.";
    case "empty":
      return typeof value.title === "string" && value.title.length > 0
        ? `${value.title}.`
        : "";
    case "one":
    case "many":
      return "Project loaded.";
    case "error":
      return "";
    default:
      return "";
  }
}
