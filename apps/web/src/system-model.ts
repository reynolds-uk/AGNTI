// The System screen's model: the server's status and settings in plain words.
import { clock, recentDay } from "./dates.ts";
import { partsView } from "./system-parts-model.ts";
import type { SystemPartRow } from "./system-parts-model.ts";
import {
  SYSTEM_GROUPS,
  checkSetting,
  field,
  has,
  isRecord,
  nullableBoolean,
  nullableCount,
  nullableText,
  settingValueWords,
  stringList,
} from "./system-settings-model.ts";

export {
  SYSTEM_GROUPS,
  isSetting,
  settingValueInForce,
  settingDefaultWords,
  settingValueWords,
  settingTitle,
  filterSystemGroups,
  SETTING_EDIT_LABEL,
  SETTING_SAVE_LABEL,
  SETTING_CANCEL_LABEL,
  SETTING_DEFAULT_LABEL,
  SETTING_SAVING_LABEL,
  SETTING_SAVED_WORDS,
  SETTING_FILE_NOTE,
  SETTING_RESTART_NOTE,
  SETTING_SAVE_REFUSED_REASON,
  SETTING_BUSY_WHY,
  SETTING_SAVING_WORDS,
  SETTING_SAVED_ANNOUNCEMENT,
  SETTING_DEFAULT_SAVING_WORDS,
  checkSettingValue,
  checkSettingInput,
  checkSettingDraft,
  settingCheckReason,
  settingRangeWords,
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
} from "./system-settings-model.ts";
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
