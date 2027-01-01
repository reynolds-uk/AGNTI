// The System screen's model: the server's status and settings in plain words.
import { clock, recentDay } from "./dates.ts";
import { countWords } from "./count-words.ts";
import { partsView } from "./system-parts-model.ts";
import type { SystemPartRow } from "./system-parts-model.ts";
import {
  SYSTEM_GROUPS,
  settingValueWords,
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

import { guide } from "./guide.ts";
import { systemChecklist } from "./system-checklist-model.ts";
import type { FirstDayFacts } from "./first-day-model.ts";
import type { SetupItem } from "./system-checklist-model.ts";
export type { FirstDayFacts } from "./first-day-model.ts";
import { isSystemReply } from "./system-reply-check.ts";
import type {
  Setting,
  SettingGroup,
  SettingLivesIn,
  SettingType,
  SystemReply,
  SystemStatus,
  SystemWorker,
} from "./system-reply-check.ts";
export { systemChecklist } from "./system-checklist-model.ts";
export { isSystemPart, isSystemReply } from "./system-reply-check.ts";
export type {
  PartState,
  Setting,
  SettingGroup,
  SettingLivesIn,
  SettingType,
  Status,
  SystemPart,
  SystemReply,
  SystemSetting,
  SystemStatus,
  SystemWorker,
} from "./system-reply-check.ts";
export type {
  SetupItem,
  SetupKey,
  SetupState,
} from "./system-checklist-model.ts";

export type StatusTone = "good" | "attention" | "off" | "unknown";

export const SYSTEM_LOADING_LABEL = "Loading the system";
export const SYSTEM_ERROR_TITLE = "The system could not be loaded";
export const SYSTEM_ERROR_REASON = "The system status could not be loaded.";
export const SYSTEM_OFFLINE_TITLE = "You're offline";
export const SYSTEM_OFFLINE_BODY = "The system can't be loaded until you're back online.";
export const SYSTEM_OFFLINE_WHY = "You're offline";
export const SYSTEM_REFRESH_LABEL = "Refresh";
export const SYSTEM_EMPTY_SEARCH = "No settings match that search.";
export const SYSTEM_NO_WORKERS = "No worker connected. Jobs cannot run yet.";
export const SYSTEM_WORKERS_DOCS_HREF = guide("where-it-runs");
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

function statusRows(status: SystemStatus, now: Date, answers: string | null): SystemStatusRow[] {
  const recordRow: SystemStatusRow = status.record === "ok"
    ? { key: "record", label: "Your notes", value: "in order", tone: "good" }
    : {
      key: "record",
      label: "Your notes",
      value: "has a problem",
      tone: "attention",
      ...(status.recordReason !== null && status.recordReason.trim() !== ""
        ? { detail: status.recordReason }
        : {}),
    };

  const chatName = status.chatModel.name === null ? null : status.chatModel.name.trim();
  let chatRow: SystemStatusRow;
  if (answers !== null) {
    chatRow = { key: "chat-model", label: "Chat", value: `${answers} answers`, tone: "good" };
  } else if (chatName === null || chatName === "") {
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
    workshopRow = { key: "workshop", label: "Job runner", value: "not set up", tone: "off" };
  } else if (status.workshop.reachable === false) {
    workshopRow = { key: "workshop", label: "Job runner", value: "not reachable", tone: "attention" };
  } else if (status.workshop.reachable === true) {
    const running = status.workshop.running;
    const value = running === null
      ? "on"
      : running === 0
        ? "on, nothing running"
        : `on, ${running} running`;
    workshopRow = { key: "workshop", label: "Job runner", value, tone: "good" };
  } else {
    workshopRow = { key: "workshop", label: "Job runner", value: "not checked", tone: "unknown" };
  }

  const noticesRow: SystemStatusRow = status.notices.configured
    ? {
      key: "notices",
      label: "Phone notices",
      // Through another app AGNTI does not know how many there are.
      value: status.notices.devices === 0 ? "on" : countWords(status.notices.devices, "device", "devices"),
      tone: "good",
    }
    : { key: "notices", label: "Phone notices", value: "off", tone: "off" };

  const backupWords = dateWords(status.lastBackup, now);
  const backupRow: SystemStatusRow = backupWords !== null
    ? { key: "last-backup", label: "Last backup", value: backupWords, tone: "good" }
    : status.lastBackup === null
      ? { key: "last-backup", label: "Last backup", value: "none yet", tone: "attention" }
      : { key: "last-backup", label: "Last backup", value: "not known", tone: "unknown" };

  // Made by AGNTI every night, so one that is days old says that it could not.
  const nightlyWords = dateWords(status.lastNightly ?? null, now);
  const nightlyRow: SystemStatusRow = nightlyWords === null
    ? { key: "nightly-copy", label: "Nightly copy", value: "not yet", tone: "off" }
    : { key: "nightly-copy", label: "Nightly copy", value: nightlyWords, tone: now.getTime() - Date.parse(status.lastNightly!) > 3 * 86_400_000 ? "attention" : "good" };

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

  // Few people have a factory, so it is only listed for those who do.
  return [recordRow, chatRow, workshopRow, noticesRow, backupRow, ...(status.lastNightly === undefined ? [] : [nightlyRow]), versionRow, startedRow, ...(status.factory.configured ? [factoryRow] : [])];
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
    return row.tone === "attention" ? "your notes have a problem" : null;
  }
  if (row.key === "chat-model") {
    if (row.tone === "attention") return "the chat model is not reachable";
    if (row.tone === "off") return "no chat model is set";
    return null;
  }
  if (row.key === "workshop") {
    if (row.tone === "attention") return "the job runner cannot be reached";
    if (row.tone === "off") return "the job runner is not set up";
    return null;
  }
  if (row.key === "notices") {
    return row.tone === "off" ? "phone notices are off" : null;
  }
  if (row.key === "nightly-copy") return row.tone === "attention" ? "no nightly copy was made for days" : null;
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
export function systemView(reply: SystemReply, now: Date, firstDayFacts: FirstDayFacts | null = null, answers: string | null = null): SystemView {
  const groups: SystemSettingGroup[] = [];
  for (const entry of SYSTEM_GROUPS) {
    const settings = reply.settings
      .filter((setting) => setting.group === entry.group)
      .map(settingView);
    if (settings.length > 0) {
      groups.push({ group: entry.group, title: entry.title, settings });
    }
  }
  const rows = statusRows(reply.status, now, answers);
  return {
    rows,
    workers: workersView(reply.status.workers, now),
    summary: systemSummary(rows),
    checklist: systemChecklist(reply.status, firstDayFacts, reply.settings, answers),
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
  firstDayFacts?: FirstDayFacts | null;
  /** The AI that answers Chat, when it is not the local one. */
  answers?: string | null;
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
  return { kind: "ready", view: systemView(input.reply, input.now, input.firstDayFacts ?? null, input.answers ?? null) };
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
