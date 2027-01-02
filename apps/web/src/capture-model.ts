// The Add a note sheet's draft, checks, stored draft and states. No React here, so the rules can be tested on their own.
import type { Kind } from "./api.ts";
import { dueDate } from "../../../packages/shared/src/due.ts";
import { dayMonth, shortDay } from "./dates.ts";
import { ADDABLE_KINDS, recordKind } from "./kinds.ts";
import type { AddableKind } from "./kinds.ts";
import { toldWords } from "./chat-second-model.ts";
import type { Told } from "./chat-second-model.ts";
import { onSignedOut } from "./signed-out.ts";
import { kindToAdd, projectSaid } from "./told-model.ts";
import { heldWords, holdWords } from "./typed-words.ts";

export type CaptureKind = AddableKind;

export interface CaptureProject {
  id: number;
  name: string;
}

export interface CaptureDraft {
  text: string;
  kind: CaptureKind;
  projectId: number | null;
  projectName: string;
  /** A date written as YYYY-MM-DD, used when the kind is promise. */
  due: string;
  /** Its words can name a day that is not the one it is due, so none is read out of them and the owner chooses. */
  asksDay?: true;
}

export interface CaptureBody {
  text: string;
  kind: Kind;
  projectId: number | null;
  projectName: string;
  /** Only present when the note is marked confidential as it is saved. */
  confidential?: boolean;
  /** The answer it was kept from. AGNTI reads there who wrote it. */
  from?: { conversationId: string; turnId: number };
}

/** An answer in Chat on its way to a note. */
export interface CaptureAnswer {
  conversationId: string;
  turnId: number;
  words: string;
  /** Who wrote it, as it is said at the start of a sentence. */
  by: string;
  project: CaptureProject | null;
  /** It rests on a note made confidential or taken back since. */
  closed: boolean;
  /** What it was told of the owner's days and mail. */
  told: readonly Told[];
}

export interface CaptureDraftErrors {
  text?: string;
  due?: string;
}

export const CAPTURE_TITLE = "Add a note";
export const CAPTURE_ANSWER_TITLE = "Keep as a note";
export const CAPTURE_SAVE_LABEL = "Save";
export const CAPTURE_CANCEL_LABEL = "Cancel";
export const CAPTURE_KIND_LABEL = "Kind";
export const CAPTURE_TEXT_LABEL = "Note";
export const CAPTURE_PROJECT_LABEL = "Project";
export const CAPTURE_CONFIDENTIAL_LABEL = "Confidential";
export const CAPTURE_CONFIDENTIAL_LINE =
  "No AI ever sees it. It is left out of search too, and of exports unless you ask for it.";
export const CAPTURE_CONFIDENTIAL_SAVED_LINE = "Saved as confidential";
/** Under the switch when it can't be turned off. */
export const CAPTURE_CLOSED_LINE = "This answer rests on a note that is confidential now or was taken back, so it can only be kept as confidential.";
export const CAPTURE_CONFIDENTIAL_DRAFT_LINE = "The draft keeps the words, not this switch.";
export const CAPTURE_DUE_LABEL = "Due day";
export const CAPTURE_NO_PROJECT_LABEL = "No project";
export const CAPTURE_LOADING_PROJECTS_LABEL = "Loading projects";
export const CAPTURE_PROJECTS_ERROR_BODY = "Projects can't be loaded now. The last project stays selected.";
export const CAPTURE_TEXT_LIMIT = 20_000;
export const CAPTURE_UNDO_MS = 10_000;

export const CAPTURE_KINDS: readonly { value: CaptureKind; label: string }[] = ADDABLE_KINDS.map(
  (item) => ({ value: item.value, label: item.label }),
);

export const CAPTURE_EMPTY_TITLE = "Nothing to save yet";
export const CAPTURE_EMPTY_BODY = "Type what to keep.";
export const CAPTURE_TEXT_EMPTY = "Type what to keep.";
export const CAPTURE_TEXT_TOO_LONG = "Keep the note under 20,000 characters.";
/** Under the field until there is a day. It is no mistake yet, so it is not in red. */
export const CAPTURE_DUE_HINT = "Choose a day, or say it in the note, such as by Friday.";
export const CAPTURE_DUE_MISSING = "Choose a due day for the promise.";
export const CAPTURE_CHECK_TITLE = "Check the note";

