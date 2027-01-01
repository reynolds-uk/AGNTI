// One item of the record read whole, and the states of its reader. No React here.
import { isAnswerPlace, isRecordingPlace } from "../../../packages/shared/src/answer-place.ts";
import { dayMonth, recentDay, when } from "./dates.ts";
import { kindWords } from "./search-model.ts";
import type { Kind } from "./api.ts";

export interface ItemProjectData {
  id: number;
  name: string;
  life?: "work" | "personal";
}

export interface ItemRefData {
  id: number;
  kind: Kind;
  text: string;
  importedAt?: string;
}

export interface ItemSourceData {
  id?: number;
  kind: string;
  title: string;
  locator: string | null;
  contentHash?: string | null;
  sourceDate?: string | null;
  importedAt?: string;
}

export interface ItemData {
  id: number;
  projectId?: number | null;
  kind: Kind;
  text: string;
  origin: "said" | "inferred" | "checked";
  passage: string | null;
  eventDate?: string | null;
  validFrom?: string;
  validUntil?: string | null;
  lastChecked?: string | null;
  importedAt: string;
  supersededBy?: number | null;
  confidential?: boolean;
  retractedAt?: string | null;
  source: ItemSourceData;
  title?: string;
  project?: ItemProjectData | null;
  supersedes?: ItemRefData | null;
  replacedBy?: ItemRefData | null;
}

export interface ReadItemData {
  item: ItemData;
  title?: string;
  project?: ItemProjectData | null;
  source?: ItemSourceData;
  supersedes?: ItemRefData | null;
  supersededBy?: ItemRefData | null;
  /** For a promise that still stands. */
  promise?: { done: boolean; due: string | null } | null;
}

export const ITEM_READER_TITLE = "Item";
export const ITEM_READER_LOADING_LABEL = "Loading the item";
export const ITEM_READER_ERROR_TITLE = "Couldn't load the item";
export const ITEM_READER_ERROR_REASON = "The item could not be loaded.";
export const ITEM_READER_BAD_DATA_REASON =
  "The answer from AGNTI could not be read. Try again.";
export const ITEM_READER_NOT_FOUND_TITLE = "Item not found";
export const ITEM_READER_NOT_FOUND_BODY = "There is no note with that number.";
export const ITEM_READER_OFFLINE_TITLE = "You're offline";
export const ITEM_READER_OFFLINE_BODY =
  "The item can't be loaded until you're back online.";
export const ITEM_READER_OFFLINE_WHY = "You're offline";
export const ITEM_READER_RETRY_LABEL = "Try again";
export const ITEM_CHECKED_LABEL = "Mark as checked";
export const ITEM_CHECKED_WAITING_LABEL = "Marking as checked";
export const ITEM_CHECKED_WAITING_WHY = "Marking as checked. Wait for it to finish.";
export const ITEM_CHECKED_OFFLINE_WHY = "You're offline";
export const ITEM_CHECKED_REPLACED_WHY = "This version has been replaced";
export const ITEM_CHECKED_TAKEN_BACK_WHY = "This item was taken back";
export const ITEM_CHECKED_ERROR_REASON = "The item could not be marked as checked. Try again.";
export const ITEM_CHECKED_DONE_LINE = "Checked today";
export const ITEM_CHECKED_DONE_ANNOUNCEMENT = "Marked as checked today.";
export const ITEM_READER_REPLACED_BY_LABEL = "Replaced by";
export const ITEM_READER_REPLACES_LABEL = "Replaces";
export const ITEM_READER_SOURCE_TITLE = "Source";
export const ITEM_READER_PROJECT_LABEL = "Project";
export const ITEM_READER_CONFIDENTIAL_LABEL = "Confidential";

const KIND_TITLE_WORDS: Record<string, string> = {
  note: "Note",
  decision: "Decision",
  fact: "Fact",
  commitment: "Promise",
  source: "Source",
};

/** The item's kind in a word for the reader's title, or Item when the kind is unknown. */
export function itemKindTitle(value: unknown): string {
  if (typeof value !== "string" || !Object.hasOwn(KIND_TITLE_WORDS, value)) return ITEM_READER_TITLE;
  return KIND_TITLE_WORDS[value] ?? ITEM_READER_TITLE;
}

const SOURCE_KIND_WORDS: Record<string, string> = {
  conversation: "Conversation",
  file: "File",
  web: "Web",
  pack: "Pack",
  job: "Job",
  person: "Person",
};

const ORIGIN_WORDS: Record<string, string> = {
  said: "You said it",
  checked: "Checked against its source",
  inferred: "Inferred",
};

export const ITEM_READER_QUERY = "item";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function kindOf(value: unknown): Kind {
  return value === "fact" || value === "decision" || value === "commitment" || value === "note"
    ? value
    : "note";
}

