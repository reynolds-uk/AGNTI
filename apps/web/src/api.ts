// Talks to apps/server. Every change carries the app's own header, so the server knows it came from here.

import { forgetPages } from "./kept-pages.ts";
import { parseAcross } from "./across-model.ts";
import type { AcrossView } from "./across-model.ts";
import { readFrom } from "./ask-again-model.ts";
import type { FromAnswer } from "./ask-again-model.ts";
import { parseStanding } from "./standing-model.ts";
import type { StandingBody, StandingView } from "./standing-model.ts";
import { parseApps, parseCopies } from "./own-notes-model.ts";
import type { AppsView, CopiesView } from "./own-notes-model.ts";
import { parseCalendars, parseDays, parseEvent } from "./calendar-model.ts";
import type { CalendarsView, DaysView, OneEvent } from "./calendar-model.ts";
import { parseNotices } from "./phone-notices-model.ts";
import type { NoticesView } from "./phone-notices-model.ts";
import { parsePickedAis } from "./picked-model.ts";
import type { Picked, PickedAis } from "./picked-model.ts";
import { parseFound, parseMail, parseMailboxes, parseWaiting } from "./mail-model.ts";
import type { FoundMail, MailboxesView, OneMail, WaitingView } from "./mail-model.ts";
import { parseRecording, parseRecordings, parseSpeech } from "./recordings-model.ts";
import type { NewRecording, RecordingsView, SpeechView } from "./recordings-model.ts";
import type { RecordingView } from "../../../packages/shared/src/recording.ts";
import { parseWork } from "../../../packages/shared/src/work-item.ts";
import type { WorkDo, WorkView } from "../../../packages/shared/src/work-item.ts";
import { parseBuilding, parseChange, parsePages } from "./building-model.ts";
import { parseThere } from "./code-there-model.ts";
import type { There } from "./code-there-model.ts";
import type { BuildingView, PageView, WholeChange } from "./building-model.ts";
import { parseBrief } from "./project-brief-model.ts";
import type { BriefView } from "./project-brief-model.ts";
import { onSignedOut, signedOut } from "./signed-out.ts";
import { chatStore } from "./chat-store.ts";
import { leaveChatBox } from "./chat-box.ts";
import { clearLastGood } from "./last-good.ts";
import { clearCaptureKept } from "./capture-model.ts";
import { recentSearchStore } from "./search-filters-model.ts";
import { searchStore } from "./search-model.ts";
import type { Filter, JobRow } from "./work-model.ts";
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import type { Place, SortNote } from "../../../packages/shared/src/bring-in-sort.ts";
import { parseHolds } from "./record-out-model.ts";
import type { TakenOut } from "./record-out-model.ts";
import { recordChanged } from "./record-changed.ts";
import { SAVE_ID_HEADER, saveIds } from "./save-id.ts";
import { forgetWords } from "./typed-words.ts";
import { NOT_REACHED, plainReason, statusReason } from "./went-wrong.ts";

// The conversation stays on this device, but never past a sign-out. What was typed and not sent waits in the page.
onSignedOut(() => { leaveChatBox(chatStore.get().said); chatStore.clear(); });

export type Kind = "fact" | "decision" | "commitment" | "note";

// The server also sends projectId, eventDate, validFrom, validUntil, lastChecked,
// supersededBy and confidential on an item, and id, contentHash, sourceDate and
// importedAt on its source; this app's screens do not read those.
export interface Item {
  id: number;
  kind: Kind;
  text: string;
  origin: "said" | "inferred" | "checked";
  passage: string | null;
  importedAt: string;
  retractedAt: string | null;
  source: { title: string; locator: string | null; kind: string };
}

export interface Hit { item: Item; match: "exact" | "words" }
// The server also sends counts and total for a project; the screen ignores them.
export interface Project { id: number; name: string; life: "work" | "personal" }

export interface NotesFile { name: string; text: string; /** The lines of the notes that are meant. All of them, when it is left out. */ lines?: number[] }
export type BringInBody = { files: NotesFile[]; confidential: boolean; overdue?: boolean; keepBoth?: boolean }
  & ({ projectId: number } | { projectName: string; life: Project["life"] });
