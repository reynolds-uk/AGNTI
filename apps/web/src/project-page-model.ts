// The project's own page: its header, what is due, what changed recently and what is running.
// Pure functions only, so every state and every cap can be tested without a browser.
import type { Kind } from "./api.ts";
import { itemAddress } from "./item-reader-model.ts";
import { shortDay } from "./dates.ts";
import {
  lastChangedWords,
  lifeWords,
  projectCountsLine,
  projectItemView,
} from "./projects-model.ts";
import type { ProjectCounts, ProjectItem, ProjectItemView, ProjectSummary } from "./projects-model.ts";
import type { JobRow } from "./work-model.ts";

export const PROJECT_PAGE_LOADING_LABEL = "Loading project";
export const PROJECT_PAGE_ERROR_TITLE = "Couldn't load this project";
export const PROJECT_PAGE_ERROR_REASON = "The project could not be loaded.";
export const PROJECT_PAGE_BAD_DATA_REASON =
  "The project reply from the Record machine could not be read.";
export const PROJECT_PAGE_EMPTY_TITLE = "Nothing here yet";
export const PROJECT_PAGE_EMPTY_BODY =
  "Items, promises due and jobs for this project show here when added.";
export const PROJECT_PAGE_OFFLINE_TITLE = "You're offline";
export const PROJECT_PAGE_OFFLINE_BODY =
  "This project can't be reloaded until you're back online.";
export const PROJECT_PAGE_OFFLINE_WHY = "You're offline";
export const PROJECT_PAGE_RETRY_LABEL = "Try again";
export const PROJECT_PAGE_DUE_TITLE = "Due";
export const PROJECT_PAGE_RECENT_TITLE = "Recent";
export const PROJECT_PAGE_JOBS_TITLE = "Jobs";
export const PROJECT_PAGE_SHOW_ALL_LABEL = "Show all";
export const PROJECT_PAGE_SHOW_FEWER_LABEL = "Show fewer";
export const PROJECT_PAGE_ASK_LABEL = "Ask";
export const PROJECT_PAGE_ASK_ARIA_LABEL = "Ask about this project";
export const PROJECT_PAGE_NEW_JOB_LABEL = "New job";
export const PROJECT_PAGE_NEW_JOB_ARIA_LABEL = "New job for this project";
export const PROJECT_PAGE_ADD_NOTE_LABEL = "Add a note";
export const PROJECT_PAGE_ADD_NOTE_ARIA_LABEL = "Add a note to this project";
export const PROJECT_PAGE_FIND_LABEL = "Find";
export const PROJECT_PAGE_FIND_ARIA_LABEL = "Find in this project";
export const PROJECT_PAGE_BACK_LABEL = "Projects";
export const PROJECT_PAGE_BACK_ARIA_LABEL = "Back to Projects";
export const PROJECT_PAGE_EMPTY_SECTION_LABEL = "Project";
export const PROJECT_PAGE_GROUP_LIMIT = 5;
export const PROJECT_PAGE_OPEN_ITEM_LABEL = "Open item";
export const PROJECT_PAGE_OPEN_JOB_LABEL = "Open job detail";

export interface ProjectPageDue {
  id: number;
  text: string;
  /** Local calendar day, YYYY-MM-DD. */
  due: string;
}

export interface ProjectPageJobs {
  running: JobRow[];
  waiting: JobRow[];
}

export interface ProjectPageReply {
  project: ProjectSummary;
  due: ProjectPageDue[];
  recent: ProjectItem[];
  jobs: ProjectPageJobs;
  lastChanged: string;
}

export interface ProjectPageHeader {
  id: number;
  name: string;
  life: ProjectSummary["life"];
  lifeWords: string;
  counts: ProjectCounts;
  total: number;
  lastChanged: string;
  /** "Last changed today", or "Last changed not known". */
  lastChangedLine: string;
  countsLine: string;
}

export interface ProjectPageLine {
  key: string;
  title: string;
  line: string;
  overdue?: boolean;
  item?: ProjectItemView;
  due?: ProjectPageDue;
  job?: JobRow;
  status?: JobRow["status"];
}

export interface ProjectPageGroup {
  key: "due" | "recent" | "jobs";
  title: string;
  /** The true number in the whole group, not just the rows shown. */
  count: number;
  lines: ProjectPageLine[];
  /** At most five rows, or every loaded row when the group is expanded. */
  shown: ProjectPageLine[];
  expanded: boolean;
  capped: boolean;
  showAllLabel: string | null;
}

