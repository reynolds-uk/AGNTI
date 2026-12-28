// The New job sheet's form: what it accepts, and how it turns into the body sent to the Record.
import { money } from "./dates.ts";

export interface NewJobForm {
  title: string;
  ask: string;
  lane: "research" | "build";
  pounds: string;
}

export type NewJobErrors = Partial<Record<"title" | "ask" | "pounds", string>>;

/** Where the New job sheet starts when the gallery opens it on a given step and form. */
export interface NewJobStart {
  step: "choose" | "edit";
  form: NewJobForm;
  errors?: NewJobErrors;
  failure?: string | null;
  waiting?: boolean;
}

export type NewJobBody = {
  title: string;
  lane: "research" | "build";
  ask: string;
  budgetPence: number;
};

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
  };
}

export function checkNewJob(f: NewJobForm): { ok: true; body: NewJobBody } | { ok: false; errors: NewJobErrors } {
  const errors: NewJobErrors = {};
  const title = f.title.trim();
  const ask = f.ask.trim();

  if (title.length === 0) errors.title = "Give it a short title.";
  else if (title.length > 120) errors.title = "Keep the title under 120 characters.";

  if (ask.length === 0 || ask.length > 4000) errors.ask = "Say what the job should do.";

  const budgetPence = penceFromPounds(f.pounds);
  if (budgetPence === null) errors.pounds = POUNDS_ERROR;

  if (Object.keys(errors).length > 0 || budgetPence === null) return { ok: false, errors };
  const lane: NewJobBody["lane"] = f.lane === "build" ? "build" : "research";
  return { ok: true, body: { title, lane, ask, budgetPence } };
}

/** The spend cap in plain money and what it means, or null while the amount is not valid pounds. */
export function newJobCapLine(text: string): string | null {
  const pence = typeof text === "string" ? penceFromPounds(text) : null;
  if (pence === null) return null;
  return `Stops at ${money(pence)}.`;
}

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
        ? value.failure.trim()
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
