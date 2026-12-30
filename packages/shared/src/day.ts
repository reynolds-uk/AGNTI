// A day is a day on the computer that AGNTI runs on: Node's own time zone, whatever the phone's is.

/** The calendar day of a moment, as 2026-12-29: on this computer's clock, or in the zone that is named. Empty when the moment cannot be read. */
export function dayKey(at: Date, zone?: string): string {
  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) return "";
  const two = (n: number): string => String(n).padStart(2, "0");
  if (zone === undefined) return `${String(at.getFullYear()).padStart(4, "0")}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;
}

/** The day and the time on this computer's clock as they stand in the name of a file: "20261229-1430". */
export function stampHere(at: Date): string {
  return `${dayKey(at).replace(/-/g, "")}-${String(at.getHours()).padStart(2, "0")}${String(at.getMinutes()).padStart(2, "0")}`;
}

/** The name of this computer's time zone, such as "Europe/London", for a screen that may be somewhere else. */
export function zoneHere(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
