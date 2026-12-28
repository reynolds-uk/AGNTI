// The notes a research job is given to read, and the person's own word that they are public.
// The word is the only thing that lets a note leave this machine, so one action alone can turn it on
// ("say", sent by the switch), and anything that changes which notes are chosen turns it off again.
import { countWords } from "./count-words.ts";
import { kindWords } from "./search-model.ts";
import type { Hit, Kind } from "./api.ts";

/** The most notes one job may read, and the Workshop's limits on their length. The server checks them again. */
export const MAX_NOTES = 10;
export const MAX_NOTE_CHARS = 20_000;
export const MAX_NOTES_CHARS = 40_000;

export interface ChosenNote {
  id: number;
  /** The note's first line, cut short. The rest of its words are never held here. */
  title: string;
  kindWords: string;
  /** How long the note is, or null when that is not known. */
  chars: number | null;
  /** Why this note can't be sent, or null when nothing is known against it. */
  problem: string | null;
  /** It can no longer be read, so there is nothing to open. */
  gone?: true;
}

export interface NotesState {
  chosen: readonly ChosenNote[];
  /** The person said, for exactly these notes, that they are public. */
  saidPublic: boolean;
  /** The word was given and then taken off because the notes changed. */
  takenOff: boolean;
}

export type NotesAction =
  | { type: "open"; chosen?: readonly ChosenNote[] }
  | { type: "add"; note: ChosenNote }
  | { type: "take-out"; id: number }
  | { type: "say"; isPublic: boolean }
  /** The kind of work changed: the notes stay, the word does not. */
  | { type: "unsay" };

/** The notes as a sheet opens with them. The word always starts off, whatever the notes are. */
export function openNotes(chosen: readonly ChosenNote[] = []): NotesState {
  const seen = new Set<number>();
  const kept = chosen.filter((note) => {
    if (seen.has(note.id)) return false;
    seen.add(note.id);
    return true;
  }).slice(0, MAX_NOTES);
  return { chosen: kept, saidPublic: false, takenOff: false };
}

function changed(state: NotesState, chosen: readonly ChosenNote[]): NotesState {
  return {
    chosen,
    saidPublic: false,
    takenOff: chosen.length > 0 && (state.saidPublic || state.takenOff),
  };
}

export function notesReducer(state: NotesState, action: NotesAction): NotesState {
  switch (action.type) {
    case "open":
      return openNotes(action.chosen);
    case "add":
      if (state.chosen.length >= MAX_NOTES || state.chosen.some((note) => note.id === action.note.id)) return state;
      return changed(state, [...state.chosen, action.note]);
    case "take-out":
      if (!state.chosen.some((note) => note.id === action.id)) return state;
      return changed(state, state.chosen.filter((note) => note.id !== action.id));
    case "say":
      return { ...state, saidPublic: action.isPublic === true && state.chosen.length > 0, takenOff: false };
    case "unsay":
      return state.saidPublic ? { ...state, saidPublic: false } : state;
    default:
      return state;
  }
}

const TITLE_CHARS = 120;
// Control characters other than tab, newline and return: the Workshop refuses a note that holds one.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export const NOTE_TOO_LONG = "Too long for a job to read.";
export const NOTE_BAD_CHARACTERS = "Holds characters that can't be sent.";
export const NOTE_NOT_CURRENT = "No longer current.";
export const NOTE_NOT_READABLE = "No longer readable";
export const NOTE_GONE = "Can't be sent.";

