// The Choose notes sheet's words and states. No React here, so the rules can be tested on their own.
// Nothing on this sheet is ever kept in the browser: not the search, not a result, not a choice.
import { countWords } from "./count-words.ts";
import { MAX_NOTES, mayOffer, noteFromHit } from "./job-notes-model.ts";
import type { ChosenNote } from "./job-notes-model.ts";
import { resultView } from "./search-model.ts";
import type { SearchState, TextPart } from "./search-model.ts";

export const CHOOSE_TITLE = "Choose notes";
export const CHOOSE_FIELD_LABEL = "Find a note";
export const CHOOSE_PLACEHOLDER = "A word from the note";
export const CHOOSE_FIND_LABEL = "Find";
export const CHOOSE_DONE_LABEL = "Done";
export const CHOOSE_LOADING_LABEL = "Finding notes";
export const CHOOSE_IDLE_LINE = "Type a word from a note you want the job to read.";
export const CHOOSE_CHOSEN_LABEL = "Chosen so far";
export const CHOOSE_EMPTY_TITLE = "Nothing found";
export const CHOOSE_EMPTY_BODY = "Try fewer words. Confidential notes are never listed here.";
export const CHOOSE_ERROR_TITLE = "Couldn't find notes";
export const CHOOSE_OFFLINE_TITLE = "You're offline";
export const CHOOSE_OFFLINE_BODY = "Notes can't be found until you're back online. Your choices stay here.";
export const CHOOSE_OFFLINE_WHY = "You're offline";
export const CHOOSE_BLANK_WHY = "Type a word first";
export const CHOOSE_FULL_LINE = "That is 10, the most one job can read. Take one out to choose another.";
export const CHOOSE_MORE_LINE = "These are the first 20. Add a word to see fewer.";

/** The most results the server sends for one search. */
export const CHOOSE_RESULTS_MAX = 20;

export interface ChooseRow {
  note: ChosenNote;
  parts: TextPart[];
  line: string;
  chosen: boolean;
  /** It can't be ticked now: ten are chosen already, or the note itself can't be sent. */
  off: boolean;
}

export type ChooseSurface =
  | { kind: "offline"; title: string; body: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "idle"; line: string; rows: ChooseRow[] }
  | { kind: "empty"; title: string; body: string }
  | { kind: "found"; count: string; rows: ChooseRow[]; more: boolean };

export interface ChooseInput {
  online: boolean;
  state: SearchState;
  chosen: readonly ChosenNote[];
  /** What a blank search lists: the notes chosen since the sheet opened, so one just unticked can be ticked again. */
  listed?: readonly ChosenNote[];
  now?: Date;
}

/** Which designed state the sheet is in. Offline wins over all else; a blank search shows what is chosen. */
export function chooseSurface({ online, state, chosen, listed = chosen, now = new Date() }: ChooseInput): ChooseSurface {
  if (!online) return { kind: "offline", title: CHOOSE_OFFLINE_TITLE, body: CHOOSE_OFFLINE_BODY };
  if (state.loading) return { kind: "loading", label: CHOOSE_LOADING_LABEL };
  const ids = new Set(chosen.map((note) => note.id));
  const full = chosen.length >= MAX_NOTES;
  if (state.query.trim() === "" || (state.hits === null && state.error === null)) {
    return {
      kind: "idle",
      line: CHOOSE_IDLE_LINE,
      rows: listed.map((note) => ({
        note,
        parts: [{ text: note.title, match: false }],
        line: note.kindWords,
        chosen: ids.has(note.id),
        off: !ids.has(note.id) && (full || note.problem !== null),
      })),
    };
  }
  if (state.error !== null) return { kind: "error", title: CHOOSE_ERROR_TITLE, reason: state.error };
  const hits = (state.hits ?? []).filter(mayOffer);
  if (hits.length === 0) return { kind: "empty", title: CHOOSE_EMPTY_TITLE, body: CHOOSE_EMPTY_BODY };
  return {
    kind: "found",
    count: countWords(hits.length, "note", "notes"),
    rows: hits.map((hit) => {
      const note = noteFromHit(hit);
      const view = resultView(hit, now, state.query);
      const picked = ids.has(note.id);
      return {
        note,
        parts: view.textParts,
        line: [note.kindWords, view.quietLine].filter((part) => part !== "").join(" · "),
        chosen: picked,
        off: !picked && (full || note.problem !== null),
      };
    }),
    more: hits.length >= CHOOSE_RESULTS_MAX,
  };
}

/** What a row is called: its first line, then its kind and source, then why it can't be chosen. */
export function chooseRowLabel(row: ChooseRow): string {
  return [row.note.title, row.line, row.note.problem ?? ""].filter((part) => part !== "").join(", ");
}

/** What the live region says when a search ends. Errors are alerts. */
export function chooseAnnouncement(surface: ChooseSurface): string {
  switch (surface.kind) {
    case "loading":
      return surface.label;
    case "offline":
      return `${surface.title}.`;
    case "empty":
      return `${surface.title}.`;
    case "found":
      return `${surface.count} found.`;
    default:
      return "";
  }
}

/** The figure beside Done, read out as it changes. */
export function chosenWords(count: number): string {
  return `${count} of ${MAX_NOTES} chosen`;
}