export interface ProjectPageExpanded {
  due?: boolean;
  recent?: boolean;
  jobs?: boolean;
}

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

function safeKind(value: unknown): Kind {
  return value === "fact" || value === "decision" || value === "commitment" || value === "note"
    ? value
    : "note";
}

function safeProject(value: unknown, lastChanged: string): ProjectSummary | null {
  if (!isRecord(value)) return null;
  const id = countOf(value.id);
  const name = textOf(value.name).trim();
  if (id < 1 || name === "") return null;
  const counts = safeCounts(value.counts);
  const total = typeof value.total === "number" && Number.isFinite(value.total)
    ? Math.max(0, Math.floor(value.total))
    : counts.fact + counts.decision + counts.commitment + counts.note;
  const project: ProjectSummary = {
    id,
    name,
    life: value.life === "personal" ? "personal" : "work",
    counts,
    total,
  };
  const changed = lastChanged !== "" ? lastChanged : textOf(value.lastChanged);
  if (changed !== "") project.lastChanged = changed;
  return project;
}

function safeItem(value: unknown): ProjectItem | null {
  if (!isRecord(value)) return null;
  const id = countOf(value.id);
  const text = textOf(value.text);
  if (id < 1 || text === "") return null;
  const source = isRecord(value.source) ? value.source : {};
  const importedAt = textOf(value.importedAt);
  return {
    id,
    kind: safeKind(value.kind),
    text,
    importedAt,
    source: { title: textOf(source.title) },
  };
}

function safeDue(value: unknown): ProjectPageDue | null {
  if (!isRecord(value)) return null;
  const id = countOf(value.id);
  const text = textOf(value.text);
  const due = textOf(value.due);
  if (id < 1 || text === "" || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  return { id, text, due };
}

function safeJob(value: unknown): JobRow | null {
  if (!isRecord(value)) return null;
  const id = textOf(value.id);
  if (id === "") return null;
  const status = textOf(value.status);
  if (
    status !== "queued" && status !== "running" && status !== "needs-you"
    && status !== "passed" && status !== "failed" && status !== "stopping" && status !== "stopped"
  ) {
    return null;
  }
  const nullable = (key: string): string | null => {
    const field = value[key];
    return typeof field === "string" ? field : null;
  };
  return {
    id,
    title: textOf(value.title),
    lane: value.lane === "build" ? "build" : "research",
    status,
    spentPence: countOf(value.spentPence),
    budgetPence: countOf(value.budgetPence),
    model: nullable("model"),
    lastStep: nullable("lastStep"),
    verdict: nullable("verdict"),
    createdAt: textOf(value.createdAt),
    startedAt: nullable("startedAt"),
    endedAt: nullable("endedAt"),
  };
}

function safeJobs(value: unknown): ProjectPageJobs {
  if (Array.isArray(value)) {
    const running: JobRow[] = [];
    const waiting: JobRow[] = [];
    for (const entry of value) {
      const job = safeJob(entry);
      if (!job) continue;
      if (job.status === "needs-you") waiting.push(job);
      else if (job.status === "queued" || job.status === "running" || job.status === "stopping") {
        running.push(job);
      }
    }
    return { running, waiting };
  }
  if (!isRecord(value)) return { running: [], waiting: [] };
  const rows = (list: unknown): JobRow[] => {
    if (!Array.isArray(list)) return [];
    const out: JobRow[] = [];
    for (const entry of list) {
      const job = safeJob(entry);
      if (job) out.push(job);
    }
    return out;
  };
  const runningInput = value.running ?? value.runningJobs;
  const waitingInput = value.waiting ?? value.waitingJobs;
  return { running: rows(runningInput), waiting: rows(waitingInput) };
}

/** Reads one project page reply, or null when it cannot be understood. */
export function parseProjectPageReply(value: unknown): ProjectPageReply | null {
  if (!isRecord(value)) return null;
  const topChanged = textOf(value.lastChanged);
  const project = safeProject(value.project, topChanged);
  if (project === null) return null;
  const dueInput = value.due ?? value.promisesDue;
  const recentInput = value.recent ?? value.items;
  const due: ProjectPageDue[] = [];
  if (Array.isArray(dueInput)) {
    for (const entry of dueInput) {
      const promise = safeDue(entry);
      if (promise) due.push(promise);
    }
  }
  const recent: ProjectItem[] = [];
  if (Array.isArray(recentInput)) {
    for (const entry of recentInput) {
      const item = safeItem(entry);
      if (item) recent.push(item);
    }
  }
  const jobs = safeJobs(value.jobs);
  const lastChanged = project.lastChanged ?? topChanged;
  const parsed: ProjectPageReply = {
    project,
    due,
    recent,
    jobs,
    lastChanged,
  };
  return parsed;
}

function capitalise(text: string): string {
  if (text === "") return "";
  return text[0]!.toUpperCase() + text.slice(1);
}

/** The project's header fields: name, life, counts and when it last changed. */
export function projectPageHeader(project: ProjectSummary, now: Date = new Date()): ProjectPageHeader {
  const safe = safeProject(project, "");
  const anchor = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  if (safe === null) {
    return {
      id: 0,
      name: "A project",
      life: "work",
      lifeWords: "Work",
      counts: { fact: 0, decision: 0, commitment: 0, note: 0 },
      total: 0,
      lastChanged: "",
      lastChangedLine: "Last changed not known",
      countsLine: "No items yet.",
    };
  }
  return {
    id: safe.id,
    name: safe.name,
    life: safe.life,
    lifeWords: lifeWords(safe.life),
    counts: safe.counts,
    total: safe.total,
    lastChanged: safe.lastChanged ?? "",
    lastChangedLine: capitalise(lastChangedWords(safe, anchor)),
    countsLine: projectCountsLine(safe),
  };
}

function parseDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const at = new Date(year, month - 1, day);
  if (at.getFullYear() !== year || at.getMonth() !== month - 1 || at.getDate() !== day) return null;
  return at;
}

