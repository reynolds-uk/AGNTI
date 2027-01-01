// T48-05: a plain-text summary for a bug report, with anything private left out.
// The same builder serves GET /api/system/diagnostics and tools/settings.mjs diagnostics.
// It reads no record items and never repeats a secret's value.
import { homedir } from "node:os";
import { clock, recentDay } from "../../../web/src/dates.ts";
import type { Setting } from "./registry.ts";

/** What a secret, an address or a key-like value becomes in the summary. */
export const REDACTED = "(set)";

export interface DiagnosticsStatus {
  version?: string | null;
  schema?: number | null;
  record?: "ok" | "problem" | null;
  recordReason?: string | null;
  chatModel?: { name?: string | null; reachable?: boolean | null } | null;
  workshop?: { configured?: boolean; reachable?: boolean | null; running?: number | null } | null;
  notices?: { configured?: boolean; devices?: number } | null;
  lastBackup?: string | null;
  lastNightly?: string | null;
  factory?: { configured?: boolean } | null;
  startedAt?: string | null;
}

export interface DiagnosticsInput {
  status: DiagnosticsStatus;
  settings: readonly Setting[];
  now?: Date;
  home?: string | null;
  nodeVersion?: string;
  platform?: string;
}

const HOME_FOLDER = /(?:\/Users\/|\/home\/)[A-Za-z0-9._-]+/g;
const WINDOWS_HOME_FOLDER = /(?:[A-Za-z]:)?\\Users\\[A-Za-z0-9._-]+/g;
const URL_ADDRESS = /[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'<>]+/g;
const IP_ADDRESS = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g;
const EMAIL_ADDRESS = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const HOST_NAME = /\b(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/g;
const LONG_STRING = /\b[A-Za-z0-9_-]{20,}\b/g;
const CREDENTIAL_WORDS = /(?:\bBearer\s+|\b(?:Authorization|Token|Secret|Api[-_]?Key|Password)\s*[:=]\s*)\S+/gi;

const HAS_URL = /[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const HAS_IP = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
const HAS_EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const HAS_HOST = /\b(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/;
const HAS_LONG = /\b[A-Za-z0-9_-]{20,}\b/;
const HAS_CREDENTIAL = /(?:\bBearer\s+|\b(?:Authorization|Token|Secret|Api[-_]?Key|Password)\s*[:=]\s*)\S+/i;

function homeRoots(home?: string | null): string[] {
  const raw = [home, process.env.HOME, homedir()];
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value === "string" && value.length > 1) {
      const clean = value.replace(/[\\/]+$/, "");
      if (clean.length > 1 && !out.includes(clean)) out.push(clean);
    }
  }
  return out;
}

/** Replaces a home folder with ~, wherever it appears. */
export function replaceHomeFolder(value: string, home?: string | null): string {
  let out = String(value);
  for (const root of homeRoots(home)) {
    out = out.split(root).join("~");
  }
  return out.replace(HOME_FOLDER, "~").replace(WINDOWS_HOME_FOLDER, "~");
}

/** Whether a setting value names an address, a host, a credential or a key-like string. */
function privateValue(value: string): boolean {
  return HAS_URL.test(value)
    || HAS_IP.test(value)
    || HAS_EMAIL.test(value)
    || HAS_HOST.test(value)
    || HAS_LONG.test(value)
    || HAS_CREDENTIAL.test(value);
}

function scrubLong(match: string): string {
  // Setting names are upper case with underscores; key-like strings are not.
  return /^[A-Z0-9_]+$/.test(match) ? match : REDACTED;
}

/** Scrubs a status line in place, so its label stays readable. */
export function scrub(text: string, home?: string | null): string {
  return replaceHomeFolder(String(text), home)
    .replace(URL_ADDRESS, REDACTED)
    .replace(IP_ADDRESS, REDACTED)
    .replace(EMAIL_ADDRESS, REDACTED)
    .replace(HOST_NAME, REDACTED)
    .replace(LONG_STRING, scrubLong)
    .replace(CREDENTIAL_WORDS, REDACTED);
}

function dateWords(value: string | null | undefined, now: Date): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  const day = recentDay(date, now);
  const time = clock(date);
  if (day === "" || time === "") return null;
  return `${day} at ${time}`;
}

/** The status lines in the same words and order as the System screen. */
export function statusLines(status: DiagnosticsStatus, now = new Date(), home?: string | null): string[] {
  const line = (label: string, value: string, detail?: string | null): string =>
    scrub(`${label}: ${value}${detail ? ` (${detail})` : ""}`, home);

  const record = status.record === "ok"
    ? line("Your notes", "in order")
    : status.record === "problem"
      ? line("Your notes", "has a problem", status.recordReason)
      : line("Your notes", "not known");

  const chatName = typeof status.chatModel?.name === "string" ? status.chatModel.name.trim() : "";
  let chat: string;
  if (chatName === "") {
    chat = line("Chat model", "not set");
  } else if (status.chatModel?.reachable === true) {
    chat = line("Chat model", `${chatName} answering`);
  } else if (status.chatModel?.reachable === false) {
    chat = line("Chat model", "not reachable", chatName);
  } else {
    chat = line("Chat model", `${chatName}, not checked`);
  }

  const workshop = status.workshop;
  let workshopLine: string;
  if (!workshop?.configured) {
    workshopLine = line("Job runner", "not set up");
  } else if (workshop.reachable === false) {
    workshopLine = line("Job runner", "not reachable");
  } else if (workshop.reachable === true) {
    const running = workshop.running;
    const value = running === null || running === undefined
      ? "on"
      : running === 0
        ? "on, nothing running"
        : `on, ${running} running`;
    workshopLine = line("Job runner", value);
  } else {
    workshopLine = line("Job runner", "not checked");
  }

  const notices = status.notices;
  const noticesLine = notices?.configured
    ? line("Phone notices", `${notices.devices ?? 0} ${notices.devices === 1 ? "device" : "devices"}`)
    : line("Phone notices", "off");

  const backup = dateWords(status.lastBackup, now);
  const backupLine = status.lastBackup === undefined
    ? line("Last backup", "not known")
    : line("Last backup", backup ?? "none yet");

  const nightlyLines = status.lastNightly === undefined ? [] : [line("Nightly copy", dateWords(status.lastNightly, now) ?? "not yet")];

  const version = typeof status.version === "string" && status.version.trim() !== ""
    ? status.version.trim()
    : null;
  const versionLine = line("Version", version ?? "not set");

  const started = dateWords(status.startedAt, now);
  const startedLine = line("Started", started ?? "not known");

  const factoryLine = line("Factory", status.factory?.configured ? "on" : "not set up");

  return [record, chat, workshopLine, noticesLine, backupLine, ...nightlyLines, versionLine, startedLine, factoryLine];
}

/** One setting line, or null when it is at its default and need not be said. */
function settingLine(setting: Setting, home?: string | null): string | null {
  const name = String(setting.name);
  if (!/^AGNTI_[A-Z0-9_]+$/.test(name)) return null;
  if (setting.secret) return setting.isSet ? `${name}=${REDACTED}` : null;
  const value = setting.value;
  if (value === null || value === setting.default) return null;
  const replaced = replaceHomeFolder(value, home);
  if (privateValue(replaced)) return `${name}=${REDACTED}`;
  return scrub(`${name}=${replaced}`, home);
}

/** The plain-text diagnostics summary, safe to paste into a public bug report. */
export function diagnosticsSummary(input: DiagnosticsInput): string {
  const home = input.home !== undefined ? input.home : homedir();
  const now = input.now ?? new Date();
  const version = input.status.version;
  const schema = input.status.schema;
  const lines = [
    "AGNTI diagnostics",
    scrub(`Version: ${typeof version === "string" && version.trim() !== "" ? version.trim() : "not set"}`, home),
    `Schema: ${typeof schema === "number" && Number.isSafeInteger(schema) ? schema : "not known"}`,
    `Node version: ${input.nodeVersion ?? process.version}`,
    `Platform: ${input.platform ?? process.platform}`,
    "",
    "Status",
    ...statusLines(input.status, now, home),
    "",
    "Settings",
  ];
  const settings = input.settings
    .map((setting) => settingLine(setting, home))
    .filter((line): line is string => line !== null)
    .sort();
  if (settings.length === 0) lines.push("(all settings at their defaults)");
  else lines.push(...settings);
  return `${lines.join("\n")}\n`;
}
