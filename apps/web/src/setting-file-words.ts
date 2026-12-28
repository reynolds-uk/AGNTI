// The words for a setting kept in the configuration file.
import type { Setting } from "./system-model.ts";

export const SETTING_FILE_WHERE_NOTE = "Set it in the service's environment file.";
export const SETTING_FILE_RESTART_SENTENCE = "Restart AGNTI after changing it.";
export const SETTING_FILE_SECRET_NOTE = "Type the value yourself. AGNTI never shows a secret.";

export function settingFileValue(setting: Setting): string | null {
  if (setting.secret) return null;
  if (setting.isSet && setting.value !== null) return setting.value;
  if (setting.default !== null) return setting.default;
  return null;
}

export function settingFileQuoted(value: string): string {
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