function idOf(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/** The item number in an address query, or null when it is missing or not a positive whole number. */
export function readItemId(search: unknown): number | null {
  if (typeof search !== "string") return null;
  const query = search.startsWith("?") ? search.slice(1) : search;
  try {
    const raw = new URLSearchParams(query).get(ITEM_READER_QUERY);
    if (raw === null || !/^\d+$/.test(raw.trim())) return null;
    const value = Number(raw.trim());
    return Number.isSafeInteger(value) && value >= 1 ? value : null;
  } catch {
    return null;
  }
}

/** The query string with `item` set to an item number, or removed when id is null. */
export function searchWithItem(search: unknown, id: number | null): string {
  const source = typeof search === "string" ? search : "";
  const query = source.startsWith("?") ? source.slice(1) : source;
  try {
    const params = new URLSearchParams(query);
    if (id === null) params.delete(ITEM_READER_QUERY);
    else params.set(ITEM_READER_QUERY, String(id));
    const out = params.toString();
    return out === "" ? "" : `?${out}`;
  } catch {
    return id === null ? (source.startsWith("?") ? source : "") : `?${ITEM_READER_QUERY}=${id}`;
  }
}

/** The full app-relative address for an item on a path, keeping that path. */
export function itemAddress(pathname: string, search: unknown, id: number | null): string {
  const path = typeof pathname === "string" && pathname !== "" ? pathname : "/";
  return `${path}${searchWithItem(search, id)}`;
}

export interface ItemReaderProjectView {
  id: number;
  name: string;
  life: "work" | "personal";
  lifeWords: string;
  href: string;
}

export interface ItemRefView {
  id: number;
  kind: Kind;
  kindWords: string;
  text: string;
  dateLine: string;
  label: string;
}

export interface ItemSourceView {
  title: string;
  kind: string;
  kindWords: string;
  locator: string | null;
  /** The address of the conversation it was kept from. */
  chat: string | null;
  originWords: string;
  passage: string | null;
  dateLine: string | null;
  line: string;
}

export interface ItemReaderView {
  id: number;
  kind: Kind;
  kindWords: string;
  title: string;
  itemTitle: string;
  text: string;
  dateWords: string;
  dateLine: string;
  savedAt: string;
  eventDateLine: string | null;
  checkedLine: string | null;
  validUntilLine: string | null;
  confidential: boolean;
  retracted: boolean;
  project: ItemReaderProjectView | null;
  source: ItemSourceView;
  supersedes: ItemRefView | null;
  supersededBy: ItemRefView | null;
  replacedLine: string | null;
  copyText: string;
  label: string;
}

function projectView(value: unknown): ItemReaderProjectView | null {
  if (!isRecord(value)) return null;
  const id = idOf(value.id);
  const name = textOf(value.name).trim();
  if (id === null || name === "") return null;
  const life = value.life === "personal" ? "personal" : "work";
  return {
    id,
    name,
    life,
    lifeWords: life === "personal" ? "Personal" : "Work",
    href: `/projects?project=${id}`,
  };
}

function refView(value: unknown, now: Date): ItemRefView | null {
  if (!isRecord(value)) return null;
  const id = idOf(value.id);
  const text = textOf(value.text).trim();
  if (id === null || text === "") return null;
  const kind = kindOf(value.kind);
  const words = kindWords(kind);
  const at = safeDate(value.importedAt);
  const dateLine = at ? `Saved ${when(at)}` : "";
  return {
    id,
    kind,
    kindWords: words,
    text,
    dateLine,
    label: [`${words}: ${text}`, dateLine].filter(Boolean).join(", "),
  };
}

function sourceView(item: ItemData, topSource: unknown, now: Date): ItemSourceView {
  const raw = isRecord(topSource) ? topSource : isRecord(item.source) ? item.source : {};
  const title = textOf(raw.title).trim();
  const kind = textOf(raw.kind) || "conversation";
  const kindWordsForSource = SOURCE_KIND_WORDS[kind] ?? "Source";
  const locatorRaw = raw.locator;
  const written = typeof locatorRaw === "string" && locatorRaw.trim() !== "" ? locatorRaw.trim() : null;
  // What was kept from an answer or a recording says where it stood with an address of AGNTI's own, which is for pressing and not for reading.
  const chat = isAnswerPlace(written) || isRecordingPlace(written) ? written : null;
  // "app" is how the record says that it was typed here, which the title says already.
  const locator = chat === null && written !== "app" ? written : null;
  const passageRaw = item.passage;
  const passage = typeof passageRaw === "string" && passageRaw.trim() !== "" ? passageRaw : null;
  const origin = textOf(item.origin);
  const originWords = chat !== null && origin === "inferred" ? "An AI wrote it" : ORIGIN_WORDS[origin] ?? "From your notes";
  const sourceDate = safeDate(raw.sourceDate);
  const dateLine = sourceDate ? `Source dated ${dayMonth(sourceDate)}` : null;
  const line = [title || "Source not named", kindWordsForSource, locator].filter(Boolean).join(" · ");
  void now;
  return {
    title,
    kind,
    kindWords: kindWordsForSource,
    locator,
    chat,
    originWords,
    passage,
    dateLine,
    line,
  };
}

function dateLineFor(raw: unknown, prefix: string): string | null {
  const at = safeDate(raw);
  if (!at) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(raw).trim()) ? dayMonth(at) : when(at);
  return `${prefix} ${day}`;
}

