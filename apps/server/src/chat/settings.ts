// A3, slice 3: the chat model's settings, read from the environment and checked.
// The model runs on this machine only, so the address must point at this machine.
// No imports: this file stands on its own.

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

/** A whole number from `min` to `max`; a missing or empty value falls back to `fallback`. */
function whole(raw: string | undefined, name: string, min: number, max: number, fallback: number): number {
  const text = (raw ?? "").trim();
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

/** The model's address: http on this machine, with a port and nothing else. No trailing slash. */
function localBaseUrl(raw: string | undefined): string {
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
  if (!url.port) throw refuse("must name a port");
  const port = Number(url.port);
  if (port < 1 || port > 65_535) throw refuse("must name a port from 1 to 65535");
  return url.origin;
}

/**
 * Reads the chat settings from the environment.
 * null means chat is off (no model named). Throws Error with a plain message when a setting is wrong.
 */
export function chatSettings(env: Record<string, string | undefined>): ChatSettings | null {
  const model = (env.AGNTI_MODEL ?? "").trim();
  if (!model) return null;
  return {
    baseUrl: localBaseUrl(env.AGNTI_MODEL_URL),
    model,
    timeoutMs: whole(env.AGNTI_MODEL_TIMEOUT_MS, "AGNTI_MODEL_TIMEOUT_MS", 1000, 300_000, DEFAULT_TIMEOUT_MS),
    maxTokens: whole(env.AGNTI_MODEL_MAX_TOKENS, "AGNTI_MODEL_MAX_TOKENS", 16, 4000, DEFAULT_MAX_TOKENS),
    contextWords: whole(env.AGNTI_CONTEXT_WORDS, "AGNTI_CONTEXT_WORDS", 100, 3000, DEFAULT_CONTEXT_WORDS),
  };
}
