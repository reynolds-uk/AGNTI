// Sign-ins kept on disk so a server restart does not sign every device out.
// Only the sha256 hashes of tokens are stored, never a token itself.
import { readFileSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, basename } from "node:path";

const HEX_KEY = /^[0-9a-f]{64}$/;

export const MAX_SESSIONS = 20;

export class SessionFile {
  path: string;
  now: () => number;

  constructor(path: string, now: () => number) {
    this.path = path;
    this.now = now;
  }

  load(): Map<string, number> {
    const sessions = new Map<string, number>();
    let raw: string;
    try {
      raw = readFileSync(this.path, "utf8");
    } catch {
      return sessions;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return sessions;
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return sessions;
    const now = this.now();
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!HEX_KEY.test(key)) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      if (value <= now) continue;
      sessions.set(key, value);
    }
    return sessions;
  }

  save(sessions: Map<string, number>): void {
    const now = this.now();
    const valid: Array<[string, number]> = [];
    for (const [key, expiry] of sessions) {
      if (!HEX_KEY.test(key)) continue;
      if (typeof expiry !== "number" || !Number.isFinite(expiry) || expiry <= now) continue;
      valid.push([key, expiry]);
    }
    valid.sort((a, b) => b[1] - a[1]);
    const entries: Record<string, number> = {};
    for (const [key, expiry] of valid.slice(0, MAX_SESSIONS)) entries[key] = expiry;
    const temp = join(dirname(this.path), `.${basename(this.path)}.${randomBytes(8).toString("hex")}.tmp`);
    try {
      writeFileSync(temp, JSON.stringify(entries) + "\n", { mode: 0o600 });
      renameSync(temp, this.path);
    } catch {
      try { unlinkSync(temp); } catch { /* nothing to clean up */ }
    }
  }
}
