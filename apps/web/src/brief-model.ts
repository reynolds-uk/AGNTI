import { when } from "./dates.ts";

const maxLines = 5;
const staleHours = 12;
const staleMs = staleHours * 60 * 60 * 1000;

export type Brief = {
  headline: string;
  sections: { title: string; lines: string[] }[];
  madeAt: string;
};

export type BriefView = {
  title: "Good morning" | "Good afternoon" | "Good evening";
  headline: string;
  time: string;
  sections: { title: string; lines: string[]; more: number }[];
  stale: boolean;
};

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: AnyRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function own(value: AnyRecord, key: string): unknown {
  return hasOwn(value, key) ? value[key] : undefined;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function timeOf(value: unknown): number {
  if (!(value instanceof Date)) return Number.NaN;
  const time = value.getTime();
  return Number.isFinite(time) ? time : Number.NaN;
}

function madeAtOf(value: unknown): number {
  if (typeof value !== "string") return Number.NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : Number.NaN;
}

function safeSections(value: unknown): { title: string; lines: string[] }[] {
  if (!Array.isArray(value)) return [];
  const sections: { title: string; lines: string[] }[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const rawLines = own(entry, "lines");
    const lines = Array.isArray(rawLines)
      ? rawLines.filter((line): line is string => typeof line === "string")
      : [];
    sections.push({ title: textOf(own(entry, "title")), lines });
  }
  return sections;
}

function greeting(now: Date): BriefView["title"] {
  const time = timeOf(now);
  const hour = Number.isNaN(time) ? 0 : new Date(time).getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function dayPart(now: Date): "morning" | "afternoon" | "evening" | null {
  const time = timeOf(now);
  if (Number.isNaN(time)) return null;
  const hour = new Date(time).getHours();
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** A headline's time of day follows the clock it is read at, never a stale one. */
export function headlineAt(headline: string, now: Date): string {
  const part = dayPart(now);
  if (part === null || headline === "") return headline;
  return headline.replace(/\b(morning|afternoon|evening)\b/gi, (word) => {
    if (word === word.toUpperCase()) return part.toUpperCase();
    if (word.charAt(0) === word.charAt(0).toUpperCase()) {
      return part.charAt(0).toUpperCase() + part.slice(1);
    }
    return part;
  });
}

function normalizedTitle(text: string): string {
  return text.trim().toLowerCase();
}

/** True when a brief section is already shown by one of Today's groups below. */
export function briefSectionRepeatsGroup(sectionTitle: string, groupTitles: string[]): boolean {
  const section = normalizedTitle(sectionTitle);
  if (section === "" || !Array.isArray(groupTitles)) return false;
  for (const raw of groupTitles) {
    if (typeof raw !== "string") continue;
    const group = normalizedTitle(raw);
    if (group === "") continue;
    if (section === group) return true;
    if (group === "due" && (section === "due today" || section === "overdue")) {
      return true;
    }
  }
  return false;
}

export function briefView(b: Brief, now: Date, groupTitles: string[] = []): BriefView {
  const value: unknown = b;
  const record: AnyRecord = isRecord(value) ? value : {};
  const sections = safeSections(own(record, "sections")).map((section) => ({
    title: section.title,
    lines: section.lines.slice(0, maxLines),
    more: Math.max(0, section.lines.length - maxLines),
  }));
  const nowMs = timeOf(now);
  const madeAt = madeAtOf(own(record, "madeAt"));
  const stale = nowMs - madeAt > staleMs;
  // The one line under the headline carries the age too, so it is said once.
  const time = Number.isNaN(madeAt)
    ? ""
    : `${when(new Date(madeAt))}${stale ? BRIEF_STALE_SUFFIX : ""}`;
  const groups = Array.isArray(groupTitles) ? groupTitles : [];
  const shown = groups.length === 0
    ? sections
    : sections.filter((section) => !briefSectionRepeatsGroup(section.title, groups));
  return {
    title: greeting(now),
    headline: headlineAt(textOf(own(record, "headline")), now),
    time,
    sections: shown,
    stale,
  };
}

export const BRIEF_LOADING_LABEL = "Loading the brief";
export const BRIEF_ERROR_TITLE = "The brief did not load";
export const BRIEF_ERROR_REASON = "The brief could not be loaded.";
export const BRIEF_EMPTY_TITLE = "Nothing in the brief yet";
export const BRIEF_EMPTY_BODY =
  "When approvals, jobs or promises need you, they show here.";
export const BRIEF_OFFLINE_TITLE = "You're offline";
export const BRIEF_OFFLINE_BODY =
  "The brief can't be loaded until you're back online.";
export const BRIEF_OFFLINE_WHY = "You're offline";
export const BRIEF_RETRY_LABEL = "Try again";
const STALE_AGE = "over 12 hours ago";
export const BRIEF_STALE_SUFFIX = `, ${STALE_AGE}`;
/** The old separate foot note, kept for cached cards that still draw it. */
export const BRIEF_STALE_NOTE = `Written ${STALE_AGE}`;

export interface BriefSurfaceInput {
  online: boolean;
  brief: Brief | null;
  now: Date;
  loading: boolean;
  error: string | null;
  groupTitles?: string[];
}

export type BriefSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string }
  | { kind: "one"; view: BriefView; lines: number }
  | { kind: "many"; view: BriefView; lines: number };

function emptyState(): Extract<BriefSurfaceState, { kind: "empty" }> {
  return {
    kind: "empty",
    title: BRIEF_EMPTY_TITLE,
    body: BRIEF_EMPTY_BODY,
  };
}

/** Which designed state the brief card is in for any input. Offline wins over all else. */
export function briefSurface(input: BriefSurfaceInput): BriefSurfaceState {
  const value: unknown = input;
  const record: AnyRecord = isRecord(value) ? value : {};
  if (own(record, "online") !== true) {
    return {
      kind: "offline",
      title: BRIEF_OFFLINE_TITLE,
      body: BRIEF_OFFLINE_BODY,
      why: BRIEF_OFFLINE_WHY,
    };
  }
  const error = own(record, "error");
  if (error !== null && error !== undefined) {
    const reason =
      typeof error === "string" && error.trim().length > 0
        ? error
        : BRIEF_ERROR_REASON;
    return {
      kind: "error",
      title: BRIEF_ERROR_TITLE,
      reason,
    };
  }
  if (Boolean(own(record, "loading"))) {
    return { kind: "loading", label: BRIEF_LOADING_LABEL };
  }
  const rawBrief = own(record, "brief");
  if (rawBrief === null || rawBrief === undefined) {
    return emptyState();
  }
  const now = own(record, "now") as Date;
  const fullView = briefView(rawBrief as Brief, now);
  const lines = fullView.sections.reduce(
    (sum, section) => sum + section.lines.length + section.more,
    0,
  );
  if (lines === 0) {
    return emptyState();
  }
  const rawGroups = own(record, "groupTitles");
  const groupTitles = Array.isArray(rawGroups)
    ? rawGroups.filter((title): title is string => typeof title === "string")
    : [];
  const view = groupTitles.length === 0 ? fullView : briefView(rawBrief as Brief, now, groupTitles);
  return lines === 1
    ? { kind: "one", view, lines }
    : { kind: "many", view, lines };
}

/** What the live region says when the brief card changes state. Errors are alerts. */
export function briefAnnouncement(state: BriefSurfaceState): string {
  const value: unknown = state;
  if (!isRecord(value) || !hasOwn(value, "kind")) return "";
  switch (own(value, "kind")) {
    case "loading": {
      const label = own(value, "label");
      return typeof label === "string" && label.trim().length > 0
        ? label
        : BRIEF_LOADING_LABEL;
    }
    case "offline":
      return "You're offline.";
    case "empty": {
      const title = own(value, "title");
      return typeof title === "string" && title.trim().length > 0
        ? `${title}.`
        : "";
    }
    case "one":
    case "many":
      return "Brief loaded.";
    case "error":
      return "";
    default:
      return "";
  }
}
