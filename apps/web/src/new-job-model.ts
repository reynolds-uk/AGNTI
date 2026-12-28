// The New job sheet's form: what it accepts, and how it turns into the body sent to the Record.
// Research reads notes the person chose, or the web, and spends nothing. It never reads both in one job.
import { capitalFirst } from "./capital-first.ts";
import { money } from "./dates.ts";
import { NOTES_NOT_PUBLIC, notesProblem } from "./job-notes-model.ts";
import type { ChosenNote } from "./job-notes-model.ts";
import { STARTER_BLANK } from "./job-starters.ts";

export interface NewJobForm {
  title: string;
  ask: string;
  lane: "research" | "build";
  pounds: string;
  /** Research only: what it reads. Left out, it reads notes: the web is only ever something the person chose. */
  reads?: "notes" | "web";
  /** Research only: the notes the job is given to read. */
  notes?: readonly ChosenNote[];
  /** Research only: the person said these notes are public. */
  notesPublic?: boolean;
}

export type NewJobErrors = Partial<Record<"title" | "ask" | "pounds" | "notes" | "notesPublic", string>>;

/**
 * Where the New job sheet starts: a job started again, one from a project's page, or a gallery state.
 * It has no way to say the notes are public: only the person's own press on the switch does that.
 */
export interface NewJobStart {
  step: "choose" | "edit";
  form: Omit<NewJobForm, "notesPublic">;
  errors?: NewJobErrors;
  failure?: string | null;
  waiting?: boolean;
}

export type NewJobBody = {
  title: string;
  lane: "research" | "build";
  ask: string;
  budgetPence: number;
  items?: number[];
  itemsPublic?: true;
  web?: true;
};

/** The Workshop reads one line of a question, up to this many characters. */
export const MAX_QUESTION = 500;
const MAX_TITLE = 120;

export const QUESTION_MISSING = "Write your question.";
export const QUESTION_BLANK = "Fill in the blank in your question.";
export const QUESTION_ONE_LINE = "Keep the question to one line of 500 characters.";
export const POUNDS_ERROR = "Enter an amount from £0 to £50.";

function penceFromPounds(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const pounds = Number(whole === "" ? "0" : whole);
  if (!Number.isSafeInteger(pounds) || pounds > 50) return null;
  const pence = Number(fraction.padEnd(2, "0"));
  const total = pounds * 100 + pence;
  if (total > 5000) return null;
  return total;
}

/** Why an amount in pounds is refused, or undefined when it can be spent. */
export function poundsError(text: string): string | undefined {
  return typeof text !== "string" || penceFromPounds(text) === null ? POUNDS_ERROR : undefined;
}

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeForm(value: unknown): NewJobForm {
  if (!isRecord(value)) {
    return { title: "", ask: "", lane: "research", pounds: "" };
  }
  return {
    title: typeof value.title === "string" ? value.title : "",
    ask: typeof value.ask === "string" ? value.ask : "",
    lane: value.lane === "build" ? "build" : "research",
    pounds: typeof value.pounds === "string" ? value.pounds : "",
    reads: value.reads === "web" ? "web" : "notes",
    notes: Array.isArray(value.notes) ? value.notes as ChosenNote[] : [],
    notesPublic: value.notesPublic === true,
  };
}

/** What a typed or pasted question becomes: one line, with nothing dropped but the line breaks. */
export function questionLine(text: string): string {
  return text.replace(/[^\S\r\n]*[\r\n]+[^\S\r\n]*/g, " ");
}

/** "430 of 500" once a question is getting long, or null. */
export function questionCount(text: string): string | null {
  const length = text.trim().length;
  return length < MAX_QUESTION - 100 ? null : `${length} of ${MAX_QUESTION}`;
}

/** The title a job takes from its question when the person gives it none: the question, cut at a word. */
export function titleFromQuestion(question: string): string {
  if (question.length <= MAX_TITLE) return question;
  const cut = question.slice(0, MAX_TITLE - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > MAX_TITLE / 2 ? cut.slice(0, space) : cut).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

function questionError(ask: string): string | undefined {
  if (ask.length === 0) return QUESTION_MISSING;
  if (/[\r\n]/.test(ask) || ask.length > MAX_QUESTION) return QUESTION_ONE_LINE;
  return ask.includes(STARTER_BLANK) ? QUESTION_BLANK : undefined;
}

/** A research job: one question, nothing to spend, and either the web or 1 to 10 notes the person says are public. */
function checkResearch(f: NewJobForm, title: string, ask: string):
  { ok: true; body: NewJobBody } | { ok: false; errors: NewJobErrors } {
  const errors: NewJobErrors = {};
  const web = f.reads === "web";
  const notes = web ? [] : f.notes ?? [];
  if (title.length > MAX_TITLE) errors.title = "Keep the title under 120 characters.";
  const askError = questionError(ask);
  if (askError) errors.ask = askError;
  const notesError = web ? null : notesProblem(notes);
  if (notesError) errors.notes = notesError;
  if (notes.length > 0 && f.notesPublic !== true) errors.notesPublic = NOTES_NOT_PUBLIC;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    body: {
      title: title === "" ? titleFromQuestion(ask) : title,
      lane: "research",
      ask,
      budgetPence: 0,
      ...(web ? { web: true as const } : { items: notes.map((note) => note.id), itemsPublic: true as const }),
    },
  };
}

