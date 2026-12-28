// A3, slice 3: the chat model's settings, read from the environment and checked.
// The model runs on this machine only, so the address must point at this machine.
// Input is read defensively: wrong types, wrong shapes and throwing readers
// become plain Errors instead of TypeErrors.
import type { DatabaseSync } from "node:sqlite";
import { appSetting, effectiveSetting } from "../settings/store.ts";

export interface ChatSettings {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
  contextWords: number;
}

const DEFAULT_URL = "http://127.0.0.1:11434";
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_TOKENS = 800;
const DEFAULT_CONTEXT_WORDS = 600;

/** The only hosts allowed: this machine, named three ways. */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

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
  const refuse = (why: string) =>
    new Error(`AGNTI_MODEL_URL ${why}, got: ${text}. Use http://127.0.0.1:<port>, http://localhost:<port> or http://[::1]:<port>`);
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

/**
 * Reads the chat settings from the environment and any value kept in the app.
 * null means chat is off (no model named). Throws Error with a plain message when a setting is wrong.
 */
export function chatSettings(env: unknown, db?: DatabaseSync | null): ChatSettings | null {
  const model = settingText(readSetting(env, "AGNTI_MODEL"), "AGNTI_MODEL");
  if (!model) return null;
  return {
    baseUrl: localBaseUrl(readSetting(env, "AGNTI_MODEL_URL")),
    model,
    timeoutMs: whole(editableRaw(env, "AGNTI_MODEL_TIMEOUT_MS", db), "AGNTI_MODEL_TIMEOUT_MS", 1000, 300_000, DEFAULT_TIMEOUT_MS),
    maxTokens: whole(editableRaw(env, "AGNTI_MODEL_MAX_TOKENS", db), "AGNTI_MODEL_MAX_TOKENS", 16, 4000, DEFAULT_MAX_TOKENS),
    contextWords: whole(editableRaw(env, "AGNTI_CONTEXT_WORDS", db), "AGNTI_CONTEXT_WORDS", 100, 3000, DEFAULT_CONTEXT_WORDS),
  };
}