export interface BringInReply {
  files: BringInFile[];
  notes: number;
  projectId: number | null;
  projectName: string;
  firstId: number | null;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const API_TIMEOUT_MS = 15_000;
/** Several megabytes of notes from a phone may take longer to send than any other call, and a change to many files longer to put in. */
export const BRING_IN_TIMEOUT_MS = 120_000;
/** A calendar is fetched from the other side while the app waits. The server gives up after a minute. */
export const CALENDAR_TIMEOUT_MS = 75_000;

/** Everything as one file is made while the app waits, and the server gives up after ten minutes. Then it comes without a pause. */
export const TAKE_OUT_TIMEOUT_MS = 11 * 60_000;
const TAKE_OUT_SILENT_MS = 60_000;

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";
const OFFLINE = "You're offline. Try again when you're back online.";
const TIMED_OUT = "AGNTI took too long to answer. Try again.";
const CUT_SHORT = "The line dropped before the whole file was here. Try again.";
/** A change that got no answer in time may have been made: a second press could make it twice. */
const TIMED_OUT_CHANGE = "AGNTI took too long to answer. It may have been done all the same, so look before you try again.";

const KINDS = new Set<string>(["fact", "decision", "commitment", "note"]);
const ORIGINS = new Set<string>(["said", "inferred", "checked"]);
const MATCHES = new Set<string>(["exact", "words"]);
const LIVES = new Set<string>(["work", "personal"]);
const LANES = new Set<string>(["research", "build"]);
const STATUSES = new Set<string>([
  "queued", "running", "needs-you", "passed", "failed", "stopping", "stopped",
]);

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(value: AnyRecord, key: string): boolean {
  return Object.hasOwn(value, key);
}

function isText(value: AnyRecord, key: string): boolean {
  return own(value, key) && typeof value[key] === "string";
}

function isNullableText(value: AnyRecord, key: string): boolean {
  if (!own(value, key)) return false;
  const field = value[key];
  return field === null || typeof field === "string";
}

function isFiniteNumber(value: AnyRecord, key: string): boolean {
  if (!own(value, key)) return false;
  const field = value[key];
  return typeof field === "number" && Number.isFinite(field);
}

function isBoolean(value: AnyRecord, key: string): boolean {
  return own(value, key) && typeof value[key] === "boolean";
}

function isSource(value: unknown): boolean {
  return isRecord(value)
    && isText(value, "title")
    && isNullableText(value, "locator")
    && isText(value, "kind");
}

function isItem(value: unknown): value is Item {
  return isRecord(value)
    && isFiniteNumber(value, "id")
    && isText(value, "kind") && KINDS.has(value.kind as string)
    && isText(value, "text")
    && isText(value, "origin") && ORIGINS.has(value.origin as string)
    && isNullableText(value, "passage")
    && isText(value, "importedAt")
    && isNullableText(value, "retractedAt")
    && own(value, "source") && isSource(value.source);
}

function isHit(value: unknown): value is Hit {
  return isRecord(value)
    && own(value, "item") && isItem(value.item)
    && isText(value, "match") && MATCHES.has(value.match as string);
}

function isJob(value: unknown): value is JobRow {
  return isRecord(value)
    && isText(value, "id")
    && isText(value, "title")
    && isText(value, "lane") && LANES.has(value.lane as string)
    && isText(value, "status") && STATUSES.has(value.status as string)
    && isFiniteNumber(value, "spentPence")
    && isFiniteNumber(value, "budgetPence")
    && isNullableText(value, "model")
    && isNullableText(value, "lastStep")
    && isNullableText(value, "verdict")
    && isText(value, "createdAt")
    && isNullableText(value, "startedAt")
    && isNullableText(value, "endedAt");
}

function isProject(value: unknown): value is Project {
  return isRecord(value)
    && isFiniteNumber(value, "id")
    && isText(value, "name")
    && isText(value, "life") && LIVES.has(value.life as string);
}

/** `passkey`: whether Face ID or Touch ID can sign in here. An older server does not say. */
export interface SessionReply { signedIn: boolean; passkey?: boolean; /** On the computer AGNTI runs on: how its set-up is started in Terminal. */ setup?: string }
function isSessionReply(value: unknown): value is SessionReply {
  return isRecord(value) && isBoolean(value, "signedIn") && (value.passkey === undefined || typeof value.passkey === "boolean") && (value.setup === undefined || typeof value.setup === "string");
}
const isDeviceCode = (value: unknown): value is { code: string; until: string } => isRecord(value) && isText(value, "code") && isText(value, "until");
export interface PasskeyEntry { id: string; name: string; addedAt: string; usedAt: string | null }
const isPasskeys = (value: unknown): value is { passkeys: PasskeyEntry[] } => isRecord(value) && Array.isArray(value.passkeys)
  && value.passkeys.every((p: unknown) => isRecord(p) && isText(p, "id") && isText(p, "name") && isText(p, "addedAt") && (p.usedAt === null || typeof p.usedAt === "string"));
const isRemoved = (value: unknown): value is { removed: true } => isRecord(value) && value.removed === true;
const isEnded = (value: unknown): value is { signedIn: boolean; ended: number } => isSessionReply(value) && typeof (value as { ended?: unknown }).ended === "number";

function isSaveReply(value: unknown): value is { item: Item; undoUntil: string } {
  return isRecord(value) && own(value, "item") && isItem(value.item) && isText(value, "undoUntil");
}

function isUndoReply(value: unknown): value is { undone: boolean } {
  return isRecord(value) && isBoolean(value, "undone");
}

/** `more`: whether others were found than these. */
interface SearchReply { hits: Hit[]; more?: boolean }
function isSearchReply(value: unknown): value is SearchReply {
  if (!isRecord(value) || !own(value, "hits") || !Array.isArray(value.hits)) return false;
  try {
    return value.hits.every(isHit);
  } catch {
    return false;
  }
}

function isJobsReply(value: unknown): value is { jobs: JobRow[] } {
  if (!isRecord(value) || !own(value, "jobs") || !Array.isArray(value.jobs)) return false;
  try {
    return value.jobs.every(isJob);
  } catch {
    return false;
  }
}

function isJobReply(value: unknown): value is { job: JobRow } {
  return isRecord(value) && own(value, "job") && isJob(value.job);
}

function isProjectsReply(value: unknown): value is { projects: Project[] } {
  if (!isRecord(value) || !own(value, "projects") || !Array.isArray(value.projects)) return false;
  try {
    return value.projects.every(isProject);
  } catch {
    return false;
  }
}

function isAddProjectReply(value: unknown): value is { id: number } {
  return isRecord(value) && isFiniteNumber(value, "id");
}

function isMoved(value: unknown): value is NonNullable<BringInFile["moved"]> {
  return isRecord(value) && isFiniteNumber(value, "count") && own(value, "first") && Array.isArray(value.first)
    && value.first.every((one) => isRecord(one) && isText(one, "text") && isNullableText(one, "from") && isText(one, "to"));
}

function isBringInFile(value: unknown): value is BringInFile {
  return isRecord(value) && isText(value, "name") && isFiniteNumber(value, "notes")
    && isFiniteNumber(value, "leftOut") && isFiniteNumber(value, "tooLong")
    && isFiniteNumber(value, "already") && isNullableText(value, "why")
    && ["promises", "elsewhere", "overdue"].every((key) => value[key] === undefined || isFiniteNumber(value, key))
    && (value.moved === undefined || isMoved(value.moved));
}

function isCheckNotesReply(value: unknown): value is { files: BringInFile[]; notes: number; projectId?: number | null } & AnyRecord {
  return isRecord(value) && isFiniteNumber(value, "notes")
    && (value.projectId === undefined || value.projectId === null || isFiniteNumber(value, "projectId"))
    && own(value, "files") && Array.isArray(value.files) && value.files.every(isBringInFile);
}

/** Who could sort them, and whether the notes would leave this computer for it. */
export interface Sorter { id: string; name: string; outside: boolean }
export interface LookedAt { notes: SortNote[]; leftOut: number[]; sorters: Sorter[] }
/** A model on a small computer may have to be fetched from its disk first. */
export const PLACE_TIMEOUT_MS = 200_000;

function isLookedAt(value: unknown): value is LookedAt & AnyRecord {
  return isRecord(value) && Array.isArray(value.leftOut) && Array.isArray(value.sorters)
    && value.sorters.every((s: unknown) => isRecord(s) && isText(s, "id") && isText(s, "name") && typeof s.outside === "boolean")
    && Array.isArray(value.notes) && value.notes.every((n: unknown) => isRecord(n) && isFiniteNumber(n, "file") && isFiniteNumber(n, "line") && isText(n, "text")
      && (n.at === null || isFiniteNumber(n, "at")) && (n.like === null || (isRecord(n.like) && isFiniteNumber(n.like, "projectId") && isText(n.like, "text"))));
}
function isPlaces(value: unknown): value is { places: (Place | null)[] } & AnyRecord {
  return isRecord(value) && Array.isArray(value.places) && value.places.every((p: unknown) => p === null || (isRecord(p) && isText(p, "name") && (p.life === "work" || p.life === "personal")));
}

function isBringInReply(value: unknown): value is BringInReply {
  return isRecord(value) && isCheckNotesReply(value) && isText(value, "projectName")
    && (value.projectId === null || isFiniteNumber(value, "projectId"))
    && (value.firstId === null || isFiniteNumber(value, "firstId"));
}

function isLoadSampleReply(value: unknown): value is { items: number; projectId: number | null } {
  return isRecord(value) && isFiniteNumber(value, "items")
    && (value.projectId === null || isFiniteNumber(value, "projectId"));
}

function isTakeOutSampleReply(value: unknown): value is { items: number } {
  return isRecord(value) && isFiniteNumber(value, "items");
}

function isRenameProjectReply(value: unknown): value is { id: number; name: string } {
  return isRecord(value) && isFiniteNumber(value, "id") && isText(value, "name");
}

function errorWords(res: Response, data: unknown, parsed: boolean): string {
  try {
    if (parsed && isRecord(data) && own(data, "error") && typeof data.error === "string") {
      const words = data.error;
      if (words.trim() !== "") {
        if (res.status === 413 && words.trim().toLowerCase() === "too large") {
          return statusReason(res.status);
        }
        return plainReason(words);
      }
    }
  } catch {
    // A reply whose fields cannot be read uses the plain status words.
  }
  return statusReason(res.status);
}

function isOffline(): boolean {
  try {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  } catch {
    return false;
  }
}

// encodeURIComponent throws on a lone surrogate; replace only the broken half so a name from the record cannot throw.
function wellFormed(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[i]! + text[i + 1]!;
        i += 1;
      } else {
        out += "\ufffd";
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += "\ufffd";
    } else {
      out += text[i]!;
    }
  }
  return out;
}

