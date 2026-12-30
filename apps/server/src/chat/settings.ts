// A3, slice 3: the chat model's settings, read from the environment and checked.
// The model runs on this machine only, so the address must point at this machine.
// Input is read defensively: wrong types, wrong shapes and throwing readers
// become plain Errors instead of TypeErrors.
import { PASSED_ON, passedOn } from "../model/passed-on.ts";
import type { DatabaseSync } from "node:sqlite";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { appSetting, effectiveSetting } from "../settings/store.ts";
import type { ModelSettings } from "../model/client.ts";
import { ERROR_WORDS } from "./events.ts";

export interface ChatSettings {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
  contextWords: number;
  /** Read from AGNTI_MODEL_KEY_PATH at start; never logged or kept elsewhere. */
  apiKey?: string;
  /** Extra request headers from AGNTI_MODEL_HEADERS, sent as given. */
  headers?: Record<string, string>;
}

const DEFAULT_URL = "http://127.0.0.1:11434";
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_TOKENS = 800;
const DEFAULT_CONTEXT_WORDS = 600;

/** The only hosts allowed: this machine, named three ways. */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Headers the client sets itself, so an extra header may never replace them. */
const RESERVED_HEADERS = new Set(["authorization", "content-type", "host", "content-length"]);
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/** Reads one own setting from env; a wrong shape is nothing set and a throwing reader is a plain error. */
function readSetting(env: unknown, key: string): unknown {
  if (env === null || (typeof env !== "object" && typeof env !== "function")) {
    return undefined;
  }
  try {
    if (!Object.prototype.hasOwnProperty.call(env, key)) return undefined;
    return (env as Record<string, unknown>)[key];
  } catch {
    throw new Error(`${key} could not be read`);
  }
}

/** A setting must be text when present; null and undefined mean not set. */
function settingText(raw: unknown, key: string): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") throw new Error(`${key} must be text`);
  return raw.trim();
}

/** A whole number from `min` to `max`; a missing or empty value falls back to `fallback`. */
function whole(raw: unknown, name: string, min: number, max: number, fallback: number): number {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== "string") {
    throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  }
  const text = raw.trim();
  if (!text) return fallback;
  if (!/^\d+$/.test(text)) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got: ${text}`);
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got: ${text}`);
  }
  return value;
}

/** The port written in the address, including the default :80 that URL drops. */
function writtenPort(text: string): string {
  const rest = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  const authority = rest.split(/[/?#]/, 1)[0] ?? "";
  const host = authority.slice(authority.lastIndexOf("@") + 1);
  if (host.startsWith("[")) {
    const close = host.indexOf("]");
    return close >= 0 && host[close + 1] === ":" ? host.slice(close + 2) : "";
  }
  const colon = host.lastIndexOf(":");
  return colon >= 0 ? host.slice(colon + 1) : "";
}

/** The model's address: http on this machine, with a port and nothing else. No trailing slash. */
function localBaseUrl(raw: unknown): string {
  if (raw !== undefined && raw !== null && typeof raw !== "string") {
    throw new Error("AGNTI_MODEL_URL must be text");
  }
  const text = (raw ?? "").trim() || DEFAULT_URL;
  // An address with an @ may hold a user name or a password, so it is never repeated.
  const got = text.includes("@") ? "" : `, got: ${text}`;
  const refuse = (why: string) =>
    new Error(`AGNTI_MODEL_URL ${why}${got}. Use http://127.0.0.1:<port>, http://localhost:<port> or http://[::1]:<port>`);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw refuse("is not a web address");
  }
  if (url.protocol !== "http:") throw refuse("must start with http://");
  if (url.username || url.password) throw refuse("must not name a user or a password");
  if (url.search) throw refuse("must not carry a query");
  if (url.hash) throw refuse("must not carry a fragment");
  if (url.pathname !== "/") throw refuse("must not carry a path");
  if (!LOCAL_HOSTS.has(url.hostname)) throw refuse("must point at this machine");
  const portText = url.port || writtenPort(text);
  if (!portText) throw refuse("must name a port");
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw refuse("must name a port from 1 to 65535");
  }
  return url.origin;
}

