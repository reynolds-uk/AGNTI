// T46-02: the small marker the backup command leaves beside the record.
// A marker that is missing, unreadable, malformed or dated in the future reads as not known.
import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, join, resolve } from "node:path";

export const BACKUP_MARKER_NAME = "backup-marker.json";

/** The marker holds only these fields: when the backup was made, its file name and its size. */
export interface BackupMarker {
  time: string;
  file: string;
  bytes: number;
}

const MAX_MARKER_BYTES = 4096;

const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2}):(\d{2}))$/i;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "") return false;
  const match = ISO_DATE_TIME.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (match[7] !== undefined && (Number(match[7]) > 23 || Number(match[8]) > 59)) return false;
  return !Number.isNaN(Date.parse(value));
}

function validFileName(value: unknown): value is string {
  if (typeof value !== "string" || value === "" || value.length > 255) return false;
  if (value === "." || value === ".." || value.includes("\0")) return false;
  if (value.includes("/") || value.includes("\\")) return false;
  return basename(value) === value;
}

function validMarker(value: unknown): value is BackupMarker {
  if (!isObject(value)) return false;
  const { time, file, bytes } = value;
  if (!validTimestamp(time) || !validFileName(file)) return false;
  if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0) return false;
  return true;
}

function nowMillis(now: Date | number | string | undefined): number {
  if (now === undefined) return Date.now();
  if (now instanceof Date) {
    const value = now.getTime();
    return Number.isFinite(value) ? value : Number.NaN;
  }
  if (typeof now === "number") return Number.isFinite(now) ? now : Number.NaN;
  if (typeof now === "string") {
    const value = Date.parse(now);
    return Number.isNaN(value) ? Number.NaN : value;
  }
  return Number.NaN;
}

export function backupMarkerPath(dataDir: string): string {
  return join(resolve(dataDir), BACKUP_MARKER_NAME);
}

function readMarkerText(path: string): string | null {
  try {
    const linkInfo = lstatSync(path);
    if (!linkInfo.isFile() || linkInfo.size > MAX_MARKER_BYTES) return null;
    const fd = openSync(path, constants.O_RDONLY);
    try {
      const info = fstatSync(fd);
      if (!info.isFile() || info.size > MAX_MARKER_BYTES) return null;
      return readFileSync(fd, "utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * Reads the backup marker in a data folder. Returns null when it is missing,
 * unreadable, malformed, or dated after `now`; it never throws.
 */
export function readBackupMarker(
  dataDir: unknown,
  now?: Date | number | string,
): BackupMarker | null {
  try {
    if (typeof dataDir !== "string" || dataDir.trim() === "") return null;
    const current = nowMillis(now);
    if (Number.isNaN(current)) return null;
    const text = readMarkerText(backupMarkerPath(dataDir));
    if (text === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    if (!validMarker(parsed)) return null;
    const time = Date.parse(parsed.time);
    if (!Number.isFinite(time) || time > current) return null;
    return { time: parsed.time, file: parsed.file, bytes: parsed.bytes };
  } catch {
    return null;
  }
}

/**
 * Writes the marker beside the record with owner read and write only (600).
 * Replaces an older marker in one step. Returns false without throwing on any failure.
 */
export function writeBackupMarker(
  dataDir: unknown,
  marker: { time: string | Date; file: unknown; bytes: unknown },
): boolean {
  try {
    if (typeof dataDir !== "string" || dataDir.trim() === "") return false;
    if (!isObject(marker)) return false;
    const rawTime = marker.time instanceof Date ? marker.time.toISOString() : marker.time;
    if (!validTimestamp(rawTime) || !validFileName(marker.file)) return false;
    if (typeof marker.bytes !== "number" || !Number.isSafeInteger(marker.bytes) || marker.bytes < 0) {
      return false;
    }
    const body: BackupMarker = { time: rawTime, file: marker.file, bytes: marker.bytes };
    const folder = resolve(dataDir);
    const target = join(folder, BACKUP_MARKER_NAME);
    const temp = join(
      folder,
      `.backup-marker-${process.pid}-${randomBytes(6).toString("hex")}.tmp`,
    );
    let renamed = false;
    try {
      writeFileSync(temp, JSON.stringify(body) + "\n", { mode: 0o600, flag: "wx" });
      chmodSync(temp, 0o600);
      renameSync(temp, target);
      renamed = true;
    } finally {
      if (!renamed) {
        try {
          rmSync(temp, { force: true });
        } catch {
          // A leftover temporary file is harmless; the marker itself is unchanged.
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}
