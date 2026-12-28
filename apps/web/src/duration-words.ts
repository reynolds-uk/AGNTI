// A span of time in the words a person uses: "less than a minute", "45 minutes", "1 hour 30 minutes", "2 days".

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const HOURS_BEFORE_DAYS = 48;

function count(value: number, one: string, many: string): string {
  return value === 1 ? `1 ${one}` : `${value} ${many}`;
}

/** A duration in plain words. Missing, negative or invalid times read as less than a minute. */
export function durationWords(ms: number): string {
  const value = typeof ms === "number" && Number.isFinite(ms) ? ms : 0;
  if (value < MINUTE_MS) return "less than a minute";
  const totalMinutes = Math.floor(value / MINUTE_MS);
  if (totalMinutes < 90) return count(totalMinutes, "minute", "minutes");
  const totalHours = Math.floor(totalMinutes / HOUR_MINUTES);
  if (totalHours >= HOURS_BEFORE_DAYS) {
    return count(Math.floor(totalHours / 24), "day", "days");
  }
  const hours = count(totalHours, "hour", "hours");
  const minutes = totalMinutes % HOUR_MINUTES;
  if (minutes === 0) return hours;
  return `${hours} ${count(minutes, "minute", "minutes")}`;
}