/** Reads the key file at start. Plain file, owner-only, trimmed; never puts the key in an error. */
function readModelKey(path: string): string {
  if (!isAbsolute(path)) throw new Error("AGNTI_MODEL_KEY_PATH must be an absolute path");
  const uid = typeof process.getuid === "function" ? process.getuid() : -1;
  let info;
  try {
    info = lstatSync(path);
  } catch (error) {
    const code = String((error as { code?: unknown } | null)?.code ?? "");
    if (code === "ENOENT") throw new Error("the model key file is missing; check AGNTI_MODEL_KEY_PATH");
    throw new Error("the model key file cannot be read; check AGNTI_MODEL_KEY_PATH");
  }
  if (info.isSymbolicLink()) throw new Error("the model key file must be a plain file, not a symbolic link");
  if (!info.isFile()) throw new Error("the model key file must be a plain file");
  if (uid >= 0 && info.uid !== uid) throw new Error("the model key file must be owned by the service user");
  if ((info.mode & 0o777 & ~0o600) !== 0) {
    throw new Error("the model key file must be readable only by its owner, with mode 600 or stricter");
  }
  if ((info.mode & 0o400) === 0) throw new Error("the model key file is not readable by its owner");

  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch {
    throw new Error("the model key file cannot be read; check AGNTI_MODEL_KEY_PATH");
  }
  let text: string;
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile()) throw new Error("the model key file must be a plain file");
    if (uid >= 0 && opened.uid !== uid) throw new Error("the model key file must be owned by the service user");
    if ((opened.mode & 0o777 & ~0o600) !== 0) {
      throw new Error("the model key file must be readable only by its owner, with mode 600 or stricter");
    }
    if (opened.size > 16 * 1024) throw new Error("the model key file is too large");
    text = readFileSync(fd, "utf8");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("the model key file")) throw error;
    throw new Error("the model key file cannot be read; check AGNTI_MODEL_KEY_PATH");
  } finally {
    closeSync(fd);
  }
  const key = text.trim();
  if (!key) throw new Error("the model key file is empty");
  if (/[\r\n\0]/.test(key)) throw new Error("the model key file must hold the key on one line");
  return key;
}

