// The Rename a project sheet's rules: when Save is allowed, why it is off, and how names are cleaned.
// Pure functions only, so every refusal can be tested without a browser.

export const PROJECT_RENAME_LABEL = "Rename";
export const PROJECT_RENAME_TITLE = "Rename project";
export const PROJECT_RENAME_NAME_LABEL = "Name";
export const PROJECT_RENAME_SAVE_LABEL = "Save";
export const PROJECT_RENAME_CANCEL_LABEL = "Cancel";
export const PROJECT_RENAME_LIMIT = 80;
export const PROJECT_RENAME_EMPTY_WHY = "Enter a name first";
export const PROJECT_RENAME_UNCHANGED_WHY = "Enter a new name";
export const PROJECT_RENAME_TOO_LONG_WHY = "Keep the name to 80 characters or fewer";
export const PROJECT_RENAME_OFFLINE_WHY = "You're offline";
export const PROJECT_RENAME_OFFLINE_BODY =
  "A project can't be renamed until you're back online.";
export const PROJECT_RENAME_SAVING_LABEL = "Saving the name";
export const PROJECT_RENAME_SAVING_WHY = "Saving the name. Wait for it to finish.";
export const PROJECT_RENAME_ERROR_REASON = "The project could not be renamed. Try again.";
export const PROJECT_RENAME_DUPLICATE_REASON = "A project with that name already exists.";
export const PROJECT_RENAME_SAVED = "Project renamed.";

export type ProjectRenameProblem = "empty" | "too_long" | "unchanged" | null;

export interface ProjectRenameNameState {
  clean: string;
  length: number;
  problem: ProjectRenameProblem;
  why: string | null;
  ok: boolean;
}

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function characterCount(text: string): number {
  let count = 0;
  for (const _ of new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)) count += 1;
  return count;
}

/** The name the record stores: no null characters and no spaces at either end. */
export function cleanProjectRename(value: unknown): string {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim() : "";
}

/** Whether the typed name may be saved, and the plain reason it may not. */
export function projectRenameName(name: unknown, originalName: unknown): ProjectRenameNameState {
  const clean = cleanProjectRename(name);
  const original = cleanProjectRename(originalName);
  const length = characterCount(clean);
  let problem: ProjectRenameProblem = null;
  let why: string | null = null;
  if (length === 0) {
    problem = "empty";
    why = PROJECT_RENAME_EMPTY_WHY;
  } else if (length > PROJECT_RENAME_LIMIT) {
    problem = "too_long";
    why = PROJECT_RENAME_TOO_LONG_WHY;
  } else if (clean === original) {
    problem = "unchanged";
    why = PROJECT_RENAME_UNCHANGED_WHY;
  }
  return { clean, length, problem, why, ok: problem === null };
}

export interface ProjectRenameSurfaceInput {
  online: boolean;
  originalName: string;
  name: string;
  saving?: boolean;
  failure?: string | null;
}

export interface ProjectRenameSurfaceState {
  kind: "offline" | "saving" | "ready";
  name: string;
  cleanName: string;
  length: number;
  problem: ProjectRenameProblem;
  canSave: boolean;
  why: string | null;
  body: string | null;
  failure: string | null;
}

/** Which state the Rename sheet is in: offline, saving or ready with its Save reason. */
export function projectRenameSurface(input: ProjectRenameSurfaceInput): ProjectRenameSurfaceState {
  if (!isRecord(input)) throw new TypeError("project rename surface input must be an object");
  const value = input;
  const checked = projectRenameName(value.name, value.originalName);
  const offline = value.online !== true;
  const saving = value.saving === true;
  const failure = typeof value.failure === "string" && value.failure.trim() !== ""
    ? value.failure.trim()
    : null;
  const why = offline
    ? PROJECT_RENAME_OFFLINE_WHY
    : saving
      ? PROJECT_RENAME_SAVING_WHY
      : checked.why;
  return {
    kind: offline ? "offline" : saving ? "saving" : "ready",
    name: typeof value.name === "string" ? value.name : "",
    cleanName: checked.clean,
    length: checked.length,
    problem: checked.problem,
    canSave: !offline && !saving && checked.ok,
    why,
    body: offline ? PROJECT_RENAME_OFFLINE_BODY : null,
    failure,
  };
}

/** The plain words for a failed save: the server's own reason when it gave one. */
export function projectRenameErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") return error.message.trim();
  if (typeof error === "string" && error.trim() !== "") return error.trim();
  return PROJECT_RENAME_ERROR_REASON;
}

/** What the sheet's live region says when its state changes. */
export function projectRenameAnnouncement(state: ProjectRenameSurfaceState): string {
  if (!isRecord(state)) return "";
  if (state.kind === "offline") return "You're offline.";
  if (state.kind === "saving") return PROJECT_RENAME_SAVING_LABEL;
  return "";
}
