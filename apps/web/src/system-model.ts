// The System screen's model: the server's status and settings in plain words.
import { clock, recentDay } from "./dates.ts";

export type SettingGroup =
  | "record"
  | "chat"
  | "jobs"
  | "workshop"
  | "notices"
  | "sign-in"
  | "limits"
  | "other";

export type SettingType =
  | "text"
  | "number"
  | "boolean"
  | "choice"
  | "list"
  | "address"
  | "path";

export type SettingLivesIn = "file" | "app";
export type StatusTone = "good" | "attention" | "off" | "unknown";

export interface SystemStatus {
  version: string | null;
  schema: number;
  record: "ok" | "problem";
  recordReason: string | null;
  chatModel: { name: string | null; reachable: boolean | null };
  workshop: { configured: boolean; reachable: boolean | null; running: number | null };
  notices: { configured: boolean; devices: number };
  lastBackup: string | null;
  factory: { configured: boolean };
  startedAt: string;
}

export interface Setting {
  name: string;
  group: SettingGroup;
  what: string;
  type: SettingType;
  choices: string[] | null;
  min: number | null;
  max: number | null;
  unit: string | null;
  default: string | null;
  value: string | null;
  isSet: boolean;
  secret: boolean;
  livesIn: SettingLivesIn;
  editable: boolean;
  needsRestart: boolean;
}

export type SystemSetting = Setting;
export type Status = SystemStatus;

export interface SystemReply {
  status: SystemStatus;
  settings: Setting[];
}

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

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function has(value: AnyRecord, key: string): boolean {
  return Object.hasOwn(value, key);
}

