// The settings model: each setting's title, lines, checking and edit state, and the Settings page's choices.
import { timeWords } from "./dates.ts";
import type { Setting, SettingView, SystemSettingGroup } from "./system-model.ts";
import {
  checkSettingValue,
  settingDiffersFromDefault,
} from "./setting-edit-model.ts";
export {
  SYSTEM_GROUPS,
  isRecord,
  has,
  field,
  nullableText,
  nullableBoolean,
  nullableCount,
  stringList,
  checkSetting,
  isSetting,
  SETTING_RESTART_NOTE,
  SETTING_SAVE_REFUSED_REASON,
  SETTING_SAVING_WORDS,
  SETTING_SAVED_ANNOUNCEMENT,
  SETTING_DEFAULT_SAVING_WORDS,
  checkSettingValue,
  checkSettingInput,
  checkSettingDraft,
  settingEditInitialValue,
  settingDiffersFromDefault,
  restingSettingEdit,
  settingEdit,
  initialSettingEdit,
  restingEdit,
  startSettingEdit,
  beginSettingEdit,
  editSetting,
  startEdit,
  changeSettingEdit,
  typeSettingEdit,
  updateSettingEdit,
  editSettingValue,
  canSaveSettingEdit,
  settingSaveStart,
  beginSettingSave,
  startSettingSave,
  savingSettingEdit,
  settingResetStart,
  beginSettingReset,
  startSettingReset,
  savedSettingEdit,
  finishSettingSave,
  settingSaved,
  refusedSettingEdit,
  failSettingSave,
  settingRefused,
  saveRefused,
  isEditState,
  cancelSettingEdit,
  cancelEdit,
  settingEditReason,
  settingEditAnnouncement,
  settingEditWords,
  settingEditState,
  settingEditStart,
  settingEditChange,
  settingEditSave,
  settingEditReset,
  settingEditSaved,
  settingEditRefused,
  settingEditCancel,
  settingEditResting,
  settingEditReducer,
} from "./setting-edit-model.ts";
export type {
  SettingCheckOk,
  SettingCheckFailed,
  SettingCheck,
  SettingEditResting,
  SettingEditEditing,
  SettingEditChecking,
  SettingEditSaving,
  SettingEditSaved,
  SettingEditRefused,
  SettingEditState,
  SettingEditAction,
  SettingEdit,
} from "./setting-edit-model.ts";
export {
  SETTING_FILE_WHERE_NOTE,
  SETTING_FILE_RESTART_SENTENCE,
  SETTING_FILE_SECRET_NOTE,
  settingFileValue,
  settingFileQuoted,
  settingFileLine,
  settingFileSentence,
  settingFileHelp,
} from "./setting-file-words.ts";
export type { SettingFileHelp } from "./setting-file-words.ts";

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
export const SETTING_BUSY_WHY = "Wait for the change to finish.";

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

