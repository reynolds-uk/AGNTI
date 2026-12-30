// What the owner is told when the database refuses something. Its own words name tables and rules, so they are for the log.
const FULL = 13, BUSY = 5, LOCKED = 6, CONSTRAINT = 19;

/** Whether these are the database's own words. */
export const fromDb = (e: unknown): boolean => e instanceof Error && (e as { code?: unknown }).code === "ERR_SQLITE_ERROR";

/** The answer to give, or null when this did not come from the database or there is nothing better to say. */
export function dbWords(e: unknown): { status: number; error: string } | null {
  if (!fromDb(e)) return null;
  switch (Number((e as { errcode?: unknown }).errcode) & 0xff) {
    case CONSTRAINT: return { status: 400, error: "This could not be saved as it is. It may be too long. Change it and try again." };
    case FULL: return { status: 507, error: "The computer AGNTI runs on has no room left, so this was not saved. Make room and try again." };
    case BUSY: case LOCKED: return { status: 503, error: "Your record is busy. Try again in a moment." };
    default: return null;
  }
}
