// The setting schema, checking and edit state for one setting.
import { timeWords } from "./dates.ts";
import type { Setting, SettingGroup } from "./system-model.ts";

export const SYSTEM_GROUPS: readonly { group: SettingGroup; title: string }[] = [
  { group: "record", title: "Notes" },
  { group: "chat", title: "Chat" },
  { group: "jobs", title: "Jobs" },
  { group: "workshop", title: "Job runner" },
  { group: "notices", title: "Phone notices" },
  { group: "sign-in", title: "Sign-in" },
  { group: "limits", title: "Limits" },
  { group: "other", title: "Other" },
];

const GROUP_KEYS = new Set<string>(SYSTEM_GROUPS.map((entry) => entry.group));
const SETTING_TYPES = new Set<string>([
  "text", "number", "boolean", "choice", "list", "address", "path",
]);
const LIVES_IN = new Set<string>(["file", "app"]);

type AnyRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function has(value: AnyRecord, key: string): boolean {
  return Object.hasOwn(value, key);
}

export function field(value: AnyRecord, key: string): unknown {
  return has(value, key) ? value[key] : undefined;
}

export function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

export function nullableBoolean(value: unknown): value is boolean | null {
  return value === null || typeof value === "boolean";
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

export function nullableCount(value: unknown): value is number | null {
  return value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

export function stringList(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i += 1) {
    if (typeof value[i] !== "string") return false;
  }
  return true;
}

export function checkSetting(value: unknown): value is Setting {
  if (!isRecord(value)) return false;
  const named = field(value, "name");
  if (typeof named !== "string" || named.trim() === "") return false;
  if (has(value, "label") && !nullableText(field(value, "label"))) return false;
  const group = field(value, "group");
  if (typeof group !== "string" || !GROUP_KEYS.has(group)) return false;
  const what = field(value, "what");
  if (typeof what !== "string" || what.trim() === "") return false;
  const type = field(value, "type");
  if (typeof type !== "string" || !SETTING_TYPES.has(type)) return false;
  const choices = field(value, "choices");
  if (!(choices === null || stringList(choices))) return false;
  if (!nullableNumber(field(value, "min"))) return false;
  if (!nullableNumber(field(value, "max"))) return false;
  if (!nullableText(field(value, "unit"))) return false;
  if (!nullableText(field(value, "default"))) return false;
  if (!nullableText(field(value, "value"))) return false;
  const isSet = field(value, "isSet");
  if (typeof isSet !== "boolean") return false;
  const secret = field(value, "secret");
  if (typeof secret !== "boolean") return false;
  if (secret && field(value, "value") !== null) return false;
  const livesIn = field(value, "livesIn");
  if (typeof livesIn !== "string" || !LIVES_IN.has(livesIn)) return false;
  if (typeof field(value, "editable") !== "boolean") return false;
  if (typeof field(value, "needsRestart") !== "boolean") return false;
  return true;
}

/** True only for one well-formed setting. Never throws, even on a hostile object. */
export function isSetting(value: unknown): value is Setting {
  try {
    return checkSetting(value);
  } catch {
    return false;
  }
}

export const SETTING_RESTART_NOTE = "Takes effect after a restart.";
export const SETTING_SAVE_REFUSED_REASON = "The setting could not be saved.";
export const SETTING_SAVING_WORDS = "Saving the setting.";
export const SETTING_SAVED_ANNOUNCEMENT = "Setting saved.";
export const SETTING_DEFAULT_SAVING_WORDS = "Putting the setting back to its default.";

export interface SettingCheckOk {
  ok: true;
  value: string;
}

export interface SettingCheckFailed {
  ok: false;
  reason: string;
  error: string;
}

export type SettingCheck = SettingCheckOk | SettingCheckFailed;

function failedCheck(reason: string): SettingCheckFailed {
  return { ok: false, reason, error: reason };
}

const SETTING_UNIT_WORDS: Record<string, string> = {
  ms: "milliseconds",
  millisecond: "milliseconds",
  milliseconds: "milliseconds",
  s: "seconds",
  second: "seconds",
  seconds: "seconds",
  words: "words",
  tokens: "tokens",
  jobs: "jobs",
};

/** The plain unit word for a setting's unit, or the unit as sent. */
export function settingUnitWords(unit: string | null): string {
  if (unit === null) return "";
  const text = unit.trim();
  if (text === "") return "";
  const known = [text, text.toLowerCase()].find((word) => Object.hasOwn(SETTING_UNIT_WORDS, word));
  return known === undefined ? text : SETTING_UNIT_WORDS[known]!;
}

/** Digits with thousands commas for plain reading, leaving other text as it is. */
export function groupedDigits(raw: string): string {
  const text = raw.trim();
  if (!/^-?\d+$/.test(text)) return text;
  const negative = text.startsWith("-");
  const digits = (negative ? text.slice(1) : text).replace(/^0+(?=\d)/, "");
  return `${negative ? "-" : ""}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function rangeTimeWords(setting: Setting, value: number): string {
  const unit = settingUnitWords(setting.unit).toLowerCase();
  if (unit === "seconds") return timeWords(value * 1000);
  if (unit === "milliseconds") return timeWords(value);
  return "";
}

/** A number setting's range in plain words, naming the unit as the thing counted. */
export function settingRangePhrase(setting: Setting): string {
  const unit = settingUnitWords(setting.unit);
  const min = setting.min === null ? null : groupedDigits(String(setting.min));
  const max = setting.max === null ? null : groupedDigits(String(setting.max));
  if (min !== null && max !== null) {
    if (unit === "") return `A whole number from ${min} to ${max}`;
    const base = `From ${min} to ${max} ${unit}`;
    if (setting.min === null || setting.max === null) return base;
    const low = rangeTimeWords(setting, setting.min);
    const high = rangeTimeWords(setting, setting.max);
    return low !== "" && high !== "" ? `${base} (${low} to ${high})` : base;
  }
  if (min !== null) return unit === "" ? `At least ${min}` : `At least ${min} ${unit}`;
  if (max !== null) return unit === "" ? `At most ${max}` : `At most ${max} ${unit}`;
  return unit === "" ? "" : `A whole number, in ${unit}`;
}

function numberWords(setting: Setting): string {
  const phrase = settingRangePhrase(setting);
  if (phrase === "") return "Enter a whole number.";
  if (phrase.startsWith("A whole number")) {
    return `Enter ${phrase[0].toLowerCase()}${phrase.slice(1)}.`;
  }
  if (phrase.startsWith("From ")) {
    return `Enter a whole number from ${phrase.slice("From ".length)}.`;
  }
  if (phrase.startsWith("At least ")) {
    return `Enter a whole number of at least ${phrase.slice("At least ".length)}.`;
  }
  if (phrase.startsWith("At most ")) {
    return `Enter a whole number of at most ${phrase.slice("At most ".length)}.`;
  }
  return `Enter ${phrase[0].toLowerCase()}${phrase.slice(1)}.`;
}

function booleanCanonical(value: string | null): string | null {
  if (value === null) return null;
  const text = value.trim().toLowerCase();
  if (text === "true" || text === "1" || text === "on") return "true";
  if (text === "false" || text === "0" || text === "off") return "false";
  return value;
}

/** Checks one draft value in the app against its setting's type, limits and choices. */
export function checkSettingValue(setting: Setting, raw: unknown): SettingCheck {
  if (typeof raw !== "string") return failedCheck("Enter a value.");
  const text = raw.trim();
  if (setting.type === "number") {
    if (text === "" || text.length > 15 || !/^\d+$/.test(text)) {
      return failedCheck(numberWords(setting));
    }
    const value = Number(text);
    if (!Number.isSafeInteger(value)) return failedCheck(numberWords(setting));
    if (setting.min !== null && value < setting.min) return failedCheck(numberWords(setting));
    if (setting.max !== null && value > setting.max) return failedCheck(numberWords(setting));
    return { ok: true, value: String(value) };
  }
  if (setting.type === "boolean") {
    const normal = text.toLowerCase();
    if (normal === "true" || normal === "1" || normal === "on") {
      return { ok: true, value: "true" };
    }
    if (normal === "false" || normal === "0" || normal === "off") {
      return { ok: true, value: "false" };
    }
    return failedCheck("Choose on or off.");
  }
  if (setting.type === "choice") {
    const choices = setting.choices ?? [];
    if (!choices.includes(text)) {
      const list = choices.length > 0 ? `: ${choices.join(", ")}` : ".";
      return failedCheck(`Choose one of${list}`);
    }
    return { ok: true, value: text };
  }
  if (text === "") return failedCheck("Enter a value.");
  if (text.includes("\u0000")) return failedCheck("It holds a character that cannot be kept. Type it again.");
  if (text.length > 4000) return failedCheck("Keep it under 4000 characters.");
  return { ok: true, value: text };
}

export const checkSettingInput = checkSettingValue;
export const checkSettingDraft = checkSettingValue;

/** What the edit field starts with: the kept value, else the default, else empty. */
export function settingEditInitialValue(setting: Setting): string {
  let value: string | null = null;
  if (setting.secret && setting.isSet) return "";
  if (setting.isSet && setting.value !== null) value = setting.value;
  else if (setting.default !== null) value = setting.default;
  if (value === null) return "";
  if (setting.type === "boolean") return booleanCanonical(value) ?? value;
  return value;
}

/** True when the setting is kept at a value different from its default. */
export function settingDiffersFromDefault(setting: Setting): boolean {
  if (!setting.isSet) return false;
  if (setting.secret) return true;
  const current = setting.type === "boolean"
    ? booleanCanonical(setting.value)
    : setting.value;
  const fallback = setting.type === "boolean"
    ? booleanCanonical(setting.default)
    : setting.default;
  if (current === null) return fallback !== null && fallback !== "";
  if (fallback === null) return current !== "";
  if (setting.type === "number") return current.trim() !== fallback.trim();
  return current !== fallback;
}

export interface SettingEditResting {
  kind: "resting";
  setting: Setting;
}

export interface SettingEditEditing {
  kind: "editing";
  setting: Setting;
  value: string;
}

export interface SettingEditChecking {
  kind: "checking";
  setting: Setting;
  value: string;
  reason: string;
}

export interface SettingEditSaving {
  kind: "saving";
  setting: Setting;
  value: string;
  mode?: "save" | "default";
}

export interface SettingEditSaved {
  kind: "saved";
  setting: Setting;
  value: string;
}

export interface SettingEditRefused {
  kind: "refused";
  setting: Setting;
  value: string;
  reason: string;
}

export type SettingEditState =
  | SettingEditResting
  | SettingEditEditing
  | SettingEditChecking
  | SettingEditSaving
  | SettingEditSaved
  | SettingEditRefused;

export function restingSettingEdit(setting: Setting): SettingEditState {
  return { kind: "resting", setting };
}

export const settingEdit = restingSettingEdit;
export const initialSettingEdit = restingSettingEdit;
export const restingEdit = restingSettingEdit;

export function startSettingEdit(setting: Setting): SettingEditState {
  return {
    kind: "editing",
    setting,
    value: settingEditInitialValue(setting),
  };
}

export const beginSettingEdit = startSettingEdit;
export const editSetting = startSettingEdit;
export const startEdit = startSettingEdit;

/** The draft after typing: editing when ready to send, checking when refused with its reason. */
export function changeSettingEdit(state: SettingEditState, raw: string): SettingEditState {
  const text = typeof raw === "string" ? raw : "";
  const checked = checkSettingValue(state.setting, text);
  if (checked.ok) {
    return { kind: "editing", setting: state.setting, value: text };
  }
  return {
    kind: "checking",
    setting: state.setting,
    value: text,
    reason: checked.reason,
  };
}

export const typeSettingEdit = changeSettingEdit;
export const updateSettingEdit = changeSettingEdit;
export const editSettingValue = changeSettingEdit;

/** True only when the draft is ready to send and the setting is editable. What was refused can be sent again: the line may be back. */
/** One that lives in the settings file is changed there, whatever else is said of it. */
const changesHere = (setting: Setting): boolean => setting.editable && setting.livesIn === "app";

export function canSaveSettingEdit(state: SettingEditState): boolean {
  return (state.kind === "editing" || state.kind === "refused") && changesHere(state.setting) &&
    checkSettingValue(state.setting, state.value).ok;
}

/** The saving state with the checked value, or null when nothing may be sent. */
export function settingSaveStart(state: SettingEditState): SettingEditState | null {
  if (!canSaveSettingEdit(state) || (state.kind !== "editing" && state.kind !== "refused")) return null;
  const checked = checkSettingValue(state.setting, state.value);
  if (!checked.ok) return null;
  return {
    kind: "saving",
    setting: state.setting,
    value: checked.value,
    mode: "save",
  };
}

export const beginSettingSave = settingSaveStart;
export const startSettingSave = settingSaveStart;
export const savingSettingEdit = settingSaveStart;

/** The saving state for putting the setting back to its default, or null when it is already there. */
export function settingResetStart(state: SettingEditState): SettingEditState | null {
  if (state.kind === "saving") return null;
  if (!changesHere(state.setting)) return null;
  if (!settingDiffersFromDefault(state.setting)) return null;
  return {
    kind: "saving",
    setting: state.setting,
    value: state.setting.default ?? "",
    mode: "default",
  };
}

export const beginSettingReset = settingResetStart;
export const startSettingReset = settingResetStart;

/** Moves to saved with the setting the server answered. */
export function savedSettingEdit(state: SettingEditState, changed: Setting): SettingEditState {
  const setting = typeof changed === "object" && changed !== null && isSetting(changed)
    ? changed
    : state.setting;
  return {
    kind: "saved",
    setting,
    value: settingEditInitialValue(setting),
  };
}

export const finishSettingSave = savedSettingEdit;
export const settingSaved = savedSettingEdit;

/** Moves to refused, keeping the old setting and the server's plain words. */
export function refusedSettingEdit(state: SettingEditState, reason: string): SettingEditState {
  const words = typeof reason === "string" && reason.trim() !== ""
    ? reason.trim()
    : SETTING_SAVE_REFUSED_REASON;
  const value = "value" in state && typeof state.value === "string"
    ? state.value
    : settingEditInitialValue(state.setting);
  return {
    kind: "refused",
    setting: state.setting,
    value,
    reason: words,
  };
}

export const failSettingSave = refusedSettingEdit;
export const settingRefused = refusedSettingEdit;
export const saveRefused = refusedSettingEdit;

const EDIT_KINDS = new Set(["resting", "editing", "checking", "saving", "saved", "refused"]);

export function isEditState(value: unknown): value is SettingEditState {
  return isRecord(value) && typeof value.kind === "string" && EDIT_KINDS.has(value.kind) && checkSetting(value.setting);
}

export function cancelSettingEdit(state: SettingEditState | Setting): SettingEditState {
  const setting = isEditState(state) ? state.setting : state;
  return restingSettingEdit(setting);
}

export const cancelEdit = cancelSettingEdit;

/** The reason shown under a draft or a refusal, else null. */
export function settingEditReason(state: SettingEditState): string | null {
  if (state.kind === "checking" || state.kind === "refused") return state.reason;
  return null;
}

/** What the live region says when one setting's edit state changes. */
export function settingEditAnnouncement(state: SettingEditState): string {
  switch (state.kind) {
    case "saving":
      return state.mode === "default"
        ? SETTING_DEFAULT_SAVING_WORDS
        : SETTING_SAVING_WORDS;
    case "saved":
      return state.setting.needsRestart
        ? `${SETTING_SAVED_ANNOUNCEMENT} ${SETTING_RESTART_NOTE}`
        : SETTING_SAVED_ANNOUNCEMENT;
    case "resting":
    case "editing":
    case "checking":
    case "refused":
      return "";
  }
}

export const settingEditWords = settingEditAnnouncement;

export type SettingEditAction =
  | { type: "edit" }
  | { type: "change"; value: string }
  | { type: "cancel" }
  | { type: "save" }
  | { type: "reset" }
  | { type: "saved"; setting: Setting }
  | { type: "refused"; reason: string };

export type SettingEdit = SettingEditState;
export const settingEditState = restingSettingEdit;
export const settingEditStart = startSettingEdit;
export const settingEditChange = changeSettingEdit;
export const settingEditSave = settingSaveStart;
export const settingEditReset = settingResetStart;
export const settingEditSaved = savedSettingEdit;
export const settingEditRefused = refusedSettingEdit;
export const settingEditCancel = cancelSettingEdit;
export const settingEditResting = restingSettingEdit;

/** A small reducer for the pure editing model, for callers that prefer actions. */
export function settingEditReducer(
  state: SettingEditState,
  action: SettingEditAction,
): SettingEditState {
  switch (action.type) {
    case "edit":
      return startSettingEdit(state.setting);
    case "change":
      return changeSettingEdit(state, action.value);
    case "cancel":
      return cancelSettingEdit(state);
    case "save": {
      const next = settingSaveStart(state);
      return next ?? state;
    }
    case "reset": {
      const next = settingResetStart(state);
      return next ?? state;
    }
    case "saved":
      return savedSettingEdit(state, action.setting);
    case "refused":
      return refusedSettingEdit(state, action.reason);
  }
}