function checkedLineFor(raw: unknown, now: Date): string | null {
  const at = safeDate(raw);
  if (!at) return null;
  return `Checked ${recentDay(at, now)}`;
}

/** The whole item laid out for reading: kind, plain date, project link, source and replacements. */
export function itemReaderView(data: ReadItemData, now: Date = new Date()): ItemReaderView {
  const root: Record<string, unknown> = isRecord(data) ? (data as unknown as Record<string, unknown>) : {};
  const itemRecord: Record<string, unknown> = isRecord(root.item) ? root.item : {};
  const item = itemRecord as unknown as ItemData;
  const kind = kindOf(item.kind);
  const words = kindWords(kind);
  const title = itemKindTitle(item.kind);
  const text = textOf(item.text);
  const id = idOf(item.id) ?? 0;
  const imported = safeDate(item.importedAt);
  const anchor = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const dateWords = imported ? recentDay(imported, anchor) : "";
  const savedAt = imported ? when(imported) : "date not known";
  const dateLine = imported ? `Saved ${when(imported)}` : "Date not known";
  const rawTitle = textOf(item.title) || textOf(root.title);
  const itemTitle = rawTitle.trim() !== ""
    ? rawTitle.trim()
    : text.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0) ?? "";
  const project = projectView(root.project ?? item.project);
  const source = sourceView(item, root.source, anchor);
  const supersedes = refView(root.supersedes ?? item.supersedes, anchor);
  const supersededBy = refView(root.supersededBy ?? item.replacedBy, anchor);
  const replacedLine = supersededBy
    ? `${ITEM_READER_REPLACED_BY_LABEL} ${supersededBy.kindWords}: ${supersededBy.text}`
    : null;
  const confidential = item.confidential === true;
  const retracted = typeof item.retractedAt === "string" && item.retractedAt !== "";
  const label = [
    title,
    dateLine,
    itemTitle,
    text,
    project ? `Project ${project.name}` : "",
  ].filter((part) => part !== "").join(", ");
  return {
    id,
    kind,
    kindWords: words,
    title,
    itemTitle,
    text,
    dateWords,
    dateLine,
    savedAt,
    eventDateLine: dateLineFor(item.eventDate, "Event date"),
    checkedLine: checkedLineFor(item.lastChecked, anchor),
    validUntilLine: dateLineFor(item.validUntil, "Valid until"),
    confidential,
    retracted,
    project,
    source,
    supersedes,
    supersededBy,
    replacedLine,
    copyText: text,
    label,
  };
}

export interface CheckableItem {
  kind?: unknown;
  supersededBy?: unknown;
  retracted?: boolean;
}

export type CheckedOffer =
  | { offered: true }
  | { offered: false; why: string };

/** Whether Mark as checked is offered for an item, and the quiet reason when it is not. */
export function checkedOffer(item: CheckableItem): CheckedOffer {
  if (item.supersededBy !== null && item.supersededBy !== undefined) {
    return { offered: false, why: ITEM_CHECKED_REPLACED_WHY };
  }
  if (item.retracted === true) {
    return { offered: false, why: ITEM_CHECKED_TAKEN_BACK_WHY };
  }
  return { offered: true };
}

export interface CheckedActionInput {
  online?: boolean;
  item?: CheckableItem;
  waiting?: boolean;
  failure?: string | null;
}

export type CheckedActionState =
  | { kind: "not-offered"; why: string }
  | { kind: "offline"; label: string; why: string }
  | { kind: "waiting"; label: string; why: string }
  | { kind: "error"; label: string; reason: string }
  | { kind: "ready"; label: string };

/** Which state the Mark as checked action is in for any input. */
export function checkedActionSurface(input: CheckedActionInput): CheckedActionState {
  const raw: Partial<CheckedActionInput> = isRecord(input)
    ? input as Partial<CheckedActionInput>
    : {};
  const item: CheckableItem = isRecord(raw.item) ? raw.item as CheckableItem : {};
  const offer = checkedOffer(item);
  if (!offer.offered) return { kind: "not-offered", why: offer.why };
  if (raw.online !== true) {
    return { kind: "offline", label: ITEM_CHECKED_LABEL, why: ITEM_CHECKED_OFFLINE_WHY };
  }
  if (raw.waiting === true) {
    return { kind: "waiting", label: ITEM_CHECKED_WAITING_LABEL, why: ITEM_CHECKED_WAITING_WHY };
  }
  const failure = textOf(raw.failure).trim();
  if (raw.failure !== null && raw.failure !== undefined) {
    return {
      kind: "error",
      label: ITEM_CHECKED_LABEL,
      reason: failure === "" ? ITEM_CHECKED_ERROR_REASON : failure,
    };
  }
  return { kind: "ready", label: ITEM_CHECKED_LABEL };
}

