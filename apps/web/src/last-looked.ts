// When you last looked at Today, kept on this device: what finished since then is ready to read.
export const LAST_LOOKED_KEY = "agnti.last-looked";
export const ACTIVITY_DAY_MS = 24 * 60 * 60 * 1000;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

type StorageLike = Pick<Storage, "getItem" | "setItem"> | null | undefined;

function deviceStore(): StorageLike {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function validTime(value: unknown): number | null {
  return typeof value === "string" && ISO_TIME.test(value) && Number.isFinite(Date.parse(value))
    ? Date.parse(value)
    : null;
}

/** The time to ask the server about: what is kept on this device, or 24 hours ago. */
export function readLastLooked(now = new Date(), storage: StorageLike = deviceStore()): string {
  try {
    const kept = storage?.getItem(LAST_LOOKED_KEY);
    if (validTime(kept) !== null) return kept as string;
  } catch {
    // Storage can be off; 24 hours is the fallback.
  }
  const ms = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  return new Date(ms - ACTIVITY_DAY_MS).toISOString();
}

/** Remember when the person left Today; never throws. */
export function writeLastLooked(now = new Date(), storage: StorageLike = deviceStore()): void {
  try {
    const ms = now instanceof Date && Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
    storage?.setItem(LAST_LOOKED_KEY, new Date(ms).toISOString());
  } catch {
    // Nothing to remember when storage is off.
  }
}
