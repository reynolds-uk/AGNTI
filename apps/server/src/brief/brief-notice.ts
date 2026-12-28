// T81-01: when the morning brief's phone notice goes out. Plain rules only: no timer, no
// sending and no reading of the record here. The notice itself is the fixed one ("Your morning
// brief is ready"): no count and no words from the record leave the machine.
//
// The hour is read on the machine's own clock, the same clock the quiet hours use.

/** The brief's notice goes out from this hour of the morning. */
export const BRIEF_NOTICE_HOUR = 7;
/** From this hour on it is no longer morning: a notice not yet sent is not sent that day. */
export const BRIEF_NOTICE_UNTIL_HOUR = 12;

/** send now; wait and ask again at the next minute (quiet hours); or drop (switched off). */
export type BriefNoticeGate = "send" | "wait" | "drop";

export type BriefNoticeStep =
  /** Nothing to do now. */
  | { action: "none" }
  /** Send the notice and remember the day, so it is sent once. */
  | { action: "send"; day: string }
  /** Send nothing and remember the day: the brief is empty, or the notice is switched off. */
  | { action: "skip"; day: string };

function readable(at: unknown): at is Date {
  return at instanceof Date && Number.isFinite(at.getTime());
}

function hourOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23 ? value : fallback;
}

function two(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** The calendar day on the machine's own clock, as 2026-12-27, or null when the time cannot be read. */
export function briefNoticeDay(at: Date): string | null {
  if (!readable(at)) return null;
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/**
 * True when it is morning, the hour has come, and today has not been dealt with.
 * Cheap on purpose: the server asks this every minute before it reads anything.
 */
export function briefNoticeDue(
  sentDay: string | null,
  at: Date,
  atHour: number = BRIEF_NOTICE_HOUR,
  untilHour: number = BRIEF_NOTICE_UNTIL_HOUR,
): boolean {
  const day = briefNoticeDay(at);
  if (day === null) return false;
  const from = hourOr(atHour, BRIEF_NOTICE_HOUR);
  const until = hourOr(untilHour, BRIEF_NOTICE_UNTIL_HOUR);
  const hour = at.getHours();
  return hour >= from && hour < until && sentDay !== day;
}

/**
 * The day to treat as dealt with when the server starts: today when the hour has already
 * come, so that a restart during the morning never sends the notice a second time.
 */
export function briefNoticeStart(at: Date, atHour: number = BRIEF_NOTICE_HOUR): string | null {
  const day = briefNoticeDay(at);
  if (day === null) return null;
  return at.getHours() >= hourOr(atHour, BRIEF_NOTICE_HOUR) ? day : null;
}

/** What to do at this minute. `hasLines` says whether the brief has anything in it today. */
export function briefNoticeStep(input: {
  sentDay: string | null;
  at: Date;
  gate: BriefNoticeGate;
  hasLines: boolean;
  atHour?: number;
  untilHour?: number;
}): BriefNoticeStep {
  if (input === null || typeof input !== "object") return { action: "none" };
  if (!briefNoticeDue(input.sentDay, input.at, input.atHour, input.untilHour)) return { action: "none" };
  const day = briefNoticeDay(input.at);
  if (day === null) return { action: "none" };
  if (input.gate === "wait") return { action: "none" };
  if (input.gate !== "send" || input.hasLines !== true) return { action: "skip", day };
  return { action: "send", day };
}
