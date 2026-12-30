// What changed since you last looked: plain rows, and the time you last looked kept on this device.
import { clock, recentDay } from "./dates.ts";
import type { ActivityKind } from "./today-api.ts";

export const ACTIVITY_GROUP_TITLE = "Since you last looked";
export const ACTIVITY_SHOW_ALL = "Show all";
export const ACTIVITY_PREVIEW_LIMIT = 3;
export const ACTIVITY_LIMIT = 30;
export const LAST_LOOKED_KEY = "agnti.last-looked";
export const ACTIVITY_DAY_MS = 24 * 60 * 60 * 1000;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

export const ACTIVITY_KIND_WORDS: Record<ActivityKind, string> = {
  added: "Added",
  imported: "Imported",
  "job-finished": "Job finished",
  "job-stopped": "Job stopped",
  "approval-asked": "Approval asked",
  backup: "Backup",
};

export interface ActivityRow {
  key: string;
  title: string;
  detail: string;
  words: string;
  opens: string | null;
}

export interface ActivityGroup {
  title: string;
  rows: ActivityRow[];
  total: number;
  more: number;
}

type StorageLike = Pick<Storage, "getItem" | "setItem"> | null | undefined;

function deviceStore(): StorageLike {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function validTime(value: unknown): number | null {
  return typeof value === "string" && ISO_TIME.test(value) && Number.isFinite(Date.parse(value))
    ? Date.parse(value)
    : null;
}

/** The time to ask the server about: what is kept on this device, or 24 hours ago. */
export function readLastLooked(now = new Date(), storage: StorageLike = deviceStore()): string {
  try {
    const kept = storage?.getItem(LAST_LOOKED_KEY);
    if (validTime(kept) !== null) return kept as string;
  } catch {
    // Storage can be off; 24 hours is the fallback.
  }
  const ms = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  return new Date(ms - ACTIVITY_DAY_MS).toISOString();
}

/** Remember when the person left Today; never throws. */
export function writeLastLooked(now = new Date(), storage: StorageLike = deviceStore()): void {
  try {
    const ms = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
    storage?.setItem(LAST_LOOKED_KEY, new Date(ms).toISOString());
  } catch {
    // Nothing to remember when storage is off.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** Clean rows from a reply or a list of events, newest first, with plain times from dates.ts. */
export function activityRows(value: unknown, limit = ACTIVITY_LIMIT): ActivityRow[] {
  const raw = isRecord(value) ? own(value, "events") : value;
  if (!Array.isArray(raw)) return [];
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (cap === 0) return [];

  const dated: (ActivityRow & { atMs: number; order: number })[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!isRecord(entry)) continue;
    const at = own(entry, "at");
    const atMs = validTime(at);
    const title = typeof own(entry, "title") === "string" ? (own(entry, "title") as string).trim() : "";
    const kind = own(entry, "kind");
    if (atMs === null || title === "" || typeof kind !== "string" || !(kind in ACTIVITY_KIND_WORDS)) continue;
    const project = typeof own(entry, "project") === "string" ? (own(entry, "project") as string).trim() : "";
    const opens = typeof own(entry, "opens") === "string" && (own(entry, "opens") as string).startsWith("/")
      ? (own(entry, "opens") as string)
      : null;
    const time = `${recentDay(new Date(atMs))} at ${clock(new Date(atMs))}`;
    const detail = [ACTIVITY_KIND_WORDS[kind as ActivityKind], project, time].filter(Boolean).join(" · ");
    dated.push({
      // By what it is and not by its place, which changes when one above it is shown elsewhere.
      key: `${atMs}:${kind}:${title}`,
      atMs,
      order: i,
      title,
      detail,
      words: `${title} · ${detail}`,
      opens,
    });
  }
  dated.sort((a, b) => b.atMs - a.atMs || a.order - b.order);
  return dated.slice(0, cap).map(({ key, title, detail, words, opens }) => ({
    key, title, detail, words, opens,
  }));
}

/** The last group on Today, or null when nothing changed so it is not drawn. */
export function activityGroup(value: unknown): ActivityGroup | null {
  const rows = activityRows(value);
  if (rows.length === 0) return null;
  return {
    title: ACTIVITY_GROUP_TITLE,
    rows: rows.slice(0, ACTIVITY_PREVIEW_LIMIT),
    total: rows.length,
    more: Math.max(0, rows.length - ACTIVITY_PREVIEW_LIMIT),
  };
}
