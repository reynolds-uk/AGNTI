// Correcting an item's words and kind, and the states of the correction sheet. No React here.
import type { Kind } from "./api.ts";
import { ADDABLE_KINDS } from "./kinds.ts";
import type { AddableKind } from "./kinds.ts";

export type CorrectKind = Exclude<AddableKind, "promise">;

export interface CorrectKindOption {
  value: CorrectKind;
  label: string;
}

export type ProjectLife = "work" | "personal";

export interface CorrectProjectOption {
  id: number;
  name: string;
  life: ProjectLife;
}

export interface CorrectDraft {
  text: string;
  kind: CorrectKind;
  originalText: string;
  originalKind: CorrectKind;
  projectId: number | null;
  projectName: string;
  originalProjectId: number | null;
  originalProjectName: string;
}

export interface CorrectBody {
  text: string;
  kind: CorrectKind;
  /** Only present when the correction moves the item to another project. */
  projectId?: number;
}

export interface CorrectableItem {
  kind: Kind;
  supersededBy?: unknown;
  retracted?: boolean;
}

export const ITEM_CORRECT_LABEL = "Correct";
export const ITEM_CORRECT_TITLE = "Correct the item";
export const ITEM_CORRECT_TEXT_LABEL = "Words";
export const ITEM_CORRECT_KIND_LABEL = "Kind";
export const ITEM_CORRECT_PROJECT_LABEL = "Project";
export const ITEM_CORRECT_NO_PROJECT_LABEL = "No project";
export const ITEM_CORRECT_ONLY_WORK_NOTE =
  "Only Work projects are shown: an item stays in Work or in Personal.";
export const ITEM_CORRECT_ONLY_PERSONAL_NOTE =
  "Only Personal projects are shown: an item stays in Work or in Personal.";
export const ITEM_CORRECT_LOADING_PROJECTS_LABEL = "Loading projects";
export const ITEM_CORRECT_REPLACED = "It was corrected already, perhaps on another device. Close this and open the newer one. Your words are there when you press Correct.";
export const ITEM_CORRECT_PROJECTS_ERROR = "Projects could not be read.";
export const ITEM_CORRECT_SAVE_LABEL = "Save";
export const ITEM_CORRECT_CANCEL_LABEL = "Cancel";
export const ITEM_CORRECT_TEXT_LIMIT = 20_000;
export const ITEM_CORRECT_TEXT_EMPTY = "Type the corrected words.";
export const ITEM_CORRECT_TEXT_TOO_LONG = "Keep the words under 20,000 characters.";
export const ITEM_CORRECT_UNCHANGED = "Change the words, kind or project to save.";
export const ITEM_CORRECT_HINT = "The earlier version is kept.";
export const ITEM_CORRECT_CONFIDENTIAL_LINE = "The corrected item stays confidential.";
export const ITEM_CORRECT_SAVING_LABEL = "Saving the correction";
export const ITEM_CORRECT_SAVING_WHY = "Saving the correction. Wait for it to finish.";
export const ITEM_CORRECT_ERROR_TITLE = "Couldn't save the correction";
export const ITEM_CORRECT_ERROR_REASON = "The correction could not be saved. Try again.";
export const ITEM_CORRECT_OFFLINE_TITLE = "You're offline";
export const ITEM_CORRECT_OFFLINE_BODY =
  "A correction can't be saved until you're back online. What you type stays here.";
export const ITEM_CORRECT_OFFLINE_WHY = "You're offline";

export const ITEM_CORRECT_PROMISE_WHY =
  "The words of a promise stay as they were said";
export const ITEM_CORRECT_REPLACED_WHY =
  "This version has been replaced: correct the newest one";
export const ITEM_CORRECT_TAKEN_BACK_WHY = "This item was taken back";

export const CORRECT_KIND_OPTIONS: readonly CorrectKindOption[] = ADDABLE_KINDS
  .filter((item) => item.value !== "promise")
  .map((item) => ({ value: item.value as CorrectKind, label: item.label }));

export type CorrectionOffer =
  | { offered: true }
  | { offered: false; why: string };

/** Whether Correct is offered for an item, and the quiet reason when it is not. */
export function correctionOffer(item: CorrectableItem): CorrectionOffer {
  if (item.kind === "commitment") {
    return { offered: false, why: ITEM_CORRECT_PROMISE_WHY };
  }
  if (item.supersededBy !== null && item.supersededBy !== undefined) {
    return { offered: false, why: ITEM_CORRECT_REPLACED_WHY };
  }
  if (item.retracted === true) {
    return { offered: false, why: ITEM_CORRECT_TAKEN_BACK_WHY };
  }
  return { offered: true };
}

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function correctKindOf(value: unknown): CorrectKind {
  return value === "fact" || value === "decision" ? value : "note";
}

