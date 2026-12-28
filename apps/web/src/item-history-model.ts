// The item reader's "Earlier versions" section: one row for each version and its states. No React here.
import { shortDay } from "./dates.ts";
import { kindWords } from "./search-model.ts";
import type { Kind } from "./api.ts";
import type { ItemData } from "./item-reader-model.ts";
import { ITEM_READER_CONFIDENTIAL_LABEL } from "./item-reader-model.ts";

export const ITEM_HISTORY_TITLE = "Earlier versions";
export const ITEM_HISTORY_LOADING_LINE = "Loading earlier versions";
export const ITEM_HISTORY_ERROR_TITLE = "Couldn't load earlier versions";
export const ITEM_HISTORY_ERROR_REASON = "The earlier versions could not be read.";
export const ITEM_HISTORY_RETRY_LABEL = "Try again";
export const ITEM_HISTORY_OFFLINE_WHY = "You're offline";
export const ITEM_HISTORY_OFFLINE_BODY =
  "Earlier versions can't be loaded until you're back online.";
export const ITEM_HISTORY_THIS_ONE_LABEL = "This one";

const KINDS = new Set<string>(["fact", "decision", "commitment", "note"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isKind(value: unknown): value is Kind {
  return typeof value === "string" && KINDS.has(value);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function safeDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const trimmed = value.trim();
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00`).getTime()
    : Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

function anchorDate(value: unknown): Date {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date();
}

function isHistoryItem(value: unknown): value is ItemData {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "number" || !Number.isSafeInteger(value.id) || value.id < 1) return false;
  if (!isKind(value.kind)) return false;
  if (typeof value.text !== "string" || value.text.trim() === "") return false;
  if (typeof value.importedAt !== "string" || !Number.isFinite(Date.parse(value.importedAt))) return false;
  if (value.validUntil !== undefined && value.validUntil !== null && typeof value.validUntil !== "string") {
    return false;
  }
  if (value.confidential !== undefined && typeof value.confidential !== "boolean") return false;
  return true;
}

function parseList(value: unknown): ItemData[] | null {
  if (!Array.isArray(value)) return null;
  const out: ItemData[] = [];
  for (const entry of value) {
    if (!isHistoryItem(entry)) return null;
    out.push(entry);
  }
  return out;
}

/** Every version in a server reply, oldest first, or null when the reply's shape is not expected. */
export function parseItemHistoryReply(value: unknown): ItemData[] | null {
  if (!isRecord(value) || !Array.isArray(value.history)) return null;
  return parseList(value.history);
}

/** Every version from either the server reply or its history list, or null when the shape is not expected. */
export function parseItemHistory(value: unknown): ItemData[] | null {
  if (Array.isArray(value)) return parseList(value);
  return parseItemHistoryReply(value);
}

/** True when an item has more than one version, judged from its replacement links. */
export function itemHasHistory(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.supersedes !== null && value.supersedes !== undefined) return true;
  if (value.supersededBy !== null && value.supersededBy !== undefined) return true;
  const item = isRecord(value.item) ? value.item : null;
  if (item === null) return false;
  if (item.supersedes !== null && item.supersedes !== undefined) return true;
  if (item.supersededBy !== null && item.supersededBy !== undefined) return true;
  if (item.replacedBy !== null && item.replacedBy !== undefined) return true;
  return false;
}

export const itemHasVersions = itemHasHistory;

export interface ItemHistoryRow {
  id: number;
  kind: Kind;
  kindWords: string;
  /** Shown only when this version's kind differs from the current one. */
  showKind: boolean;
  text: string;
  /** "until the 22nd" when this version stopped being current, else null. */
  untilLine: string | null;
  confidential: boolean;
  current: boolean;
  label: string;
}

export interface ItemHistoryCurrent {
  id?: number | null;
  kind?: Kind | null;
}

/** Every version as one row, newest first, with its words, kind when new, and when it was current. */
export function itemHistoryRows(
  items: readonly ItemData[],
  current: ItemHistoryCurrent = {},
  now: Date = new Date(),
): ItemHistoryRow[] {
  const anchor = anchorDate(now);
  const newestFirst = Array.isArray(items) ? [...items].reverse() : [];
  const currentId = typeof current.id === "number" && Number.isSafeInteger(current.id) ? current.id : null;
  const currentKind = isKind(current.kind) ? current.kind : null;
  return newestFirst.map((item, index) => {
    const kind = isKind(item.kind) ? item.kind : "note";
    const newer = index > 0 ? newestFirst[index - 1] : null;
    const until = safeDate(item.validUntil)
      ?? (newer ? safeDate(newer.validFrom) ?? safeDate(newer.importedAt) : null);
    const untilLine = until ? `until ${shortDay(until, anchor)}` : null;
    const words = kindWords(kind);
    const showKind = currentKind !== null && kind !== currentKind;
    const isCurrent = currentId !== null && item.id === currentId;
    const confidential = item.confidential === true;
    const label = [
      showKind ? words : "",
      textOf(item.text),
      untilLine ?? "",
      isCurrent ? ITEM_HISTORY_THIS_ONE_LABEL : "",
      confidential ? ITEM_READER_CONFIDENTIAL_LABEL : "",
    ].filter((part) => part !== "").join(", ");
    return {
      id: item.id,
      kind,
      kindWords: words,
      showKind,
      text: textOf(item.text),
      untilLine,
      confidential,
      current: isCurrent,
      label,
    };
  });
}

export interface ItemHistorySurfaceInput {
  online?: boolean;
  open?: boolean;
  loading?: boolean;
  error?: string | null;
  /** The history list or the server's `{ history: [...] }` reply. */
  history?: unknown;
  /** The item reader's view or another item value with its replacement links. */
  view?: unknown;
  hasVersions?: boolean;
  currentId?: number | null;
  currentKind?: Kind | null;
  now?: Date;
}

export type ItemHistorySurfaceState =
  | { kind: "hidden" }
  | { kind: "closed"; title: string; count: number | null }
  | { kind: "loading"; title: string; count: number | null; label: string }
  | {
      kind: "error";
      title: string;
      count: number | null;
      errorTitle: string;
      reason: string;
      retryLabel: string;
    }
  | {
      kind: "offline";
      title: string;
      count: number | null;
      why: string;
      body: string;
    }
  | { kind: "versions"; title: string; count: number; rows: ItemHistoryRow[] };

/** Which designed state the earlier versions section is in for any input. */
export function itemHistorySurface(input: ItemHistorySurfaceInput): ItemHistorySurfaceState {
  const value: unknown = input;
  const record: Record<string, unknown> = isRecord(value) ? value : {};
  const view = record.view;
  let hasVersions: boolean;
  if (typeof record.hasVersions === "boolean") hasVersions = record.hasVersions;
  else if (view !== undefined && view !== null) hasVersions = itemHasHistory(view);
  else hasVersions = true;
  if (!hasVersions) return { kind: "hidden" };

  const rawHistory = record.history;
  const hasHistory = rawHistory !== undefined && rawHistory !== null;
  const items = hasHistory ? parseItemHistory(rawHistory) : null;
  if (hasHistory && items === null) return { kind: "hidden" };
  if (items !== null && items.length <= 1) return { kind: "hidden" };

  const viewRecord = isRecord(view) ? view : null;
  const currentId = typeof record.currentId === "number"
    ? record.currentId
    : viewRecord !== null && typeof viewRecord.id === "number"
      ? viewRecord.id
      : null;
  const rawKind = record.currentKind ?? viewRecord?.kind;
  const currentKind = isKind(rawKind) ? rawKind : null;
  const anchor = anchorDate(record.now);
  const rows = items !== null
    ? itemHistoryRows(items, { id: currentId, kind: currentKind }, anchor)
    : [];
  const count = items !== null ? rows.length : null;
  const title = ITEM_HISTORY_TITLE;

  if (record.open !== true) return { kind: "closed", title, count };
  if (items !== null) return { kind: "versions", title, count: rows.length, rows };
  if (record.online === false) {
    return {
      kind: "offline",
      title,
      count,
      why: ITEM_HISTORY_OFFLINE_WHY,
      body: ITEM_HISTORY_OFFLINE_BODY,
    };
  }
  const error = typeof record.error === "string" && record.error.trim() !== ""
    ? record.error.trim()
    : null;
  if (error !== null) {
    return {
      kind: "error",
      title,
      count,
      errorTitle: ITEM_HISTORY_ERROR_TITLE,
      reason: error,
      retryLabel: ITEM_HISTORY_RETRY_LABEL,
    };
  }
  return { kind: "loading", title, count: null, label: ITEM_HISTORY_LOADING_LINE };
}
