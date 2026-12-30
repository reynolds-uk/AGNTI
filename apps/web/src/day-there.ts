// What is due is due on the day of the computer that AGNTI runs on, and the phone may be in another time zone. The server
// names its zone with what it sends, so the day stays right past midnight and while the phone is offline.

/** Noon on the day it is there, for deciding and saying what is due; the moment itself while the zone is not known. */
export function dayThere(now: Date, zone: unknown): Date {
  if (typeof zone !== "string" || zone === "") return now;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
    return new Date(part("year"), part("month") - 1, part("day"), 12);
  } catch {
    return now;
  }
}