function projectIdOf(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function projectNameOf(value: unknown): string {
  return textOf(value).trim();
}

function projectLifeOf(value: unknown): ProjectLife {
  return value === "personal" ? "personal" : "work";
}

function characterCount(text: string): number {
  let count = 0;
  for (const _ of new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)) count += 1;
  return count;
}

/** A plain draft for any input, with the item's saved words, kind and project kept for the change check. */
export function normalizeCorrectDraft(value: unknown): CorrectDraft {
  if (!isRecord(value)) {
    return {
      text: "",
      kind: "note",
      originalText: "",
      originalKind: "note",
      projectId: null,
      projectName: "",
      originalProjectId: null,
      originalProjectName: "",
    };
  }
  const text = textOf(value.text);
  const kind = correctKindOf(value.kind);
  const originalText = typeof value.originalText === "string" ? value.originalText : text;
  const originalKind = correctKindOf(value.originalKind ?? value.kind);
  const projectId = projectIdOf(value.projectId);
  const originalProjectId = value.originalProjectId !== undefined
    ? projectIdOf(value.originalProjectId)
    : projectId;
  const projectName = projectId === null ? "" : projectNameOf(value.projectName);
  const originalProjectName = originalProjectId === null
    ? ""
    : value.originalProjectName !== undefined
      ? projectNameOf(value.originalProjectName)
      : projectName;
  return {
    text,
    kind,
    originalText,
    originalKind,
    projectId,
    projectName,
    originalProjectId,
    originalProjectName,
  };
}

/** The draft the correction sheet starts on: the item's own words, kind and project. */
export function correctStartDraft(item: unknown): CorrectDraft {
  const source = isRecord(item) ? item : {};
  const text = textOf(source.text);
  const kind = correctKindOf(source.kind);
  const project = isRecord(source.project) ? source.project : null;
  const projectId = projectIdOf(project?.id ?? source.projectId);
  const projectName = projectId === null
    ? ""
    : projectNameOf(project?.name ?? source.projectName);
  return {
    text,
    kind,
    originalText: text,
    originalKind: kind,
    projectId,
    projectName,
    originalProjectId: projectId,
    originalProjectName: projectName,
  };
}

/** The projects offered by the correction sheet: the listed projects and the item's own project. */
export function correctProjectOptions(
  projects: unknown,
  current: { id?: unknown; name?: unknown; life?: unknown } | null = null,
): CorrectProjectOption[] {
  const out: CorrectProjectOption[] = [];
  const seen = new Set<number>();
  if (Array.isArray(projects)) {
    for (const entry of projects) {
      if (!isRecord(entry)) continue;
      const id = projectIdOf(entry.id);
      const name = projectNameOf(entry.name);
      const life = projectLifeOf(entry.life);
      if (id === null || name === "" || seen.has(id)) continue;
      out.push({ id, name, life });
      seen.add(id);
    }
  }
  const currentId = projectIdOf(current?.id);
  const currentName = projectNameOf(current?.name);
  if (currentId !== null && currentName !== "" && !seen.has(currentId)) {
    out.unshift({ id: currentId, name: currentName, life: projectLifeOf(current?.life) });
  }
  return out;
}

export interface CorrectProjectFieldInput {
  projects?: unknown;
  loading?: boolean;
  error?: string | null;
  draft?: unknown;
}

export type CorrectProjectField =
  | { kind: "error"; label: string; reason: string }
  | {
    kind: "choose";
    label: string;
    value: number | null;
    allowNone: boolean;
    options: CorrectProjectOption[];
    notice: string | null;
    loadingLabel: string | null;
  };

/** The Project part of the correction sheet: its choices, or that the projects could not be read. */
export function correctProjectField(input: CorrectProjectFieldInput): CorrectProjectField {
  const raw: Partial<CorrectProjectFieldInput> = isRecord(input) ? input : {};
  const label = ITEM_CORRECT_PROJECT_LABEL;
  if (raw.error !== null && raw.error !== undefined) {
    return { kind: "error", label, reason: ITEM_CORRECT_PROJECTS_ERROR };
  }
  const draft = normalizeCorrectDraft(raw.draft);
  const current = draft.projectId !== null && draft.projectName !== ""
    ? { id: draft.projectId, name: draft.projectName }
    : null;
  const listed = correctProjectOptions(raw.projects, null);
  const allOptions = correctProjectOptions(raw.projects, current);
  const own = draft.originalProjectId === null
    ? undefined
    : listed.find((option) => option.id === draft.originalProjectId);
  let options = allOptions;
  let notice: string | null = null;
  if (own) {
    options = allOptions.filter((option) => option.life === own.life);
    if (listed.some((option) => option.life !== own.life)) {
      notice = own.life === "personal"
        ? ITEM_CORRECT_ONLY_PERSONAL_NOTE
        : ITEM_CORRECT_ONLY_WORK_NOTE;
    }
  }
  return {
    kind: "choose",
    label,
    value: draft.projectId,
    allowNone: draft.originalProjectId === null,
    options,
    notice,
    loadingLabel: raw.loading === true ? ITEM_CORRECT_LOADING_PROJECTS_LABEL : null,
  };
}

