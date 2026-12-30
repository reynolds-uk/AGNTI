// T88-04: the words and rules for System's "Other AI apps" section and its overview door.
import { clock, recentDay } from "./dates.ts";
import { countWords } from "./count-words.ts";
import { guide } from "./guide.ts";

export const SYSTEM_APPS_TITLE = "Other AI apps";
export const SYSTEM_APPS_LEAD =
  "Another AI app can read your notes here. It cannot change anything, and is never offered a confidential one.";
export const SYSTEM_APPS_STATE_TITLE = "State";
export const SYSTEM_APPS_OFFERS_TITLE = "What is offered";
export const SYSTEM_APPS_ADDRESS_TITLE = "Address for the app";
export const SYSTEM_APPS_READS_TITLE = "Reads today";
export const SYSTEM_APPS_LAST_READ_TITLE = "Last read";
export const SYSTEM_APPS_CONFIG_LINE =
  "This is switched on and off in the settings file on the computer AGNTI runs on.";
export const SYSTEM_APPS_DOCS_HREF = guide("other-apps");
export const SYSTEM_APPS_DOCS_LABEL = "How other AI apps are set up";

export const SYSTEM_APPS_LOADING_LABEL = "Loading other AI apps";
export const SYSTEM_APPS_ERROR_TITLE = "The other AI apps status could not be loaded";
export const SYSTEM_APPS_ERROR_REASON = "The other AI apps status could not be loaded.";
export const SYSTEM_APPS_UNREADABLE = "Cannot be read";
export const SYSTEM_APPS_NOTHING_READ = "Nothing has read it yet";
export const SYSTEM_APPS_READS_NONE = "No reads today";
export const SYSTEM_APPS_SWITCHED_OFF = "switched off";

export type McpOffers = "work" | "personal" | "all";

export interface McpStatus {
  on: boolean;
  reason: string | null;
  offers: McpOffers;
  path: string;
  readsToday: number;
  lastReadAt: string | null;
}

export interface SystemAppsView extends McpStatus {
  stateWords: string;
  stateLine: string;
  attention: boolean;
  doorLine: string;
  offersWords: string;
  offersShort: string;
  readsTodayWords: string;
  lastReadWords: string;
}

const OFFERS = new Set<string>(["work", "personal", "all"]);

const OFFERS_WORDS: Record<McpOffers, string> = {
  work: "Work projects only",
  personal: "Personal projects only",
  all: "All projects, and items in no project",
};

const OFFERS_SHORT: Record<McpOffers, string> = {
  work: "Work projects",
  personal: "Personal projects",
  all: "All projects",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True only for the server's GET /api/mcp/status reply, with every field of the right shape. */
export function isMcpStatus(value: unknown): value is McpStatus {
  try {
    if (!isRecord(value)) return false;
    for (const key of ["on", "reason", "offers", "path", "readsToday", "lastReadAt"]) {
      if (!Object.hasOwn(value, key)) return false;
    }
    const on = value.on;
    if (typeof on !== "boolean") return false;
    const reason = value.reason;
    if (on) {
      if (reason !== null) return false;
    } else if (typeof reason !== "string" || reason.trim() === "") {
      return false;
    }
    if (typeof value.offers !== "string" || !OFFERS.has(value.offers)) return false;
    if (typeof value.path !== "string" || !value.path.startsWith("/") || value.path.trim() === "") {
      return false;
    }
    const reads = value.readsToday;
    if (typeof reads !== "number" || !Number.isSafeInteger(reads) || reads < 0) return false;
    const last = value.lastReadAt;
    if (last !== null) {
      if (typeof last !== "string" || last.trim() === "") return false;
      if (!Number.isFinite(Date.parse(last))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** A clean copy of a good reply, or null when any part of it cannot be read. */
export function parseMcpStatus(value: unknown): McpStatus | null {
  if (!isMcpStatus(value)) return null;
  try {
    return {
      on: value.on,
      reason: value.on ? null : (value.reason as string).trim(),
      offers: value.offers,
      path: value.path.trim(),
      readsToday: value.readsToday,
      lastReadAt: value.lastReadAt,
    };
  } catch {
    return null;
  }
}

function readsTodayWords(reads: number): string {
  return reads === 0 ? SYSTEM_APPS_READS_NONE : `${countWords(reads, "read", "reads")} today`;
}

function lastReadWords(value: string | null, now: Date): string {
  if (value === null) return SYSTEM_APPS_NOTHING_READ;
  const at = new Date(Date.parse(value));
  const day = recentDay(at, now);
  const time = clock(at);
  if (day === "" || time === "") return SYSTEM_APPS_NOTHING_READ;
  return `Last read ${day} at ${time}`;
}

/** The section and door words for one reply, or null when it cannot be read. */
export function mcpStatusView(value: unknown, now: Date = new Date()): SystemAppsView | null {
  const status = parseMcpStatus(value);
  if (status === null) return null;
  const anchor = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const offersWords = OFFERS_WORDS[status.offers];
  const offersShort = OFFERS_SHORT[status.offers];
  const reads = readsTodayWords(status.readsToday);
  const stateWords = status.on ? "On" : "Off";
  const reason = status.reason;
  let doorLine: string;
  let attention = false;
  if (status.on) {
    doorLine = `On · ${offersShort} · ${reads}`;
  } else if (reason === SYSTEM_APPS_SWITCHED_OFF) {
    doorLine = "Off";
  } else {
    doorLine = `Off: ${reason}`;
    attention = true;
  }
  return {
    ...status,
    stateWords,
    stateLine: status.on ? "On" : `Off: ${reason}`,
    attention,
    doorLine,
    offersWords,
    offersShort,
    readsTodayWords: reads,
    lastReadWords: lastReadWords(status.lastReadAt, anchor),
  };
}

export const systemAppsView = mcpStatusView;

/** The words on the overview door: the state line, or that it cannot be read. */
export function mcpDoorLine(value: unknown, now: Date = new Date()): string {
  const view = mcpStatusView(value, now);
  return view === null ? SYSTEM_APPS_UNREADABLE : view.doorLine;
}

export const systemAppsDoorLine = mcpDoorLine;

/** The address to give another app: this page's origin and the server's path. */
export function mcpAddress(origin: string, path: string): string {
  const base = typeof origin === "string" ? origin.replace(/\/+$/, "") : "";
  const route = typeof path === "string" ? path.trim() : "";
  if (route === "") return base;
  const tail = route.startsWith("/") ? route : `/${route}`;
  return `${base}${tail}`;
}

export const systemAppsAddress = mcpAddress;