function field(value: AnyRecord, key: string): unknown {
  return has(value, key) ? value[key] : undefined;
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function nullableBoolean(value: unknown): value is boolean | null {
  return value === null || typeof value === "boolean";
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function nullableCount(value: unknown): value is number | null {
  return value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function stringList(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i += 1) {
    if (typeof value[i] !== "string") return false;
  }
  return true;
}

function checkStatus(value: unknown): value is SystemStatus {
  if (!isRecord(value)) return false;
  const chatModel = field(value, "chatModel");
  const workshop = field(value, "workshop");
  const notices = field(value, "notices");
  const factory = field(value, "factory");
  if (!isRecord(chatModel) || !isRecord(workshop) || !isRecord(notices) || !isRecord(factory)) {
    return false;
  }
  if (!nullableText(field(value, "version"))) return false;
  const schema = field(value, "schema");
  if (typeof schema !== "number" || !Number.isSafeInteger(schema) || schema < 0) return false;
  const record = field(value, "record");
  if (record !== "ok" && record !== "problem") return false;
  if (!nullableText(field(value, "recordReason"))) return false;
  if (!nullableText(field(chatModel, "name"))) return false;
  if (!nullableBoolean(field(chatModel, "reachable"))) return false;
  if (typeof field(workshop, "configured") !== "boolean") return false;
  if (!nullableBoolean(field(workshop, "reachable"))) return false;
  if (!nullableCount(field(workshop, "running"))) return false;
  if (typeof field(notices, "configured") !== "boolean") return false;
  const devices = field(notices, "devices");
  if (typeof devices !== "number" || !Number.isSafeInteger(devices) || devices < 0) return false;
  if (!nullableText(field(value, "lastBackup"))) return false;
  if (typeof field(factory, "configured") !== "boolean") return false;
  if (typeof field(value, "startedAt") !== "string") return false;
  return true;
}

function checkSetting(value: unknown): value is Setting {
  if (!isRecord(value)) return false;
  if (typeof field(value, "name") !== "string") return false;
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

function checkReply(value: unknown): value is SystemReply {
  if (!isRecord(value)) return false;
  if (!has(value, "status") || !checkStatus(value.status)) return false;
  if (!has(value, "settings")) return false;
  const settings = value.settings;
  if (!Array.isArray(settings)) return false;
  for (let i = 0; i < settings.length; i += 1) {
    if (!checkSetting(settings[i])) return false;
  }
  return true;
}

/** True only for a well-formed system reply. Never throws, even on a hostile object. */
export function isSystemReply(value: unknown): value is SystemReply {
  try {
    return checkReply(value);
  } catch {
    return false;
  }
}

export const SYSTEM_LOADING_LABEL = "Loading the system";
export const SYSTEM_ERROR_TITLE = "The system could not be loaded";
export const SYSTEM_ERROR_REASON = "The system status could not be loaded.";
export const SYSTEM_OFFLINE_TITLE = "You're offline";
export const SYSTEM_OFFLINE_BODY = "The system can't be loaded until you're back online.";
export const SYSTEM_OFFLINE_WHY = "You're offline";
export const SYSTEM_REFRESH_LABEL = "Refresh";
export const SYSTEM_EMPTY_SEARCH = "No settings match that search.";

export interface SystemStatusRow {
  key: string;
  label: string;
  value: string;
  tone: StatusTone;
  detail?: string;
}

export interface SettingView {
  name: string;
  group: SettingGroup;
  what: string;
  type: SettingType;
  value: string;
  isSet: boolean;
  secret: boolean;
  livesIn: SettingLivesIn;
  livesInWords: string;
  editable: boolean;
  needsRestart: boolean;
}

export interface SystemSettingGroup {
  group: SettingGroup;
  title: string;
  settings: SettingView[];
}

export interface SystemView {
  rows: SystemStatusRow[];
  groups: SystemSettingGroup[];
}

function dateWords(value: string | null, now: Date): string | null {
  if (value === null || value.trim() === "") return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  const day = recentDay(date, now);
  const time = clock(date);
  if (day === "" || time === "") return null;
  return `${day} at ${time}`;
}

function statusRows(status: SystemStatus, now: Date): SystemStatusRow[] {
  const recordRow: SystemStatusRow = status.record === "ok"
    ? { key: "record", label: "Record", value: "sound", tone: "good" }
    : {
      key: "record",
      label: "Record",
      value: "has a problem",
      tone: "attention",
      ...(status.recordReason !== null && status.recordReason.trim() !== ""
        ? { detail: status.recordReason }
        : {}),
    };

  const chatName = status.chatModel.name === null ? null : status.chatModel.name.trim();
  let chatRow: SystemStatusRow;
  if (chatName === null || chatName === "") {
    chatRow = { key: "chat-model", label: "Chat model", value: "not set", tone: "off" };
  } else if (status.chatModel.reachable === true) {
    chatRow = { key: "chat-model", label: "Chat model", value: `${chatName} answering`, tone: "good" };
  } else if (status.chatModel.reachable === false) {
    chatRow = {
      key: "chat-model",
      label: "Chat model",
      value: "not reachable",
      tone: "attention",
      detail: chatName,
    };
  } else {
    chatRow = {
      key: "chat-model",
      label: "Chat model",
      value: `${chatName}, not checked`,
      tone: "unknown",
    };
  }

  let workshopRow: SystemStatusRow;
  if (!status.workshop.configured) {
    workshopRow = { key: "workshop", label: "Workshop", value: "not set up", tone: "off" };
  } else if (status.workshop.reachable === false) {
    workshopRow = { key: "workshop", label: "Workshop", value: "not reachable", tone: "attention" };
  } else if (status.workshop.reachable === true) {
    const running = status.workshop.running;
    const value = running === null
      ? "on"
      : running === 0
        ? "on, nothing running"
        : `on, ${running} running`;
    workshopRow = { key: "workshop", label: "Workshop", value, tone: "good" };
  } else {
    workshopRow = { key: "workshop", label: "Workshop", value: "not checked", tone: "unknown" };
  }

  const noticesRow: SystemStatusRow = status.notices.configured
    ? {
      key: "notices",
      label: "Phone notices",
      value: `${status.notices.devices} ${status.notices.devices === 1 ? "device" : "devices"}`,
      tone: "good",
    }
    : { key: "notices", label: "Phone notices", value: "off", tone: "off" };

  const backupWords = dateWords(status.lastBackup, now);
  const backupRow: SystemStatusRow = backupWords !== null
    ? { key: "last-backup", label: "Last backup", value: backupWords, tone: "good" }
    : {
      key: "last-backup",
      label: "Last backup",
      value: status.lastBackup === null ? "none yet" : "not known",
      tone: "unknown",
    };

  const versionRow: SystemStatusRow = status.version !== null && status.version.trim() !== ""
    ? { key: "version", label: "Version", value: status.version, tone: "good" }
    : { key: "version", label: "Version", value: "not set", tone: "unknown" };

  const startedWords = dateWords(status.startedAt, now);
  const startedRow: SystemStatusRow = startedWords !== null
    ? { key: "started", label: "Started", value: startedWords, tone: "good" }
    : { key: "started", label: "Started", value: "not known", tone: "unknown" };

  const factoryRow: SystemStatusRow = status.factory.configured
    ? { key: "factory", label: "Factory", value: "on", tone: "good" }
    : { key: "factory", label: "Factory", value: "not set up", tone: "off" };

  return [recordRow, chatRow, workshopRow, noticesRow, backupRow, versionRow, startedRow, factoryRow];
}

function settingValueWords(setting: Setting): string {
  if (setting.secret) return setting.isSet ? "kept secret: set" : "kept secret: not set";
  if (setting.isSet) {
    if (setting.value === null) return "not set";
    return setting.value === "" ? "empty" : setting.value;
  }
  if (setting.default !== null && setting.default !== "") {
    return `not set (default: ${setting.default})`;
  }
  return "not set";
}

function settingView(setting: Setting): SettingView {
  return {
    name: setting.name,
    group: setting.group,
    what: setting.what,
    type: setting.type,
    value: settingValueWords(setting),
    isSet: setting.isSet,
    secret: setting.secret,
    livesIn: setting.livesIn,
    livesInWords: setting.livesIn === "app" ? "changed here" : "in the configuration file",
    editable: setting.editable,
    needsRestart: setting.needsRestart,
  };
}

/** The status rows and grouped settings the System screen shows for a good reply. */
export function systemView(reply: SystemReply, now: Date): SystemView {
  const groups: SystemSettingGroup[] = [];
  for (const entry of SYSTEM_GROUPS) {
    const settings = reply.settings
      .filter((setting) => setting.group === entry.group)
      .map(settingView);
    if (settings.length > 0) {
      groups.push({ group: entry.group, title: entry.title, settings });
    }
  }
  return { rows: statusRows(reply.status, now), groups };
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
      const words = `${setting.name} ${setting.what}`.toLowerCase();
      return terms.every((term) => words.includes(term));
    });
    if (settings.length > 0) out.push({ ...group, settings });
  }
  return out;
}

