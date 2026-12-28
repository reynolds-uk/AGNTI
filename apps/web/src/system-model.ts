// The System screen's model: the server's status and settings in plain words.
import { clock, recentDay } from "./dates.ts";
import { partsView } from "./system-parts-model.ts";
import type { SystemPartRow } from "./system-parts-model.ts";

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
const PART_STATES = new Set<string>(["on", "off", "not set up", "not known"]);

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
  if (typeof field(factory, "configured") !== "boolean") return false;
  const workers = field(value, "workers");
  if (!Array.isArray(workers)) return false;
  for (let i = 0; i < workers.length; i += 1) {
    if (!checkWorker(workers[i])) return false;
  }
  if (typeof field(value, "startedAt") !== "string") return false;
  return true;
}

function checkSetting(value: unknown): value is Setting {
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

export const SYSTEM_LOADING_LABEL = "Loading the system";
export const SYSTEM_ERROR_TITLE = "The system could not be loaded";
export const SYSTEM_ERROR_REASON = "The system status could not be loaded.";
export const SYSTEM_OFFLINE_TITLE = "You're offline";
export const SYSTEM_OFFLINE_BODY = "The system can't be loaded until you're back online.";
export const SYSTEM_OFFLINE_WHY = "You're offline";
export const SYSTEM_REFRESH_LABEL = "Refresh";
export const SYSTEM_EMPTY_SEARCH = "No settings match that search.";
export const SYSTEM_NO_WORKERS = "No worker connected. Jobs cannot run yet.";
export const SYSTEM_WORKERS_DOCS_HREF = "/run/workers/";
export const SYSTEM_WORKERS_DOCS_LABEL = "How workers are set up";
export const SYSTEM_WORKERS_TITLE = "Workers";
export const SYSTEM_WORKER_UNNAMED = "Unnamed worker";
export const SYSTEM_WORKER_REACHABLE = "reachable";
export const SYSTEM_WORKER_NOT_REACHABLE = "not reachable";
export const SYSTEM_WORKER_NOT_CHECKED = "not checked";
export const SYSTEM_WORKER_NO_KINDS = "no kinds set";

export interface SystemStatusRow {
  key: string;
  label: string;
  value: string;
  tone: StatusTone;
  detail?: string;
}

export interface SystemWorkerView {
  key: string;
  name: string;
  kinds: string[];
  kindsWords: string;
  value: string;
  tone: StatusTone;
  detail?: string;
  checkedAt: string | null;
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
  editable: boolean;
  needsRestart: boolean;
  /** The full setting, with its limits, default and current value, for editing. */
  setting: Setting;
}

export interface SystemSettingGroup {
  group: SettingGroup;
  title: string;
  settings: SettingView[];
}

export type SetupKey = "record" | "chat" | "backup" | "notices" | "passkey" | "worker";
export type SetupState = "done" | "todo" | "unknown";

export interface SetupItem {
  key: SetupKey;
  title: string;
  state: SetupState;
  stateWords: string;
  nextStep: string;
  done: boolean;
  docsHref: string;
  docsLabel: string;
}

export interface SystemSummary {
  needsLook: number;
  items: string[];
  sentence: string;
}

export interface SystemView {
  rows: SystemStatusRow[];
  workers: SystemWorkerView[];
  groups: SystemSettingGroup[];
  summary: SystemSummary;
  checklist: SetupItem[];
  parts: SystemPartRow[];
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

function workersView(workers: readonly SystemWorker[], now: Date): SystemWorkerView[] {
  return workers.map((worker, index) => {
    const name = worker.name.trim() === "" ? SYSTEM_WORKER_UNNAMED : worker.name.trim();
    const kinds = worker.kinds.map((kind) => kind.trim()).filter((kind) => kind !== "");
    const value = worker.reachable === true
      ? SYSTEM_WORKER_REACHABLE
      : worker.reachable === false
        ? SYSTEM_WORKER_NOT_REACHABLE
        : SYSTEM_WORKER_NOT_CHECKED;
    const tone: StatusTone = worker.reachable === true
      ? "good"
      : worker.reachable === false
        ? "attention"
        : "unknown";
    const checked = dateWords(worker.checkedAt, now);
    const parts: string[] = [];
    parts.push(kinds.length > 0 ? `Kinds: ${kinds.join(", ")}` : `Kinds: ${SYSTEM_WORKER_NO_KINDS}`);
    if (checked !== null) parts.push(`Checked ${checked}`);
    return {
      key: `worker:${name}:${index}`,
      name,
      kinds,
      kindsWords: kinds.length > 0 ? kinds.join(", ") : SYSTEM_WORKER_NO_KINDS,
      value,
      tone,
      detail: parts.join(". "),
      checkedAt: worker.checkedAt,
    };
  });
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
    : status.lastBackup === null
      ? { key: "last-backup", label: "Last backup", value: "none yet", tone: "attention" }
      : { key: "last-backup", label: "Last backup", value: "not known", tone: "unknown" };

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

const COUNT_ONES = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];

const COUNT_TENS = [
  "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
];

function countWord(value: number): string {
  const n = Math.max(0, Math.floor(value));
  if (n < 20) return COUNT_ONES[n] ?? String(n);
  if (n < 100) {
    const tens = COUNT_TENS[Math.floor(n / 10)] ?? "";
    const ones = n % 10;
    return ones === 0 ? tens : `${tens} ${COUNT_ONES[ones]}`;
  }
  return String(n);
}

function rowNeedsLook(row: SystemStatusRow): string | null {
  if (row.key === "record") {
    return row.tone === "attention" ? "the record has a problem" : null;
  }
  if (row.key === "chat-model") {
    if (row.tone === "attention") return "the chat model is not reachable";
    if (row.tone === "off") return "no chat model is set";
    return null;
  }
  if (row.key === "workshop") {
    if (row.tone === "attention") return "the workshop is not reachable";
    if (row.tone === "off") return "the workshop is not set up";
    return null;
  }
  if (row.key === "notices") {
    return row.tone === "off" ? "phone notices are off" : null;
  }
  if (row.key === "last-backup") {
    return row.value === "none yet" ? "no backup yet" : null;
  }
  return null;
}

/** One plain sentence saying whether the machine is well, summed up from its status rows. */
export function systemSummary(rows: readonly SystemStatusRow[]): SystemSummary {
  const items: string[] = [];
  for (const row of rows) {
    const item = rowNeedsLook(row);
    if (item !== null) items.push(item);
  }
  if (items.length === 0) {
    return { needsLook: 0, items, sentence: "Everything is working." };
  }
  const shown = items.slice(0, 3);
  let list = shown.join("; ");
  if (items.length > shown.length) {
    const more = items.length - shown.length;
    list += `; and ${more} more`;
  }
  const count = countWord(items.length);
  const verb = items.length === 1 ? "thing needs" : "things need";
  return {
    needsLook: items.length,
    items,
    sentence: `${count} ${verb} a look: ${list}.`,
  };
}

/** True when the status rows name at least one known problem. Unknown rows do not count. */
export function systemNeedsLook(rows: readonly SystemStatusRow[]): boolean {
  return systemSummary(rows).needsLook > 0;
}

function setupStateWords(state: SetupState): string {
  if (state === "done") return "Done";
  if (state === "todo") return "Not done";
  return "Not known";
}

function setupItem(
  key: SetupKey,
  title: string,
  state: SetupState,
  nextStep: string,
  docsHref: string,
  docsLabel: string,
): SetupItem {
  return {
    key,
    title,
    state,
    stateWords: setupStateWords(state),
    nextStep,
    done: state === "done",
    docsHref,
    docsLabel,
  };
}

function readableDate(value: string | null): boolean {
  if (value === null || value.trim() === "") return false;
  return Number.isFinite(Date.parse(value));
}

/** The six set-up steps read from what the status already holds. */
export function systemChecklist(status: SystemStatus): SetupItem[] {
  const recordState: SetupState = status.record === "ok" ? "done" : "todo";
  const recordStep = recordState === "done"
    ? "Nothing to do."
    : "Open the record and fix the problem it reports.";

  const chatName = status.chatModel.name === null ? "" : status.chatModel.name.trim();
  let chatState: SetupState;
  let chatStep: string;
  if (chatName === "") {
    chatState = "todo";
    chatStep = "Name the chat model in the settings.";
  } else if (status.chatModel.reachable === true) {
    chatState = "done";
    chatStep = "Nothing to do.";
  } else if (status.chatModel.reachable === false) {
    chatState = "todo";
    chatStep = "Start the chat model and check that it answers.";
  } else {
    chatState = "unknown";
    chatStep = "Check that the chat model is answering.";
  }

  let backupState: SetupState;
  let backupStep: string;
  if (status.lastBackup === null) {
    backupState = "todo";
    backupStep = "Make a backup of the record.";
  } else if (readableDate(status.lastBackup)) {
    backupState = "done";
    backupStep = "Nothing to do.";
  } else {
    backupState = "unknown";
    backupStep = "Make a backup of the record.";
  }

  const noticesState: SetupState = status.notices.configured ? "done" : "todo";
  const noticesStep = noticesState === "done"
    ? "Nothing to do."
    : "Set where phone notices are sent.";

  const passkeyState: SetupState = "unknown";
  const passkeyStep = "Add a passkey in Account.";

  let workerState: SetupState;
  let workerStep: string;
  if (!status.workshop.configured) {
    workerState = "todo";
    workerStep = "Connect the Workshop helper.";
  } else if (status.workshop.reachable === true) {
    workerState = "done";
    workerStep = "Nothing to do.";
  } else if (status.workshop.reachable === false) {
    workerState = "todo";
    workerStep = "Start the Workshop helper and check that it answers.";
  } else {
    workerState = "unknown";
    workerStep = "Check that the Workshop helper is answering.";
  }

  return [
    setupItem("record", "The record is sound", recordState, recordStep, "/use/record/", "Read about the record"),
    setupItem("chat", "A chat model answers", chatState, chatStep, "/use/chat/", "Read about chat"),
    setupItem("backup", "A backup has been made", backupState, backupStep, "/run/backups/", "How to make a backup"),
    setupItem("notices", "A phone can get notices", noticesState, noticesStep, "/run/configuration/", "How phone notices are set up"),
    setupItem("passkey", "A passkey is added", passkeyState, passkeyStep, "/use/sign-in/", "How Face ID and Touch ID are set up"),
    setupItem("worker", "A worker is connected", workerState, workerStep, "/run/helper-link/", "How the Workshop helper is set up"),
  ];
}

const SETTING_UNIT_WORDS: Record<string, string> = {
  ms: "milliseconds",
  s: "seconds",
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

/** The value the setting is using now: the kept value when set, else its default. */
export function settingValueInForce(setting: Setting): string | null {
  return setting.isSet ? setting.value : setting.default;
}

/** The default value in plain words, with its unit when it has one. */
export function settingDefaultWords(setting: Setting): string {
  return settingWordsFor(setting, setting.default);
}

export function settingValueWords(setting: Setting): string {
  if (setting.secret) return setting.isSet ? "kept secret: set" : "kept secret: not set";
  return settingWordsFor(setting, settingValueInForce(setting));
}

/** The plain title a setting shows: its label when the server sends one, else its variable name. */
export function settingTitle(setting: Setting): string {
  const label = typeof setting.label === "string" ? setting.label.trim() : "";
  return label === "" ? setting.name : label;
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
    editable: setting.editable,
    needsRestart: setting.needsRestart,
    setting,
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
  const rows = statusRows(reply.status, now);
  return {
    rows,
    workers: workersView(reply.status.workers, now),
    summary: systemSummary(rows),
    checklist: systemChecklist(reply.status),
    groups,
    parts: partsView(reply.parts),
  };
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

// ---------------------------------------------------------------- editing one setting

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
