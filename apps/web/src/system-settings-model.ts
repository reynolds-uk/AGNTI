// The settings model: each setting's title, lines, checking and edit state, and the Settings page's choices.
import { timeWords } from "./dates.ts";
import type { Setting, SettingGroup, SettingView, SystemSettingGroup } from "./system-model.ts";

export const SYSTEM_GROUPS: readonly { group: SettingGroup; title: string }[] = [
  { group: "record", title: "Record" },
  { group: "chat", title: "Chat" },
  { group: "jobs", title: "Jobs" },
  { group: "workshop", title: "Workshop" },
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
  if (typeof field(value, "name") !== "string") return false;
  if (has(value, "label") && !nullableText(field(value, "label"))) return false;
  const group = field(value, "group");
  if (typeof group !== "string" || !GROUP_KEYS.has(group)) return false;
  if (typeof field(value, "what") !== "string") return false;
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

function settingUnitWords(unit: string | null): string {
  if (unit === null) return "";
  const text = unit.trim();
  if (text === "") return "";
  return SETTING_UNIT_WORDS[text] ?? SETTING_UNIT_WORDS[text.toLowerCase()] ?? text;
}

function groupedDigits(raw: string): string {
  const text = raw.trim();
  if (!/^-?\d+$/.test(text)) return text;
  const negative = text.startsWith("-");
  const digits = (negative ? text.slice(1) : text).replace(/^0+(?=\d)/, "");
  return `${negative ? "-" : ""}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function settingOnWords(raw: string | null): string {
  const text = (raw ?? "").trim().toLowerCase();
  return text === "true" || text === "1" || text === "on" ? "On" : "Off";
}

function settingWordsFor(setting: Setting, raw: string | null): string {
  const text = raw ?? "";
  if (setting.type === "boolean") return settingOnWords(text);
  if (setting.type === "number") {
    if (text.trim() === "") return "Empty";
    const number = groupedDigits(text);
    const unit = settingUnitWords(setting.unit);
    return unit === "" ? number : `${number} ${unit}`;
  }
  if (text === "") return "Empty";
  return text;
}

/** The plain time a milliseconds or seconds value means, or "" when it is not one or is under a second. */
function settingPlainTime(setting: Setting, raw: string | null): string {
  if (setting.type !== "number") return "";
  const unit = settingUnitWords(setting.unit).toLowerCase();
  if (unit !== "milliseconds" && unit !== "seconds") return "";
  const text = (raw ?? "").trim();
  if (!/^\d+$/.test(text)) return "";
  const value = Number(text);
  if (!Number.isSafeInteger(value)) return "";
  const ms = unit === "seconds" ? value * 1000 : value;
  return timeWords(ms);
}

function settingWordsWithTime(
  setting: Setting,
  raw: string | null,
  separator: " (" | ", ",
  closer: ")" | "",
): string {
  const base = settingWordsFor(setting, raw);
  const plain = settingPlainTime(setting, raw);
  return plain === "" ? base : `${base}${separator}${plain}${closer}`;
}

/** The value the setting is using now: the kept value when set, else its default. */
export function settingValueInForce(setting: Setting): string | null {
  return setting.isSet ? setting.value : setting.default;
}

/** The default value in plain words, with its unit and, for a time, the time in plain words after it. */
export function settingDefaultWords(setting: Setting): string {
  return settingWordsWithTime(setting, setting.default, ", ", "");
}

export function settingValueWords(setting: Setting): string {
  if (setting.secret) return setting.isSet ? "kept secret: set" : "kept secret: not set";
  return settingWordsFor(setting, settingValueInForce(setting));
}

/** The value in plain words, with a time of one second or more also written in minutes, hours and seconds. */
export function settingValueWordsWithTime(setting: Setting): string {
  if (setting.secret) return setting.isSet ? "kept secret: set" : "kept secret: not set";
  return settingWordsWithTime(setting, settingValueInForce(setting), " (", ")");
}

/** What a typed number means in plain time, or "" when it is not a time of one second or more. */
export function settingDraftTimeWords(setting: Setting, raw: unknown): string {
  if (setting.type !== "number") return "";
  const text = typeof raw === "string" ? raw : "";
  if (settingPlainTime(setting, text) === "") return "";
  return settingWordsWithTime(setting, text, " (", ")");
}

/** The plain title a setting shows: its label when the server sends one, else its variable name. */
export function settingTitle(setting: Pick<Setting, "name" | "label">): string {
  const label = typeof setting.label === "string" ? setting.label.trim() : "";
  return label === "" ? setting.name : label;
}

/** Settings whose name or description holds every word of the search text. */
export function filterSystemGroups(
  groups: SystemSettingGroup[],
  query: string,
): SystemSettingGroup[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter((term) => term !== "");
  if (terms.length === 0) return groups;
  const out: SystemSettingGroup[] = [];
  for (const group of groups) {
    const settings = group.settings.filter((setting) => {
      const words = `${setting.name} ${settingTitle(setting.setting)} ${setting.what}`.toLowerCase();
      return terms.every((term) => words.includes(term));
    });
    if (settings.length > 0) out.push({ ...group, settings });
  }
  return out;
}

export const SETTING_EDIT_LABEL = "Edit";
export const SETTING_SAVE_LABEL = "Save";
export const SETTING_CANCEL_LABEL = "Cancel";
export const SETTING_DEFAULT_LABEL = "Back to default";
export const SETTING_SAVING_LABEL = "Saving";
export const SETTING_SAVED_WORDS = "Saved.";
export const SETTING_FILE_NOTE = "Set in the configuration file.";
export const SETTING_RESTART_NOTE = "Takes effect after a restart.";
export const SETTING_SAVE_REFUSED_REASON = "The setting could not be saved.";
export const SETTING_BUSY_WHY = "Wait for the change to finish.";
export const SETTING_SAVING_WORDS = "Saving the setting.";
export const SETTING_SAVED_ANNOUNCEMENT = "Setting saved.";
export const SETTING_DEFAULT_SAVING_WORDS = "Putting the setting back to its default.";

export type SettingChoice = "change" | "all";

export const SETTING_CHOICE_CHANGE: SettingChoice = "change";
export const SETTING_CHOICE_ALL: SettingChoice = "all";
export const SETTING_CHANGE_LABEL = "Change here";
export const SETTING_ALL_LABEL = "All";
export const SETTING_CHOICE_LABEL = "Which settings to show";
export const SETTING_DEFAULT_NOTE = "The default.";
export const SETTING_CHANGED_NOTE = "Changed from the default";
export const SETTING_FILE_RESTART_NOTE = `${SETTING_FILE_NOTE} Restart to apply.`;
export const SETTING_HOW_LABEL = "How to change it";
export const SETTING_FILE_WHERE_NOTE = "Set it in the service's environment file.";
export const SETTING_FILE_RESTART_SENTENCE = "Restart AGNTI after changing it.";
export const SETTING_FILE_SECRET_NOTE = "Type the value yourself. AGNTI never shows a secret.";

export interface SettingChoiceCounts {
  change: number;
  all: number;
}

export interface SettingChoiceOption {
  value: SettingChoice;
  label: string;
}

export interface SettingRowHeading {
  title: string;
  variableName: string | null;
}

export interface SettingRowLines {
  note: string | null;
  changedFromDefault: boolean;
}

/** True when the setting can be changed in the app. */
export function settingCanChangeHere(setting: Pick<Setting, "livesIn" | "editable">): boolean {
  return setting.livesIn === "app" && setting.editable;
}

/** The title and, when a label is given, the variable name shown under it. */
export function settingRowHeading(setting: Setting): SettingRowHeading {
  const title = settingTitle(setting);
  return {
    title,
    variableName: title === setting.name ? null : setting.name,
  };
}

/** The one quiet line under a setting's value, and whether it says it differs from its default. */
export function settingRowLines(setting: Setting): SettingRowLines {
  if (setting.livesIn === "file") {
    return {
      note: setting.needsRestart ? SETTING_FILE_RESTART_NOTE : SETTING_FILE_NOTE,
      changedFromDefault: false,
    };
  }
  const changed = settingDiffersFromDefault(setting);
  return {
    note: changed
      ? `${SETTING_CHANGED_NOTE} (${settingDefaultWords(setting)}).`
      : SETTING_DEFAULT_NOTE,
    changedFromDefault: changed,
  };
}

function settingFileValue(setting: Setting): string | null {
  if (setting.secret) return null;
  if (setting.isSet && setting.value !== null) return setting.value;
  if (setting.default !== null) return setting.default;
  return null;
}

function settingFileQuoted(value: string): string {
  if (value === "") return "";
  if (!/[ \t#]/.test(value)) return value;
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

/** The exact NAME=value line to put in the configuration file. A secret's value is never included. */
export function settingFileLine(setting: Setting): string {
  const value = settingFileValue(setting);
  return `${setting.name}=${value === null ? "" : settingFileQuoted(value)}`;
}

/** Where the line belongs, whether to restart, and, for a secret, that the person types the value. */
export function settingFileSentence(setting: Setting): string {
  const parts = [SETTING_FILE_WHERE_NOTE];
  if (setting.needsRestart) parts.push(SETTING_FILE_RESTART_SENTENCE);
  if (setting.secret) parts.push(SETTING_FILE_SECRET_NOTE);
  return parts.join(" ");
}

export interface SettingFileHelp {
  line: string;
  sentence: string;
}

/** The configuration-file line and its sentence, for the quiet How to change it control. */
export function settingFileHelp(setting: Setting): SettingFileHelp {
  return {
    line: settingFileLine(setting),
    sentence: settingFileSentence(setting),
  };
}

/** The number of settings in each choice. */
export function settingChoiceCounts(groups: readonly SystemSettingGroup[]): SettingChoiceCounts {
  let all = 0;
  let change = 0;
  for (const group of groups) {
    for (const view of group.settings) {
      all += 1;
      if (settingCanChangeHere(view.setting)) change += 1;
    }
  }
  return { change, all };
}

/** The groups and settings shown under one choice; a group with nothing to show is left out. */
export function settingGroupsForChoice(
  groups: readonly SystemSettingGroup[],
  choice: SettingChoice,
): SystemSettingGroup[] {
  if (choice === "all") return [...groups];
  const out: SystemSettingGroup[] = [];
  for (const group of groups) {
    const settings = group.settings.filter((view) => settingCanChangeHere(view.setting));
    if (settings.length > 0) out.push({ ...group, settings });
  }
  return out;
}

/** The two-part control's options with their counts. */
export function settingChoiceOptions(
  groups: readonly SystemSettingGroup[],
): SettingChoiceOption[] {
  const counts = settingChoiceCounts(groups);
  return [
    { value: "change", label: `${SETTING_CHANGE_LABEL} (${counts.change})` },
    { value: "all", label: `${SETTING_ALL_LABEL} (${counts.all})` },
  ];
}

/** The choice the page starts on: Change here when anything can be changed in the app. */
export function initialSettingChoice(groups: readonly SystemSettingGroup[]): SettingChoice {
  return settingChoiceCounts(groups).change > 0 ? "change" : "all";
}

/** A setting by its variable name across the groups, or null when no setting has that name. */
export function findSettingView(
  groups: readonly SystemSettingGroup[],
  name: string | null | undefined,
): SettingView | null {
  if (typeof name !== "string" || name === "") return null;
  for (const group of groups) {
    for (const view of group.settings) {
      if (view.name === name) return view;
    }
  }
  return null;
}

/** The view that holds a named setting: Change here when it can be changed in the app, else All. */
export function settingChoiceForName(
  groups: readonly SystemSettingGroup[],
  name: string | null | undefined,
): SettingChoice | null {
  const found = findSettingView(groups, name);
  if (found === null) return null;
  return settingCanChangeHere(found.setting) ? SETTING_CHOICE_CHANGE : SETTING_CHOICE_ALL;
}

export const settingChoiceFor = settingChoiceForName;

/** How long a named setting's row is marked after the page opens on it. */
export const SETTING_HIGHLIGHT_MS = 3000;

/** The groups to draw for the chosen scope with the search applied inside it. */
export function settingGroupsToShow(
  groups: readonly SystemSettingGroup[],
  choice: SettingChoice,
  query: string,
): SystemSettingGroup[] {
  return filterSystemGroups(settingGroupsForChoice(groups, choice), query);
}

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

function numberWords(setting: Setting): string {
  if (setting.min !== null && setting.max !== null) {
    return `Enter a whole number from ${setting.min} to ${setting.max}.`;
  }
  if (setting.min !== null) return `Enter a whole number of ${setting.min} or more.`;
  if (setting.max !== null) return `Enter a whole number of ${setting.max} or less.`;
  return "Enter a whole number.";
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
  if (text.length > 4000) return failedCheck("Keep it under 4000 characters.");
  return { ok: true, value: text };
}

export const checkSettingInput = checkSettingValue;
export const checkSettingDraft = checkSettingValue;

/** The plain reason a draft value is refused, or null when it is ready to send. */
export function settingCheckReason(setting: Setting, raw: unknown): string | null {
  const checked = checkSettingValue(setting, raw);
  return checked.ok ? null : checked.reason;
}

/** A short line for a number field saying its unit and range. */
export function settingRangeWords(setting: Setting): string | null {
  if (setting.type !== "number") return null;
  const unit = settingUnitWords(setting.unit);
  const inUnit = unit === "" ? "" : `, in ${unit}`;
  if (setting.min !== null && setting.max !== null) {
    return `A number from ${groupedDigits(String(setting.min))} to ${groupedDigits(String(setting.max))}${inUnit}`;
  }
  if (setting.min !== null) {
    return `A number of ${groupedDigits(String(setting.min))} or more${inUnit}`;
  }
  if (setting.max !== null) {
    return `A number up to ${groupedDigits(String(setting.max))}${inUnit}`;
  }
  return unit === "" ? null : `A number, in ${unit}`;
}

/** What the edit field starts with: the kept value, else the default, else empty. */
export function settingEditInitialValue(setting: Setting): string {
  let value: string | null = null;
  if (setting.isSet && setting.value !== null) value = setting.value;
  else if (setting.secret && setting.isSet) return "";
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

/** True only when the draft is ready to send and the setting is editable. */
export function canSaveSettingEdit(state: SettingEditState): boolean {
  return state.kind === "editing" && state.setting.editable &&
    checkSettingValue(state.setting, state.value).ok;
}

/** The saving state with the checked value, or null when nothing may be sent. */
export function settingSaveStart(state: SettingEditState): SettingEditState | null {
  if (!canSaveSettingEdit(state) || state.kind !== "editing") return null;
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
  if (!state.setting.editable) return null;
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

function isEditState(value: unknown): value is SettingEditState {
  return isRecord(value) && typeof value.kind === "string" && isRecord(value.setting);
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