// Puts one id or name into a path segment safely: a number id must be a whole number above zero, other values are encoded, and dot-only values are refused so URL resolution cannot climb out of the segment.
export function pathPart(value: unknown): string {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error("That id must be a whole number.");
    return String(value);
  }
  const text = typeof value === "string" ? value : String(value);
  if (text === "." || text === "..") throw new Error("That id is not allowed.");
  return encodeURIComponent(wellFormed(text));
}

let activeCalls = 0;
let signedOutNotified = false;

function notifySignedOut(): void {
  if (signedOutNotified) return;
  signedOutNotified = true;
  signedOut();
}

async function call<T>(
  method: string,
  path: string,
  body: unknown,
  check: (value: unknown) => value is T,
  timeoutMs: number = API_TIMEOUT_MS,
  /** The number of this save. With it, sending the same again is safe. */
  saveId?: string,
): Promise<T> {
  return counted(async () => {
    const reply = await request(method, path, body, check, timeoutMs, saveId);
    if (method !== "GET") recordChanged();
    return reply;
  });
}

/** Calls that are refused together sign out once. */
async function counted<T>(run: () => Promise<T>): Promise<T> {
  activeCalls += 1;
  try {
    return await run();
  } finally {
    activeCalls -= 1;
    if (activeCalls === 0) signedOutNotified = false;
  }
}