export const CAPTURE_SAVING_LABEL = "Saving the note";
export const CAPTURE_SAVING_WHY = "Saving the note. Wait for it to finish.";
export const CAPTURE_ERROR_TITLE = "Couldn't save the note";
export const CAPTURE_ERROR_REASON = "The note could not be saved. Try again.";
/** The line dropped, or the answer could not be read: AGNTI may have it. */
export const CAPTURE_NO_ANSWER = "No answer came from AGNTI, so this may not be saved yet. Press Save again.";
export const CAPTURE_OFFLINE_TITLE = "You're offline";
export const CAPTURE_OFFLINE_BODY =
  "A note can't be saved until you're back online. What you type stays here.";
export const CAPTURE_OFFLINE_WHY = "You're offline";
export const CAPTURE_DRAFT_HINT = "Drafts stay on this device until you save.";
/** Under the words of a reminder that was made from a mail. */
export const CAPTURE_REMIND_HINT = "Any AI that may read your notes can read this, unless you make it confidential.";
export const CAPTURE_DAY_HINT = "Choose the day it is due.";
/** Under the words of an answer: whose they are, and who may read them once they are a note. */
export function captureAnswerLines(answer: Pick<CaptureAnswer, "by" | "told" | "closed">): string[] {
  return [
    `${answer.by} wrote this, and the note will say so. Cut it to what matters.`,
    ...(answer.told.length === 0 || answer.closed ? [] : [`${answer.by} was told of ${toldWords(answer.told)}. As a note, any AI that may read your notes can read this, unless you make it confidential.`]),
  ];
}

/** Words the sheet opens with, as typed in the find box. */
export interface CaptureStart { text: string; kind: Kind }
/** A draft that waits on the device is not thrown away for them: they go under it. */
export function withStart(draft: CaptureDraft, start: CaptureStart | null): CaptureDraft {
  if (start === null) return draft;
  if (draft.text.trim() !== "") return draft.text.includes(start.text) ? draft : { ...draft, text: `${draft.text.trimEnd()}\n${start.text}` };
  return { ...draft, text: start.text };
}

/** Said under what AGNTI filled in by itself. */
export const CAPTURE_READ_LINE = "Chosen from your words. Change it if it is wrong.";
export const CAPTURE_CHANGE_LABEL = "Change";
/** What the note will be and where it goes, in a line. */
export function captureSummary(draft: Pick<CaptureDraft, "kind" | "projectName">): string {
  const project = draft.projectName.trim();
  return `A ${draft.kind}, ${project === "" ? "in no project" : `in ${project}`}`;
}
/** What the owner chose himself on this sheet. It is never changed for him. */
export interface CaptureChosen { kind: boolean; project: boolean }
/**
 * The kind and the project that the words themselves give. A promise counts only when they name its day: without one it could not
 * be saved, and a note can. A project counts when exactly one is named. What they no longer say goes back to what it was.
 */
export function readDraft(draft: CaptureDraft, chosen: CaptureChosen, projects: readonly CaptureProject[], rest: CaptureProject | null): { draft: CaptureDraft; kind: boolean; project: boolean } {
  // A promise needs a day to be saved, so without one it stays a note.
  const told = chosen.kind ? null : kindToAdd(draft.text, dueDate(draft.text, new Date()) !== null);
  const read = told === "commitment" ? "promise" as const : told;
  const named = chosen.project ? null : projectSaid(projects, draft.text);
  const to = chosen.project ? null : named ?? rest;
  return {
    draft: { ...draft, ...(chosen.kind ? {} : { kind: read ?? "note" }), ...(chosen.project ? {} : { projectId: to?.id ?? null, projectName: to?.name ?? "" }) },
    kind: read !== null, project: named !== null,
  };
}