export function correctTextRows(text: unknown): number {
  const value = typeof text === "string" ? text : "";
  if (value === "") return 3;
  const lines = value.split("\n").length;
  const wrapped = Math.max(1, Math.ceil(characterCount(value) / 44));
  return Math.max(3, Math.min(12, lines + wrapped - 1));
}

export type CorrectCheck =
  | { ok: true; body: CorrectBody }
  | { ok: false; reason: string; field: "text" | "unchanged" };

/** Whether Save is allowed, the reason when not, and the body sent when it is. */
export function checkCorrection(draft: unknown): CorrectCheck {
  const safe = normalizeCorrectDraft(draft);
  const text = safe.text.replaceAll("\u0000", "").trim();
  if (text === "") {
    return { ok: false, reason: ITEM_CORRECT_TEXT_EMPTY, field: "text" };
  }
  if (characterCount(text) > ITEM_CORRECT_TEXT_LIMIT) {
    return { ok: false, reason: ITEM_CORRECT_TEXT_TOO_LONG, field: "text" };
  }
  const projectMoved = safe.projectId !== null && safe.projectId !== safe.originalProjectId;
  if (text === safe.originalText.trim() && safe.kind === safe.originalKind && !projectMoved) {
    return { ok: false, reason: ITEM_CORRECT_UNCHANGED, field: "unchanged" };
  }
  const body: CorrectBody = { text, kind: safe.kind };
  if (projectMoved) body.projectId = safe.projectId as number;
  return { ok: true, body };
}

export interface CorrectSurfaceInput {
  online: boolean;
  draft: CorrectDraft;
  saving?: boolean;
  failure?: string | null;
}

export type CorrectSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string; draft: CorrectDraft }
  | { kind: "saving"; label: string; why: string; draft: CorrectDraft }
  | { kind: "error"; title: string; reason: string; draft: CorrectDraft }
  | { kind: "check"; reason: string; field: "text" | "unchanged"; draft: CorrectDraft }
  | { kind: "ready"; body: CorrectBody; draft: CorrectDraft };

/** Which designed state the correction sheet is in for any input. Offline wins over all else. */
export function correctionSurface(input: CorrectSurfaceInput): CorrectSurfaceState {
  const raw: Partial<CorrectSurfaceInput> = isRecord(input)
    ? input as Partial<CorrectSurfaceInput>
    : {};
  const draft = normalizeCorrectDraft(raw.draft);
  if (raw.online !== true) {
    return {
      kind: "offline",
      title: ITEM_CORRECT_OFFLINE_TITLE,
      body: ITEM_CORRECT_OFFLINE_BODY,
      why: ITEM_CORRECT_OFFLINE_WHY,
      draft,
    };
  }
  if (raw.saving === true) {
    return {
      kind: "saving",
      label: ITEM_CORRECT_SAVING_LABEL,
      why: ITEM_CORRECT_SAVING_WHY,
      draft,
    };
  }
  if (raw.failure !== null && raw.failure !== undefined) {
    const reason = textOf(raw.failure).trim();
    return {
      kind: "error",
      title: ITEM_CORRECT_ERROR_TITLE,
      reason: reason === "" ? ITEM_CORRECT_ERROR_REASON : reason,
      draft,
    };
  }
  const checked = checkCorrection(draft);
  if (!checked.ok) {
    return {
      kind: "check",
      reason: checked.reason,
      field: checked.field,
      draft,
    };
  }
  return { kind: "ready", body: checked.body, draft };
}

/** What the live region says when the correction sheet changes state. Errors use their alert. */
export function correctionAnnouncement(state: CorrectSurfaceState): string {
  if (!isRecord(state)) return "";
  switch (state.kind) {
    case "saving":
      return typeof state.label === "string" && state.label.length > 0
        ? state.label
        : ITEM_CORRECT_SAVING_LABEL;
    case "offline":
      return "You're offline.";
    case "error":
    case "check":
    case "ready":
      return "";
    default:
      return "";
  }
}
