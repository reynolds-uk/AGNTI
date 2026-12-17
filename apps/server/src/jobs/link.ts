import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

export interface LinkSettings {
  baseUrl: string;
  helperTokenPath: string;
  everyMs: number;
  maxRunning: number;
  adapter: { research: string; build: string };
  adapterVersion: string;
  models: string[];
  timeLimitSeconds: number;
}

function checkUrl(raw: string): string {
  const value = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("AGNTI_HELPER_URL must be a valid URL");
  }
  if (parsed.protocol === "https:") {
    if (!/^https:\/\//i.test(value) || parsed.hostname === "") {
      throw new Error("AGNTI_HELPER_URL must start with https:// and include a host");
    }
    return value;
  }
  if (parsed.protocol === "http:") {
    const match = /^http:\/\/([^/?#]+)/i.exec(value);
    const authority = match ? match[1] : "";
    const local = /^(127\.0\.0\.1|localhost):(\d+)$/i.exec(authority);
    const port = local ? Number(local[2]) : 0;
    if (
      !local ||
      port < 1 ||
      port > 65535 ||
      (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost")
    ) {
      throw new Error(
        "AGNTI_HELPER_URL must use https, or http on 127.0.0.1 or localhost with a port",
      );
    }
    return value;
  }
  throw new Error("AGNTI_HELPER_URL must use https, or http on 127.0.0.1 or localhost with a port");
}

function checkInteger(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} must be a whole number between ${min} and ${max}`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number between ${min} and ${max}`);
  }
  return value;
}

function checkName(env: Record<string, string | undefined>, key: string): string {
  const raw = env[key];
  if (raw === undefined || !/^[a-z0-9-]{1,40}$/.test(raw)) {
    throw new Error(`${key} must be 1 to 40 characters of a-z, 0-9 or -`);
  }
  return raw;
}

function checkVersion(raw: string | undefined): string {
  if (raw === undefined || !/^\d+\.\d+\.\d+$/.test(raw)) {
    throw new Error("AGNTI_ENGINE_VERSION must be in the form d.d.d");
  }
  return raw;
}

function checkModels(raw: string | undefined): string[] {
  if (raw === undefined) {
    throw new Error("AGNTI_JOB_MODELS must list 1 to 10 names separated by commas");
  }
  const parts = raw.split(",").map((part) => part.trim());
  if (parts.length < 1 || parts.length > 10) {
    throw new Error("AGNTI_JOB_MODELS must list 1 to 10 names separated by commas");
  }
  for (const part of parts) {
    if (part.length < 1 || part.length > 200 || /\s/.test(part)) {
      throw new Error("AGNTI_JOB_MODELS must list 1 to 10 names separated by commas");
    }
  }
  return parts;
}

export function linkSettings(env: Record<string, string | undefined>): LinkSettings | null {
  const rawUrl = env.AGNTI_HELPER_URL;
  if (rawUrl === undefined || rawUrl.trim() === "") return null;

  const baseUrl = checkUrl(rawUrl);

  const where = env.AGNTI_HELPER_TOKEN_PATH;
  if (where === undefined || where === "" || !isAbsolute(where)) {
    throw new Error("AGNTI_HELPER_TOKEN_PATH must be an absolute path");
  }

  const everyMs = checkInteger(env, "AGNTI_HELPER_EVERY_MS", 5000, 1000, 60000);
  const maxRunning = checkInteger(env, "AGNTI_HELPER_MAX_RUNNING", 1, 1, 4);
  const research = checkName(env, "AGNTI_ENGINE_RESEARCH");
  const build = checkName(env, "AGNTI_ENGINE_BUILD");
  const version = checkVersion(env.AGNTI_ENGINE_VERSION);
  const models = checkModels(env.AGNTI_JOB_MODELS);
  const timeLimitSeconds = checkInteger(env, "AGNTI_JOB_TIME_LIMIT_S", 1800, 60, 7200);

  return {
    baseUrl,
    helperTokenPath: where,
    everyMs,
    maxRunning,
    adapter: { research, build },
    adapterVersion: version,
    models,
    timeLimitSeconds,
  };
}

export function readToken(path: string, uid: number = process.getuid?.() ?? -1): string {
  let info;
  try {
    info = lstatSync(path);
  } catch {
    throw new Error("the helper link token path cannot be read");
  }
  if (info.isSymbolicLink()) {
    throw new Error("the helper link token path is a symbolic link");
  }
  if (!info.isFile()) {
    throw new Error("the helper link token path is not a regular file");
  }
  if ((info.mode & 0o077) !== 0) {
    throw new Error("the helper link token path has group or other permissions");
  }
  if (info.uid !== uid) {
    throw new Error("the helper link token path is not owned by the service user");
  }

  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch {
    throw new Error("the helper link token path cannot be read");
  }

  let text: string;
  try {
    const handle = fstatSync(fd);
    if (!handle.isFile()) {
      throw new Error("the helper link token path is not a regular file");
    }
    if ((handle.mode & 0o077) !== 0) {
      throw new Error("the helper link token path has group or other permissions");
    }
    if (handle.uid !== uid) {
      throw new Error("the helper link token path is not owned by the service user");
    }
    text = readFileSync(fd, "utf8");
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("the helper link token path")) {
      throw error;
    }
    throw new Error("the helper link token path cannot be read");
  } finally {
    closeSync(fd);
  }

  const value = text.trim();
  if (value.length < 20 || value.length > 200) {
    throw new Error("the helper link token must be 20 to 200 characters");
  }
  return value;
}