export const CAPTURE_DRAFT_KEY = "agnti.capture.draft";
export const CAPTURE_LAST_PROJECT_KEY = "agnti.capture.project";

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function normalizeKind(value: unknown): CaptureKind {
  return ADDABLE_KINDS.some((item) => item.value === value) ? value as CaptureKind : "note";
}

function normalizeProjectId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** A plain draft for any input, so stored or partial data never makes the sheet fail. */
export function normalizeCaptureDraft(value: unknown): CaptureDraft {
  if (!isRecord(value)) return emptyCaptureDraft(null);
  const projectId = normalizeProjectId(value.projectId);
  const projectName = projectId === null ? "" : textOf(value.projectName).trim();
  return {
    text: textOf(value.text),
    kind: normalizeKind(value.kind),
    projectId,
    projectName,
    due: textOf(value.due),
    ...(value.asksDay === true ? { asksDay: true as const } : {}),
  };
}

export function emptyCaptureDraft(project: CaptureProject | null = null): CaptureDraft {
  const id = project && normalizeProjectId(project.id) !== null ? project.id : null;
  return {
    text: "",
    kind: "note",
    projectId: id,
    projectName: id === null ? "" : textOf(project?.name).trim(),
    due: "",
  };
}

/** The draft the sheet starts on: a draft being written keeps its own project; a blank one starts on the chosen project or the last used. */
export function captureStartDraft(
  stored: unknown,
  project: CaptureProject | null = null,
  lastProject: CaptureProject | null = null,
): CaptureDraft {
  const safe = isRecord(stored) ? normalizeCaptureDraft(stored) : null;
  if (safe !== null) {
    const writing = safe.text.trim() !== "" || safe.kind !== "note" || safe.due.trim() !== "";
    if (writing) return safe;
    if (project === null && safe.projectId !== null) return safe;
  }
  if (project !== null) return emptyCaptureDraft(project);
  return emptyCaptureDraft(lastProject);
}

function characterCount(text: string): number {
  let count = 0;
  for (const _ of new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)) count += 1;
  return count;
}

export interface ParsedCaptureDue {
  key: string;
  date: Date;
}

/** A real calendar day for the promise, or null when the field is blank or not a day. */
export function parseCaptureDue(value: unknown): ParsedCaptureDue | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isSafeInteger(year) || year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  // Set the whole day at once: the Date constructor reads the years 1 to 99 as 1900 to 1999.
  const date = new Date(2000, 0, 1);
  date.setFullYear(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return { key: `${match[1]}-${match[2]}-${match[3]}`, date };
}

/** The day of a promise: the one that was picked, or else the one its own words name, as in "call her today". */
export function captureDueDay(draft: Pick<CaptureDraft, "text" | "due" | "asksDay">, now: Date = new Date()): string {
  return draft.due.trim() !== "" || draft.asksDay ? draft.due : dueDate(draft.text, now) ?? "";
}

/** The due words shown under the field, through dates.ts: "Due the 5th" or "Due 5th November". */
export function captureDueLine(due: unknown, now: Date = new Date()): string | null {
  const parsed = parseCaptureDue(due);
  if (!parsed) return null;
  const words = shortDay(parsed.date, now);
  return words === "" ? null : `Due ${words}`;
}

/** Whether the server reads this very day out of these words. The computer it runs on may be a day ahead of the phone, or a day behind. */
function readsAs(text: string, key: string, now: Date): boolean {
  return [-1, 0, 1].every((days) =>
    dueDate(text, new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12)) === key);
}

/**
 * The words kept in the record: a promise carries its due day as words the record can read.
 * They are short where that can only mean the day that was picked, and written out where it cannot.
 */