async function request<T>(
  method: string,
  path: string,
  body: unknown,
  check: (value: unknown) => value is T,
  timeoutMs: number,
  saveId?: string,
  stop?: AbortSignal,
): Promise<T> {
  if (isOffline()) throw new Error(OFFLINE);

  const late = method === "GET" || saveId !== undefined ? TIMED_OUT : TIMED_OUT_CHANGE;
  const controller = new AbortController();
  stop?.addEventListener("abort", () => controller.abort(), { once: true });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error(late));
    }, timeoutMs);
  });

  const run = async (): Promise<{ response: Response; payload: unknown; parsed: boolean }> => {
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(saveId === undefined ? {} : { [SAVE_ID_HEADER]: saveId }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    let payload: unknown = null;
    let parsed = false;
    try {
      payload = await response.json();
      parsed = true;
    } catch {
      parsed = false;
    }
    return { response, payload, parsed };
  };

  let result: { response: Response; payload: unknown; parsed: boolean };
  try {
    result = await Promise.race([run(), timeout]);
  } catch {
    if (timedOut) throw new Error(late);
    throw new Error(NOT_REACHED);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  const { response, payload, parsed } = result;
  if (!response.ok) {
    if (response.status === 401 && !(method === "POST" && path === "/api/session")) {
      notifySignedOut();
    }
    throw new ApiError(errorWords(response, payload, parsed), response.status);
  }
  if (!parsed) throw new ApiError(UNREADABLE, response.status);

  let valid = false;
  try {
    valid = check(payload);
  } catch {
    valid = false;
  }
  if (!valid) throw new ApiError(UNREADABLE, response.status);
  return payload as T;
}

/** Everything as one file. It is asked for by a call and not by a link, so that no other page can start it. */
async function fetchEverything(confidential: boolean, stop?: AbortSignal, onPart?: (got: number, all: number) => void): Promise<TakenOut> {
  if (isOffline()) throw new Error(OFFLINE);
  const controller = new AbortController();
  let end: (why: Error) => void = () => {};
  const ended = new Promise<never>((_, reject) => { end = reject; });
  const cut = (why: Error): void => { end(why); controller.abort(); };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const within = (ms: number): void => { clearTimeout(timer); timer = setTimeout(() => cut(new Error(TIMED_OUT)), ms); };
  const stopped = (): void => cut(new Error("Stopped."));
  stop?.addEventListener("abort", stopped);
  let begun = false;
  const run = async (): Promise<TakenOut> => {
    const response = await fetch("/api/download", {
      method: "POST", credentials: "same-origin", headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ confidential }), signal: controller.signal,
    });
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      if (response.status === 401) notifySignedOut();
      throw new ApiError(errorWords(response, payload, true), response.status);
    }
    const name = /filename="(agnti-\d{4}-\d{2}-\d{2}\.zip)"/.exec(response.headers.get("content-disposition") ?? "")?.[1];
    const all = Number(response.headers.get("content-length"));
    if (response.headers.get("content-type") !== "application/zip" || name === undefined || response.body === null) throw new ApiError(UNREADABLE, response.status);
    begun = true;
    const reader = response.body.getReader();
    // A browser keeps a Blob outside the page's own memory, so what has come is put into one now and then.
    const kept: Blob[] = [];
    let parts: Uint8Array<ArrayBuffer>[] = [], held = 0, got = 0;
    const keep = (): void => { kept.push(new Blob(parts)); parts = []; held = 0; };
    for (;;) {
      within(TAKE_OUT_SILENT_MS);
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      held += value.length;
      got += value.length;
      if (held > 8 * 1024 * 1024) keep();
      onPart?.(got, all);
    }
    keep();
    if (got !== all) throw new TypeError("cut short");
    return { file: new Blob(kept, { type: "application/zip" }), name, holds: parseHolds(response.headers.get("x-agnti-holds")) };
  };
  within(TAKE_OUT_TIMEOUT_MS);
  try {
    return await Promise.race([run(), ended]);
  } catch (e) {
    if (e instanceof ApiError || (controller.signal.aborted && e instanceof Error)) throw e;
    throw new Error(begun ? CUT_SHORT : NOT_REACHED);
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener("abort", stopped);
  }
}

