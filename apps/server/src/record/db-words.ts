// What the owner is told when the database, or the disk under it, refuses something. Its own words name tables and rules, so they are for the log.
const FULL = 13, BUSY = 5, LOCKED = 6, READ_ONLY = 8, CONSTRAINT = 19;
/** A rule of the record itself said no. Nothing the owner could change would help. */
const BY_A_TRIGGER = 1811;

/** Whether these are the database's own words. */
export const fromDb = (e: unknown): boolean => e instanceof Error && (e as { code?: unknown }).code === "ERR_SQLITE_ERROR";

const NO_ROOM = { status: 507, error: "The computer AGNTI runs on has no room left, so this was not saved. Make room and try again." };
const NO_WRITING = { status: 507, error: "AGNTI can't write in its data folder, so this was not saved. Look whether the disk is there, and who the folder belongs to." };

/** The answer to give, or null when neither the database nor the disk said it, or there is nothing better to say. */
export function dbWords(e: unknown): { status: number; error: string } | null {
  if (!fromDb(e)) {
    // The files beside the record are written by Node.
    const code = e instanceof Error ? (e as { code?: unknown }).code : undefined;
    return code === "ENOSPC" || code === "EDQUOT" ? NO_ROOM : code === "EROFS" || code === "EACCES" || code === "EPERM" ? NO_WRITING : null;
  }
  const code = Number((e as { errcode?: unknown }).errcode);
  if (code === BY_A_TRIGGER) return null;
  switch (code & 0xff) {
    case CONSTRAINT: return { status: 400, error: "This could not be saved as it is. It may be too long. Change it and try again." };
    case FULL: return NO_ROOM;
    case READ_ONLY: return NO_WRITING;
    case BUSY: case LOCKED: return { status: 503, error: "Your record is busy. Try again in a moment." };
    default: return null;
  }
}
