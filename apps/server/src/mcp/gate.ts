// T88-02: the door on the address other AI apps use. It is shut unless the owner has switched it
// on in the configuration file and named a key file of its own; the owner's own sign-in opens
// nothing here.

import { createHash, timingSafeEqual } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { McpOffers } from "./tools.ts";

/** The fewest characters a key may have. */
export const MCP_TOKEN_MIN = 32;
/** How many calls a minute the address answers. */
export const MCP_CALLS_A_MINUTE = 60;

export interface McpSettings {
  on: boolean;
  /** Why it is off, in plain words; null when it is on. */
  reason: string | null;
  offers: McpOffers;
  /** The key. Never put in a reply or a log. Null when off. */
  token: string | null;
}

type Env = Record<string, string | undefined>;

/** The largest key file read; a key is one short line. */
const KEY_FILE_MAX = 4096;

/**
 * Reads the key file once, at start, by the rules the other key files keep: a plain file, not a
 * link, owned by the service user, readable only by its owner. Gives the key, or why not in plain
 * words. Never puts the key, or any part of the file, in what it returns as a reason.
 */
export function readMcpKey(path: string): { key: string } | { reason: string } {
  if (!isAbsolute(path)) return { reason: "the key file's path must be absolute" };
  const uid = typeof process.getuid === "function" ? process.getuid() : -1;
  let info;
  try {
    info = lstatSync(path);
  } catch (error) {
    const code = String((error as { code?: unknown } | null)?.code ?? "");
    return { reason: code === "ENOENT" ? "the key file is missing" : "the key file cannot be read" };
  }
  if (info.isSymbolicLink()) return { reason: "the key file must be a plain file, not a link" };
  if (!info.isFile()) return { reason: "the key file must be a plain file" };
  if (uid >= 0 && info.uid !== uid) return { reason: "the key file must be owned by the service user" };
  if ((info.mode & 0o777 & ~0o600) !== 0) {
    return { reason: "the key file must be readable only by its owner, with mode 600 or stricter" };
  }
  if (info.size > KEY_FILE_MAX) return { reason: "the key file is too large to be a key" };
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  } catch {
    return { reason: "the key file cannot be read" };
  }
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.size > KEY_FILE_MAX) return { reason: "the key file must be a plain file" };
    const buffer = Buffer.alloc(KEY_FILE_MAX);
    const read = readSync(fd, buffer, 0, KEY_FILE_MAX, 0);
    const key = buffer.subarray(0, read).toString("utf8").trim();
    if (key.length < MCP_TOKEN_MIN || /\s/.test(key)) {
      return { reason: `the key must be at least ${MCP_TOKEN_MIN} characters with no spaces` };
    }
    return { key };
  } catch {
    return { reason: "the key file cannot be read" };
  } finally {
    closeSync(fd);
  }
}

export function mcpSettings(env: Env): McpSettings {
  const offersRaw = (env.AGNTI_MCP_OFFERS ?? "").trim().toLowerCase();
  const offers: McpOffers = offersRaw === "all" || offersRaw === "personal" ? offersRaw : "work";
  const off = (reason: string): McpSettings => ({ on: false, reason, offers, token: null });
  if ((env.AGNTI_MCP ?? "").trim().toLowerCase() !== "on") return off("switched off");
  const path = (env.AGNTI_MCP_KEY_PATH ?? "").trim();
  if (path === "") return off("no key file is set");
  const read = readMcpKey(path);
  if ("reason" in read) return off(read.reason);
  return { on: true, reason: null, offers, token: read.key };
}

const digest = (text: string): Buffer => createHash("sha256").update(text, "utf8").digest();

/** True only for `Authorization: Bearer <the key>`; compared in constant time. */
export function tokenMatches(header: unknown, token: string | null): boolean {
  if (typeof header !== "string" || token === null || token === "") return false;
  const m = /^Bearer ([^\s]+)$/.exec(header);
  if (!m) return false;
  return timingSafeEqual(digest(m[1]), digest(token));
}

/**
 * A program that is not a web page sends no Origin. A web page always does, and none may call
 * this address, so any Origin but the server's own is refused.
 */
export function originAllowed(origin: unknown, host: unknown): boolean {
  if (origin === undefined) return true;
  if (typeof origin !== "string" || typeof host !== "string" || host === "") return false;
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") && url.host === host;
  } catch {
    return false;
  }
}

export interface McpMeter {
  /** Counts one call; false when this minute is full. */
  allow(): boolean;
  /** Counts one read of the record, for the owner to see. */
  read(): void;
  status(): { readsToday: number; lastReadAt: string | null };
}

/** Counts calls by the minute and reads by the day. Keeps no words of what was asked. */
export function createMcpMeter(now: () => Date, limit = MCP_CALLS_A_MINUTE): McpMeter {
  let minute = -1;
  let calls = 0;
  let day = "";
  let reads = 0;
  let last: string | null = null;
  const dayOf = (at: Date): string =>
    `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  return {
    allow() {
      const at = now();
      const m = Math.floor(at.getTime() / 60_000);
      if (m !== minute) { minute = m; calls = 0; }
      if (calls >= limit) return false;
      calls += 1;
      return true;
    },
    read() {
      const at = now();
      const d = dayOf(at);
      if (d !== day) { day = d; reads = 0; }
      reads += 1;
      last = at.toISOString();
    },
    status() {
      const d = dayOf(now());
      return { readsToday: d === day ? reads : 0, lastReadAt: last };
    },
  };
}