export function captureRecordText(draft: CaptureDraft, now: Date = new Date()): string {
  const text = draft.text.trim();
  if (draft.kind !== "promise") return text;
  const parsed = parseCaptureDue(draft.due);
  if (!parsed) return text;
  const words = shortDay(parsed.date, now);
  if (words === "") return text;
  const sentence = /[.!?…]$/.test(text);
  const full = `${dayMonth(parsed.date)} ${parsed.key.slice(0, 4)}`;
  const by = sentence ? " By " : ", by ";
  return [`${text}${by}${words}`, `${text}${by}${full}`].find((said) => readsAs(said, parsed.key, now))
    ?? `${text}${sentence ? "" : "."} Due ${full}`;
}

function kindFor(kind: CaptureKind): Kind {
  return recordKind(kind);
}

export function checkCapture(
  draft: CaptureDraft,
  now: Date = new Date(),
  confidential: boolean = false,
): { ok: true; body: CaptureBody } | { ok: false; errors: CaptureDraftErrors } {
  const safe = normalizeCaptureDraft(draft);
  const errors: CaptureDraftErrors = {};
  const text = safe.text.trim();

  if (text === "") {
    errors.text = CAPTURE_TEXT_EMPTY;
  } else if (characterCount(captureRecordText(safe, now)) > CAPTURE_TEXT_LIMIT) {
    errors.text = CAPTURE_TEXT_TOO_LONG;
  }

  if (safe.kind === "promise" && parseCaptureDue(captureDueDay(safe, now)) === null) {
    errors.due = CAPTURE_DUE_MISSING;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const body: CaptureBody = {
    text: captureRecordText(safe, now),
    kind: kindFor(safe.kind),
    projectId: safe.projectId,
    projectName: safe.projectId === null ? "" : safe.projectName,
  };
  if (confidential === true) body.confidential = true;
  return { ok: true, body };
}

/** The quiet words after a save: "Saved as confidential", "Saved to Kitchen refit", or "Saved to your notes" with no project. */
export function savedToLine(projectName: unknown, confidential: boolean = false): string {
  if (confidential === true) return CAPTURE_CONFIDENTIAL_SAVED_LINE;
  const name = typeof projectName === "string" ? projectName.trim() : "";
  return name === "" ? "Saved to your notes" : `Saved to ${name}`;
}

/** The body sent when saving: the note's words and kind, its project when one is chosen, and confidential only when asked. */
export function captureRequestBody(body: CaptureBody): {
  text: string;
  kind: Kind;
  projectId?: number;
  confidential?: boolean;
  from?: CaptureBody["from"];
} {
  const out: ReturnType<typeof captureRequestBody> = {
    text: typeof body?.text === "string" ? body.text : "",
    kind: body?.kind === "fact" || body?.kind === "decision"
      || body?.kind === "commitment" || body?.kind === "note" ? body.kind : "note",
  };
  if (typeof body?.projectId === "number" && Number.isSafeInteger(body.projectId) && body.projectId > 0) {
    out.projectId = body.projectId;
  }
  if (body?.confidential === true) out.confidential = true;
  if (body?.from !== undefined) out.from = body.from;
  return out;
}

export function captureTextRows(text: unknown): number {
  const value = typeof text === "string" ? text : "";
  if (value === "") return 3;
  const lines = value.split("\n").length;
  const wrapped = Math.max(1, Math.ceil(characterCount(value) / 44));
  return Math.max(3, Math.min(12, lines + wrapped - 1));
}

export interface CaptureSaved {
  id: number;
  projectName: string;
  /** True when the saved item was marked confidential. */
  confidential?: boolean;
}

export interface CaptureSurfaceInput {
  online: boolean;
  draft: CaptureDraft;
  saving?: boolean;
  failure?: string | null;
  now?: Date;
}

export type CaptureSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string; draft: CaptureDraft }
  | { kind: "loading"; label: string; why: string; draft: CaptureDraft }
  | { kind: "error"; title: string; reason: string; draft: CaptureDraft }
  | { kind: "empty"; title: string; body: string; why: string; draft: CaptureDraft }
  | { kind: "check"; title: string; reason: string; errors: CaptureDraftErrors; draft: CaptureDraft }
  | {
    kind: "ready";
    title: string;
    body: CaptureBody;
    dueLine: string | null;
    draft: CaptureDraft;
  };