export function checkNewJob(f: NewJobForm): { ok: true; body: NewJobBody } | { ok: false; errors: NewJobErrors } {
  const errors: NewJobErrors = {};
  const title = f.title.trim();
  const ask = f.ask.trim();
  const budgetPence = penceFromPounds(f.pounds);
  if (f.lane !== "build") return checkResearch(f, title, ask);

  if (title.length === 0) errors.title = "Give it a short title.";
  else if (title.length > MAX_TITLE) errors.title = "Keep the title under 120 characters.";

  if (ask.length === 0 || ask.length > 4000) errors.ask = "Say what the job should do.";

  if (budgetPence === null) errors.pounds = POUNDS_ERROR;

  if (Object.keys(errors).length > 0 || budgetPence === null) return { ok: false, errors };
  return { ok: true, body: { title, lane: "build", ask, budgetPence } };
}

/** The spend cap in plain money and what it means, or null while the amount is not valid pounds. */
export function newJobCapLine(text: string): string | null {
  const pence = typeof text === "string" ? penceFromPounds(text) : null;
  if (pence === null) return null;
  return `Stops at ${money(pence)}.`;
}

export const RESEARCH_LINE = "The checked answer is kept in your record.";
export const RESEARCH_AGAIN_LINE = "The question and the notes are the same as before. Change anything you like.";
/** True with a workshop connected or not: the one engine runner does research, and turns a build job down. */
export const BUILD_LINE = "Nothing can run a build job yet. AGNTI only keeps it in Work.";
export const READS_LABEL = "What it reads";
export const READS_NOTES = "Your notes";
export const READS_WEB = "The web";
export const READS_WEB_LINE = "It searches the web and reads a few pages. Words from your question go to public search sites, so leave out anything private. Your notes are never part of it.";
export const QUESTION_LABEL = "Your question";
export const ASK_LABEL = "What to do";
export const TITLE_HINT = "Leave it blank to use your question.";

export const NEW_JOB_EMPTY_TITLE = "Nothing to start yet";
export const NEW_JOB_EMPTY_BODY = "Give the job a title and say what to do.";
export const NEW_JOB_LOADING_LABEL = "Starting the job";
export const NEW_JOB_LOADING_WHY = "Starting the job. Wait for it to finish.";
export const NEW_JOB_ERROR_TITLE = "Couldn't start the job";
export const NEW_JOB_ERROR_REASON = "The job could not be started.";
export const NEW_JOB_OFFLINE_TITLE = "You're offline";
export const NEW_JOB_OFFLINE_BODY = "A job can't be started until you're back online.";
export const NEW_JOB_OFFLINE_WHY = "You're offline";

export interface NewJobSurfaceInput {
  online: boolean;
  starting: boolean;
  failure: string | null;
  form: NewJobForm;
}

export type NewJobSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string; why: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string }
  | { kind: "ready"; body: NewJobBody };

/** Which designed state the New job sheet is in for any input. Offline wins over all else. */
export function newJobSurface(input: NewJobSurfaceInput): NewJobSurfaceState {
  const value: unknown = input;
  if (!isRecord(value) || value.online !== true) {
    return {
      kind: "offline",
      title: NEW_JOB_OFFLINE_TITLE,
      body: NEW_JOB_OFFLINE_BODY,
      why: NEW_JOB_OFFLINE_WHY,
    };
  }
  if (Boolean(value.starting)) {
    return { kind: "loading", label: NEW_JOB_LOADING_LABEL, why: NEW_JOB_LOADING_WHY };
  }
  if (value.failure !== null && value.failure !== undefined) {
    const reason =
      typeof value.failure === "string" && value.failure.trim() !== ""
        ? capitalFirst(value.failure.trim())
        : NEW_JOB_ERROR_REASON;
    return { kind: "error", title: NEW_JOB_ERROR_TITLE, reason };
  }
  const checked = checkNewJob(safeForm(value.form));
  if (!checked.ok) {
    return { kind: "empty", title: NEW_JOB_EMPTY_TITLE, body: NEW_JOB_EMPTY_BODY };
  }
  return { kind: "ready", body: checked.body };
}

/** The short announcement for the sheet's live region when its state changes. Errors use their alert. */
export function newJobAnnouncement(state: NewJobSurfaceState): string {
  const value: unknown = state;
  if (!isRecord(value)) return "";
  switch (value.kind) {
    case "loading":
      return typeof value.label === "string" && value.label.length > 0
        ? value.label
        : NEW_JOB_LOADING_LABEL;
    case "offline":
      return "You're offline.";
    case "error":
    case "empty":
    case "ready":
      return "";
    default:
      return "";
  }
}
