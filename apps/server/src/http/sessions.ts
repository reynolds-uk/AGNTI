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
  /** What the sign-ins were made with. Those made with anything else are not taken up again. */
  madeWith: string | null;
  /**
   * True when nothing shows that the sign-ins were made with today's code: they were made with another, or the file is
   * missing, damaged or has no mark. It is then left unused. Every start writes the mark, so a restart never comes here.
   */
  codeChanged = false;

  constructor(path: string, now: () => number, madeWith: string | null = null) {
    this.path = path;
    this.now = now;
    this.madeWith = madeWith;
  }

  load(): Map<string, number> {
    const sessions = new Map<string, number>();
    this.codeChanged = this.madeWith !== null;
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
    if (this.madeWith !== null && (parsed as Record<string, unknown>).madeWith !== this.madeWith) return sessions;
    this.codeChanged = false;
    const now = this.now();
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!HEX_KEY.test(key)) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      if (value <= now) continue;
      sessions.set(key, value);
    }
    return sessions;
  }

  /** Whether it could be written. */
  save(sessions: Map<string, number>): boolean {
    const now = this.now();
    const valid: Array<[string, number]> = [];
    for (const [key, expiry] of sessions) {
      if (!HEX_KEY.test(key)) continue;
      if (typeof expiry !== "number" || !Number.isFinite(expiry) || expiry <= now) continue;
      valid.push([key, expiry]);
    }
    valid.sort((a, b) => b[1] - a[1]);
    const entries: Record<string, number | string> = this.madeWith === null ? {} : { madeWith: this.madeWith };
    for (const [key, expiry] of valid.slice(0, MAX_SESSIONS)) entries[key] = expiry;
    const temp = join(dirname(this.path), `.${basename(this.path)}.${randomBytes(8).toString("hex")}.tmp`);
    try {
      // On the disk before it takes the old one's place, so that a power cut does not leave it empty.
      writeFileSync(temp, JSON.stringify(entries) + "\n", { mode: 0o600, flush: true });
      renameSync(temp, this.path);
      return true;
    } catch {
      try { unlinkSync(temp); } catch { /* nothing to clean up */ }
      return false;
    }
  }
}
