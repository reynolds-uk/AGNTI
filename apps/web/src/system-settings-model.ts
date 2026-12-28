// The Settings page's pure model: which settings each choice shows, the counts and each row's lines.
import {
  SETTING_FILE_NOTE,
  filterSystemGroups,
  settingDefaultWords,
  settingDiffersFromDefault,
  settingTitle,
} from "./system-model.ts";
import type { Setting, SystemSettingGroup } from "./system-model.ts";

export type SettingChoice = "change" | "all";

export const SETTING_CHOICE_CHANGE: SettingChoice = "change";
export const SETTING_CHOICE_ALL: SettingChoice = "all";
export const SETTING_CHANGE_LABEL = "Change here";
export const SETTING_ALL_LABEL = "All";
export const SETTING_CHOICE_LABEL = "Which settings to show";
export const SETTING_DEFAULT_NOTE = "The default.";
export const SETTING_CHANGED_NOTE = "Changed from the default";
export const SETTING_FILE_RESTART_NOTE = `${SETTING_FILE_NOTE} Restart to apply.`;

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
export function settingCanChangeHere(setting: Setting): boolean {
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

/** The groups to draw for the chosen scope with the search applied inside it. */
export function settingGroupsToShow(
  groups: readonly SystemSettingGroup[],
  choice: SettingChoice,
  query: string,
): SystemSettingGroup[] {
  return filterSystemGroups(settingGroupsForChoice(groups, choice), query);
}