const isBrief = (value: unknown): value is BriefView => parseBrief(value) !== null;
const isAcross = (value: unknown): value is Record<string, unknown> => parseAcross(value) !== null;

const isApps = (value: unknown): value is Record<string, unknown> => parseApps(value) !== null;
const isCopies = (value: unknown): value is Record<string, unknown> => parseCopies(value) !== null;
const isCalendars = (value: unknown): value is Record<string, unknown> => parseCalendars(value) !== null;
const isDays = (value: unknown): value is Record<string, unknown> => parseDays(value) !== null;
const isMailboxes = (value: unknown): value is Record<string, unknown> => parseMailboxes(value) !== null;
const isFound = (value: unknown): value is Record<string, unknown> => parseFound(value) !== null;
const isWaiting = (value: unknown): value is Record<string, unknown> => parseWaiting(value) !== null;
const isRecording = (value: unknown): value is Record<string, unknown> => parseRecording(value) !== null;
const isRecordings = (value: unknown): value is Record<string, unknown> => parseRecordings(value) !== null;
const isSpeech = (value: unknown): value is Record<string, unknown> => parseSpeech(value) !== null;
const isDone = (value: unknown): value is { ok: true } => typeof value === "object" && value !== null && (value as { ok?: unknown }).ok === true;
const isMail = (value: unknown): value is Record<string, unknown> => parseMail(value) !== null;
const isEvent = (value: unknown): value is Record<string, unknown> => parseEvent(value) !== null;
const isPickedAis = (value: unknown): value is Record<string, unknown> => parsePickedAis(value) !== null;
const isAway = (value: unknown): value is { away: boolean } => typeof value === "object" && value !== null && "away" in value;
const isNotices = (value: unknown): value is Record<string, unknown> => parseNotices(value) !== null;
const isStanding = (value: unknown): value is Record<string, unknown> => parseStanding(value) !== null;
const isBuilding = (value: unknown): value is Record<string, unknown> => parseBuilding(value) !== null;
const isThere = (value: unknown): value is Record<string, unknown> => parseThere(value) !== null;
const isPages = (value: unknown): value is Record<string, unknown> => parsePages(value) !== null;
const isChange = (value: unknown): value is Record<string, unknown> => parseChange(value) !== null;

const isWork = (value: unknown): value is Record<string, unknown> => parseWork(value) !== null;