export interface SystemSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  reply: SystemReply | null;
  now: Date;
}

export type SystemSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "ready"; view: SystemView };

/** Which designed state the System screen is in for any input. Offline wins over all else. */
export function systemSurface(input: SystemSurfaceInput): SystemSurfaceState {
  if (input.online !== true) {
    return {
      kind: "offline",
      title: SYSTEM_OFFLINE_TITLE,
      body: SYSTEM_OFFLINE_BODY,
      why: SYSTEM_OFFLINE_WHY,
    };
  }
  if (input.error !== null && input.error !== undefined) {
    const reason = input.error.trim() !== "" ? input.error : SYSTEM_ERROR_REASON;
    return { kind: "error", title: SYSTEM_ERROR_TITLE, reason };
  }
  if (input.loading || input.reply === null) {
    return { kind: "loading", label: SYSTEM_LOADING_LABEL };
  }
  if (!isSystemReply(input.reply)) {
    return { kind: "error", title: SYSTEM_ERROR_TITLE, reason: SYSTEM_ERROR_REASON };
  }
  return { kind: "ready", view: systemView(input.reply, input.now) };
}

/** What the live region says when the System screen changes state. */
export function systemAnnouncement(state: SystemSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "error":
      return "";
    case "ready":
      return "System loaded.";
  }
}