function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The due words for one promise: "Due today", "Due 20th December" or "Due the 14th"; overdue is shown in its tag. */
export function projectDueWords(due: string, now: Date = new Date()): { line: string; overdue: boolean } {
  const at = parseDay(due);
  const anchor = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  if (at === null) return { line: "No due day", overdue: false };
  const today = dayKey(anchor);
  if (due < today) {
    return { line: `Due ${shortDay(at, anchor)}`, overdue: true };
  }
  if (due === today) return { line: "Due today", overdue: false };
  return { line: `Due ${shortDay(at, anchor)}`, overdue: false };
}

export function projectJobStatusWords(status: string): string {
  switch (status) {
    case "queued": return "Queued";
    case "running": return "Running";
    case "stopping": return "Stopping";
    case "needs-you": return "Needs you";
    case "passed": return "Passed";
    case "failed": return "Failed";
    case "stopped": return "Stopped";
    default: return "Job";
  }
}

export function projectJobLaneWords(lane: string): string {
  return lane === "build" ? "Build" : "Research";
}

/** A job row's line: only the kind when its state is tagged, else the state and the kind. */
export function projectJobLineWords(status: string, lane: string, tagged: boolean = true): string {
  const laneWords = projectJobLaneWords(lane);
  return tagged ? laneWords : `${projectJobStatusWords(status)} · ${laneWords}`;
}

function capLines(lines: ProjectPageLine[], expanded: boolean): ProjectPageLine[] {
  return expanded ? lines : lines.slice(0, PROJECT_PAGE_GROUP_LIMIT);
}