/** The item with only its last checked day taken from the server's reply. */
export function withCheckedReply(data: ReadItemData, reply: unknown): ReadItemData {
  if (!isRecord(data) || !isRecord(data.item)) return data;
  if (!isRecord(reply) || !isRecord(reply.item)) return data;
  const item = reply.item;
  if (typeof item.id === "number" && item.id !== data.item.id) return data;
  const lastChecked = item.lastChecked;
  if (typeof lastChecked !== "string" || safeDate(lastChecked) === null) return data;
  return { ...data, item: { ...data.item, lastChecked } };
}

export interface ItemReaderSurfaceInput {
  online: boolean;
  loading?: boolean;
  error?: string | null;
  notFound?: boolean;
  data?: ReadItemData | null;
  reply?: ReadItemData | null;
  now?: Date;
}

export type ItemReaderSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "not-found"; title: string; body: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "one"; view: ItemReaderView; data: ReadItemData };

/** Which designed state the item reader is in for any input. Offline wins over all else. */
export function itemReaderSurface(input: ItemReaderSurfaceInput): ItemReaderSurfaceState {
  const value: unknown = input;
  const record: Record<string, unknown> = isRecord(value) ? value : {};
  if (record.online !== true) {
    return {
      kind: "offline",
      title: ITEM_READER_OFFLINE_TITLE,
      body: ITEM_READER_OFFLINE_BODY,
      why: ITEM_READER_OFFLINE_WHY,
    };
  }
  if (record.notFound === true) {
    return {
      kind: "not-found",
      title: ITEM_READER_NOT_FOUND_TITLE,
      body: ITEM_READER_NOT_FOUND_BODY,
    };
  }
  const error = record.error;
  if (error !== null && error !== undefined) {
    const reason = typeof error === "string" && error.trim() !== ""
      ? error.trim()
      : ITEM_READER_ERROR_REASON;
    return {
      kind: "error",
      title: ITEM_READER_ERROR_TITLE,
      reason,
    };
  }
  const rawData = record.data ?? record.reply;
  if (record.loading === true || rawData === null || rawData === undefined) {
    return { kind: "loading", label: ITEM_READER_LOADING_LABEL };
  }
  const data = rawData as ReadItemData;
  if (!isRecord(data) || !isRecord(data.item) || idOf(data.item.id) === null) {
    return {
      kind: "error",
      title: ITEM_READER_ERROR_TITLE,
      reason: ITEM_READER_BAD_DATA_REASON,
    };
  }
  const now = record.now instanceof Date && Number.isFinite(record.now.getTime())
    ? record.now
    : new Date();
  return { kind: "one", view: itemReaderView(data, now), data };
}

/** What the live region says when the item reader changes state. Errors are alerts. */
export function itemReaderAnnouncement(state: ItemReaderSurfaceState): string {
  if (!isRecord(state)) return "";
  switch (state.kind) {
    case "loading":
      return ITEM_READER_LOADING_LABEL;
    case "offline":
      return "You're offline.";
    case "not-found":
      return `${ITEM_READER_NOT_FOUND_TITLE}.`;
    case "one":
      return "Item loaded.";
    case "error":
    default:
      return "";
  }
}

// Clear aliases for callers that name the reader by the item it shows.
export const itemView = itemReaderView;
export const readItemView = itemReaderView;
export const itemSurface = itemReaderSurface;
export const readerSurface = itemReaderSurface;
export const itemAnnouncement = itemReaderAnnouncement;
export const readerAnnouncement = itemReaderAnnouncement;
export const ITEM_LOADING_LABEL = ITEM_READER_LOADING_LABEL;
export const ITEM_ERROR_TITLE = ITEM_READER_ERROR_TITLE;
export const ITEM_ERROR_REASON = ITEM_READER_ERROR_REASON;
export const ITEM_NOT_FOUND_TITLE = ITEM_READER_NOT_FOUND_TITLE;
export const ITEM_NOT_FOUND_BODY = ITEM_READER_NOT_FOUND_BODY;
export const ITEM_OFFLINE_TITLE = ITEM_READER_OFFLINE_TITLE;
export const ITEM_OFFLINE_BODY = ITEM_READER_OFFLINE_BODY;
export const ITEM_OFFLINE_WHY = ITEM_READER_OFFLINE_WHY;