/** Reads the extra headers: `Name: value` pairs separated by semicolons. */
function readModelHeaders(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new Error("AGNTI_MODEL_HEADERS must be text");
  if (/[\r\n]/.test(raw)) {
    throw new Error("AGNTI_MODEL_HEADERS must not contain line breaks");
  }
  const text = raw.trim();
  if (!text) return undefined;
  const pieces = text.split(";");
  if (pieces.length > 20) throw new Error("AGNTI_MODEL_HEADERS lists more than 20 headers");
  const out: Record<string, string> = {};
  let count = 0;
  for (const piece of pieces) {
    const part = piece.trim();
    if (!part) continue;
    const colon = part.indexOf(":");
    if (colon < 0) throw new Error("AGNTI_MODEL_HEADERS must be Name: value pairs separated by semicolons");
    const name = part.slice(0, colon).trim();
    const value = part.slice(colon + 1).trim();
    if (!name || !HEADER_NAME.test(name)) {
      throw new Error("AGNTI_MODEL_HEADERS has an invalid header name");
    }
    if (RESERVED_HEADERS.has(name.toLowerCase())) {
      throw new Error(`AGNTI_MODEL_HEADERS must not set ${name}; the client sets that header itself`);
    }
    if (/[\x00-\x08\x0a-\x1f\x7f]/.test(value)) {
      throw new Error(`AGNTI_MODEL_HEADERS has an invalid value for ${name}`);
    }
    Object.defineProperty(out, name, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
    count += 1;
  }
  return count === 0 ? undefined : out;
}

/** A setting an editable value may override: the app's kept value, else the environment's, else the default. */
function editableRaw(
  env: unknown,
  key: string,
  db: DatabaseSync | null | undefined,
): unknown {
  const kept = appSetting(key, db);
  if (kept !== null) return kept;
  const raw = readSetting(env, key);
  if (raw !== undefined && raw !== null && typeof raw !== "string") return raw;
  return effectiveSetting(key, db, env as Record<string, string | undefined>);
}

/** The model server's connection settings even while no model is named; null when unusable. */
export function modelListSettings(env: unknown): ModelSettings | null {
  try {
    const settings: ModelSettings = {
      baseUrl: localBaseUrl(readSetting(env, "AGNTI_MODEL_URL")),
      model: "",
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxTokens: DEFAULT_MAX_TOKENS,
    };
    const keyPath = settingText(readSetting(env, "AGNTI_MODEL_KEY_PATH"), "AGNTI_MODEL_KEY_PATH");
    const headers = readModelHeaders(readSetting(env, "AGNTI_MODEL_HEADERS"));
    if (keyPath) settings.apiKey = readModelKey(keyPath);
    if (headers !== undefined) settings.headers = headers;
    return settings;
  } catch {
    return null;
  }
}

/**
 * Where AGNTI looks for the model server, or null when AGNTI_MODEL_URL cannot be used.
 * Only the scheme, host and port of an address on this machine come back, so it can be shown:
 * an address that names a user or a password is refused and never returned.
 */
export function modelServerAddress(env: unknown): string | null {
  try {
    return localBaseUrl(readSetting(env, "AGNTI_MODEL_URL"));
  } catch {
    return null;
  }
}

const ADDRESS_REFUSED = "The address in AGNTI_MODEL_URL cannot be used. Correct it where AGNTI is started, then start AGNTI again.";

/** Chat's off line when nobody answers: what to do, and what is wrong with the model server's address, if anything. */
export function chatOffWords(env: unknown): string {
  const address = modelServerAddress(env);
  return address === null ? `${ERROR_WORDS.off} ${ADDRESS_REFUSED}` : ERROR_WORDS.off;
}

/** Why the chat model cannot be changed when the model server gave no list of models. */
export function noModelsWords(env: unknown): string {
  const address = modelServerAddress(env);
  if (address === null) return `The chat model cannot be changed. ${ADDRESS_REFUSED}`;
  if (modelListSettings(env) === null) {
    return "The chat model cannot be changed. The model key file or the extra headers cannot be used. Correct AGNTI_MODEL_KEY_PATH or AGNTI_MODEL_HEADERS where AGNTI is started, then start AGNTI again.";
  }
  return `AGNTI asked for a list of models at ${address} and did not get one. Start a model server on this machine, with at least one model in it, then try again.`;
}

/**
 * Reads the chat settings from the environment and any value kept in the app.
 * null means chat is off (no model named). Throws Error with a plain message when a setting is wrong.
 */
export function chatSettings(env: unknown, db?: DatabaseSync | null): ChatSettings | null {
  const keptModel = appSetting("AGNTI_MODEL", db);
  const model = settingText(
    keptModel !== null ? keptModel : readSetting(env, "AGNTI_MODEL"),
    "AGNTI_MODEL",
  );
  if (!model) return null;
  if (passedOn(model)) throw new Error(PASSED_ON);
  const keyPath = settingText(readSetting(env, "AGNTI_MODEL_KEY_PATH"), "AGNTI_MODEL_KEY_PATH");
  const headers = readModelHeaders(readSetting(env, "AGNTI_MODEL_HEADERS"));
  const settings: ChatSettings = {
    baseUrl: localBaseUrl(readSetting(env, "AGNTI_MODEL_URL")),
    model,
    timeoutMs: whole(editableRaw(env, "AGNTI_MODEL_TIMEOUT_MS", db), "AGNTI_MODEL_TIMEOUT_MS", 1000, 300_000, DEFAULT_TIMEOUT_MS),
    maxTokens: whole(editableRaw(env, "AGNTI_MODEL_MAX_TOKENS", db), "AGNTI_MODEL_MAX_TOKENS", 16, 4000, DEFAULT_MAX_TOKENS),
    contextWords: whole(editableRaw(env, "AGNTI_CONTEXT_WORDS", db), "AGNTI_CONTEXT_WORDS", 100, 3000, DEFAULT_CONTEXT_WORDS),
  };
  if (keyPath) settings.apiKey = readModelKey(keyPath);
  if (headers !== undefined) settings.headers = headers;
  return settings;
}
