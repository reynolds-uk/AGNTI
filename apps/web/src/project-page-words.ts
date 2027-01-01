// The project page's fixed words: labels, titles, reasons and the lines its
// rows and live region say. No behaviour beyond choosing words.
import { shortDay } from "./dates.ts";
import type { ProjectPageSurfaceState } from "./project-page-model.ts";

export const PROJECT_PAGE_LOADING_LABEL = "Loading project";
export const PROJECT_PAGE_ERROR_TITLE = "Couldn't load this project";
export const PROJECT_PAGE_ERROR_REASON = "The project could not be loaded.";
export const PROJECT_PAGE_BAD_DATA_REASON =
  "The answer from AGNTI could not be read. Try again.";
export const PROJECT_PAGE_EMPTY_TITLE = "Nothing here yet";
export const PROJECT_PAGE_EMPTY_BODY =
  "Items, promises due and jobs for this project show here when added.";
export const PROJECT_PAGE_OFFLINE_TITLE = "You're offline";
export const PROJECT_PAGE_OFFLINE_BODY =
  "This project can't be reloaded until you're back online.";
export const PROJECT_PAGE_OFFLINE_WHY = "You're offline";
export const PROJECT_PAGE_RETRY_LABEL = "Try again";
export const PROJECT_PAGE_DUE_TITLE = "Promises";
export const PROJECT_PAGE_NO_DAY = "No day yet";
export const PROJECT_PAGE_RECENT_TITLE = "Recent";
export const PROJECT_PAGE_JOBS_TITLE = "Jobs";
export const PROJECT_PAGE_SHOW_ALL_LABEL = "Show all";
export const PROJECT_PAGE_SHOW_FEWER_LABEL = "Show fewer";
export const PROJECT_PAGE_ASK_LABEL = "Ask";
export const PROJECT_PAGE_ASK_ARIA_LABEL = "Ask about this project";
export const PROJECT_PAGE_NEW_JOB_LABEL = "Job";
export const PROJECT_PAGE_NEW_JOB_ARIA_LABEL = "New job for this project";
export const PROJECT_PAGE_ADD_NOTE_LABEL = "Note";
export const PROJECT_PAGE_ADD_NOTE_ARIA_LABEL = "Add a note to this project";
export const PROJECT_PAGE_FIND_LABEL = "Find";
export const PROJECT_PAGE_FIND_ARIA_LABEL = "Find in this project";
export const PROJECT_PAGE_BACK_LABEL = "Projects";
export const PROJECT_PAGE_BACK_ARIA_LABEL = "Back to Projects";
export const PROJECT_PAGE_EMPTY_SECTION_LABEL = "Project";
export const PROJECT_PAGE_OPEN_ITEM_LABEL = "Open item";
export const PROJECT_PAGE_OPEN_JOB_LABEL = "Open job detail";
export const PROJECTS_TAB_TITLE = "Projects · AGNTI";
export const PROJECT_PAGE_TAB_TITLE = "Project · AGNTI";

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

/** What the live region says when the project page changes state. Errors are alerts. */
export function projectPageAnnouncement(state: ProjectPageSurfaceState): string {
  const value: unknown = state;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  switch (record.kind) {
    case "loading":
      return typeof record.label === "string" && record.label.length > 0
        ? record.label
        : PROJECT_PAGE_LOADING_LABEL;
    case "offline":
      return "You're offline.";
    case "empty":
      return typeof record.title === "string" && record.title.length > 0
        ? `${record.title}.`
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