export const api = {
  // All work in one list, and what can be done to any of it.
  work: async (): Promise<WorkView> => parseWork(await call("GET", "/api/work", undefined, isWork))!,
  workDo: async (key: string, what: WorkDo, words?: string): Promise<WorkView> => parseWork(await call("POST", "/api/work/do", { key, what, ...(words === undefined ? {} : { words }) }, isWork, BRING_IN_TIMEOUT_MS))!,
  workMove: async (key: string, before: string | null): Promise<WorkView> => parseWork(await call("POST", "/api/work/move", { key, before }, isWork))!,
  workHold: async (held: boolean): Promise<WorkView> => parseWork(await call("POST", "/api/work/hold", { held }, isWork, CALENDAR_TIMEOUT_MS))!,
  // Changes to a project's code: asked for here, made by an AI on a copy, and put in by the owner only.
  building: async (): Promise<BuildingView> => parseBuilding(await call("GET", "/api/building", undefined, isBuilding))!,
  buildingAsk: async (body: { ask: string; projectId: number; ai: string; from: string | null; long?: true }): Promise<BuildingView> => parseBuilding(await call("POST", "/api/building", body, isBuilding))!,
  buildingKey: async (key: string): Promise<BuildingView> => parseBuilding(await call("PUT", "/api/building/key", { key }, isBuilding, CALENDAR_TIMEOUT_MS))!,
  buildingKeyAway: async (): Promise<BuildingView> => parseBuilding(await call("DELETE", "/api/building/key", {}, isBuilding))!,
  buildingCode: async (projectId: number | "new", body: { repo: string; branch: string | null; checks: string[] | null }): Promise<BuildingView> => parseBuilding(await call("PUT", `/api/building/code/${projectId}`, body, isBuilding, CALENDAR_TIMEOUT_MS))!,
  /** What the owner could work on and has no place here yet. */
  buildingThere: async (): Promise<There[]> => parseThere(await call("GET", "/api/building/there", undefined, isThere, CALENDAR_TIMEOUT_MS))!,
  buildingCodeAway: async (projectId: number): Promise<BuildingView> => parseBuilding(await call("DELETE", `/api/building/code/${projectId}`, {}, isBuilding))!,
  buildingOne: async (id: string): Promise<WholeChange> => parseChange(await call("GET", `/api/building/${encodeURIComponent(id)}`, undefined, isChange))!,
  buildingDo: async (id: string, what: "stop" | "pause" | "go" | "again" | "more" | "put-in" | "branch" | "throw-away", more: { words?: string; ai?: string } = {}): Promise<WholeChange> => parseChange(await call("POST", `/api/building/${encodeURIComponent(id)}/${what}`, more, isChange, BRING_IN_TIMEOUT_MS))!,
  buildingPages: async (id: string): Promise<PageView[]> => parsePages(await call("GET", `/api/building/${encodeURIComponent(id)}/pages`, undefined, isPages, BRING_IN_TIMEOUT_MS))!,
  // The notes as a whole: the copies of them, and whether another AI app may read them.
  copies: async (): Promise<CopiesView> => parseCopies(await call("GET", "/api/backups", undefined, isCopies))!,
  copyNow: async (): Promise<CopiesView> => parseCopies(await call("POST", "/api/backups/now", {}, isCopies, CALENDAR_TIMEOUT_MS))!,
  copyTo: async (disk: string | null): Promise<CopiesView> => parseCopies(await call("PUT", "/api/backups", { disk }, isCopies, CALENDAR_TIMEOUT_MS))!,
  apps: async (): Promise<AppsView> => parseApps(await call("GET", "/api/mcp/status", undefined, isApps))!,
  appsSet: async (what: { on?: boolean; offers?: AppsView["offers"]; key?: "new" }): Promise<AppsView> => parseApps(await call("PUT", "/api/mcp", what, isApps))!,
  // The calendars, for reading only: an address goes in and never comes out, and there is no call that changes an event.
  calendars: async (): Promise<CalendarsView> => parseCalendars(await call("GET", "/api/calendars", undefined, isCalendars))!,
  calendarAdd: async (body: { address: string; name: string }): Promise<CalendarsView> => parseCalendars(await call("POST", "/api/calendars", body, isCalendars, CALENDAR_TIMEOUT_MS))!,
  calendarChange: async (id: string, body: { name?: string; shared?: boolean }): Promise<CalendarsView> => parseCalendars(await call("PUT", `/api/calendars/${pathPart(id)}`, body, isCalendars))!,
  calendarRead: async (id: string): Promise<CalendarsView> => parseCalendars(await call("POST", `/api/calendars/${pathPart(id)}/read`, {}, isCalendars, CALENDAR_TIMEOUT_MS))!,
  calendarAway: async (id: string): Promise<CalendarsView> => parseCalendars(await call("DELETE", `/api/calendars/${pathPart(id)}`, {}, isCalendars))!,
  calendarDays: async (days: number, projectId: number | null = null): Promise<DaysView> => parseDays(await call("GET", `/api/calendar?days=${days}${projectId === null ? "" : `&project=${projectId}`}`, undefined, isDays))!,
  // Mail, for reading only: an app password goes in and never comes out, and there is no call that sends, answers or changes a mail.
  mailboxes: async (): Promise<MailboxesView> => parseMailboxes(await call("GET", "/api/mailboxes", undefined, isMailboxes))!,
  mailboxFind: async (address: string): Promise<FoundMail> => parseFound(await call("POST", "/api/mailboxes/find", { address }, isFound))!,
  mailboxAdd: async (body: { address: string; password: string; /** Who the owner was shown to keep it. */ keeper?: string; host?: string; port?: string; user?: string }): Promise<MailboxesView> => parseMailboxes(await call("POST", "/api/mailboxes", body, isMailboxes, CALENDAR_TIMEOUT_MS))!,
  mailboxChange: async (id: string, body: { password?: string; shared?: boolean }): Promise<MailboxesView> => parseMailboxes(await call("PUT", `/api/mailboxes/${pathPart(id)}`, body, isMailboxes, CALENDAR_TIMEOUT_MS))!,
  mailboxRead: async (id: string): Promise<MailboxesView> => parseMailboxes(await call("POST", `/api/mailboxes/${pathPart(id)}/read`, {}, isMailboxes, CALENDAR_TIMEOUT_MS))!,
  mailboxCalendars: async (id: string): Promise<MailboxesView> => parseMailboxes(await call("POST", `/api/mailboxes/${pathPart(id)}/calendars`, {}, isMailboxes, CALENDAR_TIMEOUT_MS))!,
  mailboxAway: async (id: string): Promise<MailboxesView> => parseMailboxes(await call("DELETE", `/api/mailboxes/${pathPart(id)}`, {}, isMailboxes))!,
  calendarEvent: async (id: string): Promise<OneEvent> => parseEvent(await call("GET", `/api/calendar/${pathPart(id)}`, undefined, isEvent))!,
  /** Which AIs may be told of one mail, event or recording. */
  pickedAis: async (p: Picked): Promise<PickedAis> => parsePickedAis(await call("GET", `/api/chat/picked?${p.kind}=${encodeURIComponent(p.id)}`, undefined, isPickedAis))!,
  mailWaiting: async (most: number | null = null): Promise<WaitingView> => parseWaiting(await call("GET", `/api/mail${most === null ? "" : `?most=${most}`}`, undefined, isWaiting))!,
  mailOne: async (key: string): Promise<OneMail> => parseMail(await call("GET", `/api/mail/${pathPart(key)}`, undefined, isMail))!,
  mailPut: async (key: string, where: "away" | "back"): Promise<{ away: boolean }> => call("POST", `/api/mail/${pathPart(key)}/${where}`, {}, isAway),
  // Recordings: their sound is sent by recordings-api.ts, which sends bytes.
  recordings: async (find = ""): Promise<RecordingsView> => parseRecordings(await call("GET", `/api/recordings${find.trim() === "" ? "" : `?find=${encodeURIComponent(find.trim())}`}`, undefined, isRecordings))!,
  recording: async (id: string): Promise<RecordingView> => parseRecording(await call("GET", `/api/recordings/${pathPart(id)}`, undefined, isRecording))!,
  recordingNew: async (body: NewRecording): Promise<RecordingView> => parseRecording(await call("POST", "/api/recordings", body, isRecording))!,
  recordingChange: async (id: string, body: { title?: string; projectId?: number | null; confidential?: boolean }): Promise<RecordingView> => parseRecording(await call("PUT", `/api/recordings/${pathPart(id)}`, body, isRecording))!,
  recordingDo: async (id: string, what: "end" | "again" | "write", body: { language?: string }): Promise<RecordingView> => parseRecording(await call("POST", `/api/recordings/${pathPart(id)}/${what}`, body, isRecording))!,
  recordingKeep: async (id: string, keep: { n: number; text: string }[]): Promise<RecordingView> => parseRecording(await call("POST", `/api/recordings/${pathPart(id)}/keep`, { keep }, isRecording))!,
  recordingSeen: async (id: string): Promise<unknown> => call("POST", `/api/recordings/${pathPart(id)}/seen`, {}, isDone),
  recordingDelete: async (id: string): Promise<unknown> => call("DELETE", `/api/recordings/${pathPart(id)}`, {}, isDone),
  recordingSoundDelete: async (id: string): Promise<RecordingView> => parseRecording(await call("DELETE", `/api/recordings/${pathPart(id)}/sound`, {}, isRecording))!,
  speechFetch: async (language: string): Promise<SpeechView> => parseSpeech(await call("POST", "/api/recordings/speech", { language }, isSpeech))!,
  speechStop: async (): Promise<SpeechView> => parseSpeech(await call("DELETE", "/api/recordings/speech", {}, isSpeech))!,
  // Standing jobs: something asked for once and done again and again.
  standing: async (): Promise<StandingView> => parseStanding(await call("GET", "/api/standing", undefined, isStanding))!,
  // Notices on this device. Where its browser is reached goes in and never comes out.
  notices: async (): Promise<NoticesView> => parseNotices(await call("GET", "/api/notify", undefined, isNotices))!,
  noticesOn: async (body: { endpoint: string; p256dh: string; auth: string; name: string }): Promise<NoticesView> => parseNotices(await call("PUT", "/api/notify", body, isNotices))!,
  noticesOff: async (): Promise<NoticesView> => parseNotices(await call("DELETE", "/api/notify", {}, isNotices))!,
  standingAdd: async (body: StandingBody): Promise<StandingView> => {
    const reply = await call("POST", "/api/standing", body, isStanding, API_TIMEOUT_MS, saveIds.of(body));
    saveIds.done(body);
    return parseStanding(reply)!;
  },
  /** What a standing job can take from an answer in Chat, with the jobs there are. */
  standingFrom: async (chatId: string, turnId: number): Promise<{ view: StandingView; from: FromAnswer }> => {
    const got = await call("GET", `/api/standing/from/${encodeURIComponent(chatId)}/${turnId}`, undefined, (v): v is Record<string, unknown> => isStanding(v) && readFrom(v.from) !== null);
    return { view: parseStanding(got)!, from: readFrom(got.from)! };
  },
  standingChange: async (id: number, body: Omit<StandingBody, "from" | "web">): Promise<StandingView> => parseStanding(await call("POST", `/api/standing/${id}/change`, body, isStanding))!,
  standingDo: async (id: number, what: "run" | "stop" | "pause" | "resume" | "end"): Promise<StandingView> => parseStanding(await call("POST", `/api/standing/${id}/${what}`, {}, isStanding))!,
  brief: async (id: number) => parseBrief(await call("GET", `/api/projects/${id}/brief`, undefined, isBrief))!,
  // Every project on one page, and the asking for each to be read by the AI the owner chose.
  across: async (): Promise<AcrossView> => parseAcross(await call("GET", "/api/across", undefined, isAcross))!,
  readAll: async (): Promise<AcrossView> => parseAcross(await call("POST", "/api/across", {}, isAcross))!,
  writeBrief: async (id: number) => parseBrief(await call("POST", `/api/projects/${id}/brief`, {}, isBrief))!,
  session: async () => {
    const reply = await call<SessionReply>("GET", "/api/session", undefined, isSessionReply);
    // Ended on another device while the app was closed, as for a phone that was lost: nothing of the owner's stays on this one.
    if (!reply.signedIn) signedOut(false);
    return reply;
  },
  signIn: async (code: string) => {
    if (typeof code !== "string") throw new Error("code must be text");
    return call<{ signedIn: boolean }>("POST", "/api/session", { code }, isSessionReply);
  },
  /** A short code that signs in one more device. */
  deviceCode: async () => call<{ code: string; until: string }>("POST", "/api/session/device-code", {}, isDeviceCode),
  passkeys: async () => call<{ passkeys: PasskeyEntry[] }>("GET", "/api/passkeys", undefined, isPasskeys),
  removePasskey: async (id: string) => call<{ removed: true }>("DELETE", `/api/passkeys/${encodeURIComponent(id)}`, {}, isRemoved),
  signOutOthers: async () => call<{ signedIn: boolean; ended: number; /** The key for other AI apps was on, and is off now. */ apps?: boolean }>("DELETE", "/api/session", { others: true }, isEnded),
  signOut: async () => {
    try {
      return await call<{ signedIn: boolean }>("DELETE", "/api/session", undefined, isSessionReply);
    } finally {
      leaveChatBox([]);
      chatStore.clear();
      clearLastGood();
      forgetPages();
      searchStore.clear();
      recentSearchStore.clear();
      clearCaptureKept();
      forgetWords();
      saveIds.forget();
    }
  },
  save: async (text: string, kind: Kind, confidential: boolean = false) => {
    const body = confidential ? { text, kind, confidential: true } : { text, kind };
    const reply = await call<{ item: Item; undoUntil: string }>("POST", "/api/records", body, isSaveReply, API_TIMEOUT_MS, saveIds.of(body));
    saveIds.done(body);
    return reply;
  },
  undo: async (id: number) => call<{ undone: boolean }>("POST", `/api/records/${pathPart(id)}/undo`, undefined, isUndoReply),
  search: async (q: string, project: number | null = null, kinds: readonly Kind[] = []) => call<SearchReply>("GET",
    `/api/search?q=${pathPart(q)}${project === null ? "" : `&project=${project}`}${kinds.length === 0 ? "" : `&kinds=${kinds.join(",")}`}`, undefined, isSearchReply),
  // GET /api/jobs also sends projectId and ask on each job; the Work screen does not read them.
  jobs: async (filter: Filter) => call<{ jobs: JobRow[] }>("GET", `/api/jobs?filter=${pathPart(filter)}`, undefined, isJobsReply),
  // GET /api/jobs/:id answers with the job, its approvals and its steps; api.job only reads job.
  job: async (id: string) => call<{ job: JobRow }>("GET", `/api/jobs/${pathPart(id)}`, undefined, isJobReply),
  projects: async () => call<{ projects: Project[] }>("GET", "/api/projects", undefined, isProjectsReply),
  addProject: async (name: string, life: Project["life"] = "work") => call<{ id: number }>("POST", "/api/projects", { name, life }, isAddProjectReply),
  renameProject: async (id: number, name: string) =>
    call<{ id: number; name: string }>("PUT", `/api/projects/${pathPart(id)}`, { name }, isRenameProjectReply),
  // The words of the chosen files, sent to your own server twice: once to see what comes in, once to keep it.
  // Read for the project they go to, null for a new one. With none named, the reply says which project has them already.
  checkNotes: async (files: NotesFile[], projectId?: number | null) =>
    call<{ files: BringInFile[]; notes: number; projectId?: number | null }>("POST", "/api/bring-in/check", { files, ...(projectId === undefined ? {} : { projectId }) }, isCheckNotesReply, BRING_IN_TIMEOUT_MS),
  /** Every note in the files, where the record has it, and the AIs that could sort the rest. */
  lookAtNotes: async (files: NotesFile[]) => counted(() => request<LookedAt>("POST", "/api/bring-in/look", { files }, isLookedAt, BRING_IN_TIMEOUT_MS)),
  /** Asks an AI which project each of a few notes is about. */
  placeNotes: async (ai: string, projects: string[], notes: { text: string; heading: string | null; file: string }[], stop: AbortSignal) =>
    (await counted(() => request<{ places: (Place | null)[] }>("POST", "/api/bring-in/place", { ai, projects, notes }, isPlaces, PLACE_TIMEOUT_MS, undefined, stop))).places,
  bringIn: async (body: BringInBody) => call<BringInReply>("POST", "/api/bring-in", body, isBringInReply, BRING_IN_TIMEOUT_MS),
  // The sample is always the one that ships with AGNTI, so neither call names anything.
  loadSample: async () => call<{ items: number; projectId: number | null }>("POST", "/api/sample", {}, isLoadSampleReply),
  /** Everything as one .zip file. Nothing is changed by it. */
  takeOut: async (confidential: boolean, stop?: AbortSignal, onPart?: (got: number, all: number) => void) => counted(() => fetchEverything(confidential, stop, onPart)),
  takeOutSample: async () => call<{ items: number }>("POST", "/api/sample/take-out", {}, isTakeOutSampleReply),
};