/** Which designed state the capture sheet is in for any input. Offline wins over all else. */
export function captureSurface(input: CaptureSurfaceInput): CaptureSurfaceState {
  const raw: Partial<CaptureSurfaceInput> = isRecord(input) ? input : {};
  const draft = normalizeCaptureDraft(raw.draft);
  const now = raw.now instanceof Date && Number.isFinite(raw.now.getTime()) ? raw.now : new Date();

  if (raw.online !== true) {
    return {
      kind: "offline",
      title: CAPTURE_OFFLINE_TITLE,
      body: CAPTURE_OFFLINE_BODY,
      why: CAPTURE_OFFLINE_WHY,
      draft,
    };
  }
  if (raw.saving === true) {
    return {
      kind: "loading",
      label: CAPTURE_SAVING_LABEL,
      why: CAPTURE_SAVING_WHY,
      draft,
    };
  }
  if (raw.failure !== null && raw.failure !== undefined) {
    const reason = textOf(raw.failure).trim();
    return {
      kind: "error",
      title: CAPTURE_ERROR_TITLE,
      reason: reason === "" ? CAPTURE_ERROR_REASON : reason,
      draft,
    };
  }
  if (draft.text.trim() === "") {
    return {
      kind: "empty",
      title: CAPTURE_EMPTY_TITLE,
      body: CAPTURE_EMPTY_BODY,
      why: CAPTURE_TEXT_EMPTY,
      draft,
    };
  }
  const checked = checkCapture(draft, now);
  if (!checked.ok) {
    const first = checked.errors.text ?? checked.errors.due ?? CAPTURE_EMPTY_BODY;
    return {
      kind: "check",
      title: CAPTURE_CHECK_TITLE,
      reason: first,
      errors: checked.errors,
      draft,
    };
  }
  return {
    kind: "ready",
    title: CAPTURE_TITLE,
    body: checked.body,
    dueLine: draft.kind === "promise" ? captureDueLine(captureDueDay(draft, now), now) : null,
    draft,
  };
}

/** What the live region says when the sheet changes state. Errors use their alert. */
export function captureAnnouncement(state: CaptureSurfaceState): string {
  if (!isRecord(state)) return "";
  switch (state.kind) {
    case "loading":
      return typeof state.label === "string" && state.label.length > 0 ? state.label : CAPTURE_SAVING_LABEL;
    case "offline":
      return "You're offline.";
    case "error":
    case "empty":
    case "check":
    case "ready":
      return "";
    default:
      return "";
  }
}

export interface CaptureStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): CaptureStorage | null {
  try {
    const store = (globalThis as { localStorage?: CaptureStorage }).localStorage;
    if (!store || typeof store.getItem !== "function" || typeof store.setItem !== "function"
      || typeof store.removeItem !== "function") {
      return null;
    }
    return store;
  } catch {
    return null;
  }
}

const HELD_DRAFT = "note";

function isBlankDraft(draft: CaptureDraft): boolean {
  return draft.text.trim() === "" && draft.kind === "note" && draft.due.trim() === "";
}

/** The draft kept on the device, or a blank one; bad JSON and blocked storage give a blank draft. */
export function loadCaptureDraft(storage: CaptureStorage | null = defaultStorage()): CaptureDraft {
  try {
    if (!storage) return emptyCaptureDraft(null);
    const raw = storage.getItem(CAPTURE_DRAFT_KEY) || heldWords(HELD_DRAFT);
    if (typeof raw !== "string" || raw.trim() === "") return emptyCaptureDraft(null);
    return normalizeCaptureDraft(JSON.parse(raw));
  } catch {
    return emptyCaptureDraft(null);
  }
}