/** The Due, Recent and Jobs groups, each with its true count and capped at five rows. */
export function projectPageGroups(
  reply: ProjectPageReply,
  now: Date = new Date(),
  expanded: ProjectPageExpanded = {},
): ProjectPageGroup[] {
  const groups: ProjectPageGroup[] = [];
  const duePromises = Array.isArray(reply?.due) ? [...reply.due] : [];
  duePromises.sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id);
  if (duePromises.length > 0) {
    const lines: ProjectPageLine[] = duePromises.map((promise) => {
      const words = projectDueWords(promise.due, now);
      return {
        key: `due:${promise.id}`,
        title: promise.text.trim() === "" ? "A promise" : promise.text,
        line: words.line,
        overdue: words.overdue,
        due: promise,
      };
    });
    const open = expanded.due === true;
    groups.push({
      key: "due",
      title: PROJECT_PAGE_DUE_TITLE,
      count: duePromises.length,
      lines,
      shown: capLines(lines, open),
      expanded: open,
      capped: duePromises.length > PROJECT_PAGE_GROUP_LIMIT,
      showAllLabel: duePromises.length > PROJECT_PAGE_GROUP_LIMIT
        ? (open ? PROJECT_PAGE_SHOW_FEWER_LABEL : PROJECT_PAGE_SHOW_ALL_LABEL)
        : null,
    });
  }

  const recentItems = Array.isArray(reply?.recent) ? reply.recent : [];
  if (recentItems.length > 0) {
    const lines: ProjectPageLine[] = recentItems.map((item, index) => {
      const view = projectItemView(item, now);
      const parts = [view.kindWords, view.dateLine, view.sourceTitle].filter((part) => part !== "");
      return {
        key: `item:${view.id}:${index}`,
        title: view.text,
        line: parts.join(" · "),
        item: view,
      };
    });
    const count = Math.max(reply.project.total, recentItems.length);
    const open = expanded.recent === true;
    groups.push({
      key: "recent",
      title: PROJECT_PAGE_RECENT_TITLE,
      count,
      lines,
      shown: capLines(lines, open),
      expanded: open,
      capped: count > PROJECT_PAGE_GROUP_LIMIT,
      showAllLabel: count > PROJECT_PAGE_GROUP_LIMIT
        ? (open ? PROJECT_PAGE_SHOW_FEWER_LABEL : PROJECT_PAGE_SHOW_ALL_LABEL)
        : null,
    });
  }

  const running = Array.isArray(reply?.jobs?.running) ? reply.jobs.running : [];
  const waiting = Array.isArray(reply?.jobs?.waiting) ? reply.jobs.waiting : [];
  const jobs = [...waiting, ...running];
  if (jobs.length > 0) {
    const lines: ProjectPageLine[] = jobs.map((job) => ({
      key: `job:${job.id}`,
      title: job.title.trim() === "" ? "A job" : job.title,
      line: projectJobLineWords(job.status, job.lane),
      status: job.status,
      job,
    }));
    const open = expanded.jobs === true;
    groups.push({
      key: "jobs",
      title: PROJECT_PAGE_JOBS_TITLE,
      count: jobs.length,
      lines,
      shown: capLines(lines, open),
      expanded: open,
      capped: jobs.length > PROJECT_PAGE_GROUP_LIMIT,
      showAllLabel: jobs.length > PROJECT_PAGE_GROUP_LIMIT
        ? (open ? PROJECT_PAGE_SHOW_FEWER_LABEL : PROJECT_PAGE_SHOW_ALL_LABEL)
        : null,
    });
  }
  return groups;
}

export interface ProjectPageSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  reply: unknown;
  now?: Date;
  expanded?: ProjectPageExpanded;
}

export type ProjectPageSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | {
    kind: "empty";
    project: ProjectSummary;
    header: ProjectPageHeader;
    title: string;
    body: string;
  }
  | {
    kind: "one" | "many";
    project: ProjectSummary;
    header: ProjectPageHeader;
    countsLine: string;
    groups: ProjectPageGroup[];
  };

/** Which designed state the project page is in for any input. Offline wins over all else. */
export function projectPageSurface(input: ProjectPageSurfaceInput): ProjectPageSurfaceState {
  const value: unknown = input;
  if (!isRecord(value)) throw new TypeError("project page surface input must be an object");
  if (value.online !== true) {
    return {
      kind: "offline",
      title: PROJECT_PAGE_OFFLINE_TITLE,
      body: PROJECT_PAGE_OFFLINE_BODY,
      why: PROJECT_PAGE_OFFLINE_WHY,
    };
  }
  if (value.error !== null && value.error !== undefined) {
    const reason = typeof value.error === "string" && value.error.trim() !== ""
      ? value.error
      : PROJECT_PAGE_ERROR_REASON;
    return { kind: "error", title: PROJECT_PAGE_ERROR_TITLE, reason };
  }
  if (Boolean(value.loading) || value.reply === null || value.reply === undefined) {
    return { kind: "loading", label: PROJECT_PAGE_LOADING_LABEL };
  }
  const reply = parseProjectPageReply(value.reply);
  if (reply === null) {
    return { kind: "error", title: PROJECT_PAGE_ERROR_TITLE, reason: PROJECT_PAGE_BAD_DATA_REASON };
  }
  const now = value.now instanceof Date && Number.isFinite(value.now.getTime()) ? value.now : new Date();
  const expanded = isRecord(value.expanded) ? value.expanded as ProjectPageExpanded : {};
  const project = reply.project;
  const header = projectPageHeader(project, now);
  const groups = projectPageGroups(reply, now, expanded);
  const jobsCount = reply.jobs.running.length + reply.jobs.waiting.length;
  const contentCount = Math.max(project.total, reply.due.length + jobsCount);
  if (contentCount === 0) {
    return {
      kind: "empty",
      project,
      header,
      title: PROJECT_PAGE_EMPTY_TITLE,
      body: PROJECT_PAGE_EMPTY_BODY,
    };
  }
  return {
    kind: contentCount === 1 ? "one" : "many",
    project,
    header,
    countsLine: header.countsLine,
    groups,
  };
}

