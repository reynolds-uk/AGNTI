// Checks that a system reply from the server has the shape the screen expects.
import {
  checkSetting,
  field,
  has,
  isRecord,
  nullableBoolean,
  nullableCount,
  nullableText,
  stringList,
} from "./system-settings-model.ts";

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

export interface SystemWorker {
  name: string;
  kinds: string[];
  reachable: boolean | null;
  checkedAt: string | null;
}

export type PartState = "on" | "off" | "not set up" | "not known";

export interface SystemPart {
  role: string;
  does: string;
  builtOn: string;
  adds: string;
  state: PartState;
}

export interface SystemStatus {
  version: string | null;
  schema: number;
  record: "ok" | "problem";
  recordReason: string | null;
  chatModel: { name: string | null; reachable: boolean | null };
  workshop: { configured: boolean; reachable: boolean | null; running: number | null };
  notices: { configured: boolean; devices: number };
  lastBackup: string | null;
  /** The last copy AGNTI made by itself. An older server does not send it. */
  lastNightly?: string | null;
  factory: { configured: boolean };
  workers: SystemWorker[];
  startedAt: string;
}

export interface Setting {
  name: string;
  /** A plain name for the setting, when the server sends one. */
  label?: string | null;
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
  parts: SystemPart[];
  /** What runs now, part by part. An AGNTI of before this does not say. */
  running?: SystemRunning[];
}
export interface SystemRunning { key: string; title: string; state: "on" | "off" | "trouble"; line: string }

const PART_STATES = new Set<string>(["on", "off", "not set up", "not known"]);

function checkWorker(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (typeof field(value, "name") !== "string" || field(value, "name") === "") return false;
  if (!stringList(field(value, "kinds"))) return false;
  if (!nullableBoolean(field(value, "reachable"))) return false;
  if (!nullableText(field(value, "checkedAt"))) return false;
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
  if (field(value, "lastNightly") !== undefined && !nullableText(field(value, "lastNightly"))) return false;
  if (typeof field(factory, "configured") !== "boolean") return false;
  const workers = field(value, "workers");
  if (!Array.isArray(workers)) return false;
  for (let i = 0; i < workers.length; i += 1) {
    if (!checkWorker(workers[i])) return false;
  }
  if (typeof field(value, "startedAt") !== "string") return false;
  return true;
}

function checkPart(value: unknown): value is SystemPart {
  if (!isRecord(value)) return false;
  const role = field(value, "role");
  if (typeof role !== "string" || role.trim() === "") return false;
  for (const key of ["does", "builtOn", "adds"]) {
    const text = field(value, key);
    if (typeof text !== "string" || text.trim() === "") return false;
  }
  const state = field(value, "state");
  if (typeof state !== "string" || !PART_STATES.has(state)) return false;
  return true;
}

/** True only for one well-formed part. Never throws, even on a hostile object. */
export function isSystemPart(value: unknown): value is SystemPart {
  try {
    return checkPart(value);
  } catch {
    return false;
  }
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
  if (!has(value, "parts")) return false;
  const parts = value.parts;
  if (!Array.isArray(parts)) return false;
  for (let i = 0; i < parts.length; i += 1) {
    if (!checkPart(parts[i])) return false;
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