function firstLine(text: string): string {
  const line = (text.split(/\r?\n/).find((part) => part.trim() !== "") ?? "").trim();
  if (line.length <= TITLE_CHARS) return line;
  return `${line.slice(0, TITLE_CHARS - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

/** Why a note's words can't be sent, or null. */
export function noteProblem(text: string): string | null {
  if (text.length > MAX_NOTE_CHARS) return NOTE_TOO_LONG;
  if (CONTROL.test(text)) return NOTE_BAD_CHARACTERS;
  return null;
}

/** A search result as a chosen note. Only its first line is kept, never the whole of it. */
export function noteFromHit(hit: Hit): ChosenNote {
  const text = hit.item.text;
  return {
    id: hit.item.id,
    title: firstLine(text),
    kindWords: kindWords(hit.item.kind),
    chars: text.length,
    problem: noteProblem(text),
  };
}

/** A search result that may be offered: never a confidential, taken-back or replaced one. The server leaves them out too. */
export function mayOffer(hit: Hit): boolean {
  const item = hit.item as Hit["item"] & { confidential?: unknown; supersededBy?: unknown };
  return item.confidential !== true && item.retractedAt === null
    && (item.supersededBy === undefined || item.supersededBy === null);
}

// ---------------------------------------------------------------- what a job was given

export interface GivenNote {
  id: number;
  /** The name it travelled under; the job's answer names its sources by it. */
  name: string;
  kind: string | null;
  /** Its first line, or null when it is confidential or no longer in the record. */
  title: string | null;
  current: boolean;
}

export interface GivenNoteView {
  id: number;
  title: string;
  kindWords: string;
  name: string;
  /** What is no longer true of it, or null. */
  since: string | null;
  canOpen: boolean;
}

function isGiven(value: unknown): value is GivenNote {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "number" && Number.isSafeInteger(row.id) && row.id >= 1;
}

/** The notes a job was given, or null for a job that was given none. */
export function givenNotes(value: unknown): GivenNote[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(isGiven).map((row) => ({
    id: row.id,
    name: typeof row.name === "string" && row.name !== "" ? row.name : `item-${row.id}.md`,
    kind: typeof row.kind === "string" ? row.kind : null,
    title: typeof row.title === "string" && row.title.trim() !== "" ? row.title.trim() : null,
    current: row.current === true,
  }));
}

/** One row of "What it was given". */
export function givenRow(note: GivenNote): GivenNoteView {
  const readable = note.title !== null;
  return {
    id: note.id,
    title: note.title ?? NOTE_NOT_READABLE,
    kindWords: readable && note.kind !== null ? kindWords(note.kind as Kind) : "",
    name: note.name,
    since: readable && !note.current ? NOTE_NOT_CURRENT : null,
    canOpen: readable,
  };
}

/** The same notes for "Start again". One that may no longer be sent stays in the list and says so. */
export function notesFromGiven(given: readonly GivenNote[]): ChosenNote[] {
  return given.map((note) => {
    const row = givenRow(note);
    if (!row.canOpen) return { id: note.id, title: row.title, kindWords: "", chars: null, problem: NOTE_GONE, gone: true };
    return {
      id: note.id,
      title: row.title,
      kindWords: row.kindWords,
      chars: null,
      problem: row.since,
    };
  });
}

// ---------------------------------------------------------------- the words

export const NOTE_READING = "Opening the note.";
export const NOTE_UNREAD = "The note could not be opened.";
export const NOTE_WHOLE = "The whole note";
export const NOTES_LABEL = "Notes to read";
export const NOTES_CHOOSE_LINE = "Up to 10. Confidential notes are never listed.";
export const NOTES_ONLY_LINE = "Research reads only the notes you choose. It can't search the web yet.";
export const NOTES_PUBLIC_LABEL = "These notes are public";
export const NOTES_PUBLIC_HINT = "A job may read public notes only. Nothing confidential is ever sent.";
export const NOTES_SAY_AGAIN = "You changed the notes, so this is off again.";
export const NOTES_SPEND_LINE = "A job that reads your notes spends nothing.";
export const GIVEN_LABEL = "What it was given";

export const NOTES_MISSING = "Choose at least one note. Research can't search the web yet.";
export const NOTES_TOO_MANY = "A job can read 10 notes at most. Take some out.";
export const NOTES_UNSENDABLE = "Take out the notes that can't be sent.";
export const NOTES_TOO_LONG = "These notes are too long together. Take one out.";
export const NOTES_NOT_PUBLIC = "Say these notes are public, or take them out.";

/** What the row that opens Choose notes says. */
export function chooseLabel(count: number): string {
  if (count === 0) return "Choose notes";
  return count < MAX_NOTES ? "Choose more notes" : "Change these notes";
}

export function notesCount(count: number): string {
  return `${count} of ${MAX_NOTES}`;
}

export function takeOutLabel(note: Pick<ChosenNote, "title">): string {
  return `Take out: ${note.title}`;
}

/** Why these notes can't be given to a job as they are, or null. */
export function notesProblem(chosen: readonly ChosenNote[]): string | null {
  if (chosen.length === 0) return NOTES_MISSING;
  if (chosen.length > MAX_NOTES) return NOTES_TOO_MANY;
  if (chosen.some((note) => note.problem !== null)) return NOTES_UNSENDABLE;
  const total = chosen.reduce((sum, note) => sum + (note.chars ?? 0), 0);
  return total > MAX_NOTES_CHARS ? NOTES_TOO_LONG : null;
}

/** What the live region says as the notes change: how many, and that the switch went off with them. */
export function notesAnnouncement(state: NotesState): string {
  const count = `${countWords(state.chosen.length, "note", "notes", "No notes")} chosen.`;
  return state.takenOff ? `${count} ${NOTES_SAY_AGAIN}` : count;
}