/** What the live region says when the project page changes state. Errors are alerts. */
export function projectPageAnnouncement(state: ProjectPageSurfaceState): string {
  const value: unknown = state;
  if (!isRecord(value)) return "";
  switch (value.kind) {
    case "loading":
      return typeof value.label === "string" && value.label.length > 0
        ? value.label
        : PROJECT_PAGE_LOADING_LABEL;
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

/** The words put in the Chat composer for this project. */
export function askAboutProjectPrompt(name: string): string {
  const clean = typeof name === "string" ? name.trim() : "";
  return `About ${clean === "" ? "this project" : clean}: `;
}

export const projectAskPrompt = askAboutProjectPrompt;

export const PROJECTS_TAB_TITLE = "Projects · AGNTI";

/** The browser tab's name while one project's page shows. */
export function projectPageTabTitle(name: string): string {
  const clean = typeof name === "string" ? name.trim() : "";
  return `${clean === "" ? "Project" : clean} · AGNTI`;
}

/** A project page reply with only the project's name changed, leaving every group and count in place. */
export function renameProjectInPageReply(value: ProjectPageReply, name: string): ProjectPageReply;
export function renameProjectInPageReply(value: unknown, name: string): unknown;
export function renameProjectInPageReply(value: unknown, name: string): unknown {
  const clean = typeof name === "string" ? name.replace(/\u0000/g, "").trim() : "";
  if (clean === "" || !isRecord(value) || !isRecord(value.project)) return value;
  if (value.project.name === clean) return value;
  return { ...value, project: { ...value.project, name: clean } };
}

/** What a row of the Due, Recent or Jobs group opens when chosen. */
export type ProjectPageRowAction =
  | { kind: "item"; id: number; address: string }
  | { kind: "job"; id: string };

/** The address of one item read from its project's page. */
export function projectPageItemAddress(projectId: number, itemId: number): string {
  const project = Math.max(1, Math.trunc(projectId));
  const item = Math.max(1, Math.trunc(itemId));
  return itemAddress(projectPageAddress(project), "", item);
}

/** The item or job a project page row opens, or null when the row shows neither. */
export function projectPageRowAction(projectId: number, line: ProjectPageLine): ProjectPageRowAction | null {
  if (!line || typeof line !== "object") return null;
  if (line.job && typeof line.job.id === "string" && line.job.id !== "") {
    return { kind: "job", id: line.job.id };
  }
  if (line.item && Number.isFinite(line.item.id) && line.item.id >= 1) {
    return {
      kind: "item",
      id: line.item.id,
      address: projectPageItemAddress(projectId, line.item.id),
    };
  }
  if (line.due && Number.isFinite(line.due.id) && line.due.id >= 1) {
    return {
      kind: "item",
      id: line.due.id,
      address: projectPageItemAddress(projectId, line.due.id),
    };
  }
  return null;
}

/** The app address of one project's page, or null when the path is not one. */
export function projectPageAddress(id: number): string {
  return `/projects/${Math.max(1, Math.trunc(id))}`;
}

export const projectAddress = projectPageAddress;

export function readProjectPageId(pathname: string): number | null {
  if (typeof pathname !== "string") return null;
  const match = /^\/projects\/([1-9]\d*)$/.exec(pathname);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id >= 1 ? id : null;
}

/** One project's number from a page address or the old `/projects?project=<id>` link. */
export function readProjectPageLink(pathname: string, search: unknown = ""): number | null {
  const fromPath = readProjectPageId(pathname);
  if (fromPath !== null) return fromPath;
  if (pathname !== "/projects" && pathname !== "/projects/") return null;
  if (typeof search !== "string") return null;
  const query = search.startsWith("?") ? search.slice(1) : search;
  if (query === "") return null;
  try {
    const raw = new URLSearchParams(query).get("project");
    if (raw === null || !/^[1-9]\d*$/.test(raw.trim())) return null;
    const id = Number(raw.trim());
    return Number.isSafeInteger(id) && id >= 1 ? id : null;
  } catch {
    return null;
  }
}