/** Keep the draft on the device; a blank draft removes the saved copy. Storage failures are ignored. */
export function saveCaptureDraft(draft: CaptureDraft, storage: CaptureStorage | null = defaultStorage()): void {
  try {
    holdWords(HELD_DRAFT, "");
    if (!storage) return;
    const safe = normalizeCaptureDraft(draft);
    if (isBlankDraft(safe)) storage.removeItem(CAPTURE_DRAFT_KEY);
    else storage.setItem(CAPTURE_DRAFT_KEY, JSON.stringify(safe));
  } catch {
    // A browser that refuses storage still lets the sheet keep the text in memory.
  }
}

export function clearCaptureDraft(storage: CaptureStorage | null = defaultStorage()): void {
  holdWords(HELD_DRAFT, "");
  try {
    if (storage) storage.removeItem(CAPTURE_DRAFT_KEY);
  } catch {
    // Nothing to clear when storage is blocked.
  }
}

/** Take the draft and the last project used off this device, as a sign-out does. */
export function clearCaptureKept(storage: CaptureStorage | null = defaultStorage()): void {
  clearCaptureDraft(storage);
  saveLastProject(null, storage);
}

/** The last project used on this device, or null when none was kept. */
export function loadLastProject(storage: CaptureStorage | null = defaultStorage()): CaptureProject | null {
  try {
    if (!storage) return null;
    const raw = storage.getItem(CAPTURE_LAST_PROJECT_KEY);
    if (typeof raw !== "string" || raw.trim() === "") return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return null;
    const id = normalizeProjectId(value.id);
    const name = textOf(value.name).trim();
    return id === null || name === "" ? null : { id, name };
  } catch {
    return null;
  }
}

export function saveLastProject(
  project: CaptureProject | null,
  storage: CaptureStorage | null = defaultStorage(),
): void {
  try {
    if (!storage) return;
    const id = project === null ? null : normalizeProjectId(project.id);
    const name = project === null ? "" : textOf(project.name).trim();
    if (id === null || name === "") storage.removeItem(CAPTURE_LAST_PROJECT_KEY);
    else storage.setItem(CAPTURE_LAST_PROJECT_KEY, JSON.stringify({ id, name }));
  } catch {
    // The choice still holds for this visit when storage is blocked.
  }
}

/** Keep the remembered project name in step after a project is renamed, without touching the note's words. */
export function renameCaptureProject(
  projectId: number,
  name: string,
  storage: CaptureStorage | null = defaultStorage(),
): void {
  const id = normalizeProjectId(projectId);
  const clean = textOf(name).trim();
  if (id === null || clean === "") return;
  try {
    if (!storage) return;
    const draft = loadCaptureDraft(storage);
    if (draft.projectId === id && draft.projectName !== clean) {
      saveCaptureDraft({ ...draft, projectName: clean }, storage);
    }
    const last = loadLastProject(storage);
    if (last !== null && last.id === id && last.name !== clean) {
      saveLastProject({ id, name: clean }, storage);
    }
  } catch {
    // A browser that refuses storage still lets the rename finish.
  }
}

/** The projects to offer: those loaded, still with the stored project when the list does not include it. */
export function captureProjects(
  listed: readonly CaptureProject[] | null | undefined,
  draft: CaptureDraft,
): CaptureProject[] {
  const out: CaptureProject[] = [];
  const seen = new Set<number>();
  if (Array.isArray(listed)) {
    for (const entry of listed) {
      if (!isRecord(entry)) continue;
      const id = normalizeProjectId(entry.id);
      const name = textOf(entry.name).trim();
      if (id === null || name === "" || seen.has(id)) continue;
      out.push({ id, name });
      seen.add(id);
    }
  }
  const { projectId, projectName } = normalizeCaptureDraft(draft);
  if (projectId !== null && projectName !== "" && !seen.has(projectId)) {
    out.unshift({ id: projectId, name: projectName });
  }
  return out;
}

// The words of a draft and the name of a project never stay on this device past a sign-out. The page that is open holds the draft
// in its memory, for when the session was ended on another device in the middle of a sentence.
onSignedOut(() => {
  const draft = loadCaptureDraft();
  clearCaptureKept();
  if (!isBlankDraft(draft)) holdWords(HELD_DRAFT, JSON.stringify(draft));
});
